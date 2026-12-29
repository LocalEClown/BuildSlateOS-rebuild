"""Regression tests for v0.8.3 updater 60% SHA-256 verification freeze."""

import hashlib
import importlib.util
import io
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

DE_ROOT = Path(__file__).resolve().parents[1]
LAUNCHER_PATH = DE_ROOT / "launcher.py"
DESKTOP_JS_PATH = DE_ROOT / "js" / "desktop.js"


def _load_launcher():
    spec = importlib.util.spec_from_file_location("buildslate_launcher_v083", str(LAUNCHER_PATH))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


launcher = _load_launcher()


class _FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()
        return False


class TestUpdaterChecksumStuckFix(unittest.TestCase):
    def test_version_is_086(self):
        self.assertEqual(launcher.VERSION, "0.9.25")

    def test_desktop_js_accepts_ok_false_stage_states(self):
        js = DESKTOP_JS_PATH.read_text(encoding="utf-8")
        # Ensure poller and sync no longer drop HTTP 200 payloads solely because ok is false.
        self.assertNotIn("if (!st || !st.ok) {\n        if (st && st.status === 401)", js)
        self.assertNotIn("async function syncUpdateStatus() {\n    const st = await apiGet(\"/api/desktop/update/status\");\n    if (!st || !st.ok) return null;", js)
        self.assertIn("typeof st.stage === \"string\"", js)
        self.assertIn("consecutivePollErrors >= 12", js)
        self.assertIn("hasStageState", js)

    def test_verify_sha256_retries_transient_error_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            arc = os.path.join(tmp, "buildslate-de-v0.8.3-linux.tar.gz")
            payload = b"hello-update"
            with open(arc, "wb") as f:
                f.write(payload)
            digest = hashlib.sha256(payload).hexdigest()
            calls = {"n": 0}

            def fake_urlopen(req, timeout=12):
                calls["n"] += 1
                if calls["n"] == 1:
                    raise urllib.error.URLError("temporary reset")
                return _FakeResp(f"{digest}  buildslate-de-v0.8.3-linux.tar.gz\n".encode("utf-8"))

            with mock.patch.object(launcher.urllib.request, "urlopen", side_effect=fake_urlopen):
                res = launcher._verify_update_archive_sha256(
                    arc,
                    asset_url="https://github.com/LocalEClown/BuildSlateOS-rebuild/releases/download/v0.8.3/buildslate-de-v0.8.3-linux.tar.gz",
                    checksum_url="https://github.com/LocalEClown/BuildSlateOS-rebuild/releases/download/v0.8.3/buildslate-de-v0.8.3-linux.tar.gz.sha256",
                )
            self.assertEqual(calls["n"], 2)
            self.assertTrue(res["ok"])
            self.assertEqual(res["status"], "verified")

    def test_verify_sha256_does_not_retry_404(self):
        with tempfile.TemporaryDirectory() as tmp:
            arc = os.path.join(tmp, "update.tar.gz")
            with open(arc, "wb") as f:
                f.write(b"payload")
            calls = {"n": 0}

            def fake_urlopen(req, timeout=12):
                calls["n"] += 1
                raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

            with mock.patch.object(launcher.urllib.request, "urlopen", side_effect=fake_urlopen):
                res = launcher._verify_update_archive_sha256(
                    arc,
                    asset_url="https://github.com/LocalEClown/BuildSlateOS-rebuild/releases/download/v0.8.3/update.tar.gz",
                    checksum_url="https://github.com/LocalEClown/BuildSlateOS-rebuild/releases/download/v0.8.3/update.tar.gz.sha256",
                )
            self.assertEqual(calls["n"], 1)
            self.assertFalse(res["ok"])
            self.assertTrue(res["requiresConfirm"])
            self.assertEqual(res["status"], "missing")

    def test_apply_update_keeps_asset_and_checksum_paired(self):
        captured = {}

        class _NoopThread:
            def __init__(self, target=None, daemon=None):
                captured["target"] = target

            def start(self):
                pass

        release_asset = "https://github.com/LocalEClown/BuildSlateOS-rebuild/releases/download/v0.8.3/buildslate-de-v0.8.3-linux.tar.gz"
        release_sha = release_asset + ".sha256"
        stale_branch_asset = "https://github.com/LocalEClown/BuildSlateOS-rebuild/archive/refs/heads/main.tar.gz"

        with (
            mock.patch.object(launcher, "_desktop_check_update", return_value={
                "latestVersion": "v0.8.3",
                "assetUrl": release_asset,
                "checksumUrl": release_sha,
            }),
            mock.patch.object(launcher.threading, "Thread", _NoopThread),
        ):
            st = launcher._desktop_apply_update({
                "latestVersion": "v0.8.3",
                "assetUrl": stale_branch_asset,
                "checksumUrl": "",
            })

        # Reset global update state so other tests see idle.
        launcher._set_de_update_state(running=False, stage="idle", ok=True, progressPct=0)

        self.assertEqual(st["assetUrl"], release_asset)
        self.assertEqual(st["checksumUrl"], release_sha)

    def test_cancel_update_resets_state_and_stops_pending_thread(self):
        captured = {}

        class _NoopThread:
            def __init__(self, target=None, daemon=None):
                captured["target"] = target

            def start(self):
                pass

        with (
            mock.patch.object(launcher, "_desktop_check_update", return_value={
                "latestVersion": "v0.8.4",
                "assetUrl": "https://github.com/LocalEClown/BuildSlateOS-rebuild/archive/refs/heads/main.tar.gz",
                "checksumUrl": "",
            }),
            mock.patch.object(launcher.threading, "Thread", _NoopThread),
        ):
            started = launcher._desktop_apply_update({"latestVersion": "v0.8.4"})
            self.assertTrue(started["running"])

            cancelled = launcher._desktop_cancel_update()
            self.assertTrue(cancelled["ok"])
            self.assertFalse(cancelled["running"])
            self.assertEqual(cancelled["stage"], "cancelled")
            self.assertEqual(cancelled["progressPct"], 0)

            # Even if the background thread wakes up afterwards, it must exit cleanly
            # without overwriting the cancelled state or touching the filesystem.
            captured["target"]()
            after = launcher._desktop_update_status()
            self.assertFalse(after["running"])
            self.assertEqual(after["stage"], "cancelled")

    def test_cancel_update_does_not_abort_restarting_state(self):
        launcher._set_de_update_state(ok=True, running=False, stage="restarting", progressPct=100)
        res = launcher._desktop_cancel_update()
        self.assertEqual(res["stage"], "restarting")
        launcher._set_de_update_state(ok=True, running=False, stage="idle", progressPct=0)

    def test_cancel_update_wired_in_desktop_and_app_js(self):
        js = DESKTOP_JS_PATH.read_text(encoding="utf-8")
        app_js = (DE_ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("async function cancelUpdate()", js)
        self.assertIn("/api/desktop/update/cancel", js)
        self.assertIn('mode: canCancel ? "cancel" : "busy"', js)
        self.assertIn("cancelUpdate,", js)
        self.assertGreaterEqual(app_js.count('u.mode === "cancel"'), 2)

    def test_branch_probe_discovers_latest_release_sha256_without_api(self):
        digest = "a" * 64
        repo = "LocalEClown/BuildSlateOS-rebuild"

        def fake_urlopen(req, timeout=8.0):
            url = req.full_url
            if url.endswith("/buildslate-de/launcher.py"):
                return _FakeResp(b'VERSION = "9.9.9"\n')
            if url == f"https://github.com/{repo}/releases/latest/download/buildslate-de-v9.9.9-linux.tar.gz.sha256":
                return _FakeResp(f"{digest}  buildslate-de-v9.9.9-linux.tar.gz\n".encode("utf-8"))
            raise urllib.error.HTTPError(url, 404, "Not Found", {}, None)

        with mock.patch.object(launcher.urllib.request, "urlopen", side_effect=fake_urlopen):
            cand, err = launcher._probe_branch_launcher_update(repo, default_branch="main")
        self.assertEqual(err, "")
        self.assertIsNotNone(cand)
        self.assertEqual(cand["source"], "release")
        self.assertEqual(
            cand["assetUrl"],
            f"https://github.com/{repo}/releases/latest/download/buildslate-de-v9.9.9-linux.tar.gz",
        )
        self.assertEqual(
            cand["checksumUrl"],
            f"https://github.com/{repo}/releases/latest/download/buildslate-de-v9.9.9-linux.tar.gz.sha256",
        )

    def test_check_update_flags_pending_release_build_when_branch_has_no_sha256(self):
        branch_cand = {
            "semver": (9, 9, 9),
            "tag": "v9.9.9",
            "name": "BuildSlateDE v9.9.9 (main)",
            "body": "Latest commit on main.",
            "htmlUrl": "https://github.com/LocalEClown/BuildSlateOS-rebuild/tree/main",
            "assetUrl": "https://github.com/LocalEClown/BuildSlateOS-rebuild/archive/refs/heads/main.tar.gz",
            "checksumUrl": "",
            "checksumName": "",
            "source": "branch",
            "isPrerelease": False,
        }
        with (
            mock.patch.object(launcher, "_github_api_get_json", return_value=([], 200, "")),
            mock.patch.object(launcher, "_probe_branch_launcher_update", return_value=(branch_cand, "")),
        ):
            res = launcher._desktop_check_update()
        self.assertTrue(res["ok"])
        self.assertTrue(res["updateAvailable"])
        self.assertTrue(res["pendingReleaseBuild"])
        self.assertFalse(res["hasChecksum"])
        self.assertIn("GitHub Actions may still be building v9.9.9", res["releaseNotes"])


if __name__ == "__main__":
    unittest.main()
