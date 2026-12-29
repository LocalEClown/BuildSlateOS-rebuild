"""Unit tests for BuildSlateOS Native Shell v0.9.11:
- Exact verbatim two-tone platform & tool SVGs in the Native Dock
- Native Shell update check, backend apply/status interpretation, disk version verification,
  and clean in-place restart (no stuck "Restart" -> "Install Update" loop).
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

NATIVE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = NATIVE_ROOT.parent
SHELL_DIR = NATIVE_ROOT / "ui" / "shell"
ASSETS_DIR = NATIVE_ROOT / "ui" / "assets"
DOCK_ASSETS_DIR = ASSETS_DIR / "dock"
WEB_APP_JS = REPO_ROOT / "js" / "app.js"

if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.dock_svgs import (  # noqa: E402
    DEFAULT_ACCENT,
    DEFAULT_ACCENT2,
    DOCK_SVG_TEMPLATES,
    export_default_svg_assets,
    normalize_dock_svg_name,
    parse_dock_svg_request,
    render_dock_svg,
)
from services.library_client import (  # noqa: E402
    BackendClient,
    interpret_update_status_payload,
    plan_update_button_action,
    read_disk_launcher_version,
)
from version import VERSION  # noqa: E402

EXPECTED_DOCK_ICONS = (
    "steam",
    "gog",
    "epic",
    "amazon",
    "luna",
    "psremote",
    "steamlink",
    "xboxgp",
    "add_app",
    "downloads",
    "settings",
    "edit",
)


class TestVerbatimTwoToneDockSvgs(unittest.TestCase):
    def test_all_twelve_dock_svgs_exist_and_render_two_tone(self) -> None:
        self.assertEqual(set(DOCK_SVG_TEMPLATES.keys()), set(EXPECTED_DOCK_ICONS))
        for name in EXPECTED_DOCK_ICONS:
            rendered = render_dock_svg(name, "#12ab34", "#fe56dc")
            self.assertIsNotNone(rendered, f"Missing dock SVG for {name}")
            assert rendered is not None
            self.assertIn("<svg", rendered)
            self.assertIn("</svg>", rendered)
            self.assertNotIn("var(--accent", rendered, f"Unresolved CSS var in {name}")
            self.assertIn("#12ab34", rendered, f"Primary tone missing in {name}")
            self.assertIn("#fe56dc", rendered, f"Secondary tone missing in {name}")

    def test_dock_svgs_match_verbatim_web_ui_paths(self) -> None:
        web_js = WEB_APP_JS.read_text(encoding="utf-8")
        # Verify exact signature path fragments copied verbatim from buildslate-de/js/app.js
        signature_fragments = {
            "steam": "M11.98 2a10 10 0 00-9.95 9.06l5.33 2.2",
            "gog": "M8.75 5.5c0 -0.966 0.784 -1.75 1.75 -1.75h3",
            "epic": "M3.4 2h17.2v15.8L12 21.8l-8.6-4V2Z",
            "amazon": "M62.253 75.706c1.453-4.906 1.333-11.08",
            "luna": 'id="dk-luna-grad"',
            "psremote": "M440.5 105.2c-14.1 4.9-22.2 13.8-25.5 28.1",
            "steamlink": "M12 1.8a10.2 10.2 0 1 0 0 20.4",
            "xboxgp": "M2.937 18.235A10.949 10.949 0 0 1 1 12",
            "add_app": "M17.25 13.75v7M13.75 17.25h7",
            "downloads": "M4 17.5v1.5a2 2 0 002 2h12a2 2 0 002-2v-1.5",
            "settings": "M19.4 15a1.65 1.65 0 00.33 1.82",
            "edit": "M16.5 3.5a2.121 2.121 0 113 3L7 19l-4 1 1-4 12.5-12.5z",
        }
        for name, frag in signature_fragments.items():
            self.assertIn(frag, web_js, f"Web UI js/app.js missing fragment for {name}")
            self.assertIn(frag, DOCK_SVG_TEMPLATES[name], f"Native dock_svgs.py diverged from Web UI for {name}")

    def test_bundled_static_dock_svg_assets_match_defaults(self) -> None:
        self.assertTrue((ASSETS_DIR / "icon.svg").is_file(), "native/ui/assets/icon.svg missing")
        for name in EXPECTED_DOCK_ICONS:
            path = DOCK_ASSETS_DIR / f"{name}.svg"
            self.assertTrue(path.is_file(), f"Missing bundled static dock SVG: {path}")
            expected = (render_dock_svg(name, DEFAULT_ACCENT, DEFAULT_ACCENT2) or "") + "\n"
            self.assertEqual(path.read_text(encoding="utf-8"), expected)

    def test_provider_id_parsing_and_aliases(self) -> None:
        self.assertEqual(
            parse_dock_svg_request("dock/steam/6ee7ff/a855f7"),
            ("steam", "#6ee7ff", "#a855f7"),
        )
        self.assertEqual(
            parse_dock_svg_request("dock/gear/ff00aa/00ffaa"),
            ("settings", "#ff00aa", "#00ffaa"),
        )
        self.assertEqual(
            parse_dock_svg_request("dock/xbox/bad/also_bad"),
            ("xboxgp", DEFAULT_ACCENT, DEFAULT_ACCENT2),
        )
        self.assertEqual(normalize_dock_svg_name("chiaki"), "psremote")
        self.assertIsNone(parse_dock_svg_request("circle/abc"))
        self.assertIsNone(parse_dock_svg_request("dock/unknown_icon/ffffff/000000"))

        with tempfile.TemporaryDirectory() as tmp:
            count = export_default_svg_assets(Path(tmp))
            self.assertEqual(count, len(EXPECTED_DOCK_ICONS))

    def test_dock_bar_qml_uses_live_two_tone_art_provider_and_exact_sizes(self) -> None:
        dock_qml = (SHELL_DIR / "DockBar.qml").read_text(encoding="utf-8")
        self.assertIn('image://art/dock/', dock_qml)
        self.assertIn('Theme.accent', dock_qml)
        self.assertIn('Theme.accent2', dock_qml)
        self.assertIn('String(stWrap.modelData.icon) === "amazon"', dock_qml)
        self.assertIn('String(stWrap.modelData.icon) === "steam"', dock_qml)
        self.assertIn('String(stWrap.modelData.icon) === "steamlink"', dock_qml)
        self.assertIn('? 40 : 34', dock_qml)
        self.assertIn('dockRoot.dockSvgUrl("add_app")', dock_qml)
        self.assertIn('dockRoot.dockSvgUrl("settings")', dock_qml)


class TestNativeUpdateAndRestartFlow(unittest.TestCase):
    def test_version_bumped_to_0911(self) -> None:
        self.assertEqual(VERSION, "0.9.24")

    def test_update_button_action_state_machine(self) -> None:
        self.assertEqual(plan_update_button_action(True, False, False), "noop")
        self.assertEqual(plan_update_button_action(True, True, True), "noop")
        # Pressing Restart when restart_pending=True MUST restart, never re-check!
        self.assertEqual(plan_update_button_action(False, True, False), "restart")
        self.assertEqual(plan_update_button_action(False, True, True), "restart")
        self.assertEqual(plan_update_button_action(False, False, True), "install")
        self.assertEqual(plan_update_button_action(False, False, False), "check")

    def test_interpret_update_status_payload_stages(self) -> None:
        downloading = interpret_update_status_payload(
            {
                "stage": "downloading",
                "stageLabel": "Downloading",
                "running": True,
                "progressPct": 42,
                "latestVersion": "v0.9.12",
                "message": "Downloading release tarball...",
            },
            "0.9.11",
        )
        self.assertTrue(downloading["busy"])
        self.assertFalse(downloading["restartPending"])
        self.assertFalse(downloading["terminal"])
        self.assertEqual(downloading["buttonLabel"], "Downloading 42%…")

        restarting = interpret_update_status_payload(
            {
                "stage": "restarting",
                "running": False,
                "progressPct": 100,
                "latestVersion": "0.9.12",
            },
            "0.9.11",
        )
        self.assertFalse(restarting["busy"])
        self.assertTrue(restarting["restartPending"])
        self.assertTrue(restarting["terminal"])
        self.assertEqual(restarting["buttonLabel"], "Restart Now (v0.9.12)")

        done = interpret_update_status_payload(
            {"stage": "done", "running": False, "latestVersion": "v0.9.12"},
            "0.9.11",
        )
        self.assertTrue(done["restartPending"])
        self.assertTrue(done["terminal"])

        checksum = interpret_update_status_payload(
            {
                "stage": "needs_checksum_confirm",
                "running": False,
                "latestVersion": "0.9.12",
                "computedSha256": "deadbeef",
            },
            "0.9.11",
        )
        self.assertTrue(checksum["needsChecksumConfirm"])
        self.assertEqual(checksum["computedSha256"], "deadbeef")
        self.assertTrue(checksum["available"])
        self.assertFalse(checksum["restartPending"])

        err = interpret_update_status_payload(
            {
                "stage": "error",
                "running": False,
                "latestVersion": "0.9.12",
                "error": "Tarball extraction failed",
            },
            "0.9.11",
        )
        self.assertFalse(err["busy"])
        self.assertFalse(err["restartPending"])
        self.assertTrue(err["available"])
        self.assertIn("Retry Update", err["buttonLabel"])
        self.assertIn("Tarball extraction failed", err["statusMessage"])

        cancelled = interpret_update_status_payload(
            {"stage": "cancelled", "running": False},
            "0.9.11",
        )
        self.assertFalse(cancelled["busy"])
        self.assertFalse(cancelled["restartPending"])
        self.assertEqual(cancelled["buttonLabel"], "Check for Updates")

    def test_read_disk_launcher_version(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "launcher.py").write_text('#!/usr/bin/env python3\nVERSION = "0.9.99"\n', encoding="utf-8")
            self.assertEqual(read_disk_launcher_version(root), "0.9.99")

    def test_backend_client_exposes_desktop_update_methods(self) -> None:
        for method in (
            "check_desktop_update",
            "apply_desktop_update",
            "get_desktop_update_status",
            "cancel_desktop_update",
        ):
            self.assertTrue(
                callable(getattr(BackendClient, method, None)),
                f"BackendClient missing {method}",
            )

    def test_launcher_and_main_wire_native_shell_restart_and_dock_svgs(self) -> None:
        launcher_src = (REPO_ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("_NATIVE_SHELL_PROC = None", launcher_src)
        self.assertIn("subprocess.Popen(", launcher_src)
        self.assertIn('action_mode = "restart"', launcher_src)
        self.assertIn("native/version.py", launcher_src)

        main_src = (SHELL_DIR / "main.py").read_text(encoding="utf-8")
        self.assertIn("parse_dock_svg_request", main_src)
        self.assertIn("render_dock_svg", main_src)
        self.assertIn("def restartShell(self)", main_src)
        self.assertIn("plan_update_button_action", main_src)
        self.assertIn("read_disk_launcher_version", main_src)
        self.assertIn("interpret_update_status_payload", main_src)
        self.assertIn("check_desktop_update", main_src)
        self.assertIn("apply_desktop_update", main_src)
        self.assertIn("get_desktop_update_status", main_src)
        self.assertIn("_restartFallbackFromThread", main_src)


if __name__ == "__main__":
    unittest.main()
