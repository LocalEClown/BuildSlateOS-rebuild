"""SDL GameControllerDB parser and per-controller VID:PID mapping store."""

from __future__ import annotations

import json
import os
import struct
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from . import config_dir, mappings_dir

# Map SDL controller token names to BuildSlate semantic action names.
SDL_BUTTON_TO_ACTION: Dict[str, str] = {
    "a": "confirm",
    "b": "back",
    "x": "west",
    "y": "north",
    "back": "select",
    "guide": "guide",
    "start": "start",
    "leftstick": "l3",
    "rightstick": "r3",
    "leftshoulder": "lb",
    "rightshoulder": "rb",
    "dpup": "up",
    "dpdown": "down",
    "dpleft": "left",
    "dpright": "right",
    "paddle1": "paddle_r4",
    "paddle2": "paddle_l4",
    "paddle3": "paddle_r5",
    "paddle4": "paddle_l5",
    "misc1": "misc",
}

SDL_AXIS_TO_ACTION: Dict[str, str] = {
    "leftx": "lx",
    "lefty": "ly",
    "rightx": "rx",
    "righty": "ry",
    "lefttrigger": "lt",
    "righttrigger": "rt",
}

# Standard Linux evdev fallback codes when a controller is not in any SDL DB.
DEFAULT_EVDEV_BUTTONS: Dict[int, str] = {
    0x130: "confirm",     # BTN_SOUTH / A / Cross
    0x131: "back",        # BTN_EAST / B / Circle
    0x133: "north",       # BTN_NORTH / Y / Triangle
    0x134: "west",        # BTN_WEST / X / Square
    0x136: "lb",          # BTN_TL
    0x137: "rb",          # BTN_TR
    0x138: "lt",          # BTN_TL2 (digital trigger fallback)
    0x139: "rt",          # BTN_TR2 (digital trigger fallback)
    0x13A: "select",      # BTN_SELECT
    0x13B: "start",       # BTN_START
    0x13C: "guide",       # BTN_MODE
    0x13D: "l3",          # BTN_THUMBL
    0x13E: "r3",          # BTN_THUMBR
    0x13F: "paddle_l4",   # Extra paddle on some controllers
    0x220: "up",          # BTN_DPAD_UP
    0x221: "down",        # BTN_DPAD_DOWN
    0x222: "left",        # BTN_DPAD_LEFT
    0x223: "right",       # BTN_DPAD_RIGHT
    0x2C4: "paddle_r4",   # BTN_TRIGGER_HAPPY5 (Elite / xone / 8BitDo)
    0x2C5: "paddle_l4",   # BTN_TRIGGER_HAPPY6
    0x2C6: "paddle_r5",   # BTN_TRIGGER_HAPPY7
    0x2C7: "paddle_l5",   # BTN_TRIGGER_HAPPY8
    0x0AC: "guide",       # KEY_HOMEPAGE (HID Consumer Control)
    0x16A: "guide",       # Vendor Guide / Home keycode
}

DEFAULT_EVDEV_AXES: Dict[int, str] = {
    0x00: "lx",           # ABS_X
    0x01: "ly",           # ABS_Y
    0x02: "lt",           # ABS_Z
    0x03: "rx",           # ABS_RX
    0x04: "ry",           # ABS_RY
    0x05: "rt",           # ABS_RZ
    0x09: "rt",           # ABS_GAS (Bluetooth Xbox / 8BitDo DInput)
    0x0A: "lt",           # ABS_BRAKE (Bluetooth Xbox / 8BitDo DInput)
    0x10: "hatx",         # ABS_HAT0X
    0x11: "haty",         # ABS_HAT0Y
}


def compute_sdl_guids(bustype: int, vendor: int, product: int, version: int, name: str = "") -> Tuple[str, str]:
    """Compute classic SDL2 Linux GUID and CRC16-tagged SDL 2.26+ Linux GUID."""
    classic = struct.pack("<HHHHHHHH", bustype & 0xFFFF, 0, vendor & 0xFFFF, 0, product & 0xFFFF, 0, version & 0xFFFF, 0).hex()
    crc = _crc16_ccitt(name.encode("utf-8", "ignore")) if name else 0
    with_crc = struct.pack("<HHHHHHHH", bustype & 0xFFFF, crc & 0xFFFF, vendor & 0xFFFF, 0, product & 0xFFFF, 0, version & 0xFFFF, 0).hex()
    return with_crc, classic


def _crc16_ccitt(data: bytes) -> int:
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 1:
                crc = (crc >> 1) ^ 0xA001
            else:
                crc >>= 1
    return crc & 0xFFFF


def parse_guid_vid_pid(guid_hex: str) -> Optional[Tuple[int, int, int]]:
    """Extract (bustype, vendor, product) from a 32-char SDL2 Linux GUID."""
    clean = guid_hex.strip().lower()
    if len(clean) != 32:
        return None
    try:
        raw = bytes.fromhex(clean)
        bustype, _, vendor, _, product, _, _, _ = struct.unpack("<HHHHHHHH", raw)
        return bustype, vendor, product
    except Exception:
        return None


@dataclass
class SdlEntry:
    guid: str
    name: str
    bindings: Dict[str, str]
    bustype: int = 0
    vendor: int = 0
    product: int = 0


@dataclass
class ResolvedMapping:
    vendor: str
    product: str
    name: str
    source: str
    sdl_guid: str = ""
    button_codes: Dict[int, str] = field(default_factory=dict)
    axis_codes: Dict[int, str] = field(default_factory=dict)
    hat_bindings: Dict[Tuple[int, int], str] = field(default_factory=dict)
    invert_axes: Dict[int, bool] = field(default_factory=dict)

    def to_json_dict(self) -> Dict[str, object]:
        return {
            "vendor": self.vendor,
            "product": self.product,
            "name": self.name,
            "source": self.source,
            "sdl_guid": self.sdl_guid,
            "button_codes": {str(k): v for k, v in sorted(self.button_codes.items())},
            "axis_codes": {str(k): v for k, v in sorted(self.axis_codes.items())},
            "hat_bindings": {f"{h}:{m}": v for (h, m), v in sorted(self.hat_bindings.items())},
            "invert_axes": {str(k): bool(v) for k, v in sorted(self.invert_axes.items()) if v},
        }

    @classmethod
    def from_json_dict(cls, data: Dict[str, object]) -> "ResolvedMapping":
        btn_raw = data.get("button_codes") or {}
        ax_raw = data.get("axis_codes") or {}
        hat_raw = data.get("hat_bindings") or {}
        inv_raw = data.get("invert_axes") or {}
        hat_map: Dict[Tuple[int, int], str] = {}
        if isinstance(hat_raw, dict):
            for k, v in hat_raw.items():
                parts = str(k).split(":")
                if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                    hat_map[(int(parts[0]), int(parts[1]))] = str(v)
        return cls(
            vendor=str(data.get("vendor") or "0000").lower(),
            product=str(data.get("product") or "0000").lower(),
            name=str(data.get("name") or "Controller"),
            source=str(data.get("source") or "saved"),
            sdl_guid=str(data.get("sdl_guid") or ""),
            button_codes={int(k): str(v) for k, v in btn_raw.items()} if isinstance(btn_raw, dict) else {},
            axis_codes={int(k): str(v) for k, v in ax_raw.items()} if isinstance(ax_raw, dict) else {},
            hat_bindings=hat_map,
            invert_axes={int(k): bool(v) for k, v in inv_raw.items()} if isinstance(inv_raw, dict) else {},
        )


def parse_sdl_db_text(text: str) -> List[SdlEntry]:
    """Parse Linux entries from standard SDL gamecontrollerdb.txt text."""
    entries: List[SdlEntry] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        parts = [p.strip() for p in line.split(",") if p.strip()]
        if len(parts) < 3:
            continue
        guid = parts[0].lower()
        name = parts[1]
        bindings: Dict[str, str] = {}
        platform = ""
        for item in parts[2:]:
            if ":" not in item:
                continue
            k, _, v = item.partition(":")
            k_low = k.strip().lower()
            v_str = v.strip()
            if k_low == "platform":
                platform = v_str.lower()
            else:
                bindings[k_low] = v_str
        if platform and platform != "linux":
            continue
        parsed = parse_guid_vid_pid(guid)
        bt, vid, pid = parsed if parsed else (0, 0, 0)
        entries.append(SdlEntry(guid=guid, name=name, bindings=bindings, bustype=bt, vendor=vid, product=pid))
    return entries


def _candidate_db_paths() -> List[Path]:
    here = Path(__file__).resolve().parent
    home = Path.home()
    paths = [
        here / "data" / "gamecontrollerdb.txt",
        Path("/usr/share/sdl2/gamecontrollerdb.txt"),
        Path("/usr/share/games/gamecontrollerdb.txt"),
        home / ".local/share/Steam/tenfoot/resource/layout/gamecontrollerdb.txt",
        home / ".steam/steam/tenfoot/resource/layout/gamecontrollerdb.txt",
        config_dir() / "gamecontrollerdb.txt",
    ]
    return paths


class ControllerDatabase:
    """Loads SDL GameControllerDB files and caches per-VID:PID mappings on disk."""

    def __init__(self, extra_db_paths: Optional[List[Path]] = None, mapping_store: Optional[Path] = None) -> None:
        self._by_guid: Dict[str, SdlEntry] = {}
        self._by_vid_pid: Dict[Tuple[int, int], SdlEntry] = {}
        self._store_dir = mapping_store or mappings_dir()
        self.loaded_sources: List[str] = []
        self.reload(extra_db_paths=extra_db_paths)

    def reload(self, extra_db_paths: Optional[List[Path]] = None) -> None:
        self._by_guid.clear()
        self._by_vid_pid.clear()
        self.loaded_sources.clear()
        paths = _candidate_db_paths()
        if extra_db_paths:
            paths.extend(extra_db_paths)
        for p in paths:
            try:
                if p.is_file():
                    entries = parse_sdl_db_text(p.read_text(encoding="utf-8", errors="replace"))
                    for e in entries:
                        self._by_guid[e.guid] = e
                        if e.vendor or e.product:
                            self._by_vid_pid[(e.vendor, e.product)] = e
                    if entries:
                        self.loaded_sources.append(str(p))
            except OSError:
                continue

    def mapping_file_for(self, vendor_hex: str, product_hex: str) -> Path:
        v = vendor_hex.lower().zfill(4)
        p = product_hex.lower().zfill(4)
        return self._store_dir / f"{v}_{p}.json"

    def load_saved_mapping(self, vendor_hex: str, product_hex: str) -> Optional[ResolvedMapping]:
        fp = self.mapping_file_for(vendor_hex, product_hex)
        try:
            if fp.is_file():
                data = json.loads(fp.read_text(encoding="utf-8"))
                if isinstance(data, dict) and (data.get("button_codes") or data.get("axis_codes")):
                    return ResolvedMapping.from_json_dict(data)
        except Exception:
            return None
        return None

    def save_mapping(self, mapping: ResolvedMapping) -> Path:
        self._store_dir.mkdir(parents=True, exist_ok=True)
        fp = self.mapping_file_for(mapping.vendor, mapping.product)
        fd, tmp_path = tempfile.mkstemp(prefix=".map-", suffix=".tmp", dir=str(self._store_dir))
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(mapping.to_json_dict(), handle, indent=2, sort_keys=True)
                handle.write("\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, fp)
            os.chmod(fp, 0o600)
        except Exception:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            raise
        return fp

    def lookup_sdl(self, bustype: int, vendor: int, product: int, version: int, name: str) -> Tuple[Optional[SdlEntry], str]:
        guid_crc, guid_classic = compute_sdl_guids(bustype, vendor, product, version, name)
        if guid_crc in self._by_guid:
            return self._by_guid[guid_crc], guid_crc
        if guid_classic in self._by_guid:
            return self._by_guid[guid_classic], guid_classic
        if (vendor, product) in self._by_vid_pid:
            return self._by_vid_pid[(vendor, product)], guid_classic
        return None, guid_classic

    def resolve_for_device(
        self,
        *,
        bustype: int,
        vendor: int,
        product: int,
        version: int,
        name: str,
        key_codes: List[int],
        abs_codes: List[int],
        persist: bool = True,
    ) -> ResolvedMapping:
        vendor_hex = f"{vendor & 0xFFFF:04x}"
        product_hex = f"{product & 0xFFFF:04x}"

        saved = self.load_saved_mapping(vendor_hex, product_hex)
        if saved is not None:
            # Ensure standard Guide / Consumer codes stay recognized even on older saved maps.
            for gcode in (0x13C, 0x0AC, 0x16A):
                if gcode in key_codes and gcode not in saved.button_codes:
                    saved.button_codes[gcode] = "guide"
            return saved

        sdl_entry, guid_hex = self.lookup_sdl(bustype, vendor, product, version, name)
        button_codes: Dict[int, str] = {}
        axis_codes: Dict[int, str] = {}
        hat_bindings: Dict[Tuple[int, int], str] = {}
        invert_axes: Dict[int, bool] = {}

        # Match SDL_linuxjoystick.c ordering: evdev buttons starting at BTN_MISC (0x100) then hats/axes.
        sdl_btn_list = [c for c in sorted(key_codes) if c >= 0x100]
        sdl_abs_list = [c for c in sorted(abs_codes) if not (0x10 <= c <= 0x17)]

        if sdl_entry is not None:
            for sdl_name, target in sdl_entry.bindings.items():
                if sdl_name in SDL_BUTTON_TO_ACTION:
                    action = SDL_BUTTON_TO_ACTION[sdl_name]
                    self._apply_sdl_button_target(action, target, sdl_btn_list, hat_bindings, button_codes)
                elif sdl_name in SDL_AXIS_TO_ACTION:
                    action = SDL_AXIS_TO_ACTION[sdl_name]
                    self._apply_sdl_axis_target(action, target, sdl_abs_list, sdl_btn_list, axis_codes, button_codes, invert_axes)
            source = f"sdl:{sdl_entry.name}"
        else:
            source = "evdev-default"

        # Fill any unmapped standard Linux evdev buttons/axes (including back paddles & Guide).
        for code in key_codes:
            if code not in button_codes and code in DEFAULT_EVDEV_BUTTONS:
                button_codes[code] = DEFAULT_EVDEV_BUTTONS[code]
        for code in abs_codes:
            if code not in axis_codes and code in DEFAULT_EVDEV_AXES:
                axis_codes[code] = DEFAULT_EVDEV_AXES[code]

        if not hat_bindings:
            hat_bindings = {
                (0, 1): "up",
                (0, 4): "down",
                (0, 8): "left",
                (0, 2): "right",
            }

        resolved = ResolvedMapping(
            vendor=vendor_hex,
            product=product_hex,
            name=name,
            source=source,
            sdl_guid=guid_hex,
            button_codes=button_codes,
            axis_codes=axis_codes,
            hat_bindings=hat_bindings,
            invert_axes=invert_axes,
        )
        if persist and (vendor or product):
            try:
                self.save_mapping(resolved)
            except OSError:
                pass
        return resolved

    @staticmethod
    def _apply_sdl_button_target(
        action: str,
        target: str,
        sdl_btn_list: List[int],
        hat_bindings: Dict[Tuple[int, int], str],
        button_codes: Dict[int, str],
    ) -> None:
        t = target.strip().lower()
        if t.startswith("b") and t[1:].isdigit():
            idx = int(t[1:])
            if 0 <= idx < len(sdl_btn_list):
                button_codes[sdl_btn_list[idx]] = action
        elif t.startswith("h") and "." in t:
            hat_s, _, mask_s = t[1:].partition(".")
            if hat_s.isdigit() and mask_s.isdigit():
                hat_bindings[(int(hat_s), int(mask_s))] = action

    @staticmethod
    def _apply_sdl_axis_target(
        action: str,
        target: str,
        sdl_abs_list: List[int],
        sdl_btn_list: List[int],
        axis_codes: Dict[int, str],
        button_codes: Dict[int, str],
        invert_axes: Dict[int, bool],
    ) -> None:
        t = target.strip().lower()
        inverted = t.endswith("~")
        if inverted:
            t = t[:-1]
        if t.startswith(("+", "-")):
            t = t[1:]
        if t.startswith("a") and t[1:].isdigit():
            idx = int(t[1:])
            if 0 <= idx < len(sdl_abs_list):
                code = sdl_abs_list[idx]
                axis_codes[code] = action
                if inverted:
                    invert_axes[code] = True
        elif t.startswith("b") and t[1:].isdigit():
            idx = int(t[1:])
            if 0 <= idx < len(sdl_btn_list):
                button_codes[sdl_btn_list[idx]] = action
