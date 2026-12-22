#!/usr/bin/env python3
"""PySide6 QML host for BuildSlateOS Native Phase N0-B (v0.8.2).

Opens as the primary shell after updating to v0.8.2, with:
- Exact v0.7.41 dark/midnight/black/light tokens
- Read-only ProDesk Self-Check screen
- LayerShellQt test overlay launcher
- Clear Switch Back to Old Version (v0.7.41) button (zero terminal)
- Real Check for Updates / Install Update button (reusing update-de.sh)
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Dict, List

NATIVE_ROOT = Path(__file__).resolve().parent.parent.parent
APP_ROOT = NATIVE_ROOT.parent
if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.self_check import run_self_check, summarize_results, to_dict_list
from services.ui_mode import EXIT_SWITCH_TO_LEGACY, MODE_LEGACY, write_ui_mode
from services.updater import check_for_updates, find_updater_script
from services.watchdog import clear_pending_update, read_pending_update
from version import LEGACY_BASELINE_VERSION, VERSION


def _find_overlay_binary() -> str | None:
    override = os.environ.get("BUILDSLATE_OVERLAY_HOST", "").strip()
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    for cand in (
        NATIVE_ROOT / "bin" / "buildslate-overlay-host",
        NATIVE_ROOT / "overlay-host" / "build" / "buildslate-overlay-host",
        Path("/opt/buildslate-de/native/bin/buildslate-overlay-host"),
        Path("/opt/buildslate-native/bin/buildslate-overlay-host"),
        Path("/usr/local/bin/buildslate-overlay-host"),
    ):
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    return shutil.which("buildslate-overlay-host")


def _find_legacy_launcher() -> Path | None:
    candidates = [APP_ROOT / "launcher.py"]
    env_home = os.environ.get("BUILDSLATE_DE_HOME", "").strip()
    if env_home:
        candidates.insert(0, Path(env_home) / "launcher.py")
    candidates.extend([
        Path("/opt/buildslate-de/launcher.py"),
        Path.home() / ".local" / "share" / "buildslate-de" / "launcher.py",
    ])
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def main() -> int:
    try:
        from PySide6.QtCore import Property, QObject, QUrl, Signal, Slot
        from PySide6.QtGui import QGuiApplication
        from PySide6.QtQml import QQmlApplicationEngine
    except ImportError as exc:
        print(
            "PySide6 is not installed. Run the BuildSlateDE updater or install python3-pyside6.",
            file=sys.stderr,
        )
        print(f"Import detail: {exc}", file=sys.stderr)
        return 1

    app = QGuiApplication(sys.argv)
    app.setApplicationName("BuildSlateOS Native")
    app.setApplicationVersion(VERSION)

    class ShellBridge(QObject):
        checksChanged = Signal()
        statusChanged = Signal()
        updateStateChanged = Signal()

        def __init__(self) -> None:
            super().__init__()
            self._checks: List[Dict[str, str]] = []
            self._summary: Dict[str, int] = {"PASS": 0, "WARN": 0, "FAIL": 0, "UNSURE": 0}
            self._status_message = ""
            self._update_busy = False
            self._update_available = False
            self._latest_version = ""
            self._update_button_label = "Check for Updates"
            self.refreshChecks()

        @Property(str, constant=True)
        def version(self) -> str:
            return VERSION

        @Property(str, constant=True)
        def legacyVersion(self) -> str:
            return LEGACY_BASELINE_VERSION

        @Property("QVariantList", notify=checksChanged)
        def checks(self) -> List[Dict[str, str]]:
            return self._checks

        @Property("QVariantMap", notify=checksChanged)
        def summary(self) -> Dict[str, int]:
            return self._summary

        @Property(str, notify=statusChanged)
        def statusMessage(self) -> str:
            return self._status_message

        @Property(bool, notify=updateStateChanged)
        def updateBusy(self) -> bool:
            return self._update_busy

        @Property(bool, notify=updateStateChanged)
        def updateAvailable(self) -> bool:
            return self._update_available

        @Property(str, notify=updateStateChanged)
        def updateButtonLabel(self) -> str:
            return self._update_button_label

        def _set_status(self, msg: str) -> None:
            self._status_message = msg
            self.statusChanged.emit()

        @Slot()
        def refreshChecks(self) -> None:
            raw = run_self_check()
            self._checks = to_dict_list(raw)
            self._summary = summarize_results(raw)
            self._status_message = ""
            self.checksChanged.emit()
            self.statusChanged.emit()

        @Slot()
        def launchTestOverlay(self) -> None:
            binary = _find_overlay_binary()
            if not binary:
                self._set_status(
                    "Overlay helper (buildslate-overlay-host) is missing. "
                    "Grab the latest release update via Check for Updates."
                )
                return
            try:
                subprocess.Popen([binary, "--test-overlay"], start_new_session=True)
                self._set_status(f"Launched test overlay ({binary}). Check above a fullscreen game.")
            except OSError as exc:
                self._set_status(f"Failed to launch overlay helper: {exc}")

        @Slot()
        def switchToLegacy(self) -> None:
            write_ui_mode(MODE_LEGACY)
            managed = os.environ.get("BUILDSLATE_MANAGED_LAUNCH") == "1"
            if managed:
                # Exit code 42 tells launcher.py / buildslate-de-inner to launch legacy UI immediately
                app.exit(EXIT_SWITCH_TO_LEGACY)
                return
            launcher = _find_legacy_launcher()
            if launcher is not None:
                try:
                    env = dict(os.environ)
                    env["BUILDSLATE_FORCE_LEGACY"] = "1"
                    subprocess.Popen(
                        [sys.executable, str(launcher), "--legacy"],
                        env=env,
                        start_new_session=True,
                    )
                    app.exit(0)
                    return
                except OSError as exc:
                    self._set_status(f"Could not launch old version (v{LEGACY_BASELINE_VERSION}): {exc}")
                    return
            self._set_status(f"Could not find legacy launcher.py (v{LEGACY_BASELINE_VERSION}).")

        @Slot()
        def checkOrInstallUpdate(self) -> None:
            if self._update_busy:
                return
            if self._update_available:
                self._start_install_update()
            else:
                self._start_check_update()

        def _start_check_update(self) -> None:
            self._update_busy = True
            self._update_button_label = "Checking…"
            self.updateStateChanged.emit()
            self._set_status("Checking GitHub for updates…")

            def _worker() -> None:
                res = check_for_updates(VERSION)
                self._update_busy = False
                self._update_available = res.update_available
                self._latest_version = res.latest_version
                if res.update_available:
                    self._update_button_label = f"Install Update (v{res.latest_version})"
                else:
                    self._update_button_label = "Check for Updates"
                self.updateStateChanged.emit()
                self._set_status(res.message)

            threading.Thread(target=_worker, daemon=True, name="native-update-check").start()

        def _start_install_update(self) -> None:
            updater = find_updater_script(APP_ROOT)
            if updater is None:
                self._set_status("Could not find update-de.sh to install the update.")
                return
            target_label = f"v{self._latest_version}" if self._latest_version else "latest"
            self._update_busy = True
            self._update_button_label = f"Updating to {target_label}…"
            self.updateStateChanged.emit()
            self._set_status(f"Downloading & installing {target_label} (enter your password if prompted)…")

            def _worker() -> None:
                cmd = ["pkexec", "bash", str(updater), "--online"]
                if not shutil.which("pkexec"):
                    cmd = ["bash", str(updater), "--online"]
                try:
                    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
                    if proc.returncode == 0:
                        self._update_busy = False
                        self._update_available = False
                        self._update_button_label = "Updated — Restart App"
                        self.updateStateChanged.emit()
                        self._set_status(
                            f"Updated cleanly to {target_label}! Close and reopen (or log out/in) to launch {target_label}."
                        )
                    else:
                        err = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()
                        tail = err.splitlines()[-1] if err else f"exit code {proc.returncode}"
                        self._update_busy = False
                        self._update_button_label = f"Retry Update ({target_label})"
                        self.updateStateChanged.emit()
                        self._set_status(f"Update failed: {tail}")
                except Exception as exc:
                    self._update_busy = False
                    self._update_button_label = f"Retry Update ({target_label})"
                    self.updateStateChanged.emit()
                    self._set_status(f"Update failed: {exc}")

            threading.Thread(target=_worker, daemon=True, name="native-update-install").start()

    engine = QQmlApplicationEngine()
    engine.addImportPath(str(NATIVE_ROOT / "ui"))

    bridge = ShellBridge()
    engine.rootContext().setContextProperty("bridge", bridge)

    qml_file = Path(__file__).resolve().parent / "Main.qml"
    engine.load(QUrl.fromLocalFile(str(qml_file)))
    if not engine.rootObjects():
        print("Failed to load Main.qml", file=sys.stderr)
        return 1

    # Acknowledge a healthy startup only AFTER Main.qml loads successfully
    if read_pending_update() is not None:
        clear_pending_update()

    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
