#!/usr/bin/env python3
"""Graphical, zero-terminal installer/updater/rollback launcher for BuildSlateOS Native."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

HERE = Path(__file__).resolve().parent
INSTALLER = HERE / "install-native.sh"


def _pick_dialog() -> Optional[str]:
    for tool in ("kdialog", "zenity"):
        if shutil.which(tool):
            return tool
    return None


def _choose_action(dialog: str) -> Optional[str]:
    if dialog == "kdialog":
        proc = subprocess.run(
            [
                "kdialog",
                "--title", "BuildSlateOS Native Installer (N0-B)",
                "--radiolist", "Choose an action (legacy BuildSlateDE v0.7.41 stays untouched):",
                "install", "Install / Update BuildSlateOS Native", "on",
                "rollback", "Roll Back to Previous Version (.prev)", "off",
                "uninstall", "Uninstall BuildSlateOS Native", "off",
            ],
            capture_output=True,
            text=True,
        )
        return proc.stdout.strip() if proc.returncode == 0 else None

    proc = subprocess.run(
        [
            "zenity",
            "--list",
            "--radiolist",
            "--title=BuildSlateOS Native Installer (N0-B)",
            "--text=Choose an action (legacy BuildSlateDE v0.7.41 stays untouched):",
            "--column=Select", "--column=Action", "--column=Description",
            "TRUE", "install", "Install / Update BuildSlateOS Native",
            "FALSE", "rollback", "Roll Back to Previous Version (.prev)",
            "FALSE", "uninstall", "Uninstall BuildSlateOS Native",
            "--print-column=2",
        ],
        capture_output=True,
        text=True,
    )
    return proc.stdout.strip() if proc.returncode == 0 else None


def _notify(dialog: Optional[str], title: str, message: str, error: bool = False) -> None:
    if dialog == "kdialog":
        flag = "--error" if error else "--msgbox"
        subprocess.run(["kdialog", "--title", title, flag, message], check=False)
    elif dialog == "zenity":
        flag = "--error" if error else "--info"
        subprocess.run(["zenity", flag, f"--title={title}", f"--text={message}"], check=False)
    else:
        stream = sys.stderr if error else sys.stdout
        print(f"{title}: {message}", file=stream)


def main() -> int:
    dialog = _pick_dialog()
    if not INSTALLER.is_file():
        _notify(dialog, "BuildSlateOS Native", f"Missing installer script: {INSTALLER}", error=True)
        return 1

    action = _choose_action(dialog) if dialog else "install"
    if not action:
        return 0

    cmd: List[str] = ["pkexec", str(INSTALLER)]
    if action == "rollback":
        cmd.append("--rollback")
    elif action == "uninstall":
        cmd.append("--uninstall")

    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode == 0:
        _notify(
            dialog,
            "BuildSlateOS Native — Done",
            (proc.stdout or "Action completed successfully.").strip()[-1200:],
            error=False,
        )
        return 0

    _notify(
        dialog,
        "BuildSlateOS Native — Failed",
        ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-1200:] or f"Exit code {proc.returncode}",
        error=True,
    )
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())
