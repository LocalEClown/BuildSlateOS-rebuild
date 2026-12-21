"""Virtual mouse & scroll mode over /dev/uinput (hold, toggle, and Select-modifier styles)."""

from __future__ import annotations

import fcntl
import os
import struct
import time
from typing import Any, Callable, Dict, Optional

# Linux uinput constants
_EV_SYN = 0x00
_EV_KEY = 0x01
_EV_REL = 0x02

_REL_X = 0x00
_REL_Y = 0x01
_REL_HWHEEL = 0x06
_REL_WHEEL = 0x08

_BTN_LEFT = 0x110
_BTN_RIGHT = 0x111
_BTN_MIDDLE = 0x112

_UI_DEV_CREATE = 0x5501
_UI_DEV_DESTROY = 0x5502
_UI_DEV_SETUP = 0x405C5503
_UI_SET_EVBIT = 0x40045564
_UI_SET_KEYBIT = 0x40045565
_UI_SET_RELBIT = 0x40045566

_INPUT_EVENT = struct.Struct("llHHi")

PADDLE_ACTIONS = ("paddle_l4", "paddle_r4", "paddle_l5", "paddle_r5")


class UinputPointer:
    """Low-level /dev/uinput virtual mouse device with clean button release on exit."""

    def __init__(self, device_name: str = "BuildSlate Input Virtual Mouse") -> None:
        self._name = device_name
        self._fd: Optional[int] = None
        self.last_error: str = ""
        self._left_down = False
        self._right_down = False
        self._middle_down = False

    @property
    def is_open(self) -> bool:
        return self._fd is not None

    def probe_available(self) -> tuple[bool, str]:
        """Check whether /dev/uinput is present and writable without holding a virtual mouse open."""
        if self._fd is not None:
            return True, ""
        if self.last_error:
            # Re-verify in case permissions were fixed since the last error
            if os.path.exists("/dev/uinput") and os.access("/dev/uinput", os.W_OK):
                self.last_error = ""
                return True, ""
            return False, self.last_error
        if not os.path.exists("/dev/uinput"):
            return False, "/dev/uinput does not exist (uinput kernel module not loaded)"
        if not os.access("/dev/uinput", os.W_OK):
            return False, "Permission denied for /dev/uinput (run Self-Check installer to grant access)"
        return True, ""

    def ensure_open(self) -> bool:
        if self._fd is not None:
            return True
        if not os.path.exists("/dev/uinput"):
            self.last_error = "/dev/uinput does not exist (uinput kernel module not loaded)"
            return False
        fd: Optional[int] = None
        try:
            fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
            fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_SYN)
            fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_KEY)
            fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_REL)
            for rel in (_REL_X, _REL_Y, _REL_WHEEL, _REL_HWHEEL):
                fcntl.ioctl(fd, _UI_SET_RELBIT, rel)
            for btn in (_BTN_LEFT, _BTN_RIGHT, _BTN_MIDDLE):
                fcntl.ioctl(fd, _UI_SET_KEYBIT, btn)

            raw_name = self._name.encode("utf-8")[:79]
            try:
                setup = struct.pack("HHHH80sI", 0x03, 0x28DE, 0x11FE, 1, raw_name, 0)
                fcntl.ioctl(fd, _UI_DEV_SETUP, setup)
            except OSError:
                legacy = struct.pack("80sHHHHI", raw_name, 0x03, 0x28DE, 0x11FE, 1, 0) + (b"\x00" * (1116 - 92))
                os.write(fd, legacy)
            fcntl.ioctl(fd, _UI_DEV_CREATE)
            self._fd = fd
            self.last_error = ""
            return True
        except OSError as exc:
            self.last_error = str(exc)
            if fd is not None:
                try:
                    os.close(fd)
                except OSError:
                    pass
            self._fd = None
            return False

    def _write_syn(self, *pairs: tuple[int, int, int]) -> None:
        if self._fd is None:
            return
        try:
            buf = bytearray()
            for ev_type, code, val in pairs:
                buf.extend(_INPUT_EVENT.pack(0, 0, ev_type, code, int(val)))
            buf.extend(_INPUT_EVENT.pack(0, 0, _EV_SYN, 0, 0))
            os.write(self._fd, bytes(buf))
        except OSError as exc:
            self.last_error = str(exc)
            self.close()

    def move_rel(self, dx: int, dy: int) -> None:
        if dx == 0 and dy == 0:
            return
        if not self.ensure_open():
            return
        ev = []
        if dx:
            ev.append((_EV_REL, _REL_X, dx))
        if dy:
            ev.append((_EV_REL, _REL_Y, dy))
        self._write_syn(*ev)

    def set_button(self, which: str, pressed: bool) -> None:
        if which == "left":
            if self._left_down == pressed:
                return
            self._left_down = pressed
            code = _BTN_LEFT
        elif which == "right":
            if self._right_down == pressed:
                return
            self._right_down = pressed
            code = _BTN_RIGHT
        elif which == "middle":
            if self._middle_down == pressed:
                return
            self._middle_down = pressed
            code = _BTN_MIDDLE
        else:
            return
        if not pressed and self._fd is None:
            return
        if not self.ensure_open():
            return
        self._write_syn((_EV_KEY, code, 1 if pressed else 0))

    def scroll(self, vertical: int = 0, horizontal: int = 0) -> None:
        if vertical == 0 and horizontal == 0:
            return
        if not self.ensure_open():
            return
        ev = []
        if vertical:
            ev.append((_EV_REL, _REL_WHEEL, vertical))
        if horizontal:
            ev.append((_EV_REL, _REL_HWHEEL, horizontal))
        self._write_syn(*ev)

    def release_all_buttons(self) -> None:
        self.set_button("left", False)
        self.set_button("right", False)
        self.set_button("middle", False)

    def close(self) -> None:
        if self._fd is not None:
            self.release_all_buttons()
            try:
                fcntl.ioctl(self._fd, _UI_DEV_DESTROY)
            except OSError:
                pass
            try:
                os.close(self._fd)
            except OSError:
                pass
            self._fd = None


class MouseModeController:
    """Manages hold/toggle/modifier back-paddle mouse mode with click-and-drag and scroll."""

    def __init__(
        self,
        config: Dict[str, Any],
        pointer: Optional[UinputPointer] = None,
        on_select_used_as_modifier: Optional[Callable[[str], None]] = None,
    ) -> None:
        self._cfg = dict(config)
        self.pointer = pointer or UinputPointer()
        self._on_select_used_as_modifier = on_select_used_as_modifier

        self.active: bool = False
        self._manual_forced: bool = False
        self._toggled_on: bool = False
        self._paddles_down: set[tuple[str, str]] = set()
        self._select_down_devices: set[str] = set()
        self._modifier_engaged: bool = False

        self._left_sources: set[str] = set()
        self._right_sources: set[str] = set()
        self._middle_sources: set[str] = set()

        self._rem_x: float = 0.0
        self._rem_y: float = 0.0
        self._last_cursor_ts: float = 0.0
        self._last_scroll_ts: float = 0.0

    def update_config(self, config: Dict[str, Any]) -> bool:
        prev_mode = self.mode
        self._cfg = dict(config)
        if prev_mode != self.mode:
            self._toggled_on = False
            self._modifier_engaged = False
        return self._recompute_active()

    @property
    def mode(self) -> str:
        m = str(self._cfg.get("mouse_mode") or "hold").lower()
        return m if m in ("hold", "toggle", "modifier") else "hold"

    def set_forced(self, enabled: bool) -> bool:
        self._manual_forced = bool(enabled)
        if self.mode == "toggle":
            self._toggled_on = bool(enabled)
        return self._recompute_active()

    def on_device_removed(self, device_id: str) -> bool:
        self._paddles_down = {item for item in self._paddles_down if item[0] != device_id}
        self._select_down_devices.discard(device_id)
        if not self._select_down_devices:
            self._modifier_engaged = False
        return self._recompute_active()

    def on_button(self, device_id: str, action: str, pressed: bool) -> bool:
        """Handle semantic button press/release; returns True if mouse_mode active state changed."""
        changed = False
        if action in PADDLE_ACTIONS:
            key = (device_id, action)
            if pressed:
                self._paddles_down.add(key)
                if self.mode == "toggle":
                    self._toggled_on = not self._toggled_on
                    self._manual_forced = self._toggled_on
            else:
                self._paddles_down.discard(key)
            changed = self._recompute_active()

        elif action == "select":
            if pressed:
                self._select_down_devices.add(device_id)
            else:
                self._select_down_devices.discard(device_id)
                if not self._select_down_devices:
                    self._modifier_engaged = False
            changed = self._recompute_active()

        # If Select is held in modifier mode and user clicks, engage modifier immediately
        # and cancel the Select-hold-to-close timer.
        if (
            self.mode == "modifier"
            and pressed
            and self._select_down_devices
            and action in ("confirm", "back", "lt", "rt", "r3")
        ):
            self._engage_modifier(device_id)
            changed = self._recompute_active() or changed

        if self.active:
            if action in ("confirm", "lt"):
                self._update_click_source(self._left_sources, "left", f"{device_id}:{action}", pressed)
            elif action in ("back", "rt"):
                self._update_click_source(self._right_sources, "right", f"{device_id}:{action}", pressed)
            elif action == "r3":
                self._update_click_source(self._middle_sources, "middle", f"{device_id}:{action}", pressed)
        elif not pressed:
            # Always clear released sources even after mouse mode turns off.
            self._update_click_source(self._left_sources, "left", f"{device_id}:{action}", False)
            self._update_click_source(self._right_sources, "right", f"{device_id}:{action}", False)
            self._update_click_source(self._middle_sources, "middle", f"{device_id}:{action}", False)

        return changed

    def _engage_modifier(self, device_id: str) -> None:
        if not self._modifier_engaged:
            self._modifier_engaged = True
        if self._on_select_used_as_modifier is not None:
            self._on_select_used_as_modifier(device_id)

    def _update_click_source(self, bucket: set[str], btn: str, key: str, pressed: bool) -> None:
        if pressed:
            bucket.add(key)
        else:
            bucket.discard(key)
        self.pointer.set_button(btn, bool(bucket))

    def _recompute_active(self) -> bool:
        prev = self.active
        m = self.mode
        if m == "hold":
            nxt = bool(self._paddles_down) or self._manual_forced
        elif m == "toggle":
            nxt = bool(self._toggled_on) or self._manual_forced
        else:  # "modifier"
            nxt = (bool(self._select_down_devices) and self._modifier_engaged) or self._manual_forced

        self.active = nxt
        if not self.active and prev:
            self._release_drag_state()
        return self.active != prev

    def _release_drag_state(self) -> None:
        self._left_sources.clear()
        self._right_sources.clear()
        self._middle_sources.clear()
        self._rem_x = 0.0
        self._rem_y = 0.0
        self.pointer.release_all_buttons()

    def tick(self, axes: Dict[str, float], now: Optional[float] = None) -> bool:
        """Advance smooth cursor motion & scrolling; returns True if mouse_mode active state changed."""
        ts = time.monotonic() if now is None else now
        rx = float(axes.get("rx", 0.0))
        ry = float(axes.get("ry", 0.0))
        lx = float(axes.get("lx", 0.0))
        ly = float(axes.get("ly", 0.0))

        state_changed = False
        dead = float(self._cfg.get("deadzone", 0.18))
        if self.mode == "modifier" and self._select_down_devices:
            if abs(rx) >= dead or abs(ry) >= dead or abs(ly) >= float(self._cfg.get("scroll_deadzone", 0.35)):
                for dev_id in list(self._select_down_devices):
                    self._engage_modifier(dev_id)
                state_changed = self._recompute_active()

        if not self.active:
            return state_changed

        # Cursor movement (~62.5 Hz) with sub-pixel remainder preservation
        if ts - self._last_cursor_ts >= 0.016:
            self._last_cursor_ts = ts
            speed = max(0.25, min(3.0, float(self._cfg.get("cursor_speed", 1.0))))
            dx = self._curve(rx, dead) * 16.0 * speed
            dy = self._curve(ry, dead) * 16.0 * speed
            self._rem_x += dx
            self._rem_y += dy
            step_x = int(self._rem_x)
            step_y = int(self._rem_y)
            self._rem_x -= step_x
            self._rem_y -= step_y
            if step_x or step_y:
                self.pointer.move_rel(step_x, step_y)

        # Left-stick scroll (vertical & horizontal)
        scroll_interval = max(0.03, float(self._cfg.get("scroll_interval_ms", 85)) / 1000.0)
        scroll_dead = float(self._cfg.get("scroll_deadzone", 0.35))
        if ts - self._last_scroll_ts >= scroll_interval:
            v_step = 0
            h_step = 0
            if abs(ly) >= scroll_dead:
                v_step = 1 if ly < 0 else -1
            if abs(lx) >= scroll_dead:
                h_step = 1 if lx > 0 else -1
            if v_step or h_step:
                self._last_scroll_ts = ts
                self.pointer.scroll(vertical=v_step, horizontal=h_step)

        return state_changed

    @staticmethod
    def _curve(val: float, dead: float) -> float:
        mag = abs(val)
        if mag < dead:
            return 0.0
        norm = (mag - dead) / max(0.05, 1.0 - dead)
        return (1.0 if val > 0 else -1.0) * (norm ** 1.35)

    def shutdown(self) -> None:
        self.active = False
        self._release_drag_state()
        self.pointer.close()
