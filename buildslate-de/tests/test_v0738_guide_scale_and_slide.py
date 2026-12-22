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
    def test_versions_are_v0_7_40(self) -> None:
        self.assertEqual(launcher.VERSION, "0.7.40")

    def test_locked_055_scale_and_configurable_drawer_width(self) -> None:
        dw_1080, h_1080, zoom_1080 = overlay_mod._compute_drawer_metrics(1920, 1080)
        self.assertEqual(zoom_1080, 0.55)
        self.assertEqual(dw_1080, 380)
        self.assertEqual(h_1080, 1080)

        # User-selected width is honored directly across 240px..760px while keeping zoom locked at 0.55x.
        dw_520, _, zoom_520 = overlay_mod._compute_drawer_metrics(1920, 1080, guide_width_pref=520)
        self.assertEqual(zoom_520, 0.55)
        self.assertEqual(dw_520, 520)

        # Out-of-range values clamp cleanly to [240, 760] and to 92% of smaller displays.
        dw_low, _, _ = overlay_mod._compute_drawer_metrics(1920, 1080, guide_width_pref=120)
        self.assertEqual(dw_low, 240)
        dw_high, _, _ = overlay_mod._compute_drawer_metrics(1920, 1080, guide_width_pref=999)
        self.assertEqual(dw_high, 760)
        dw_narrow_screen, _, _ = overlay_mod._compute_drawer_metrics(700, 500, guide_width_pref=760)
        self.assertEqual(dw_narrow_screen, int(round(700 * 0.92)))

        # shellMetrics drawerWidthPx is honored when guide_width_pref is not explicitly passed.
        sm = {"screenW": 1920, "screenH": 1080, "scale": 0.85, "drawerWidthPx": 460}
        dw_sm, _, zoom_sm = overlay_mod._compute_drawer_metrics(1920, 1080, shell_metrics=sm, guide_scale_pref="auto")
        self.assertEqual(zoom_sm, 0.55)
        self.assertEqual(dw_sm, 460)

        dw_720, h_720, zoom_720 = overlay_mod._compute_drawer_metrics(1280, 720)
        self.assertEqual(zoom_720, 0.55)
        self.assertEqual(dw_720, 380)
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

    def test_width_slider_and_css_js_slide_in_configured(self) -> None:
        index_html = _INDEX_PATH.read_text(encoding="utf-8")
        self.assertNotIn("guide-scale-range", index_html)
        self.assertNotIn("guide-scale-reset-btn", index_html)
        self.assertIn('id="guide-width-range"', index_html)
        self.assertIn('id="guide-width-val"', index_html)
        self.assertIn('id="guide-width-reset-btn"', index_html)

        state_js = _STATE_PATH.read_text(encoding="utf-8")
        self.assertIn('guideScale: "0.55"', state_js)
        self.assertIn('merged.guideScale = "0.55"', state_js)
        self.assertIn("guideWidth: 380", state_js)

        css = _CSS_PATH.read_text(encoding="utf-8")
        self.assertIn("width: min(var(--guide-drawer-w, 691px), 92vw);", css)
        self.assertIn("width: min(var(--guide-drawer-w, 691px), calc(92vw / var(--guide-rel-zoom, 1)));", css)
        self.assertIn(".guide-overlay.guide-anim-prep .guide-drawer", css)
        self.assertIn(".guide-overlay.guide-anim-out .guide-drawer", css)
        self.assertIn("transform: translate3d(100%, 0, 0);", css)
        self.assertIn("transform: translate3d(-100%, 0, 0);", css)

        app_js = _APP_PATH.read_text(encoding="utf-8")
        self.assertIn("LOCKED_GUIDE_SCALE = 0.55", app_js)
        self.assertIn("GUIDE_DEFAULT_WIDTH_PX = 380", app_js)
        self.assertIn('ov.classList.add("guide-anim-prep")', app_js)
        self.assertIn('ov.classList.add("guide-anim-out")', app_js)


if __name__ == "__main__":
    unittest.main()
