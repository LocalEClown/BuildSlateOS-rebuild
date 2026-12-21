"""Unit tests for v0.7.36 startup input repair reliability and Quick Guide controller freeze fixes."""

from __future__ import annotations

import importlib.util
import os
import tempfile
import time
import unittest
from pathlib import Path


_TMP_HOME = tempfile.TemporaryDirectory(prefix="buildslate-de-v0736-test-")
os.environ["HOME"] = _TMP_HOME.name
os.environ["XDG_CONFIG_HOME"] = os.path.join(_TMP_HOME.name, ".config")
os.environ["XDG_RUNTIME_DIR"] = os.path.join(_TMP_HOME.name, "run")
os.makedirs(os.environ["XDG_CONFIG_HOME"], exist_ok=True)
os.makedirs(os.environ["XDG_RUNTIME_DIR"], exist_ok=True)

_REPO_ROOT = Path(__file__).resolve().parents[2]
_LAUNCHER_PATH = _REPO_ROOT / "buildslate-de" / "launcher.py"
_INSTALL_GUI_PATH = _REPO_ROOT / "buildslate-input" / "install-gui.py"

_LSPEC = importlib.util.spec_from_file_location("buildslate_launcher_v0736", str(_LAUNCHER_PATH))
launcher = importlib.util.module_from_spec(_LSPEC)
assert _LSPEC and _LSPEC.loader
_LSPEC.loader.exec_module(launcher)

_IGSPEC = importlib.util.spec_from_file_location("buildslate_install_gui_v0736", str(_INSTALL_GUI_PATH))
install_gui = importlib.util.module_from_spec(_IGSPEC)
assert _IGSPEC and _IGSPEC.loader
_IGSPEC.loader.exec_module(install_gui)


class _DummyProc:
    def __init__(self, alive: bool = True) -> None:
        self._alive = alive
        self.pid = 999999

    def poll(self):
        return None if self._alive else 0


class TestV0736GuideAndStartupRepair(unittest.TestCase):
    def setUp(self) -> None:
        launcher.DRY_LAUNCH = True
        with launcher._active_lock:
            launcher._BRIDGE_STATE["guideOpen"] = False
        launcher._GUIDE_LAST_TOGGLE_TS = 0.0
        bridge = launcher._INPUT_SERVICE_BRIDGE
        with bridge._lock:
            bridge._owner = "launcher"
            bridge._guide_open = False
            bridge._last_guide_open = False
            bridge._game_running = False
            bridge._connected = False
        with bridge._sse_lock:
            bridge._sse_clients.clear()
        with launcher._INPUT_REPAIR_LOCK:
            launcher._INPUT_REPAIR_STATUS.update({
                "checking": False,
                "loading": False,
                "done": False,
                "ok": True,
                "repaired": False,
                "needsAttention": False,
                "stage": "idle",
                "message": "",
            })

    def test_pkexec_failure_classification_distinguishes_missing_polkit_agent_from_cancel(self) -> None:
        no_agent = install_gui._classify_pkexec_failure(
            127,
            "",
            "Error executing command as another user: No authentication agent found.",
        )
        self.assertTrue(no_agent["noAuthAgent"])
        self.assertFalse(no_agent["cancelled"])

        cancelled = install_gui._classify_pkexec_failure(
            126,
            "",
            "Error executing command as another user: Request dismissed",
        )
        self.assertFalse(cancelled["noAuthAgent"])
        self.assertTrue(cancelled["cancelled"])

    def test_evaluate_input_self_check_health_detects_unreadable_controllers_and_stale_daemon(self) -> None:
        unreadable = launcher._evaluate_input_self_check_health({
            "daemonRunning": True,
            "daemonVersion": launcher.VERSION,
            "checks": [
                {"id": "service", "status": "ok"},
                {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                {"id": "controllers", "status": "error"},
            ],
        })
        self.assertFalse(unreadable["healthy"])
        self.assertFalse(unreadable["controllers_ok"])
        self.assertFalse(unreadable["can_silent_restart"])

        stale_ver = launcher._evaluate_input_self_check_health({
            "daemonRunning": True,
            "daemonVersion": "0.7.35",
            "checks": [
                {"id": "service", "status": "ok"},
                {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                {"id": "controllers", "status": "ok"},
            ],
        }, expected_version=launcher.VERSION)
        self.assertFalse(stale_ver["healthy"])
        self.assertFalse(stale_ver["version_ok"])
        self.assertTrue(stale_ver["can_silent_restart"])

    def test_startup_repair_waits_for_polkit_and_retries_on_no_auth_agent(self) -> None:
        orig_platform = launcher.sys.platform
        orig_self_check = launcher._run_input_self_check
        orig_install = launcher._install_or_uninstall_input_service
        orig_wait = launcher._wait_for_polkit_agent_ready
        orig_sleep = launcher.time.sleep
        wait_calls = []
        attempts = []

        def fake_self_check():
            return {
                "daemonRunning": False,
                "checks": [
                    {"id": "service", "status": "error"},
                    {"id": "uinput_permissions", "status": "error", "uinputWritable": False},
                ],
            }

        def fake_install(uninstall=False):
            attempts.append(uninstall)
            if len(attempts) == 1:
                return False, {"ok": False, "noAuthAgent": True, "error": "No authentication agent found."}
            return True, {
                "ok": True,
                "selfCheck": {
                    "daemonRunning": True,
                    "daemonVersion": launcher.VERSION,
                    "checks": [
                        {"id": "service", "status": "ok"},
                        {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                        {"id": "controllers", "status": "ok"},
                    ],
                },
            }

        try:
            launcher.sys.platform = "linux"
            launcher.DRY_LAUNCH = False
            launcher._run_input_self_check = fake_self_check
            launcher._install_or_uninstall_input_service = fake_install
            launcher._wait_for_polkit_agent_ready = lambda timeout_s=10.0: (wait_calls.append(timeout_s) or True)
            launcher.time.sleep = lambda _s: None

            launcher._start_input_service_repair_async()
            deadline = time.monotonic() + 2.0
            st = launcher._get_input_repair_status()
            while not st.get("done") and time.monotonic() < deadline:
                orig_sleep(0.02)
                st = launcher._get_input_repair_status()

            self.assertTrue(st.get("done"))
            self.assertTrue(st.get("ok"))
            self.assertTrue(st.get("repaired"))
            self.assertEqual(len(attempts), 2)
            self.assertGreaterEqual(len(wait_calls), 2)
        finally:
            launcher.sys.platform = orig_platform
            launcher._run_input_self_check = orig_self_check
            launcher._install_or_uninstall_input_service = orig_install
            launcher._wait_for_polkit_agent_ready = orig_wait
            launcher.time.sleep = orig_sleep

    def test_effective_native_guide_layer_requires_connected_guide_sse_client(self) -> None:
        orig_layer = launcher._OVERLAY_GUIDE_LAYER
        orig_proc = launcher._OVERLAY_HOST_PROC
        bridge = launcher._INPUT_SERVICE_BRIDGE
        try:
            launcher._OVERLAY_GUIDE_LAYER = True
            launcher._OVERLAY_HOST_PROC = _DummyProc(alive=True)

            # Without a connected guide SSE client, effective native guide layer MUST be False
            self.assertFalse(launcher._effective_native_guide_layer())
            self.assertFalse(bridge.state_snapshot()["nativeGuideLayer"])

            bridge.set_guide_open(True)
            self.assertEqual(bridge._action_target_roles(), {"launcher"})

            # Once guide SSE client connects, effective native guide layer becomes True and receives actions
            cid_g, _q_g = bridge.register_sse(role="guide")
            try:
                self.assertTrue(launcher._effective_native_guide_layer())
                self.assertTrue(bridge.state_snapshot()["nativeGuideLayer"])
                self.assertEqual(bridge._action_target_roles(), {"guide"})
            finally:
                bridge.unregister_sse(cid_g)

            # After disconnect, seamlessly falls back to launcher
            self.assertFalse(launcher._effective_native_guide_layer())
            self.assertEqual(bridge._action_target_roles(), {"launcher"})
        finally:
            launcher._OVERLAY_GUIDE_LAYER = orig_layer
            launcher._OVERLAY_HOST_PROC = orig_proc

    def test_set_guide_open_false_in_launcher_keeps_owner_without_release_owner_flap(self) -> None:
        bridge = launcher._INPUT_SERVICE_BRIDGE
        sent_cmds = []
        orig_send = bridge.send_command
        try:
            bridge.send_command = lambda payload: (sent_cmds.append(dict(payload)) or True)
            with bridge._lock:
                bridge._connected = True
                bridge._game_running = False

            bridge.set_guide_open(True)
            bridge.set_guide_open(False, resume_game=True)
            self.assertEqual(sent_cmds[-1].get("cmd"), "set_owner")
            self.assertEqual(sent_cmds[-1].get("owner"), "launcher")

            # When a game IS running, closing Guide with resume_game=True releases back to game
            with bridge._lock:
                bridge._game_running = True
            bridge.set_guide_open(True)
            bridge.set_guide_open(False, resume_game=True)
            self.assertEqual(sent_cmds[-1].get("cmd"), "release_owner")
        finally:
            bridge.send_command = orig_send

    def test_sync_runtime_state_auto_closes_guide_when_zero_sse_clients_connected(self) -> None:
        bridge = launcher._INPUT_SERVICE_BRIDGE
        with launcher._active_lock:
            launcher._BRIDGE_STATE["guideOpen"] = True
        with bridge._lock:
            bridge._guide_open = True
            bridge._last_guide_open = True
            bridge._owner = "guide_bar"
            bridge._last_prune_ts = time.monotonic()

        bridge._sync_runtime_state()
        with launcher._active_lock:
            self.assertFalse(launcher._BRIDGE_STATE["guideOpen"])
        self.assertFalse(bridge._last_guide_open)
        self.assertEqual(bridge._owner, "launcher")

    def test_long_press_guide_toggles_quick_guide(self) -> None:
        bridge = launcher._INPUT_SERVICE_BRIDGE
        launcher._GUIDE_LAST_TOGGLE_TS = 0.0
        bridge._handle_event({"type": "long_press", "action": "guide", "held_ms": 950})
        with launcher._active_lock:
            self.assertTrue(launcher._BRIDGE_STATE["guideOpen"])

    def test_systemd_unit_and_update_scripts_hardening(self) -> None:
        unit_txt = (_REPO_ROOT / "buildslate-input" / "systemd" / "buildslate-input.service").read_text(encoding="utf-8")
        self.assertNotIn("PartOf=graphical-session.target", unit_txt)

        install_de = (_REPO_ROOT / "buildslate-de" / "install-de.sh").read_text(encoding="utf-8")
        update_de = (_REPO_ROOT / "buildslate-de" / "update-de.sh").read_text(encoding="utf-8")
        self.assertIn("DBUS_SESSION_BUS_ADDRESS", install_de)
        self.assertIn("DBUS_SESSION_BUS_ADDRESS", update_de)


if __name__ == "__main__":
    unittest.main()
