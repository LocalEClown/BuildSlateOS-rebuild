#!/usr/bin/env python3
"""
BuildSlateDE Native System-Wide Overlay Host (buildslate-de-overlay.py)

Renders two true system-wide always-on-top overlays ABOVE every fullscreen app & game
even while the main BuildSlateDE launcher window is minimized:

  1. Click-Through Performance HUD (CPU / GPU / Temp / RAM / FPS)
     - Wayland: uses Gtk4LayerShell / GtkLayerShell (LAYER_OVERLAY, exclusive_zone=-1,
       KEYBOARD_MODE_NONE, empty Cairo input region = 100% click-through above fullscreen games).
     - KWin Wayland / X11 fallback: frameless RGBA transparent always-on-top window
       with click-through input shape, no focus stealing, and KWin corner+keepAbove pinning.
  2. Transparent Wayland Layer-Shell Quick Guide Drawer (when layer-shell + WebKit is present)
     - Loads http://127.0.0.1:<port>/?overlay=guide directly in LAYER_OVERLAY with
       rgba(0,0,0,0) transparent backdrop so the Quick Guide drawer floats cleanly
       over live fullscreen games without raising or showing the Home screen.

Polls the local BuildSlateDE backend in a lightweight daemon thread and wakes immediately
on SIGUSR1 (refresh HUD/Guide state) or SIGUSR2 (toggle/hide Guide layer).
"""
import argparse
import ctypes
import ctypes.util
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request


def plan_guide_layer_keyboard_mode(guide_open: bool) -> str:
    """Use ON_DEMAND (never EXCLUSIVE) when open so KDE kwin_wayland never tears down direct scanout or locks the seat."""
    return "ON_DEMAND" if bool(guide_open) else "NONE"


def _find_gtk4_layer_shell_so() -> str:
    """Locate libgtk4-layer-shell.so.0 on Fedora, Arch, Debian/Ubuntu, or openSUSE."""
    candidates = (
        "/usr/lib64/libgtk4-layer-shell.so.0",
        "/usr/lib64/libgtk4-layer-shell.so",
        "/usr/lib/libgtk4-layer-shell.so.0",
        "/usr/lib/libgtk4-layer-shell.so",
        "/usr/lib/x86_64-linux-gnu/libgtk4-layer-shell.so.0",
        "/usr/lib/aarch64-linux-gnu/libgtk4-layer-shell.so.0",
        "/usr/local/lib64/libgtk4-layer-shell.so.0",
        "/usr/local/lib/libgtk4-layer-shell.so.0",
    )
    for p in candidates:
        if os.path.isfile(p):
            return p
    try:
        found = ctypes.util.find_library("gtk4-layer-shell")
        if found:
            return found
    except Exception:
        pass
    return ""


def _ensure_gtk4_layer_shell_ld_preload():
    """gtk4-layer-shell requires LD_PRELOAD before libwayland-client is loaded by the dynamic linker."""
    if not os.environ.get("WAYLAND_DISPLAY"):
        return
    if os.environ.get("BUILDSLATE_OV_PRELOADED") == "1":
        return
    cur_preload = os.environ.get("LD_PRELOAD", "")
    if "libgtk4-layer-shell" in cur_preload:
        os.environ["BUILDSLATE_OV_PRELOADED"] = "1"
        return
    so_path = _find_gtk4_layer_shell_so()
    if not so_path:
        return
    env = dict(os.environ)
    env["LD_PRELOAD"] = (so_path + ":" + cur_preload) if cur_preload else so_path
    env["BUILDSLATE_OV_PRELOADED"] = "1"
    try:
        os.execve(sys.executable, [sys.executable] + sys.argv, env)
    except Exception:
        pass


_ensure_gtk4_layer_shell_ld_preload()


def _preload_gtk4_layer_shell() -> bool:
    so_path = _find_gtk4_layer_shell_so()
    to_try = ([so_path] if so_path else []) + ["libgtk4-layer-shell.so.0", "libgtk4-layer-shell.so"]
    for soname in to_try:
        try:
            ctypes.CDLL(soname, mode=ctypes.RTLD_GLOBAL)
            return True
        except OSError:
            continue
    return False


_GTK4_LS_PRELOADED = False
if os.environ.get("WAYLAND_DISPLAY"):
    _GTK4_LS_PRELOADED = _preload_gtk4_layer_shell()


def _probe_gtk3_subprocess():
    """Probe GTK3 + GtkLayerShell + WebKit2 in a clean child process so it never conflicts with GTK4."""
    code = (
        "import json, sys\n"
        "res = {'hasGtk3': False, 'hasGtk3LayerShell': False, 'hasGtk3WebKit': False}\n"
        "try:\n"
        "    import gi\n"
        "    gi.require_version('Gtk', '3.0')\n"
        "    from gi.repository import Gtk\n"
        "    ok, _ = Gtk.init_check(sys.argv)\n"
        "    if ok:\n"
        "        res['hasGtk3'] = True\n"
        "        try:\n"
        "            gi.require_version('GtkLayerShell', '0.1')\n"
        "            from gi.repository import GtkLayerShell as LS3\n"
        "            res['hasGtk3LayerShell'] = bool(LS3.is_supported())\n"
        "        except Exception:\n"
        "            pass\n"
        "        for ver in ('4.1', '4.0'):\n"
        "            try:\n"
        "                gi.require_version('WebKit2', ver)\n"
        "                from gi.repository import WebKit2\n"
        "                res['hasGtk3WebKit'] = True\n"
        "                break\n"
        "            except Exception:\n"
        "                continue\n"
        "except Exception:\n"
        "    pass\n"
        "print(json.dumps(res))\n"
    )
    try:
        env = dict(os.environ)
        # Strip gtk4-layer-shell LD_PRELOAD when probing GTK3
        if "LD_PRELOAD" in env:
            parts = [p for p in env["LD_PRELOAD"].split(":") if p and "gtk4-layer-shell" not in p]
            if parts:
                env["LD_PRELOAD"] = ":".join(parts)
            else:
                env.pop("LD_PRELOAD", None)
        pr = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=3.0, env=env)
        if pr.returncode == 0 and (pr.stdout or "").strip().startswith("{"):
            return json.loads(pr.stdout.strip())
    except Exception:
        pass
    return {"hasGtk3": False, "hasGtk3LayerShell": False, "hasGtk3WebKit": False}


def _probe_caps():
    is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))
    caps = {
        "isWayland": is_wayland,
        "gtk4LayerShellSo": _find_gtk4_layer_shell_so(),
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
            from gi.repository import Gtk as _Gtk4  # type: ignore
            if _Gtk4.init_check():
                caps["hasGtk4"] = True
                if _GTK4_LS_PRELOADED:
                    try:
                        gi.require_version("Gtk4LayerShell", "1.0")
                        from gi.repository import Gtk4LayerShell as _LS4  # type: ignore
                        caps["hasGtk4LayerShell"] = bool(_LS4.is_supported())
                    except Exception:
                        caps["hasGtk4LayerShell"] = False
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

    # Always probe GTK3 + GtkLayerShell if GTK4 doesn't already provide full layer-shell + WebKit
    if not (caps["hasGtk4LayerShell"] and caps["hasGtk4WebKit"]):
        g3 = _probe_gtk3_subprocess()
        caps["hasGtk3"] = bool(g3.get("hasGtk3"))
        caps["hasGtk3LayerShell"] = bool(g3.get("hasGtk3LayerShell"))
        caps["hasGtk3WebKit"] = bool(g3.get("hasGtk3WebKit"))

    try:
        from PyQt6.QtWidgets import QApplication as _QApp  # type: ignore  # noqa: F401
        caps["hasQt6"] = True
    except Exception:
        pass

    return caps


def _select_backend(caps):
    if caps["isWayland"]:
        # Prefer full layer-shell + WebKit so both Performance HUD and transparent Guide drawer run in LAYER_OVERLAY
        if caps["hasGtk4"] and caps["hasGtk4LayerShell"] and caps["hasGtk4WebKit"]:
            return "gtk4-layer-shell"
        if caps["hasGtk3"] and caps["hasGtk3LayerShell"] and caps["hasGtk3WebKit"]:
            return "gtk3-layer-shell"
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
        ft_txt = "--ms"
    fps_txt = str(fps) if fps is not None else "--"
    cpu = "%d%%" % int(round(float(data.get("cpuPct") or data.get("cpuPercent") or 0)))
    gpu = "%d%%" % int(round(float(data.get("gpuPct") or data.get("gpuPercent") or 0)))
    temp_raw = float(data.get("gpuTempC") or data.get("cpuTempC") or 0)
    temp = ("%d°C" % int(round(temp_raw))) if temp_raw > 0 else None
    ram_used = float(data.get("ramUsedGb") or 0)
    ram_total = float(data.get("ramTotalGb") or 0)
    ram = ("%.1f/%.0fG" % (ram_used, ram_total)) if ram_total > 0 else ("%.1fG" % ram_used)

    chips = [("FPS", fps_txt, True)]
    if lvl in ("fps", "minimal"):
        return chips
    if lvl == "detailed":
        chips.append(("FT", ft_txt, False))
    chips.append(("GPU", gpu, False))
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
    parts = ["window.__NATIVE_GUIDE_ZOOM__=true;"]
    if token:
        parts.append(
            "(function(){try{Object.defineProperty(window,'__BUILDSLATE_TOKEN__',"
            "{value:" + json.dumps(token) + ",configurable:true,writable:true});"
            "}catch(e){window.__BUILDSLATE_TOKEN__=" + json.dumps(token) + ";}})();"
        )
    return "".join(parts)


def _guide_launch_url(base_url: str, api_token: str) -> str:
    clean_base = base_url.rstrip("/")
    if api_token:
        for attempt in range(3):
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
                if attempt < 2:
                    time.sleep(0.2)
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
        self.guide_side = "right"
        self.ui_scale = "auto"
        self.guide_scale = "0.55"
        self.guide_width = GUIDE_DEFAULT_DRAWER_WIDTH
        self.shell_metrics = None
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
                print("[buildslate-de-overlay] Missing session token (HTTP 401)", file=sys.stderr, flush=True)
            raise

    def start(self):
        t = threading.Thread(target=self._run, daemon=True)
        t.start()
        return t

    def _run(self):
        while not self.stop_ev.is_set():
            now = time.monotonic()
            perf_interval = 0.65 if (self.perf.get("hudEnabled") or self.guide_open) else 1.15
            need_perf = (now - self._last_perf_fetch) >= perf_interval or self.wake_ev.is_set()
            self.wake_ev.clear()
            ok_any = False
            try:
                ls = self._get_json("/api/launch-status", timeout=0.8)
                if isinstance(ls, dict):
                    ok_any = True
                    with self.lock:
                        native_active = bool(ls.get("nativeGuideLayer", True))
                        self.guide_open = bool(ls.get("guideOpen")) and native_active
                        self.guide_seq = int(ls.get("guideToggleSeq") or 0)
                        gs = str(ls.get("guideSide") or "right").strip().lower()
                        self.guide_side = "left" if gs == "left" else "right"
                        us = str(ls.get("uiScale") or "auto").strip().lower()
                        self.ui_scale = us or "auto"
                        gsc = str(ls.get("guideScale") or "0.55").strip().lower()
                        self.guide_scale = gsc or "0.55"
                        gw_raw = ls.get("guideWidth")
                        if gw_raw is not None:
                            self.guide_width = _clamp_guide_width(gw_raw)
                        sm = ls.get("shellMetrics")
                        self.shell_metrics = dict(sm) if isinstance(sm, dict) else None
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
                    os._exit(0)

            interval = 0.16 if self.guide_layer_capable else 0.50
            self.wake_ev.wait(timeout=interval)

    def snapshot(self):
        with self.lock:
            now = time.monotonic()
            osd = self.osd_text if now < self.osd_until else ""
            return dict(self.perf), bool(self.guide_open), int(self.guide_seq), osd, str(self.guide_side or "right")

    def get_ui_scale(self) -> str:
        with self.lock:
            return str(self.ui_scale or "auto")

    def get_guide_scale(self) -> str:
        with self.lock:
            return str(self.guide_scale or "0.55")

    def get_guide_width(self) -> int:
        with self.lock:
            return _clamp_guide_width(self.guide_width)

    def get_shell_metrics(self):
        with self.lock:
            return dict(self.shell_metrics) if isinstance(self.shell_metrics, dict) else None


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


LOCKED_GUIDE_SCALE = 0.55
GUIDE_DEFAULT_DRAWER_WIDTH = 380
GUIDE_MIN_DRAWER_WIDTH = 240
GUIDE_MAX_DRAWER_WIDTH = 760
GUIDE_SLIDE_DURATION_MS = 240
GUIDE_SLIDE_IN_SETTLE_MS = 115


def _clamp_guide_width(val, default: int = GUIDE_DEFAULT_DRAWER_WIDTH) -> int:
    try:
        n = int(round(float(val)))
        return max(GUIDE_MIN_DRAWER_WIDTH, min(GUIDE_MAX_DRAWER_WIDTH, n))
    except Exception:
        return int(default)


def plan_guide_reveal_timing(was_mapped: bool, duration_ms: int = GUIDE_SLIDE_DURATION_MS) -> dict:
    """Wait briefly after mapping an unmapped Wayland layer surface so KWin fade & WebKit paint finish off-screen before sliding in."""
    dur = max(120, min(600, int(duration_ms or GUIDE_SLIDE_DURATION_MS)))
    delay_ms = 0 if was_mapped else GUIDE_SLIDE_IN_SETTLE_MS
    return {
        "delay_ms": delay_ms,
        "duration_ms": dur,
        "post_reveal_focus_ms": delay_ms + dur + 30,
    }


def _compute_drawer_metrics(
    mon_w: int,
    mon_h: int,
    ui_scale_pref: str = "auto",
    shell_metrics=None,
    guide_scale_pref: str = "0.55",
    guide_width_pref=None,
):
    """Compute user-configured drawer width (240px–760px, default 380px) and locked WebKit zoom level (0.55x)."""
    w = int(mon_w) if mon_w and mon_w > 300 else 1920
    h = int(mon_h) if mon_h and mon_h > 200 else 1080
    use_h = h
    sw_for_limit = w
    dw_hint = 0
    if isinstance(shell_metrics, dict):
        try:
            sw = int(shell_metrics.get("screenW") or 0)
            sh = int(shell_metrics.get("screenH") or 0)
            dw_hint = int(shell_metrics.get("drawerWidthPx") or 0)
            if sw >= 320 and sh >= 240:
                sw_for_limit = sw
                if not (mon_h and mon_h > 200):
                    use_h = sh
        except Exception:
            dw_hint = 0

    guide_zoom = LOCKED_GUIDE_SCALE
    g_str = str(guide_scale_pref or "").strip().lower()
    if g_str and g_str not in ("auto", "default"):
        try:
            parsed_g = float(g_str)
            if 0.4 <= parsed_g <= 1.25:
                guide_zoom = round(parsed_g, 2)
        except Exception:
            pass

    max_screen_w = max(GUIDE_MIN_DRAWER_WIDTH, int(round(sw_for_limit * 0.92)))
    if guide_width_pref is not None:
        raw_w = _clamp_guide_width(guide_width_pref)
    elif dw_hint >= GUIDE_MIN_DRAWER_WIDTH:
        raw_w = _clamp_guide_width(dw_hint)
    else:
        raw_w = GUIDE_DEFAULT_DRAWER_WIDTH

    drawer_w = max(GUIDE_MIN_DRAWER_WIDTH, min(raw_w, max_screen_w))
    return drawer_w, use_h, guide_zoom


def _compute_gtk4_drawer_geometry(
    Gdk,
    ui_scale_pref: str = "auto",
    shell_metrics=None,
    guide_scale_pref: str = "0.55",
    guide_width_pref=None,
):
    """Compute steady .guide-drawer width, monitor height, and WebKit zoom level."""
    mon_w, mon_h = 1920, 1080
    try:
        disp = Gdk.Display.get_default()
        if disp is not None:
            mons = disp.get_monitors()
            best_area = 0
            if mons is not None:
                for idx in range(mons.get_n_items()):
                    mon = mons.get_item(idx)
                    if mon is None:
                        continue
                    geo = mon.get_geometry()
                    if geo and geo.width > 300 and geo.height > 200:
                        area = int(geo.width) * int(geo.height)
                        if area > best_area:
                            best_area = area
                            mon_w = int(geo.width)
                            mon_h = int(geo.height)
    except Exception:
        pass
    return _compute_drawer_metrics(
        mon_w,
        mon_h,
        ui_scale_pref,
        shell_metrics=shell_metrics,
        guide_scale_pref=guide_scale_pref,
        guide_width_pref=guide_width_pref,
    )


def _guide_metrics_js(drawer_w: int, mon_h: int, scale: float, shell_metrics=None) -> str:
    sm = shell_metrics if isinstance(shell_metrics, dict) else {}
    base_sc = float(sm.get("scale") or scale or LOCKED_GUIDE_SCALE)
    payload = {
        "scale": round(base_sc, 2),
        "guideScale": round(float(scale or LOCKED_GUIDE_SCALE), 2),
        "guideWidth": int(drawer_w),
        "drawerWidthPx": int(drawer_w),
        "screenW": int(sm.get("screenW") or 0),
        "screenH": int(sm.get("screenH") or mon_h or 1080),
    }
    return "window.__applyGuideOverlayMetrics && window.__applyGuideOverlayMetrics(" + json.dumps(payload) + ");"


def _apply_gtk4_guide_anchors(Gtk4LayerShell, win, side: str):
    edge = Gtk4LayerShell.Edge
    is_left = (str(side or "right").lower() == "left")
    Gtk4LayerShell.set_anchor(win, edge.TOP, True)
    Gtk4LayerShell.set_anchor(win, edge.BOTTOM, True)
    Gtk4LayerShell.set_anchor(win, edge.LEFT, is_left)
    Gtk4LayerShell.set_anchor(win, edge.RIGHT, not is_left)
    for ed in (edge.TOP, edge.BOTTOM, edge.LEFT, edge.RIGHT):
        Gtk4LayerShell.set_margin(win, ed, 0)


def run_gtk4(base_url: str, use_layer_shell: bool, enable_guide_layer: bool, api_token: str = "") -> int:
    try:
        import cairo  # type: ignore
    except Exception:
        cairo = None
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
            else:
                print("[buildslate-de-overlay] Gtk4LayerShell.is_supported() returned False", file=sys.stderr, flush=True)
        except Exception as e:
            print(f"[buildslate-de-overlay] Gtk4LayerShell init failed: {e}", file=sys.stderr, flush=True)
            Gtk4LayerShell = None

    WebKit = None
    if enable_guide_layer and Gtk4LayerShell is not None:
        try:
            gi.require_version("WebKit", "6.0")
            from gi.repository import WebKit as _WK6  # type: ignore
            WebKit = _WK6
        except Exception as e:
            print(f"[buildslate-de-overlay] WebKit6 init failed: {e}", file=sys.stderr, flush=True)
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
      background-image: none;
      box-shadow: none;
    }
    window.bs-guide-win {
      background-color: transparent;
      background-image: none;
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
        # CRITICAL on GTK4: without hold(), Gtk.Application exits immediately with rc=0
        # whenever all windows are hidden (including at startup before HUD or Guide opens)!
        gtk_app.hold()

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
        try:
            hud_win.set_hide_on_close(True)
        except Exception:
            pass

        if Gtk4LayerShell is not None:
            Gtk4LayerShell.init_for_window(hud_win)
            Gtk4LayerShell.set_layer(hud_win, Gtk4LayerShell.Layer.OVERLAY)
            Gtk4LayerShell.set_namespace(hud_win, "buildslate-de-hud")
            Gtk4LayerShell.set_exclusive_zone(hud_win, -1)
            Gtk4LayerShell.set_keyboard_mode(hud_win, Gtk4LayerShell.KeyboardMode.NONE)
            _apply_gtk4_layer_anchors(Gtk4LayerShell, hud_win, "top-right")

        bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        bar.add_css_class("bs-hud-bar")
        hud_win.set_child(bar)

        def _make_clickthrough(w):
            if cairo is None:
                return False
            try:
                surf = w.get_surface()
                if surf is not None:
                    surf.set_input_region(cairo.Region())
            except Exception:
                pass
            return False

        hud_win.connect("realize", lambda w: _make_clickthrough(w))
        hud_win.connect("map", lambda w: (_make_clickthrough(w), GLib.timeout_add(60, _make_clickthrough, w)))

        guide_win = None
        guide_wv = None
        guide_rev = None
        init_drawer_size = (0, 0)
        init_drawer_zoom = 1.0
        if WebKit is not None and Gtk4LayerShell is not None:
            drawer_w, mon_h, drawer_zoom = _compute_gtk4_drawer_geometry(Gdk, guide_width_pref=poller.get_guide_width())
            init_drawer_size = (drawer_w, mon_h)
            init_drawer_zoom = drawer_zoom
            guide_win = Gtk.ApplicationWindow(application=gtk_app, title="BuildSlateDE Quick Guide Overlay")
            guide_win.add_css_class("bs-guide-win")
            guide_win.set_decorated(False)
            guide_win.set_resizable(False)
            guide_win.set_default_size(drawer_w, mon_h)
            guide_win.set_size_request(drawer_w, -1)
            try:
                guide_win.set_hide_on_close(True)
            except Exception:
                pass
            Gtk4LayerShell.init_for_window(guide_win)
            Gtk4LayerShell.set_layer(guide_win, Gtk4LayerShell.Layer.OVERLAY)
            Gtk4LayerShell.set_namespace(guide_win, "buildslate-de-guide")
            Gtk4LayerShell.set_exclusive_zone(guide_win, -1)
            Gtk4LayerShell.set_keyboard_mode(guide_win, Gtk4LayerShell.KeyboardMode.NONE)
            _apply_gtk4_guide_anchors(Gtk4LayerShell, guide_win, "right")

            g_settings = WebKit.Settings()
            g_settings.set_enable_javascript(True)
            g_settings.set_media_playback_requires_user_gesture(False)
            # Disable GPU compositing mode switching on the docked side panel so WebKitGTK 6.0
            # never flickers or pops in/out over live fullscreen OpenGL/Vulkan games on KWin Wayland.
            try:
                g_settings.set_hardware_acceleration_policy(WebKit.HardwareAccelerationPolicy.NEVER)
            except Exception:
                pass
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
            rgba_bg = Gdk.RGBA()
            rgba_bg.parse("#0f131c")
            try:
                guide_wv.set_background_color(rgba_bg)
            except Exception:
                pass
            try:
                guide_wv.set_zoom_level(float(init_drawer_zoom or LOCKED_GUIDE_SCALE))
            except Exception:
                pass

            def _on_guide_load_changed(wv, load_event):
                try:
                    if load_event in (WebKit.LoadEvent.COMMITTED, WebKit.LoadEvent.FINISHED):
                        wv.set_zoom_level(float(state["guide_zoom"] or LOCKED_GUIDE_SCALE))
                    if load_event == WebKit.LoadEvent.FINISHED:
                        dw_cur, mh_cur, dz_cur = state["guide_size"][0], state["guide_size"][1], state["guide_zoom"]
                        extra_js = "window.__onGuideLayerShown && window.__onGuideLayerShown();" if state["guide_vis"] else ""
                        wv.evaluate_javascript(
                            "window.__NATIVE_GUIDE_ZOOM__=true;" + _guide_metrics_js(dw_cur, mh_cur, dz_cur, poller.get_shell_metrics()) + extra_js,
                            -1, None, None, None, None, None,
                        )
                except Exception:
                    pass

            def _on_guide_crash(wv, reason):
                print(f"[buildslate-de-overlay] Guide WebView terminated ({reason}), reloading...", file=sys.stderr, flush=True)
                GLib.timeout_add(300, lambda: (wv.load_uri(_guide_launch_url(base_url, api_token)), False)[1])

            try:
                guide_wv.connect("load-changed", _on_guide_load_changed)
                guide_wv.connect("web-process-terminated", _on_guide_crash)
            except Exception:
                pass

            # Lock WebView to drawer_w so Gtk.Revealer translates it smoothly off-screen <-> on-screen
            # without ever triggering HTML reflow or Wayland surface resize roundtrips.
            guide_wv.set_size_request(drawer_w, -1)
            guide_wv.set_hexpand(False)
            guide_wv.set_vexpand(True)
            guide_wv.load_uri(_guide_launch_url(base_url, api_token))

            guide_rev = Gtk.Revealer()
            guide_rev.set_transition_duration(240)
            guide_rev.set_transition_type(Gtk.RevealerTransitionType.SLIDE_LEFT)
            guide_rev.set_halign(Gtk.Align.END)
            guide_rev.set_valign(Gtk.Align.FILL)
            guide_rev.set_hexpand(True)
            guide_rev.set_vexpand(True)
            guide_rev.set_reveal_child(False)
            guide_rev.set_child(guide_wv)
            guide_win.set_child(guide_rev)
            guide_win.set_visible(False)

        print(
            f"[buildslate-de-overlay] GTK4 activate ready (layerShell={Gtk4LayerShell is not None}, guideWebKit={guide_win is not None}, drawer={init_drawer_size[0]}x{init_drawer_size[1]}@{init_drawer_zoom})",
            file=sys.stderr,
            flush=True,
        )

        state = {
            "pos": "top-right",
            "guide_side": "right",
            "guide_size": init_drawer_size,
            "guide_zoom": init_drawer_zoom,
            "hud_vis": False,
            "guide_vis": False,
            "guide_anim_gen": 0,
            "guide_hide_timer": 0,
            "last_sig": "",
        }

        def _refresh():
            perf, g_open, _g_seq, osd_txt, g_side = poller.snapshot()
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
                    if state["hud_vis"]:
                        _make_clickthrough(hud_win)
                if not state["hud_vis"]:
                    state["hud_vis"] = True
                    if Gtk4LayerShell is not None:
                        Gtk4LayerShell.set_layer(hud_win, Gtk4LayerShell.Layer.OVERLAY)
                        Gtk4LayerShell.set_exclusive_zone(hud_win, -1)
                        _apply_gtk4_layer_anchors(Gtk4LayerShell, hud_win, pos)
                    hud_win.set_visible(True)
                    _make_clickthrough(hud_win)
                    GLib.timeout_add(80, _make_clickthrough, hud_win)
            elif state["hud_vis"]:
                state["hud_vis"] = False
                hud_win.set_visible(False)

            if guide_win is not None and Gtk4LayerShell is not None:
                if g_side != state["guide_side"]:
                    state["guide_side"] = g_side
                    _apply_gtk4_guide_anchors(Gtk4LayerShell, guide_win, g_side)
                    if guide_rev is not None:
                        is_left = (g_side == "left")
                        guide_rev.set_transition_type(
                            Gtk.RevealerTransitionType.SLIDE_RIGHT if is_left else Gtk.RevealerTransitionType.SLIDE_LEFT
                        )
                        guide_rev.set_halign(Gtk.Align.START if is_left else Gtk.Align.END)
                if g_open and not state["guide_vis"]:
                    state["guide_vis"] = True
                    state["guide_anim_gen"] += 1
                    anim_gen = state["guide_anim_gen"]
                    if state["guide_hide_timer"]:
                        try:
                            GLib.source_remove(state["guide_hide_timer"])
                        except Exception:
                            pass
                        state["guide_hide_timer"] = 0
                    sm = poller.get_shell_metrics()
                    dw, mh, dz = _compute_gtk4_drawer_geometry(
                        Gdk,
                        poller.get_ui_scale(),
                        shell_metrics=sm,
                        guide_scale_pref=poller.get_guide_scale(),
                        guide_width_pref=poller.get_guide_width(),
                    )
                    if (dw, mh) != state["guide_size"]:
                        state["guide_size"] = (dw, mh)
                        guide_win.set_default_size(dw, mh)
                        guide_win.set_size_request(dw, -1)
                        if guide_wv is not None:
                            guide_wv.set_size_request(dw, -1)
                    if dz != state["guide_zoom"]:
                        state["guide_zoom"] = dz
                    kb_name = plan_guide_layer_keyboard_mode(True)
                    kb_mode = getattr(Gtk4LayerShell.KeyboardMode, kb_name, Gtk4LayerShell.KeyboardMode.ON_DEMAND)
                    Gtk4LayerShell.set_keyboard_mode(guide_win, kb_mode)
                    focus_delay_ms = 270
                    if guide_rev is not None:
                        was_mapped = bool(guide_win.get_visible())
                        timing = plan_guide_reveal_timing(was_mapped=was_mapped)
                        focus_delay_ms = timing["post_reveal_focus_ms"]
                        if not was_mapped:
                            guide_rev.set_transition_duration(0)
                            guide_rev.set_reveal_child(False)
                            guide_rev.set_transition_duration(timing["duration_ms"])
                            guide_win.set_visible(True)
                            def _begin_slide_in(_gen=anim_gen, _dur=timing["duration_ms"]):
                                if state["guide_anim_gen"] == _gen and state["guide_vis"] and guide_rev is not None:
                                    guide_rev.set_transition_duration(_dur)
                                    guide_rev.set_reveal_child(True)
                                return False
                            GLib.timeout_add(timing["delay_ms"], _begin_slide_in)
                        else:
                            guide_rev.set_transition_duration(timing["duration_ms"])
                            guide_rev.set_reveal_child(True)
                    else:
                        guide_win.set_visible(True)
                    if guide_wv is not None:
                        try:
                            guide_wv.set_zoom_level(float(dz or LOCKED_GUIDE_SCALE))
                            guide_wv.evaluate_javascript(
                                "window.__NATIVE_GUIDE_ZOOM__=true;" + _guide_metrics_js(dw, mh, dz, sm) + "window.__onGuideLayerShown && window.__onGuideLayerShown();",
                                -1, None, None, None, None, None,
                            )
                        except Exception:
                            pass
                        def _post_reveal_focus(_gen=anim_gen):
                            if state["guide_anim_gen"] == _gen and state["guide_vis"] and guide_wv is not None:
                                try:
                                    guide_wv.grab_focus()
                                    guide_wv.evaluate_javascript(
                                        "window.__NATIVE_GUIDE_ZOOM__=true;(window.__refreshGuideFocusRing ? window.__refreshGuideFocusRing() : (window.__onGuideLayerShown && window.__onGuideLayerShown()));",
                                        -1, None, None, None, None, None,
                                    )
                                except Exception:
                                    pass
                            return False
                        GLib.timeout_add(focus_delay_ms, _post_reveal_focus)
                elif g_open and state["guide_vis"]:
                    sm = poller.get_shell_metrics()
                    dw, mh, dz = _compute_gtk4_drawer_geometry(
                        Gdk,
                        poller.get_ui_scale(),
                        shell_metrics=sm,
                        guide_scale_pref=poller.get_guide_scale(),
                        guide_width_pref=poller.get_guide_width(),
                    )
                    size_changed = (dw, mh) != state["guide_size"]
                    zoom_changed = abs(float(dz) - float(state["guide_zoom"] or LOCKED_GUIDE_SCALE)) >= 0.005
                    if size_changed:
                        state["guide_size"] = (dw, mh)
                        guide_win.set_default_size(dw, mh)
                        guide_win.set_size_request(dw, -1)
                        if guide_wv is not None:
                            guide_wv.set_size_request(dw, -1)
                    if zoom_changed:
                        state["guide_zoom"] = dz
                    if (size_changed or zoom_changed) and guide_wv is not None:
                        try:
                            if zoom_changed:
                                guide_wv.set_zoom_level(float(dz))
                            guide_wv.evaluate_javascript(
                                _guide_metrics_js(dw, mh, dz, sm),
                                -1, None, None, None, None, None,
                            )
                        except Exception:
                            pass
                elif not g_open and state["guide_vis"]:
                    state["guide_vis"] = False
                    state["guide_anim_gen"] += 1
                    anim_gen = state["guide_anim_gen"]
                    if guide_wv is not None:
                        try:
                            guide_wv.evaluate_javascript(
                                "window.__onGuideLayerHidden && window.__onGuideLayerHidden();",
                                -1, None, None, None, None, None,
                            )
                        except Exception:
                            pass
                    kb_close_mode = getattr(
                        Gtk4LayerShell.KeyboardMode,
                        plan_guide_layer_keyboard_mode(False),
                        Gtk4LayerShell.KeyboardMode.NONE,
                    )
                    Gtk4LayerShell.set_keyboard_mode(guide_win, kb_close_mode)
                    if guide_rev is not None:
                        guide_rev.set_transition_duration(240)
                        guide_rev.set_reveal_child(False)
                        def _finish_slide_out(_gen=anim_gen):
                            if state["guide_anim_gen"] == _gen and not state["guide_vis"]:
                                state["guide_hide_timer"] = 0
                                guide_win.set_visible(False)
                            return False
                        state["guide_hide_timer"] = GLib.timeout_add(265, _finish_slide_out)
                    else:
                        guide_win.set_visible(False)

            return True

        def _wake_cb():
            poller.wake()
            GLib.idle_add(lambda: (_refresh(), False)[1])
            return True

        def _quit_cb():
            poller.stop()
            try:
                gtk_app.release()
            except Exception:
                pass
            gtk_app.quit()
            return False

        _refresh()
        GLib.timeout_add(180, _refresh)
        for sig_num, cb in (
            (getattr(signal, "SIGUSR1", None), _wake_cb),
            (getattr(signal, "SIGUSR2", None), _wake_cb),
            (signal.SIGINT, _quit_cb),
            (signal.SIGTERM, _quit_cb),
        ):
            if sig_num is None:
                continue
            try:
                GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, sig_num, cb)
            except Exception:
                signal.signal(sig_num, lambda *_a, _cb=cb: _cb())

    app.connect("activate", on_activate)
    return int(app.run([]))


def run_gtk3(base_url: str, use_layer_shell: bool, enable_guide_layer: bool, api_token: str = "") -> int:
    try:
        import cairo  # type: ignore
    except Exception:
        cairo = None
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
        except Exception as e:
            print(f"[buildslate-de-overlay] GtkLayerShell init failed: {e}", file=sys.stderr, flush=True)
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
    window.bs-hud-win { background-color: rgba(0, 0, 0, 0); background-image: none; }
    window.bs-guide-win { background-color: rgba(0, 0, 0, 0); background-image: none; }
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
        GtkLayerShell.set_exclusive_zone(hud_win, -1)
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
        if cairo is None:
            return False
        try:
            hud_win.input_shape_combine_region(cairo.Region())
        except Exception:
            pass
        return False

    hud_win.connect("realize", _make_ct)
    hud_win.connect("size-allocate", lambda *_: (_make_ct(), _apply_gtk3_pos(state["pos"])))

    def _compute_gtk3_drawer_geometry(ui_scale_pref: str = "auto", shell_metrics=None, guide_scale_pref: str = "0.55", guide_width_pref=None):
        mon_w, mon_h = 1920, 1080
        try:
            disp = Gdk.Display.get_default()
            mon = disp.get_primary_monitor() or disp.get_monitor(0) if disp else None
            geo = mon.get_geometry() if mon else None
            if geo and geo.width > 300 and geo.height > 200:
                mon_w, mon_h = int(geo.width), int(geo.height)
        except Exception:
            pass
        return _compute_drawer_metrics(
            mon_w,
            mon_h,
            ui_scale_pref,
            shell_metrics=shell_metrics,
            guide_scale_pref=guide_scale_pref,
            guide_width_pref=guide_width_pref,
        )

    def _apply_gtk3_guide_anchors(win, side: str):
        if GtkLayerShell is None:
            return
        edge = GtkLayerShell.Edge
        is_left = (str(side or "right").lower() == "left")
        GtkLayerShell.set_anchor(win, edge.TOP, True)
        GtkLayerShell.set_anchor(win, edge.BOTTOM, True)
        GtkLayerShell.set_anchor(win, edge.LEFT, is_left)
        GtkLayerShell.set_anchor(win, edge.RIGHT, not is_left)
        for ed in (edge.TOP, edge.BOTTOM, edge.LEFT, edge.RIGHT):
            GtkLayerShell.set_margin(win, ed, 0)

    guide_win = None
    gwv = None
    grev = None
    init_g3_size = (0, 0)
    init_g3_zoom = 1.0
    if WebKit2 is not None and GtkLayerShell is not None:
        dw3, mh3, dz3 = _compute_gtk3_drawer_geometry()
        init_g3_size = (dw3, mh3)
        init_g3_zoom = dz3
        guide_win = Gtk.Window(title="BuildSlateDE Quick Guide Overlay")
        guide_win.get_style_context().add_class("bs-guide-win")
        guide_win.set_decorated(False)
        guide_win.set_resizable(False)
        guide_win.set_app_paintable(True)
        if screen is not None:
            vis = screen.get_rgba_visual()
            if vis is not None:
                guide_win.set_visual(vis)
        guide_win.set_default_size(dw3, mh3)
        guide_win.set_size_request(dw3, -1)
        GtkLayerShell.init_for_window(guide_win)
        GtkLayerShell.set_layer(guide_win, GtkLayerShell.Layer.OVERLAY)
        GtkLayerShell.set_namespace(guide_win, "buildslate-de-guide")
        GtkLayerShell.set_exclusive_zone(guide_win, -1)
        GtkLayerShell.set_keyboard_mode(guide_win, GtkLayerShell.KeyboardMode.NONE)
        _apply_gtk3_guide_anchors(guide_win, "right")
        gset = WebKit2.Settings()
        gset.set_enable_javascript(True)
        try:
            gset.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)
        except Exception:
            pass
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
        rgba_bg = Gdk.RGBA()
        rgba_bg.parse("#0f131c")
        try:
            gwv.set_background_color(rgba_bg)
            gwv.set_zoom_level(float(init_g3_zoom or LOCKED_GUIDE_SCALE))
        except Exception:
            pass
        try:
            gwv.connect(
                "load-changed",
                lambda wv, ev: (
                    wv.set_zoom_level(float(state["guide_zoom"] or LOCKED_GUIDE_SCALE))
                    if ev in (WebKit2.LoadEvent.COMMITTED, WebKit2.LoadEvent.FINISHED) else None,
                    wv.run_javascript(
                        "window.__NATIVE_GUIDE_ZOOM__=true;"
                        + _guide_metrics_js(state["guide_size"][0], state["guide_size"][1], state["guide_zoom"], poller.get_shell_metrics())
                        + ("window.__onGuideLayerShown && window.__onGuideLayerShown();" if state["guide_vis"] else ""),
                        None, None, None,
                    )
                    if ev == WebKit2.LoadEvent.FINISHED else None,
                ),
            )
            gwv.connect("web-process-terminated", lambda wv, reason: GLib.timeout_add(300, lambda: (wv.load_uri(_guide_launch_url(base_url, api_token)), False)[1]))
        except Exception:
            pass
        gwv.set_size_request(dw3, -1)
        gwv.load_uri(_guide_launch_url(base_url, api_token))
        grev = Gtk.Revealer()
        grev.set_transition_duration(240)
        grev.set_transition_type(Gtk.RevealerTransitionType.SLIDE_LEFT)
        grev.set_halign(Gtk.Align.END)
        grev.set_valign(Gtk.Align.FILL)
        grev.set_hexpand(True)
        grev.set_vexpand(True)
        grev.set_reveal_child(False)
        grev.add(gwv)
        guide_win.add(grev)

    state = {
        "pos": "top-right",
        "guide_side": "right",
        "guide_size": init_g3_size,
        "guide_zoom": init_g3_zoom,
        "hud_vis": False,
        "guide_vis": False,
        "guide_anim_gen": 0,
        "guide_hide_timer": 0,
        "last_sig": "",
    }

    def _refresh():
        perf, g_open, _g_seq, osd_txt, g_side = poller.snapshot()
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
                if GtkLayerShell is not None:
                    GtkLayerShell.set_layer(hud_win, GtkLayerShell.Layer.OVERLAY)
                    GtkLayerShell.set_exclusive_zone(hud_win, -1)
                hud_win.show_all()
                _make_ct()
                _apply_gtk3_pos(pos)
                GLib.timeout_add(80, _make_ct)
        elif state["hud_vis"]:
            state["hud_vis"] = False
            hud_win.hide()

        if guide_win is not None and GtkLayerShell is not None:
            if g_side != state["guide_side"]:
                state["guide_side"] = g_side
                _apply_gtk3_guide_anchors(guide_win, g_side)
                if grev is not None:
                    is_left = (g_side == "left")
                    grev.set_transition_type(
                        Gtk.RevealerTransitionType.SLIDE_RIGHT if is_left else Gtk.RevealerTransitionType.SLIDE_LEFT
                    )
                    grev.set_halign(Gtk.Align.START if is_left else Gtk.Align.END)
            if g_open and not state["guide_vis"]:
                state["guide_vis"] = True
                state["guide_anim_gen"] += 1
                anim_gen = state["guide_anim_gen"]
                if state["guide_hide_timer"]:
                    try:
                        GLib.source_remove(state["guide_hide_timer"])
                    except Exception:
                        pass
                    state["guide_hide_timer"] = 0
                sm3 = poller.get_shell_metrics()
                dw3, mh3, dz3 = _compute_gtk3_drawer_geometry(
                    poller.get_ui_scale(),
                    shell_metrics=sm3,
                    guide_scale_pref=poller.get_guide_scale(),
                    guide_width_pref=poller.get_guide_width(),
                )
                if (dw3, mh3) != state["guide_size"]:
                    state["guide_size"] = (dw3, mh3)
                    guide_win.set_default_size(dw3, mh3)
                    guide_win.set_size_request(dw3, -1)
                    if gwv is not None:
                        gwv.set_size_request(dw3, -1)
                if dz3 != state["guide_zoom"]:
                    state["guide_zoom"] = dz3
                kb_name3 = plan_guide_layer_keyboard_mode(True)
                kb_mode3 = getattr(GtkLayerShell.KeyboardMode, kb_name3, GtkLayerShell.KeyboardMode.ON_DEMAND)
                GtkLayerShell.set_keyboard_mode(guide_win, kb_mode3)
                focus_delay3 = 270
                if grev is not None:
                    was_mapped = bool(guide_win.get_visible())
                    timing3 = plan_guide_reveal_timing(was_mapped=was_mapped)
                    focus_delay3 = timing3["post_reveal_focus_ms"]
                    if not was_mapped:
                        grev.set_transition_duration(0)
                        grev.set_reveal_child(False)
                        grev.set_transition_duration(timing3["duration_ms"])
                        guide_win.show_all()
                        def _begin_slide3(_gen=anim_gen, _dur=timing3["duration_ms"]):
                            if state["guide_anim_gen"] == _gen and state["guide_vis"] and grev is not None:
                                grev.set_transition_duration(_dur)
                                grev.set_reveal_child(True)
                            return False
                        GLib.timeout_add(timing3["delay_ms"], _begin_slide3)
                    else:
                        grev.set_transition_duration(timing3["duration_ms"])
                        grev.set_reveal_child(True)
                else:
                    guide_win.show_all()
                if gwv is not None:
                    try:
                        gwv.set_zoom_level(float(dz3 or LOCKED_GUIDE_SCALE))
                        gwv.run_javascript("window.__NATIVE_GUIDE_ZOOM__=true;" + _guide_metrics_js(dw3, mh3, dz3, sm3) + "window.__onGuideLayerShown && window.__onGuideLayerShown();", None, None, None)
                    except Exception:
                        pass
                    def _post_reveal_focus3(_gen=anim_gen):
                        if state["guide_anim_gen"] == _gen and state["guide_vis"] and gwv is not None:
                            try:
                                gwv.grab_focus()
                                gwv.run_javascript(
                                    "window.__NATIVE_GUIDE_ZOOM__=true;(window.__refreshGuideFocusRing ? window.__refreshGuideFocusRing() : (window.__onGuideLayerShown && window.__onGuideLayerShown()));",
                                    None, None, None,
                                )
                            except Exception:
                                pass
                        return False
                    GLib.timeout_add(focus_delay3, _post_reveal_focus3)
            elif g_open and state["guide_vis"]:
                sm3 = poller.get_shell_metrics()
                dw3, mh3, dz3 = _compute_gtk3_drawer_geometry(
                    poller.get_ui_scale(),
                    shell_metrics=sm3,
                    guide_scale_pref=poller.get_guide_scale(),
                    guide_width_pref=poller.get_guide_width(),
                )
                size_changed3 = (dw3, mh3) != state["guide_size"]
                zoom_changed3 = abs(float(dz3) - float(state["guide_zoom"] or LOCKED_GUIDE_SCALE)) >= 0.005
                if size_changed3:
                    state["guide_size"] = (dw3, mh3)
                    guide_win.set_default_size(dw3, mh3)
                    guide_win.set_size_request(dw3, -1)
                    if gwv is not None:
                        gwv.set_size_request(dw3, -1)
                if zoom_changed3:
                    state["guide_zoom"] = dz3
                if (size_changed3 or zoom_changed3) and gwv is not None:
                    try:
                        if zoom_changed3:
                            gwv.set_zoom_level(float(dz3))
                        gwv.run_javascript(_guide_metrics_js(dw3, mh3, dz3, sm3), None, None, None)
                    except Exception:
                        pass
            elif not g_open and state["guide_vis"]:
                state["guide_vis"] = False
                state["guide_anim_gen"] += 1
                anim_gen = state["guide_anim_gen"]
                if gwv is not None:
                    try:
                        gwv.run_javascript("window.__onGuideLayerHidden && window.__onGuideLayerHidden();", None, None, None)
                    except Exception:
                        pass
                kb_close_mode3 = getattr(
                    GtkLayerShell.KeyboardMode,
                    plan_guide_layer_keyboard_mode(False),
                    GtkLayerShell.KeyboardMode.NONE,
                )
                GtkLayerShell.set_keyboard_mode(guide_win, kb_close_mode3)
                if grev is not None:
                    grev.set_transition_duration(240)
                    grev.set_reveal_child(False)
                    def _finish_slide3(_gen=anim_gen):
                        if state["guide_anim_gen"] == _gen and not state["guide_vis"]:
                            state["guide_hide_timer"] = 0
                            guide_win.hide()
                        return False
                    state["guide_hide_timer"] = GLib.timeout_add(265, _finish_slide3)
                else:
                    guide_win.hide()
        return True

    print(
        f"[buildslate-de-overlay] GTK3 ready (layerShell={GtkLayerShell is not None}, guideWebKit={guide_win is not None})",
        file=sys.stderr,
        flush=True,
    )
    _refresh()
    GLib.timeout_add(180, _refresh)

    def _wake3():
        poller.wake()
        GLib.idle_add(lambda: (_refresh(), False)[1])
        return True

    def _quit3():
        poller.stop()
        Gtk.main_quit()
        return False

    for sig_num, cb in (
        (getattr(signal, "SIGUSR1", None), _wake3),
        (getattr(signal, "SIGUSR2", None), _wake3),
        (signal.SIGINT, _quit3),
        (signal.SIGTERM, _quit3),
    ):
        if sig_num is None:
            continue
        try:
            GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, sig_num, cb)
        except Exception:
            signal.signal(sig_num, lambda *_a, _cb=cb: _cb())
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
        perf, _g_open, _g_seq, osd_txt, _g_side = poller.snapshot()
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
    ap.add_argument("--backend", default="auto", choices=("auto", "gtk4-layer-shell", "gtk3-layer-shell", "gtk3-x11", "qt6-overlay", "gtk4-window"))
    args = ap.parse_args()

    caps = _probe_caps()
    backend = _select_backend(caps) if args.backend == "auto" else args.backend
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

    # If selected backend is GTK3 after GTK4 was already imported during _probe_caps, re-exec cleanly with --backend gtk3-layer-shell
    if backend == "gtk3-layer-shell" and "gi.repository.Gtk" in sys.modules:
        env = dict(os.environ)
        if "LD_PRELOAD" in env:
            parts = [p for p in env["LD_PRELOAD"].split(":") if p and "gtk4-layer-shell" not in p]
            if parts:
                env["LD_PRELOAD"] = ":".join(parts)
            else:
                env.pop("LD_PRELOAD", None)
        env["BUILDSLATE_OV_PRELOADED"] = "1"
        if api_token:
            env["BUILDSLATE_DE_API_TOKEN"] = api_token
        cmd = [sys.executable, os.path.abspath(__file__), "--url", args.url, "--backend", "gtk3-layer-shell"]
        if args.no_guide_layer:
            cmd.append("--no-guide-layer")
        os.execve(sys.executable, cmd, env)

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
