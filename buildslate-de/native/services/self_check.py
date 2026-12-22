"""Read-only ProDesk environment self-check for BuildSlateOS Native (Phase N0-B).

Pure Python with zero GUI dependencies so it can run inside unit tests, the
PySide6 shell Self-Check screen, or standalone JSON output for diagnostics.
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple


Status = str  # "PASS" | "WARN" | "FAIL" | "UNSURE"

INPUT_SOCKET_DEFAULT = "buildslate-de/input.sock"

LAYER_SHELL_QT_CANDIDATES = (
    "/usr/lib64/libLayerShellQtInterface.so",
    "/usr/lib64/libLayerShellQtInterface.so.6",
    "/usr/lib/libLayerShellQtInterface.so",
    "/usr/lib/x86_64-linux-gnu/libLayerShellQtInterface.so",
    "/usr/lib/aarch64-linux-gnu/libLayerShellQtInterface.so",
    "/usr/include/LayerShellQt/window.h",
)

OVERLAY_HELPER_CANDIDATES = (
    "/opt/buildslate-native/bin/buildslate-overlay-host",
    "/usr/local/bin/buildslate-overlay-host",
)

KDE_DAEMON_PROBES = (
    ("org_kde_powerdevil", "Power management daemon (powerdevil)", ("org_kde_powerdevil", "/usr/libexec/org_kde_powerdevil", "/usr/lib/org_kde_powerdevil")),
    ("kded6", "KDE daemon (kded6)", ("kded6",)),
    ("kglobalacceld", "Global shortcuts daemon (kglobalacceld)", ("kglobalacceld", "/usr/libexec/kglobalacceld")),
    ("kscreen-doctor", "Display configuration tool (kscreen-doctor)", ("kscreen-doctor",)),
)


@dataclass(frozen=True)
class CheckResult:
    id: str
    label: str
    status: Status
    detail: str
    group: str


def _default_which(name: str) -> Optional[str]:
    return shutil.which(name)


def _default_exists(path: str) -> bool:
    return os.path.exists(path)


def _default_is_rw(path: str) -> bool:
    return os.access(path, os.R_OK | os.W_OK)


def _default_module_available(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def _default_proc_names() -> List[str]:
    names: List[str] = []
    proc_root = Path("/proc")
    if not proc_root.is_dir():
        return names
    for entry in proc_root.iterdir():
        if not entry.name.isdigit():
            continue
        try:
            comm = (entry / "comm").read_text(encoding="utf-8", errors="ignore").strip()
            if comm:
                names.append(comm)
        except OSError:
            continue
    return names


def _default_run_systemctl(unit: str) -> Tuple[int, str]:
    systemctl = shutil.which("systemctl")
    if not systemctl:
        return 127, "systemctl not found"
    try:
        proc = subprocess.run(
            [systemctl, "--user", "is-active", unit],
            capture_output=True,
            text=True,
            timeout=2.0,
        )
        return proc.returncode, (proc.stdout or proc.stderr or "").strip()
    except Exception as exc:
        return 1, str(exc)


def _find_overlay_helper(
    env: Dict[str, str],
    exists: Callable[[str], bool],
    which: Callable[[str], Optional[str]],
) -> Optional[str]:
    here = Path(__file__).resolve().parent.parent
    local_candidates = (
        str(here / "overlay-host" / "build" / "buildslate-overlay-host"),
        str(here / "bin" / "buildslate-overlay-host"),
    )
    override = env.get("BUILDSLATE_OVERLAY_HOST", "").strip()
    if override and exists(override):
        return override
    for path in local_candidates + OVERLAY_HELPER_CANDIDATES:
        if exists(path):
            return path
    return which("buildslate-overlay-host")


def _probe_binary_or_path(
    candidates: Tuple[str, ...],
    which: Callable[[str], Optional[str]],
    exists: Callable[[str], bool],
) -> Optional[str]:
    for cand in candidates:
        if "/" in cand:
            if exists(cand):
                return cand
        else:
            found = which(cand)
            if found:
                return found
    return None


def run_self_check(
    *,
    env: Optional[Dict[str, str]] = None,
    which: Callable[[str], Optional[str]] = _default_which,
    exists: Callable[[str], bool] = _default_exists,
    is_rw: Callable[[str], bool] = _default_is_rw,
    module_available: Callable[[str], bool] = _default_module_available,
    proc_names: Callable[[], List[str]] = _default_proc_names,
    systemctl_is_active: Callable[[str], Tuple[int, str]] = _default_run_systemctl,
) -> List[CheckResult]:
    """Run all read-only Phase N0-B checks and return structured results."""
    active_env = dict(os.environ) if env is None else dict(env)
    running = set(proc_names())
    results: List[CheckResult] = []

    # 1. Wayland / KWin session
    wayland_display = active_env.get("WAYLAND_DISPLAY", "").strip()
    kwin_path = which("kwin_wayland")
    if kwin_path and wayland_display:
        kwin_running = "kwin_wayland" in running
        results.append(CheckResult(
            id="kwin_wayland",
            label="KWin Wayland compositor",
            status="PASS" if kwin_running else "WARN",
            detail=f"{kwin_path} (WAYLAND_DISPLAY={wayland_display}, running={kwin_running})",
            group="Display & Compositor",
        ))
    elif kwin_path:
        results.append(CheckResult(
            id="kwin_wayland",
            label="KWin Wayland compositor",
            status="WARN",
            detail=f"Found {kwin_path}, but WAYLAND_DISPLAY is not set in this shell",
            group="Display & Compositor",
        ))
    else:
        results.append(CheckResult(
            id="kwin_wayland",
            label="KWin Wayland compositor",
            status="FAIL",
            detail="kwin_wayland binary not found",
            group="Display & Compositor",
        ))

    # 2. PySide6 (Qt6/QML)
    pyside_ok = module_available("PySide6")
    results.append(CheckResult(
        id="pyside6",
        label="PySide6 (Qt6/QML host)",
        status="PASS" if pyside_ok else "FAIL",
        detail="PySide6 importable" if pyside_ok else "Install python3-pyside6 (or PySide6)",
        group="UI & Overlays",
    ))

    # 3. LayerShellQt runtime & compiled helper
    ls_lib = next((p for p in LAYER_SHELL_QT_CANDIDATES if exists(p)), None)
    helper_path = _find_overlay_helper(active_env, exists, which)
    if ls_lib and helper_path:
        results.append(CheckResult(
            id="layershell_qt",
            label="LayerShellQt & overlay helper",
            status="UNSURE",
            detail=f"Library {ls_lib} & helper {helper_path} present — test above a fullscreen game to confirm KWin behavior",
            group="UI & Overlays",
        ))
    elif ls_lib:
        results.append(CheckResult(
            id="layershell_qt",
            label="LayerShellQt & overlay helper",
            status="WARN",
            detail=f"Found {ls_lib}, but buildslate-overlay-host is not built/installed yet",
            group="UI & Overlays",
        ))
    else:
        results.append(CheckResult(
            id="layershell_qt",
            label="LayerShellQt & overlay helper",
            status="FAIL",
            detail="LayerShellQt library not found (install layer-shell-qt)",
            group="UI & Overlays",
        ))

    # 4. buildslate-input service & socket
    runtime_dir = active_env.get("XDG_RUNTIME_DIR", "").strip()
    sock_path = os.path.join(runtime_dir, INPUT_SOCKET_DEFAULT) if runtime_dir else ""
    sock_exists = bool(sock_path and exists(sock_path))
    svc_rc, svc_state = systemctl_is_active("buildslate-input.service")
    if sock_exists and svc_rc == 0:
        results.append(CheckResult(
            id="buildslate_input",
            label="buildslate-input service & socket",
            status="PASS",
            detail=f"Service active; socket ready at {sock_path}",
            group="Input",
        ))
    elif sock_exists:
        results.append(CheckResult(
            id="buildslate_input",
            label="buildslate-input service & socket",
            status="WARN",
            detail=f"Socket exists at {sock_path}, systemd state: {svc_state or 'unknown'}",
            group="Input",
        ))
    else:
        results.append(CheckResult(
            id="buildslate_input",
            label="buildslate-input service & socket",
            status="FAIL",
            detail=f"Socket not found ({sock_path or 'XDG_RUNTIME_DIR unset'}); systemd state: {svc_state or 'inactive'}",
            group="Input",
        ))

    # 5. /dev/uinput access for OSK virtual keyboard
    if exists("/dev/uinput"):
        if is_rw("/dev/uinput"):
            results.append(CheckResult(
                id="dev_uinput",
                label="/dev/uinput (OSK virtual keyboard)",
                status="PASS",
                detail="/dev/uinput is readable and writable",
                group="Input",
            ))
        else:
            results.append(CheckResult(
                id="dev_uinput",
                label="/dev/uinput (OSK virtual keyboard)",
                status="FAIL",
                detail="/dev/uinput exists but current user lacks read/write access (check 70-buildslate-input.rules)",
                group="Input",
            ))
    else:
        results.append(CheckResult(
            id="dev_uinput",
            label="/dev/uinput (OSK virtual keyboard)",
            status="FAIL",
            detail="/dev/uinput device node not found (uinput kernel module may not be loaded)",
            group="Input",
        ))

    # 6. Python D-Bus library choice
    has_dasbus = module_available("dasbus")
    has_dbus_next = module_available("dbus_next")
    has_dbus = module_available("dbus")
    if has_dasbus or has_dbus_next:
        found_libs = [name for name, ok in (("dasbus", has_dasbus), ("dbus_next", has_dbus_next)) if ok]
        results.append(CheckResult(
            id="dbus_python",
            label="Python D-Bus binding",
            status="PASS",
            detail=f"Available: {', '.join(found_libs)}",
            group="Services & Portals",
        ))
    elif has_dbus:
        results.append(CheckResult(
            id="dbus_python",
            label="Python D-Bus binding",
            status="WARN",
            detail="Only legacy dbus-python found; prefer python3-dasbus or python3-dbus-next",
            group="Services & Portals",
        ))
    else:
        results.append(CheckResult(
            id="dbus_python",
            label="Python D-Bus binding",
            status="FAIL",
            detail="Neither python3-dasbus nor python3-dbus-next is installed",
            group="Services & Portals",
        ))

    # 7. xdg-desktop-portal-kde
    portal_kde = _probe_binary_or_path(
        (
            "/usr/libexec/xdg-desktop-portal-kde",
            "/usr/lib/xdg-desktop-portal-kde",
            "/usr/share/xdg-desktop-portal/portals/kde.portal",
        ),
        which,
        exists,
    )
    results.append(CheckResult(
        id="portal_kde",
        label="xdg-desktop-portal-kde",
        status="PASS" if portal_kde else "FAIL",
        detail=portal_kde if portal_kde else "KDE portal backend not found (install xdg-desktop-portal-kde)",
        group="Services & Portals",
    ))

    # 8. KDE background helpers (UNSURE outside plasmashell until tested on ProDesk)
    for daemon_id, daemon_label, candidates in KDE_DAEMON_PROBES:
        found = _probe_binary_or_path(candidates, which, exists)
        is_active = daemon_id in running
        if found:
            results.append(CheckResult(
                id=daemon_id,
                label=daemon_label,
                status="UNSURE" if daemon_id != "kscreen-doctor" else "PASS",
                detail=(
                    f"Found {found}"
                    + (f" (running={is_active})" if daemon_id != "kscreen-doctor" else "")
                    + (" — verify standalone launch without plasmashell in N0-B" if daemon_id != "kscreen-doctor" else "")
                ),
                group="KDE Helpers",
            ))
        else:
            results.append(CheckResult(
                id=daemon_id,
                label=daemon_label,
                status="WARN",
                detail=f"{daemon_id} not found",
                group="KDE Helpers",
            ))

    return results


def summarize_results(results: List[CheckResult]) -> Dict[str, int]:
    counts = {"PASS": 0, "WARN": 0, "FAIL": 0, "UNSURE": 0}
    for item in results:
        counts[item.status] = counts.get(item.status, 0) + 1
    return counts


def to_dict_list(results: List[CheckResult]) -> List[Dict[str, str]]:
    return [asdict(item) for item in results]


def main() -> int:
    results = run_self_check()
    print(json.dumps({
        "summary": summarize_results(results),
        "checks": to_dict_list(results),
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
