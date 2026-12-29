"""Unit tests for v0.9.13:
- Black-screen fix when leaving apps (Native Shell NEVER minimizes; stays mapped fullscreen behind apps).
- Windows/Super key 1-second close/flash fix (compositor/qml 1.5s dedup, owner_changed grace window,
  SIGUSR1 immediate guide state sync, post-raise Super release suppression in Main.qml).
- Steam & Steam Link dock SVG sizing (40px vs 34px for other platforms, user SVGs untouched).
- Updater tuple-unpacking fix in library_client.py and main.py.
- Full 1:1 Web Shell parity in GameDetailsModal.qml (4-tab Options + delete saves) and GuideBar.qml
  (Customize + 4x/5x grid, Per-App Sound Levels, Back-Paddle Mouse Mode, Guide Width slider, MangoHud, HUD Density).
"""

import importlib.util
import sys
import time
import unittest
from pathlib import Path
from unittest import mock


ROOT_DIR = Path(__file__).resolve().parents[1]
LAUNCHER_PATH = ROOT_DIR / "launcher.py"
NATIVE_DIR = ROOT_DIR / "native"
SHELL_DIR = NATIVE_DIR / "ui" / "shell"
SESSION_SCRIPT = ROOT_DIR / "session" / "buildslate-de-session"

if str(NATIVE_DIR) not in sys.path:
    sys.path.insert(0, str(NATIVE_DIR))

_SPEC = importlib.util.spec_from_file_location("buildslate_launcher_v0913", str(LAUNCHER_PATH))
launcher = importlib.util.module_from_spec(_SPEC)
assert _SPEC and _SPEC.loader
_SPEC.loader.exec_module(launcher)

from services.library_client import BackendClient, extract_ui_tokens, enrich_item_for_qml  # noqa: E402
from version import VERSION as NATIVE_VERSION  # noqa: E402


class TestV0913WindowLifecycleAndBlackScreenFix(unittest.TestCase):
    def test_versions_aligned_to_0_9_13(self) -> None:
        self.assertEqual(launcher.VERSION, "0.9.27")
        self.assertEqual(NATIVE_VERSION, "0.9.27")

    def test_kwin_layer_script_never_minimizes_when_disallowed(self) -> None:
        script = launcher._build_kwin_launcher_layer_script(
            [1234],
            keep_above=False,
            focus=False,
            minimize=True,
            allow_minimize=False,
        )
        self.assertIn("var allowMin = false;", script)
        self.assertIn("else if (minz && !allowMin)", script)
        self.assertIn("w.minimized = false;", script)
        self.assertIn("w.keepBelow = true;", script)

    def test_kwin_layer_script_clears_keep_below_on_raise(self) -> None:
        script = launcher._build_kwin_launcher_layer_script(
            [1234],
            keep_above=True,
            focus=True,
            minimize=False,
            allow_minimize=False,
        )
        self.assertIn("var ka = true;", script)
        self.assertIn("var foc = true;", script)
        self.assertIn("w.keepBelow = false;", script)
        self.assertIn("w.minimized = false;", script)

    def test_minimize_launcher_window_uses_lower_not_minimize_in_native_shell(self) -> None:
        calls = []
        with mock.patch.object(launcher, "_NATIVE_SHELL_ACTIVE", True), \
             mock.patch.object(launcher, "_signal_launcher_shell_layer", side_effect=lambda raise_window=False: calls.append(("sig", raise_window)) or True), \
             mock.patch.object(launcher, "_kwin_run_script", side_effect=lambda s: calls.append(("kwin", s)) or True), \
             mock.patch.object(launcher.subprocess, "run", side_effect=lambda *a, **kw: calls.append(("sub", a, kw))):
            launcher._minimize_launcher_window()

        kwin_scripts = [c[1] for c in calls if c[0] == "kwin"]
        self.assertTrue(kwin_scripts, "Expected KWin lower script to run in native shell mode")
        for s in kwin_scripts:
            self.assertIn("var allowMin = false;", s)
            self.assertIn("w.keepBelow = true;", s)
        sub_cmds = [c[1] for c in calls if c[0] == "sub"]
        self.assertEqual(sub_cmds, [], "Should never invoke wlrctl/kdotool/wmctrl minimize in native shell mode")

    def test_main_qml_never_calls_show_minimized(self) -> None:
        src = (SHELL_DIR / "Main.qml").read_text(encoding="utf-8")
        self.assertNotIn("win.showMinimized()", src)
        self.assertIn("win.lower()", src)
        self.assertIn("lastRaiseOrSyncMs", src)
        self.assertIn("sinceRaise >= 950", src)


class TestV0913SuperKeyNoOneSecondClose(unittest.TestCase):
    def test_secondary_compositor_and_qml_sources_deduped_within_1_5s_of_evdev(self) -> None:
        orig_open = bool(launcher._BRIDGE_STATE.get("guideOpen"))
        orig_ts = launcher._GUIDE_LAST_TOGGLE_TS
        orig_dry = launcher.DRY_LAUNCH
        try:
            launcher.DRY_LAUNCH = True
            launcher._BRIDGE_STATE["guideOpen"] = False
            launcher._GUIDE_LAST_TOGGLE_TS = 0.0

            # 1) Evdev opens Quick Guide
            open1, _ = launcher._trigger_global_guide_toggle(source="evdev")
            self.assertTrue(open1)
            self.assertTrue(launcher._BRIDGE_STATE.get("guideOpen"))

            # 2) Slow labwc rc.xml python3 subprocess arrives 0.8s later -> MUST be debounced!
            launcher._GUIDE_LAST_TOGGLE_TS = time.monotonic() - 0.80
            open2, _ = launcher._trigger_global_guide_toggle(source="compositor")
            self.assertTrue(open2, "Compositor trigger 0.8s after evdev must not close Guide")
            self.assertTrue(launcher._BRIDGE_STATE.get("guideOpen"))

            # 3) Qt Keys.onReleased arrives 0.9s later -> MUST also be debounced!
            launcher._GUIDE_LAST_TOGGLE_TS = time.monotonic() - 0.90
            open3, _ = launcher._trigger_global_guide_toggle(source="qml")
            self.assertTrue(open3, "QML trigger 0.9s after evdev must not close Guide")
            self.assertTrue(launcher._BRIDGE_STATE.get("guideOpen"))
        finally:
            launcher._BRIDGE_STATE["guideOpen"] = orig_open
            launcher._GUIDE_LAST_TOGGLE_TS = orig_ts
            launcher.DRY_LAUNCH = orig_dry

    def test_owner_changed_grace_window_preserves_newly_opened_guide(self) -> None:
        b = launcher._InputServiceBridge()
        b.set_guide_open(True)
        self.assertGreater(b._guide_open_ts, 0.0)
        # Immediately receiving owner_changed=game (in-flight daemon message) must NOT close Guide
        b._handle_event({"type": "owner_changed", "owner": "game"})
        self.assertTrue(b._guide_open)

    def test_session_script_tags_compositor_guide_toggle_source(self) -> None:
        src = SESSION_SCRIPT.read_text(encoding="utf-8")
        self.assertIn("compositor", src)
        self.assertIn("/api/system/guide-toggle", src)


class TestV0913UpdaterTupleFixAndDockSizing(unittest.TestCase):
    def test_backend_client_update_wrappers_return_dicts_not_tuples(self) -> None:
        client = BackendClient("http://127.0.0.1:1", "tok")
        with mock.patch.object(client, "_request_json", return_value=(True, 200, {"ok": True, "stage": "done", "latestVersion": "0.9.13"})):
            self.assertIsInstance(client.check_desktop_update(), dict)
            self.assertIsInstance(client.apply_desktop_update(), dict)
            self.assertIsInstance(client.get_desktop_update_status(), dict)
            self.assertIsInstance(client.cancel_desktop_update(), dict)

    def test_steam_and_steamlink_svgs_enlarged_to_40px_others_34px(self) -> None:
        dock_qml = (SHELL_DIR / "DockBar.qml").read_text(encoding="utf-8")
        self.assertIn('String(stWrap.modelData.icon) === "steam"', dock_qml)
        self.assertIn('String(stWrap.modelData.icon) === "steamlink"', dock_qml)
        self.assertIn('String(stWrap.modelData.icon) === "amazon"', dock_qml)
        self.assertIn("? 40 : 34", dock_qml)

    def test_extract_ui_tokens_and_enrich_item_parity_fields(self) -> None:
        tokens = extract_ui_tokens({
            "guideWidth": 460,
            "quickGridCols": 5,
            "quickHiddenTiles": ["airplane", "dnd"],
            "gamepad": {"backPaddleMode": "toggle"},
            "performanceHud": {"enabled": True, "mangohud": True, "level": "detailed", "position": "bottom-left"},
        })
        self.assertEqual(tokens["guideWidth"], 460)
        self.assertEqual(tokens["quickGridCols"], 5)
        self.assertEqual(tokens["quickHiddenTiles"], ["airplane", "dnd"])
        self.assertEqual(tokens["backPaddleMode"], "toggle")
        self.assertTrue(tokens["perfHudMangohud"])
        self.assertEqual(tokens["perfHudLevelName"], "detailed")

        enriched = enrich_item_for_qml(
            {"id": "steam:1145360", "title": "Hades", "type": "game", "inputBridge": "hybrid", "musicTrimStart": 4.5},
            {"tabAssignments": {"steam:1145360": ["indie", "favorites"]}},
            set(),
            use_art_provider=False,
        )
        self.assertEqual(enriched["inputBridge"], "hybrid")
        self.assertEqual(enriched["assignedTabs"], ["indie", "favorites"])
        self.assertEqual(enriched["musicTrimStart"], 4.5)


class TestV0913CardMenuAndGuideBarWebParity(unittest.TestCase):
    def test_game_details_modal_has_4_tab_options_and_delete_saves(self) -> None:
        src = (SHELL_DIR / "GameDetailsModal.qml").read_text(encoding="utf-8")
        for needle in (
            '"Choose artwork"',
            '"General"',
            '"Music"',
            '"Manage"',
            "Also delete saves & Proton prefix data",
            "Search SteamGridDB",
            "PROTON / COMPATIBILITY LAYER",
            "PER-APP CONTROLLER INPUT BRIDGE",
            "textInputFocused",
        ):
            self.assertIn(needle, src)
        # Ensure strictly standard Qt6 QML imports only
        self.assertNotIn("QtQuick.Controls", src)
        self.assertNotIn("Qt5Compat", src)

    def test_guide_bar_has_full_web_shell_parity_controls(self) -> None:
        src = (SHELL_DIR / "GuideBar.qml").read_text(encoding="utf-8")
        for needle in (
            "Customize Quick Controls",
            "Per-App Sound Levels",
            "BACK-PADDLE MOUSE MODE",
            "Hold Back Paddle",
            "Toggle Switch",
            "Select + Stick",
            "QUICK GUIDE BAR WIDTH",
            "MangoHud In-Game FPS",
            "FPS Only",
            "Compact",
            "Detailed",
            "ACTIVE BACKGROUND WINDOWS & PROCESSES",
            "DESKTOP NOTIFICATION CENTER",
            "Test Alert",
        ):
            self.assertIn(needle, src)
        self.assertNotIn("QtQuick.Controls", src)
        self.assertNotIn("Qt5Compat", src)


if __name__ == "__main__":
    unittest.main()
