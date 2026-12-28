#!/usr/bin/env python3
"""
BuildSlateDE Native Desktop Shell Host (buildslate-de-shell.py)

Hosts the BuildSlateDE interface as a native, borderless Linux desktop shell surface
supporting:
  1. GTK 4 + WebKit 6.0 (Fedora 41/42 native default)
  2. GTK 3 + WebKit2 4.1 / 4.0
  3. PyQt6 WebEngine

v0.6.3 GPU Performance & Crash-Safe Design:
  - Hardware GPU compositing & DMA-BUF rendering are ENABLED by default
    (HardwareAccelerationPolicy.ALWAYS) for smooth 60-144 FPS scrolling & animations.
  - If the WebKit GPU web-process crashes within 6 seconds of launch, exits with
    code 43 so launcher.py automatically retries with --disable-dmabuf (never
    forcing software rendering upfront unless a real driver crash occurs).
  - Supports --probe to verify real WebKit/Qt availability before launching.
"""
import argparse
import json
import os
import signal
import sys
import time
from urllib.parse import urlparse


def _build_token_bootstrap_js(token: str) -> str:
    if not token:
        return ""
    return (
        "(function(){try{Object.defineProperty(window,'__BUILDSLATE_TOKEN__',"
        "{value:" + json.dumps(token) + ",configurable:true,writable:true});"
        "}catch(e){window.__BUILDSLATE_TOKEN__=" + json.dumps(token) + ";}})();"
    )


def _derive_reload_url(url: str, explicit_reload: str = "") -> str:
    if explicit_reload:
        return explicit_reload
    try:
        p = urlparse(url)
        if p.path == "/auth/launch" and p.scheme and p.netloc:
            return f"{p.scheme}://{p.netloc}/"
    except Exception:
        pass
    return url


def _plan_shell_raise_action(was_minimized: bool, currently_fullscreen: bool, want_fullscreen: bool, is_wayland: bool) -> dict:
    """Plan minimal GTK/Qt window state transitions on raise without inducing Wayland black flashes."""
    remap_wayland = bool(was_minimized and is_wayland)
    apply_fullscreen = bool(want_fullscreen and (was_minimized or not currently_fullscreen))
    return {
        "remap_wayland": remap_wayland,
        "apply_fullscreen": apply_fullscreen,
        "unminimize": bool(was_minimized or remap_wayland),
        "present": True,
    }


def _probe_webkit_gtk4() -> bool:
    try:
        import gi
        gi.require_version("Gtk", "4.0")
        gi.require_version("WebKit", "6.0")
        from gi.repository import Gtk, WebKit  # type: ignore  # noqa: F401
        return True
    except Exception:
        return False


def _probe_webkit_gtk3() -> bool:
    try:
        import gi
        for ver in ("4.1", "4.0"):
            try:
                gi.require_version("Gtk", "3.0")
                gi.require_version("WebKit2", ver)
                from gi.repository import Gtk, WebKit2  # type: ignore  # noqa: F401
                return True
            except Exception:
                continue
        return False
    except Exception:
        return False


def _probe_qtwebengine() -> bool:
    try:
        from PyQt6.QtWebEngineWidgets import QWebEngineView  # type: ignore  # noqa: F401
        from PyQt6.QtWidgets import QApplication  # type: ignore  # noqa: F401
        return True
    except Exception:
        return False


def run_webkit_gtk4(url: str, title: str, fullscreen: bool, dmabuf_disabled: bool, api_token: str = "", reload_url: str = "") -> int:
    try:
        import gi
        gi.require_version("Gtk", "4.0")
        gi.require_version("WebKit", "6.0")
        from gi.repository import Gdk, Gio, GLib, Gtk, WebKit  # type: ignore
    except Exception as e:
        print(f"[buildslate-de-shell] GTK4/WebKit6 unavailable: {e}", file=sys.stderr)
        return 42

    if not Gtk.init_check():
        print("[buildslate-de-shell] GTK4 display init_check() failed", file=sys.stderr)
        return 42

    started_at = time.monotonic()
    exit_code = [0]
    safe_reload_url = _derive_reload_url(url, reload_url)

    app = Gtk.Application(
        application_id="org.buildslatede.shell",
        flags=Gio.ApplicationFlags.NON_UNIQUE,
    )

    def on_activate(gtk_app):
        win = Gtk.ApplicationWindow(application=gtk_app, title=title)
        win.set_decorated(False)

        settings = WebKit.Settings()
        settings.set_enable_javascript(True)
        settings.set_enable_webgl(True)
        settings.set_enable_media_stream(True)
        settings.set_media_playback_requires_user_gesture(False)
        settings.set_enable_developer_extras(os.environ.get("COUCH_DE_DEVTOOLS") == "1")
        try:
            policy = (
                WebKit.HardwareAccelerationPolicy.ON_DEMAND
                if dmabuf_disabled
                else WebKit.HardwareAccelerationPolicy.ALWAYS
            )
            settings.set_hardware_acceleration_policy(policy)
        except Exception:
            pass

        ucm = WebKit.UserContentManager()
        boot_js = _build_token_bootstrap_js(api_token)
        if boot_js:
            try:
                script = WebKit.UserScript.new(
                    boot_js,
                    WebKit.UserContentInjectedFrames.TOP_FRAME,
                    WebKit.UserScriptInjectionTime.START,
                    ["http://127.0.0.1/*", "http://localhost/*"],
                    None,
                )
                ucm.add_script(script)
            except Exception as e:
                print(f"[buildslate-de-shell] WebKit6 token script warning: {e}", file=sys.stderr)

        webview = WebKit.WebView(settings=settings, user_content_manager=ucm)
        rgba = Gdk.RGBA()
        rgba.parse("#0c0e14")
        try:
            webview.set_background_color(rgba)
        except Exception:
            pass
        try:
            webview.set_zoom_level(1.0)
        except Exception:
            pass

        def on_crash(wv, reason):
            elapsed = time.monotonic() - started_at
            print(f"[buildslate-de-shell] WebKit6 web process terminated ({reason}) after {elapsed:.1f}s", file=sys.stderr)
            if not dmabuf_disabled and elapsed < 6.0:
                print("[buildslate-de-shell] Requesting automatic --disable-dmabuf fallback (rc=43)", file=sys.stderr)
                exit_code[0] = 43
                gtk_app.quit()
                return
            GLib.timeout_add(300, lambda: (wv.load_uri(safe_reload_url), False)[1])

        try:
            webview.connect("web-process-terminated", on_crash)
        except Exception:
            pass

        webview.load_uri(url)
        win.set_child(webview)
        win.set_title(title)
        if fullscreen:
            win.fullscreen()
        else:
            win.maximize()
        win.present()

        win_state = {"minimized": False, "fullscreen": bool(fullscreen)}
        is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))

        def _do_raise():
            was_min = bool(win_state["minimized"])
            cur_fs = bool(win_state["fullscreen"])
            plan = _plan_shell_raise_action(was_min, cur_fs, bool(fullscreen), is_wayland)
            win_state["minimized"] = False
            if plan["remap_wayland"]:
                win.set_visible(False)
                def _remap():
                    win.set_visible(True)
                    win.unminimize()
                    if plan["apply_fullscreen"]:
                        win.fullscreen()
                        win_state["fullscreen"] = True
                    elif not fullscreen:
                        win.maximize()
                    win.present()
                    return False
                GLib.timeout_add(16, _remap)
                return False
            if not win.get_visible():
                win.set_visible(True)
            if plan["unminimize"]:
                win.unminimize()
            if plan["apply_fullscreen"]:
                win.fullscreen()
                win_state["fullscreen"] = True
            elif not fullscreen and was_min:
                win.maximize()
            win.present()
            return False

        def _do_minimize():
            win_state["minimized"] = True
            win_state["fullscreen"] = False
            try:
                win.unfullscreen()
            except Exception:
                pass
            win.minimize()
            return False

        if hasattr(signal, "SIGUSR1"):
            signal.signal(signal.SIGUSR1, lambda *_: GLib.idle_add(_do_raise))
        if hasattr(signal, "SIGUSR2"):
            signal.signal(signal.SIGUSR2, lambda *_: GLib.idle_add(_do_minimize))

    app.connect("activate", on_activate)
    signal.signal(signal.SIGINT, lambda *_: app.quit())
    signal.signal(signal.SIGTERM, lambda *_: app.quit())
    rc = int(app.run([]))
    return exit_code[0] if exit_code[0] != 0 else rc


def run_webkit_gtk3(url: str, title: str, fullscreen: bool, dmabuf_disabled: bool, api_token: str = "", reload_url: str = "") -> int:
    try:
        import gi
        loaded = False
        for ver in ("4.1", "4.0"):
            try:
                gi.require_version("Gtk", "3.0")
                gi.require_version("WebKit2", ver)
                loaded = True
                break
            except ValueError:
                continue
        if not loaded:
            return 42
        from gi.repository import Gdk, GLib, Gtk, WebKit2  # type: ignore
    except Exception as e:
        print(f"[buildslate-de-shell] GTK3/WebKit2 unavailable: {e}", file=sys.stderr)
        return 42

    ok, _ = Gtk.init_check(sys.argv)
    if not ok:
        print("[buildslate-de-shell] GTK3 display init_check() failed", file=sys.stderr)
        return 42

    started_at = time.monotonic()
    exit_code = [0]
    safe_reload_url = _derive_reload_url(url, reload_url)

    win = Gtk.Window(title=title)
    win.set_role("buildslate-de-shell")
    try:
        win.set_wmclass("buildslate-de-shell", "BuildSlateDE")
    except Exception:
        pass
    win.set_decorated(False)
    win.set_app_paintable(True)

    rgba = Gdk.RGBA()
    rgba.parse("#0c0e14")
    try:
        win.override_background_color(Gtk.StateFlags.NORMAL, rgba)
    except Exception:
        pass

    settings = WebKit2.Settings()
    settings.set_enable_javascript(True)
    settings.set_enable_webgl(True)
    settings.set_enable_accelerated_2d_canvas(True)
    settings.set_enable_media_stream(True)
    settings.set_media_playback_requires_user_gesture(False)
    settings.set_enable_developer_extras(os.environ.get("COUCH_DE_DEVTOOLS") == "1")
    try:
        policy = (
            WebKit2.HardwareAccelerationPolicy.ON_DEMAND
            if dmabuf_disabled
            else WebKit2.HardwareAccelerationPolicy.ALWAYS
        )
        settings.set_hardware_acceleration_policy(policy)
    except Exception:
        pass

    ucm = WebKit2.UserContentManager()
    boot_js = _build_token_bootstrap_js(api_token)
    if boot_js:
        try:
            script = WebKit2.UserScript.new(
                boot_js,
                WebKit2.UserContentInjectedFrames.TOP_FRAME,
                WebKit2.UserScriptInjectionTime.START,
                ["http://127.0.0.1/*", "http://localhost/*"],
                None,
            )
            ucm.add_script(script)
        except Exception as e:
            print(f"[buildslate-de-shell] WebKit2 token script warning: {e}", file=sys.stderr)

    webview = WebKit2.WebView.new_with_user_content_manager(ucm)
    webview.set_settings(settings)
    webview.set_background_color(rgba)
    try:
        webview.set_zoom_level(1.0)
    except Exception:
        pass

    def on_crash(wv, reason):
        elapsed = time.monotonic() - started_at
        print(f"[buildslate-de-shell] WebKit2 web process terminated ({reason}) after {elapsed:.1f}s", file=sys.stderr)
        if not dmabuf_disabled and elapsed < 6.0:
            print("[buildslate-de-shell] Requesting automatic --disable-dmabuf fallback (rc=43)", file=sys.stderr)
            exit_code[0] = 43
            Gtk.main_quit()
            return
        GLib.timeout_add(300, lambda: (wv.load_uri(safe_reload_url), False)[1])

    try:
        webview.connect("web-process-terminated", on_crash)
    except Exception:
        pass

    webview.load_uri(url)
    win.add(webview)
    win.connect("destroy", Gtk.main_quit)

    signal.signal(signal.SIGINT, lambda *_: Gtk.main_quit())
    signal.signal(signal.SIGTERM, lambda *_: Gtk.main_quit())

    win.show_all()
    if fullscreen:
        win.fullscreen()
    else:
        win.maximize()

    win_state = {"minimized": False, "fullscreen": bool(fullscreen)}
    is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))

    def _do_raise_gtk3():
        was_min = bool(win_state["minimized"])
        cur_fs = bool(win_state["fullscreen"])
        plan = _plan_shell_raise_action(was_min, cur_fs, bool(fullscreen), is_wayland)
        win_state["minimized"] = False
        if plan["remap_wayland"]:
            win.hide()
            def _remap_gtk3():
                win.show_all()
                win.deiconify()
                win.set_keep_above(True)
                if plan["apply_fullscreen"]:
                    win.fullscreen()
                    win_state["fullscreen"] = True
                elif not fullscreen:
                    win.maximize()
                win.present()
                return False
            GLib.timeout_add(16, _remap_gtk3)
            return False
        if not win.get_visible():
            win.show_all()
        if plan["unminimize"]:
            win.deiconify()
        win.set_keep_above(True)
        if plan["apply_fullscreen"]:
            win.fullscreen()
            win_state["fullscreen"] = True
        elif not fullscreen and was_min:
            win.maximize()
        win.present()
        return False

    def _do_minimize_gtk3():
        win_state["minimized"] = True
        win_state["fullscreen"] = False
        try:
            win.set_keep_above(False)
            win.unfullscreen()
        except Exception:
            pass
        win.iconify()
        return False

    if hasattr(signal, "SIGUSR1"):
        signal.signal(signal.SIGUSR1, lambda *_: GLib.idle_add(_do_raise_gtk3))
    if hasattr(signal, "SIGUSR2"):
        signal.signal(signal.SIGUSR2, lambda *_: GLib.idle_add(_do_minimize_gtk3))

    Gtk.main()
    return exit_code[0]


def run_qtwebengine(url: str, title: str, fullscreen: bool, api_token: str = "") -> int:
    os.environ.setdefault("QT_ENABLE_HIGHDPI_SCALING", "1")
    os.environ.setdefault("QT_SCALE_FACTOR_ROUNDING_POLICY", "PassThrough")
    try:
        from PyQt6.QtCore import Qt, QTimer, QUrl  # type: ignore
        from PyQt6.QtGui import QColor  # type: ignore
        from PyQt6.QtWebEngineCore import QWebEngineScript, QWebEngineSettings  # type: ignore
        from PyQt6.QtWebEngineWidgets import QWebEngineView  # type: ignore
        from PyQt6.QtWidgets import QApplication  # type: ignore
    except Exception as e:
        print(f"[buildslate-de-shell] PyQt6 WebEngine unavailable: {e}", file=sys.stderr)
        return 42

    app = QApplication(sys.argv)
    app.setApplicationName("buildslate-de-shell")
    app.setDesktopFileName("org.buildslatede.shell")

    view = QWebEngineView()
    view.setWindowTitle(title)
    view.setWindowFlags(Qt.WindowType.FramelessWindowHint)
    view.page().setBackgroundColor(QColor("#0c0e14"))
    try:
        view.setZoomFactor(1.0)
    except Exception:
        pass
    s = view.settings()
    s.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
    s.setAttribute(QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True)
    s.setAttribute(QWebEngineSettings.WebAttribute.WebGLEnabled, True)
    s.setAttribute(QWebEngineSettings.WebAttribute.Accelerated2dCanvasEnabled, True)

    boot_js = _build_token_bootstrap_js(api_token)
    if boot_js:
        try:
            script = QWebEngineScript()
            script.setName("buildslate-session-token")
            script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
            script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
            script.setRunsOnSubFrames(False)
            script.setSourceCode(boot_js)
            view.page().profile().scripts().insert(script)
        except Exception as e:
            print(f"[buildslate-de-shell] Qt6 token script warning: {e}", file=sys.stderr)

    view.load(QUrl(url))

    if fullscreen:
        view.showFullScreen()
    else:
        view.showMaximized()

    pending_layer = [0]  # 1 = raise, 2 = minimize
    if hasattr(signal, "SIGUSR1"):
        signal.signal(signal.SIGUSR1, lambda *_: pending_layer.__setitem__(0, 1))
    if hasattr(signal, "SIGUSR2"):
        signal.signal(signal.SIGUSR2, lambda *_: pending_layer.__setitem__(0, 2))

    timer = QTimer()
    timer.setInterval(45)
    def _poll_layer():
        act = pending_layer[0]
        if act == 0:
            return
        pending_layer[0] = 0
        if act == 1:
            view.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, True)
            view.showFullScreen()
            view.raise_()
            view.activateWindow()
        elif act == 2:
            view.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, False)
            view.showMinimized()
    timer.timeout.connect(_poll_layer)
    timer.start()

    return int(app.exec())


def main() -> int:
    ap = argparse.ArgumentParser(description="BuildSlateDE Native Desktop Shell Host")
    ap.add_argument("url", nargs="?", default="http://127.0.0.1:8777/", help="Local BuildSlateDE backend URL")
    ap.add_argument("--reload-url", default="", help="Clean base URL used when recovering from a WebKit reload")
    ap.add_argument("--title", default="BuildSlateDE")
    ap.add_argument("--backend", default="auto", choices=("auto", "webkitgtk", "qtwebengine"))
    ap.add_argument("--windowed", action="store_true")
    ap.add_argument("--disable-dmabuf", action="store_true", help="Fallback mode disabling WebKit DMA-BUF GPU renderer")
    ap.add_argument("--probe", action="store_true", help="Exit 0 if a supported backend is importable, else 42")
    args = ap.parse_args()

    # Read per-session token from private launch env and immediately clear it so child processes never inherit it
    api_token = (os.environ.pop("BUILDSLATE_DE_API_TOKEN", "") or "").strip()

    dmabuf_disabled = bool(args.disable_dmabuf or os.environ.get("COUCH_DE_WEBKIT_NO_DMABUF") == "1")
    if dmabuf_disabled:
        os.environ["WEBKIT_DISABLE_DMABUF_RENDERER"] = "1"
    else:
        os.environ.pop("WEBKIT_DISABLE_DMABUF_RENDERER", None)

    if args.probe:
        if args.backend in ("auto", "webkitgtk") and (_probe_webkit_gtk4() or _probe_webkit_gtk3()):
            return 0
        if args.backend in ("auto", "qtwebengine") and _probe_qtwebengine():
            return 0
        return 42

    fullscreen = not args.windowed
    if args.backend in ("auto", "webkitgtk"):
        rc = run_webkit_gtk4(args.url, args.title, fullscreen, dmabuf_disabled, api_token=api_token, reload_url=args.reload_url)
        if rc != 42:
            return rc
        rc = run_webkit_gtk3(args.url, args.title, fullscreen, dmabuf_disabled, api_token=api_token, reload_url=args.reload_url)
        if rc != 42:
            return rc
    if args.backend in ("auto", "qtwebengine"):
        rc = run_qtwebengine(args.url, args.title, fullscreen, api_token=api_token)
        if rc != 42:
            return rc
    return 42


if __name__ == "__main__":
    sys.exit(main())
