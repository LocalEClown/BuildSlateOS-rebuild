"""Unit tests for buildslate-input ActionEngine Guide recovery & companion un-latch."""

from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from buildslate_input import DEFAULT_INPUT_CONFIG
from buildslate_input.actions import ActionEngine
from buildslate_input.evdev_reader import EV_KEY, EvdevDevice
from buildslate_input.sdl_db import ResolvedMapping


def _make_pad(device_id: str = "pad-0") -> EvdevDevice:
    mapping = ResolvedMapping(
        vendor="045e",
        product="02ea",
        name="Test Pad",
        source="test",
        button_codes={0x13C: "guide", 0x130: "confirm"},
        axis_codes={},
    )
    return EvdevDevice(
        fd=-1,
        devnode="/dev/input/event99",
        device_id=device_id,
        name="Test Pad",
        bustype=0x03,
        vendor=0x045E,
        product=0x02EA,
        version=1,
        uniq="",
        phys="",
        driver="xpad",
        role="gamepad",
        mapping=mapping,
    )


def _make_companion(parent_id: str = "pad-0") -> EvdevDevice:
    return EvdevDevice(
        fd=-1,
        devnode="/dev/input/event100",
        device_id=f"{parent_id}:consumer",
        name="Test Pad Consumer Control",
        bustype=0x05,
        vendor=0x045E,
        product=0x02EA,
        version=1,
        uniq="",
        phys="",
        driver="hid-generic",
        role="guide_companion",
        parent_device_id=parent_id,
    )


class TestGuideRecovery(unittest.TestCase):
    def test_normal_guide_press_release_emits_tap(self) -> None:
        eng = ActionEngine(dict(DEFAULT_INPUT_CONFIG))
        pad = _make_pad()
        ev_down = eng.process_raw_event(pad, EV_KEY, 0x13C, 1, now=10.0)
        self.assertTrue(any(e["type"] == "button" and e["action"] == "guide" and e["pressed"] for e in ev_down))
        self.assertTrue(eng.is_action_held("guide", "pad-0"))

        ev_up = eng.process_raw_event(pad, EV_KEY, 0x13C, 0, now=10.12)
        self.assertFalse(eng.is_action_held("guide", "pad-0"))
        self.assertTrue(any(e["type"] == "tap" and e["action"] == "guide" for e in ev_up))

    def test_stale_guide_hold_recovers_on_repress_after_missed_release(self) -> None:
        cfg = dict(DEFAULT_INPUT_CONFIG)
        cfg["guide_stale_repress_ms"] = 1200
        eng = ActionEngine(cfg)
        pad = _make_pad()

        eng.process_raw_event(pad, EV_KEY, 0x13C, 1, now=10.0)
        self.assertTrue(eng.is_action_held("guide", "pad-0"))

        # Missed value=0 release; user presses Guide again 1.5s later
        ev_repress = eng.process_raw_event(pad, EV_KEY, 0x13C, 1, now=11.5)
        stale_releases = [
            e for e in ev_repress
            if e["type"] == "button" and e["action"] == "guide" and not e["pressed"] and e.get("source") == "stale_repress"
        ]
        fresh_presses = [
            e for e in ev_repress
            if e["type"] == "button" and e["action"] == "guide" and e["pressed"]
        ]
        self.assertEqual(len(stale_releases), 1)
        self.assertEqual(len(fresh_presses), 1)
        self.assertTrue(eng.is_action_held("guide", "pad-0"))

        ev_up = eng.process_raw_event(pad, EV_KEY, 0x13C, 0, now=11.6)
        self.assertFalse(eng.is_action_held("guide", "pad-0"))
        self.assertTrue(any(e["type"] == "tap" and e["action"] == "guide" for e in ev_up))

    def test_tick_expires_stale_guide_hold_without_synthetic_tap(self) -> None:
        cfg = dict(DEFAULT_INPUT_CONFIG)
        cfg["guide_stale_release_ms"] = 4000
        eng = ActionEngine(cfg)
        pad = _make_pad()

        eng.process_raw_event(pad, EV_KEY, 0x13C, 1, now=20.0)
        self.assertTrue(eng.is_action_held("guide", "pad-0"))

        events, emerg = eng.tick(now=24.1)
        self.assertFalse(emerg)
        self.assertFalse(eng.is_action_held("guide", "pad-0"))
        self.assertTrue(any(
            e["type"] == "button" and e["action"] == "guide" and not e["pressed"] and e.get("source") == "stale_timeout"
            for e in events
        ))
        self.assertFalse(any(e["type"] == "tap" and e["action"] == "guide" for e in events))

    def test_cross_device_sibling_release_unlatches_guide(self) -> None:
        eng = ActionEngine(dict(DEFAULT_INPUT_CONFIG))
        comp_orphan = _make_companion(parent_id="bt-hid-0")
        pad = _make_pad(device_id="pad-0")

        # Companion node delivered press under a separate logical ID; main pad delivers release
        eng.process_raw_event(comp_orphan, EV_KEY, 0x0AC, 1, now=30.0)
        self.assertTrue(eng.is_action_held("guide", "bt-hid-0"))

        ev_up = eng.process_raw_event(pad, EV_KEY, 0x13C, 0, now=30.1)
        self.assertFalse(eng.is_action_held("guide", "bt-hid-0"))
        self.assertTrue(any(e["type"] == "tap" and e["action"] == "guide" for e in ev_up))


if __name__ == "__main__":
    unittest.main()
