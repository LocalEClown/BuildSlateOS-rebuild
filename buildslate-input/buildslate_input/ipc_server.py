"""Owner-only Unix domain socket server (NDJSON) for buildslate-input."""

from __future__ import annotations

import json
import os
import select
import socket
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

DEFAULT_SUBSCRIPTIONS = {
    "button",
    "tap",
    "long_press",
    "chord",
    "mouse_mode",
    "owner_changed",
    "device_added",
    "device_removed",
    "emergency_ungrab",
}


def _send_all_nonblocking(sock: socket.socket, raw: bytes, timeout_s: float = 0.25) -> bool:
    """Write an entire NDJSON frame on a non-blocking socket, retrying transient EAGAIN/EWOULDBLOCK."""
    view = memoryview(raw)
    total = len(view)
    sent = 0
    deadline = time.monotonic() + max(0.01, float(timeout_s))
    while sent < total:
        try:
            n = sock.send(view[sent:])
            if n <= 0:
                return False
            sent += n
        except (BlockingIOError, InterruptedError):
            rem = deadline - time.monotonic()
            if rem <= 0:
                return False
            try:
                _, wlist, _ = select.select([], [sock], [], min(0.05, rem))
            except (OSError, ValueError):
                return False
            if not wlist and time.monotonic() >= deadline:
                return False
        except OSError:
            return False
    return True


@dataclass
class IpcClient:
    client_id: int
    sock: socket.socket
    name: str = "client"
    subscriptions: Set[str] = field(default_factory=lambda: set(DEFAULT_SUBSCRIPTIONS))
    recv_buf: bytearray = field(default_factory=bytearray)

    @property
    def fd(self) -> int:
        return self.sock.fileno()


class IpcServer:
    """Non-blocking line-delimited JSON server over an owner-only Unix domain socket."""

    def __init__(self, sock_path: Path) -> None:
        self.sock_path = sock_path
        self._server: Optional[socket.socket] = None
        self.clients: Dict[int, IpcClient] = {}
        self._fd_to_id: Dict[int, int] = {}
        self._next_id: int = 1

    def start(self) -> None:
        self.sock_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.sock_path.parent, 0o700)
        except OSError:
            pass
        if self.sock_path.exists():
            try:
                self.sock_path.unlink()
            except OSError:
                pass

        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.setblocking(False)
        old_umask = os.umask(0o177)
        try:
            srv.bind(str(self.sock_path))
        finally:
            os.umask(old_umask)
        try:
            os.chmod(self.sock_path, 0o600)
        except OSError:
            pass
        srv.listen(16)
        self._server = srv

    def fileno(self) -> int:
        return self._server.fileno() if self._server is not None else -1

    def accept_new(self) -> List[IpcClient]:
        if self._server is None:
            return []
        accepted: List[IpcClient] = []
        while True:
            try:
                conn, _ = self._server.accept()
            except (BlockingIOError, OSError):
                break
            conn.setblocking(False)
            cid = self._next_id
            self._next_id += 1
            client = IpcClient(client_id=cid, sock=conn)
            self.clients[cid] = client
            self._fd_to_id[client.fd] = cid
            accepted.append(client)
        return accepted

    def client_for_fd(self, fd: int) -> Optional[IpcClient]:
        cid = self._fd_to_id.get(fd)
        return self.clients.get(cid) if cid is not None else None

    def read_commands(self, client: IpcClient) -> Tuple[List[Dict[str, Any]], bool]:
        """Read NDJSON command lines from a client. Returns (messages, disconnected)."""
        msgs: List[Dict[str, Any]] = []
        disconnected = False
        while True:
            try:
                chunk = client.sock.recv(8192)
            except BlockingIOError:
                break
            except OSError:
                disconnected = True
                break
            if not chunk:
                disconnected = True
                break
            client.recv_buf.extend(chunk)
            if len(client.recv_buf) > 131072:
                # Guard against runaway line without newline
                disconnected = True
                break
        while b"\n" in client.recv_buf:
            idx = client.recv_buf.index(b"\n")
            line = bytes(client.recv_buf[:idx]).strip()
            del client.recv_buf[: idx + 1]
            if not line:
                continue
            try:
                parsed = json.loads(line.decode("utf-8", "replace"))
                if isinstance(parsed, dict):
                    msgs.append(parsed)
                else:
                    self.send(client, {"type": "error", "error": "Command must be a JSON object"})
            except Exception:
                self.send(client, {"type": "error", "error": "Invalid JSON message"})
        return msgs, disconnected

    def send(self, client: IpcClient, payload: Dict[str, Any]) -> bool:
        try:
            raw = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
            return _send_all_nonblocking(client.sock, raw)
        except OSError:
            return False

    def broadcast(self, event: Dict[str, Any]) -> List[int]:
        """Send event to all subscribed clients; returns list of dead client IDs."""
        ev_type = str(event.get("type") or "")
        dead: List[int] = []
        for cid, client in list(self.clients.items()):
            if "*" not in client.subscriptions and ev_type not in client.subscriptions:
                continue
            if not self.send(client, event):
                dead.append(cid)
        return dead

    def remove_client(self, client_id: int) -> Optional[IpcClient]:
        client = self.clients.pop(client_id, None)
        if client is None:
            return None
        for fd, cid in list(self._fd_to_id.items()):
            if cid == client_id:
                self._fd_to_id.pop(fd, None)
        try:
            client.sock.close()
        except OSError:
            pass
        return client

    def close(self) -> None:
        for cid in list(self.clients.keys()):
            self.remove_client(cid)
        if self._server is not None:
            try:
                self._server.close()
            except OSError:
                pass
            self._server = None
        try:
            if self.sock_path.exists():
                self.sock_path.unlink()
        except OSError:
            pass
