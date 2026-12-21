"""Unit tests for v0.7.35 Guide-toggle non-blocking execution, SSE supersede, and startup input self-check."""

from __future__ import annotations

import importlib.util
import os
import queue
import tempfile
import threading
import time
import unittest


_TMP_HOME = tempfile.TemporaryDirectory(prefix="buildslate-de-test-")
os.environ["HOME"] = _TMP_HOME.name
os.environ["XDG_CONFIG_HOME"] = os.path.join(_TMP_HOME.name, ".config")
os.environ["XDG_RUNTIME_DIR"] = os.path.join(_TMP_HOME.name, "run")
os.makedirs(os.environ["XDG_CONFIG_HOME"], exist_ok=True)
os.makedirs(os.environ["XDG_RUNTIME_DIR"], exist_ok=True)

_LAUNCHER_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "launcher.py",
)
_SPEC = importlib.util.spec_from_file_location("buildslate_launcher_under_test", _LAUNCHER_PATH)
launcher = importlib.util.module_from_spec(_SPEC)
assert _SPEC and _SPEC.loader
_SPEC.loader.exec_module(launcher)


class TestV0735GuideAndStartupRepair(unittest.TestCase):
    def setUp(self) -> None:
        launcher.DRY_LAUNCH = True
        with launcher._active_lock:
            launcher._BRIDGE_STATE["guideOpen"] = False
        launcher._GUIDE_LAST_TOGGLE_TS = 0.0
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

    def test_version_is_v0_7_38(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.38")

    def test_register_sse_guide_supersedes_stale_guide_stream(self) -> None:
        cid_launcher, q_launcher = launcher._INPUT_SERVICE_BRIDGE.register_sse(role="launcher")
        cid_old_guide, q_old_guide = launcher._INPUT_SERVICE_BRIDGE.register_sse(role="guide")
        cid_new_guide, q_new_guide = launcher._INPUT_SERVICE_BRIDGE.register_sse(role="guide")
        try:
            closed_msg = q_old_guide.get(timeout=0.5)
            self.assertEqual(closed_msg.get("event"), "__close__")
            # Launcher receives state notifications when guide SSE attaches (never __close__)
            launcher_ev = q_launcher.get(timeout=0.5)
            self.assertEqual(launcher_ev.get("event"), "state")
            with self.assertRaises(queue.Empty):
                q_new_guide.get_nowait()
        finally:
            launcher._INPUT_SERVICE_BRIDGE.unregister_sse(cid_launcher)
            launcher._INPUT_SERVICE_BRIDGE.unregister_sse(cid_old_guide)
            launcher._INPUT_SERVICE_BRIDGE.unregister_sse(cid_new_guide)

    def test_trigger_global_guide_toggle_is_non_blocking_when_wm_stalls(self) -> None:
        orig_dry = launcher.DRY_LAUNCH
        orig_cap = launcher._capture_foreground_before_guide
        orig_layer = launcher._set_launcher_layer
        orig_min_steam = launcher._minimize_steam_windows
        orig_overlay_layer = launcher._OVERLAY_GUIDE_LAYER

        orig_probe_done = launcher._OVERLAY_PROBE_DONE
        wm_started = threading.Event()
        wm_release = threading.Event()

        def slow_wm():
            wm_started.set()
            wm_release.wait(timeout=2.0)

        cid, sse_q = launcher._INPUT_SERVICE_BRIDGE.register_sse(role="launcher")
        try:
            launcher.DRY_LAUNCH = False
            launcher._OVERLAY_PROBE_DONE = True
            launcher._OVERLAY_GUIDE_LAYER = False
            launcher._capture_foreground_before_guide = slow_wm
            launcher._minimize_steam_windows = lambda: None
            launcher._set_launcher_layer = lambda **kwargs: None

            t0 = time.monotonic()
            next_open, _ = launcher._trigger_global_guide_toggle(force_open=True, debounce_s=0.0, block_wm=False)
            elapsed = time.monotonic() - t0

            self.assertTrue(next_open)
            self.assertLess(elapsed, 0.15)
            self.assertTrue(wm_started.wait(timeout=1.0))

            events = []
            deadline = time.monotonic() + 0.8
            while time.monotonic() < deadline and not any(e.get("event") == "guide_sync" for e in events):
                events.append(sse_q.get(timeout=0.5))
            state_evs = [e for e in events if e.get("event") == "state"]
            guide_evs = [e for e in events if e.get("event") == "guide_sync"]
            self.assertTrue(state_evs)
            self.assertEqual(state_evs[-1]["data"]["owner"], "guide_bar")
            self.assertTrue(guide_evs)
            self.assertTrue(guide_evs[-1]["data"]["guideOpen"])
        finally:
            wm_release.set()
            launcher.DRY_LAUNCH = orig_dry
            launcher._OVERLAY_PROBE_DONE = orig_probe_done
            launcher._OVERLAY_GUIDE_LAYER = orig_overlay_layer
            launcher._capture_foreground_before_guide = orig_cap
            launcher._minimize_steam_windows = orig_min_steam
            launcher._set_launcher_layer = orig_layer
            launcher._INPUT_SERVICE_BRIDGE.unregister_sse(cid)

    def test_sync_runtime_state_resets_guide_when_native_overlay_dies(self) -> None:
        orig_dry = launcher.DRY_LAUNCH
        orig_overlay_layer = launcher._OVERLAY_GUIDE_LAYER
        orig_proc = launcher._OVERLAY_HOST_PROC
        bridge = launcher._INPUT_SERVICE_BRIDGE
        orig_guide_open = bridge._last_guide_open
        try:
            launcher.DRY_LAUNCH = False
            launcher._OVERLAY_GUIDE_LAYER = True
            launcher._OVERLAY_HOST_PROC = None
            with launcher._active_lock:
                launcher._BRIDGE_STATE["guideOpen"] = True
            bridge._last_guide_open = True
            bridge._last_prune_ts = time.monotonic()

            bridge._sync_runtime_state()
            with launcher._active_lock:
                self.assertFalse(launcher._BRIDGE_STATE["guideOpen"])
            self.assertFalse(bridge._last_guide_open)
        finally:
            launcher.DRY_LAUNCH = orig_dry
            launcher._OVERLAY_GUIDE_LAYER = orig_overlay_layer
            launcher._OVERLAY_HOST_PROC = orig_proc
            bridge._last_guide_open = orig_guide_open

    def test_startup_repair_skips_installer_when_already_healthy(self) -> None:
        orig_platform = launcher.sys.platform
        orig_self_check = launcher._run_input_self_check
        orig_install = launcher._install_or_uninstall_input_service
        install_calls = []

        def fake_self_check():
            return {
                "daemonRunning": True,
                "checks": [
                    {"id": "service", "status": "ok"},
                    {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                ],
            }

        def fake_install(uninstall=False):
            install_calls.append(uninstall)
            return True, {}

        try:
            launcher.sys.platform = "linux"
            launcher._run_input_self_check = fake_self_check
            launcher._install_or_uninstall_input_service = fake_install
            launcher.DRY_LAUNCH = False

            launcher._start_input_service_repair_async()
            deadline = time.monotonic() + 3.0
            st = launcher._get_input_repair_status()
            while not st.get("done") and time.monotonic() < deadline:
                time.sleep(0.05)
                st = launcher._get_input_repair_status()

            self.assertTrue(st.get("done"))
            self.assertTrue(st.get("ok"))
            self.assertFalse(st.get("repaired"))
            self.assertEqual(st.get("message"), "Controller Input Ready")
            self.assertEqual(install_calls, [])
        finally:
            launcher.sys.platform = orig_platform
            launcher._run_input_self_check = orig_self_check
            launcher._install_or_uninstall_input_service = orig_install

    def test_startup_repair_invokes_installer_when_permissions_fail(self) -> None:
        orig_platform = launcher.sys.platform
        orig_self_check = launcher._run_input_self_check
        orig_install = launcher._install_or_uninstall_input_service
        install_calls = []

        def fake_self_check():
            return {
                "daemonRunning": False,
                "checks": [
                    {"id": "service", "status": "error"},
                    {"id": "uinput_permissions", "status": "error", "uinputWritable": False},
                ],
            }

        def fake_install(uninstall=False):
            install_calls.append(uninstall)
            return True, {
                "selfCheck": {
                    "daemonRunning": True,
                    "checks": [
                        {"id": "service", "status": "ok"},
                        {"id": "uinput_permissions", "status": "ok", "uinputWritable": True},
                    ],
                }
            }

        orig_wait_polkit = launcher._wait_for_polkit_agent_ready
        try:
            launcher.sys.platform = "linux"
            launcher._run_input_self_check = fake_self_check
            launcher._install_or_uninstall_input_service = fake_install
            launcher._wait_for_polkit_agent_ready = lambda timeout_s=10.0: True
            launcher.DRY_LAUNCH = False

            launcher._start_input_service_repair_async()
            deadline = time.monotonic() + 3.0
            st = launcher._get_input_repair_status()
            while not st.get("done") and time.monotonic() < deadline:
                time.sleep(0.05)
                st = launcher._get_input_repair_status()

            self.assertTrue(st.get("done"))
            self.assertTrue(st.get("ok"))
            self.assertTrue(st.get("repaired"))
            self.assertEqual(st.get("message"), "Controller Input Repaired")
            self.assertEqual(install_calls, [False])
        finally:
            launcher.sys.platform = orig_platform
            launcher._run_input_self_check = orig_self_check
            launcher._install_or_uninstall_input_service = orig_install
            launcher._wait_for_polkit_agent_ready = orig_wait_polkit


if __name__ == "__main__":
    unittest.main()
