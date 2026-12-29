import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent


class TestV0924RippleGuideOsd(unittest.TestCase):
    def test_smooth_gpu_card_ripple_native_and_web(self):
        game_card = (ROOT / "native" / "ui" / "shell" / "GameCard.qml").read_text(encoding="utf-8")
        self.assertIn("transform: Scale", game_card)
        self.assertIn("duration: 10800", game_card)
        self.assertIn("readonly property int ringCount: 4", game_card)
        self.assertNotIn("anchors.margins: -Math.round(spread)", game_card)

        css = (ROOT / "styles.css").read_text(encoding="utf-8")
        self.assertIn("animation: cardInwardRipple 10.8s linear infinite;", css)
        self.assertIn("animation-delay: -2.7s;", css)
        self.assertIn("animation-delay: -5.4s;", css)
        self.assertIn("animation-delay: -8.1s;", css)
        m = re.search(r"@keyframes cardInwardRipple\s*\{(.*?)\n\}", css, re.S)
        self.assertIsNotNone(m)
        opacities = [float(x) for x in re.findall(r"opacity:\s*([0-9.]+)", m.group(1))]
        self.assertTrue(opacities and max(opacities) <= 0.45, f"Expected soft opacity <= 0.45, got {opacities}")

    def test_top_bar_quick_guide_button_native_and_web(self):
        top_qml = (ROOT / "native" / "ui" / "shell" / "TopBar.qml").read_text(encoding="utf-8")
        self.assertIn("signal guideClicked()", top_qml)
        self.assertIn('iconName: "quick_guide"', top_qml)
        self.assertIn("root.tabs.length + 2", top_qml)

        vec_qml = (ROOT / "native" / "ui" / "shell" / "VectorIcon.qml").read_text(encoding="utf-8")
        self.assertIn('"quick_guide"', vec_qml)
        for glyph in ("touchpad", "mouse", "shield", "calculator", "keyboard"):
            self.assertIn(f'"{glyph}"', vec_qml)

        main_qml = (ROOT / "native" / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        self.assertIn("onGuideClicked: win.openGuideLocal(!win.guideOpen)", main_qml)
        self.assertIn("var topMax = (bridge ? bridge.tabs.length : 0) + 2", main_qml)

        index_html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="guide-btn"', index_html)
        self.assertLess(index_html.index('id="guide-btn"'), index_html.index('id="settings-btn"'))

        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn('$("#guide-btn")?.addEventListener("click"', app_js)
        self.assertIn("const totalTop = visibleTabs.length + 3;", app_js)

    def test_couchcast_volume_osd_native_web_and_backend(self):
        main_qml = (ROOT / "native" / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        self.assertIn("id: volumeOsd", main_qml)
        self.assertIn("function onVolumeOsdRequested(label, volPct, isMuted)", main_qml)
        self.assertIn("volumeOsd.showVolume(", main_qml)

        main_py = (ROOT / "native" / "ui" / "shell" / "main.py").read_text(encoding="utf-8")
        self.assertIn("volumeOsdRequested = Signal(str, int, bool)", main_py)
        self.assertIn("self._volume_osd_ready = False", main_py)

        launcher_py = (ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("def _bump_volume_seq():", launcher_py)
        self.assertIn('"volumeSeq": get_volume_event_seq()', launcher_py)

        index_html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="osd-sound-ico"', index_html)
        audio_js = (ROOT / "js" / "audio.js").read_text(encoding="utf-8")
        self.assertIn('el.classList.toggle("is-muted", isMutedState);', audio_js)
        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("startHardwareVolumeOsdWatcher", app_js)
        self.assertIn("j.volumeSeq > _lastSeenVolumeSeq", app_js)

    def test_native_guide_bar_tile_parity_with_web(self):
        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        m = re.search(r"const GUIDE_BUILT_IN_TILES = \[(.*?)\];", app_js, re.S)
        self.assertIsNotNone(m)
        web_ids = re.findall(r'id:\s*"([^"]+)"', m.group(1))
        self.assertGreaterEqual(len(web_ids), 23)

        guide_qml = (ROOT / "native" / "ui" / "shell" / "GuideBar.qml").read_text(encoding="utf-8")
        for tid in web_ids:
            self.assertIn(f'id: "{tid}"', guide_qml, f"Missing web Quick Guide tile '{tid}' in GuideBar.qml")
        self.assertIn("Force Native on Boot:", guide_qml)
        self.assertIn("toggleForceNativeRequested", guide_qml)

    def test_version_0924(self):
        sys.path.insert(0, str(ROOT / "native"))
        import version  # type: ignore

        self.assertEqual(version.VERSION, "0.9.27")
        pkg = (REPO_ROOT / "package.json").read_text(encoding="utf-8")
        self.assertIn('"0.9.27"', pkg)


if __name__ == "__main__":
    unittest.main()
