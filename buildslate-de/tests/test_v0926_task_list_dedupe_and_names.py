import importlib.util
import pathlib
import sys
import threading
import unittest
from unittest.mock import MagicMock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent


def _load_launcher_module():
    path = ROOT / "launcher.py"
    spec = importlib.util.spec_from_file_location("launcher_v0926_test", str(path))
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


class TestV0926TaskListDedupeAndNames(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.launcher = _load_launcher_module()

    def test_friendly_flatpak_and_reverse_dns_names(self):
        fn = self.launcher._friendly_app_name
        self.assertEqual(fn("tv.plex.PlexHTPC"), "Plex")
        self.assertEqual(fn("tv.plex.plexhtpc"), "Plex")
        self.assertEqual(fn("com.spotify.Client"), "Spotify")
        self.assertEqual(fn("com.discordapp.Discord"), "Discord")
        self.assertEqual(fn("org.mozilla.firefox"), "Firefox")
        self.assertEqual(fn("io.github.someone.CoolGame"), "Cool Game")
        self.assertEqual(fn("com.example.MyAppDesktop"), "My App")
        self.assertEqual(fn("Hades"), "Hades")

    def test_list_running_tasks_dedupes_flatpak_webapp_and_wmctrl(self):
        l = self.launcher
        fake_flatpaks = [
            (2001, "tv.plex.PlexHTPC"),
            (2002, "tv.plex.PlexHTPC"),
            (2003, "tv.plex.PlexHTPC"),
            (2004, "tv.plex.PlexHTPC"),
            (2005, "tv.plex.PlexHTPC"),
            (2006, "tv.plex.PlexHTPC"),
            (2007, "tv.plex.PlexHTPC"),
            (2008, "tv.plex.PlexHTPC"),
            (2009, "tv.plex.PlexHTPC"),
            (2010, "tv.plex.PlexHTPC"),
            (3001, "com.spotify.Client"),
            (3002, "com.spotify.Client"),
            (3003, "com.spotify.Client"),
            (4001, "org.freedesktop.portal.Desktop"),
        ]
        fake_wmctrl = (
            "0x001 0 2011 tv.plex.PlexHTPC.tv.plex.PlexHTPC host tv.plex.PlexHTPC\n"
            "0x002 0 3004 spotify.Spotify host Spotify\n"
            "0x003 0 5001 firefox.firefox host Mozilla Firefox\n"
        )
        fake_proc = MagicMock(stdout=fake_wmctrl, returncode=0)

        with patch.object(l, "_ACTIVE_RUNS", []), \
             patch.object(l, "_active_lock", threading.Lock()), \
             patch.object(l, "_launcher_browser_pids", return_value=[]), \
             patch.object(l, "_is_protected_system_pid", return_value=False), \
             patch.object(l, "_webapp_pids", return_value=[6001, 6002, 6003, 6004]), \
             patch.object(l, "_detect_running_steam_appids", return_value=set()), \
             patch.object(l, "_scan_flatpak_ps", return_value=fake_flatpaks), \
             patch.object(l.shutil, "which", return_value="/usr/bin/wmctrl"), \
             patch.object(l.subprocess, "run", return_value=fake_proc):
            tasks = l._list_running_tasks(lib_items=[])

        titles = [t["title"] for t in tasks]
        self.assertEqual(titles.count("Plex"), 1, f"Expected 1 Plex entry, got {tasks}")
        self.assertEqual(titles.count("Spotify"), 1, f"Expected 1 Spotify entry, got {tasks}")
        self.assertEqual(titles.count("Web App Window"), 1, f"Expected 1 Web App entry, got {tasks}")
        self.assertEqual(titles.count("Mozilla Firefox"), 1, f"Expected 1 Firefox entry, got {tasks}")
        self.assertNotIn("tv.plex.PlexHTPC", titles)
        self.assertNotIn("com.spotify.Client", titles)
        self.assertEqual(len(tasks), 4, f"Expected 4 deduped tasks, got {tasks}")
        # Keep underlying Flatpak ID for terminate targeting when unmatched in library
        plex_task = next(t for t in tasks if t["title"] == "Plex")
        self.assertEqual(plex_task["id"], "tv.plex.PlexHTPC")

    def test_version_0926(self):
        sys.path.insert(0, str(ROOT / "native"))
        import version  # type: ignore

        self.assertEqual(version.VERSION, "0.9.27")
        pkg = (REPO_ROOT / "package.json").read_text(encoding="utf-8")
        self.assertIn('"0.9.27"', pkg)


if __name__ == "__main__":
    unittest.main()
