"""Unit tests for v0.7.40 Quick Guide Bar width slider and clean v0.7.39 removal."""

from __future__ import annotations

import importlib.util
import os
import re
import tempfile
import unittest
from pathlib import Path


_TMP_HOME = tempfile.TemporaryDirectory(prefix="buildslate-de-v0740-test-")
os.environ["HOME"] = _TMP_HOME.name
os.environ["XDG_CONFIG_HOME"] = os.path.join(_TMP_HOME.name, ".config")
os.environ["XDG_RUNTIME_DIR"] = os.path.join(_TMP_HOME.name, "run")
os.makedirs(os.environ["XDG_CONFIG_HOME"], exist_ok=True)
os.makedirs(os.environ["XDG_RUNTIME_DIR"], exist_ok=True)

_REPO_ROOT = Path(__file__).resolve().parents[2]
_LAUNCHER_PATH = _REPO_ROOT / "buildslate-de" / "launcher.py"
_OVERLAY_PATH = _REPO_ROOT / "buildslate-de" / "session" / "buildslate-de-overlay.py"
_INDEX_PATH = _REPO_ROOT / "buildslate-de" / "index.html"
_STATE_PATH = _REPO_ROOT / "buildslate-de" / "js" / "state.js"
_APP_PATH = _REPO_ROOT / "buildslate-de" / "js" / "app.js"
_CSS_PATH = _REPO_ROOT / "buildslate-de" / "styles.css"


def _load_mod(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


launcher = _load_mod("buildslate_launcher_v0740", _LAUNCHER_PATH)
overlay_mod = _load_mod("buildslate_overlay_v0740", _OVERLAY_PATH)


class TestV0740GuideWidthSlider(unittest.TestCase):
    def test_version_is_v0_7_41_and_v0_7_39_removed(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.41")
        launcher_src = _LAUNCHER_PATH.read_text(encoding="utf-8")
        index_html = _INDEX_PATH.read_text(encoding="utf-8")
        app_js = _APP_PATH.read_text(encoding="utf-8")
        css = _CSS_PATH.read_text(encoding="utf-8")

        self.assertNotIn("/api/close-item", launcher_src)
        self.assertNotIn("systemd-run", launcher_src)
        self.assertNotIn("buildslate-app-", launcher_src)
        self.assertNotIn("app-crash-banner", index_html)
        self.assertNotIn("close-timeout-modal", index_html)
        self.assertNotIn("running-dot", css)
        self.assertNotIn("runningItemIds", app_js)

    def test_clamp_guide_width_helper(self) -> None:
        self.assertEqual(launcher._clamp_guide_width(None), 380)
        self.assertEqual(launcher._clamp_guide_width("bad"), 380)
        self.assertEqual(launcher._clamp_guide_width(120), 240)
        self.assertEqual(launcher._clamp_guide_width(240), 240)
        self.assertEqual(launcher._clamp_guide_width(500), 500)
        self.assertEqual(launcher._clamp_guide_width(760), 760)
        self.assertEqual(launcher._clamp_guide_width(999), 760)

        self.assertEqual(overlay_mod._clamp_guide_width(None), 380)
        self.assertEqual(overlay_mod._clamp_guide_width(100), 240)
        self.assertEqual(overlay_mod._clamp_guide_width(600), 600)
        self.assertEqual(overlay_mod._clamp_guide_width(950), 760)

    def test_overlay_metrics_honor_width_and_keep_055_zoom(self) -> None:
        dw, h, zoom = overlay_mod._compute_drawer_metrics(1920, 1080, guide_width_pref=600)
        self.assertEqual((dw, h, zoom), (600, 1080, 0.55))

        js_call = overlay_mod._guide_metrics_js(600, 1080, 0.55, {"screenW": 1920, "screenH": 1080})
        self.assertIn('"guideWidth": 600', js_call)
        self.assertIn('"drawerWidthPx": 600', js_call)

    def test_guide_perf_view_div_tags_balanced_and_slider_wired(self) -> None:
        index_html = _INDEX_PATH.read_text(encoding="utf-8")
        start = index_html.index('<div id="guide-perf-view"')
        end = index_html.index('<div id="guide-tasks-view"')
        section = index_html[start:end]
        opens = len(re.findall(r"<div\b", section))
        closes = len(re.findall(r"</div>", section))
        self.assertEqual(opens, closes, f"Unbalanced <div> tags in #guide-perf-view: {opens} opens vs {closes} closes")
        self.assertIn('id="guide-width-range"', section)
        self.assertIn('min="240"', section)
        self.assertIn('max="760"', section)
        self.assertIn('step="20"', section)
        self.assertIn('id="guide-width-val"', section)
        self.assertIn('id="guide-width-reset-btn"', section)

        launcher_src = _LAUNCHER_PATH.read_text(encoding="utf-8")
        self.assertIn('if path == "/api/desktop/guide-width":', launcher_src)
        self.assertIn('"guideWidth": guide_width_pref', launcher_src)

        state_js = _STATE_PATH.read_text(encoding="utf-8")
        self.assertIn("guideWidth: 380", state_js)

        app_js = _APP_PATH.read_text(encoding="utf-8")
        self.assertIn('"/api/desktop/guide-width"', app_js)
        self.assertIn('label: "Quick Guide Bar Width"', app_js)
        self.assertIn('$("#guide-width-range")?.addEventListener("input"', app_js)
        self.assertIn('$("#guide-width-reset-btn")?.addEventListener("click"', app_js)
        self.assertIn('ov.style.setProperty("--guide-drawer-w"', app_js)
        self.assertNotIn("renderGuideScaleControl", app_js)

    def test_mangohud_env_has_no_blacklist_commas_and_fps_not_faked(self) -> None:
        file_lines, env_cfg, _mh_dir = launcher._build_mangohud_options(
            {"enabled": True, "position": "top-right", "level": "compact"},
            native_ls_hud=False,
        )
        self.assertTrue(any(line.startswith("blacklist=") for line in file_lines))
        self.assertNotIn("blacklist=", env_cfg)
        self.assertIn("preset=2", env_cfg)
        self.assertIn("autostart_log=1", env_cfg)

        # Without a fresh MangoHud CSV or Gamescope stats file, do not fabricate 60.0 FPS.
        fps_v, ft_v = launcher._read_live_fps_telemetry(running_now=False)
        self.assertIsNone(fps_v)
        self.assertIsNone(ft_v)


if __name__ == "__main__":
    unittest.main()
