"""Unit tests for v0.7.37 Quick Guide zero-flash Wayland transitions, controller freeze prevention, and startup repair checks."""

from __future__ import annotations

import importlib.util
import json
import os
import queue
import socket
import tempfile
import threading
import unittest
from pathlib import Path


_TMP_HOME = tempfile.TemporaryDirectory(prefix="buildslate-de-v0737-test-")
os.environ["HOME"] = _TMP_HOME.name
os.environ["XDG_CONFIG_HOME"] = os.path.join(_TMP_HOME.name, ".config")
os.environ["XDG_RUNTIME_DIR"] = os.path.join(_TMP_HOME.name, "run")
os.makedirs(os.environ["XDG_CONFIG_HOME"], exist_ok=True)
os.makedirs(os.environ["XDG_RUNTIME_DIR"], exist_ok=True)

_REPO_ROOT = Path(__file__).resolve().parents[2]
_LAUNCHER_PATH = _REPO_ROOT / "buildslate-de" / "launcher.py"
_SHELL_PATH = _REPO_ROOT / "buildslate-de" / "session" / "buildslate-de-shell.py"
_OVERLAY_PATH = _REPO_ROOT / "buildslate-de" / "session" / "buildslate-de-overlay.py"


def _load_mod(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


launcher = _load_mod("buildslate_launcher_v0737", _LAUNCHER_PATH)
shell_mod = _load_mod("buildslate_shell_v0737", _SHELL_PATH)
overlay_mod = _load_mod("buildslate_overlay_v0737", _OVERLAY_PATH)


class _DummyProc:
    def __init__(self, alive: bool = True) -> None:
        self._alive = alive
        self.pid = 999999

    def poll(self):
        return None if self._alive else 0


class TestV0737GuideFlashAndInputFreeze(unittest.TestCase):
    def setUp(self) -> None:
        launcher.DRY_LAUNCH = True
        with launcher._active_lock:
            launcher._BRIDGE_STATE["guideOpen"] = False
            launcher._ACTIVE_RUNS.clear()
        launcher._GUIDE_LAST_TOGGLE_TS = 0.0
        bridge = launcher._INPUT_SERVICE_BRIDGE
        with bridge._lock:
            bridge._owner = "launcher"
            bridge._guide_open = False
            bridge._last_guide_open = False
            bridge._game_running = False
            bridge._last_game_running = False
            bridge._connected = False
            bridge._sock = None
        with bridge._sse_lock:
            bridge._sse_clients.clear()

    def test_version_is_v0_7_37(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.37")

    def test_overlay_keyboard_mode_never_uses_exclusive_seat_grab(self) -> None:
        self.assertEqual(overlay_mod.plan_guide_layer_keyboard_mode(True), "ON_DEMAND")
        self.assertEqual(overlay_mod.plan_guide_layer_keyboard_mode(False), "NONE")
        src = _OVERLAY_PATH.read_text(encoding="utf-8")
        self.assertNotIn("KeyboardMode.EXCLUSIVE", src)

    def test_shell_raise_plan_avoids_redundant_wayland_fullscreen_bounce(self) -> None:
        already_fs = shell_mod._plan_shell_raise_action(
            was_minimized=False, currently_fullscreen=True, want_fullscreen=True, is_wayland=True
        )
        self.assertFalse(already_fs["remap_wayland"])
        self.assertFalse(already_fs["apply_fullscreen"])

        was_min = shell_mod._plan_shell_raise_action(
            was_minimized=True, currently_fullscreen=False, want_fullscreen=True, is_wayland=True
        )
        self.assertTrue(was_min["remap_wayland"])
        self.assertTrue(was_min["apply_fullscreen"])

    def test_guide_wm_transition_plan_prevents_home_and_native_flashes(self) -> None:
        native_open = launcher._plan_guide_wm_transition(
            next_open=True, native_layer=True, resume_game=True, has_active_session=False, has_last_fg=False
        )
        self.assertIsNone(native_open["set_layer"])
        self.assertTrue(native_open["sync_overlay"])
        self.assertFalse(native_open["minimize_steam"])

        native_close_home = launcher._plan_guide_wm_transition(
            next_open=False, native_layer=True, resume_game=True, has_active_session=False, has_last_fg=False
        )
        self.assertIsNone(native_close_home["set_layer"])
        self.assertFalse(native_close_home["focus_launcher"])
        self.assertTrue(native_close_home["signal_overlay_hide"])

        fallback_close_home = launcher._plan_guide_wm_transition(
            next_open=False, native_layer=False, resume_game=True, has_active_session=False, has_last_fg=False
        )
        self.assertIsNone(fallback_close_home["set_layer"])
        self.assertTrue(fallback_close_home["focus_launcher"])

    def test_kwin_layer_script_guards_redundant_fullscreen_and_keep_above_writes(self) -> None:
        js = launcher._build_kwin_launcher_layer_script([1234], keep_above=True, focus=True, minimize=False)
        self.assertIn("if (!w.fullScreen) w.fullScreen = true;", js)
        self.assertIn("if (Boolean(w.keepAbove) !== Boolean(ka)) w.keepAbove = ka;", js)
        self.assertIn("quick guide overlay", js)
        self.assertNotIn("w.keepAbove = false; } w.keepAbove = ka", js)

    def test_overlay_windows_are_excluded_from_foreground_capture(self) -> None:
        self.assertTrue(launcher._is_internal_overlay_window_meta(title="BuildSlateDE Quick Guide Overlay"))
        self.assertTrue(launcher._is_internal_overlay_window_meta(res_class="org.buildslatede.overlay"))
        orig_get_active = launcher._get_active_desktop_window
        launcher._LAST_FOREGROUND_WIN = None
        launcher._get_active_desktop_window = lambda: {"pid": 4321, "title": "BuildSlateDE Quick Guide Overlay", "cls": "org.buildslatede.overlay"}
        try:
            self.assertIsNone(launcher._capture_foreground_before_guide())
            self.assertIsNone(launcher._LAST_FOREGROUND_WIN)
        finally:
            launcher._get_active_desktop_window = orig_get_active

    def test_bridge_send_command_is_thread_safe_and_handles_blocking_io(self) -> None:
        s_cli, s_srv = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        s_cli.setblocking(False)
        s_srv.settimeout(2.0)
        bridge = launcher._INPUT_SERVICE_BRIDGE
        with bridge._lock:
            bridge._sock = s_cli
            bridge._connected = True
        try:
            errors = []

            def _sender(idx: int) -> None:
                try:
                    ok = bridge.send_command({"cmd": "set_owner", "owner": "guide_bar", "seq": idx})
                    if not ok:
                        errors.append(f"send {idx} failed")
                except Exception as exc:
                    errors.append(str(exc))

            threads = [threading.Thread(target=_sender, args=(i,)) for i in range(25)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=2.0)
            self.assertEqual(errors, [])

            raw = bytearray()
            while len(raw.splitlines()) < 25:
                chunk = s_srv.recv(4096)
                if not chunk:
                    break
                raw.extend(chunk)
            parsed = [json.loads(line.decode("utf-8")) for line in bytes(raw).splitlines()]
            self.assertEqual(len(parsed), 25)
            self.assertEqual({p["seq"] for p in parsed}, set(range(25)))
        finally:
            with bridge._lock:
                bridge._sock = None
                bridge._connected = False
            s_cli.close()
            s_srv.close()

    def test_stale_game_owner_self_heals_back_to_launcher_when_no_game_running(self) -> None:
        s_cli, s_srv = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        s_cli.setblocking(False)
        s_srv.settimeout(1.0)
        bridge = launcher._INPUT_SERVICE_BRIDGE
        cid, q_launcher = bridge.register_sse(role="launcher")
        with bridge._lock:
            bridge._sock = s_cli
            bridge._connected = True
            bridge._owner = "game"
            bridge._game_running = False
            bridge._last_game_running = False
            bridge._guide_open = False
            bridge._last_guide_open = False
        try:
            bridge.sync_game_state(running_hint=False)
            with bridge._lock:
                self.assertEqual(bridge._owner, "launcher")
            self.assertEqual(bridge._action_target_roles(), {"launcher"})
        finally:
            bridge.unregister_sse(cid)
            with bridge._lock:
                bridge._sock = None
                bridge._connected = False
            s_cli.close()
            s_srv.close()

    def test_reply_event_reconciles_owner_even_without_devices_key(self) -> None:
        bridge = launcher._INPUT_SERVICE_BRIDGE
        with bridge._lock:
            bridge._owner = "game"
            bridge._guide_open = True
            bridge._last_guide_open = True
        bridge._handle_event({"type": "reply", "ok": True, "data": {"owner": "launcher", "grabbed": True}})
        with bridge._lock:
            self.assertEqual(bridge._owner, "launcher")
            self.assertFalse(bridge._guide_open)

    def test_startup_health_rejects_outdated_installed_input_package_and_disallows_silent_restart(self) -> None:
        outdated_pkg = launcher._evaluate_input_self_check_health({
            "daemonRunning": True,
            "daemonVersion": "0.7.37",
            "installedVersion": "0.7.36",
            "checks": [
                {"id": "service", "status": "ok"},
                {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                {"id": "controllers", "status": "ok"},
            ],
        }, expected_version="0.7.37")
        self.assertFalse(outdated_pkg["healthy"])
        self.assertFalse(outdated_pkg["installed_version_ok"])
        self.assertFalse(outdated_pkg["can_silent_restart"])


if __name__ == "__main__":
    unittest.main()
