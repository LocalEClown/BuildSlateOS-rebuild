"""Plain-language self-check diagnostics for permissions, service health, and Steam Input."""

from __future__ import annotations

import glob
import json
import os
import re
import shutil
import socket
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import VERSION, mappings_dir, socket_path

UDEV_RULE_PATH = Path("/etc/udev/rules.d/70-buildslate-input.rules")
SYSTEMD_USER_UNIT = Path.home() / ".config/systemd/user/buildslate-input.service"
INSTALLED_INPUT_INIT_PATH = Path("/opt/buildslate-input/buildslate_input/__init__.py")


def _read_installed_input_version(init_path: Optional[Path] = None) -> str:
    target = init_path or INSTALLED_INPUT_INIT_PATH
    try:
        if not target.is_file():
            return ""
        text = target.read_text(encoding="utf-8", errors="replace")
        m = re.search(r'^VERSION\s*=\s*["\']([^"\']+)["\']', text, re.MULTILINE)
        return str(m.group(1)).strip() if m else ""
    except OSError:
        return ""


def _run_quiet(cmd: List[str], timeout: float = 2.5) -> Tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return proc.returncode, (proc.stdout or "").strip(), (proc.stderr or "").strip()
    except Exception as exc:
        return 127, "", str(exc)


def query_daemon(cmd: Dict[str, Any], sock_override: Optional[Path] = None, timeout: float = 1.2) -> Optional[Dict[str, Any]]:
    sp = sock_override or socket_path()
    if not sp.exists():
        return None
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(timeout)
    try:
        s.connect(str(sp))
        s.sendall((json.dumps(cmd) + "\n").encode("utf-8"))
        buf = bytearray()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            chunk = s.recv(8192)
            if not chunk:
                break
            buf.extend(chunk)
            while b"\n" in buf:
                idx = buf.index(b"\n")
                line = bytes(buf[:idx]).strip()
                del buf[: idx + 1]
                if not line:
                    continue
                msg = json.loads(line.decode("utf-8", "replace"))
                if isinstance(msg, dict) and msg.get("type") == "reply":
                    return msg
        return None
    except Exception:
        return None
    finally:
        try:
            s.close()
        except OSError:
            pass


def is_steam_running() -> bool:
    for proc_dir in glob.glob("/proc/[0-9]*"):
        try:
            comm = Path(proc_dir, "comm").read_text(encoding="utf-8", errors="replace").strip()
            if comm in ("steam", "steamwebhelper"):
                return True
        except OSError:
            continue
    return False


def find_steam_localconfigs() -> List[Path]:
    home = Path.home()
    patterns = [
        str(home / ".local/share/Steam/userdata/*/config/localconfig.vdf"),
        str(home / ".steam/steam/userdata/*/config/localconfig.vdf"),
        str(home / ".var/app/com.valvesoftware.Steam/.local/share/Steam/userdata/*/config/localconfig.vdf"),
    ]
    seen: set[str] = set()
    found: List[Path] = []
    for pat in patterns:
        for p in sorted(glob.glob(pat)):
            real = os.path.realpath(p)
            if real not in seen:
                seen.add(real)
                found.append(Path(p))
    return found


def inspect_steam_guide_stealing() -> Dict[str, Any]:
    """Check whether Steam is running or configured to focus Steam on Guide button press."""
    running = is_steam_running()
    configs = find_steam_localconfigs()
    focus_enabled_files: List[str] = []
    focus_disabled_files: List[str] = []
    desktop_guide_chord_risk = False

    for fp in configs:
        try:
            text = fp.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        m_focus = re.search(r'"GuideButtonFocusSteam"\s+"([^"]+)"', text, re.IGNORECASE)
        if m_focus:
            if m_focus.group(1).strip() == "0":
                focus_disabled_files.append(str(fp))
            else:
                focus_enabled_files.append(str(fp))
        else:
            # Steam enables "Guide Button Focuses Steam" by default when key is absent.
            focus_enabled_files.append(str(fp))
        if re.search(r'"controller_config"', text, re.IGNORECASE):
            desktop_guide_chord_risk = True

    if not configs and not running:
        return {
            "id": "steam_input",
            "title": "Steam Input & Guide Button",
            "status": "ok",
            "summary": "Steam is not running and no Steam Guide-button conflict was detected.",
            "fix": "",
            "steamRunning": False,
            "canAutoFix": False,
            "files": [],
        }

    if focus_enabled_files:
        if running:
            return {
                "id": "steam_input",
                "title": "Steam Input & Guide Button",
                "status": "warn",
                "summary": "Steam is running and 'Guide button focuses Steam' is enabled (Steam can steal the Guide button).",
                "fix": "In Steam, open Settings -> Controller and turn OFF 'Guide button focuses Steam'. Or close Steam first, then click Fix Steam Guide Setting here.",
                "steamRunning": True,
                "canAutoFix": False,
                "files": focus_enabled_files,
            }
        return {
            "id": "steam_input",
            "title": "Steam Input & Guide Button",
            "status": "warn",
            "summary": "Steam's config still has 'Guide button focuses Steam' turned on, so Steam may steal the Guide button when open.",
            "fix": "Click 'Fix Steam Guide Setting' below (safe because Steam is closed right now), or turn it off in Steam -> Settings -> Controller.",
            "steamRunning": False,
            "canAutoFix": True,
            "files": focus_enabled_files,
        }

    if running and desktop_guide_chord_risk:
        return {
            "id": "steam_input",
            "title": "Steam Input & Guide Button",
            "status": "ok",
            "summary": "Steam is running, and 'Guide button focuses Steam' is turned off in your Steam config.",
            "fix": "If Steam still launches Big Picture via raw hidraw, open Steam -> Settings -> Controller -> Test Device Inputs -> Setup Device Inputs and SKIP the Guide button.",
            "steamRunning": True,
            "canAutoFix": False,
            "files": focus_disabled_files,
        }

    return {
        "id": "steam_input",
        "title": "Steam Input & Guide Button",
        "status": "ok",
        "summary": "Steam is configured not to steal the Guide button.",
        "fix": "",
        "steamRunning": running,
        "canAutoFix": False,
        "files": focus_disabled_files,
    }


def fix_steam_guide_focus() -> Tuple[bool, str]:
    """Safely disable GuideButtonFocusSteam and BigPictureInForeground in localconfig.vdf when Steam is closed."""
    if is_steam_running():
        return (
            False,
            "Steam is currently running and would overwrite this setting when it exits. "
            "Either close Steam first and click Fix again, or open Steam -> Settings -> Controller, "
            "turn OFF 'Guide button focuses Steam', and skip Guide under Setup Device Inputs.",
        )
    configs = find_steam_localconfigs()
    if not configs:
        return False, "No Steam localconfig.vdf files were found on this PC."

    updated = 0
    for fp in configs:
        try:
            text = fp.read_text(encoding="utf-8", errors="replace")
            backup = fp.with_suffix(".vdf.buildslate-bak")
            if not backup.exists():
                shutil.copy2(fp, backup)

            new_text = text
            if re.search(r'"GuideButtonFocusSteam"\s+"[^"]+"', new_text, re.IGNORECASE):
                new_text = re.sub(
                    r'("GuideButtonFocusSteam"\s+)"[^"]+"',
                    r'\g<1>"0"',
                    new_text,
                    flags=re.IGNORECASE,
                )
            elif re.search(r'"UserLocalConfigStore"\s*\{', new_text):
                new_text = re.sub(
                    r'("UserLocalConfigStore"\s*\{)',
                    '\\1\n\t"GuideButtonFocusSteam"\t\t"0"',
                    new_text,
                    count=1,
                )
            new_text = re.sub(r'("BigPictureInForeground"\s+)"1"', r'\g<1>"0"', new_text, flags=re.IGNORECASE)
            new_text = re.sub(r'("StartupMode"\s+)"1"', r'\g<1>"0"', new_text, flags=re.IGNORECASE)

            if new_text != text:
                fp.write_text(new_text, encoding="utf-8")
                updated += 1
        except OSError:
            continue

    if updated == 0:
        return True, "Steam was already configured not to steal the Guide button."
    return True, f"Updated {updated} Steam profile(s) to disable 'Guide button focuses Steam' and Big Picture foregrounding (backups saved)."


def run_self_check(sock_override: Optional[Path] = None) -> Dict[str, Any]:
    """Run all plain-language controller input service health checks."""
    sp = sock_override or socket_path()
    checks: List[Dict[str, Any]] = []
    fixes: List[Dict[str, str]] = []

    # 1. Service & Unix socket check
    rc_act, active_out, _ = _run_quiet(["systemctl", "--user", "is-active", "buildslate-input.service"])
    rc_ena, enabled_out, _ = _run_quiet(["systemctl", "--user", "is-enabled", "buildslate-input.service"])
    live_reply = query_daemon({"cmd": "get_state", "id": "self-check"}, sock_override=sp)
    daemon_running = bool(live_reply and live_reply.get("ok"))
    daemon_data = (live_reply.get("data") if daemon_running else None) or {}

    if daemon_running:
        svc_status = "ok"
        svc_msg = f"buildslate-input is running (v{daemon_data.get('version', VERSION)}) and answering on {sp}."
        svc_fix = ""
        if rc_ena != 0 and SYSTEMD_USER_UNIT.is_file():
            svc_status = "warn"
            svc_msg += " However, auto-start at login is not enabled yet."
            svc_fix = "Click 'Install / Repair Input Service' below to enable automatic startup at login."
    elif SYSTEMD_USER_UNIT.is_file():
        svc_status = "error"
        svc_msg = f"buildslate-input is installed, but not running right now (systemd state: {active_out or 'stopped'})."
        svc_fix = "Click 'Restart Input Service' below (no terminal needed)."
        fixes.append({"id": "restart_service", "label": "Restart Input Service"})
    else:
        svc_status = "error"
        svc_msg = "buildslate-input service is not installed yet. BuildSlateDE is using its built-in fallback reader."
        svc_fix = "Click 'Install / Repair Input Service' below to install permissions and start the background service."
        fixes.append({"id": "install_service", "label": "Install / Repair Input Service"})

    checks.append({
        "id": "service",
        "title": "Background Input Service",
        "status": svc_status,
        "summary": svc_msg,
        "fix": svc_fix,
        "systemdActive": active_out if rc_act == 0 else (active_out or "inactive"),
        "systemdEnabled": enabled_out if rc_ena == 0 else (enabled_out or "disabled"),
        "socketPath": str(sp),
        "socketReachable": daemon_running,
    })

    # 2. /dev/uinput & udev rule permissions check
    uinput_exists = os.path.exists("/dev/uinput")
    uinput_writable = uinput_exists and os.access("/dev/uinput", os.W_OK)
    udev_installed = UDEV_RULE_PATH.is_file()

    if uinput_writable and udev_installed:
        ui_status = "ok"
        ui_msg = "Virtual mouse permissions (/dev/uinput) and the BuildSlate udev rule are both ready."
        ui_fix = ""
    elif uinput_writable and not udev_installed:
        ui_status = "warn"
        ui_msg = "/dev/uinput works right now, but the permanent udev rule is not installed yet."
        ui_fix = "Click 'Install / Repair Input Service' so permissions stay working after every reboot."
        fixes.append({"id": "install_service", "label": "Install / Repair Input Service"})
    elif not uinput_exists:
        ui_status = "error"
        ui_msg = "/dev/uinput is missing (the Linux uinput module is not loaded), so back-paddle mouse mode cannot move the cursor."
        ui_fix = "Click 'Install / Repair Input Service' below to load uinput and install the udev rule with one password prompt."
        fixes.append({"id": "install_service", "label": "Install / Repair Input Service"})
    else:
        ui_status = "error"
        ui_msg = "Permission denied for /dev/uinput, so back-paddle mouse mode cannot move the cursor or click."
        ui_fix = "Click 'Install / Repair Input Service' below to install the udev rule graphically (no terminal needed)."
        fixes.append({"id": "install_service", "label": "Install / Repair Input Service"})

    checks.append({
        "id": "uinput_permissions",
        "title": "Virtual Mouse Permissions (/dev/uinput)",
        "status": ui_status,
        "summary": ui_msg,
        "fix": ui_fix,
        "uinputExists": uinput_exists,
        "uinputWritable": uinput_writable,
        "udevRuleInstalled": udev_installed,
    })

    # 3. /dev/input/event* controller readability & detected controllers
    event_nodes = sorted(glob.glob("/dev/input/event*"))
    readable_nodes = [n for n in event_nodes if os.access(n, os.R_OK)]
    devices = daemon_data.get("devices") if isinstance(daemon_data.get("devices"), list) else []
    gamepads = [d for d in devices if d.get("role") == "gamepad"]
    companions = [d for d in devices if d.get("role") == "guide_companion"]

    if event_nodes and not readable_nodes:
        ev_status = "error"
        ev_msg = "None of the Linux controller devices (/dev/input/event*) are readable by your user account."
        ev_fix = "Click 'Install / Repair Input Service' below to grant controller permissions cleanly."
        fixes.append({"id": "install_service", "label": "Install / Repair Input Service"})
    elif daemon_running and gamepads:
        names = ", ".join(f"{d.get('name')} ({d.get('vendor')}:{d.get('product')}, {d.get('mapping_source')})" for d in gamepads[:3])
        ev_status = "ok"
        extra = f" Plus {len(companions)} Bluetooth/HID Guide companion device(s)." if companions else ""
        ev_msg = f"Detected {len(gamepads)} controller(s): {names}.{extra}"
        ev_fix = ""
    elif daemon_running:
        ev_status = "warn"
        ev_msg = "Input permissions look good, and the service is listening via udev, but no controller is currently connected."
        ev_fix = "Turn on or plug in your controller — it will appear immediately."
    else:
        ev_status = "ok" if readable_nodes else "warn"
        ev_msg = f"{len(readable_nodes)} of {len(event_nodes)} input event nodes are readable. Start buildslate-input to see mapped controllers."
        ev_fix = "" if readable_nodes else "Connect a controller or click 'Install / Repair Input Service'."

    checks.append({
        "id": "controllers",
        "title": "Controllers & SDL Mappings",
        "status": ev_status,
        "summary": ev_msg,
        "fix": ev_fix,
        "readableEventNodes": len(readable_nodes),
        "totalEventNodes": len(event_nodes),
        "devices": devices,
        "mappingsDir": str(mappings_dir()),
    })

    # 4. Steam Input Guide-button check
    steam_check = inspect_steam_guide_stealing()
    checks.append(steam_check)
    if steam_check.get("canAutoFix"):
        fixes.append({"id": "fix_steam_guide", "label": "Fix Steam Guide Setting"})

    # Deduplicate fixes by id
    uniq_fixes: List[Dict[str, str]] = []
    seen_fix: set[str] = set()
    for f in fixes:
        if f["id"] not in seen_fix:
            seen_fix.add(f["id"])
            uniq_fixes.append(f)

    statuses = [c["status"] for c in checks]
    if "error" in statuses:
        overall = "error"
        headline = "Action needed: one or more controller service permissions or components are missing."
    elif "warn" in statuses:
        overall = "warn"
        headline = "Almost ready: controller service works, with a minor warning to review."
    else:
        overall = "ok"
        headline = "All controller service checks passed."

    daemon_version = str(daemon_data.get("version") or "").strip() if daemon_running else ""
    installed_version = _read_installed_input_version()

    return {
        "ok": True,
        "version": VERSION,
        "daemonVersion": daemon_version,
        "installedVersion": installed_version,
        "status": overall,
        "headline": headline,
        "daemonRunning": daemon_running,
        "owner": daemon_data.get("owner", "unknown"),
        "grabbed": bool(daemon_data.get("grabbed", False)),
        "mouseActive": bool(daemon_data.get("mouse_active", False)),
        "udevMode": daemon_data.get("udev_mode", "unknown"),
        "checks": checks,
        "fixes": uniq_fixes,
    }
