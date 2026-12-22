"""Unit tests for v0.7.39 Step 4A-1: systemd scopes, unified Close/Force Quit, honest crash detection, red dots, and shared Chromium profile warnings."""
from __future__ import annotations

import importlib.util
import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
LAUNCHER_PATH = ROOT / "launcher.py"


def _load_launcher():
    spec = importlib.util.spec_from_file_location("launcher_v0739", str(LAUNCHER_PATH))
    mod = importlib.util.module_from_spec(spec)
    sys.modules["launcher_v0739"] = mod
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


launcher = _load_launcher()


class TestV0739Step4A1ScopesAndClose(unittest.TestCase):
    def setUp(self) -> None:
        with launcher._active_lock:
            self._saved_runs = list(launcher._ACTIVE_RUNS)
            self._saved_crashes = list(launcher._RECENT_CRASHES)
            self._saved_prompt = launcher._CLOSE_TIMEOUT_PROMPT
            launcher._ACTIVE_RUNS.clear()
            launcher._RECENT_CRASHES.clear()
            launcher._CLOSE_TIMEOUT_PROMPT = None

    def tearDown(self) -> None:
        with launcher._active_lock:
            launcher._ACTIVE_RUNS[:] = self._saved_runs
            launcher._RECENT_CRASHES[:] = self._saved_crashes
            launcher._CLOSE_TIMEOUT_PROMPT = self._saved_prompt

    def test_version_is_v0_7_39(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.39")

    def test_build_scope_unit_name_format(self) -> None:
        unit = launcher.build_scope_unit_name("app-youtube-tv", "YouTube TV!")
        self.assertTrue(unit.startswith("buildslate-app-"))
        self.assertTrue(unit.endswith(".scope"))
        self.assertNotIn(" ", unit)
        self.assertNotIn("!", unit)

    def test_wrap_argv_with_systemd_scope_and_fallback(self) -> None:
        raw = ["/usr/bin/mpv", "--fs", "video.mp4"]
        wrapped, used = launcher.wrap_argv_with_systemd_scope(raw, "buildslate-app-mpv-abc123.scope", enabled=True)
        self.assertTrue(used)
        self.assertEqual(wrapped[:7], [
            "systemd-run", "--user", "--scope",
            "--unit=buildslate-app-mpv-abc123",
            "--quiet", "--collect", "--",
        ])
        self.assertEqual(wrapped[7:], raw)

        plain, used_plain = launcher.wrap_argv_with_systemd_scope(raw, "buildslate-app-mpv-abc123.scope", enabled=False)
        self.assertFalse(used_plain)
        self.assertEqual(plain, raw)

    def test_is_flatpak_argv(self) -> None:
        ok, app_id = launcher.is_flatpak_argv(["flatpak", "run", "--filesystem=home", "io.github.streetpea.Chiaki4deck"])
        self.assertTrue(ok)
        self.assertEqual(app_id, "io.github.streetpea.Chiaki4deck")
        ok2, app_id2 = launcher.is_flatpak_argv(["/usr/bin/vlc"])
        self.assertFalse(ok2)
        self.assertEqual(app_id2, "")

    def test_scope_kill_unit_refuses_non_buildslate_scopes(self) -> None:
        with mock.patch.object(launcher.subprocess, "run") as m_run:
            self.assertFalse(launcher._scope_kill_unit("plasma-plasmashell.service", sig="SIGKILL"))
            self.assertFalse(launcher._scope_kill_unit("app-org.kde.konsole-123.scope", sig="SIGKILL"))
            m_run.assert_not_called()

    def test_honest_crash_detection_matrix(self) -> None:
        base_entry = {"item_id": "vlc", "title": "VLC", "is_steam": False}
        steam_entry = {"item_id": "steam-440", "title": "TF2", "is_steam": True}

        # Confirmed non-zero / fatal signal on attached non-Steam app -> emit
        self.assertTrue(launcher.should_emit_crash_banner(base_entry, 1, close_requested=False, exit_status_known=True))
        self.assertTrue(launcher.should_emit_crash_banner(base_entry, -11, close_requested=False, exit_status_known=True))

        # Voluntary close -> never emit
        self.assertFalse(launcher.should_emit_crash_banner(base_entry, -15, close_requested=True, exit_status_known=True))
        self.assertFalse(launcher.should_emit_crash_banner(base_entry, 1, close_requested=True, exit_status_known=True))

        # Unknown exit status (detached wrapper / flatpak ps disappearance) -> never emit
        self.assertFalse(launcher.should_emit_crash_banner(base_entry, 1, close_requested=False, exit_status_known=False))
        self.assertFalse(launcher.should_emit_crash_banner(base_entry, None, close_requested=False, exit_status_known=True))

        # Steam launches -> never emit crash banner
        self.assertFalse(launcher.should_emit_crash_banner(steam_entry, 1, close_requested=False, exit_status_known=True))
        self.assertFalse(launcher.should_emit_crash_banner(steam_entry, -9, close_requested=False, exit_status_known=False))

        # Clean exit 0 -> never emit
        self.assertFalse(launcher.should_emit_crash_banner(base_entry, 0, close_requested=False, exit_status_known=True))

    def test_shared_chromium_profile_peer_detection(self) -> None:
        yt = {"id": "web-yt", "title": "YouTube TV", "_url": "https://www.youtube.com/tv"}
        tw = {"id": "web-tw", "title": "Twitch", "_url": "https://www.twitch.tv"}
        luna = {"id": "luna-hub", "title": "Amazon Luna", "_url": "https://luna.amazon.com"}

        self.assertEqual(launcher.resolve_shared_profile_key(yt), "webapp-profile")
        self.assertEqual(launcher.resolve_shared_profile_key(tw), "webapp-profile")
        self.assertEqual(launcher.resolve_shared_profile_key(luna), "cloud-profile-luna")

        runs = [
            {"item_id": "web-yt", "title": "YouTube TV", "shared_profile_key": "webapp-profile"},
            {"item_id": "web-tw", "title": "Twitch", "shared_profile_key": "webapp-profile"},
            {"item_id": "luna-hub", "title": "Amazon Luna", "shared_profile_key": "cloud-profile-luna"},
        ]
        peers = launcher.find_shared_profile_peers(item=yt, active_runs=runs)
        self.assertEqual(len(peers), 1)
        self.assertEqual(peers[0]["title"], "Twitch")
        warn = launcher._shared_profile_warning_text(peers)
        self.assertIn("Twitch", warn)
        self.assertIn("both web apps", warn.lower())

        luna_peers = launcher.find_shared_profile_peers(item=luna, active_runs=runs)
        self.assertEqual(luna_peers, [])

    def test_close_or_kill_item_gentle_timeout_and_force_kill(self) -> None:
        unit = "buildslate-app-stuck-112233.scope"
        with launcher._active_lock:
            launcher._ACTIVE_RUNS.append({
                "pid": 999991,
                "proc": None,
                "type": "app",
                "title": "Stuck App",
                "appid": "",
                "item_id": "stuck-app",
                "track_item_id": "stuck-app",
                "started_at": 1.0,
                "recorded": False,
                "scope_unit": unit,
                "is_steam": False,
                "is_flatpak": False,
                "flatpak_app_id": "",
                "shared_profile_key": "",
                "close_requested": False,
                "exit_status_known": True,
            })

        with mock.patch.object(launcher, "_find_proc_pids_for_query", return_value=(set(), set())), \
             mock.patch.object(launcher, "_scope_kill_unit", return_value=True) as m_kill, \
             mock.patch.object(launcher, "_scope_is_active", return_value=True), \
             mock.patch.object(launcher, "_is_protected_system_pid", return_value=False), \
             mock.patch.object(launcher, "_is_steam_client_pid", return_value=False), \
             mock.patch.object(launcher.shutil, "which", return_value=None), \
             mock.patch.object(launcher.os, "kill"):
            res = launcher.close_or_kill_item(
                {"id": "stuck-app", "title": "Stuck App", "scopeUnit": unit},
                force=False, timeout_s=0.05, reason="test",
            )
            self.assertTrue(res["timedOut"])
            self.assertFalse(res["force"])
            m_kill.assert_called_with(unit, sig="SIGTERM")
            with launcher._active_lock:
                self.assertEqual(len(launcher._ACTIVE_RUNS), 1)
                self.assertTrue(launcher._ACTIVE_RUNS[0]["close_requested"])

        with mock.patch.object(launcher, "_find_proc_pids_for_query", return_value=(set(), set())), \
             mock.patch.object(launcher, "_scope_kill_unit", return_value=True) as m_kill, \
             mock.patch.object(launcher, "_is_protected_system_pid", return_value=False), \
             mock.patch.object(launcher, "_is_steam_client_pid", return_value=False), \
             mock.patch.object(launcher.shutil, "which", return_value=None), \
             mock.patch.object(launcher.os, "kill"):
            res_force = launcher.close_or_kill_item(
                {"id": "stuck-app", "title": "Stuck App", "scopeUnit": unit},
                force=True, timeout_s=0.05, reason="test",
            )
            self.assertTrue(res_force["force"])
            self.assertFalse(res_force["timedOut"])
            m_kill.assert_called_with(unit, sig="SIGKILL")
            with launcher._active_lock:
                self.assertEqual(launcher._ACTIVE_RUNS, [])

    def test_step3b_resume_launcher_home_reset_preserved(self) -> None:
        src = LAUNCHER_PATH.read_text(encoding="utf-8")
        self.assertIn('if path == "/api/resume-launcher":', src)
        self.assertIn('_INPUT_SERVICE_BRIDGE.reset_home_owner(reason="resume-launcher")', src)
        self.assertIn("def _prune_dead_active_runs(self):", src)
        self.assertIn('self.set_owner("launcher", reason="close-timeout")', src)

    def test_ui_wiring_for_dots_banner_timeout_and_close_buttons(self) -> None:
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        css = (ROOT / "styles.css").read_text(encoding="utf-8")
        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        gd_js = (ROOT / "js" / "gamedetails.js").read_text(encoding="utf-8")

        self.assertIn('id="app-crash-banner"', html)
        self.assertIn("Oops, it seems like this app closed unexpectedly.", html)
        self.assertIn('id="close-timeout-modal"', html)
        self.assertIn('id="close-timeout-wait"', html)
        self.assertIn('id="close-timeout-force"', html)

        self.assertIn(".running-dot", css)
        self.assertIn("width: 10px;", css)
        self.assertIn("background: #ef4444;", css)

        self.assertIn("syncRunningDotsDom", app_js)
        self.assertIn("openCloseTimeoutModal", app_js)
        self.assertIn("resolveCloseTimeoutModal", app_js)
        self.assertIn("/api/close-item", app_js)
        self.assertIn("handledByService", app_js)
        self.assertIn('closeBtn.textContent = "Close"', app_js)
        self.assertIn('termBtn.textContent = "Force Quit"', app_js)

        self.assertIn('id="gd-close-app"', gd_js)
        self.assertIn('id="gd-force-close"', gd_js)
        self.assertIn("/api/close-item", gd_js)


if __name__ == "__main__":
    unittest.main()
