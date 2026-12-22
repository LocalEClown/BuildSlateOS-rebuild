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
            "cardGap: 20",
            "cardRadius: 14",
            "cardHeight: 248",
            "focusScale: 1.09",
            "focusBorderWidth: 3",
            "focusGlow: 28",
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

        # Cross-check HUD defaults against v0.7.41 js/state.js
        for css_check in (
            "--margin-top: 92px",
            "--margin-left: 64px",
            "--row-spacing: 34px",
            "--card-gap: 20px",
            "--card-radius: 14px",
            "--card-h: 248px",
            "--focus-scale: 1.09",
            "--focus-border-w: 3px",
            "--focus-glow: 28px",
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
        self.assertEqual(VERSION, "0.8.5")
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

        newer = check_for_updates("0.8.5", fetch_fn=lambda repo, cur: ("0.8.6", ""))
        self.assertTrue(newer.ok)
        self.assertTrue(newer.update_available)
        self.assertEqual(newer.latest_version, "0.8.6")

        same = check_for_updates("0.8.5", fetch_fn=lambda repo, cur: ("0.8.5", ""))
        self.assertTrue(same.ok)
        self.assertFalse(same.update_available)

        err = check_for_updates("0.8.5", fetch_fn=lambda repo, cur: ("", "offline"))
        self.assertFalse(err.ok)
        self.assertFalse(err.update_available)
        self.assertIn("offline", err.message)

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
        self.assertIn("Switch Back to Old Version", main_qml)
        self.assertIn("bridge.checkOrInstallUpdate()", main_qml)
        self.assertIn("bridge.switchToLegacy()", main_qml)


if __name__ == "__main__":
    unittest.main()
