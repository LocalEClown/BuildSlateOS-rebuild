"""Unit tests for v0.9.9 Windows/Super/Meta key Quick Guide shortcut across all layers."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest

_REPO_ROOT = Path(__file__).resolve().parent.parent
_LAUNCHER_PATH = _REPO_ROOT / "launcher.py"
_APP_JS_PATH = _REPO_ROOT / "js" / "app.js"
_SESSION_PATH = _REPO_ROOT / "session" / "buildslate-de-session"
_MAIN_QML_PATH = _REPO_ROOT / "native" / "ui" / "shell" / "Main.qml"
_MAIN_PY_PATH = _REPO_ROOT / "native" / "ui" / "shell" / "main.py"
_LIB_CLIENT_PATH = _REPO_ROOT / "native" / "services" / "library_client.py"

_SPEC = importlib.util.spec_from_file_location("buildslate_launcher_v099", str(_LAUNCHER_PATH))
assert _SPEC and _SPEC.loader
launcher = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(launcher)


class TestV099WindowsKeyGuideShortcut(unittest.TestCase):
    def test_version_is_099(self) -> None:
        self.assertEqual(launcher.VERSION, "0.9.10")

    def test_bare_left_and_right_super_tap_toggles_guide(self) -> None:
        tracker = launcher._KeyboardShortcutTracker()
        # Left Windows / Super tap
        self.assertIsNone(tracker.process_key(125, 1, 10.00))
        self.assertEqual(tracker.process_key(125, 0, 10.12), "guide_toggle")
        # Right Windows / Super tap
        self.assertIsNone(tracker.process_key(126, 1, 20.00))
        self.assertEqual(tracker.process_key(126, 0, 20.15), "guide_toggle")

    def test_super_auto_repeat_does_not_fire_until_release(self) -> None:
        tracker = launcher._KeyboardShortcutTracker()
        self.assertIsNone(tracker.process_key(125, 1, 10.00))
        self.assertIsNone(tracker.process_key(125, 2, 10.25))
        self.assertIsNone(tracker.process_key(125, 2, 10.40))
        self.assertEqual(tracker.process_key(125, 0, 10.55), "guide_toggle")

    def test_super_combo_cancels_bare_tap_and_never_double_toggles(self) -> None:
        tracker = launcher._KeyboardShortcutTracker()
        # Super + G fires once on G keydown, then NOT again on Super release
        self.assertIsNone(tracker.process_key(125, 1, 10.00))
        self.assertEqual(tracker.process_key(34, 1, 10.10), "guide_toggle")
        self.assertIsNone(tracker.process_key(34, 0, 10.18))
        self.assertIsNone(tracker.process_key(125, 0, 10.25))

        # Super + Tab (15) or Super + Left (105) must NOT trigger Guide on release
        self.assertIsNone(tracker.process_key(125, 1, 15.00))
        self.assertIsNone(tracker.process_key(15, 1, 15.08))
        self.assertIsNone(tracker.process_key(15, 0, 15.16))
        self.assertIsNone(tracker.process_key(125, 0, 15.22))

        self.assertIsNone(tracker.process_key(125, 1, 20.00))
        self.assertIsNone(tracker.process_key(105, 1, 20.05))
        self.assertIsNone(tracker.process_key(105, 0, 20.12))
        self.assertIsNone(tracker.process_key(125, 0, 20.18))

    def test_modifier_before_super_and_long_hold_cancel_bare_tap(self) -> None:
        tracker = launcher._KeyboardShortcutTracker(super_max_tap_s=1.25)
        # Ctrl (29) held before Super -> not a bare Super tap
        self.assertIsNone(tracker.process_key(29, 1, 1.00))
        self.assertIsNone(tracker.process_key(125, 1, 1.05))
        self.assertIsNone(tracker.process_key(125, 0, 1.15))
        self.assertIsNone(tracker.process_key(29, 0, 1.20))

        # Super held too long (> 1.25s) -> canceled
        self.assertIsNone(tracker.process_key(125, 1, 5.00))
        self.assertIsNone(tracker.process_key(125, 0, 6.50))

        # Alt + Home still triggers Guide toggle
        self.assertIsNone(tracker.process_key(56, 1, 10.00))
        self.assertEqual(tracker.process_key(102, 1, 10.05), "guide_toggle")
        self.assertIsNone(tracker.process_key(102, 0, 10.10))
        self.assertIsNone(tracker.process_key(56, 0, 10.15))

        # Reset clears held state cleanly
        self.assertIsNone(tracker.process_key(125, 1, 12.00))
        tracker.reset()
        self.assertFalse(tracker.super_solo_pending)
        self.assertEqual(tracker.held, set())
        self.assertIsNone(tracker.process_key(125, 0, 12.10))

    def test_native_shell_and_bridge_wire_super_key_deduped(self) -> None:
        qml = _MAIN_QML_PATH.read_text(encoding="utf-8")
        py = _MAIN_PY_PATH.read_text(encoding="utf-8")
        client_py = _LIB_CLIENT_PATH.read_text(encoding="utf-8")

        for token in (
            "Qt.Key_Meta",
            "Qt.Key_Super_L",
            "Qt.Key_Super_R",
            "Keys.onReleased",
            "metaSoloPending",
            "toggleGuideFromKeyboard",
            "bridge.toggleGuideAuthoritative()",
            "onActiveChanged",
        ):
            self.assertIn(token, qml)
        self.assertNotIn("Qt5Compat", qml)
        self.assertNotIn("QtQuick.Effects", qml)

        self.assertIn("def toggleGuideAuthoritative(self)", py)
        self.assertIn("self._last_guide_sync_ts", py)
        self.assertIn("def toggle_guide_layer(self", client_py)
        self.assertIn("/api/system/guide-toggle", client_py)

    def test_web_ui_and_labwc_session_wire_super_key_tap(self) -> None:
        app_js = _APP_JS_PATH.read_text(encoding="utf-8")
        session_sh = _SESSION_PATH.read_text(encoding="utf-8")

        for token in (
            "function isSuperKeyEvent(e)",
            "function requestAuthoritativeGuideToggle()",
            "metaSoloPending",
            "lastGuideSyncAt",
            'e.key === "Meta"',
            'e.key === "OS"',
            'e.code === "MetaLeft"',
            'e.code === "MetaRight"',
        ):
            self.assertIn(token, app_js)

        self.assertIn('<keybind key="Super_L">', session_sh)
        self.assertIn('<keybind key="Super_R">', session_sh)
        self.assertIn('key="Super_L"', session_sh)


if __name__ == "__main__":
    unittest.main()
