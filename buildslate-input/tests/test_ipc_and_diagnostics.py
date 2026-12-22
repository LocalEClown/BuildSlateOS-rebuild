"""Unit tests for v0.7.37 buildslate-input IPC non-blocking writes and diagnostics version checks."""

from __future__ import annotations

import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

_INPUT_PKG_DIR = Path(__file__).resolve().parents[1]
if str(_INPUT_PKG_DIR) not in sys.path:
    sys.path.insert(0, str(_INPUT_PKG_DIR))

from buildslate_input import VERSION as INPUT_VERSION  # noqa: E402
from buildslate_input import diagnostics  # noqa: E402
from buildslate_input.ipc_server import IpcClient, IpcServer, _send_all_nonblocking  # noqa: E402


class TestIpcNonblockingAndDiagnostics(unittest.TestCase):
    def test_version_is_v0_7_40(self) -> None:
        self.assertEqual(INPUT_VERSION, "0.7.41")

    def test_send_all_nonblocking_recovers_from_blocking_io_and_partial_writes(self) -> None:
        class _FlakySocket:
            def __init__(self, raw: bytes) -> None:
                self._buf = bytearray()
                self._calls = 0
                self._target = raw

            def send(self, chunk: memoryview) -> int:
                self._calls += 1
                if self._calls in (1, 3):
                    raise BlockingIOError("resource temporarily unavailable")
                take = min(5, len(chunk))
                self._buf.extend(chunk[:take])
                return take

            def fileno(self) -> int:
                return 1

        payload = (b'{"type":"button","action":"guide","pressed":true}\n')
        fake = _FlakySocket(payload)
        with mock.patch("buildslate_input.ipc_server.select.select", return_value=([], [fake], [])):
            ok = _send_all_nonblocking(fake, payload, timeout_s=0.5)  # type: ignore[arg-type]
        self.assertTrue(ok)
        self.assertEqual(bytes(fake._buf), payload)

    def test_ipc_server_send_transfers_large_burst_over_nonblocking_socketpair(self) -> None:
        s_srv, s_cli = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        s_srv.setblocking(False)
        s_cli.settimeout(2.0)
        srv = IpcServer(Path("/tmp/nonexistent-test.sock"))
        client = IpcClient(client_id=1, sock=s_srv, name="test-launcher")
        received = bytearray()

        def _reader() -> None:
            while True:
                try:
                    data = s_cli.recv(4096)
                    if not data:
                        break
                    received.extend(data)
                except OSError:
                    break

        th = threading.Thread(target=_reader, daemon=True)
        th.start()
        try:
            for idx in range(50):
                ok = srv.send(client, {"type": "button", "action": "confirm", "seq": idx, "pad": "x" * 128})
                self.assertTrue(ok)
        finally:
            try:
                s_srv.shutdown(socket.SHUT_WR)
            except OSError:
                pass
            th.join(timeout=2.0)
            s_srv.close()
            s_cli.close()

        lines = bytes(received).splitlines()
        self.assertEqual(len(lines), 50)

    def test_read_installed_input_version_and_run_self_check_versions(self) -> None:
        with tempfile.TemporaryDirectory(prefix="bs-diag-ver-") as tmp:
            init_file = Path(tmp) / "__init__.py"
            init_file.write_text('"""doc"""\nVERSION = "0.7.36"\n', encoding="utf-8")
            self.assertEqual(diagnostics._read_installed_input_version(init_file), "0.7.36")
            fake_rule = Path(tmp) / "70-rule.rules"
            fake_rule.write_text("# udev\n", encoding="utf-8")
            fake_unit = Path(tmp) / "buildslate-input.service"
            fake_unit.write_text("[Unit]\n", encoding="utf-8")

            with (
                mock.patch.object(diagnostics, "INSTALLED_INPUT_INIT_PATH", init_file),
                mock.patch.object(diagnostics, "UDEV_RULE_PATH", fake_rule),
                mock.patch.object(diagnostics, "SYSTEMD_USER_UNIT", fake_unit),
                mock.patch.object(diagnostics, "_run_quiet", return_value=(0, "active", "")),
                mock.patch.object(diagnostics, "query_daemon", return_value={"ok": True, "data": {"version": "0.7.35", "owner": "launcher", "devices": []}}),
                mock.patch.object(diagnostics, "inspect_steam_guide_stealing", return_value={"id": "steam_input", "title": "Steam", "status": "ok", "summary": "ok", "fix": "", "canAutoFix": False}),
                mock.patch("buildslate_input.diagnostics.os.path.exists", return_value=True),
                mock.patch("buildslate_input.diagnostics.os.access", return_value=True),
                mock.patch("buildslate_input.diagnostics.glob.glob", return_value=[]),
            ):
                rep = diagnostics.run_self_check(sock_override=Path(tmp) / "input.sock")
            self.assertEqual(rep["version"], INPUT_VERSION)
            self.assertEqual(rep["daemonVersion"], "0.7.35")
            self.assertEqual(rep["installedVersion"], "0.7.36")


if __name__ == "__main__":
    unittest.main()
