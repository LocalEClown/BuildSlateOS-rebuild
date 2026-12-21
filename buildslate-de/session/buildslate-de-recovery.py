#!/usr/bin/env python3
"""
BuildSlateDE Startup Recovery Prompt (buildslate-de-recovery.py)

Standalone graphical prompt shown when a newly updated version of BuildSlateDE
fails to start within ~15 seconds. Works independently of launcher.py so a
broken update can never strand the user.

Supports:
  - Gaming controllers (Linux /dev/input/js* and /dev/input/event* D-Pad/Stick/A/B)
  - Keyboard (Left/Right/Tab, Enter/Space, Escape)
  - Mouse click
  - Backends: GTK4 -> GTK3 -> PyQt6 -> kdialog -> zenity

Exit codes:
  0  = Start Previous Version
  1  = Exit / Keep Trying (do not start previous version)
  10 = No GUI backend could display a window (caller may auto-fallback to previous)
"""
import argparse
import glob
import os
import select
import shutil
import struct
import subprocess
import sys
import threading
import time


class _PadWatcher:
    """Lightweight Linux gamepad listener for recovery dialog navigation."""

    _JS_FMT = struct.Struct("IhBB")
    _EV_FMT = struct.Struct("llHHI")

    def __init__(self, on_action):
        self._on_action = on_action
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _emit(self, action):
        try:
            self._on_action(action)
        except Exception:
            pass

    def _run(self):
        js_fds = {}
        ev_fds = {}
        last_axis_ts = 0.0
        last_scan = 0.0

        def _scan():
            for p in sorted(glob.glob("/dev/input/js*"))[:8]:
                if p in js_fds.values():
                    continue
                try:
                    fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK)
                    js_fds[fd] = p
                except OSError:
                    pass
            if not js_fds:
                for p in sorted(glob.glob("/dev/input/event*"))[:32]:
                    if p in ev_fds.values():
                        continue
                    try:
                        fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK)
                        ev_fds[fd] = p
                    except OSError:
                        pass

        try:
            while not self._stop.is_set():
                now = time.monotonic()
                if now - last_scan >= 1.5:
                    last_scan = now
                    _scan()
                all_fds = list(js_fds.keys()) + list(ev_fds.keys())
                if not all_fds:
                    time.sleep(0.2)
                    continue
                try:
                    ready, _, _ = select.select(all_fds, [], [], 0.15)
                except (OSError, ValueError):
                    time.sleep(0.15)
                    continue
                for fd in ready:
                    if fd in js_fds:
                        while True:
                            try:
                                raw = os.read(fd, self._JS_FMT.size)
                            except BlockingIOError:
                                break
                            except OSError:
                                try:
                                    os.close(fd)
                                except OSError:
                                    pass
                                js_fds.pop(fd, None)
                                break
                            if len(raw) < self._JS_FMT.size:
                                break
                            _, val, ev_t, num = self._JS_FMT.unpack(raw)
                            if ev_t & 0x80:
                                continue  # ignore initial state
                            if ev_t == 1 and val == 1:
                                if num == 0:
                                    self._emit("confirm")
                                elif num == 1:
                                    self._emit("cancel")
                                elif num in (4, 13, 14):
                                    self._emit("toggle")
                                elif num in (5, 11, 12):
                                    self._emit("toggle")
                            elif ev_t == 2 and abs(val) > 18000 and (now - last_axis_ts) > 0.25:
                                if num in (0, 6):
                                    last_axis_ts = now
                                    self._emit("toggle")
                    elif fd in ev_fds:
                        while True:
                            try:
                                raw = os.read(fd, self._EV_FMT.size)
                            except BlockingIOError:
                                break
                            except OSError:
                                try:
                                    os.close(fd)
                                except OSError:
                                    pass
                                ev_fds.pop(fd, None)
                                break
                            if len(raw) < self._EV_FMT.size:
                                break
                            _, _, ev_t, code, val = self._EV_FMT.unpack(raw)
                            if ev_t == 1 and val == 1:
                                # BTN_SOUTH / BTN_A (304) -> confirm; BTN_EAST / BTN_B (305) -> cancel
                                if code == 304:
                                    self._emit("confirm")
                                elif code == 305:
                                    self._emit("cancel")
                                elif code in (546, 547, 310, 311):
                                    self._emit("toggle")
                            elif ev_t == 3 and code == 16 and val != 0 and (now - last_axis_ts) > 0.25:
                                last_axis_ts = now
                                self._emit("toggle")
        finally:
            for fd in list(js_fds.keys()) + list(ev_fds.keys()):
                try:
                    os.close(fd)
                except OSError:
                    pass


def _run_gtk4(title, body, prev_label, exit_label):
    try:
        import gi
        gi.require_version("Gtk", "4.0")
        from gi.repository import Gdk, Gio, GLib, Gtk  # type: ignore
    except Exception:
        return None
    if not Gtk.init_check():
        return None

    choice = [1]
    focused_idx = [0]
    btns = []

    app = Gtk.Application(
        application_id="org.buildslatede.recovery",
        flags=Gio.ApplicationFlags.NON_UNIQUE,
    )

    css = b"""
    window.bs-rec-win { background-color: #0c0e14; color: #f2f4f8; }
    box.bs-rec-card {
      background-color: #141926;
      border: 1px solid rgba(255,255,255,0.14);
      border-radius: 18px;
      padding: 36px 40px;
    }
    label.bs-rec-title { font-size: 28px; font-weight: 800; color: #f8fafc; }
    label.bs-rec-body { font-size: 16px; color: #cbd5e1; }
    label.bs-rec-hint { font-size: 13px; color: #94a3b8; }
    button.bs-rec-btn {
      font-size: 16px; font-weight: 700; padding: 14px 24px;
      border-radius: 12px; background: #1e2638; color: #f2f4f8;
      border: 2px solid rgba(255,255,255,0.14);
    }
    button.bs-rec-btn.primary { background: #164e63; border-color: #6ee7ff; color: #ffffff; }
    button.bs-rec-btn.focused { border: 3px solid #6ee7ff; background: #0e7490; color: #ffffff; }
    """

    def on_activate(gtk_app):
        provider = Gtk.CssProvider()
        provider.load_from_data(css)
        disp = Gdk.Display.get_default()
        if disp is not None:
            Gtk.StyleContext.add_provider_for_display(disp, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

        win = Gtk.ApplicationWindow(application=gtk_app, title="BuildSlateDE Recovery")
        win.add_css_class("bs-rec-win")
        win.set_default_size(720, 360)

        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        outer.set_halign(Gtk.Align.CENTER)
        outer.set_valign(Gtk.Align.CENTER)

        card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=18)
        card.add_css_class("bs-rec-card")
        card.set_size_request(640, -1)

        lbl_t = Gtk.Label(label=title)
        lbl_t.add_css_class("bs-rec-title")
        lbl_t.set_wrap(True)
        lbl_t.set_xalign(0)
        card.append(lbl_t)

        lbl_b = Gtk.Label(label=body)
        lbl_b.add_css_class("bs-rec-body")
        lbl_b.set_wrap(True)
        lbl_b.set_xalign(0)
        card.append(lbl_b)

        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=14)
        b_prev = Gtk.Button(label=prev_label)
        b_prev.add_css_class("bs-rec-btn")
        b_prev.add_css_class("primary")
        b_exit = Gtk.Button(label=exit_label)
        b_exit.add_css_class("bs-rec-btn")
        btns.extend([b_prev, b_exit])

        def _sync_focus():
            for i, b in enumerate(btns):
                if i == focused_idx[0]:
                    b.add_css_class("focused")
                    b.grab_focus()
                else:
                    b.remove_css_class("focused")

        def _pick(val):
            choice[0] = val
            gtk_app.quit()

        b_prev.connect("clicked", lambda *_: _pick(0))
        b_exit.connect("clicked", lambda *_: _pick(1))
        row.append(b_prev)
        row.append(b_exit)
        card.append(row)

        hint = Gtk.Label(label="Controller: D-Pad / Stick to switch · A to confirm · B to exit   |   Keyboard: Arrows + Enter")
        hint.add_css_class("bs-rec-hint")
        hint.set_xalign(0)
        card.append(hint)

        key_ctrl = Gtk.EventControllerKey()
        def _on_key(_c, keyval, _keycode, _state):
            if keyval in (Gdk.KEY_Left, Gdk.KEY_Right, Gdk.KEY_Tab):
                focused_idx[0] = 1 - focused_idx[0]
                _sync_focus()
                return True
            if keyval in (Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_space):
                _pick(0 if focused_idx[0] == 0 else 1)
                return True
            if keyval == Gdk.KEY_Escape:
                _pick(1)
                return True
            return False
        key_ctrl.connect("key-pressed", _on_key)
        win.add_controller(key_ctrl)

        outer.append(card)
        win.set_child(outer)
        _sync_focus()
        win.present()

        def _on_pad(action):
            def _handle():
                if action == "toggle":
                    focused_idx[0] = 1 - focused_idx[0]
                    _sync_focus()
                elif action == "confirm":
                    _pick(0 if focused_idx[0] == 0 else 1)
                elif action == "cancel":
                    _pick(1)
                return False
            GLib.idle_add(_handle)

        watcher = _PadWatcher(_on_pad)
        watcher.start()
        win.connect("destroy", lambda *_: watcher.stop())

    app.connect("activate", on_activate)
    app.run([])
    return choice[0]


def _run_gtk3(title, body, prev_label, exit_label):
    try:
        import gi
        gi.require_version("Gtk", "3.0")
        from gi.repository import Gdk, GLib, Gtk  # type: ignore
    except Exception:
        return None
    ok, _ = Gtk.init_check(sys.argv)
    if not ok:
        return None

    choice = [1]
    focused_idx = [0]

    css = b"""
    window { background-color: #0c0e14; color: #f2f4f8; }
    button { font-size: 16px; font-weight: bold; padding: 12px 22px; border-radius: 10px; }
    button.focused { border: 3px solid #6ee7ff; background-color: #0e7490; color: #ffffff; }
    """
    provider = Gtk.CssProvider()
    provider.load_from_data(css)
    screen = Gdk.Screen.get_default()
    if screen is not None:
        Gtk.StyleContext.add_provider_for_screen(screen, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    win = Gtk.Window(title="BuildSlateDE Recovery")
    win.set_default_size(680, 320)
    win.set_position(Gtk.WindowPosition.CENTER)

    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=16)
    box.set_border_width(32)
    lbl_t = Gtk.Label()
    lbl_t.set_markup(f"<span size='xx-large' weight='bold' foreground='#f8fafc'>{GLib.markup_escape_text(title)}</span>")
    lbl_t.set_line_wrap(True)
    lbl_t.set_xalign(0)
    box.pack_start(lbl_t, False, False, 0)

    lbl_b = Gtk.Label(label=body)
    lbl_b.set_line_wrap(True)
    lbl_b.set_xalign(0)
    box.pack_start(lbl_b, False, False, 0)

    row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=14)
    b_prev = Gtk.Button(label=prev_label)
    b_exit = Gtk.Button(label=exit_label)
    btns = [b_prev, b_exit]

    def _sync_focus():
        for i, b in enumerate(btns):
            ctx = b.get_style_context()
            if i == focused_idx[0]:
                ctx.add_class("focused")
                b.grab_focus()
            else:
                ctx.remove_class("focused")

    def _pick(val):
        choice[0] = val
        Gtk.main_quit()

    b_prev.connect("clicked", lambda *_: _pick(0))
    b_exit.connect("clicked", lambda *_: _pick(1))
    row.pack_start(b_prev, False, False, 0)
    row.pack_start(b_exit, False, False, 0)
    box.pack_start(row, False, False, 8)

    hint = Gtk.Label(label="Controller: D-Pad/Stick to switch · A to confirm · B to exit")
    hint.set_xalign(0)
    box.pack_start(hint, False, False, 0)

    win.add(box)
    win.connect("destroy", lambda *_: Gtk.main_quit())

    def _on_key(_w, ev):
        kv = ev.keyval
        if kv in (Gdk.KEY_Left, Gdk.KEY_Right, Gdk.KEY_Tab):
            focused_idx[0] = 1 - focused_idx[0]
            _sync_focus()
            return True
        if kv in (Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_space):
            _pick(0 if focused_idx[0] == 0 else 1)
            return True
        if kv == Gdk.KEY_Escape:
            _pick(1)
            return True
        return False
    win.connect("key-press-event", _on_key)

    def _on_pad(action):
        def _handle():
            if action == "toggle":
                focused_idx[0] = 1 - focused_idx[0]
                _sync_focus()
            elif action == "confirm":
                _pick(0 if focused_idx[0] == 0 else 1)
            elif action == "cancel":
                _pick(1)
            return False
        GLib.idle_add(_handle)

    watcher = _PadWatcher(_on_pad)
    watcher.start()
    win.show_all()
    _sync_focus()
    Gtk.main()
    watcher.stop()
    return choice[0]


def _run_qt6(title, body, prev_label, exit_label):
    try:
        from PyQt6.QtCore import Qt, QTimer  # type: ignore
        from PyQt6.QtWidgets import QApplication, QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget  # type: ignore
    except Exception:
        return None

    app = QApplication(sys.argv)
    choice = [1]
    focused_idx = [0]
    pending_actions = []
    lock = threading.Lock()

    win = QWidget()
    win.setWindowTitle("BuildSlateDE Recovery")
    win.setMinimumWidth(640)
    win.setStyleSheet(
        "QWidget { background: #0c0e14; color: #f2f4f8; font-family: sans-serif; }"
        "QPushButton { background: #1e2638; color: #f2f4f8; border: 2px solid #334155; "
        "border-radius: 10px; padding: 12px 22px; font-size: 16px; font-weight: bold; }"
        "QPushButton[focused='true'] { background: #0e7490; border: 3px solid #6ee7ff; color: #ffffff; }"
    )

    lay = QVBoxLayout(win)
    lay.setContentsMargins(32, 28, 32, 28)
    lay.setSpacing(16)

    lt = QLabel(title)
    lt.setStyleSheet("font-size: 24px; font-weight: bold; color: #f8fafc;")
    lt.setWordWrap(True)
    lay.addWidget(lt)

    lb = QLabel(body)
    lb.setStyleSheet("font-size: 15px; color: #cbd5e1;")
    lb.setWordWrap(True)
    lay.addWidget(lb)

    row = QHBoxLayout()
    b_prev = QPushButton(prev_label)
    b_exit = QPushButton(exit_label)
    btns = [b_prev, b_exit]

    def _sync_focus():
        for i, b in enumerate(btns):
            b.setProperty("focused", i == focused_idx[0])
            b.style().unpolish(b)
            b.style().polish(b)
            if i == focused_idx[0]:
                b.setFocus()

    def _pick(val):
        choice[0] = val
        app.quit()

    b_prev.clicked.connect(lambda: _pick(0))
    b_exit.clicked.connect(lambda: _pick(1))
    row.addWidget(b_prev)
    row.addWidget(b_exit)
    lay.addLayout(row)

    lh = QLabel("Controller: D-Pad / Stick to switch · A to confirm · B to exit")
    lh.setStyleSheet("font-size: 13px; color: #94a3b8;")
    lay.addWidget(lh)

    def _on_key(ev):
        k = ev.key()
        if k in (Qt.Key.Key_Left, Qt.Key.Key_Right, Qt.Key.Key_Tab):
            focused_idx[0] = 1 - focused_idx[0]
            _sync_focus()
        elif k in (Qt.Key.Key_Return, Qt.Key.Key_Enter, Qt.Key.Key_Space):
            _pick(0 if focused_idx[0] == 0 else 1)
        elif k == Qt.Key.Key_Escape:
            _pick(1)
    win.keyPressEvent = _on_key

    def _on_pad(action):
        with lock:
            pending_actions.append(action)

    watcher = _PadWatcher(_on_pad)
    watcher.start()

    timer = QTimer()
    timer.setInterval(50)
    def _drain():
        with lock:
            acts = list(pending_actions)
            pending_actions.clear()
        for act in acts:
            if act == "toggle":
                focused_idx[0] = 1 - focused_idx[0]
                _sync_focus()
            elif act == "confirm":
                _pick(0 if focused_idx[0] == 0 else 1)
            elif act == "cancel":
                _pick(1)
    timer.timeout.connect(_drain)
    timer.start()

    _sync_focus()
    win.show()
    app.exec()
    watcher.stop()
    return choice[0]


def _run_dialog_fallback(title, body, prev_label, exit_label):
    if shutil.which("kdialog"):
        r = subprocess.run([
            "kdialog", "--title", title,
            "--yesno", body,
            "--yes-label", prev_label,
            "--no-label", exit_label,
        ])
        return 0 if r.returncode == 0 else 1
    if shutil.which("zenity"):
        r = subprocess.run([
            "zenity", "--question",
            "--title", title,
            "--text", body,
            "--ok-label", prev_label,
            "--cancel-label", exit_label,
            "--width=560",
        ])
        return 0 if r.returncode == 0 else 1
    return None


def main():
    ap = argparse.ArgumentParser(description="BuildSlateDE Startup Recovery Prompt")
    ap.add_argument("--current-version", default="unknown")
    ap.add_argument("--previous-version", default="previous")
    ap.add_argument("--reason", default="The updated version did not become ready within 15 seconds.")
    ap.add_argument("--mode", default="session", choices=("session", "app"))
    args = ap.parse_args()

    cur_v = args.current_version if str(args.current_version).startswith("v") else ("v" + str(args.current_version))
    prev_v = args.previous_version if str(args.previous_version).startswith("v") else ("v" + str(args.previous_version))

    title = "BuildSlateDE failed to start after update"
    body = (
        f"BuildSlateDE {cur_v} did not start cleanly ({args.reason}).\n\n"
        f"Your previous version ({prev_v}) is still safely stored and ready to launch. "
        "Your settings in ~/.config were not touched."
    )
    prev_label = f"Start Previous Version ({prev_v})"
    exit_label = "Exit to Login Screen" if args.mode == "session" else "Close"

    for runner in (_run_gtk4, _run_gtk3, _run_qt6, _run_dialog_fallback):
        res = runner(title, body, prev_label, exit_label)
        if res is not None:
            return int(res)

    print("[buildslate-de-recovery] No graphical dialog backend available; requesting automatic fallback.", file=sys.stderr)
    return 10


if __name__ == "__main__":
    sys.exit(main())
