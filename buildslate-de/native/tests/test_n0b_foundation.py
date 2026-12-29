"""Unit tests for BuildSlateOS Native Phase N0-B foundation."""

from __future__ import annotations

import re
import sys
import tempfile
import unittest
from pathlib import Path

NATIVE_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = NATIVE_ROOT.parent
if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.self_check import run_self_check, summarize_results
from services.watchdog import (
    can_rollback,
    clear_pending_update,
    is_watchdog_expired,
    parse_pending_update,
    read_pending_update,
)
from version import LEGACY_BASELINE_VERSION, PHASE, VERSION


class TestTokenParityWithV0741(unittest.TestCase):
    """Guarantee Theme.qml stays strictly locked to buildslate-de/styles.css."""

    def setUp(self) -> None:
        self.theme_qml = (NATIVE_ROOT / "ui" / "tokens" / "Theme.qml").read_text(encoding="utf-8")
        self.styles_css = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
        self.state_js = (REPO_ROOT / "js" / "state.js").read_text(encoding="utf-8")

    def test_exact_accent_and_theme_hex_colors(self) -> None:
        for hex_color in (
            "#6ee7ff",  # accent / focus border
            "#a855f7",  # accent2
            "#0c0e14",  # dark base
            "#131722",  # dark panelSolid
            "#f2f4f8",  # dark fg
            "#070d22",  # midnight base
            "#0d1638",  # midnight panelSolid
            "#eef2ff",  # midnight fg
            "#000000",  # black base
            "#0c0c0e",  # black panelSolid
            "#eff1f5",  # light base
            "#f8f9fc",  # light panelSolid
            "#14171f",  # light fg
        ):
            with self.subTest(hex_color=hex_color):
                self.assertIn(hex_color, self.styles_css.lower())
                self.assertIn(hex_color, self.theme_qml.lower())

    def test_exact_layout_and_hud_metrics(self) -> None:
        expected_qml_lines = (
            "marginTop: 92",
            "marginLeft: 64",
            "rowSpacing: 34",
            "cardGap: 28",
            "cardRadius: 16",
            "cardHeight: 344",
            "focusScale: 1.15",
            "focusBorderWidth: 3",
            "focusGlow: 36",
            "unfocusedDim: 0.62",
            "glassBlur: 0",
            "hudTopbarFontSize: 15",
            "hudClockFontSize: 19",
            "hudHeroInfoFontSize: 54",
            "hudDockFontSize: 13",
            "guideWidthMin: 240",
            "guideWidthMax: 760",
            "guideWidthStep: 20",
            "guideWidthDefault: 380",
        )
        for token_expr in expected_qml_lines:
            with self.subTest(token_expr=token_expr):
                self.assertIn(token_expr, self.theme_qml)

        # Cross-check HUD defaults against styles.css & js/state.js
        for css_check in (
            "--margin-top: 92px",
            "--margin-left: 64px",
            "--row-spacing: 34px",
            "--card-gap: 28px",
            "--card-radius: 16px",
            "--card-h: 344px",
            "--focus-scale: 1.15",
            "--focus-border-w: 3px",
            "--focus-glow: 36px",
            "--unfocused-dim: 0.62",
            "--glass-blur: 0px",
        ):
            self.assertIn(css_check, self.styles_css)
        self.assertRegex(self.state_js, r"topbar:\s*\{[^}]*fontSize:\s*15")
        self.assertRegex(self.state_js, r"clock:\s*\{[^}]*fontSize:\s*19")
        self.assertRegex(self.state_js, r"heroInfo:\s*\{[^}]*fontSize:\s*54")
        self.assertRegex(self.state_js, r"dock:\s*\{[^}]*fontSize:\s*13")


class TestSelfCheck(unittest.TestCase):
    def test_all_ready_reports_honest_unsure_for_unverified_kwin_items(self) -> None:
        results = run_self_check(
            env={"WAYLAND_DISPLAY": "wayland-0", "XDG_RUNTIME_DIR": "/run/user/1000"},
            which=lambda name: f"/usr/bin/{name}",
            exists=lambda path: True,
            is_rw=lambda path: True,
            module_available=lambda mod: mod in {"PySide6", "dasbus"},
            proc_names=lambda: ["kwin_wayland", "kded6"],
            systemctl_is_active=lambda unit: (0, "active"),
        )
        by_id = {r.id: r for r in results}
        self.assertEqual(by_id["kwin_wayland"].status, "PASS")
        self.assertEqual(by_id["pyside6"].status, "PASS")
        self.assertEqual(by_id["buildslate_input"].status, "PASS")
        self.assertEqual(by_id["dev_uinput"].status, "PASS")
        self.assertEqual(by_id["dbus_python"].status, "PASS")
        self.assertEqual(by_id["portal_kde"].status, "PASS")
        self.assertEqual(by_id["kscreen-doctor"].status, "PASS")
        # Must stay UNSURE until actually verified on the ProDesk
        self.assertEqual(by_id["layershell_qt"].status, "UNSURE")
        self.assertEqual(by_id["org_kde_powerdevil"].status, "UNSURE")
        self.assertEqual(by_id["kded6"].status, "UNSURE")
        self.assertEqual(by_id["kglobalacceld"].status, "UNSURE")

        counts = summarize_results(results)
        self.assertEqual(counts["FAIL"], 0)
        self.assertEqual(counts["UNSURE"], 4)

    def test_missing_deps_reports_fail_clearly(self) -> None:
        results = run_self_check(
            env={},
            which=lambda name: None,
            exists=lambda path: False,
            is_rw=lambda path: False,
            module_available=lambda mod: False,
            proc_names=lambda: [],
            systemctl_is_active=lambda unit: (3, "inactive"),
        )
        by_id = {r.id: r for r in results}
        self.assertEqual(by_id["kwin_wayland"].status, "FAIL")
        self.assertEqual(by_id["pyside6"].status, "FAIL")
        self.assertEqual(by_id["layershell_qt"].status, "FAIL")
        self.assertEqual(by_id["buildslate_input"].status, "FAIL")
        self.assertEqual(by_id["dev_uinput"].status, "FAIL")
        self.assertEqual(by_id["dbus_python"].status, "FAIL")
        self.assertEqual(by_id["portal_kde"].status, "FAIL")


class TestWatchdog(unittest.TestCase):
    def test_parse_expiry_and_clear(self) -> None:
        text = (
            "install_dir=/opt/buildslate-native\n"
            "prev_dir=/opt/buildslate-native.prev\n"
            "new_version=0.8.0-n1\n"
            "prev_version=0.8.0-n0\n"
            "timestamp=1000\n"
        )
        pending = parse_pending_update(text)
        self.assertIsNotNone(pending)
        assert pending is not None
        self.assertEqual(pending.new_version, "0.8.0-n1")
        self.assertFalse(is_watchdog_expired(pending, now_s=1010.0, timeout_s=15.0))
        self.assertTrue(is_watchdog_expired(pending, now_s=1015.0, timeout_s=15.0))

        with tempfile.TemporaryDirectory() as tmp:
            prev_dir = Path(tmp) / "prev"
            prev_dir.mkdir()
            marker = Path(tmp) / "pending-update"
            marker.write_text(
                f"install_dir={tmp}/cur\nprev_dir={prev_dir}\nnew_version=0.8.0\nprev_version=0.7\ntimestamp=100\n",
                encoding="utf-8",
            )
            loaded = read_pending_update(marker)
            self.assertIsNotNone(loaded)
            assert loaded is not None
            self.assertTrue(can_rollback(loaded))
            self.assertTrue(clear_pending_update(marker))
            self.assertIsNone(read_pending_update(marker))


class TestOverlayAndPortalRules(unittest.TestCase):
    def test_version_and_portal_prefers_kde(self) -> None:
        self.assertEqual(VERSION, "0.9.25")
        self.assertEqual(PHASE, "N0-B")
        self.assertEqual(LEGACY_BASELINE_VERSION, "0.7.41")

        portals = (NATIVE_ROOT / "packaging" / "buildslate-native-portals.conf").read_text(encoding="utf-8")
        self.assertIn("default=kde;gtk", portals)
        self.assertIn("Screenshot=kde;gtk", portals)
        self.assertIn("ScreenCast=kde;gtk", portals)
        self.assertNotIn("wlr", portals)

    def test_cpp_overlay_never_uses_exclusive_keyboard(self) -> None:
        cpp = (NATIVE_ROOT / "overlay-host" / "src" / "main.cpp").read_text(encoding="utf-8")
        self.assertIn("LayerShellQt::Window::LayerOverlay", cpp)
        self.assertIn("setExclusiveZone(-1)", cpp)
        self.assertIn("KeyboardInteractivityOnDemand", cpp)
        self.assertIn("KeyboardInteractivityNone", cpp)
        self.assertIn("Qt::WindowTransparentForInput", cpp)
        self.assertIn("#include <QFileInfo>", cpp)
        self.assertIn("#include <QSize>", cpp)
        self.assertIn("setDesiredSize(", cpp)
        self.assertIn("/opt/buildslate-de/native/overlay-host/qml/TestOverlay.qml", cpp)
        # Ensure we never call setKeyboardInteractivity(...Exclusive)
        self.assertIsNone(re.search(r"setKeyboardInteractivity\([^)]*Exclusive", cpp))


class TestV082OutOfTheBoxNative(unittest.TestCase):
    def test_ui_mode_switching_and_safe_fallback(self) -> None:
        from services.ui_mode import (
            MODE_LEGACY,
            MODE_NATIVE,
            read_ui_mode,
            should_launch_native,
            write_ui_mode,
        )

        with tempfile.TemporaryDirectory() as tmp:
            mode_file = Path(tmp) / "ui-mode"
            self.assertEqual(read_ui_mode(mode_file), MODE_NATIVE)
            self.assertTrue(write_ui_mode(MODE_LEGACY, mode_file))
            self.assertEqual(read_ui_mode(mode_file), MODE_LEGACY)
            self.assertFalse(
                should_launch_native(
                    native_entry_exists=True,
                    pyside6_available=True,
                    mode=read_ui_mode(mode_file),
                )
            )
            self.assertTrue(write_ui_mode(MODE_NATIVE, mode_file))
            self.assertTrue(
                should_launch_native(
                    native_entry_exists=True,
                    pyside6_available=True,
                    mode=read_ui_mode(mode_file),
                )
            )
            self.assertFalse(
                should_launch_native(
                    native_entry_exists=True,
                    pyside6_available=False,
                    mode=MODE_NATIVE,
                )
            )
            self.assertFalse(
                should_launch_native(
                    native_entry_exists=True,
                    pyside6_available=True,
                    mode=MODE_NATIVE,
                    force_legacy=True,
                )
            )

    def test_update_checker_logic(self) -> None:
        from services.updater import check_for_updates

        newer = check_for_updates("0.9.12", fetch_fn=lambda repo, cur: ("0.9.13", ""))
        self.assertTrue(newer.ok)
        self.assertTrue(newer.update_available)
        self.assertEqual(newer.latest_version, "0.9.13")

        same = check_for_updates("0.9.12", fetch_fn=lambda repo, cur: ("0.9.12", ""))
        self.assertTrue(same.ok)
        self.assertFalse(same.update_available)

        err = check_for_updates("0.9.12", fetch_fn=lambda repo, cur: ("", "offline"))
        self.assertFalse(err.ok)
        self.assertFalse(err.update_available)
        self.assertIn("offline", err.message)

    def test_legacy_to_native_switch_wiring(self) -> None:
        launcher_src = (REPO_ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn('if path == "/api/desktop/ui-mode":', launcher_src)
        self.assertIn("def _desktop_ui_mode_info():", launcher_src)
        self.assertIn("def _desktop_set_ui_mode(req_body=None):", launcher_src)
        self.assertIn('os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)', launcher_src)
        self.assertIn('a != "--legacy"', launcher_src)
        self.assertIn("_SHELL_SWITCH_TARGET = raw_mode", launcher_src)
        self.assertIn("_SHELL_RESTART_REQUESTED = True", launcher_src)
        self.assertIn("_LAST_NATIVE_FALLBACK_REASON", launcher_src)
        self.assertIn("def _check_native_pyside_modules():", launcher_src)
        self.assertIn("native-shell.log", launcher_src)
        self.assertIn('Switching in-place from legacy web shell to native Qt6/QML shell (no logout).', launcher_src)
        self.assertIn('Switching in-place from native Qt6/QML shell to legacy web shell (no logout).', launcher_src)

        desktop_js = (REPO_ROOT / "js" / "desktop.js").read_text(encoding="utf-8")
        self.assertIn("async function getUiMode()", desktop_js)
        self.assertIn("function getUiModeInfo()", desktop_js)
        self.assertIn("async function switchUiMode(", desktop_js)
        self.assertIn('apiPost("/api/desktop/ui-mode"', desktop_js)

        app_js = (REPO_ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn('label: "Switch to New Native Version"', app_js)
        self.assertIn('window.DesktopShell.switchUiMode("native", true)', app_js)
        self.assertIn("Web Shell · v", app_js)
        self.assertIn("#guide-switch-native-btn", app_js)
        self.assertIn("#guide-native-note", app_js)

        index_html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="guide-switch-native-btn"', index_html)
        self.assertIn('id="guide-native-note"', index_html)
        self.assertIn("Web Shell · v0.7.41", index_html)
        self.assertIn('id="shell-mode-watermark"', index_html)
        self.assertIn('id="shell-mode-reason"', index_html)
        self.assertIn(">Web Based<", index_html)

        main_qml = (NATIVE_ROOT / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        self.assertIn('id: shellModeBadge', main_qml)
        self.assertIn('text: "Native Shell"', main_qml)

    def test_release_workflow_and_scripts_bundle_native_deps(self) -> None:
        repo_root = REPO_ROOT.parent
        workflow = (repo_root / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        self.assertIn("build-overlay:", workflow)
        self.assertIn("image: fedora:latest", workflow)
        self.assertIn("layer-shell-qt-devel", workflow)
        self.assertIn("buildslate-de/native/bin/buildslate-overlay-host", workflow)

        install_sh = (REPO_ROOT / "install-de.sh").read_text(encoding="utf-8")
        self.assertIn("python3-pyside6", install_sh)
        self.assertIn("layer-shell-qt", install_sh)
        self.assertIn("ensure_native_qt_packages", install_sh)

        update_sh = (REPO_ROOT / "update-de.sh").read_text(encoding="utf-8")
        self.assertIn("python3-pyside6", update_sh)
        self.assertIn("layer-shell-qt", update_sh)
        self.assertIn('printf \'native\\n\'', update_sh)

        launcher_src = (REPO_ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("_try_launch_native_shell", launcher_src)
        self.assertIn('s_native = os.path.join(src_dir, "native")', launcher_src)

        main_qml = (NATIVE_ROOT / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        self.assertIn("onSwitchToLegacyRequested:", main_qml)
        self.assertIn("bridge.checkOrInstallUpdate()", main_qml)
        self.assertIn("bridge.switchToLegacy()", main_qml)
        self.assertIn("TopBar {", main_qml)
        self.assertIn("DockBar {", main_qml)
        self.assertIn("GuideBar {", main_qml)
        self.assertIn("GameCard {", main_qml)
        self.assertIn("StrictlyEnforceRange", main_qml)
        self.assertTrue((NATIVE_ROOT / "ui" / "shell" / "VectorIcon.qml").is_file())
        topbar_qml = (NATIVE_ROOT / "ui" / "shell" / "TopBar.qml").read_text(encoding="utf-8")
        self.assertIn("VectorIcon {", topbar_qml)
        dock_qml = (NATIVE_ROOT / "ui" / "shell" / "DockBar.qml").read_text(encoding="utf-8")
        self.assertIn("VectorIcon {", dock_qml)

        guide_qml = (NATIVE_ROOT / "ui" / "shell" / "GuideBar.qml").read_text(encoding="utf-8")
        self.assertIn("Switch Back to Old Version", guide_qml)
        self.assertIn("switchLegacyRequested()", guide_qml)

        # Ensure launcher.py starts ThreadingHTTPServer BEFORE _try_launch_native_shell
        srv_pos = launcher_src.find("server.serve_forever")
        nat_pos = launcher_src.find("native_rc = _try_launch_native_shell(")
        self.assertGreater(srv_pos, 0)
        self.assertGreater(nat_pos, srv_pos)
        self.assertIn('env["BUILDSLATE_BACKEND_URL"]', launcher_src)
        self.assertIn('env["BUILDSLATE_SESSION_TOKEN"]', launcher_src)

        main_py = (NATIVE_ROOT / "ui" / "shell" / "main.py").read_text(encoding="utf-8")
        self.assertIn('env["QT_QPA_PLATFORM"] = "wayland"', main_py)
        self.assertIn('"--qml"', main_py)
        self.assertIn("_statusFromThread", main_py)
        self.assertIn("ArtImageProvider", main_py)
        self.assertIn("qml_errors", main_py)
        self.assertIn("engine.warnings.connect", main_py)


class TestV087NativeLibraryClient(unittest.TestCase):
    def test_tabs_filtering_dock_and_enrichment(self) -> None:
        from services.library_client import (
            build_dock_items,
            build_dock_storefronts,
            build_tabs,
            enrich_item_for_qml,
            filter_items_for_tab,
            format_card_playtime,
            format_playtime,
            resolve_art_url,
        )

        items = [
            {
                "id": "steam:440",
                "title": "Team Fortress 2",
                "type": "game",
                "source": "Steam",
                "installed": True,
                "playtimeMinutes": 135,
                "grid": "art/steam:440/grid?v=1",
            },
            {
                "id": "app:firefox",
                "title": "Firefox",
                "type": "app",
                "source": "App",
                "installed": True,
            },
            {
                "id": "gog:123",
                "title": "Hollow Knight",
                "type": "game",
                "source": "GOG",
                "installed": True,
                "playtimeMinutes": 45,
            },
        ]
        ui_cfg = {
            "favs": ["gog:123"],
            "dockPinnedIds": ["steam:440", "app:firefox"],
            "dockStorefronts": ["steamlink", "steam", "luna", "gog", "invalid_store"],
            "recentLaunchedIds": ["gog:123", "steam:440"],
        }

        stores = build_dock_storefronts(ui_cfg)
        self.assertEqual([s["id"] for s in stores], ["steam", "gog", "luna", "steamlink"])

        tabs = build_tabs(items, ui_cfg)
        tab_ids = [t["id"] for t in tabs]
        self.assertIn("recent", tab_ids)
        self.assertIn("games", tab_ids)
        self.assertIn("apps", tab_ids)
        self.assertIn("steam", tab_ids)
        self.assertIn("gog", tab_ids)
        self.assertNotIn("epic", tab_ids)  # empty non-core tab hidden cleanly

        recent = filter_items_for_tab(items, "recent", ui_cfg)
        self.assertEqual([i["id"] for i in recent][:2], ["gog:123", "steam:440"])
        self.assertEqual([i["id"] for i in filter_items_for_tab(items, "apps", ui_cfg)], ["app:firefox"])
        self.assertEqual([i["id"] for i in filter_items_for_tab(items, "favorites", ui_cfg)], ["gog:123"])

        dock = build_dock_items(items, ui_cfg)
        self.assertEqual([i["id"] for i in dock], ["steam:440", "app:firefox", "gog:123"])

        self.assertEqual(format_playtime(0), "")
        self.assertEqual(format_playtime(45), "45 min")
        self.assertEqual(format_playtime(135), "2.2 hrs")
        self.assertEqual(format_card_playtime(0), "")
        self.assertEqual(format_card_playtime(45), "45m played")
        self.assertEqual(format_card_playtime(660), "11h played")
        self.assertTrue(resolve_art_url("art/steam:440/grid?v=1").startswith("image://art/"))

        enriched = enrich_item_for_qml(items[0], ui_cfg, running_ids={"steam:440"})
        self.assertTrue(enriched["running"])
        self.assertTrue(enriched["hasArt"])
        self.assertEqual(enriched["initial"], "T")
        self.assertEqual(enriched["playtimeShort"], "2h played")

    def test_offline_config_fallback_never_invents_dummy_games(self) -> None:
        import json
        from services.library_client import load_offline_library

        with tempfile.TemporaryDirectory() as tmp:
            missing = load_offline_library(Path(tmp) / "nope.json")
            self.assertFalse(missing["live"])
            self.assertEqual(missing["games"], [])

            cfg_file = Path(tmp) / "config.json"
            cfg_file.write_text(
                json.dumps(
                    {
                        "ui": {"theme": "midnight"},
                        "hidden": ["app:skip"],
                        "custom_games": [{"id": "cg:1", "title": "Celeste", "path": "/usr/bin/celeste"}],
                        "apps": [
                            {"id": "app:skip", "title": "Hidden App"},
                            {"id": "app:mpv", "title": "MPV Player", "path": "/usr/bin/mpv"},
                        ],
                    }
                ),
                encoding="utf-8",
            )
            loaded = load_offline_library(cfg_file)
            self.assertFalse(loaded["live"])
            self.assertEqual(loaded["ui"]["theme"], "midnight")
            self.assertEqual([g["id"] for g in loaded["games"]], ["cg:1", "app:mpv"])

    def test_backend_client_sends_token_and_blocks_ssrf_in_fetch_art(self) -> None:
        import json
        from http.server import BaseHTTPRequestHandler, HTTPServer
        import threading
        from services.library_client import BackendClient

        seen_headers = {}

        class FakeHandler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # noqa: A002
                pass

            def do_GET(self):
                seen_headers["token"] = self.headers.get("X-BuildSlate-Token")
                if self.path == "/api/library":
                    body = json.dumps({"live": True, "games": [{"id": "g1", "title": "Portal"}], "ui": {}}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(body)
                elif self.path.startswith("/art/"):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"PNGDATA")
                else:
                    self.send_response(404)
                    self.end_headers()

        srv = HTTPServer(("127.0.0.1", 0), FakeHandler)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            cli = BackendClient(backend_url=f"http://127.0.0.1:{port}", session_token="secret-tok")
            lib = cli.fetch_library()
            self.assertTrue(lib["live"])
            self.assertEqual(lib["games"][0]["title"], "Portal")
            self.assertEqual(seen_headers["token"], "secret-tok")
            self.assertEqual(cli.fetch_art_bytes("art/g1/grid?v=1"), b"PNGDATA")
            # Must block non-art paths / external attempts
            self.assertEqual(cli.fetch_art_bytes("https://evil.example/a.png"), b"")
            self.assertEqual(cli.fetch_art_bytes("api/config"), b"")
        finally:
            srv.shutdown()
            srv.server_close()


class TestV098VisualParityAndReliability(unittest.TestCase):
    def test_extract_ui_tokens_and_masked_art_urls(self) -> None:
        from services.library_client import (
            deep_merge_dict,
            enrich_item_for_qml,
            extract_ui_tokens,
            parse_art_provider_request,
            resolve_masked_art_url,
        )

        defaults = extract_ui_tokens({})
        self.assertEqual(defaults["theme"], "dark")
        self.assertEqual(defaults["accentColor"], "#6ee7ff")
        self.assertEqual(defaults["highlightColor"], "#a855f7")
        self.assertEqual(defaults["cardBaseHeight"], 344)
        self.assertEqual(defaults["cardGap"], 28)
        self.assertEqual(defaults["cardRadius"], 16)
        self.assertAlmostEqual(defaults["focusScale"], 1.15)
        self.assertEqual(defaults["focusBorderThickness"], 3)
        self.assertAlmostEqual(defaults["bgDim"], 0.48)

        custom = extract_ui_tokens({
            "theme": "midnight",
            "accentColor": "#38bdf8",
            "layout": {"cardBaseHeight": 380, "cardGap": 32, "cardRadius": 20},
            "background": {"dimmer": 60},
            "performanceHud": {"enabled": True, "position": "bottom-left"},
        })
        self.assertEqual(custom["theme"], "midnight")
        self.assertEqual(custom["accentColor"], "#38bdf8")
        self.assertEqual(custom["cardBaseHeight"], 380)
        self.assertEqual(custom["cardRadius"], 20)
        self.assertAlmostEqual(custom["bgDim"], 0.60)
        self.assertTrue(custom["perfHudEnabled"])
        self.assertEqual(custom["perfHudPosition"], "bottom-left")

        self.assertEqual(
            parse_art_provider_request("circle/art/steam:440/grid?v=1"),
            ("circle", 0, "art/steam:440/grid?v=1"),
        )
        self.assertEqual(
            parse_art_provider_request("round/20/art/steam:440/grid?v=1"),
            ("round", 20, "art/steam:440/grid?v=1"),
        )
        self.assertEqual(
            parse_art_provider_request("art/steam:440/grid?v=1"),
            ("raw", 0, "art/steam:440/grid?v=1"),
        )

        circle_url = resolve_masked_art_url("art/steam:440/grid?v=1", mode="circle")
        round_url = resolve_masked_art_url("art/steam:440/grid?v=1", mode="round", radius=16)
        self.assertTrue(circle_url.startswith("image://art/circle/"))
        self.assertTrue(round_url.startswith("image://art/round/16/"))

        enriched = enrich_item_for_qml(
            {"id": "steam:440", "title": "TF2", "grid": "art/steam:440/grid?v=1"},
            {"layout": {"cardRadius": 18}},
        )
        self.assertTrue(enriched["gridRoundedUrl"].startswith("image://art/round/18/"))
        self.assertTrue(enriched["dockCircleUrl"].startswith("image://art/circle/"))

        merged = deep_merge_dict({"layout": {"cardGap": 28, "cardRadius": 16}}, {"layout": {"cardGap": 32}})
        self.assertEqual(merged["layout"], {"cardGap": 32, "cardRadius": 16})

    def test_qml_static_integrity_and_zero_forbidden_imports(self) -> None:
        qml_dir = NATIVE_ROOT / "ui"
        qml_files = sorted(qml_dir.rglob("*.qml"))
        self.assertGreaterEqual(len(qml_files), 9)

        for qf in qml_files:
            src = qf.read_text(encoding="utf-8")
            with self.subTest(file=qf.name):
                # Never import optional Qt modules that may not exist on Fedora
                self.assertNotIn("Qt5Compat", src)
                self.assertNotIn("QtQuick.Effects", src)
                # Balanced braces
                self.assertEqual(src.count("{"), src.count("}"), f"Unbalanced braces in {qf.name}")
                # No raw float literal assigned to font.pixelSize
                self.assertIsNone(
                    re.search(r"font\.pixelSize\s*:\s*\d+\.\d+", src),
                    f"Fractional font.pixelSize in {qf.name}",
                )

        # TopBar horizontal ListView delegate MUST define explicit width (not just implicitWidth)
        topbar = (NATIVE_ROOT / "ui" / "shell" / "TopBar.qml").read_text(encoding="utf-8")
        self.assertRegex(topbar, r"delegate:\s*Item\s*\{[\s\S]*?\bwidth:\s*Math\.round\(")

        # Native modals exist and are wired into Main.qml
        main_qml = (NATIVE_ROOT / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        for modal_comp in ("PowerModal {", "GameDetailsModal {", "SettingsModal {"):
            self.assertIn(modal_comp, main_qml)
        self.assertIn("notifyGuideOpen(", main_qml)
        self.assertIn("onGuideStateSyncRequested(", main_qml)

    def test_web_lag_blur_removed_and_launcher_guide_isolation(self) -> None:
        styles = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
        # Software WebKitGTK full-screen #ui blur must stay removed
        self.assertNotRegex(styles, r"body\.(menu|dock)-open\s+#ui\s*\{[^}]*filter:\s*blur\(")

        launcher_src = (REPO_ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("_NATIVE_SHELL_ACTIVE = False", launcher_src)
        self.assertIn("if _NATIVE_SHELL_ACTIVE:", launcher_src)
        self.assertIn('native_src = os.path.join(APP_DIR, "native")', launcher_src)
        self.assertIn("shutil.copytree(", launcher_src)
        self.assertIn('primary_plat = "wayland;xcb"', launcher_src)
        self.assertIn("_build_native_shell_launch_profiles(", launcher_src)


if __name__ == "__main__":
    unittest.main()
