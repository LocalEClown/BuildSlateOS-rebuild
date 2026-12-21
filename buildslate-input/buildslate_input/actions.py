"""Semantic controller action engine: taps, long presses, chords, and Guide deduplication."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

from .evdev_reader import EV_ABS, EV_KEY, EvdevDevice, GUIDE_KEY_CODES


@dataclass
class HeldButton:
    action: str
    pressed_at: float
    hold_ms: int
    long_fired: bool = False
    suppressed: bool = False
    used_in_chord: bool = False


@dataclass
class DeviceInputState:
    device_id: str
    held: Dict[str, HeldButton] = field(default_factory=dict)
    axes: Dict[str, float] = field(default_factory=dict)
    hat_x: int = 0
    hat_y: int = 0
    fired_chords: Set[str] = field(default_factory=set)
    emergency_started_at: Optional[float] = None
    emergency_fired: bool = False


class ActionEngine:
    """Translates raw evdev events into standard actions, taps, long presses, and chords."""

    def __init__(self, config: Dict[str, Any]) -> None:
        self._cfg: Dict[str, Any] = dict(config)
        self.states: Dict[str, DeviceInputState] = {}
        self._last_guide_down_ts: float = 0.0
        self._last_guide_up_ts: float = 0.0
        self._last_guide_tap_ts: float = 0.0

    def update_config(self, config: Dict[str, Any]) -> None:
        self._cfg = dict(config)

    def _state(self, device_id: str) -> DeviceInputState:
        st = self.states.get(device_id)
        if st is None:
            st = DeviceInputState(device_id=device_id)
            self.states[device_id] = st
        return st

    def _hold_ms_for(self, action: str) -> int:
        holds = self._cfg.get("hold_times_ms") or {}
        if action in holds:
            return max(150, int(holds[action]))
        return max(150, int(holds.get("default", 600)))

    def drop_device(self, device_id: str) -> List[Dict[str, Any]]:
        """Release all held buttons for a single disconnected controller."""
        st = self.states.pop(device_id, None)
        if st is None:
            return []
        now = time.monotonic()
        out: List[Dict[str, Any]] = []
        for action in list(st.held.keys()):
            out.append({
                "type": "button",
                "device_id": device_id,
                "action": action,
                "pressed": False,
                "ts": now,
            })
        return out

    def suppress_long_press(self, device_id: str, action: str) -> bool:
        """Cancel an active hold timer immediately (e.g., Select used as mouse modifier)."""
        cancelled = False
        targets = [self.states[device_id]] if device_id in self.states else list(self.states.values())
        for st in targets:
            hb = st.held.get(action)
            if hb is not None and not hb.suppressed:
                hb.suppressed = True
                cancelled = True
        return cancelled

    def is_action_held(self, action: str, device_id: Optional[str] = None) -> bool:
        if device_id:
            st = self.states.get(device_id)
            return bool(st and action in st.held)
        return any(action in st.held for st in self.states.values())

    def merged_axes(self) -> Dict[str, float]:
        """Return strongest analog value per axis across all connected controllers."""
        merged: Dict[str, float] = {}
        for st in self.states.values():
            for axis, val in st.axes.items():
                if axis not in merged or abs(val) > abs(merged[axis]):
                    merged[axis] = val
        return merged

    def process_raw_event(
        self,
        dev: EvdevDevice,
        ev_type: int,
        code: int,
        value: int,
        now: Optional[float] = None,
    ) -> List[Dict[str, Any]]:
        ts = time.monotonic() if now is None else now
        logical_id = dev.parent_device_id if (dev.role == "guide_companion" and dev.parent_device_id) else dev.device_id
        st = self._state(logical_id)
        out: List[Dict[str, Any]] = []

        if dev.role == "guide_companion":
            if ev_type == EV_KEY and code in GUIDE_KEY_CODES and value in (0, 1):
                out.extend(self._handle_button(st, "guide", bool(value), ts, source="consumer_control"))
            return out

        mapping = dev.mapping
        if mapping is None:
            return out

        if ev_type == EV_KEY:
            # Ignore kernel auto-repeat (value == 2); we manage semantic hold/tap cleanly.
            if value not in (0, 1):
                return out
            action = mapping.button_codes.get(code)
            if not action and code in GUIDE_KEY_CODES:
                action = "guide"
            if action:
                src = "dpad" if (code in (0x220, 0x221, 0x222, 0x223) or action in ("up", "down", "left", "right")) else "evdev"
                out.extend(self._handle_button(st, action, bool(value), ts, source=src, raw_code=code))
            return out

        if ev_type == EV_ABS:
            if code in (0x10, 0x11):  # ABS_HAT0X / ABS_HAT0Y
                out.extend(self._handle_hat(st, code, value, ts))
                return out

            axis = mapping.axis_codes.get(code)
            if not axis:
                return out
            rng = dev.abs_ranges.get(code)
            mn = rng.minimum if rng else -32768
            mx = rng.maximum if rng else 32767
            span = max(1, mx - mn)

            if axis in ("lt", "rt"):
                norm = max(0.0, min(1.0, (value - mn) / float(span)))
                if mapping.invert_axes.get(code):
                    norm = 1.0 - norm
                prev_v = st.axes.get(axis, 0.0)
                st.axes[axis] = norm
                if abs(norm - prev_v) >= 0.04 or (norm in (0.0, 1.0) and norm != prev_v):
                    out.append({
                        "type": "axis",
                        "device_id": logical_id,
                        "axis": axis,
                        "value": round(norm, 4),
                        "ts": ts,
                    })
                # Also expose analog trigger threshold as digital lt/rt button for clicks/chords.
                was_down = axis in st.held
                now_down = norm >= 0.45 if not was_down else norm >= 0.30
                if now_down != was_down:
                    out.extend(self._handle_button(st, axis, now_down, ts, source="analog_trigger"))
            else:
                norm = ((value - mn) / float(span)) * 2.0 - 1.0
                norm = max(-1.0, min(1.0, norm))
                if mapping.invert_axes.get(code):
                    norm = -norm
                dead = float(self._cfg.get("deadzone", 0.18))
                clean = 0.0 if abs(norm) < dead else norm
                prev_v = st.axes.get(axis, 0.0)
                st.axes[axis] = clean
                if abs(clean - prev_v) >= 0.03 or (clean == 0.0 and prev_v != 0.0):
                    out.append({
                        "type": "axis",
                        "device_id": logical_id,
                        "axis": axis,
                        "value": round(clean, 4),
                        "ts": ts,
                    })
        return out

    def _handle_hat(self, st: DeviceInputState, code: int, value: int, ts: float) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        if code == 0x10:
            prev = st.hat_x
            st.hat_x = -1 if value < 0 else (1 if value > 0 else 0)
            if prev != st.hat_x:
                if prev == -1:
                    out.extend(self._handle_button(st, "left", False, ts, source="hat"))
                elif prev == 1:
                    out.extend(self._handle_button(st, "right", False, ts, source="hat"))
                if st.hat_x == -1:
                    out.extend(self._handle_button(st, "left", True, ts, source="hat"))
                elif st.hat_x == 1:
                    out.extend(self._handle_button(st, "right", True, ts, source="hat"))
        elif code == 0x11:
            prev = st.hat_y
            st.hat_y = -1 if value < 0 else (1 if value > 0 else 0)
            if prev != st.hat_y:
                if prev == -1:
                    out.extend(self._handle_button(st, "up", False, ts, source="hat"))
                elif prev == 1:
                    out.extend(self._handle_button(st, "down", False, ts, source="hat"))
                if st.hat_y == -1:
                    out.extend(self._handle_button(st, "up", True, ts, source="hat"))
                elif st.hat_y == 1:
                    out.extend(self._handle_button(st, "down", True, ts, source="hat"))
        return out

    def _handle_button(
        self,
        st: DeviceInputState,
        action: str,
        pressed: bool,
        ts: float,
        *,
        source: str,
        raw_code: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        # Deduplicate Guide button if both gamepad BTN_MODE and BT Consumer-Control KEY_HOMEPAGE fire.
        stale_release_events: List[Dict[str, Any]] = []
        if action == "guide":
            debounce_s = max(0.05, float(self._cfg.get("guide_debounce_ms", 350)) / 1000.0)
            stale_press_s = max(1.0, float(self._cfg.get("guide_stale_repress_ms", 1200)) / 1000.0)
            if pressed:
                existing = st.held.get("guide")
                if existing is not None and (ts - existing.pressed_at) >= stale_press_s:
                    # Missed release (e.g., BT sleep or dropped EV_KEY value=0): un-latch stale hold cleanly.
                    st.held.pop("guide", None)
                    stale_release_events.append({
                        "type": "button",
                        "device_id": st.device_id,
                        "action": "guide",
                        "pressed": False,
                        "source": "stale_repress",
                        "held_ms": int(round((ts - existing.pressed_at) * 1000.0)),
                        "ts": ts,
                    })
                    self._update_emergency_chord_state(st, ts)
                elif (ts - self._last_guide_down_ts) < debounce_s and action not in st.held:
                    return []
                self._last_guide_down_ts = ts
            else:
                if action not in st.held:
                    # Release any sibling device still holding 'guide' (e.g. consumer-control split device IDs).
                    released_any = False
                    for sib in self.states.values():
                        if "guide" in sib.held:
                            released_any = True
                            stale_release_events.extend(
                                self._handle_button(sib, "guide", False, ts, source=source, raw_code=raw_code)
                            )
                    if released_any:
                        self._last_guide_up_ts = ts
                        return stale_release_events
                    if (ts - self._last_guide_up_ts) < debounce_s:
                        return []
                self._last_guide_up_ts = ts

        out: List[Dict[str, Any]] = list(stale_release_events)
        if pressed:
            if action in st.held:
                return out
            st.held[action] = HeldButton(
                action=action,
                pressed_at=ts,
                hold_ms=self._hold_ms_for(action),
            )
            ev_down: Dict[str, Any] = {
                "type": "button",
                "device_id": st.device_id,
                "action": action,
                "pressed": True,
                "source": source,
                "ts": ts,
            }
            if raw_code is not None:
                ev_down["raw_code"] = int(raw_code)
            out.append(ev_down)
            out.extend(self._check_chords(st, ts))
            self._update_emergency_chord_state(st, ts)
        else:
            hb = st.held.pop(action, None)
            if hb is None:
                return out
            held_ms = int(round((ts - hb.pressed_at) * 1000.0))
            ev_up: Dict[str, Any] = {
                "type": "button",
                "device_id": st.device_id,
                "action": action,
                "pressed": False,
                "source": source,
                "held_ms": held_ms,
                "ts": ts,
            }
            if raw_code is not None:
                ev_up["raw_code"] = int(raw_code)
            out.append(ev_up)
            if not hb.long_fired and not hb.suppressed and not hb.used_in_chord:
                if action == "guide":
                    tap_debounce_s = max(0.45, float(self._cfg.get("guide_debounce_ms", 450)) / 1000.0)
                    if (ts - self._last_guide_tap_ts) < tap_debounce_s:
                        return out
                    self._last_guide_tap_ts = ts
                out.append({
                    "type": "tap",
                    "device_id": st.device_id,
                    "action": action,
                    "held_ms": held_ms,
                    "ts": ts,
                })
            # Clear any chord latches that depended on the released button
            for chord in self._cfg.get("chords") or []:
                cname = str(chord.get("name") or "")
                btns = chord.get("buttons") or []
                if action in btns:
                    st.fired_chords.discard(cname)
            self._update_emergency_chord_state(st, ts)
        return out

    def _check_chords(self, st: DeviceInputState, ts: float) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        held_names = set(st.held.keys())
        for chord in self._cfg.get("chords") or []:
            cname = str(chord.get("name") or "")
            btns = [str(b) for b in (chord.get("buttons") or []) if b]
            if not cname or len(btns) < 2:
                continue
            if cname in st.fired_chords:
                continue
            if all(b in held_names for b in btns):
                st.fired_chords.add(cname)
                for b in btns:
                    hb = st.held.get(b)
                    if hb is not None:
                        hb.used_in_chord = True
                        hb.suppressed = True
                out.append({
                    "type": "chord",
                    "device_id": st.device_id,
                    "chord": cname,
                    "buttons": btns,
                    "ts": ts,
                })
        return out

    def _update_emergency_chord_state(self, st: DeviceInputState, ts: float) -> None:
        chord = [str(b) for b in (self._cfg.get("emergency_ungrab_chord") or ["lb", "rb", "select", "start"])]
        if chord and all(b in st.held for b in chord):
            if st.emergency_started_at is None:
                st.emergency_started_at = ts
        else:
            st.emergency_started_at = None
            st.emergency_fired = False

    def tick(self, now: Optional[float] = None) -> Tuple[List[Dict[str, Any]], bool]:
        """Evaluate long-press timers, emergency ungrab hold, and stale Guide holds."""
        ts = time.monotonic() if now is None else now
        out: List[Dict[str, Any]] = []
        emergency_triggered = False
        emerg_ms = max(500, int(self._cfg.get("emergency_ungrab_hold_ms", 1500)))
        guide_stale_ms = max(1200, int(self._cfg.get("guide_stale_release_ms", 2000)))

        for st in self.states.values():
            for hb in st.held.values():
                if hb.long_fired or hb.suppressed:
                    continue
                elapsed_ms = (ts - hb.pressed_at) * 1000.0
                if elapsed_ms >= hb.hold_ms:
                    hb.long_fired = True
                    out.append({
                        "type": "long_press",
                        "device_id": st.device_id,
                        "action": hb.action,
                        "held_ms": int(round(elapsed_ms)),
                        "ts": ts,
                    })
            stale_guide = st.held.get("guide")
            if stale_guide is not None and (ts - stale_guide.pressed_at) * 1000.0 >= guide_stale_ms:
                st.held.pop("guide", None)
                out.append({
                    "type": "button",
                    "device_id": st.device_id,
                    "action": "guide",
                    "pressed": False,
                    "source": "stale_timeout",
                    "held_ms": int(round((ts - stale_guide.pressed_at) * 1000.0)),
                    "ts": ts,
                })
                for chord in self._cfg.get("chords") or []:
                    cname = str(chord.get("name") or "")
                    if "guide" in (chord.get("buttons") or []):
                        st.fired_chords.discard(cname)
                self._update_emergency_chord_state(st, ts)
            if st.emergency_started_at is not None and not st.emergency_fired:
                if (ts - st.emergency_started_at) * 1000.0 >= emerg_ms:
                    st.emergency_fired = True
                    emergency_triggered = True
                    for hb in st.held.values():
                        hb.suppressed = True
        return out, emergency_triggered
