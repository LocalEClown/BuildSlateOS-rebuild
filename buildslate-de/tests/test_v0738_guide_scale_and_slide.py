"""Unit tests for v0.7.38 locked 0.55x narrower Quick Guide Bar and smooth edge slide-in animations."""

from __future__ import annotations

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path


_TMP_HOME = tempfile.TemporaryDirectory(prefix="buildslate-de-v0738-test-")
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


launcher = _load_mod("buildslate_launcher_v0738", _LAUNCHER_PATH)
overlay_mod = _load_mod("buildslate_overlay_v0738", _OVERLAY_PATH)


class TestV0738GuideScaleAndSlide(unittest.TestCase):
    def test_versions_are_v0_7_38(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.38")

    def test_locked_055_scale_and_narrower_drawer_width(self) -> None:
        dw_1080, h_1080, zoom_1080 = overlay_mod._compute_drawer_metrics(1920, 1080)
        self.assertEqual(zoom_1080, 0.55)
        self.assertEqual(dw_1080, 242)
        self.assertEqual(h_1080, 1080)

        # Even if stale shellMetrics report old wider 417px @ 0.85x, drawer stays locked at narrower 242px @ 0.55x.
        stale_sm = {"screenW": 1920, "screenH": 1080, "scale": 0.85, "drawerWidthPx": 417}
        dw_stale, _, zoom_stale = overlay_mod._compute_drawer_metrics(1920, 1080, shell_metrics=stale_sm, guide_scale_pref="auto")
        self.assertEqual(zoom_stale, 0.55)
        self.assertEqual(dw_stale, 242)

        # Works cleanly on 720p displays without clamping back up to 280px.
        dw_720, h_720, zoom_720 = overlay_mod._compute_drawer_metrics(1280, 720)
        self.assertEqual(zoom_720, 0.55)
        self.assertEqual(dw_720, 242)
        self.assertEqual(h_720, 720)

    def test_wayland_reveal_timing_settles_before_slide_in_on_cold_map(self) -> None:
        cold = overlay_mod.plan_guide_reveal_timing(was_mapped=False)
        self.assertGreaterEqual(cold["delay_ms"], 90)
        self.assertEqual(cold["duration_ms"], 240)
        self.assertGreater(cold["post_reveal_focus_ms"], cold["delay_ms"] + cold["duration_ms"])

        warm = overlay_mod.plan_guide_reveal_timing(was_mapped=True)
        self.assertEqual(warm["delay_ms"], 0)
        self.assertEqual(warm["duration_ms"], 240)

        overlay_src = _OVERLAY_PATH.read_text(encoding="utf-8")
        self.assertIn("plan_guide_reveal_timing", overlay_src)
        self.assertNotIn("GLib.timeout_add(16, _begin_slide_in)", overlay_src)
        self.assertNotIn("GLib.timeout_add(16, _begin_slide3)", overlay_src)

    def test_ui_slider_removed_and_css_js_narrow_slide_in_configured(self) -> None:
        index_html = _INDEX_PATH.read_text(encoding="utf-8")
        self.assertNotIn("guide-scale-range", index_html)
        self.assertNotIn("guide-scale-reset-btn", index_html)

        state_js = _STATE_PATH.read_text(encoding="utf-8")
        self.assertIn('guideScale: "0.55"', state_js)
        self.assertIn('merged.guideScale = "0.55"', state_js)

        css = _CSS_PATH.read_text(encoding="utf-8")
        self.assertIn("width: min(440px, 92vw);", css)
        self.assertIn("width: min(440px, calc(92vw / var(--guide-rel-zoom, 1)));", css)
        self.assertIn(".guide-overlay.guide-anim-prep .guide-drawer", css)
        self.assertIn(".guide-overlay.guide-anim-out .guide-drawer", css)
        self.assertIn("transform: translate3d(100%, 0, 0);", css)
        self.assertIn("transform: translate3d(-100%, 0, 0);", css)

        app_js = _APP_PATH.read_text(encoding="utf-8")
        self.assertIn("LOCKED_GUIDE_SCALE = 0.55", app_js)
        self.assertIn("GUIDE_BASE_CSS_WIDTH = 440", app_js)
        self.assertIn('ov.classList.add("guide-anim-prep")', app_js)
        self.assertIn('ov.classList.add("guide-anim-out")', app_js)


if __name__ == "__main__":
    unittest.main()
