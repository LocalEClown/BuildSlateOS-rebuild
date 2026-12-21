#!/usr/bin/env python3
"""
BuildSlateDE Native System-Wide Overlay Host (buildslate-de-overlay.py)

Renders two true system-wide always-on-top overlays ABOVE every fullscreen app & game
even while the main BuildSlateDE launcher window is minimized:

  1. Click-Through Performance HUD (CPU / GPU / Temp / RAM / FPS)
     - Wayland: uses Gtk4LayerShell / GtkLayerShell (LAYER_OVERLAY, KEYBOARD_MODE_NONE,
       empty Cairo input region = 100% click-through above fullscreen games).
     - KWin Wayland / X11 fallback: frameless RGBA transparent always-on-top window
       with click-through input shape, no focus stealing, and KWin 6 keepAbove pinning.
  2. Transparent Wayland Layer-Shell Quick Guide Drawer (when layer-shell + WebKit is present)
     - Loads http://127.0.0.1:<port>/?overlay=guide directly in LAYER_OVERLAY with
       rgba(0,0,0,0) transparent backdrop so the Quick Guide drawer floats cleanly
       over live fullscreen games without minimizing or disturbing them.

Polls the local BuildSlateDE backend in a lightweight daemon thread and wakes immediately
on SIGUSR1 (refresh HUD/Guide state) or SIGUSR2 (toggle/hide Guide layer).
"""
import argparse
import ctypes
import json
import os
import signal
import sys
import threading
import time
import urllib.error
import urllib.request


# Preload libgtk4-layer-shell BEFORE importing GTK4/Wayland so layer-shell hooks libwayland-client
def _preload_gtk4_layer_shell() -> bool:
    for soname in ("libgtk4-layer-shell.so.0", "libgtk4-layer-shell.so"):
        try:
            ctypes.CDLL(soname, mode=ctypes.RTLD_GLOBAL)
            return True
        except OSError:
            continue
    return False


_GTK4_LS_PRELOADED = False
if os.environ.get("WAYLAND_DISPLAY"):
    _GTK4_LS_PRELOADED = _preload_gtk4_layer_shell()


def _probe_caps():
    is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))
    caps = {
        "isWayland": is_wayland,
        "hasGtk4": False,
        "hasGtk4LayerShell": False,
        "hasGtk4WebKit": False,
        "hasGtk3": False,
        "hasGtk3LayerShell": False,
        "hasGtk3WebKit": False,
        "hasQt6": False,
    }
    try:
        import gi
        try:
            gi.require_version("Gtk", "4.0")
            from gi.repository import Gtk as _Gtk4  # type: ignore  # noqa: F401
            caps["hasGtk4"] = True
            if _GTK4_LS_PRELOADED:
                try:
                    gi.require_version("Gtk4LayerShell", "1.0")
                    from gi.repository import Gtk4LayerShell as _LS4  # type: ignore  # noqa: F401
                    caps["hasGtk4LayerShell"] = True
                except Exception:
                    pass
            try:
                gi.require_version("WebKit", "6.0")
                from gi.repository import WebKit as _WK6  # type: ignore  # noqa: F401
                caps["hasGtk4WebKit"] = True
            except Exception:
                pass
        except Exception:
            pass
    except Exception:
        pass

    if not caps["hasGtk4"]:
        try:
            import gi
            gi.require_version("Gtk", "3.0")
            from gi.repository import Gtk as _Gtk3  # type: ignore  # noqa: F401
            caps["hasGtk3"] = True
            try:
                gi.require_version("GtkLayerShell", "0.1")
                from gi.repository import GtkLayerShell as _LS3  # type: ignore  # noqa: F401
                caps["hasGtk3LayerShell"] = True
            except Exception:
                pass
            for ver in ("4.1", "4.0"):
                try:
                    gi.require_version("WebKit2", ver)
                    from gi.repository import WebKit2 as _WK2  # type: ignore  # noqa: F401
                    caps["hasGtk3WebKit"] = True
                    break
                except Exception:
                    continue
        except Exception:
            pass

    try:
        from PyQt6.QtWidgets import QApplication as _QApp  # type: ignore  # noqa: F401
        caps["hasQt6"] = True
    except Exception:
        pass

    return caps


def _select_backend(caps):
    if caps["isWayland"]:
        if caps["hasGtk4"] and caps["hasGtk4LayerShell"]:
            return "gtk4-layer-shell"
        if caps["hasGtk3"] and caps["hasGtk3LayerShell"]:
            return "gtk3-layer-shell"
        if caps["hasQt6"]:
            return "qt6-overlay"
        if caps["hasGtk4"]:
            return "gtk4-window"
        if caps["hasGtk3"]:
            return "gtk3-x11"
        return "none"
    if caps["hasGtk3"]:
        return "gtk3-x11"
    if caps["hasQt6"]:
        return "qt6-overlay"
    if caps["hasGtk4"]:
        return "gtk4-window"
    return "none"


def format_perf_chips(data):
    """Build concise, readable HUD chips from /api/system/performance telemetry."""
    if not isinstance(data, dict):
        return []
    lvl = str(data.get("hudLevel") or "compact").lower()
    fps_raw = data.get("fps")
    fps = int(round(float(fps_raw))) if isinstance(fps_raw, (int, float)) and fps_raw > 0 else None
    ft_raw = data.get("frametimeMs")
    if isinstance(ft_raw, (int, float)) and ft_raw > 0:
        ft_txt = "%.1fms" % float(ft_raw)
    elif fps:
        ft_txt = "%.1fms" % (1000.0 / float(fps))
    else:
        ft_txt = None
    cpu = "%d%%" % int(round(float(data.get("cpuPct") or data.get("cpuPercent") or 0)))
    gpu = "%d%%" % int(round(float(data.get("gpuPct") or data.get("gpuPercent") or 0)))
    temp_raw = float(data.get("gpuTempC") or data.get("cpuTempC") or 0)
    temp = ("%d°C" % int(round(temp_raw))) if temp_raw > 0 else None
    ram_used = float(data.get("ramUsedGb") or 0)
    ram_total = float(data.get("ramTotalGb") or 0)
    ram = ("%.1f/%.0fG" % (ram_used, ram_total)) if ram_total > 0 else ("%.1fG" % ram_used)

    chips = []
    if lvl in ("fps", "minimal"):
        if fps is not None:
            chips.append(("FPS", str(fps), True))
        else:
            chips.append(("GPU", gpu, True))
            chips.append(("CPU", cpu, False))
        return chips
    if fps is not None:
        chips.append(("FPS", str(fps), True))
    if lvl == "detailed" and ft_txt:
        chips.append(("FT", ft_txt, False))
    chips.append(("GPU", gpu, fps is None))
    chips.append(("CPU", cpu, False))
    if temp:
        chips.append(("TEMP", temp, False))
    if lvl == "detailed":
        chips.append(("RAM", ram, False))
    return chips


def _load_session_token() -> str:
    tok = (os.environ.pop("BUILDSLATE_DE_API_TOKEN", "") or "").strip()
    if tok:
        return tok
    cands = []
    rt = os.environ.get("XDG_RUNTIME_DIR")
    if rt:
        cands.append(os.path.join(rt, "buildslate-de", "session.token"))
    st = os.environ.get("XDG_STATE_HOME") or os.path.join(os.path.expanduser("~"), ".local", "state")
    cands.append(os.path.join(st, "buildslate-de", "session.token"))
    for fp in cands:
        try:
            if os.path.isfile(fp):
                with open(fp, "r", encoding="utf-8") as f:
                    d = json.loads(f.read())
                if isinstance(d, dict) and d.get("token"):
                    return str(d["token"]).strip()
        except Exception:
            pass
    return ""


def _build_token_bootstrap_js(token: str) -> str:
    if not token:
        return ""
    return (
        "(function(){try{Object.defineProperty(window,'__BUILDSLATE_TOKEN__',"
        "{value:" + json.dumps(token) + ",configurable:true,writable:true});"
        "}catch(e){window.__BUILDSLATE_TOKEN__=" + json.dumps(token) + ";}})();"
    )


def _guide_launch_url(base_url: str, api_token: str) -> str:
    clean_base = base_url.rstrip("/")
    if api_token:
        try:
            req = urllib.request.Request(
                clean_base + "/api/auth/mint-nonce",
                data=b"{}",
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "X-BuildSlate-Token": api_token,
                },
            )
            with urllib.request.urlopen(req, timeout=1.5) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
            if isinstance(data, dict) and data.get("nonce"):
                return f"{clean_base}/auth/launch?nonce={data['nonce']}&next=guide"
        except Exception:
            pass
    return clean_base + "/?overlay=guide"


class _BackendPoller:
    """Background daemon polling BuildSlateDE's local HTTP API without blocking GUI threads."""

    def __init__(self, base_url: str, guide_layer_capable: bool, api_token: str = ""):
        self.base_url = base_url.rstrip("/")
        self.guide_layer_capable = guide_layer_capable
        self.api_token = (api_token or "").strip()
        self.lock = threading.Lock()
        self.stop_ev = threading.Event()
        self.wake_ev = threading.Event()
        self.perf = {
            "hudEnabled": False,
            "hudPosition": "top-right",
            "hudLevel": "compact",
            "cpuPct": 0,
            "gpuPct": 0,
            "gpuTempC": 0,
            "ramUsedGb": 0,
            "ramTotalGb": 0,
            "fps": None,
        }
        self.guide_open = False
        self.guide_seq = 0
        self.osd_text = ""
        self.osd_until = 0.0
        self._last_perf_fetch = 0.0
        self._fail_count = 0
        self._auth_warned = False

    def wake(self):
        self.wake_ev.set()

    def stop(self):
        self.stop_ev.set()
        self.wake_ev.set()

    def _get_json(self, path: str, timeout: float = 0.9):
        hdrs = {"Accept": "application/json"}
        if self.api_token:
            hdrs["X-BuildSlate-Token"] = self.api_token
        req = urllib.request.Request(self.base_url + path, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code == 401 and not self._auth_warned:
                self._auth_warned = True
                print("[buildslate-de-overlay] Missing session token (HTTP 401)", file=sys.stderr)
            raise

    def start(self):
        t = threading.Thread(target=self._run, daemon=True)
        t.start()
        return t

    def _run(self):
        while not self.stop_ev.is_set():
            now = time.monotonic()
            need_perf = (now - self._last_perf_fetch) >= 0.95 or self.wake_ev.is_set()
            self.wake_ev.clear()
            ok_any = False
            try:
                ls = self._get_json("/api/launch-status", timeout=0.8)
                if isinstance(ls, dict):
                    ok_any = True
                    with self.lock:
                        self.guide_open = bool(ls.get("guideOpen"))
                        self.guide_seq = int(ls.get("guideToggleSeq") or 0)
                        osd = ls.get("osdBanner")
                        if isinstance(osd, dict) and osd.get("text"):
                            exp = float(osd.get("expiresInMs") or 0) / 1000.0
                            if exp > 0:
                                self.osd_text = str(osd.get("text"))
                                self.osd_until = time.monotonic() + min(4.0, exp)
            except Exception:
                pass

            if need_perf:
                self._last_perf_fetch = time.monotonic()
                try:
                    p = self._get_json("/api/system/performance", timeout=0.9)
                    if isinstance(p, dict) and p.get("ok"):
                        ok_any = True
                        with self.lock:
                            self.perf = p
                except Exception:
                    pass

            if ok_any:
                self._fail_count = 0
            else:
                self._fail_count += 1
                if self._fail_count >= 25:
                    # Parent backend is gone — exit cleanly
                    os._exit(0)

            interval = 0.22 if self.guide_layer_capable else 0.55
            self.wake_ev.wait(timeout=interval)

    def snapshot(self):
        with self.lock:
            now = time.monotonic()
            osd = self.osd_text if now < self.osd_until else ""
            return dict(self.perf), bool(self.guide_open), int(self.guide_seq), osd


def _apply_gtk4_layer_anchors(Gtk4LayerShell, win, pos: str):
    edge = Gtk4LayerShell.Edge
    top = pos.startswith("top-")
    bottom = pos.startswith("bottom-")
    left = pos.endswith("-left")
    right = pos.endswith("-right")
    Gtk4LayerShell.set_anchor(win, edge.TOP, top)
    Gtk4LayerShell.set_anchor(win, edge.BOTTOM, bottom)
    Gtk4LayerShell.set_anchor(win, edge.LEFT, left)
    Gtk4LayerShell.set_anchor(win, edge.RIGHT, right)
    Gtk4LayerShell.set_margin(win, edge.TOP, 14 if top else 0)
    Gtk4LayerShell.set_margin(win, edge.BOTTOM, 14 if bottom else 0)
    Gtk4LayerShell.set_margin(win, edge.LEFT, 14 if left else 0)
    Gtk4LayerShell.set_margin(win, edge.RIGHT, 14 if right else 0)


def run_gtk4(base_url: str, use_layer_shell: bool, enable_guide_layer: bool, api_token: str = "") -> int:
    import cairo
    import gi
    gi.require_version("Gtk", "4.0")
    from gi.repository import Gdk, Gio, GLib, Gtk  # type: ignore

    Gtk4LayerShell = None
    if use_layer_shell:
        try:
            gi.require_version("Gtk4LayerShell", "1.0")
            from gi.repository import Gtk4LayerShell as _LS4  # type: ignore
            if _LS4.is_supported():
                Gtk4LayerShell = _LS4
        except Exception:
            Gtk4LayerShell = None

    WebKit = None
    if enable_guide_layer and Gtk4LayerShell is not None:
        try:
            gi.require_version("WebKit", "6.0")
            from gi.repository import WebKit as _WK6  # type: ignore
            WebKit = _WK6
        except Exception:
            WebKit = None

    poller = _BackendPoller(base_url, guide_layer_capable=(WebKit is not None), api_token=api_token)
    poller.start()

    app = Gtk.Application(
        application_id="org.buildslatede.overlay",
        flags=Gio.ApplicationFlags.NON_UNIQUE,
    )

    css = b"""
    window.bs-hud-win {
      background-color: transparent;
      box-shadow: none;
    }
    box.bs-hud-bar {
      background-color: rgba(11, 15, 24, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 10px;
      padding: 6px 10px;
    }
    box.bs-hud-chip {
      padding: 1px 6px;
    }
    label.bs-hud-lbl {
      color: rgba(196, 208, 232, 0.72);
      font-family: "JetBrains Mono", monospace;
      font-size: 11px;
      font-weight: 700;
    }
    label.bs-hud-val {
      color: #f3f6fc;
      font-family: "JetBrains Mono", monospace;
      font-size: 12px;
      font-weight: 800;
    }
    label.bs-hud-val.accent {
      color: #5eead4;
    }
    label.bs-osd-lbl {
      color: #eef4ff;
      font-family: sans-serif;
      font-size: 13px;
      font-weight: 700;
      padding: 2px 8px;
    }
    """

    def on_activate(gtk_app):
        provider = Gtk.CssProvider()
        provider.load_from_data(css)
        disp = Gdk.Display.get_default()
        if disp is not None:
            Gtk.StyleContext.add_provider_for_display(disp, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

        hud_win = Gtk.ApplicationWindow(application=gtk_app, title="BuildSlateDE Performance HUD")
        hud_win.add_css_class("bs-hud-win")
        hud_win.set_decorated(False)
        hud_win.set_resizable(False)
        hud_win.set_can_focus(False)
        hud_win.set_focusable(False)

        if Gtk4LayerShell is not None:
            Gtk4LayerShell.init_for_window(hud_win)
            Gtk4LayerShell.set_layer(hud_win, Gtk4LayerShell.Layer.OVERLAY)
            Gtk4LayerShell.set_namespace(hud_win, "buildslate-de-hud")
            Gtk4LayerShell.set_keyboard_mode(hud_win, Gtk4LayerShell.KeyboardMode.NONE)
            _apply_gtk4_layer_anchors(Gtk4LayerShell, hud_win, "top-right")

        bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        bar.add_css_class("bs-hud-bar")
        hud_win.set_child(bar)

        def _make_clickthrough(w):
            try:
                surf = w.get_surface()
                if surf is not None:
                    surf.set_input_region(cairo.Region())
            except Exception:
                pass

        hud_win.connect("realize", _make_clickthrough)
        hud_win.connect("map", _make_clickthrough)

        guide_win = None
        guide_wv = None
        if WebKit is not None and Gtk4LayerShell is not None:
            guide_win = Gtk.ApplicationWindow(application=gtk_app, title="BuildSlateDE Quick Guide Overlay")
            guide_win.add_css_class("bs-hud-win")
            guide_win.set_decorated(False)
            Gtk4LayerShell.init_for_window(guide_win)
            Gtk4LayerShell.set_layer(guide_win, Gtk4LayerShell.Layer.OVERLAY)
            Gtk4LayerShell.set_namespace(guide_win, "buildslate-de-guide")
            Gtk4LayerShell.set_keyboard_mode(guide_win, Gtk4LayerShell.KeyboardMode.NONE)
            for ed in (
                Gtk4LayerShell.Edge.TOP,
                Gtk4LayerShell.Edge.BOTTOM,
                Gtk4LayerShell.Edge.LEFT,
                Gtk4LayerShell.Edge.RIGHT,
            ):
                Gtk4LayerShell.set_anchor(guide_win, ed, True)
            g_settings = WebKit.Settings()
            g_settings.set_enable_javascript(True)
            g_settings.set_media_playback_requires_user_gesture(False)
            g_ucm = WebKit.UserContentManager()
            boot_js = _build_token_bootstrap_js(api_token)
            if boot_js:
                try:
                    g_ucm.add_script(WebKit.UserScript.new(
                        boot_js,
                        WebKit.UserContentInjectedFrames.TOP_FRAME,
                        WebKit.UserScriptInjectionTime.START,
                        ["http://127.0.0.1/*", "http://localhost/*"],
                        None,
                    ))
                except Exception:
                    pass
            guide_wv = WebKit.WebView(settings=g_settings, user_content_manager=g_ucm)
            rgba_tr = Gdk.RGBA()
            rgba_tr.parse("rgba(0,0,0,0)")
            try:
                guide_wv.set_background_color(rgba_tr)
            except Exception:
                pass
            guide_wv.load_uri(_guide_launch_url(base_url, api_token))
            guide_win.set_child(guide_wv)
            guide_win.set_visible(False)

        state = {"pos": "top-right", "hud_vis": False, "guide_vis": False, "last_sig": ""}

        def _refresh():
            perf, g_open, _g_seq, osd_txt = poller.snapshot()
            hud_on = bool(perf.get("hudEnabled")) or bool(osd_txt)
            pos = str(perf.get("hudPosition") or "top-right")
            if Gtk4LayerShell is not None and pos != state["pos"]:
                state["pos"] = pos
                _apply_gtk4_layer_anchors(Gtk4LayerShell, hud_win, pos)

            if hud_on:
                chips = format_perf_chips(perf) if perf.get("hudEnabled") else []
                sig = json.dumps({"c": chips, "o": osd_txt})
                if sig != state["last_sig"]:
                    state["last_sig"] = sig
                    child = bar.get_first_child()
                    while child is not None:
                        nxt = child.get_next_sibling()
                        bar.remove(child)
                        child = nxt
                    if osd_txt:
                        ol = Gtk.Label(label=osd_txt)
                        ol.add_css_class("bs-osd-lbl")
                        bar.append(ol)
                    for lbl, val, is_acc in chips:
                        cbox = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
                        cbox.add_css_class("bs-hud-chip")
                        l1 = Gtk.Label(label=lbl)
                        l1.add_css_class("bs-hud-lbl")
                        l2 = Gtk.Label(label=val)
                        l2.add_css_class("bs-hud-val")
                        if is_acc:
                            l2.add_css_class("accent")
                        cbox.append(l1)
                        cbox.append(l2)
                        bar.append(cbox)
                if not state["hud_vis"]:
                    state["hud_vis"] = True
                    hud_win.set_visible(True)
                    _make_clickthrough(hud_win)
            elif state["hud_vis"]:
                state["hud_vis"] = False
                hud_win.set_visible(False)

            if guide_win is not None and Gtk4LayerShell is not None:
                if g_open and not state["guide_vis"]:
                    state["guide_vis"] = True
                    Gtk4LayerShell.set_keyboard_mode(guide_win, Gtk4LayerShell.KeyboardMode.EXCLUSIVE)
                    guide_win.set_visible(True)
                    guide_win.present()
                elif not g_open and state["guide_vis"]:
                    state["guide_vis"] = False
                    Gtk4LayerShell.set_keyboard_mode(guide_win, Gtk4LayerShell.KeyboardMode.NONE)
                    guide_win.set_visible(False)

            return True

        GLib.timeout_add(240, _refresh)
        if hasattr(signal, "SIGUSR1"):
            signal.signal(signal.SIGUSR1, lambda *_: (poller.wake(), GLib.idle_add(_refresh)))
        if hasattr(signal, "SIGUSR2"):
            signal.signal(signal.SIGUSR2, lambda *_: (poller.wake(), GLib.idle_add(_refresh)))

    app.connect("activate", on_activate)
    signal.signal(signal.SIGINT, lambda *_: (poller.stop(), app.quit()))
    signal.signal(signal.SIGTERM, lambda *_: (poller.stop(), app.quit()))
    return int(app.run([]))


def run_gtk3(base_url: str, use_layer_shell: bool, enable_guide_layer: bool, api_token: str = "") -> int:
    import cairo
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gdk, GLib, Gtk  # type: ignore

    GtkLayerShell = None
    if use_layer_shell:
        try:
            gi.require_version("GtkLayerShell", "0.1")
            from gi.repository import GtkLayerShell as _LS3  # type: ignore
            if _LS3.is_supported():
                GtkLayerShell = _LS3
        except Exception:
            GtkLayerShell = None

    WebKit2 = None
    if enable_guide_layer and GtkLayerShell is not None:
        for ver in ("4.1", "4.0"):
            try:
                gi.require_version("WebKit2", ver)
                from gi.repository import WebKit2 as _WK2  # type: ignore
                WebKit2 = _WK2
                break
            except Exception:
                continue

    poller = _BackendPoller(base_url, guide_layer_capable=(WebKit2 is not None), api_token=api_token)
    poller.start()

    css = b"""
    window.bs-hud-win { background-color: rgba(0, 0, 0, 0); }
    box.bs-hud-bar {
      background-color: rgba(11, 15, 24, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 10px;
      padding: 6px 10px;
    }
    label.bs-hud-lbl { color: rgba(196, 208, 232, 0.72); font-family: monospace; font-size: 11px; font-weight: bold; }
    label.bs-hud-val { color: #f3f6fc; font-family: monospace; font-size: 12px; font-weight: bold; }
    label.bs-hud-val.accent { color: #5eead4; }
    label.bs-osd-lbl { color: #eef4ff; font-family: sans-serif; font-size: 13px; font-weight: bold; padding: 2px 8px; }
    """
    provider = Gtk.CssProvider()
    provider.load_from_data(css)
    screen = Gdk.Screen.get_default()
    if screen is not None:
        Gtk.StyleContext.add_provider_for_screen(screen, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    hud_win = Gtk.Window(title="BuildSlateDE Performance HUD")
    hud_win.get_style_context().add_class("bs-hud-win")
    hud_win.set_decorated(False)
    hud_win.set_app_paintable(True)
    hud_win.set_accept_focus(False)
    hud_win.set_skip_taskbar_hint(True)
    hud_win.set_skip_pager_hint(True)
    hud_win.set_keep_above(True)
    hud_win.stick()
    if screen is not None:
        vis = screen.get_rgba_visual()
        if vis is not None:
            hud_win.set_visual(vis)

    def _apply_gtk3_pos(pos: str):
        if GtkLayerShell is not None:
            edge = GtkLayerShell.Edge
            top = pos.startswith("top-")
            bottom = pos.startswith("bottom-")
            left = pos.endswith("-left")
            right = pos.endswith("-right")
            GtkLayerShell.set_anchor(hud_win, edge.TOP, top)
            GtkLayerShell.set_anchor(hud_win, edge.BOTTOM, bottom)
            GtkLayerShell.set_anchor(hud_win, edge.LEFT, left)
            GtkLayerShell.set_anchor(hud_win, edge.RIGHT, right)
            GtkLayerShell.set_margin(hud_win, edge.TOP, 14 if top else 0)
            GtkLayerShell.set_margin(hud_win, edge.BOTTOM, 14 if bottom else 0)
            GtkLayerShell.set_margin(hud_win, edge.LEFT, 14 if left else 0)
            GtkLayerShell.set_margin(hud_win, edge.RIGHT, 14 if right else 0)
            return
        try:
            disp = Gdk.Display.get_default()
            mon = disp.get_primary_monitor() or disp.get_monitor(0) if disp else None
            geo = mon.get_geometry() if mon else None
            if geo:
                alloc = hud_win.get_allocation()
                w = max(180, alloc.width or 240)
                h = max(32, alloc.height or 36)
                x = geo.x + 16
                if pos.endswith("-right"):
                    x = geo.x + geo.width - w - 16
                elif pos.endswith("-center"):
                    x = geo.x + (geo.width - w) // 2
                y = geo.y + 16 if pos.startswith("top-") else (geo.y + geo.height - h - 16)
                hud_win.move(int(x), int(y))
        except Exception:
            pass

    if GtkLayerShell is not None:
        GtkLayerShell.init_for_window(hud_win)
        GtkLayerShell.set_layer(hud_win, GtkLayerShell.Layer.OVERLAY)
        GtkLayerShell.set_namespace(hud_win, "buildslate-de-hud")
        GtkLayerShell.set_keyboard_mode(hud_win, GtkLayerShell.KeyboardMode.NONE)
        _apply_gtk3_pos("top-right")
    else:
        try:
            hud_win.set_type_hint(Gdk.WindowTypeHint.NOTIFICATION)
        except Exception:
            pass

    bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
    bar.get_style_context().add_class("bs-hud-bar")
    hud_win.add(bar)

    def _make_ct(*_):
        try:
            hud_win.input_shape_combine_region(cairo.Region())
        except Exception:
            pass

    hud_win.connect("realize", _make_ct)
    hud_win.connect("size-allocate", lambda *_: (_make_ct(), _apply_gtk3_pos(state["pos"])))

    guide_win = None
    if WebKit2 is not None and GtkLayerShell is not None:
        guide_win = Gtk.Window(title="BuildSlateDE Quick Guide Overlay")
        guide_win.set_decorated(False)
        guide_win.set_app_paintable(True)
        if screen is not None and screen.get_rgba_visual() is not None:
            guide_win.set_visual(screen.get_rgba_visual())
        GtkLayerShell.init_for_window(guide_win)
        GtkLayerShell.set_layer(guide_win, GtkLayerShell.Layer.OVERLAY)
        GtkLayerShell.set_namespace(guide_win, "buildslate-de-guide")
        GtkLayerShell.set_keyboard_mode(guide_win, GtkLayerShell.KeyboardMode.NONE)
        for ed in (GtkLayerShell.Edge.TOP, GtkLayerShell.Edge.BOTTOM, GtkLayerShell.Edge.LEFT, GtkLayerShell.Edge.RIGHT):
            GtkLayerShell.set_anchor(guide_win, ed, True)
        gset = WebKit2.Settings()
        gset.set_enable_javascript(True)
        g_ucm = WebKit2.UserContentManager()
        boot_js = _build_token_bootstrap_js(api_token)
        if boot_js:
            try:
                g_ucm.add_script(WebKit2.UserScript.new(
                    boot_js,
                    WebKit2.UserContentInjectedFrames.TOP_FRAME,
                    WebKit2.UserScriptInjectionTime.START,
                    ["http://127.0.0.1/*", "http://localhost/*"],
                    None,
                ))
            except Exception:
                pass
        gwv = WebKit2.WebView.new_with_user_content_manager(g_ucm)
        gwv.set_settings(gset)
        rgba_tr = Gdk.RGBA(0, 0, 0, 0)
        gwv.set_background_color(rgba_tr)
        gwv.load_uri(_guide_launch_url(base_url, api_token))
        guide_win.add(gwv)

    state = {"pos": "top-right", "hud_vis": False, "guide_vis": False, "last_sig": ""}

    def _refresh():
        perf, g_open, _g_seq, osd_txt = poller.snapshot()
        hud_on = bool(perf.get("hudEnabled")) or bool(osd_txt)
        pos = str(perf.get("hudPosition") or "top-right")
        if pos != state["pos"]:
            state["pos"] = pos
            _apply_gtk3_pos(pos)

        if hud_on:
            chips = format_perf_chips(perf) if perf.get("hudEnabled") else []
            sig = json.dumps({"c": chips, "o": osd_txt})
            if sig != state["last_sig"]:
                state["last_sig"] = sig
                for ch in list(bar.get_children()):
                    bar.remove(ch)
                if osd_txt:
                    ol = Gtk.Label(label=osd_txt)
                    ol.get_style_context().add_class("bs-osd-lbl")
                    bar.pack_start(ol, False, False, 2)
                for lbl, val, is_acc in chips:
                    cbox = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=4)
                    l1 = Gtk.Label(label=lbl)
                    l1.get_style_context().add_class("bs-hud-lbl")
                    l2 = Gtk.Label(label=val)
                    l2.get_style_context().add_class("bs-hud-val")
                    if is_acc:
                        l2.get_style_context().add_class("accent")
                    cbox.pack_start(l1, False, False, 0)
                    cbox.pack_start(l2, False, False, 0)
                    bar.pack_start(cbox, False, False, 2)
                bar.show_all()
            if not state["hud_vis"]:
                state["hud_vis"] = True
                hud_win.show_all()
                _make_ct()
                _apply_gtk3_pos(pos)
        elif state["hud_vis"]:
            state["hud_vis"] = False
            hud_win.hide()

        if guide_win is not None and GtkLayerShell is not None:
            if g_open and not state["guide_vis"]:
                state["guide_vis"] = True
                GtkLayerShell.set_keyboard_mode(guide_win, GtkLayerShell.KeyboardMode.EXCLUSIVE)
                guide_win.show_all()
                guide_win.present()
            elif not g_open and state["guide_vis"]:
                state["guide_vis"] = False
                GtkLayerShell.set_keyboard_mode(guide_win, GtkLayerShell.KeyboardMode.NONE)
                guide_win.hide()
        return True

    GLib.timeout_add(250, _refresh)
    signal.signal(signal.SIGINT, lambda *_: (poller.stop(), Gtk.main_quit()))
    signal.signal(signal.SIGTERM, lambda *_: (poller.stop(), Gtk.main_quit()))
    if hasattr(signal, "SIGUSR1"):
        signal.signal(signal.SIGUSR1, lambda *_: (poller.wake(), GLib.idle_add(_refresh)))
    if hasattr(signal, "SIGUSR2"):
        signal.signal(signal.SIGUSR2, lambda *_: (poller.wake(), GLib.idle_add(_refresh)))
    Gtk.main()
    return 0


def run_qt6(base_url: str, api_token: str = "") -> int:
    from PyQt6.QtCore import Qt, QTimer  # type: ignore
    from PyQt6.QtWidgets import QApplication, QHBoxLayout, QLabel, QWidget  # type: ignore

    poller = _BackendPoller(base_url, guide_layer_capable=False, api_token=api_token)
    poller.start()

    app = QApplication(sys.argv)
    app.setApplicationName("buildslate-de-overlay")

    win = QWidget()
    win.setWindowTitle("BuildSlateDE Performance HUD")
    win.setWindowFlags(
        Qt.WindowType.FramelessWindowHint
        | Qt.WindowType.WindowStaysOnTopHint
        | Qt.WindowType.Tool
        | Qt.WindowType.WindowTransparentForInput
        | Qt.WindowType.WindowDoesNotAcceptFocus
    )
    win.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
    win.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)

    container = QWidget(win)
    container.setStyleSheet(
        "background-color: rgba(11, 15, 24, 224);"
        "border: 1px solid rgba(255, 255, 255, 36);"
        "border-radius: 10px;"
        "padding: 5px 10px;"
    )
    outer = QHBoxLayout(win)
    outer.setContentsMargins(0, 0, 0, 0)
    outer.addWidget(container)

    layout = QHBoxLayout(container)
    layout.setContentsMargins(8, 5, 8, 5)
    layout.setSpacing(10)

    state = {"pos": "top-right", "vis": False, "last_sig": ""}

    def _reposition(pos: str):
        scr = app.primaryScreen()
        if not scr:
            return
        geo = scr.geometry()
        win.adjustSize()
        w = max(140, win.width())
        h = max(30, win.height())
        x = geo.x() + 16
        if pos.endswith("-right"):
            x = geo.x() + geo.width() - w - 16
        elif pos.endswith("-center"):
            x = geo.x() + (geo.width() - w) // 2
        y = geo.y() + 16 if pos.startswith("top-") else (geo.y() + geo.height() - h - 16)
        win.move(int(x), int(y))

    def _refresh():
        perf, _g_open, _g_seq, osd_txt = poller.snapshot()
        hud_on = bool(perf.get("hudEnabled")) or bool(osd_txt)
        pos = str(perf.get("hudPosition") or "top-right")
        if hud_on:
            chips = format_perf_chips(perf) if perf.get("hudEnabled") else []
            sig = json.dumps({"c": chips, "o": osd_txt, "p": pos})
            if sig != state["last_sig"]:
                state["last_sig"] = sig
                while layout.count():
                    it = layout.takeAt(0)
                    if it.widget():
                        it.widget().deleteLater()
                if osd_txt:
                    ol = QLabel(osd_txt)
                    ol.setStyleSheet("color:#eef4ff;font-weight:700;font-size:13px;border:none;background:transparent;")
                    layout.addWidget(ol)
                for lbl, val, is_acc in chips:
                    col = "#5eead4" if is_acc else "#f3f6fc"
                    ql = QLabel(f"<span style='color:#9fb0cf;font-size:11px;'>{lbl}</span> <b style='color:{col};font-size:12px;'>{val}</b>")
                    ql.setStyleSheet("font-family:monospace;border:none;background:transparent;")
                    layout.addWidget(ql)
                _reposition(pos)
            if not state["vis"]:
                state["vis"] = True
                win.show()
                _reposition(pos)
        elif state["vis"]:
            state["vis"] = False
            win.hide()

    timer = QTimer()
    timer.setInterval(300)
    timer.timeout.connect(_refresh)
    timer.start()

    signal.signal(signal.SIGINT, lambda *_: (poller.stop(), app.quit()))
    signal.signal(signal.SIGTERM, lambda *_: (poller.stop(), app.quit()))
    if hasattr(signal, "SIGUSR1"):
        signal.signal(signal.SIGUSR1, lambda *_: poller.wake())
    return int(app.exec())


def main() -> int:
    ap = argparse.ArgumentParser(description="BuildSlateDE Native System-Wide Overlay Host")
    ap.add_argument("--url", default="http://127.0.0.1:8777", help="Local BuildSlateDE backend base URL")
    ap.add_argument("--probe", action="store_true", help="Print selected backend & layer-shell capability and exit 0 if supported")
    ap.add_argument("--no-guide-layer", action="store_true", help="Run Performance HUD / OSD only without WebKit Guide layer")
    args = ap.parse_args()

    caps = _probe_caps()
    backend = _select_backend(caps)
    guide_layer = (
        (not args.no_guide_layer)
        and (
            (backend == "gtk4-layer-shell" and caps["hasGtk4WebKit"])
            or (backend == "gtk3-layer-shell" and caps["hasGtk3WebKit"])
        )
    )

    if args.probe:
        print(json.dumps({"backend": backend, "guideLayer": guide_layer, "caps": caps}))
        return 0 if backend != "none" else 42

    api_token = _load_session_token()

    if backend == "gtk4-layer-shell":
        return run_gtk4(args.url, use_layer_shell=True, enable_guide_layer=guide_layer, api_token=api_token)
    if backend == "gtk3-layer-shell":
        return run_gtk3(args.url, use_layer_shell=True, enable_guide_layer=guide_layer, api_token=api_token)
    if backend == "gtk3-x11":
        return run_gtk3(args.url, use_layer_shell=False, enable_guide_layer=False, api_token=api_token)
    if backend == "qt6-overlay":
        return run_qt6(args.url, api_token=api_token)
    if backend == "gtk4-window":
        return run_gtk4(args.url, use_layer_shell=False, enable_guide_layer=False, api_token=api_token)
    return 42


if __name__ == "__main__":
    sys.exit(main())
