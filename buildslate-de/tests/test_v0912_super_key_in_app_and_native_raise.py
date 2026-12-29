"""Unit tests for v0.9.12: Windows/Super key opening Quick Guide inside apps & games
and reliably raising/minimizing the Native Qt6 Shell window above fullscreen apps.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest

_REPO_ROOT = Path(__file__).resolve().parent.parent
_WORKSPACE_ROOT = _REPO_ROOT.parent
_LAUNCHER_PATH = _REPO_ROOT / "launcher.py"
_MAIN_PY_PATH = _REPO_ROOT / "native" / "ui" / "shell" / "main.py"
_MAIN_QML_PATH = _REPO_ROOT / "native" / "ui" / "shell" / "Main.qml"
_UDEV_RULES_PATH = _WORKSPACE_ROOT / "buildslate-input" / "udev" / "70-buildslate-input.rules"
_INPUT_INSTALL_PATH = _WORKSPACE_ROOT / "buildslate-input" / "install-input-system.sh"
_EVDEV_READER_PATH = _WORKSPACE_ROOT / "buildslate-input" / "buildslate_input" / "evdev_reader.py"

_SPEC = importlib.util.spec_from_file_location("buildslate_launcher_v0912", str(_LAUNCHER_PATH))
assert _SPEC and _SPEC.loader
launcher = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(launcher)


class TestV0912SuperKeyInAppAndNativeRaise(unittest.TestCase):
    def test_version_is_0912(self) -> None:
        self.assertEqual(launcher.VERSION, "0.9.25")

    def test_stale_missed_key_release_never_permanently_blocks_super_tap(self) -> None:
        tracker = launcher._KeyboardShortcutTracker(super_max_tap_s=1.25, stale_key_s=4.0)
        # Simulate a key-down (e.g. 'W' = 17) whose release was missed while switching windows
        self.assertIsNone(tracker.process_key(17, 1, 1.00))
        # Immediately pressing Super while W is legitimately held still does NOT fire bare Super
        self.assertIsNone(tracker.process_key(125, 1, 1.50))
        self.assertIsNone(tracker.process_key(125, 0, 1.60))

        # After stale_key_s elapses without any repeat/release, W auto-expires so Super works cleanly again
        self.assertIsNone(tracker.process_key(125, 1, 10.00))
        self.assertEqual(tracker.process_key(125, 0, 10.12), "guide_toggle")

    def test_native_shell_window_metadata_and_kwin_script_recognized(self) -> None:
        self.assertTrue(launcher._is_launcher_window_meta(title="BuildSlateOS"))
        self.assertTrue(launcher._is_launcher_window_meta(title="BuildSlateOS Native"))
        self.assertTrue(launcher._is_launcher_window_meta(res_class="org.buildslatede.shell"))
        self.assertTrue(launcher._is_launcher_window_meta(res_class="buildslate-native-shell"))
        self.assertTrue(launcher._is_launcher_window_meta(pid=4242, title="Window", launcher_pids={4242}))

        # Regular apps/games and internal overlay HUD must NOT match as the main launcher shell
        self.assertFalse(launcher._is_launcher_window_meta(title="Firefox", res_class="firefox"))
        self.assertFalse(launcher._is_launcher_window_meta(title="Hades", res_class="steam_app_1145360"))
        self.assertFalse(launcher._is_launcher_window_meta(title="Performance HUD", res_class="org.buildslatede.overlay"))

        js = launcher._build_kwin_launcher_layer_script([4242], keep_above=True, focus=True, minimize=False)
        self.assertIn("buildslateos", js)
        self.assertIn("buildslate-native", js)
        self.assertIn("org.buildslatede", js)
        self.assertIn("4242", js)

    def test_launcher_tracks_and_signals_native_shell_proc(self) -> None:
        src = _LAUNCHER_PATH.read_text(encoding="utf-8")
        self.assertIn("native/ui/shell/main.py", src)
        self.assertIn("buildslate-native-shell", src)
        self.assertIn("os.kill(_NATIVE_SHELL_PROC.pid, sig)", src)
        self.assertIn("EV_SYN / SYN_DROPPED", src)

    def test_udev_and_installer_grant_read_only_keyboard_uaccess_without_grabbing(self) -> None:
        rules = _UDEV_RULES_PATH.read_text(encoding="utf-8")
        self.assertIn('ENV{ID_INPUT_KEYBOARD}=="1", MODE="0660", GROUP="input", TAG+="uaccess"', rules)

        install_sh = _INPUT_INSTALL_PATH.read_text(encoding="utf-8")
        self.assertIn("ID_INPUT_KEYBOARD=1", install_sh)
        self.assertIn('setfacl -m "u:${TARGET_USER}:r"', install_sh)

        # Ensure buildslate-input NEVER grabs typing keyboards
        evdev_py = _EVDEV_READER_PATH.read_text(encoding="utf-8")
        self.assertIn('if dev.role not in ("gamepad", "guide_companion"):', evdev_py)

    def test_native_shell_main_py_and_qml_handle_app_id_and_window_raise(self) -> None:
        py = _MAIN_PY_PATH.read_text(encoding="utf-8")
        self.assertIn('setDesktopFileName("org.buildslatede.shell")', py)
        self.assertIn("windowRaiseRequested = Signal()", py)
        self.assertIn("windowMinimizeRequested = Signal()", py)
        self.assertIn("signal.SIGUSR1", py)
        self.assertIn("signal.SIGUSR2", py)
        self.assertIn("QSocketNotifier", py)

        qml = _MAIN_QML_PATH.read_text(encoding="utf-8")
        self.assertIn("function onWindowRaiseRequested()", qml)
        self.assertIn("function onWindowMinimizeRequested()", qml)
        self.assertIn("win.showFullScreen()", qml)
        self.assertIn("win.raise()", qml)
        self.assertIn("win.requestActivate()", qml)
        self.assertIn("keyRoot.forceActiveFocus()", qml)


if __name__ == "__main__":
    unittest.main()
