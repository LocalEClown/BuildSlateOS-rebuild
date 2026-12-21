"""Main single-loop daemon for buildslate-input with systemd watchdog support."""

from __future__ import annotations

import argparse
import json
import os
import selectors
import signal
import socket
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import (
    PROTOCOL_VERSION,
    VERSION,
    input_config_path,
    load_input_config,
    save_input_config,
    socket_path,
)
from .actions import ActionEngine
from .diagnostics import run_self_check
from .evdev_reader import EvdevDevice, EvdevManager
from .ipc_server import IpcClient, IpcServer
from .ownership import OwnershipManager
from .sdl_db import ControllerDatabase
from .udev_monitor import UdevMonitor
from .uinput_mouse import MouseModeController


def _sd_notify(message: str) -> None:
    """Pure-Python systemd sd_notify for READY=1, WATCHDOG=1, STATUS=..., STOPPING=1."""
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr:
        return
    if addr.startswith("@"):
        addr = "\x00" + addr[1:]
    s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
    try:
        s.sendto(message.encode("utf-8"), addr)
    except OSError:
        pass
    finally:
        try:
            s.close()
        except OSError:
            pass


class InputDaemon:
    """Single-process, event-driven Linux controller service."""

    def __init__(self, sock_override: Optional[Path] = None, cfg_override: Optional[Path] = None) -> None:
        self._sock_path = sock_override or socket_path()
        self._cfg_path = cfg_override or input_config_path()
        self.config: Dict[str, Any] = load_input_config(self._cfg_path)

        self.db = ControllerDatabase()
        self.evdev = EvdevManager(self.db)
        self.udev = UdevMonitor()
        self.actions = ActionEngine(self.config)
        self.mouse = MouseModeController(
            self.config,
            on_select_used_as_modifier=self._on_select_mouse_modifier,
        )
        self.ownership = OwnershipManager(self.config)
        self.ipc = IpcServer(self._sock_path)
        self.sel = selectors.DefaultSelector()

        self._running = False
        self._last_watchdog_ts = 0.0
        self._watchdog_interval = self._compute_watchdog_interval()

    @staticmethod
    def _compute_watchdog_interval() -> float:
        raw = os.environ.get("WATCHDOG_USEC", "")
        try:
            usec = int(raw)
            if usec > 0:
                return max(0.5, (usec / 1_000_000.0) * 0.4)
        except ValueError:
            pass
        return 2.0

    def _on_select_mouse_modifier(self, device_id: str) -> None:
        self.actions.suppress_long_press(device_id, "select")

    def _register_evdev(self, dev: EvdevDevice) -> None:
        try:
            self.sel.register(dev.fd, selectors.EVENT_READ, data=("evdev", dev.fd))
        except (KeyError, ValueError, OSError):
            pass

    def _unregister_fd(self, fd: int) -> None:
        try:
            self.sel.unregister(fd)
        except (KeyError, ValueError, OSError):
            pass

    def _sync_grab(self) -> None:
        want = self.ownership.should_grab()
        self.evdev.set_grab_all(want)

    def _broadcast(self, event: Dict[str, Any]) -> None:
        dead = self.ipc.broadcast(event)
        for cid in dead:
            self._disconnect_client(cid)

    def _disconnect_client(self, client_id: int) -> None:
        client = self.ipc.clients.get(client_id)
        if client is not None:
            self._unregister_fd(client.fd)
        self.ipc.remove_client(client_id)
        snap = self.ownership.on_client_disconnect(client_id)
        if snap is not None:
            self._sync_grab()
            self._broadcast({"type": "owner_changed", **snap.to_dict(), "ts": time.monotonic()})

    def _handle_device_removed(self, fd_or_node: int | str) -> None:
        dev = self.evdev.by_fd.get(fd_or_node) if isinstance(fd_or_node, int) else self.evdev.by_devnode.get(fd_or_node)
        if dev is None:
            return
        self._unregister_fd(dev.fd)
        closed = self.evdev.close_device(dev.fd)
        if closed is None:
            return
        for rel_ev in self.actions.drop_device(closed.device_id):
            self._broadcast(rel_ev)
        if self.mouse.on_device_removed(closed.device_id):
            self._on_mouse_state_changed()
        self._broadcast({
            "type": "device_removed",
            "device": closed.to_summary(),
            "ts": time.monotonic(),
        })

    def _on_mouse_state_changed(self) -> None:
        uinput_ok, uinput_err = self.mouse.pointer.probe_available()
        snap = self.ownership.set_mouse_active(self.mouse.active and uinput_ok)
        self._sync_grab()
        self._broadcast({
            "type": "mouse_mode",
            "active": self.mouse.active,
            "mode": self.mouse.mode,
            "grabbed": snap.should_grab,
            "uinput_available": uinput_ok,
            "uinput_error": uinput_err,
            "ts": time.monotonic(),
        })

    def _state_payload(self) -> Dict[str, Any]:
        snap = self.ownership.snapshot()
        uinput_ok, uinput_err = self.mouse.pointer.probe_available()
        return {
            "version": VERSION,
            "protocol_version": PROTOCOL_VERSION,
            "socket": str(self._sock_path),
            "udev_mode": self.udev.mode,
            "owner": snap.owner,
            "owner_client_id": snap.client_id,
            "game_running": snap.game_running,
            "grabbed": snap.should_grab,
            "lease_remaining_s": snap.lease_remaining_s,
            "mouse_active": self.mouse.active,
            "mouse_mode": self.mouse.mode,
            "uinput_open": self.mouse.pointer.is_open,
            "uinput_available": uinput_ok,
            "uinput_error": uinput_err,
            "mappings_dir": str(self.db._store_dir),
            "devices": [d.to_summary() for d in self.evdev.by_fd.values()],
            "config": self.config,
        }

    def _handle_command(self, client: IpcClient, msg: Dict[str, Any]) -> None:
        cmd = str(msg.get("cmd") or "").strip().lower()
        req_id = msg.get("id")

        def reply(ok: bool, data: Optional[Dict[str, Any]] = None, error: str = "") -> None:
            payload: Dict[str, Any] = {"type": "reply", "ok": ok}
            if req_id is not None:
                payload["id"] = req_id
            if data is not None:
                payload["data"] = data
            if error:
                payload["error"] = error
            self.ipc.send(client, payload)

        if cmd == "ping":
            reply(True, {"pong": True, "version": VERSION, "ts": time.monotonic()})
        elif cmd == "hello":
            if msg.get("client"):
                client.name = str(msg["client"])[:64]
            subs = msg.get("subscribe")
            if isinstance(subs, list) and subs:
                client.subscriptions = {str(s) for s in subs if s}
            reply(True, self._state_payload())
        elif cmd == "get_state":
            reply(True, self._state_payload())
        elif cmd == "set_owner":
            owner = str(msg.get("owner") or "").strip().lower()
            lease = msg.get("lease_seconds")
            try:
                snap = self.ownership.claim(
                    owner=owner,
                    client_id=client.client_id,
                    lease_seconds=float(lease) if lease is not None else None,
                )
            except ValueError as exc:
                reply(False, error=str(exc))
                return
            self._sync_grab()
            self._broadcast({"type": "owner_changed", **snap.to_dict(), "ts": time.monotonic()})
            reply(True, snap.to_dict())
        elif cmd == "renew_owner":
            lease = msg.get("lease_seconds")
            renewed = self.ownership.renew(
                client.client_id,
                lease_seconds=float(lease) if lease is not None else None,
            )
            reply(True, {"renewed": renewed, **self.ownership.snapshot().to_dict()})
        elif cmd == "release_owner":
            snap = self.ownership.release(client_id=client.client_id)
            if snap is not None:
                self._sync_grab()
                self._broadcast({"type": "owner_changed", **snap.to_dict(), "ts": time.monotonic()})
            reply(True, self.ownership.snapshot().to_dict())
        elif cmd == "set_game_running":
            running = bool(msg.get("running"))
            snap = self.ownership.set_game_running(running)
            self._sync_grab()
            self._broadcast({"type": "owner_changed", **snap.to_dict(), "ts": time.monotonic()})
            reply(True, snap.to_dict())
        elif cmd == "set_mouse_mode":
            if "mode" in msg and str(msg["mode"]).lower() in ("hold", "toggle", "modifier"):
                self.config["mouse_mode"] = str(msg["mode"]).lower()
                if self.mouse.update_config(self.config):
                    self._on_mouse_state_changed()
                try:
                    save_input_config(self.config, self._cfg_path)
                except OSError:
                    pass
            if "active" in msg:
                if self.mouse.set_forced(bool(msg["active"])):
                    self._on_mouse_state_changed()
            reply(True, {"active": self.mouse.active, "mode": self.mouse.mode})
        elif cmd == "set_config":
            patch = msg.get("config")
            if not isinstance(patch, dict):
                reply(False, error="config must be a JSON object")
                return
            for k, v in patch.items():
                if k == "hold_times_ms" and isinstance(v, dict):
                    merged_holds = dict(self.config.get("hold_times_ms") or {})
                    merged_holds.update(v)
                    self.config["hold_times_ms"] = merged_holds
                else:
                    self.config[k] = v
            self.actions.update_config(self.config)
            self.ownership.update_config(self.config)
            if self.mouse.update_config(self.config):
                self._on_mouse_state_changed()
            self._sync_grab()
            try:
                save_input_config(self.config, self._cfg_path)
            except OSError:
                pass
            reply(True, {"config": self.config})
        elif cmd == "reload_mappings":
            self.evdev.reload_mappings()
            reply(True, {"devices": [d.to_summary() for d in self.evdev.by_fd.values()]})
        elif cmd == "emergency_ungrab":
            self._trigger_emergency_ungrab(reason="socket_command")
            reply(True, self.ownership.snapshot().to_dict())
        elif cmd == "self_check":
            reply(True, run_self_check(self._sock_path))
        else:
            reply(False, error=f"Unknown command '{cmd}'")

    def _trigger_emergency_ungrab(self, reason: str = "emergency_chord") -> None:
        self.mouse.set_forced(False)
        self.mouse.pointer.release_all_buttons()
        snap = self.ownership.emergency_ungrab()
        self.evdev.ungrab_all()
        self._broadcast({
            "type": "emergency_ungrab",
            "reason": reason,
            **snap.to_dict(),
            "ts": time.monotonic(),
        })
        self._broadcast({"type": "owner_changed", **snap.to_dict(), "ts": time.monotonic()})

    def _handle_udev_events(self) -> None:
        for ev in self.udev.drain_input_events():
            if ev.action == "remove":
                self._handle_device_removed(ev.devnode)
            elif ev.action in ("add", "change"):
                opened = self.evdev.open_device(ev.devnode, allow_companion=True)
                if opened is not None:
                    self._register_evdev(opened)
                    self._sync_grab()
                    self._broadcast({
                        "type": "device_added",
                        "device": opened.to_summary(),
                        "ts": time.monotonic(),
                    })

    def _handle_evdev_readable(self, fd: int) -> None:
        dev = self.evdev.by_fd.get(fd)
        if dev is None:
            return
        raw_events, disconnected = self.evdev.read_events(fd)
        if disconnected:
            self._handle_device_removed(fd)
            return
        now = time.monotonic()
        for ev_type, code, val in raw_events:
            semantic = self.actions.process_raw_event(dev, ev_type, code, val, now=now)
            for ev in semantic:
                if ev.get("type") == "button":
                    if self.mouse.on_button(str(ev["device_id"]), str(ev["action"]), bool(ev["pressed"])):
                        self._on_mouse_state_changed()
                self._broadcast(ev)

    def start(self) -> None:
        self.ipc.start()
        self.sel.register(self.ipc.fileno(), selectors.EVENT_READ, data=("ipc_accept", 0))
        if self.udev.active:
            self.sel.register(self.udev.fileno(), selectors.EVENT_READ, data=("udev", 0))

        for dev in self.evdev.scan_existing():
            self._register_evdev(dev)
        self._sync_grab()

        self._running = True
        self._last_watchdog_ts = time.monotonic()
        _sd_notify(f"READY=1\nSTATUS=buildslate-input v{VERSION} listening on {self._sock_path}")

    def step(self, timeout: float = 0.016) -> None:
        ready = self.sel.select(timeout=timeout)
        for key, _ in ready:
            kind, ident = key.data
            if kind == "ipc_accept":
                for client in self.ipc.accept_new():
                    self.sel.register(client.fd, selectors.EVENT_READ, data=("ipc_client", client.client_id))
                    self.ipc.send(client, {"type": "hello", **self._state_payload()})
            elif kind == "ipc_client":
                client = self.ipc.clients.get(ident)
                if client is None:
                    continue
                cmds, disc = self.ipc.read_commands(client)
                for msg in cmds:
                    self._handle_command(client, msg)
                if disc:
                    self._disconnect_client(ident)
            elif kind == "udev":
                self._handle_udev_events()
            elif kind == "evdev":
                self._handle_evdev_readable(ident)

        now = time.monotonic()
        timed_events, emerg = self.actions.tick(now=now)
        for ev in timed_events:
            self._broadcast(ev)
        if emerg:
            self._trigger_emergency_ungrab(reason="emergency_chord")

        if self.mouse.tick(self.actions.merged_axes(), now=now):
            self._on_mouse_state_changed()

        expired = self.ownership.tick(now=now)
        if expired is not None:
            self._sync_grab()
            self._broadcast({"type": "owner_changed", **expired.to_dict(), "ts": now})

        if now - self._last_watchdog_ts >= self._watchdog_interval:
            self._last_watchdog_ts = now
            _sd_notify("WATCHDOG=1")

    def run_forever(self) -> None:
        def _stop_signal(_signum: int, _frame: Any) -> None:
            self._running = False

        signal.signal(signal.SIGTERM, _stop_signal)
        signal.signal(signal.SIGINT, _stop_signal)
        self.start()
        try:
            while self._running:
                # Poll at 16ms only while mouse mode or active holds need sub-frame precision,
                # otherwise sleep up to 100ms in kernel epoll (near-zero idle CPU!).
                has_holds = any(bool(st.held) for st in self.actions.states.values())
                wait_s = 0.014 if (self.mouse.active or has_holds) else 0.12
                self.step(timeout=wait_s)
        finally:
            self.shutdown()

    def shutdown(self) -> None:
        self._running = False
        _sd_notify("STOPPING=1")
        try:
            self.mouse.shutdown()
        except Exception:
            pass
        try:
            self.evdev.ungrab_all()
            self.evdev.close_all()
        except Exception:
            pass
        try:
            self.udev.close()
        except Exception:
            pass
        try:
            self.ipc.close()
        except Exception:
            pass
        try:
            self.sel.close()
        except Exception:
            pass


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="BuildSlateOS standalone controller input service")
    parser.add_argument("--socket", help="Override Unix socket path")
    parser.add_argument("--config", help="Override input.json config path")
    parser.add_argument("--self-check", action="store_true", help="Print JSON self-check diagnostics and exit")
    parser.add_argument("--print-devices", action="store_true", help="Scan connected controllers and exit")
    args = parser.parse_args(argv)

    sock_ov = Path(args.socket) if args.socket else None
    cfg_ov = Path(args.config) if args.config else None

    if args.self_check:
        print(json.dumps(run_self_check(sock_ov), indent=2))
        return 0

    if args.print_devices:
        db = ControllerDatabase()
        mgr = EvdevManager(db)
        devs = mgr.scan_existing()
        print(json.dumps([d.to_summary() for d in devs], indent=2))
        mgr.close_all()
        return 0

    daemon = InputDaemon(sock_override=sock_ov, cfg_override=cfg_ov)
    daemon.run_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
