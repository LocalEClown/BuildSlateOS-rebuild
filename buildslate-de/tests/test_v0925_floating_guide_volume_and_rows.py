import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent


class TestV0925FloatingGuideVolumeAndRows(unittest.TestCase):
    def test_floating_guide_and_volume_windows_no_home_flash(self):
        main_qml = (ROOT / "native" / "ui" / "shell" / "Main.qml").read_text(encoding="utf-8")
        self.assertIn("id: guideHostWin", main_qml)
        self.assertIn('title: "BuildSlateOS Quick Guide"', main_qml)
        self.assertIn("id: volumeOsdWin", main_qml)
        self.assertIn('title: "BuildSlateOS Volume"', main_qml)
        self.assertIn("transientParent: null", main_qml)
        self.assertIn("Qt.WindowTransparentForInput", main_qml)
        self.assertIn("Qt.WindowDoesNotAcceptFocus", main_qml)
        self.assertIn("guideHostWin.showFullScreen()", main_qml)
        self.assertIn("function raiseHomeWindow()", main_qml)
        self.assertIn("duration: 100;", main_qml)

        main_py = (ROOT / "native" / "ui" / "shell" / "main.py").read_text(encoding="utf-8")
        self.assertIn("def syncGuideStateFromBackend(self)", main_py)
        self.assertIn("bridge.syncGuideStateFromBackend()", main_py)

        launcher_py = (ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("cap.indexOf('buildslateos volume') !== -1", launcher_py)
        self.assertIn("var isNativeGuideWin = function(w)", launcher_py)
        self.assertIn("cap.indexOf('buildslateos quick guide') !== -1", launcher_py)
        self.assertIn("if (ka && foc && !minz && hasNativeGuideWin)", launcher_py)

    def test_fast_volume_polling_native_and_web(self):
        lib_py = (ROOT / "native" / "services" / "library_client.py").read_text(encoding="utf-8")
        self.assertIn("def fetch_volume(self)", lib_py)
        self.assertIn("/api/system/volume", lib_py)

        main_py = (ROOT / "native" / "ui" / "shell" / "main.py").read_text(encoding="utf-8")
        self.assertIn("self._volume_poll_timer.start(180)", main_py)
        self.assertIn("def _poll_volume_async(self)", main_py)
        self.assertIn("self._volume_poll_inflight", main_py)

        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("_hwVolumePollInFlight", app_js)
        self.assertIn("}, 180);", app_js)

    def test_guide_two_row_collapsible_and_tile_toggles_native_and_web(self):
        guide_qml = (ROOT / "native" / "ui" / "shell" / "GuideBar.qml").read_text(encoding="utf-8")
        self.assertIn("property bool quickGridExpanded: false", guide_qml)
        self.assertIn("readonly property int collapsedTileCount: effectiveGridCols * 2", guide_qml)
        self.assertIn("id: moreTilesBtn", guide_qml)
        self.assertIn("More Quick Controls (+", guide_qml)
        self.assertIn("Show Fewer Controls", guide_qml)
        self.assertIn("property var localOverrides: ({})", guide_qml)
        self.assertIn("function effBool(", guide_qml)
        self.assertIn("function setLocalOverride(", guide_qml)
        self.assertIn("#e2e8f0", guide_qml)

        index_html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="guide-quick-more-btn"', index_html)
        css = (ROOT / "styles.css").read_text(encoding="utf-8")
        self.assertIn(".guide-qtile.row-collapsed", css)
        self.assertIn(".guide-quick-more-btn", css)
        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("let guideQuickExpanded = false;", app_js)
        self.assertIn(".guide-qtile:not(:disabled):not(.row-collapsed)", app_js)
        self.assertIn('$("#guide-quick-more-btn")?.addEventListener("click"', app_js)

    def test_version_0925(self):
        sys.path.insert(0, str(ROOT / "native"))
        import version  # type: ignore

        self.assertEqual(version.VERSION, "0.9.25")
        pkg = (REPO_ROOT / "package.json").read_text(encoding="utf-8")
        self.assertIn('"0.9.25"', pkg)


if __name__ == "__main__":
    unittest.main()
