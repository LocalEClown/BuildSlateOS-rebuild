"""Netlink-based hotplug listener for Linux input devices."""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field
from typing import Dict, List, Optional

NETLINK_GROUP_KERNEL = 1
NETLINK_GROUP_UDEV = 2
LIBUDEV_PREFIX = b"libudev\x00"


@dataclass(frozen=True)
class HotplugEvent:
    action: str
    subsystem: str
    devnode: str
    devpath: str = ""
    env: Dict[str, str] = field(default_factory=dict)


def decode_netlink_message(data: bytes) -> Optional[HotplugEvent]:
    """Decode a udev or kernel netlink datagram into a HotplugEvent."""
    if not data:
        return None
    body = data
    if data.startswith(LIBUDEV_PREFIX) and len(data) >= 40:
        offset = int.from_bytes(data[16:20], "little")
        length = int.from_bytes(data[20:24], "little")
        if 0 < offset < len(data):
            body = data[offset : offset + length] if length > 0 else data[offset:]

    pairs: Dict[str, str] = {}
    for token in body.split(b"\x00"):
        if b"=" not in token:
            continue
        k, _, v = token.partition(b"=")
        key = k.decode("utf-8", "replace").strip()
        if key:
            pairs[key] = v.decode("utf-8", "replace").strip()

    action = pairs.get("ACTION", "").lower()
    subsystem = pairs.get("SUBSYSTEM", "").lower()
    if not action or not subsystem:
        return None

    devname = pairs.get("DEVNAME", "")
    devpath = pairs.get("DEVPATH", "")
    devnode = ""
    if devname:
        devnode = devname if devname.startswith("/") else os.path.join("/dev", devname)
    elif subsystem == "input" and devpath:
        leaf = os.path.basename(devpath)
        if leaf.startswith("event"):
            devnode = os.path.join("/dev/input", leaf)

    return HotplugEvent(
        action=action,
        subsystem=subsystem,
        devnode=devnode,
        devpath=devpath,
        env=pairs,
    )


class UdevMonitor:
    """Listens for instant /dev/input/event* add/remove/change notifications."""

    def __init__(self) -> None:
        self._sock: Optional[socket.socket] = None
        self.mode: str = "unavailable"
        self._connect()

    def _connect(self) -> None:
        if not hasattr(socket, "AF_NETLINK") or not hasattr(socket, "NETLINK_KOBJECT_UEVENT"):
            return
        for group, name in ((NETLINK_GROUP_UDEV, "udev"), (NETLINK_GROUP_KERNEL, "kernel")):
            s = None
            try:
                s = socket.socket(
                    socket.AF_NETLINK,
                    socket.SOCK_DGRAM | socket.SOCK_NONBLOCK,
                    socket.NETLINK_KOBJECT_UEVENT,
                )
                s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 262144)
                s.bind((0, group))
                self._sock = s
                self.mode = name
                return
            except OSError:
                if s is not None:
                    try:
                        s.close()
                    except OSError:
                        pass

    def fileno(self) -> int:
        return self._sock.fileno() if self._sock is not None else -1

    @property
    def active(self) -> bool:
        return self._sock is not None

    def drain_input_events(self) -> List[HotplugEvent]:
        """Return all pending input event-node hotplug notices without blocking."""
        if self._sock is None:
            return []
        found: List[HotplugEvent] = []
        while True:
            try:
                raw = self._sock.recv(16384)
            except (BlockingIOError, OSError):
                break
            if not raw:
                break
            ev = decode_netlink_message(raw)
            if ev is None:
                continue
            if ev.subsystem == "input" and ev.devnode.startswith("/dev/input/event"):
                if ev.action in ("add", "remove", "change"):
                    found.append(ev)
        return found

    def close(self) -> None:
        if self._sock is not None:
            try:
                self._sock.close()
            except OSError:
                pass
            self._sock = None
