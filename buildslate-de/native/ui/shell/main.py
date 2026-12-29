#!/usr/bin/env python3
"""PySide6 QML host for BuildSlateOS Native Home Shell (v0.9.25).

Connects directly to the launcher.py loopback HTTP backend (via
BUILDSLATE_BACKEND_URL + BUILDSLATE_SESSION_TOKEN) so the user's real games,
apps, artwork, dock pins, bumper tabs, visual/layout config, audio, Wi-Fi,
Bluetooth, live telemetry, running tasks, updates, and Switch Back to Web Shell
all work immediately with 1:1 visual parity to the Web UI.
"""

from __future__ import annotations

import faulthandler
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from collections import OrderedDict
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

try:
    faulthandler.enable(file=sys.stderr, all_threads=True)
except Exception:
    pass

NATIVE_ROOT = Path(__file__).resolve().parent.parent.parent
APP_ROOT = NATIVE_ROOT.parent
if str(NATIVE_ROOT) not in sys.path:
    sys.path.insert(0, str(NATIVE_ROOT))

from services.dock_svgs import parse_dock_svg_request, render_dock_svg
from services.library_client import (
    VALID_HUD_POSITIONS,
    VALID_THEMES,
    BackendClient,
    build_dock_items,
    build_dock_storefronts,
    build_tabs,
    deep_merge_dict,
    enrich_item_for_qml,
    extract_ui_tokens,
    filter_items_for_tab,
    interpret_update_status_payload,
    normalize_theme,
    parse_art_provider_request,
    plan_update_button_action,
    read_disk_launcher_version,
)
from services.self_check import run_self_check, summarize_results, to_dict_list
from services.sound_engine import SoundEngine, extract_audio_config
from services.ui_mode import (
    EXIT_SWITCH_TO_LEGACY,
    MODE_LEGACY,
    MODE_NATIVE,
    read_force_native,
    write_force_native,
    write_ui_mode,
)
from services.updater import check_for_updates, find_updater_script, parse_semver
from services.watchdog import clear_pending_update, read_pending_update
from version import LEGACY_BASELINE_VERSION, VERSION


def _normalize_volume_pct(raw: Any, fallback: int = 100) -> int:
    """Convert normalized 0.0..1.0 volume float (or 0..100 percentage) into 0..100 int."""
    if raw is None:
        return max(0, min(100, int(fallback)))
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return max(0, min(100, int(fallback)))
    if 0.0 <= val <= 1.5:
        return max(0, min(100, int(round(val * 100.0))))
    return max(0, min(100, int(round(val))))


def _find_overlay_binary() -> str | None:
    override = os.environ.get("BUILDSLATE_OVERLAY_HOST", "").strip()
    if override and os.path.isfile(override) and os.access(override, os.X_OK):
        return override
    for cand in (
        NATIVE_ROOT / "bin" / "buildslate-overlay-host",
        NATIVE_ROOT / "overlay-host" / "build" / "buildslate-overlay-host",
        Path("/opt/buildslate-de/native/bin/buildslate-overlay-host"),
        Path("/opt/buildslate-native/bin/buildslate-overlay-host"),
        Path("/usr/local/bin/buildslate-overlay-host"),
    ):
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    return shutil.which("buildslate-overlay-host")


def _find_legacy_launcher() -> Path | None:
    candidates = [APP_ROOT / "launcher.py"]
    env_home = os.environ.get("BUILDSLATE_DE_HOME", "").strip()
    if env_home:
        candidates.insert(0, Path(env_home) / "launcher.py")
    candidates.extend([
        Path("/opt/buildslate-de/launcher.py"),
        Path.home() / ".local" / "share" / "buildslate-de" / "launcher.py",
    ])
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def main() -> int:
    try:
        from PySide6.QtCore import Property, QObject, QRectF, QSize, QSocketNotifier, Qt, QTimer, QUrl, Signal, Slot
        from PySide6.QtGui import QGuiApplication, QImage, QPainter, QPainterPath
        from PySide6.QtQml import QQmlApplicationEngine
        from PySide6.QtQuick import QQuickImageProvider
    except ImportError as exc:
        print(
            "PySide6 is not installed. Run the BuildSlateDE updater or install python3-pyside6.",
            file=sys.stderr,
        )
        print(f"Import detail: {exc}", file=sys.stderr)
        return 1

    check_qml = "--check-qml" in sys.argv[1:]
    qt_argv = [sys.argv[0]] + [a for a in sys.argv[1:] if a != "--check-qml"]
    app = QGuiApplication(qt_argv)
    app.setApplicationName("BuildSlateOS Native")
    app.setApplicationVersion(VERSION)
    try:
        app.setDesktopFileName("org.buildslatede.shell")
    except Exception:
        pass

    client = BackendClient()
    sound_engine = SoundEngine()

    class ArtImageProvider(QQuickImageProvider):
        """Fetches & antialiased-masks artwork (circle dock icons, rounded 2:3 cards, raw heroes/logos)."""

        def __init__(self) -> None:
            super().__init__(QQuickImageProvider.ImageType.Image)
            self._cache: "OrderedDict[str, QImage]" = OrderedDict()
            self._cache_lock = threading.Lock()
            self._max_cache = 256

        def _mask_circle(self, src: QImage, dim: int = 136) -> QImage:
            scaled = src.scaled(
                dim,
                dim,
                Qt.AspectRatioMode.KeepAspectRatioByExpanding,
                Qt.TransformationMode.SmoothTransformation,
            )
            x0 = max(0, (scaled.width() - dim) // 2)
            y0 = max(0, (scaled.height() - dim) // 2)
            cropped = scaled.copy(x0, y0, dim, dim)

            out = QImage(dim, dim, QImage.Format.Format_ARGB32_Premultiplied)
            out.fill(Qt.GlobalColor.transparent)
            painter = QPainter(out)
            painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
            painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
            path = QPainterPath()
            path.addEllipse(QRectF(0.0, 0.0, float(dim), float(dim)))
            painter.setClipPath(path)
            painter.drawImage(0, 0, cropped)
            painter.end()
            return out

        def _mask_rounded(self, src: QImage, radius_px: int = 16, tw: int = 460, th: int = 688) -> QImage:
            scaled = src.scaled(
                tw,
                th,
                Qt.AspectRatioMode.KeepAspectRatioByExpanding,
                Qt.TransformationMode.SmoothTransformation,
            )
            x0 = max(0, (scaled.width() - tw) // 2)
            y0 = max(0, (scaled.height() - th) // 2)
            cropped = scaled.copy(x0, y0, tw, th)

            out = QImage(tw, th, QImage.Format.Format_ARGB32_Premultiplied)
            out.fill(Qt.GlobalColor.transparent)
            painter = QPainter(out)
            painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
            painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
            r2 = float(max(0, min(64, radius_px)) * 2)
            path = QPainterPath()
            path.addRoundedRect(QRectF(0.0, 0.0, float(tw), float(th)), r2, r2)
            painter.setClipPath(path)
            painter.drawImage(0, 0, cropped)
            painter.end()
            return out

        def _render_svg_image(self, svg_text: str, dim: int = 96) -> QImage:
            raw_bytes = svg_text.encode("utf-8")
            try:
                from PySide6.QtCore import QByteArray
                from PySide6.QtSvg import QSvgRenderer

                renderer = QSvgRenderer(QByteArray(raw_bytes))
                if renderer.isValid():
                    out = QImage(dim, dim, QImage.Format.Format_ARGB32_Premultiplied)
                    out.fill(Qt.GlobalColor.transparent)
                    painter = QPainter(out)
                    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
                    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
                    vb = renderer.viewBoxF()
                    if vb.width() > 0 and vb.height() > 0:
                        scale = min(float(dim) / vb.width(), float(dim) / vb.height())
                        tw = vb.width() * scale
                        th = vb.height() * scale
                        rx = (float(dim) - tw) * 0.5
                        ry = (float(dim) - th) * 0.5
                        renderer.render(painter, QRectF(rx, ry, tw, th))
                    else:
                        renderer.render(painter, QRectF(0.0, 0.0, float(dim), float(dim)))
                    painter.end()
                    return out
            except Exception:
                pass
            img = QImage.fromData(raw_bytes, "SVG")
            if not img.isNull():
                return img.scaled(
                    QSize(dim, dim),
                    Qt.AspectRatioMode.KeepAspectRatio,
                    Qt.TransformationMode.SmoothTransformation,
                )
            return QImage()

        def requestImage(self, img_id: str, size, requestedSize):  # noqa: N802
            req_w = requestedSize.width() if (requestedSize and requestedSize.isValid()) else 0
            req_h = requestedSize.height() if (requestedSize and requestedSize.isValid()) else 0
            cache_key = f"{img_id}|{req_w}x{req_h}"

            with self._cache_lock:
                cached = self._cache.get(cache_key)
                if cached is not None:
                    self._cache.move_to_end(cache_key)
                    return cached

            dock_req = parse_dock_svg_request(img_id)
            if dock_req is not None:
                icon_name, c1, c2 = dock_req
                svg_text = render_dock_svg(icon_name, accent=c1, accent2=c2)
                if not svg_text:
                    return QImage()
                dim = max(80, min(256, max(req_w, req_h) if (req_w > 0 or req_h > 0) else 96))
                out_img = self._render_svg_image(svg_text, dim=dim)
                if not out_img.isNull():
                    with self._cache_lock:
                        self._cache[cache_key] = out_img
                        self._cache.move_to_end(cache_key)
                        while len(self._cache) > self._max_cache:
                            self._cache.popitem(last=False)
                return out_img

            mode, radius_px, _ = parse_art_provider_request(img_id)
            raw = client.fetch_art_bytes(img_id)
            if not raw:
                return QImage()
            img = QImage.fromData(raw)
            if img.isNull():
                return QImage()

            if mode == "circle":
                dim = max(136, req_w, req_h) if (req_w > 0 or req_h > 0) else 136
                dim = min(256, dim)
                out_img = self._mask_circle(img, dim=dim)
            elif mode == "round":
                out_img = self._mask_rounded(img, radius_px=radius_px, tw=460, th=688)
            else:
                out_img = img
                if requestedSize and requestedSize.isValid() and (req_w > 0 or req_h > 0):
                    out_img = img.scaled(
                        QSize(max(1, req_w), max(1, req_h)),
                        Qt.AspectRatioMode.KeepAspectRatio,
                        Qt.TransformationMode.SmoothTransformation,
                    )

            with self._cache_lock:
                self._cache[cache_key] = out_img
                self._cache.move_to_end(cache_key)
                while len(self._cache) > self._max_cache:
                    self._cache.popitem(last=False)
            return out_img

    class ShellBridge(QObject):
        libraryChanged = Signal()
        visibleItemsChanged = Signal()
        tabsChanged = Signal()
        dockChanged = Signal()
        themeChanged = Signal()
        clockChanged = Signal()
        quickStatusChanged = Signal()
        launchStatusChanged = Signal()
        telemetryChanged = Signal()
        checksChanged = Signal()
        statusChanged = Signal()
        alertsChanged = Signal()
        updateStateChanged = Signal()
        detailsInfoChanged = Signal()
        audioConfigChanged = Signal()
        backupCountChanged = Signal()
        launchOverlayChanged = Signal()
        appAudioChanged = Signal()
        optionsDataChanged = Signal()
        systemMetaChanged = Signal()
        guideToggleRequested = Signal()
        guideStateSyncRequested = Signal(bool, bool)
        windowRaiseRequested = Signal()
        windowMinimizeRequested = Signal()
        inputAction = Signal(str)
        volumeOsdRequested = Signal(str, int, bool)

        _statusFromThread = Signal(str)
        _libraryFromThread = Signal(dict)
        _quickStatusFromThread = Signal(dict)
        _launchStatusFromThread = Signal(dict, list)
        _telemetryFromThread = Signal(bool, str, bool, dict)
        _updateStateFromThread = Signal(bool, bool, bool, str, str, int, str)
        _detailsInfoFromThread = Signal(dict)
        _backupCountFromThread = Signal(int)
        _launchOverlayFromThread = Signal(bool, str)
        _appAudioFromThread = Signal(list)
        _optionsDataFromThread = Signal(str, object)
        _systemMetaFromThread = Signal(str, str)
        _padActionFromThread = Signal(str)
        _guideSyncFromThread = Signal(bool, bool)
        _restartFallbackFromThread = Signal(int)

        def __init__(self, offline_check: bool = False) -> None:
            super().__init__()
            self._offline_check = bool(offline_check)
            self._statusFromThread.connect(self._set_status)
            self._libraryFromThread.connect(self._apply_library_payload)
            self._quickStatusFromThread.connect(self._apply_quick_status)
            self._launchStatusFromThread.connect(self._apply_launch_status)
            self._telemetryFromThread.connect(self._apply_telemetry)
            self._updateStateFromThread.connect(self._apply_update_state)
            self._detailsInfoFromThread.connect(self._apply_details_info)
            self._backupCountFromThread.connect(self._apply_backup_count)
            self._launchOverlayFromThread.connect(self._apply_launch_overlay)
            self._appAudioFromThread.connect(self._apply_app_audio)
            self._optionsDataFromThread.connect(self._apply_options_data)
            self._systemMetaFromThread.connect(self._apply_system_meta)
            self._padActionFromThread.connect(self.inputAction.emit)
            self._guideSyncFromThread.connect(self._emit_guide_sync)
            self._restartFallbackFromThread.connect(self._schedule_restart_fallback)

            self._raw_items: List[Dict[str, Any]] = []
            self._ui_cfg: Dict[str, Any] = {}
            self._ui_tokens: Dict[str, Any] = extract_ui_tokens({})
            self._tabs: List[Dict[str, Any]] = [{"id": "recent", "label": "Recent", "count": 0}]
            self._active_tab_index = 0
            self._visible_items: List[Dict[str, Any]] = []
            self._dock_items: List[Dict[str, Any]] = []
            self._dock_storefronts: List[Dict[str, str]] = []
            self._running_ids: set = set()
            self._running_tasks: List[Dict[str, Any]] = []
            self._library_loading = True
            self._theme_name = "dark"
            self._guide_side = "right"
            self._guide_width = 380

            # Guide sync tracking (prevents double-toggle / state drift with backend)
            self._last_guide_seq = -1
            self._last_guide_sync_ts = 0.0
            self._guide_open_known = False
            self._evdev_keyboard_active = False

            # Live quick status & real telemetry
            self._volume = 100
            self._muted = False
            self._mic_muted = False
            self._volume_osd_ready = False
            self._last_volume_seq = -1
            self._wifi_available = False
            self._wifi_enabled = False
            self._bt_available = False
            self._bt_enabled = False
            self._surfshark_available = False
            self._surfshark_enabled = False
            self._touchpad_enabled = True
            self._brightness_pct = 85
            self._game_mode_enabled = False
            self._night_light_enabled = False
            self._stay_awake_enabled = False
            self._airplane_enabled = False
            self._dnd_enabled = False
            self._fps_hud_enabled = False
            self._audio_config: Dict[str, Any] = extract_audio_config({})
            self._details_info: Dict[str, Any] = {}
            self._backup_count = 0
            self._force_native = bool(read_force_native())
            self._previous_version = ""
            self._update_repo = "LocalEClown/BuildSlateOS-rebuild"
            self._launch_overlay_open = False
            self._launch_overlay_item: Dict[str, Any] = {}
            self._launch_overlay_status = "Launching…"
            self._app_audio_streams: List[Dict[str, Any]] = []
            self._sgdb_results: List[Dict[str, Any]] = []
            self._sgdb_assets: List[Dict[str, Any]] = []
            self._sgdb_status = ""
            self._theme_candidates: List[Dict[str, Any]] = []
            self._proton_tools: List[Dict[str, Any]] = []
            self._proton_assigned: Dict[str, str] = {}
            self._performance_pill_text = ""
            self._perf_metrics: Dict[str, Any] = {
                "fps": "--",
                "frameTimeMs": "--",
                "cpuPct": "--",
                "cpuTempC": "",
                "gpuPct": "--",
                "gpuTempC": "",
                "ramUsedGb": "--",
                "ramTotalGb": "",
                "ramPct": 0,
            }
            self._gamepad_connected = False
            self._app_running = False
            self._running_title = ""

            # Clock
            self._clock_text = ""
            self._date_text = ""
            self._update_clock()

            # Diagnostics (secondary optional view)
            self._checks: List[Dict[str, str]] = []
            self._summary: Dict[str, int] = {"PASS": 0, "WARN": 0, "FAIL": 0, "UNSURE": 0}

            # Status / toast + Alerts history
            self._status_message = ""
            self._alerts: List[Dict[str, str]] = []
            self._toast_timer = QTimer(self)
            self._toast_timer.setSingleShot(True)
            self._toast_timer.timeout.connect(self._clear_toast)

            # Update state
            self._update_busy = False
            self._update_available = False
            self._update_restart_pending = False
            self._latest_version = ""
            self._update_button_label = "Check for Updates"
            self._update_progress_pct = 0
            self._update_status_text = ""
            self._pending_update_meta: Dict[str, Any] = {}

            # SSE stop handle
            self._stop_event = threading.Event()
            self._volume_poll_inflight = False

            if not self._offline_check:
                self._clock_timer = QTimer(self)
                self._clock_timer.timeout.connect(self._update_clock)
                self._clock_timer.start(10000)

                self._poll_timer = QTimer(self)
                self._poll_timer.timeout.connect(self._poll_system_async)
                self._poll_timer.start(3000)

                # Fast lightweight volume watcher so hardware/remote volume presses show the OSD immediately
                self._volume_poll_timer = QTimer(self)
                self._volume_poll_timer.timeout.connect(self._poll_volume_async)
                self._volume_poll_timer.start(180)

                self.refreshLibrary()
                if client.configured:
                    self._poll_system_async()
                    self._start_input_sse()

        def shutdown(self) -> None:
            self._stop_event.set()
            if hasattr(self, "_volume_poll_timer"):
                self._volume_poll_timer.stop()

        # ---------------- Properties ----------------
        @Property(str, constant=True)
        def version(self) -> str:
            return VERSION

        @Property(str, constant=True)
        def legacyVersion(self) -> str:
            return LEGACY_BASELINE_VERSION

        @Property(bool, constant=True)
        def backendConnected(self) -> bool:
            return client.configured

        @Property(bool, notify=libraryChanged)
        def libraryLoading(self) -> bool:
            return self._library_loading

        @Property(list, notify=tabsChanged)
        def tabs(self) -> List[Dict[str, Any]]:
            return self._tabs

        @Property(int, notify=tabsChanged)
        def activeTabIndex(self) -> int:
            return self._active_tab_index

        @Property(list, notify=visibleItemsChanged)
        def visibleItems(self) -> List[Dict[str, Any]]:
            return self._visible_items

        @Property(list, notify=dockChanged)
        def dockItems(self) -> List[Dict[str, Any]]:
            return self._dock_items

        @Property(list, notify=dockChanged)
        def dockStorefronts(self) -> List[Dict[str, str]]:
            return self._dock_storefronts

        @Property(str, notify=themeChanged)
        def themeName(self) -> str:
            return self._theme_name

        @Property(str, notify=themeChanged)
        def guideSide(self) -> str:
            return self._guide_side

        @Property(int, notify=themeChanged)
        def guideWidth(self) -> int:
            return self._guide_width

        @Property(dict, notify=themeChanged)
        def uiTokens(self) -> Dict[str, Any]:
            return self._ui_tokens

        @Property(str, notify=clockChanged)
        def clockText(self) -> str:
            return self._clock_text

        @Property(str, notify=clockChanged)
        def dateText(self) -> str:
            return self._date_text

        @Property(int, notify=quickStatusChanged)
        def volume(self) -> int:
            return self._volume

        @Property(bool, notify=quickStatusChanged)
        def muted(self) -> bool:
            return self._muted

        @Property(bool, notify=quickStatusChanged)
        def wifiAvailable(self) -> bool:
            return self._wifi_available

        @Property(bool, notify=quickStatusChanged)
        def wifiEnabled(self) -> bool:
            return self._wifi_enabled

        @Property(bool, notify=quickStatusChanged)
        def bluetoothAvailable(self) -> bool:
            return self._bt_available

        @Property(bool, notify=quickStatusChanged)
        def bluetoothEnabled(self) -> bool:
            return self._bt_enabled

        @Property(bool, notify=quickStatusChanged)
        def gameModeEnabled(self) -> bool:
            return self._game_mode_enabled

        @Property(bool, notify=telemetryChanged)
        def fpsHudEnabled(self) -> bool:
            return self._fps_hud_enabled

        @Property(str, notify=telemetryChanged)
        def performancePillText(self) -> str:
            return self._performance_pill_text

        @Property(dict, notify=telemetryChanged)
        def perfMetrics(self) -> Dict[str, Any]:
            return self._perf_metrics

        @Property(bool, notify=telemetryChanged)
        def gamepadConnected(self) -> bool:
            return self._gamepad_connected

        @Property(bool, notify=launchStatusChanged)
        def appRunning(self) -> bool:
            return self._app_running

        @Property(str, notify=launchStatusChanged)
        def runningTitle(self) -> str:
            return self._running_title

        @Property(list, notify=launchStatusChanged)
        def runningTasks(self) -> List[Dict[str, Any]]:
            return self._running_tasks

        @Property(list, notify=checksChanged)
        def checks(self) -> List[Dict[str, str]]:
            return self._checks

        @Property(dict, notify=checksChanged)
        def summary(self) -> Dict[str, int]:
            return self._summary

        @Property(str, notify=statusChanged)
        def statusMessage(self) -> str:
            return self._status_message

        @Property(list, notify=alertsChanged)
        def alerts(self) -> List[Dict[str, str]]:
            return self._alerts

        @Property(bool, notify=updateStateChanged)
        def updateBusy(self) -> bool:
            return self._update_busy

        @Property(bool, notify=updateStateChanged)
        def updateAvailable(self) -> bool:
            return self._update_available

        @Property(str, notify=updateStateChanged)
        def updateButtonLabel(self) -> str:
            return self._update_button_label

        @Property(dict, notify=audioConfigChanged)
        def audioConfig(self) -> Dict[str, Any]:
            return self._audio_config

        @Property(bool, notify=audioConfigChanged)
        def musicEnabled(self) -> bool:
            return bool(self._audio_config.get("enableMusic", True))

        @Property(int, notify=audioConfigChanged)
        def musicVolume(self) -> int:
            return int(round(float(self._audio_config.get("musicVolume", 0.35)) * 100))

        @Property(int, notify=audioConfigChanged)
        def sfxVolume(self) -> int:
            return int(round(float(self._audio_config.get("sfxVolume", 0.55)) * 100))

        @Property(str, notify=audioConfigChanged)
        def splashStyle(self) -> str:
            return str(self._audio_config.get("splashStyle") or "bloom")

        @Property(bool, notify=quickStatusChanged)
        def micMuted(self) -> bool:
            return self._mic_muted

        @Property(bool, notify=quickStatusChanged)
        def nightLightEnabled(self) -> bool:
            return self._night_light_enabled

        @Property(bool, notify=quickStatusChanged)
        def stayAwakeEnabled(self) -> bool:
            return self._stay_awake_enabled

        @Property(bool, notify=quickStatusChanged)
        def airplaneEnabled(self) -> bool:
            return self._airplane_enabled

        @Property(bool, notify=quickStatusChanged)
        def dndEnabled(self) -> bool:
            return self._dnd_enabled

        @Property(bool, notify=quickStatusChanged)
        def surfsharkAvailable(self) -> bool:
            return self._surfshark_available

        @Property(bool, notify=quickStatusChanged)
        def surfsharkEnabled(self) -> bool:
            return self._surfshark_enabled

        @Property(bool, notify=quickStatusChanged)
        def touchpadEnabled(self) -> bool:
            return self._touchpad_enabled

        @Property(int, notify=quickStatusChanged)
        def brightnessPct(self) -> int:
            return self._brightness_pct

        @Property(dict, notify=detailsInfoChanged)
        def detailsInfo(self) -> Dict[str, Any]:
            return self._details_info

        @Property(int, notify=backupCountChanged)
        def backupCount(self) -> int:
            return self._backup_count

        @Property(bool, notify=launchOverlayChanged)
        def launchOverlayOpen(self) -> bool:
            return self._launch_overlay_open

        @Property(dict, notify=launchOverlayChanged)
        def launchOverlayItem(self) -> Dict[str, Any]:
            return self._launch_overlay_item

        @Property(str, notify=launchOverlayChanged)
        def launchOverlayStatus(self) -> str:
            return self._launch_overlay_status

        @Property(int, notify=updateStateChanged)
        def updateProgressPct(self) -> int:
            return self._update_progress_pct

        @Property(str, notify=updateStateChanged)
        def updateStatusText(self) -> str:
            return self._update_status_text

        @Property(bool, notify=launchStatusChanged)
        def evdevKeyboardActive(self) -> bool:
            return self._evdev_keyboard_active

        @Property(bool, notify=themeChanged)
        def mangohudEnabled(self) -> bool:
            return bool(self._ui_tokens.get("perfHudMangohud", False))

        @Property(str, notify=themeChanged)
        def perfHudPosition(self) -> str:
            return str(self._ui_tokens.get("perfHudPosition") or "top-right")

        @Property(str, notify=themeChanged)
        def perfHudLevelName(self) -> str:
            return str(self._ui_tokens.get("perfHudLevelName") or "compact")

        @Property(str, notify=themeChanged)
        def backPaddleMode(self) -> str:
            return str(self._ui_tokens.get("backPaddleMode") or "hold")

        @Property(int, notify=themeChanged)
        def quickGridCols(self) -> int:
            return int(self._ui_tokens.get("quickGridCols") or 4)

        @Property(list, notify=themeChanged)
        def quickHiddenTiles(self) -> List[str]:
            return list(self._ui_tokens.get("quickHiddenTiles") or [])

        @Property(list, notify=appAudioChanged)
        def appAudioStreams(self) -> List[Dict[str, Any]]:
            return self._app_audio_streams

        @Property(list, notify=optionsDataChanged)
        def sgdbSearchResults(self) -> List[Dict[str, Any]]:
            return self._sgdb_results

        @Property(list, notify=optionsDataChanged)
        def sgdbAssets(self) -> List[Dict[str, Any]]:
            return self._sgdb_assets

        @Property(str, notify=optionsDataChanged)
        def sgdbStatus(self) -> str:
            return self._sgdb_status

        @Property(list, notify=optionsDataChanged)
        def themeCandidates(self) -> List[Dict[str, Any]]:
            return self._theme_candidates

        @Property(list, notify=optionsDataChanged)
        def protonTools(self) -> List[Dict[str, Any]]:
            return self._proton_tools

        @Property(dict, notify=optionsDataChanged)
        def protonAssigned(self) -> Dict[str, str]:
            return self._proton_assigned

        @Property(bool, notify=systemMetaChanged)
        def forceNative(self) -> bool:
            return self._force_native

        @Property(str, notify=systemMetaChanged)
        def previousVersion(self) -> str:
            return self._previous_version

        @Property(str, notify=systemMetaChanged)
        def updateRepo(self) -> str:
            return self._update_repo

        # ---------------- Internal Helpers ----------------
        def _record_alert(self, msg: str) -> None:
            clean = str(msg or "").strip()
            if not clean:
                return
            stamp = datetime.now().strftime("%I:%M %p").lstrip("0")
            self._alerts.insert(0, {"title": clean, "time": stamp})
            if len(self._alerts) > 25:
                self._alerts = self._alerts[:25]
            self.alertsChanged.emit()

        def _set_status(self, msg: str, auto_clear_ms: int = 4500) -> None:
            self._status_message = msg
            self.statusChanged.emit()
            if msg:
                self._record_alert(msg)
                if auto_clear_ms > 0:
                    self._toast_timer.start(auto_clear_ms)

        def _clear_toast(self) -> None:
            if not self._update_busy and self._status_message:
                self._status_message = ""
                self.statusChanged.emit()

        def _emit_guide_sync(self, is_open: bool, open_settings: bool) -> None:
            self._guide_open_known = bool(is_open)
            if self._guide_open_known:
                self.windowRaiseRequested.emit()
            self.guideStateSyncRequested.emit(bool(is_open), bool(open_settings))

        def _update_clock(self) -> None:
            now = datetime.now()
            use_24h = bool(self._ui_tokens.get("clock24h", False))
            self._clock_text = now.strftime("%H:%M") if use_24h else now.strftime("%I:%M %p").lstrip("0")
            self._date_text = now.strftime("%a, %b %-d") if sys.platform != "win32" else now.strftime("%a, %b %d")
            self.clockChanged.emit()

        def _sync_ui_tokens(self) -> None:
            self._ui_tokens = extract_ui_tokens(self._ui_cfg)
            self._theme_name = str(self._ui_tokens["theme"])
            self._guide_side = str(self._ui_tokens["guideSide"])
            self._guide_width = int(self._ui_tokens["guideWidth"])
            self._fps_hud_enabled = bool(self._ui_tokens["perfHudEnabled"])
            self._audio_config = sound_engine.update_config(self._ui_cfg)
            self.themeChanged.emit()
            self.audioConfigChanged.emit()
            self.telemetryChanged.emit()
            self._update_clock()

        def _apply_details_info(self, info: Dict[str, Any]) -> None:
            self._details_info = dict(info) if isinstance(info, dict) else {}
            self.detailsInfoChanged.emit()

        def _apply_backup_count(self, count: int) -> None:
            self._backup_count = max(0, int(count))
            self.backupCountChanged.emit()

        def _apply_system_meta(self, prev_ver: str, repo: str) -> None:
            self._previous_version = str(prev_ver or "").strip()
            if repo:
                self._update_repo = str(repo).strip()
            self.systemMetaChanged.emit()

        def _apply_launch_overlay(self, is_open: bool, status_text: str) -> None:
            self._launch_overlay_open = bool(is_open)
            if status_text:
                self._launch_overlay_status = str(status_text)
            self.launchOverlayChanged.emit()

        def _rebuild_views(self) -> None:
            prev_tab_id = ""
            if 0 <= self._active_tab_index < len(self._tabs):
                prev_tab_id = str(self._tabs[self._active_tab_index].get("id") or "")

            self._tabs = build_tabs(self._raw_items, self._ui_cfg)
            new_idx = 0
            for idx, tab in enumerate(self._tabs):
                if tab.get("id") == prev_tab_id:
                    new_idx = idx
                    break
            self._active_tab_index = new_idx
            self.tabsChanged.emit()

            cur_tab_id = str(self._tabs[self._active_tab_index].get("id") or "recent")
            filtered = filter_items_for_tab(self._raw_items, cur_tab_id, self._ui_cfg)
            self._visible_items = [
                enrich_item_for_qml(it, self._ui_cfg, self._running_ids, use_art_provider=client.configured)
                for it in filtered
            ]
            self.visibleItemsChanged.emit()

            dock_raw = build_dock_items(self._raw_items, self._ui_cfg)
            self._dock_items = [
                enrich_item_for_qml(it, self._ui_cfg, self._running_ids, use_art_provider=client.configured)
                for it in dock_raw
            ]
            self._dock_storefronts = build_dock_storefronts(self._ui_cfg)
            self.dockChanged.emit()

        def _apply_library_payload(self, data: Dict[str, Any]) -> None:
            self._library_loading = False
            games = data.get("games")
            self._raw_items = [g for g in games if isinstance(g, dict)] if isinstance(games, list) else []
            ui = data.get("ui")
            if isinstance(ui, dict):
                self._ui_cfg = ui
                self._sync_ui_tokens()
            self._rebuild_views()
            self.libraryChanged.emit()
            if client.configured:
                def _load_meta() -> None:
                    self._backupCountFromThread.emit(len(client.list_backups()))
                    rb = client.fetch_rollback_status()
                    prev_v = str(rb.get("previousVersion") or "").strip()
                    uc = client.fetch_update_config()
                    repo = str(uc.get("repo") or "LocalEClown/BuildSlateOS-rebuild").strip()
                    self._systemMetaFromThread.emit(prev_v, repo)

                threading.Thread(
                    target=_load_meta,
                    daemon=True,
                    name="native-backups-count",
                ).start()

        def _apply_quick_status(self, st: Dict[str, Any]) -> None:
            if not isinstance(st, dict) or st.get("ok") is False:
                return
            prev_vol = self._volume
            prev_muted = self._muted
            if "volumePct" in st or "volume" in st:
                try:
                    if st.get("volumePct") is not None:
                        self._volume = max(0, min(100, int(round(float(st.get("volumePct"))))))
                    else:
                        self._volume = _normalize_volume_pct(st.get("volume"), self._volume)
                except (TypeError, ValueError):
                    pass
            if "muted" in st:
                self._muted = bool(st.get("muted"))
            seq_changed = False
            if "volumeSeq" in st:
                try:
                    vseq = int(st.get("volumeSeq"))
                    if self._last_volume_seq >= 0 and vseq > self._last_volume_seq:
                        seq_changed = True
                    self._last_volume_seq = max(self._last_volume_seq, vseq)
                except (TypeError, ValueError):
                    pass
            if self._volume_osd_ready and (seq_changed or self._volume != prev_vol or self._muted != prev_muted):
                lbl = "Master Volume (Muted)" if self._muted else "Master Volume"
                self.volumeOsdRequested.emit(lbl, self._volume, self._muted)
            if "volumePct" in st or "volume" in st or "muted" in st:
                self._volume_osd_ready = True
            if "micMuted" in st:
                self._mic_muted = bool(st.get("micMuted"))
            if "wifiAvailable" in st:
                self._wifi_available = bool(st.get("wifiAvailable"))
            if "wifiEnabled" in st or "wifiOn" in st:
                self._wifi_enabled = bool(st.get("wifiOn", st.get("wifiEnabled")))
            if "bluetoothAvailable" in st:
                self._bt_available = bool(st.get("bluetoothAvailable"))
            if "bluetoothEnabled" in st or "bluetoothOn" in st:
                self._bt_enabled = bool(st.get("bluetoothOn", st.get("bluetoothEnabled")))
            if "surfsharkAvailable" in st or "surfsharkInstalled" in st:
                self._surfshark_available = bool(st.get("surfsharkAvailable", st.get("surfsharkInstalled")))
            if "surfsharkEnabled" in st or "surfsharkOn" in st:
                self._surfshark_enabled = bool(st.get("surfsharkOn", st.get("surfsharkEnabled")))
            if "touchpadEnabled" in st:
                self._touchpad_enabled = bool(st.get("touchpadEnabled"))
            if "brightness" in st:
                try:
                    self._brightness_pct = max(0, min(100, int(round(float(st.get("brightness"))))))
                except (TypeError, ValueError):
                    pass
            if "gameModeEnabled" in st or "gameModeOn" in st:
                self._game_mode_enabled = bool(st.get("gameModeOn", st.get("gameModeEnabled")))
            if "nightLightEnabled" in st or "nightLightOn" in st:
                self._night_light_enabled = bool(st.get("nightLightOn", st.get("nightLightEnabled")))
            if "stayAwakeEnabled" in st or "stayAwakeOn" in st:
                self._stay_awake_enabled = bool(st.get("stayAwakeOn", st.get("stayAwakeEnabled")))
            if "airplaneModeEnabled" in st or "airplaneOn" in st:
                self._airplane_enabled = bool(st.get("airplaneOn", st.get("airplaneModeEnabled")))
            if "dndEnabled" in st or "dndOn" in st:
                self._dnd_enabled = bool(st.get("dndOn", st.get("dndEnabled")))
            if "fpsHudEnabled" in st:
                self._fps_hud_enabled = bool(st.get("fpsHudEnabled"))
                self.telemetryChanged.emit()
            self.quickStatusChanged.emit()

        def _apply_telemetry(self, enabled: bool, pill_text: str, pad_connected: bool, metrics: Dict[str, Any]) -> None:
            self._fps_hud_enabled = enabled
            self._performance_pill_text = pill_text
            self._gamepad_connected = pad_connected
            if metrics:
                self._perf_metrics = metrics
            self.telemetryChanged.emit()

        def _apply_app_audio(self, streams: List[Dict[str, Any]]) -> None:
            self._app_audio_streams = [s for s in streams if isinstance(s, dict)] if isinstance(streams, list) else []
            self.appAudioChanged.emit()

        def _apply_options_data(self, kind: str, payload: Any) -> None:
            if kind == "sgdb_results":
                self._sgdb_results = list(payload) if isinstance(payload, list) else []
            elif kind == "sgdb_assets":
                self._sgdb_assets = list(payload) if isinstance(payload, list) else []
            elif kind == "sgdb_status":
                self._sgdb_status = str(payload or "")
            elif kind == "theme_candidates":
                self._theme_candidates = list(payload) if isinstance(payload, list) else []
            elif kind == "proton_tools" and isinstance(payload, dict):
                self._proton_tools = list(payload.get("tools") or [])
                self._proton_assigned = dict(payload.get("assigned") or {})
            self.optionsDataChanged.emit()

        def _apply_launch_status(self, ls: Dict[str, Any], tasks: List[Dict[str, Any]]) -> None:
            running = bool(ls.get("running")) or bool(tasks)
            title = str(ls.get("title") or ls.get("focusedTitle") or "")
            if not title and tasks:
                title = str(tasks[0].get("title") or tasks[0].get("name") or "")
            if "evdevKeyboardActive" in ls:
                self._evdev_keyboard_active = bool(ls.get("evdevKeyboardActive"))
            # Belt-and-suspenders Guide Bar sync from /api/launch-status in case SSE was momentarily reconnecting
            if "guideToggleSeq" in ls and "guideOpen" in ls:
                try:
                    gseq = int(ls.get("guideToggleSeq") or -1)
                    gopen = bool(ls.get("guideOpen"))
                    if gseq > self._last_guide_seq:
                        self._last_guide_seq = gseq
                        if gopen != self._guide_open_known:
                            self._last_guide_sync_ts = time.monotonic()
                            self._emit_guide_sync(gopen, False)
                except (TypeError, ValueError):
                    pass
            norm_tasks: List[Dict[str, Any]] = []
            for t in tasks:
                if not isinstance(t, dict):
                    continue
                norm_tasks.append({
                    "id": str(t.get("id") or ""),
                    "title": str(t.get("title") or t.get("name") or "Running App"),
                    "pid": int(t.get("pid") or 0),
                    "source": str(t.get("source") or "Active"),
                })
            new_ids = {t["id"] for t in norm_tasks if t["id"]}
            changed_ids = new_ids != self._running_ids
            self._running_ids = new_ids
            self._running_tasks = norm_tasks
            self._app_running = running
            self._running_title = title
            self.launchStatusChanged.emit()
            if changed_ids:
                self._rebuild_views()

        def _apply_update_state(
            self,
            busy: bool,
            avail: bool,
            restart_pending: bool,
            latest: str,
            label: str,
            progress_pct: int = 0,
            status_text: str = "",
        ) -> None:
            self._update_busy = busy
            self._update_available = avail
            self._update_restart_pending = restart_pending
            self._latest_version = latest
            self._update_button_label = label
            self._update_progress_pct = max(0, min(100, int(progress_pct or 0)))
            if status_text or not busy:
                self._update_status_text = str(status_text or "")
            self.updateStateChanged.emit()

        def syncGuideStateFromBackend(self) -> None:
            """Fast loopback check on SIGUSR1 so raising the shell opens Quick Guide directly instead of flashing Home."""
            if not client.configured:
                self.windowRaiseRequested.emit()
                return

            def _worker() -> None:
                ls = client.fetch_launch_status()
                if not isinstance(ls, dict) or ls.get("ok") is False:
                    return
                if "guideOpen" in ls:
                    gseq = int(ls.get("guideToggleSeq") or -1)
                    gopen = bool(ls.get("guideOpen"))
                    if gseq > self._last_guide_seq or (gopen and not self._guide_open_known):
                        if gseq > self._last_guide_seq:
                            self._last_guide_seq = gseq
                        self._last_guide_sync_ts = time.monotonic()
                        self._guideSyncFromThread.emit(gopen, False)
                    elif not gopen:
                        self.windowRaiseRequested.emit()
                else:
                    self.windowRaiseRequested.emit()

            threading.Thread(target=_worker, daemon=True, name="native-sigusr1-guide-sync").start()

        def _poll_volume_async(self) -> None:
            if not client.configured or self._volume_poll_inflight:
                return
            self._volume_poll_inflight = True

            def _worker() -> None:
                try:
                    vst = client.fetch_volume()
                    if isinstance(vst, dict) and vst.get("ok") is not False:
                        self._quickStatusFromThread.emit(vst)
                finally:
                    self._volume_poll_inflight = False

            threading.Thread(target=_worker, daemon=True, name="native-volume-poll").start()

        def _poll_system_async(self) -> None:
            if not client.configured:
                return
            initial_hud_on = bool(self._fps_hud_enabled)

            def _worker() -> None:
                st = client.fetch_quick_status()
                hud_on = initial_hud_on
                if st.get("ok") is not False:
                    hud_on = bool(st.get("fpsHudEnabled", hud_on))
                    self._quickStatusFromThread.emit(st)
                ls = client.fetch_launch_status()
                tasks = client.fetch_tasks()
                self._launchStatusFromThread.emit(ls, tasks)
                ist = client.fetch_input_state()
                pad_ok = int(ist.get("gamepadCount") or 0) > 0 if ist.get("ok") else False
                pill = ""
                metrics: Dict[str, Any] = {}
                perf = client.fetch_performance()
                if perf.get("ok"):
                    fps_v = perf.get("fps")
                    fps_s = f"{int(round(float(fps_v)))}" if isinstance(fps_v, (int, float)) and fps_v > 0 else "--"
                    ft_v = perf.get("frameTimeMs")
                    ft_s = f"{float(ft_v):.1f} ms" if isinstance(ft_v, (int, float)) and ft_v > 0 else "--"
                    cpu_v = int(round(float(perf.get("cpuPct") or 0)))
                    gpu_v = int(round(float(perf.get("gpuPct") or 0)))
                    cpu_t = float(perf.get("cpuTempC") or 0)
                    gpu_t = float(perf.get("gpuTempC") or 0)
                    ram_used = float(perf.get("ramUsedGb") or 0)
                    ram_tot = float(perf.get("ramTotalGb") or 0)
                    ram_pct = int(round(float(perf.get("ramPct") or (ram_used / ram_tot * 100.0 if ram_tot > 0 else 0))))
                    metrics = {
                        "fps": fps_s,
                        "frameTimeMs": ft_s,
                        "cpuPct": f"{cpu_v}%",
                        "cpuTempC": f"{int(round(cpu_t))}°C" if cpu_t > 5 else "",
                        "gpuPct": f"{gpu_v}%",
                        "gpuTempC": f"{int(round(gpu_t))}°C" if gpu_t > 5 else "",
                        "ramUsedGb": f"{ram_used:.1f} GB" if ram_used > 0 else "--",
                        "ramTotalGb": f"/ {ram_tot:.0f} GB" if ram_tot > 0 else "",
                        "ramPct": ram_pct,
                    }
                    if hud_on:
                        temp_raw = gpu_t if gpu_t > 5 else cpu_t
                        temp_s = f"   {int(round(temp_raw))}°C" if temp_raw > 5 else ""
                        pill = f"FPS {fps_s}   CPU {cpu_v}%   GPU {gpu_v}%{temp_s}"
                self._telemetryFromThread.emit(hud_on, pill, pad_ok, metrics)

            threading.Thread(target=_worker, daemon=True, name="native-status-poll").start()

        def _start_input_sse(self) -> None:
            def _on_sse(ev_name: str, payload: Dict[str, Any]) -> None:
                if ev_name == "guide_sync":
                    seq = int(payload.get("seq") or payload.get("guideToggleSeq") or -1)
                    if seq >= 0 and seq == self._last_guide_seq:
                        return
                    if seq >= 0:
                        self._last_guide_seq = seq
                    self._last_guide_sync_ts = time.monotonic()
                    is_open = bool(payload.get("open", payload.get("guideOpen", False)))
                    open_settings = bool(payload.get("openSettings", False))
                    self._guideSyncFromThread.emit(is_open, open_settings)
                elif ev_name == "action" and payload.get("pressed", True):
                    act = str(payload.get("action") or "").strip().lower()
                    if act == "guide":
                        # Avoid double-toggle when backend already emitted guide_sync for the same Guide press
                        if (time.monotonic() - self._last_guide_sync_ts) < 0.45:
                            return
                        self._last_guide_sync_ts = time.monotonic()
                        self._guideSyncFromThread.emit(not self._guide_open_known, False)
                        return
                    if act:
                        self._padActionFromThread.emit(act)

            threading.Thread(
                target=client.stream_input_events,
                args=(_on_sse, self._stop_event),
                daemon=True,
                name="native-input-sse",
            ).start()

        # ---------------- Slots ----------------
        @Slot(bool)
        def notifyGuideOpen(self, is_open: bool) -> None:
            """Sync local Quick Guide open/close transitions back to launcher.py so backend state never drifts."""
            target = bool(is_open)
            if target == self._guide_open_known:
                return
            self._guide_open_known = target
            if client.configured:
                threading.Thread(
                    target=lambda: client.set_guide_layer(target, resume_game=not target),
                    daemon=True,
                    name="native-guide-sync",
                ).start()

        @Slot()
        def toggleGuideAuthoritative(self) -> None:
            """Toggle Quick Guide via launcher.py's shared debounce so global evdev/compositor + QML never double-toggle."""
            if (time.monotonic() - self._last_guide_sync_ts) < 0.90:
                return
            if not client.configured:
                self._last_guide_sync_ts = time.monotonic()
                self.guideToggleRequested.emit()
                return

            def _worker() -> None:
                ok, next_open = client.toggle_guide_layer(resume_game=True, source="qml")
                if ok:
                    self._last_guide_sync_ts = time.monotonic()
                    if next_open != self._guide_open_known:
                        self._guideSyncFromThread.emit(next_open, False)

            threading.Thread(target=_worker, daemon=True, name="native-guide-toggle").start()

        @Slot()
        def refreshLibrary(self) -> None:
            def _worker() -> None:
                data = client.fetch_library()
                self._libraryFromThread.emit(data)

            threading.Thread(target=_worker, daemon=True, name="native-lib-load").start()

        @Slot()
        def rescanLibrary(self) -> None:
            self._set_status("Refreshing library…")

            def _worker() -> None:
                if client.configured:
                    client.rescan_library()
                data = client.fetch_library()
                self._libraryFromThread.emit(data)
                count = len(data.get("games") or [])
                self._statusFromThread.emit(f"Library updated ({count} items).")

            threading.Thread(target=_worker, daemon=True, name="native-lib-rescan").start()

        @Slot(int)
        def selectTab(self, idx: int) -> None:
            if 0 <= idx < len(self._tabs):
                self._active_tab_index = idx
                self.tabsChanged.emit()
                cur_tab_id = str(self._tabs[idx].get("id") or "recent")
                filtered = filter_items_for_tab(self._raw_items, cur_tab_id, self._ui_cfg)
                self._visible_items = [
                    enrich_item_for_qml(it, self._ui_cfg, self._running_ids, use_art_provider=client.configured)
                    for it in filtered
                ]
                self.visibleItemsChanged.emit()

        @Slot(str)
        def playSfx(self, kind: str) -> None:
            sound_engine.play_sfx(kind)

        @Slot(str)
        def previewSfxPreset(self, preset: str) -> None:
            sound_engine.play_sfx("confirm", force_preset=preset)

        @Slot(str)
        def playSplashSound(self, preset: str = "") -> None:
            sound_engine.play_splash(force_preset=preset)

        @Slot(str)
        def fetchGameDetails(self, item_id: str) -> None:
            iid = str(item_id or "").strip()
            self._details_info = {}
            self.detailsInfoChanged.emit()
            if not iid or not client.configured:
                return
            title = ""
            appid = 0
            for it in self._raw_items:
                if str(it.get("id") or "") == iid:
                    title = str(it.get("title") or "")
                    try:
                        appid = int(it.get("appid") or 0)
                    except (TypeError, ValueError):
                        appid = 0
                    break

            def _worker() -> None:
                info = client.fetch_game_info(iid, title=title, appid=appid)
                if info:
                    self._detailsInfoFromThread.emit(info)

            threading.Thread(target=_worker, daemon=True, name="native-game-info").start()

        @Slot()
        def dismissLaunchOverlay(self) -> None:
            self._launch_overlay_open = False
            self.launchOverlayChanged.emit()

        @Slot()
        def forceStopLaunched(self) -> None:
            iid = str(self._launch_overlay_item.get("id") or "")
            title = str(self._launch_overlay_item.get("title") or self._running_title or "")
            self._launch_overlay_open = False
            self.launchOverlayChanged.emit()
            if iid or title:
                self.terminateTask(iid, title, 0)

        @Slot(str)
        def launchItem(self, item_id: str) -> None:
            iid = str(item_id or "").strip()
            if not iid:
                return
            if not client.configured:
                self._set_status("Backend is not connected yet. Switch back to Web Shell or restart BuildSlateOS.")
                return
            found_item: Dict[str, Any] = {"id": iid, "title": "Launching…"}
            for v in self._visible_items:
                if str(v.get("id") or "") == iid:
                    found_item = dict(v)
                    break
            self._launch_overlay_item = found_item
            self._launch_overlay_status = "Launching…"
            self._launch_overlay_open = True
            self.launchOverlayChanged.emit()
            self._set_status("Launching…", 2500)

            def _worker() -> None:
                ok, msg = client.launch_item(iid)
                self._statusFromThread.emit(msg)
                if ok:
                    self._launchOverlayFromThread.emit(True, msg or "Running…")
                    time.sleep(1.4)
                    ls = client.fetch_launch_status()
                    tasks = client.fetch_tasks()
                    self._launchStatusFromThread.emit(ls, tasks)
                    time.sleep(1.8)
                    self._launchOverlayFromThread.emit(False, "")
                else:
                    self._launchOverlayFromThread.emit(False, "")

            threading.Thread(target=_worker, daemon=True, name="native-launch-item").start()

        @Slot(str)
        def toggleFavorite(self, item_id: str) -> None:
            iid = str(item_id or "").strip()
            if not iid:
                return
            favs = [str(x) for x in (self._ui_cfg.get("favs") or []) if x]
            if iid in favs:
                favs = [x for x in favs if x != iid]
                msg = "Removed from Favorites."
            else:
                favs.append(iid)
                msg = "Added to Favorites."
            self._ui_cfg["favs"] = favs
            self._rebuild_views()
            self._set_status(msg, 2200)
            if client.configured:
                threading.Thread(
                    target=lambda: client.save_ui_patch({"favs": favs}),
                    daemon=True,
                    name="native-save-favs",
                ).start()

        @Slot(str)
        def togglePinToDock(self, item_id: str) -> None:
            iid = str(item_id or "").strip()
            if not iid:
                return
            pinned = [str(x) for x in (self._ui_cfg.get("dockPinnedIds") or []) if x]
            if iid in pinned:
                pinned = [x for x in pinned if x != iid]
                msg = "Unpinned from Dock."
            else:
                pinned.append(iid)
                msg = "Pinned to Dock."
            self._ui_cfg["dockPinnedIds"] = pinned
            self._rebuild_views()
            self._set_status(msg, 2200)
            if client.configured:
                threading.Thread(
                    target=lambda: client.save_ui_patch({"dockPinnedIds": pinned}),
                    daemon=True,
                    name="native-save-pins",
                ).start()

        @Slot()
        def toggleMusicEnabled(self) -> None:
            next_val = not bool(self._audio_config.get("enableMusic", True))
            self.updateUiSetting("audio.enableMusic", next_val)
            self._set_status("Theme Music ON" if next_val else "Theme Music OFF", 2000)

        @Slot(int)
        def setMusicVolume(self, pct: int) -> None:
            clamped = max(0, min(100, int(pct)))
            self.updateUiSetting("audio.musicVolume", round(clamped / 100.0, 2))
            self.volumeOsdRequested.emit("Music Volume", clamped, clamped == 0)

        @Slot(int)
        def setSfxVolume(self, pct: int) -> None:
            clamped = max(0, min(100, int(pct)))
            self.updateUiSetting("audio.sfxVolume", round(clamped / 100.0, 2))
            self.volumeOsdRequested.emit("SFX Volume", clamped, clamped == 0)

        @Slot(str)
        def uninstallItem(self, item_id: str) -> None:
            self.uninstallItemWithOptions(item_id, False)

        @Slot(str, bool)
        def uninstallItemWithOptions(self, item_id: str, delete_saves: bool) -> None:
            iid = str(item_id or "").strip()
            if not iid:
                return
            target_item: Dict[str, Any] = {"id": iid}
            for it in self._raw_items:
                if str(it.get("id") or "") == iid:
                    target_item = dict(it)
                    break
            self._set_status("Removing item…", 3000)

            def _worker() -> None:
                ok, msg = client.uninstall_item(target_item, delete_saves=bool(delete_saves))
                self._statusFromThread.emit(msg or ("Removed item." if ok else "Could not remove item."))
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)

            threading.Thread(target=_worker, daemon=True, name="native-uninstall-item").start()

        # ---------------- Card Menu Game Options Slots ----------------
        @Slot(str, str, str, str, str)
        def saveItemMeta(self, item_id: str, title: str, description: str, item_type: str, input_bridge: str) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return
            self._set_status("Saving item settings…", 2200)

            def _worker() -> None:
                ok, msg = client.set_item_meta(
                    iid,
                    title=title,
                    description=description,
                    item_type=item_type if item_type in ("game", "app") else None,
                    input_bridge=input_bridge if input_bridge in ("auto", "hybrid", "keys", "off") else None,
                )
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)
                    self._statusFromThread.emit("Saved item settings.")
                else:
                    self._statusFromThread.emit(msg or "Could not save item settings.")

            threading.Thread(target=_worker, daemon=True, name="native-item-meta").start()

        @Slot(str, str)
        def toggleItemTab(self, item_id: str, tab_id: str) -> None:
            iid = str(item_id or "").strip()
            tid = str(tab_id or "").strip().lower()
            if not iid or not tid:
                return
            tmap = dict(self._ui_cfg.get("tabAssignments") or {}) if isinstance(self._ui_cfg.get("tabAssignments"), dict) else {}
            raw = tmap.get(iid)
            cur = [str(x).strip().lower() for x in raw if x] if isinstance(raw, list) else ([str(raw).strip().lower()] if isinstance(raw, str) and raw.strip() else [])
            if tid in cur:
                cur = [x for x in cur if x != tid]
            else:
                cur.append(tid)
            tmap[iid] = cur
            self._ui_cfg["tabAssignments"] = tmap
            self._rebuild_views()
            if client.configured:
                threading.Thread(target=lambda: client.save_ui_patch({"tabAssignments": tmap}), daemon=True, name="native-tab-assign").start()

        @Slot(str, str)
        def resetItemArtwork(self, item_id: str, kind: str) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return
            self._set_status(f"Resetting {kind} artwork…", 2200)

            def _worker() -> None:
                ok, msg = client.set_item_media(iid, kind, None)
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)
                    self._statusFromThread.emit(f"Reset {kind} artwork.")
                else:
                    self._statusFromThread.emit(msg or "Could not reset artwork.")

            threading.Thread(target=_worker, daemon=True, name="native-art-reset").start()

        @Slot(str)
        def refetchItemArtwork(self, item_id: str) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return
            self._set_status("Re-fetching artwork from SteamGridDB…", 3500)

            def _worker() -> None:
                ok, msg = client.sgdb_refetch(iid)
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)
                self._statusFromThread.emit(msg)

            threading.Thread(target=_worker, daemon=True, name="native-sgdb-refetch").start()

        @Slot(str)
        def searchSgdb(self, query: str) -> None:
            q = str(query or "").strip()
            if not q or not client.configured:
                return
            self._sgdb_status = f"Searching SteamGridDB for \"{q}\"…"
            self.optionsDataChanged.emit()

            def _worker() -> None:
                ok, results, err = client.sgdb_search(q)
                self._optionsDataFromThread.emit("sgdb_results", results)
                if not ok:
                    self._optionsDataFromThread.emit("sgdb_status", err or "SteamGridDB search failed (check API key in Settings).")
                elif not results:
                    self._optionsDataFromThread.emit("sgdb_status", f"No SteamGridDB matches for \"{q}\".")
                else:
                    self._optionsDataFromThread.emit("sgdb_status", f"Found {len(results)} match(es). Select a game to load artwork.")

            threading.Thread(target=_worker, daemon=True, name="native-sgdb-search").start()

        @Slot(int, str)
        def loadSgdbAssets(self, game_id: int, kind: str) -> None:
            if int(game_id or 0) <= 0 or not client.configured:
                return
            self._sgdb_status = f"Loading {kind} artwork…"
            self.optionsDataChanged.emit()

            def _worker() -> None:
                ok, assets, err = client.sgdb_assets(int(game_id), kind)
                self._optionsDataFromThread.emit("sgdb_assets", assets[:24])
                if not ok:
                    self._optionsDataFromThread.emit("sgdb_status", err or "Could not load artwork.")
                elif not assets:
                    self._optionsDataFromThread.emit("sgdb_status", f"No {kind} artwork found for this match.")
                else:
                    self._optionsDataFromThread.emit("sgdb_status", f"Loaded {min(len(assets), 24)} {kind} option(s). Click any tile to apply.")

            threading.Thread(target=_worker, daemon=True, name="native-sgdb-assets").start()

        @Slot(str, str, str)
        def applySgdbAsset(self, item_id: str, kind: str, url: str) -> None:
            iid = str(item_id or "").strip()
            if not iid or not url or not client.configured:
                return
            self._set_status(f"Applying {kind} artwork…", 3000)

            def _worker() -> None:
                ok, err = client.sgdb_apply(iid, kind, url)
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)
                    self._statusFromThread.emit(f"Applied new {kind} artwork!")
                else:
                    self._statusFromThread.emit(err or "Could not apply artwork.")

            threading.Thread(target=_worker, daemon=True, name="native-sgdb-apply").start()

        @Slot(str, str)
        def searchThemeMusic(self, item_id: str, query: str) -> None:
            if not client.configured:
                return
            self._set_status("Searching theme music…", 2500)

            def _worker() -> None:
                ok, cands, err = client.theme_search(item_id, query)
                self._optionsDataFromThread.emit("theme_candidates", cands[:12])
                if not ok:
                    self._statusFromThread.emit(err or "Theme search unavailable.")
                elif not cands:
                    self._statusFromThread.emit("No theme tracks found.")
                else:
                    self._statusFromThread.emit(f"Found {len(cands)} theme track(s).")

            threading.Thread(target=_worker, daemon=True, name="native-theme-search").start()

        @Slot(str, str, str, str, str)
        def selectThemeMusic(self, item_id: str, url: str, title: str, source: str, mode: str) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return
            self._set_status("Updating theme music…", 2500)

            def _worker() -> None:
                ok, err = client.theme_select(iid, url=url, title=title, source=source, mode=mode)
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)
                    self._statusFromThread.emit("Theme music updated.")
                else:
                    self._statusFromThread.emit(err or "Could not update theme music.")

            threading.Thread(target=_worker, daemon=True, name="native-theme-select").start()

        @Slot(str, float)
        def setThemeTrim(self, item_id: str, trim_sec: float) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return

            def _worker() -> None:
                ok, err = client.theme_trim(iid, trim_sec=float(trim_sec), auto_trim=False)
                self._statusFromThread.emit(f"Theme trim set to {float(trim_sec):.1f}s." if ok else (err or "Could not save trim."))

            threading.Thread(target=_worker, daemon=True, name="native-theme-trim").start()

        @Slot()
        def loadProtonTools(self) -> None:
            if not client.configured:
                return

            def _worker() -> None:
                tools, assigned = client.fetch_proton_tools()
                self._optionsDataFromThread.emit("proton_tools", {"tools": tools, "assigned": assigned})

            threading.Thread(target=_worker, daemon=True, name="native-proton-tools").start()

        @Slot(str, str, int)
        def setItemProton(self, item_id: str, tool: str, appid: int) -> None:
            iid = str(item_id or "").strip()
            if not iid or not client.configured:
                return

            def _worker() -> None:
                ok, err = client.set_item_proton(iid, tool=tool, appid=appid)
                if ok:
                    tools, assigned = client.fetch_proton_tools()
                    self._optionsDataFromThread.emit("proton_tools", {"tools": tools, "assigned": assigned})
                    self._statusFromThread.emit(f"Compatibility layer set to {tool}.")
                else:
                    self._statusFromThread.emit(err or "Could not update Proton layer.")

            threading.Thread(target=_worker, daemon=True, name="native-set-proton").start()

        # ---------------- Quick Guide Bar Audio / Overlay / Customize Slots ----------------
        @Slot()
        def refreshAppAudio(self) -> None:
            if not client.configured:
                return

            def _worker() -> None:
                streams = client.fetch_app_audio()
                self._appAudioFromThread.emit(streams)

            threading.Thread(target=_worker, daemon=True, name="native-app-audio-get").start()

        @Slot(str, int)
        def setAppAudioVolume(self, stream_id: str, volume: int) -> None:
            if not client.configured:
                return
            sid_clean = str(stream_id or "").strip()
            sid_arg: Any = int(sid_clean) if sid_clean.isdigit() else sid_clean

            def _worker() -> None:
                _, streams = client.set_app_audio(sid_arg, volume=max(0, min(150, int(volume))))
                self._appAudioFromThread.emit(streams)

            threading.Thread(target=_worker, daemon=True, name="native-app-audio-vol").start()

        @Slot(str, bool)
        def toggleAppAudioMute(self, stream_id: str, muted: bool) -> None:
            if not client.configured:
                return
            sid_clean = str(stream_id or "").strip()
            sid_arg: Any = int(sid_clean) if sid_clean.isdigit() else sid_clean

            def _worker() -> None:
                _, streams = client.set_app_audio(sid_arg, muted=bool(muted))
                self._appAudioFromThread.emit(streams)

            threading.Thread(target=_worker, daemon=True, name="native-app-audio-mute").start()

        @Slot(bool)
        def setMangohudEnabled(self, enabled: bool) -> None:
            val = bool(enabled)
            patch = {"performanceHud": {"mangohud": val}}
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            self._set_status("MangoHud In-Game FPS ON (new launches)." if val else "MangoHud In-Game FPS OFF.", 2400)
            if client.configured:
                threading.Thread(target=lambda: client.set_performance_config(mangohud=val), daemon=True, name="native-mangohud").start()

        @Slot(str)
        def setPerfHudPosition(self, pos: str) -> None:
            p = str(pos or "top-right").strip().lower()
            if p not in VALID_HUD_POSITIONS:
                return
            patch = {"performanceHud": {"position": p}}
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            if client.configured:
                threading.Thread(target=lambda: client.set_performance_config(position=p), daemon=True, name="native-hud-pos-set").start()

        @Slot(str)
        def setPerfHudLevel(self, level: str) -> None:
            lvl = str(level or "compact").strip().lower()
            if lvl not in ("fps", "compact", "detailed"):
                lvl = "compact"
            patch = {"performanceHud": {"level": lvl}}
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            if client.configured:
                threading.Thread(target=lambda: client.set_performance_config(level=lvl), daemon=True, name="native-hud-lvl-set").start()

        @Slot(str)
        def setBackPaddleMode(self, mode: str) -> None:
            m = str(mode or "hold").strip().lower()
            if m not in ("hold", "toggle", "modifier"):
                return
            self.updateUiSetting("gamepad.backPaddleMode", m)
            self._set_status(f"Back-paddle mouse mode: {m}.", 2000)

        @Slot(int)
        def setGuideWidthLive(self, width_px: int) -> None:
            clamped = max(240, min(760, int(width_px)))
            self._ui_cfg = deep_merge_dict(self._ui_cfg, {"guideWidth": clamped})
            self._sync_ui_tokens()
            if client.configured:
                threading.Thread(target=lambda: client.set_guide_width(clamped), daemon=True, name="native-guide-width").start()

        @Slot(int)
        def setQuickGridCols(self, cols: int) -> None:
            c = 5 if int(cols) == 5 else 4
            self.updateUiSetting("quickGridCols", c)

        @Slot(str)
        def toggleQuickTileHidden(self, tile_id: str) -> None:
            tid = str(tile_id or "").strip()
            if not tid:
                return
            cur = [str(x) for x in (self._ui_cfg.get("quickHiddenTiles") or []) if x]
            if tid in cur:
                cur = [x for x in cur if x != tid]
            else:
                cur.append(tid)
            self.updateUiSetting("quickHiddenTiles", cur)

        @Slot()
        def pushTestAlert(self) -> None:
            self._set_status("Test Alert: BuildSlateOS notifications are active.", 3500)

        @Slot()
        def recheckUpdates(self) -> None:
            if self._update_busy:
                return
            self._start_check_update()

        @Slot(str, object)
        def runQuickAction(self, action: str, payload: Any = None) -> None:
            act = str(action or "").strip()
            if not act:
                return
            if hasattr(payload, "toVariant"):
                try:
                    payload = payload.toVariant()
                except Exception:
                    payload = None
            extra = dict(payload) if isinstance(payload, dict) else {}

            def _worker() -> None:
                ok, msg, data = client.quick_action(act, extra)
                merged = dict(data) if isinstance(data, dict) else {}
                if isinstance(merged.get("status"), dict):
                    merged.update(merged["status"])
                self._quickStatusFromThread.emit(merged)
                if msg:
                    self._statusFromThread.emit(msg)
                elif not ok:
                    self._statusFromThread.emit(f"{act} unavailable on this hardware.")

            threading.Thread(target=_worker, daemon=True, name="native-quick-action").start()

        @Slot()
        def saveSettingsBackup(self) -> None:
            def _worker() -> None:
                ok, msg = client.create_backup()
                self._backupCountFromThread.emit(len(client.list_backups()))
                self._statusFromThread.emit(msg or ("Settings backup saved." if ok else "Could not save backup."))

            threading.Thread(target=_worker, daemon=True, name="native-backup-save").start()

        @Slot()
        def restoreLatestBackup(self) -> None:
            def _worker() -> None:
                ok, msg = client.restore_latest_backup()
                self._statusFromThread.emit(msg or ("Settings restored." if ok else "Could not restore backup."))
                if ok:
                    data = client.fetch_library()
                    self._libraryFromThread.emit(data)

            threading.Thread(target=_worker, daemon=True, name="native-backup-restore").start()

        @Slot(str)
        def activateStorefront(self, store_id: str) -> None:
            sid = str(store_id or "").strip().lower()
            if not sid:
                return
            tab_map = {
                "steam": "steam",
                "gog": "gog",
                "epic": "epic",
                "amazon": "non_steam",
                "luna": "streaming",
                "psremote": "streaming",
                "steamlink": "streaming",
                "xboxgp": "streaming",
            }
            target_tab = tab_map.get(sid, sid)
            for idx, tab in enumerate(self._tabs):
                if str(tab.get("id") or "").lower() == target_tab:
                    self.selectTab(idx)
                    self._set_status(f"Switched to {tab.get('label', target_tab)}", 2200)
                    return
            match_terms = {
                "luna": ("luna",),
                "psremote": ("chiaki", "ps remote", "playstation"),
                "steamlink": ("steam link", "steamlink"),
                "xboxgp": ("xbox", "cloud gaming"),
                "steam": ("steam",),
                "gog": ("gog", "heroic"),
                "epic": ("epic", "heroic"),
                "amazon": ("amazon",),
            }.get(sid, (sid,))
            for it in self._raw_items:
                t_low = str(it.get("title") or "").lower()
                if any(term in t_low for term in match_terms) and it.get("id"):
                    self.launchItem(str(it["id"]))
                    return
            self._set_status(f"No {sid.upper()} tab or app configured yet.", 2600)

        @Slot()
        def resumeRunningApp(self) -> None:
            threading.Thread(
                target=lambda: client.focus_running(title=self._running_title),
                daemon=True,
                name="native-focus-app",
            ).start()

        @Slot()
        def stopRunningApp(self) -> None:
            def _worker() -> None:
                ok, msg = client.terminate_running(title=self._running_title)
                self._statusFromThread.emit(msg or ("Stopped running app." if ok else "Could not stop app."))
                ls = client.fetch_launch_status()
                tasks = client.fetch_tasks()
                self._launchStatusFromThread.emit(ls, tasks)

            threading.Thread(target=_worker, daemon=True, name="native-stop-app").start()

        @Slot(str, str, int)
        def focusTask(self, item_id: str, title: str, pid: int) -> None:
            threading.Thread(
                target=lambda: client.focus_running(item_id=item_id, title=title, pid=pid if pid > 0 else None),
                daemon=True,
                name="native-focus-task",
            ).start()

        @Slot(str, str, int)
        def terminateTask(self, item_id: str, title: str, pid: int) -> None:
            def _worker() -> None:
                ok, msg = client.terminate_running(item_id=item_id, title=title, pid=pid if pid > 0 else None)
                self._statusFromThread.emit(msg or (f"Stopped {title}." if ok else f"Could not stop {title}."))
                ls = client.fetch_launch_status()
                tasks = client.fetch_tasks()
                self._launchStatusFromThread.emit(ls, tasks)

            threading.Thread(target=_worker, daemon=True, name="native-stop-task").start()

        @Slot()
        def toggleMute(self) -> None:
            next_muted = not self._muted
            self._muted = next_muted
            self.quickStatusChanged.emit()
            self.volumeOsdRequested.emit("Master Volume (Muted)" if next_muted else "Master Volume", self._volume, next_muted)

            def _worker() -> None:
                _, _, st = client.quick_action("mute")
                self._quickStatusFromThread.emit(st)

            threading.Thread(target=_worker, daemon=True, name="native-mute").start()

        @Slot(int)
        def setVolume(self, volume: int) -> None:
            target = max(0, min(100, int(volume)))
            self._volume = target
            self._volume_osd_ready = True
            self.quickStatusChanged.emit()
            self.volumeOsdRequested.emit("Master Volume (Muted)" if self._muted else "Master Volume", target, self._muted)

            def _worker() -> None:
                ok, st = client.set_volume(target)
                if ok:
                    self._quickStatusFromThread.emit(st)

            threading.Thread(target=_worker, daemon=True, name="native-volume-set").start()

        @Slot(int)
        def stepVolume(self, delta: int) -> None:
            self.setVolume(self._volume + int(delta))

        @Slot()
        def toggleWifi(self) -> None:
            def _worker() -> None:
                _, msg, st = client.quick_action("wifi")
                self._quickStatusFromThread.emit(st)
                if msg:
                    self._statusFromThread.emit(msg)

            threading.Thread(target=_worker, daemon=True, name="native-wifi").start()

        @Slot()
        def toggleBluetooth(self) -> None:
            def _worker() -> None:
                _, msg, st = client.quick_action("bluetooth")
                self._quickStatusFromThread.emit(st)
                if msg:
                    self._statusFromThread.emit(msg)

            threading.Thread(target=_worker, daemon=True, name="native-bt").start()

        @Slot()
        def toggleGameMode(self) -> None:
            def _worker() -> None:
                _, msg, st = client.quick_action("game_mode")
                self._quickStatusFromThread.emit(st)
                if msg:
                    self._statusFromThread.emit(msg)

            threading.Thread(target=_worker, daemon=True, name="native-gamemode").start()

        @Slot()
        def toggleFpsHud(self) -> None:
            next_val = not bool(self._fps_hud_enabled)
            self._fps_hud_enabled = next_val
            patch = {"performanceHud": {"enabled": next_val}}
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            self._set_status("Performance HUD enabled." if next_val else "Performance HUD hidden.", 2200)
            if client.configured:
                threading.Thread(
                    target=lambda: client.save_ui_patch(patch),
                    daemon=True,
                    name="native-toggle-hud",
                ).start()

        @Slot()
        def cyclePerfHudPosition(self) -> None:
            cur = str(self._ui_tokens.get("perfHudPosition") or "top-right")
            idx = VALID_HUD_POSITIONS.index(cur) if cur in VALID_HUD_POSITIONS else 0
            nxt = VALID_HUD_POSITIONS[(idx + 1) % len(VALID_HUD_POSITIONS)]
            patch = {"performanceHud": {"position": nxt}}
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            if client.configured:
                threading.Thread(
                    target=lambda: client.save_ui_patch(patch),
                    daemon=True,
                    name="native-hud-pos",
                ).start()

        @Slot()
        def cycleTheme(self) -> None:
            idx = VALID_THEMES.index(self._theme_name) if self._theme_name in VALID_THEMES else 0
            next_theme = VALID_THEMES[(idx + 1) % len(VALID_THEMES)]
            self.updateUiSetting("theme", next_theme)

        @Slot(str, object)
        def updateUiSetting(self, key: str, value: Any) -> None:
            """Live-update a single UI setting (supports dotted keys like 'layout.cardGap') and persist to /api/config."""
            k = str(key or "").strip()
            if not k:
                return
            if hasattr(value, "toVariant"):
                try:
                    value = value.toVariant()
                except Exception:
                    pass
            parts = k.split(".")
            patch: Dict[str, Any] = {}
            cur = patch
            for p in parts[:-1]:
                cur[p] = {}
                cur = cur[p]
            cur[parts[-1]] = value
            self._ui_cfg = deep_merge_dict(self._ui_cfg, patch)
            self._sync_ui_tokens()
            if k in (
                "layout.cardRadius",
                "layout.cardBaseHeight",
                "layout.maxVisibleCards",
                "playtimeOnCards",
                "playtimeMode",
                "showHeroMeta",
                "hideFavoritesInRecent",
                "showStorefrontUninstalled",
                "autoHideEmptyRows",
            ):
                self._rebuild_views()
            if client.configured:
                threading.Thread(
                    target=lambda: client.save_ui_patch(patch),
                    daemon=True,
                    name="native-save-setting",
                ).start()

        @Slot(bool)
        def setForceNative(self, enabled: bool) -> None:
            val = bool(enabled)
            self._force_native = val
            write_force_native(val)
            self.systemMetaChanged.emit()
            self._set_status(
                "Force Native Shell on Boot is ON." if val else "Force Native Shell on Boot is OFF (auto-fallback enabled).",
                2600,
            )
            if client.configured:
                threading.Thread(
                    target=lambda: client.set_ui_mode(MODE_NATIVE, force_native=val),
                    daemon=True,
                    name="native-force-flag",
                ).start()

        @Slot()
        def rollbackToPrevious(self) -> None:
            if not self._previous_version:
                self._set_status("No previous version backup saved yet. A backup is created automatically on your next update.", 3500)
                return
            self._set_status(f"Rolling back to {self._previous_version}…", 0)

            def _worker() -> None:
                ok, msg = client.apply_rollback()
                self._statusFromThread.emit(msg or ("Rollback completed. Restarting…" if ok else "Rollback failed."))
                if ok:
                    self._restartFallbackFromThread.emit(600)

            threading.Thread(target=_worker, daemon=True, name="native-rollback").start()

        @Slot(str)
        def openDesktopTool(self, tool_id: str) -> None:
            tid = str(tool_id or "").strip().lower()
            if tid == "lock":
                self.runQuickAction("lock", {})
                return
            if tid in ("control_center", "displays", "wifi", "bluetooth", "audio", "storage", "power_profile"):
                self.runQuickAction("pc-settings", {})
                return
            if tid == "windows":
                self._set_status("Use the Quick Guide (Win / Super / Guide) or Running Tasks tab to switch windows.", 3000)
                return
            if tid == "input_self_check":
                self.refreshChecks()
                self._set_status("Self-check refreshed in Diagnostics.", 2500)
                return
            if tid == "web_feature":
                self._set_status("This setup wizard currently runs in the Web Shell — switch anytime from Desktop & System.", 3400)
                return
            self._set_status("Opening tool…", 2000)

        @Slot()
        def clearAlerts(self) -> None:
            self._alerts = []
            self.alertsChanged.emit()

        @Slot(str)
        def powerAction(self, action: str) -> None:
            act = str(action or "").strip().lower()
            if act not in ("logout", "reboot", "shutdown", "sleep", "suspend", "restart"):
                return

            def _worker() -> None:
                ok, msg = client.power_action(act, confirmed=True)
                if not ok:
                    self._statusFromThread.emit(msg or f"Could not perform {act}.")

            threading.Thread(target=_worker, daemon=True, name="native-power").start()

        @Slot()
        def refreshChecks(self) -> None:
            raw = run_self_check()
            self._checks = to_dict_list(raw)
            self._summary = summarize_results(raw)
            self.checksChanged.emit()

        @Slot()
        def launchTestOverlay(self) -> None:
            binary = _find_overlay_binary()
            if not binary:
                self._set_status(
                    "Overlay helper (buildslate-overlay-host) is missing. "
                    "Grab the latest release update via Check for Updates."
                )
                return
            cmd = [binary, "--test-overlay", "--duration", "10"]
            qml_path = NATIVE_ROOT / "overlay-host" / "qml" / "TestOverlay.qml"
            if qml_path.is_file():
                cmd.extend(["--qml", str(qml_path)])
            env = dict(os.environ)
            if env.get("WAYLAND_DISPLAY") and not env.get("QT_QPA_PLATFORM"):
                env["QT_QPA_PLATFORM"] = "wayland"
            try:
                log_fd, log_path = tempfile.mkstemp(prefix="buildslate-overlay-", suffix=".log")
                log_file = os.fdopen(log_fd, "w+", encoding="utf-8", errors="replace")
                proc = subprocess.Popen(
                    cmd,
                    env=env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                )
                log_file.close()
                self._set_status(f"Starting test overlay ({binary})…")

                def _watch() -> None:
                    try:
                        proc.wait(timeout=0.9)
                    except subprocess.TimeoutExpired:
                        self._statusFromThread.emit(
                            "Test overlay is running — look in the top-right corner for 10 seconds."
                        )
                        return
                    rc = proc.returncode
                    detail = ""
                    try:
                        detail = Path(log_path).read_text(encoding="utf-8", errors="replace").strip()
                    except OSError:
                        pass
                    finally:
                        try:
                            os.unlink(log_path)
                        except OSError:
                            pass
                    tail = detail.splitlines()[-1] if detail else f"exit code {rc}"
                    if rc == 0:
                        self._statusFromThread.emit(f"Test overlay closed immediately ({tail}).")
                    else:
                        self._statusFromThread.emit(f"Overlay failed (code {rc}): {tail}")

                threading.Thread(target=_watch, daemon=True, name="overlay-watch").start()
            except OSError as exc:
                self._set_status(f"Failed to launch overlay helper: {exc}")

        @Slot()
        def switchToLegacy(self) -> None:
            self._stop_event.set()
            write_force_native(False)
            write_ui_mode(MODE_LEGACY)
            managed = os.environ.get("BUILDSLATE_MANAGED_LAUNCH") == "1"
            if managed:
                app.exit(EXIT_SWITCH_TO_LEGACY)
                return
            launcher = _find_legacy_launcher()
            if launcher is not None:
                try:
                    env = dict(os.environ)
                    env["BUILDSLATE_FORCE_LEGACY"] = "1"
                    subprocess.Popen(
                        [sys.executable, str(launcher), "--legacy"],
                        env=env,
                        start_new_session=True,
                    )
                    app.exit(0)
                    return
                except OSError as exc:
                    self._set_status(f"Could not launch Web Shell (v{LEGACY_BASELINE_VERSION}): {exc}")
                    return
            self._set_status(f"Could not find legacy launcher.py (v{LEGACY_BASELINE_VERSION}).")

        def _do_fallback_relaunch(self) -> None:
            launcher = _find_legacy_launcher()
            env = dict(os.environ)
            env.pop("BUILDSLATE_FORCE_LEGACY", None)
            try:
                if launcher is not None:
                    argv = [sys.executable, str(launcher)]
                    if env.get("BUILDSLATE_DE_SESSION") == "1" or env.get("COUCH_DE_SESSION") == "1":
                        argv.append("--session")
                    subprocess.Popen(argv, env=env, start_new_session=True)
                else:
                    subprocess.Popen([sys.executable, str(Path(__file__).resolve())], env=env, start_new_session=True)
            except OSError:
                pass
            app.exit(0)

        def _schedule_restart_fallback(self, delay_ms: int) -> None:
            QTimer.singleShot(max(50, int(delay_ms)), self._do_fallback_relaunch)

        @Slot()
        def restartShell(self) -> None:
            """Cleanly restart BuildSlateOS (re-execs launcher.py + updated native shell)."""
            self._apply_update_state(True, False, True, self._latest_version, "Restarting…", 100, "Restarting BuildSlateOS…")
            self._set_status("Restarting BuildSlateOS into the updated version…", 0)

            if client.configured:
                def _worker() -> None:
                    ok, _ = client.power_action("restart")
                    if not ok:
                        self._statusFromThread.emit("Backend restart unavailable — relaunching updated shell directly…")
                        self._restartFallbackFromThread.emit(250)
                        return
                    # Safety fallback if launcher.py didn't terminate us within 3.5s
                    self._restartFallbackFromThread.emit(3500)

                threading.Thread(target=_worker, daemon=True, name="native-restart-shell").start()
                return

            self._schedule_restart_fallback(150)

        @Slot()
        def checkOrInstallUpdate(self) -> None:
            action = plan_update_button_action(
                self._update_busy,
                self._update_restart_pending,
                self._update_available,
            )
            if action == "noop":
                return
            if action == "restart":
                self.restartShell()
                return
            if action == "install":
                self._start_install_update()
                return
            self._start_check_update()

        def _start_check_update(self) -> None:
            self._apply_update_state(True, False, False, self._latest_version, "Checking…", 0, "Checking GitHub for updates…")
            self._set_status("Checking GitHub for updates…", 0)

            def _worker() -> None:
                # If files on disk were ALREADY updated past our running VERSION, offer immediate Restart
                disk_ver = read_disk_launcher_version(APP_ROOT)
                if disk_ver and parse_semver(disk_ver) > parse_semver(VERSION):
                    msg = f"v{disk_ver} is already installed on disk (currently running v{VERSION}). Press Restart Now to launch v{disk_ver}."
                    self._updateStateFromThread.emit(False, False, True, disk_ver, f"Restart Now (v{disk_ver})", 100, msg)
                    self._statusFromThread.emit(msg)
                    return

                # Prefer backend /api/desktop/update/check so repo, release asset, and .sha256 match Web Shell 1:1
                if client.configured:
                    info = client.check_desktop_update()
                    if isinstance(info, dict) and info.get("ok"):
                        latest = str(info.get("latestVersion") or "").strip().lstrip("vV")
                        avail = bool(info.get("updateAvailable"))
                        self._pending_update_meta = {
                            "latestVersion": str(info.get("latestVersion") or (f"v{latest}" if latest else "")),
                            "assetUrl": str(info.get("assetUrl") or ""),
                            "checksumUrl": str(info.get("checksumUrl") or ""),
                            "allowUnverified": False,
                            "confirmedSha256": "",
                        }
                        if avail and latest:
                            msg = f"Update available: v{latest} (installed: v{VERSION}). Press Install Update."
                            self._updateStateFromThread.emit(False, True, False, latest, f"Install Update (v{latest})", 0, msg)
                            self._statusFromThread.emit(msg)
                        else:
                            msg = str(info.get("message") or f"You are up to date (v{VERSION}).")
                            self._updateStateFromThread.emit(False, False, False, latest or VERSION, "Check for Updates", 0, msg)
                            self._statusFromThread.emit(msg)
                        return

                res = check_for_updates(VERSION)
                self._pending_update_meta = {}
                label = f"Install Update (v{res.latest_version})" if res.update_available else "Check for Updates"
                self._updateStateFromThread.emit(False, res.update_available, False, res.latest_version, label, 0, res.message)
                self._statusFromThread.emit(res.message)

            threading.Thread(target=_worker, daemon=True, name="native-update-check").start()

        def _start_install_update(self) -> None:
            target_label = f"v{self._latest_version}" if self._latest_version else "latest"
            self._apply_update_state(True, True, False, self._latest_version, f"Updating to {target_label}…", 5, f"Downloading & installing {target_label}…")
            self._set_status(f"Downloading & installing {target_label} (enter your password if prompted)…", 0)

            # Primary path: use launcher.py's battle-tested /api/desktop/update/apply + live status polling
            if client.configured:
                payload = dict(self._pending_update_meta or {})
                if self._latest_version and not payload.get("latestVersion"):
                    payload["latestVersion"] = f"v{self._latest_version}"

                def _backend_worker() -> None:
                    start_res = client.apply_desktop_update(payload)
                    if not isinstance(start_res, dict) or (start_res.get("ok") is False and not start_res.get("stage")):
                        err = str((start_res or {}).get("error") or "Backend update endpoint failed.")
                        self._updateStateFromThread.emit(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, f"Update failed: {err}")
                        self._statusFromThread.emit(f"Update failed: {err}")
                        return

                    last_msg = ""
                    deadline = time.monotonic() + 360.0
                    while time.monotonic() < deadline and not self._stop_event.is_set():
                        st = client.get_desktop_update_status()
                        if not isinstance(st, dict) or (st.get("ok") is False and not st.get("stage")):
                            # Backend closed connection -> restart is already in progress!
                            disk_ver = read_disk_launcher_version(APP_ROOT)
                            if disk_ver and parse_semver(disk_ver) > parse_semver(VERSION):
                                msg = f"Updated to v{disk_ver}! Restarting BuildSlateOS…"
                                self._updateStateFromThread.emit(False, False, True, disk_ver, f"Restart Now (v{disk_ver})", 100, msg)
                                self._statusFromThread.emit(msg)
                                return
                            time.sleep(0.8)
                            continue

                        parsed = interpret_update_status_payload(st, VERSION)
                        pct = int(st.get("progressPct") or (100 if parsed.get("restartPending") else 0))
                        if parsed.get("needsChecksumConfirm"):
                            self._pending_update_meta["allowUnverified"] = True
                            self._pending_update_meta["confirmedSha256"] = str(parsed.get("computedSha256") or "")
                        msg = str(parsed["statusMessage"] or "")
                        self._updateStateFromThread.emit(
                            bool(parsed["busy"]),
                            bool(parsed["available"]),
                            bool(parsed["restartPending"]),
                            str(parsed["latestVersion"] or self._latest_version),
                            str(parsed["buttonLabel"]),
                            pct,
                            msg,
                        )
                        if msg and msg != last_msg:
                            last_msg = msg
                            self._statusFromThread.emit(msg)
                        if parsed["terminal"]:
                            return
                        time.sleep(0.6)

                    self._updateStateFromThread.emit(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, "Update timed out.")
                    self._statusFromThread.emit("Update timed out while waiting for installer.")

                threading.Thread(target=_backend_worker, daemon=True, name="native-update-backend").start()
                return

            # Fallback standalone path when launcher.py HTTP backend isn't running
            updater = find_updater_script(APP_ROOT)
            if updater is None:
                self._apply_update_state(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, "Updater script missing.")
                self._set_status("Could not find update-de.sh to install the update.")
                return

            def _standalone_worker() -> None:
                before_ver = read_disk_launcher_version(APP_ROOT) or VERSION
                cmd = ["pkexec", "bash", str(updater), "--online"]
                if not shutil.which("pkexec"):
                    cmd = ["bash", str(updater), "--online"]
                try:
                    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
                    after_ver = read_disk_launcher_version(APP_ROOT)
                    if proc.returncode == 0 and after_ver and parse_semver(after_ver) > parse_semver(before_ver):
                        msg = f"Updated cleanly to v{after_ver}! Press Restart Now to launch v{after_ver}."
                        self._updateStateFromThread.emit(False, False, True, after_ver, f"Restart Now (v{after_ver})", 100, msg)
                        self._statusFromThread.emit(msg)
                    elif proc.returncode == 0:
                        msg = f"Updater finished, but installed version on disk is still v{after_ver or before_ver}. Check network or admin permission."
                        self._updateStateFromThread.emit(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, msg)
                        self._statusFromThread.emit(msg)
                    else:
                        err = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()
                        tail = err.splitlines()[-1] if err else f"exit code {proc.returncode}"
                        self._updateStateFromThread.emit(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, f"Update failed: {tail}")
                        self._statusFromThread.emit(f"Update failed: {tail}")
                except Exception as exc:
                    self._updateStateFromThread.emit(False, True, False, self._latest_version, f"Retry Update ({target_label})", 0, f"Update failed: {exc}")
                    self._statusFromThread.emit(f"Update failed: {exc}")

            threading.Thread(target=_standalone_worker, daemon=True, name="native-update-install").start()

    engine = QQmlApplicationEngine()
    engine.addImportPath(str(NATIVE_ROOT / "ui"))
    engine.addImageProvider("art", ArtImageProvider())

    bridge = ShellBridge(offline_check=check_qml)
    app.aboutToQuit.connect(bridge.shutdown)
    engine.rootContext().setContextProperty("bridge", bridge)

    # Async-signal-safe POSIX SIGUSR1 (raise/fullscreen) & SIGUSR2 (minimize) bridge from launcher.py
    sig_sock_r = None
    sig_sock_w = None
    sig_notifier = None
    if hasattr(signal, "SIGUSR1") and hasattr(signal, "SIGUSR2"):
        try:
            sig_sock_r, sig_sock_w = socket.socketpair(socket.AF_UNIX, socket.SOCK_DGRAM)
            sig_sock_r.setblocking(False)
            sig_sock_w.setblocking(False)

            def _on_posix_layer_sig(signum: int, _frame: Any) -> None:
                try:
                    if sig_sock_w is not None:
                        sig_sock_w.send(b"R" if signum == signal.SIGUSR1 else b"M")
                except OSError:
                    pass

            def _drain_layer_signals() -> None:
                if sig_sock_r is None:
                    return
                while True:
                    try:
                        chunk = sig_sock_r.recv(16)
                    except BlockingIOError:
                        break
                    except OSError:
                        break
                    if not chunk:
                        break
                    for b in chunk:
                        if b == ord("R"):
                            bridge.syncGuideStateFromBackend()
                        elif b == ord("M"):
                            bridge.windowMinimizeRequested.emit()

            sig_notifier = QSocketNotifier(sig_sock_r.fileno(), QSocketNotifier.Type.Read, bridge)
            sig_notifier.activated.connect(_drain_layer_signals)
            signal.signal(signal.SIGUSR1, _on_posix_layer_sig)
            signal.signal(signal.SIGUSR2, _on_posix_layer_sig)

            def _cleanup_sig_socks() -> None:
                for sk in (sig_sock_r, sig_sock_w):
                    if sk is not None:
                        try:
                            sk.close()
                        except OSError:
                            pass

            app.aboutToQuit.connect(_cleanup_sig_socks)
        except Exception:
            pass

    qml_errors: List[str] = []
    try:
        engine.warnings.connect(lambda errs: qml_errors.extend(str(e.toString()) for e in errs))
    except Exception:
        pass

    qml_file = Path(__file__).resolve().parent / "Main.qml"
    engine.load(QUrl.fromLocalFile(str(qml_file)))
    if qml_errors:
        for err_line in qml_errors:
            print(err_line, file=sys.stderr, flush=True)
    if not engine.rootObjects():
        if not qml_errors:
            print("Failed to load Main.qml (no QML details reported)", file=sys.stderr, flush=True)
        return 1

    if check_qml:
        fatal_markers = (
            "is not a type",
            "ReferenceError",
            "TypeError",
            "SyntaxError",
            "Cannot assign",
            "Cannot read property",
            "Unable to assign",
            "is not installed",
            "module \"",
            "error:",
        )
        fatal_errors = [
            ln for ln in qml_errors
            if any(marker.lower() in ln.lower() for marker in fatal_markers)
        ]
        if fatal_errors:
            print(f"QML check failed with {len(fatal_errors)} fatal error(s).", file=sys.stderr, flush=True)
            return 1
        print("QML check passed: Main.qml loaded cleanly.", flush=True)
        return 0

    # Acknowledge a healthy startup only AFTER Main.qml loads successfully
    if read_pending_update() is not None:
        clear_pending_update()

    return app.exec()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc(file=sys.stderr)
        sys.stderr.flush()
        raise SystemExit(1)
