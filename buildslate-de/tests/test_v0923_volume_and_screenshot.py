"""Tests for v0.9.25: volume unit normalization, wpctl/pactl/amixer fallbacks,
hardware keyboard/remote volume & mute keys, and Quick Guide Screenshot action.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
DE_ROOT = REPO_ROOT / "buildslate-de"
NATIVE_ROOT = DE_ROOT / "native"

for p in (str(DE_ROOT), str(NATIVE_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

import launcher  # noqa: E402
from services.library_client import BackendClient  # noqa: E402
from ui.shell import main as native_main  # noqa: E402


class VolumeNormalizationAndFallbackTests(unittest.TestCase):
    def test_version_is_0923(self) -> None:
        self.assertEqual(launcher.VERSION, "0.9.25")

    def test_normalize_volume_float_accepts_unit_and_percent(self) -> None:
        self.assertAlmostEqual(launcher._normalize_volume_float(0.0), 0.0)
        self.assertAlmostEqual(launcher._normalize_volume_float(0.01), 0.01)
        self.assertAlmostEqual(launcher._normalize_volume_float(0.75), 0.75)
        self.assertAlmostEqual(launcher._normalize_volume_float(1.0), 1.0)
        self.assertAlmostEqual(launcher._normalize_volume_float(1), 1.0)
        self.assertAlmostEqual(launcher._normalize_volume_float(50), 0.50)
        self.assertAlmostEqual(launcher._normalize_volume_float(100), 1.0)
        self.assertAlmostEqual(launcher._normalize_volume_float(145), 1.0)
        self.assertAlmostEqual(launcher._normalize_volume_float(-5), 0.0)

    def test_native_normalize_volume_pct_avoids_1pct_truncation(self) -> None:
        self.assertEqual(native_main._normalize_volume_pct(0.0), 0)
        self.assertEqual(native_main._normalize_volume_pct(0.01), 1)
        self.assertEqual(native_main._normalize_volume_pct(0.42), 42)
        self.assertEqual(native_main._normalize_volume_pct(0.75), 75)
        self.assertEqual(native_main._normalize_volume_pct(1.0), 100)
        self.assertEqual(native_main._normalize_volume_pct(1), 100)
        self.assertEqual(native_main._normalize_volume_pct(65), 65)
        self.assertEqual(native_main._normalize_volume_pct(None, fallback=37), 37)

    def test_library_client_set_volume_sends_normalized_float(self) -> None:
        client = BackendClient(backend_url="http://127.0.0.1:1", session_token="tok")
        captured = {}

        def fake_req(method, path, payload=None, timeout=4.0):
            captured["method"] = method
            captured["path"] = path
            captured["payload"] = payload
            return True, 200, {"ok": True, "volume": 0.5, "volumePct": 50}

        with mock.patch.object(client, "_request_json", side_effect=fake_req):
            ok, _ = client.set_volume(50)
        self.assertTrue(ok)
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(captured["path"], "/api/system/volume")
        self.assertEqual(captured["payload"], {"volume": 0.5})

    def test_get_system_volume_falls_back_from_failed_wpctl_to_pactl(self) -> None:
        def fake_which(name: str):
            return f"/usr/bin/{name}" if name in ("wpctl", "pactl") else None

        def fake_run(argv, capture_output=True, text=True, timeout=2):
            if argv[0] == "wpctl":
                return subprocess.CompletedProcess(argv, 1, stdout="", stderr="not found")
            if argv[0] == "pactl":
                return subprocess.CompletedProcess(
                    argv,
                    0,
                    stdout="Volume: front-left: 42598 /  65% / -11.23 dB,   front-right: 42598 /  65% / -11.23 dB\n",
                    stderr="",
                )
            return subprocess.CompletedProcess(argv, 1, stdout="", stderr="")

        with mock.patch("launcher.shutil.which", side_effect=fake_which), mock.patch(
            "launcher.subprocess.run", side_effect=fake_run
        ):
            self.assertAlmostEqual(launcher.get_system_volume(), 0.65)

    def test_set_system_volume_falls_back_to_pactl_when_wpctl_fails(self) -> None:
        calls = []

        def fake_which(name: str):
            return f"/usr/bin/{name}" if name in ("wpctl", "pactl") else None

        def fake_run(argv, capture_output=True, text=True, timeout=2):
            calls.append(argv)
            if argv[0] == "wpctl":
                return subprocess.CompletedProcess(argv, 1, stdout="", stderr="fail")
            return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")

        with mock.patch("launcher.shutil.which", side_effect=fake_which), mock.patch(
            "launcher.subprocess.run", side_effect=fake_run
        ):
            out = launcher.set_system_volume(0.45)
        self.assertAlmostEqual(out, 0.45)
        self.assertEqual(calls[0][0], "wpctl")
        self.assertEqual(calls[1], ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "45%"])

    def test_step_system_volume_unmutes_when_raising(self) -> None:
        state = {"vol": 0.40, "muted": True}

        def fake_get_vol():
            return state["vol"]

        def fake_set_vol(v):
            state["vol"] = launcher._normalize_volume_float(v)
            return state["vol"]

        def fake_get_mute():
            return state["muted"]

        def fake_set_mute(m=None):
            state["muted"] = bool(m) if m is not None else (not state["muted"])
            return state["muted"]

        with mock.patch("launcher.get_system_volume", side_effect=fake_get_vol), mock.patch(
            "launcher.set_system_volume", side_effect=fake_set_vol
        ), mock.patch("launcher.get_system_mute", side_effect=fake_get_mute), mock.patch(
            "launcher.set_system_mute", side_effect=fake_set_mute
        ):
            vol, muted = launcher.step_system_volume(0.05)
        self.assertAlmostEqual(vol, 0.45)
        self.assertFalse(muted)


class MediaKeysAndScreenshotTests(unittest.TestCase):
    def test_media_volume_device_accepts_remote_consumer_control_with_volume_keys(self) -> None:
        def fake_ioctl(fd, req, buf):
            if req == launcher._EVIOCGNAME_128:
                b = b"USB Wireless Remote Consumer Control\x00"
                buf[: len(b)] = b
            elif req == launcher._EVIOCGBIT_KEY_96:
                for code in (113, 114, 115):
                    buf[code // 8] |= 1 << (code % 8)

        with mock.patch("launcher.fcntl.ioctl", side_effect=fake_ioctl):
            self.assertTrue(launcher._is_evdev_media_volume_device(99, "/dev/input/event15"))

    def test_media_volume_device_rejects_gamepad_and_virtual(self) -> None:
        def fake_ioctl_gamepad(fd, req, buf):
            if req == launcher._EVIOCGNAME_128:
                b = b"Xbox Wireless Controller\x00"
                buf[: len(b)] = b
            elif req == launcher._EVIOCGBIT_KEY_96:
                buf[115 // 8] |= 1 << (115 % 8)

        with mock.patch("launcher.fcntl.ioctl", side_effect=fake_ioctl_gamepad):
            self.assertFalse(launcher._is_evdev_media_volume_device(99, "/dev/input/event16"))

        def fake_ioctl_btn_mode(fd, req, buf):
            if req == launcher._EVIOCGNAME_128:
                b = b"Unknown HID\x00"
                buf[: len(b)] = b
            elif req == launcher._EVIOCGBIT_KEY_96:
                buf[0x13C // 8] |= 1 << (0x13C % 8)
                buf[115 // 8] |= 1 << (115 % 8)

        with mock.patch("launcher.fcntl.ioctl", side_effect=fake_ioctl_btn_mode):
            self.assertFalse(launcher._is_evdev_media_volume_device(99, "/dev/input/event17"))

    def test_take_screenshot_prefers_spectacle_and_returns_path(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            def fake_xdg(key, fallback):
                return tmp

            def fake_which(name):
                return "/usr/bin/spectacle" if name == "spectacle" else None

            def fake_run(argv, capture_output=True, text=True, timeout=8):
                out_idx = argv.index("-o") + 1
                Path(argv[out_idx]).write_bytes(b"\x89PNG\r\n\x1a\nfake")
                return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")

            with mock.patch("launcher._xdg_dir", side_effect=fake_xdg), mock.patch(
                "launcher.shutil.which", side_effect=fake_which
            ), mock.patch("launcher.subprocess.run", side_effect=fake_run):
                ok, msg, shot_path = launcher._take_screenshot(delay_ms=0)
            self.assertTrue(ok)
            self.assertIn("Screenshot saved:", msg)
            self.assertTrue(shot_path.startswith(os.path.join(tmp, "Screenshots")))
            self.assertTrue(os.path.isfile(shot_path))

    def test_guide_bar_and_web_ui_include_screenshot_tile(self) -> None:
        guide_qml = (NATIVE_ROOT / "ui" / "shell" / "GuideBar.qml").read_text(encoding="utf-8")
        icon_qml = (NATIVE_ROOT / "ui" / "shell" / "VectorIcon.qml").read_text(encoding="utf-8")
        app_js = (DE_ROOT / "js" / "app.js").read_text(encoding="utf-8")
        state_js = (DE_ROOT / "js" / "state.js").read_text(encoding="utf-8")
        self.assertIn('id: "screenshot"', guide_qml)
        self.assertIn('quickActionRequested("screenshot"', guide_qml)
        self.assertIn('glyph === "camera"', icon_qml)
        self.assertIn('id: "screenshot"', app_js)
        self.assertIn('action: "screenshot"', app_js)
        self.assertIn('"screenshot"', state_js)


if __name__ == "__main__":
    unittest.main()
