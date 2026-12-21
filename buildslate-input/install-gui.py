#!/usr/bin/env python3
"""Graphical, zero-terminal installer for buildslate-input (PyQt6 / GTK / kdialog / zenity)."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

HERE = Path(__file__).resolve().parent
for cand in (str(HERE), "/opt/buildslate-input"):
    if os.path.isdir(os.path.join(cand, "buildslate_input")) and cand not in sys.path:
        sys.path.insert(0, cand)

from buildslate_input import VERSION
from buildslate_input.diagnostics import run_self_check

USER_UNIT_DIR = Path.home() / ".config/systemd/user"
USER_UNIT_PATH = USER_UNIT_DIR / "buildslate-input.service"


def _find_system_helper() -> Path:
    for cand in (HERE / "install-input-system.sh", Path("/opt/buildslate-input/install-input-system.sh")):
        if cand.is_file():
            return cand
    return HERE / "install-input-system.sh"


def _find_unit_template() -> Path:
    for cand in (
        Path("/opt/buildslate-input/systemd/buildslate-input.service"),
        HERE / "systemd/buildslate-input.service",
    ):
        if cand.is_file():
            return cand
    return HERE / "systemd/buildslate-input.service"


def _run(cmd: List[str], timeout: float = 60.0) -> Tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return proc.returncode, (proc.stdout or "").strip(), (proc.stderr or "").strip()
    except Exception as exc:
        return 1, "", str(exc)


_POLKIT_AGENT_NAMES = (
    "polkit-kde-authentication-agent-1",
    "polkit-gnome-authentication-agent-1",
    "lxqt-policykit-agent",
    "polkit-mate-authentication-agent-1",
    "xfce-polkit",
    "hyprpolkitagent",
    "pantheon-agent-polkit",
    "ukui-polkit",
    "cinnamon-polkit-agent",
)


def _has_polkit_agent() -> bool:
    """Return True if a desktop Polkit authentication agent process is running for this user."""
    uid = os.getuid()
    try:
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            pdir = f"/proc/{entry}"
            try:
                st = os.stat(pdir)
                if st.st_uid != uid:
                    continue
                comm = Path(pdir, "comm").read_text(encoding="utf-8", errors="ignore").strip()
                if comm in _POLKIT_AGENT_NAMES or "polkit" in comm.lower():
                    if "polkitd" not in comm.lower():
                        return True
                cmdline = Path(pdir, "cmdline").read_text(encoding="utf-8", errors="ignore").replace("\x00", " ").lower()
                if any(name in cmdline for name in _POLKIT_AGENT_NAMES) or "authentication-agent" in cmdline:
                    return True
            except OSError:
                continue
    except OSError:
        pass
    return False


def _wait_for_polkit_agent(timeout_s: float = 8.0) -> bool:
    """Wait briefly during session startup for the desktop Polkit auth agent to register."""
    deadline = time.monotonic() + max(0.0, float(timeout_s))
    while True:
        if _has_polkit_agent():
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.25)


def _classify_pkexec_failure(rc: int, out: str, err: str) -> Dict[str, Any]:
    """Distinguish missing Polkit auth agent from an explicit user cancellation."""
    combined = f"{err or ''}\n{out or ''}".strip()
    low = combined.lower()
    if (
        "no authentication agent" in low
        or "error getting authority" in low
        or "cannot open display" in low
        or "could not connect to display" in low
    ):
        return {
            "ok": False,
            "noAuthAgent": True,
            "cancelled": False,
            "error": (
                "Desktop administrator prompt agent was not ready yet. "
                "Click Repair Permissions & Service in Settings -> Controls -> Self-Check."
            ),
            "details": combined,
        }
    if rc == 126 or "dismissed" in low or "cancel" in low:
        return {
            "ok": False,
            "noAuthAgent": False,
            "cancelled": True,
            "error": "Administrator password prompt was cancelled.",
            "details": combined,
        }
    if rc == 127:
        if "not authorized" in low and "dismissed" not in low:
            return {
                "ok": False,
                "noAuthAgent": True,
                "cancelled": False,
                "error": (
                    "Administrator authorization did not receive a prompt response yet. "
                    "Click Repair Permissions & Service in Settings -> Controls -> Self-Check."
                ),
                "details": combined,
            }
        return {
            "ok": False,
            "noAuthAgent": True,
            "cancelled": False,
            "error": combined or "Desktop administrator prompt agent was unavailable (exit code 127).",
            "details": combined,
        }
    return {
        "ok": False,
        "noAuthAgent": False,
        "cancelled": False,
        "error": combined or f"System install failed (exit code {rc}).",
        "details": combined,
    }


def _run_pkexec_with_retry(cmd: List[str], timeout: float = 120.0) -> Tuple[int, str, str, Dict[str, Any]]:
    """Run a pkexec command, waiting for the Polkit agent and retrying once if the agent was still starting."""
    is_pkexec = bool(cmd and os.path.basename(cmd[0]) == "pkexec")
    if is_pkexec:
        _wait_for_polkit_agent(timeout_s=8.0)
    rc, out, err = _run(cmd, timeout=timeout)
    if rc == 0:
        return rc, out, err, {"ok": True}
    info = _classify_pkexec_failure(rc, out, err) if is_pkexec else {
        "ok": False,
        "noAuthAgent": False,
        "cancelled": False,
        "error": err or out or f"Command failed (exit code {rc}).",
    }
    if is_pkexec and info.get("noAuthAgent"):
        time.sleep(2.0)
        _wait_for_polkit_agent(timeout_s=4.0)
        rc2, out2, err2 = _run(cmd, timeout=timeout)
        if rc2 == 0:
            return rc2, out2, err2, {"ok": True}
        info = _classify_pkexec_failure(rc2, out2, err2)
        return rc2, out2, err2, info
    return rc, out, err, info


def perform_install() -> Dict[str, Any]:
    """Install udev rule + system binaries via graphical pkexec, then enable systemd --user service."""
    helper = _find_system_helper()
    if not helper.is_file():
        return {"ok": False, "error": f"Installer helper missing: {helper}"}

    if os.geteuid() == 0:
        cmd = ["bash", str(helper), "--install"]
    elif shutil.which("pkexec"):
        cmd = ["pkexec", "bash", str(helper), "--install"]
    else:
        return {
            "ok": False,
            "error": "Graphical administrator prompt (pkexec) was not found on this system.",
        }

    rc, _out, _err, fail_info = _run_pkexec_with_retry(cmd, timeout=120.0)
    if rc != 0:
        return fail_info

    # Install and enable the systemd --user unit (no root needed)
    USER_UNIT_DIR.mkdir(parents=True, exist_ok=True)
    tmpl = _find_unit_template()
    if tmpl.is_file():
        unit_text = tmpl.read_text(encoding="utf-8")
    else:
        unit_text = (
            "[Unit]\n"
            "Description=BuildSlateOS Controller Input Service (buildslate-input)\n"
            "After=graphical-session-pre.target\n\n"
            "[Service]\n"
            "Type=notify\n"
            "ExecStart=/usr/local/bin/buildslate-input\n"
            "Restart=always\n"
            "RestartSec=1\n"
            "WatchdogSec=5\n"
            "NoNewPrivileges=yes\n"
            "PrivateTmp=yes\n\n"
            "[Install]\n"
            "WantedBy=graphical-session.target default.target\n"
        )
    USER_UNIT_PATH.write_text(unit_text, encoding="utf-8")

    svc_note = ""
    if shutil.which("systemctl"):
        _run(["systemctl", "--user", "daemon-reload"], timeout=10.0)
        rc_en, _, err_en = _run(["systemctl", "--user", "enable", "--now", "buildslate-input.service"], timeout=15.0)
        if rc_en != 0:
            _run(["systemctl", "--user", "restart", "buildslate-input.service"], timeout=10.0)
            svc_note = err_en or "Enabled unit file; service will start on next login."
        else:
            _run(["systemctl", "--user", "restart", "buildslate-input.service"], timeout=10.0)
    else:
        svc_note = "systemctl was not found; udev rules and binary were installed."

    # Poll briefly until the newly restarted daemon is listening on its Unix socket
    check = run_self_check()
    deadline = time.monotonic() + 3.5
    while (not check.get("daemonRunning")) and time.monotonic() < deadline:
        time.sleep(0.25)
        check = run_self_check()

    return {
        "ok": True,
        "message": "Controller input service and udev permissions installed cleanly." + (f" ({svc_note})" if svc_note else ""),
        "selfCheck": check,
    }


def perform_uninstall() -> Dict[str, Any]:
    """Stop & disable user service, then remove system files and udev rules via pkexec."""
    if shutil.which("systemctl"):
        _run(["systemctl", "--user", "disable", "--now", "buildslate-input.service"], timeout=15.0)
    try:
        if USER_UNIT_PATH.is_file():
            USER_UNIT_PATH.unlink()
    except OSError:
        pass
    if shutil.which("systemctl"):
        _run(["systemctl", "--user", "daemon-reload"], timeout=10.0)

    helper = _find_system_helper()
    if helper.is_file():
        if os.geteuid() == 0:
            cmd = ["bash", str(helper), "--uninstall"]
        elif shutil.which("pkexec"):
            cmd = ["pkexec", "bash", str(helper), "--uninstall"]
        else:
            return {"ok": True, "message": "User service disabled (pkexec unavailable to remove udev rule)."}
        rc, _out, _err, fail_info = _run_pkexec_with_retry(cmd, timeout=120.0)
        if rc != 0:
            if fail_info.get("cancelled"):
                fail_info["error"] = "User service stopped, but administrator prompt was cancelled."
            return fail_info

    return {
        "ok": True,
        "message": "buildslate-input service and udev rules removed. BuildSlateDE will use its built-in controller reader.",
        "selfCheck": run_self_check(),
    }


def _format_check_text(report: Dict[str, Any]) -> str:
    lines = [report.get("headline") or ""]
    lines.append("")
    badges = {"ok": "[OK]", "warn": "[WARN]", "error": "[FIX NEEDED]"}
    for c in report.get("checks") or []:
        tag = badges.get(c.get("status", ""), "[INFO]")
        lines.append(f"{tag} {c.get('title')}: {c.get('summary')}")
        if c.get("fix"):
            lines.append(f"      -> {c['fix']}")
    return "\n".join(lines).strip()


def _run_pyqt_gui() -> bool:
    try:
        from PyQt6.QtCore import Qt
        from PyQt6.QtWidgets import (
            QApplication,
            QHBoxLayout,
            QLabel,
            QPushButton,
            QTextEdit,
            QVBoxLayout,
            QWidget,
        )
    except Exception:
        return False

    app = QApplication(sys.argv)
    win = QWidget()
    win.setWindowTitle(f"BuildSlateOS Controller Input Service Installer (v{VERSION})")
    win.setMinimumSize(680, 460)
    win.setStyleSheet(
        "QWidget { background: #141821; color: #eef3ff; font-size: 14px; }"
        "QPushButton { background: #263147; border: 1px solid #3c4d6e; border-radius: 8px; padding: 10px 16px; font-weight: 600; }"
        "QPushButton:hover { background: #344463; }"
        "QPushButton#primary { background: #2d6cdf; border-color: #4f88ef; }"
        "QPushButton#primary:hover { background: #3b7cf0; }"
        "QPushButton#danger { background: #5a232b; border-color: #8c3743; }"
        "QTextEdit { background: #0d1017; border: 1px solid #2b364d; border-radius: 8px; padding: 10px; font-size: 13px; }"
    )

    layout = QVBoxLayout(win)
    title = QLabel(f"BuildSlateOS Controller Input Service (v{VERSION})")
    title.setStyleSheet("font-size: 20px; font-weight: 700;")
    layout.addWidget(title)

    subtitle = QLabel(
        "Installs the /dev/uinput & controller udev rule (one KDE password prompt) and enables "
        "buildslate-input to start automatically at login. No terminal needed."
    )
    subtitle.setWordWrap(True)
    subtitle.setStyleSheet("color: #b7c3dc;")
    layout.addWidget(subtitle)

    log_box = QTextEdit()
    log_box.setReadOnly(True)
    layout.addWidget(log_box, 1)

    def refresh_check(prefix: str = "") -> None:
        rep = run_self_check()
        txt = _format_check_text(rep)
        log_box.setPlainText((prefix + "\n\n" + txt).strip() if prefix else txt)
        running = bool(rep.get("daemonRunning"))
        btn_toggle.setText("Stop Input Service (Temporary)" if running else "Start Input Service")
        btn_toggle.setProperty("next_action", "stop" if running else "start")

    def on_install() -> None:
        log_box.setPlainText("Installing udev rules and enabling buildslate-input service...\nPlease approve the administrator password dialog.")
        app.processEvents()
        res = perform_install()
        if res.get("ok"):
            refresh_check("SUCCESS: " + str(res.get("message") or ""))
        else:
            refresh_check("NOT COMPLETED: " + str(res.get("error") or "Unknown error"))

    def on_toggle_service() -> None:
        action = str(btn_toggle.property("next_action") or "stop")
        if not shutil.which("systemctl"):
            refresh_check("ERROR: systemctl was not found on this system.")
            return
        log_box.setPlainText(
            "Stopping buildslate-input for now (login autostart stays enabled)..."
            if action == "stop"
            else "Starting buildslate-input service..."
        )
        app.processEvents()
        rc, out, err = _run(["systemctl", "--user", action, "buildslate-input.service"], timeout=15.0)
        time.sleep(0.45)
        if rc == 0:
            msg = (
                "Stopped buildslate-input for now (autostart at login is still enabled)."
                if action == "stop"
                else "Started buildslate-input service."
            )
            refresh_check("SUCCESS: " + msg)
        else:
            refresh_check(f"ERROR: {err or out or f'systemctl --user {action} exited with code {rc}'}")

    def on_uninstall() -> None:
        log_box.setPlainText("Stopping service and removing udev rules...")
        app.processEvents()
        res = perform_uninstall()
        if res.get("ok"):
            refresh_check("UNINSTALLED: " + str(res.get("message") or ""))
        else:
            refresh_check("NOT COMPLETED: " + str(res.get("error") or "Unknown error"))

    row = QHBoxLayout()
    btn_install = QPushButton("Install / Repair Input Service")
    btn_install.setObjectName("primary")
    btn_install.clicked.connect(on_install)

    btn_toggle = QPushButton("Stop Input Service (Temporary)")
    btn_toggle.setProperty("next_action", "stop")
    btn_toggle.clicked.connect(on_toggle_service)

    btn_check = QPushButton("Run Self-Check")
    btn_check.clicked.connect(lambda: refresh_check())

    btn_uninstall = QPushButton("Uninstall Service")
    btn_uninstall.setObjectName("danger")
    btn_uninstall.clicked.connect(on_uninstall)

    btn_close = QPushButton("Close")
    btn_close.clicked.connect(win.close)

    row.addWidget(btn_install)
    row.addWidget(btn_toggle)
    row.addWidget(btn_check)
    row.addWidget(btn_uninstall)
    row.addWidget(btn_close)
    layout.addLayout(row)

    refresh_check()
    btn_install.setFocus(Qt.FocusReason.OtherFocusReason)
    win.show()
    app.exec()
    return True


def _run_dialog_fallback() -> bool:
    report = run_self_check()
    summary = _format_check_text(report)
    prompt = (
        f"BuildSlateOS Controller Input Service (v{VERSION})\n\n"
        f"{summary}\n\n"
        "Install/Repair the udev permissions rule and enable buildslate-input at login?"
    )
    if shutil.which("kdialog"):
        rc, _, _ = _run(
            [
                "kdialog",
                "--title",
                "BuildSlateOS Controller Input Service",
                "--yesno",
                prompt,
                "--yes-label",
                "Install / Repair Service",
                "--no-label",
                "Close",
            ],
            timeout=300.0,
        )
        if rc == 0:
            res = perform_install()
            msg = res.get("message") if res.get("ok") else res.get("error")
            final_text = f"{msg}\n\n{_format_check_text(run_self_check())}"
            _run(["kdialog", "--title", "BuildSlateOS Controller Input Service", "--msgbox", final_text], timeout=120.0)
        return True

    if shutil.which("zenity"):
        rc, _, _ = _run(
            [
                "zenity",
                "--question",
                "--title",
                "BuildSlateOS Controller Input Service",
                "--text",
                prompt,
                "--ok-label",
                "Install / Repair Service",
                "--cancel-label",
                "Close",
            ],
            timeout=300.0,
        )
        if rc == 0:
            res = perform_install()
            msg = res.get("message") if res.get("ok") else res.get("error")
            final_text = f"{msg}\n\n{_format_check_text(run_self_check())}"
            _run(["zenity", "--info", "--title", "BuildSlateOS Controller Input Service", "--text", final_text], timeout=120.0)
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="BuildSlateOS Controller Input Service Graphical Installer")
    parser.add_argument("--apply-now", action="store_true", help="Install permissions & enable service directly and print JSON")
    parser.add_argument("--uninstall-now", action="store_true", help="Remove service & udev rules directly and print JSON")
    args = parser.parse_args()

    if args.apply_now:
        res = perform_install()
        print(json.dumps(res))
        return 0 if res.get("ok") else 1

    if args.uninstall_now:
        res = perform_uninstall()
        print(json.dumps(res))
        return 0 if res.get("ok") else 1

    if _run_pyqt_gui():
        return 0
    if _run_dialog_fallback():
        return 0

    # Last-resort non-GUI output if run headless
    print(_format_check_text(run_self_check()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
