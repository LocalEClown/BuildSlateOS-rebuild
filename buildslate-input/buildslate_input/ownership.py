"""Fail-safe input ownership and exclusive-grab policy manager."""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Dict, Optional

VALID_OWNERS = ("game", "launcher", "guide_bar")


@dataclass
class OwnerSnapshot:
    owner: str
    client_id: Optional[int]
    game_running: bool
    should_grab: bool
    lease_remaining_s: Optional[float]
    reason: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "owner": self.owner,
            "client_id": self.client_id,
            "game_running": self.game_running,
            "grabbed": self.should_grab,
            "lease_remaining_s": round(self.lease_remaining_s, 2) if self.lease_remaining_s is not None else None,
            "reason": self.reason,
        }


class OwnershipManager:
    """Tracks who owns controller input (launcher, guide_bar, game) with fail-safe auto-ungrab.

    Fail-safe guarantees:
    1. While owner == 'game' (and mouse mode off), devices are NEVER exclusively grabbed.
    2. Claiming 'guide_bar' binds to the claiming socket client AND a renewable lease.
       If that client disconnects or freezes, ownership immediately drops back to 'game'
       and exclusive grab is released.
    3. Emergency ungrab chord immediately forces owner='game' and releases grabs.
    """

    def __init__(self, config: Dict[str, Any]) -> None:
        self._cfg = dict(config)
        self.owner: str = "launcher"
        self.owner_client_id: Optional[int] = None
        self.lease_expires_at: Optional[float] = None
        self.game_running: bool = False
        self.mouse_active: bool = False
        self._last_reason: str = "startup"

    def update_config(self, config: Dict[str, Any]) -> None:
        self._cfg = dict(config)

    def set_game_running(self, running: bool) -> OwnerSnapshot:
        self.game_running = bool(running)
        if not self.game_running and self.owner == "game":
            self.owner = "launcher"
            self.owner_client_id = None
            self.lease_expires_at = None
        self._last_reason = "game_state_changed"
        return self.snapshot()

    def set_mouse_active(self, active: bool) -> OwnerSnapshot:
        self.mouse_active = bool(active)
        self._last_reason = "mouse_mode_changed"
        return self.snapshot()

    def claim(
        self,
        owner: str,
        client_id: Optional[int] = None,
        lease_seconds: Optional[float] = None,
        now: Optional[float] = None,
    ) -> OwnerSnapshot:
        if owner not in VALID_OWNERS:
            raise ValueError(f"Invalid owner '{owner}'. Expected one of {VALID_OWNERS}.")
        ts = time.monotonic() if now is None else now
        self.owner = owner
        self.owner_client_id = client_id if owner != "game" else None

        if owner == "guide_bar":
            default_lease = max(3.0, float(self._cfg.get("owner_lease_seconds", 15.0)))
            dur = default_lease if lease_seconds is None else max(2.0, min(60.0, float(lease_seconds)))
            self.lease_expires_at = ts + dur
        elif owner == "launcher" and lease_seconds is not None and lease_seconds > 0:
            self.lease_expires_at = ts + max(2.0, min(120.0, float(lease_seconds)))
        else:
            self.lease_expires_at = None

        self._last_reason = f"claimed:{owner}"
        return self.snapshot(ts)

    def renew(self, client_id: int, lease_seconds: Optional[float] = None, now: Optional[float] = None) -> bool:
        if self.owner_client_id != client_id or self.owner != "guide_bar":
            return False
        ts = time.monotonic() if now is None else now
        default_lease = max(3.0, float(self._cfg.get("owner_lease_seconds", 15.0)))
        dur = default_lease if lease_seconds is None else max(2.0, min(60.0, float(lease_seconds)))
        self.lease_expires_at = ts + dur
        return True

    def release(self, client_id: Optional[int] = None, now: Optional[float] = None) -> Optional[OwnerSnapshot]:
        if client_id is not None and self.owner_client_id != client_id:
            return None
        ts = time.monotonic() if now is None else now
        self.owner = "game" if self.game_running else "launcher"
        self.owner_client_id = None
        self.lease_expires_at = None
        self._last_reason = "released"
        return self.snapshot(ts)

    def on_client_disconnect(self, client_id: int, now: Optional[float] = None) -> Optional[OwnerSnapshot]:
        if self.owner_client_id != client_id:
            return None
        ts = time.monotonic() if now is None else now
        self.owner = "game" if self.game_running else "launcher"
        self.owner_client_id = None
        self.lease_expires_at = None
        self._last_reason = "client_disconnected"
        return self.snapshot(ts)

    def emergency_ungrab(self, now: Optional[float] = None) -> OwnerSnapshot:
        ts = time.monotonic() if now is None else now
        self.owner = "game"
        self.owner_client_id = None
        self.lease_expires_at = None
        self.mouse_active = False
        self._last_reason = "emergency_ungrab"
        return self.snapshot(ts)

    def tick(self, now: Optional[float] = None) -> Optional[OwnerSnapshot]:
        ts = time.monotonic() if now is None else now
        if self.lease_expires_at is not None and ts >= self.lease_expires_at:
            self.owner = "game" if self.game_running else "launcher"
            self.owner_client_id = None
            self.lease_expires_at = None
            self._last_reason = "lease_expired"
            return self.snapshot(ts)
        return None

    def should_grab(self) -> bool:
        if self.owner == "guide_bar":
            return bool(self._cfg.get("grab_in_guide", True))
        if self.mouse_active and (self.game_running or self.owner == "game"):
            return bool(self._cfg.get("grab_in_mouse_mode", True))
        if self.owner == "launcher" and self.game_running:
            return bool(self._cfg.get("grab_in_launcher_with_game", True))
        if self.owner == "launcher" and self.owner_client_id is not None:
            return bool(self._cfg.get("grab_in_launcher", True))
        return False

    def snapshot(self, now: Optional[float] = None) -> OwnerSnapshot:
        ts = time.monotonic() if now is None else now
        rem = None
        if self.lease_expires_at is not None:
            rem = max(0.0, self.lease_expires_at - ts)
        return OwnerSnapshot(
            owner=self.owner,
            client_id=self.owner_client_id,
            game_running=self.game_running,
            should_grab=self.should_grab(),
            lease_remaining_s=rem,
            reason=self._last_reason,
        )
