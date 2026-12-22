#!/usr/bin/env python3
"""PySide6 QML host for BuildSlateOS Native Phase N0-B.

Provides the hello-world fullscreen window, read-only ProDesk self-check
screen, and a button to launch the tiny C++ LayerShellQt test overlay.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Dict, List

NATIVE_ROOT = Path(__file__).resolve().parent.parent.parent
if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.self_check import run_self_check, summarize_results, to_dict_list
from services.watchdog import clear_pending_update, read_pending_update
from version import VERSION


def _find_overlay_binary() -> str | None:
    override = os.environ.get("BUILDSLATE_OVERLAY_HOST", "").strip()
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    for cand in (
        NATIVE_ROOT / "overlay-host" / "build" / "buildslate-overlay-host",
        NATIVE_ROOT / "bin" / "buildslate-overlay-host",
        Path("/opt/buildslate-native/bin/buildslate-overlay-host"),
        Path("/usr/local/bin/buildslate-overlay-host"),
    ):
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    return shutil.which("buildslate-overlay-host")


def main() -> int:
    try:
        from PySide6.QtCore import Property, QObject, QUrl, Signal, Slot
        from PySide6.QtGui import QGuiApplication
        from PySide6.QtQml import QQmlApplicationEngine
    except ImportError as exc:
        print(
            "PySide6 is not installed. On Fedora, install python3-pyside6 "
            "or run: python3 -m native.services.self_check",
            file=sys.stderr,
        )
        print(f"Import detail: {exc}", file=sys.stderr)
        return 1

    # Acknowledge a healthy startup if a pending update marker exists
    if read_pending_update() is not None:
        clear_pending_update()

    class ShellBridge(QObject):
        checksChanged = Signal()
        statusChanged = Signal()

        def __init__(self) -> None:
            super().__init__()
            self._checks: List[Dict[str, str]] = []
            self._summary: Dict[str, int] = {"PASS": 0, "WARN": 0, "FAIL": 0, "UNSURE": 0}
            self._status_message = ""
            self.refreshChecks()

        @Property(str, constant=True)
        def version(self) -> str:
            return VERSION

        @Property("QVariantList", notify=checksChanged)
        def checks(self) -> List[Dict[str, str]]:
            return self._checks

        @Property("QVariantMap", notify=checksChanged)
        def summary(self) -> Dict[str, int]:
            return self._summary

        @Property(str, notify=statusChanged)
        def statusMessage(self) -> str:
            return self._status_message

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
                self._status_message = (
                    "Overlay helper (buildslate-overlay-host) is not built or installed yet. "
                    "Build it via GitHub Actions or CMake in native/overlay-host/."
                )
                self.statusChanged.emit()
                return
            try:
                subprocess.Popen(
                    [binary, "--test-overlay"],
                    start_new_session=True,
                )
                self._status_message = f"Launched test overlay ({binary}). Check above a fullscreen game."
            except OSError as exc:
                self._status_message = f"Failed to launch overlay helper: {exc}"
            self.statusChanged.emit()

    app = QGuiApplication(sys.argv)
    app.setApplicationName("BuildSlateOS Native")
    app.setApplicationVersion(VERSION)

    engine = QQmlApplicationEngine()
    engine.addImportPath(str(NATIVE_ROOT / "ui"))

    bridge = ShellBridge()
    engine.rootContext().setContextProperty("bridge", bridge)

    qml_file = Path(__file__).resolve().parent / "Main.qml"
    engine.load(QUrl.fromLocalFile(str(qml_file)))
    if not engine.rootObjects():
        print("Failed to load Main.qml", file=sys.stderr)
        return 1
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
