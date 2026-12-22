"""Post-update 15-second startup watchdog helper for BuildSlateOS Native.

Matches the proven v0.7.x pending-update marker pattern so a broken update
offers one-click rollback to /opt/buildslate-native.prev without touching
~/.config/buildslate-de/.
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Optional

DEFAULT_WATCHDOG_TIMEOUT_S = 15.0
MARKER_REL_PATH = Path(".local/state/buildslate-native/pending-update")


@dataclass(frozen=True)
class PendingUpdate:
    install_dir: str
    prev_dir: str
    new_version: str
    prev_version: str
    timestamp: int


def default_marker_path(home: Optional[Path] = None) -> Path:
    base = Path.home() if home is None else home
    return base / MARKER_REL_PATH


def parse_pending_update(text: str) -> Optional[PendingUpdate]:
    """Parse key=value pending-update marker content safely."""
    values: Dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        values[k.strip()] = v.strip()

    if not values.get("install_dir") or not values.get("prev_dir"):
        return None
    try:
        ts = int(values.get("timestamp", "0"))
    except ValueError:
        ts = 0
    return PendingUpdate(
        install_dir=values["install_dir"],
        prev_dir=values["prev_dir"],
        new_version=values.get("new_version", "unknown"),
        prev_version=values.get("prev_version", "unknown"),
        timestamp=ts,
    )


def read_pending_update(marker_path: Optional[Path] = None) -> Optional[PendingUpdate]:
    path = default_marker_path() if marker_path is None else marker_path
    if not path.is_file():
        return None
    try:
        return parse_pending_update(path.read_text(encoding="utf-8", errors="ignore"))
    except OSError:
        return None


def clear_pending_update(marker_path: Optional[Path] = None) -> bool:
    path = default_marker_path() if marker_path is None else marker_path
    try:
        if path.exists():
            path.unlink()
        return True
    except OSError:
        return False


def is_watchdog_expired(
    pending: PendingUpdate,
    *,
    now_s: Optional[float] = None,
    timeout_s: float = DEFAULT_WATCHDOG_TIMEOUT_S,
) -> bool:
    """Return True if a pending update was never cleared within timeout_s."""
    current = time.time() if now_s is None else float(now_s)
    if pending.timestamp <= 0:
        return False
    return (current - float(pending.timestamp)) >= max(1.0, float(timeout_s))


def can_rollback(pending: PendingUpdate) -> bool:
    """Return True if the recorded previous directory exists on disk."""
    return bool(pending.prev_dir and os.path.isdir(pending.prev_dir))
