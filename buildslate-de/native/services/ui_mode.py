"""UI mode preference helper for switching between Native (Qt6/QML) and Legacy (v0.7.41 web).

Stored in ~/.local/state/buildslate-de/ui-mode (never modifies ~/.config/buildslate-de/).
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable, Optional

EXIT_SWITCH_TO_LEGACY = 42
MODE_NATIVE = "native"
MODE_LEGACY = "legacy"
UI_MODE_REL_PATH = Path(".local/state/buildslate-de/ui-mode")


def default_ui_mode_path(home: Optional[Path] = None) -> Path:
    if home is not None:
        return home / UI_MODE_REL_PATH
    state_root = os.environ.get("XDG_STATE_HOME")
    if state_root:
        return Path(state_root) / "buildslate-de" / "ui-mode"
    return Path.home() / UI_MODE_REL_PATH


def read_ui_mode(path: Optional[Path] = None) -> str:
    """Return 'native' (default) or 'legacy'."""
    target = default_ui_mode_path() if path is None else path
    try:
        raw = target.read_text(encoding="utf-8", errors="ignore").strip().lower()
        if raw == MODE_LEGACY:
            return MODE_LEGACY
    except OSError:
        pass
    return MODE_NATIVE


def write_ui_mode(mode: str, path: Optional[Path] = None) -> bool:
    """Persist 'native' or 'legacy' safely."""
    clean = MODE_LEGACY if str(mode).strip().lower() == MODE_LEGACY else MODE_NATIVE
    target = default_ui_mode_path() if path is None else path
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(".tmp")
        tmp.write_text(f"{clean}\n", encoding="utf-8")
        os.replace(tmp, target)
        return True
    except OSError:
        return False


FORCE_NATIVE_REL_PATH = Path(".local/state/buildslate-de/force-native")


def default_force_native_path(home: Optional[Path] = None) -> Path:
    if home is not None:
        return home / FORCE_NATIVE_REL_PATH
    state_root = os.environ.get("XDG_STATE_HOME")
    if state_root:
        return Path(state_root) / "buildslate-de" / "force-native"
    return Path.home() / FORCE_NATIVE_REL_PATH


def read_force_native(path: Optional[Path] = None) -> bool:
    """Return True when the user forced the DE to boot directly into Native Shell."""
    if os.environ.get("BUILDSLATE_FORCE_NATIVE") == "1":
        return True
    target = default_force_native_path() if path is None else path
    try:
        raw = target.read_text(encoding="utf-8", errors="ignore").strip().lower()
        return raw in ("1", "true", "yes", "on", "native")
    except OSError:
        return False


def write_force_native(enabled: bool, path: Optional[Path] = None) -> bool:
    """Persist or clear the force-native boot lock safely."""
    target = default_force_native_path() if path is None else path
    try:
        if not enabled:
            if target.exists():
                target.unlink()
            return True
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(".tmp")
        tmp.write_text("1\n", encoding="utf-8")
        os.replace(tmp, target)
        return True
    except OSError:
        return False


def should_launch_native(
    *,
    native_entry_exists: bool,
    pyside6_available: bool,
    mode: Optional[str] = None,
    force_legacy: bool = False,
    force_native: bool = False,
) -> bool:
    """Return True when the main launcher should open the new native Qt6/QML app."""
    if force_native:
        return bool(native_entry_exists and pyside6_available)
    if force_legacy:
        return False
    active_mode = read_ui_mode() if mode is None else mode
    if active_mode == MODE_LEGACY:
        return False
    return bool(native_entry_exists and pyside6_available)
