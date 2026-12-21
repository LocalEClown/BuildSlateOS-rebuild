"""Linux evdev controller & Consumer-Control Guide device reader with fail-safe EVIOCGRAB."""

from __future__ import annotations

import fcntl
import glob
import os
import struct
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from .sdl_db import ControllerDatabase, ResolvedMapping

# Linux input event constants
EV_SYN = 0x00
EV_KEY = 0x01
EV_ABS = 0x03

# ioctl numbers for Linux evdev (portable across x86_64 and aarch64)
_IOC_NRBITS = 8
_IOC_TYPEBITS = 8
_IOC_SIZEBITS = 14
_IOC_NRSHIFT = 0
_IOC_TYPESHIFT = _IOC_NRSHIFT + _IOC_NRBITS
_IOC_SIZESHIFT = _IOC_TYPESHIFT + _IOC_TYPEBITS
_IOC_DIRSHIFT = _IOC_SIZESHIFT + _IOC_SIZEBITS
_IOC_WRITE = 1
_IOC_READ = 2


def _ioc(direction: int, ioc_type: int, nr: int, size: int) -> int:
    return (
        (direction << _IOC_DIRSHIFT)
        | (ioc_type << _IOC_TYPESHIFT)
        | (nr << _IOC_NRSHIFT)
        | (size << _IOC_SIZESHIFT)
    )


def _ior(ioc_type: int, nr: int, size: int) -> int:
    return _ioc(_IOC_READ, ioc_type, nr, size)


def _iow(ioc_type: int, nr: int, size: int) -> int:
    return _ioc(_IOC_WRITE, ioc_type, nr, size)


EVIOCGID = _ior(ord("E"), 0x02, 8)
EVIOCGNAME_128 = _ior(ord("E"), 0x06, 128)
EVIOCGPHYS_128 = _ior(ord("E"), 0x07, 128)
EVIOCGUNIQ_128 = _ior(ord("E"), 0x08, 128)
EVIOCGBIT_KEY_96 = _ior(ord("E"), 0x20 + EV_KEY, 96)
EVIOCGBIT_ABS_16 = _ior(ord("E"), 0x20 + EV_ABS, 16)
EVIOCGRAB = _iow(ord("E"), 0x90, 4)


def _eviocgabs(code: int) -> int:
    return _ior(ord("E"), 0x40 + code, 24)


# Native struct input_event (tv_sec, tv_usec, type, code, value)
INPUT_EVENT_STRUCT = struct.Struct("llHHi")

# Codes that can emit the Guide/Home button on gamepads or BT Consumer Control siblings
GUIDE_KEY_CODES = (0x13C, 0x0AC, 0x16A, 0x08B, 0x0AB, 0x0CC)

_IGNORED_NAME_TOKENS = (
    "motion sensor",
    "gyro",
    "accelerometer",
    "imu",
    "touchpad",
    "buildslate input virtual mouse",
    "buildslatede input bridge",
    "steam virtual gamepad",
    "valve software steam virtual gamepad",
    "ydotool",
    "power button",
    "sleep button",
    "lid switch",
    "video bus",
    "pc speaker",
)

_CONTROLLER_BRAND_HINTS = (
    "xbox",
    "x-box",
    "microsoft",
    "8bitdo",
    "dualsense",
    "dualshock",
    "playstation",
    "sony",
    "nintendo",
    "switch",
    "pro controller",
    "gamepad",
    "controller",
    "joystick",
    "gamesir",
    "gulikit",
    "flydigi",
    "hori",
    "razer",
    "powera",
    "steelseries",
    "steam",
    "valve",
    "logitech",
    "dinput",
    "xinput",
    "consumer control",
)


@dataclass
class AxisRange:
    minimum: int = -32768
    maximum: int = 32767
    flat: int = 0


@dataclass
class EvdevDevice:
    fd: int
    devnode: str
    device_id: str
    name: str
    bustype: int
    vendor: int
    product: int
    version: int
    uniq: str
    phys: str
    driver: str
    role: str  # "gamepad" | "guide_companion"
    parent_device_id: str = ""
    key_codes: List[int] = field(default_factory=list)
    abs_codes: List[int] = field(default_factory=list)
    abs_ranges: Dict[int, AxisRange] = field(default_factory=dict)
    mapping: Optional[ResolvedMapping] = None
    grabbed: bool = False

    @property
    def vendor_hex(self) -> str:
        return f"{self.vendor & 0xFFFF:04x}"

    @property
    def product_hex(self) -> str:
        return f"{self.product & 0xFFFF:04x}"

    def to_summary(self) -> Dict[str, object]:
        return {
            "device_id": self.device_id,
            "devnode": self.devnode,
            "name": self.name,
            "vendor": self.vendor_hex,
            "product": self.product_hex,
            "driver": self.driver,
            "role": self.role,
            "parent_device_id": self.parent_device_id,
            "mapping_source": self.mapping.source if self.mapping else "companion-guide",
            "grabbed": self.grabbed,
            "uniq": self.uniq,
            "key_codes": list(self.key_codes),
            "abs_codes": list(self.abs_codes),
        }


def _ioctl_str(fd: int, req: int) -> str:
    try:
        buf = bytearray(128)
        fcntl.ioctl(fd, req, buf)
        return buf.split(b"\x00", 1)[0].decode("utf-8", "replace").strip()
    except OSError:
        return ""


def _read_bitmask(fd: int, req: int, size: int) -> List[int]:
    try:
        buf = bytearray(size)
        fcntl.ioctl(fd, req, buf)
    except OSError:
        return []
    codes: List[int] = []
    for byte_i, byte_val in enumerate(buf):
        if not byte_val:
            continue
        for bit_i in range(8):
            if byte_val & (1 << bit_i):
                codes.append(byte_i * 8 + bit_i)
    return codes


def _sysfs_driver(devnode: str) -> str:
    leaf = os.path.basename(devnode)
    for link in (
        f"/sys/class/input/{leaf}/device/device/driver",
        f"/sys/class/input/{leaf}/device/driver",
    ):
        try:
            if os.path.islink(link):
                return os.path.basename(os.readlink(link))
        except OSError:
            pass
    return ""


def _sysfs_hid_parent(devnode: str) -> str:
    leaf = os.path.basename(devnode)
    path = f"/sys/class/input/{leaf}/device"
    try:
        real = os.path.realpath(path)
        # Walk up to hid / usb / bluetooth parent so sibling event nodes share a prefix
        parts = real.split("/")
        for idx in range(len(parts) - 1, 0, -1):
            if parts[idx].startswith("input"):
                return "/".join(parts[:idx])
        return os.path.dirname(real)
    except OSError:
        return ""


def _has_typing_keyboard_keys(key_codes: List[int]) -> bool:
    # KEY_Q..KEY_P (0x10..0x19) and KEY_A..KEY_L (0x1E..0x26)
    key_set = set(key_codes)
    letters = sum(1 for c in range(0x1E, 0x27) if c in key_set)
    return letters >= 6


def _extract_gamepad_codes(key_codes: List[int]) -> List[int]:
    out = []
    for c in key_codes:
        if 0x120 <= c <= 0x13F or 0x220 <= c <= 0x227 or 0x2C0 <= c <= 0x2CF:
            out.append(c)
    return out


class EvdevManager:
    """Manages all open controller and Guide-companion evdev file descriptors."""

    def __init__(self, db: ControllerDatabase) -> None:
        self._db = db
        self.by_fd: Dict[int, EvdevDevice] = {}
        self.by_devnode: Dict[str, EvdevDevice] = {}
        self._parent_prefix: Dict[str, str] = {}

    def scan_existing(self) -> List[EvdevDevice]:
        """Initial startup scan of /dev/input/event* (hotplug thereafter is via udev)."""
        added: List[EvdevDevice] = []
        nodes = sorted(glob.glob("/dev/input/event*"))
        # Pass 1: open primary gamepads first so companion devices can link to them.
        deferred: List[str] = []
        for node in nodes:
            dev = self.open_device(node, allow_companion=False)
            if dev is not None:
                added.append(dev)
            else:
                deferred.append(node)
        # Pass 2: open Bluetooth/USB Consumer-Control Guide sibling devices.
        for node in deferred:
            dev = self.open_device(node, allow_companion=True)
            if dev is not None:
                added.append(dev)
        return added

    def open_device(self, devnode: str, *, allow_companion: bool = True) -> Optional[EvdevDevice]:
        if devnode in self.by_devnode:
            return None
        try:
            fd = os.open(devnode, os.O_RDONLY | os.O_NONBLOCK)
        except OSError:
            return None

        try:
            dev = self._inspect_fd(fd, devnode, allow_companion=allow_companion)
        except Exception:
            dev = None

        if dev is None:
            try:
                os.close(fd)
            except OSError:
                pass
            return None

        self.by_fd[fd] = dev
        self.by_devnode[devnode] = dev
        parent = _sysfs_hid_parent(devnode)
        if dev.role == "gamepad" and parent:
            self._parent_prefix[parent] = dev.device_id
        return dev

    def _inspect_fd(self, fd: int, devnode: str, *, allow_companion: bool) -> Optional[EvdevDevice]:
        name = _ioctl_str(fd, EVIOCGNAME_128) or os.path.basename(devnode)
        low = name.lower()
        if any(tok in low for tok in _IGNORED_NAME_TOKENS):
            return None

        key_codes = _read_bitmask(fd, EVIOCGBIT_KEY_96, 96)
        abs_codes = _read_bitmask(fd, EVIOCGBIT_ABS_16, 16)
        pad_codes = _extract_gamepad_codes(key_codes)
        is_keyboard = _has_typing_keyboard_keys(key_codes)

        bustype = vendor = product = version = 0
        try:
            idbuf = bytearray(8)
            fcntl.ioctl(fd, EVIOCGID, idbuf)
            bustype, vendor, product, version = struct.unpack("<HHHH", idbuf)
        except OSError:
            pass

        uniq = _ioctl_str(fd, EVIOCGUNIQ_128)
        phys = _ioctl_str(fd, EVIOCGPHYS_128)
        driver = _sysfs_driver(devnode)
        parent = _sysfs_hid_parent(devnode)

        role = ""
        parent_id = ""
        if pad_codes and not is_keyboard:
            role = "gamepad"
        elif allow_companion and not is_keyboard:
            has_guide = any(code in key_codes for code in GUIDE_KEY_CODES)
            if has_guide:
                parent_id = self._find_parent_gamepad(uniq, phys, parent, vendor, product)
                brand_match = any(h in low for h in _CONTROLLER_BRAND_HINTS)
                if parent_id or brand_match:
                    role = "guide_companion"

        if not role:
            return None

        abs_ranges: Dict[int, AxisRange] = {}
        if role == "gamepad":
            for code in abs_codes:
                try:
                    abuf = bytearray(24)
                    fcntl.ioctl(fd, _eviocgabs(code), abuf)
                    _, mn, mx, _, flat, _ = struct.unpack("<iiiiii", abuf)
                    abs_ranges[code] = AxisRange(minimum=mn, maximum=mx, flat=flat)
                except OSError:
                    abs_ranges[code] = AxisRange()

        device_id = f"{vendor:04x}:{product:04x}:{os.path.basename(devnode)}"
        mapping = None
        if role == "gamepad":
            mapping = self._db.resolve_for_device(
                bustype=bustype,
                vendor=vendor,
                product=product,
                version=version,
                name=name,
                key_codes=key_codes,
                abs_codes=abs_codes,
                persist=True,
            )

        return EvdevDevice(
            fd=fd,
            devnode=devnode,
            device_id=device_id,
            name=name,
            bustype=bustype,
            vendor=vendor,
            product=product,
            version=version,
            uniq=uniq,
            phys=phys,
            driver=driver,
            role=role,
            parent_device_id=parent_id,
            key_codes=key_codes,
            abs_codes=abs_codes,
            abs_ranges=abs_ranges,
            mapping=mapping,
        )

    def _find_parent_gamepad(self, uniq: str, phys: str, parent: str, vendor: int, product: int) -> str:
        if parent and parent in self._parent_prefix:
            return self._parent_prefix[parent]
        for dev in self.by_fd.values():
            if dev.role != "gamepad":
                continue
            if uniq and dev.uniq and uniq.lower() == dev.uniq.lower():
                return dev.device_id
            if phys and dev.phys and phys.split("/")[0] == dev.phys.split("/")[0]:
                return dev.device_id
            if vendor and dev.vendor == vendor and dev.product == product:
                return dev.device_id
        return ""

    def close_device(self, fd_or_node: int | str) -> Optional[EvdevDevice]:
        """Close ONLY the disconnected device without touching any other controller."""
        dev: Optional[EvdevDevice] = None
        if isinstance(fd_or_node, int):
            dev = self.by_fd.pop(fd_or_node, None)
            if dev is not None:
                self.by_devnode.pop(dev.devnode, None)
        else:
            dev = self.by_devnode.pop(fd_or_node, None)
            if dev is not None:
                self.by_fd.pop(dev.fd, None)
        if dev is None:
            return None
        if dev.grabbed:
            self._set_device_grab(dev, False)
        try:
            os.close(dev.fd)
        except OSError:
            pass
        return dev

    def read_events(self, fd: int) -> Tuple[List[Tuple[int, int, int]], bool]:
        """Read pending (ev_type, code, value) tuples. Returns (events, disconnected)."""
        events: List[Tuple[int, int, int]] = []
        size = INPUT_EVENT_STRUCT.size
        while True:
            try:
                chunk = os.read(fd, size * 32)
            except BlockingIOError:
                return events, False
            except OSError:
                return events, True
            if not chunk:
                return events, True
            usable = len(chunk) - (len(chunk) % size)
            for off in range(0, usable, size):
                _, _, ev_type, code, val = INPUT_EVENT_STRUCT.unpack_from(chunk, off)
                if ev_type != EV_SYN:
                    events.append((ev_type, code, val))
            if len(chunk) < size * 32:
                return events, False

    def _set_device_grab(self, dev: EvdevDevice, want_grab: bool) -> bool:
        if dev.role not in ("gamepad", "guide_companion"):
            return False
        if dev.grabbed == want_grab:
            return True
        try:
            fcntl.ioctl(dev.fd, EVIOCGRAB, 1 if want_grab else 0)
            dev.grabbed = want_grab
            return True
        except OSError:
            if not want_grab:
                dev.grabbed = False
            return False

    def set_grab_all(self, want_grab: bool) -> int:
        """Grab or ungrab all open gamepads and controller Guide-companion siblings (never typing keyboards or mice)."""
        changed = 0
        for dev in list(self.by_fd.values()):
            if dev.role in ("gamepad", "guide_companion") and dev.grabbed != want_grab:
                if self._set_device_grab(dev, want_grab):
                    changed += 1
        return changed

    def ungrab_all(self) -> None:
        self.set_grab_all(False)

    def reload_mappings(self) -> None:
        self._db.reload()
        for dev in self.by_fd.values():
            if dev.role == "gamepad":
                dev.mapping = self._db.resolve_for_device(
                    bustype=dev.bustype,
                    vendor=dev.vendor,
                    product=dev.product,
                    version=dev.version,
                    name=dev.name,
                    key_codes=dev.key_codes,
                    abs_codes=dev.abs_codes,
                    persist=True,
                )

    def close_all(self) -> None:
        for fd in list(self.by_fd.keys()):
            self.close_device(fd)
