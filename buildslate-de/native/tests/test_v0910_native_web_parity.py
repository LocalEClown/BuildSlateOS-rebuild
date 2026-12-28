"""Unit tests for BuildSlateOS Native Shell v0.9.10 1:1 Web UI parity.

Covers:
- Pure-Python PCM WAV sound engine (4 UI SFX presets x 3 kinds + 10 splash chimes)
- Audio config extraction & SoundEngine caching
- Library enrichment metadata fields for Game Details 1:1 parity
- QML static parity & strict Qt6 import hygiene across all Native Shell QML files
- Centered carousel, focus halo glow, dimming, Splash/Launch overlays, 8 Settings
  categories, Game Details 5-stat + 6-action bottom bar, and 16-tile Guide Bar.
"""

from __future__ import annotations

import io
import struct
import sys
import tempfile
import unittest
import wave
from pathlib import Path

NATIVE_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = NATIVE_ROOT.parent
SHELL_DIR = NATIVE_ROOT / "ui" / "shell"
ASSETS_DIR = NATIVE_ROOT / "ui" / "assets"

if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.library_client import BackendClient, enrich_item_for_qml
from services.sound_engine import (
    SAMPLE_RATE,
    SoundEngine,
    VALID_SFX_KINDS,
    VALID_SFX_PRESETS,
    VALID_SPLASH_PRESETS,
    extract_audio_config,
    synthesize_splash_wav,
    synthesize_ui_sfx_wav,
)
from version import VERSION


def _assert_valid_wav_with_signal(tc: unittest.TestCase, data: bytes, label: str) -> None:
    tc.assertGreater(len(data), 44, f"{label}: WAV too small")
    tc.assertEqual(data[:4], b"RIFF", f"{label}: missing RIFF header")
    tc.assertEqual(data[8:12], b"WAVE", f"{label}: missing WAVE marker")
    with wave.open(io.BytesIO(data), "rb") as wf:
        tc.assertEqual(wf.getnchannels(), 1, f"{label}: expected mono")
        tc.assertEqual(wf.getsampwidth(), 2, f"{label}: expected 16-bit PCM")
        tc.assertEqual(wf.getframerate(), SAMPLE_RATE, f"{label}: expected 44.1kHz")
        nframes = wf.getnframes()
        tc.assertGreater(nframes, 500, f"{label}: too few frames")
        raw = wf.readframes(nframes)
    samples = struct.unpack(f"<{len(raw) // 2}h", raw)
    peak = max(abs(s) for s in samples)
    tc.assertGreater(peak, 200, f"{label}: audio buffer appears silent (peak={peak})")


class TestSoundEngineV0910(unittest.TestCase):
    def test_all_ui_sfx_presets_and_kinds_synthesize_valid_wav(self) -> None:
        self.assertEqual(VALID_SFX_PRESETS, ("glass", "crisp", "wood", "minimal"))
        self.assertEqual(VALID_SFX_KINDS, ("move", "confirm", "back"))
        for preset in VALID_SFX_PRESETS:
            for kind in VALID_SFX_KINDS:
                wav = synthesize_ui_sfx_wav(kind, preset=preset, volume=0.65)
                _assert_valid_wav_with_signal(self, wav, f"sfx:{preset}:{kind}")

    def test_all_ten_splash_chimes_synthesize_valid_wav(self) -> None:
        self.assertEqual(len(VALID_SPLASH_PRESETS), 10)
        for preset in VALID_SPLASH_PRESETS:
            wav = synthesize_splash_wav(preset=preset, volume=0.65)
            _assert_valid_wav_with_signal(self, wav, f"splash:{preset}")

    def test_extract_audio_config_handles_defaults_and_percentages(self) -> None:
        default_cfg = extract_audio_config({})
        self.assertTrue(default_cfg["enableSfx"])
        self.assertEqual(default_cfg["sfxPreset"], "glass")
        self.assertEqual(default_cfg["splashSoundPreset"], "ps1")
        self.assertEqual(default_cfg["splashStyle"], "bloom")
        self.assertAlmostEqual(default_cfg["sfxVolume"], 0.55, places=2)
        self.assertAlmostEqual(default_cfg["musicVolume"], 0.35, places=2)

        custom = extract_audio_config(
            {
                "audio": {
                    "enableSfx": False,
                    "sfxVolume": 80,
                    "sfxPreset": "wood",
                    "enableMusic": False,
                    "musicVolume": 25,
                },
                "splashSoundEnabled": False,
                "splashSoundPreset": "ps5",
                "splashStyle": "orbit",
            }
        )
        self.assertFalse(custom["enableSfx"])
        self.assertAlmostEqual(custom["sfxVolume"], 0.8, places=2)
        self.assertEqual(custom["sfxPreset"], "wood")
        self.assertFalse(custom["enableMusic"])
        self.assertAlmostEqual(custom["musicVolume"], 0.25, places=2)
        self.assertFalse(custom["splashSoundEnabled"])
        self.assertEqual(custom["splashSoundPreset"], "ps5")
        self.assertEqual(custom["splashStyle"], "orbit")

    def test_sound_engine_caches_wav_and_handles_missing_player(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            engine = SoundEngine(cache_dir=Path(tmp))
            engine._player = None  # simulate headless CI with no audio daemon
            wav_path = engine._ensure_sfx_wav("confirm", "glass", 55)
            self.assertIsNotNone(wav_path)
            assert wav_path is not None
            self.assertTrue(wav_path.is_file())
            self.assertGreater(wav_path.stat().st_size, 44)
            # Re-fetching hits in-memory cache
            self.assertEqual(engine._ensure_sfx_wav("confirm", "glass", 55), wav_path)
            # Playback returns False cleanly without crashing when player is absent
            self.assertFalse(engine.play_sfx("confirm"))
            self.assertFalse(engine.play_splash("ps1"))


class TestLibraryClientParityV0910(unittest.TestCase):
    def test_enrich_item_for_qml_exposes_details_fields(self) -> None:
        item = {
            "id": "steam:1145360",
            "title": "Hades",
            "source": "steam",
            "category": "Game",
            "favorite": True,
            "pinned": True,
            "genres": ["Action", "Indie", "RPG"],
            "developer": "Supergiant Games",
            "releaseDate": "Sep 17, 2020",
            "playersNow": 2770,
            "hltbMain": "22 h",
            "hltbExtra": "35 h",
            "hltbComp": "95 h",
            "playtime_minutes": 2898,
            "appid": "1145360",
            "runner": "steam",
        }
        enriched = enrich_item_for_qml(
            item,
            ui_cfg={"favs": ["steam:1145360"], "dockPinnedIds": ["steam:1145360"]},
        )
        self.assertTrue(enriched["favorite"])
        self.assertTrue(enriched["pinned"])
        self.assertEqual(enriched["developer"], "Supergiant Games")
        self.assertEqual(enriched["releaseDate"], "Sep 17, 2020")
        self.assertEqual(enriched["playersNow"], 2770)
        self.assertEqual(enriched["hltbMain"], "22 h")
        self.assertEqual(enriched["hltbExtra"], "35 h")
        self.assertEqual(enriched["hltbComp"], "95 h")
        self.assertEqual(enriched["appid"], 1145360)
        self.assertIn("Action", enriched["genres"])

    def test_backend_client_exposes_v0910_endpoints(self) -> None:
        for method in (
            "fetch_game_info",
            "uninstall_item",
            "list_backups",
            "create_backup",
            "restore_latest_backup",
        ):
            self.assertTrue(
                callable(getattr(BackendClient, method, None)),
                f"BackendClient missing {method}",
            )


class TestQmlWebParityAndHygieneV0910(unittest.TestCase):
    def test_version_is_0910(self) -> None:
        self.assertEqual(VERSION, "0.9.17")

    def test_bundled_svg_asset_exists(self) -> None:
        svg_path = ASSETS_DIR / "icon.svg"
        self.assertTrue(svg_path.is_file(), "native/ui/assets/icon.svg missing")
        svg = svg_path.read_text(encoding="utf-8")
        self.assertIn("<svg", svg)
        self.assertIn("</svg>", svg)

    def test_no_forbidden_qml_imports_anywhere(self) -> None:
        qml_files = list(NATIVE_ROOT.rglob("*.qml"))
        self.assertGreaterEqual(len(qml_files), 10)
        forbidden = ("Qt5Compat", "QtQuick.Effects", "QtMultimedia")
        for path in qml_files:
            src = path.read_text(encoding="utf-8")
            for bad in forbidden:
                self.assertNotIn(
                    bad,
                    src,
                    f"Forbidden Qt6 QML import '{bad}' found in {path.relative_to(NATIVE_ROOT)}",
                )

    def test_main_qml_centers_carousel_and_wires_overlays(self) -> None:
        src = (SHELL_DIR / "Main.qml").read_text(encoding="utf-8")
        self.assertIn("ListView.StrictlyEnforceRange", src)
        self.assertIn("preferredHighlightBegin", src)
        self.assertIn("preferredHighlightEnd", src)
        self.assertIn("distanceFromFocus", src)
        self.assertIn("SplashOverlay {", src)
        self.assertIn("LaunchOverlay {", src)
        self.assertIn("playSfx(", src)

    def test_game_card_has_focus_glow_and_unfocused_dimming(self) -> None:
        src = (SHELL_DIR / "GameCard.qml").read_text(encoding="utf-8")
        self.assertIn("Theme.focusScale", src)
        self.assertIn("distanceFromFocus", src)
        self.assertIn("Theme.cardGlowColor", src)
        self.assertIn("Theme.accent2", src)

    def test_splash_and_launch_overlays_exist_and_use_svg_mark(self) -> None:
        splash = (SHELL_DIR / "SplashOverlay.qml").read_text(encoding="utf-8")
        self.assertIn("../assets/icon.svg", splash)
        self.assertIn("bloom", splash)
        self.assertIn("lines", splash)
        self.assertIn("orbit", splash)
        self.assertIn("0.9.17", splash)

        launch = (SHELL_DIR / "LaunchOverlay.qml").read_text(encoding="utf-8")
        self.assertIn("Return to Launcher", launch)
        self.assertIn("Force Stop", launch)

    def test_game_details_modal_matches_web_ui_layout(self) -> None:
        src = (SHELL_DIR / "GameDetailsModal.qml").read_text(encoding="utf-8")
        for label in (
            "TOTAL PLAYTIME",
            "CATEGORY",
            "MAIN STORY",
            "MAIN + EXTRAS",
            "COMPLETIONIST",
        ):
            self.assertIn(label, src, f"GameDetailsModal missing stat label '{label}'")
        for icon in ("gear", "power", "volume", "star", "pin", "trash"):
            self.assertIn(icon, src, f"GameDetailsModal missing action icon '{icon}'")

    def test_settings_modal_has_all_eight_web_ui_categories(self) -> None:
        src = (SHELL_DIR / "SettingsModal.qml").read_text(encoding="utf-8")
        for category in (
            "Desktop & System",
            "Controls",
            "Display",
            "Audio",
            "Layout",
            "Libraries",
            "Running Tasks",
            "Developer",
        ):
            self.assertIn(category, src, f"SettingsModal missing category '{category}'")

    def test_guide_bar_has_16_quick_controls_and_3_audio_sliders(self) -> None:
        src = (SHELL_DIR / "GuideBar.qml").read_text(encoding="utf-8")
        self.assertIn("../assets/icon.svg", src)
        for slider in (
            "Master System Volume",
            "Launcher Music Volume",
            "Launcher SFX Volume",
        ):
            self.assertIn(slider, src, f"GuideBar missing slider '{slider}'")
        for tile in (
            "Mute All",
            "Mic Mute",
            "FPS Overlay",
            "Game Mode",
            "Night Light",
            "Stay Awake",
            "Wi-Fi",
            "Bluetooth",
            "Airplane",
            "Do Not Disturb",
            "Bright -",
            "Bright +",
            "Theme Music",
            "Sys Monitor",
            "Console",
            "Files",
        ):
            self.assertIn(tile, src, f"GuideBar missing quick control tile '{tile}'")


if __name__ == "__main__":
    unittest.main()
