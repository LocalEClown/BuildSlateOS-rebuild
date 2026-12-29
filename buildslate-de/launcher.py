#!/usr/bin/env python3
"""
Couch launcher v0.3.4 - helper for Linux (Fedora KDE / SteamOS).

Preserves all v0.1-v0.3.1 functionality:
- Steam & non-Steam shortcuts.vdf scanner, ES-DE detection, Wine/umu-launcher .exe launching
- Exact YouTube Leanback TV URL (youtube.com/tv), PS5_UA user-agent, and Chromium fullscreen args
- grid.jpg / hero.jpg / animated webm & SteamGridDB artwork + KHInsider/YouTube OST theme audio
- ~/.config/buildslate-de/config.json persistence, rotating backups, and launcher.log
- Dolphin-style places, USB/drive detection, safe local media serving, and Steam movie uploads

Extends v0.3.4 with:
- Active game/app session tracking (/api/launch-status, /api/resume-launcher) to pause launcher audio/video/SFX
- 2.5s Hold Select exit watcher across apps and games
- Per-app virtual controller input bridge (/dev/uinput with ydotool/xdotool fallback) for Stick/D-Pad Arrows, A/B -> Enter/Esc, and Right-Stick Cursor + LT/RT clicks
- Per-item inputBridge override persistence (/api/set-item-meta)
"""
import argparse
import atexit
import base64
import fcntl
import glob
import hashlib
import hmac
import html
import json
import mimetypes
import os
import queue
import re
import secrets
import select
import shlex
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError, as_completed
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = "0.9.27"
GUIDE_DEFAULT_WIDTH_PX = 380
GUIDE_MIN_WIDTH_PX = 240
GUIDE_MAX_WIDTH_PX = 760


def _clamp_guide_width(val, default: int = GUIDE_DEFAULT_WIDTH_PX) -> int:
    try:
        n = int(round(float(val)))
        return max(GUIDE_MIN_WIDTH_PX, min(GUIDE_MAX_WIDTH_PX, n))
    except Exception:
        return int(default)


APP_DIR = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.expanduser("~")
_XDG_CONFIG_ROOT = os.environ.get("XDG_CONFIG_HOME") or os.path.join(HOME, ".config")
LEGACY_CONFIG_DIR = os.path.join(_XDG_CONFIG_ROOT, "custom-launcher")
CONFIG_DIR = os.path.join(_XDG_CONFIG_ROOT, "buildslate-de")
CONFIG_FILE = os.path.join(CONFIG_DIR, "config.json")
BACKUPS_DIR = os.path.join(CONFIG_DIR, "backups")
MIGRATION_RECEIPT_FILE = os.path.join(CONFIG_DIR, ".migrated-from-custom-launcher.json")
MEDIA_DIR = os.path.join(CONFIG_DIR, "media")
MAX_AUTO_BACKUPS = 5
MAX_MANUAL_BACKUPS = 10
MAX_PRERESTORE_BACKUPS = 5
_CONFIG_RECOVERY_NOTICE = None

SESSION_TOKEN = secrets.token_urlsafe(32)
SESSION_COOKIE_NAME = "buildslate_de_session"
_LAUNCH_NONCES = {}
_LAUNCH_NONCES_LOCK = threading.Lock()
_RUNTIME_TOKEN_PATH = ""
_PERMISSION_HARDENING_REPORT = {"checkedAt": 0, "files": [], "changedFiles": []}

_LAUNCHER_BROWSER_PROC = None
_NATIVE_SHELL_PROC = None
_OVERLAY_HOST_PROC = None
_OVERLAY_HOST_BACKEND = "none"
_OVERLAY_GUIDE_LAYER = False
_OVERLAY_PROBE_DONE = False
_OSD_BANNER_TEXT = ""
_OSD_BANNER_UNTIL = 0.0
_SERVER_PORT = 8777
_SERVER_REF = None
_SHELL_SWITCH_TARGET = None  # "native" | "legacy" | None
_SHELL_RESTART_REQUESTED = False
_NATIVE_SHELL_ACTIVE = False
_LAST_NATIVE_FALLBACK_REASON = ""
_MOUSE_MODE_ACTIVE = False
_MOUSE_MODE_SEQ = 0
_MOUSE_MODE_FORCE_SEQ = 0
_GUIDE_LAST_TOGGLE_TS = 0.0
_LAST_FOREGROUND_WIN = None
_STEAMCMD_INSTALL_STATE = {"installing": False, "status": "", "error": ""}
_SHELL_METRICS = {}
_STEAM_MANGOHUD_ENV_ACTIVE = False
FONTS_DIR = os.path.join(CONFIG_DIR, "fonts")
SOUNDS_DIR = os.path.join(CONFIG_DIR, "sounds")
LOG_FILE = os.path.join(CONFIG_DIR, "launcher.log")

KINDS = {
    "grid": ("webm", "webp", "gif", "png", "jpg", "jpeg", "svg"),
    "hero": ("webm", "webp", "gif", "png", "jpg", "jpeg", "svg"),
    "logo": ("png", "webp", "svg", "jpg", "jpeg", "gif"),
    "video": ("mp4", "webm", "gif"),
    "music": ("mp3", "ogg", "opus", "m4a", "wav", "flac", "webm"),
}
IMG_EXT = {"jpg", "jpeg", "png", "webp", "gif", "svg"}
MEDIA_DOWNLOAD_EXT = IMG_EXT | {"webm", "mp4"}
VID_EXT = {"mp4", "webm", "gif"}
FONT_EXT = {"ttf", "otf", "woff", "woff2"}
AUDIO_EXT = {"wav", "ogg", "mp3", "opus", "m4a", "flac"}
RUN_EXT = {".exe", ".sh", ".appimage", ".desktop"}
SAFE_LOCAL_EXT = IMG_EXT | VID_EXT | FONT_EXT | AUDIO_EXT

HIDE_PREFIXES = (
    "Proton",
    "Steam Linux Runtime",
    "Steamworks Common Redistributables",
    "Steamworks",
    "Steam Runtime",
    "SteamVR",
    "Steam Controller",
)
STEAM_NON_GAME_APPIDS = {
    228980,   # Steamworks Common Redistributables
    250820,   # SteamVR
    858280,   # Proton 3.7
    930400,   # Proton 3.7 Beta
    961940,   # Proton 3.16
    996510,   # Proton 3.16 Beta
    1054830,  # Proton 4.2
    1070560,  # Steam Linux Runtime 1.0 (scout)
    1113280,  # Proton 4.11
    1161040,  # Steam Linux Runtime
    1245040,  # Proton 5.0
    1391110,  # Steam Linux Runtime 2.0 (soldier)
    1420170,  # Proton 5.13
    1493710,  # Proton Experimental
    1580130,  # Proton 6.3
    1628350,  # Steam Linux Runtime 3.0 (sniper)
    1826330,  # Proton EasyAntiCheat Runtime
    1887720,  # Proton 7.0
    2180100,  # Proton Hotfix
    2230260,  # Proton BattlEye Runtime
    2348590,  # Proton 8.0
    2805730,  # Proton 9.0
    3658110,  # Proton 10.0
}
EMU_WORDS = (
    "retroarch", "dolphin", "pcsx2", "rpcs3", "ppsspp", "duckstation", "cemu", "citra", "melonds",
    "xemu", "es-de", "emulationstation", "emudeck", "flycast", "mgba", "snes9x", "ryujinx", "yuzu",
)
PS5_UA = "Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15"
SGDB_BASE = "https://www.steamgriddb.com/api/v2"

DEFAULT_CONFIG = {
    "steam_autostart": True,
    "hidden": [],
    "apps": [
        {"id": "youtube", "title": "YouTube", "url": "https://www.youtube.com/tv", "user_agent": PS5_UA},
        {"id": "twitch", "title": "Twitch", "url": "https://www.twitch.tv"},
    ],
    "custom_games": [],
    "media_overrides": {},
    "title_overrides": {},
    "description_overrides": {},
    "type_overrides": {},
    "input_bridge_overrides": {},
    "custom_playtime": {},
    "music_cache": {},
    "meta_cache": {},
    "steamgriddb_api_key": "",
    "storefronts": {
        "steamId": "",
        "steamApiKey": "",
        "gogLinked": False,
        "gogUser": "",
        "epicLinked": False,
        "epicUser": "",
        "lastSyncAt": 0,
        "catalog": [],
    },
    "ui": {},
}

VERBOSE = False
DRY_LAUNCH = False
_log_fp = None


# ---------------------------------------------------------------- logging / messages
def log(*a):
    line = " ".join(str(x) for x in a)
    try:
        print(line, flush=True)
    except Exception:
        pass
    try:
        if _log_fp:
            _log_fp.write(time.strftime("%H:%M:%S ") + line + "\n")
            _log_fp.flush()
    except Exception:
        pass


def open_log():
    global _log_fp
    try:
        os.makedirs(CONFIG_DIR, exist_ok=True)
        if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 500000:
            os.remove(LOG_FILE)
        _log_fp = open(LOG_FILE, "a")
    except Exception:
        _log_fp = None


def _dialog(kind, msg):
    cmds = {
        "error": (["kdialog", "--error", msg], ["zenity", "--error", "--text=" + msg]),
        "info": (["kdialog", "--msgbox", msg], ["zenity", "--info", "--text=" + msg]),
    }[kind]
    for cmd in cmds + (["notify-send", "Launcher", msg],):
        if shutil.which(cmd[0]):
            try:
                subprocess.run(cmd, timeout=120)
                return
            except Exception:
                pass


def alert(msg):
    log("ALERT:", msg)
    _dialog("error", msg)


def info(msg):
    log("INFO:", msg)
    _dialog("info", msg)


# ---------------------------------------------------------------- config, migration & backups
_cfg_lock = threading.Lock()
_MIGRATION_SKIP_DIRS = {
    "Cache", "Code Cache", "GPUCache", "GrShaderCache", "ShaderCache",
    "Service Worker", "Crashpad", "BrowserMetrics", "DawnCache", "DawnGraphiteCache",
    "DawnWebGPUCache", "__pycache__",
}
_MIGRATION_SKIP_FILES = {
    "SingletonLock", "SingletonCookie", "SingletonSocket", "lockfile",
}


def _write_private_bytes_atomic(path, raw_bytes):
    """Write sensitive file bytes atomically with owner-only 0600 permissions."""
    parent = os.path.dirname(os.path.abspath(path))
    os.makedirs(parent, exist_ok=True)
    tmp = "%s.tmp.%d" % (path, os.getpid())
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, raw_bytes)
        os.fsync(fd)
    finally:
        os.close(fd)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _write_private_json_atomic(path, payload):
    """Write sensitive JSON (OAuth tokens, config, session token) atomically with owner-only 0600 permissions."""
    raw = json.dumps(payload, indent=2).encode("utf-8")
    _write_private_bytes_atomic(path, raw)


def _runtime_token_path():
    rt = (os.environ.get("XDG_RUNTIME_DIR") or "").strip()
    if rt and os.path.isdir(rt):
        base = os.path.join(rt, "buildslate-de")
    else:
        st_root = os.environ.get("XDG_STATE_HOME") or os.path.join(HOME, ".local", "state")
        base = os.path.join(st_root, "buildslate-de")
    return os.path.join(base, "session.token")


def _write_runtime_session_token(port):
    global _RUNTIME_TOKEN_PATH
    try:
        tp = _runtime_token_path()
        parent = os.path.dirname(tp)
        os.makedirs(parent, mode=0o700, exist_ok=True)
        try:
            os.chmod(parent, 0o700)
        except OSError:
            pass
        _write_private_json_atomic(tp, {
            "token": SESSION_TOKEN,
            "port": int(port),
            "pid": os.getpid(),
            "version": VERSION,
        })
        _RUNTIME_TOKEN_PATH = tp
        return tp
    except Exception as e:
        log("Warning: could not write runtime session token file:", e)
        return ""


def _remove_runtime_session_token():
    global _RUNTIME_TOKEN_PATH
    tp = _RUNTIME_TOKEN_PATH or _runtime_token_path()
    _RUNTIME_TOKEN_PATH = ""
    if tp and os.path.isfile(tp):
        try:
            os.unlink(tp)
        except OSError:
            pass


atexit.register(_remove_runtime_session_token)


def _mint_launch_nonce(ttl_sec=30.0):
    now = time.monotonic()
    nonce = secrets.token_urlsafe(24)
    with _LAUNCH_NONCES_LOCK:
        expired = [k for k, exp in _LAUNCH_NONCES.items() if exp <= now]
        for k in expired:
            _LAUNCH_NONCES.pop(k, None)
        _LAUNCH_NONCES[nonce] = now + float(ttl_sec)
    return nonce


def _consume_launch_nonce(nonce):
    cand = str(nonce or "").strip()
    if not cand:
        return False
    now = time.monotonic()
    with _LAUNCH_NONCES_LOCK:
        expired = [k for k, exp in _LAUNCH_NONCES.items() if exp <= now]
        for k in expired:
            _LAUNCH_NONCES.pop(k, None)
        matched_key = None
        for k in list(_LAUNCH_NONCES.keys()):
            if hmac.compare_digest(k, cand):
                matched_key = k
        if matched_key is None:
            return False
        exp = _LAUNCH_NONCES.pop(matched_key, 0.0)
        return exp > now


def _collect_secret_file_targets():
    targets = [
        os.path.join(CONFIG_DIR, "gog_auth.json"),
        os.path.join(CONFIG_DIR, "epic_auth.json"),
        os.path.join(CONFIG_DIR, "config.json"),
        os.path.join(HOME, ".config", "legendary", "user.json"),
    ]
    if os.path.isdir(BACKUPS_DIR):
        for fn in sorted(os.listdir(BACKUPS_DIR)):
            if fn.endswith(".json") and not fn.endswith(".tmp"):
                targets.append(os.path.join(BACKUPS_DIR, fn))
    if os.path.abspath(LEGACY_CONFIG_DIR) != os.path.abspath(CONFIG_DIR):
        for tok_fn in ("gog_auth.json", "epic_auth.json"):
            targets.append(os.path.join(LEGACY_CONFIG_DIR, tok_fn))
    if _RUNTIME_TOKEN_PATH:
        targets.append(_RUNTIME_TOKEN_PATH)
    seen = set()
    uniq = []
    for fp in targets:
        ap = os.path.abspath(fp)
        if ap not in seen:
            seen.add(ap)
            uniq.append(ap)
    return uniq


def _harden_secret_permissions(record_report=True):
    """Ensure all OAuth token files, config.json, settings backups, and runtime token are owner-only (0600)."""
    global _PERMISSION_HARDENING_REPORT
    checked = []
    changed = []
    for fp in _collect_secret_file_targets():
        if os.path.islink(fp) or not os.path.isfile(fp):
            continue
        try:
            old_mode = stat.S_IMODE(os.stat(fp).st_mode)
            old_str = oct(old_mode)[2:].zfill(3)
            was_changed = old_mode != 0o600
            if was_changed:
                os.chmod(fp, 0o600)
            new_mode = stat.S_IMODE(os.stat(fp).st_mode)
            new_str = oct(new_mode)[2:].zfill(3)
            entry = {
                "path": fp,
                "name": os.path.basename(fp),
                "previousMode": old_str,
                "mode": new_str,
                "changed": bool(was_changed and new_mode == 0o600),
            }
            checked.append(entry)
            if entry["changed"]:
                changed.append(entry)
        except OSError as e:
            checked.append({
                "path": fp,
                "name": os.path.basename(fp),
                "previousMode": "unknown",
                "mode": "unknown",
                "changed": False,
                "error": str(e),
            })
    report = {
        "checkedAt": int(time.time()),
        "files": checked,
        "changedFiles": changed,
    }
    if record_report:
        _PERMISSION_HARDENING_REPORT = report
    return report


_harden_token_permissions = _harden_secret_permissions


def _get_security_status(cfg=None):
    c = cfg if isinstance(cfg, dict) else load_config()
    rep = _PERMISSION_HARDENING_REPORT if isinstance(_PERMISSION_HARDENING_REPORT, dict) else {"files": [], "changedFiles": []}
    return {
        "sessionTokenActive": bool(SESSION_TOKEN),
        "runtimeTokenPath": _RUNTIME_TOKEN_PATH or _runtime_token_path(),
        "secretFiles": list(rep.get("files") or []),
        "changedFiles": list(rep.get("changedFiles") or []),
        "checkedCount": len(rep.get("files") or []),
        "protectedCount": len(rep.get("files") or []),
        "changedCount": len(rep.get("changedFiles") or []),
        "sgdb": _sgdb_key_status(c),
    }


def _rewrite_legacy_paths_in_obj(obj, legacy_root, new_root):
    """Rewrite stored ~/.config/custom-launcher/... paths when the copied file exists in ~/.config/buildslate-de/."""
    prefix = legacy_root.rstrip("/") + os.sep
    if isinstance(obj, str):
        if obj.startswith(prefix):
            cand = os.path.join(new_root, obj[len(prefix):])
            if os.path.exists(cand):
                return cand
        return obj
    if isinstance(obj, list):
        return [_rewrite_legacy_paths_in_obj(x, legacy_root, new_root) for x in obj]
    if isinstance(obj, dict):
        return {k: _rewrite_legacy_paths_in_obj(v, legacy_root, new_root) for k, v in obj.items()}
    return obj


def _copy_missing_tree(src_root, dst_root):
    """Copy files from legacy config folder into new config folder without overwriting existing files."""
    copied = 0
    for cur_dir, dirnames, filenames in os.walk(src_root):
        rel_dir = os.path.relpath(cur_dir, src_root)
        # Skip heavy transient browser caches so first-start migration stays instant
        dirnames[:] = [
            d for d in dirnames
            if d not in _MIGRATION_SKIP_DIRS and not os.path.islink(os.path.join(cur_dir, d))
        ]
        target_dir = dst_root if rel_dir == "." else os.path.join(dst_root, rel_dir)
        os.makedirs(target_dir, exist_ok=True)
        for fn in filenames:
            if fn in _MIGRATION_SKIP_FILES or fn.endswith(".tmp"):
                continue
            src_f = os.path.join(cur_dir, fn)
            dst_f = os.path.join(target_dir, fn)
            if os.path.islink(src_f) or not os.path.isfile(src_f):
                continue
            if os.path.exists(dst_f):
                continue
            try:
                shutil.copy2(src_f, dst_f)
                copied += 1
            except Exception:
                pass
    return copied


def _migrate_legacy_config_dir():
    """One-time copy-only migration from ~/.config/custom-launcher/ to ~/.config/buildslate-de/."""
    try:
        leg = os.path.abspath(LEGACY_CONFIG_DIR)
        cur = os.path.abspath(CONFIG_DIR)
        if leg == cur or not os.path.isdir(leg):
            return None
        if os.path.isfile(MIGRATION_RECEIPT_FILE):
            return None
        os.makedirs(cur, exist_ok=True)
        had_cfg_before = os.path.isfile(CONFIG_FILE)
        copied = _copy_missing_tree(leg, cur)
        # Update any embedded ~/.config/custom-launcher/ file paths inside the freshly copied config.json
        if not had_cfg_before and os.path.isfile(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                    parsed = json.load(f)
                if isinstance(parsed, dict):
                    rewritten = _rewrite_legacy_paths_in_obj(parsed, leg, cur)
                    if rewritten != parsed:
                        tmp = CONFIG_FILE + ".migrate.tmp"
                        with open(tmp, "w", encoding="utf-8") as f:
                            json.dump(rewritten, f, indent=2)
                        os.replace(tmp, CONFIG_FILE)
            except Exception:
                pass
        _harden_token_permissions()
        receipt = {
            "migratedAt": int(time.time()),
            "fromDir": LEGACY_CONFIG_DIR,
            "toDir": CONFIG_DIR,
            "copiedFiles": copied,
            "noticeSeen": False,
        }
        tmp_r = MIGRATION_RECEIPT_FILE + ".tmp"
        with open(tmp_r, "w", encoding="utf-8") as f:
            json.dump(receipt, f, indent=2)
        os.replace(tmp_r, MIGRATION_RECEIPT_FILE)
        return receipt
    except Exception as e:
        log("Warning: legacy settings copy migration hit an error:", e)
        return None


def _read_migration_receipt():
    try:
        if os.path.isfile(MIGRATION_RECEIPT_FILE):
            with open(MIGRATION_RECEIPT_FILE, "r", encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return d
    except Exception:
        pass
    return None


def _ack_config_notices():
    global _CONFIG_RECOVERY_NOTICE
    if isinstance(_CONFIG_RECOVERY_NOTICE, dict):
        _CONFIG_RECOVERY_NOTICE["noticeSeen"] = True
    rec = _read_migration_receipt()
    if isinstance(rec, dict) and not rec.get("noticeSeen"):
        rec["noticeSeen"] = True
        try:
            tmp_r = MIGRATION_RECEIPT_FILE + ".tmp"
            with open(tmp_r, "w", encoding="utf-8") as f:
                json.dump(rec, f, indent=2)
            os.replace(tmp_r, MIGRATION_RECEIPT_FILE)
        except Exception:
            pass


def _parse_config_bytes(raw_bytes):
    d = json.loads(raw_bytes.decode("utf-8"))
    if not isinstance(d, dict):
        raise ValueError("config.json must contain a JSON object")
    return d


def _format_backup_label(kind, ts):
    kind_title = {
        "manual": "Manual",
        "auto": "Auto",
        "pre-restore": "Pre-Restore",
        "legacy": "Old Folder Backup",
    }.get(kind, "Backup")
    try:
        when = time.strftime("%b %d, %I:%M:%S %p", time.localtime(ts))
    except Exception:
        when = str(int(ts or 0))
    return "%s · %s" % (kind_title, when)


def _prune_config_backups(kind, keep_limit):
    if not os.path.isdir(BACKUPS_DIR):
        return
    prefix = kind + "-"
    entries = []
    for fn in os.listdir(BACKUPS_DIR):
        if fn.startswith(prefix) and fn.endswith(".json"):
            fp = os.path.join(BACKUPS_DIR, fn)
            if os.path.isfile(fp):
                try:
                    entries.append((os.path.getmtime(fp), fn, fp))
                except OSError:
                    pass
    entries.sort(key=lambda x: (x[0], x[1]), reverse=True)
    for _, _, old_fp in entries[keep_limit:]:
        try:
            os.unlink(old_fp)
        except OSError:
            pass


def _create_config_backup(kind="auto", skip_if_identical=True):
    """Save a validated backup copy of the current config.json into ~/.config/buildslate-de/backups/."""
    if kind not in ("auto", "manual", "pre-restore"):
        kind = "manual"
    if not os.path.isfile(CONFIG_FILE):
        return None
    try:
        with open(CONFIG_FILE, "rb") as f:
            raw = f.read()
        _parse_config_bytes(raw)
    except Exception:
        return None

    os.makedirs(BACKUPS_DIR, exist_ok=True)
    if skip_if_identical and kind == "auto":
        cur_sha = hashlib.sha256(raw).hexdigest()
        existing = []
        for fn in os.listdir(BACKUPS_DIR):
            if fn.startswith("auto-") and fn.endswith(".json"):
                fp = os.path.join(BACKUPS_DIR, fn)
                if os.path.isfile(fp):
                    try:
                        existing.append((os.path.getmtime(fp), fn, fp))
                    except OSError:
                        pass
        if existing:
            existing.sort(key=lambda x: (x[0], x[1]), reverse=True)
            try:
                with open(existing[0][2], "rb") as ef:
                    if hashlib.sha256(ef.read()).hexdigest() == cur_sha:
                        return None
            except OSError:
                pass

    now = time.time()
    stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(now))
    name = "%s-%s.json" % (kind, stamp)
    dest = os.path.join(BACKUPS_DIR, name)
    idx = 1
    while os.path.exists(dest) and idx < 100:
        name = "%s-%s-%02d.json" % (kind, stamp, idx)
        dest = os.path.join(BACKUPS_DIR, name)
        idx += 1

    _write_private_bytes_atomic(dest, raw)

    limit = {
        "auto": MAX_AUTO_BACKUPS,
        "manual": MAX_MANUAL_BACKUPS,
        "pre-restore": MAX_PRERESTORE_BACKUPS,
    }[kind]
    _prune_config_backups(kind, limit)
    return {
        "id": name,
        "kind": kind,
        "timestamp": int(now),
        "sizeBytes": len(raw),
        "label": _format_backup_label(kind, now),
    }


def _list_config_backups():
    backups = []
    if os.path.isdir(BACKUPS_DIR):
        for fn in os.listdir(BACKUPS_DIR):
            if not fn.endswith(".json") or fn.endswith(".tmp"):
                continue
            fp = os.path.join(BACKUPS_DIR, fn)
            if not os.path.isfile(fp):
                continue
            if fn.startswith("manual-"):
                kind = "manual"
            elif fn.startswith("pre-restore-"):
                kind = "pre-restore"
            elif fn.startswith("auto-"):
                kind = "auto"
            else:
                continue
            try:
                st = os.stat(fp)
                ts = int(st.st_mtime)
                backups.append({
                    "id": fn,
                    "kind": kind,
                    "timestamp": ts,
                    "sizeBytes": int(st.st_size),
                    "label": _format_backup_label(kind, ts),
                })
            except OSError:
                pass
    backups.sort(key=lambda b: (b["timestamp"], b["id"]), reverse=True)

    legacy_cfg = os.path.join(LEGACY_CONFIG_DIR, "config.json")
    legacy_exists = os.path.isfile(legacy_cfg)
    if legacy_exists and os.path.abspath(LEGACY_CONFIG_DIR) != os.path.abspath(CONFIG_DIR):
        try:
            st = os.stat(legacy_cfg)
            ts = int(st.st_mtime)
            backups.append({
                "id": "legacy",
                "kind": "legacy",
                "timestamp": ts,
                "sizeBytes": int(st.st_size),
                "label": _format_backup_label("legacy", ts),
            })
        except OSError:
            pass

    rec = _read_migration_receipt()
    mig_notice = rec if (isinstance(rec, dict) and not rec.get("noticeSeen")) else None
    recov_notice = _CONFIG_RECOVERY_NOTICE if (isinstance(_CONFIG_RECOVERY_NOTICE, dict) and not _CONFIG_RECOVERY_NOTICE.get("noticeSeen")) else None
    return {
        "ok": True,
        "configDir": CONFIG_DIR,
        "backupsDir": BACKUPS_DIR,
        "legacyDir": LEGACY_CONFIG_DIR,
        "legacyExists": os.path.isdir(LEGACY_CONFIG_DIR),
        "maxAutoBackups": MAX_AUTO_BACKUPS,
        "backups": backups,
        "notices": {
            "migration": mig_notice,
            "recovery": recov_notice,
        },
    }


def _recover_corrupt_config(err):
    """Quarantine a corrupted config.json and auto-restore the newest valid backup."""
    global _CONFIG_RECOVERY_NOTICE
    corrupt_name = ""
    if os.path.isfile(CONFIG_FILE):
        corrupt_name = "config.json.corrupt-" + time.strftime("%Y%m%d-%H%M%S")
        try:
            os.replace(CONFIG_FILE, os.path.join(CONFIG_DIR, corrupt_name))
        except OSError:
            corrupt_name = ""

    candidates = []
    if os.path.isdir(BACKUPS_DIR):
        for fn in os.listdir(BACKUPS_DIR):
            if fn.endswith(".json") and not fn.endswith(".tmp"):
                fp = os.path.join(BACKUPS_DIR, fn)
                if os.path.isfile(fp):
                    try:
                        candidates.append((os.path.getmtime(fp), fn, fp))
                    except OSError:
                        pass
        candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)

    legacy_cfg = os.path.join(LEGACY_CONFIG_DIR, "config.json")
    if os.path.isfile(legacy_cfg) and os.path.abspath(LEGACY_CONFIG_DIR) != os.path.abspath(CONFIG_DIR):
        candidates.append((0, "custom-launcher/config.json", legacy_cfg))

    for _, label_id, cand_path in candidates:
        try:
            with open(cand_path, "rb") as f:
                raw = f.read()
            parsed = _parse_config_bytes(raw)
            _write_private_bytes_atomic(CONFIG_FILE, raw)
            _CONFIG_RECOVERY_NOTICE = {
                "recovered": True,
                "source": label_id,
                "corruptCopy": corrupt_name,
                "timestamp": int(time.time()),
                "noticeSeen": False,
            }
            log("Auto-recovered corrupted config.json from backup:", label_id, "(error was:", err, ")")
            return parsed
        except Exception:
            continue
    return None


def _restore_config_backup(backup_id):
    """Validate and atomically restore a selected backup into config.json (saving a pre-restore copy first)."""
    bid = str(backup_id or "").strip()
    if not bid:
        return False, "No backup selected.", None
    if bid == "legacy":
        src_path = os.path.join(LEGACY_CONFIG_DIR, "config.json")
        if not os.path.isfile(src_path):
            return False, "No legacy backup found in ~/.config/custom-launcher/config.json.", None
        kind = "legacy"
    else:
        if not re.match(r"^(?:auto|manual|pre-restore)-[0-9]{8}-[0-9]{6}(?:-[0-9]{2})?\.json$", bid):
            return False, "Invalid backup identifier.", None
        src_path = os.path.join(BACKUPS_DIR, bid)
        if not os.path.isfile(src_path):
            return False, "Selected backup file no longer exists.", None
        kind = bid.split("-", 1)[0]

    try:
        with open(src_path, "rb") as f:
            raw = f.read()
        parsed = _parse_config_bytes(raw)
    except Exception as e:
        return False, "Backup file is damaged and cannot be restored (%s)." % e, None

    if bid == "legacy":
        parsed = _rewrite_legacy_paths_in_obj(parsed, os.path.abspath(LEGACY_CONFIG_DIR), os.path.abspath(CONFIG_DIR))
        raw = json.dumps(parsed, indent=2).encode("utf-8")

    with _cfg_lock:
        _create_config_backup("pre-restore", skip_if_identical=False)
        _write_private_bytes_atomic(CONFIG_FILE, raw)

    ts = int(os.path.getmtime(src_path))
    label = _format_backup_label(kind, ts)
    return True, "Restored settings backup (%s)." % label, {
        "restoredId": bid,
        "label": label,
        "ui": parsed.get("ui") if isinstance(parsed.get("ui"), dict) else {},
    }


def read_user_config(strict=False):
    try:
        with open(CONFIG_FILE, "rb") as f:
            return _parse_config_bytes(f.read())
    except FileNotFoundError:
        return {}
    except Exception as e:
        recovered = _recover_corrupt_config(e)
        if isinstance(recovered, dict):
            return recovered
        if strict:
            raise ValueError("config.json has a mistake (%s) and no valid backup was available." % e)
        log("Could not read config.json:", e)
        return {}


def update_user_config(fn):
    with _cfg_lock:
        d = read_user_config(strict=True)
        fn(d)
        os.makedirs(CONFIG_DIR, exist_ok=True)
        new_raw = json.dumps(d, indent=2).encode("utf-8")
        # Keep rotating automatic backup of existing valid config.json before overwriting
        if os.path.isfile(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, "rb") as cur_f:
                    cur_raw = cur_f.read()
                if cur_raw != new_raw:
                    _create_config_backup("auto", skip_if_identical=True)
            except OSError:
                pass
        _write_private_bytes_atomic(CONFIG_FILE, new_raw)


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    try:
        os.makedirs(CONFIG_DIR, exist_ok=True)
        if not os.path.exists(CONFIG_FILE):
            _write_private_json_atomic(CONFIG_FILE, DEFAULT_CONFIG)
        cfg.update(read_user_config())
    except Exception as e:
        log("Could not prepare config, using defaults:", e)
    return cfg


# ---------------------------------------------------------------- VDF parsing
def parse_text_vdf(text):
    tokens = re.findall(r'"((?:[^"\\]|\\.)*)"|([{}])', text)
    pos = 0

    def obj():
        nonlocal pos
        d = {}
        while pos < len(tokens):
            s, brace = tokens[pos]
            if brace == "}":
                pos += 1
                return d
            key = s
            pos += 1
            if pos >= len(tokens):
                break
            s2, b2 = tokens[pos]
            if b2 == "{":
                pos += 1
                d[key] = obj()
            else:
                d[key] = s2
                pos += 1
        return d

    return obj()


def parse_binary_vdf(data):
    pos = 0

    def cstr():
        nonlocal pos
        end = data.index(b"\x00", pos)
        s = data[pos:end].decode("utf-8", "replace")
        pos = end + 1
        return s

    def mapping():
        nonlocal pos
        out = {}
        while pos < len(data):
            t = data[pos]
            pos += 1
            if t == 8:
                return out
            key = cstr()
            if t == 0:
                out[key] = mapping()
            elif t == 1:
                out[key] = cstr()
            elif t == 2:
                out[key] = struct.unpack_from("<I", data, pos)[0]
                pos += 4
            else:
                raise ValueError("unknown VDF type %d" % t)
        return out

    return mapping()


def read_text(path):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


# ---------------------------------------------------------------- Steam discovery
def _steam_cdn_art(appid):
    aid = int(appid)
    base = "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/%d" % aid
    return {
        "grid": base + "/library_600x900_2x.jpg",
        "gridFallback": base + "/header.jpg",
        "hero": base + "/library_hero.jpg",
        "logo": base + "/logo.png",
    }


def _is_hidden_steam_app(appid, name=""):
    try:
        aid = int(appid or 0)
    except Exception:
        aid = 0
    if aid in STEAM_NON_GAME_APPIDS:
        return True
    nm = str(name or "").strip()
    if not nm:
        return False
    if nm.startswith(HIDE_PREFIXES):
        return True
    low = nm.lower()
    if any(tok in low for tok in ("steam linux runtime", "steamworks common", "proton experimental", "proton hotfix", "proton battleye", "proton easyanticheat")):
        return True
    return False


def find_all_steam_roots(override=None):
    cands = [override] if override else []
    cands += [
        os.path.join(HOME, ".local/share/Steam"),
        os.path.join(HOME, ".steam/steam"),
        os.path.join(HOME, ".steam/root"),
        os.path.join(HOME, ".steam/debian-installation"),
        os.path.join(HOME, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
        os.path.join(HOME, ".var/app/com.valvesoftware.Steam/data/Steam"),
        os.path.join(HOME, "snap/steam/common/.local/share/Steam"),
    ]
    seen, out = set(), []
    for c in cands:
        if c and (os.path.isdir(os.path.join(c, "steamapps")) or os.path.isdir(os.path.join(c, "userdata"))):
            rp = os.path.realpath(c)
            if rp not in seen:
                seen.add(rp)
                out.append(rp)
    return out


def find_steam_root(override=None):
    roots = find_all_steam_roots(override)
    return roots[0] if roots else None


def steam_library_paths(root):
    roots = []
    if root and os.path.isdir(root):
        roots.append(os.path.realpath(root))
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)
    paths = list(roots)
    for r in roots:
        for rel in ("steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"):
            p = os.path.join(r, rel)
            if not os.path.isfile(p):
                continue
            try:
                parsed = parse_text_vdf(read_text(p))
                data = _walk_vdf_ci(parsed, "libraryfolders") or parsed.get("libraryfolders", {})
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            for v in data.values():
                path = None
                if isinstance(v, dict):
                    path = v.get("path") or v.get("Path")
                elif isinstance(v, str):
                    path = v
                if isinstance(path, str) and path.strip() and os.path.isdir(path.strip()):
                    paths.append(os.path.realpath(path.strip()))
    # Also probe common mounted SteamLibrary folders & direct drive steamapps so secondary drives are never missed
    probe_globs = [
        os.path.join(HOME, "Games", "SteamLibrary"),
        os.path.join(HOME, "Games"),
        os.path.join(HOME, "SteamLibrary"),
        "/mnt/*",
        "/mnt/*/SteamLibrary",
        "/mnt/*/*",
        "/mnt/*/*/SteamLibrary",
        "/media/*/*",
        "/media/*/*/SteamLibrary",
        "/run/media/*/*",
        "/run/media/*/*/SteamLibrary",
    ]
    for pat in probe_globs:
        for cand in glob.glob(pat):
            if os.path.isdir(os.path.join(cand, "steamapps")):
                paths.append(os.path.realpath(cand))
    seen, out = set(), []
    for p in paths:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def _human_drive_label(path_str, raw_label="", is_default=False):
    lbl = str(raw_label or "").strip()
    if lbl:
        return lbl
    p = os.path.realpath(path_str) if os.path.exists(path_str) else str(path_str)
    home = os.path.realpath(os.path.expanduser("~"))
    if is_default or p.startswith(home + os.sep) or p == home:
        return "Internal Drive (Home)"
    base = os.path.basename(p.rstrip(os.sep))
    if base.lower() in ("steamlibrary", "steam", "games"):
        parent_base = os.path.basename(os.path.dirname(p.rstrip(os.sep)))
        if parent_base and parent_base not in ("mnt", "media", "run"):
            return parent_base
    return base or p


def list_steam_install_libraries(root=None):
    """Return all configured Steam library folders plus mounted secondary drives with real disk space stats."""
    libraries = []
    seen_paths = set()
    seen_mounts = set()

    def _mount_root(p):
        cur = os.path.realpath(p)
        while cur and cur != os.sep and not os.path.ismount(cur):
            parent = os.path.dirname(cur)
            if parent == cur:
                break
            cur = parent
        return cur or os.sep

    def _disk_stats(p):
        probe = p
        while probe and not os.path.exists(probe):
            parent = os.path.dirname(probe)
            if parent == probe:
                break
            probe = parent
        try:
            du = shutil.disk_usage(probe or "/")
            return int(du.total), int(du.used), int(du.free)
        except OSError:
            return 0, 0, 0

    roots = []
    if root and os.path.isdir(root):
        roots.append(os.path.realpath(root))
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)

    # 1. Read real libraryfolders.vdf entries first
    for r in roots:
        for rel in ("steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"):
            vdf_path = os.path.join(r, rel)
            if not os.path.isfile(vdf_path):
                continue
            try:
                parsed = parse_text_vdf(read_text(vdf_path))
                data = _walk_vdf_ci(parsed, "libraryfolders") or parsed.get("libraryfolders", {})
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            for k, v in data.items():
                if not str(k).isdigit():
                    continue
                idx = int(k)
                raw_path = ""
                raw_label = ""
                apps_count = 0
                if isinstance(v, dict):
                    raw_path = str(v.get("path") or v.get("Path") or "").strip()
                    raw_label = str(v.get("label") or v.get("Label") or "").strip()
                    apps_dict = v.get("apps")
                    if isinstance(apps_dict, dict):
                        apps_count = len(apps_dict)
                elif isinstance(v, str):
                    raw_path = v.strip()
                if not raw_path:
                    continue
                norm = os.path.realpath(raw_path) if os.path.exists(raw_path) else os.path.abspath(raw_path)
                if norm in seen_paths:
                    continue
                seen_paths.add(norm)
                seen_mounts.add(_mount_root(norm))
                total_b, used_b, free_b = _disk_stats(norm)
                is_def = (idx == 0) or (len(libraries) == 0)
                libraries.append({
                    "index": idx,
                    "path": norm,
                    "label": _human_drive_label(norm, raw_label, is_default=is_def),
                    "totalBytes": total_b,
                    "usedBytes": used_b,
                    "freeBytes": free_b,
                    "appsCount": apps_count,
                    "isDefault": is_def,
                    "isSteamLibrary": True,
                    "exists": os.path.isdir(norm),
                })

    # Fallback default Steam root if VDF wasn't present
    if not libraries:
        def_root = roots[0] if roots else os.path.expanduser("~/.local/share/Steam")
        norm = os.path.realpath(def_root) if os.path.exists(def_root) else os.path.abspath(def_root)
        seen_paths.add(norm)
        seen_mounts.add(_mount_root(norm))
        total_b, used_b, free_b = _disk_stats(norm)
        libraries.append({
            "index": 0,
            "path": norm,
            "label": _human_drive_label(norm, "", is_default=True),
            "totalBytes": total_b,
            "usedBytes": used_b,
            "freeBytes": free_b,
            "appsCount": 0,
            "isDefault": True,
            "isSteamLibrary": True,
            "exists": os.path.isdir(norm),
        })

    # 2. Discover mounted external / secondary drives that do not yet have a Steam library listed
    candidate_mounts = []
    user = os.environ.get("USER") or os.path.basename(os.path.expanduser("~"))
    for base_dir in ("/run/media/" + user, "/media/" + user, "/mnt"):
        if os.path.isdir(base_dir):
            try:
                for entry in sorted(os.listdir(base_dir)):
                    full = os.path.join(base_dir, entry)
                    if os.path.isdir(full) and not entry.startswith("."):
                        candidate_mounts.append(full)
            except OSError:
                pass
    if os.path.isfile("/proc/mounts"):
        real_fs = {"ext4", "ext3", "btrfs", "xfs", "ntfs", "ntfs3", "exfat", "vfat", "fuseblk", "f2fs", "zfs"}
        try:
            with open("/proc/mounts", "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.split()
                    if len(parts) < 3:
                        continue
                    mnt_p = parts[1].replace("\\040", " ")
                    fstype = parts[2].lower()
                    if fstype not in real_fs:
                        continue
                    if any(mnt_p.startswith(pfx) for pfx in ("/mnt/", "/media/", "/run/media/")):
                        if os.path.isdir(mnt_p):
                            candidate_mounts.append(mnt_p)
        except OSError:
            pass

    next_idx = max([int(x.get("index", 0)) for x in libraries] + [-1]) + 1
    for mnt in candidate_mounts:
        try:
            rp = os.path.realpath(mnt)
            mroot = _mount_root(rp)
            if mroot in seen_mounts or rp in seen_paths:
                continue
            if not os.access(rp, os.W_OK):
                continue
            # Prefer existing SteamLibrary folder on the drive if present
            target_lib = os.path.join(rp, "SteamLibrary")
            if os.path.isdir(os.path.join(rp, "steamapps")):
                target_lib = rp
            if target_lib in seen_paths:
                continue
            total_b, used_b, free_b = _disk_stats(rp)
            if total_b < 512 * 1024 * 1024:
                continue
            seen_mounts.add(mroot)
            seen_paths.add(target_lib)
            libraries.append({
                "index": next_idx,
                "path": target_lib,
                "label": _human_drive_label(rp, "", is_default=False) + " (New Steam Library)",
                "totalBytes": total_b,
                "usedBytes": used_b,
                "freeBytes": free_b,
                "appsCount": 0,
                "isDefault": False,
                "isSteamLibrary": False,
                "exists": os.path.isdir(target_lib),
            })
            next_idx += 1
        except OSError:
            continue

    return libraries


def _vdf_escape(val):
    return str(val or "").replace("\\", "\\\\").replace('"', '\\"')


def _ensure_steam_library_in_vdf(lib_path, root=None):
    """Ensure lib_path has a steamapps folder and is registered in Steam's libraryfolders.vdf."""
    norm = os.path.abspath(str(lib_path or "").strip())
    if not norm:
        return False, "No library path provided"
    try:
        os.makedirs(os.path.join(norm, "steamapps", "common"), exist_ok=True)
    except OSError as e:
        return False, "Cannot create Steam library folder: " + str(e)

    roots = []
    if root and os.path.isdir(root):
        roots.append(os.path.realpath(root))
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)

    vdf_targets = []
    for r in roots:
        for rel in ("steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"):
            p = os.path.join(r, rel)
            if os.path.isfile(p):
                vdf_targets.append(p)
    if not vdf_targets:
        return True, ""

    norm_real = os.path.realpath(norm)
    for vdf_path in vdf_targets:
        try:
            raw = read_text(vdf_path)
            parsed = parse_text_vdf(raw)
            data = _walk_vdf_ci(parsed, "libraryfolders") or parsed.get("libraryfolders", {})
            if not isinstance(data, dict):
                continue
            already = False
            max_idx = -1
            for k, v in data.items():
                if str(k).isdigit():
                    max_idx = max(max_idx, int(k))
                cand = (v.get("path") or v.get("Path")) if isinstance(v, dict) else (v if isinstance(v, str) else "")
                if cand:
                    c_real = os.path.realpath(cand) if os.path.exists(cand) else os.path.abspath(cand)
                    if c_real == norm_real:
                        already = True
                        break
            if already:
                continue
            # Backup before appending new numbered block
            try:
                bak = vdf_path + ".couch-bak"
                if not os.path.exists(bak):
                    shutil.copy2(vdf_path, bak)
            except OSError:
                pass
            new_idx = max_idx + 1
            try:
                du_tot = int(shutil.disk_usage(norm).total)
            except OSError:
                du_tot = 0
            cid = str(abs(hash(norm_real)) % 900000000000000000 + 100000000000000000)
            block = (
                '\t"%d"\n\t{\n'
                '\t\t"path"\t\t"%s"\n'
                '\t\t"label"\t\t""\n'
                '\t\t"contentid"\t\t"%s"\n'
                '\t\t"totalsize"\t\t"%d"\n'
                '\t\t"update_clean_bytes_tally"\t\t"0"\n'
                '\t\t"time_last_update_verified"\t\t"0"\n'
                '\t\t"apps"\n\t\t{\n\t\t}\n'
                '\t}\n'
            ) % (new_idx, _vdf_escape(norm_real), cid, du_tot)
            close_pos = raw.rfind("}")
            if close_pos >= 0:
                updated = raw[:close_pos] + block + raw[close_pos:]
                tmp = vdf_path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(updated)
                os.replace(tmp, vdf_path)
        except Exception as e:
            log("Could not update libraryfolders.vdf:", e)
    return True, ""


def _stage_steam_appmanifest(lib_path, appid, title, installdir="", root=None):
    """Stage an appmanifest_<appid>.acf in lib_path with StateFlags=1026 so Steam downloads directly to that drive without a GUI popup."""
    aid = int(appid or 0)
    if aid <= 0:
        return False, "", "Invalid Steam AppID"
    norm = os.path.abspath(str(lib_path or "").strip())
    if not norm:
        return False, "", "No install drive specified"
    steamapps = os.path.join(norm, "steamapps")
    os.makedirs(os.path.join(steamapps, "common"), exist_ok=True)
    mf_path = os.path.join(steamapps, "appmanifest_%d.acf" % aid)

    # Don't overwrite an already fully-installed manifest
    if os.path.isfile(mf_path):
        try:
            parsed = parse_text_vdf(read_text(mf_path))
            st = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
            flags = int((st or {}).get("StateFlags", "0") or 0)
            idir = str((st or {}).get("installdir") or "").strip()
            if (flags & 4) and not (flags & (1024 | 2)) and _steam_install_dir_present(norm, idir):
                return True, mf_path, ""
        except Exception:
            pass

    safe_title = str(title or ("App %d" % aid)).strip()
    idir_clean = str(installdir or "").strip()
    if not idir_clean:
        idir_clean = re.sub(r'[<>:"/\\|?*]+', "", safe_title).strip() or ("steam_%d" % aid)

    content = (
        '"AppState"\n'
        '{\n'
        '\t"appid"\t\t"%d"\n'
        '\t"Universe"\t\t"1"\n'
        '\t"name"\t\t"%s"\n'
        '\t"StateFlags"\t\t"1026"\n'
        '\t"installdir"\t\t"%s"\n'
        '\t"LastUpdated"\t\t"0"\n'
        '\t"SizeOnDisk"\t\t"0"\n'
        '\t"StagingSize"\t\t"0"\n'
        '\t"buildid"\t\t"0"\n'
        '\t"LastOwner"\t\t"0"\n'
        '\t"UpdateResult"\t\t"0"\n'
        '\t"BytesToDownload"\t\t"0"\n'
        '\t"BytesDownloaded"\t\t"0"\n'
        '\t"BytesToStage"\t\t"0"\n'
        '\t"BytesStaged"\t\t"0"\n'
        '\t"AutoUpdateBehavior"\t\t"0"\n'
        '\t"AllowOtherDownloadsWhileRunning"\t\t"0"\n'
        '\t"ScheduledAutoUpdate"\t\t"0"\n'
        '}\n'
    ) % (aid, _vdf_escape(safe_title), _vdf_escape(idir_clean))
    try:
        tmp = mf_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(content)
        os.replace(tmp, mf_path)
        return True, mf_path, ""
    except OSError as e:
        return False, "", "Could not write Steam manifest: " + str(e)


def _resolve_steam_install_dir(lib_path, installdir):
    idir = str(installdir or "").strip()
    if not idir or "/" in idir or "\\" in idir or idir in (".", ".."):
        return ""
    common_dir = os.path.join(lib_path, "steamapps", "common")
    direct = os.path.join(common_dir, idir)
    if os.path.isdir(direct):
        return direct
    if not os.path.isdir(common_dir):
        return ""
    target_low = idir.lower()
    try:
        with os.scandir(common_dir) as it:
            for ent in it:
                if ent.is_dir() and ent.name.lower() == target_low:
                    return ent.path
    except OSError:
        pass
    return ""


def _steam_install_dir_present(lib_path, installdir):
    idir = str(installdir or "").strip()
    if not idir:
        return True
    full = _resolve_steam_install_dir(lib_path, idir)
    if not full or not os.path.isdir(full):
        return False
    try:
        with os.scandir(full) as it:
            return any(True for _ in it)
    except OSError:
        return False


def _find_existing_steam_manifest(appid, root=None, title=""):
    """Check all Steam library drives for an already-installed appmanifest or matching game folder."""
    try:
        aid = int(appid or 0)
    except Exception:
        aid = 0
    if aid <= 0:
        return None
    libs = steam_library_paths(root)
    for lp in libs:
        mf = os.path.join(lp, "steamapps", "appmanifest_%d.acf" % aid)
        if not os.path.isfile(mf):
            continue
        try:
            parsed = parse_text_vdf(read_text(mf))
            st = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
            if not isinstance(st, dict):
                continue
            flags = int(st.get("StateFlags", "0") or 0)
            idir = str(st.get("installdir") or "").strip()
            size_disk = int(st.get("SizeOnDisk") or st.get("BytesDownloaded") or 0)
            dir_ok = _steam_install_dir_present(lp, idir) if idir else True
            # Accept StateFlags bit 4 OR non-zero SizeOnDisk with non-empty installdir
            if dir_ok and ((flags & 4) or size_disk > 0):
                return {
                    "lib_path": lp,
                    "manifest_path": mf,
                    "installdir": idir,
                    "size_bytes": max(0, size_disk),
                    "name": str(st.get("name") or title or ("App %d" % aid)),
                }
        except Exception:
            continue
    return None


def scan_steam_games(root):
    items = []
    seen = set()
    for lib in steam_library_paths(root):
        for mf in glob.glob(os.path.join(glob.escape(lib), "steamapps", "appmanifest_*.acf")):
            try:
                parsed = parse_text_vdf(read_text(mf))
                st = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
                if not isinstance(st, dict):
                    continue
                appid = str(st.get("appid") or st.get("AppID") or "").strip()
                name = str(st.get("name") or "").strip()
                flags = int(st.get("StateFlags", "0") or 0)
                installdir = str(st.get("installdir") or "").strip()
            except Exception:
                continue
            if not appid or not appid.isdigit() or not name or appid in seen:
                continue
            if _is_hidden_steam_app(appid, name):
                continue
            try:
                size_bytes = int(st.get("SizeOnDisk") or st.get("BytesDownloaded") or 0)
            except Exception:
                size_bytes = 0
            dir_present = _steam_install_dir_present(lib, installdir) if installdir else True
            # Accept installed flag (bit 4) OR non-zero SizeOnDisk with an existing install directory
            if not ((flags & 4) or (size_bytes > 0 and dir_present)):
                continue
            if installdir and not dir_present:
                continue
            seen.add(appid)
            try:
                date_added = int(st.get("LastUpdated") or 0) or int(os.path.getmtime(mf))
            except Exception:
                date_added = 0
            items.append({
                "id": "steam-" + appid, "title": name, "type": "game", "source": "Steam",
                "_kind": "steam", "_appid": int(appid),
                "_uri": "steam://rungameid/" + appid,
                "_sizeBytes": max(0, size_bytes),
                "_dateAdded": max(0, date_added),
            })
    return items


def shortcut_source(exe, startdir, opts):
    blob = (exe + " " + startdir + " " + opts).lower()
    if "gog" in blob:
        return "GOG"
    if any(w in blob for w in EMU_WORDS):
        return "Emulator"
    return "Non-Steam"


def scan_shortcuts(root):
    items = []
    seen = set()
    for vdf in glob.glob(os.path.join(glob.escape(root), "userdata", "*", "config", "shortcuts.vdf")):
        if os.path.basename(os.path.dirname(os.path.dirname(vdf))) == "0":
            continue
        try:
            with open(vdf, "rb") as f:
                data = parse_binary_vdf(f.read())
        except Exception as e:
            log("Could not read", vdf, e)
            continue
        entries = None
        for k, v in data.items():
            if k.lower() == "shortcuts" and isinstance(v, dict):
                entries = v
        for entry in (entries or {}).values():
            if not isinstance(entry, dict):
                continue
            e = {str(k).lower(): v for k, v in entry.items()}
            name, exe = e.get("appname"), e.get("exe", "")
            if not name:
                continue
            appid = e.get("appid")
            if not isinstance(appid, int):
                appid = (zlib.crc32((exe + name).encode("utf-8")) & 0xFFFFFFFF) | 0x80000000
            appid &= 0xFFFFFFFF
            if appid in seen:
                continue
            seen.add(appid)
            gameid = (appid << 32) | 0x02000000
            items.append({
                "id": "shortcut-%d" % appid, "title": name, "type": "game",
                "source": shortcut_source(exe, e.get("startdir", ""), e.get("launchoptions", "")),
                "_kind": "shortcut", "_appid": appid,
                "_uri": "steam://rungameid/%d" % gameid,
            })
    return items


# ---------------------------------------------------------------- custom games & Dolphin-style file browser
def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "game"


def custom_id(title, path):
    return "custom-%s-%08x" % (slugify(title), zlib.crc32(path.encode("utf-8")) & 0xFFFFFFFF)


def default_title(path):
    base = os.path.splitext(os.path.basename(path))[0]
    return re.sub(r"[_.]+", " ", base).strip() or "Game"


def is_runnable(path):
    return os.path.splitext(path)[1].lower() in RUN_EXT or os.access(path, os.X_OK)


def scan_custom(cfg):
    items = []
    for c in cfg.get("custom_games", []) or []:
        if not isinstance(c, dict) or not c.get("title"):
            continue
        has_argv = isinstance(c.get("argv"), list) and len(c.get("argv")) > 0
        has_uri = isinstance(c.get("uri"), str) and bool(c.get("uri"))
        has_url = isinstance(c.get("url"), str) and bool(c.get("url"))
        if not c.get("path") and not has_argv and not has_uri and not has_url:
            continue
        cid = str(c.get("id") or "")
        if not re.match(r"^[A-Za-z0-9_.-]+$", cid):
            continue
        itype = c.get("type") if c.get("type") in ("game", "app") else "game"
        entry = {
            "id": cid,
            "title": str(c["title"]),
            "type": itype,
            "source": str(c.get("source") or "Added"),
            "_kind": "custom",
            "installed": True,
        }
        if c.get("path"):
            entry["_path"] = str(c["path"])
        if has_argv:
            entry["_argv"] = [str(x) for x in c["argv"]]
        if has_uri:
            entry["_uri"] = str(c["uri"])
        if has_url:
            entry["_url"] = str(c["url"])
        try:
            da = int(c.get("addedAt") or 0)
            if not da and c.get("path") and os.path.exists(str(c["path"])):
                da = int(os.path.getmtime(str(c["path"])))
            if da > 0:
                entry["_dateAdded"] = da
        except Exception:
            pass
        try:
            sb = int(c.get("sizeBytes") or 0)
            if not sb and c.get("path") and os.path.isfile(str(c["path"])):
                sb = int(os.path.getsize(str(c["path"])))
            if sb > 0:
                entry["_sizeBytes"] = sb
        except Exception:
            pass
        items.append(entry)
    return items


def _xdg_dir(name, fallback):
    try:
        out = subprocess.run(["xdg-user-dir", name], capture_output=True, text=True, timeout=3).stdout.strip()
        if out and os.path.isdir(out):
            return out
    except Exception:
        pass
    p = os.path.join(HOME, fallback)
    return p if os.path.isdir(p) else None


def _mount_size_label(path):
    try:
        st = os.statvfs(path)
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        if total <= 0:
            return ""
        gb = 1024 ** 3
        if total >= gb:
            return "%.0f GB free / %.0f GB" % (free / gb, total / gb)
        mb = 1024 ** 2
        return "%.0f MB free" % (free / mb)
    except OSError:
        return ""


def detect_places():
    """Places sidebar entries for the visual Dolphin-style file browser."""
    user = os.environ.get("USER") or os.path.basename(HOME)
    places = [
        {"id": "home", "name": "Home", "path": HOME, "icon": "home", "group": "Places"},
    ]
    seen_paths = {os.path.realpath(HOME)}

    desk = _xdg_dir("DESKTOP", "Desktop")
    if desk and os.path.realpath(desk) not in seen_paths:
        seen_paths.add(os.path.realpath(desk))
        places.append({"id": "desktop", "name": "Desktop", "path": desk, "icon": "desktop", "group": "Places"})

    down = _xdg_dir("DOWNLOAD", "Downloads")
    if down and os.path.realpath(down) not in seen_paths:
        seen_paths.add(os.path.realpath(down))
        places.append({"id": "downloads", "name": "Downloads", "path": down, "icon": "downloads", "group": "Places"})

    pics = _xdg_dir("PICTURES", "Pictures")
    if pics and os.path.realpath(pics) not in seen_paths:
        seen_paths.add(os.path.realpath(pics))
        places.append({"id": "pictures", "name": "Pictures", "path": pics, "icon": "pictures", "group": "Places"})

    for label, p, icon in (
        ("Games", os.path.join(HOME, "Games"), "games"),
        ("Applications", os.path.join(HOME, "Applications"), "apps"),
        ("Launcher Media", MEDIA_DIR, "folder"),
        ("Steam Movies", os.path.join(HOME, ".steam/root/config/uioverrides/movies"), "video"),
        ("Steam Movies", os.path.join(HOME, ".local/share/Steam/config/uioverrides/movies"), "video"),
        ("Steam Built-in Movies", os.path.join(HOME, ".local/share/Steam/steamui/movies"), "video"),
    ):
        if os.path.isdir(p) and os.path.realpath(p) not in seen_paths:
            seen_paths.add(os.path.realpath(p))
            places.append({"id": slugify(label), "name": label, "path": p, "icon": icon, "group": "Places"})

    if os.path.isdir("/mnt"):
        seen_paths.add(os.path.realpath("/mnt"))
        places.append({"id": "mnt", "name": "/mnt", "path": "/mnt", "icon": "drive", "group": "Devices"})

    # Auto-detect mounted external / USB drives
    drive_roots = [
        "/run/media/" + user,
        "/media/" + user,
        "/media",
        "/mnt",
    ]
    for base in drive_roots:
        if not os.path.isdir(base):
            continue
        try:
            for name in sorted(os.listdir(base), key=lambda s: s.lower()):
                if name.startswith("."):
                    continue
                mp = os.path.join(base, name)
                if not os.path.isdir(mp):
                    continue
                rp = os.path.realpath(mp)
                if rp in seen_paths:
                    continue
                seen_paths.add(rp)
                places.append({
                    "id": "drive-" + slugify(name),
                    "name": name,
                    "path": mp,
                    "icon": "usb",
                    "group": "Devices",
                    "sub": _mount_size_label(mp),
                })
        except OSError:
            pass

    # Also parse /proc/mounts for any user-accessible removable/external mounts
    try:
        with open("/proc/mounts", "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                parts = line.split()
                if len(parts) < 2:
                    continue
                mp = parts[1].replace("\\040", " ")
                if not (mp.startswith("/run/media/") or mp.startswith("/media/") or mp.startswith("/mnt/")):
                    continue
                if os.path.isdir(mp) and os.path.realpath(mp) not in seen_paths:
                    seen_paths.add(os.path.realpath(mp))
                    label = os.path.basename(mp.rstrip("/")) or mp
                    places.append({
                        "id": "mount-" + slugify(label),
                        "name": label,
                        "path": mp,
                        "icon": "usb",
                        "group": "Devices",
                        "sub": _mount_size_label(mp),
                    })
    except OSError:
        pass

    places.append({"id": "root", "name": "Filesystem (/)", "path": "/", "icon": "root", "group": "Devices"})
    return places


def _classify_entry(full_path, name):
    ext = os.path.splitext(name)[1].lower().lstrip(".")
    if ext == "exe":
        return "exe", "Windows EXE"
    if ext == "sh":
        return "sh", "Shell Script"
    if ext == "appimage":
        return "appimage", "AppImage"
    if ext == "desktop":
        return "desktop", "Desktop App"
    if ext in IMG_EXT:
        return "image", ext.upper() + " Image"
    if ext in VID_EXT:
        return "video", ext.upper() + " Video"
    if ext in FONT_EXT:
        return "font", ext.upper() + " Font"
    if ext in AUDIO_EXT:
        return "audio", ext.upper() + " Audio"
    if ext == "json":
        return "json", "JSON Profile"
    if os.access(full_path, os.X_OK):
        return "bin", "Executable"
    return "file", (ext.upper() + " File") if ext else "File"


def _matches_mode(full_path, kind, mode):
    if mode == "all":
        return True
    if mode == "exec":
        return is_runnable(full_path)
    if mode == "image":
        return kind == "image"
    if mode == "video":
        return kind == "video"
    if mode == "font":
        return kind == "font"
    if mode == "audio":
        return kind == "audio"
    if mode == "json":
        return kind == "json"
    return True


def _breadcrumbs_for(path):
    if not path:
        return []
    p = os.path.normpath(path)
    crumbs = [{"name": "/", "path": "/"}]
    if p == "/":
        return crumbs
    acc = ""
    for seg in p.strip("/").split("/"):
        acc += "/" + seg
        crumbs.append({"name": seg, "path": acc})
    return crumbs


def browse(path, mode="exec"):
    """Folder listing for the visual Dolphin-style file browser."""
    places = detect_places()
    if not path:
        path = HOME if os.path.isdir(HOME) else "/"
    p = os.path.realpath(path)
    if not os.path.isdir(p):
        raise ValueError("That is not a folder")
    try:
        names = sorted(os.listdir(p), key=lambda s: s.lower())
    except OSError:
        raise ValueError("Cannot open that folder")

    dirs, files = [], []
    for name in names:
        if name.startswith("."):
            continue
        full = os.path.join(p, name)
        try:
            st = os.stat(full)
            if os.path.isdir(full):
                dirs.append({
                    "name": name,
                    "path": full,
                    "dir": True,
                    "kind": "dir",
                    "typeLabel": "Folder",
                    "size": 0,
                    "mtime": int(st.st_mtime),
                })
            else:
                kind, type_label = _classify_entry(full, name)
                if _matches_mode(full, kind, mode):
                    files.append({
                        "name": name,
                        "path": full,
                        "dir": False,
                        "kind": kind,
                        "ext": os.path.splitext(name)[1].lower().lstrip("."),
                        "typeLabel": type_label,
                        "size": int(st.st_size),
                        "mtime": int(st.st_mtime),
                    })
        except OSError:
            continue

    entries = (dirs + files)[:800]
    parent = os.path.dirname(p) if p != "/" else ""
    return {
        "path": p,
        "parent": parent,
        "mode": mode,
        "breadcrumbs": _breadcrumbs_for(p),
        "places": places,
        "entries": entries,
    }


def _parse_desktop_entry(path):
    """Parse key Desktop Entry fields for reliable Linux execution & window matching."""
    out = {"exec": "", "path": "", "try_exec": "", "wm_class": "", "flatpak": "", "terminal": False}
    if not path or not os.path.isfile(path):
        return out
    try:
        in_main = False
        for raw_ln in read_text(path).splitlines():
            ln = raw_ln.strip()
            if not ln or ln.startswith("#"):
                continue
            if ln.startswith("[") and ln.endswith("]"):
                in_main = (ln == "[Desktop Entry]")
                continue
            if not in_main or "=" not in ln:
                continue
            k, v = ln.split("=", 1)
            k = k.strip()
            v = v.strip()
            if k == "Exec" and not out["exec"]:
                out["exec"] = v
            elif k == "Path" and not out["path"]:
                out["path"] = v
            elif k == "TryExec" and not out["try_exec"]:
                out["try_exec"] = v
            elif k == "StartupWMClass" and not out["wm_class"]:
                out["wm_class"] = v
            elif k == "X-Flatpak" and not out["flatpak"]:
                out["flatpak"] = v
            elif k == "Terminal":
                out["terminal"] = v.lower() == "true"
    except Exception:
        pass
    return out


def _exec_line_to_argv(exec_line):
    """Convert .desktop Exec= string into argv + optional env dict."""
    if not exec_line:
        return [], {}
    cleaned = re.sub(r"\s+%[a-zA-Z]", "", exec_line).strip()
    cleaned = cleaned.replace("%%", "%")
    try:
        tokens = shlex.split(cleaned)
    except ValueError:
        tokens = cleaned.split()
    tokens = [t for t in tokens if not re.match(r"^%[a-zA-Z]$", t)]
    env = {}
    if tokens and os.path.basename(tokens[0]) == "env":
        idx = 1
        while idx < len(tokens):
            tok = tokens[idx]
            if tok == "-u" and idx + 1 < len(tokens):
                idx += 2
                continue
            if tok.startswith("-"):
                idx += 1
                continue
            if "=" in tok and not tok.startswith("/"):
                ek, ev = tok.split("=", 1)
                if ek:
                    env[ek] = ev
                idx += 1
                continue
            break
        tokens = tokens[idx:]
    return tokens, env


def custom_command(item):
    """Returns (command dict, error message)."""
    if item.get("_argv") and isinstance(item["_argv"], list):
        return {"argv": [str(x) for x in item["_argv"]], "env": {}, "cwd": None}, None
    if item.get("_uri"):
        return {"argv": ["xdg-open", str(item["_uri"])], "env": {}, "cwd": None}, None
    path = item.get("_path") or ""
    if not path or not os.path.isfile(path):
        exe_bin = shutil.which(path) if path else None
        if exe_bin:
            return {"argv": [exe_bin], "env": {}, "cwd": None}, None
        return None, "Can't find %s (is the drive or NAS mounted?)" % (path or item.get("title", "executable"))
    ext = os.path.splitext(path)[1].lower()
    env = {}
    cwd = os.path.dirname(path)
    if ext == ".exe":
        umu = shutil.which("umu-run")
        if umu:
            argv = [umu, path]
            env["GAMEID"] = os.environ.get("GAMEID", "0")
        else:
            w = which_any("wine", "wine64")
            if not w:
                return None, "Windows .exe files need Wine or umu-launcher. Install one, or add the game to Steam and use Proton."
            argv = [w, path]
    elif ext == ".desktop":
        meta = _parse_desktop_entry(path)
        argv, parsed_env = _exec_line_to_argv(meta.get("exec") or "")
        env.update(parsed_env)
        if meta.get("path") and os.path.isdir(meta["path"]):
            cwd = meta["path"]
        elif meta.get("flatpak") and shutil.which("flatpak") and (not argv or os.path.basename(argv[0]) != "flatpak"):
            argv = ["flatpak", "run", meta["flatpak"]]
        if not argv:
            gl = shutil.which("gtk-launch")
            g = shutil.which("gio")
            if g:
                argv = [g, "launch", path]
            elif gl:
                argv = [gl, os.path.basename(path)]
            else:
                return None, "Cannot launch .desktop file: no Exec= or desktop launcher found"
    elif os.access(path, os.X_OK):
        argv = [path]
    elif ext == ".sh":
        argv = ["sh", path]
    else:
        return None, "This file is not executable"
    return {"argv": argv, "env": env, "cwd": cwd}, None


# ---------------------------------------------------------------- fonts discovery
def scan_fonts():
    roots = [
        FONTS_DIR,
        os.path.join(HOME, ".local/share/fonts"),
        os.path.join(HOME, ".fonts"),
        "/usr/local/share/fonts",
        "/usr/share/fonts",
    ]
    found = []
    seen = set()
    for root in roots:
        if not os.path.isdir(root):
            continue
        for cur, _, files in os.walk(root):
            for fn in sorted(files):
                ext = os.path.splitext(fn)[1].lower().lstrip(".")
                if ext not in FONT_EXT:
                    continue
                full = os.path.join(cur, fn)
                family = os.path.splitext(fn)[0].replace("-", " ").replace("_", " ").strip()
                key = family.lower()
                if key in seen:
                    continue
                seen.add(key)
                found.append({"name": family, "family": family, "path": full, "ext": ext})
                if len(found) >= 160:
                    return sorted(found, key=lambda x: x["name"].lower())
    return sorted(found, key=lambda x: x["name"].lower())


# ---------------------------------------------------------------- apps
def which_any(*names):
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def chromium_path():
    return which_any(
        "chromium-browser",
        "chromium",
        "google-chrome-stable",
        "google-chrome",
        "microsoft-edge-stable",
        "microsoft-edge",
        "brave-browser",
        "vivaldi-stable",
        "vivaldi",
    )


def detect_apps(cfg):
    apps = []
    es = None
    if shutil.which("es-de"):
        es = ["es-de"]
    elif os.path.isdir(os.path.join(HOME, ".var/app/org.es_de.frontend")):
        es = ["flatpak", "run", "org.es_de.frontend"]
    else:
        for pat in ("Applications/ES-DE*", "Applications/es-de*", "Applications/ES-de*", "Applications/EmulationStation*"):
            hits = sorted(glob.glob(os.path.join(glob.escape(HOME), pat)))
            hits = [h for h in hits if os.access(h, os.X_OK) and os.path.isfile(h)]
            if hits:
                es = [hits[0]]
                break
    if es:
        apps.append({"id": "es-de", "title": "ES-DE", "type": "app", "source": "App", "_kind": "app", "_argv": es})

    for a in cfg.get("apps", []):
        if not isinstance(a, dict) or not a.get("id") or not a.get("title"):
            continue
        if not re.match(r"^[A-Za-z0-9_-]+$", str(a["id"])):
            continue
        item = {"id": "app-" + a["id"], "title": a["title"], "type": "app", "source": "App", "_kind": "app"}
        if a.get("exec") and isinstance(a["exec"], list):
            item["_argv"] = [str(x) for x in a["exec"]]
        elif a.get("url"):
            item["_url"] = a["url"]
            item["_ua"] = a.get("user_agent")
        else:
            continue
        apps.append(item)
    return apps


def webapp_argv(url, ua):
    ch = chromium_path()
    if ch:
        argv = [
            ch, "--app=" + url, "--start-fullscreen",
            "--user-data-dir=" + os.path.join(CONFIG_DIR, "webapp-profile"),
            "--no-first-run", "--autoplay-policy=no-user-gesture-required",
        ]
        if ua:
            argv.append("--user-agent=" + ua)
        return argv
    return ["xdg-open", url]


# ---------------------------------------------------------------- media
def first_glob(patterns):
    for pat in patterns:
        for p in sorted(glob.glob(pat, recursive=True)):
            if os.path.isfile(p) and p.rsplit(".", 1)[-1].lower() in IMG_EXT:
                return p
    return None


def find_media(item, root, cfg=None):
    out = {}
    overrides = (cfg or {}).get("media_overrides", {}) or {}
    item_ov = overrides.get(item["id"], {}) if isinstance(overrides, dict) else {}
    if isinstance(item_ov, dict):
        for kind in KINDS:
            p = item_ov.get(kind)
            if isinstance(p, str) and p:
                if p.startswith(("http://", "https://")) or os.path.isfile(p):
                    out[kind] = p

    d = os.path.join(MEDIA_DIR, item["id"])
    for kind, exts in KINDS.items():
        if kind in out:
            continue
        for e in exts:
            p = os.path.join(d, kind + "." + e)
            if os.path.isfile(p):
                out[kind] = p
                break

    appid = item.get("_appid")
    if root and appid is not None:
        eroot = glob.escape(root)
        grids = os.path.join(eroot, "userdata", "*", "config", "grid")
        cache = os.path.join(eroot, "appcache", "librarycache")
        if "grid" not in out:
            g = first_glob([
                os.path.join(grids, "%dp.*" % appid),
                os.path.join(cache, str(appid), "**", "library_600x900.jpg"),
                os.path.join(cache, str(appid), "**", "library_600x900_2x.jpg"),
                os.path.join(cache, "%d_library_600x900.jpg" % appid),
            ])
            if g:
                out["grid"] = g
        if "hero" not in out:
            h = first_glob([
                os.path.join(grids, "%d_hero.*" % appid),
                os.path.join(cache, str(appid), "**", "library_hero.jpg"),
                os.path.join(cache, "%d_library_hero.jpg" % appid),
            ])
            if h:
                out["hero"] = h
        if "logo" not in out:
            lg = first_glob([
                os.path.join(grids, "%d_logo.*" % appid),
                os.path.join(cache, str(appid), "**", "logo.png"),
                os.path.join(cache, "%d_logo.png" % appid),
            ])
            if lg:
                out["logo"] = lg

    if item.get("_path"):
        gd = glob.escape(os.path.dirname(item["_path"]))
        if "grid" not in out:
            g = first_glob([os.path.join(gd, n + ".*") for n in ("grid", "poster", "cover", "folder")])
            if g:
                out["grid"] = g
        if "hero" not in out:
            h = first_glob([os.path.join(gd, n + ".*") for n in ("hero", "background", "fanart")])
            if h:
                out["hero"] = h
        if "logo" not in out:
            lg = first_glob([os.path.join(gd, n + ".*") for n in ("logo", "clearlogo")])
            if lg:
                out["logo"] = lg
    for fk, fallback_key in (("grid", "_catGrid"), ("hero", "_catHero"), ("logo", "_catLogo")):
        if fk not in out and isinstance(item.get(fallback_key), str) and item[fallback_key].startswith(("http://", "https://")):
            out[fk] = item[fallback_key]
    return out


# ---------------------------------------------------------------- SteamGridDB & Online Metadata
SGDB_NO_KEY_ERROR = "No SteamGridDB API key set. Paste your own free key in Settings → Libraries → SteamGridDB API Key."


def get_sgdb_key(cfg=None):
    k = (os.environ.get("STEAMGRIDDB_API_KEY") or "").strip()
    if not k and isinstance(cfg, dict):
        k = str(cfg.get("steamgriddb_api_key") or "").strip()
    return k


def _sgdb_key_status(cfg=None):
    env_k = (os.environ.get("STEAMGRIDDB_API_KEY") or "").strip()
    cfg_k = str(cfg.get("steamgriddb_api_key") or "").strip() if isinstance(cfg, dict) else ""
    active = env_k or cfg_k
    masked = ("••••" + active[-4:]) if len(active) >= 4 else ("••••" if active else "")
    return {
        "configured": bool(active),
        "masked": masked,
        "source": "env" if env_k else ("config" if cfg_k else "none"),
    }


def _http_get_json(url, headers=None, timeout=8):
    req_headers = {"User-Agent": "CouchLauncher/" + VERSION, "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def _strip_html(raw):
    text = re.sub(r"<[^>]+>", " ", str(raw or ""))
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def sgdb_search(query, cfg=None):
    q = str(query or "").strip()
    if not q:
        return []
    key = get_sgdb_key(cfg)
    if not key:
        return []
    encoded = urllib.parse.quote(q)
    try:
        j = _http_get_json(
            "%s/search/autocomplete/%s" % (SGDB_BASE, encoded),
            headers={"Authorization": "Bearer " + key},
        )
        if j.get("success") and isinstance(j.get("data"), list):
            return [
                {
                    "id": int(g["id"]),
                    "name": str(g.get("name") or ""),
                    "types": g.get("types") or [],
                    "verified": bool(g.get("verified")),
                    "release_date": g.get("release_date"),
                }
                for g in j["data"][:25]
                if g.get("id")
            ]
    except Exception as e:
        log("SGDB search failed:", e)
    return []


def _asset_is_animated(a):
    t = str(a.get("type") or "").lower()
    mime = str(a.get("mime") or "").lower()
    url = str(a.get("url") or "").lower()
    if t == "animated" or "video/" in mime:
        return True
    return t != "static" and any(url.split("?")[0].endswith("." + e) for e in ("webm", "webp", "gif", "apng"))


def _asset_is_video(a):
    mime = str(a.get("mime") or "").lower()
    url = str(a.get("url") or "").lower().split("?")[0]
    return "video/" in mime or url.endswith(".webm") or url.endswith(".mp4")


def sgdb_assets(sgdb_game_id, kind="grid", cfg=None, types="all", dimensions=""):
    key = get_sgdb_key(cfg)
    if not key:
        return []
    endpoint_map = {"grid": "grids", "hero": "heroes", "logo": "logos"}
    ep = endpoint_map.get(kind, "grids")
    params = ["nsfw=false", "humor=any"]
    if types == "animated":
        params.append("types=animated")
    elif types == "static":
        params.append("types=static")
    else:
        params.append("types=animated,static")

    if dimensions and dimensions not in ("all", "square", "wide"):
        params.append("dimensions=" + urllib.parse.quote(dimensions))
    elif kind == "grid" and not dimensions:
        params.append("dimensions=600x900,342x482,660x930,460x215,920x430,512x512,1024x1024")

    url = "%s/%s/game/%d?%s" % (SGDB_BASE, ep, int(sgdb_game_id), "&".join(params))
    try:
        j = _http_get_json(url, headers={"Authorization": "Bearer " + key})
        if j.get("success") and isinstance(j.get("data"), list):
            items = []
            for a in j["data"][:48]:
                if not a.get("url"):
                    continue
                w = int(a.get("width") or 0)
                h = int(a.get("height") or 0)
                if dimensions == "square" and not (w and h and abs(w - h) <= 24):
                    continue
                if dimensions == "wide" and not (w and h and w > h * 1.4):
                    continue
                anim = _asset_is_animated(a)
                if types == "animated" and not anim:
                    continue
                if types == "static" and anim:
                    continue
                items.append({
                    "id": a.get("id"),
                    "url": a.get("url"),
                    "thumb": a.get("thumb") or a.get("url"),
                    "width": w or None,
                    "height": h or None,
                    "style": a.get("style") or "official",
                    "type": "animated" if anim else "static",
                    "mime": a.get("mime") or "",
                    "isAnimated": anim,
                    "isVideo": _asset_is_video(a),
                    "score": a.get("score") or 0,
                    "author": (a.get("author") or {}).get("name") or "",
                })
            return items[:36]
    except Exception as e:
        log("SGDB assets lookup failed:", e)
    return []


def pick_preferred_sgdb_asset(assets, kind):
    if not assets:
        return None
    if kind in ("hero", "grid"):
        anim = next((a for a in assets if a.get("isAnimated") or a.get("isVideo")), None)
        if anim:
            return anim
    return assets[0]


_MEDIA_MIRROR_LOCK = threading.Lock()
_MEDIA_MIRROR_INFLIGHT = set()


def _delete_local_media_kind(item_id, kind, keep_path=None):
    if not re.match(r"^[A-Za-z0-9_.:-]+$", str(item_id or "")) or kind not in KINDS:
        return
    target_dir = os.path.join(MEDIA_DIR, item_id)
    if not os.path.isdir(target_dir):
        return
    keep_real = os.path.realpath(keep_path) if keep_path else None
    for fn in list(os.listdir(target_dir)):
        if fn.startswith(kind + "."):
            fp = os.path.join(target_dir, fn)
            if keep_real and os.path.realpath(fp) == keep_real:
                continue
            try:
                if os.path.isfile(fp):
                    os.remove(fp)
            except OSError:
                pass


def _resolve_proxy_or_raw_url(url):
    u = str(url or "").strip()
    if u.startswith("/api/theme/proxy?"):
        qs = parse_qs(urlparse(u).query)
        raw = (qs.get("url") or [""])[0].strip()
        if raw.startswith(("http://", "https://")):
            return raw
    return u


def _mirror_remote_media_async(item_id, kind, url, lib=None, track_title="", track_source=""):
    raw_url = _resolve_proxy_or_raw_url(url)
    if not re.match(r"^[A-Za-z0-9_.:-]+$", str(item_id or "")) or kind not in ("grid", "hero", "logo", "music"):
        return
    if not raw_url.startswith(("http://", "https://")):
        return
    key = (item_id, kind, raw_url)
    with _MEDIA_MIRROR_LOCK:
        if key in _MEDIA_MIRROR_INFLIGHT:
            return
        _MEDIA_MIRROR_INFLIGHT.add(key)

    def _worker():
        try:
            saved_path = download_media_asset(item_id, kind, raw_url)
            def _save_ov(d):
                ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                iov[kind] = saved_path
                ov[item_id] = iov
                d["media_overrides"] = ov
                if kind == "music":
                    mc = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                    cur_m = mc.get(item_id) if isinstance(mc.get(item_id), dict) else {}
                    if cur_m.get("status") != "disabled":
                        cur_m["status"] = "ok"
                        if track_title and not cur_m.get("title"):
                            cur_m["title"] = track_title
                        if track_source and not cur_m.get("source"):
                            cur_m["source"] = track_source
                        cur_m["url"] = "art/%s/music?v=%d" % (item_id, int(time.time()))
                        cur_m["localPath"] = saved_path
                        mc[item_id] = cur_m
                        d["music_cache"] = mc
            update_user_config(_save_ov)
            if lib is not None:
                lib.get(force=True)
        except Exception as e:
            log("Local media backup note (%s/%s):" % (item_id, kind), e)
        finally:
            with _MEDIA_MIRROR_LOCK:
                _MEDIA_MIRROR_INFLIGHT.discard(key)

    threading.Thread(target=_worker, daemon=True, name="media-mirror").start()


def download_media_asset(item_id, kind, url):
    if not re.match(r"^[A-Za-z0-9_-]+$", item_id) or kind not in ("grid", "hero", "logo", "music"):
        raise ValueError("Invalid item or media kind")
    u_str = _resolve_proxy_or_raw_url(url)
    if u_str.startswith("data:") and kind != "music":
        m = re.match(r"^data:image/([a-z0-9+.-]+);base64,(.+)$", u_str, re.I | re.S)
        if not m:
            raise ValueError("Invalid data URL")
        sub = m.group(1).lower()
        ext = "svg" if "svg" in sub else ("png" if "png" in sub else ("webp" if "webp" in sub else ("gif" if "gif" in sub else "jpg")))
        data = base64.b64decode(m.group(2))
        if len(data) > 20 * 1024 * 1024:
            raise ValueError("Image upload too large")
    else:
        parsed = urlparse(u_str)
        if parsed.scheme not in ("http", "https"):
            raise ValueError("Invalid media URL")
        ext = os.path.splitext(parsed.path)[1].lower().lstrip(".")
        allowed = AUDIO_EXT | {"webm", "mp4"} if kind == "music" else MEDIA_DOWNLOAD_EXT
        if ext not in allowed:
            ext = "mp3" if kind == "music" else ("png" if kind == "logo" else "jpg")
        req = urllib.request.Request(u_str, headers={"User-Agent": "CouchLauncher/" + VERSION})
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read(28 * 1024 * 1024)
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "webm" in ctype:
                ext = "webm"
            elif "mp4" in ctype:
                ext = "mp4" if kind != "music" else "m4a"
            elif "mpeg" in ctype or "mp3" in ctype:
                ext = "mp3"
            elif "ogg" in ctype:
                ext = "ogg"
            elif "webp" in ctype:
                ext = "webp"
            elif "png" in ctype:
                ext = "png"
            elif "jpeg" in ctype or "jpg" in ctype:
                ext = "jpg"
    target_dir = os.path.join(MEDIA_DIR, item_id)
    os.makedirs(target_dir, exist_ok=True)
    target = os.path.join(target_dir, "%s.%s" % (kind, ext))
    _delete_local_media_kind(item_id, kind)
    tmp = target + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, target)
    return target


# ---------------------------------------------------------------- Playtime Aggregation
def _walk_vdf_ci(d, *keys):
    cur = d
    for k in keys:
        if not isinstance(cur, dict):
            return None
        match = None
        for ck, cv in cur.items():
            if str(ck).lower() == k.lower():
                match = cv
                break
        cur = match
    return cur


def scan_steam_playtimes(root):
    """Returns dict mapping string appid -> minutes played from localconfig.vdf."""
    times = {}
    if not root:
        return times
    for lcfg in glob.glob(os.path.join(glob.escape(root), "userdata", "*", "config", "localconfig.vdf")):
        try:
            data = parse_text_vdf(read_text(lcfg))
        except Exception:
            continue
        ucfg = _walk_vdf_ci(data, "UserLocalConfigStore") or data
        apps = _walk_vdf_ci(ucfg, "Software", "Valve", "Steam", "apps")
        if not isinstance(apps, dict):
            continue
        for aid, info in apps.items():
            if not isinstance(info, dict):
                continue
            pt = None
            for k, v in info.items():
                if str(k).lower() == "playtime":
                    try:
                        pt = int(v)
                    except Exception:
                        pass
                    break
            if pt and pt > 0:
                key = str(aid)
                times[key] = max(times.get(key, 0), pt)
    return times


def scan_lutris_playtimes():
    """Returns dict mapping lowercase game name/slug -> minutes played if Lutris sqlite exists."""
    times = {}
    db_path = os.path.join(HOME, ".local/share/lutris/pga.db")
    if not os.path.isfile(db_path):
        return times
    try:
        import sqlite3
        con = sqlite3.connect("file:" + db_path + "?mode=ro", uri=True)
        for name, slug, pt in con.execute("SELECT name, slug, playtime FROM games WHERE playtime IS NOT NULL"):
            try:
                mins = int(round(float(pt) * 60))
            except Exception:
                continue
            if mins > 0:
                if name:
                    times[str(name).strip().lower()] = mins
                if slug:
                    times[str(slug).strip().lower()] = mins
        con.close()
    except Exception:
        pass
    return times


# ---------------------------------------------------------------- 3-Tier Theme Music Waterfall
INVIDIOUS_INSTANCES = (
    "https://vid.puffyan.us",
    "https://inv.nadeko.net",
    "https://invidious.fdn.fr",
)
PIPED_INSTANCES = (
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
)


def _http_get_text(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": "CouchLauncher/" + VERSION + " (Linux)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(2 * 1024 * 1024).decode("utf-8", "replace")


_VGM_STOP_TOKENS = {
    "the", "of", "and", "or", "a", "an", "in", "on", "to", "for", "with", "ost",
    "theme", "soundtrack", "original", "score", "music", "game", "video", "main",
    "title", "edition", "remastered", "hd", "definitive", "complete",
}
_VGM_REJECT_WORDS = (
    "christmas", "xmas", "holiday", "santa", "disney", "pixar", "karaoke",
    "lullaby", "nursery", "bedtime", "worship", "hymn", "ringtone", "baby sleep",
    "frozen", "moana", "encanto", "lion king", "aladdin", "cinderella", "toy story",
)


def _vgm_tokens(text):
    words = re.findall(r"[a-z0-9]+", str(text or "").lower())
    return [w for w in words if (len(w) >= 2 or w.isdigit()) and w not in _VGM_STOP_TOKENS]


def _vgm_score_match(game_title, candidate_text, is_vgm_source=False):
    """Score relevance for video game music; return -1 if non-game mismatch detected."""
    gt_low = str(game_title or "").lower()
    cand_low = str(candidate_text or "").lower()
    for bad in _VGM_REJECT_WORDS:
        if bad in cand_low and bad not in gt_low:
            return -1
    gt_toks = _vgm_tokens(game_title)
    if not gt_toks:
        return 1 if is_vgm_source else 0
    cand_toks = set(re.findall(r"[a-z0-9]+", cand_low))
    hits = sum(1 for t in gt_toks if t in cand_toks or (len(t) >= 4 and t in cand_low))
    if hits == 0:
        return -1
    score = hits * 4
    if hits == len(gt_toks):
        score += 4
    if any(k in cand_low for k in ("soundtrack", "ost", "video game", "bgm", "gamersip", "original score")):
        score += 3
    if any(k in cand_low for k in ("main theme", "title theme", "opening", "title screen", "menu")):
        score += 2
    if is_vgm_source:
        score += 3
    return score


def _search_youtube_theme(query, game_title=""):
    candidates = []
    match_base = game_title or re.sub(r"\b(main theme|ost|soundtrack|video game)\b", "", str(query or ""), flags=re.I).strip() or query
    # 1. Try yt-dlp if available on Fedora KDE
    ytdlp = shutil.which("yt-dlp")
    if ytdlp:
        try:
            res = subprocess.run(
                [ytdlp, "--no-playlist", "-f", "bestaudio[ext=m4a]/bestaudio", "--dump-single-json", "ytsearch5:" + query],
                capture_output=True, text=True, timeout=14,
            )
            if res.returncode == 0 and res.stdout.strip():
                j = json.loads(res.stdout)
                scored = []
                for e in (j.get("entries") or [j]):
                    if not isinstance(e, dict) or not e.get("url"):
                        continue
                    vtitle = str(e.get("title") or query)
                    uploader = str(e.get("uploader") or e.get("channel") or "")
                    sc = _vgm_score_match(match_base, vtitle + " " + uploader, is_vgm_source=False)
                    if sc < 0:
                        continue
                    scored.append((sc, {
                        "title": vtitle,
                        "url": "/api/theme/proxy?url=" + urllib.parse.quote(e["url"], safe=""),
                        "rawUrl": e["url"],
                        "source": "YouTube",
                        "duration": int(e.get("duration") or 0),
                    }))
                scored.sort(key=lambda x: -x[0])
                candidates = [c for _, c in scored[:4]]
                if candidates:
                    return candidates
        except Exception as e:
            log("yt-dlp lookup failed:", e)

    # 2. Try Piped API audio streams
    q_enc = urllib.parse.quote(query)
    for base in PIPED_INSTANCES:
        try:
            sr = _http_get_json("%s/search?q=%s&filter=videos" % (base, q_enc), timeout=5)
            scored_vids = []
            for v in (sr.get("items") or [])[:8]:
                vtitle = str(v.get("title") or "")
                uploader = str(v.get("uploaderName") or "")
                sc = _vgm_score_match(match_base, vtitle + " " + uploader, is_vgm_source=False)
                if sc >= 0:
                    scored_vids.append((sc, v))
            scored_vids.sort(key=lambda x: -x[0])
            for _, v in scored_vids[:4]:
                vid_url = str(v.get("url") or "")
                m = re.search(r"v=([A-Za-z0-9_-]{6,})", vid_url)
                if not m:
                    continue
                vid = m.group(1)
                det = _http_get_json("%s/streams/%s" % (base, vid), timeout=5)
                streams = det.get("audioStreams") or []
                best = sorted(streams, key=lambda s: int(s.get("bitrate") or 0), reverse=True)
                if best and best[0].get("url"):
                    candidates.append({
                        "title": str(det.get("title") or v.get("title") or query),
                        "url": "/api/theme/proxy?url=" + urllib.parse.quote(best[0]["url"], safe=""),
                        "rawUrl": best[0]["url"],
                        "source": "YouTube",
                        "duration": int(det.get("duration") or v.get("duration") or 0),
                    })
                if len(candidates) >= 3:
                    return candidates
        except Exception:
            continue

    # 3. Fallback Invidious API
    for base in INVIDIOUS_INSTANCES:
        try:
            sr = _http_get_json("%s/api/v1/search?q=%s&type=video" % (base, q_enc), timeout=5)
            scored_vids = []
            for v in (sr if isinstance(sr, list) else [])[:8]:
                vtitle = str(v.get("title") or "")
                author = str(v.get("author") or "")
                sc = _vgm_score_match(match_base, vtitle + " " + author, is_vgm_source=False)
                if sc >= 0:
                    scored_vids.append((sc, v))
            scored_vids.sort(key=lambda x: -x[0])
            for _, v in scored_vids[:3]:
                vid = v.get("videoId")
                if not vid:
                    continue
                det = _http_get_json("%s/api/v1/videos/%s" % (base, vid), timeout=5)
                af = [f for f in (det.get("adaptiveFormats") or []) if str(f.get("type") or "").startswith("audio/") and f.get("url")]
                if af:
                    candidates.append({
                        "title": str(v.get("title") or query),
                        "url": "/api/theme/proxy?url=" + urllib.parse.quote(af[0]["url"], safe=""),
                        "rawUrl": af[0]["url"],
                        "source": "YouTube",
                        "duration": int(v.get("lengthSeconds") or 0),
                    })
                if len(candidates) >= 3:
                    return candidates
        except Exception:
            continue
    return candidates


def _search_khinsider_ost(title):
    candidates = []
    q = re.sub(r"[^a-zA-Z0-9\s]+", " ", str(title or "")).strip()
    if not q:
        return candidates
    try:
        search_html = _http_get_text("https://downloads.khinsider.com/search?search=" + urllib.parse.quote(q), timeout=5)
        albums = re.findall(r'href="(/game-soundtracks/album/[^"]+)"[^>]*>([^<]+)<', search_html)
        scored_albums = []
        for apath, aname in albums[:16]:
            clean_a = html.unescape(aname).strip()
            sc = _vgm_score_match(q, clean_a, is_vgm_source=True)
            if sc >= 0:
                scored_albums.append((sc, apath, clean_a))
        scored_albums.sort(key=lambda x: -x[0])
        if scored_albums:
            _, album_path, album_name = scored_albums[0]
            album_html = _http_get_text("https://downloads.khinsider.com" + album_path, timeout=5)
            tracks = re.findall(r'href="(/game-soundtracks/album/[^"]+\.(?:mp3|flac|ogg)[^"]*)"[^>]*>([^<]+)<', album_html, re.I)
            seen = set()
            scored = []
            for tpath, tname in tracks:
                if tpath in seen:
                    continue
                seen.add(tpath)
                tl = tname.lower()
                prio = 3 if any(k in tl for k in ("main theme", "title theme", "opening")) else (2 if any(k in tl for k in ("title", "menu", "theme")) else 1)
                scored.append((prio, tpath, html.unescape(tname).strip()))
            scored.sort(key=lambda x: -x[0])
            for _, tpath, tname in scored[:5]:
                try:
                    th = _http_get_text("https://downloads.khinsider.com" + tpath, timeout=5)
                    mp3 = re.search(r'<audio[^>]+src="([^"]+)"', th) or re.search(r'href="(https?://[^"]+\.(?:mp3|ogg|m4a))"', th, re.I)
                    if mp3:
                        raw = mp3.group(1)
                        candidates.append({
                            "title": "%s — %s" % (tname, album_name),
                            "url": "/api/theme/proxy?url=" + urllib.parse.quote(raw, safe=""),
                            "rawUrl": raw,
                            "source": "OST (KHInsider)",
                            "duration": 0,
                        })
                except Exception:
                    continue
    except Exception as e:
        log("KHInsider OST search failed:", e)
    return candidates


def _search_zophar_ost(title):
    candidates = []
    q = re.sub(r"[^a-zA-Z0-9\s]+", " ", str(title or "")).strip()
    if not q:
        return candidates
    try:
        search_html = _http_get_text("https://www.zophar.net/music/search?search=" + urllib.parse.quote(q), timeout=6)
        albums = re.findall(r'href=["\'](\/music\/[a-z0-9_-]+\/[a-z0-9._-]+)["\'][^>]*>([^<]+)<', search_html, re.I)
        scored_albums = []
        for p, n in albums[:16]:
            if "/search" in p:
                continue
            clean_a = html.unescape(n).strip()
            sc = _vgm_score_match(q, clean_a, is_vgm_source=True)
            if sc >= 0:
                scored_albums.append((sc, p, clean_a))
        scored_albums.sort(key=lambda x: -x[0])
        if scored_albums:
            _, album_path, album_name = scored_albums[0]
            album_html = _http_get_text("https://www.zophar.net" + album_path, timeout=6)
            tracks = re.findall(r'href=["\'](https?:\/\/[^"\']+\.(?:mp3|ogg|flac|m4a)(?:\?[^"\']*)?)["\'][^>]*>([^<]*)<', album_html, re.I)
            seen = set()
            scored = []
            for turl, tname in tracks:
                if turl in seen:
                    continue
                seen.add(turl)
                clean_name = html.unescape(tname).strip()
                if not clean_name or re.match(r"^(download|mp3|play)$", clean_name, re.I):
                    clean_name = os.path.splitext(os.path.basename(urlparse(turl).path))[0]
                prio = 3 if any(k in clean_name.lower() for k in ("main theme", "title theme", "opening")) else (2 if any(k in clean_name.lower() for k in ("title", "menu", "theme")) else 1)
                scored.append((prio, turl, clean_name))
            scored.sort(key=lambda x: -x[0])
            for _, turl, tname in scored[:5]:
                candidates.append({
                    "title": "%s — %s" % (tname, album_name),
                    "url": "/api/theme/proxy?url=" + urllib.parse.quote(turl, safe=""),
                    "rawUrl": turl,
                    "source": "OST (Zophar's Domain)",
                    "duration": 0,
                })
    except Exception as e:
        log("Zophar OST search failed:", e)
    return candidates


def _is_short_preview_cache_url(url):
    u = str(url or "").lower()
    return any(tok in u for tok in ("itunes.apple.com", "audio-ssl.itunes.apple.com", "deezer.com", "cdns-preview"))


def resolve_theme_music(item, cfg=None, custom_query=None, source_filter="all"):
    """VGM-Focused OST Waterfall: 1) KHInsider/Zophar OST -> 2) YouTube VGM/OST -> 3) Steam Store preview audio."""
    item_id = item["id"]
    src_mode = source_filter if source_filter in ("khinsider", "zophar", "youtube") else "all"
    mc = (cfg or {}).get("music_cache", {}) if isinstance(cfg, dict) else {}
    cached = mc.get(item_id) if (not custom_query and src_mode == "all" and isinstance(mc, dict)) else None
    if isinstance(cached, dict) and cached.get("status") in ("ok", "disabled", "none"):
        if cached.get("status") != "ok" or not _is_short_preview_cache_url(cached.get("url")):
            return cached

    title = str(custom_query or item.get("title") or "").strip()
    meta_cache = (cfg or {}).get("meta_cache", {}) if isinstance(cfg, dict) else {}
    info_data = meta_cache.get(item_id, {}) if isinstance(meta_cache.get(item_id), dict) else {}
    appid = item.get("_appid") if item.get("_kind") == "steam" else info_data.get("appid")

    candidates = []

    def _fetch_steam_trailer():
        out = []
        if not appid:
            return out
        try:
            det = _http_get_json("https://store.steampowered.com/api/appdetails?appids=%d&l=english" % int(appid), timeout=4)
            entry = det.get(str(appid), {})
            if entry.get("success") and isinstance(entry.get("data"), dict):
                movies = entry["data"].get("movies") or []
                for mv in movies[:2]:
                    murl = (mv.get("mp4") or {}).get("480") or (mv.get("mp4") or {}).get("max") or (mv.get("webm") or {}).get("480")
                    if not murl and mv.get("id"):
                        probe = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/%s/movie480.mp4" % mv["id"]
                        try:
                            req = urllib.request.Request(probe, method="HEAD", headers={"User-Agent": "CouchLauncher/" + VERSION})
                            with urllib.request.urlopen(req, timeout=2.5) as resp:
                                if 200 <= resp.status < 300:
                                    murl = probe
                        except Exception:
                            pass
                    if murl:
                        out.append({
                            "title": str(mv.get("name") or (title + " (Steam Preview)")),
                            "url": "/api/theme/proxy?url=" + urllib.parse.quote(murl, safe=""),
                            "rawUrl": murl,
                            "source": "Steam Store",
                            "duration": 0,
                        })
        except Exception as e:
            log("Steam trailer lookup failed:", e)
        return out

    tasks = []
    if src_mode in ("all", "khinsider"):
        tasks.append(("khinsider", lambda: _search_khinsider_ost(title)))
    if src_mode in ("all", "zophar"):
        tasks.append(("zophar", lambda: _search_zophar_ost(title)))
    if src_mode in ("all", "youtube"):
        yt_q = title + (" video game main theme ost" if not custom_query else " ost")
        tasks.append(("youtube", lambda: _search_youtube_theme(yt_q, game_title=title)))
    if appid and src_mode == "all" and not custom_query:
        tasks.append(("steam", _fetch_steam_trailer))

    if tasks:
        buckets = {}
        pool = ThreadPoolExecutor(max_workers=len(tasks))
        fmap = {pool.submit(fn): name for name, fn in tasks}
        try:
            for fut in as_completed(fmap.keys(), timeout=6.0):
                name = fmap[fut]
                try:
                    buckets[name] = fut.result() or []
                except Exception:
                    buckets[name] = []
        except FuturesTimeoutError:
            pass
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        for name in ("khinsider", "zophar", "youtube", "steam"):
            if buckets.get(name):
                candidates.extend(buckets[name])

    if candidates:
        result = {
            "status": "ok",
            "title": candidates[0]["title"],
            "source": candidates[0]["source"],
            "url": candidates[0]["url"],
            "candidates": candidates[:8],
        }
    else:
        result = {"status": "none", "title": "", "source": "", "url": "", "candidates": []}

    if not custom_query and src_mode == "all":
        try:
            def save_mc(d):
                cur = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                cur[item_id] = result
                d["music_cache"] = cur
            update_user_config(save_mc)
            if result.get("status") == "ok" and result.get("url") and not (item.get("_files") or {}).get("music"):
                _mirror_remote_media_async(item_id, "music", result["url"], track_title=result.get("title", ""), track_source=result.get("source", ""))
        except Exception:
            pass
    return result


def _hltb_round_hours(sec):
    try:
        v = float(sec or 0) / 3600.0
    except Exception:
        return None
    if v <= 0.1:
        return None
    r = round(v, 1)
    return int(r) if abs(r - int(r)) < 0.05 else r


def _fetch_hltb_times(title):
    """Best-effort HowLongToBeat Main / Main+ / Completionist hours lookup."""
    q = re.sub(r"[\u2122\u00ae\u00a9:]", " ", str(title or "")).strip()
    if not q:
        return None
    terms = [w for w in q.split() if w]
    payload = {
        "searchType": "games",
        "searchTerms": terms,
        "searchPage": 1,
        "size": 10,
        "searchOptions": {
            "games": {"userId": 0, "platform": "", "sortCategory": "popular", "rangeCategory": "main", "rangeTime": {"min": None, "max": None}, "gameplay": {"perspective": "", "flow": "", "genre": "", "difficulty": ""}, "rangeYear": {"min": "", "max": ""}, "modifier": ""},
            "users": {"sortCategory": "postcount"},
            "lists": {"sortCategory": "follows"},
            "filter": "",
            "sort": 0,
            "randomizer": 0,
        },
        "useCache": True,
    }
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Referer": "https://howlongtobeat.com/",
        "Origin": "https://howlongtobeat.com",
        "Content-Type": "application/json",
    }
    endpoints = ["https://howlongtobeat.com/api/search"]
    try:
        home_html = _http_get_text("https://howlongtobeat.com/", timeout=4)
        for m in re.findall(r'src="(/_next/static/chunks/pages/_app-[^"]+\.js|/_next/static/chunks/[^"]*\.js)"', home_html)[:3]:
            try:
                js_txt = _http_get_text("https://howlongtobeat.com" + m, timeout=4)
                tok_m = re.search(r'/api/search/"\.concat\("([a-zA-Z0-9]+)"', js_txt) or re.search(r'(/api/[a-zA-Z0-9_/-]*search[a-zA-Z0-9_/-]*)', js_txt)
                if tok_m:
                    ep = tok_m.group(1)
                    ep_url = ("https://howlongtobeat.com/api/search/" + ep) if not ep.startswith("/") else ("https://howlongtobeat.com" + ep)
                    if ep_url not in endpoints:
                        endpoints.insert(0, ep_url)
            except Exception:
                pass
    except Exception:
        pass
    for ep in endpoints:
        try:
            req = urllib.request.Request(ep, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=6) as resp:
                j = json.loads(resp.read(2 * 1024 * 1024).decode("utf-8", "replace"))
            rows = j.get("data") or []
            if not rows:
                continue
            q_low = q.lower()
            best = next((r for r in rows if str(r.get("game_name") or "").strip().lower() == q_low), rows[0])
            comp_main = _hltb_round_hours(best.get("comp_main"))
            comp_plus = _hltb_round_hours(best.get("comp_plus"))
            comp_100 = _hltb_round_hours(best.get("comp_100"))
            if any(x is not None for x in (comp_main, comp_plus, comp_100)):
                return [comp_main, comp_plus, comp_100]
        except Exception:
            continue
    return None


def fetch_online_game_info(item, cfg=None):
    """Best-effort Steam Store + HLTB + SteamGridDB lookup for summary metadata and missing artwork (never flashing/replacing existing art)."""
    item_id = item["id"]
    cache = (cfg or {}).get("meta_cache", {}) or {}
    cached = cache.get(item_id) if isinstance(cache, dict) else None
    info_data = dict(cached) if isinstance(cached, dict) else {}

    appid = item.get("_appid") if item.get("_kind") == "steam" else info_data.get("appid")
    title = item.get("title") or ""
    is_app = (item.get("type") == "app")

    if not appid and title and not info_data.get("description") and not info_data.get("infoChecked"):
        try:
            sr = _http_get_json(
                "https://store.steampowered.com/api/storesearch/?term=%s&l=english&cc=us" % urllib.parse.quote(title),
                timeout=6,
            )
            items = sr.get("items") or []
            if items:
                appid = int(items[0]["id"])
                info_data["appid"] = appid
        except Exception as e:
            log("Steam store search failed:", e)

    if appid and not info_data.get("description"):
        try:
            det = _http_get_json(
                "https://store.steampowered.com/api/appdetails?appids=%d&l=english" % int(appid),
                timeout=7,
            )
            entry = det.get(str(appid), {})
            if entry.get("success") and isinstance(entry.get("data"), dict):
                d = entry["data"]
                info_data["appid"] = int(appid)
                info_data["description"] = _strip_html(d.get("short_description"))
                info_data["genres"] = [g.get("description") for g in (d.get("genres") or []) if g.get("description")][:4]
                info_data["releaseDate"] = (d.get("release_date") or {}).get("date") or ""
                info_data["developers"] = d.get("developers") or []
                info_data["publishers"] = d.get("publishers") or []
                ach_total = int(((d.get("achievements") or {}).get("total")) or 0)
                if ach_total > 0:
                    info_data["achievementsTotal"] = ach_total
        except Exception as e:
            log("Steam appdetails failed:", e)

    if appid and not info_data.get("playingNow"):
        try:
            pl = _http_get_json(
                "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=%d" % int(appid),
                timeout=4,
            )
            cnt = (pl.get("response") or {}).get("player_count")
            if isinstance(cnt, int) and cnt > 0:
                info_data["playingNow"] = cnt
        except Exception:
            pass

    if not is_app and title and not info_data.get("hltbChecked"):
        info_data["hltbChecked"] = True
        hltb_vals = _fetch_hltb_times(title)
        if hltb_vals:
            info_data["hltb"] = hltb_vals

    info_data["infoChecked"] = True

    files = item.get("_files") or {}
    # Never replace or flash existing grid/hero/logo artwork once present
    needs = [k for k in ("grid", "hero", "logo") if k not in files]

    sgdb_key = get_sgdb_key(cfg)
    if needs and title and sgdb_key and not info_data.get("sgdbChecked"):
        info_data["sgdbChecked"] = True
        sgdb_id = info_data.get("sgdbId")
        if not sgdb_id and appid:
            try:
                g = _http_get_json(
                    "%s/games/steam/%d" % (SGDB_BASE, int(appid)),
                    headers={"Authorization": "Bearer " + sgdb_key},
                    timeout=6,
                )
                if g.get("success") and isinstance(g.get("data"), dict):
                    sgdb_id = g["data"].get("id")
            except Exception:
                pass
        if not sgdb_id:
            matches = sgdb_search(title, cfg)
            if matches:
                sgdb_id = matches[0]["id"]
        if sgdb_id:
            info_data["sgdbId"] = sgdb_id
            for kind in needs:
                assets = sgdb_assets(sgdb_id, kind, cfg, types="all")
                chosen = pick_preferred_sgdb_asset(assets, kind)
                if chosen:
                    try:
                        saved_path = download_media_asset(item_id, kind, chosen["url"])
                        def set_med(d, k=kind, p=saved_path):
                            ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                            iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                            iov[k] = p
                            ov[item_id] = iov
                            d["media_overrides"] = ov
                        update_user_config(set_med)
                    except Exception as e:
                        log("Auto-fetch media failed:", e)

    if info_data:
        try:
            def save_cache(d):
                mc = d.get("meta_cache") if isinstance(d.get("meta_cache"), dict) else {}
                mc[item_id] = info_data
                d["meta_cache"] = mc
            update_user_config(save_cache)
        except Exception:
            pass
    return info_data


# ---------------------------------------------------------------- Storefronts (Steam, GOG & Epic / Heroic)
def _heroic_dirs():
    cands = [
        os.path.join(HOME, ".config", "heroic"),
        os.path.join(HOME, ".var", "app", "com.heroicgameslauncher.hgl", "config", "heroic"),
    ]
    return [d for d in cands if os.path.isdir(d)]


def _heroic_argv():
    h = shutil.which("heroic")
    if h:
        return [h]
    if os.path.isdir(os.path.join(HOME, ".var", "app", "com.heroicgameslauncher.hgl")) and shutil.which("flatpak"):
        return ["flatpak", "run", "com.heroicgameslauncher.hgl"]
    return None


def _read_json_file(path, default=None):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return json.load(f)
    except Exception:
        return default


def detect_steam_id64(root):
    if not root:
        return ""
    vdf_path = os.path.join(root, "config", "loginusers.vdf")
    if not os.path.isfile(vdf_path):
        return ""
    try:
        users = parse_text_vdf(read_text(vdf_path)).get("users", {})
        if not isinstance(users, dict):
            return ""
        first_id = ""
        for sid, info_u in users.items():
            if not re.match(r"^\d{17}$", str(sid)):
                continue
            if not first_id:
                first_id = str(sid)
            if isinstance(info_u, dict) and str(info_u.get("MostRecent") or "") == "1":
                return str(sid)
        return first_id
    except Exception:
        return ""


def _detect_vdf_record_bin_offset(rec, str_table, magic):
    cands = (60, 68, 64, 56, 72, 40) if magic in (0x07564428, 0x07564429) else (40, 60, 68)
    rlen = len(rec)
    if str_table is not None:
        tbl_len = len(str_table)
        for off in cands:
            if off + 5 < rlen and rec[off] == 0:
                k_idx = struct.unpack_from("<I", rec, off + 1)[0]
                if k_idx < tbl_len and str_table[k_idx].lower() in ("appinfo", "common", "extended", "config"):
                    return off
        for off in range(36, min(96, rlen - 6)):
            if rec[off] == 0:
                k_idx = struct.unpack_from("<I", rec, off + 1)[0]
                if k_idx < tbl_len and str_table[k_idx].lower() in ("appinfo", "common"):
                    return off
    return 68 if magic == 0x07564429 else (60 if magic == 0x07564428 else 40)


def _parse_steam_appinfo_titles(root):
    """Best-effort extract {appid: title} from Steam binary appinfo.vdf (supports v27/v28/v29)."""
    titles = {}
    if not root:
        return titles
    vdf_path = os.path.join(root, "appcache", "appinfo.vdf")
    if not os.path.isfile(vdf_path):
        return titles
    try:
        with open(vdf_path, "rb") as f:
            data = f.read(64 * 1024 * 1024)
        if len(data) < 16:
            return titles
        magic = struct.unpack_from("<I", data, 0)[0]
        pos = 8
        str_table = None
        if (magic & 0xFFFF) >= 0x4429 or magic in (0x07564429,):
            if len(data) >= 16:
                tbl_off = struct.unpack_from("<Q", data, 8)[0]
                pos = 16
                if 16 < tbl_off < len(data):
                    cnt = struct.unpack_from("<I", data, tbl_off)[0]
                    cur = tbl_off + 4
                    arr = []
                    for _ in range(min(cnt, 300000)):
                        if cur >= len(data):
                            break
                        end = data.find(b"\x00", cur)
                        if end < 0:
                            break
                        arr.append(data[cur:end].decode("utf-8", "replace"))
                        cur = end + 1
                    str_table = arr
        n = len(data)
        while pos + 8 < n:
            appid = struct.unpack_from("<I", data, pos)[0]
            if appid == 0:
                break
            if pos + 8 > n:
                break
            size = struct.unpack_from("<I", data, pos + 4)[0]
            pos += 8
            if size < 40 or pos + size > n:
                break
            rec = data[pos:pos + size]
            pos += size
            bin_off = _detect_vdf_record_bin_offset(rec, str_table, magic)
            if bin_off >= len(rec):
                continue
            if str_table is None:
                m_type = re.search(b"\x01type\x00([^\x00]{1,24})\x00", rec, re.I)
                if m_type:
                    tval = m_type.group(1).decode("utf-8", "replace").strip().lower()
                    if tval and tval not in ("game", "application", "demo"):
                        continue
                m_name = re.search(b"\x01name\x00([^\x00]{1,140})\x00", rec)
                if m_name:
                    nm = m_name.group(1).decode("utf-8", "replace").strip()
                    if nm and not nm.startswith(HIDE_PREFIXES):
                        titles[appid] = nm
            else:
                rpos = bin_off
                def _walk_v29(depth=0):
                    nonlocal rpos
                    out_d = {}
                    while rpos < len(rec):
                        t = rec[rpos]
                        rpos += 1
                        if t == 8:
                            return out_d
                        if rpos + 4 > len(rec):
                            return out_d
                        k_idx = struct.unpack_from("<I", rec, rpos)[0]
                        rpos += 4
                        key = str_table[k_idx] if k_idx < len(str_table) else ""
                        kl = key.lower()
                        if t == 0:
                            sub = _walk_v29(depth + 1)
                            if kl == "common":
                                out_d["common"] = sub
                            elif kl == "appinfo" and isinstance(sub, dict) and "common" in sub:
                                out_d["common"] = sub["common"]
                        elif t == 1:
                            end = rec.find(b"\x00", rpos)
                            if end < 0:
                                return out_d
                            val = rec[rpos:end].decode("utf-8", "replace")
                            rpos = end + 1
                            if kl in ("name", "type"):
                                out_d[kl] = val
                        elif t in (2, 4, 5):
                            rpos += 4
                        elif t in (3, 7, 10):
                            rpos += 8
                        elif t == 6:
                            rpos += 2
                        else:
                            return out_d
                    return out_d
                try:
                    info_d = _walk_v29()
                    cm = info_d.get("common") if isinstance(info_d.get("common"), dict) else {}
                    tval = str(cm.get("type") or "game").strip().lower()
                    nm = str(cm.get("name") or "").strip()
                    if nm and tval in ("game", "application", "demo") and not nm.startswith(HIDE_PREFIXES):
                        titles[appid] = nm
                except Exception:
                    pass
    except Exception as e:
        log("appinfo.vdf parse note:", e)
    return titles


def _hydrate_steam_titles_from_store(missing_appids, limit=32, progress_cb=None):
    """Best-effort Steam Store appdetails title/description/type/achievement cache for owned appids."""
    cfg = load_config()
    sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
    tcache = dict(sf.get("steamTitleCache")) if isinstance(sf.get("steamTitleCache"), dict) else {}
    to_fetch = [int(a) for a in missing_appids if int(a) > 0 and not _is_hidden_steam_app(a)][:limit]
    if not to_fetch:
        return tcache
    new_entries = {}
    new_meta_entries = {}
    done_count = 0

    def _one(aid):
        try:
            det = _http_get_json("https://store.steampowered.com/api/appdetails?appids=%d&l=english" % aid, timeout=5)
            entry = det.get(str(aid), {})
            if entry.get("success") and isinstance(entry.get("data"), dict):
                d = entry["data"]
                desc = _strip_html(str(d.get("short_description") or d.get("about_the_game") or "")).strip()
                genres = [str(g.get("description") or "").strip() for g in (d.get("genres") or []) if isinstance(g, dict) and g.get("description")]
                devs = [str(x).strip() for x in (d.get("developers") or []) if str(x).strip()]
                pubs = [str(x).strip() for x in (d.get("publishers") or []) if str(x).strip()]
                rel = str(((d.get("release_date") or {}).get("date")) or "").strip()
                ach_tot = int(((d.get("achievements") or {}).get("total")) or 0)
                return str(aid), {
                    "title": str(d.get("name") or "").strip(),
                    "type": str(d.get("type") or "game").lower(),
                    "description": desc,
                    "achievementsTotal": ach_tot,
                    "genres": genres[:6],
                    "developers": devs[:3],
                    "publishers": pubs[:3],
                    "releaseDate": rel,
                }
            return str(aid), {"title": "", "type": "skip", "description": ""}
        except Exception:
            return str(aid), None

    def _flush_batch():
        if not new_entries and not new_meta_entries:
            return
        snap_tc = dict(new_entries)
        snap_mc = dict(new_meta_entries)
        try:
            def save_tc(d):
                cur_sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                cur_tc = cur_sf.get("steamTitleCache") if isinstance(cur_sf.get("steamTitleCache"), dict) else {}
                cur_tc.update(snap_tc)
                cur_sf["steamTitleCache"] = cur_tc
                d["storefronts"] = cur_sf
                if snap_mc:
                    cur_mc = d.get("meta_cache") if isinstance(d.get("meta_cache"), dict) else {}
                    for k, v in snap_mc.items():
                        prev = cur_mc.get(k) if isinstance(cur_mc.get(k), dict) else {}
                        merged = dict(prev)
                        for mk, mv in v.items():
                            if mv and not merged.get(mk):
                                merged[mk] = mv
                        cur_mc[k] = merged
                    d["meta_cache"] = cur_mc
            update_user_config(save_tc)
        except Exception:
            pass

    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(_one, aid) for aid in to_fetch]
        for fut in as_completed(futs):
            done_count += 1
            try:
                aid_s, val = fut.result()
            except Exception:
                aid_s, val = None, None
            if aid_s and val is not None:
                new_entries[aid_s] = val
                tcache[aid_s] = val
                if val.get("description") or val.get("developers") or val.get("genres"):
                    new_meta_entries["steam-" + aid_s] = {
                        "description": val.get("description") or "",
                        "genres": val.get("genres") or [],
                        "developer": ", ".join(val.get("developers") or []),
                        "publisher": ", ".join(val.get("publishers") or []),
                        "releaseDate": val.get("releaseDate") or "",
                        "achievementsTotal": int(val.get("achievementsTotal") or 0),
                    }
            if progress_cb:
                try:
                    progress_cb(done_count, len(to_fetch))
                except Exception:
                    pass
            if done_count % 12 == 0:
                _flush_batch()
    _flush_batch()
    return tcache


def scan_local_steam_owned_apps(root, hydrate_missing=False):
    """Discover full owned Steam games locally via localconfig.vdf, sharedconfig.vdf & appinfo.vdf."""
    roots = find_all_steam_roots(root)
    if not roots:
        return []
    playtimes = {}
    candidate_ids = set()
    titles = {}
    for r in roots:
        playtimes.update(scan_steam_playtimes(r))
        for lcfg in glob.glob(os.path.join(glob.escape(r), "userdata", "*", "config", "localconfig.vdf")):
            try:
                data = parse_text_vdf(read_text(lcfg))
                ucfg = _walk_vdf_ci(data, "UserLocalConfigStore") or data
                apps = _walk_vdf_ci(ucfg, "Software", "Valve", "Steam", "apps")
                if isinstance(apps, dict):
                    for aid in apps.keys():
                        if str(aid).isdigit():
                            candidate_ids.add(int(aid))
            except Exception:
                pass
        for scfg in glob.glob(os.path.join(glob.escape(r), "userdata", "*", "7", "remote", "sharedconfig.vdf")):
            try:
                data = parse_text_vdf(read_text(scfg))
                rc = _walk_vdf_ci(data, "UserRoamingConfigStore") or data
                apps = _walk_vdf_ci(rc, "Software", "Valve", "Steam", "Apps")
                if isinstance(apps, dict):
                    for aid in apps.keys():
                        if str(aid).isdigit():
                            candidate_ids.add(int(aid))
            except Exception:
                pass
        titles.update(_parse_steam_appinfo_titles(r))
    if not candidate_ids:
        return []
    cfg = load_config()
    sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
    tcache = sf.get("steamTitleCache") if isinstance(sf.get("steamTitleCache"), dict) else {}
    meta_cache = cfg.get("meta_cache") if isinstance(cfg.get("meta_cache"), dict) else {}
    missing = [aid for aid in sorted(candidate_ids) if aid > 0 and not _is_hidden_steam_app(aid) and aid not in titles and str(aid) not in tcache]
    if hydrate_missing and missing:
        tcache = _hydrate_steam_titles_from_store(missing, limit=40)
    out = []
    for aid in sorted(candidate_ids):
        if aid <= 0 or _is_hidden_steam_app(aid):
            continue
        title = titles.get(aid)
        tc_entry = tcache.get(str(aid)) if isinstance(tcache, dict) else None
        ach_total = 0
        desc = ""
        if isinstance(tc_entry, dict):
            if not title and tc_entry.get("title") and tc_entry.get("type") in ("game", "demo", ""):
                title = tc_entry["title"]
            ach_total = int(tc_entry.get("achievementsTotal") or 0)
            desc = str(tc_entry.get("description") or "").strip()
        if not title or _is_hidden_steam_app(aid, title):
            continue
        gid = "steam-" + str(aid)
        mc_entry = meta_cache.get(gid) if isinstance(meta_cache.get(gid), dict) else {}
        if not desc and isinstance(mc_entry.get("description"), str):
            desc = mc_entry["description"].strip()
        art = _steam_cdn_art(aid)
        item_rec = {
            "id": gid,
            "title": title,
            "type": "game",
            "source": "Steam",
            "appid": aid,
            "runner": "steam",
            "playtimeMinutes": int(playtimes.get(str(aid), 0)),
            "installed": False,
            "launchUri": "steam://rungameid/" + str(aid),
            "installUri": "steam://install/" + str(aid),
            "uninstallUri": "steam://uninstall/" + str(aid),
            "grid": art["grid"],
            "gridFallback": art["gridFallback"],
            "hero": art["hero"],
            "logo": art["logo"],
        }
        if desc:
            item_rec["description"] = desc
        if ach_total > 0:
            item_rec["achievementsTotal"] = ach_total
        out.append(item_rec)
    return out


def parse_steam_games_xml(xml_text):
    out = []
    if not xml_text:
        return out
    seen = set()
    for block in re.findall(r"<game>[\s\S]*?</game>", xml_text, flags=re.I):
        am = re.search(r"<appID>(\d+)</appID>", block, flags=re.I)
        nm = re.search(r"<name>([\s\S]*?)</name>", block, flags=re.I)
        if not am or not nm:
            continue
        appid = int(am.group(1))
        title = re.sub(r"<!\[CDATA\[([\s\S]*?)\]\]>", r"\1", nm.group(1))
        title = html.unescape(title).strip()
        if appid <= 0 or not title or appid in seen:
            continue
        if title.startswith(HIDE_PREFIXES):
            continue
        seen.add(appid)
        hm = re.search(r"<hoursOnRecord>([\d.,]+)</hoursOnRecord>", block, flags=re.I)
        mins = 0
        if hm:
            try:
                mins = int(round(float(hm.group(1).replace(",", "")) * 60))
            except ValueError:
                mins = 0
        out.append({"appid": appid, "title": title, "playtimeMinutes": max(0, mins)})
    return out


def parse_steam_games_html(html_text):
    """Fallback extraction when Steam Community HTML embeds rgGames JSON."""
    out = []
    if not html_text:
        return out
    m = re.search(r"rgGames\s*=\s*(\[[\s\S]*?\])\s*;", html_text)
    if not m:
        m = re.search(r'"rgGames"\s*:\s*(\[[\s\S]*?\])', html_text)
    if not m:
        return out
    try:
        arr = json.loads(m.group(1))
    except Exception:
        return out
    seen = set()
    for g in (arr or []):
        if not isinstance(g, dict):
            continue
        try:
            appid = int(g.get("appid") or 0)
        except Exception:
            appid = 0
        title = str(g.get("name") or "").strip()
        if appid <= 0 or not title or appid in seen or title.startswith(HIDE_PREFIXES):
            continue
        seen.add(appid)
        mins = 0
        if g.get("hours_forever"):
            try:
                mins = int(round(float(str(g["hours_forever"]).replace(",", "")) * 60))
            except Exception:
                mins = 0
        out.append({"appid": appid, "title": title, "playtimeMinutes": max(0, mins)})
    return out


def _fetch_steam_friends_playing(steam_id, api_key):
    """Return {appid_int: count_friends_in_game} when Steam Web API key & friend list are accessible."""
    counts = {}
    if not steam_id or not api_key or not re.match(r"^\d{17}$", str(steam_id)):
        return counts
    try:
        fl = _http_get_json(
            "https://api.steampowered.com/ISteamUser/GetFriendList/v1/?key=%s&steamid=%s&relationship=friend"
            % (urllib.parse.quote(api_key), steam_id),
            timeout=5,
        )
        fids = [str(f.get("steamid") or "") for f in ((fl.get("friendslist") or {}).get("friends") or []) if f.get("steamid")]
        for i in range(0, min(len(fids), 200), 100):
            chunk = ",".join(fids[i:i + 100])
            ps = _http_get_json(
                "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=%s&steamids=%s"
                % (urllib.parse.quote(api_key), chunk),
                timeout=5,
            )
            for pl in ((ps.get("response") or {}).get("players") or []):
                gid = str(pl.get("gameid") or "")
                if gid.isdigit():
                    aid = int(gid)
                    counts[aid] = counts.get(aid, 0) + 1
    except Exception:
        pass
    return counts


def fetch_steam_owned_games(steam_id, api_key=""):
    sid = str(steam_id or "").strip()
    remote_out = []
    err_msg = ""
    key = str(api_key or "").strip()
    if sid and re.match(r"^\d{17}$", sid):
        if key:
            try:
                url = (
                    "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/"
                    "?key=%s&steamid=%s&include_appinfo=1&include_played_free_games=1"
                    % (urllib.parse.quote(key), sid)
                )
                j = _http_get_json(url, timeout=10)
                games = ((j.get("response") or {}).get("games")) or []
                for g in games:
                    appid = int(g.get("appid") or 0)
                    name = str(g.get("name") or "").strip()
                    if appid <= 0 or not name or _is_hidden_steam_app(appid, name):
                        continue
                    art = _steam_cdn_art(appid)
                    remote_out.append({
                        "id": "steam-" + str(appid),
                        "title": name,
                        "type": "game",
                        "source": "Steam",
                        "appid": appid,
                        "runner": "steam",
                        "playtimeMinutes": int(g.get("playtime_forever") or 0),
                        "installed": False,
                        "launchUri": "steam://rungameid/" + str(appid),
                        "installUri": "steam://install/" + str(appid),
                        "uninstallUri": "steam://uninstall/" + str(appid),
                        "grid": art["grid"],
                        "gridFallback": art["gridFallback"],
                        "hero": art["hero"],
                        "logo": art["logo"],
                    })
            except Exception as e:
                log("Steam Web API owned games fetch failed:", e)
        if not remote_out:
            try:
                req = urllib.request.Request(
                    "https://steamcommunity.com/profiles/%s/games?tab=all&xml=1" % sid,
                    headers={"User-Agent": "CouchLauncher/" + VERSION},
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    xml_text = resp.read(8 * 1024 * 1024).decode("utf-8", "replace")
                parsed = parse_steam_games_xml(xml_text)
                if not parsed:
                    req_html = urllib.request.Request(
                        "https://steamcommunity.com/profiles/%s/games/?tab=all" % sid,
                        headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) CouchLauncher/" + VERSION},
                    )
                    with urllib.request.urlopen(req_html, timeout=10) as resp_h:
                        parsed = parse_steam_games_html(resp_h.read(8 * 1024 * 1024).decode("utf-8", "replace"))
                if parsed:
                    for g in parsed:
                        appid = g["appid"]
                        if _is_hidden_steam_app(appid, g["title"]):
                            continue
                        art = _steam_cdn_art(appid)
                        remote_out.append({
                            "id": "steam-" + str(appid),
                            "title": g["title"],
                            "type": "game",
                            "source": "Steam",
                            "appid": appid,
                            "runner": "steam",
                            "playtimeMinutes": g["playtimeMinutes"],
                            "installed": False,
                            "launchUri": "steam://rungameid/" + str(appid),
                            "installUri": "steam://install/" + str(appid),
                            "uninstallUri": "steam://uninstall/" + str(appid),
                            "grid": art["grid"],
                            "gridFallback": art["gridFallback"],
                            "hero": art["hero"],
                            "logo": art["logo"],
                        })
                elif "<error>" in xml_text.lower():
                    err_msg = "Steam online profile is private — using local Steam VDF cache"
            except Exception as e:
                err_msg = "Steam web fetch note: %s" % e
    elif not sid:
        err_msg = "SteamID64 not set"

    local_out = scan_local_steam_owned_apps(find_steam_root(), hydrate_missing=True)
    friends_map = _fetch_steam_friends_playing(sid, key) if key and sid else {}
    by_aid = {}
    for entry in local_out:
        by_aid[entry["appid"]] = entry
    for entry in remote_out:
        cur = by_aid.get(entry["appid"])
        if cur:
            cur["title"] = entry["title"] or cur["title"]
            cur["playtimeMinutes"] = max(int(cur.get("playtimeMinutes") or 0), int(entry.get("playtimeMinutes") or 0))
            for k in ("grid", "gridFallback", "hero", "logo"):
                if entry.get(k) and not cur.get(k):
                    cur[k] = entry[k]
        else:
            by_aid[entry["appid"]] = entry
    if friends_map:
        for aid, entry in by_aid.items():
            if aid in friends_map:
                entry["friendsPlaying"] = friends_map[aid]
    merged = sorted(by_aid.values(), key=lambda x: x["title"].lower())
    return merged, ("" if merged else (err_msg or "No owned Steam games found"))


def _find_gogdl_bin():
    for cand in (
        shutil.which("gogdl"),
        os.path.join(HOME, ".local/bin/gogdl"),
        os.path.join(HOME, ".config/heroic/tools/gogdl/gogdl"),
        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/tools/gogdl/gogdl"),
        "/opt/Heroic/resources/app.asar.unpacked/build/bin/linux/gogdl",
        "/usr/lib/heroic-games-launcher/resources/app.asar.unpacked/build/bin/linux/gogdl",
    ):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _find_legendary_bin():
    for cand in (
        shutil.which("legendary"),
        os.path.join(HOME, ".local/bin/legendary"),
        os.path.join(HOME, ".config/heroic/tools/legendary/legendary"),
        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/tools/legendary/legendary"),
        "/opt/Heroic/resources/app.asar.unpacked/build/bin/linux/legendary",
        "/usr/lib/heroic-games-launcher/resources/app.asar.unpacked/build/bin/linux/legendary",
    ):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _normalize_gog_grid_url(url):
    u = str(url or "").strip()
    if not u:
        return ""
    if u.startswith("//"):
        u = "https:" + u
    if "_product_tile_256.jpg" in u:
        return u.replace("_product_tile_256.jpg", "_product_card_v2_mobile_slider_639.jpg")
    if "gog-statics.com" in u and not u.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
        return u + "_product_card_v2_mobile_slider_639.jpg"
    return u


def _resolve_gog_install_launch_path(install_path, exe_rel="", app_name=""):
    ip = str(install_path or "").strip()
    if not ip or not os.path.isdir(ip):
        return ""
    cands = []
    if exe_rel:
        cands.append(exe_rel if os.path.isabs(exe_rel) else os.path.join(ip, exe_rel))
    if app_name:
        info_p = os.path.join(ip, "goggame-%s.info" % app_name)
        info_d = _read_json_file(info_p)
        if isinstance(info_d, dict):
            for pt in (info_d.get("playTasks") or []):
                if isinstance(pt, dict) and pt.get("path"):
                    rel_p = str(pt["path"]).replace("\\", os.sep).strip()
                    p_full = rel_p if os.path.isabs(rel_p) else os.path.join(ip, rel_p)
                    if pt.get("isPrimary"):
                        cands.insert(0, p_full)
                    else:
                        cands.append(p_full)
    cands.append(os.path.join(ip, "start.sh"))
    for c in cands:
        if c and os.path.isfile(c):
            return c
    return ""


def scan_heroic_and_storefronts():
    """Returns (installed_items, owned_catalog_items, status_dict)."""
    installed = []
    catalog = []
    seen_ids = set()
    seen_cat_ids = set()
    gog_user = ""
    epic_user = ""
    gog_linked = False
    epic_linked = False

    heroic_roots = _heroic_dirs()
    leg_user_paths = [
        os.path.join(HOME, ".config", "legendary", "user.json"),
    ] + [os.path.join(hr, "legendaryConfig", "legendary", "user.json") for hr in heroic_roots]

    # Direct BuildSlateDE GOG OAuth session & library cache
    cl_gog_auth = _read_json_file(os.path.join(CONFIG_DIR, "gog_auth.json"))
    if isinstance(cl_gog_auth, dict) and (cl_gog_auth.get("access_token") or cl_gog_auth.get("refresh_token")):
        gog_linked = True
        gog_user = str(cl_gog_auth.get("username") or cl_gog_auth.get("email") or cl_gog_auth.get("user_id") or "GOG Account")
    cl_gog_lib = _read_json_file(os.path.join(CONFIG_DIR, "gog_library.json"))
    if isinstance(cl_gog_lib, dict) and isinstance(cl_gog_lib.get("games"), list):
        for entry in cl_gog_lib.get("games", []):
            if not isinstance(entry, dict):
                continue
            cid = str(entry.get("id") or "").strip()
            title = str(entry.get("title") or "").strip()
            if not cid or not title or cid in seen_cat_ids:
                continue
            seen_cat_ids.add(cid)
            e_copy = dict(entry)
            raw_grid = str(e_copy.get("grid") or "").strip()
            if raw_grid:
                norm_g = _normalize_gog_grid_url(raw_grid)
                if norm_g != raw_grid and not e_copy.get("gridFallback"):
                    e_copy["gridFallback"] = raw_grid
                e_copy["grid"] = norm_g
            catalog.append(e_copy)

    # Direct BuildSlateDE Epic OAuth session & library cache
    cl_epic_auth = _read_json_file(os.path.join(CONFIG_DIR, "epic_auth.json"))
    if isinstance(cl_epic_auth, dict) and (cl_epic_auth.get("access_token") or cl_epic_auth.get("refresh_token")):
        epic_linked = True
        epic_user = str(cl_epic_auth.get("displayName") or cl_epic_auth.get("account_id") or "Epic Account")
    cl_epic_lib = _read_json_file(os.path.join(CONFIG_DIR, "epic_library.json"))
    if isinstance(cl_epic_lib, dict) and isinstance(cl_epic_lib.get("games"), list):
        for entry in cl_epic_lib.get("games", []):
            if not isinstance(entry, dict):
                continue
            cid = str(entry.get("id") or "").strip()
            title = str(entry.get("title") or "").strip()
            if not cid or not title or cid in seen_cat_ids:
                continue
            seen_cat_ids.add(cid)
            catalog.append(dict(entry))

    for up in leg_user_paths:
        u = _read_json_file(up)
        if isinstance(u, dict) and (u.get("displayName") or u.get("account_id")):
            epic_linked = True
            epic_user = epic_user or str(u.get("displayName") or u.get("account_id") or "")
            break

    # Also read Legendary standalone installed/metadata even when Heroic is not installed
    epic_inst_paths = [os.path.join(HOME, ".config", "legendary", "installed.json")] + [
        os.path.join(hr, "legendaryConfig", "legendary", "installed.json") for hr in heroic_roots
    ]
    epic_inst_map = {}
    for ep in epic_inst_paths:
        d = _read_json_file(ep)
        if isinstance(d, dict):
            for k, v in d.items():
                if isinstance(v, dict):
                    epic_inst_map[str(k)] = v

    for app_name, v in epic_inst_map.items():
        title = str(v.get("title") or app_name).strip()
        gid = "epic-" + slugify(app_name)
        if gid in seen_ids:
            continue
        seen_ids.add(gid)
        inst_size = int(v.get("install_size") or 0)
        installed.append({
            "id": gid,
            "title": title,
            "type": "game",
            "source": "Epic",
            "_kind": "storefront",
            "_runner": "heroic-epic",
            "_storeApp": app_name,
            "_uri": "heroic://launch/" + app_name,
            "_sizeBytes": max(0, inst_size),
            "installed": True,
        })

    leg_meta_dirs = [os.path.join(HOME, ".config", "legendary", "metadata")] + [
        os.path.join(hr, "legendaryConfig", "legendary", "metadata") for hr in heroic_roots
    ]
    for meta_dir in leg_meta_dirs:
        if not os.path.isdir(meta_dir):
            continue
        for mf in glob.glob(os.path.join(glob.escape(meta_dir), "*.json")):
            md = _read_json_file(mf)
            if not isinstance(md, dict):
                continue
            app_name = str(md.get("app_name") or "").strip()
            meta_obj = md.get("metadata") if isinstance(md.get("metadata"), dict) else {}
            title = str(md.get("app_title") or meta_obj.get("title") or "").strip()
            if not app_name or not title:
                continue
            gid = "epic-" + slugify(app_name)
            if gid in seen_ids or gid in seen_cat_ids:
                continue
            seen_cat_ids.add(gid)
            epic_grid = ""
            epic_hero = ""
            epic_logo = ""
            for ki in (meta_obj.get("keyImages") or []):
                if not isinstance(ki, dict) or not str(ki.get("url") or "").startswith("http"):
                    continue
                kt = str(ki.get("type") or "")
                if kt in ("DieselGameBoxTall", "OfferImageTall") and not epic_grid:
                    epic_grid = ki["url"]
                elif kt in ("DieselGameBox", "OfferImageWide") and not epic_hero:
                    epic_hero = ki["url"]
                elif kt == "DieselGameBoxLogo" and not epic_logo:
                    epic_logo = ki["url"]
            epic_desc = _strip_html(str(meta_obj.get("description") or "")).strip()
            cat_rec = {
                "id": gid,
                "title": title,
                "type": "game",
                "source": "Epic",
                "runner": "heroic-epic",
                "storeApp": app_name,
                "installed": False,
                "launchUri": "heroic://launch/" + app_name,
                "installUri": "heroic://install/" + app_name,
                "uninstallUri": "heroic://uninstall/" + app_name,
            }
            if epic_grid or epic_hero:
                cat_rec["grid"] = epic_grid or epic_hero
            if epic_hero:
                cat_rec["hero"] = epic_hero
            if epic_logo:
                cat_rec["logo"] = epic_logo
            if epic_desc:
                cat_rec["description"] = epic_desc
            catalog.append(cat_rec)

    for hr in heroic_roots:
        gog_auth = _read_json_file(os.path.join(hr, "gog_store", "auth.json"))
        if isinstance(gog_auth, dict) and (gog_auth.get("access_token") or gog_auth.get("user_id")):
            gog_linked = True
            gog_user = gog_user or str(gog_auth.get("username") or gog_auth.get("user_id") or "GOG Account")

        # Installed GOG games in Heroic
        gog_inst = _read_json_file(os.path.join(hr, "gog_store", "installed.json"))
        gog_inst_map = {}
        inst_list = gog_inst.get("installed") if isinstance(gog_inst, dict) else (gog_inst if isinstance(gog_inst, list) else [])
        for entry in inst_list or []:
            if not isinstance(entry, dict):
                continue
            app_name = str(entry.get("appName") or entry.get("app_name") or "").strip()
            if app_name:
                gog_inst_map[app_name] = entry

        gog_lib = _read_json_file(os.path.join(hr, "gog_store", "library.json"))
        lib_list = gog_lib.get("games") if isinstance(gog_lib, dict) else (gog_lib if isinstance(gog_lib, list) else [])
        for entry in lib_list or []:
            if not isinstance(entry, dict):
                continue
            app_name = str(entry.get("app_name") or entry.get("appName") or "").strip()
            title = str(entry.get("title") or "").strip()
            if not app_name or not title:
                continue
            gid = "gog-" + slugify(app_name)
            inst_ent = gog_inst_map.get(app_name) if isinstance(gog_inst_map.get(app_name), dict) else {}
            is_inst = bool(inst_ent) or bool(entry.get("is_installed"))
            art_cover_raw = str(entry.get("art_cover") or entry.get("art_square") or "").strip()
            art_cover = _normalize_gog_grid_url(art_cover_raw)
            art_hero = str(entry.get("art_background") or art_cover_raw or "").strip()
            art_logo = str(entry.get("art_logo") or "").strip()
            extra_d = entry.get("extra") if isinstance(entry.get("extra"), dict) else {}
            about_d = extra_d.get("about") if isinstance(extra_d.get("about"), dict) else {}
            gog_desc = _strip_html(str(about_d.get("shortDescription") or about_d.get("description") or entry.get("description") or "")).strip()
            install_path = str(inst_ent.get("install_path") or inst_ent.get("installPath") or "").strip()
            exe_rel = str(inst_ent.get("executable") or "").strip()
            launch_exec = _resolve_gog_install_launch_path(install_path, exe_rel=exe_rel, app_name=app_name)
            if is_inst and gid not in seen_ids:
                seen_ids.add(gid)
                inst_rec = {
                    "id": gid,
                    "title": title,
                    "type": "game",
                    "source": "GOG",
                    "_kind": "storefront",
                    "_runner": "heroic-gog",
                    "_storeApp": app_name,
                    "_uri": "heroic://launch/" + app_name,
                    "installed": True,
                }
                if launch_exec:
                    inst_rec["_path"] = launch_exec
                if install_path and os.path.isdir(install_path):
                    inst_rec["_installDir"] = install_path
                try:
                    if int(inst_ent.get("install_size") or 0) > 0:
                        inst_rec["_sizeBytes"] = int(inst_ent.get("install_size"))
                except Exception:
                    pass
                if art_cover.startswith("http"):
                    inst_rec["_catGrid"] = art_cover
                if art_cover_raw.startswith("http") and art_cover_raw != art_cover:
                    inst_rec["_gridFallback"] = art_cover_raw
                if art_hero.startswith("http"):
                    inst_rec["_catHero"] = art_hero
                if art_logo.startswith("http"):
                    inst_rec["_catLogo"] = art_logo
                if gog_desc:
                    inst_rec["description"] = gog_desc
                installed.append(inst_rec)
            elif not is_inst and gid not in seen_cat_ids:
                seen_cat_ids.add(gid)
                cat_rec = {
                    "id": gid,
                    "title": title,
                    "type": "game",
                    "source": "GOG",
                    "runner": "heroic-gog",
                    "storeApp": app_name,
                    "installed": False,
                    "launchUri": "heroic://launch/" + app_name,
                    "installUri": "heroic://install/" + app_name,
                    "uninstallUri": "heroic://uninstall/" + app_name,
                }
                if art_cover.startswith("http"):
                    cat_rec["grid"] = art_cover
                if art_cover_raw.startswith("http") and art_cover_raw != art_cover:
                    cat_rec["gridFallback"] = art_cover_raw
                if art_hero.startswith("http"):
                    cat_rec["hero"] = art_hero
                if art_logo.startswith("http"):
                    cat_rec["logo"] = art_logo
                if gog_desc:
                    cat_rec["description"] = gog_desc
                catalog.append(cat_rec)

    # Standalone GOG installs (e.g. ~/GOG Games/* or ~/Games/GOG/*) with goggame-*.info
    gog_standalone_roots = [
        os.path.join(HOME, "GOG Games"),
        os.path.join(HOME, "Games", "GOG"),
        "/GOG Games",
    ]
    for groot in gog_standalone_roots:
        if not os.path.isdir(groot):
            continue
        for sub in sorted(os.listdir(groot)):
            gdir = os.path.join(groot, sub)
            if not os.path.isdir(gdir):
                continue
            info_files = glob.glob(os.path.join(glob.escape(gdir), "goggame-*.info"))
            if not info_files:
                continue
            info_d = _read_json_file(info_files[0])
            if not isinstance(info_d, dict):
                continue
            pid = str(info_d.get("gameId") or "").strip()
            g_title = str(info_d.get("name") or sub).strip()
            if not pid or not g_title:
                continue
            gid = "gog-" + slugify(pid)
            if gid in seen_ids:
                continue
            launch_exec = _resolve_gog_install_launch_path(gdir, app_name=pid)
            seen_ids.add(gid)
            rec = {
                "id": gid,
                "title": g_title,
                "type": "game",
                "source": "GOG",
                "_kind": "storefront",
                "_runner": "gog-local",
                "_storeApp": pid,
                "_installDir": gdir,
                "installed": True,
            }
            if launch_exec:
                rec["_path"] = launch_exec
            installed.append(rec)

    return installed, catalog, {
        "heroicDetected": bool(heroic_roots or _heroic_argv()),
        "legendaryDetected": bool(_find_legendary_bin()),
        "gogdlDetected": bool(_find_gogdl_bin()),
        "gogLinked": gog_linked,
        "gogUser": gog_user,
        "epicLinked": epic_linked,
        "epicUser": epic_user,
    }


def get_storefronts_status(root=None):
    cfg = load_config()
    sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
    meta_cache = cfg.get("meta_cache") if isinstance(cfg.get("meta_cache"), dict) else {}
    tcache = sf.get("steamTitleCache") if isinstance(sf.get("steamTitleCache"), dict) else {}
    resolved_root = root or find_steam_root()
    detected_sid = detect_steam_id64(resolved_root)
    steam_id = str(sf.get("steamId") or detected_sid or "").strip()
    steam_installed = scan_steam_games(resolved_root) if resolved_root else []
    heroic_installed, heroic_catalog, h_status = scan_heroic_and_storefronts()
    installed_by_id = {}
    installed_by_appid = {}
    for it in steam_installed + heroic_installed:
        installed_by_id[str(it["id"])] = it
        if it.get("_appid"):
            installed_by_appid[int(it["_appid"])] = it

    raw_catalog = list(sf.get("catalog")) if isinstance(sf.get("catalog"), list) else []
    catalog = []
    seen_cids = set()

    title_ov = cfg.get("title_overrides") if isinstance(cfg.get("title_overrides"), dict) else {}
    desc_ov = cfg.get("description_overrides") if isinstance(cfg.get("description_overrides"), dict) else {}
    type_ov = cfg.get("type_overrides") if isinstance(cfg.get("type_overrides"), dict) else {}
    bridge_ov = cfg.get("input_bridge_overrides") if isinstance(cfg.get("input_bridge_overrides"), dict) else {}
    media_ov = cfg.get("media_overrides") if isinstance(cfg.get("media_overrides"), dict) else {}
    music_cache = cfg.get("music_cache") if isinstance(cfg.get("music_cache"), dict) else {}

    def _enrich_entry(raw_c):
        if not isinstance(raw_c, dict) or not raw_c.get("id") or not raw_c.get("title"):
            return None
        c = dict(raw_c)
        cid = str(c["id"])
        src = str(c.get("source") or "Steam")
        if src == "GOG" and c.get("grid"):
            orig_g = str(c.get("grid") or "").strip()
            norm_g = _normalize_gog_grid_url(orig_g)
            if norm_g and norm_g != orig_g and not c.get("gridFallback"):
                c["gridFallback"] = orig_g
            if norm_g:
                c["grid"] = norm_g
        aid = 0
        try:
            aid = int(c.get("appid") or 0)
        except Exception:
            aid = 0
        if not aid and cid.startswith("steam-") and cid[6:].isdigit():
            aid = int(cid[6:])
            c["appid"] = aid
        if src == "Steam" and _is_hidden_steam_app(aid, c.get("title")):
            return None
        inst_match = installed_by_id.get(cid) or (installed_by_appid.get(aid) if aid else None)
        if src in ("Steam", "GOG", "Epic"):
            c["installed"] = bool(inst_match)
        else:
            c["installed"] = bool(c.get("installed") or inst_match)
        if inst_match:
            if inst_match.get("_sizeBytes") and not (c.get("sizeBytes") or 0):
                c["sizeBytes"] = int(inst_match["_sizeBytes"])
            if inst_match.get("_dateAdded"):
                c["dateAdded"] = int(inst_match["_dateAdded"])
            if inst_match.get("_path") and not c.get("path"):
                c["path"] = inst_match["_path"]
            if inst_match.get("_runner"):
                c["runner"] = inst_match["_runner"]
        if aid > 0 and src == "Steam":
            art = _steam_cdn_art(aid)
            if not c.get("grid"):
                c["grid"] = art["grid"]
            if not c.get("gridFallback"):
                c["gridFallback"] = art["gridFallback"]
            if not c.get("hero"):
                c["hero"] = art["hero"]
            if not c.get("logo"):
                c["logo"] = art["logo"]
            if not c.get("installUri"):
                c["installUri"] = "steam://install/" + str(aid)
            if not c.get("uninstallUri"):
                c["uninstallUri"] = "steam://uninstall/" + str(aid)
            if not c.get("launchUri"):
                c["launchUri"] = "steam://rungameid/" + str(aid)
            tc_e = tcache.get(str(aid)) if isinstance(tcache, dict) else None
            if isinstance(tc_e, dict):
                if tc_e.get("description") and not c.get("description"):
                    c["description"] = tc_e["description"]
                if tc_e.get("achievementsTotal") and not c.get("achievementsTotal"):
                    c["achievementsTotal"] = int(tc_e["achievementsTotal"])
        mc_e = meta_cache.get(cid) if isinstance(meta_cache.get(cid), dict) else None
        if isinstance(mc_e, dict):
            if mc_e.get("description") and not c.get("description"):
                c["description"] = mc_e["description"]
            if mc_e.get("hltb") and not c.get("hltb"):
                c["hltb"] = mc_e["hltb"]
            if mc_e.get("achievementsTotal") and not c.get("achievementsTotal"):
                c["achievementsTotal"] = int(mc_e["achievementsTotal"])
            c["metaInfo"] = mc_e
        if isinstance(title_ov.get(cid), str) and title_ov[cid].strip():
            c["title"] = title_ov[cid].strip()
        if isinstance(desc_ov.get(cid), str) and desc_ov[cid].strip():
            c["description"] = desc_ov[cid].strip()
        if type_ov.get(cid) in ("game", "app"):
            c["type"] = type_ov[cid]
        if bridge_ov.get(cid) in ("auto", "hybrid", "keys", "off"):
            c["inputBridge"] = bridge_ov[cid]
        iov = media_ov.get(cid) if isinstance(media_ov.get(cid), dict) else {}
        ts_now = int(time.time())
        for mk in ("grid", "hero", "logo", "video", "music"):
            ov_p = iov.get(mk)
            if isinstance(ov_p, str) and ov_p.strip():
                if ov_p.startswith(("http://", "https://", "/api/")):
                    c[mk] = ov_p
                elif os.path.isfile(ov_p):
                    c[mk] = "art/%s/%s?v=%d" % (cid, mk, ts_now)
            elif mk not in c or not c.get(mk):
                mdir = os.path.join(MEDIA_DIR, cid)
                for ext_m in KINDS.get(mk, ()):
                    if os.path.isfile(os.path.join(mdir, mk + "." + ext_m)):
                        c[mk] = "art/%s/%s?v=%d" % (cid, mk, ts_now)
                        break
        mc_music = music_cache.get(cid)
        if isinstance(mc_music, dict):
            c["themeMeta"] = mc_music
            if mc_music.get("status") == "ok" and mc_music.get("url") and not c.get("music"):
                c["music"] = mc_music["url"]
        return c

    for rc in raw_catalog:
        ec = _enrich_entry(rc)
        if ec and ec["id"] not in seen_cids:
            seen_cids.add(ec["id"])
            catalog.append(ec)

    # Auto-hydrate local Steam VDF & Heroic owned games if cached catalog lacks entries
    has_steam_cat = any(c.get("source") == "Steam" for c in catalog)
    if resolved_root:
        local_st = scan_local_steam_owned_apps(resolved_root, hydrate_missing=not has_steam_cat)
        for sc in local_st or []:
            ec = _enrich_entry(sc)
            if ec and ec["id"] not in seen_cids:
                seen_cids.add(ec["id"])
                catalog.append(ec)
    for hc in heroic_catalog or []:
        ec = _enrich_entry(hc)
        if ec and ec["id"] not in seen_cids:
            seen_cids.add(ec["id"])
            catalog.append(ec)
    # Ensure every verified installed Steam/Heroic game is represented in catalog with installed=True
    for inst_it in steam_installed + heroic_installed:
        cid = str(inst_it["id"])
        if cid in seen_cids:
            continue
        aid = int(inst_it.get("_appid") or 0)
        base_entry = {
            "id": cid,
            "title": inst_it["title"],
            "type": "game",
            "source": inst_it.get("source") or "Steam",
            "appid": aid or None,
            "runner": inst_it.get("_runner") or ("steam" if aid else "heroic"),
            "storeApp": inst_it.get("_storeApp") or "",
            "installed": True,
            "sizeBytes": int(inst_it.get("_sizeBytes") or 0),
            "dateAdded": int(inst_it.get("_dateAdded") or 0),
            "launchUri": inst_it.get("_uri") or "",
            "installUri": ("steam://install/" + str(aid)) if aid else "",
            "uninstallUri": ("steam://uninstall/" + str(aid)) if aid else "",
        }
        ec = _enrich_entry(base_entry)
        if ec:
            seen_cids.add(ec["id"])
            catalog.append(ec)

    # v0.5.0: Scan Amazon Games (Heroic/Nile), Amazon Luna, PS Remote Play (Chiaki), Steam Link, and Xbox Game Pass
    extra_catalog, extra_status = _scan_extra_storefronts(cfg)
    for ec_raw in extra_catalog:
        ec = _enrich_entry(ec_raw)
        if ec and ec["id"] not in seen_cids:
            seen_cids.add(ec["id"])
            catalog.append(ec)

    steam_linked = bool(re.match(r"^\d{17}$", steam_id))
    gog_linked = bool(sf.get("gogLinked") or h_status["gogLinked"])
    gog_user = str(sf.get("gogUser") or h_status["gogUser"] or "")
    epic_linked = bool(sf.get("epicLinked") or h_status["epicLinked"])
    epic_user = str(sf.get("epicUser") or h_status["epicUser"] or "")
    counts = {
        "steam": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Steam"),
        "gog": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "GOG"),
        "epic": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Epic"),
        "amazon": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Amazon Games"),
        "luna": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Amazon Luna"),
        "psremote": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "PS Remote Play"),
        "steamlink": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Steam Link"),
        "xboxgp": sum(1 for c in catalog if isinstance(c, dict) and c.get("source") == "Xbox Game Pass"),
    }
    return {
        "steamId": steam_id,
        "detectedSteamId": detected_sid,
        "steamHasApiKey": bool(sf.get("steamApiKey")),
        "steamLinked": steam_linked,
        "gogLinked": gog_linked,
        "gogUser": gog_user,
        "epicLinked": epic_linked,
        "epicUser": epic_user,
        "amazonLinked": extra_status["amazon"]["connected"],
        "lunaLinked": extra_status["luna"]["connected"],
        "psremoteLinked": extra_status["psremote"]["connected"],
        "steamlinkLinked": extra_status["steamlink"]["connected"],
        "xboxgpLinked": extra_status["xboxgp"]["connected"],
        "heroicDetected": h_status["heroicDetected"],
        "legendaryDetected": h_status["legendaryDetected"],
        "gogdlDetected": h_status["gogdlDetected"],
        "lastSyncAt": int(sf.get("lastSyncAt") or 0),
        "catalogCount": len(catalog),
        "catalog": catalog,
        "steam": {
            "connected": steam_linked,
            "steamId": steam_id,
            "detectedSteamId": detected_sid,
            "hasApiKey": bool(sf.get("steamApiKey")),
            "autoDetected": bool(sf.get("steamAutoDetected") or (detected_sid and steam_id == detected_sid and not sf.get("steamId"))),
            "username": ("SteamID " + steam_id[-6:]) if steam_linked else "",
        },
        "gog": {
            "connected": gog_linked,
            "username": gog_user,
            "heroicDetected": h_status["heroicDetected"],
        },
        "epic": {
            "connected": epic_linked,
            "username": epic_user,
            "heroicDetected": h_status["heroicDetected"],
        },
        "amazon": extra_status["amazon"],
        "luna": extra_status["luna"],
        "psremote": extra_status["psremote"],
        "steamlink": extra_status["steamlink"],
        "xboxgp": extra_status["xboxgp"],
        "counts": counts,
    }


def _find_flatpak_or_bin(bins, flatpak_ids):
    for b in bins:
        p = shutil.which(b)
        if p:
            return [p]
        for local_dir in (os.path.join(HOME, ".local/bin"), os.path.join(HOME, "Applications"), os.path.join(HOME, "bin")):
            if not os.path.isdir(local_dir):
                continue
            cand = os.path.join(local_dir, b)
            if os.path.isfile(cand) and os.access(cand, os.X_OK):
                return [cand]
            try:
                for fn in os.listdir(local_dir):
                    fn_low = fn.lower()
                    if b.lower() in fn_low and (fn_low.endswith(".appimage") or fn_low == b.lower()):
                        fp = os.path.join(local_dir, fn)
                        if os.path.isfile(fp) and os.access(fp, os.X_OK):
                            return [fp]
            except OSError:
                pass
    if shutil.which("flatpak"):
        for fid in flatpak_ids:
            if (
                os.path.isdir(os.path.join(HOME, ".local/share/flatpak/app", fid))
                or os.path.isdir(os.path.join("/var/lib/flatpak/app", fid))
                or os.path.isdir(os.path.join(HOME, ".var/app", fid))
            ):
                return ["flatpak", "run", fid]
            try:
                r = subprocess.run(["flatpak", "info", fid], capture_output=True, text=True, timeout=2.0)
                if r.returncode == 0:
                    return ["flatpak", "run", fid]
            except Exception:
                pass
    return None


def _find_nile_bin():
    for cand in (
        shutil.which("nile"),
        os.path.join(HOME, ".local/bin/nile"),
        os.path.join(HOME, ".config/heroic/tools/nile/nile"),
        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/tools/nile/nile"),
        "/opt/Heroic/resources/app.asar.unpacked/build/bin/linux/nile",
        "/usr/lib/heroic-games-launcher/resources/app.asar.unpacked/build/bin/linux/nile",
    ):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _parse_chiaki_registered_consoles():
    """Parse registered PlayStation consoles from Chiaki / Chiaki4deck / Chiaki-ng config files."""
    conf_paths = [
        os.path.join(HOME, ".var/app/io.github.streetpea.Chiaki4deck/config/Chiaki/Chiaki.conf"),
        os.path.join(HOME, ".var/app/io.github.streetpea.ChiakiNG/config/Chiaki/Chiaki.conf"),
        os.path.join(HOME, ".var/app/re.chiaki.Chiaki/config/Chiaki/Chiaki.conf"),
        os.path.join(HOME, ".config/Chiaki/Chiaki.conf"),
    ]
    consoles = []
    seen = set()
    for cp in conf_paths:
        if not os.path.isfile(cp):
            continue
        try:
            txt = read_text(cp)
            entries = {}
            for ln in txt.splitlines():
                ls = ln.strip()
                m = re.match(r"registered_hosts\\(\d+)\\([a-zA-Z0-9_]+)\s*=\s*(.+)$", ls)
                if m:
                    idx, key, val = m.group(1), m.group(2), m.group(3).strip().strip('"')
                    entries.setdefault(idx, {})[key] = val
            for idx, info in sorted(entries.items()):
                host = str(info.get("host") or info.get("ip") or "").strip()
                nick = str(info.get("server_nickname") or info.get("nickname") or info.get("host_name") or "").strip()
                target = str(info.get("target") or "PS5").upper()
                mac = str(info.get("server_mac") or "").strip()
                key_id = (host or mac or nick).lower()
                if not key_id or key_id in seen:
                    continue
                seen.add(key_id)
                consoles.append({
                    "id": "ps-" + re.sub(r"[^a-zA-Z0-9_-]+", "-", key_id)[:32],
                    "nickname": nick or ("PlayStation (" + (host or "Registered") + ")"),
                    "host": host,
                    "consoleType": "PS4" if "4" in target else "PS5",
                    "registered": True,
                    "source": "chiaki-config",
                })
        except Exception:
            pass
    return consoles


def _discover_playstation_consoles(timeout_s=1.3):
    """Discover PS4/PS5 consoles on LAN via PlayStation DDP UDP broadcast + Chiaki saved hosts."""
    import socket
    found = list(_parse_chiaki_registered_consoles())
    seen_ips = {c.get("host") for c in found if c.get("host")}
    if DRY_LAUNCH:
        return found
    probes = [
        (9302, b"SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00030010\n", "PS5"),
        (987, b"SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00020020\n", "PS4"),
    ]
    for port, payload, default_type in probes:
        sock = None
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.settimeout(timeout_s)
            sock.sendto(payload, ("255.255.255.255", port))
            deadline = time.monotonic() + timeout_s
            while time.monotonic() < deadline:
                try:
                    data, addr = sock.recvfrom(4096)
                except socket.timeout:
                    break
                ip = addr[0]
                if not ip or ip in seen_ips:
                    continue
                txt = data.decode("utf-8", "replace")
                hdrs = {}
                for ln in txt.splitlines()[1:]:
                    if ":" in ln:
                        k, v = ln.split(":", 1)
                        hdrs[k.strip().lower()] = v.strip()
                nick = hdrs.get("host-name") or (default_type + " (" + ip + ")")
                ctype = hdrs.get("host-type") or default_type
                seen_ips.add(ip)
                found.append({
                    "id": "ps-" + re.sub(r"[^a-zA-Z0-9_-]+", "-", ip),
                    "nickname": nick,
                    "host": ip,
                    "consoleType": "PS4" if "4" in ctype else "PS5",
                    "state": "Standby" if "620" in txt else "Ready",
                    "registered": False,
                    "source": "lan-ddp",
                })
        except Exception:
            pass
        finally:
            if sock:
                try:
                    sock.close()
                except Exception:
                    pass
    return found


def _encode_psn_account_id(raw_id):
    """Normalize a PSN Account ID: if user enters a numeric 64-bit PSN account ID, convert to 8-byte little-endian Base64; otherwise preserve valid Base64."""
    s = str(raw_id or "").strip()
    if not s:
        return ""
    if s.isdigit():
        try:
            val = int(s)
            return base64.b64encode(val.to_bytes(8, byteorder="little", signed=False)).decode("ascii")
        except Exception:
            return s
    return s


_CLOUD_GAMEPAD_SHIM_JS = r"""
(() => {
  if (window.__CL_GAMEPAD_SHIM__) return;
  window.__CL_GAMEPAD_SHIM__ = true;

  if (/luna\.amazon\./i.test(location.hostname || '')) {
    const winVer = '5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
    try { Object.defineProperty(navigator, 'platform', { get: () => 'Win32', configurable: true }); } catch (_) {}
    try { Object.defineProperty(navigator, 'oscpu', { get: () => 'Windows NT 10.0; Win64; x64', configurable: true }); } catch (_) {}
    try { Object.defineProperty(navigator, 'appVersion', { get: () => winVer, configurable: true }); } catch (_) {}
    try {
      const brands = [
        { brand: 'Not(A:Brand', version: '99' },
        { brand: 'Google Chrome', version: '133' },
        { brand: 'Chromium', version: '133' },
      ];
      const fullVersionList = [
        { brand: 'Not(A:Brand', version: '99.0.0.0' },
        { brand: 'Google Chrome', version: '133.0.6943.54' },
        { brand: 'Chromium', version: '133.0.6943.54' },
      ];
      const fakeUad = {
        brands,
        mobile: false,
        platform: 'Windows',
        getHighEntropyValues: async (hints) => {
          const out = { brands, mobile: false, platform: 'Windows' };
          if (Array.isArray(hints)) {
            if (hints.includes('architecture')) out.architecture = 'x86';
            if (hints.includes('bitness')) out.bitness = '64';
            if (hints.includes('fullVersionList')) out.fullVersionList = fullVersionList;
            if (hints.includes('model')) out.model = '';
            if (hints.includes('platformVersion')) out.platformVersion = '15.0.0';
            if (hints.includes('uaFullVersion')) out.uaFullVersion = '133.0.6943.54';
            if (hints.includes('wow64')) out.wow64 = false;
          }
          return out;
        },
        toJSON: () => ({ brands, mobile: false, platform: 'Windows' }),
      };
      Object.defineProperty(navigator, 'userAgentData', { get: () => fakeUad, configurable: true });
    } catch (_) {}
  }

  const origGetGamepads = typeof navigator.getGamepads === 'function'
    ? navigator.getGamepads.bind(navigator)
    : (() => []);
  const origWebkitGetGamepads = typeof navigator.webkitGetGamepads === 'function'
    ? navigator.webkitGetGamepads.bind(navigator)
    : null;

  let virtualState = null;
  let announcedConnect = false;
  let virtualConnectedAt = 0;

  function makeBtn(val) {
    const num = Math.max(0, Math.min(1, Number(val) || 0));
    return { pressed: num > 0.15, touched: num > 0.02, value: num };
  }

  function buildStandardPad(raw, indexOverride, forceConnected) {
    const btns = new Array(17);
    const srcBtns = raw && raw.buttons ? raw.buttons : [];
    for (let i = 0; i < 17; i++) {
      const b = srcBtns[i];
      if (typeof b === 'number') btns[i] = makeBtn(b);
      else if (b && typeof b === 'object') {
        const v = typeof b.value === 'number' ? b.value : (b.pressed ? 1 : 0);
        btns[i] = { pressed: Boolean(b.pressed || v > 0.15), touched: Boolean(b.touched || b.pressed || v > 0.02), value: v };
      } else {
        btns[i] = { pressed: false, touched: false, value: 0 };
      }
    }
    const srcAxes = raw && raw.axes ? raw.axes : [];
    const axes = [0, 0, 0, 0].map((_, idx) => {
      const n = Number(srcAxes[idx]);
      return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
    });
    const ts = raw && Number.isFinite(raw.timestamp) && raw.timestamp > 0
      ? raw.timestamp
      : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    return {
      id: (raw && raw.id) || 'Xbox 360 Controller (BuildSlateDE Bridge STANDARD GAMEPAD)',
      index: typeof indexOverride === 'number' ? indexOverride : 0,
      connected: forceConnected !== undefined ? Boolean(forceConnected) : (raw ? raw.connected !== false : false),
      mapping: 'standard',
      axes,
      buttons: btns,
      timestamp: ts,
      vibrationActuator: (raw && raw.vibrationActuator) || null,
      hapticActuators: (raw && raw.hapticActuators) || [],
    };
  }

  function isPhantomPad(pad) {
    if (!pad || !pad.connected) return true;
    const id = String(pad.id || '').toLowerCase();
    if (/(motion\s*sensors?|gyro|accelerometer|\bimu\b|touchpad)/i.test(id)) return true;
    const bLen = pad.buttons ? pad.buttons.length : 0;
    if (pad.mapping !== 'standard' && bLen < 10) return true;
    return false;
  }

  function fireConnectEvent(pad) {
    try {
      const ev = new Event('gamepadconnected');
      Object.defineProperty(ev, 'gamepad', { value: pad, enumerable: true });
      window.dispatchEvent(ev);
    } catch (_) {}
  }

  window.__CL_PUSH_PAD_STATE__ = function (snap) {
    if (!snap || typeof snap !== 'object') return;
    const wasConnected = Boolean(virtualState && virtualState.connected);
    virtualState = snap;
    if (snap.connected && !wasConnected) {
      virtualConnectedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const pad = buildStandardPad({
        id: snap.id || 'Xbox 360 Controller (XInput Standard Gamepad)',
        buttons: snap.buttons || [],
        axes: snap.axes || [0, 0, 0, 0],
        timestamp: virtualConnectedAt,
        connected: true,
      }, 0, true);
      if (!announcedConnect) {
        announcedConnect = true;
        fireConnectEvent(pad);
      }
    } else if (!snap.connected) {
      announcedConnect = false;
    }
  };

  function wrappedGetGamepads() {
    let rawList = [];
    try {
      rawList = Array.from(origGetGamepads() || []);
    } catch (_) {
      rawList = [];
    }
    const cleanPads = [];
    for (const p of rawList) {
      if (isPhantomPad(p)) continue;
      const bLen = p.buttons ? p.buttons.length : 0;
      const norm = (p.mapping === 'standard' && bLen >= 16)
        ? p
        : buildStandardPad(p, cleanPads.length, true);
      cleanPads.push(norm);
    }

    const vActive = Boolean(virtualState && virtualState.connected && !virtualState.suppressed);
    if (vActive) {
      const vBtnPressed = Array.isArray(virtualState.buttons) && virtualState.buttons.some((v) => Number(v) > 0.1);
      const vAxisMoved = Array.isArray(virtualState.axes) && virtualState.axes.some((a) => Math.abs(Number(a) || 0) > 0.14);
      const vRecent = virtualState.lastEventAt && (Date.now() - Number(virtualState.lastEventAt)) < 8000;
      if (cleanPads.length === 0) {
        const vPad = buildStandardPad({
          id: virtualState.id || 'Xbox 360 Controller (BuildSlateDE XInput)',
          buttons: virtualState.buttons || [],
          axes: virtualState.axes || [0, 0, 0, 0],
          timestamp: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
          connected: true,
        }, 0, true);
        if (!announcedConnect) {
          announcedConnect = true;
          fireConnectEvent(vPad);
        }
        return [vPad, null, null, null];
      } else if (vBtnPressed || vAxisMoved || vRecent) {
        const native0 = cleanPads[0];
        const nButtons = native0.buttons || [];
        const nActive = nButtons.some((b) => b && (b.pressed || b.value > 0.15));
        if (!nActive) {
          cleanPads[0] = buildStandardPad({
            id: native0.id || virtualState.id || 'Xbox 360 Controller (Standard)',
            buttons: virtualState.buttons || [],
            axes: virtualState.axes || [0, 0, 0, 0],
            timestamp: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
            connected: true,
          }, 0, true);
        }
      }
    }

    const out = [null, null, null, null];
    for (let i = 0; i < Math.min(4, cleanPads.length); i++) {
      out[i] = cleanPads[i];
    }
    return out;
  }

  try {
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      writable: true,
      value: wrappedGetGamepads,
    });
    if (origWebkitGetGamepads) {
      Object.defineProperty(navigator, 'webkitGetGamepads', {
        configurable: true,
        writable: true,
        value: wrappedGetGamepads,
      });
    }
  } catch (_) {}

  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
      const pads = wrappedGetGamepads();
      if (pads[0] && !announcedConnect) {
        announcedConnect = true;
        fireConnectEvent(pads[0]);
      }
    }, 350);
  });
})();
"""


def _ensure_cloud_gamepad_ext():
    """Write an unpacked MV3 extension into CONFIG_DIR/cloud-gamepad-ext for non-branded Chromium builds."""
    ext_dir = os.path.join(CONFIG_DIR, "cloud-gamepad-ext")
    try:
        os.makedirs(ext_dir, exist_ok=True)
        manifest = {
            "manifest_version": 3,
            "name": "BuildSlateDE Cloud Gamepad Shim",
            "version": "1.0.0",
            "description": "Filters phantom Linux IMU nodes and ensures standard W3C Gamepad API readiness for Amazon Luna and Xbox Cloud Gaming.",
            "content_scripts": [
                {
                    "matches": [
                        "https://*.luna.amazon.com/*",
                        "https://luna.amazon.com/*",
                        "https://*.luna.amazon.co.uk/*",
                        "https://*.luna.amazon.de/*",
                        "https://*.luna.amazon.fr/*",
                        "https://*.luna.amazon.ca/*",
                        "https://*.luna.amazon.co.jp/*",
                        "https://*.luna.amazon.it/*",
                        "https://*.luna.amazon.es/*",
                        "https://*.luna.amazon.in/*",
                        "https://*.xbox.com/*",
                    ],
                    "js": ["bridge.js"],
                    "run_at": "document_start",
                    "world": "MAIN",
                    "all_frames": True,
                }
            ],
        }
        with open(os.path.join(ext_dir, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2)
        with open(os.path.join(ext_dir, "bridge.js"), "w", encoding="utf-8") as f:
            f.write(_CLOUD_GAMEPAD_SHIM_JS.lstrip())
        return ext_dir
    except Exception:
        return ""


def _pick_free_local_port():
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])
    finally:
        try:
            s.close()
        except Exception:
            pass


def _cloud_webapp_launch_spec(url, profile_slug="cloud", enable_cdp=True):
    """Build (argv, cdp_port) for controller-ready persistent cloud streaming apps (Amazon Luna, Xbox Cloud)."""
    slug = re.sub(r"[^a-z0-9_-]+", "", str(profile_slug or "cloud").lower()) or "cloud"
    prof = os.path.join(CONFIG_DIR, "cloud-profile-" + slug)
    os.makedirs(prof, exist_ok=True)
    is_luna = "luna" in slug or "luna.amazon" in str(url or "").lower()
    ext_dir = _ensure_cloud_gamepad_ext() if enable_cdp else ""
    cdp_port = _pick_free_local_port() if enable_cdp else 0

    browser_cmd = None
    is_flatpak = False
    ch = chromium_path()
    if ch:
        browser_cmd = [ch]
    else:
        fp_browser = _find_flatpak_or_bin(
            ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser"],
            ["com.google.Chrome", "org.chromium.Chromium", "com.microsoft.Edge", "com.brave.Browser"],
        )
        if fp_browser:
            if len(fp_browser) >= 3 and fp_browser[0] == "flatpak" and fp_browser[1] == "run":
                is_flatpak = True
                fp_args = [
                    "flatpak", "run",
                    "--device=all",
                    "--filesystem=/run/udev:ro",
                    "--filesystem=/dev/input:ro",
                    "--filesystem=" + prof + ":create",
                    "--socket=wayland",
                    "--socket=x11",
                    "--share=ipc",
                ]
                if ext_dir:
                    fp_args.append("--filesystem=" + ext_dir + ":ro")
                browser_cmd = fp_args + list(fp_browser[2:])
            else:
                browser_cmd = fp_browser

    if browser_cmd:
        uinput_ok = os.path.exists("/dev/uinput") and os.access("/dev/uinput", os.W_OK)
        ozone_flag = "--ozone-platform-hint=auto" if uinput_ok else "--ozone-platform=x11"
        flags = [
            "--kiosk",
            "--new-window",
            "--app=" + url,
            "--user-data-dir=" + prof,
            "--no-first-run",
            "--no-default-browser-check",
            "--autoplay-policy=no-user-gesture-required",
            "--disable-infobars",
            "--enable-features=VaapiVideoDecoder,VaapiIgnoreDriverChecks",
            "--disable-features=HardwareMediaKeyHandling,AndroidUnknownGamepadExtraAxes",
            "--enable-gamepad-extensions",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            ozone_flag,
        ]
        if cdp_port > 0:
            flags.extend(["--remote-debugging-port=%d" % cdp_port, "--remote-allow-origins=*"])
        if ext_dir:
            flags.append("--load-extension=" + ext_dir)
        if is_luna:
            flags.append("--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36")
        return list(browser_cmd) + flags, cdp_port
    ff = which_any("firefox")
    if ff:
        return [ff, "--kiosk", "--no-remote", "--profile", prof, url], 0
    return webapp_argv(url, None), 0


def _cloud_webapp_argv(url, profile_slug="cloud"):
    argv, _ = _cloud_webapp_launch_spec(url, profile_slug=profile_slug, enable_cdp=False)
    return argv


def _scan_extra_storefronts(cfg=None):
    cfg = cfg or load_config()
    sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
    catalog = []

    # 1. Amazon Games via Nile CLI / Heroic Nile
    nile_bin = _find_nile_bin()
    nile_dirs = [
        os.path.join(HOME, ".config/nile"),
        os.path.join(HOME, ".config/heroic/nile_config/nile"),
        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/nile_config/nile"),
    ]
    nile_detected = bool(nile_bin)
    nile_installed_ids = set()
    amazon_linked = bool(sf.get("amazonLinked"))
    amazon_user = str(sf.get("amazonUser") or "")
    seen_amz_ids = set()
    for nd in nile_dirs:
        if not os.path.isdir(nd):
            continue
        nile_detected = True
        inst_f = os.path.join(nd, "installed.json")
        if os.path.isfile(inst_f):
            try:
                inst_list = json.loads(read_text(inst_f) or "[]")
                for entry in (inst_list if isinstance(inst_list, list) else []):
                    if isinstance(entry, dict) and entry.get("id"):
                        nile_installed_ids.add(str(entry["id"]))
            except Exception:
                pass
        lib_f = os.path.join(nd, "library.json")
        if os.path.isfile(lib_f):
            amazon_linked = True
            try:
                raw_lib = json.loads(read_text(lib_f) or "[]")
                for entry in (raw_lib if isinstance(raw_lib, list) else []):
                    if not isinstance(entry, dict):
                        continue
                    prod = entry.get("product") if isinstance(entry.get("product"), dict) else entry
                    aid = str(prod.get("id") or entry.get("id") or "").strip()
                    title = str(prod.get("title") or entry.get("title") or "").strip()
                    if not aid or not title or aid in seen_amz_ids:
                        continue
                    seen_amz_ids.add(aid)
                    det = prod.get("productDetail") if isinstance(prod.get("productDetail"), dict) else {}
                    dets = det.get("details") if isinstance(det.get("details"), dict) else {}
                    art_url = str(dets.get("backgroundUrl1") or dets.get("logoUrl") or prod.get("iconUrl") or "")
                    is_inst = aid in nile_installed_ids
                    catalog.append({
                        "id": "amazon-" + re.sub(r"[^a-zA-Z0-9_-]", "", aid)[:40],
                        "title": title,
                        "type": "game",
                        "source": "Amazon Games",
                        "runner": "nile" if nile_bin else "heroic-amazon",
                        "storeApp": aid,
                        "installed": is_inst,
                        "grid": art_url,
                        "hero": art_url,
                        "description": str(dets.get("shortDescription") or "Owned Amazon Games title via Nile."),
                        "installUri": ("nile://install/" + aid) if nile_bin else ("heroic://install/" + aid),
                        "launchUri": ("nile://launch/" + aid) if nile_bin else ("heroic://launch/" + aid),
                    })
            except Exception:
                pass
        user_f = os.path.join(nd, "user.json")
        if os.path.isfile(user_f):
            amazon_linked = True
            try:
                uj = json.loads(read_text(user_f) or "{}")
                if isinstance(uj, dict):
                    ext = uj.get("extensions") if isinstance(uj.get("extensions"), dict) else {}
                    ci = ext.get("customer_info") if isinstance(ext.get("customer_info"), dict) else {}
                    amazon_user = amazon_user or str(ci.get("name") or uj.get("username") or uj.get("email") or "Amazon Prime Member")
            except Exception:
                pass

    # 2. Amazon Luna (Cloud Streaming Hub + Pinned Cloud Shortcuts)
    luna_linked = bool(sf.get("lunaLinked"))
    luna_user = str(sf.get("lunaUser") or "")
    catalog.append({
        "id": "luna-hub",
        "title": "Amazon Luna Cloud Gaming",
        "type": "app",
        "source": "Amazon Luna",
        "runner": "webapp",
        "cloudProfile": "luna",
        "installed": True,
        "launchUrl": "https://luna.amazon.com",
        "description": "Stream Amazon Luna & Prime Gaming cloud library directly with persistent sign-in and full controller support.",
    })
    for sc in (sf.get("lunaShortcuts") if isinstance(sf.get("lunaShortcuts"), list) else []):
        if isinstance(sc, dict) and sc.get("title") and sc.get("url"):
            sc_id = "luna-" + re.sub(r"[^a-zA-Z0-9_-]+", "-", str(sc.get("id") or sc["title"]).lower()).strip("-")[:36]
            catalog.append({
                "id": sc_id,
                "title": str(sc["title"]),
                "type": "game",
                "source": "Amazon Luna",
                "runner": "webapp",
                "cloudProfile": "luna",
                "installed": True,
                "launchUrl": str(sc["url"]),
                "description": "Amazon Luna cloud game shortcut.",
            })

    # 3. PS Remote Play (Chiaki-ng / Chiaki4deck / Chiaki + Registered Consoles)
    chiaki_cmd = _find_flatpak_or_bin(
        ["chiaki-ng", "chiaki4deck", "chiaki"],
        ["io.github.streetpea.Chiaki4deck", "io.github.streetpea.ChiakiNG", "re.chiaki.Chiaki"],
    )
    saved_ps_consoles = sf.get("psremoteConsoles") if isinstance(sf.get("psremoteConsoles"), list) else []
    chiaki_consoles = _parse_chiaki_registered_consoles()
    merged_ps = []
    seen_ps_hosts = set()
    for c in list(saved_ps_consoles) + list(chiaki_consoles):
        if not isinstance(c, dict):
            continue
        h = str(c.get("host") or "").strip()
        n = str(c.get("nickname") or "").strip()
        key = (h or n).lower()
        if not key or key in seen_ps_hosts:
            continue
        seen_ps_hosts.add(key)
        merged_ps.append(c)
    ps_linked = bool(sf.get("psremoteLinked") or merged_ps)
    ps_host = str(sf.get("psremoteHost") or sf.get("psremoteUser") or (merged_ps[0].get("nickname") if merged_ps else "") or "")
    for pc in merged_ps:
        h = str(pc.get("host") or "").strip()
        nick = str(pc.get("nickname") or h or "PlayStation")
        ctype = str(pc.get("consoleType") or "PS5")
        cid = "psremote-" + re.sub(r"[^a-zA-Z0-9_-]+", "-", (h or nick).lower()).strip("-")[:32]
        catalog.append({
            "id": cid,
            "title": "%s (%s)" % (nick, ctype),
            "type": "app",
            "source": "PS Remote Play",
            "runner": "psremote",
            "psHost": h,
            "psNickname": nick,
            "installed": bool(chiaki_cmd),
            "installUri": "flatpak:io.github.streetpea.Chiaki4deck",
            "description": "Stream directly from %s (%s) via Chiaki-ng." % (nick, h or "local network"),
        })
    catalog.append({
        "id": "psremote-hub",
        "title": "Chiaki-ng (PS Remote Play Hub)",
        "type": "app",
        "source": "PS Remote Play",
        "runner": "psremote",
        "psHost": str(sf.get("psremoteHost") or ""),
        "installed": bool(chiaki_cmd),
        "installUri": "flatpak:io.github.streetpea.Chiaki4deck",
        "description": "Open Chiaki-ng / Chiaki4deck to manage and stream your paired PS5 / PS4 consoles.",
    })

    # 4. Steam Link
    slink_cmd = _find_flatpak_or_bin(["steamlink"], ["com.valvesoftware.SteamLink"])
    slink_linked = bool(sf.get("steamlinkLinked") or slink_cmd)
    slink_host = str(sf.get("steamlinkHost") or sf.get("steamlinkUser") or "")
    catalog.append({
        "id": "steamlink-hub",
        "title": "Steam Link" if not slink_host else ("Steam Link — " + slink_host),
        "type": "app",
        "source": "Steam Link",
        "runner": "steamlink",
        "installed": bool(slink_cmd),
        "installUri": "flatpak:com.valvesoftware.SteamLink",
        "description": "Stream games at low latency from another Steam PC on your home network.",
    })

    # 5. Xbox Game Pass (Unified: Greenlight handles both xCloud & Xbox Console Streaming in one app)
    greenlight_cmd = _find_flatpak_or_bin(["greenlight"], ["io.github.unknownskl.greenlight"])
    xbox_linked = bool(sf.get("xboxgpLinked") or greenlight_cmd)
    xbox_user = str(sf.get("xboxgpUser") or "")
    catalog.append({
        "id": "xboxgp-greenlight",
        "title": "Xbox Game Pass (Greenlight)",
        "type": "app",
        "source": "Xbox Game Pass",
        "runner": "xboxgp-greenlight",
        "installed": bool(greenlight_cmd),
        "installUri": "flatpak:io.github.unknownskl.greenlight",
        "description": "Stream Xbox Game Pass (xCloud) and Xbox Series X|S / Xbox One Remote Play in one native Greenlight app.",
    })
    for sc in (sf.get("xboxgpShortcuts") if isinstance(sf.get("xboxgpShortcuts"), list) else []):
        if isinstance(sc, dict) and sc.get("title") and sc.get("url"):
            sc_id = "xboxgp-" + re.sub(r"[^a-zA-Z0-9_-]+", "-", str(sc.get("id") or sc["title"]).lower()).strip("-")[:36]
            catalog.append({
                "id": sc_id,
                "title": str(sc["title"]),
                "type": "game",
                "source": "Xbox Game Pass",
                "runner": "webapp",
                "cloudProfile": "xboxgp",
                "installed": True,
                "launchUrl": str(sc["url"]),
                "description": "Xbox Cloud Gaming shortcut.",
            })

    status = {
        "amazon": {"connected": amazon_linked, "username": amazon_user, "nileDetected": nile_detected, "nileAvailable": bool(nile_bin), "nileBin": bool(nile_bin)},
        "luna": {"connected": luna_linked, "username": luna_user, "cloud": True, "shortcutsCount": len(sf.get("lunaShortcuts") or [])},
        "psremote": {
            "connected": ps_linked,
            "username": ps_host,
            "host": str(sf.get("psremoteHost") or ""),
            "installed": bool(chiaki_cmd),
            "clientAvailable": bool(chiaki_cmd),
            "clientDetected": bool(chiaki_cmd),
            "consoles": merged_ps,
        },
        "steamlink": {
            "connected": slink_linked,
            "username": slink_host,
            "installed": bool(slink_cmd),
            "clientAvailable": bool(slink_cmd),
            "clientDetected": bool(slink_cmd),
        },
        "xboxgp": {
            "connected": xbox_linked,
            "username": xbox_user,
            "installed": bool(greenlight_cmd),
            "greenlightAvailable": bool(greenlight_cmd),
            "greenlightDetected": bool(greenlight_cmd),
            "cloud": True,
            "shortcutsCount": len(sf.get("xboxgpShortcuts") or []),
        },
    }
    return catalog, status


def scan_native_linux_apps(cfg=None):
    cfg = cfg or load_config()
    existing_custom = cfg.get("custom_games", []) if isinstance(cfg.get("custom_games"), list) else []
    added_ids = {str(c.get("id")) for c in existing_custom if isinstance(c, dict) and c.get("id")}
    added_titles = {str(c.get("title") or "").strip().lower() for c in existing_custom if isinstance(c, dict)}

    items = []
    seen = set()
    desktop_dirs = [
        "/usr/share/applications",
        os.path.join(HOME, ".local/share/applications"),
        "/var/lib/flatpak/exports/share/applications",
        os.path.join(HOME, ".local/share/flatpak/exports/share/applications"),
        os.path.join(HOME, "Desktop"),
    ]
    for d in desktop_dirs:
        if not os.path.isdir(d):
            continue
        for fn in glob.glob(os.path.join(glob.escape(d), "*.desktop")):
            try:
                content = read_text(fn)
                name_match = re.search(r"^Name=(.+)$", content, re.M)
                exec_match = re.search(r"^Exec=(.+)$", content, re.M)
                no_display = re.search(r"^(?:NoDisplay|Hidden)=true", content, re.I | re.M)
                type_match = re.search(r"^Type=(.+)$", content, re.M)
                cat_match = re.search(r"^Categories=(.+)$", content, re.M)
                if no_display:
                    continue
                if type_match and type_match.group(1).strip().lower() != "application":
                    continue
                if name_match and exec_match:
                    name = name_match.group(1).strip()
                    raw_exec = re.sub(r"\s+%[a-zA-Z]", "", exec_match.group(1)).strip()
                    exe = raw_exec.split()[0].strip('"') if raw_exec else ""
                    if not exe:
                        continue
                    key = name.lower()
                    if key in seen:
                        continue
                    seen.add(key)
                    cats = (cat_match.group(1) if cat_match else "").lower()
                    is_game = "game" in cats
                    cid = "native-" + slugify(name)
                    items.append({
                        "id": cid,
                        "title": name,
                        "type": "game" if is_game else "app",
                        "source": "Flatpak" if "flatpak" in d else "Desktop App",
                        "_kind": "custom",
                        "_path": fn,
                        "execCmd": raw_exec,
                        "alreadyAdded": cid in added_ids or key in added_titles,
                    })
            except Exception:
                pass

    if shutil.which("flatpak"):
        try:
            res = subprocess.run(["flatpak", "list", "--app", "--columns=name,application"], capture_output=True, text=True, timeout=5)
            if res.returncode == 0:
                for line in res.stdout.strip().splitlines():
                    parts = line.split("\t")
                    if len(parts) >= 2:
                        name, appid = parts[0].strip(), parts[1].strip()
                        key = name.lower()
                        if key in seen:
                            continue
                        seen.add(key)
                        cid = "flatpak-" + slugify(name)
                        items.append({
                            "id": cid,
                            "title": name,
                            "type": "app",
                            "source": "Flatpak",
                            "_kind": "app",
                            "_argv": ["flatpak", "run", appid],
                            "alreadyAdded": cid in added_ids or key in added_titles,
                        })
        except Exception:
            pass

    if shutil.which("snap"):
        try:
            res = subprocess.run(["snap", "list"], capture_output=True, text=True, timeout=5)
            if res.returncode == 0:
                lines = res.stdout.strip().splitlines()[1:]
                for line in lines:
                    parts = line.split()
                    if parts:
                        name = parts[0].strip()
                        if name in ("bare", "core", "core18", "core20", "core22", "core24", "snapd", "gtk-common-themes", "gnome-42-2204"):
                            continue
                        key = name.lower()
                        if key in seen:
                            continue
                        seen.add(key)
                        cid = "snap-" + slugify(name)
                        items.append({
                            "id": cid,
                            "title": name,
                            "type": "app",
                            "source": "Snap",
                            "_kind": "app",
                            "_argv": [name],
                            "alreadyAdded": cid in added_ids or key in added_titles,
                        })
        except Exception:
            pass
    return sorted(items, key=lambda x: x["title"].lower())


CURATED_REGISTRY_CATALOG = [
    {
        "id": "vacuumtube",
        "title": "Vacuum Tube",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Media · Leanback YouTube",
        "description": "Controller-friendly YouTube Leanback TV wrapper built for Linux couch setups.",
        "platforms": ["linux"],
        "flatpakId": "rocks.shy.VacuumTube",
        "binaryNames": ["vacuumtube", "VacuumTube"],
        "webUrl": "https://www.youtube.com/tv",
    },
    {
        "id": "snes9x",
        "title": "SNES9x",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Emulator · Super Nintendo",
        "description": "Fast, accurate Super Nintendo / Super Famicom emulator with full gamepad support.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.snes9x.Snes9x",
        "binaryNames": ["snes9x-gtk", "snes9x"],
    },
    {
        "id": "dolphin",
        "title": "Dolphin Emulator",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Emulator · GameCube & Wii",
        "description": "HD GameCube & Wii emulator with per-game controller profiles and widescreen hacks.",
        "platforms": ["linux", "win32"],
        "flatpakId": "org.DolphinEmu.dolphin-emu",
        "binaryNames": ["dolphin-emu"],
    },
    {
        "id": "pcsx2",
        "title": "PCSX2",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Emulator · PlayStation 2",
        "description": "PlayStation 2 emulator with Big Picture mode, per-game configs, and upscaling.",
        "platforms": ["linux", "win32"],
        "flatpakId": "net.pcsx2.PCSX2",
        "binaryNames": ["pcsx2-qt", "pcsx2"],
    },
    {
        "id": "retroarch",
        "title": "RetroArch",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Emulator · Multi-Console Libretro",
        "description": "All-in-one multi-system emulation frontend powered by Libretro cores.",
        "platforms": ["linux", "win32"],
        "flatpakId": "org.libretro.RetroArch",
        "binaryNames": ["retroarch"],
    },
    {
        "id": "rpcs3",
        "title": "RPCS3",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Emulator · PlayStation 3",
        "description": "Open-source PlayStation 3 emulator and debugger with controller support.",
        "platforms": ["linux", "win32"],
        "flatpakId": "net.rpcs3.RPCS3",
        "binaryNames": ["rpcs3"],
    },
    {
        "id": "es-de",
        "title": "ES-DE",
        "category": "emulator",
        "discoverGroup": "emulators",
        "tag": "Frontend · EmulationStation Desktop",
        "description": "Unified retro emulation frontend for browsing ROM collections across all consoles.",
        "platforms": ["linux", "win32"],
        "flatpakId": "org.es_de.frontend",
        "binaryNames": ["es-de", "ES-DE.AppImage"],
    },
    {
        "id": "discord",
        "title": "Discord",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Social · Voice & Chat",
        "description": "Voice channels, party chat, and screen sharing ready for couch co-op sessions.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.discordapp.Discord",
        "binaryNames": ["discord", "Discord"],
    },
    {
        "id": "plex",
        "title": "Plex HTPC",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Media · 10-Foot Home Theater",
        "description": "10-foot TV interface for your movies, shows, and music library with full D-pad nav.",
        "platforms": ["linux", "win32"],
        "flatpakId": "tv.plex.PlexHTPC",
        "binaryNames": ["PlexHTPC", "plex-htpc"],
    },
    {
        "id": "kodi",
        "title": "Kodi",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Media · Couch Media Center",
        "description": "Open-source 10-foot media hub for movies, live TV, plugins, and gamepads.",
        "platforms": ["linux", "win32"],
        "flatpakId": "tv.kodi.Kodi",
        "binaryNames": ["kodi"],
    },
    {
        "id": "moonlight",
        "title": "Moonlight",
        "category": "app",
        "discoverGroup": "utilities",
        "tag": "Streaming · Remote PC Play",
        "description": "Low-latency Sunshine/GameStream client for streaming games from your main rig.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.moonlight_stream.Moonlight",
        "binaryNames": ["moonlight"],
    },
    {
        "id": "heroic",
        "title": "Heroic Games Launcher",
        "category": "app",
        "discoverGroup": "utilities",
        "tag": "Store · GOG & Epic Games",
        "description": "Open-source GOG, Epic Games, and Amazon Games launcher for Linux.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.heroicgameslauncher.hgl",
        "binaryNames": ["heroic"],
    },
    {
        "id": "protonup",
        "title": "ProtonUp-Qt",
        "category": "app",
        "discoverGroup": "utilities",
        "tag": "Utility · Proton & Wine Manager",
        "description": "Install and manage GE-Proton and Wine compatibility tools effortlessly.",
        "platforms": ["linux"],
        "flatpakId": "net.davidotek.pupgui2",
        "binaryNames": ["pupgui2"],
    },
    {
        "id": "flatseal",
        "title": "Flatseal",
        "category": "app",
        "discoverGroup": "utilities",
        "tag": "Utility · Flatpak Permissions",
        "description": "Review and adjust controller, filesystem, and sandbox permissions for Flatpaks.",
        "platforms": ["linux"],
        "flatpakId": "com.github.tchx84.Flatseal",
        "binaryNames": ["flatseal"],
    },
    {
        "id": "firefox",
        "title": "Mozilla Firefox",
        "category": "app",
        "discoverGroup": "browsers",
        "tag": "Browser · Web & Streaming",
        "description": "Fast, open web browser great for cloud gaming and big-screen web apps.",
        "platforms": ["linux", "win32"],
        "flatpakId": "org.mozilla.firefox",
        "binaryNames": ["firefox"],
    },
    {
        "id": "brave",
        "title": "Brave Browser",
        "category": "app",
        "discoverGroup": "browsers",
        "tag": "Browser · Ad-Free Web",
        "description": "Privacy-focused Chromium browser with built-in ad & tracker blocking.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.brave.Browser",
        "binaryNames": ["brave-browser", "brave"],
    },
    {
        "id": "supertuxkart",
        "title": "SuperTuxKart",
        "category": "game",
        "discoverGroup": "games",
        "tag": "Game · Arcade Couch Racer",
        "description": "3D open-source kart racer with 4-player couch splitscreen and controller support.",
        "platforms": ["linux", "win32"],
        "flatpakId": "net.supertuxkart.SuperTuxKart",
        "binaryNames": ["supertuxkart"],
    },
    {
        "id": "wesnoth",
        "title": "Battle for Wesnoth",
        "category": "game",
        "discoverGroup": "games",
        "tag": "Game · Turn-Based Strategy",
        "description": "Classic turn-based tactical strategy game with dozens of campaigns.",
        "platforms": ["linux", "win32"],
        "flatpakId": "org.wesnoth.Wesnoth",
        "binaryNames": ["wesnoth"],
    },
    {
        "id": "twitch",
        "title": "Twitch",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Streaming · Live Video",
        "description": "Watch live streams, esports tournaments, and VODs in fullscreen couch mode.",
        "platforms": ["linux", "win32"],
        "binaryNames": ["streamlink-twitch-gui"],
        "webUrl": "https://www.twitch.tv",
    },
    {
        "id": "soundtv",
        "title": "SoundTV",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Media · Ad-Free TV Video",
        "description": "Lightweight big-screen video & music streaming client built for controller navigation.",
        "platforms": ["linux", "win32"],
        "binaryNames": ["soundtv"],
        "webUrl": "https://www.youtube.com/tv",
    },
    {
        "id": "netflix",
        "title": "Netflix",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Streaming · Movies & Series",
        "description": "Big-screen streaming client for Netflix movies, series, and profiles.",
        "platforms": ["linux", "win32"],
        "binaryNames": ["netflix"],
        "webUrl": "https://www.netflix.com",
    },
    {
        "id": "disney-plus",
        "title": "Disney+",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Streaming · Movies & Shows",
        "description": "Stream Disney, Pixar, Marvel, Star Wars, and National Geographic in fullscreen.",
        "platforms": ["linux", "win32"],
        "binaryNames": ["disneyplus"],
        "webUrl": "https://www.disneyplus.com",
    },
    {
        "id": "spotify",
        "title": "Spotify",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Streaming · Music & Podcasts",
        "description": "Official Spotify desktop streaming client for living room audio.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.spotify.Client",
        "binaryNames": ["spotify"],
    },
    {
        "id": "jellyfin",
        "title": "Jellyfin Media Player",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Streaming · Self-Hosted Media",
        "description": "10-foot Jellyfin HTPC client for movies, TV shows, and live TV with controller navigation.",
        "platforms": ["linux", "win32"],
        "flatpakId": "com.github.iwalton3.jellyfin-media-player",
        "binaryNames": ["jellyfinmediaplayer"],
    },
    {
        "id": "geforce-now",
        "title": "GeForce NOW",
        "category": "app",
        "discoverGroup": "apps",
        "tag": "Cloud Gaming · NVIDIA Stream",
        "description": "Stream your PC game library from the cloud with gamepad support.",
        "platforms": ["linux", "win32"],
        "binaryNames": ["geforcenow"],
        "webUrl": "https://play.geforcenow.com",
    },
]
_REGISTRY_JOBS = {}
_DYNAMIC_REGISTRY_MAP = {}


def _classify_flathub_entry(app_id, name, summary, cats):
    hay = ("%s %s %s %s" % (app_id, name, summary, " ".join(str(c) for c in (cats or [])))).lower()
    if any(k in hay for k in ("emulator", "retroarch", "pcsx2", "dolphin", "rpcs3", "ppsspp", "citra", "ryujinx", "snes9x", "duckstation", "es-de")):
        return "emulator", "emulators", "game"
    if any(k in hay for k in ("browser", "firefox", "chromium", "chrome", "brave", "vivaldi", "epiphany", "librewolf")):
        return "app", "browsers", "app"
    if "game" in [str(c).lower() for c in (cats or [])] or any(k in hay for k in ("supertux", "wesnoth", "minetest", "veloren", "xonotic", "0ad", "game")):
        if not any(k in hay for k in ("launcher", "utility", "tool", "proton", "mango", "flatseal", "bottles", "lutris", "heroic")):
            return "game", "games", "game"
    if any(k in hay for k in ("utility", "utilities", "system", "settings", "permission", "proton", "bottles", "lutris", "moonlight", "heroic", "obs")):
        return "app", "utilities", "app"
    return "app", "apps", "app"


_FLATHUB_CATALOG_CACHE = {"ts": 0.0, "items": []}
_FLATHUB_WARMUP_LOCK = threading.Lock()
_FLATHUB_WARMUP_EVENT = threading.Event()
_FLATHUB_WARMUP = {"loading": False, "loaded": 0, "total": 0, "done": False}


def _svg_data_uri(svg_markup):
    return "data:image/svg+xml;utf8," + urllib.parse.quote(svg_markup.strip())


_CURATED_WEB_ICONS = {
    "twitch": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#6441a5"/><path d="M16 14h34v24l-9 9h-8l-6 6v-6h-11V14zm5 5v22h8v5l5-5h7l4-4V19H21zm9 6h4v10h-4V25zm10 0h4v10h-4V25z" fill="#fff"/></svg>'),
    "soundtv": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#dc2626"/><rect x="11" y="16" width="42" height="28" rx="6" fill="#fff" fill-opacity="0.16" stroke="#fff" stroke-width="3"/><polygon points="27,23 27,37 40,30" fill="#fff"/><rect x="22" y="48" width="20" height="3.5" rx="1.75" fill="#fff"/></svg>'),
    "netflix": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#141414"/><path d="M20 13h8v38h-8V13zm16 0h8v38h-8V13z" fill="#b91c1c"/><path d="M20 13h8l16 38h-8L20 13z" fill="#ef4444"/></svg>'),
    "disney-plus": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b2a78"/><stop offset="100%" stop-color="#1d9bf0"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#dg)"/><path d="M14 36c6-12 24-16 36-6" fill="none" stroke="#93c5fd" stroke-width="3" stroke-linecap="round"/><text x="32" y="42" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="22" fill="#fff">D+</text></svg>'),
    "geforce-now": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1a2e05"/><path d="M13 33c5-10 17-15 28-11 7 2 11 8 10 14-1 8-10 12-19 10-7-1-11-6-10-12 1-4 5-7 10-6 4 1 6 4 5 7" fill="none" stroke="#84cc16" stroke-width="4.5" stroke-linecap="round"/><circle cx="32" cy="34" r="3.5" fill="#bef264"/></svg>'),
    "xbox-cloud-gaming": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#107c10"/><path d="M20 20c8 5 16 13 24 24M44 20c-8 5-16 13-24 24" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>'),
    "amazon-luna": _svg_data_uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4c1d95"/><path d="M38 16a16 16 0 1 0 10 29 13 13 0 1 1-10-29z" fill="#e9d5ff"/></svg>'),
}


def _flathub_icon_url(fid):
    s = str(fid or "").strip()
    if not s or "." not in s:
        return ""
    return "https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/%s.png" % urllib.parse.quote(s)


def _resolve_registry_icon(entry):
    if not isinstance(entry, dict):
        return ""
    cur = str(entry.get("icon") or "").strip()
    if cur:
        return cur
    fid = str(entry.get("flatpakId") or "").strip()
    if fid:
        return _flathub_icon_url(fid)
    return _CURATED_WEB_ICONS.get(str(entry.get("id") or "").strip(), "")


def _push_flathub_hit(h, out, seen_ids, hint_cat=""):
    if not isinstance(h, dict):
        return
    fid = str(h.get("app_id") or h.get("flatpakAppId") or h.get("id") or "").strip()
    title = str(h.get("name") or "").strip()
    if not fid or not title or fid in seen_ids:
        return
    seen_ids.add(fid)
    summary = str(h.get("summary") or "").strip()
    cats = h.get("categories") or ([hint_cat] if hint_cat else [])
    cat, dgrp, itype = _classify_flathub_entry(fid, title, summary, cats)
    eid = "flathub-" + re.sub(r"[^a-z0-9]+", "-", fid.lower()).strip("-")[:48]
    raw_icon = str(h.get("icon") or "").strip()
    entry = {
        "id": eid,
        "title": title,
        "category": cat,
        "discoverGroup": dgrp,
        "type": itype,
        "tag": "Flathub · " + dgrp.title(),
        "description": summary or "Linux Flatpak application from Flathub",
        "platforms": ["linux"],
        "flatpakId": fid,
        "binaryNames": [],
        "icon": raw_icon if raw_icon.startswith("http") else _flathub_icon_url(fid),
        "updatedAt": int(h.get("updated_at") or h.get("added_at") or 0) or 0,
        "downloads": int(h.get("installs_last_month") or h.get("downloads") or 0) or 0,
    }
    _DYNAMIC_REGISTRY_MAP[eid] = entry
    out.append(entry)


def _http_post_json(url, payload, timeout=5):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"User-Agent": "CouchLauncher/" + VERSION, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read(6 * 1024 * 1024).decode("utf-8", "replace"))


def _get_flathub_warmup_status():
    with _FLATHUB_WARMUP_LOCK:
        return dict(_FLATHUB_WARMUP)


def fetch_flathub_live_catalog(query="", timeout=5):
    q = str(query or "").strip()
    now = time.time()
    if not q and _FLATHUB_CATALOG_CACHE["items"] and (now - _FLATHUB_CATALOG_CACHE["ts"]) < 600:
        return list(_FLATHUB_CATALOG_CACHE["items"])

    if not q:
        already_loading = False
        with _FLATHUB_WARMUP_LOCK:
            if _FLATHUB_WARMUP["loading"]:
                already_loading = True
            else:
                _FLATHUB_WARMUP["loading"] = True
                _FLATHUB_WARMUP["done"] = False
                _FLATHUB_WARMUP["loaded"] = 0
                _FLATHUB_WARMUP["total"] = 1000
                _FLATHUB_WARMUP_EVENT.clear()
        if already_loading:
            _FLATHUB_WARMUP_EVENT.wait(timeout=max(2, timeout + 2))
            return list(_FLATHUB_CATALOG_CACHE["items"])

    out = []
    seen_ids = set()
    if q:
        try:
            data = _http_post_json("https://flathub.org/api/v2/search", {"query": q, "hits_per_page": 100}, timeout=timeout)
            for h in (data.get("hits") or []):
                _push_flathub_hit(h, out, seen_ids)
        except Exception as e:
            log("Flathub v2 search failed:", e)
        return out

    endpoints = [
        ("get", "https://flathub.org/api/v2/collection/popular?page=1&per_page=80", ""),
        ("get", "https://flathub.org/api/v2/collection/trending?page=1&per_page=60", ""),
        ("get", "https://flathub.org/api/v2/collection/recently-updated?page=1&per_page=60", ""),
        ("get", "https://flathub.org/api/v2/collection/category/Game?page=1&per_page=80", "Game"),
        ("get", "https://flathub.org/api/v2/collection/category/Utility?page=1&per_page=80", "Utility"),
        ("get", "https://flathub.org/api/v2/collection/category/AudioVideo?page=1&per_page=60", "AudioVideo"),
        ("get", "https://flathub.org/api/v2/collection/category/Network?page=1&per_page=60", "Network"),
        ("get", "https://flathub.org/api/v2/collection/category/Graphics?page=1&per_page=40", "Graphics"),
        ("get", "https://flathub.org/api/v2/collection/category/Development?page=1&per_page=40", "Development"),
        ("post", "https://flathub.org/api/v2/search", {"query": "", "hits_per_page": 250, "page": 1}),
        ("post", "https://flathub.org/api/v2/search", {"query": "", "hits_per_page": 250, "page": 2}),
        ("post", "https://flathub.org/api/v2/search", {"query": "", "hits_per_page": 250, "page": 3}),
        ("post", "https://flathub.org/api/v2/search", {"query": "", "hits_per_page": 250, "page": 4}),
    ]
    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = {}
            for kind, url, extra in endpoints:
                if kind == "post":
                    futs[pool.submit(_http_post_json, url, extra, timeout)] = ""
                else:
                    futs[pool.submit(_http_get_json, url, timeout)] = extra
            for fut in as_completed(futs):
                hint = futs[fut]
                try:
                    data = fut.result() or {}
                    hits = data.get("hits") if isinstance(data, dict) else (data if isinstance(data, list) else [])
                    for h in (hits or []):
                        _push_flathub_hit(h, out, seen_ids, hint)
                    with _FLATHUB_WARMUP_LOCK:
                        _FLATHUB_WARMUP["loaded"] = len(out)
                        if len(out) > _FLATHUB_WARMUP["total"]:
                            _FLATHUB_WARMUP["total"] = len(out)
                except Exception:
                    pass
        if out:
            _FLATHUB_CATALOG_CACHE["ts"] = time.time()
            _FLATHUB_CATALOG_CACHE["items"] = list(out)
    finally:
        with _FLATHUB_WARMUP_LOCK:
            _FLATHUB_WARMUP["loading"] = False
            _FLATHUB_WARMUP["done"] = True
            _FLATHUB_WARMUP["loaded"] = len(out)
            _FLATHUB_WARMUP["total"] = max(len(out), _FLATHUB_WARMUP["total"] if out else 0)
        _FLATHUB_WARMUP_EVENT.set()
    return out


def _start_flathub_warmup_async():
    def _worker():
        try:
            items = fetch_flathub_live_catalog("")
            log("Flathub catalog warmed:", len(items), "apps")
        except Exception as e:
            log("Flathub background warmup error:", e)
    threading.Thread(target=_worker, daemon=True).start()


_STOREFRONT_WARMUP_LOCK = threading.Lock()
_STOREFRONT_WARMUP = {"loading": False, "done": False, "loaded": 0, "total": 0, "label": "Steam games"}


def _get_storefront_warmup_status():
    with _STOREFRONT_WARMUP_LOCK:
        return dict(_STOREFRONT_WARMUP)


def _start_storefront_warmup_async(lib_ref=None):
    def _worker():
        try:
            st = get_storefronts_status(lib_ref.root if lib_ref else None)
            cat = st.get("catalog") if isinstance(st.get("catalog"), list) else []
            steam_items = [c for c in cat if isinstance(c, dict) and c.get("source") == "Steam" and int(c.get("appid") or 0) > 0]
            if not steam_items:
                with _STOREFRONT_WARMUP_LOCK:
                    _STOREFRONT_WARMUP["loading"] = False
                    _STOREFRONT_WARMUP["done"] = True
                    _STOREFRONT_WARMUP["loaded"] = 0
                    _STOREFRONT_WARMUP["total"] = 0
                return
            cfg = load_config()
            sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
            tcache = sf.get("steamTitleCache") if isinstance(sf.get("steamTitleCache"), dict) else {}
            meta_cache = cfg.get("meta_cache") if isinstance(cfg.get("meta_cache"), dict) else {}
            total_all = len(steam_items)
            need_ids = []
            already = 0
            for c in steam_items:
                aid = int(c.get("appid") or 0)
                cid = str(c.get("id") or ("steam-" + str(aid)))
                tc = tcache.get(str(aid)) if isinstance(tcache.get(str(aid)), dict) else {}
                mc = meta_cache.get(cid) if isinstance(meta_cache.get(cid), dict) else {}
                if (tc.get("description") or mc.get("description") or tc.get("type") == "skip"):
                    already += 1
                else:
                    need_ids.append(aid)
            with _STOREFRONT_WARMUP_LOCK:
                _STOREFRONT_WARMUP["loading"] = bool(need_ids)
                _STOREFRONT_WARMUP["done"] = not bool(need_ids)
                _STOREFRONT_WARMUP["loaded"] = already
                _STOREFRONT_WARMUP["total"] = total_all
            if need_ids:
                def _on_prog(done_i, _batch_n):
                    with _STOREFRONT_WARMUP_LOCK:
                        _STOREFRONT_WARMUP["loaded"] = min(total_all, already + done_i)
                _hydrate_steam_titles_from_store(need_ids, limit=len(need_ids), progress_cb=_on_prog)
            with _STOREFRONT_WARMUP_LOCK:
                _STOREFRONT_WARMUP["loading"] = False
                _STOREFRONT_WARMUP["done"] = True
                _STOREFRONT_WARMUP["loaded"] = total_all
                _STOREFRONT_WARMUP["total"] = total_all
            log("Steam storefront metadata warmed:", total_all, "games")
        except Exception as e:
            with _STOREFRONT_WARMUP_LOCK:
                _STOREFRONT_WARMUP["loading"] = False
                _STOREFRONT_WARMUP["done"] = True
            log("Storefront background warmup error:", e)
    threading.Thread(target=_worker, daemon=True).start()


_INPUT_REPAIR_LOCK = threading.Lock()
_INPUT_REPAIR_STATUS = {
    "checking": False,
    "loading": False,
    "done": False,
    "ok": True,
    "repaired": False,
    "needsAttention": False,
    "stage": "idle",
    "message": "",
}


def _get_input_repair_status():
    with _INPUT_REPAIR_LOCK:
        return dict(_INPUT_REPAIR_STATUS)


def _set_input_repair_status(**kwargs):
    with _INPUT_REPAIR_LOCK:
        _INPUT_REPAIR_STATUS.update(kwargs)


_POLKIT_AGENT_NAMES = (
    "polkit-kde-authentication-agent-1",
    "polkit-gnome-authentication-agent-1",
    "lxqt-policykit-agent",
    "polkit-mate-authentication-agent-1",
    "xfce-polkit",
    "hyprpolkitagent",
    "pantheon-agent-polkit",
    "ukui-polkit",
    "cinnamon-polkit-agent",
)


def _has_polkit_agent_running():
    """Return True if a graphical Polkit authentication agent is running for the current user."""
    if not sys.platform.startswith("linux"):
        return False
    uid = os.getuid()
    try:
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            pdir = f"/proc/{entry}"
            try:
                if os.stat(pdir).st_uid != uid:
                    continue
                comm = open(os.path.join(pdir, "comm"), "r", encoding="utf-8", errors="ignore").read().strip()
                if comm in _POLKIT_AGENT_NAMES or ("polkit" in comm.lower() and "polkitd" not in comm.lower()):
                    return True
                cmdline = open(os.path.join(pdir, "cmdline"), "r", encoding="utf-8", errors="ignore").read().replace("\x00", " ").lower()
                if any(name in cmdline for name in _POLKIT_AGENT_NAMES) or "authentication-agent" in cmdline:
                    return True
            except OSError:
                continue
    except OSError:
        pass
    return False


def _wait_for_polkit_agent_ready(timeout_s=10.0):
    """Wait for the desktop Polkit authentication agent to start before invoking pkexec at boot."""
    deadline = time.monotonic() + max(0.0, float(timeout_s))
    while True:
        if _has_polkit_agent_running():
            # Give the agent a brief moment to finish registering org.freedesktop.PolicyKit1 on D-Bus
            time.sleep(0.5)
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.25)


def _evaluate_input_self_check_health(rep, expected_version=VERSION):
    """Pure evaluation of buildslate-input self-check health for startup & post-repair verification."""
    rep = rep if isinstance(rep, dict) else {}
    cmap = {str(c.get("id") or ""): c for c in (rep.get("checks") or []) if isinstance(c, dict)}
    svc_chk = cmap.get("service") or {}
    uinput_chk = cmap.get("uinput_permissions") or {}
    ctrl_chk = cmap.get("controllers") or {}
    svc_ok = (svc_chk.get("status") == "ok") and bool(rep.get("daemonRunning"))
    uinput_ok = (uinput_chk.get("status") == "ok")
    controllers_ok = (ctrl_chk.get("status") != "error")
    expected_str = str(expected_version or "").strip()
    daemon_ver = str(rep.get("daemonVersion") or "").strip()
    installed_ver = str(rep.get("installedVersion") or "").strip()
    version_ok = (not daemon_ver) or (not expected_str) or (daemon_ver == expected_str)
    installed_version_ok = (not installed_ver) or (not expected_str) or (installed_ver == expected_str)
    uinput_writable = bool(uinput_chk.get("uinputWritable")) or (
        uinput_ok or (os.path.exists("/dev/uinput") and os.access("/dev/uinput", os.W_OK))
    )
    healthy = bool(svc_ok and uinput_ok and controllers_ok and version_ok and installed_version_ok)
    can_silent_restart = bool(
        uinput_ok
        and controllers_ok
        and uinput_writable
        and installed_version_ok
        and (not svc_ok or not version_ok)
    )
    return {
        "healthy": healthy,
        "svc_ok": svc_ok,
        "uinput_ok": uinput_ok,
        "controllers_ok": controllers_ok,
        "version_ok": version_ok,
        "installed_version_ok": installed_version_ok,
        "daemon_version": daemon_ver,
        "installed_version": installed_ver,
        "uinput_writable": uinput_writable,
        "can_silent_restart": can_silent_restart,
    }


def _start_input_service_repair_async():
    """Verify controller input service & permissions at startup, waiting for boot services/Polkit before repairing."""
    with _INPUT_REPAIR_LOCK:
        if _INPUT_REPAIR_STATUS.get("loading"):
            return
        _INPUT_REPAIR_STATUS.update({
            "checking": True,
            "loading": True,
            "done": False,
            "ok": True,
            "repaired": False,
            "needsAttention": False,
            "stage": "checking",
            "message": "Checking Controller Input…",
        })

    def _worker():
        try:
            if not sys.platform.startswith("linux"):
                _set_input_repair_status(
                    checking=False, loading=False, done=True, ok=True,
                    repaired=False, needsAttention=False, stage="ready",
                    message="Controller Input Ready",
                )
                return

            unit_file = os.path.join(HOME, ".config", "systemd", "user", "buildslate-input.service")
            rep = _run_input_self_check()
            health = _evaluate_input_self_check_health(rep, expected_version=VERSION)

            # Give buildslate-input.service (just launched by buildslate-de-inner) a brief grace window to finish starting.
            if (not health["svc_ok"]) and os.path.isfile(unit_file) and not DRY_LAUNCH:
                grace_deadline = time.monotonic() + 2.5
                while time.monotonic() < grace_deadline and not health["svc_ok"]:
                    time.sleep(0.3)
                    rep = _run_input_self_check()
                    health = _evaluate_input_self_check_health(rep, expected_version=VERSION)

            if health["healthy"]:
                for _ in range(15):
                    if _INPUT_SERVICE_BRIDGE.connected:
                        break
                    time.sleep(0.1)
                _set_input_repair_status(
                    checking=False, loading=False, done=True, ok=True,
                    repaired=False, needsAttention=False, stage="ready",
                    message="Controller Input Ready",
                )
                log("[input-service] Startup self-check: healthy (service running, permissions ready).")
                return

            # Try non-privileged systemd --user start/restart when udev permissions are already present.
            if health["can_silent_restart"] and os.path.isfile(unit_file) and shutil.which("systemctl"):
                _set_input_repair_status(
                    stage="starting",
                    message="Updating Controller Input…" if not health["version_ok"] else "Starting Controller Input…",
                )
                if not DRY_LAUNCH:
                    try:
                        subprocess.run(["systemctl", "--user", "daemon-reload"], capture_output=True, text=True, timeout=10)
                        subprocess.run(["systemctl", "--user", "enable", "--now", "buildslate-input.service"], capture_output=True, text=True, timeout=12)
                    except Exception:
                        pass
                    _input_service_action("restart")
                    for _ in range(20):
                        if _INPUT_SERVICE_BRIDGE.connected:
                            break
                        time.sleep(0.1)
                    rep2 = _run_input_self_check()
                    health2 = _evaluate_input_self_check_health(rep2, expected_version=VERSION)
                    if health2["healthy"]:
                        if _INPUT_SERVICE_BRIDGE.connected:
                            _INPUT_SERVICE_BRIDGE.sync_game_state(None)
                        _set_input_repair_status(
                            checking=False, loading=False, done=True, ok=True,
                            repaired=True, needsAttention=False, stage="ready",
                            message="Controller Input Ready",
                        )
                        log("[input-service] Startup self-check: restarted buildslate-input service silently.")
                        return

            if DRY_LAUNCH:
                ok_dry = bool(health["healthy"])
                _set_input_repair_status(
                    checking=False, loading=False, done=True, ok=ok_dry,
                    repaired=False, needsAttention=not ok_dry,
                    stage="ready" if ok_dry else "error",
                    message="Controller Input Ready" if ok_dry else "Controller Input Needs Attention",
                )
                return

            # Full repair via graphical installer helper: wait for the desktop Polkit agent so pkexec never races boot!
            _set_input_repair_status(stage="repairing", message="Repairing Controller Input…")
            log("[input-service] Startup self-check detected missing or outdated service/permissions — waiting for Polkit agent before repair.")
            _wait_for_polkit_agent_ready(timeout_s=10.0)
            ok_inst, payload_inst = _install_or_uninstall_input_service(uninstall=False)
            if (not ok_inst) and isinstance(payload_inst, dict) and payload_inst.get("noAuthAgent"):
                log("[input-service] Polkit agent not ready on first attempt — retrying startup repair shortly.")
                time.sleep(3.0)
                _wait_for_polkit_agent_ready(timeout_s=5.0)
                ok_inst, payload_inst = _install_or_uninstall_input_service(uninstall=False)

            rep_after = (
                payload_inst.get("selfCheck")
                if isinstance(payload_inst, dict) and isinstance(payload_inst.get("selfCheck"), dict)
                else _run_input_self_check()
            )
            health_after = _evaluate_input_self_check_health(rep_after, expected_version=VERSION)
            if ok_inst and health_after["healthy"]:
                for _ in range(20):
                    if _INPUT_SERVICE_BRIDGE.connected:
                        break
                    time.sleep(0.1)
                if _INPUT_SERVICE_BRIDGE.connected:
                    _INPUT_SERVICE_BRIDGE.sync_game_state(None)
                _set_input_repair_status(
                    checking=False, loading=False, done=True, ok=True,
                    repaired=True, needsAttention=False, stage="ready",
                    message="Controller Input Repaired",
                )
                log("[input-service] Startup controller input repair succeeded.")
            else:
                err_txt = ""
                if isinstance(payload_inst, dict):
                    err_txt = str(payload_inst.get("error") or "")
                if not err_txt:
                    err_txt = str(rep_after.get("headline") or "Open Settings -> Controls -> Self-Check to complete repair.")
                _set_input_repair_status(
                    checking=False, loading=False, done=True, ok=False,
                    repaired=False, needsAttention=True, stage="error",
                    message="Controller Input Needs Attention",
                )
                log("[input-service] Startup controller input repair incomplete:", err_txt)
                _de_push_notification("Input Service", "Controller Input Needs Attention", err_txt)
        except Exception as exc:
            _set_input_repair_status(
                checking=False, loading=False, done=True, ok=False,
                repaired=False, needsAttention=True, stage="error",
                message="Controller Input Needs Attention",
            )
            log("[input-service] Startup self-check exception:", exc)

    threading.Thread(target=_worker, daemon=True, name="startup-input-repair").start()


# ---------------------------------------------------------------- storefront install queue & progress watcher
_SF_INSTALL_LOCK = threading.Lock()
_SF_INSTALL_STATE = {
    "active": None,
    "queue": [],
    "lastInstalledId": "",
    "lastInstalledTitle": "",
    "completedIds": [],
}
_SF_MONITOR_RUNNING = False
_SF_INSTALL_PROCS = {}


def _dir_size_bytes(path, max_files=2500):
    total = 0
    if not path or not os.path.isdir(path):
        return 0
    seen = 0
    try:
        for cur, _, files in os.walk(path):
            for fn in files:
                seen += 1
                if seen > max_files:
                    return total
                try:
                    total += os.path.getsize(os.path.join(cur, fn))
                except OSError:
                    pass
    except OSError:
        pass
    return total


def _read_steam_content_log_pct(appid, root=None):
    aid_s = str(int(appid or 0))
    if not aid_s or aid_s == "0":
        return 0
    roots = []
    if root and os.path.isdir(root):
        roots.append(root)
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)
    for r in roots:
        log_path = os.path.join(r, "logs", "content_log.txt")
        if not os.path.isfile(log_path):
            continue
        try:
            with open(log_path, "rb") as f:
                f.seek(0, os.SEEK_END)
                sz = f.tell()
                f.seek(max(0, sz - 24576), os.SEEK_SET)
                tail = f.read().decode("utf-8", "replace")
            matches = re.findall(r"AppID\s+" + re.escape(aid_s) + r"[^\n]*?(\d{1,3}(?:\.\d+)?)\s*%", tail, re.I)
            if matches:
                val = int(round(float(matches[-1])))
                if 1 <= val <= 99:
                    return val
        except OSError:
            continue
    return 0


def _normalize_download_bytes(bytes_dl, bytes_tot, raw_pct=0, done=False, staged_tot=0):
    """Guarantee downloaded bytes never exceed total bytes (fixes 367 MB / 100 MB display bugs)."""
    dl = max(0, int(bytes_dl or 0))
    tot = max(0, int(bytes_tot or 0))
    st_tot = max(0, int(staged_tot or 0))
    if done:
        final_tot = max(tot, dl, st_tot)
        return final_tot, final_tot, 100
    if tot > 0 and dl > tot:
        if st_tot >= dl:
            tot = st_tot
        else:
            dl = tot
    pct = max(0, min(99, int(round(float(raw_pct or 0)))))
    if tot > 0:
        pct = max(1 if dl > 0 else 0, min(99, int(round((dl / float(tot)) * 100.0))))
    return dl, tot, pct


def _read_steam_acf_progress(appid, root=None, target_lib=None):
    """Inspect Steam appmanifest_<appid>.acf, downloading dirs, and content_log.txt for accurate download status."""
    aid_s = str(int(appid))
    libs = []
    if target_lib and os.path.isdir(target_lib):
        libs.append(os.path.realpath(target_lib))
    for lp in steam_library_paths(root):
        if lp not in libs:
            libs.append(lp)

    for lp in libs:
        mf = os.path.join(lp, "steamapps", "appmanifest_%s.acf" % aid_s)
        if not os.path.isfile(mf):
            continue
        try:
            parsed = parse_text_vdf(read_text(mf))
            st = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
            if not isinstance(st, dict):
                continue
            flags = int(st.get("StateFlags", "0") or 0)
            b_dl = int(st.get("BytesDownloaded") or 0)
            b_tot = int(st.get("BytesToDownload") or 0)
            b_st = int(st.get("BytesStaged") or 0)
            b_st_tot = int(st.get("BytesToStage") or 0)
            installdir = str(st.get("installdir") or "").strip()
            active_bits = 1024 | 256 | 512
            done_by_flags = (flags == 4) or (bool(flags & 4) and not bool(flags & active_bits))
            done_by_bytes = (b_tot > 0 and b_dl >= b_tot and (b_st_tot <= 0 or b_st >= b_st_tot) and not bool(flags & active_bits))
            if done_by_flags or (done_by_bytes and (_steam_install_dir_present(lp, installdir) or not installdir)):
                dl_n, tot_n, pct_n = _normalize_download_bytes(b_dl, b_tot, 100, True, b_st_tot)
                return {"found": True, "done": True, "progress": pct_n, "bytesDownloaded": dl_n, "bytesToDownload": tot_n, "status": "Installed"}
            is_staging = bool(flags & (256 | 512)) and not bool(flags & 1024)
            disk_dl = 0
            if is_staging and b_st_tot > 0:
                use_dl, use_tot = b_st, b_st_tot
            else:
                use_dl, use_tot = b_dl, b_tot
                if use_dl <= 0:
                    # Only inspect downloading/<appid> (never sum downloading + temp, which double-counts uncompressed files)
                    disk_dl = _dir_size_bytes(os.path.join(lp, "steamapps", "downloading", aid_s))
                    use_dl = disk_dl
            raw_pct = 0
            if use_tot <= 0:
                raw_pct = _read_steam_content_log_pct(appid, root)
            dl_n, tot_n, pct_n = _normalize_download_bytes(use_dl, use_tot, raw_pct, False, b_st_tot)
            status_lbl = "Downloading" if ((flags & 1024) or disk_dl > 0) else ("Staging" if is_staging else "Preparing")
            return {"found": True, "done": False, "progress": pct_n, "bytesDownloaded": dl_n, "bytesToDownload": tot_n, "status": status_lbl}
        except Exception:
            pass
    return {"found": False, "done": False, "progress": 0, "bytesDownloaded": 0, "bytesToDownload": 0, "status": "Waiting for Steam…"}


def _flatpak_install_scoped(fid, timeout=360):
    """Install a Flatpak from Flathub with an explicit --user or --system scope so multi-remote systems never fail."""
    fid = str(fid or "").strip()
    if not fid or not shutil.which("flatpak"):
        return False, "Flatpak is not available on this system"
    has_user = False
    has_sys = False
    try:
        ru = subprocess.run(["flatpak", "remotes", "--user", "--columns=name"], capture_output=True, text=True, timeout=5)
        has_user = any(ln.strip() == "flathub" for ln in (ru.stdout or "").splitlines())
    except Exception:
        pass
    try:
        rs = subprocess.run(["flatpak", "remotes", "--system", "--columns=name"], capture_output=True, text=True, timeout=5)
        has_sys = any(ln.strip() == "flathub" for ln in (rs.stdout or "").splitlines())
    except Exception:
        pass
    if not has_user and not has_sys:
        subprocess.run(["flatpak", "remote-add", "--user", "--if-not-exists", "flathub", "https://dl.flathub.org/repo/flathub.flatpakrepo"], capture_output=True, text=True, timeout=25)
        has_user = True
    scopes = []
    if has_user:
        scopes.append("--user")
    if has_sys:
        scopes.append("--system")
    if not scopes:
        scopes = ["--user"]
    last_err = ""
    for sc in scopes:
        try:
            r = subprocess.run(["flatpak", "install", sc, "-y", "--noninteractive", "flathub", fid], capture_output=True, text=True, timeout=timeout)
            if r.returncode == 0:
                return True, ""
            last_err = (r.stderr or r.stdout or "Flatpak install error").strip()[:180]
        except Exception as ex:
            last_err = str(ex)
    return False, last_err or "Flatpak install error"


def _find_steamcmd_bin():
    for cand in (
        os.path.join(HOME, ".local/share/buildslate-de/steamcmd/steamcmd.sh"),
        shutil.which("steamcmd"),
        shutil.which("steamcmd.sh"),
        "/usr/games/steamcmd",
        "/usr/bin/steamcmd",
        os.path.join(HOME, ".local/share/steamcmd/steamcmd.sh"),
        os.path.join(HOME, "steamcmd/steamcmd.sh"),
        "/opt/steamcmd/steamcmd.sh",
    ):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _find_steamcmd_login_user(root=None):
    try:
        cfg = read_user_config()
        saved_u = str(cfg.get("steamcmd_user") or "").strip()
        if saved_u:
            return saved_u
    except Exception:
        pass
    roots = []
    if root and os.path.isdir(root):
        roots.append(os.path.realpath(root))
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)
    fallback_acct = ""
    for r in roots:
        vdf = os.path.join(r, "config", "loginusers.vdf")
        if not os.path.isfile(vdf):
            continue
        try:
            parsed = parse_text_vdf(read_text(vdf))
            users = _walk_vdf_ci(parsed, "users") or parsed.get("users", {})
            if not isinstance(users, dict):
                continue
            for _, uinfo in users.items():
                if not isinstance(uinfo, dict):
                    continue
                acct = str(uinfo.get("AccountName") or uinfo.get("accountname") or "").strip()
                if not acct:
                    continue
                if not fallback_acct:
                    fallback_acct = acct
                most_rec = str(uinfo.get("MostRecent") or uinfo.get("mostrecent") or "").strip()
                if most_rec == "1":
                    return acct
        except Exception:
            continue
    return fallback_acct


def _has_verified_steamcmd_auth():
    """Return True only when SteamCMD has an actual saved/cached SteamCMD credential (not merely Steam Desktop loginusers.vdf)."""
    cfg = read_user_config()
    saved_u = str(cfg.get("steamcmd_user") or "").strip()
    if saved_u:
        return True
    for cfg_path in (
        os.path.join(HOME, "Steam/config/config.vdf"),
        os.path.join(HOME, ".local/share/Steam/config/config.vdf"),
        os.path.join(HOME, ".local/share/buildslate-de/steamcmd/config/config.vdf"),
    ):
        if os.path.isfile(cfg_path):
            try:
                txt = read_text(cfg_path)
                if '"ConnectCache"' in txt:
                    parsed = parse_text_vdf(txt)
                    cc = _walk_vdf_ci(parsed, "ConnectCache")
                    if isinstance(cc, dict) and any(str(v).strip() for v in cc.values()):
                        return True
            except Exception:
                pass
    return False


def _get_steamcmd_status(root=None):
    sc_bin = _find_steamcmd_bin()
    cfg = read_user_config()
    saved_u = str(cfg.get("steamcmd_user") or "").strip()
    user = saved_u or _find_steamcmd_login_user(root) or ""
    logged_in = bool(sc_bin and _has_verified_steamcmd_auth())
    return {
        "installed": bool(sc_bin),
        "path": sc_bin or "",
        "loggedIn": logged_in,
        "username": user,
        "installing": bool(_STEAMCMD_INSTALL_STATE.get("installing")),
        "status": str(_STEAMCMD_INSTALL_STATE.get("status") or ""),
        "error": str(_STEAMCMD_INSTALL_STATE.get("error") or ""),
    }


def _install_steamcmd_binary():
    import tarfile
    dest = os.path.join(HOME, ".local/share/buildslate-de/steamcmd")
    os.makedirs(dest, exist_ok=True)
    _STEAMCMD_INSTALL_STATE["installing"] = True
    _STEAMCMD_INSTALL_STATE["error"] = ""
    _STEAMCMD_INSTALL_STATE["status"] = "Downloading SteamCMD from Valve…"
    try:
        if DRY_LAUNCH:
            _STEAMCMD_INSTALL_STATE["installing"] = False
            _STEAMCMD_INSTALL_STATE["status"] = "SteamCMD ready"
            return True, "SteamCMD installed"
        tgz = os.path.join(dest, "steamcmd_linux.tar.gz")
        req = urllib.request.Request(
            "https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz",
            headers={"User-Agent": "CouchLauncher/%s" % VERSION},
        )
        with urllib.request.urlopen(req, timeout=45) as resp, open(tgz, "wb") as out_f:
            shutil.copyfileobj(resp, out_f)
        _STEAMCMD_INSTALL_STATE["status"] = "Extracting SteamCMD…"
        with tarfile.open(tgz, "r:gz") as tf:
            for member in tf.getmembers():
                mpath = os.path.realpath(os.path.join(dest, member.name))
                if mpath.startswith(os.path.realpath(dest) + os.sep):
                    tf.extract(member, dest)
        try:
            os.remove(tgz)
        except OSError:
            pass
        sc_sh = os.path.join(dest, "steamcmd.sh")
        if os.path.isfile(sc_sh):
            os.chmod(sc_sh, 0o755)
            _STEAMCMD_INSTALL_STATE["status"] = "Initializing SteamCMD…"
            subprocess.run([sc_sh, "+quit"], capture_output=True, text=True, timeout=90)
        _STEAMCMD_INSTALL_STATE["installing"] = False
        _STEAMCMD_INSTALL_STATE["status"] = "SteamCMD ready"
        return True, "SteamCMD installed"
    except Exception as e:
        _STEAMCMD_INSTALL_STATE["installing"] = False
        _STEAMCMD_INSTALL_STATE["error"] = str(e)
        _STEAMCMD_INSTALL_STATE["status"] = "Install failed"
        return False, str(e)


def _login_steamcmd_account(username, password, guard_code=""):
    user = str(username or "").strip()
    pwd = str(password or "")
    guard = str(guard_code or "").strip()
    if not user:
        return False, False, False, "Enter your Steam account username."
    sc_bin = _find_steamcmd_bin()
    if not sc_bin:
        return False, False, False, "SteamCMD is not installed yet. Click Auto-Install SteamCMD first."
    if DRY_LAUNCH:
        update_user_config(lambda d: d.__setitem__("steamcmd_user", user))
        return True, True, False, "Signed in as " + user
    cmd = [sc_bin, "+login", user]
    if pwd:
        cmd.append(pwd)
    if guard:
        cmd.append(guard)
    cmd.append("+quit")
    try:
        r = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        out = ((r.stdout or "") + "\n" + (r.stderr or "")).strip()
        low = out.lower()
        if "two-factor" in low or "steam guard" in low or "confirmation" in low or "auth code" in low:
            return False, False, True, "Steam Guard verification required — enter your Steam Guard code or approve in the Steam mobile app, then click Sign In again."
        if "invalid password" in low or "logon denied" in low or "failed" in low:
            if "logged in ok" not in low:
                return False, False, False, "Steam sign-in failed — double-check username, password, and Steam Guard code."
        if r.returncode == 0 or "logged in ok" in low or "waiting for user info...ok" in low:
            # Never store password; SteamCMD caches its own auth token cleanly
            update_user_config(lambda d: d.__setitem__("steamcmd_user", user))
            return True, True, False, "Signed into SteamCMD as %s — silent drive installs are now enabled!" % user
        return False, False, False, (out[-180:] if out else "Could not verify SteamCMD login.")
    except subprocess.TimeoutExpired:
        return False, False, True, "Waiting for Steam Guard approval — approve in your Steam mobile app or enter the code and try again."
    except Exception as e:
        return False, False, False, str(e)


def _suppress_steam_windows_briefly(duration_s=12.0):
    """Keep Steam auxiliary windows minimized while a background silent install initializes."""
    if DRY_LAUNCH:
        return
    deadline = time.monotonic() + float(duration_s)
    while time.monotonic() < deadline:
        if _has_active_launch_session():
            return
        _minimize_steam_windows()
        time.sleep(0.45)


def _start_steam_silent_background():
    """Start or silently cycle Steam without opening Steam's install/store GUI popups."""
    if DRY_LAUNCH:
        return True
    base = steam_argv()
    if not base:
        return False
    try:
        global _STEAM_MANGOHUD_ENV_ACTIVE
        senv = _clean_steam_env()
        launch_argv = _mangohud_flatpak_steam_argv(base) + ["-silent", "-nofriendsui", "-no-browser"]
        if not steam_running():
            subprocess.Popen(launch_argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=senv)
            _STEAM_MANGOHUD_ENV_ACTIVE = bool(senv.get("MANGOHUD") == "1")
            threading.Thread(target=_suppress_steam_windows_briefly, args=(10.0,), daemon=True).start()
            return True
        if not _has_active_launch_session():
            subprocess.Popen(base + ["-silent", "-shutdown"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=senv)
            for _ in range(16):
                if not steam_running():
                    break
                time.sleep(0.3)
            subprocess.Popen(launch_argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=senv)
            _STEAM_MANGOHUD_ENV_ACTIVE = bool(senv.get("MANGOHUD") == "1")
            threading.Thread(target=_suppress_steam_windows_briefly, args=(12.0,), daemon=True).start()
        return True
    except Exception as e:
        log("Silent Steam background cycle failed:", e)
        return False


def _activate_steam_silent_fallback(job_id, appid, lib_path, title, lib_ref=None, reason=""):
    if lib_path:
        _ensure_steam_library_in_vdf(lib_path, lib_ref.root if lib_ref else None)
        _stage_steam_appmanifest(lib_path, appid, title, root=(lib_ref.root if lib_ref else None))
    elif appid:
        roots = steam_library_paths(lib_ref.root if lib_ref else None)
        if roots:
            _stage_steam_appmanifest(roots[0], appid, title, root=(lib_ref.root if lib_ref else None))
    with _SF_INSTALL_LOCK:
        cur = _SF_INSTALL_STATE.get("active")
        if cur and cur.get("id") == job_id:
            cur["method"] = "steam_silent_fallback"
            cur["silentTargeted"] = True
            cur["reloadAttempted"] = True
            cur["steamcmdRunning"] = False
            cur["progress"] = 0
            cur["status"] = reason or "Downloading silently via Steam…"
            cur["startedAt"] = time.time()
    threading.Thread(target=_start_steam_silent_background, daemon=True).start()


def _reconcile_steamcmd_manifest(target_game_dir, lib_path, appid, title, installdir_slug):
    aid = int(appid or 0)
    if aid <= 0 or not lib_path:
        return
    src_acf = os.path.join(target_game_dir, "steamapps", "appmanifest_%d.acf" % aid)
    dst_steamapps = os.path.join(lib_path, "steamapps")
    os.makedirs(dst_steamapps, exist_ok=True)
    dst_acf = os.path.join(dst_steamapps, "appmanifest_%d.acf" % aid)
    if os.path.isfile(src_acf):
        try:
            raw = read_text(src_acf)
            parsed = parse_text_vdf(raw)
            st = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
            size_disk = int((st or {}).get("SizeOnDisk") or 0)
            build_id = str((st or {}).get("buildid") or "0")
            last_upd = str((st or {}).get("LastUpdated") or int(time.time()))
            last_own = str((st or {}).get("LastOwner") or "0")
            name_val = str((st or {}).get("name") or title or ("App %d" % aid))
            if size_disk <= 0:
                size_disk = _dir_size_bytes(target_game_dir, max_files=10000)
            content = (
                '"AppState"\n{\n'
                '\t"appid"\t\t"%d"\n'
                '\t"Universe"\t\t"1"\n'
                '\t"name"\t\t"%s"\n'
                '\t"StateFlags"\t\t"4"\n'
                '\t"installdir"\t\t"%s"\n'
                '\t"LastUpdated"\t\t"%s"\n'
                '\t"SizeOnDisk"\t\t"%d"\n'
                '\t"buildid"\t\t"%s"\n'
                '\t"LastOwner"\t\t"%s"\n'
                '\t"UpdateResult"\t\t"0"\n'
                '}\n'
            ) % (aid, _vdf_escape(name_val), _vdf_escape(installdir_slug), _vdf_escape(last_upd), size_disk, _vdf_escape(build_id), _vdf_escape(last_own))
            with open(dst_acf + ".tmp", "w", encoding="utf-8") as f:
                f.write(content)
            os.replace(dst_acf + ".tmp", dst_acf)
            return
        except Exception as e:
            log("steamcmd manifest reconcile failed:", e)
    _stage_steam_appmanifest(lib_path, aid, title, installdir=installdir_slug)


def _run_steamcmd_worker(job, lib_ref=None):
    job_id = str(job.get("id") or "")
    appid = int(job.get("appid") or 0)
    title = str(job.get("title") or ("App %d" % appid)).strip()
    lib_path = str(job.get("libraryPath") or "").strip()
    if not lib_path:
        roots = steam_library_paths(lib_ref.root if lib_ref else None)
        lib_path = roots[0] if roots else os.path.join(HOME, ".local/share/Steam")
    steamcmd_bin = _find_steamcmd_bin()
    login_user = _find_steamcmd_login_user(lib_ref.root if lib_ref else None)
    if not steamcmd_bin or not login_user:
        _activate_steam_silent_fallback(job_id, appid, lib_path, title, lib_ref, reason="Syncing silent install with Steam…")
        return

    _ensure_steam_library_in_vdf(lib_path, lib_ref.root if lib_ref else None)
    installdir_slug = re.sub(r'[<>:"/\\|?*]+', "", title).strip() or ("steam_%d" % appid)
    target_game_dir = os.path.join(lib_path, "steamapps", "common", installdir_slug)
    try:
        os.makedirs(target_game_dir, exist_ok=True)
    except OSError as e:
        _activate_steam_silent_fallback(job_id, appid, lib_path, title, lib_ref, reason="Switching to silent Steam install…")
        return

    cmd = [
        steamcmd_bin,
        "+@ShutdownOnFailedCommand", "1",
        "+@NoPromptForPassword", "1",
        "+force_install_dir", target_game_dir,
        "+login", login_user,
        "+app_update", str(appid), "validate",
        "+quit",
    ]
    proc = None
    saw_auth_error = False
    completed_ok = False
    try:
        proc = subprocess.Popen(
            cmd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            start_new_session=True,
        )
        with _SF_INSTALL_LOCK:
            _SF_INSTALL_PROCS[job_id] = proc
            if _SF_INSTALL_STATE.get("active") and _SF_INSTALL_STATE["active"].get("id") == job_id:
                _SF_INSTALL_STATE["active"]["steamcmdRunning"] = True
                _SF_INSTALL_STATE["active"]["status"] = "Authenticating headless SteamCMD…"

        prog_re = re.compile(r"progress:\s*([0-9]+(?:\.[0-9]+)?)\s*\((\d+)\s*/\s*(\d+)\)", re.I)
        for raw_ln in proc.stdout:
            ln = raw_ln.strip()
            if not ln:
                continue
            low = ln.lower()
            if any(err_k in low for err_k in ("failed", "invalid password", "cached credentials", "two-factor", "rate limit", "logon denied", "need password", "error!")):
                if "already up to date" not in low:
                    saw_auth_error = True
            with _SF_INSTALL_LOCK:
                cur = _SF_INSTALL_STATE.get("active")
                if not cur or cur.get("id") != job_id:
                    break
                m = prog_re.search(ln)
                if m:
                    raw_pct = float(m.group(1))
                    b_done = int(m.group(2))
                    b_tot = int(m.group(3))
                    dl_n, tot_n, pct_n = _normalize_download_bytes(b_done, b_tot, raw_pct, False, 0)
                    cur["progress"] = pct_n
                    cur["bytesDownloaded"] = dl_n
                    cur["bytesToDownload"] = tot_n
                    if "verifying" in low or "validating" in low:
                        cur["status"] = "Validating via SteamCMD…"
                    elif "preallocating" in low:
                        cur["status"] = "Allocating disk space…"
                    else:
                        cur["status"] = "Downloading via SteamCMD…"
                elif "success" in low and ("fully installed" in low or "app '" in low):
                    cur["progress"] = 100
                    cur["status"] = "Installed"
                    completed_ok = True
        rc = proc.wait()
        with _SF_INSTALL_LOCK:
            _SF_INSTALL_PROCS.pop(job_id, None)
            still_active = bool(_SF_INSTALL_STATE.get("active") and _SF_INSTALL_STATE["active"].get("id") == job_id)
        if not still_active:
            return
        if rc == 0 or completed_ok:
            _reconcile_steamcmd_manifest(target_game_dir, lib_path, appid, title, installdir_slug)
            with _SF_INSTALL_LOCK:
                cur = _SF_INSTALL_STATE.get("active")
                if cur and cur.get("id") == job_id:
                    cur["progress"] = 100
                    cur["status"] = "Installed"
                    cur["steamcmdDone"] = True
                    cur["steamcmdRunning"] = False
            return
        reason = "Cached SteamCMD auth unavailable — syncing silent Steam…" if saw_auth_error else "Switching to silent Steam install…"
        _activate_steam_silent_fallback(job_id, appid, lib_path, title, lib_ref, reason=reason)
    except Exception as e:
        log("steamcmd worker failed:", e)
        with _SF_INSTALL_LOCK:
            _SF_INSTALL_PROCS.pop(job_id, None)
            still_active = bool(_SF_INSTALL_STATE.get("active") and _SF_INSTALL_STATE["active"].get("id") == job_id)
        if still_active:
            _activate_steam_silent_fallback(job_id, appid, lib_path, title, lib_ref, reason="Syncing silent install with Steam…")


def _suppress_steam_windows_for_install(duration_s=24.0):
    """Suppress Steam install/main pop-ups and keep BuildSlateDE focused during steam://install handoff."""
    if DRY_LAUNCH:
        return
    deadline = time.monotonic() + float(duration_s)
    while time.monotonic() < deadline:
        if _has_active_launch_session():
            return
        try:
            did_min = _minimize_steam_windows()
            if did_min:
                _focus_launcher_window()
        except Exception:
            pass
        time.sleep(0.35)


def _dispatch_storefront_install_cmd(job, lib_ref=None):
    runner = str(job.get("runner") or "steam")
    uri = str(job.get("uri") or "")
    store_app = str(job.get("storeApp") or "")
    appid = int(job.get("appid") or 0)
    lib_path = str(job.get("libraryPath") or "").strip()
    title = str(job.get("title") or "").strip()

    # Cloud web-apps do not need package installation — they are immediately ready to launch
    if runner == "webapp":
        job["progress"] = 100
        job["status"] = "installed"
        return True, str(job.get("launchUrl") or uri or "https://luna.amazon.com"), ""

    # SteamCMD-first silent drive-targeted install, with automatic Steam URI fallback
    if runner == "steam" and appid > 0:
        uri = "steam://install/" + str(appid)
        job["uri"] = uri
        chosen_lib = lib_path
        if not chosen_lib:
            roots = steam_library_paths(lib_ref.root if lib_ref else None)
            chosen_lib = roots[0] if roots else ""
            if chosen_lib:
                job["libraryPath"] = chosen_lib
        if chosen_lib:
            ok_vdf, err_vdf = _ensure_steam_library_in_vdf(chosen_lib, lib_ref.root if lib_ref else None)
            if not ok_vdf:
                return False, uri, err_vdf
        if DRY_LAUNCH:
            job["method"] = "steamcmd"
            job["status"] = "Downloading via SteamCMD…"
            return True, uri, ""

        steamcmd_bin = _find_steamcmd_bin()
        login_user = _find_steamcmd_login_user(lib_ref.root if lib_ref else None)
        if steamcmd_bin and login_user and _has_verified_steamcmd_auth():
            job["method"] = "steamcmd"
            job["status"] = "Starting silent SteamCMD install…"
            threading.Thread(
                target=_run_steamcmd_worker,
                args=(dict(job), lib_ref),
                daemon=True,
                name="steamcmd-install-%d" % appid,
            ).start()
            return True, uri, ""

        # Never fire steam://install/<appid> which forces Steam's GUI drive popup open!
        # Instead, stage appmanifest_<appid>.acf on chosen_lib and cycle Steam silently in the background.
        _activate_steam_silent_fallback(
            job.get("id") or ("steam-" + str(appid)),
            appid,
            chosen_lib,
            title or ("App %d" % appid),
            lib_ref=lib_ref,
            reason="Staging silent background Steam install…",
        )
        threading.Thread(target=_suppress_steam_windows_for_install, args=(22.0,), daemon=True).start()
        return True, uri, ""

    if DRY_LAUNCH:
        return True, uri, ""
    env = dict(os.environ)
    try:
        # Flatpak native client install (Chiaki-ng, Steam Link, Greenlight)
        if uri.startswith("flatpak:"):
            fid = uri[len("flatpak:"):].strip()
            if not fid or not shutil.which("flatpak"):
                return False, uri, "Flatpak is not available on this system"
            def _fp_worker():
                try:
                    ok_fp, err_fp = _flatpak_install_scoped(fid, timeout=360)
                    with _SF_INSTALL_LOCK:
                        cur = _SF_INSTALL_STATE["active"]
                        if cur and cur.get("id") == job["id"]:
                            if ok_fp:
                                cur["progress"] = 100
                                cur["status"] = "Installed"
                                cur["flatpakDone"] = True
                            else:
                                cur["status"] = "Failed: " + (err_fp or "Flatpak install error")[:160]
                                cur["flatpakFailed"] = True
                except Exception as ex:
                    with _SF_INSTALL_LOCK:
                        cur = _SF_INSTALL_STATE["active"]
                        if cur and cur.get("id") == job["id"]:
                            cur["status"] = "Failed: " + str(ex)
                            cur["flatpakFailed"] = True
            job["status"] = "Installing via Flatpak…"
            threading.Thread(target=_fp_worker, daemon=True).start()
            return True, uri, ""

        # Amazon Games via Nile CLI
        if runner in ("nile", "heroic-amazon") and store_app:
            nile_bin = _find_nile_bin()
            if nile_bin:
                cmd_nile = [nile_bin, "install", store_app]
                if lib_path:
                    os.makedirs(lib_path, exist_ok=True)
                    cmd_nile += ["--base-path", lib_path]
                subprocess.Popen(cmd_nile, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=env)
                job["status"] = "Downloading via Nile…"
                return True, "nile://install/" + store_app, ""

        if store_app and runner in ("heroic-gog", "heroic-epic", "heroic-amazon", "gog-local"):
            target_ep_dir = lib_path or os.path.join(HOME, "Games", "Heroic")
            target_gog_dir = lib_path or os.path.join(HOME, "Games", "GOG")
            leg_bin = _find_legendary_bin()
            gog_bin = _find_gogdl_bin()
            if runner == "heroic-epic" and leg_bin:
                os.makedirs(target_ep_dir, exist_ok=True)
                subprocess.Popen([leg_bin, "install", store_app, "--base-path", target_ep_dir, "-y"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=env)
                return True, "legendary://" + store_app, ""
            if runner in ("heroic-gog", "gog-local") and gog_bin:
                os.makedirs(target_gog_dir, exist_ok=True)
                subprocess.Popen([gog_bin, "download", store_app, "--path", target_gog_dir, "--platform", "linux"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=env)
                return True, "gogdl://" + store_app, ""
            h_uri = uri or ("heroic://install/" + store_app)
            job["uri"] = h_uri
            h_argv = _heroic_argv()
            if h_argv:
                subprocess.Popen(h_argv + [h_uri], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=env)
                return True, h_uri, ""
            return False, h_uri, "Install Heroic Games Launcher or gogdl/legendary to install this title"
        if uri and shutil.which("xdg-open"):
            subprocess.Popen(["xdg-open", uri], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True, env=env)
            return True, uri, ""
        return False, uri, "No install URI or runner available for this title"
    except Exception as e:
        return False, uri, str(e)


def _format_bytes_short(b):
    b = float(b or 0)
    if b <= 0:
        return ""
    if b >= 1073741824:
        return "%.2f GB" % (b / 1073741824.0)
    return "%d MB" % max(1, int(round(b / 1048576.0)))


def _decorate_install_job(job):
    if not isinstance(job, dict):
        return None
    d = dict(job)
    b_dl = int(d.get("bytesDownloaded") or 0)
    b_tot = int(d.get("bytesToDownload") or 0)
    base_st = str(d.get("status") or "Installing…")
    if b_dl > 0 and b_tot > 0:
        d["statusText"] = "%s · %s / %s" % (base_st, _format_bytes_short(b_dl), _format_bytes_short(b_tot))
    elif b_dl > 0:
        d["statusText"] = "%s · %s downloaded" % (base_st, _format_bytes_short(b_dl))
    else:
        d["statusText"] = base_st
    return d


def _get_sf_install_snapshot():
    with _SF_INSTALL_LOCK:
        return {
            "active": _decorate_install_job(_SF_INSTALL_STATE["active"]) if isinstance(_SF_INSTALL_STATE["active"], dict) else None,
            "queue": [_decorate_install_job(x) for x in _SF_INSTALL_STATE["queue"]],
            "queueCount": len(_SF_INSTALL_STATE["queue"]),
            "lastInstalledId": _SF_INSTALL_STATE["lastInstalledId"],
            "lastInstalledTitle": _SF_INSTALL_STATE["lastInstalledTitle"],
            "completedIds": list(_SF_INSTALL_STATE["completedIds"][-20:]),
        }


def _ensure_sf_install_monitor(lib_ref):
    global _SF_MONITOR_RUNNING
    with _SF_INSTALL_LOCK:
        if _SF_MONITOR_RUNNING:
            return
        _SF_MONITOR_RUNNING = True

    def _loop():
        global _SF_MONITOR_RUNNING
        try:
            while True:
                with _SF_INSTALL_LOCK:
                    cur = _SF_INSTALL_STATE["active"]
                    if not cur and _SF_INSTALL_STATE["queue"]:
                        cur = _SF_INSTALL_STATE["queue"].pop(0)
                        cur["startedAt"] = time.time()
                        cur["status"] = "Starting…"
                        _SF_INSTALL_STATE["active"] = cur
                        ok, _, err = _dispatch_storefront_install_cmd(cur, lib_ref)
                        if not ok:
                            cur["status"] = "Failed: " + (err or "Could not launch installer")
                            _SF_INSTALL_STATE["active"] = None
                            continue
                    if not cur:
                        _SF_MONITOR_RUNNING = False
                        return
                    job_snap = dict(cur)
                done = False
                failed = False
                if job_snap.get("flatpakFailed"):
                    failed = True
                elif job_snap.get("flatpakDone") or job_snap.get("runner") == "webapp":
                    done = True
                elif job_snap.get("runner") == "steam" and int(job_snap.get("appid") or 0) > 0:
                    st = _read_steam_acf_progress(job_snap["appid"], lib_ref.root if lib_ref else None, target_lib=job_snap.get("libraryPath"))
                    elapsed = time.time() - float(job_snap.get("startedAt") or time.time())
                    if not DRY_LAUNCH and elapsed < 24.0 and not _has_active_launch_session():
                        if _minimize_steam_windows():
                            _focus_launcher_window()
                    with _SF_INSTALL_LOCK:
                        if _SF_INSTALL_STATE["active"] and _SF_INSTALL_STATE["active"]["id"] == job_snap["id"]:
                            act_obj = _SF_INSTALL_STATE["active"]
                            now_ts = time.time()
                            prev_b = int(act_obj.get("_prevBytes") or 0)
                            prev_t = float(act_obj.get("_prevBytesAt") or now_ts)
                            cur_b = int(st["bytesDownloaded"] or 0)
                            dt = now_ts - prev_t
                            if dt >= 0.4 and cur_b >= prev_b:
                                bps = int((cur_b - prev_b) / dt)
                                act_obj["bytesPerSec"] = bps
                                act_obj["_prevBytes"] = cur_b
                                act_obj["_prevBytesAt"] = now_ts
                            elif "_prevBytesAt" not in act_obj:
                                act_obj["_prevBytes"] = cur_b
                                act_obj["_prevBytesAt"] = now_ts
                            act_obj["progress"] = st["progress"]
                            act_obj["bytesDownloaded"] = st["bytesDownloaded"]
                            act_obj["bytesToDownload"] = st["bytesToDownload"]
                            act_obj["status"] = st["status"]
                    done = bool(st["done"])
                elif job_snap.get("runner") in ("nile", "heroic-amazon"):
                    extra_cat, _ = _scan_extra_storefronts()
                    if any(x.get("id") == job_snap["id"] and x.get("installed") for x in extra_cat):
                        done = True
                else:
                    h_inst, _, _ = scan_heroic_and_storefronts()
                    if any(x.get("id") == job_snap["id"] for x in h_inst):
                        done = True
                if failed:
                    with _SF_INSTALL_LOCK:
                        if _SF_INSTALL_STATE["active"] and _SF_INSTALL_STATE["active"]["id"] == job_snap["id"]:
                            _SF_INSTALL_STATE["active"] = None
                elif done:
                    with _SF_INSTALL_LOCK:
                        if _SF_INSTALL_STATE["active"] and _SF_INSTALL_STATE["active"]["id"] == job_snap["id"]:
                            _SF_INSTALL_STATE["lastInstalledId"] = job_snap["id"]
                            _SF_INSTALL_STATE["lastInstalledTitle"] = job_snap.get("title") or job_snap["id"]
                            if job_snap["id"] not in _SF_INSTALL_STATE["completedIds"]:
                                _SF_INSTALL_STATE["completedIds"].append(job_snap["id"])
                            _SF_INSTALL_STATE["active"] = None
                    if lib_ref:
                        try:
                            lib_ref.get(force=True)
                        except Exception:
                            pass
                time.sleep(1.1)
        finally:
            with _SF_INSTALL_LOCK:
                _SF_MONITOR_RUNNING = False

    threading.Thread(target=_loop, daemon=True).start()


def _norm_app_token(raw):
    s = re.sub(r"\.(appimage|desktop|sh|exe)$", "", str(raw or "").strip().lower())
    return re.sub(r"[^a-z0-9]+", "", s)


def _detect_registry_existing_install(entry, lib_items, cfg):
    """Detect if a Discover/Flathub app already exists as a library item, AppImage, binary, or Flatpak."""
    title = str(entry.get("title") or "").strip()
    fid = entry.get("flatpakId") or (entry.get("packageRef") if (isinstance(entry.get("packageRef"), str) and "." in str(entry.get("packageRef")) and not str(entry.get("packageRef")).startswith("http")) else "")
    tokens = set()
    for cand in [title, entry.get("id") or ""] + list(entry.get("binaryNames") or []) + list(entry.get("aliases") or []):
        tk = _norm_app_token(cand)
        if len(tk) >= 3:
            tokens.add(tk)
    if "emulationstation" in _norm_app_token(title) or "esde" in _norm_app_token(title) or (fid and "es_de" in fid.lower()):
        tokens.update({"esde", "emulationstationde", "emulationstationdesktopedition", "emulationstation"})
    if fid:
        last_seg = _norm_app_token(fid.split(".")[-1])
        if len(last_seg) >= 3:
            tokens.add(last_seg)

    # 1. Existing item in BuildSlateDE library
    for it in (lib_items or []):
        it_title = _norm_app_token(it.get("title") or "")
        it_path = str(it.get("path") or it.get("_path") or "")
        it_argv = it.get("_argv") or it.get("argv") or []
        it_exec_tok = _norm_app_token(os.path.basename(it_path or (it_argv[0] if it_argv else "")))
        if fid and any(fid.lower() in str(a).lower() for a in it_argv):
            return {"installed": True, "kind": "library", "label": it.get("title") or title, "existingId": it.get("id"), "path": it_path, "argv": it_argv}
        if it_title in tokens or (it_exec_tok and it_exec_tok in tokens):
            return {"installed": True, "kind": "library", "label": it.get("title") or title, "existingId": it.get("id"), "path": it_path, "argv": it_argv}
        for tk in tokens:
            if len(tk) >= 4 and it_exec_tok and (tk in it_exec_tok or it_exec_tok in tk):
                return {"installed": True, "kind": "library", "label": it.get("title") or title, "existingId": it.get("id"), "path": it_path, "argv": it_argv}

    # 2. AppImages in common user folders
    appimage_dirs = [
        os.path.join(HOME, "Applications"),
        os.path.join(HOME, "AppImages"),
        os.path.join(HOME, "Games"),
        os.path.join(HOME, "Downloads"),
        os.path.join(HOME, ".local/bin"),
    ]
    for adir in appimage_dirs:
        if not os.path.isdir(adir):
            continue
        try:
            for fn in os.listdir(adir):
                if not fn.lower().endswith(".appimage"):
                    continue
                ftok = _norm_app_token(fn)
                if any((len(tk) >= 4 and (tk in ftok or ftok in tk)) or tk == ftok for tk in tokens):
                    full = os.path.join(adir, fn)
                    return {"installed": True, "kind": "appimage", "label": fn, "path": full, "argv": [full]}
        except OSError:
            pass

    # 3. System binary
    for bname in entry.get("binaryNames") or []:
        found = shutil.which(bname)
        if found:
            return {"installed": True, "kind": "binary", "label": os.path.basename(found), "path": found, "argv": [found]}

    # 4. Flatpak already installed (user or system)
    if fid and shutil.which("flatpak"):
        for sc in ("--user", "--system"):
            try:
                r = subprocess.run(["flatpak", "info", sc, fid], capture_output=True, timeout=2.0)
                if r.returncode == 0:
                    return {"installed": True, "kind": "flatpak", "label": fid, "path": "", "argv": ["flatpak", "run", fid]}
            except Exception:
                pass
    return {"installed": False}


def _find_registry_installed_entry(entry, lib_items, cfg):
    slug = entry["title"].lower()
    clean_cid = "registry-" + re.sub(r"[^A-Za-z0-9_-]+", "-", str(entry["id"])).strip("-")
    for it in lib_items:
        if it.get("id") in (entry["id"], "app-" + entry["id"], "registry-" + entry["id"], clean_cid):
            return it.get("id")
        if str(it.get("title") or "").strip().lower() == slug:
            return it.get("id")
    for bname in entry.get("binaryNames") or []:
        if shutil.which(bname):
            return "system-" + entry["id"]
    fid = entry.get("flatpakId") or entry.get("packageRef")
    if fid and isinstance(fid, str) and "." in fid and not fid.startswith("http") and shutil.which("flatpak"):
        for sc in ("--user", "--system"):
            try:
                r = subprocess.run(["flatpak", "info", sc, fid], capture_output=True, timeout=1.5)
                if r.returncode == 0:
                    return "flatpak-" + entry["id"]
            except Exception:
                pass
    return None


def _run_registry_install_worker(entry, lib):
    eid = entry["id"]
    job = _REGISTRY_JOBS[eid]
    try:
        fid = entry.get("flatpakId") or (entry.get("packageRef") if (isinstance(entry.get("packageRef"), str) and "." in str(entry.get("packageRef")) and not str(entry.get("packageRef")).startswith("http")) else None)
        installed_argv = None
        last_err = ""
        if fid and shutil.which("flatpak") and not DRY_LAUNCH:
            job["progress"] = 25
            job["message"] = "Installing %s via Flatpak…" % entry["title"]
            already_fp = False
            for sc in ("--user", "--system"):
                chk = subprocess.run(["flatpak", "info", sc, fid], capture_output=True, text=True, timeout=5)
                if chk.returncode == 0:
                    already_fp = True
                    break
            if already_fp:
                installed_argv = ["flatpak", "run", fid]
            else:
                ok_fp, err_fp = _flatpak_install_scoped(fid, timeout=360)
                if ok_fp:
                    installed_argv = ["flatpak", "run", fid]
                else:
                    last_err = err_fp
        if not installed_argv:
            for bname in entry.get("binaryNames") or []:
                found = shutil.which(bname)
                if found:
                    installed_argv = [found]
                    break
        if not installed_argv and not entry.get("webUrl") and not DRY_LAUNCH:
            job["status"] = "error"
            job["message"] = last_err or ("Could not install %s (Flatpak/binary unavailable)" % entry["title"])
            return
        job["progress"] = 80
        job["message"] = "Registering %s in BuildSlateDE…" % entry["title"]
        cid = "registry-" + re.sub(r"[^A-Za-z0-9_-]+", "-", str(eid)).strip("-")
        is_emu = entry.get("category") == "emulator" or entry.get("discoverGroup") == "emulators"
        itype = "game" if (is_emu or entry.get("discoverGroup") == "games" or entry.get("type") == "game") else "app"
        src = "Emulator" if is_emu else ("Game" if itype == "game" else "App")
        def add_reg(d):
            lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
            existing = next((c for c in lst if isinstance(c, dict) and c.get("id") == cid), None)
            rec = existing if existing is not None else {"id": cid}
            rec.update({
                "title": entry["title"],
                "type": itype,
                "source": src,
                "addedAt": int(time.time()),
            })
            if installed_argv:
                rec["argv"] = installed_argv
            elif entry.get("webUrl"):
                rec["url"] = entry["webUrl"]
                rec["argv"] = browser_command(entry["webUrl"]) or ["xdg-open", entry["webUrl"]]
            elif DRY_LAUNCH and fid:
                rec["argv"] = ["flatpak", "run", fid]
            if existing is None:
                lst.append(rec)
            d["custom_games"] = lst
            # Un-hide if user had previously hidden this app
            if isinstance(d.get("hidden"), list):
                d["hidden"] = [h for h in d["hidden"] if h not in (cid, entry["title"])]
        update_user_config(add_reg)
        lib.get(force=True)
        job["progress"] = 100
        job["status"] = "installed"
        job["libraryId"] = cid
        job["message"] = "%s ready in library" % entry["title"]
    except Exception as e:
        job["status"] = "error"
        job["message"] = str(e)


# ---------------------------------------------------------------- library cache
class Library:
    def __init__(self, steam_override=None):
        self.steam_override = steam_override
        self.lock = threading.Lock()
        self.stamp = 0
        self.items = []
        self.meta = {}
        self.root = None
        self.ui_config = {}

    def get(self, force=False):
        with self.lock:
            if force or time.time() - self.stamp > 15:
                self._scan()
            return self.items, self.meta

    def _scan(self):
        cfg = load_config()
        root = find_steam_root(self.steam_override)
        self.root = root
        steam_items = []
        if root:
            try:
                steam_items += scan_steam_games(root)
                steam_items += scan_shortcuts(root)
            except Exception as e:
                log("Steam scan problem:", e)
        heroic_installed, _, _ = scan_heroic_and_storefronts()
        custom = scan_custom(cfg)

        installed_items = steam_items + heroic_installed + custom
        seen_ids = {i["id"] for i in installed_items}
        seen_appids = {int(i["_appid"]) for i in installed_items if i.get("_appid")}
        seen_titles = {(i.get("source", "").lower(), i["title"].lower()) for i in installed_items}

        ui_cfg = cfg.get("ui", {}) if isinstance(cfg.get("ui"), dict) else {}
        show_uninstalled = bool(ui_cfg.get("showStorefrontUninstalled", False))
        sf_cfg = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
        sf_catalog = sf_cfg.get("catalog") if isinstance(sf_cfg.get("catalog"), list) else []

        uninstalled_items = []
        if show_uninstalled:
            for c in sf_catalog:
                if not isinstance(c, dict) or not c.get("id") or not c.get("title"):
                    continue
                cid = str(c["id"])
                c_appid = c.get("appid")
                tkey = (str(c.get("source") or "Steam").lower(), str(c["title"]).lower())
                if cid in seen_ids or (c_appid and int(c_appid) in seen_appids) or tkey in seen_titles:
                    continue
                seen_ids.add(cid)
                uninstalled_items.append({
                    "id": cid,
                    "title": str(c["title"]),
                    "type": "game",
                    "source": str(c.get("source") or "Steam"),
                    "_kind": "storefront",
                    "_appid": int(c_appid) if c_appid else None,
                    "_runner": str(c.get("runner") or "steam"),
                    "_storeApp": str(c.get("storeApp") or ""),
                    "_uri": str(c.get("launchUri") or ""),
                    "_installUri": str(c.get("installUri") or ""),
                    "_uninstallUri": str(c.get("uninstallUri") or ""),
                    "_playtime_catalog": int(c.get("playtimeMinutes") or 0),
                    "installed": False,
                })

        games = sorted(installed_items + uninstalled_items, key=lambda i: i["title"].lower())
        apps = detect_apps(cfg)
        hidden = set(cfg.get("hidden", []))
        title_overrides = cfg.get("title_overrides", {}) or {}
        all_items = [i for i in games + apps if i["id"] not in hidden and i["title"] not in hidden]
        type_overrides = cfg.get("type_overrides", {}) or {}
        steam_times = scan_steam_playtimes(root)
        lutris_times = scan_lutris_playtimes()
        custom_times = cfg.get("custom_playtime", {}) if isinstance(cfg.get("custom_playtime"), dict) else {}
        for it in all_items:
            if "installed" not in it:
                it["installed"] = True
            if isinstance(title_overrides, dict) and isinstance(title_overrides.get(it["id"]), str) and title_overrides[it["id"]].strip():
                it["title"] = title_overrides[it["id"]].strip()
            if isinstance(type_overrides, dict) and type_overrides.get(it["id"]) in ("game", "app"):
                it["type"] = type_overrides[it["id"]]
            # Aggregate playtime in minutes
            mins = int(it.get("_playtime_catalog") or 0)
            pt_src = it.get("source") or "Steam" if mins > 0 else ""
            if it.get("_appid") is not None:
                st_m = steam_times.get(str(it["_appid"]), 0)
                if st_m > 0:
                    mins = st_m
                    pt_src = it.get("source") or "Steam"
            if mins == 0 and lutris_times:
                lt_m = lutris_times.get(it["title"].lower(), 0)
                if lt_m > 0:
                    mins = lt_m
                    pt_src = "Lutris"
            tracked_m = int(custom_times.get(it["id"]) or 0)
            if tracked_m > 0:
                mins += tracked_m
                if not pt_src:
                    pt_src = "Tracked"
            it["_playtime_minutes"] = mins
            it["_playtime_source"] = pt_src or (it.get("source") if it["type"] == "game" else "")
            try:
                it["_files"] = find_media(it, root, cfg)
            except Exception as e:
                log("Media lookup problem for", it["title"], e)
                it["_files"] = {}
        self.items = all_items
        self.ui_config = ui_cfg
        self.meta = {
            "steam_found": bool(root),
            "games": sum(1 for i in all_items if i["type"] == "game"),
            "apps": sum(1 for i in all_items if i["type"] == "app"),
            "added": len(custom),
        }
        self.stamp = time.time()
        if VERBOSE:
            log("scan:", self.meta)

    def by_id(self, item_id, include_catalog=True):
        items, _ = self.get()
        for it in items:
            if it["id"] == item_id:
                return it
        if include_catalog and item_id:
            try:
                st_sf = get_storefronts_status(self.root)
                cat_hit = next((c for c in (st_sf.get("catalog") or []) if isinstance(c, dict) and str(c.get("id") or "") == item_id), None)
                if cat_hit:
                    cfg = load_config()
                    title_ov = cfg.get("title_overrides") if isinstance(cfg.get("title_overrides"), dict) else {}
                    type_ov = cfg.get("type_overrides") if isinstance(cfg.get("type_overrides"), dict) else {}
                    aid = cat_hit.get("appid")
                    if not aid and item_id.startswith("steam-") and item_id[6:].isdigit():
                        aid = int(item_id[6:])
                    syn = {
                        "id": cat_hit["id"],
                        "title": (title_ov.get(item_id) or cat_hit.get("title") or item_id),
                        "type": (type_ov.get(item_id) if type_ov.get(item_id) in ("game", "app") else (cat_hit.get("type") or "game")),
                        "source": cat_hit.get("source") or "Storefront",
                        "_kind": "storefront",
                        "_runner": cat_hit.get("runner") or ("steam" if aid else "heroic-gog"),
                        "_uri": cat_hit.get("launchUri") or cat_hit.get("uri") or "",
                        "_installUri": cat_hit.get("installUri") or "",
                        "_uninstallUri": cat_hit.get("uninstallUri") or "",
                        "_url": cat_hit.get("launchUrl") or "",
                        "_cloudProfile": cat_hit.get("cloudProfile") or "",
                        "_storeApp": cat_hit.get("storeApp") or "",
                        "_appid": aid or None,
                        "_path": cat_hit.get("path") or "",
                        "_psHost": cat_hit.get("psHost") or "",
                        "_psNickname": cat_hit.get("psNickname") or "",
                        "installed": bool(cat_hit.get("installed", False)),
                    }
                    syn["_files"] = find_media(syn, self.root, cfg)
                    return syn
            except Exception:
                pass
        return None

    def public(self):
        items, meta = self.get()
        cfg = load_config()
        meta_cache = cfg.get("meta_cache", {}) if isinstance(cfg.get("meta_cache"), dict) else {}
        desc_overrides = cfg.get("description_overrides", {}) if isinstance(cfg.get("description_overrides"), dict) else {}
        music_cache = cfg.get("music_cache", {}) if isinstance(cfg.get("music_cache"), dict) else {}
        bridge_overrides = cfg.get("input_bridge_overrides", {}) if isinstance(cfg.get("input_bridge_overrides"), dict) else {}
        sf_cfg = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
        sf_cat = sf_cfg.get("catalog") if isinstance(sf_cfg.get("catalog"), list) else []
        sf_by_id = {str(c.get("id")): c for c in sf_cat if isinstance(c, dict) and c.get("id")}
        out = []
        for it in items:
            p = {k: v for k, v in it.items() if not k.startswith("_")}
            base_meta = dict(meta_cache.get(it["id"])) if isinstance(meta_cache.get(it["id"]), dict) else {}
            sf_entry = sf_by_id.get(str(it["id"])) or {}
            p["hltb"] = None if p.get("type") == "app" else (base_meta.get("hltb") if isinstance(base_meta.get("hltb"), list) else None)
            p["installed"] = bool(it.get("installed", True))
            p["playtimeMinutes"] = int(it.get("_playtime_minutes") or 0)
            p["playtimeSource"] = it.get("_playtime_source") or ""
            size_b = int(it.get("_sizeBytes") or sf_entry.get("sizeBytes") or base_meta.get("sizeBytes") or 0)
            if size_b > 0:
                p["sizeBytes"] = size_b
            date_added = int(it.get("_dateAdded") or sf_entry.get("dateAdded") or 0)
            if date_added > 0:
                p["dateAdded"] = date_added
            fr_cnt = it.get("_friendsPlaying") if it.get("_friendsPlaying") is not None else sf_entry.get("friendsPlaying")
            if isinstance(fr_cnt, int) and fr_cnt >= 0:
                p["friendsPlaying"] = fr_cnt
            ach_tot = it.get("_achievementsTotal") or sf_entry.get("achievementsTotal") or base_meta.get("achievementsTotal")
            ach_unl = it.get("_achievementsUnlocked") if it.get("_achievementsUnlocked") is not None else sf_entry.get("achievementsUnlocked")
            if isinstance(ach_tot, int) and ach_tot > 0:
                p["achievementsTotal"] = ach_tot
                if isinstance(ach_unl, int) and ach_unl >= 0:
                    p["achievementsUnlocked"] = min(ach_unl, ach_tot)
            if it.get("_appid"):
                p["appid"] = it["_appid"]
            if it.get("_path"):
                p["path"] = it["_path"]
            if it.get("_runner"):
                p["runner"] = it["_runner"]
            if it.get("_storeApp"):
                p["storeApp"] = it["_storeApp"]
            if it["_kind"] == "custom":
                p["added"] = True
            if bridge_overrides.get(it["id"]) in ("auto", "hybrid", "keys", "off"):
                p["inputBridge"] = bridge_overrides[it["id"]]
            if isinstance(desc_overrides.get(it["id"]), str) and desc_overrides[it["id"]].strip():
                base_meta["description"] = desc_overrides[it["id"]].strip()
                p["description"] = base_meta["description"]
            elif isinstance(base_meta.get("description"), str) and base_meta["description"].strip():
                p["description"] = base_meta["description"].strip()
            if base_meta:
                p["metaInfo"] = base_meta
            mc = music_cache.get(it["id"])
            if isinstance(mc, dict):
                if mc.get("status") == "ok" and _is_short_preview_cache_url(mc.get("url")):
                    mc = {"status": "none", "title": "", "source": "", "url": "", "candidates": []}
                p["themeMeta"] = mc
                if "music" not in it["_files"] and mc.get("status") == "ok" and mc.get("url"):
                    p["music"] = mc["url"]
                    if not DRY_LAUNCH:
                        _mirror_remote_media_async(it["id"], "music", mc["url"], lib=self, track_title=mc.get("title", ""), track_source=mc.get("source", ""))
            if it.get("_gridFallback"):
                p["gridFallback"] = it["_gridFallback"]
            for kind, fpath in it["_files"].items():
                if str(fpath).startswith(("http://", "https://", "/api/")):
                    p[kind] = fpath
                    if not DRY_LAUNCH and kind in ("grid", "hero", "logo", "music"):
                        _mirror_remote_media_async(it["id"], kind, fpath, lib=self)
                else:
                    p[kind] = "art/%s/%s?v=%d" % (it["id"], kind, int(self.stamp))
                ext = str(fpath).lower().split("?")[0]
                if kind in ("grid", "hero") and ext.endswith((".webm", ".mp4")):
                    p[kind + "IsVideo"] = True
            out.append(p)
        return {"live": True, "version": VERSION, "meta": meta, "games": out, "ui": self.ui_config}


# ---------------------------------------------------------------- launching
def steam_argv():
    p = shutil.which("steam")
    if p:
        return [p]
    if os.path.isdir(os.path.join(HOME, ".var/app/com.valvesoftware.Steam")) and shutil.which("flatpak"):
        return ["flatpak", "run", "com.valvesoftware.Steam"]
    return None


def steam_running():
    # Fast path via ~/.steam/steam.pid (<1ms)
    for pf in (os.path.join(HOME, ".steam/steam.pid"), os.path.join(HOME, ".var/app/com.valvesoftware.Steam/.steam/steam.pid")):
        if os.path.isfile(pf):
            try:
                pid_s = read_text(pf).strip()
                if pid_s.isdigit() and os.path.isdir("/proc/" + pid_s):
                    return True
            except Exception:
                pass
    try:
        for pid in os.listdir("/proc"):
            if pid.isdigit():
                try:
                    with open("/proc/%s/comm" % pid) as f:
                        c = f.read().strip()
                        if c in ("steam", "steamwebhelper"):
                            return True
                except OSError:
                    pass
    except OSError:
        pass
    return False


_MANGOHUD_BLACKLIST = "steam,steamwebhelper,steam-runtime-launcher-service,pressure-vessel-wrap,reaper,BuildSlateDE,buildslate-de-shell,buildslate-de-overlay,python3,kwin_wayland,plasmashell"


def _mangohud_conf_path():
    return os.path.join(_XDG_CONFIG_ROOT, "MangoHud", "MangoHud.conf")


def _build_mangohud_options(phud=None, native_ls_hud=None):
    ph = phud if isinstance(phud, dict) else ((load_config().get("ui") or {}).get("performanceHud") or {})
    if not isinstance(ph, dict):
        ph = {}
    if native_ls_hud is None:
        native_ls_hud = bool(
            _OVERLAY_HOST_PROC is not None
            and _OVERLAY_HOST_PROC.poll() is None
            and "layer-shell" in str(_OVERLAY_HOST_BACKEND or "")
        )
    mh_live_dir = _mangohud_live_dir()
    try:
        os.makedirs(mh_live_dir, exist_ok=True)
    except OSError:
        pass
    pos_map = {
        "top-left": "top-left",
        "top-center": "top-center",
        "top-right": "top-right",
        "bottom-left": "bottom-left",
        "bottom-center": "bottom-center",
        "bottom-right": "bottom-right",
    }
    lvl_map = {"fps": "1", "minimal": "1", "compact": "2", "detailed": "3"}
    mh_pos = pos_map.get(str(ph.get("position") or "top-right"), "top-right")
    mh_lvl = lvl_map.get(str(ph.get("level") or "compact"), "2")
    hud_visible_via_mh = bool(ph.get("enabled", False)) and not native_ls_hud
    env_lines = []
    if hud_visible_via_mh:
        env_lines.extend(["preset=" + mh_lvl, "position=" + mh_pos])
    else:
        env_lines.append("no_display")
    env_lines.extend([
        "output_folder=" + mh_live_dir,
        "log_interval=250",
        "autostart_log=1",
        "log_duration=0",
    ])
    # Keep blacklist= in MangoHud.conf (newline-separated) only; its commas break comma-separated MANGOHUD_CONFIG env parsing.
    file_lines = list(env_lines) + ["blacklist=" + _MANGOHUD_BLACKLIST]
    return file_lines, ",".join(env_lines), mh_live_dir


def _sync_mangohud_config_files(ui_cfg=None, native_ls_hud=None):
    try:
        cfg_ui = ui_cfg if isinstance(ui_cfg, dict) else (load_config().get("ui") or {})
        ph = cfg_ui.get("performanceHud") if isinstance(cfg_ui.get("performanceHud"), dict) else {}
        lines, mh_cfg_str, mh_live_dir = _build_mangohud_options(ph, native_ls_hud=native_ls_hud)
        if ph.get("mangohud", True) is False:
            content = "no_display\nblacklist=%s\n" % _MANGOHUD_BLACKLIST
        else:
            content = "\n".join(lines) + "\n"
        targets = [_mangohud_conf_path()]
        fp_steam_dir = os.path.join(HOME, ".var", "app", "com.valvesoftware.Steam")
        if os.path.isdir(fp_steam_dir):
            targets.append(os.path.join(fp_steam_dir, "config", "MangoHud", "MangoHud.conf"))
        for fp in targets:
            try:
                os.makedirs(os.path.dirname(fp), exist_ok=True)
                with open(fp, "w", encoding="utf-8") as mhf:
                    mhf.write(content)
            except OSError:
                pass
        return mh_cfg_str, mh_live_dir
    except Exception:
        return "", _mangohud_live_dir()


def _mangohud_flatpak_steam_argv(base_argv):
    if not base_argv or len(base_argv) < 3 or os.path.basename(str(base_argv[0])).lower() != "flatpak" or str(base_argv[1]) != "run":
        return list(base_argv or [])
    try:
        ph = ((load_config().get("ui") or {}).get("performanceHud") or {})
        if isinstance(ph, dict) and ph.get("mangohud", True) is False:
            return list(base_argv)
    except Exception:
        pass
    mh_live_dir = _mangohud_live_dir()
    conf_fp = _mangohud_conf_path()
    extra = [
        "--filesystem=%s:create" % mh_live_dir,
        "--env=MANGOHUD=1",
        "--env=MANGOHUD_CONFIGFILE=" + conf_fp,
    ]
    return list(base_argv[:2]) + extra + list(base_argv[2:])


def _clean_steam_env():
    env = dict(os.environ)
    for k in ("SteamTenfoot", "STEAM_GAMEPADUI", "STEAM_TENFOOT", "SteamGamepadUI"):
        env.pop(k, None)
    env["SteamTenfoot"] = "0"
    env["STEAM_GAMEPADUI"] = "0"
    try:
        ui_cfg = (load_config().get("ui") or {})
        ph = ui_cfg.get("performanceHud") if isinstance(ui_cfg.get("performanceHud"), dict) else {}
        if ph.get("mangohud", True) is not False:
            _sync_mangohud_config_files(ui_cfg)
            env["MANGOHUD"] = "1"
            env["MANGOHUD_CONFIGFILE"] = _mangohud_conf_path()
    except Exception:
        pass
    return env


def _steam_vdf_config_candidates(root=None):
    files = []
    roots = []
    if root and os.path.isdir(root):
        roots.append(os.path.realpath(root))
    for r in find_all_steam_roots():
        if r not in roots:
            roots.append(r)
    for r in roots:
        for lc in sorted(glob.glob(os.path.join(r, "userdata", "*", "config", "localconfig.vdf"))):
            if os.path.isfile(lc) and lc not in files:
                files.append(lc)
    reg = os.path.join(HOME, ".steam", "registry.vdf")
    if os.path.isfile(reg) and reg not in files:
        files.append(reg)
    return files


def _inspect_steam_silent_config(root=None):
    files = _steam_vdf_config_candidates(root)
    if not files:
        return {
            "steamFound": bool(steam_argv()),
            "needsSilentConfig": False,
            "bigPictureStartup": False,
            "startMinimized": True,
            "files": [],
        }
    bp_on = False
    min_ok = True
    needs_patch = False
    for fp in files:
        txt = read_text(fp)
        if not txt.strip():
            continue
        if re.search(r'"StartupMode"\s*"1"', txt, re.I) or re.search(r'"BigPictureInForeground"\s*"1"', txt, re.I):
            bp_on = True
            needs_patch = True
        if re.search(r'"StartMinimized"\s*"0"', txt, re.I):
            min_ok = False
            needs_patch = True
        if fp.endswith("localconfig.vdf") and not re.search(r'"StartMinimized"\s*"1"', txt, re.I):
            min_ok = False
            needs_patch = True
    return {
        "steamFound": True,
        "needsSilentConfig": needs_patch,
        "bigPictureStartup": bp_on,
        "startMinimized": min_ok and not bp_on,
        "files": files,
    }


def _apply_steam_silent_config(root=None):
    files = _steam_vdf_config_candidates(root)
    if not files:
        return False, "No Steam configuration files found yet — sign into Steam once first.", []
    patched_files = []
    for fp in files:
        try:
            txt = read_text(fp)
            if not txt.strip():
                continue
            orig = txt
            txt = re.sub(r'("StartupMode"\s*)"1"', r'\1"0"', txt, flags=re.I)
            txt = re.sub(r'("BigPictureInForeground"\s*)"1"', r'\1"0"', txt, flags=re.I)
            if re.search(r'"GuideButtonFocusSteam"\s*"[^"]*"', txt, re.I):
                txt = re.sub(r'("GuideButtonFocusSteam"\s*)"[^"]*"', r'\1"0"', txt, flags=re.I)
            elif fp.endswith("localconfig.vdf") and re.search(r'"UserLocalConfigStore"\s*\{', txt, re.I):
                txt = re.sub(r'("UserLocalConfigStore"\s*\{)', r'\1\n\t"GuideButtonFocusSteam"\t\t"0"', txt, count=1, flags=re.I)
            if re.search(r'"StartMinimized"\s*"[^"]*"', txt, re.I):
                txt = re.sub(r'("StartMinimized"\s*)"[^"]*"', r'\1"1"', txt, flags=re.I)
            elif re.search(r'"Steam"\s*\{', txt, re.I):
                txt = re.sub(r'("Steam"\s*\{)', r'\1\n\t\t"StartMinimized"\t\t"1"', txt, count=1, flags=re.I)
            if txt != orig:
                bak = fp + ".couch-backup.vdf"
                if not os.path.exists(bak):
                    shutil.copy2(fp, bak)
                tmp = fp + ".couch.tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(txt)
                os.replace(tmp, fp)
                patched_files.append(fp)
        except Exception as e:
            log("Failed to patch Steam VDF", fp, e)
    def _mark_cfg(d):
        d["steam_silent_configured"] = True
        u = d.get("ui") if isinstance(d.get("ui"), dict) else {}
        u["steamSilentConfigConsent"] = "accepted"
        d["ui"] = u
    update_user_config(_mark_cfg)
    msg = (
        "Updated %d Steam config file(s) to start minimized without Big Picture (backups saved)." % len(patched_files)
        if patched_files
        else "Steam is already configured to start silently without Big Picture."
    )
    return True, msg, patched_files


def _steam_process_has_mangohud():
    try:
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            try:
                with open("/proc/%s/comm" % pid, "r", encoding="utf-8", errors="ignore") as f:
                    if f.read().strip().lower() != "steam":
                        continue
                with open("/proc/%s/environ" % pid, "rb") as f:
                    raw = f.read()
                if b"MANGOHUD=1\x00" in raw or b"\x00MANGOHUD=1\x00" in raw:
                    return True
            except OSError:
                continue
    except OSError:
        pass
    return False


def start_steam_silent():
    global _STEAM_MANGOHUD_ENV_ACTIVE
    base = steam_argv()
    if not base:
        return
    if steam_running():
        try:
            ph = ((load_config().get("ui") or {}).get("performanceHud") or {})
            if (not isinstance(ph, dict) or ph.get("mangohud", True) is not False) and not _has_active_launch_session() and not _steam_process_has_mangohud():
                _start_steam_silent_background()
        except Exception:
            pass
        return
    log("Starting Steam silently in the background (no Big Picture)")
    senv = _clean_steam_env()
    _STEAM_MANGOHUD_ENV_ACTIVE = bool(senv.get("MANGOHUD") == "1")
    launch_argv = _mangohud_flatpak_steam_argv(base) + ["-silent", "-nofriendsui", "-no-browser"]
    subprocess.Popen(
        launch_argv,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
        env=senv,
    )
    threading.Thread(target=_suppress_steam_windows_for_install, args=(18.0,), daemon=True).start()


def _record_playtime_delta(item_id, mins):
    if not item_id or mins <= 0:
        return
    try:
        def add_pt(d):
            cp = d.get("custom_playtime") if isinstance(d.get("custom_playtime"), dict) else {}
            cp[item_id] = int(cp.get(item_id) or 0) + int(mins)
            d["custom_playtime"] = cp
        update_user_config(add_pt)
    except Exception as e:
        log("Playtime save failed:", e)


def _normalize_volume_float(val):
    raw = float(val)
    if raw > 1.0:
        raw = raw / 100.0
    return max(0.0, min(1.0, raw))


def get_system_volume():
    try:
        if shutil.which("wpctl"):
            r = subprocess.run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                m = re.search(r"Volume:\s*([0-9.]+)", r.stdout or "")
                if m:
                    return round(max(0.0, min(1.0, float(m.group(1)))), 2)
        if shutil.which("pactl"):
            r = subprocess.run(["pactl", "get-sink-volume", "@DEFAULT_SINK@"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                m = re.search(r"([0-9]+)%", r.stdout or "")
                if m:
                    return round(max(0.0, min(1.0, float(m.group(1)) / 100.0)), 2)
        if shutil.which("amixer"):
            r = subprocess.run(["amixer", "get", "Master"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                m = re.search(r"\[([0-9]+)%\]", r.stdout or "")
                if m:
                    return round(max(0.0, min(1.0, float(m.group(1)) / 100.0)), 2)
    except Exception:
        pass
    return 0.75


_VOLUME_EVENT_LOCK = threading.Lock()
_VOLUME_EVENT_SEQ = 0


def _bump_volume_seq():
    global _VOLUME_EVENT_SEQ
    with _VOLUME_EVENT_LOCK:
        _VOLUME_EVENT_SEQ += 1
        return _VOLUME_EVENT_SEQ


def get_volume_event_seq():
    with _VOLUME_EVENT_LOCK:
        return _VOLUME_EVENT_SEQ


def set_system_volume(val):
    try:
        v = _normalize_volume_float(val)
        pct = int(round(v * 100))
        if shutil.which("wpctl"):
            r = subprocess.run(["wpctl", "set-volume", "-l", "1.0", "@DEFAULT_AUDIO_SINK@", "%.2f" % v], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return v
        if shutil.which("pactl"):
            r = subprocess.run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", "%d%%" % pct], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return v
        if shutil.which("amixer"):
            r = subprocess.run(["amixer", "set", "Master", "%d%%" % pct], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return v
    except Exception:
        pass
    return get_system_volume()


def step_system_volume(delta, unmute_on_raise=True):
    cur = get_system_volume()
    d = float(delta)
    if abs(d) > 1.0:
        d = d / 100.0
    nxt = round(max(0.0, min(1.0, cur + d)), 2)
    set_system_volume(nxt)
    if unmute_on_raise and d > 0 and nxt > 0 and get_system_mute():
        set_system_mute(False)
    return get_system_volume(), get_system_mute()


def get_system_mute():
    try:
        if shutil.which("wpctl"):
            r = subprocess.run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                return "[MUTED]" in (r.stdout or "")
        if shutil.which("pactl"):
            r = subprocess.run(["pactl", "get-sink-mute", "@DEFAULT_SINK@"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                return "yes" in (r.stdout or "").lower()
        if shutil.which("amixer"):
            r = subprocess.run(["amixer", "get", "Master"], capture_output=True, text=True, timeout=2)
            if r.returncode == 0:
                return "[off]" in (r.stdout or "").lower()
    except Exception:
        pass
    return False


def set_system_mute(muted=None):
    try:
        arg = "toggle" if muted is None else ("1" if muted else "0")
        if shutil.which("wpctl"):
            r = subprocess.run(["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", arg], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return get_system_mute()
        if shutil.which("pactl"):
            p_arg = "toggle" if muted is None else ("1" if muted else "0")
            r = subprocess.run(["pactl", "set-sink-mute", "@DEFAULT_SINK@", p_arg], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return get_system_mute()
        if shutil.which("amixer"):
            a_arg = "toggle" if muted is None else ("mute" if muted else "unmute")
            r = subprocess.run(["amixer", "set", "Master", a_arg], capture_output=True, timeout=2)
            if r.returncode == 0:
                _bump_volume_seq()
                return get_system_mute()
    except Exception:
        pass
    return get_system_mute()


def _detect_wifi_status():
    if not shutil.which("nmcli"):
        has_wlan = os.path.isdir("/sys/class/net") and any(n.startswith(("wl", "wlan")) for n in os.listdir("/sys/class/net"))
        return {"available": has_wlan, "enabled": has_wlan}
    try:
        r_dev = subprocess.run(["nmcli", "-t", "-f", "TYPE", "device"], capture_output=True, text=True, timeout=2)
        has_wifi = any(ln.strip().lower() == "wifi" for ln in (r_dev.stdout or "").splitlines())
        r = subprocess.run(["nmcli", "radio", "wifi"], capture_output=True, text=True, timeout=2)
        enabled = (r.stdout or "").strip().lower() == "enabled"
        return {"available": has_wifi or enabled, "enabled": enabled}
    except Exception:
        return {"available": False, "enabled": False}


def _detect_bluetooth_status():
    if shutil.which("bluetoothctl"):
        try:
            r = subprocess.run(["bluetoothctl", "show"], capture_output=True, text=True, timeout=2)
            out = r.stdout or ""
            if "Controller " in out or "Powered:" in out:
                return {"available": True, "enabled": "Powered: yes" in out}
        except Exception:
            pass
    if shutil.which("rfkill"):
        try:
            r = subprocess.run(["rfkill", "list", "bluetooth"], capture_output=True, text=True, timeout=2)
            out = (r.stdout or "").lower()
            if "bluetooth" in out:
                blocked = ("soft blocked: yes" in out) or ("hard blocked: yes" in out)
                return {"available": True, "enabled": not blocked}
        except Exception:
            pass
    has_bt = os.path.isdir("/sys/class/bluetooth") and bool(os.listdir("/sys/class/bluetooth"))
    return {"available": has_bt, "enabled": has_bt}


def _scan_downloads_for_vpn_confs():
    found = []
    seen = set()
    search_dirs = [
        os.path.join(HOME, "Downloads"),
        os.path.join(HOME, "Desktop"),
        os.path.join(HOME, "Documents"),
        HOME,
    ]
    for sdir in search_dirs:
        if not os.path.isdir(sdir):
            continue
        try:
            for fn in os.listdir(sdir):
                if not fn.lower().endswith(".conf"):
                    continue
                fp = os.path.join(sdir, fn)
                if not os.path.isfile(fp) or fp in seen:
                    continue
                try:
                    txt = read_text(fp)[:2048]
                except Exception:
                    txt = ""
                if "[Interface]" in txt or "PrivateKey" in txt or "surfshark" in fn.lower() or "wg" in fn.lower():
                    seen.add(fp)
                    found.append({
                        "name": fn,
                        "path": fp,
                        "mtime": int(os.path.getmtime(fp)),
                    })
        except OSError:
            pass
    found.sort(key=lambda x: x.get("mtime", 0), reverse=True)
    return found[:12]


def _detect_surfshark_status():
    cli = shutil.which("surfshark-vpn")
    if cli:
        try:
            r = subprocess.run([cli, "status"], capture_output=True, text=True, timeout=2.5)
            out = (r.stdout or "").lower()
            connected = ("connected" in out) and ("not connected" not in out) and ("disconnected" not in out)
            return {"available": True, "enabled": connected, "method": "cli", "profileName": "Surfshark CLI"}
        except Exception:
            pass
    nm_has_vpn = False
    nm_active = False
    nm_profile = ""
    if shutil.which("nmcli"):
        try:
            r_all = subprocess.run(["nmcli", "-t", "-f", "NAME,TYPE", "connection", "show"], capture_output=True, text=True, timeout=2)
            conns = []
            for ln in (r_all.stdout or "").splitlines():
                parts = ln.split(":", 1)
                cname = parts[0].strip() if parts else ""
                ctype = parts[1].strip().lower() if len(parts) > 1 else ""
                if "surfshark" in cname.lower() or ctype in ("wireguard", "vpn"):
                    conns.append((cname, ctype))
            if conns:
                nm_has_vpn = True
                nm_profile = next((c[0] for c in conns if "surfshark" in c[0].lower()), conns[0][0])
                r_act = subprocess.run(["nmcli", "-t", "-f", "NAME,TYPE", "connection", "show", "--active"], capture_output=True, text=True, timeout=2)
                for ln in (r_act.stdout or "").splitlines():
                    parts = ln.split(":", 1)
                    cname = parts[0].strip() if parts else ""
                    ctype = parts[1].strip().lower() if len(parts) > 1 else ""
                    if "surfshark" in cname.lower() or ctype in ("wireguard", "vpn"):
                        nm_active = True
                        nm_profile = cname
                        break
                return {"available": True, "enabled": nm_active, "method": "nmcli", "profileName": nm_profile}
        except Exception:
            pass
    wg_confs = glob.glob("/etc/wireguard/*surfshark*.conf") + glob.glob("/etc/wireguard/*.conf")
    if wg_confs and shutil.which("wg-quick"):
        try:
            r_ip = subprocess.run(["ip", "link", "show"], capture_output=True, text=True, timeout=1.5)
            active = any(os.path.splitext(os.path.basename(c))[0] in (r_ip.stdout or "") for c in wg_confs)
            return {"available": True, "enabled": active, "method": "wg-quick", "profileName": os.path.splitext(os.path.basename(wg_confs[0]))[0]}
        except Exception:
            return {"available": True, "enabled": False, "method": "wg-quick", "profileName": os.path.splitext(os.path.basename(wg_confs[0]))[0]}
    gui_cmd = _find_flatpak_or_bin(["surfshark"], ["com.surfshark.Surfshark"])
    if not gui_cmd and os.path.isfile("/opt/Surfshark/surfshark"):
        gui_cmd = ["/opt/Surfshark/surfshark"]
    if gui_cmd:
        active = False
        try:
            r_ip = subprocess.run(["ip", "link", "show"], capture_output=True, text=True, timeout=1.5)
            out_ip = (r_ip.stdout or "").lower()
            active = ("tun0" in out_ip) or ("wg0" in out_ip) or ("surfshark" in out_ip) or ("nordlynx" in out_ip)
        except Exception:
            pass
        return {"available": True, "enabled": active, "method": "app-installed", "profileName": "Surfshark App"}
    return {"available": nm_has_vpn, "enabled": nm_active, "method": "none", "profileName": ""}


def _quick_controls_status():
    wifi = _detect_wifi_status()
    bt = _detect_bluetooth_status()
    vpn = _detect_surfshark_status()
    cfg = load_config()
    ui_cfg = cfg.get("ui") if isinstance(cfg.get("ui"), dict) else {}
    phud = ui_cfg.get("performanceHud") if isinstance(ui_cfg.get("performanceHud"), dict) else {}
    vol = get_system_volume()
    return {
        "muted": get_system_mute(),
        "volume": vol,
        "volumePct": int(round(vol * 100)),
        "volumeSeq": get_volume_event_seq(),
        "wifiAvailable": wifi["available"],
        "wifiEnabled": wifi["enabled"],
        "bluetoothAvailable": bt["available"],
        "bluetoothEnabled": bt["enabled"],
        "surfsharkAvailable": vpn["available"],
        "surfsharkEnabled": vpn["enabled"],
        "micMuted": _get_mic_mute(),
        "gameModeEnabled": _get_game_mode_status(),
        "nightLightEnabled": bool(_QUICK_TOGGLE_FLAGS.get("nightLight", False)),
        "stayAwakeEnabled": bool(_QUICK_TOGGLE_FLAGS.get("stayAwake", False)),
        "airplaneModeEnabled": bool(_QUICK_TOGGLE_FLAGS.get("airplaneMode", False)),
        "dndEnabled": bool(_QUICK_TOGGLE_FLAGS.get("dnd", False)),
        "touchpadEnabled": bool(_QUICK_TOGGLE_FLAGS.get("touchpadEnabled", True)),
        "brightness": int(_QUICK_TOGGLE_FLAGS.get("brightness", 85)),
        "fpsHudEnabled": bool(phud.get("enabled", False)),
    }


def _spawn_desktop_utility(candidates, label):
    for cmd in candidates:
        exe = cmd[0] if isinstance(cmd, (list, tuple)) else cmd
        resolved = shutil.which(exe)
        if not resolved:
            continue
        argv = [resolved] + (list(cmd[1:]) if isinstance(cmd, (list, tuple)) else [])
        try:
            subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            _minimize_launcher_window()
            return True, "Launched " + label
        except Exception:
            continue
    return False, label + " not found on this system"


def _perform_quick_action(action, req=None):
    act = str(action or "").strip().lower()
    req = req if isinstance(req, dict) else {}
    alias_map = {
        "toggle_mute": "mute",
        "toggle_mic_mute": "mic_mute",
        "toggle_game_mode": "game_mode",
        "toggle_night_light": "night_light",
        "toggle_stay_awake": "stay_awake",
        "toggle_airplane_mode": "airplane_mode",
        "toggle_dnd": "dnd",
        "toggle_touchpad": "touchpad",
        "toggle_wifi": "wifi",
        "toggle_bluetooth": "bluetooth",
        "toggle_surfshark": "surfshark",
    }
    act = alias_map.get(act, act)
    if act == "launch_tool":
        tool = str(req.get("tool") or "").strip().lower().replace("_", "-")
        tool_map = {
            "terminal": "console",
            "pc-settings": "pc-settings",
            "sysmon": "sysmon",
            "calculator": "calculator",
            "dolphin": "dolphin",
        }
        act = tool_map.get(tool, tool)
    elif act == "run_custom":
        act = "custom"
        if not req.get("command") and req.get("cmd"):
            req = dict(req, command=req.get("cmd"))
    if act == "mute":
        if "enabled" in req:
            set_system_mute(bool(req.get("enabled")))
        else:
            set_system_mute(None)
        st = _quick_controls_status()
        return True, ("Audio muted" if st["muted"] else "Audio unmuted"), st
    if act == "wifi":
        st_before = _detect_wifi_status()
        target = bool(req.get("enabled")) if "enabled" in req else (not st_before["enabled"])
        if shutil.which("nmcli"):
            subprocess.run(["nmcli", "radio", "wifi", "on" if target else "off"], capture_output=True, timeout=3)
        elif shutil.which("rfkill"):
            subprocess.run(["rfkill", "unblock" if target else "block", "wifi"], capture_output=True, timeout=3)
        st = _quick_controls_status()
        return True, ("Wi-Fi enabled" if st["wifiEnabled"] else "Wi-Fi disabled"), st
    if act == "bluetooth":
        st_before = _detect_bluetooth_status()
        target = bool(req.get("enabled")) if "enabled" in req else (not st_before["enabled"])
        if shutil.which("rfkill") and target:
            subprocess.run(["rfkill", "unblock", "bluetooth"], capture_output=True, timeout=2)
        if shutil.which("bluetoothctl"):
            subprocess.run(["bluetoothctl", "power", "on" if target else "off"], capture_output=True, timeout=3)
        elif shutil.which("rfkill"):
            subprocess.run(["rfkill", "unblock" if target else "block", "bluetooth"], capture_output=True, timeout=2)
        st = _quick_controls_status()
        return True, ("Bluetooth enabled" if st["bluetoothEnabled"] else "Bluetooth disabled"), st
    if act == "surfshark":
        st_before = _detect_surfshark_status()
        target = bool(req.get("enabled")) if "enabled" in req else (not st_before["enabled"])
        cli = shutil.which("surfshark-vpn")
        if cli:
            if target:
                proc = subprocess.Popen(
                    [cli, "attack"],
                    stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
                try:
                    if proc.stdin:
                        proc.stdin.write(b"1\n")
                        proc.stdin.flush()
                        proc.stdin.close()
                except Exception:
                    pass
            else:
                subprocess.Popen([cli, "down"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            time.sleep(0.35)
            st = _quick_controls_status()
            return True, ("Surfshark VPN quick-connecting in background…" if target else "Surfshark VPN disconnecting…"), st
        if shutil.which("nmcli"):
            try:
                r_all = subprocess.run(["nmcli", "-t", "-f", "NAME,TYPE", "connection", "show"], capture_output=True, text=True, timeout=2.5)
                conn = ""
                fallback_conn = ""
                for ln in (r_all.stdout or "").splitlines():
                    parts = ln.split(":", 1)
                    if not parts:
                        continue
                    cname = parts[0].strip()
                    ctype = parts[1].strip().lower() if len(parts) > 1 else ""
                    if "surfshark" in cname.lower():
                        conn = cname
                        break
                    if ctype in ("wireguard", "vpn") and not fallback_conn:
                        fallback_conn = cname
                conn = conn or fallback_conn
                if conn:
                    r_up = subprocess.run(["nmcli", "connection", "up" if target else "down", conn], capture_output=True, text=True, timeout=8)
                    st = _quick_controls_status()
                    if r_up.returncode == 0:
                        return True, (("Connected VPN: " + conn) if target else ("Disconnected VPN: " + conn)), st
                    err_nm = (r_up.stderr or r_up.stdout or "NetworkManager VPN toggle failed").strip()[:160]
                    return False, err_nm, st
            except Exception as e:
                log("Surfshark nmcli toggle error:", e)
        wg_confs = glob.glob("/etc/wireguard/*surfshark*.conf") + glob.glob("/etc/wireguard/*.conf")
        if wg_confs and shutil.which("wg-quick"):
            conf_name = os.path.splitext(os.path.basename(wg_confs[0]))[0]
            cmd_wg = (["pkexec", "wg-quick", "up" if target else "down", conf_name] if shutil.which("pkexec") else ["wg-quick", "up" if target else "down", conf_name])
            r_wg = subprocess.run(cmd_wg, capture_output=True, text=True, timeout=10)
            st = _quick_controls_status()
            if r_wg.returncode == 0:
                return True, (("Connected WireGuard: " + conf_name) if target else ("Disconnected WireGuard: " + conf_name)), st
        st = _quick_controls_status()
        st["needsWireguardImport"] = True
        st["detectedConfs"] = _scan_downloads_for_vpn_confs()
        return False, "No KDE NetworkManager VPN profile found — use Guided Setup or Auto-Scan ~/Downloads for a WireGuard .conf file.", st
    if act == "sysmon":
        ok, msg = _spawn_desktop_utility(
            ["plasma-systemmonitor", "gnome-system-monitor", "ksysguard", "xfce4-taskmanager", "missioncenter", ["konsole", "-e", "btop"], ["konsole", "-e", "htop"]],
            "System Monitor",
        )
        return ok, msg, _quick_controls_status()
    if act == "console":
        ok, msg = _spawn_desktop_utility(
            ["konsole", "kitty", "alacritty", "gnome-terminal", "wezterm", "xfce4-terminal", "xterm"],
            "Terminal Console",
        )
        return ok, msg, _quick_controls_status()
    if act == "calculator":
        ok, msg = _spawn_desktop_utility(
            ["kcalc", "gnome-calculator", "galculator", "qalculate-gtk", "speedcrunch", "xcalc"],
            "Calculator",
        )
        return ok, msg, _quick_controls_status()
    if act == "dolphin":
        ok, msg = _spawn_desktop_utility(
            ["dolphin", "nautilus", "thunar", "nemo", "pcmanfm", "pcmanfm-qt"],
            "Dolphin File Manager",
        )
        return ok, msg, _quick_controls_status()
    if act == "pc-settings":
        ok, msg = _spawn_desktop_utility(
            ["systemsettings", "systemsettings5", "gnome-control-center", "xfce4-settings-manager", "lxqt-config"],
            "PC Settings",
        )
        return ok, msg, _quick_controls_status()
    if act == "custom":
        raw_cmd = str(req.get("command") or "").strip()
        if not raw_cmd:
            return False, "No command configured for tile", _quick_controls_status()
        try:
            argv = shlex.split(raw_cmd)
        except ValueError:
            return False, "Invalid command syntax", _quick_controls_status()
        if not argv:
            return False, "Empty command", _quick_controls_status()
        resolved = shutil.which(argv[0]) or (argv[0] if os.path.isabs(argv[0]) and os.path.isfile(argv[0]) else None)
        if not resolved:
            return False, "Command not found: " + argv[0], _quick_controls_status()
        argv[0] = resolved
        try:
            subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            _minimize_launcher_window()
            return True, "Launched " + (req.get("label") or os.path.basename(resolved)), _quick_controls_status()
        except Exception as e:
            return False, str(e), _quick_controls_status()
    if act == "mic_mute":
        cur_m = _get_mic_mute()
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_m)
        _set_mic_mute(target)
        st = _quick_controls_status()
        return True, ("Microphone muted" if st["micMuted"] else "Microphone live"), st
    if act == "game_mode":
        st_cur = _get_game_mode_status()
        target = bool(req.get("enabled")) if "enabled" in req else (not st_cur)
        _set_game_mode(target)
        st = _quick_controls_status()
        return True, ("Game Mode performance profile ON" if st["gameModeEnabled"] else "Balanced power profile"), st
    if act == "night_light":
        cur_nl = bool(_QUICK_TOGGLE_FLAGS.get("nightLight", False))
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_nl)
        _set_night_light(target)
        st = _quick_controls_status()
        return True, ("Night Light ON" if st["nightLightEnabled"] else "Night Light OFF"), st
    if act == "stay_awake":
        cur_sa = bool(_QUICK_TOGGLE_FLAGS.get("stayAwake", False))
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_sa)
        _set_stay_awake(target)
        st = _quick_controls_status()
        return True, ("Stay Awake ON (sleep inhibited)" if st["stayAwakeEnabled"] else "Stay Awake OFF"), st
    if act == "airplane_mode":
        cur_ap = bool(_QUICK_TOGGLE_FLAGS.get("airplaneMode", False))
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_ap)
        _set_airplane_mode(target)
        st = _quick_controls_status()
        return True, ("Airplane Mode ON" if st["airplaneModeEnabled"] else "Airplane Mode OFF"), st
    if act == "dnd":
        cur_dnd = bool(_QUICK_TOGGLE_FLAGS.get("dnd", False))
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_dnd)
        _QUICK_TOGGLE_FLAGS["dnd"] = target
        st = _quick_controls_status()
        return True, ("Do Not Disturb ON" if target else "Do Not Disturb OFF"), st
    if act == "touchpad":
        cur_tp = bool(_QUICK_TOGGLE_FLAGS.get("touchpadEnabled", True))
        target = bool(req.get("enabled")) if "enabled" in req else (not cur_tp)
        _set_touchpad_enabled(target)
        st = _quick_controls_status()
        return True, ("Touchpad enabled" if st["touchpadEnabled"] else "Touchpad disabled"), st
    if act in ("brightness_up", "brightness_down"):
        delta = 10 if act == "brightness_up" else -10
        pct = _adjust_screen_brightness(delta)
        st = _quick_controls_status()
        return True, ("Brightness %d%%" % pct), st
    if act == "screenshot":
        delay_ms = 0
        try:
            delay_ms = max(0, min(2000, int(req.get("delayMs") or 0)))
        except (TypeError, ValueError):
            delay_ms = 0
        ok, msg, shot_path = _take_screenshot(delay_ms=delay_ms)
        st = _quick_controls_status()
        if shot_path:
            st["screenshotPath"] = shot_path
        return ok, msg, st
    return False, "Unknown quick action", _quick_controls_status()


def _take_screenshot(delay_ms=0):
    if delay_ms > 0:
        time.sleep(min(2.0, float(delay_ms) / 1000.0))
    pics_dir = os.path.join(_xdg_dir("PICTURES", "Pictures"), "Screenshots")
    try:
        os.makedirs(pics_dir, exist_ok=True)
    except OSError as e:
        return False, "Could not create Screenshots folder: %s" % e, ""
    ts = time.strftime("%Y%m%d-%H%M%S")
    out_path = os.path.join(pics_dir, "buildslate-%s.png" % ts)
    candidates = [
        ("spectacle", ["spectacle", "-b", "-n", "-f", "-o", out_path]),
        ("grim", ["grim", out_path]),
        ("scrot", ["scrot", out_path]),
        ("import", ["import", "-window", "root", out_path]),
        ("gnome-screenshot", ["gnome-screenshot", "-f", out_path]),
    ]
    for bin_name, argv in candidates:
        resolved = shutil.which(bin_name)
        if not resolved:
            continue
        cmd = [resolved] + argv[1:]
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
            if r.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
                return True, "Screenshot saved: %s" % os.path.basename(out_path), out_path
        except Exception:
            continue
    return False, "No screenshot tool available (install spectacle or grim)", ""


_QUICK_TOGGLE_FLAGS = {
    "nightLight": False,
    "stayAwake": False,
    "airplaneMode": False,
    "dnd": False,
    "touchpadEnabled": True,
    "gameMode": False,
    "brightness": 85,
}


def _get_mic_mute():
    try:
        if shutil.which("wpctl"):
            r = subprocess.run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SOURCE@"], capture_output=True, text=True, timeout=1.5)
            return "[MUTED]" in (r.stdout or "")
        if shutil.which("pactl"):
            r = subprocess.run(["pactl", "get-source-mute", "@DEFAULT_SOURCE@"], capture_output=True, text=True, timeout=1.5)
            return "yes" in (r.stdout or "").lower()
    except Exception:
        pass
    return False


def _set_mic_mute(muted):
    try:
        arg = "1" if muted else "0"
        if shutil.which("wpctl"):
            subprocess.run(["wpctl", "set-mute", "@DEFAULT_AUDIO_SOURCE@", arg], capture_output=True, timeout=1.5)
        elif shutil.which("pactl"):
            subprocess.run(["pactl", "set-source-mute", "@DEFAULT_SOURCE@", arg], capture_output=True, timeout=1.5)
    except Exception:
        pass


def _get_game_mode_status():
    if shutil.which("powerprofilesctl"):
        try:
            r = subprocess.run(["powerprofilesctl", "get"], capture_output=True, text=True, timeout=1.5)
            return (r.stdout or "").strip().lower() == "performance"
        except Exception:
            pass
    return bool(_QUICK_TOGGLE_FLAGS.get("gameMode", False))


def _set_game_mode(enabled):
    _QUICK_TOGGLE_FLAGS["gameMode"] = bool(enabled)
    if shutil.which("powerprofilesctl"):
        try:
            subprocess.run(["powerprofilesctl", "set", "performance" if enabled else "balanced"], capture_output=True, timeout=2)
        except Exception:
            pass


def _set_night_light(enabled):
    _QUICK_TOGGLE_FLAGS["nightLight"] = bool(enabled)
    if DRY_LAUNCH:
        return
    try:
        qdb = shutil.which("qdbus6") or shutil.which("qdbus")
        if qdb:
            subprocess.Popen([qdb, "org.kde.KWin", "/org/kde/KWin/NightLight", "org.kde.KWin.NightLight.toggle"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except Exception:
        pass


def _set_stay_awake(enabled):
    _QUICK_TOGGLE_FLAGS["stayAwake"] = bool(enabled)
    if DRY_LAUNCH:
        return
    try:
        if shutil.which("xset"):
            subprocess.run(["xset", "s", "off" if enabled else "on", "-dpms" if enabled else "+dpms"], capture_output=True, timeout=1.5)
    except Exception:
        pass


def _set_airplane_mode(enabled):
    _QUICK_TOGGLE_FLAGS["airplaneMode"] = bool(enabled)
    if DRY_LAUNCH:
        return
    try:
        if shutil.which("nmcli"):
            subprocess.run(["nmcli", "radio", "all", "off" if enabled else "on"], capture_output=True, timeout=2.5)
        elif shutil.which("rfkill"):
            subprocess.run(["rfkill", "block" if enabled else "unblock", "all"], capture_output=True, timeout=2.5)
    except Exception:
        pass


def _set_touchpad_enabled(enabled):
    _QUICK_TOGGLE_FLAGS["touchpadEnabled"] = bool(enabled)
    if DRY_LAUNCH:
        return
    try:
        if shutil.which("xinput"):
            r = subprocess.run(["xinput", "list", "--name-only"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                if "touchpad" in ln.lower():
                    subprocess.run(["xinput", "enable" if enabled else "disable", ln.strip()], capture_output=True, timeout=1.5)
    except Exception:
        pass


def _adjust_screen_brightness(delta):
    cur = int(_QUICK_TOGGLE_FLAGS.get("brightness", 85))
    nxt = max(10, min(100, cur + int(delta)))
    _QUICK_TOGGLE_FLAGS["brightness"] = nxt
    if not DRY_LAUNCH and shutil.which("brightnessctl"):
        try:
            subprocess.run(["brightnessctl", "set", "%d%%" % nxt], capture_output=True, timeout=1.5)
        except Exception:
            pass
    return nxt


_AUDIO_STREAM_DENY = {
    "plasmashell", "plasma", "kwin", "kwin_wayland", "kwin_x11",
    "pipewire", "wireplumber", "xdg-desktop-portal", "xdg-desktop-portal-kde",
    "speech-dispatcher", "speech-dispatcher-dummy", "libcanberra",
    "system settings", "notification", "kded5", "kded6",
}

_FRIENDLY_AUDIO_MAP = {
    "firefox": "Firefox",
    "firefox-esr": "Firefox",
    "chrome": "Google Chrome",
    "chromium": "Chromium",
    "chromium-browser": "Chromium",
    "brave": "Brave Browser",
    "brave-browser": "Brave Browser",
    "discord": "Discord",
    "vesktop": "Vesktop",
    "spotify": "Spotify",
    "easyeffects": "Easy Effects",
    "easy effects": "Easy Effects",
    "vlc": "VLC Media Player",
    "mpv": "MPV Player",
    "steam": "Steam",
    "steamwebhelper": "Steam",
    "obs": "OBS Studio",
    "chiaki-ng": "Chiaki-ng (PS Remote Play)",
    "chiaki": "Chiaki (PS Remote Play)",
    "greenlight": "Greenlight (Xbox)",
    "moonlight": "Moonlight",
    "retroarch": "RetroArch",
    "dolphin": "Dolphin",
    "dolphin-emu": "Dolphin Emulator",
    "pcsx2": "PCSX2",
    "rpcs3": "RPCS3",
    "wine64": "Windows Game (Wine)",
    "wine64-preloader": "Windows Game (Proton)",
}


def _list_app_audio_streams():
    """List active per-application PipeWire/PulseAudio sink-inputs, excluding desktop shell noise."""
    streams = []
    if not shutil.which("pactl"):
        return streams
    try:
        cfg = load_config()
        ui_cfg = cfg.get("ui") if isinstance(cfg.get("ui"), dict) else {}
        aliases = ui_cfg.get("audioAppAliases") if isinstance(ui_cfg.get("audioAppAliases"), dict) else {}
        r = subprocess.run(["pactl", "list", "sink-inputs"], capture_output=True, text=True, timeout=2.0)
        if r.returncode != 0:
            return streams
        blocks = re.split(r"(?m)^Sink Input #", r.stdout or "")
        seen_keys = set()
        for blk in blocks[1:]:
            lines = blk.splitlines()
            if not lines:
                continue
            sid = lines[0].strip()
            if not sid.isdigit():
                continue
            muted = False
            vol_pct = 100
            app_name = ""
            binary = ""
            icon_name = ""
            node_name = ""
            media_role = ""
            pid_s = ""
            media_name = ""
            for ln in lines[1:]:
                ls = ln.strip()
                if ls.startswith("Mute:"):
                    muted = "yes" in ls.lower()
                elif ls.startswith("Volume:"):
                    m_vol = re.search(r"(\d+)%", ls)
                    if m_vol:
                        vol_pct = max(0, min(150, int(m_vol.group(1))))
                elif "application.name =" in ls:
                    m = re.search(r'application\.name\s*=\s*"([^"]+)"', ls)
                    if m:
                        app_name = m.group(1)
                elif "application.process.binary =" in ls:
                    m = re.search(r'application\.process\.binary\s*=\s*"([^"]+)"', ls)
                    if m:
                        binary = m.group(1)
                elif "application.icon_name =" in ls:
                    m = re.search(r'application\.icon_name\s*=\s*"([^"]+)"', ls)
                    if m:
                        icon_name = m.group(1)
                elif "node.name =" in ls:
                    m = re.search(r'node\.name\s*=\s*"([^"]+)"', ls)
                    if m:
                        node_name = m.group(1)
                elif "media.role =" in ls:
                    m = re.search(r'media\.role\s*=\s*"([^"]+)"', ls)
                    if m:
                        media_role = m.group(1)
                elif "application.process.id =" in ls:
                    m = re.search(r'application\.process\.id\s*=\s*"([^"]+)"', ls)
                    if m:
                        pid_s = m.group(1)
                elif "media.name =" in ls:
                    m = re.search(r'media\.name\s*=\s*"([^"]+)"', ls)
                    if m:
                        media_name = m.group(1)
            bin_base = os.path.basename(binary).strip().lower() if binary else ""
            proc_comm = ""
            if pid_s.isdigit():
                try:
                    with open("/proc/%s/comm" % pid_s, "r", encoding="utf-8", errors="replace") as cf:
                        proc_comm = cf.read().strip().lower()
                except OSError:
                    pass
            app_low = app_name.strip().lower()
            icon_low = icon_name.strip().lower()
            node_low = node_name.strip().lower()
            role_low = media_role.strip().lower()
            media_low = media_name.strip().lower()
            blob = " ".join((app_low, bin_base, proc_comm, icon_low, node_low, media_low))
            if (
                role_low in ("event", "notification", "test", "filter")
                or app_low in _AUDIO_STREAM_DENY
                or bin_base in _AUDIO_STREAM_DENY
                or proc_comm in _AUDIO_STREAM_DENY
                or app_low in ("plasma", "plasma pa", "plasma-pa", "system sounds", "notification sounds", "desktop")
                or proc_comm == "plasmashell"
                or "plasmashell" in blob
                or "plasma-pa" in blob
                or "plasma pa" in blob
                or "libcanberra" in blob
                or "kwin" in blob
                or "xdg-desktop-portal" in blob
                or "notification sounds" in blob
                or "system sounds" in blob
            ):
                continue
            app_key = re.sub(r"[^a-z0-9._-]+", "-", (bin_base or proc_comm or app_low or sid)).strip("-") or sid
            if app_key in seen_keys:
                continue
            seen_keys.add(app_key)
            raw_lbl = app_name or bin_base or proc_comm or media_name or ("Stream #" + sid)
            custom_alias = str(aliases.get(app_key) or aliases.get(app_low) or "").strip()
            friendly = (
                custom_alias
                or _FRIENDLY_AUDIO_MAP.get(bin_base)
                or _FRIENDLY_AUDIO_MAP.get(proc_comm)
                or _FRIENDLY_AUDIO_MAP.get(app_low)
                or (media_name if (bin_base.startswith("wine") and media_name and media_name.lower() not in ("audio stream", "playback")) else "")
                or raw_lbl
            )
            streams.append({
                "id": sid,
                "appKey": app_key,
                "name": friendly,
                "rawName": raw_lbl,
                "binary": bin_base or proc_comm or binary,
                "pid": int(pid_s) if pid_s.isdigit() else 0,
                "volume": round(max(0.0, min(1.5, vol_pct / 100.0)), 2),
                "volumePct": min(150, vol_pct),
                "muted": muted,
            })
    except Exception:
        pass
    return streams


def _set_app_audio_stream(stream_id, volume=None, muted=None):
    sid = str(stream_id or "").strip()
    if not sid.isdigit():
        return False, "Invalid audio stream id"
    if not shutil.which("pactl"):
        return False, "pactl not available"
    try:
        if volume is not None:
            raw_v = float(volume)
            pct = int(round(raw_v * 100.0)) if raw_v <= 1.5 else int(round(raw_v))
            pct = max(0, min(150, pct))
            subprocess.run(["pactl", "set-sink-input-volume", sid, "%d%%" % pct], capture_output=True, timeout=1.5)
            # If user raises volume above 0 without explicitly requesting mute, ensure stream is unmuted
            if pct > 0 and muted is None:
                subprocess.run(["pactl", "set-sink-input-mute", sid, "0"], capture_output=True, timeout=1.5)
        if muted is not None:
            subprocess.run(["pactl", "set-sink-input-mute", sid, "1" if muted else "0"], capture_output=True, timeout=1.5)
        return True, "Updated stream audio"
    except Exception as e:
        return False, str(e)


_PREV_CPU_STAT = None


def _mangohud_live_dir():
    rt = os.environ.get("XDG_RUNTIME_DIR") or "/tmp"
    return os.path.join(rt, "buildslate-de", "mh-live")


def _cleanup_mangohud_live_logs(max_age_s=0.0):
    d = _mangohud_live_dir()
    if not os.path.isdir(d):
        return
    now = time.time()
    try:
        for fn in os.listdir(d):
            if not fn.endswith(".csv"):
                continue
            fp = os.path.join(d, fn)
            try:
                if max_age_s <= 0.0 or (now - os.path.getmtime(fp)) > max_age_s:
                    os.unlink(fp)
            except OSError:
                pass
    except OSError:
        pass


_MH_IGNORE_PREFIXES = ("steamwebhelper", "steam.", "steam_", "buildslate", "xdg-", "zenity", "pressure-vessel", "reaper")


def _parse_mangohud_csv_sample(fp):
    """Parse the latest valid FPS & frametime sample from a MangoHud CSV using its column header."""
    with open(fp, "rb") as f:
        head = f.read(1024).decode("utf-8", "ignore")
        f.seek(0, os.SEEK_END)
        sz = f.tell()
        f.seek(max(0, sz - 1024), os.SEEK_SET)
        tail = f.read().decode("utf-8", "ignore")

    fps_idx = None
    ft_idx = None
    for ln in head.splitlines():
        low = ln.strip().lower()
        if not low:
            continue
        cols = [c.strip() for c in low.split(",")]
        if "fps" in cols or "frametime" in cols:
            if "fps" in cols:
                fps_idx = cols.index("fps")
            if "frametime" in cols:
                ft_idx = cols.index("frametime")
            break
    if fps_idx is None:
        fps_idx = 0
    if ft_idx is None and fps_idx == 0:
        ft_idx = 1

    for ln in reversed(tail.splitlines()):
        s = ln.strip()
        if not s:
            continue
        low_s = s.lower()
        if "fps" in low_s or "frametime" in low_s or "elapsed" in low_s:
            continue
        cols = [c.strip() for c in s.split(",")]
        fps_v = None
        ft_v = None
        if fps_idx is not None and fps_idx < len(cols):
            try:
                cand_fps = float(cols[fps_idx])
                if 0.5 <= cand_fps <= 2000.0:
                    fps_v = cand_fps
            except ValueError:
                fps_v = None
        if ft_idx is not None and ft_idx < len(cols):
            try:
                cand_ft = float(cols[ft_idx])
                if 0.1 <= cand_ft <= 2000.0:
                    ft_v = cand_ft
            except ValueError:
                ft_v = None
        if fps_v is None and ft_v is not None and ft_v > 0:
            fps_v = 1000.0 / ft_v
        if fps_v is not None and 0.5 <= fps_v <= 2000.0:
            return round(fps_v, 1), round(ft_v if ft_v is not None else (1000.0 / fps_v), 1)
    return None, None


def _read_live_fps_telemetry(running_now):
    """Read live FPS & frametime from MangoHud tmpfs CSV logs or gamescope stats when fresh."""
    now = time.time()
    if not running_now:
        _cleanup_mangohud_live_logs(max_age_s=6.0)

    # 1. Check MangoHud tmpfs live CSV (written when games/apps run under mangohud with autostart_log)
    mh_dir = _mangohud_live_dir()
    if os.path.isdir(mh_dir):
        candidates = []
        try:
            for fn in os.listdir(mh_dir):
                low_fn = fn.lower()
                if not low_fn.endswith(".csv") or low_fn.endswith("_summary.csv"):
                    continue
                if any(low_fn.startswith(pfx) for pfx in _MH_IGNORE_PREFIXES):
                    continue
                fp = os.path.join(mh_dir, fn)
                try:
                    mt = os.path.getmtime(fp)
                    if (now - mt) <= 4.5:
                        candidates.append((mt, fp))
                except OSError:
                    continue
        except OSError:
            pass
        candidates.sort(reverse=True)
        for _mt, fp in candidates:
            try:
                fps_v, ft_v = _parse_mangohud_csv_sample(fp)
                if fps_v is not None:
                    return fps_v, ft_v
            except OSError:
                continue

    # 2. Check optional Gamescope stats file if configured
    for cand in (
        os.environ.get("GAMESCOPE_STATS_PATH") or "",
        os.path.join(os.environ.get("XDG_RUNTIME_DIR") or "/tmp", "buildslate-de", "fps.txt"),
    ):
        if not cand or not os.path.isfile(cand):
            continue
        try:
            if (now - os.path.getmtime(cand)) > 3.0:
                continue
            txt = read_text(cand).strip()
            m = re.search(r"(?:fps[:=\s]+)?([0-9]+(?:\.[0-9]+)?)", txt, re.I)
            if m:
                fps_v = float(m.group(1))
                if 0.5 <= fps_v <= 2000.0:
                    return round(fps_v, 1), round(1000.0 / fps_v, 1)
        except Exception:
            pass

    return None, None


def _read_performance_telemetry():
    global _PREV_CPU_STAT
    cpu_pct = 0.0
    try:
        with open("/proc/stat", "r") as f:
            parts = [int(x) for x in f.readline().split()[1:9]]
        idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
        total = sum(parts)
        if _PREV_CPU_STAT is not None:
            dt = total - _PREV_CPU_STAT[0]
            di = idle - _PREV_CPU_STAT[1]
            if dt > 0:
                cpu_pct = max(0.0, min(100.0, 100.0 * (1.0 - float(di) / float(dt))))
        _PREV_CPU_STAT = (total, idle)
    except Exception:
        pass

    ram_used_gb, ram_total_gb = 0.0, 0.0
    try:
        mem = {}
        with open("/proc/meminfo", "r") as f:
            for ln in f:
                k, _, rest = ln.partition(":")
                if k in ("MemTotal", "MemAvailable"):
                    mem[k] = int(rest.strip().split()[0])
        tot_kb = mem.get("MemTotal", 0)
        avail_kb = mem.get("MemAvailable", 0)
        if tot_kb > 0:
            ram_total_gb = round(tot_kb / 1048576.0, 1)
            ram_used_gb = round(max(0, tot_kb - avail_kb) / 1048576.0, 1)
    except Exception:
        pass

    cpu_temp_c = 0.0
    gpu_temp_c = 0.0
    gpu_pct = 0.0
    vram_used_mb = 0
    vram_total_mb = 0
    try:
        for hw in sorted(glob.glob("/sys/class/hwmon/hwmon*")):
            name_p = os.path.join(hw, "name")
            hname = read_text(name_p).strip().lower() if os.path.isfile(name_p) else ""
            t_p = os.path.join(hw, "temp1_input")
            if os.path.isfile(t_p):
                tv = int(read_text(t_p).strip() or 0) / 1000.0
                if tv > 5 and tv < 130:
                    if any(k in hname for k in ("k10temp", "coretemp", "zenpower", "cpu", "acpitz")) and cpu_temp_c == 0:
                        cpu_temp_c = round(tv, 1)
                    elif any(k in hname for k in ("amdgpu", "nouveau", "nvidia", "i915", "xe", "gpu")) and gpu_temp_c == 0:
                        gpu_temp_c = round(tv, 1)
        for card in sorted(glob.glob("/sys/class/drm/card*/device")):
            busy_p = os.path.join(card, "gpu_busy_percent")
            if os.path.isfile(busy_p):
                try:
                    val = float(read_text(busy_p).strip() or 0)
                    if val > gpu_pct:
                        gpu_pct = val
                except Exception:
                    pass
            else:
                # Intel i915/xe fallback via current vs max GT frequency ratio
                cur_f = os.path.join(os.path.dirname(card), "gt_cur_freq_mhz")
                max_f = os.path.join(os.path.dirname(card), "gt_max_freq_mhz")
                if os.path.isfile(cur_f) and os.path.isfile(max_f):
                    try:
                        cf = float(read_text(cur_f).strip() or 0)
                        mf = float(read_text(max_f).strip() or 0)
                        if mf > 0 and cf > 0:
                            est = max(0.0, min(100.0, round((cf / mf) * 100.0, 1)))
                            if est > gpu_pct:
                                gpu_pct = est
                    except Exception:
                        pass
            vu = os.path.join(card, "mem_info_vram_used")
            vt = os.path.join(card, "mem_info_vram_total")
            if os.path.isfile(vu) and os.path.isfile(vt):
                try:
                    u_mb = int(int(read_text(vu).strip() or 0) / 1048576)
                    t_mb = int(int(read_text(vt).strip() or 0) / 1048576)
                    if t_mb > vram_total_mb:
                        vram_used_mb = u_mb
                        vram_total_mb = t_mb
                except Exception:
                    pass
            # Also read GPU hwmon temp directly from DRM card
            if gpu_temp_c == 0:
                for hw_t in sorted(glob.glob(os.path.join(card, "hwmon", "hwmon*", "temp*_input"))):
                    try:
                        tv = int(read_text(hw_t).strip() or 0) / 1000.0
                        if 5 < tv < 130:
                            gpu_temp_c = round(tv, 1)
                            break
                    except Exception:
                        pass
    except Exception:
        pass

    if shutil.which("nvidia-smi"):
        try:
            r = subprocess.run(
                ["nvidia-smi", "--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=1.2,
            )
            if r.returncode == 0 and r.stdout.strip():
                cols = [c.strip() for c in r.stdout.strip().splitlines()[0].split(",")]
                if len(cols) >= 4:
                    nv_pct = float(cols[0])
                    if nv_pct >= gpu_pct:
                        gpu_pct = nv_pct
                    if gpu_temp_c == 0 or float(cols[1]) > 0:
                        gpu_temp_c = float(cols[1])
                    vram_used_mb = int(float(cols[2]))
                    vram_total_mb = int(float(cols[3]))
        except Exception:
            pass

    cfg = load_config()
    ui_cfg = cfg.get("ui") if isinstance(cfg.get("ui"), dict) else {}
    phud = ui_cfg.get("performanceHud") if isinstance(ui_cfg.get("performanceHud"), dict) else {}
    ram_pct = round((ram_used_gb / ram_total_gb) * 100.0, 1) if ram_total_gb > 0 else 0.0
    mh_installed = bool(shutil.which("mangohud"))
    running_now = _has_active_launch_session()
    active_title = ""
    if running_now:
        with _active_lock:
            if _ACTIVE_RUNS:
                last_run = _ACTIVE_RUNS[-1]
                active_title = str(last_run.get("title") or "") if isinstance(last_run, dict) else ""
    live_fps, live_ft = _read_live_fps_telemetry(running_now)
    return {
        "ok": True,
        "fps": live_fps,
        "frametimeMs": live_ft,
        "cpuPct": round(cpu_pct, 1),
        "cpuPercent": round(cpu_pct, 1),
        "cpuTempC": cpu_temp_c,
        "gpuPct": round(gpu_pct, 1),
        "gpuPercent": round(gpu_pct, 1),
        "gpuTempC": gpu_temp_c,
        "vramUsedMb": vram_used_mb,
        "vramTotalMb": vram_total_mb,
        "ramUsedGb": ram_used_gb,
        "ramTotalGb": ram_total_gb,
        "ramPct": ram_pct,
        "mangohudAvailable": mh_installed,
        "mangohudInstalled": mh_installed,
        "mangohudEnabled": phud.get("mangohud", True) is not False,
        "hudEnabled": bool(phud.get("enabled", False)),
        "hudPosition": str(phud.get("position") or "top-right"),
        "hudLevel": str(phud.get("level") or "compact"),
        "nativeOverlayActive": bool(_OVERLAY_HOST_PROC is not None and _OVERLAY_HOST_PROC.poll() is None),
        "nativeOverlayBackend": str(_OVERLAY_HOST_BACKEND or "none"),
        "nativeOverlayLayerShell": bool(
            _OVERLAY_HOST_PROC is not None
            and _OVERLAY_HOST_PROC.poll() is None
            and "layer-shell" in str(_OVERLAY_HOST_BACKEND or "")
        ),
        "guideLayerActive": bool(_OVERLAY_GUIDE_LAYER and _OVERLAY_HOST_PROC is not None and _OVERLAY_HOST_PROC.poll() is None),
        "guideLayerConfigured": bool(_OVERLAY_GUIDE_LAYER),
        "runningGame": running_now,
        "activeGame": active_title,
    }


def _list_proton_tools(root=None):
    tools = [{"id": "auto", "name": "Auto (Steam / Runner Default)", "label": "Auto (Steam / Runner Default)", "source": "default"}]
    seen = {"auto"}
    resolved_root = root or find_steam_root()
    compat_dirs = [
        os.path.join(HOME, ".steam/root/compatibilitytools.d"),
        os.path.join(HOME, ".local/share/Steam/compatibilitytools.d"),
        os.path.join(HOME, ".var/app/com.valvesoftware.Steam/.local/share/Steam/compatibilitytools.d"),
    ]
    if resolved_root:
        compat_dirs.append(os.path.join(resolved_root, "compatibilitytools.d"))
    for cd in compat_dirs:
        if not os.path.isdir(cd):
            continue
        for entry in sorted(os.listdir(cd), reverse=True):
            full = os.path.join(cd, entry)
            if not os.path.isdir(full):
                continue
            if entry in seen:
                continue
            seen.add(entry)
            tools.append({"id": entry, "name": entry, "label": entry, "source": "custom"})

    # Built-in Steam Proton versions in steamapps/common
    for lp in steam_library_paths(resolved_root):
        comm = os.path.join(lp, "steamapps", "common")
        if not os.path.isdir(comm):
            continue
        for entry in sorted(os.listdir(comm), reverse=True):
            if not entry.lower().startswith("proton"):
                continue
            slug = entry.lower().replace(" ", "_").replace("-", "_").replace(".", "")
            if "experimental" in entry.lower():
                tid = "proton_experimental"
            elif "hotfix" in entry.lower():
                tid = "proton_hotfix"
            else:
                m = re.search(r"(\d+)(?:\.(\d+))?", entry)
                tid = ("proton_" + m.group(1)) if m else slug
            if tid in seen:
                continue
            seen.add(tid)
            tools.append({"id": tid, "name": entry, "label": entry, "source": "steam"})

    # Provide standard Steam Proton presets if local scan found only Auto
    for tid, lbl in (
        ("proton_experimental", "Proton Experimental"),
        ("proton_9", "Proton 9.0"),
        ("proton_8", "Proton 8.0"),
        ("proton_hotfix", "Proton Hotfix"),
    ):
        if tid not in seen:
            seen.add(tid)
            tools.append({"id": tid, "name": lbl, "label": lbl, "source": "steam"})
    return tools


def _write_steam_compat_mapping(appid, tool_id, root=None):
    aid_s = str(appid or "").strip()
    if not aid_s.isdigit():
        return False
    resolved_root = root or find_steam_root()
    if not resolved_root:
        return False
    vdf_path = os.path.join(resolved_root, "config", "config.vdf")
    if not os.path.isfile(vdf_path):
        return False
    try:
        txt = read_text(vdf_path)
        entry_block = (
            '\t\t\t\t\t"%s"\n'
            '\t\t\t\t\t{\n'
            '\t\t\t\t\t\t"name"\t\t"%s"\n'
            '\t\t\t\t\t\t"config"\t\t""\n'
            '\t\t\t\t\t\t"priority"\t\t"250"\n'
            '\t\t\t\t\t}\n'
        ) % (aid_s, "" if tool_id == "auto" else tool_id)
        pat_existing = re.compile(r'([ \t]*"' + re.escape(aid_s) + r'"\s*\{[^{}]*\}\s*)', re.S)
        m_map = re.search(r'"CompatToolMapping"\s*\{', txt)
        if not m_map:
            return False
        start_idx = m_map.end()
        # Find matching brace for CompatToolMapping
        depth = 1
        pos = start_idx
        while pos < len(txt) and depth > 0:
            ch = txt[pos]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            pos += 1
        if depth != 0:
            return False
        inner = txt[start_idx:pos - 1]
        if pat_existing.search(inner):
            new_inner = pat_existing.sub("" if tool_id == "auto" else entry_block, inner, count=1)
        elif tool_id != "auto":
            new_inner = "\n" + entry_block + inner
        else:
            new_inner = inner
        new_txt = txt[:start_idx] + new_inner + txt[pos - 1:]
        with open(vdf_path, "w", encoding="utf-8") as f:
            f.write(new_txt)
        return True
    except Exception as e:
        log("CompatToolMapping write failed:", e)
        return False


def _perform_power_action(action, target_session="plasma"):
    raw_act = str(action or "").strip().lower()
    alias_map = {
        "lock": "lock",
        "lock_screen": "lock",
        "suspend": "suspend",
        "sleep": "suspend",
        "logout": "logout",
        "log_out": "logout",
        "switch_session": "switch_session",
        "switch_desktop": "switch_session",
        "minimize": "minimize",
        "minimize_launcher": "minimize",
        "restart": "restart",
        "restart_launcher": "restart",
        "restart_shell": "restart",
        "exit": "exit",
        "exit_launcher": "exit",
        "quit": "exit",
        "shutdown": "shutdown",
        "reboot": "reboot",
        "hibernate": "hibernate",
    }
    act = alias_map.get(raw_act, "")
    if act == "lock":
        return True, "Session locked"
    if act == "minimize":
        if not DRY_LAUNCH:
            _minimize_launcher_window()
        return True, "Launcher minimized"
    if act == "restart":
        if not DRY_LAUNCH:
            global _SHELL_RESTART_REQUESTED
            _SHELL_RESTART_REQUESTED = True
            def _do_restart():
                time.sleep(0.35)
                _terminate_launcher_browsers()
                try:
                    if _SERVER_REF:
                        _SERVER_REF.shutdown()
                        _SERVER_REF.server_close()
                except Exception:
                    pass
                time.sleep(0.25)
                entry_py = os.path.abspath(os.path.join(APP_DIR, "launcher.py"))
                if not os.path.isfile(entry_py):
                    entry_py = os.path.abspath(sys.argv[0])
                extra_args = list(sys.argv[1:])
                if _get_ui_mode() == "native":
                    extra_args = [a for a in extra_args if a != "--legacy"]
                    os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)
                relaunch_argv = [sys.executable, entry_py] + extra_args
                try:
                    os.execv(sys.executable, relaunch_argv)
                except Exception:
                    try:
                        subprocess.Popen(relaunch_argv, start_new_session=True)
                    except Exception:
                        pass
                    os._exit(0)
            threading.Thread(target=_do_restart, daemon=True).start()
        return True, "Restarting BuildSlateDE shell…"
    if act in ("exit", "logout"):
        if not DRY_LAUNCH:
            def _do_exit():
                time.sleep(0.35)
                _terminate_launcher_browsers()
                if act == "logout":
                    sid = os.environ.get("XDG_SESSION_ID") or ""
                    if sid and shutil.which("loginctl"):
                        try:
                            subprocess.Popen(["loginctl", "terminate-session", sid], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        except Exception:
                            pass
                try:
                    if _SERVER_REF:
                        _SERVER_REF.shutdown()
                except Exception:
                    pass
                os._exit(0)
            threading.Thread(target=_do_exit, daemon=True).start()
        return True, ("Logging out to display manager…" if act == "logout" else "Exiting BuildSlateDE…")
    if act == "switch_session":
        safe_sess = re.sub(r"[^A-Za-z0-9._-]+", "", str(target_session or "plasma"))[:48] or "plasma"
        if not DRY_LAUNCH:
            def _do_switch():
                time.sleep(0.4)
                # Write user next-session hint and terminate current BuildSlateDE session back to display manager
                try:
                    os.makedirs(CONFIG_DIR, exist_ok=True)
                    with open(os.path.join(CONFIG_DIR, "next-session"), "w", encoding="utf-8") as nf:
                        nf.write(safe_sess + "\n")
                except Exception:
                    pass
                _terminate_launcher_browsers()
                sid = os.environ.get("XDG_SESSION_ID") or ""
                if sid and shutil.which("loginctl"):
                    try:
                        subprocess.Popen(["loginctl", "terminate-session", sid], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    except Exception:
                        pass
                try:
                    if _SERVER_REF:
                        _SERVER_REF.shutdown()
                except Exception:
                    pass
                os._exit(0)
            threading.Thread(target=_do_switch, daemon=True).start()
        return True, "Switching desktop session to %s…" % safe_sess
    if act in ("suspend", "shutdown", "reboot", "hibernate"):
        cmd_map = {
            "suspend": [["systemctl", "suspend"], ["loginctl", "suspend"]],
            "shutdown": [["systemctl", "poweroff"], ["loginctl", "poweroff"]],
            "reboot": [["systemctl", "reboot"], ["loginctl", "reboot"]],
            "hibernate": [["systemctl", "hibernate"], ["loginctl", "hibernate"]],
        }
        if not DRY_LAUNCH:
            def _do_sys():
                time.sleep(0.45)
                for c in cmd_map[act]:
                    if shutil.which(c[0]):
                        subprocess.Popen(c, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                        return
            threading.Thread(target=_do_sys, daemon=True).start()
        labels = {
            "suspend": "Suspending PC…",
            "shutdown": "Shutting down PC…",
            "reboot": "Rebooting PC…",
            "hibernate": "Hibernating PC…",
        }
        return True, labels[act]
    return False, "Unknown power action"


# ---------------------------------------------------------------- Native Linux Desktop Environment (BuildSlateDE) Helpers
_DE_NOTIFICATIONS = [
    {
        "id": "notif-boot-1",
        "app": "BuildSlateDE",
        "title": "BuildSlateDE %s Ready" % VERSION,
        "body": "Native Linux Desktop Environment shell active.",
        "urgency": "normal",
        "timestamp": int(time.time() * 1000),
        "read": False,
    }
]
_DE_NOTIF_LOCK = threading.Lock()
_DE_CONF_FILE = os.path.join(CONFIG_DIR, "de-session.conf")


def _de_push_notification(app_name, title, body, urgency="normal"):
    item = {
        "id": "notif-%d-%s" % (int(time.time() * 1000), hashlib.md5((title + body).encode("utf-8", "ignore")).hexdigest()[:6]),
        "app": str(app_name or "BuildSlateDE")[:48],
        "title": str(title or "Notification")[:120],
        "body": str(body or "")[:320],
        "urgency": urgency if urgency in ("low", "normal", "critical") else "normal",
        "timestamp": int(time.time() * 1000),
        "read": False,
    }
    with _DE_NOTIF_LOCK:
        _DE_NOTIFICATIONS.insert(0, item)
        del _DE_NOTIFICATIONS[30:]
    return item


def _de_read_session_conf():
    out = {"compositor": "auto", "shell": "auto", "gamescope_width": "1920", "gamescope_height": "1080", "gamescope_hz": "60", "gamescope_hdr": "0"}
    try:
        if os.path.isfile(_DE_CONF_FILE):
            with open(_DE_CONF_FILE, "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if "=" in line:
                        k, v = line.strip().split("=", 1)
                        if k in out:
                            out[k] = v.strip()
    except Exception:
        pass
    return out


def _de_write_session_conf(patch):
    cur = _de_read_session_conf()
    for k, v in (patch or {}).items():
        if k in cur and v is not None:
            cur[k] = re.sub(r"[^A-Za-z0-9._-]+", "", str(v))[:32]
    try:
        os.makedirs(CONFIG_DIR, exist_ok=True)
        tmp = _DE_CONF_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            for k, v in cur.items():
                f.write("%s=%s\n" % (k, v))
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(tmp, _DE_CONF_FILE)
    except Exception as e:
        log("Failed writing de-session.conf:", e)
    return cur


def _de_read_distro():
    try:
        with open("/etc/os-release", "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.startswith("PRETTY_NAME="):
                    return line.split("=", 1)[1].strip().strip('"')
    except Exception:
        pass
    return "Linux"


def _de_read_cpu_model():
    try:
        with open("/proc/cpuinfo", "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except Exception:
        pass
    return "Linux CPU"


def _de_read_battery():
    try:
        for pat in ("/sys/class/power_supply/BAT*", "/sys/class/power_supply/battery*"):
            for d in glob.glob(pat):
                cap_p = os.path.join(d, "capacity")
                st_p = os.path.join(d, "status")
                if os.path.isfile(cap_p):
                    pct = int(open(cap_p).read().strip())
                    st = open(st_p).read().strip().lower() if os.path.isfile(st_p) else ""
                    return {"present": True, "percent": max(0, min(100, pct)), "charging": st in ("charging", "full")}
    except Exception:
        pass
    return {"present": False, "percent": 100, "charging": True}


def _de_list_available_sessions():
    found = []
    seen = set()
    cur_desk = (os.environ.get("XDG_SESSION_DESKTOP") or os.environ.get("DESKTOP_SESSION") or "").lower()
    for proto, folder in (("wayland", "/usr/share/wayland-sessions"), ("x11", "/usr/share/xsessions")):
        if not os.path.isdir(folder):
            continue
        for fn in sorted(os.listdir(folder)):
            if not fn.endswith(".desktop"):
                continue
            sid = fn[:-8]
            if sid in seen:
                continue
            seen.add(sid)
            name = sid
            try:
                with open(os.path.join(folder, fn), "r", encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        if line.startswith("Name="):
                            name = line.split("=", 1)[1].strip()
                            break
            except Exception:
                pass
            found.append({"id": sid, "name": name, "protocol": proto, "active": (sid.lower() == cur_desk or (sid == "buildslate-de" and os.environ.get("COUCH_DE_SESSION") == "1"))})
    return found


def _desktop_session_info():
    cfg = load_config()
    de_cfg = cfg.get("desktop_env") if isinstance(cfg.get("desktop_env"), dict) else {}
    sconf = _de_read_session_conf()
    is_de = os.environ.get("COUCH_DE_SESSION") == "1" or (os.environ.get("XDG_CURRENT_DESKTOP") or "").lower() == "couchde"
    sess_type = "wayland" if (os.environ.get("WAYLAND_DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland") else "x11"
    avail_comp = [c for c in ("labwc", "kwin_wayland", "gamescope", "cage", "openbox") if shutil.which(c)]
    comp = os.environ.get("COUCH_DE_COMPOSITOR") or (avail_comp[0] if avail_comp else ("kwin_wayland" if sess_type == "wayland" else "x11"))
    ram_gb = 16
    try:
        with open("/proc/meminfo", "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.startswith("MemTotal:"):
                    ram_gb = max(1, int(round(int(line.split()[1]) / (1024 * 1024))))
                    break
    except Exception:
        pass
    uptime_sec = 0
    try:
        uptime_sec = int(float(open("/proc/uptime").read().split()[0]))
    except Exception:
        pass
    with _DE_NOTIF_LOCK:
        unread = sum(1 for n in _DE_NOTIFICATIONS if not n.get("read"))
    inst_info = _resolve_install_info()
    return {
        "ok": True,
        "version": VERSION,
        "isDesktopSession": is_de,
        "sessionType": sess_type,
        "compositor": comp,
        "preferredCompositor": sconf.get("compositor", "auto"),
        "shellBackend": os.environ.get("COUCH_DE_SHELL_ACTIVE") or sconf.get("shell", "auto"),
        "preferredShell": sconf.get("shell", "auto"),
        "deInstalled": os.path.isfile("/usr/share/wayland-sessions/buildslate-de.desktop") or os.path.isfile("/usr/local/bin/buildslate-de-session"),
        "autologinEnabled": os.path.isfile("/etc/sddm.conf.d/50-buildslate-de.conf"),
        "hasLockPin": bool(de_cfg.get("lockPin")),
        "autoSleepMinutes": int(de_cfg.get("autoSleepMinutes", 30) or 0),
        "hostname": os.uname().nodename if hasattr(os, "uname") else "linux",
        "username": os.environ.get("USER") or "user",
        "distro": _de_read_distro(),
        "kernel": "%s %s" % (os.uname().sysname, os.uname().release) if hasattr(os, "uname") else "Linux",
        "uptimeSec": uptime_sec,
        "cpu": _de_read_cpu_model(),
        "gpu": "Linux DRM / Vulkan GPU",
        "ramTotalGb": ram_gb,
        "battery": _de_read_battery(),
        "availableSessions": _de_list_available_sessions(),
        "availableCompositors": avail_comp,
        "unreadNotifications": unread,
        "openWindowCount": len(_desktop_windows_list()),
        "powerProfile": _desktop_power_profile(),
        "installType": inst_info["installType"],
        "installLabel": inst_info["installLabel"],
        "installDir": inst_info["installDir"],
        "installedVersion": inst_info["installedVersion"],
        "runningVersion": inst_info["runningVersion"],
        "previousDir": inst_info["previousDir"],
        "previousVersion": inst_info["previousVersion"],
        "canRollback": inst_info["canRollback"],
        "needsElevation": inst_info["needsElevation"],
        "isRecoveryBoot": inst_info["isRecoveryBoot"],
        "security": _get_security_status(cfg),
        "updateRepo": _get_update_repo(cfg)["repo"],
        "defaultUpdateRepo": DEFAULT_UPDATE_REPO,
        "updateRepoCustom": _get_update_repo(cfg)["isCustom"],
    }


DEFAULT_UPDATE_REPO = "LocalEClown/BuildSlateOS-rebuild"
_GH_OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
_GH_REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_ALLOWED_UPDATE_HOSTS = frozenset({
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "codeload.github.com",
    "raw.githubusercontent.com",
    "api.github.com",
})


def _normalize_github_repo(raw_value):
    """Validate and normalize a GitHub repository string to strict 'owner/repo' form."""
    s = str(raw_value or "").strip()
    if not s:
        return ""
    if any(ch.isspace() or ord(ch) < 33 or ord(ch) > 126 for ch in s):
        raise ValueError("GitHub repository cannot contain spaces or control characters.")
    if "://" in s or s.lower().startswith("github.com/") or s.lower().startswith("www.github.com/"):
        parsed = urlparse(s if "://" in s else ("https://" + s))
        host = (parsed.hostname or "").lower()
        if host not in ("github.com", "www.github.com"):
            raise ValueError("Only github.com repositories are supported for updates.")
        path_parts = [p for p in (parsed.path or "").split("/") if p]
    else:
        path_parts = [p for p in s.strip("/").split("/") if p]
    if len(path_parts) < 2:
        raise ValueError("Use 'owner/repo' or 'https://github.com/owner/repo' format.")
    owner = path_parts[0].strip()
    repo = path_parts[1].strip()
    if repo.lower().endswith(".git"):
        repo = repo[:-4]
    if not owner or not repo or repo in (".", "..") or ".." in repo:
        raise ValueError("Invalid GitHub repository name.")
    if not _GH_OWNER_RE.match(owner) or not _GH_REPO_RE.match(repo):
        raise ValueError("Invalid GitHub owner/repository characters.")
    return "%s/%s" % (owner, repo)


def _get_update_repo(cfg=None):
    c = cfg if isinstance(cfg, dict) else load_config()
    de_cfg = c.get("desktop_env") if isinstance(c.get("desktop_env"), dict) else {}
    env_raw = (os.environ.get("BUILDSLATE_UPDATE_REPO") or "").strip()
    cfg_raw = str(de_cfg.get("updateRepo") or "").strip()
    source = "default"
    repo = DEFAULT_UPDATE_REPO
    for candidate, src in ((env_raw, "env"), (cfg_raw, "config")):
        if not candidate:
            continue
        try:
            norm = _normalize_github_repo(candidate)
            if norm:
                repo = norm
                source = src
                break
        except ValueError:
            continue
    return {
        "repo": repo,
        "defaultRepo": DEFAULT_UPDATE_REPO,
        "isCustom": repo.lower() != DEFAULT_UPDATE_REPO.lower(),
        "source": source,
        "repoUrl": "https://github.com/%s" % repo,
    }


def _is_allowed_update_url(url, repo=""):
    raw = str(url or "").strip()
    if not raw:
        return False
    try:
        parsed = urlparse(raw)
    except Exception:
        return False
    if parsed.scheme.lower() != "https":
        return False
    host = (parsed.hostname or "").lower()
    if host not in _ALLOWED_UPDATE_HOSTS:
        return False
    path_low = (parsed.path or "").lower()
    repo_low = str(repo or "").strip().lower()
    if repo_low:
        if host in ("github.com", "codeload.github.com", "raw.githubusercontent.com"):
            if not path_low.startswith("/" + repo_low + "/"):
                return False
        elif host == "api.github.com":
            if not path_low.startswith("/repos/" + repo_low + "/"):
                return False
    return True


def _desktop_parse_semver(tag):
    raw = str(tag or "").strip()
    m = re.match(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?", raw, re.I)
    if not m:
        m = re.search(r"(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?", raw, re.I)
    if not m:
        return (0, 0, 0)
    return tuple(int(m.group(i) or 0) for i in (1, 2, 3))


_DE_UPDATE_LOCK = threading.Lock()
_DE_UPDATE_RUN_ID = 0
_DE_UPDATE_CANCEL_EVENT = threading.Event()
_DE_UPDATE_STATE = {
    "ok": True,
    "running": False,
    "stage": "idle",
    "stageLabel": "Idle",
    "progressPct": 0,
    "downloadedBytes": 0,
    "totalBytes": 0,
    "message": "",
    "error": "",
    "latestVersion": "v" + VERSION,
    "assetUrl": "",
    "checksumUrl": "",
    "checksumStatus": "",
    "computedSha256": "",
    "expectedSha256": "",
    "requiresChecksumConfirm": False,
    "shouldReloadShell": False,
}

_ALLOWED_UPDATE_URL_PREFIXES = (
    "https://github.com/",
    "https://objects.githubusercontent.com/",
    "https://release-assets.githubusercontent.com/",
    "https://codeload.github.com/",
    "https://raw.githubusercontent.com/",
    "https://api.github.com/",
)


def _pick_update_release_asset(assets, fallback_url):
    if isinstance(assets, list):
        for a in assets:
            if not isinstance(a, dict):
                continue
            name = str(a.get("name") or "").lower()
            dl = str(a.get("browser_download_url") or "").strip()
            if dl and name.endswith(".tar.gz") and ("linux" in name or "buildslate" in name):
                return dl
        for a in assets:
            if not isinstance(a, dict):
                continue
            name = str(a.get("name") or "").lower()
            dl = str(a.get("browser_download_url") or "").strip()
            if dl and name.endswith(".tar.gz"):
                return dl
    return fallback_url


def _pick_update_checksum_asset(assets, asset_url=""):
    if not isinstance(assets, list):
        return "", ""
    target_base = os.path.basename(urlparse(asset_url).path).lower() if asset_url else ""
    exact_names = {target_base + ".sha256", target_base + ".sha256sum"} if target_base else set()
    for a in assets:
        if not isinstance(a, dict):
            continue
        raw_name = str(a.get("name") or "").strip()
        name = raw_name.lower()
        dl = str(a.get("browser_download_url") or "").strip()
        if dl and name in exact_names:
            return dl, raw_name
    for a in assets:
        if not isinstance(a, dict):
            continue
        raw_name = str(a.get("name") or "").strip()
        name = raw_name.lower()
        dl = str(a.get("browser_download_url") or "").strip()
        if dl and (name.endswith(".sha256") or name.endswith(".sha256sum") or name in ("sha256sums", "sha256sums.txt")):
            return dl, raw_name
    return "", ""


def _parse_sha256_text(text, asset_filename=""):
    raw = str(text or "")
    target_base = os.path.basename(str(asset_filename or "")).lower()
    candidates = []
    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = re.match(r"^([0-9a-fA-F]{64})(?:\s+\*?(.+))?$", s)
        if not m:
            continue
        digest = m.group(1).lower()
        fname = os.path.basename((m.group(2) or "").strip()).lower()
        candidates.append((digest, fname))
    if not candidates:
        return ""
    if target_base:
        for digest, fname in candidates:
            if fname == target_base:
                return digest
    if len(candidates) == 1:
        return candidates[0][0]
    for digest, fname in candidates:
        if fname.endswith(".tar.gz"):
            return digest
    return ""


def _compute_file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def _verify_update_archive_sha256(archive_path, asset_url="", checksum_url="", allow_unverified=False, confirmed_sha256="", fetch_text_fn=None):
    """Verify downloaded update archive against a SHA-256 checksum file before extraction or root install."""
    actual = _compute_file_sha256(archive_path)
    asset_name = os.path.basename(urlparse(asset_url).path) if asset_url else ""
    expected = ""
    checksum_fetch_err = ""

    if checksum_url:
        last_err = None
        attempts = 1 if fetch_text_fn is not None else 2
        for attempt in range(attempts):
            try:
                if fetch_text_fn is not None:
                    raw_txt = fetch_text_fn(checksum_url)
                else:
                    req = urllib.request.Request(checksum_url, headers={"User-Agent": "BuildSlateDE/" + VERSION})
                    with urllib.request.urlopen(req, timeout=12) as resp:
                        raw_txt = resp.read(65536).decode("utf-8", "replace")
                expected = _parse_sha256_text(raw_txt, asset_filename=asset_name)
                if not expected:
                    checksum_fetch_err = "Checksum file did not contain a valid SHA-256 hash."
                last_err = None
                break
            except urllib.error.HTTPError as e:
                last_err = e
                code = int(getattr(e, "code", 0) or 0)
                if code in (403, 404, 410) or attempt + 1 >= attempts:
                    break
            except Exception as e:
                last_err = e
                if attempt + 1 >= attempts:
                    break
        if last_err is not None and not expected:
            checksum_fetch_err = "Could not download SHA-256 checksum file (%s)." % last_err

    if expected:
        if hmac.compare_digest(actual, expected):
            return {
                "ok": True,
                "status": "verified",
                "computedSha256": actual,
                "expectedSha256": expected,
                "requiresConfirm": False,
                "error": "",
            }
        return {
            "ok": False,
            "status": "mismatch",
            "computedSha256": actual,
            "expectedSha256": expected,
            "requiresConfirm": False,
            "error": (
                "SHA-256 checksum mismatch! Expected %s… but downloaded %s…. "
                "The downloaded update file was deleted and installation was aborted for your safety."
                % (expected[:16], actual[:16])
            ),
        }

    # No usable checksum found (older release or unreadable checksum file)
    if allow_unverified:
        if confirmed_sha256 and not hmac.compare_digest(actual, str(confirmed_sha256).strip().lower()):
            return {
                "ok": False,
                "status": "mismatch",
                "computedSha256": actual,
                "expectedSha256": str(confirmed_sha256).strip().lower(),
                "requiresConfirm": False,
                "error": "Downloaded update file changed since confirmation — aborted for your safety.",
            }
        return {
            "ok": True,
            "status": "unverified_confirmed",
            "computedSha256": actual,
            "expectedSha256": "",
            "requiresConfirm": False,
            "error": "",
        }

    reason = checksum_fetch_err or (
        "No SHA-256 checksum file was found for this release yet. "
        "If you just pushed to GitHub, wait 2–4 minutes for GitHub Actions to finish building the release and its .sha256 file, then tap Re-check."
    )
    return {
        "ok": False,
        "status": "missing",
        "computedSha256": actual,
        "expectedSha256": "",
        "requiresConfirm": True,
        "error": "%s Installation was paused by default for your safety." % reason,
    }


def _github_api_get_json(url, timeout=10.0):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "BuildSlateDE/" + VERSION,
            "Accept": "application/vnd.github+json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw), 200, ""
    except urllib.error.HTTPError as e:
        code = int(getattr(e, "code", 0) or 0)
        detail = ""
        try:
            err_body = json.loads(e.read().decode("utf-8", errors="replace"))
            if isinstance(err_body, dict) and err_body.get("message"):
                detail = str(err_body["message"])
        except Exception:
            pass
        return None, code, detail or ("HTTP %d" % code)
    except Exception as e:
        return None, 0, str(e)


def _format_semver_tag(ver_tuple, raw_tag=""):
    s = str(raw_tag or "").strip()
    if s and _desktop_parse_semver(s) == ver_tuple:
        if re.match(r"^v?\d+\.\d+", s, re.I):
            return s if s.lower().startswith("v") else ("v" + s)
    return "v%d.%d.%d" % ver_tuple


def _probe_branch_launcher_update(repo, default_branch="main"):
    """Fallback probe: inspect buildslate-de/launcher.py VERSION on the repo's default branch."""
    branch = re.sub(r"[^A-Za-z0-9._/-]", "", str(default_branch or "main")).strip("/") or "main"
    raw_launcher_url = "https://raw.githubusercontent.com/%s/%s/buildslate-de/launcher.py" % (repo, branch)
    req = urllib.request.Request(raw_launcher_url, headers={"User-Agent": "BuildSlateDE/" + VERSION})
    try:
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            head = resp.read(6144).decode("utf-8", errors="replace")
    except Exception as e:
        return None, str(e)
    m = re.search(r'^VERSION\s*=\s*["\']([^"\']+)["\']', head, re.M)
    if not m:
        return None, "No VERSION found in branch launcher.py"
    ver_str = m.group(1).strip()
    ver_tuple = _desktop_parse_semver(ver_str)
    if ver_tuple <= (0, 0, 0):
        return None, "Unrecognized branch VERSION"
    tag = "v" + ver_str.lstrip("vV")
    asset_url = "https://github.com/%s/archive/refs/heads/%s.tar.gz" % (repo, branch)
    checksum_url = ""
    checksum_name = ""
    tar_name = "buildslate-de-%s-linux.tar.gz" % tag
    source = "branch"
    name = "BuildSlateDE %s (%s @ %s)" % (tag, repo, branch)
    body = "Latest commit on %s branch of %s." % (branch, repo)
    html_url = "https://github.com/%s/tree/%s" % (repo, branch)
    # 1. Direct GitHub Release latest download (bypasses api.github.com 403 rate limits!)
    latest_sha_probe = "https://github.com/%s/releases/latest/download/%s.sha256" % (repo, tar_name)
    try:
        lreq = urllib.request.Request(latest_sha_probe, headers={"User-Agent": "BuildSlateDE/" + VERSION})
        with urllib.request.urlopen(lreq, timeout=6.0) as lresp:
            sha_txt = lresp.read(4096).decode("utf-8", errors="replace")
            if _parse_sha256_text(sha_txt, asset_filename=tar_name):
                asset_url = "https://github.com/%s/releases/latest/download/%s" % (repo, tar_name)
                checksum_url = latest_sha_probe
                checksum_name = tar_name + ".sha256"
                source = "release"
                name = "BuildSlateDE %s (Latest Release)" % tag
                body = "Published GitHub release %s with verified SHA-256 checksum." % tag
                html_url = "https://github.com/%s/releases/latest" % repo
    except Exception:
        pass
    # 2. Fallback raw branch .sha256 probe (if present in branch)
    if not checksum_url:
        sha_probe = "https://raw.githubusercontent.com/%s/%s/%s.sha256" % (repo, branch, tar_name)
        try:
            sreq = urllib.request.Request(sha_probe, headers={"User-Agent": "BuildSlateDE/" + VERSION})
            with urllib.request.urlopen(sreq, timeout=5.0) as sresp:
                sha_txt = sresp.read(4096).decode("utf-8", errors="replace")
                if _parse_sha256_text(sha_txt, asset_filename=tar_name):
                    asset_url = "https://github.com/%s/raw/%s/%s" % (repo, branch, tar_name)
                    checksum_url = sha_probe
                    checksum_name = tar_name + ".sha256"
        except Exception:
            pass
    return {
        "semver": ver_tuple,
        "tag": tag,
        "name": name,
        "body": body,
        "htmlUrl": html_url,
        "assetUrl": asset_url,
        "checksumUrl": checksum_url,
        "checksumName": checksum_name,
        "source": source,
        "isPrerelease": False,
    }, ""


def _desktop_check_update():
    repo_info = _get_update_repo()
    repo = repo_info["repo"]
    cur_tag = "v" + VERSION
    cur_semver = _desktop_parse_semver(cur_tag)
    repo_url = "https://github.com/%s" % repo
    fallback_asset = "https://github.com/%s/archive/refs/heads/main.tar.gz" % repo

    best = None
    any_github_reachable = False
    last_http_code = 0
    last_err = ""

    # 1. Query GitHub Releases list (includes pre-releases & catches custom tag naming)
    rel_list, rel_code, rel_err = _github_api_get_json(
        "https://api.github.com/repos/%s/releases?per_page=15" % repo,
        timeout=10.0,
    )
    if rel_code == 200 and isinstance(rel_list, list):
        any_github_reachable = True
        for rel in rel_list:
            if not isinstance(rel, dict) or rel.get("draft"):
                continue
            tag_raw = str(rel.get("tag_name") or "").strip()
            name_raw = str(rel.get("name") or "").strip()
            sv = _desktop_parse_semver(tag_raw)
            if sv == (0, 0, 0):
                sv = _desktop_parse_semver(name_raw)
            is_pre = bool(rel.get("prerelease"))
            assets = rel.get("assets")
            tag_fallback = (
                ("https://github.com/%s/archive/refs/tags/%s.tar.gz" % (repo, urllib.parse.quote(tag_raw, safe="")))
                if tag_raw else fallback_asset
            )
            a_url = _pick_update_release_asset(assets, tag_fallback)
            c_url, c_name = _pick_update_checksum_asset(assets, a_url)
            cand = {
                "semver": sv,
                "tag": _format_semver_tag(sv, tag_raw) if sv > (0, 0, 0) else (tag_raw or cur_tag),
                "name": name_raw or ("BuildSlateDE %s (%s)" % (tag_raw or cur_tag, repo)),
                "body": str(rel.get("body") or ""),
                "htmlUrl": str(rel.get("html_url") or repo_url),
                "assetUrl": a_url,
                "checksumUrl": c_url,
                "checksumName": c_name,
                "source": "release",
                "isPrerelease": is_pre,
            }
            if best is None:
                best = cand
            else:
                if cand["semver"] > best["semver"] or (
                    cand["semver"] == best["semver"] and best["isPrerelease"] and not cand["isPrerelease"]
                ):
                    best = cand
    else:
        last_http_code = rel_code
        last_err = rel_err

    # 2. If no published Releases beat current version, also check Git tags
    if best is None or best["semver"] <= cur_semver:
        tag_list, tag_code, tag_err = _github_api_get_json(
            "https://api.github.com/repos/%s/tags?per_page=20" % repo,
            timeout=10.0,
        )
        if tag_code == 200 and isinstance(tag_list, list):
            any_github_reachable = True
            for t in tag_list:
                if not isinstance(t, dict):
                    continue
                tname = str(t.get("name") or "").strip()
                sv = _desktop_parse_semver(tname)
                if sv <= (0, 0, 0):
                    continue
                if best is None or sv > best["semver"]:
                    best = {
                        "semver": sv,
                        "tag": _format_semver_tag(sv, tname),
                        "name": "BuildSlateDE %s (%s tag)" % (_format_semver_tag(sv, tname), repo),
                        "body": "Tagged release %s on %s." % (tname, repo),
                        "htmlUrl": "https://github.com/%s/releases/tag/%s" % (repo, urllib.parse.quote(tname, safe="")),
                        "assetUrl": "https://github.com/%s/archive/refs/tags/%s.tar.gz" % (repo, urllib.parse.quote(tname, safe="")),
                        "checksumUrl": "",
                        "checksumName": "",
                        "source": "tag",
                        "isPrerelease": False,
                    }
        elif not any_github_reachable and tag_err:
            last_http_code = tag_code or last_http_code
            last_err = tag_err

    # 3. Also check default branch buildslate-de/launcher.py (handles repos updated directly on main without GitHub Releases)
    if best is None or best["semver"] <= cur_semver:
        default_branch = "main"
        repo_meta, meta_code, meta_err = _github_api_get_json(
            "https://api.github.com/repos/%s" % repo,
            timeout=8.0,
        )
        if meta_code == 200 and isinstance(repo_meta, dict):
            any_github_reachable = True
            default_branch = str(repo_meta.get("default_branch") or "main").strip() or "main"
        elif not any_github_reachable and meta_err:
            last_http_code = meta_code or last_http_code
            last_err = meta_err

        branch_cand, _branch_err = _probe_branch_launcher_update(repo, default_branch=default_branch)
        if branch_cand is not None:
            any_github_reachable = True
            if best is None or branch_cand["semver"] > best["semver"]:
                best = branch_cand

    if not any_github_reachable:
        if last_http_code == 404:
            err_msg = "GitHub repository '%s' was not found (404). Check the URL in Settings -> Developer -> GitHub Update Repository." % repo
        elif last_http_code == 403:
            err_msg = "GitHub API rate limit reached (403) while checking %s. Try again in a few minutes." % repo
        else:
            err_msg = "Could not reach GitHub (%s): %s" % (repo, last_err or "network error")
        log("Update check failed for %s: %s" % (repo, err_msg))
        return {
            "ok": False,
            "repo": repo,
            "defaultRepo": DEFAULT_UPDATE_REPO,
            "isCustomRepo": repo_info["isCustom"],
            "currentVersion": cur_tag,
            "latestVersion": cur_tag,
            "updateAvailable": False,
            "htmlUrl": repo_url,
            "error": err_msg,
        }

    if best is None or best["semver"] < cur_semver:
        latest = cur_tag
        name = "BuildSlateDE %s (%s)" % (cur_tag, repo)
        body = "You are running the latest available BuildSlateDE build."
        url = repo_url
        asset_url = fallback_asset
        checksum_url = ""
        checksum_name = ""
        source = "none"
        is_pre = False
    else:
        latest = best["tag"]
        name = best["name"]
        body = best["body"]
        url = best["htmlUrl"]
        asset_url = best["assetUrl"]
        checksum_url = best["checksumUrl"]
        checksum_name = best["checksumName"]
        source = best["source"]
        is_pre = best["isPrerelease"]

    update_available = _desktop_parse_semver(latest) > cur_semver
    pending_release_build = bool(update_available and source == "branch" and not checksum_url)
    if pending_release_build:
        body = (
            "GitHub Actions may still be building %s (no .sha256 checksum published yet). "
            "Wait 2–3 minutes for the green check on GitHub Actions, then check again."
            % latest
        )
    return {
        "ok": True,
        "repo": repo,
        "defaultRepo": DEFAULT_UPDATE_REPO,
        "isCustomRepo": repo_info["isCustom"],
        "source": source,
        "isPrerelease": is_pre,
        "currentVersion": cur_tag,
        "latestVersion": latest,
        "updateAvailable": update_available,
        "pendingReleaseBuild": pending_release_build,
        "releaseName": name,
        "releaseNotes": body,
        "htmlUrl": url,
        "assetUrl": asset_url,
        "checksumUrl": checksum_url,
        "checksumAssetName": checksum_name,
        "hasChecksum": bool(checksum_url),
    }


def _desktop_update_status():
    with _DE_UPDATE_LOCK:
        return dict(_DE_UPDATE_STATE)


def _set_de_update_state(**patch):
    with _DE_UPDATE_LOCK:
        _DE_UPDATE_STATE.update(patch)
        return dict(_DE_UPDATE_STATE)


def _find_extracted_de_dir(root_dir):
    direct = os.path.join(root_dir, "buildslate-de")
    if os.path.isfile(os.path.join(direct, "launcher.py")):
        return direct
    for dirpath, _dirnames, filenames in os.walk(root_dir):
        if "launcher.py" in filenames and ("install-de.sh" in filenames or os.path.basename(dirpath) == "buildslate-de"):
            return dirpath
    return None


_DE_RUNTIME_FILES = (
    "launcher.py",
    "index.html",
    "styles.css",
    "icon.svg",
    "SETUP.txt",
    "install-de.sh",
    "update-de.sh",
    "install.py",
    "Install Launcher",
    "Install Desktop Environment",
    "Update Desktop Environment",
)


def _copy_de_tree(src_dir, dst_dir):
    os.makedirs(os.path.join(dst_dir, "js"), exist_ok=True)
    os.makedirs(os.path.join(dst_dir, "session"), exist_ok=True)
    for fn in _DE_RUNTIME_FILES:
        sp = os.path.join(src_dir, fn)
        if os.path.isfile(sp):
            shutil.copy2(sp, os.path.join(dst_dir, fn))
    for sub in ("js", "session"):
        s_sub = os.path.join(src_dir, sub)
        d_sub = os.path.join(dst_dir, sub)
        if os.path.isdir(s_sub):
            for fn in os.listdir(s_sub):
                sp = os.path.join(s_sub, fn)
                if os.path.isfile(sp):
                    shutil.copy2(sp, os.path.join(d_sub, fn))
    s_native = os.path.join(src_dir, "native")
    d_native = os.path.join(dst_dir, "native")
    if os.path.isdir(s_native):
        preserved_overlay = None
        src_overlay = os.path.join(s_native, "bin", "buildslate-overlay-host")
        dst_overlay = os.path.join(d_native, "bin", "buildslate-overlay-host")
        if not os.path.isfile(src_overlay) and os.path.isfile(dst_overlay):
            try:
                with open(dst_overlay, "rb") as rf:
                    preserved_overlay = rf.read()
            except OSError:
                preserved_overlay = None
        if os.path.isdir(d_native):
            shutil.rmtree(d_native, ignore_errors=True)
        shutil.copytree(
            s_native,
            d_native,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "build"),
        )
        if preserved_overlay is not None:
            try:
                os.makedirs(os.path.dirname(dst_overlay), exist_ok=True)
                with open(dst_overlay, "wb") as wf:
                    wf.write(preserved_overlay)
                os.chmod(dst_overlay, 0o755)
            except OSError:
                pass


def _read_launcher_version(launcher_path):
    try:
        with open(launcher_path, "r", encoding="utf-8", errors="ignore") as f:
            head = f.read(4096)
        m = re.search(r'^VERSION\s*=\s*["\']([^"\']+)["\']', head, re.M)
        if m:
            return m.group(1).strip()
    except Exception:
        pass
    return ""


def _chmod_de_tree_exec(target_dir):
    for rel in (
        "launcher.py",
        "install-de.sh",
        "update-de.sh",
        "install.py",
        "Install Launcher",
        "Install Desktop Environment",
        "Update Desktop Environment",
        "session/buildslate-de-session",
        "session/buildslate-de-inner",
        "session/buildslate-de-shell.py",
        "session/buildslate-de-overlay.py",
        "session/buildslate-de-recovery.py",
        "session/buildslate-de-app-runner",
        "native/ui/shell/main.py",
        "native/bin/buildslate-overlay-host",
        "native/packaging/install-native.sh",
        "native/packaging/install-gui.py",
        "native/packaging/Install Native BuildSlateOS",
    ):
        p = os.path.join(target_dir, rel)
        if os.path.isfile(p):
            try:
                os.chmod(p, 0o755)
            except Exception:
                pass


def _state_dir():
    base = os.environ.get("XDG_STATE_HOME") or os.path.join(HOME, ".local", "state")
    return os.path.join(base, "buildslate-de")


def _pending_update_path():
    return os.path.join(_state_dir(), "pending-update")


def _write_pending_update_marker(install_dir, prev_dir, new_ver, prev_ver):
    """Record a pending post-update boot check in ~/.local/state (never touches ~/.config)."""
    try:
        sdir = _state_dir()
        os.makedirs(sdir, exist_ok=True)
        marker = _pending_update_path()
        tmp = marker + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(
                "install_dir=%s\nprev_dir=%s\nnew_version=%s\nprev_version=%s\ntimestamp=%d\n"
                % (install_dir, prev_dir, new_ver or "", prev_ver or "", int(time.time()))
            )
        os.replace(tmp, marker)
    except Exception as e:
        log("Warning: could not write pending-update marker:", e)


def _clear_pending_update_marker():
    try:
        mp = _pending_update_path()
        if os.path.isfile(mp):
            os.unlink(mp)
    except Exception:
        pass


def _backup_user_de_tree(src_dir, prev_dir):
    """Safely snapshot BuildSlateDE runtime files to <dir>.prev without touching steamcmd/ or ~/.config."""
    if not os.path.isfile(os.path.join(src_dir, "launcher.py")):
        return False
    tmp_dir = prev_dir + ".tmp.%d" % os.getpid()
    try:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        os.makedirs(tmp_dir, exist_ok=True)
        _copy_de_tree(src_dir, tmp_dir)
        _chmod_de_tree_exec(tmp_dir)
        old_tmp = prev_dir + ".old.%d" % os.getpid()
        shutil.rmtree(old_tmp, ignore_errors=True)
        if os.path.exists(prev_dir):
            os.replace(prev_dir, old_tmp)
        os.replace(tmp_dir, prev_dir)
        shutil.rmtree(old_tmp, ignore_errors=True)
        return True
    except Exception as e:
        log("Warning: failed to back up previous version to %s: %s" % (prev_dir, e))
        shutil.rmtree(tmp_dir, ignore_errors=True)
        return False


def _swap_user_de_tree(active_dir, prev_dir):
    """Swap runtime files between ~/.local/share/buildslate-de and .prev while keeping steamcmd/ untouched."""
    if not os.path.isfile(os.path.join(prev_dir, "launcher.py")):
        return False, "No previous version found in %s." % prev_dir
    stage_old = active_dir + ".swap-cur.%d" % os.getpid()
    stage_new = active_dir + ".swap-prev.%d" % os.getpid()
    try:
        shutil.rmtree(stage_old, ignore_errors=True)
        shutil.rmtree(stage_new, ignore_errors=True)
        os.makedirs(stage_old, exist_ok=True)
        os.makedirs(stage_new, exist_ok=True)
        if os.path.isfile(os.path.join(active_dir, "launcher.py")):
            _copy_de_tree(active_dir, stage_old)
            _chmod_de_tree_exec(stage_old)
        _copy_de_tree(prev_dir, stage_new)
        _chmod_de_tree_exec(stage_new)
        # Apply restored version into active_dir (preserves steamcmd/ or any non-runtime subdirectories)
        _copy_de_tree(stage_new, active_dir)
        _chmod_de_tree_exec(active_dir)
        # Store previous active version into prev_dir so rollback is reversible
        if os.path.isfile(os.path.join(stage_old, "launcher.py")):
            old_prev = prev_dir + ".old.%d" % os.getpid()
            shutil.rmtree(old_prev, ignore_errors=True)
            if os.path.exists(prev_dir):
                os.replace(prev_dir, old_prev)
            os.replace(stage_old, prev_dir)
            shutil.rmtree(old_prev, ignore_errors=True)
        shutil.rmtree(stage_new, ignore_errors=True)
        return True, ""
    except Exception as e:
        shutil.rmtree(stage_old, ignore_errors=True)
        shutil.rmtree(stage_new, ignore_errors=True)
        return False, "Failed to swap app-mode version: %s" % e


def _resolve_install_info():
    """Identify whether BuildSlateDE is running from the System install, App-mode install, or recovery boot."""
    norm_app = os.path.abspath(APP_DIR).rstrip("/")
    user_app_dir = os.path.abspath(os.path.join(HOME, ".local", "share", "buildslate-de")).rstrip("/")
    sys_app_dir = "/opt/buildslate-de"
    recovery_flag = os.environ.get("BUILDSLATE_DE_RECOVERY_BOOT") == "1"
    primary_override = (os.environ.get("BUILDSLATE_DE_PRIMARY_DIR") or "").strip().rstrip("/")

    if norm_app.endswith(".prev"):
        recovery_flag = True
        install_dir = primary_override or norm_app[:-5]
        prev_dir = norm_app
    else:
        install_dir = primary_override if (recovery_flag and primary_override) else norm_app
        prev_dir = install_dir + ".prev"

    if install_dir == sys_app_dir:
        install_type = "system"
        install_label = "System Install (/opt/buildslate-de)"
    elif install_dir == user_app_dir:
        install_type = "app"
        install_label = "App-Mode Install (~/.local/share/buildslate-de)"
    else:
        install_type = "custom"
        install_label = "Local Folder (%s)" % install_dir

    prev_launcher = os.path.join(prev_dir, "launcher.py")
    prev_ver = _read_launcher_version(prev_launcher) if os.path.isfile(prev_launcher) else ""
    active_launcher = os.path.join(install_dir, "launcher.py")
    active_ver = _read_launcher_version(active_launcher) if os.path.isfile(active_launcher) else VERSION

    # In recovery boot, we are already executing prev_dir, while install_dir holds the broken update.
    # Rolling back permanently swaps prev_dir into install_dir.
    return {
        "installType": install_type,
        "installLabel": install_label,
        "installDir": install_dir,
        "activeDir": norm_app,
        "installedVersion": active_ver or VERSION,
        "runningVersion": VERSION,
        "previousDir": prev_dir,
        "previousVersion": prev_ver,
        "canRollback": bool(prev_ver),
        "needsElevation": bool(install_type == "system" or not os.access(install_dir, os.W_OK)),
        "isRecoveryBoot": bool(recovery_flag),
    }


def _run_system_installer_elevated(installer_path, extra_args=None, title_label="BuildSlateDE Update"):
    try:
        os.chmod(installer_path, 0o755)
    except Exception:
        pass
    args = list(extra_args) if extra_args is not None else ["--skip-deps"]
    base_cmd = ["bash", installer_path] + args

    if hasattr(os, "geteuid") and os.geteuid() == 0:
        res = subprocess.run(base_cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=180)
        if res.returncode == 0:
            return True, ""
        err = (res.stderr or res.stdout or "Installer returned non-zero exit status").strip()
        return False, (err.splitlines()[-1] if err else "Installer failed")

    # 1. Try non-interactive sudo first (zero popup if NOPASSWD sudo is configured)
    if shutil.which("sudo"):
        try:
            r_nopw = subprocess.run(
                ["sudo", "-n"] + base_cmd,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=180,
            )
            if r_nopw.returncode == 0:
                return True, ""
        except Exception:
            pass

    last_err = ""
    # 2. Try graphical Polkit (pkexec) when display session is available
    has_display = bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    if shutil.which("pkexec") and has_display:
        try:
            r_pk = subprocess.run(
                ["pkexec"] + base_cmd,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=180,
            )
            if r_pk.returncode == 0:
                return True, ""
            pk_msg = (r_pk.stderr or r_pk.stdout or "").strip()
            last_err = pk_msg.splitlines()[-1] if pk_msg else ("pkexec failed (%s)" % r_pk.returncode)
            # Explicit user cancel from Polkit (126) -> don't prompt a second time via kdialog/zenity
            if r_pk.returncode == 126 and ("dismiss" in pk_msg.lower() or "cancel" in pk_msg.lower() or not pk_msg):
                return False, "Authentication cancelled"
        except Exception as e:
            last_err = str(e)

    # 3. Fallback graphical SUDO_ASKPASS prompt (handles sessions without active Polkit GUI agent)
    if shutil.which("sudo") and has_display:
        askpass_helper = None
        if shutil.which("kdialog"):
            askpass_helper = 'exec kdialog --title "%s" --password "Administrator password required for %s:"' % (title_label, title_label)
        elif shutil.which("zenity"):
            askpass_helper = 'exec zenity --password --title="%s"' % title_label
        if askpass_helper:
            ask_fd, ask_path = tempfile.mkstemp(prefix="bsde-askpass-", suffix=".sh")
            try:
                with os.fdopen(ask_fd, "w") as af:
                    af.write("#!/usr/bin/env bash\n" + askpass_helper + "\n")
                os.chmod(ask_path, 0o700)
                env = dict(os.environ)
                env["SUDO_ASKPASS"] = ask_path
                r_ask = subprocess.run(
                    ["sudo", "-A", "-E"] + base_cmd,
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=180,
                    env=env,
                )
                if r_ask.returncode == 0:
                    return True, ""
                ask_msg = (r_ask.stderr or r_ask.stdout or "").strip()
                last_err = ask_msg.splitlines()[-1] if ask_msg else last_err
            except Exception as e:
                last_err = str(e)
            finally:
                try:
                    os.unlink(ask_path)
                except Exception:
                    pass

    return False, (last_err or "Administrator permission required to modify /opt/buildslate-de")


def _desktop_apply_rollback(req_body=None):
    """Roll back the active BuildSlateDE install (System or App-mode) to its .prev folder without touching ~/.config."""
    body = req_body if isinstance(req_body, dict) else {}
    if body.get("confirmed") is not True:
        return 400, {"ok": False, "requiresConfirm": True, "error": "Confirmation required to roll back BuildSlateDE."}

    info = _resolve_install_info()
    if not info.get("canRollback"):
        return 400, {"ok": False, "error": "No previous version is saved in %s yet." % info.get("previousDir")}

    install_dir = info["installDir"]
    prev_dir = info["previousDir"]
    target_ver = info["previousVersion"]
    install_type = info["installType"]

    if DRY_LAUNCH:
        return 200, {
            "ok": True,
            "message": "Dry-run rollback to v%s (%s)" % (target_ver, info["installLabel"]),
            "restoredVersion": target_ver,
            "shouldReloadShell": False,
        }

    if install_type == "system" or not os.access(install_dir, os.W_OK):
        # Find install-de.sh (prefer active install, fall back to .prev)
        installer_path = ""
        for cand in (
            os.path.join(install_dir, "install-de.sh"),
            os.path.join(prev_dir, "install-de.sh"),
            os.path.join(APP_DIR, "install-de.sh"),
        ):
            if os.path.isfile(cand):
                installer_path = cand
                break
        if not installer_path:
            return 500, {"ok": False, "error": "Could not find install-de.sh to perform system rollback."}
        ok_sys, sys_err = _run_system_installer_elevated(
            installer_path,
            extra_args=["--rollback"],
            title_label="BuildSlateDE Rollback",
        )
        if not ok_sys:
            return 403 if "cancel" in sys_err.lower() else 500, {"ok": False, "error": sys_err}
    else:
        ok_usr, usr_err = _swap_user_de_tree(install_dir, prev_dir)
        if not ok_usr:
            return 500, {"ok": False, "error": usr_err}

    _clear_pending_update_marker()
    restored_ver = _read_launcher_version(os.path.join(install_dir, "launcher.py")) or target_ver
    in_de_session = (
        os.environ.get("BUILDSLATE_DE_SESSION") == "1"
        or os.environ.get("COUCH_DE_SESSION") == "1"
    )
    action_mode = "logout" if in_de_session else "restart"
    msg = (
        "Rolled back to v%s! Logging out so the restored session can start…" % restored_ver
        if in_de_session
        else "Rolled back to v%s! Restarting BuildSlateDE shell…" % restored_ver
    )
    _de_push_notification("System Rollback", "BuildSlateDE v%s Restored" % restored_ver, msg)

    def _delayed_restart():
        time.sleep(1.0)
        _perform_power_action(action_mode)
    threading.Thread(target=_delayed_restart, daemon=True).start()

    return 200, {
        "ok": True,
        "restoredVersion": restored_ver,
        "installType": install_type,
        "message": msg,
        "shouldReloadShell": not in_de_session,
    }


def _desktop_apply_update(req_body=None):
    with _DE_UPDATE_LOCK:
        if _DE_UPDATE_STATE.get("running"):
            return dict(_DE_UPDATE_STATE)

    body = req_body if isinstance(req_body, dict) else {}
    repo = _get_update_repo()["repo"]
    default_fallback_asset = "https://github.com/%s/archive/refs/heads/main.tar.gz" % repo
    info = _desktop_check_update()
    target_version = str(body.get("latestVersion") or info.get("latestVersion") or ("v" + VERSION))
    body_asset_url = str(body.get("assetUrl") or "").strip()
    body_checksum_url = str(body.get("checksumUrl") or "").strip()
    info_asset_url = str(info.get("assetUrl") or "").strip()
    info_checksum_url = str(info.get("checksumUrl") or "").strip()

    # Keep assetUrl and checksumUrl paired from the same source so a stale
    # branch tarball URL is never verified against a newly published release .sha256.
    if body_asset_url and body_checksum_url:
        asset_url = body_asset_url
        checksum_url = body_checksum_url
    elif info_asset_url and info_checksum_url:
        asset_url = info_asset_url
        checksum_url = info_checksum_url
    else:
        asset_url = body_asset_url or info_asset_url or default_fallback_asset
        checksum_url = body_checksum_url or info_checksum_url

    if not _is_allowed_update_url(asset_url, repo=repo):
        asset_url = info_asset_url or default_fallback_asset
        checksum_url = info_checksum_url
        if not _is_allowed_update_url(asset_url, repo=repo):
            asset_url = default_fallback_asset
            checksum_url = ""

    if checksum_url and not _is_allowed_update_url(checksum_url, repo=repo):
        checksum_url = ""
    allow_unverified = body.get("allowUnverified") is True
    confirmed_sha256 = str(body.get("confirmedSha256") or "").strip().lower()

    global _DE_UPDATE_RUN_ID, _DE_UPDATE_CANCEL_EVENT
    cancel_event = threading.Event()
    with _DE_UPDATE_LOCK:
        _DE_UPDATE_RUN_ID += 1
        run_id = _DE_UPDATE_RUN_ID
        _DE_UPDATE_CANCEL_EVENT = cancel_event

    _set_de_update_state(
        ok=True,
        running=True,
        stage="downloading",
        stageLabel="Downloading",
        progressPct=10,
        downloadedBytes=0,
        totalBytes=0,
        message="Downloading BuildSlateDE %s from %s…" % (target_version, repo),
        error="",
        latestVersion=target_version,
        assetUrl=asset_url,
        checksumUrl=checksum_url,
        checksumStatus="pending",
        computedSha256="",
        expectedSha256="",
        requiresChecksumConfirm=False,
        shouldReloadShell=False,
    )

    def _is_cancelled():
        with _DE_UPDATE_LOCK:
            return cancel_event.is_set() or run_id != _DE_UPDATE_RUN_ID

    def _run_update():
        tmp_dir = None
        try:
            if _is_cancelled():
                return
            tmp_dir = tempfile.mkdtemp(prefix="buildslate-de-upd-")
            archive_path = os.path.join(tmp_dir, "update.tar.gz")
            extract_dir = os.path.join(tmp_dir, "extracted")
            os.makedirs(extract_dir, exist_ok=True)

            req = urllib.request.Request(asset_url, headers={"User-Agent": "BuildSlateDE/" + VERSION})
            with urllib.request.urlopen(req, timeout=60) as resp, open(archive_path, "wb") as out_f:
                try:
                    total_bytes = int(resp.headers.get("Content-Length") or 0)
                except Exception:
                    total_bytes = 0
                downloaded = 0
                last_pct = 10
                while True:
                    if _is_cancelled():
                        log("Update download cancelled for %s" % target_version)
                        return
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    out_f.write(chunk)
                    downloaded += len(chunk)
                    if total_bytes > 0:
                        pct = 10 + int((downloaded / float(total_bytes)) * 45.0)
                        pct = max(10, min(55, pct))
                        if pct >= last_pct + 3 or downloaded >= total_bytes:
                            last_pct = pct
                            mb_done = downloaded / (1024.0 * 1024.0)
                            mb_tot = total_bytes / (1024.0 * 1024.0)
                            _set_de_update_state(
                                stage="downloading",
                                stageLabel="Downloading",
                                progressPct=pct,
                                downloadedBytes=downloaded,
                                totalBytes=total_bytes,
                                message="Downloading %s… %d%% (%.1f / %.1f MB)" % (target_version, pct, mb_done, mb_tot),
                            )
                    else:
                        pct = min(54, 12 + int(downloaded / (384 * 1024)))
                        if pct > last_pct:
                            last_pct = pct
                            _set_de_update_state(
                                stage="downloading",
                                stageLabel="Downloading",
                                progressPct=pct,
                                downloadedBytes=downloaded,
                                message="Downloading %s… (%.1f MB)" % (target_version, downloaded / (1024.0 * 1024.0)),
                            )

            if _is_cancelled():
                return
            _set_de_update_state(
                stage="verifying",
                stageLabel="Verifying SHA-256",
                progressPct=60,
                message="Verifying SHA-256 checksum before installing %s…" % target_version,
            )
            chk = _verify_update_archive_sha256(
                archive_path,
                asset_url=asset_url,
                checksum_url=checksum_url,
                allow_unverified=allow_unverified,
                confirmed_sha256=confirmed_sha256,
            )
            if _is_cancelled():
                return
            if not chk["ok"]:
                if chk.get("requiresConfirm"):
                    log("Update paused: missing SHA-256 checksum for %s (computed=%s)" % (target_version, chk.get("computedSha256", "")))
                    _set_de_update_state(
                        ok=False,
                        running=False,
                        stage="needs_checksum_confirm",
                        stageLabel="Checksum Missing",
                        progressPct=0,
                        checksumStatus="missing",
                        computedSha256=chk.get("computedSha256") or "",
                        expectedSha256="",
                        requiresChecksumConfirm=True,
                        error=chk.get("error") or "No SHA-256 checksum file found for this release.",
                        message=(
                            "No SHA-256 checksum was found for %s yet. Wait 2–4 minutes for GitHub Actions to finish publishing the release, or confirm to install anyway."
                            % target_version
                        ),
                        shouldReloadShell=False,
                    )
                    return
                log("Update aborted due to SHA-256 verification failure:", chk.get("error"))
                _set_de_update_state(
                    ok=False,
                    running=False,
                    stage="error",
                    stageLabel="Verification Failed",
                    progressPct=0,
                    checksumStatus=chk.get("status") or "mismatch",
                    computedSha256=chk.get("computedSha256") or "",
                    expectedSha256=chk.get("expectedSha256") or "",
                    requiresChecksumConfirm=False,
                    error=chk.get("error") or "SHA-256 verification failed.",
                    message=chk.get("error") or "SHA-256 verification failed.",
                    shouldReloadShell=False,
                )
                return

            log("Update SHA-256 check passed [%s]: %s" % (chk.get("status"), chk.get("computedSha256")))
            _set_de_update_state(
                stage="extracting",
                stageLabel="Extracting",
                progressPct=68,
                checksumStatus=chk.get("status") or "verified",
                computedSha256=chk.get("computedSha256") or "",
                expectedSha256=chk.get("expectedSha256") or "",
                requiresChecksumConfirm=False,
                message=(
                    "SHA-256 verified! Extracting BuildSlateDE %s update package…" % target_version
                    if chk.get("status") == "verified"
                    else "Extracting BuildSlateDE %s update package (unverified override confirmed)…" % target_version
                ),
            )

            with tarfile.open(archive_path, "r:gz") as tf:
                base_abs = os.path.abspath(extract_dir)
                for member in tf.getmembers():
                    member_abs = os.path.abspath(os.path.join(base_abs, member.name))
                    if not (member_abs == base_abs or member_abs.startswith(base_abs + os.sep)):
                        raise ValueError("Unsafe path in update archive: %s" % member.name)
                tf.extractall(extract_dir)

            src_de = _find_extracted_de_dir(extract_dir)
            if not src_de:
                raise RuntimeError("Downloaded package did not contain buildslate-de runtime files.")
            new_ver = _read_launcher_version(os.path.join(src_de, "launcher.py")) or target_version

            if _is_cancelled():
                return
            _set_de_update_state(
                stage="installing",
                stageLabel="Installing",
                progressPct=80,
                message="Installing BuildSlateDE %s…" % target_version,
            )

            norm_app_dir = os.path.abspath(APP_DIR).rstrip("/")
            app_writable = os.access(APP_DIR, os.W_OK)
            has_sys_install = (
                os.path.isfile("/usr/share/wayland-sessions/buildslate-de.desktop")
                or os.path.isfile("/usr/local/bin/buildslate-de-session")
                or os.path.isdir("/opt/buildslate-de")
                or norm_app_dir == "/opt/buildslate-de"
            )
            installer_path = os.path.join(src_de, "install-de.sh")
            installed_ok = False

            # Always back up and update writable local/user APP_DIR directly first (never touches steamcmd/ or ~/.config)
            if app_writable:
                prev_user_dir = norm_app_dir + ".prev"
                _set_de_update_state(
                    progressPct=83,
                    message="Saving previous version into %s…" % prev_user_dir,
                )
                _backup_user_de_tree(norm_app_dir, prev_user_dir)
                _copy_de_tree(src_de, APP_DIR)
                _chmod_de_tree_exec(APP_DIR)
                installed_ok = True
                _set_de_update_state(
                    progressPct=88,
                    message="Updated local BuildSlateDE files (%s)…" % new_ver,
                )
                if (has_sys_install and norm_app_dir != "/opt/buildslate-de") or not _native_qt_ready():
                    if os.path.isfile(installer_path):
                        _set_de_update_state(
                            progressPct=92,
                            message="Syncing system Desktop Environment & installing native Qt6 packages…",
                        )
                        ok_sys, sys_err = _run_system_installer_elevated(installer_path)
                        if not ok_sys:
                            log("System session / native Qt sync skipped/failed after local update:", sys_err)

            if not app_writable or (has_sys_install and norm_app_dir == "/opt/buildslate-de"):
                if not os.path.isfile(installer_path):
                    raise RuntimeError("Update package is missing install-de.sh")
                ok_sys, sys_err = _run_system_installer_elevated(installer_path)
                if not ok_sys:
                    raise RuntimeError(sys_err)
                installed_ok = True

            if not installed_ok:
                raise PermissionError("BuildSlateDE directory is not writable and system installer could not run.")

            # Verify updated launcher.py (and native/version.py) on disk before celebrating
            updated_root = "/opt/buildslate-de" if not app_writable else norm_app_dir
            verify_target = os.path.join(updated_root, "launcher.py")
            disk_ver = _read_launcher_version(verify_target)
            if new_ver and disk_ver and disk_ver != new_ver:
                raise RuntimeError("Install finished but %s still reports v%s instead of v%s" % (verify_target, disk_ver, new_ver))
            src_native_ver_path = os.path.join(src_de, "native", "version.py")
            dst_native_ver_path = os.path.join(updated_root, "native", "version.py")
            if os.path.isfile(src_native_ver_path) and os.path.isfile(dst_native_ver_path):
                native_disk_ver = _read_launcher_version(dst_native_ver_path)
                if new_ver and native_disk_ver and native_disk_ver != new_ver:
                    raise RuntimeError(
                        "Install finished but %s still reports v%s instead of v%s"
                        % (dst_native_ver_path, native_disk_ver, new_ver)
                    )

            # Switch default UI mode to native so the updated native shell opens next
            _set_ui_mode("native")

            # Arm 15-second startup failure watchdog for next launch (stored in ~/.local/state, never ~/.config)
            _write_pending_update_marker(updated_root, updated_root + ".prev", disk_ver or new_ver, VERSION)

            _set_de_update_state(
                stage="installing",
                stageLabel="Finalizing",
                progressPct=96,
                message="Finalizing BuildSlateDE %s installation…" % target_version,
            )

            # Always use in-place restart (os.execv) so both App Mode and DE Session Mode
            # cleanly reload launcher.py + the updated native Qt6/QML shell immediately without
            # leaving the user stuck on a dead Restart button or kicking them back to SDDM.
            action_mode = "restart"
            _de_push_notification(
                "System Update",
                "BuildSlateDE %s Installed" % target_version,
                "Restarting BuildSlateDE shell to launch %s…" % target_version,
            )
            _set_de_update_state(
                ok=True,
                running=False,
                stage="restarting",
                stageLabel="Complete",
                progressPct=100,
                message="Updated to %s! Restarting BuildSlateDE shell…" % target_version,
                shouldReloadShell=True,
            )
            if not DRY_LAUNCH:
                def _delayed_relogin():
                    time.sleep(1.1)
                    _perform_power_action(action_mode)
                threading.Thread(target=_delayed_relogin, daemon=True).start()
        except Exception as exc:
            if _is_cancelled():
                return
            _set_de_update_state(
                ok=False,
                running=False,
                stage="error",
                stageLabel="Error",
                progressPct=0,
                error=str(exc) or "Update failed",
                message="Update failed: %s" % (str(exc) or "unknown error"),
                shouldReloadShell=False,
            )
        finally:
            if tmp_dir:
                try:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                except Exception:
                    pass

    threading.Thread(target=_run_update, daemon=True).start()
    return _desktop_update_status()


def _desktop_cancel_update():
    """Cancel an in-flight or stuck update and unlock the updater UI safely."""
    global _DE_UPDATE_RUN_ID
    with _DE_UPDATE_LOCK:
        stage = str(_DE_UPDATE_STATE.get("stage") or "idle")
        if stage in ("restarting", "done"):
            return dict(_DE_UPDATE_STATE)
        _DE_UPDATE_RUN_ID += 1
        _DE_UPDATE_CANCEL_EVENT.set()
        _DE_UPDATE_STATE.update({
            "ok": True,
            "running": False,
            "stage": "cancelled",
            "stageLabel": "Cancelled",
            "progressPct": 0,
            "downloadedBytes": 0,
            "totalBytes": 0,
            "error": "",
            "message": "Update cancelled. Press Check for Updates or Install and Update to try again.",
            "requiresChecksumConfirm": False,
            "shouldReloadShell": False,
        })
        snap = dict(_DE_UPDATE_STATE)
    log("Update cancelled by user (previous stage=%s)" % stage)
    return snap


def _desktop_list_displays():
    displays = []
    if shutil.which("wlr-randr"):
        try:
            out = subprocess.run(["wlr-randr"], capture_output=True, text=True, timeout=4).stdout
            cur = None
            for line in out.splitlines():
                if not line.startswith(" ") and line.strip():
                    parts = line.split()
                    cur = {
                        "output": parts[0],
                        "name": line.strip()[:64],
                        "primary": len(displays) == 0,
                        "enabled": True,
                        "resolution": "1920x1080",
                        "refreshHz": 60,
                        "scale": 1.0,
                        "vrr": False,
                        "hdr": False,
                        "modes": [],
                        "rates": [60],
                    }
                    displays.append(cur)
                elif cur:
                    s = line.strip()
                    m = re.match(r"^(\d+x\d+)\s+px,\s+([\d.]+)\s+Hz(.*)$", s)
                    if m:
                        res, hz_f, tail = m.group(1), float(m.group(2)), m.group(3)
                        hz = int(round(hz_f))
                        if res not in cur["modes"]:
                            cur["modes"].append(res)
                        if hz not in cur["rates"]:
                            cur["rates"].append(hz)
                        if "current" in tail:
                            cur["resolution"] = res
                            cur["refreshHz"] = hz
                    elif s.startswith("Scale:"):
                        try:
                            cur["scale"] = float(s.split(":", 1)[1].strip())
                        except Exception:
                            pass
                    elif s.startswith("Adaptive Sync:"):
                        cur["vrr"] = "enabled" in s.lower()
        except Exception:
            pass
    if not displays and shutil.which("xrandr"):
        try:
            out = subprocess.run(["xrandr", "--query"], capture_output=True, text=True, timeout=4).stdout
            cur = None
            for line in out.splitlines():
                m_out = re.match(r"^([A-Za-z0-9._-]+)\s+connected", line)
                if m_out:
                    cur = {
                        "output": m_out.group(1),
                        "name": m_out.group(1),
                        "primary": "primary" in line,
                        "enabled": True,
                        "resolution": "1920x1080",
                        "refreshHz": 60,
                        "scale": 1.0,
                        "vrr": False,
                        "hdr": False,
                        "modes": [],
                        "rates": [60],
                    }
                    displays.append(cur)
                elif cur and line.startswith("   "):
                    m_mode = re.match(r"^\s+(\d+x\d+)\s+([\d.]+)(\*)?", line)
                    if m_mode:
                        res, hz = m_mode.group(1), int(round(float(m_mode.group(2))))
                        if res not in cur["modes"]:
                            cur["modes"].append(res)
                        if hz not in cur["rates"]:
                            cur["rates"].append(hz)
                        if m_mode.group(3) == "*":
                            cur["resolution"] = res
                            cur["refreshHz"] = hz
        except Exception:
            pass
    if not displays:
        displays = [{
            "output": "Display-1",
            "name": "Primary Display",
            "primary": True,
            "enabled": True,
            "resolution": "1920x1080",
            "refreshHz": 60,
            "scale": 1.0,
            "vrr": False,
            "hdr": False,
            "modes": ["3840x2160", "2560x1440", "1920x1080"],
            "rates": [60, 120, 144],
        }]
    qst = _quick_controls_status()
    return {
        "ok": True,
        "displays": displays,
        "brightness": int(qst.get("brightness", 80)),
        "nightLightEnabled": bool(qst.get("nightLightEnabled", False)),
        "nightLightTemp": 4500,
    }


def _desktop_apply_display(req):
    if isinstance(req.get("brightness"), (int, float)) and shutil.which("brightnessctl"):
        pct = max(10, min(100, int(round(float(req["brightness"])))))
        subprocess.run(["brightnessctl", "set", "%d%%" % pct], capture_output=True, timeout=4)
    out_name = str(req.get("output") or "").strip()
    if out_name and re.match(r"^[A-Za-z0-9._-]{1,32}$", out_name):
        res = str(req.get("resolution") or "").strip()
        hz = max(24, min(360, int(round(float(req.get("refreshHz") or 60)))))
        scale = max(0.5, min(3.0, float(req.get("scale") or 1.0)))
        vrr = bool(req.get("vrr"))
        if res and re.match(r"^\d{3,4}x\d{3,4}$", res):
            if shutil.which("wlr-randr"):
                subprocess.run([
                    "wlr-randr", "--output", out_name,
                    "--mode", "%s@%dHz" % (res, hz),
                    "--scale", ("%.2f" % scale).rstrip("0").rstrip("."),
                    "--adaptive-sync", "enabled" if vrr else "disabled",
                ], capture_output=True, timeout=6)
            elif shutil.which("xrandr"):
                subprocess.run(["xrandr", "--output", out_name, "--mode", res, "--rate", str(hz)], capture_output=True, timeout=6)
            _de_push_notification("Display", "%s Updated" % out_name, "%s @ %dHz" % (res, hz))
    return _desktop_list_displays()


def _desktop_network_status():
    res = {"ok": True, "wifiEnabled": False, "ethernetConnected": False, "ethernetName": "", "activeSsid": "", "ipAddress": "", "networks": []}
    if not shutil.which("nmcli"):
        return res
    try:
        radio = subprocess.run(["nmcli", "radio", "wifi"], capture_output=True, text=True, timeout=4).stdout.strip().lower()
        res["wifiEnabled"] = radio == "enabled"
        devs = subprocess.run(["nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "dev"], capture_output=True, text=True, timeout=4).stdout
        for line in devs.splitlines():
            parts = line.split(":")
            if len(parts) >= 4 and parts[1] == "ethernet" and parts[2] == "connected":
                res["ethernetConnected"] = True
                res["ethernetName"] = parts[0]
        ip_out = subprocess.run(["hostname", "-I"], capture_output=True, text=True, timeout=3).stdout.strip().split()
        if ip_out:
            res["ipAddress"] = ip_out[0]
        if res["wifiEnabled"]:
            wout = subprocess.run(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list"], capture_output=True, text=True, timeout=6).stdout
            seen = set()
            for line in wout.splitlines():
                parts = line.split(":")
                if len(parts) < 4:
                    continue
                in_use, ssid, sig, sec = parts[0] == "*", parts[1].strip(), parts[2], parts[3]
                if not ssid or ssid in seen:
                    continue
                seen.add(ssid)
                if in_use:
                    res["activeSsid"] = ssid
                res["networks"].append({
                    "ssid": ssid,
                    "signal": int(sig) if sig.isdigit() else 50,
                    "security": sec or "Open",
                    "connected": in_use,
                    "saved": in_use,
                })
    except Exception:
        pass
    return res


def _desktop_bluetooth_status():
    res = {"ok": True, "powered": False, "scanning": False, "devices": []}
    if not shutil.which("bluetoothctl"):
        return res
    try:
        show = subprocess.run(["bluetoothctl", "show"], capture_output=True, text=True, timeout=4).stdout
        res["powered"] = "Powered: yes" in show
        devs = subprocess.run(["bluetoothctl", "devices"], capture_output=True, text=True, timeout=4).stdout
        for line in devs.splitlines():
            m = re.match(r"^Device\s+(([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2})\s+(.+)$", line.strip())
            if not m:
                continue
            mac, name = m.group(1), m.group(3).strip()
            info_txt = subprocess.run(["bluetoothctl", "info", mac], capture_output=True, text=True, timeout=3).stdout
            connected = "Connected: yes" in info_txt
            paired = "Paired: yes" in info_txt
            kind = "audio" if re.search(r"audio|headset|headphone", info_txt, re.I) else ("gamepad" if re.search(r"input-gaming|controller|dualsense|xbox|8bitdo", info_txt + " " + name, re.I) else "device")
            res["devices"].append({"mac": mac, "name": name, "kind": kind, "paired": paired, "connected": connected, "battery": None})
    except Exception:
        pass
    return res


def _desktop_audio_devices():
    res = {"ok": True, "defaultSink": "", "defaultSource": "", "sinks": [], "sources": []}
    if not shutil.which("pactl"):
        return res
    try:
        info_out = subprocess.run(["pactl", "info"], capture_output=True, text=True, timeout=4).stdout
        for line in info_out.splitlines():
            if line.startswith("Default Sink:"):
                res["defaultSink"] = line.split(":", 1)[1].strip()
            elif line.startswith("Default Source:"):
                res["defaultSource"] = line.split(":", 1)[1].strip()
        for kind, key in (("sinks", "sinks"), ("sources", "sources")):
            raw = subprocess.run(["pactl", "-f", "json", "list", kind], capture_output=True, text=True, timeout=4).stdout
            if raw.strip().startswith("["):
                arr = json.loads(raw)
                for item in arr:
                    name = str(item.get("name") or "")
                    if kind == "sources" and name.endswith(".monitor"):
                        continue
                    res[key].append({
                        "id": name,
                        "name": str(item.get("description") or name),
                        "volume": 75,
                        "muted": bool(item.get("mute", False)),
                    })
    except Exception:
        pass
    return res


def _desktop_storage_list():
    drives = []
    if shutil.which("lsblk"):
        try:
            raw = subprocess.run(["lsblk", "-J", "-b", "-o", "NAME,LABEL,FSTYPE,MOUNTPOINT,SIZE,RM"], capture_output=True, text=True, timeout=4).stdout
            data = json.loads(raw)
            def walk(nodes):
                for n in nodes or []:
                    mp = n.get("mountpoint")
                    if mp and isinstance(mp, str) and not mp.startswith(("/boot", "/snap")):
                        total_gb = max(1, int(round(int(n.get("size") or 0) / (1024 ** 3))))
                        used_gb = 0
                        try:
                            st = os.statvfs(mp)
                            used_gb = max(0, int(round(((st.f_blocks - st.f_bavail) * st.f_frsize) / (1024 ** 3))))
                        except Exception:
                            pass
                        drives.append({
                            "id": str(n.get("name") or mp),
                            "label": str(n.get("label") or ("Linux Root" if mp == "/" else os.path.basename(mp) or n.get("name"))),
                            "device": "/dev/" + str(n.get("name") or ""),
                            "mountpoint": mp,
                            "fs": str(n.get("fstype") or "linux"),
                            "totalGb": total_gb,
                            "usedGb": min(total_gb, used_gb),
                            "removable": bool(n.get("rm")),
                            "mounted": True,
                        })
                    walk(n.get("children"))
            walk(data.get("blockdevices"))
        except Exception:
            pass
    return drives


def _desktop_power_profile():
    if shutil.which("powerprofilesctl"):
        try:
            p = subprocess.run(["powerprofilesctl", "get"], capture_output=True, text=True, timeout=3).stdout.strip().lower()
            if p in ("power-saver", "balanced", "performance"):
                return p
        except Exception:
            pass
    return "balanced"


def _desktop_windows_list():
    wins = []
    try:
        lib_items, _ = _SERVER_REF.library.get() if _SERVER_REF and hasattr(_SERVER_REF, "library") else ([], {})
        for t in _list_running_tasks(lib_items):
            wins.append({
                "id": str(t.get("id") or t.get("pid") or t.get("title")),
                "title": str(t.get("title") or "Window"),
                "appId": str(t.get("id") or "app"),
                "pid": int(t.get("pid") or 0),
                "workspace": 1,
                "focused": False,
                "minimized": False,
                "tile": "none",
            })
    except Exception:
        pass
    return wins


_active_lock = threading.Lock()
_ACTIVE_RUNS = []
_PENDING_LAUNCH_UNTIL = 0.0
_PENDING_STEAM_APPIDS = {}  # str(appid) -> started_monotonic
_LAUNCH_GUARD_TOKEN = 0
_GUIDE_TOGGLE_SEQ = 0
_GUIDE_WM_GEN = 0
_GUIDE_WM_LOCK = threading.Lock()
_BRIDGE_STATE = {"mode": "off", "item_id": "", "title": "", "phase": "", "appid": "", "guideOpen": False}


def _flush_run_playtime_entry(entry):
    if not isinstance(entry, dict) or entry.get("recorded"):
        return
    tid = entry.get("track_item_id")
    t0 = entry.get("started_at")
    entry["recorded"] = True
    if not tid or not t0:
        return
    elapsed = max(0.0, time.time() - float(t0))
    if elapsed >= 15.0:
        mins = max(1, int(round(elapsed / 60.0)))
        _record_playtime_delta(tid, mins)
        log("Recorded +%dm session playtime for %s" % (mins, tid))


def _register_active_run(proc, item_type, title, appid=None, item_id=None, track_item_id=None):
    with _active_lock:
        _ACTIVE_RUNS.append({
            "pid": proc.pid,
            "proc": proc,
            "type": "app" if item_type == "app" else "game",
            "title": str(title or ""),
            "appid": str(appid) if appid else "",
            "item_id": str(item_id) if item_id else "",
            "track_item_id": str(track_item_id) if track_item_id else "",
            "started_at": time.time(),
            "recorded": False,
        })
    try:
        _INPUT_SERVICE_BRIDGE.sync_game_state(True)
    except Exception:
        pass


def _unregister_active_run(pid):
    entry = None
    with _active_lock:
        kept = []
        for e in _ACTIVE_RUNS:
            if e.get("pid") == pid and entry is None:
                entry = e
            else:
                kept.append(e)
        _ACTIVE_RUNS[:] = kept
    if entry:
        _flush_run_playtime_entry(entry)
    try:
        _INPUT_SERVICE_BRIDGE.sync_game_state(None)
    except Exception:
        pass


def _detect_running_steam_appids():
    running = set()
    try:
        my_pid = os.getpid()
        for pid_str in os.listdir("/proc"):
            if not pid_str.isdigit() or int(pid_str) == my_pid:
                continue
            try:
                with open("/proc/%s/cmdline" % pid_str, "rb") as f:
                    cmd = f.read().replace(b"\x00", b" ").decode("utf-8", "replace")
                if not cmd:
                    continue
                m = re.search(r"SteamLaunch\s+AppId=(\d+)", cmd)
                if m and m.group(1) != "0":
                    running.add(m.group(1))
                    continue
                cmd_low = cmd.lower()
                if not any(k in cmd_low for k in ("steamapps", "proton", "reaper", "wine", "pressure-vessel")):
                    continue
            except OSError:
                continue
            try:
                with open("/proc/%s/environ" % pid_str, "rb") as f:
                    env_bytes = f.read()
                m2 = re.search(rb"(?:^|\x00)SteamAppId=(\d+)(?:\x00|$)", env_bytes)
                if m2 and m2.group(1) != b"0":
                    running.add(m2.group(1).decode("ascii", "ignore"))
            except OSError:
                pass
    except OSError:
        pass
    return running


def _webapp_pids():
    webapp_dir = os.path.join(CONFIG_DIR, "webapp-profile")
    cloud_prefix = os.path.join(CONFIG_DIR, "cloud-profile-")
    pids = []
    try:
        my_pid = os.getpid()
        for pid_str in os.listdir("/proc"):
            if not pid_str.isdigit():
                continue
            pid_i = int(pid_str)
            if pid_i == my_pid:
                continue
            try:
                with open("/proc/%s/cmdline" % pid_str, "rb") as f:
                    cmd = f.read().replace(b"\x00", b" ").decode("utf-8", "replace")
                if webapp_dir in cmd or cloud_prefix in cmd:
                    pids.append(pid_i)
            except OSError:
                continue
    except OSError:
        pass
    return pids


def _has_active_launch_session():
    now = time.monotonic()
    with _active_lock:
        if _ACTIVE_RUNS:
            return True
        if now < _PENDING_LAUNCH_UNTIL:
            return True
        tracked_appids = set(_PENDING_STEAM_APPIDS.keys())
    if _webapp_pids():
        return True
    if tracked_appids:
        live_appids = _detect_running_steam_appids()
        if tracked_appids & live_appids:
            return True
    return False


def _clear_launch_tracking(clear_steam=True):
    global _PENDING_LAUNCH_UNTIL, _LAUNCH_GUARD_TOKEN
    with _active_lock:
        _PENDING_LAUNCH_UNTIL = 0.0
        _LAUNCH_GUARD_TOKEN += 1
        if clear_steam:
            _PENDING_STEAM_APPIDS.clear()
        _BRIDGE_STATE["mode"] = "off"
        _BRIDGE_STATE["item_id"] = ""
        _BRIDGE_STATE["title"] = ""
        _BRIDGE_STATE["phase"] = ""
        _BRIDGE_STATE["appid"] = ""
        _BRIDGE_STATE["guideOpen"] = False
    try:
        _INPUT_SERVICE_BRIDGE.sync_game_state(False)
    except Exception:
        pass
    if not DRY_LAUNCH:
        _set_launcher_layer(keep_above=False, focus=True)


def exit_running_items(mode="apps"):
    want_all = (mode == "all")
    stopped = 0
    targets = []
    with _active_lock:
        for e in list(_ACTIVE_RUNS):
            if want_all or e.get("type") == "app":
                targets.append(e)
        tracked_appids = set(_PENDING_STEAM_APPIDS.keys()) if want_all else set()

    for e in targets:
        pid = e.get("pid")
        proc = e.get("proc")
        if not pid:
            continue
        try:
            pgid = os.getpgid(pid)
            os.killpg(pgid, signal.SIGTERM)
            stopped += 1
        except ProcessLookupError:
            pass
        except Exception:
            try:
                if proc:
                    proc.terminate()
                    stopped += 1
            except Exception:
                pass
        _unregister_active_run(pid)

    # Stop launched Chromium webapp-profile windows (YouTube/Twitch apps)
    for pid_i in _webapp_pids():
        try:
            os.kill(pid_i, signal.SIGTERM)
            stopped += 1
        except OSError:
            continue

    # If in "all" mode, also stop tracked Steam game processes if still alive
    if want_all and tracked_appids:
        try:
            my_pid = os.getpid()
            for pid_str in os.listdir("/proc"):
                if not pid_str.isdigit() or int(pid_str) == my_pid:
                    continue
                matched = False
                try:
                    with open("/proc/%s/cmdline" % pid_str, "rb") as f:
                        cmd = f.read().replace(b"\x00", b" ").decode("utf-8", "replace")
                    m = re.search(r"SteamLaunch\s+AppId=(\d+)", cmd)
                    if m and m.group(1) in tracked_appids:
                        matched = True
                except OSError:
                    pass
                if not matched:
                    try:
                        with open("/proc/%s/environ" % pid_str, "rb") as f:
                            env_bytes = f.read()
                        m2 = re.search(rb"(?:^|\x00)SteamAppId=(\d+)(?:\x00|$)", env_bytes)
                        if m2 and m2.group(1).decode("ascii", "ignore") in tracked_appids:
                            matched = True
                    except OSError:
                        pass
                if matched:
                    try:
                        os.kill(int(pid_str), signal.SIGTERM)
                        stopped += 1
                    except OSError:
                        pass
        except OSError:
            pass

    _clear_launch_tracking(clear_steam=want_all)
    return stopped


_JS_EVENT = struct.Struct("<IhBB")
_JSIOCGAXES = 0x80016A11  # _IOR('j', 0x11, 1)
_JSIOCGNAME_128 = 0x80806A13  # _IOR('j', 0x13, 128)
_JSIOCGAXMAP = 0x80406A32  # _IOR('j', 0x32, 64)
_JSIOCGBTNMAP = 0x84006A34  # _IOR('j', 0x34, 1024)

_LIVE_PAD_STATE = {
    "connected": False,
    "id": "Xbox 360 Controller (BuildSlateDE Bridge)",
    "name": "",
    "driver": "",
    "vendor": "",
    "product": "",
    "protocol": "standard",
    "hasSeparatePaddles": False,
    "paddleSource": "none",
    "evdevKeycodes": [],
    "axes": [0.0, 0.0, 0.0, 0.0],
    "buttons": [0.0] * 32,
    "suppressed": False,
    "lastEventAt": 0,
}

_LINUX_BTN_TO_W3C = {
    0x130: 0,   # BTN_SOUTH -> A
    0x131: 1,   # BTN_EAST -> B
    0x134: 2,   # BTN_WEST -> X
    0x133: 3,   # BTN_NORTH -> Y
    0x136: 4,   # BTN_TL -> LB
    0x137: 5,   # BTN_TR -> RB
    0x138: 6,   # BTN_TL2 -> LT
    0x139: 7,   # BTN_TR2 -> RT
    0x13A: 8,   # BTN_SELECT -> Back/View
    0x13B: 9,   # BTN_START -> Start/Menu
    0x13D: 10,  # BTN_THUMBL -> L3
    0x13E: 11,  # BTN_THUMBR -> R3
    0x220: 12,  # BTN_DPAD_UP
    0x221: 13,  # BTN_DPAD_DOWN
    0x222: 14,  # BTN_DPAD_LEFT
    0x223: 15,  # BTN_DPAD_RIGHT
    0x13C: 16,  # BTN_MODE -> Guide/Home
    0x224: 17,  # BTN_GRIPL -> L4 Back Paddle
    0x13F: 17,  # Steam Deck / custom L4 grip alias
    0x225: 18,  # BTN_GRIPR -> R4 Back Paddle
    0x226: 19,  # BTN_GRIPL2 -> L5
    0x227: 20,  # BTN_GRIPR2 -> R5
    0x132: 21,  # BTN_C
    0x135: 22,  # BTN_Z
}
for _hi in range(16):
    _LINUX_BTN_TO_W3C[0x2C0 + _hi] = 17 + min(14, _hi)

_EVIOCGID = 0x80084502
_EVIOCGNAME_128 = 0x80804506
_EVIOCGBIT_KEY_96 = 0x80604521
_EVIOCGBIT_ABS_8 = 0x80084523
_EV_ABS = 0x03
_UI_SET_EVBIT = 0x40045564
_UI_SET_KEYBIT = 0x40045565
_UI_SET_RELBIT = 0x40045566
_UI_DEV_SETUP = 0x405C5503
_UI_DEV_CREATE = 0x5501
_UI_DEV_DESTROY = 0x5502
_INPUT_EVENT = struct.Struct("llHHi")

_EV_SYN = 0x00
_EV_KEY = 0x01
_EV_REL = 0x02
_REL_X = 0x00
_REL_Y = 0x01
_REL_WHEEL = 0x08
_KEY_ESC = 1
_KEY_ENTER = 28
_KEY_UP = 103
_KEY_LEFT = 105
_KEY_RIGHT = 106
_KEY_DOWN = 108
_BTN_LEFT = 0x110
_BTN_RIGHT = 0x111

_XDO_KEY_MAP = {
    _KEY_UP: "Up",
    _KEY_DOWN: "Down",
    _KEY_LEFT: "Left",
    _KEY_RIGHT: "Right",
    _KEY_ENTER: "Return",
    _KEY_ESC: "Escape",
}
_YDO_KEY_MAP = {
    _KEY_UP: "103",
    _KEY_DOWN: "108",
    _KEY_LEFT: "105",
    _KEY_RIGHT: "106",
    _KEY_ENTER: "28",
    _KEY_ESC: "1",
}


class _VirtualInputBridge:
    """Translates gamepad navigation & cursor actions to OS key/mouse events."""

    def __init__(self):
        self.fd = None
        self.backend = "none"
        self._xdotool = shutil.which("xdotool")
        self._ydotool = shutil.which("ydotool")
        self._ydotool_socket = ""
        for sock_cand in (
            os.environ.get("YDOTOOL_SOCKET") or "",
            "/run/user/%d/.ydotool_socket" % os.getuid(),
            "/tmp/.ydotool_socket",
        ):
            if sock_cand and os.path.exists(sock_cand):
                self._ydotool_socket = sock_cand
                break

    def _ydo_env(self):
        env = dict(os.environ)
        if self._ydotool_socket and "YDOTOOL_SOCKET" not in env:
            env["YDOTOOL_SOCKET"] = self._ydotool_socket
        return env

    def ensure_open(self):
        if self.fd is not None:
            return True
        if os.path.exists("/dev/uinput"):
            fd = None
            try:
                fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
                fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_SYN)
                fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_KEY)
                fcntl.ioctl(fd, _UI_SET_EVBIT, _EV_REL)
                fcntl.ioctl(fd, _UI_SET_RELBIT, _REL_X)
                fcntl.ioctl(fd, _UI_SET_RELBIT, _REL_Y)
                fcntl.ioctl(fd, _UI_SET_RELBIT, _REL_WHEEL)
                for kc in (_KEY_ESC, _KEY_ENTER, _KEY_UP, _KEY_LEFT, _KEY_RIGHT, _KEY_DOWN, _BTN_LEFT, _BTN_RIGHT):
                    fcntl.ioctl(fd, _UI_SET_KEYBIT, kc)
                try:
                    setup = struct.pack("HHHH80sI", 0x03, 0x28DE, 0x11FF, 1, b"BuildSlateDE Input Bridge", 0)
                    fcntl.ioctl(fd, _UI_DEV_SETUP, setup)
                except OSError:
                    udev = struct.pack("80sHHHHI", b"BuildSlateDE Input Bridge", 0x03, 0x28DE, 0x11FF, 1, 0) + (b"\x00" * (1116 - 92))
                    os.write(fd, udev)
                fcntl.ioctl(fd, _UI_DEV_CREATE)
                self.fd = fd
                self.backend = "uinput"
                return True
            except OSError:
                if fd is not None:
                    try:
                        os.close(fd)
                    except Exception:
                        pass
                self.fd = None
        if self._ydotool:
            self.backend = "ydotool"
            return True
        if self._xdotool:
            self.backend = "xdotool"
            return True
        self.backend = "none"
        return False

    def close(self):
        if self.fd is not None:
            try:
                fcntl.ioctl(self.fd, _UI_DEV_DESTROY)
            except OSError:
                pass
            try:
                os.close(self.fd)
            except OSError:
                pass
            self.fd = None
        self.backend = "none"

    def _emit_uinput(self, ev_type, code, val):
        if self.fd is None:
            return
        try:
            os.write(self.fd, _INPUT_EVENT.pack(0, 0, ev_type, code, int(val)))
            os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_SYN, 0, 0))
        except OSError:
            self.close()

    def tap_key(self, code):
        if not self.ensure_open():
            return
        if self.fd is not None:
            try:
                os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_KEY, code, 1))
                os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_SYN, 0, 0))
                os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_KEY, code, 0))
                os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_SYN, 0, 0))
            except OSError:
                self.close()
        elif self.backend == "ydotool" and self._ydotool:
            yk = _YDO_KEY_MAP.get(code)
            if yk:
                subprocess.Popen([self._ydotool, "key", yk + ":1", yk + ":0"], env=self._ydo_env(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elif self.backend == "xdotool" and self._xdotool:
            xk = _XDO_KEY_MAP.get(code)
            if xk:
                subprocess.Popen([self._xdotool, "key", "--clearmodifiers", xk], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def set_button(self, code, pressed):
        if not self.ensure_open():
            return
        if self.fd is not None:
            self._emit_uinput(_EV_KEY, code, 1 if pressed else 0)
        elif self.backend == "xdotool" and self._xdotool:
            btn = "1" if code == _BTN_LEFT else "3"
            subprocess.Popen(
                [self._xdotool, "mousedown" if pressed else "mouseup", btn],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        elif self.backend == "ydotool" and self._ydotool and pressed:
            clk = "0xC0" if code == _BTN_LEFT else "0xC1"
            subprocess.Popen([self._ydotool, "click", clk], env=self._ydo_env(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def move_rel(self, dx, dy):
        dx_i = int(round(dx))
        dy_i = int(round(dy))
        if dx_i == 0 and dy_i == 0:
            return
        if not self.ensure_open():
            return
        if self.fd is not None:
            try:
                if dx_i:
                    os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_REL, _REL_X, dx_i))
                if dy_i:
                    os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_REL, _REL_Y, dy_i))
                os.write(self.fd, _INPUT_EVENT.pack(0, 0, _EV_SYN, 0, 0))
            except OSError:
                self.close()
        elif self.backend == "ydotool" and self._ydotool:
            subprocess.Popen([self._ydotool, "mousemove", "--", str(dx_i), str(dy_i)], env=self._ydo_env(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elif self.backend == "xdotool" and self._xdotool:
            subprocess.Popen([self._xdotool, "mousemove_relative", "--", str(dx_i), str(dy_i)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def scroll_rel(self, step):
        step_i = int(step)
        if step_i == 0:
            return
        if not self.ensure_open():
            return
        if self.fd is not None:
            self._emit_uinput(_EV_REL, _REL_WHEEL, step_i)
        elif self.backend == "xdotool" and self._xdotool:
            btn = "4" if step_i > 0 else "5"
            subprocess.Popen([self._xdotool, "click", btn], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def _detect_js_device_info(fd):
    """Return (name, w3c_btn_map, is_phantom) for a /dev/input/js* file descriptor."""
    dev_name = ""
    try:
        nbuf = bytearray(128)
        fcntl.ioctl(fd, _JSIOCGNAME_128, nbuf)
        dev_name = nbuf.split(b"\x00", 1)[0].decode("utf-8", "replace").strip()
    except OSError:
        dev_name = "Linux Gamepad"
    low = dev_name.lower()
    is_phantom = any(k in low for k in ("motion sensor", "gyro", "accelerometer", "imu", "touchpad"))
    btn_map = {}
    try:
        bbuf = bytearray(1024)
        fcntl.ioctl(fd, _JSIOCGBTNMAP, bbuf)
        raw_codes = []
        for idx in range(64):
            code = struct.unpack_from("<H", bbuf, idx * 2)[0]
            if code == 0:
                continue
            raw_codes.append((idx, code))
        has_happy_1_4 = any(0x2C0 <= c <= 0x2C3 for _, c in raw_codes)
        for idx, code in raw_codes:
            if 0x2C4 <= code <= 0x2C7:
                # xone maps Elite P1-P4 exclusively to BTN_TRIGGER_HAPPY5..8 -> slots 17..20
                btn_map[idx] = (21 + (code - 0x2C4)) if has_happy_1_4 else (17 + (code - 0x2C4))
            elif code in _LINUX_BTN_TO_W3C:
                btn_map[idx] = _LINUX_BTN_TO_W3C[code]
            elif 0x120 <= code <= 0x12F:
                btn_map[idx] = code - 0x120
    except OSError:
        pass
    if not btn_map:
        btn_map = {
            0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5,
            6: 8, 7: 9, 8: 16, 9: 10, 10: 11,
            11: 12, 12: 13, 13: 14, 14: 15,
        }
    return dev_name or "Linux Gamepad", btn_map, is_phantom


def _sysfs_driver_for_evdev(ev_path):
    """Best-effort kernel driver name lookup for /dev/input/eventN."""
    base = os.path.basename(ev_path)
    for rel in (
        "/sys/class/input/%s/device/device/driver" % base,
        "/sys/class/input/%s/device/driver" % base,
    ):
        try:
            if os.path.islink(rel):
                return os.path.basename(os.readlink(rel))
        except OSError:
            pass
    return ""


def _read_evdev_gamepad_meta(fd, ev_path):
    """Inspect an /dev/input/event* fd; returns metadata dict if it is a gamepad/paddle device, else None."""
    name = ""
    try:
        nbuf = bytearray(128)
        fcntl.ioctl(fd, _EVIOCGNAME_128, nbuf)
        name = nbuf.split(b"\x00", 1)[0].decode("utf-8", "replace").strip()
    except OSError:
        name = os.path.basename(ev_path)
    low = name.lower()
    if any(k in low for k in ("motion sensor", "gyro", "accelerometer", "imu", "touchpad", "buildslatede input bridge", "ydotool")):
        return None
    try:
        kbuf = bytearray(96)
        fcntl.ioctl(fd, _EVIOCGBIT_KEY_96, kbuf)
    except OSError:
        return None

    def _has_bit(code):
        return bool(kbuf[code // 8] & (1 << (code % 8)))

    # Must have gamepad/joystick/paddle codes (not a plain mouse/keyboard)
    pad_codes = []
    for c in range(0x120, 0x140):
        if _has_bit(c):
            pad_codes.append(c)
    for c in range(0x220, 0x228):
        if _has_bit(c):
            pad_codes.append(c)
    for c in range(0x2C0, 0x2D0):
        if _has_bit(c):
            pad_codes.append(c)
    has_typing_keys = any(_has_bit(kc) for kc in range(0x1E, 0x33))  # KEY_A..KEY_M range
    is_ctrl_consumer = any(k in low for k in (
        "xbox", "x-box", "microsoft", "8bitdo", "dualsense", "dualshock",
        "playstation", "nintendo", "switch", "pro controller", "gamepad",
        "controller", "joystick", "gamesir", "gulikit", "flydigi", "hori",
        "razer", "powera", "steelseries", "steam", "valve", "dinput",
        "consumer control", "wireless", "bluetooth", "hid ",
    ))
    has_guide_key = _has_bit(0xAC) or _has_bit(0x16A)
    if not pad_codes and not (not has_typing_keys and is_ctrl_consumer and has_guide_key):
        return None
    if _has_bit(0xAC) and (pad_codes or is_ctrl_consumer):
        pad_codes.append(0xAC)
    if _has_bit(0x16A) and (pad_codes or is_ctrl_consumer):
        pad_codes.append(0x16A)

    vendor = ""
    product = ""
    try:
        idbuf = bytearray(8)
        fcntl.ioctl(fd, _EVIOCGID, idbuf)
        _, v_id, p_id, _ = struct.unpack("<HHHH", idbuf)
        vendor = "%04x" % v_id
        product = "%04x" % p_id
    except OSError:
        pass

    driver = _sysfs_driver_for_evdev(ev_path)
    has_happy_1_4 = any(0x2C0 <= c <= 0x2C3 for c in pad_codes)
    ev_btn_map = {}
    for c in pad_codes:
        if c == 0xAC:  # KEY_HOMEPAGE on controller HID Consumer Control
            ev_btn_map[c] = 16
        elif 0x2C4 <= c <= 0x2C7:
            ev_btn_map[c] = (21 + (c - 0x2C4)) if has_happy_1_4 else (17 + (c - 0x2C4))
        elif c in _LINUX_BTN_TO_W3C:
            ev_btn_map[c] = _LINUX_BTN_TO_W3C[c]
        elif 0x120 <= c <= 0x12F:
            ev_btn_map[c] = c - 0x120

    abs_info = {}
    try:
        abuf = bytearray(8)
        fcntl.ioctl(fd, _EVIOCGBIT_ABS_8, abuf)
        for ax_code in (0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x09, 0x0A, 0x10, 0x11):
            if abuf[ax_code // 8] & (1 << (ax_code % 8)):
                try:
                    ib = bytearray(24)
                    fcntl.ioctl(fd, 0x80184540 + ax_code, ib)
                    _, mn, mx, _, _, _ = struct.unpack("<iiiiii", ib)
                    abs_info[ax_code] = (mn, mx)
                except OSError:
                    abs_info[ax_code] = (-32767, 32767)
    except OSError:
        pass

    axis_roles = _resolve_linux_abs_axis_roles(abs_info.keys())

    return {
        "path": ev_path,
        "name": name or "Linux Evdev Gamepad",
        "vendor": vendor,
        "product": product,
        "driver": driver,
        "codes": pad_codes,
        "bmap": ev_btn_map,
        "abs": abs_info,
        "axis_roles": axis_roles,
    }


def _resolve_linux_abs_axis_roles(present_codes):
    """Map Linux ABS_* axis codes to semantic roles for both XInput/xpad and DInput HID pads."""
    codes = set(int(c) for c in (present_codes or []))
    roles = {}
    if 0x00 in codes:
        roles[0x00] = "lx"
    if 0x01 in codes:
        roles[0x01] = "ly"
    if 0x10 in codes:
        roles[0x10] = "hatx"
    if 0x11 in codes:
        roles[0x11] = "haty"

    has_rx = 0x03 in codes
    has_ry = 0x04 in codes
    has_z = 0x02 in codes
    has_rz = 0x05 in codes
    has_gas_brake = (0x09 in codes) or (0x0A in codes)

    # DInput HID pads commonly expose Right Stick on ABS_Z (0x02) + ABS_RZ (0x05),
    # either without ABS_RX/ABS_RY or with analog triggers on ABS_BRAKE (0x0A) / ABS_GAS (0x09).
    dinput_z_rz_stick = has_z and has_rz and ((not has_rx and not has_ry) or has_gas_brake)
    if dinput_z_rz_stick:
        roles[0x02] = "rx"
        roles[0x05] = "ry"
        if 0x0A in codes:
            roles[0x0A] = "lt"
        elif has_rx:
            roles[0x03] = "lt"
        if 0x09 in codes:
            roles[0x09] = "rt"
        elif has_ry:
            roles[0x04] = "rt"
    else:
        if has_rx:
            roles[0x03] = "rx"
        if has_ry:
            roles[0x04] = "ry"
        if has_z:
            roles[0x02] = "lt"
        if has_rz:
            roles[0x05] = "rt"
        if 0x0A in codes:
            roles[0x0A] = "lt"
        if 0x09 in codes:
            roles[0x09] = "rt"
    return roles


def _sort_evdev_paths(paths, limit=128):
    """Sort /dev/input/event* paths numerically so event3..event9 and event25+ are never truncated."""
    def _ev_key(p):
        m = re.search(r"(\d+)$", p)
        return (int(m.group(1)) if m else 99999, p)
    return sorted(paths or [], key=_ev_key)[:max(1, int(limit))]


def _is_evdev_keyboard_device(fd, ev_path, excluded_devnodes=None):
    """Return True ONLY for physical typing keyboards capable of Super+G / Alt+Home shortcuts.

    Explicitly excludes every devnode opened by buildslate-input and rejects Bluetooth controller
    consumer-control companion devices so only buildslate-input handles controller Guide/Home keys.
    """
    if excluded_devnodes:
        rp = os.path.realpath(ev_path)
        if ev_path in excluded_devnodes or rp in excluded_devnodes:
            return False
    name = ""
    try:
        nbuf = bytearray(128)
        fcntl.ioctl(fd, _EVIOCGNAME_128, nbuf)
        name = nbuf.split(b"\x00", 1)[0].decode("utf-8", "replace").strip()
    except OSError:
        return False
    low = name.lower()
    if any(k in low for k in (
        "buildslate input virtual mouse",
        "buildslatede input bridge",
        "ydotool",
        "power button",
        "sleep button",
        "video bus",
        "lid switch",
        "pc speaker",
        "consumer control",
        "gamepad",
        "controller",
        "joystick",
        "xbox",
        "x-box",
        "8bitdo",
        "dualsense",
        "dualshock",
        "playstation",
        "nintendo",
        "switch pro",
    )):
        return False
    try:
        kbuf = bytearray(96)
        fcntl.ioctl(fd, _EVIOCGBIT_KEY_96, kbuf)
    except OSError:
        return False

    def _has_bit(code):
        return bool(kbuf[code // 8] & (1 << (code % 8)))

    # Reject anything that exposes gamepad buttons (BTN_SOUTH / BTN_MODE)
    if _has_bit(0x130) or _has_bit(0x13C):
        return False

    # Require genuine typing keyboard keys (KEY_A=30, KEY_ENTER=28, KEY_G=34) plus Super or Alt,
    # OR a split-HID keyboard interface that explicitly names itself "keyboard" and exposes Meta/Super.
    has_typing_keys = _has_bit(30) and _has_bit(28) and _has_bit(34)
    has_super = _has_bit(125) or _has_bit(126)
    has_mod = has_super or _has_bit(56) or _has_bit(100)
    if has_typing_keys and has_mod:
        return True
    if has_super and ("keyboard" in low or "kbd" in low):
        return True
    return False


def _is_evdev_media_volume_device(fd, ev_path, excluded_devnodes=None):
    """Return True for keyboards, remotes, or HID Consumer Control nodes exposing volume/mute keys.

    Read-only watcher only (never EVIOCGRABbed); excludes gamepads and virtual input devices.
    """
    if excluded_devnodes:
        rp = os.path.realpath(ev_path)
        if ev_path in excluded_devnodes or rp in excluded_devnodes:
            return False
    name = ""
    try:
        nbuf = bytearray(128)
        fcntl.ioctl(fd, _EVIOCGNAME_128, nbuf)
        name = nbuf.split(b"\x00", 1)[0].decode("utf-8", "replace").strip()
    except OSError:
        return False
    low = name.lower()
    if any(k in low for k in (
        "buildslate input virtual mouse",
        "buildslatede input bridge",
        "ydotool",
        "gamepad",
        "controller",
        "joystick",
        "xbox",
        "x-box",
        "8bitdo",
        "dualsense",
        "dualshock",
        "playstation",
        "nintendo",
        "switch pro",
    )):
        return False
    try:
        kbuf = bytearray(96)
        fcntl.ioctl(fd, _EVIOCGBIT_KEY_96, kbuf)
    except OSError:
        return False

    def _has_bit(code):
        return bool(kbuf[code // 8] & (1 << (code % 8)))

    if _has_bit(0x130) or _has_bit(0x13C):
        return False
    return _has_bit(113) or _has_bit(114) or _has_bit(115)


def _collect_gamepad_diagnostics():
    """Return kernel driver, protocol, xone availability, and paddle diagnostics."""
    xone_loaded = os.path.isdir("/sys/module/xone") or os.path.isdir("/sys/module/xone_gip")
    xpad_loaded = os.path.isdir("/sys/module/xpad")
    devices = []
    for ev_path in _sort_evdev_paths(glob.glob("/dev/input/event*"), limit=128):
        fd = None
        try:
            fd = os.open(ev_path, os.O_RDONLY | os.O_NONBLOCK)
            meta = _read_evdev_gamepad_meta(fd, ev_path)
            if meta:
                codes = meta.get("codes") or []
                drv = meta.get("driver") or ""
                has_paddles = any((c == 0x13F or 0x224 <= c <= 0x227 or 0x2C0 <= c <= 0x2CF or c in (0x132, 0x135)) for c in codes)
                proto = "dinput"
                if "xone" in drv or "xpadneo" in drv:
                    proto = "xone-gip"
                elif drv == "xpad" or "xbox 360" in meta["name"].lower():
                    proto = "xinput-360"
                devices.append({
                    "path": ev_path,
                    "name": meta["name"],
                    "vendor": meta["vendor"],
                    "product": meta["product"],
                    "driver": drv or "hid",
                    "protocol": proto,
                    "hasSeparatePaddles": has_paddles or ("xone" in drv),
                    "keycodeCount": len(codes),
                })
        except OSError:
            pass
        finally:
            if fd is not None:
                try:
                    os.close(fd)
                except OSError:
                    pass
    return {
        "xoneLoaded": xone_loaded,
        "xpadLoaded": xpad_loaded,
        "devices": devices,
    }


def _detect_js_axis_map(fd):
    """Inspect Linux joystick axis semantic map via JSIOCGAXES + JSIOCGAXMAP (XInput & DInput aware)."""
    roles = {}
    try:
        num_axes = 0
        try:
            nbuf = bytearray(1)
            fcntl.ioctl(fd, _JSIOCGAXES, nbuf)
            num_axes = int(nbuf[0])
        except OSError:
            num_axes = 0
        buf = bytearray(64)
        fcntl.ioctl(fd, _JSIOCGAXMAP, buf)
        if num_axes <= 0 or num_axes > 64:
            # Fallback: stop after last non-zero axis entry (keep index 0 which is ABS_X = 0x00)
            last_nz = 0
            for idx, code in enumerate(buf):
                if code != 0:
                    last_nz = idx
            num_axes = min(64, last_nz + 1)
        active_codes = [buf[i] for i in range(num_axes)]
        code_roles = _resolve_linux_abs_axis_roles(active_codes)
        for idx, code in enumerate(active_codes):
            role = code_roles.get(code)
            if role:
                roles[idx] = role
    except OSError:
        roles = {0: "lx", 1: "ly", 2: "lt", 3: "rx", 4: "ry", 5: "rt", 6: "hatx", 7: "haty"}
    return roles


class _TinyCdpClient:
    """Minimal stdlib RFC 6455 WebSocket client for localhost Chrome DevTools Protocol."""

    def __init__(self, ws_url):
        import socket
        self.sock = None
        self.msg_id = 0
        self.buf = bytearray()
        u = urlparse(ws_url)
        host = u.hostname or "127.0.0.1"
        port = int(u.port or 80)
        path = u.path or "/"
        if u.query:
            path += "?" + u.query
        s = socket.create_connection((host, port), timeout=2.5)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            "GET %s HTTP/1.1\r\n"
            "Host: %s:%d\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        ) % (path, host, port, key)
        s.sendall(req.encode("ascii"))
        hdr = b""
        while b"\r\n\r\n" not in hdr:
            chunk = s.recv(4096)
            if not chunk:
                s.close()
                raise ConnectionError("CDP handshake failed")
            hdr += chunk
        if b"101 " not in hdr.split(b"\r\n", 1)[0]:
            s.close()
            raise ConnectionError("CDP WebSocket upgrade rejected")
        extra_idx = hdr.index(b"\r\n\r\n") + 4
        if extra_idx < len(hdr):
            self.buf.extend(hdr[extra_idx:])
        s.settimeout(1.2)
        self.sock = s

    def close(self):
        if self.sock is not None:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def _send_text(self, txt):
        data = txt.encode("utf-8")
        mask = os.urandom(4)
        n = len(data)
        hdr = bytearray([0x81])
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", n))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", n))
        hdr.extend(mask)
        masked = bytearray(b ^ mask[i % 4] for i, b in enumerate(data))
        self.sock.sendall(bytes(hdr) + bytes(masked))

    def _read_exact(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("CDP socket closed")
            self.buf.extend(chunk)
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def _recv_frame(self):
        while True:
            b1, b2 = self._read_exact(2)
            opcode = b1 & 0x0F
            masked = bool(b2 & 0x80)
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if masked else b""
            payload = self._read_exact(length)
            if masked:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x8:
                raise ConnectionError("CDP close frame")
            if opcode == 0x9:
                # Ping -> respond with Pong
                pong_hdr = bytearray([0x8A, 0x80 | min(125, len(payload))])
                pm = os.urandom(4)
                pong_hdr.extend(pm)
                pong_hdr.extend(bytes(b ^ pm[i % 4] for i, b in enumerate(payload[:125])))
                self.sock.sendall(bytes(pong_hdr))
                continue
            if opcode in (0x1, 0x2):
                return payload.decode("utf-8", "replace")

    def call(self, method, params=None, wait_reply=True):
        self.msg_id += 1
        mid = self.msg_id
        self._send_text(json.dumps({"id": mid, "method": method, "params": params or {}}))
        if not wait_reply:
            # Drain any pending buffered input non-blockingly so socket never stalls
            try:
                self.sock.setblocking(False)
                while True:
                    chunk = self.sock.recv(65536)
                    if not chunk:
                        break
                    self.buf.clear()
            except BlockingIOError:
                pass
            except Exception:
                pass
            finally:
                try:
                    self.sock.settimeout(1.2)
                except Exception:
                    pass
            return {}
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline:
            raw = self._recv_frame()
            try:
                obj = json.loads(raw)
            except Exception:
                continue
            if obj.get("id") == mid:
                return obj
        return {}


def _cdp_list_targets(cdp_port):
    if not cdp_port:
        return []
    try:
        req = urllib.request.Request("http://127.0.0.1:%d/json/list" % int(cdp_port))
        with urllib.request.urlopen(req, timeout=1.0) as resp:
            data = json.loads(resp.read(2 * 1024 * 1024).decode("utf-8", "replace"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _start_cloud_gamepad_cdp_bridge(cdp_port, proc, is_luna=False):
    """Stream physical /dev/input/js* state & Gamepad shim directly into Amazon Luna / xCloud Chromium tabs via CDP."""
    if not cdp_port or DRY_LAUNCH:
        return

    luna_ua_override = {
        "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
        "platform": "Win32",
        "userAgentMetadata": {
            "brands": [
                {"brand": "Not(A:Brand", "version": "99"},
                {"brand": "Google Chrome", "version": "133"},
                {"brand": "Chromium", "version": "133"},
            ],
            "fullVersionList": [
                {"brand": "Not(A:Brand", "version": "99.0.0.0"},
                {"brand": "Google Chrome", "version": "133.0.6943.54"},
                {"brand": "Chromium", "version": "133.0.6943.54"},
            ],
            "fullVersion": "133.0.6943.54",
            "platform": "Windows",
            "platformVersion": "15.0.0",
            "architecture": "x86",
            "model": "",
            "mobile": False,
            "bitness": "64",
            "wow64": False,
        },
    }

    def _worker():
        clients = {}  # target_id -> _TinyCdpClient
        injected_targets = set()
        last_scan = 0.0
        last_sent_sig = None
        last_push_ts = 0.0
        try:
            deadline = time.monotonic() + 30.0
            while proc is None or proc.poll() is None:
                now = time.monotonic()
                if not clients and now > deadline:
                    break
                if now - last_scan >= 1.2:
                    last_scan = now
                    targets = _cdp_list_targets(cdp_port)
                    alive_ids = set()
                    for t in targets:
                        if not isinstance(t, dict):
                            continue
                        if t.get("type") not in ("page", "iframe", "webview"):
                            continue
                        tid = str(t.get("id") or "")
                        ws_url = str(t.get("webSocketDebuggerUrl") or "")
                        t_url = str(t.get("url") or "")
                        if not tid or not ws_url or t_url.startswith("devtools://"):
                            continue
                        alive_ids.add(tid)
                        if tid not in clients:
                            try:
                                cli = _TinyCdpClient(ws_url)
                                cli.call("Page.enable", {}, wait_reply=False)
                                cli.call("Runtime.enable", {}, wait_reply=False)
                                if is_luna or "luna.amazon" in t_url.lower():
                                    cli.call("Emulation.setUserAgentOverride", luna_ua_override, wait_reply=False)
                                cli.call(
                                    "Page.addScriptToEvaluateOnNewDocument",
                                    {"source": _CLOUD_GAMEPAD_SHIM_JS},
                                    wait_reply=False,
                                )
                                cli.call(
                                    "Runtime.evaluate",
                                    {"expression": _CLOUD_GAMEPAD_SHIM_JS, "includeCommandLineAPI": False},
                                    wait_reply=False,
                                )
                                clients[tid] = cli
                                injected_targets.add(tid)
                            except Exception:
                                pass
                    for old_id in list(clients.keys()):
                        if old_id not in alive_ids:
                            try:
                                clients[old_id].close()
                            except Exception:
                                pass
                            clients.pop(old_id, None)
                            injected_targets.discard(old_id)

                if clients:
                    with _active_lock:
                        snap = {
                            "connected": bool(_LIVE_PAD_STATE.get("connected")),
                            "id": str(_LIVE_PAD_STATE.get("id") or "Xbox 360 Controller (BuildSlateDE Bridge)"),
                            "axes": [round(float(x), 4) for x in (_LIVE_PAD_STATE.get("axes") or [0.0, 0.0, 0.0, 0.0])],
                            "buttons": [round(float(b), 3) for b in (_LIVE_PAD_STATE.get("buttons") or [0.0] * 17)],
                            "suppressed": bool(_LIVE_PAD_STATE.get("suppressed")),
                            "lastEventAt": int(_LIVE_PAD_STATE.get("lastEventAt") or 0),
                        }
                    sig = (snap["connected"], snap["suppressed"], tuple(snap["axes"]), tuple(snap["buttons"]))
                    if sig != last_sent_sig or (now - last_push_ts) >= 0.45:
                        last_sent_sig = sig
                        last_push_ts = now
                        expr = "if(window.__CL_PUSH_PAD_STATE__){window.__CL_PUSH_PAD_STATE__(%s);}" % json.dumps(snap)
                        for tid in list(clients.keys()):
                            try:
                                clients[tid].call("Runtime.evaluate", {"expression": expr}, wait_reply=False)
                            except Exception:
                                try:
                                    clients[tid].close()
                                except Exception:
                                    pass
                                clients.pop(tid, None)
                time.sleep(0.016 if clients else 0.25)
        except Exception as e:
            log("Cloud CDP gamepad bridge note:", e)
        finally:
            for c in list(clients.values()):
                try:
                    c.close()
                except Exception:
                    pass

    threading.Thread(target=_worker, daemon=True, name="cloud-cdp-gamepad").start()


# ---------------------------------------------------------------- Direct OAuth (GOG / Epic / Amazon)
_OAUTH_STATE = {
    "active": False,
    "store": "",
    "status": "idle",  # idle | waiting | exchanging | done | error | cancelled
    "message": "",
    "error": "",
    "authUrl": "",
    "user": "",
    "count": 0,
    "pid": 0,
    "startedAt": 0,
}
_GOG_CLIENT_ID = "46899977096215655"
_GOG_CLIENT_SECRET = "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9"
_GOG_REDIRECT_URI = "https://embed.gog.com/on_login_success?origin=client"
_GOG_AUTH_URL = (
    "https://auth.gog.com/auth?client_id="
    + _GOG_CLIENT_ID
    + "&redirect_uri="
    + urllib.parse.quote(_GOG_REDIRECT_URI, safe="")
    + "&response_type=code&layout=client2"
)
_EPIC_BASIC_AUTH = "Basic MzRhMDJjZjhmNDQxNGUyOWIxNTkyMTg3NmRhMzZmOWE6ZGFhZmJjY2M3Mzc3NDUwMzk3ZmY1M2Q0ZjI0ZmEzM2I="
_EPIC_REDIRECT_TARGET = "https://www.epicgames.com/id/api/redirect?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code"
_EPIC_AUTH_URL = "https://www.epicgames.com/id/login?redirectUrl=" + urllib.parse.quote(_EPIC_REDIRECT_TARGET, safe="")


def _extract_oauth_code_from_input(store, raw):
    txt = str(raw or "").strip()
    if not txt:
        return ""
    if txt.startswith("{"):
        try:
            obj = json.loads(txt)
            if isinstance(obj, dict):
                c = obj.get("authorizationCode") or obj.get("code")
                if c:
                    return str(c).strip()
        except Exception:
            pass
    m_json = re.search(r'"(?:authorizationCode|code)"\s*:\s*"([^"]+)"', txt)
    if m_json:
        return m_json.group(1).strip()
    if "code=" in txt:
        try:
            p = urlparse(txt)
            qs = parse_qs(p.query)
            if qs.get("code"):
                return str(qs["code"][0]).strip()
            if "#" in txt:
                qs2 = parse_qs(txt.split("#", 1)[1])
                if qs2.get("code"):
                    return str(qs2["code"][0]).strip()
        except Exception:
            pass
        m_q = re.search(r"[?&#]code=([^&#\s]+)", txt)
        if m_q:
            return urllib.parse.unquote(m_q.group(1)).strip()
    if not txt.startswith(("http://", "https://")) and " " not in txt and len(txt) >= 6:
        return txt
    return ""


def _http_post_form_json(url, data_dict=None, headers=None, timeout=15):
    body = urllib.parse.urlencode(data_dict or {}).encode("utf-8")
    hdrs = {"User-Agent": "CouchLauncher/" + VERSION, "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=body, headers=hdrs, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read(4 * 1024 * 1024).decode("utf-8", "replace"))


def _http_get_json(url, headers=None, timeout=15):
    hdrs = {"User-Agent": "CouchLauncher/" + VERSION, "Accept": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read(8 * 1024 * 1024).decode("utf-8", "replace"))


def _fetch_gog_catalog_with_token(access_token):
    games = []
    seen = set()
    for page in range(1, 30):
        url = "https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=%d" % page
        data = _http_get_json(url, headers={"Authorization": "Bearer " + access_token}, timeout=15)
        products = data.get("products") if isinstance(data, dict) else []
        if not isinstance(products, list) or not products:
            break
        for p in products:
            if not isinstance(p, dict):
                continue
            pid = str(p.get("id") or "").strip()
            title = str(p.get("title") or "").strip()
            if not pid or not title or pid in seen:
                continue
            seen.add(pid)
            img = str(p.get("image") or "").strip()
            if img.startswith("//"):
                img = "https:" + img
            if img and not img.endswith((".jpg", ".jpeg", ".png", ".webp")):
                img_grid = img + "_product_card_v2_mobile_slider_639.jpg"
                img_grid_fb = img + "_product_tile_256.jpg"
                img_hero = img + "_bg_crop_1920x655.jpg"
            else:
                img_grid = img
                img_grid_fb = ""
                img_hero = img
            gid = "gog-" + slugify(pid)
            rec = {
                "id": gid,
                "title": title,
                "type": "game",
                "source": "GOG",
                "runner": "heroic-gog",
                "storeApp": pid,
                "installed": False,
                "launchUri": "heroic://launch/" + pid,
                "installUri": "heroic://install/" + pid,
                "uninstallUri": "heroic://uninstall/" + pid,
            }
            if img_grid.startswith("http"):
                rec["grid"] = img_grid
            if img_grid_fb.startswith("http"):
                rec["gridFallback"] = img_grid_fb
            if img_hero.startswith("http"):
                rec["hero"] = img_hero
            games.append(rec)
        total_pages = int(data.get("totalPages") or 1) if isinstance(data, dict) else 1
        if page >= total_pages:
            break
    return games


def _sync_gog_direct(code=""):
    auth_path = os.path.join(CONFIG_DIR, "gog_auth.json")
    lib_path = os.path.join(CONFIG_DIR, "gog_library.json")
    auth_cur = _read_json_file(auth_path, {}) or {}
    tok = None
    if code:
        tok = _http_post_form_json("https://auth.gog.com/token", {
            "client_id": _GOG_CLIENT_ID,
            "client_secret": _GOG_CLIENT_SECRET,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": _GOG_REDIRECT_URI,
        })
    elif auth_cur.get("refresh_token"):
        tok = _http_post_form_json("https://auth.gog.com/token", {
            "client_id": _GOG_CLIENT_ID,
            "client_secret": _GOG_CLIENT_SECRET,
            "grant_type": "refresh_token",
            "refresh_token": auth_cur["refresh_token"],
        })
    elif auth_cur.get("access_token"):
        tok = auth_cur
    else:
        raise ValueError("Not signed into GOG")

    access_token = str((tok or {}).get("access_token") or "")
    if not access_token:
        raise ValueError("GOG did not return an access token — sign in again")
    user_info = {}
    try:
        user_info = _http_get_json("https://embed.gog.com/userData.json", headers={"Authorization": "Bearer " + access_token}, timeout=12) or {}
    except Exception:
        pass
    username = str(user_info.get("username") or user_info.get("email") or auth_cur.get("username") or "GOG Account").strip()
    user_id = str(tok.get("user_id") or user_info.get("userId") or auth_cur.get("user_id") or "").strip()
    os.makedirs(CONFIG_DIR, exist_ok=True)
    saved_auth = {
        "access_token": access_token,
        "refresh_token": str(tok.get("refresh_token") or auth_cur.get("refresh_token") or ""),
        "expires_in": int(tok.get("expires_in") or 3600),
        "user_id": user_id,
        "username": username,
        "email": str(user_info.get("email") or ""),
        "savedAt": int(time.time()),
    }
    _write_private_json_atomic(auth_path, saved_auth)

    games = _fetch_gog_catalog_with_token(access_token)
    with open(lib_path, "w", encoding="utf-8") as f:
        json.dump({"updatedAt": int(time.time()), "games": games}, f, indent=2)

    def _save_gog(d):
        sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
        sf["gogLinked"] = True
        sf["gogUser"] = username
        existing_cat = [c for c in (sf.get("catalog") or []) if isinstance(c, dict) and c.get("source") != "GOG"]
        sf["catalog"] = existing_cat + games
        d["storefronts"] = sf

    update_user_config(_save_gog)
    return username, len(games)


def _fetch_epic_catalog_with_token(access_token):
    games = []
    seen = set()
    cursor = ""
    for _ in range(25):
        url = "https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true"
        if cursor:
            url += "&cursor=" + urllib.parse.quote(cursor)
        data = _http_get_json(url, headers={"Authorization": "Bearer " + access_token}, timeout=15)
        records = data.get("records") if isinstance(data, dict) else []
        if not isinstance(records, list) or not records:
            break
        for rec in records:
            if not isinstance(rec, dict):
                continue
            app_name = str(rec.get("appName") or rec.get("catalogItemId") or "").strip()
            ns = str(rec.get("namespace") or "").strip()
            if not app_name or ns == "ue":
                continue
            meta_obj = rec.get("metadata") if isinstance(rec.get("metadata"), dict) else {}
            title = str(meta_obj.get("title") or rec.get("title") or "").strip()
            if not title or app_name in seen:
                continue
            seen.add(app_name)
            epic_grid = ""
            epic_hero = ""
            epic_logo = ""
            for ki in (meta_obj.get("keyImages") or []):
                if not isinstance(ki, dict) or not str(ki.get("url") or "").startswith("http"):
                    continue
                kt = str(ki.get("type") or "")
                if kt in ("DieselGameBoxTall", "OfferImageTall") and not epic_grid:
                    epic_grid = ki["url"]
                elif kt in ("DieselGameBox", "OfferImageWide") and not epic_hero:
                    epic_hero = ki["url"]
                elif kt == "DieselGameBoxLogo" and not epic_logo:
                    epic_logo = ki["url"]
            epic_desc = _strip_html(str(meta_obj.get("description") or "")).strip()
            item_rec = {
                "id": "epic-" + slugify(app_name),
                "title": title,
                "type": "game",
                "source": "Epic",
                "runner": "heroic-epic",
                "storeApp": app_name,
                "installed": False,
                "launchUri": "heroic://launch/" + app_name,
                "installUri": "heroic://install/" + app_name,
                "uninstallUri": "heroic://uninstall/" + app_name,
            }
            if epic_grid or epic_hero:
                item_rec["grid"] = epic_grid or epic_hero
            if epic_hero:
                item_rec["hero"] = epic_hero
            if epic_logo:
                item_rec["logo"] = epic_logo
            if epic_desc:
                item_rec["description"] = epic_desc
            games.append(item_rec)
        meta_p = data.get("responseMetadata") if isinstance(data, dict) else {}
        next_c = str((meta_p or {}).get("nextCursor") or "")
        if not next_c or next_c == cursor:
            break
        cursor = next_c
    return games


def _sync_epic_direct(code=""):
    auth_path = os.path.join(CONFIG_DIR, "epic_auth.json")
    lib_path = os.path.join(CONFIG_DIR, "epic_library.json")
    auth_cur = _read_json_file(auth_path, {}) or {}
    tok = None
    if code:
        tok = _http_post_form_json(
            "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token",
            {"grant_type": "authorization_code", "code": code, "token_type": "eg1"},
            headers={"Authorization": _EPIC_BASIC_AUTH},
        )
    elif auth_cur.get("refresh_token"):
        tok = _http_post_form_json(
            "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token",
            {"grant_type": "refresh_token", "refresh_token": auth_cur["refresh_token"], "token_type": "eg1"},
            headers={"Authorization": _EPIC_BASIC_AUTH},
        )
    elif auth_cur.get("access_token"):
        tok = auth_cur
    else:
        raise ValueError("Not signed into Epic Games")

    access_token = str((tok or {}).get("access_token") or "")
    if not access_token:
        raise ValueError("Epic Games did not return an access token — sign in again")
    display_name = str(tok.get("displayName") or tok.get("account_id") or auth_cur.get("displayName") or "Epic Account").strip()
    account_id = str(tok.get("account_id") or auth_cur.get("account_id") or "").strip()

    os.makedirs(CONFIG_DIR, exist_ok=True)
    saved_auth = dict(tok)
    saved_auth["displayName"] = display_name
    saved_auth["account_id"] = account_id
    saved_auth["savedAt"] = int(time.time())
    _write_private_json_atomic(auth_path, saved_auth)

    # Also write ~/.config/legendary/user.json when empty so Legendary / Heroic share this login automatically
    leg_dir = os.path.join(HOME, ".config", "legendary")
    leg_user_f = os.path.join(leg_dir, "user.json")
    if not os.path.isfile(leg_user_f):
        try:
            leg_payload = dict(saved_auth)
            leg_payload["_couchLauncherManaged"] = True
            _write_private_json_atomic(leg_user_f, leg_payload)
        except Exception:
            pass

    games = _fetch_epic_catalog_with_token(access_token)
    with open(lib_path, "w", encoding="utf-8") as f:
        json.dump({"updatedAt": int(time.time()), "games": games}, f, indent=2)

    def _save_epic(d):
        sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
        sf["epicLinked"] = True
        sf["epicUser"] = display_name
        existing_cat = [c for c in (sf.get("catalog") or []) if isinstance(c, dict) and c.get("source") != "Epic"]
        sf["catalog"] = existing_cat + games
        d["storefronts"] = sf

    update_user_config(_save_epic)
    return display_name, len(games)


def _complete_storefront_oauth(store, raw_code, lib=None):
    st_key = str(store or "").strip().lower()
    if st_key == "gog":
        code = _extract_oauth_code_from_input("gog", raw_code)
        if not code:
            raise ValueError("Paste the full GOG redirect URL (embed.gog.com/on_login_success?code=...) or authorization code")
        user, cnt = _sync_gog_direct(code=code)
        msg = "Signed into GOG as %s (%d games synced)" % (user, cnt)
    elif st_key == "epic":
        code = _extract_oauth_code_from_input("epic", raw_code)
        if not code:
            raise ValueError("Paste the Epic redirect JSON/URL containing authorizationCode")
        user, cnt = _sync_epic_direct(code=code)
        msg = "Signed into Epic Games as %s (%d games synced)" % (user, cnt)
    elif st_key == "amazon":
        nile_bin = _find_nile_bin()
        if nile_bin and not DRY_LAUNCH:
            try:
                subprocess.run([nile_bin, "library", "sync"], timeout=12, capture_output=True)
            except Exception:
                pass
        _, st_extra = _scan_extra_storefronts(load_config())
        if not st_extra["amazon"]["connected"]:
            raise ValueError("Finish signing in with Amazon Games first, then try again")
        user = st_extra["amazon"].get("username") or "Amazon Games"
        cnt = int(st_extra["amazon"].get("count") or 0)
        msg = "Signed into Amazon Games (%s)" % user
    else:
        raise ValueError("Unsupported storefront login: " + st_key)

    if lib is not None:
        lib.get(force=True)
    with _active_lock:
        _OAUTH_STATE["active"] = False
        _OAUTH_STATE["status"] = "done"
        _OAUTH_STATE["message"] = msg
        _OAUTH_STATE["error"] = ""
        _OAUTH_STATE["user"] = user
        _OAUTH_STATE["count"] = cnt
    return user, cnt, msg


def _start_storefront_oauth(store, lib=None):
    st_key = str(store or "").strip().lower()
    if st_key not in ("gog", "epic", "amazon"):
        raise ValueError("Direct sign-in supports GOG, Epic, and Amazon Games")

    # Terminate any stale login browser window
    with _active_lock:
        old_pid = int(_OAUTH_STATE.get("pid") or 0)
    if old_pid > 0:
        try:
            os.kill(old_pid, signal.SIGTERM)
        except OSError:
            pass

    if st_key == "gog":
        auth_url = _GOG_AUTH_URL
    elif st_key == "epic":
        auth_url = _EPIC_AUTH_URL
    else:
        auth_url = "https://www.amazon.com/ap/signin?openid.pape.max_auth_age=0&openid.return_to=https%3A%2F%2Fwww.amazon.com%2F&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=amzn_sonic_games_launcher&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0"

    cdp_port = 0
    proc = None
    if not DRY_LAUNCH:
        if st_key == "amazon" and _find_nile_bin():
            proc = subprocess.Popen([_find_nile_bin(), "auth", "--login"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        else:
            ch = chromium_path()
            prof = os.path.join(CONFIG_DIR, "oauth-profile-" + st_key)
            os.makedirs(prof, exist_ok=True)
            if ch:
                cdp_port = _pick_free_local_port()
                argv = [
                    ch,
                    "--new-window",
                    "--app=" + auth_url,
                    "--user-data-dir=" + prof,
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--window-size=980,760",
                    "--remote-debugging-port=%d" % cdp_port,
                    "--remote-allow-origins=*",
                ]
                proc = subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            elif shutil.which("xdg-open"):
                subprocess.Popen(["xdg-open", auth_url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)

    with _active_lock:
        _OAUTH_STATE.update({
            "active": True,
            "store": st_key,
            "status": "waiting",
            "message": "Sign in using the browser window that just opened. Your games will sync automatically.",
            "error": "",
            "authUrl": auth_url,
            "user": "",
            "count": 0,
            "pid": proc.pid if proc else 0,
            "startedAt": int(time.time()),
        })

    if not DRY_LAUNCH and (cdp_port > 0 or st_key == "amazon"):
        def _watch():
            try:
                deadline = time.monotonic() + 300.0
                while time.monotonic() < deadline:
                    with _active_lock:
                        if not _OAUTH_STATE.get("active") or _OAUTH_STATE.get("store") != st_key:
                            return
                    if st_key == "amazon":
                        _, st_extra = _scan_extra_storefronts(load_config())
                        if st_extra["amazon"]["connected"]:
                            _complete_storefront_oauth("amazon", "done", lib=lib)
                            return
                    elif cdp_port > 0:
                        for t in _cdp_list_targets(cdp_port):
                            if not isinstance(t, dict):
                                continue
                            t_url = str(t.get("url") or "")
                            code = ""
                            if st_key == "gog" and "embed.gog.com/on_login_success" in t_url and "code=" in t_url:
                                code = _extract_oauth_code_from_input("gog", t_url)
                            elif st_key == "epic" and "epicgames.com/id/api/redirect" in t_url:
                                code = _extract_oauth_code_from_input("epic", t_url)
                                if not code and t.get("webSocketDebuggerUrl"):
                                    try:
                                        cli = _TinyCdpClient(t["webSocketDebuggerUrl"])
                                        res = cli.call("Runtime.evaluate", {"expression": "document.body ? document.body.innerText : ''", "returnByValue": True})
                                        cli.close()
                                        txt = str(((res.get("result") or {}).get("result") or {}).get("value") or "")
                                        code = _extract_oauth_code_from_input("epic", txt)
                                    except Exception:
                                        pass
                            if code:
                                with _active_lock:
                                    _OAUTH_STATE["status"] = "exchanging"
                                    _OAUTH_STATE["message"] = "Signing in and syncing your games…"
                                if proc is not None and proc.poll() is None:
                                    try:
                                        proc.terminate()
                                    except Exception:
                                        pass
                                try:
                                    _complete_storefront_oauth(st_key, code, lib=lib)
                                except Exception as ex:
                                    with _active_lock:
                                        _OAUTH_STATE["active"] = False
                                        _OAUTH_STATE["status"] = "error"
                                        _OAUTH_STATE["error"] = str(ex)
                                return
                    if proc is not None and proc.poll() is not None and st_key != "amazon":
                        with _active_lock:
                            if _OAUTH_STATE.get("active") and _OAUTH_STATE.get("status") == "waiting":
                                _OAUTH_STATE["message"] = "Login window closed — paste the redirect URL/code below if needed, or click Open Browser Again."
                        return
                    time.sleep(0.45)
            except Exception as ex:
                with _active_lock:
                    _OAUTH_STATE["active"] = False
                    _OAUTH_STATE["status"] = "error"
                    _OAUTH_STATE["error"] = str(ex)

        threading.Thread(target=_watch, daemon=True, name="storefront-oauth-watch").start()

    with _active_lock:
        return dict(_OAUTH_STATE)


def _launcher_browser_pids():
    browser_dir = os.path.join(CONFIG_DIR, "browser-profile")
    port_tokens = ("127.0.0.1:%d" % int(_SERVER_PORT or 8777), "localhost:%d" % int(_SERVER_PORT or 8777))
    pids = set()
    if _NATIVE_SHELL_PROC is not None and _NATIVE_SHELL_PROC.poll() is None:
        pids.add(_NATIVE_SHELL_PROC.pid)
        for dp in _collect_descendant_pids([_NATIVE_SHELL_PROC.pid]):
            pids.add(dp)
    if _LAUNCHER_BROWSER_PROC is not None and _LAUNCHER_BROWSER_PROC.poll() is None:
        pids.add(_LAUNCHER_BROWSER_PROC.pid)
        for dp in _collect_descendant_pids([_LAUNCHER_BROWSER_PROC.pid]):
            pids.add(dp)
    if os.path.isdir("/proc"):
        my_pid = os.getpid()
        for pid_str in os.listdir("/proc"):
            if not pid_str.isdigit():
                continue
            pid_i = int(pid_str)
            if pid_i == my_pid:
                continue
            try:
                with open("/proc/%s/cmdline" % pid_str, "rb") as f:
                    cmd = f.read(16384).replace(b"\x00", b" ").decode("utf-8", "replace")
                if "webapp-profile" in cmd or "cloud-profile" in cmd or "buildslate-de-overlay.py" in cmd:
                    continue
                if (
                    (browser_dir in cmd)
                    or ("--class=buildslate-de-shell" in cmd)
                    or ("native/ui/shell/main.py" in cmd)
                    or ("buildslate-native-shell" in cmd)
                    or any(pt in cmd for pt in port_tokens)
                ):
                    pids.add(pid_i)
            except OSError:
                continue
    return sorted(pids)


def _is_internal_overlay_window_meta(title="", res_class="", res_name=""):
    blob = ("%s %s %s" % (title or "", res_class or "", res_name or "")).lower()
    return (
        "performance hud" in blob
        or "buildslate-de-overlay" in blob
        or "org.buildslatede.overlay" in blob
        or "quick guide overlay" in blob
    )


def _is_launcher_window_meta(pid=0, title="", res_class="", res_name="", launcher_pids=None):
    blob = ("%s %s %s" % (title or "", res_class or "", res_name or "")).lower()
    if _is_internal_overlay_window_meta(title=title, res_class=res_class, res_name=res_name):
        return False
    try:
        pid_i = int(pid or 0)
    except (TypeError, ValueError):
        pid_i = 0
    if pid_i > 0 and launcher_pids and pid_i in launcher_pids:
        return True
    return (
        "buildslatede" in blob
        or "buildslate de" in blob
        or "buildslateos" in blob
        or "buildslate os" in blob
        or "buildslate-native" in blob
        or "buildslate-de-shell" in blob
        or "org.buildslatede" in blob
        or "couch launcher" in blob
        or "couch-de-shell" in blob
        or "org.couchde" in blob
    )


def _signal_launcher_shell_layer(raise_window=True):
    """Signal native Qt6 shell (main.py) or GTK shell host (buildslate-de-shell.py) directly (SIGUSR1 raise, SIGUSR2 minimize)."""
    sig = getattr(signal, "SIGUSR1" if raise_window else "SIGUSR2", None)
    if sig is None:
        return False
    sent = False
    if _NATIVE_SHELL_PROC is not None and _NATIVE_SHELL_PROC.poll() is None:
        try:
            os.kill(_NATIVE_SHELL_PROC.pid, sig)
            sent = True
        except OSError:
            pass
    if _LAUNCHER_BROWSER_PROC is not None and _LAUNCHER_BROWSER_PROC.poll() is None:
        try:
            cmd_line = " ".join(str(x) for x in (_LAUNCHER_BROWSER_PROC.args or [])).lower()
        except Exception:
            cmd_line = ""
        if "buildslate-de-shell.py" in cmd_line or not cmd_line:
            try:
                os.kill(_LAUNCHER_BROWSER_PROC.pid, sig)
                sent = True
            except OSError:
                pass
    if not sent:
        for bpid in _launcher_browser_pids():
            try:
                with open("/proc/%d/cmdline" % bpid, "rb") as f:
                    cmd = f.read(4096).replace(b"\x00", b" ").decode("utf-8", "replace").lower()
                if "buildslate-de-shell.py" in cmd or "native/ui/shell/main.py" in cmd:
                    os.kill(bpid, sig)
                    sent = True
            except OSError:
                pass
    return sent


def _push_osd_banner(text, duration_s=1.8):
    """Show a transient desktop-wide OSD text banner via the native overlay host."""
    global _OSD_BANNER_TEXT, _OSD_BANNER_UNTIL
    with _active_lock:
        _OSD_BANNER_TEXT = str(text or "").strip()[:120]
        _OSD_BANNER_UNTIL = time.monotonic() + max(0.5, float(duration_s or 1.8))
    _sync_native_overlay_host(force_wake=True)


def _find_gtk4_layer_shell_so():
    """Locate libgtk4-layer-shell.so.0 so LD_PRELOAD can hook libwayland-client before GTK4 loads."""
    for d in (
        "/usr/lib64",
        "/usr/lib",
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib/aarch64-linux-gnu",
        "/usr/local/lib64",
        "/usr/local/lib",
    ):
        for name in ("libgtk4-layer-shell.so.0", "libgtk4-layer-shell.so"):
            cand = os.path.join(d, name)
            if os.path.isfile(cand):
                return cand
    return ""


def _overlay_env_with_preload(base_env=None):
    """Build subprocess environment for buildslate-de-overlay.py with libgtk4-layer-shell LD_PRELOAD on Wayland."""
    ov_env = dict(os.environ if base_env is None else base_env)
    ov_env["BUILDSLATE_DE_API_TOKEN"] = SESSION_TOKEN
    if ov_env.get("WAYLAND_DISPLAY"):
        so = _find_gtk4_layer_shell_so()
        if so:
            cur = ov_env.get("LD_PRELOAD", "")
            parts = [p for p in re.split(r"[\s:]+", cur) if p]
            if not any("gtk4-layer-shell" in p for p in parts):
                ov_env["LD_PRELOAD"] = (so + ":" + cur).rstrip(":") if cur else so
    return ov_env


def _pin_overlay_hud_kwin(pos=None):
    """On KDE Plasma 6/5 without layer-shell, pin AND corner-position the Performance HUD window above apps."""
    if not pos:
        try:
            cfg_ui = (load_config().get("ui") or {})
            phud = cfg_ui.get("performanceHud") if isinstance(cfg_ui.get("performanceHud"), dict) else {}
            pos = str(phud.get("position") or "top-right")
        except Exception:
            pos = "top-right"
    pos_json = json.dumps(str(pos or "top-right"))
    js_pin = (
        "var hudPos = %s;\n"
        "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
        "var scrGeo = null;\n"
        "try {\n"
        "  if (workspace.activeScreen && workspace.activeScreen.geometry) scrGeo = workspace.activeScreen.geometry;\n"
        "  else if (workspace.screens && workspace.screens.length > 0) scrGeo = workspace.screens[0].geometry;\n"
        "  else if (workspace.virtualScreenGeometry) scrGeo = workspace.virtualScreenGeometry;\n"
        "} catch (e) {}\n"
        "for (var i = 0; i < wins.length; i++) {\n"
        "  var w = wins[i];\n"
        "  var cap = String(w.caption || '').toLowerCase();\n"
        "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
        "  var rnam = String(w.resourceName || '').toLowerCase();\n"
        "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
        "  if (blob.indexOf('performance hud') !== -1 || blob.indexOf('buildslate-de-overlay') !== -1 || blob.indexOf('org.buildslatede.overlay') !== -1) {\n"
        "    try { w.keepAbove = true; } catch (e) {}\n"
        "    try { w.onAllDesktops = true; } catch (e) {}\n"
        "    try { w.skipTaskbar = true; } catch (e) {}\n"
        "    try { w.skipPager = true; } catch (e) {}\n"
        "    try { w.skipSwitcher = true; } catch (e) {}\n"
        "    try {\n"
        "      if (scrGeo && w.frameGeometry) {\n"
        "        var g = w.frameGeometry;\n"
        "        var ww = Math.max(120, Math.round(g.width || 240));\n"
        "        var hh = Math.max(28, Math.round(g.height || 36));\n"
        "        var margin = 16;\n"
        "        var nx = scrGeo.x + margin;\n"
        "        if (hudPos.indexOf('-right') !== -1) nx = scrGeo.x + scrGeo.width - ww - margin;\n"
        "        else if (hudPos.indexOf('-center') !== -1) nx = scrGeo.x + Math.round((scrGeo.width - ww) / 2);\n"
        "        var ny = (hudPos.indexOf('bottom-') === 0) ? (scrGeo.y + scrGeo.height - hh - margin) : (scrGeo.y + margin);\n"
        "        w.frameGeometry = { x: Math.round(nx), y: Math.round(ny), width: ww, height: hh };\n"
        "      }\n"
        "    } catch (e) {}\n"
        "  }\n"
        "}\n"
    ) % pos_json
    _kwin_run_script(js_pin)


def _sync_native_overlay_host(force_wake=False):
    """Start, wake, or stop buildslate-de-overlay.py for always-on-top Performance HUD & Wayland Layer-Shell Guide."""
    global _OVERLAY_HOST_PROC, _OVERLAY_HOST_BACKEND, _OVERLAY_GUIDE_LAYER, _OVERLAY_PROBE_DONE
    if DRY_LAUNCH:
        return False
    if _NATIVE_SHELL_ACTIVE:
        if _OVERLAY_HOST_PROC is not None and _OVERLAY_HOST_PROC.poll() is None:
            _stop_native_overlay_host()
        return False
    overlay_script = os.path.join(APP_DIR, "session", "buildslate-de-overlay.py")
    if not os.path.isfile(overlay_script):
        return False
    ov_env = _overlay_env_with_preload()
    if not _OVERLAY_PROBE_DONE:
        _OVERLAY_PROBE_DONE = True
        try:
            pr = subprocess.run(
                [sys.executable, overlay_script, "--probe"],
                capture_output=True, text=True, timeout=5.0, env=ov_env,
            )
            if pr.returncode == 0 and (pr.stdout or "").strip().startswith("{"):
                info = json.loads(pr.stdout.strip())
                _OVERLAY_HOST_BACKEND = str(info.get("backend") or "none")
                _OVERLAY_GUIDE_LAYER = bool(info.get("guideLayer"))
                log("Overlay host probe: backend=%s guideLayer=%s caps=%s" % (
                    _OVERLAY_HOST_BACKEND, _OVERLAY_GUIDE_LAYER, json.dumps(info.get("caps") or {})
                ))
            else:
                log("Overlay host probe failed (rc=%s): %s" % (pr.returncode, (pr.stderr or pr.stdout or "").strip()[:240]))
                _OVERLAY_HOST_BACKEND = "none"
                _OVERLAY_GUIDE_LAYER = False
        except Exception as e:
            log("Overlay host probe error:", e)
            _OVERLAY_HOST_BACKEND = "none"
            _OVERLAY_GUIDE_LAYER = False
    if _OVERLAY_HOST_BACKEND == "none":
        return False

    cfg_ui = (load_config().get("ui") or {})
    phud = cfg_ui.get("performanceHud") if isinstance(cfg_ui.get("performanceHud"), dict) else {}
    hud_on = bool(phud.get("enabled", False))
    hud_pos = str(phud.get("position") or "top-right")
    with _active_lock:
        osd_on = bool(_OSD_BANNER_TEXT and time.monotonic() < _OSD_BANNER_UNTIL)
    want_running = hud_on or osd_on or _OVERLAY_GUIDE_LAYER

    alive = _OVERLAY_HOST_PROC is not None and _OVERLAY_HOST_PROC.poll() is None
    if _OVERLAY_HOST_PROC is not None and not alive:
        dead_rc = _OVERLAY_HOST_PROC.poll()
        log("Native overlay host exited unexpectedly (rc=%s, backend=%s); see ~/.config/buildslate-de/overlay.log" % (
            dead_rc, _OVERLAY_HOST_BACKEND
        ))
        _OVERLAY_HOST_PROC = None
    if want_running and not alive:
        now_m = time.monotonic()
        last_start = float(globals().get("_OVERLAY_LAST_START_TS", 0.0) or 0.0)
        if not force_wake and (now_m - last_start) < 2.0:
            return False
        globals()["_OVERLAY_LAST_START_TS"] = now_m
        try:
            url = "http://127.0.0.1:%d" % int(_SERVER_PORT or 8777)
            ov_log_fh = None
            try:
                os.makedirs(CONFIG_DIR, exist_ok=True)
                ov_log_fh = open(os.path.join(CONFIG_DIR, "overlay.log"), "a", encoding="utf-8")
            except OSError:
                ov_log_fh = None
            _OVERLAY_HOST_PROC = subprocess.Popen(
                [sys.executable, overlay_script, "--url", url],
                stdout=subprocess.DEVNULL,
                stderr=ov_log_fh if ov_log_fh is not None else subprocess.DEVNULL,
                env=ov_env,
                start_new_session=True,
            )
            if ov_log_fh is not None:
                try:
                    ov_log_fh.close()
                except OSError:
                    pass
            alive = True
            log("Started native system overlay host [%s, guideLayer=%s, LD_PRELOAD=%s]" % (
                _OVERLAY_HOST_BACKEND, _OVERLAY_GUIDE_LAYER, ov_env.get("LD_PRELOAD", "")
            ))
            if "layer-shell" not in _OVERLAY_HOST_BACKEND:
                def _delayed_kwin_pin(p_pos=hud_pos):
                    for wait_s in (0.6, 1.4):
                        time.sleep(wait_s)
                        _pin_overlay_hud_kwin(p_pos)
                threading.Thread(target=_delayed_kwin_pin, daemon=True).start()
        except Exception as e:
            log("Native overlay host start warning:", e)
            return False
    elif alive and force_wake:
        try:
            if hasattr(signal, "SIGUSR1"):
                os.kill(_OVERLAY_HOST_PROC.pid, signal.SIGUSR1)
            if hud_on and "layer-shell" not in _OVERLAY_HOST_BACKEND:
                def _wake_pin(p_pos=hud_pos):
                    time.sleep(0.25)
                    _pin_overlay_hud_kwin(p_pos)
                threading.Thread(target=_wake_pin, daemon=True).start()
        except OSError:
            pass
    elif alive and not want_running:
        _stop_native_overlay_host()
        return False
    return alive


def _stop_native_overlay_host():
    global _OVERLAY_HOST_PROC
    proc = _OVERLAY_HOST_PROC
    _OVERLAY_HOST_PROC = None
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def _terminate_launcher_browsers():
    """Reliably close BuildSlateDE's native shell or kiosk/browser window across Qt6, Chromium, Firefox, and Flatpak."""
    pids = _launcher_browser_pids()
    if _NATIVE_SHELL_PROC is not None and _NATIVE_SHELL_PROC.poll() is None:
        try:
            os.killpg(os.getpgid(_NATIVE_SHELL_PROC.pid), signal.SIGTERM)
        except Exception:
            try:
                _NATIVE_SHELL_PROC.terminate()
            except Exception:
                pass
    if _LAUNCHER_BROWSER_PROC is not None and _LAUNCHER_BROWSER_PROC.poll() is None:
        try:
            os.killpg(os.getpgid(_LAUNCHER_BROWSER_PROC.pid), signal.SIGTERM)
        except Exception:
            try:
                _LAUNCHER_BROWSER_PROC.terminate()
            except Exception:
                pass
    for bpid in pids:
        try:
            os.kill(bpid, signal.SIGTERM)
        except OSError:
            pass
    # Also request graceful window close via KWin script on KDE Plasma Wayland
    try:
        js_close = (
            "var lpids = %s;\n"
            "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
            "for (var i = 0; i < wins.length; i++) {\n"
            "  var w = wins[i];\n"
            "  var cap = String(w.caption || '').toLowerCase();\n"
            "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
            "  var rnam = String(w.resourceName || '').toLowerCase();\n"
            "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
            "  if (lpids.indexOf(Number(w.pid || 0)) !== -1 || blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslateos') !== -1 || blob.indexOf('buildslate-native') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('couch launcher') !== -1) {\n"
            "    try { w.closeWindow(); } catch (e) {}\n"
            "  }\n"
            "}\n"
        ) % json.dumps(list(pids))
        _kwin_run_script(js_close)
    except Exception:
        pass
    time.sleep(0.28)
    for bpid in _launcher_browser_pids():
        try:
            os.kill(bpid, signal.SIGKILL)
        except OSError:
            pass


def _kdotool_window_info(wid):
    wname = ""
    wpid = 0
    try:
        rn = subprocess.run(["kdotool", "getwindowname", wid], capture_output=True, text=True, timeout=1.5)
        wname = (rn.stdout or "").strip()
    except Exception:
        pass
    try:
        rp = subprocess.run(["kdotool", "getwindowpid", wid], capture_output=True, text=True, timeout=1.5)
        s = (rp.stdout or "").strip()
        if s.isdigit():
            wpid = int(s)
    except Exception:
        pass
    return wpid, wname


def _kdotool_find_windows(tokens=None, pids=None, exclude_pids=None, allow_launcher=False):
    if not shutil.which("kdotool"):
        return []
    excl = set(exclude_pids or ())
    seen = set()
    found = []

    def _collect(cmd):
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=1.8)
            for ln in (r.stdout or "").splitlines():
                wid = ln.strip()
                if not wid or wid in seen:
                    continue
                seen.add(wid)
                wpid, wname = _kdotool_window_info(wid)
                if not allow_launcher:
                    if _is_launcher_window_meta(pid=wpid, title=wname, launcher_pids=excl):
                        continue
                found.append((wid, wpid, wname))
        except Exception:
            pass

    for p in (pids or ()):
        ps = str(p).strip()
        if ps.isdigit():
            _collect(["kdotool", "search", "--pid", ps])
    for tok in (tokens or ()):
        tk = str(tok or "").strip()
        if len(tk) < 3:
            continue
        _collect(["kdotool", "search", "--class", tk])
        _collect(["kdotool", "search", "--name", tk])
    return found


def _qdbus_bin():
    for name in ("qdbus6", "qdbus-qt6", "qdbus"):
        p = shutil.which(name)
        if p:
            return ("qdbus", p)
    g = shutil.which("gdbus")
    if g:
        return ("gdbus", g)
    return None


def _kwin_run_script(js_source):
    """Execute a transient KWin JavaScript snippet over D-Bus on KDE Plasma Wayland/X11."""
    cli = _qdbus_bin()
    if not cli:
        return False
    mode, bin_path = cli
    fd = None
    tmp_path = None
    script_id = None
    plugin_name = "couch_launcher_focus_%d" % int(time.monotonic() * 1000)
    try:
        fd, tmp_path = tempfile.mkstemp(prefix="cl_kwin_", suffix=".js", text=True)
        os.write(fd, js_source.encode("utf-8"))
        os.close(fd)
        fd = None
        if mode == "qdbus":
            r = subprocess.run([bin_path, "org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting.loadScript", tmp_path, plugin_name], capture_output=True, text=True, timeout=1.8)
            sid_txt = (r.stdout or "").strip()
            if not sid_txt.isdigit():
                return False
            script_id = sid_txt
            # KWin 6 (Plasma 6) moved script objects to /Scripting/Script<id>; Plasma 5 used /<id>
            ran_ok = False
            for obj_path in ("/Scripting/Script" + script_id, "/" + script_id):
                rr = subprocess.run([bin_path, "org.kde.KWin", obj_path, "org.kde.kwin.Script.run"], capture_output=True, text=True, timeout=1.5)
                if rr.returncode == 0:
                    ran_ok = True
                    break
            subprocess.run([bin_path, "org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting.unloadScript", plugin_name], capture_output=True, timeout=1.5)
            return ran_ok
        else:
            r = subprocess.run([bin_path, "call", "--session", "--dest", "org.kde.KWin", "--object-path", "/Scripting", "--method", "org.kde.kwin.Scripting.loadScript", tmp_path, plugin_name], capture_output=True, text=True, timeout=1.8)
            m = re.search(r"(\d+)", r.stdout or "")
            if not m:
                return False
            script_id = m.group(1)
            ran_ok = False
            for obj_path in ("/Scripting/Script" + script_id, "/" + script_id):
                rr = subprocess.run([bin_path, "call", "--session", "--dest", "org.kde.KWin", "--object-path", obj_path, "--method", "org.kde.kwin.Script.run"], capture_output=True, text=True, timeout=1.5)
                if rr.returncode == 0:
                    ran_ok = True
                    break
            subprocess.run([bin_path, "call", "--session", "--dest", "org.kde.KWin", "--object-path", "/Scripting", "--method", "org.kde.kwin.Scripting.unloadScript", plugin_name], capture_output=True, timeout=1.5)
            return ran_ok
    except Exception:
        return False
    finally:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def _kwin_list_clients():
    """Read KWin active client list via org.kde.KWin /KWin supportInformation."""
    cli = _qdbus_bin()
    if not cli:
        return []
    mode, bin_path = cli
    txt = ""
    try:
        if mode == "qdbus":
            r = subprocess.run([bin_path, "org.kde.KWin", "/KWin", "org.kde.KWin.supportInformation"], capture_output=True, text=True, timeout=2.2)
            txt = r.stdout or ""
        else:
            r = subprocess.run([bin_path, "call", "--session", "--dest", "org.kde.KWin", "--object-path", "/KWin", "--method", "org.kde.KWin.supportInformation"], capture_output=True, text=True, timeout=2.2)
            txt = r.stdout or ""
    except Exception:
        return []
    if not txt:
        return []
    clients = []
    cur = {}
    for ln in txt.splitlines():
        s = ln.strip()
        if s.startswith("Window ") and ("Client" in s or "Toplevel" in s or "Wayland" in s or "X11" in s):
            if cur.get("caption") or cur.get("resClass") or cur.get("pid"):
                clients.append(cur)
            cur = {}
            continue
        if ":" in s:
            k, v = s.split(":", 1)
            kl = k.strip().lower()
            val = v.strip().strip("'\"")
            if kl == "caption":
                cur["caption"] = val
            elif kl in ("resourceclass", "resource class"):
                cur["resClass"] = val
            elif kl in ("resourcename", "resource name"):
                cur["resName"] = val
            elif kl == "pid" and val.isdigit():
                cur["pid"] = int(val)
            elif kl == "active":
                cur["active"] = val.lower() in ("true", "1", "yes")
    if cur.get("caption") or cur.get("resClass") or cur.get("pid"):
        clients.append(cur)
    return clients


def _focus_window_by_query(title="", pid=None, tokens=None):
    t = str(title or "").strip()
    pid_s = str(pid).strip() if pid else ""
    allow_launcher = _is_launcher_window_meta(title=t)
    browser_pids = set() if allow_launcher else (set(_launcher_browser_pids()) | {os.getpid(), os.getppid()})
    search_tokens = []
    seen_tok = set()
    for cand in ([t] + list(tokens or [])):
        s = str(cand or "").strip()
        sl = s.lower()
        if s and len(s) >= 3 and sl not in seen_tok:
            seen_tok.add(sl)
            search_tokens.append(s)
        comp = re.sub(r"[^a-z0-9]+", "", sl)
        if comp and len(comp) >= 4 and comp not in seen_tok:
            seen_tok.add(comp)
            search_tokens.append(comp)
    pid_list = [int(pid_s)] if pid_s.isdigit() else []
    try:
        if shutil.which("kdotool"):
            wins = _kdotool_find_windows(
                tokens=search_tokens,
                pids=pid_list,
                exclude_pids=browser_pids,
                allow_launcher=allow_launcher,
            )
            if wins:
                wid = wins[0][0]
                subprocess.run(["kdotool", "windowraise", wid], capture_output=True, timeout=2)
                r = subprocess.run(["kdotool", "windowactivate", wid], capture_output=True, timeout=2)
                if r.returncode == 0:
                    return True
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=2)
            toks_low = [x.lower() for x in search_tokens]
            best_wid = None
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wid, wpid_s, wclass, wtitle = parts[0], parts[2], parts[3].lower(), parts[5].strip()
                wpid = int(wpid_s) if wpid_s.isdigit() else 0
                if not allow_launcher:
                    if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wclass, launcher_pids=browser_pids):
                        continue
                if pid_list and wpid in pid_list:
                    best_wid = wid
                    break
                wt_low = wtitle.lower()
                wcomp = re.sub(r"[^a-z0-9]+", "", wt_low + " " + wclass)
                if any(tk in wclass or tk in wt_low or tk in wcomp for tk in toks_low):
                    best_wid = wid
                    break
            if best_wid:
                subprocess.run(["wmctrl", "-i", "-r", best_wid, "-b", "remove,hidden"], capture_output=True, timeout=2)
                subprocess.run(["wmctrl", "-i", "-a", best_wid], capture_output=True, timeout=2)
                return True
        if shutil.which("xdotool"):
            for only_vis in (["--onlyvisible"], []):
                for pval in pid_list:
                    r = subprocess.run(["xdotool", "search"] + only_vis + ["--pid", str(pval)], capture_output=True, text=True, timeout=2)
                    for wid in (r.stdout or "").splitlines():
                        w = wid.strip()
                        if w:
                            if not only_vis:
                                subprocess.run(["xdotool", "windowmap", w], capture_output=True, timeout=1.5)
                            subprocess.run(["xdotool", "windowactivate", w], capture_output=True, timeout=2)
                            return True
                for tk in search_tokens:
                    for flag in ("--class", "--name"):
                        r = subprocess.run(["xdotool", "search"] + only_vis + [flag, tk], capture_output=True, text=True, timeout=2)
                        for wid in (r.stdout or "").splitlines():
                            w = wid.strip()
                            if not w:
                                continue
                            if not allow_launcher:
                                rn = subprocess.run(["xdotool", "getwindowname", w], capture_output=True, text=True, timeout=1.5)
                                rp = subprocess.run(["xdotool", "getwindowpid", w], capture_output=True, text=True, timeout=1.5)
                                rpid_val = int((rp.stdout or "").strip()) if (rp.stdout or "").strip().isdigit() else 0
                                if _is_launcher_window_meta(pid=rpid_val, title=(rn.stdout or ""), launcher_pids=browser_pids):
                                    continue
                            if not only_vis:
                                subprocess.run(["xdotool", "windowmap", w], capture_output=True, timeout=1.5)
                            subprocess.run(["xdotool", "windowactivate", w], capture_output=True, timeout=2)
                            return True
        # KDE Plasma Wayland fallback via KWin D-Bus scripting + supportInformation
        toks_low = [x.lower() for x in search_tokens]
        tok_compact = [re.sub(r"[^a-z0-9]+", "", x) for x in toks_low if len(re.sub(r"[^a-z0-9]+", "", x)) >= 3]
        kwin_clients = _kwin_list_clients()
        matched_client = None
        for cl in kwin_clients:
            cpid = cl.get("pid") or 0
            cap = (cl.get("caption") or "").lower()
            rcls = (cl.get("resClass") or "").lower()
            rnam = (cl.get("resName") or "").lower()
            comp_blob = re.sub(r"[^a-z0-9]+", "", cap + " " + rcls + " " + rnam)
            if not allow_launcher:
                if _is_launcher_window_meta(pid=cpid, title=cap, res_class=rcls, res_name=rnam, launcher_pids=browser_pids):
                    continue
            if pid_list and cpid in pid_list:
                matched_client = cl
                break
            if any(tk in cap or tk in rcls or tk in rnam for tk in toks_low) or any(tc in comp_blob for tc in tok_compact):
                matched_client = cl
                break
        if matched_client or pid_list or toks_low:
            tok_json = json.dumps(list(dict.fromkeys(toks_low + tok_compact)))
            pid_json = json.dumps(pid_list)
            excl_json = json.dumps(list(browser_pids))
            js_activate = (
                "var toks = %s;\n"
                "var pids = %s;\n"
                "var excl = %s;\n"
                "var allowLauncher = %s;\n"
                "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
                "for (var i = 0; i < wins.length; i++) {\n"
                "  var w = wins[i];\n"
                "  var cap = String(w.caption || '').toLowerCase();\n"
                "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
                "  var rnam = String(w.resourceName || '').toLowerCase();\n"
                "  var comp = (cap + rcls + rnam).replace(/[^a-z0-9]+/g, '');\n"
                "  var wpid = Number(w.pid || 0);\n"
                "  var isL = excl.indexOf(wpid) !== -1 || comp.indexOf('buildslatede') !== -1 || comp.indexOf('buildslateos') !== -1 || rcls.indexOf('buildslate-de-shell') !== -1 || rcls.indexOf('buildslate-native') !== -1 || cap.indexOf('couch launcher') !== -1;\n"
                "  if (!allowLauncher && isL) continue;\n"
                "  var hit = pids.indexOf(wpid) !== -1;\n"
                "  if (!hit) { for (var j = 0; j < toks.length; j++) { var tk = toks[j]; if (cap.indexOf(tk) !== -1 || rcls.indexOf(tk) !== -1 || rnam.indexOf(tk) !== -1 || comp.indexOf(tk) !== -1) { hit = true; break; } } }\n"
                "  if (hit) { w.minimized = false; workspace.activeWindow = w; break; }\n"
                "}\n"
            ) % (tok_json, pid_json, excl_json, "true" if allow_launcher else "false")
            if matched_client and _kwin_run_script(js_activate):
                return True
            if not kwin_clients and _kwin_run_script(js_activate):
                return bool(matched_client)
    except Exception:
        pass
    return False


def _minimize_launcher_window():
    launcher_pids = _launcher_browser_pids()
    lpid_set = set(launcher_pids)
    did = _signal_launcher_shell_layer(raise_window=False)
    is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))
    # In Native Shell mode, BuildSlateOS IS the desktop background — NEVER minimize it
    # (minimizing leaves a black Wayland canvas whenever a launched app closes!).
    # Instead lower it cleanly behind the active app while keeping it mapped fullscreen.
    if _NATIVE_SHELL_ACTIVE:
        try:
            js_lower = _build_kwin_launcher_layer_script(
                launcher_pids,
                keep_above=False,
                focus=False,
                minimize=True,
                allow_minimize=False,
            )
            if _kwin_run_script(js_lower):
                did = True
            if shutil.which("wmctrl") and not is_wayland:
                r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
                for ln in (r.stdout or "").splitlines():
                    parts = ln.split(None, 5)
                    if len(parts) < 6:
                        continue
                    wid, wpid_s, wclass, wtitle = parts[0], parts[2], parts[3], parts[5].strip()
                    wpid = int(wpid_s) if wpid_s.isdigit() else 0
                    if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wclass, launcher_pids=lpid_set):
                        subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,above"], capture_output=True, timeout=1.5)
                        subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "add,below"], capture_output=True, timeout=1.5)
                        did = True
        except Exception:
            pass
        return did
    try:
        if shutil.which("wlrctl"):
            for pred in ("app_id:org.buildslatede.shell", "app_id:buildslate-de-shell", "title:BuildSlateOS", "title:BuildSlateDE"):
                r = subprocess.run(["wlrctl", "toplevel", "minimize", pred], capture_output=True, timeout=1.2)
                if r.returncode == 0:
                    did = True
        if shutil.which("hyprctl"):
            r_hc = subprocess.run(["hyprctl", "clients", "-j"], capture_output=True, text=True, timeout=1.2)
            if r_hc.returncode == 0 and (r_hc.stdout or "").strip().startswith("["):
                for cl in json.loads(r_hc.stdout):
                    if _is_launcher_window_meta(pid=cl.get("pid"), title=cl.get("title"), res_class=cl.get("class"), launcher_pids=lpid_set):
                        addr = cl.get("address")
                        if addr:
                            subprocess.run(["hyprctl", "dispatch", "movetoworkspacesilent", "special:minimized,address:" + str(addr)], capture_output=True, timeout=1.2)
                            did = True
        if shutil.which("swaymsg"):
            for crit in ('[app_id="org.buildslatede.shell"]', '[app_id="buildslate-de-shell"]', '[title="BuildSlateOS"]', '[title="BuildSlateDE"]'):
                r = subprocess.run(["swaymsg", crit, "fullscreen disable, sticky disable, move scratchpad"], capture_output=True, timeout=1.2)
                if r.returncode == 0:
                    did = True
        if shutil.which("kdotool"):
            for lpid in launcher_pids:
                r = subprocess.run(["kdotool", "search", "--pid", str(lpid)], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if w:
                        subprocess.run(["kdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                        did = True
            for kflag, kval in (("--class", "org.buildslatede.shell"), ("--class", "buildslate-de-shell"), ("--name", "BuildSlateOS"), ("--name", "BuildSlateDE")):
                r = subprocess.run(["kdotool", "search", kflag, kval], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if w:
                        subprocess.run(["kdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                        did = True
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wid, wpid_s, wclass, wtitle = parts[0], parts[2], parts[3], parts[5].strip()
                wpid = int(wpid_s) if wpid_s.isdigit() else 0
                if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wclass, launcher_pids=lpid_set):
                    subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,above,fullscreen"], capture_output=True, timeout=1.5)
                    subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "add,hidden"], capture_output=True, timeout=1.5)
                    did = True
        if not is_wayland and not did and shutil.which("xdotool"):
            for lpid in launcher_pids:
                r = subprocess.run(["xdotool", "search", "--pid", str(lpid)], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if w:
                        subprocess.run(["xdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                        did = True
            for xflag, xval in (("--class", "org.buildslatede.shell"), ("--class", "buildslate-de-shell"), ("--name", "BuildSlateOS"), ("--name", "BuildSlateDE")):
                r = subprocess.run(["xdotool", "search", xflag, xval], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if w:
                        subprocess.run(["xdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                        did = True
        # Always run KWin script on KDE Plasma — clears fullScreen & keepAbove first so --kiosk windows actually minimize!
        pid_json = json.dumps(list(launcher_pids))
        js_min = (
            "var lpids = %s;\n"
            "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
            "for (var i = 0; i < wins.length; i++) {\n"
            "  var w = wins[i];\n"
            "  var cap = String(w.caption || '').toLowerCase();\n"
            "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
            "  var rnam = String(w.resourceName || '').toLowerCase();\n"
            "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
            "  if (blob.indexOf('performance hud') !== -1 || blob.indexOf('buildslate-de-overlay') !== -1 || blob.indexOf('org.buildslatede.overlay') !== -1 || blob.indexOf('quick guide overlay') !== -1) continue;\n"
            "  if (lpids.indexOf(Number(w.pid || 0)) !== -1 || blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslateos') !== -1 || blob.indexOf('buildslate-native') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('org.buildslatede') !== -1 || blob.indexOf('couch launcher') !== -1) {\n"
            "    try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n"
            "    try { if (w.fullScreen) w.fullScreen = false; } catch (e) {}\n"
            "    try { if (!w.minimized) w.minimized = true; } catch (e) {}\n"
            "  }\n"
            "}\n"
        ) % pid_json
        if _kwin_run_script(js_min):
            did = True
        if (
            _OVERLAY_HOST_PROC is not None
            and _OVERLAY_HOST_PROC.poll() is None
            and "layer-shell" not in str(_OVERLAY_HOST_BACKEND or "")
        ):
            def _repin_hud_after_min():
                time.sleep(0.55)
                _pin_overlay_hud_kwin()
            threading.Thread(target=_repin_hud_after_min, daemon=True).start()
    except Exception:
        pass
    return did


def _focus_launcher_window():
    _set_launcher_layer(keep_above=False, focus=True, minimize=False)
    if _NATIVE_SHELL_ACTIVE:
        _focus_window_by_query(title="BuildSlateOS", tokens=["BuildSlateOS", "org.buildslatede.shell"])
    else:
        _focus_window_by_query(title="BuildSlateDE")


def _is_steam_auxiliary_window(caption="", res_class="", res_name=""):
    cap = str(caption or "").strip().lower()
    rcls = str(res_class or "").strip().lower()
    rnam = str(res_name or "").strip().lower()
    blob = cap + " " + rcls + " " + rnam
    if "couch launcher" in blob:
        return False
    if re.search(r"steam_app_\d+", blob):
        return False
    if rcls in ("steam", "steamwebhelper") or rnam in ("steam", "steamwebhelper"):
        return True
    if cap == "steam" or cap.startswith(("launching ", "opening ", "preparing to launch", "steam -", "friends list", "special offers")):
        return True
    if "steam" in (rcls + rnam) and any(k in cap for k in ("launching", "opening", "updating", "validating", "steam")):
        return True
    return False


def _minimize_steam_windows():
    if DRY_LAUNCH:
        return False
    did = False
    try:
        if shutil.which("kdotool"):
            for flag, val in (("--class", "steam"), ("--class", "steamwebhelper"), ("--name", "Steam"), ("--name", "Big Picture")):
                r = subprocess.run(["kdotool", "search", flag, val], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if not w:
                        continue
                    _, wname = _kdotool_window_info(w)
                    if _is_launcher_window_meta(title=wname):
                        continue
                    if "big picture" in wname.lower():
                        subprocess.run(["kdotool", "windowclose", w], capture_output=True, timeout=1.5)
                    subprocess.run(["kdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                    did = True
            if did:
                return True
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wid, wclass, wtitle = parts[0], parts[3], parts[5].strip()
                if "big picture" in wtitle.lower():
                    subprocess.run(["wmctrl", "-ic", wid], capture_output=True, timeout=1.5)
                    did = True
                elif _is_steam_auxiliary_window(wtitle, wclass, wclass):
                    subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "add,hidden"], capture_output=True, timeout=1.5)
                    did = True
            if did:
                return True
        js_min_steam = (
            "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
            "for (var i = 0; i < wins.length; i++) {\n"
            "  var w = wins[i];\n"
            "  var cap = String(w.caption || '').toLowerCase();\n"
            "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
            "  var rnam = String(w.resourceName || '').toLowerCase();\n"
            "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
            "  if (blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslateos') !== -1 || blob.indexOf('buildslate-native') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('couch launcher') !== -1) continue;\n"
            "  if (/steam_app_\\d+/.test(rcls + ' ' + rnam)) continue;\n"
            "  var isBp = (cap.indexOf('big picture') !== -1 || ((rcls === 'steamwebhelper' || rnam === 'steamwebhelper') && w.fullScreen));\n"
            "  var isAux = (rcls === 'steam' || rcls === 'steamwebhelper' || rnam === 'steam' || rnam === 'steamwebhelper' || cap === 'steam' || cap.indexOf('launching ') === 0 || cap.indexOf('opening ') === 0 || cap.indexOf('preparing to launch') === 0 || cap === 'friends list' || cap === 'special offers');\n"
            "  if (isBp) { try { w.closeWindow(); } catch (e) { w.minimized = true; } }\n"
            "  else if (isAux) { w.minimized = true; }\n"
            "}\n"
        )
        return _kwin_run_script(js_min_steam)
    except Exception:
        return False


def _close_steam_bigpicture_only():
    """Close ONLY Steam Big Picture windows without ever waking or minimizing the normal Steam Store window."""
    if DRY_LAUNCH:
        return False
    did = False
    try:
        if shutil.which("kdotool"):
            r = subprocess.run(["kdotool", "search", "--name", "Big Picture"], capture_output=True, text=True, timeout=1.5)
            for wid in (r.stdout or "").splitlines():
                w = wid.strip()
                if not w:
                    continue
                _, wname = _kdotool_window_info(w)
                if _is_launcher_window_meta(title=wname):
                    continue
                if "big picture" in wname.lower():
                    subprocess.run(["kdotool", "windowclose", w], capture_output=True, timeout=1.5)
                    did = True
            if did:
                return True
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wid, _wclass, wtitle = parts[0], parts[3], parts[5].strip()
                if "big picture" in wtitle.lower():
                    subprocess.run(["wmctrl", "-ic", wid], capture_output=True, timeout=1.5)
                    did = True
            if did:
                return True
        js_close_bp = (
            "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
            "for (var i = 0; i < wins.length; i++) {\n"
            "  var w = wins[i];\n"
            "  var cap = String(w.caption || '').toLowerCase();\n"
            "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
            "  var rnam = String(w.resourceName || '').toLowerCase();\n"
            "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
            "  if (blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslateos') !== -1 || blob.indexOf('buildslate-native') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('couch launcher') !== -1) continue;\n"
            "  if (/steam_app_\\d+/.test(rcls + ' ' + rnam)) continue;\n"
            "  var isBp = (cap.indexOf('big picture') !== -1 || ((rcls === 'steamwebhelper' || rnam === 'steamwebhelper') && w.fullScreen));\n"
            "  if (isBp) { try { w.closeWindow(); } catch (e) { w.minimized = true; } }\n"
            "}\n"
        )
        return _kwin_run_script(js_close_bp)
    except Exception:
        return False


_LAST_STEAM_BP_SUPPRESS_TS = 0.0


def _suppress_steam_bigpicture_burst():
    """Silently close Steam Big Picture if it pops up on a raw hidraw Guide press — never wakes Steam Store."""
    global _LAST_STEAM_BP_SUPPRESS_TS
    if DRY_LAUNCH or not steam_running():
        return
    now = time.monotonic()
    if (now - _LAST_STEAM_BP_SUPPRESS_TS) < 1.2:
        return
    _LAST_STEAM_BP_SUPPRESS_TS = now

    def _worker():
        for delay in (0.15, 0.55, 1.15):
            time.sleep(delay)
            try:
                if steam_running():
                    _close_steam_bigpicture_only()
            except Exception:
                pass

    threading.Thread(target=_worker, daemon=True, name="suppress-steam-bp").start()


def _capture_foreground_before_guide():
    """Remember whatever app/game window is active before raising Guide so closing Guide returns cleanly to it."""
    global _LAST_FOREGROUND_WIN
    win = _get_active_desktop_window()
    if not win:
        return None
    lpid_set = set(_launcher_browser_pids())
    if _is_internal_overlay_window_meta(title=win.get("title"), res_class=win.get("cls")):
        return None
    if _is_launcher_window_meta(pid=win.get("pid"), title=win.get("title"), res_class=win.get("cls"), launcher_pids=lpid_set):
        return None
    _LAST_FOREGROUND_WIN = dict(win)
    return _LAST_FOREGROUND_WIN


def _build_kwin_launcher_layer_script(launcher_pids, keep_above=False, focus=False, minimize=False, allow_minimize=True):
    """Build an idempotent KWin script that never flaps fullScreen/keepAbove unless state actually changes.
    When allow_minimize=False (Native Shell desktop mode), lowering keeps BuildSlateOS mapped fullscreen
    behind apps (keepBelow=true, minimized=false) so closing any app returns to Home instantly with zero black screen.
    """
    return (
        "var lpids = %s;\n"
        "var ka = %s;\n"
        "var foc = %s;\n"
        "var minz = %s;\n"
        "var allowMin = %s;\n"
        "var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n"
        "var isOverlayHud = function(w) {\n"
        "  var cap = String(w.caption || '').toLowerCase();\n"
        "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
        "  var rnam = String(w.resourceName || '').toLowerCase();\n"
        "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
        "  return blob.indexOf('performance hud') !== -1 || blob.indexOf('buildslate-de-overlay') !== -1 || blob.indexOf('org.buildslatede.overlay') !== -1 || blob.indexOf('quick guide overlay') !== -1 || cap.indexOf('buildslateos volume') !== -1;\n"
        "};\n"
        "var isNativeGuideWin = function(w) {\n"
        "  var cap = String(w.caption || '').toLowerCase();\n"
        "  return cap.indexOf('buildslateos quick guide') !== -1;\n"
        "};\n"
        "var hasNativeGuideWin = false;\n"
        "for (var gi = 0; gi < wins.length; gi++) { if (isNativeGuideWin(wins[gi])) { hasNativeGuideWin = true; break; } }\n"
        "var isLauncher = function(w) {\n"
        "  if (isOverlayHud(w) || isNativeGuideWin(w)) return false;\n"
        "  var cap = String(w.caption || '').toLowerCase();\n"
        "  var rcls = String(w.resourceClass || '').toLowerCase();\n"
        "  var rnam = String(w.resourceName || '').toLowerCase();\n"
        "  var blob = cap + ' ' + rcls + ' ' + rnam;\n"
        "  if (lpids.indexOf(Number(w.pid || 0)) !== -1) return true;\n"
        "  return blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslateos') !== -1 || blob.indexOf('buildslate-native') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('org.buildslatede') !== -1 || blob.indexOf('couch launcher') !== -1;\n"
        "};\n"
        "for (var i = 0; i < wins.length; i++) {\n"
        "  var w = wins[i];\n"
        "  if (isOverlayHud(w)) {\n"
        "    try { if (!w.keepAbove) w.keepAbove = true; if (!w.onAllDesktops) w.onAllDesktops = true; if (!w.skipTaskbar) w.skipTaskbar = true; } catch (e) {}\n"
        "    continue;\n"
        "  }\n"
        "  if (isNativeGuideWin(w)) {\n"
        "    if (ka && !minz) {\n"
        "      try { if (w.minimized) w.minimized = false; if (!w.onAllDesktops) w.onAllDesktops = true; if (!w.fullScreen) w.fullScreen = true; if (!w.keepAbove) w.keepAbove = true; if (!w.skipTaskbar) w.skipTaskbar = true; if (foc && workspace.activeWindow !== w) workspace.activeWindow = w; } catch (e) {}\n"
        "    } else {\n"
        "      try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n"
        "    }\n"
        "    continue;\n"
        "  }\n"
        "  if (isLauncher(w)) {\n"
        "    if (ka && foc && !minz && hasNativeGuideWin) {\n"
        "      continue;\n"
        "    }\n"
        "    if (minz && allowMin) {\n"
        "      try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n"
        "      try { if (w.fullScreen) w.fullScreen = false; } catch (e) {}\n"
        "      try { if (!w.minimized) w.minimized = true; } catch (e) {}\n"
        "    } else if (minz && !allowMin) {\n"
        "      try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n"
        "      try { if (w.minimized) w.minimized = false; } catch (e) {}\n"
        "      try { if (!w.fullScreen) w.fullScreen = true; } catch (e) {}\n"
        "      try { if (!w.keepBelow) w.keepBelow = true; } catch (e) {}\n"
        "    } else {\n"
        "      try { if (w.keepBelow) w.keepBelow = false; } catch (e) {}\n"
        "      try { if (w.minimized) w.minimized = false; } catch (e) {}\n"
        "      if (foc) {\n"
        "        try { if (!w.onAllDesktops) w.onAllDesktops = true; } catch (e) {}\n"
        "        try { if (!w.fullScreen) w.fullScreen = true; } catch (e) {}\n"
        "        try { if (w.demandsAttention) w.demandsAttention = false; } catch (e) {}\n"
        "      }\n"
        "      try { if (Boolean(w.keepAbove) !== Boolean(ka)) w.keepAbove = ka; } catch (e) {}\n"
        "      if (foc) {\n"
        "        try { if (workspace.activeWindow !== w) workspace.activeWindow = w; } catch (e) {}\n"
        "      }\n"
        "    }\n"
        "  } else if (ka && foc && !minz) {\n"
        "    try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n"
        "  }\n"
        "}\n"
    ) % (
        json.dumps(list(launcher_pids)),
        "true" if keep_above else "false",
        "true" if focus else "false",
        "true" if minimize else "false",
        "true" if allow_minimize else "false",
    )


def _set_launcher_layer(keep_above=False, focus=False, minimize=False):
    if DRY_LAUNCH:
        return True
    if minimize and _NATIVE_SHELL_ACTIVE:
        return _minimize_launcher_window()
    launcher_pids = _launcher_browser_pids()
    lpid_set = set(launcher_pids)
    is_wayland = bool(os.environ.get("WAYLAND_DISPLAY"))
    did = False
    try:
        if keep_above and focus and not minimize:
            _capture_foreground_before_guide()

        # 1. Directly signal our native GTK/Qt shell host (works across labwc, cage, sway, hyprland, kwin, X11)
        if minimize:
            if _signal_launcher_shell_layer(raise_window=False):
                did = True
        elif focus or keep_above:
            if _signal_launcher_shell_layer(raise_window=True):
                did = True

        # 2. Wayland compositor native raise/pin/focus (never short-circuited by XWayland wmctrl!)
        if shutil.which("hyprctl"):
            try:
                r_hc = subprocess.run(["hyprctl", "clients", "-j"], capture_output=True, text=True, timeout=1.2)
                if r_hc.returncode == 0 and (r_hc.stdout or "").strip().startswith("["):
                    for cl in json.loads(r_hc.stdout):
                        if _is_launcher_window_meta(pid=cl.get("pid"), title=cl.get("title"), res_class=cl.get("class"), launcher_pids=lpid_set):
                            addr = "address:" + str(cl.get("address") or "")
                            if minimize:
                                subprocess.run(["hyprctl", "dispatch", "movetoworkspacesilent", "special:minimized," + addr], capture_output=True, timeout=1.2)
                            elif focus:
                                ws = cl.get("workspace") or {}
                                active_ws = subprocess.run(["hyprctl", "activeworkspace", "-j"], capture_output=True, text=True, timeout=1.0)
                                target_ws = "e+0"
                                if active_ws.returncode == 0 and (active_ws.stdout or "").strip().startswith("{"):
                                    target_ws = str(json.loads(active_ws.stdout).get("id") or "e+0")
                                if str(ws.get("name") or "").startswith("special:"):
                                    subprocess.run(["hyprctl", "dispatch", "movetoworkspace", target_ws + "," + addr], capture_output=True, timeout=1.2)
                                subprocess.run(["hyprctl", "dispatch", "focuswindow", addr], capture_output=True, timeout=1.2)
                                if keep_above:
                                    subprocess.run(["hyprctl", "dispatch", "fullscreen", "1"], capture_output=True, timeout=1.2)
                            did = True
            except Exception:
                pass

        if shutil.which("swaymsg"):
            try:
                for crit in ('[app_id="org.buildslatede.shell"]', '[app_id="buildslate-de-shell"]', '[title="BuildSlateOS"]', '[title="BuildSlateDE"]'):
                    if minimize:
                        r = subprocess.run(["swaymsg", crit, "fullscreen disable, sticky disable, move scratchpad"], capture_output=True, timeout=1.2)
                    elif focus:
                        cmd = "focus, sticky enable, fullscreen enable" if keep_above else "focus, sticky disable, fullscreen enable"
                        r = subprocess.run(["swaymsg", crit, cmd], capture_output=True, timeout=1.2)
                    else:
                        r = subprocess.run(["swaymsg", crit, "sticky enable" if keep_above else "sticky disable"], capture_output=True, timeout=1.2)
                    if r.returncode == 0:
                        did = True
            except Exception:
                pass

        if shutil.which("wlrctl"):
            try:
                for pred in ("app_id:org.buildslatede.shell", "app_id:buildslate-de-shell", "title:BuildSlateOS", "title:BuildSlateDE"):
                    if minimize:
                        r = subprocess.run(["wlrctl", "toplevel", "minimize", pred], capture_output=True, timeout=1.2)
                    elif focus:
                        r = subprocess.run(["wlrctl", "toplevel", "focus", pred], capture_output=True, timeout=1.2)
                        if keep_above and r.returncode == 0:
                            subprocess.run(["wlrctl", "toplevel", "fullscreen", pred], capture_output=True, timeout=1.2)
                    if r.returncode == 0:
                        did = True
            except Exception:
                pass

        if shutil.which("kdotool"):
            wids = []
            for lpid in launcher_pids:
                r = subprocess.run(["kdotool", "search", "--pid", str(lpid)], capture_output=True, text=True, timeout=1.5)
                for w in (r.stdout or "").splitlines():
                    if w.strip() and w.strip() not in wids:
                        wids.append(w.strip())
            for kflag, kval in (("--class", "org.buildslatede.shell"), ("--class", "buildslate-de-shell"), ("--name", "BuildSlateOS"), ("--name", "BuildSlateDE")):
                r = subprocess.run(["kdotool", "search", kflag, kval], capture_output=True, text=True, timeout=1.5)
                for w in (r.stdout or "").splitlines():
                    if w.strip() and w.strip() not in wids:
                        wids.append(w.strip())
            for w in wids:
                if minimize:
                    subprocess.run(["kdotool", "windowminimize", w], capture_output=True, timeout=1.5)
                elif focus:
                    subprocess.run(["kdotool", "windowraise", w], capture_output=True, timeout=1.5)
                    subprocess.run(["kdotool", "windowactivate", w], capture_output=True, timeout=1.5)
                did = True

        js_layer = _build_kwin_launcher_layer_script(
            launcher_pids,
            keep_above=keep_above,
            focus=focus,
            minimize=minimize,
            allow_minimize=not _NATIVE_SHELL_ACTIVE,
        )
        if _kwin_run_script(js_layer):
            did = True

        # 3. X11 / XWayland layer + fullscreen stacking (must add both above & fullscreen on X11 so fullscreen games cannot cover Guide!)
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wid, wpid_s, wclass, wtitle = parts[0], parts[2], parts[3], parts[5].strip()
                wpid = int(wpid_s) if wpid_s.isdigit() else 0
                if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wclass, launcher_pids=lpid_set):
                    if minimize:
                        subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,above,fullscreen"], capture_output=True, timeout=1.5)
                        subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "add,hidden"], capture_output=True, timeout=1.5)
                    else:
                        if keep_above:
                            subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "add,above,fullscreen"], capture_output=True, timeout=1.5)
                        else:
                            subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,above"], capture_output=True, timeout=1.5)
                        if focus:
                            subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,hidden"], capture_output=True, timeout=1.5)
                            subprocess.run(["wmctrl", "-i", "-a", wid], capture_output=True, timeout=1.5)
                    did = True
                elif keep_above and focus and not minimize and not is_wayland:
                    # On pure X11 (Openbox/Xfwm4), remove keepAbove from any rival game/app window while Guide is up
                    subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,above"], capture_output=True, timeout=1.0)

        if (not is_wayland or not did) and shutil.which("xdotool"):
            xwids = []
            for lpid in launcher_pids:
                r = subprocess.run(["xdotool", "search", "--pid", str(lpid)], capture_output=True, text=True, timeout=1.2)
                for w in (r.stdout or "").splitlines():
                    if w.strip() and w.strip() not in xwids:
                        xwids.append(w.strip())
            for xflag, xval in (("--class", "org.buildslatede.shell"), ("--class", "buildslate-de-shell"), ("--name", "BuildSlateOS"), ("--name", "BuildSlateDE")):
                r = subprocess.run(["xdotool", "search", xflag, xval], capture_output=True, text=True, timeout=1.2)
                for w in (r.stdout or "").splitlines():
                    if w.strip() and w.strip() not in xwids:
                        xwids.append(w.strip())
            for xw in xwids:
                if minimize:
                    subprocess.run(["xdotool", "windowminimize", xw], capture_output=True, timeout=1.2)
                elif focus:
                    subprocess.run(["xdotool", "windowmap", xw], capture_output=True, timeout=1.2)
                    subprocess.run(["xdotool", "windowraise", xw], capture_output=True, timeout=1.2)
                    subprocess.run(["xdotool", "windowactivate", xw], capture_output=True, timeout=1.2)
                did = True
        return did
    except Exception:
        return did


def _detect_steam_game_window(appid, tokens=None):
    aid_s = str(appid or "").strip()
    steam_cls = ("steam_app_" + aid_s).lower() if aid_s else ""
    toks_low = [str(x).strip().lower() for x in (tokens or []) if len(str(x).strip()) >= 3]
    try:
        if shutil.which("kdotool"):
            if steam_cls:
                r = subprocess.run(["kdotool", "search", "--class", steam_cls], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    if wid.strip():
                        return True
            for tk in toks_low[:4]:
                r = subprocess.run(["kdotool", "search", "--name", tk], capture_output=True, text=True, timeout=1.5)
                for wid in (r.stdout or "").splitlines():
                    w = wid.strip()
                    if not w:
                        continue
                    _, wn = _kdotool_window_info(w)
                    if not _is_steam_auxiliary_window(wn, "", "") and "couch launcher" not in wn.lower():
                        return True
            return False
        if shutil.which("wmctrl"):
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=1.5)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wclass, wtitle = parts[3].lower(), parts[5].strip()
                if steam_cls and steam_cls in wclass:
                    return True
                if not _is_steam_auxiliary_window(wtitle, wclass, wclass) and "couch launcher" not in wtitle.lower():
                    wt_low = wtitle.lower()
                    if any(tk in wclass or tk in wt_low for tk in toks_low):
                        return True
            return False
        clients = _kwin_list_clients()
        for cl in clients:
            cap = (cl.get("caption") or "")
            rcls = (cl.get("resClass") or "").lower()
            rnam = (cl.get("resName") or "").lower()
            if steam_cls and (steam_cls in rcls or steam_cls in rnam):
                return True
            if not _is_steam_auxiliary_window(cap, rcls, rnam) and "couch launcher" not in cap.lower():
                cap_low = cap.lower()
                if any(tk in cap_low or tk in rcls or tk in rnam for tk in toks_low):
                    return True
    except Exception:
        pass
    return False


def _focus_active_run_target():
    with _active_lock:
        runs = list(_ACTIVE_RUNS)
        tracked_aid = str(_BRIDGE_STATE.get("appid") or "")
        tracked_title = str(_BRIDGE_STATE.get("title") or "")
    for e in runs:
        toks = []
        if e.get("appid"):
            toks.append("steam_app_" + str(e["appid"]))
        if e.get("title"):
            toks.append(str(e["title"]))
        if _focus_window_by_query(title=e.get("title") or "", pid=e.get("pid"), tokens=toks):
            return True
    if tracked_aid or tracked_title:
        toks = (["steam_app_" + tracked_aid] if tracked_aid else []) + ([tracked_title] if tracked_title else [])
        if _focus_window_by_query(title=tracked_title, tokens=toks):
            return True
    prev_win = _LAST_FOREGROUND_WIN
    if prev_win:
        toks = [x for x in (prev_win.get("cls"), prev_win.get("title")) if x]
        if _focus_window_by_query(title=prev_win.get("title") or "", pid=prev_win.get("pid"), tokens=toks):
            return True
    return False


def _steam_launch_guard(token, appid, title, tokens):
    """Keep BuildSlateDE cleanly above Steam's 'Launching...' popup ONLY until the game process or window appears, then release immediately."""
    if DRY_LAUNCH:
        return
    try:
        aid_s = str(appid or "").strip()
        _set_launcher_layer(keep_above=True, focus=True)
        deadline = time.monotonic() + 14.0
        step = 0
        while time.monotonic() < deadline:
            with _active_lock:
                if token != _LAUNCH_GUARD_TOKEN:
                    return
                guide_open_now = bool(_BRIDGE_STATE.get("guideOpen"))
                if step == 1:
                    _BRIDGE_STATE["phase"] = "Hiding Steam window…"
                elif step >= 2:
                    _BRIDGE_STATE["phase"] = "Waiting for game window…"
            if not _has_active_launch_session():
                _set_launcher_layer(keep_above=False, focus=False)
                return
            _minimize_steam_windows()
            proc_ready = bool(aid_s and aid_s in _detect_running_steam_appids())
            win_ready = _detect_steam_game_window(appid, tokens)
            if not guide_open_now and (win_ready or (proc_ready and step >= 3)):
                with _active_lock:
                    if token != _LAUNCH_GUARD_TOKEN:
                        return
                    _BRIDGE_STATE["phase"] = "Game active"
                time.sleep(0.18)
                with _active_lock:
                    still_guide = bool(_BRIDGE_STATE.get("guideOpen"))
                if not still_guide:
                    _set_launcher_layer(keep_above=False, minimize=True)
                    _minimize_launcher_window()
                    toks = (["steam_app_" + aid_s] if aid_s else []) + list(tokens or [])
                    _focus_window_by_query(title=title, tokens=toks)
                return
            step += 1
            time.sleep(0.30 if step < 10 else 0.45)
        # Never stay pinned on top forever — hand off cleanly even if window class wasn't matched
        with _active_lock:
            still_guide = bool(_BRIDGE_STATE.get("guideOpen"))
            if token == _LAUNCH_GUARD_TOKEN:
                _BRIDGE_STATE["phase"] = "Running"
        if not still_guide:
            _set_launcher_layer(keep_above=False, minimize=True)
            _minimize_launcher_window()
            toks = (["steam_app_" + aid_s] if aid_s else []) + list(tokens or [])
            _focus_window_by_query(title=title, tokens=toks)
    except Exception as e:
        log("Steam launch guard error:", e)
        _set_launcher_layer(keep_above=False, focus=False)


def _get_active_desktop_window():
    """Return dict {pid, title, cls} for the currently focused OS desktop window across KDE Wayland, Hyprland, Sway, and X11."""
    if DRY_LAUNCH:
        return None
    try:
        if shutil.which("kdotool"):
            r = subprocess.run(["kdotool", "getactivewindow"], capture_output=True, text=True, timeout=0.9)
            wid = (r.stdout or "").strip().splitlines()[0].strip() if (r.stdout or "").strip() else ""
            if wid:
                pid_r = subprocess.run(["kdotool", "getwindowpid", wid], capture_output=True, text=True, timeout=0.8)
                nam_r = subprocess.run(["kdotool", "getwindowname", wid], capture_output=True, text=True, timeout=0.8)
                cls_r = subprocess.run(["kdotool", "getwindowclassname", wid], capture_output=True, text=True, timeout=0.8)
                ps = (pid_r.stdout or "").strip()
                return {
                    "pid": int(ps) if ps.isdigit() else 0,
                    "title": (nam_r.stdout or "").strip(),
                    "cls": (cls_r.stdout or "").strip().lower(),
                }
        if shutil.which("hyprctl"):
            r = subprocess.run(["hyprctl", "activewindow", "-j"], capture_output=True, text=True, timeout=0.9)
            if r.returncode == 0 and (r.stdout or "").strip().startswith("{"):
                jd = json.loads(r.stdout)
                return {
                    "pid": int(jd.get("pid") or 0),
                    "title": str(jd.get("title") or ""),
                    "cls": str(jd.get("class") or "").lower(),
                }
        if shutil.which("xdotool"):
            r = subprocess.run(["xdotool", "getactivewindow"], capture_output=True, text=True, timeout=0.9)
            wid = (r.stdout or "").strip()
            if wid:
                pid_r = subprocess.run(["xdotool", "getwindowpid", wid], capture_output=True, text=True, timeout=0.8)
                nam_r = subprocess.run(["xdotool", "getwindowname", wid], capture_output=True, text=True, timeout=0.8)
                ps = (pid_r.stdout or "").strip()
                return {"pid": int(ps) if ps.isdigit() else 0, "title": (nam_r.stdout or "").strip(), "cls": ""}
        # KDE Plasma 6 Wayland fallback: inspect KWin supportInformation for Active / focused client
        clients = _kwin_list_clients()
        for cl in clients:
            if cl.get("active"):
                return {
                    "pid": int(cl.get("pid") or 0),
                    "title": str(cl.get("caption") or ""),
                    "cls": str(cl.get("resClass") or cl.get("resName") or "").lower(),
                }
    except Exception:
        pass
    return None


def _is_launcher_window_focused():
    win = _get_active_desktop_window()
    if not win:
        return False
    return _is_launcher_window_meta(
        pid=win.get("pid"),
        title=win.get("title"),
        res_class=win.get("cls"),
        launcher_pids=set(_launcher_browser_pids()),
    )


def _get_focused_launched_target(want_all):
    """Return the specific launched run/webapp/steam-appid ONLY if its window is currently focused on screen
    (or if compositor active-window query is unavailable while a launcher-started session is actively running)."""
    win = _get_active_desktop_window()
    launcher_pids = set(_launcher_browser_pids())
    with _active_lock:
        runs = list(_ACTIVE_RUNS)
        tracked_appids = set(_PENDING_STEAM_APPIDS.keys()) if want_all else set()
        guide_open_now = bool(_BRIDGE_STATE.get("guideOpen"))

    if win:
        wpid = int(win.get("pid") or 0)
        wtitle = str(win.get("title") or "").strip().lower()
        wcls = str(win.get("cls") or "").strip().lower()
        if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wcls, launcher_pids=launcher_pids):
            return None

        for e in runs:
            if not want_all and e.get("type") != "app":
                continue
            ep = int(e.get("pid") or 0)
            if ep and wpid and wpid in _collect_descendant_pids([ep]):
                return {"kind": "run", "entry": e, "pid": wpid, "title": e.get("title") or wtitle}
            et = str(e.get("title") or "").strip().lower()
            if et and len(et) >= 3 and (et in wtitle or et in wcls):
                return {"kind": "run", "entry": e, "pid": wpid or ep, "title": e.get("title") or wtitle}

        wpids = set(_webapp_pids())
        if wpid and wpid in wpids:
            return {"kind": "webapp", "pid": wpid, "title": win.get("title") or "Web App"}

        if want_all and tracked_appids:
            for aid in tracked_appids:
                if ("steam_app_" + str(aid)) in wcls:
                    return {"kind": "steam", "appid": str(aid), "pid": wpid, "title": win.get("title") or ("Steam " + str(aid))}
            if wpid:
                try:
                    with open("/proc/%d/environ" % wpid, "rb") as f:
                        eb = f.read()
                    m = re.search(rb"(?:^|\x00)SteamAppId=(\d+)(?:\x00|$)", eb)
                    if m and m.group(1).decode("ascii", "ignore") in tracked_appids:
                        aid_s = m.group(1).decode("ascii", "ignore")
                        return {"kind": "steam", "appid": aid_s, "pid": wpid, "title": win.get("title") or ("Steam " + aid_s)}
                except OSError:
                    pass
        return None

    # Wayland fallback when compositor didn't expose active window: ONLY target a live process launched by BuildSlateDE
    if guide_open_now:
        return None
    for e in reversed(runs):
        if not want_all and e.get("type") != "app":
            continue
        ep = int(e.get("pid") or 0)
        if ep and not _is_protected_system_pid(ep, launcher_pids):
            return {"kind": "run", "entry": e, "pid": ep, "title": e.get("title") or "App"}
    wpids = [p for p in _webapp_pids() if not _is_protected_system_pid(p, launcher_pids)]
    if wpids:
        return {"kind": "webapp", "pid": wpids[-1], "title": "Web App"}
    if want_all and tracked_appids:
        live_steam = _detect_running_steam_appids()
        for aid in tracked_appids:
            if aid in live_steam:
                return {"kind": "steam", "appid": str(aid), "pid": 0, "title": "Steam " + str(aid)}
    return None


def exit_focused_launched_target(mode="apps"):
    """Terminate ONLY the currently focused app/game that was launched by BuildSlateDE."""
    want_all = (mode == "all")
    tgt = _get_focused_launched_target(want_all)
    if not tgt:
        return 0
    stopped = 0
    kind = tgt.get("kind")
    if kind == "run":
        e = tgt.get("entry") or {}
        ep = int(e.get("pid") or 0)
        for p in _collect_descendant_pids([p for p in (ep, tgt.get("pid")) if p]):
            try:
                os.kill(p, signal.SIGTERM)
                stopped += 1
            except OSError:
                pass
        if ep:
            _unregister_active_run(ep)
    elif kind == "webapp":
        wp = int(tgt.get("pid") or 0)
        if wp:
            try:
                os.kill(wp, signal.SIGTERM)
                stopped += 1
            except OSError:
                pass
    elif kind == "steam":
        aid = str(tgt.get("appid") or "")
        wp = int(tgt.get("pid") or 0)
        if wp:
            for p in _collect_descendant_pids([wp]):
                try:
                    os.kill(p, signal.SIGTERM)
                    stopped += 1
                except OSError:
                    pass
        if aid:
            with _active_lock:
                _PENDING_STEAM_APPIDS.pop(aid, None)
    if stopped > 0 and not _has_active_launch_session():
        _clear_launch_tracking(clear_steam=want_all)
    return stopped


def _scan_flatpak_ps():
    running = []
    if not shutil.which("flatpak"):
        return running
    try:
        r = subprocess.run(["flatpak", "ps", "--columns=pid,application,child-pid"], capture_output=True, text=True, timeout=2)
        if r.returncode != 0:
            r = subprocess.run(["flatpak", "ps", "--columns=pid,application"], capture_output=True, text=True, timeout=2)
        for ln in (r.stdout or "").splitlines():
            parts = ln.strip().split()
            if len(parts) >= 2 and parts[0].isdigit():
                fapp = parts[1].strip()
                running.append((int(parts[0]), fapp))
                if len(parts) >= 3 and parts[2].isdigit():
                    running.append((int(parts[2]), fapp))
    except Exception:
        pass
    return running


def _collect_descendant_pids(root_pids):
    roots = {int(p) for p in (root_pids or []) if p and int(p) > 1}
    if not roots or not os.path.isdir("/proc"):
        return set()
    children_of = {}
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        pid_i = int(name)
        try:
            with open("/proc/%s/stat" % name, "r", encoding="utf-8", errors="replace") as f:
                stat_txt = f.read()
            rp = stat_txt.rfind(")")
            if rp < 0:
                continue
            rest = stat_txt[rp + 1:].split()
            if len(rest) >= 2 and rest[1].isdigit():
                ppid = int(rest[1])
                children_of.setdefault(ppid, []).append(pid_i)
        except OSError:
            continue
    out = set(roots)
    stack = list(roots)
    while stack:
        cur = stack.pop()
        for ch in children_of.get(cur, ()):
            if ch not in out:
                out.add(ch)
                stack.append(ch)
    return out


_PROCESS_STOP_WORDS = {
    "audio", "video", "media", "player", "app", "apps", "game", "games", "launcher",
    "system", "service", "daemon", "native", "custom", "added", "desktop", "flatpak",
    "snap", "browser", "client", "streaming", "tv", "pro", "hd", "plus", "home",
    "bin", "usr", "share", "var", "lib", "opt", "run", "start", "exec", "linux",
    "edition", "portable", "the", "and", "for", "with", "web", "mozilla", "htpc",
}
_SHORT_SAFE_TOKENS = {"obs", "vlc", "mpv", "kodi", "plex", "gog", "lutris"}


def _clean_proc_token(raw):
    t = str(raw or "").strip().lower().strip('"').strip("'")
    if not t or t in _PROCESS_STOP_WORDS:
        return None
    if len(t) < 4 and t not in _SHORT_SAFE_TOKENS:
        return None
    return t


def _add_candidate_tokens(toks, raw):
    s = str(raw or "").strip().lower().strip('"').strip("'")
    if not s:
        return
    c = _clean_proc_token(s)
    if c:
        toks.add(c)
    compact = re.sub(r"[^a-z0-9]+", "", s)
    cc = _clean_proc_token(compact)
    if cc:
        toks.add(cc)
    if "." in s and not s.endswith((".sh", ".py", ".exe", ".appimage", ".desktop")):
        last_seg = s.rsplit(".", 1)[-1]
        lc = _clean_proc_token(last_seg)
        if lc:
            toks.add(lc)
    for part in re.split(r"[^a-z0-9]+", s):
        pc = _clean_proc_token(part)
        if pc:
            toks.add(pc)


def _match_tokens_for_item(item):
    toks = set()
    if not isinstance(item, dict):
        return toks
    title = str(item.get("title") or "").strip().lower()
    if title:
        _add_candidate_tokens(toks, title)
    desktop_paths = []
    for k in ("path", "_uri"):
        val = str(item.get(k) or "").strip()
        if val:
            b = os.path.basename(val).lower()
            if b:
                if b.endswith(".desktop"):
                    stem = b[:-8]
                    _add_candidate_tokens(toks, stem)
                    desktop_paths.append(val)
                else:
                    stem = re.sub(r"\.(appimage|sh|exe|bin)$", "", b)
                    _add_candidate_tokens(toks, stem)
    argv = item.get("_argv") or item.get("argv") or []
    if isinstance(argv, list):
        for arg in argv:
            s = str(arg or "").strip()
            sl = s.lower()
            if sl in ("flatpak", "run", "xdg-open", "steam", "env", "gtk-launch", "gio", "launch", "sh", "bash", "python3") or sl.startswith("-"):
                continue
            if sl.endswith(".desktop") and os.path.isfile(s):
                desktop_paths.append(s)
                _add_candidate_tokens(toks, os.path.basename(sl)[:-8])
            else:
                _add_candidate_tokens(toks, os.path.basename(sl))
                if "." in sl and "/" not in sl:
                    _add_candidate_tokens(toks, sl)
    for dp in desktop_paths:
        if os.path.isfile(dp):
            info = _parse_desktop_entry(dp)
            if info.get("x_flatpak"):
                _add_candidate_tokens(toks, info["x_flatpak"])
            if info.get("wm_class"):
                _add_candidate_tokens(toks, info["wm_class"])
            for p_part in _exec_line_to_argv(info.get("exec") or ""):
                p_low = os.path.basename(p_part).lower()
                if not p_low or p_low.startswith("-") or p_low in ("env", "flatpak", "run", "sh", "bash") or "=" in p_low:
                    continue
                _add_candidate_tokens(toks, p_low)
                break
    return {t for t in toks if t and (len(t) >= 4 or t in _SHORT_SAFE_TOKENS) and t not in _PROCESS_STOP_WORDS}


def _token_in_cmd(tk, comm, exe_base, cmd):
    if tk == comm or tk == exe_base:
        return True
    if comm and len(tk) >= 5 and tk in comm:
        return True
    if exe_base and len(tk) >= 5 and tk in exe_base:
        return True
    if not cmd:
        return False
    if "." in tk and tk in cmd:
        return True
    if re.search(r"(?<![a-z0-9])" + re.escape(tk) + r"(?![a-z0-9])", cmd) is not None:
        return True
    if len(tk) >= 6 and " " not in tk:
        cmd_compact = re.sub(r"[^a-z0-9]+", "", cmd)
        if tk in cmd_compact:
            return True
    return False


def _find_proc_pids_for_query(item=None, tid="", t_title=""):
    my_pid = os.getpid()
    parent_pid = os.getppid()
    browser_pids = set(_launcher_browser_pids())
    pids = set()
    flatpak_apps = set()
    appid = str((item or {}).get("_appid") or "").strip()
    tokens = _match_tokens_for_item(item) if item else set()
    if t_title:
        _add_candidate_tokens(tokens, t_title)
    if tid and not tid.isdigit() and len(tid) >= 4 and not tid.startswith(("steam-", "custom-", "registry-", "app-")):
        _add_candidate_tokens(tokens, tid)

    for pid_val, f_app in _scan_flatpak_ps():
        fl = f_app.lower()
        if any(tk in fl for tk in tokens):
            pids.add(pid_val)
            flatpak_apps.add(f_app)

    if shutil.which("kdotool") and tokens:
        for _wid, wpid, _wname in _kdotool_find_windows(tokens=list(tokens), exclude_pids=browser_pids | {my_pid, parent_pid}):
            if wpid and wpid not in (my_pid, parent_pid) and wpid not in browser_pids:
                pids.add(wpid)

    if shutil.which("wmctrl") and tokens:
        try:
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=2)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wpid_s, wclass, wtitle = parts[2], parts[3].lower(), parts[5].strip().lower()
                if not wpid_s.isdigit():
                    continue
                wpid = int(wpid_s)
                if _is_launcher_window_meta(pid=wpid, title=wtitle, res_class=wclass, launcher_pids=browser_pids | {my_pid, parent_pid}):
                    continue
                if any(tk in wtitle or tk in wclass for tk in tokens):
                    pids.add(wpid)
        except Exception:
            pass

    if os.path.isdir("/proc"):
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            pid_i = int(name)
            if pid_i in (my_pid, parent_pid) or pid_i in browser_pids:
                continue
            try:
                with open("/proc/%s/cmdline" % name, "rb") as f:
                    raw = f.read(16384)
                cmd = raw.replace(b"\x00", b" ").decode("utf-8", "replace").strip().lower()
            except OSError:
                continue
            if not cmd or "launcher.py" in cmd or "buildslate-de" in cmd or "browser-profile" in cmd:
                continue
            comm = ""
            exe_base = ""
            try:
                with open("/proc/%s/comm" % name, "r", encoding="utf-8", errors="replace") as cf:
                    comm = cf.read().strip().lower()
            except OSError:
                pass
            try:
                exe_base = os.path.basename(os.readlink("/proc/%s/exe" % name)).lower()
            except OSError:
                pass
            if appid and ("steamapp" in cmd or ("appid=" + appid) in cmd or ("/" + appid) in cmd):
                pids.add(pid_i)
                continue
            if any(_token_in_cmd(tk, comm, exe_base, cmd) for tk in tokens):
                pids.add(pid_i)
                continue
            if appid:
                try:
                    with open("/proc/%s/environ" % name, "rb") as ef:
                        env_b = ef.read(32768)
                    if ("SteamAppId=%s\x00" % appid).encode() in env_b or ("SteamGameId=%s\x00" % appid).encode() in env_b:
                        pids.add(pid_i)
                except OSError:
                    pass
    if pids:
        pids |= _collect_descendant_pids(pids)
        pids -= {my_pid, parent_pid}
        pids -= browser_pids
    return pids, flatpak_apps


_PROTECTED_SYSTEM_PROCS = {
    "systemd", "init", "plasmashell", "kwin_wayland", "kwin_x11", "kwin",
    "kded5", "kded6", "ksmserver", "startplasma-wayland", "startplasma-x11",
    "gnome-shell", "mutter", "wayfire", "hyprland", "sway", "xorg", "xwayland",
    "sddm", "gdm", "lightdm", "dbus-daemon", "dbus-broker", "pipewire",
    "pipewire-pulse", "wireplumber", "pulseaudio", "polkitd",
    "polkit-kde-authentication-agent-1", "xdg-desktop-portal",
    "xdg-desktop-portal-kde", "xdg-desktop-portal-gtk", "kglobalacceld",
    "kactivitymanagerd", "baloo_file", "ksplashqml", "kwalletd5", "kwalletd6",
}


def _is_protected_system_pid(pid, extra_protected=None):
    try:
        pid_i = int(pid)
    except (TypeError, ValueError):
        return True
    if pid_i <= 1 or pid_i == os.getpid() or pid_i == os.getppid():
        return True
    if extra_protected and pid_i in extra_protected:
        return True
    # Protect ancestor chain of BuildSlateDE itself
    cur = os.getppid()
    for _ in range(8):
        if cur <= 1:
            break
        if pid_i == cur:
            return True
        try:
            with open("/proc/%d/stat" % cur, "r") as sf:
                rest = sf.read().rsplit(")", 1)[-1].split()
                cur = int(rest[1]) if len(rest) > 1 else 0
        except Exception:
            break
    comm = ""
    exe_base = ""
    try:
        with open("/proc/%d/comm" % pid_i, "r", encoding="utf-8", errors="replace") as f:
            comm = f.read().strip().lower()
    except OSError:
        pass
    try:
        exe_base = os.path.basename(os.readlink("/proc/%d/exe" % pid_i)).strip().lower()
    except OSError:
        pass
    if comm in _PROTECTED_SYSTEM_PROCS or exe_base in _PROTECTED_SYSTEM_PROCS:
        return True
    if (
        comm.startswith(("kwin", "plasma", "systemd", "xdg-desktop-portal", "kded"))
        or exe_base.startswith(("kwin", "plasma", "systemd", "xdg-desktop-portal", "kded"))
    ):
        return True
    return False


_KNOWN_FLATPAK_NAMES = {
    "tv.plex.plexhtpc": "Plex",
    "tv.plex.plexdesktop": "Plex",
    "com.spotify.client": "Spotify",
    "com.discordapp.discord": "Discord",
    "dev.vencord.vesktop": "Vesktop",
    "com.valvesoftware.steam": "Steam",
    "org.mozilla.firefox": "Firefox",
    "com.google.chrome": "Chrome",
    "org.chromium.chromium": "Chromium",
    "com.brave.browser": "Brave",
    "net.lutris.lutris": "Lutris",
    "com.heroicgameslauncher.hgl": "Heroic",
    "com.obsproject.studio": "OBS Studio",
    "org.videolan.vlc": "VLC",
    "io.mpv.mpv": "mpv",
    "org.kde.dolphin": "Dolphin",
    "org.kde.konsole": "Konsole",
    "org.kde.plasma-systemmonitor": "System Monitor",
    "org.kde.kcalc": "Calculator",
    "com.moonlight_stream.moonlight": "Moonlight",
    "com.usebottles.bottles": "Bottles",
    "org.retroarch.retroarch": "RetroArch",
    "net.pcsx2.pcsx2": "PCSX2",
    "org.dolphinemu.dolphinemulator": "Dolphin Emulator",
    "com.bitwarden.desktop": "Bitwarden",
    "org.gimp.gimp": "GIMP",
    "org.libreoffice.libreoffice": "LibreOffice",
    "org.telegram.desktop": "Telegram",
    "com.slack.slack": "Slack",
    "org.signal.signal": "Signal",
    "org.prismlauncher.prismlauncher": "Prism Launcher",
    "com.github.tchx84.flatseal": "Flatseal",
    "tv.kodi.kodi": "Kodi",
    "io.emudeck.es-de": "ES-DE",
}
_FLATPAK_SKIP_PREFIXES = (
    "org.freedesktop.portal",
    "org.freedesktop.platform",
    "org.freedesktop.runtime",
    "org.kde.kwallet",
    "org.kde.platform",
    "org.gnome.platform",
    "org.gtk.gtk3theme",
)
_REVERSE_DNS_RE = re.compile(r"^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2,}$")
_GENERIC_APP_SEGMENTS = {
    "client", "desktop", "app", "browser", "player", "studio", "gui",
    "htpc", "launcher", "flatpak", "linux", "main", "ui",
}
_FLATPAK_DESKTOP_NAME_CACHE = {}


def _flatpak_desktop_name(app_id):
    aid = str(app_id or "").strip()
    if not aid:
        return None
    if aid in _FLATPAK_DESKTOP_NAME_CACHE:
        return _FLATPAK_DESKTOP_NAME_CACHE[aid]
    found = None
    search_dirs = (
        os.path.expanduser("~/.local/share/flatpak/exports/share/applications"),
        "/var/lib/flatpak/exports/share/applications",
        "/usr/share/applications",
    )
    for d in search_dirs:
        p = os.path.join(d, aid + ".desktop")
        if not os.path.isfile(p):
            continue
        try:
            in_entry = False
            with open(p, "r", encoding="utf-8", errors="replace") as f:
                for line in f:
                    s = line.strip()
                    if s.startswith("["):
                        in_entry = (s == "[Desktop Entry]")
                        continue
                    if in_entry and s.startswith("Name="):
                        val = s.split("=", 1)[1].strip()
                        if val and not _REVERSE_DNS_RE.match(val):
                            found = val
                            break
            if found:
                break
        except OSError:
            continue
    _FLATPAK_DESKTOP_NAME_CACHE[aid] = found
    return found


def _friendly_app_name(raw_name):
    s = str(raw_name or "").strip()
    if not s:
        return ""
    low = s.lower()
    if low in _KNOWN_FLATPAK_NAMES:
        return _KNOWN_FLATPAK_NAMES[low]
    if not _REVERSE_DNS_RE.match(s):
        return s
    desk_name = _flatpak_desktop_name(s)
    if desk_name:
        return desk_name
    parts = [p for p in s.split(".") if p]
    if not parts:
        return s
    cand = parts[-1]
    if cand.lower() in _GENERIC_APP_SEGMENTS and len(parts) >= 2:
        prev = parts[-2]
        if prev.lower() not in {"github", "gitlab", "freedesktop", "kde", "gnome", "org", "com", "net", "io", "tv", "dev"}:
            cand = prev
    # Strip trailing generic suffixes from camelCase/PascalCase names (e.g. PlexHTPC -> Plex)
    for suf in ("HTPC", "Desktop", "Client", "Flatpak", "Linux"):
        if len(cand) > len(suf) + 2 and cand.endswith(suf):
            cand = cand[:-len(suf)]
            break
    # Convert separators & camelCase boundaries into readable spaces
    cand = re.sub(r"[_-]+", " ", cand)
    cand = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", cand).strip()
    if cand.islower():
        cand = cand.title()
    return cand or s


def _task_dedupe_key(text):
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())


def _item_matches_flatpak_id(item, fapp_low):
    if not isinstance(item, dict) or not fapp_low:
        return False
    chunks = []
    for k in ("path", "_uri", "flatpakId", "appId", "exec", "cmd", "_launch"):
        v = item.get(k)
        if v:
            chunks.append(str(v))
    for x in (item.get("_argv") or []):
        if x:
            chunks.append(str(x))
    return fapp_low in " ".join(chunks).lower()


def _list_running_tasks(lib_items=None):
    tasks = []
    seen_pids = set()
    seen_item_ids = set()
    seen_flatpak_ids = set()
    seen_titles = set()
    seen_webapp = False
    my_pid = os.getpid()
    parent_pid = os.getppid()
    browser_pids = set(_launcher_browser_pids())
    protected_set = browser_pids | {my_pid, parent_pid}
    with _active_lock:
        for e in list(_ACTIVE_RUNS):
            pid_v = e.get("pid")
            if pid_v and _is_protected_system_pid(pid_v, protected_set):
                continue
            iid = e.get("item_id") or str(pid_v or "")
            if iid and iid in seen_item_ids:
                continue
            title_v = _friendly_app_name(e.get("title") or ("PID " + str(pid_v)))
            tkey = _task_dedupe_key(title_v)
            if pid_v:
                seen_pids.add(int(pid_v))
            if iid:
                seen_item_ids.add(iid)
            if tkey:
                seen_titles.add(tkey)
            tasks.append({
                "id": iid,
                "pid": pid_v,
                "title": title_v,
                "type": e.get("type") or "game",
                "source": "Launched",
            })
    for wpid in _webapp_pids():
        if wpid in seen_pids or _is_protected_system_pid(wpid, protected_set):
            continue
        seen_pids.add(wpid)
        if seen_webapp:
            continue
        seen_webapp = True
        tasks.append({"id": str(wpid), "pid": wpid, "title": "Web App Window", "type": "app", "source": "WebApp"})
    live_steam = _detect_running_steam_appids()
    if live_steam and lib_items:
        by_appid = {str(it.get("_appid")): it for it in lib_items if it.get("_appid")}
        for aid in live_steam:
            it = by_appid.get(aid)
            if not it or it.get("id") in seen_item_ids:
                continue
            title_v = _friendly_app_name(it.get("title") or aid)
            tkey = _task_dedupe_key(title_v)
            if tkey and tkey in seen_titles:
                continue
            pids_for_st, _ = _find_proc_pids_for_query(item=it, tid=it.get("id") or "", t_title=it.get("title") or "")
            safe_pids = [p for p in pids_for_st if not _is_protected_system_pid(p, protected_set)]
            first_pid = safe_pids[0] if safe_pids else None
            if first_pid:
                seen_pids.add(first_pid)
            seen_item_ids.add(it.get("id"))
            if tkey:
                seen_titles.add(tkey)
            tasks.append({"id": it.get("id"), "pid": first_pid, "appid": aid, "title": title_v, "type": "game", "source": "Steam"})
    for fpid, fapp in _scan_flatpak_ps():
        if fpid in seen_pids or _is_protected_system_pid(fpid, protected_set):
            continue
        fapp_clean = str(fapp or "").strip()
        fapp_low = fapp_clean.lower()
        if not fapp_low or fapp_low.startswith(_FLATPAK_SKIP_PREFIXES):
            continue
        seen_pids.add(fpid)
        if fapp_low in seen_flatpak_ids:
            continue
        matched_it = next((it for it in (lib_items or []) if _item_matches_flatpak_id(it, fapp_low)), None)
        if matched_it and matched_it.get("id") in seen_item_ids:
            seen_flatpak_ids.add(fapp_low)
            continue
        title_v = _friendly_app_name((matched_it.get("title") if matched_it else None) or fapp_clean)
        tkey = _task_dedupe_key(title_v)
        if tkey and tkey in seen_titles:
            seen_flatpak_ids.add(fapp_low)
            continue
        seen_flatpak_ids.add(fapp_low)
        if matched_it and matched_it.get("id"):
            seen_item_ids.add(matched_it.get("id"))
        if tkey:
            seen_titles.add(tkey)
        tasks.append({
            "id": (matched_it.get("id") if matched_it else fapp_clean),
            "pid": fpid,
            "title": title_v,
            "type": (matched_it.get("type") if matched_it else "app"),
            "source": "Flatpak",
        })
    if shutil.which("wmctrl"):
        try:
            r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=2)
            for ln in (r.stdout or "").splitlines():
                parts = ln.split(None, 5)
                if len(parts) < 6:
                    continue
                wpid = int(parts[2]) if parts[2].isdigit() else 0
                wclass = parts[3].lower()
                wtitle = parts[5].strip()
                if not wtitle or wpid <= 0 or wpid in seen_pids or _is_protected_system_pid(wpid, protected_set):
                    continue
                low = wtitle.lower()
                if _is_launcher_window_meta(pid=wpid, title=low, res_class=wclass, launcher_pids=protected_set) or low in ("desktop", "plasma", "kwin", "plasmashell", "xfce4-panel", "gnome-shell") or "plasmashell" in wclass:
                    continue
                seen_pids.add(wpid)
                if any(fid in wclass or fid in low for fid in seen_flatpak_ids):
                    continue
                matched_it = next((it for it in (lib_items or []) if any(tk in low or tk in wclass for tk in _match_tokens_for_item(it))), None)
                if matched_it and matched_it.get("id") in seen_item_ids:
                    continue
                title_v = _friendly_app_name((matched_it.get("title") if matched_it else None) or wtitle[:64])
                tkey = _task_dedupe_key(title_v)
                if tkey and tkey in seen_titles:
                    continue
                if matched_it and matched_it.get("id"):
                    seen_item_ids.add(matched_it.get("id"))
                if tkey:
                    seen_titles.add(tkey)
                tasks.append({
                    "id": (matched_it.get("id") if matched_it else str(wpid)),
                    "pid": wpid,
                    "title": title_v,
                    "type": (matched_it.get("type") if matched_it else "app"),
                    "source": "Desktop",
                })
        except Exception:
            pass
    return tasks


def _has_active_exit_target(want_all):
    with _active_lock:
        for e in _ACTIVE_RUNS:
            if want_all or e.get("type") == "app":
                return True
        tracked_appids = set(_PENDING_STEAM_APPIDS.keys()) if want_all else set()
    if _webapp_pids():
        return True
    if tracked_appids and (tracked_appids & _detect_running_steam_appids()):
        return True
    return False


def _watcher_settings():
    try:
        raw = read_user_config()
        ui = raw.get("ui") if isinstance(raw.get("ui"), dict) else {}
    except Exception:
        ui = {}
    mode = "apps" if str(ui.get("selectHoldExitMode") or "all") == "apps" else "all"
    gp = ui.get("gamepad") if isinstance(ui.get("gamepad"), dict) else {}
    customized = bool(gp.get("customized", False))
    app_bridge_enabled = gp.get("appInputBridge", True) is not False
    bp_mode = str(gp.get("backPaddleMode") or "hold")
    if bp_mode not in ("hold", "toggle", "modifier"):
        bp_mode = "hold"
    try:
        cursor_speed = max(0.3, min(3.0, float(gp.get("cursorSpeed") or 1.0)))
    except (TypeError, ValueError):
        cursor_speed = 1.0
    gmap = gp.get("map") if isinstance(gp.get("map"), dict) else {}

    def _btn_int(action, default_val):
        try:
            v = gmap.get(action, default_val)
            if isinstance(v, str) and ":" in v:
                return default_val
            return int(v)
        except (TypeError, ValueError):
            return default_val

    sel_idx = _btn_int("select", 8)
    if not customized:
        sel_indices = {6, 8}
    else:
        sel_indices = {sel_idx}
        if sel_idx == 8:
            sel_indices.add(6)

    bp_left = _btn_int("backPaddleLeft", _btn_int("backPaddle", 17))
    bp_right = _btn_int("backPaddleRight", 18)
    guide_idx = _btn_int("guide", 16)
    conf_idx = _btn_int("confirm", 0)
    back_idx = _btn_int("back", 1)
    # Always accept configured guide button + standard BTN_MODE (16);
    # only include legacy DInput slot 12 when uncustomized and not claimed by a primary button (never hijack L3=10!).
    guide_indices = {guide_idx, 16}
    if not customized and 12 not in (conf_idx, back_idx, sel_idx):
        guide_indices.add(12)

    action_btns = {
        "confirm": conf_idx,
        "back": back_idx,
        "backPaddles": {bp_left, bp_right},
        "guideIndices": guide_indices,
        "lt": _btn_int("lt", 6),
        "rt": _btn_int("rt", 7),
    }
    dpad_key_map = (
        ("up", "dpadUp"),
        ("down", "dpadDown"),
        ("left", "dpadLeft"),
        ("right", "dpadRight"),
    )
    for dkey, map_key in dpad_key_map:
        v = gmap.get(map_key, gmap.get(dkey))
        if isinstance(v, int):
            action_btns[dkey] = v
        elif isinstance(v, str) and v.isdigit():
            action_btns[dkey] = int(v)

    with _active_lock:
        bridge_req = str(_BRIDGE_STATE.get("mode") or "off")
    if not app_bridge_enabled:
        bridge_req = "off"
    elif bridge_req not in ("hybrid", "keys"):
        bridge_req = "off"

    return mode, sel_indices, bridge_req, action_btns, bp_mode, cursor_speed


def _close_js_fds(fds):
    for fd in list(fds.keys()):
        try:
            os.close(fd)
        except OSError:
            pass
    fds.clear()


def _show_desktop_mouse_osd(enabled):
    """Display a brief desktop-wide OSD indicator above any fullscreen app/Chromium window when Virtual Mouse toggles."""
    if DRY_LAUNCH:
        return
    label = "Virtual Mouse: ON" if enabled else "Virtual Mouse: OFF"
    _push_osd_banner(label, duration_s=1.8)
    try:
        for qdbus in ("qdbus6", "qdbus", "qdbus-qt5"):
            if shutil.which(qdbus):
                subprocess.Popen(
                    [qdbus, "org.kde.plasmashell", "/org/kde/osdService", "showText", "input-mouse", label],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
                )
                return
        if shutil.which("notify-send"):
            subprocess.Popen(
                ["notify-send", "-t", "1600", "-i", "input-mouse", "-h", "string:x-canonical-private-synchronous:couch-mouse-osd", "BuildSlateDE", label],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
            )
    except Exception:
        pass


def _find_buildslate_input_dir():
    """Locate standalone buildslate-input project directory if installed or bundled nearby."""
    candidates = [
        os.path.join(os.path.dirname(APP_DIR), "buildslate-input"),
        os.path.join(APP_DIR, "buildslate-input"),
        "/opt/buildslate-input",
        os.path.join(HOME, ".local", "share", "buildslate-input"),
    ]
    for cand in candidates:
        if os.path.isdir(os.path.join(cand, "buildslate_input")):
            return cand
    return ""


def _import_buildslate_input_diagnostics():
    in_dir = _find_buildslate_input_dir()
    if in_dir and in_dir not in sys.path:
        sys.path.insert(0, in_dir)
    try:
        from buildslate_input import diagnostics as diag_mod  # type: ignore
        return diag_mod
    except Exception:
        return None


def _input_socket_path():
    override = os.environ.get("BUILDSLATE_INPUT_SOCKET")
    if override:
        return override
    xdg_rt = os.environ.get("XDG_RUNTIME_DIR")
    if xdg_rt and os.path.isdir(xdg_rt):
        return os.path.join(xdg_rt, "buildslate-de", "input.sock")
    state_dir = os.environ.get("XDG_STATE_HOME") or os.path.join(HOME, ".local", "state")
    return os.path.join(state_dir, "buildslate-de", "input.sock")


def _run_input_self_check():
    in_dir = _find_buildslate_input_dir()
    diag_mod = _import_buildslate_input_diagnostics()
    if diag_mod is not None:
        rep = diag_mod.run_self_check()
    else:
        uinput_ok = os.path.exists("/dev/uinput") and os.access("/dev/uinput", os.W_OK)
        rep = {
            "ok": True,
            "version": VERSION,
            "status": "error",
            "headline": "buildslate-input is not installed on this system yet.",
            "daemonRunning": False,
            "owner": "fallback",
            "grabbed": False,
            "mouseActive": False,
            "udevMode": "unavailable",
            "checks": [
                {
                    "id": "service",
                    "title": "Background Input Service",
                    "status": "error",
                    "summary": "buildslate-input package was not found. BuildSlateDE is using its built-in fallback reader.",
                    "fix": "Update or reinstall BuildSlateDE to include buildslate-input.",
                },
                {
                    "id": "uinput_permissions",
                    "title": "Virtual Mouse Permissions (/dev/uinput)",
                    "status": "ok" if uinput_ok else "error",
                    "summary": "/dev/uinput is writable." if uinput_ok else "Permission denied or missing /dev/uinput.",
                    "fix": "" if uinput_ok else "Install the BuildSlate udev rule using the graphical installer.",
                },
            ],
            "fixes": [],
        }
    rep["installerAvailable"] = bool(in_dir and os.path.isfile(os.path.join(in_dir, "install-gui.py")))
    rep["protocolDocPath"] = os.path.join(in_dir, "PROTOCOL.md") if in_dir else ""
    rep["bridgeConnected"] = bool(_INPUT_SERVICE_BRIDGE.connected)
    rep["liveState"] = _INPUT_SERVICE_BRIDGE.state_snapshot()
    return rep


def _install_or_uninstall_input_service(uninstall=False):
    in_dir = _find_buildslate_input_dir()
    gui_script = os.path.join(in_dir, "install-gui.py") if in_dir else ""
    if not gui_script or not os.path.isfile(gui_script):
        return False, {"ok": False, "error": "buildslate-input graphical installer was not found."}
    flag = "--uninstall-now" if uninstall else "--apply-now"
    try:
        proc = subprocess.run(
            [sys.executable, gui_script, flag],
            capture_output=True,
            text=True,
            timeout=150,
        )
        out = (proc.stdout or "").strip()
        err = (proc.stderr or "").strip()
        parsed = None
        for line in reversed(out.splitlines()):
            line = line.strip()
            if line.startswith("{") and line.endswith("}"):
                try:
                    parsed = json.loads(line)
                    break
                except Exception:
                    pass
        if isinstance(parsed, dict):
            parsed["selfCheck"] = _run_input_self_check()
            return bool(parsed.get("ok")), parsed
        if proc.returncode == 0:
            return True, {"ok": True, "message": out or "Completed.", "selfCheck": _run_input_self_check()}
        return False, {"ok": False, "error": err or out or f"Installer exited with code {proc.returncode}", "selfCheck": _run_input_self_check()}
    except Exception as exc:
        return False, {"ok": False, "error": str(exc), "selfCheck": _run_input_self_check()}


def _input_service_action(action):
    act = str(action or "").strip().lower()
    if act in ("start", "stop", "restart"):
        if not shutil.which("systemctl"):
            err_msg = "systemctl is not available on this system."
            log("[input-service] %s failed: %s" % (act, err_msg))
            _de_push_notification("Input Service", "Input Service %s Failed" % act.capitalize(), err_msg)
            return False, {"ok": False, "error": err_msg, "selfCheck": _run_input_self_check()}
        try:
            # NOTE: "stop" runs strictly `systemctl --user stop` (never `disable`) so autostart at login stays intact.
            proc = subprocess.run(
                ["systemctl", "--user", act, "buildslate-input.service"],
                capture_output=True,
                text=True,
                timeout=15,
            )
            if proc.returncode != 0:
                msg = (proc.stderr or proc.stdout or f"systemctl --user {act} buildslate-input.service exited with code {proc.returncode}").strip()
                log("[input-service] systemctl --user %s buildslate-input.service failed: %s" % (act, msg))
                _de_push_notification("Input Service", "Input Service %s Failed" % act.capitalize(), msg)
                return False, {"ok": False, "error": msg, "selfCheck": _run_input_self_check()}
            time.sleep(0.55 if act in ("start", "restart") else 0.35)
            if act == "stop":
                done_msg = "Stopped buildslate-input for now (autostart at login is still enabled)."
                log("[input-service] %s" % done_msg)
            elif act == "start":
                done_msg = "Started buildslate-input service."
                log("[input-service] %s" % done_msg)
            else:
                done_msg = "Restarted buildslate-input service."
                log("[input-service] %s" % done_msg)
            return True, {
                "ok": True,
                "message": done_msg,
                "selfCheck": _run_input_self_check(),
            }
        except Exception as exc:
            err_msg = str(exc) or f"systemctl {act} raised {type(exc).__name__}"
            log("[input-service] systemctl --user %s exception: %s" % (act, err_msg))
            _de_push_notification("Input Service", "Input Service %s Failed" % act.capitalize(), err_msg)
            return False, {"ok": False, "error": err_msg, "selfCheck": _run_input_self_check()}
    if act == "fix_steam_guide":
        diag_mod = _import_buildslate_input_diagnostics()
        if diag_mod is None:
            return False, {"ok": False, "error": "buildslate-input diagnostics module not found."}
        ok, msg = diag_mod.fix_steam_guide_focus()
        return ok, {"ok": ok, "message": msg if ok else "", "error": "" if ok else msg, "selfCheck": _run_input_self_check()}
    if act == "emergency_ungrab":
        sent = _INPUT_SERVICE_BRIDGE.send_command({"cmd": "emergency_ungrab"})
        return True, {
            "ok": True,
            "message": "Sent emergency ungrab to buildslate-input." if sent else "buildslate-input is not connected (no grab active).",
            "selfCheck": _run_input_self_check(),
        }
    if act == "open_installer":
        in_dir = _find_buildslate_input_dir()
        gui_script = os.path.join(in_dir, "install-gui.py") if in_dir else ""
        if not gui_script or not os.path.isfile(gui_script):
            return False, {"ok": False, "error": "Graphical installer script was not found."}
        try:
            subprocess.Popen([sys.executable, gui_script], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True, {"ok": True, "message": "Opened graphical Controller Input Service installer."}
        except Exception as exc:
            return False, {"ok": False, "error": str(exc)}
    return False, {"ok": False, "error": f"Unknown input service action '{act}'."}


def _input_mappings_dir():
    return os.path.join(CONFIG_DIR, "input-mappings")


# Standard W3C button slot -> buildslate-input semantic action name
_UI_KEY_TO_SERVICE_ACTION = {
    "confirm": "confirm",
    "back": "back",
    "dockShortcut": "west",
    "grabAction": "north",
    "prevTab": "lb",
    "nextTab": "rb",
    "lt": "lt",
    "rt": "rt",
    "select": "select",
    "settings": "start",
    "l3": "l3",
    "r3": "r3",
    "sortCards": "r3",
    "dpadUp": "up",
    "dpadDown": "down",
    "dpadLeft": "left",
    "dpadRight": "right",
    "guide": "guide",
    "backPaddleLeft": "paddle_l4",
    "backPaddleRight": "paddle_r4",
}

_SERVICE_ACTION_TO_UI_ACTION = {
    "confirm": "confirm",
    "back": "back",
    "west": "dockShortcut",
    "north": "grabAction",
    "up": "up",
    "down": "down",
    "left": "left",
    "right": "right",
    "lb": "prevTab",
    "rb": "nextTab",
    "lt": "jumpFirst",
    "rt": "jumpLast",
    "l3": "l3",
    "r3": "sortCards",
    "select": "select",
    "start": "settings",
}

_SERVICE_ACTION_TO_TESTER_BTN = {
    "confirm": 0,
    "back": 1,
    "west": 2,
    "north": 3,
    "lb": 4,
    "rb": 5,
    "lt": 6,
    "rt": 7,
    "select": 8,
    "start": 9,
    "l3": 10,
    "r3": 11,
    "up": 12,
    "down": 13,
    "left": 14,
    "right": 15,
    "guide": 16,
    "paddle_l4": 17,
    "paddle_r4": 18,
    "paddle_l5": 19,
    "paddle_r5": 20,
}

_DEFAULT_W3C_SLOT_TO_EVDEV = {
    0: 0x130, 1: 0x131, 2: 0x134, 3: 0x133,
    4: 0x136, 5: 0x137, 6: 0x138, 7: 0x139,
    8: 0x13A, 9: 0x13B, 10: 0x13D, 11: 0x13E,
    12: 0x220, 13: 0x221, 14: 0x222, 15: 0x223,
    16: 0x13C, 17: 0x2C5, 18: 0x2C4, 19: 0x2C7, 20: 0x2C6,
}

_DEFAULT_AXIS_IDX_TO_EVDEV = {
    0: 0x00, 1: 0x01, 2: 0x02, 3: 0x03, 4: 0x04, 5: 0x05, 6: 0x10, 7: 0x11,
}


def _translate_ui_map_to_service_mapping(ui_map, device_summary, source_tag="custom-user"):
    """Translate a BuildSlateDE ui.gamepad.map dictionary into buildslate-input VID:PID JSON schema."""
    vendor = str((device_summary or {}).get("vendor") or "").strip().lower().zfill(4)
    product = str((device_summary or {}).get("product") or "").strip().lower().zfill(4)
    name = str((device_summary or {}).get("name") or "Controller")
    key_codes = [int(c) for c in ((device_summary or {}).get("key_codes") or []) if isinstance(c, int)]
    abs_codes = [int(c) for c in ((device_summary or {}).get("abs_codes") or []) if isinstance(c, int)]
    sdl_btn_list = [c for c in sorted(key_codes) if c >= 0x100]
    sdl_abs_list = [c for c in sorted(abs_codes) if not (0x10 <= c <= 0x17)]

    button_codes = {}
    axis_codes = {
        "0": "lx", "1": "ly", "3": "rx", "4": "ry", "2": "lt", "5": "rt",
    }
    invert_axes = {}
    hat_bindings = {
        "0:1": "up", "0:4": "down", "0:8": "left", "0:2": "right",
    }

    if isinstance(ui_map, dict):
        for ui_key, spec in ui_map.items():
            svc_action = _UI_KEY_TO_SERVICE_ACTION.get(str(ui_key))
            if not svc_action or spec is None:
                continue
            if isinstance(spec, int) and not isinstance(spec, bool):
                if spec >= 0x100:
                    ev_code = spec
                elif 0 <= spec < len(sdl_btn_list):
                    ev_code = sdl_btn_list[spec]
                else:
                    ev_code = _DEFAULT_W3C_SLOT_TO_EVDEV.get(spec)
                if ev_code is not None:
                    button_codes[str(int(ev_code))] = svc_action
            elif isinstance(spec, str):
                m_raw = re.match(r"^evdev:(\d+|0x[0-9a-fA-F]+)$", spec.strip())
                if m_raw:
                    ev_code = int(m_raw.group(1), 0)
                    button_codes[str(ev_code)] = svc_action
                    continue
                m_ax = re.match(r"^(?:axis|trig):(\d+):(\+1|-1)$", spec.strip())
                if m_ax and svc_action in ("lt", "rt", "lx", "ly", "rx", "ry"):
                    ax_idx = int(m_ax.group(1))
                    ev_ax = sdl_abs_list[ax_idx] if 0 <= ax_idx < len(sdl_abs_list) else _DEFAULT_AXIS_IDX_TO_EVDEV.get(ax_idx)
                    if ev_ax is not None:
                        axis_codes[str(int(ev_ax))] = svc_action
                        if m_ax.group(2) == "-1":
                            invert_axes[str(int(ev_ax))] = True

    # Always keep Guide hardware keycodes intact so Guide never breaks
    for gcode in (0x13C, 0x0AC, 0x16A):
        if str(gcode) not in button_codes:
            button_codes[str(gcode)] = "guide"

    return {
        "vendor": vendor,
        "product": product,
        "name": name,
        "source": source_tag,
        "sdl_guid": "",
        "button_codes": button_codes,
        "axis_codes": axis_codes,
        "hat_bindings": hat_bindings,
        "invert_axes": invert_axes,
        "ui_map_backup": dict(ui_map) if isinstance(ui_map, dict) else {},
    }


def _save_service_mapping_file(vendor_hex, product_hex, payload):
    """Atomically write ~/.config/buildslate-de/input-mappings/<vid>_<pid>.json with 0600 permissions."""
    v = str(vendor_hex or "").strip().lower().zfill(4)
    p = str(product_hex or "").strip().lower().zfill(4)
    if not re.match(r"^[0-9a-f]{4}$", v) or not re.match(r"^[0-9a-f]{4}$", p) or (v == "0000" and p == "0000"):
        raise ValueError("Controller vendor/product ID is missing.")
    mdir = _input_mappings_dir()
    os.makedirs(mdir, exist_ok=True)
    fp = os.path.join(mdir, f"{v}_{p}.json")
    fd, tmp_path = tempfile.mkstemp(prefix=".map-", suffix=".tmp", dir=mdir)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, fp)
        os.chmod(fp, 0o600)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise
    return fp


class _InputServiceBridge:
    """Authoritative Unix-socket client & SSE fan-out hub bridging BuildSlateDE to buildslate-input."""

    HEARTBEAT_INTERVAL_S = 15.0
    TESTER_FRAME_MIN_INTERVAL_S = 1.0 / 60.0

    def __init__(self):
        self._lock = threading.Lock()
        self._send_lock = threading.Lock()
        self._sock = None
        self._connected = False
        self._started = False
        self._ever_connected = False
        self._fallback_notified = False
        self._uinput_warned = False
        self._startup_ts = time.monotonic()

        self._owner = "launcher"
        self._game_running = False
        self._guide_open = False
        self._grabbed = False
        self._mouse_active = False
        self._mouse_mode = "hold"
        self._mouse_available = True
        self._mouse_unavailable_reason = ""
        self._mappings_dir = _input_mappings_dir()
        self._dpad_enabled = True
        self._last_event = None     # {"type": str, "summary": str, "ts": float}

        self._devices = {}          # device_id -> summary dict
        self._opened_devnodes = set()  # /dev/input/eventN paths owned by buildslate-input
        self._pressed_actions = {}  # device_id -> set(action)
        self._axes_by_dev = {}      # device_id -> {axis: float}
        self._stick_dirs = {"left": False, "right": False, "up": False, "down": False}

        self._last_guide_open = False
        self._guide_open_ts = 0.0
        self._last_game_running = False
        self._last_cfg_sig = None
        self._last_renew_ts = 0.0
        self._last_prune_ts = 0.0
        self._last_tester_push_ts = 0.0
        self._last_cursor_push_ts = 0.0
        self._migrated_log = []     # [{"controllerName": ..., "path": ..., "ts": ...}]

        # SSE subscribers: id -> {"role": "launcher"|"guide", "q": queue.Queue}
        self._sse_lock = threading.Lock()
        self._sse_clients = {}
        self._next_sse_id = 1
        self._tester_clients = 0

    def _record_last_event(self, ev_type, summary):
        with self._lock:
            self._last_event = {
                "type": str(ev_type or ""),
                "summary": str(summary or ev_type or ""),
                "ts": time.time(),
            }

    def _log_owner_change(self, prev_owner, new_owner, reason, game_running=None, guide_open=None, grabbed=None):
        ts_str = time.strftime("%Y-%m-%d %H:%M:%S")
        with self._lock:
            gr = self._game_running if game_running is None else bool(game_running)
            go = self._guide_open if guide_open is None else bool(guide_open)
            gb = self._grabbed if grabbed is None else bool(grabbed)
        log(
            "[input-service] [%s] owner %s -> %s (reason=%s, game_running=%s, guide_open=%s, grabbed=%s)"
            % (ts_str, prev_owner or "none", new_owner or "none", reason or "update", gr, go, gb)
        )

    @property
    def connected(self):
        with self._lock:
            return bool(self._connected)

    def opened_devnodes(self):
        with self._lock:
            return set(self._opened_devnodes)

    def start(self):
        with self._lock:
            if self._started or not sys.platform.startswith("linux"):
                return
            self._started = True
            self._startup_ts = time.monotonic()
        threading.Thread(target=self._loop, daemon=True, name="buildslate-input-bridge").start()

    def register_sse(self, role="launcher"):
        r = "guide" if str(role or "").strip().lower() == "guide" else "launcher"
        q = queue.Queue(maxsize=128)
        superseded_queues = []
        with self._sse_lock:
            if r == "guide":
                # Only one native Quick Guide overlay exists: immediately retire stale guide SSE streams
                # so dead/reconnecting sockets never linger and intercept Guide navigation events.
                for old_id, old_entry in list(self._sse_clients.items()):
                    if old_entry.get("role") == "guide":
                        superseded_queues.append(old_entry.get("q"))
                        self._sse_clients.pop(old_id, None)
            cid = self._next_sse_id
            self._next_sse_id += 1
            self._sse_clients[cid] = {"role": r, "q": q}
            g_cnt = sum(1 for c in self._sse_clients.values() if c["role"] == "guide")
            l_cnt = sum(1 for c in self._sse_clients.values() if c["role"] == "launcher")
        for sq in superseded_queues:
            if sq is not None:
                try:
                    sq.put_nowait({"event": "__close__", "data": None})
                except queue.Full:
                    try:
                        sq.get_nowait()
                    except queue.Empty:
                        pass
                    try:
                        sq.put_nowait({"event": "__close__", "data": None})
                    except queue.Full:
                        pass
        log(f"[input-service] SSE client connected role={r} cid={cid} (guide={g_cnt}, launcher={l_cnt})")
        if r == "guide":
            # Notify launcher immediately that native guide SSE is now live
            self._emit_sse("state", self.state_snapshot(), target_roles={"launcher"})
        return cid, q

    def unregister_sse(self, cid):
        with self._sse_lock:
            removed = self._sse_clients.pop(cid, None)
            g_cnt = sum(1 for c in self._sse_clients.values() if c["role"] == "guide")
            l_cnt = sum(1 for c in self._sse_clients.values() if c["role"] == "launcher")
        if removed is not None:
            log(f"[input-service] SSE client disconnected role={removed.get('role')} cid={cid} (guide={g_cnt}, launcher={l_cnt})")
            if removed.get("role") == "guide" and g_cnt == 0:
                self._emit_sse("state", self.state_snapshot(), target_roles={"launcher"})
                with self._lock:
                    guide_still_open = bool(self._guide_open)
                if guide_still_open:
                    with _active_lock:
                        seq_now = int(_GUIDE_TOGGLE_SEQ)
                    self._emit_sse("guide_sync", {
                        "open": True,
                        "guideOpen": True,
                        "seq": seq_now,
                        "guideToggleSeq": seq_now,
                        "nativeGuideLayer": False,
                        "focusedGame": False,
                        "ts": time.time(),
                    }, target_roles={"launcher"})

    def has_guide_sse_client(self):
        with self._sse_lock:
            return any(c["role"] == "guide" for c in self._sse_clients.values())

    def sse_client_count(self):
        with self._sse_lock:
            return len(self._sse_clients)

    def set_tester_active(self, active):
        with self._lock:
            if active:
                self._tester_clients = min(16, self._tester_clients + 1)
            else:
                self._tester_clients = max(0, self._tester_clients - 1)
            cnt = self._tester_clients
        if active and self.connected:
            self._push_tester_frame(force=True)
        return cnt

    def _emit_sse(self, event_name, data, target_roles=None):
        payload = {"event": event_name, "data": data}
        with self._sse_lock:
            clients = list(self._sse_clients.values())
        for c in clients:
            if target_roles is not None and c["role"] not in target_roles:
                continue
            q = c["q"]
            try:
                q.put_nowait(payload)
            except queue.Full:
                try:
                    q.get_nowait()
                except queue.Empty:
                    pass
                try:
                    q.put_nowait(payload)
                except queue.Full:
                    pass

    def _action_target_roles(self):
        with self._lock:
            owner = str(self._owner or "launcher")
            guide_open = bool(self._guide_open)
            tester_open = self._tester_clients > 0
        if owner == "guide_bar" or guide_open:
            if _effective_native_guide_layer():
                return {"guide"}
            return {"launcher"}
        if owner == "game":
            return {"launcher"} if tester_open else set()
        return {"launcher"}

    def state_snapshot(self):
        native_layer = _effective_native_guide_layer()
        with self._lock:
            devs = list(self._devices.values())
            mode = "service" if self._connected else "fallback"
            last_ev = dict(self._last_event) if isinstance(self._last_event, dict) else None
            return {
                "ok": True,
                "mode": mode,
                "connected": bool(self._connected),
                "owner": self._owner,
                "gameRunning": bool(self._game_running),
                "guideOpen": bool(self._guide_open),
                "grabbed": bool(self._grabbed),
                "nativeGuideLayer": native_layer,
                "mouseActive": bool(self._mouse_active),
                "mouseMode": self._mouse_mode,
                "mouseAvailable": bool(self._mouse_available),
                "mouseUnavailableReason": self._mouse_unavailable_reason,
                "dpadEnabled": bool(self._dpad_enabled),
                "mappingsDir": self._mappings_dir,
                "devices": devs,
                "gamepadCount": sum(1 for d in devs if d.get("role") == "gamepad"),
                "migratedMappings": list(self._migrated_log[-5:]),
                "lastEvent": last_ev,
                "ts": time.time(),
            }

    def tester_snapshot(self):
        with self._lock:
            devs = [d for d in self._devices.values() if d.get("role") == "gamepad"]
            pads = []
            for idx, d in enumerate(devs):
                did = str(d.get("device_id") or "")
                held_set = self._pressed_actions.get(did) or set()
                axes_map = self._axes_by_dev.get(did) or {}
                btns = [0.0] * 21
                for act, slot in _SERVICE_ACTION_TO_TESTER_BTN.items():
                    if act in held_set:
                        btns[slot] = 1.0
                lt_v = max(0.0, min(1.0, float(axes_map.get("lt", 0.0))))
                rt_v = max(0.0, min(1.0, float(axes_map.get("rt", 0.0))))
                if lt_v > btns[6]:
                    btns[6] = round(lt_v, 3)
                if rt_v > btns[7]:
                    btns[7] = round(rt_v, 3)
                axes = [
                    round(float(axes_map.get("lx", 0.0)), 4),
                    round(float(axes_map.get("ly", 0.0)), 4),
                    round(float(axes_map.get("rx", 0.0)), 4),
                    round(float(axes_map.get("ry", 0.0)), 4),
                    round(lt_v, 4),
                    round(rt_v, 4),
                ]
                pads.append({
                    "index": idx,
                    "deviceId": did,
                    "id": str(d.get("name") or "Controller"),
                    "name": str(d.get("name") or "Controller"),
                    "vendor": str(d.get("vendor") or ""),
                    "product": str(d.get("product") or ""),
                    "driver": str(d.get("driver") or "evdev"),
                    "devnode": str(d.get("devnode") or ""),
                    "mapping": "standard",
                    "mappingSource": str(d.get("mapping_source") or "sdl"),
                    "grabbed": bool(d.get("grabbed")),
                    "buttons": btns,
                    "axes": axes,
                    "heldActions": sorted(held_set),
                    "keyCodes": list(d.get("key_codes") or []),
                    "absCodes": list(d.get("abs_codes") or []),
                })
            return {
                "connected": bool(self._connected),
                "mode": "service" if self._connected else "fallback",
                "owner": self._owner,
                "mouseAvailable": bool(self._mouse_available),
                "mouseUnavailableReason": self._mouse_unavailable_reason,
                "mappingsDir": self._mappings_dir,
                "pads": pads,
                "ts": time.time(),
            }

    def _push_tester_frame(self, force=False):
        now = time.monotonic()
        with self._lock:
            if self._tester_clients <= 0:
                return
            if not force and (now - self._last_tester_push_ts) < self.TESTER_FRAME_MIN_INTERVAL_S:
                return
            self._last_tester_push_ts = now
        self._emit_sse("tester_frame", self.tester_snapshot(), target_roles={"launcher"})

    def _push_fallback_cursor_axes(self, force=False):
        now = time.monotonic()
        with self._lock:
            if not (self._mouse_active and not self._mouse_available):
                return
            if not force and (now - self._last_cursor_push_ts) < self.TESTER_FRAME_MIN_INTERVAL_S:
                return
            self._last_cursor_push_ts = now
            rx = ry = lx = ly = 0.0
            for am in self._axes_by_dev.values():
                if abs(am.get("rx", 0.0)) > abs(rx):
                    rx = float(am.get("rx", 0.0))
                if abs(am.get("ry", 0.0)) > abs(ry):
                    ry = float(am.get("ry", 0.0))
                if abs(am.get("lx", 0.0)) > abs(lx):
                    lx = float(am.get("lx", 0.0))
                if abs(am.get("ly", 0.0)) > abs(ly):
                    ly = float(am.get("ly", 0.0))
        self._emit_sse("cursor_axes", {"rx": round(rx, 4), "ry": round(ry, 4), "lx": round(lx, 4), "ly": round(ly, 4)}, target_roles={"launcher"})

    def send_command(self, payload, timeout_s=0.25):
        raw = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
        with self._send_lock:
            with self._lock:
                sock = self._sock
            if sock is None:
                return False
            view = memoryview(raw)
            total = len(view)
            sent = 0
            deadline = time.monotonic() + max(0.02, float(timeout_s))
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

    def set_owner(self, owner, lease_seconds=None, reason=""):
        if owner not in ("game", "launcher", "guide_bar"):
            return False
        msg = {"cmd": "set_owner", "owner": owner}
        if lease_seconds is not None:
            msg["lease_seconds"] = float(lease_seconds)
        ok = self.send_command(msg)
        if self.connected and not ok:
            return False
        with self._lock:
            prev_owner = self._owner
            self._owner = owner
            if owner == "launcher":
                self._guide_open = False
                self._last_guide_open = False
            elif owner == "guide_bar":
                self._guide_open = True
                self._last_guide_open = True
            elif owner == "game":
                self._guide_open = False
                self._last_guide_open = False
        if owner in ("launcher", "game"):
            with _active_lock:
                _BRIDGE_STATE["guideOpen"] = False
        if prev_owner != owner or reason:
            self._log_owner_change(prev_owner, owner, reason or f"set_owner:{owner}")
        self._emit_sse("state", self.state_snapshot())
        return ok

    def reset_home_owner(self, reason="home-reset"):
        """Authoritative Home screen safety reset: prune dead runs, clear stale guide/game flags, claim launcher."""
        global _PENDING_LAUNCH_UNTIL
        try:
            self._prune_dead_active_runs()
        except Exception:
            pass
        still_running = bool(_has_active_launch_session())
        with self._lock:
            had_guide = bool(self._guide_open or self._last_guide_open)
            had_game = bool(self._game_running)
            self._guide_open = False
            self._last_guide_open = False
            if not still_running:
                self._game_running = False
                self._last_game_running = False
        with _active_lock:
            had_bridge_guide = bool(_BRIDGE_STATE.get("guideOpen"))
            _BRIDGE_STATE["guideOpen"] = False
            if not still_running:
                _PENDING_LAUNCH_UNTIL = 0.0
                _PENDING_STEAM_APPIDS.clear()
                _BRIDGE_STATE["mode"] = "off"
                _BRIDGE_STATE["item_id"] = ""
                _BRIDGE_STATE["title"] = ""
                _BRIDGE_STATE["phase"] = ""
                _BRIDGE_STATE["appid"] = ""
            seq_now = int(_GUIDE_TOGGLE_SEQ)
        if not still_running and had_game and self.connected:
            self.send_command({"cmd": "set_game_running", "running": False})
        sent = self.set_owner("launcher", reason=reason or "home-reset")
        if had_guide or had_bridge_guide:
            self._emit_sse("guide_sync", {
                "open": False,
                "guideOpen": False,
                "seq": seq_now,
                "guideToggleSeq": seq_now,
                "nativeGuideLayer": _effective_native_guide_layer(),
                "focusedGame": False,
                "ts": time.time(),
            })
        return sent

    def set_guide_open(self, is_open, resume_game=True):
        is_open = bool(is_open)
        if is_open:
            with self._lock:
                self._guide_open_ts = time.monotonic()
            return self.set_owner("guide_bar", lease_seconds=15.0, reason="guide-open")
        with self._lock:
            game_running = bool(self._game_running)
        # Never flap owner_client_id -> None via release_owner when returning to the launcher;
        # keep launcher ownership steady so EVIOCGRAB does not toggle off/on mid-button-event!
        if (not resume_game) or (not game_running):
            return self.set_owner("launcher", reason="guide-close-to-launcher")
        sent = self.send_command({"cmd": "release_owner"}) if self.connected else True
        if self.connected and not sent:
            return self.set_owner("launcher", reason="guide-close-release-fallback")
        with self._lock:
            prev_owner = self._owner
            self._last_guide_open = False
            self._guide_open = False
            self._owner = "game"
        if prev_owner != "game":
            self._log_owner_change(prev_owner, "game", "guide-close-to-game")
        self._emit_sse("state", self.state_snapshot())
        return sent

    def set_mouse_mode(self, active=None, mode=None):
        msg = {"cmd": "set_mouse_mode"}
        if mode in ("hold", "toggle", "modifier"):
            msg["mode"] = mode
        if active is not None:
            msg["active"] = bool(active)
        return self.send_command(msg)

    def sync_game_state(self, running_hint=None):
        if not self.connected:
            return
        session_active = bool(_has_active_launch_session()) if running_hint is None else bool(running_hint)
        with self._lock:
            changed = session_active != self._last_game_running
            cur_owner = str(self._owner or "launcher")
            self._last_game_running = session_active
            self._game_running = session_active
            guide_open = bool(self._last_guide_open or self._guide_open)
            stale_game_owner = (not session_active and not guide_open and cur_owner == "game")
            stale_launcher_owner = (session_active and not guide_open and cur_owner == "launcher" and not changed)
        if changed:
            self.send_command({"cmd": "set_game_running", "running": session_active})
            if not session_active:
                with _active_lock:
                    _PENDING_STEAM_APPIDS.clear()
                    _BRIDGE_STATE["mode"] = "off"
                    _BRIDGE_STATE["item_id"] = ""
                    _BRIDGE_STATE["title"] = ""
                    _BRIDGE_STATE["phase"] = ""
                    _BRIDGE_STATE["appid"] = ""
            if not guide_open:
                self.set_owner("game" if session_active else "launcher", reason="game-started" if session_active else "game-exited")
                if not session_active and not DRY_LAUNCH:
                    def _restore_launcher_focus():
                        try:
                            _focus_launcher_window()
                        except Exception:
                            pass
                    threading.Thread(target=_restore_launcher_focus, daemon=True, name="restore-launcher-focus").start()
            else:
                self._emit_sse("state", self.state_snapshot())
        elif stale_game_owner:
            self.send_command({"cmd": "set_game_running", "running": False})
            self.set_owner("launcher", reason="self-heal-stale-game-owner")
        elif stale_launcher_owner:
            self.send_command({"cmd": "set_game_running", "running": True})
            self.set_owner("game", reason="self-heal-active-game-owner")

    def sync_config_now(self, force=False):
        if not self.connected:
            return False
        try:
            ui_cfg = (load_config().get("ui") or {})
            gp = ui_cfg.get("gamepad") if isinstance(ui_cfg.get("gamepad"), dict) else {}
            bp_mode = str(gp.get("backPaddleMode") or "hold").lower()
            if bp_mode not in ("hold", "toggle", "modifier"):
                bp_mode = "hold"
            try:
                cur_spd = max(0.25, min(3.0, float(gp.get("cursorSpeed") or 1.0)))
            except (TypeError, ValueError):
                cur_spd = 1.0
            dpad_on = gp.get("dpadEnabled", True) is not False
            raw_holds = gp.get("holdTimesMs") if isinstance(gp.get("holdTimesMs"), dict) else {}
            hold_times = {
                "select": max(500, int(raw_holds.get("select", gp.get("selectHoldMs", 2500)) or 2500)),
                "guide": max(200, int(raw_holds.get("guide", 900) or 900)),
                "start": max(200, int(raw_holds.get("start", 800) or 800)),
                "default": max(150, int(raw_holds.get("default", 600) or 600)),
            }
            sig = (bp_mode, round(cur_spd, 3), dpad_on, tuple(sorted(hold_times.items())))
            with self._lock:
                self._dpad_enabled = dpad_on
                if not force and sig == self._last_cfg_sig:
                    return True
                self._last_cfg_sig = sig
            return self.send_command({
                "cmd": "set_config",
                "config": {
                    "mouse_mode": bp_mode,
                    "cursor_speed": cur_spd,
                    "dpad_enabled": dpad_on,
                    "hold_times_ms": hold_times,
                },
            })
        except Exception:
            return False

    def _maybe_migrate_ui_map_for_device(self, dev):
        """Non-destructively copy existing custom ui.gamepad.map to per-controller VID:PID file once."""
        if not isinstance(dev, dict) or dev.get("role") != "gamepad":
            return
        vendor = str(dev.get("vendor") or "").strip().lower().zfill(4)
        product = str(dev.get("product") or "").strip().lower().zfill(4)
        if not re.match(r"^[0-9a-f]{4}$", vendor) or not re.match(r"^[0-9a-f]{4}$", product) or (vendor == "0000" and product == "0000"):
            return
        cfg = load_config()
        ui_cfg = cfg.get("ui") if isinstance(cfg.get("ui"), dict) else {}
        gp = ui_cfg.get("gamepad") if isinstance(ui_cfg.get("gamepad"), dict) else {}
        ui_map = gp.get("map") if isinstance(gp.get("map"), dict) else None
        if not gp.get("customized") or not ui_map:
            return

        fp = os.path.join(_input_mappings_dir(), f"{vendor}_{product}.json")
        if os.path.isfile(fp):
            try:
                existing = json.loads(open(fp, "r", encoding="utf-8").read())
                src = str(existing.get("source") or "")
                # Never overwrite an already migrated or user-saved custom mapping!
                if src in ("custom-user", "migrated_from_config_json"):
                    return
            except Exception:
                return

        try:
            translated = _translate_ui_map_to_service_mapping(ui_map, dev, source_tag="migrated_from_config_json")
            saved_path = _save_service_mapping_file(vendor, product, translated)
            self.send_command({"cmd": "reload_mappings"})
            cname = str(dev.get("name") or f"{vendor}:{product}")
            info = {"controllerName": cname, "path": saved_path, "ts": time.time()}
            with self._lock:
                self._migrated_log.append(info)
            msg = f"Copied your custom button map for {cname} to {saved_path} (your original config.json map was kept)."
            log("[input-service] %s" % msg)
            _de_push_notification("Input Service", "Custom Controller Map Copied", msg)
            self._emit_sse("migration", {**info, "message": msg})
        except Exception as exc:
            log("[input-service] Custom map migration warning:", exc)

    def _prune_dead_active_runs(self):
        """Detect crashed or exited launched processes so game_running/owner resets cleanly."""
        dead_entries = []
        with _active_lock:
            kept = []
            for e in _ACTIVE_RUNS:
                proc = e.get("proc")
                pid = e.get("pid")
                alive = True
                if proc is not None and proc.poll() is not None:
                    alive = False
                elif pid:
                    try:
                        os.kill(int(pid), 0)
                    except OSError:
                        alive = False
                if alive:
                    kept.append(e)
                else:
                    dead_entries.append(e)
            if dead_entries:
                _ACTIVE_RUNS[:] = kept
        for e in dead_entries:
            _flush_run_playtime_entry(e)
        return bool(dead_entries)

    def _sync_runtime_state(self):
        now = time.monotonic()
        try:
            if now - self._last_prune_ts >= 0.75:
                self._last_prune_ts = now
                self._prune_dead_active_runs()

            self.sync_game_state(None)
            self.sync_config_now(force=False)

            if self._last_guide_open and _OVERLAY_GUIDE_LAYER and not DRY_LAUNCH:
                if _OVERLAY_HOST_PROC is None or _OVERLAY_HOST_PROC.poll() is not None:
                    log("[input-service] Native overlay exited while Guide was open — resetting owner to avoid stuck grab.")
                    _trigger_global_guide_toggle(force_open=False, resume_game=True, debounce_s=0.0)

            if self._last_guide_open:
                if self.sse_client_count() == 0:
                    log("[input-service] No active UI SSE clients while Guide was open — auto-closing Guide to release grab.")
                    _trigger_global_guide_toggle(force_open=False, resume_game=True, debounce_s=0.0)
                elif (now - self._last_renew_ts >= 5.0):
                    self._last_renew_ts = now
                    self.send_command({"cmd": "renew_owner", "lease_seconds": 15.0})
        except Exception:
            pass

    def _apply_state_payload(self, data):
        if not isinstance(data, dict):
            return
        uinput_ok = bool(data.get("uinput_available", True))
        uinput_err = str(data.get("uinput_error") or "")
        devs_list = data.get("devices") if isinstance(data.get("devices"), list) else []
        new_devs = {}
        new_nodes = set()
        for d in devs_list:
            if isinstance(d, dict) and d.get("device_id"):
                did = str(d["device_id"])
                new_devs[did] = d
                if d.get("devnode"):
                    dn = str(d["devnode"])
                    new_nodes.add(dn)
                    try:
                        new_nodes.add(os.path.realpath(dn))
                    except OSError:
                        pass
        warn_now = False
        with self._lock:
            prev_owner = self._owner
            self._devices = new_devs
            self._opened_devnodes = new_nodes
            self._owner = str(data.get("owner") or self._owner)
            self._game_running = bool(data.get("game_running", self._game_running))
            self._grabbed = bool(data.get("grabbed", self._grabbed))
            if self._owner != "guide_bar":
                self._guide_open = False
                self._last_guide_open = False
            self._mouse_active = bool(data.get("mouse_active", self._mouse_active))
            self._mouse_mode = str(data.get("mouse_mode") or self._mouse_mode)
            if data.get("mappings_dir"):
                self._mappings_dir = str(data["mappings_dir"])
            prev_avail = self._mouse_available
            self._mouse_available = uinput_ok
            self._mouse_unavailable_reason = uinput_err
            if not uinput_ok and (prev_avail or not self._uinput_warned):
                self._uinput_warned = True
                warn_now = True
            elif uinput_ok:
                self._uinput_warned = False
            cur_owner = self._owner

        if prev_owner != cur_owner:
            self._log_owner_change(prev_owner, cur_owner, "daemon-state-sync")

        if warn_now:
            wmsg = f"System mouse unavailable ({uinput_err or 'no /dev/uinput permission'}) — using in-launcher fallback cursor. Open Self-Check to fix."
            log("[input-service] %s" % wmsg)
            _de_push_notification("Input Service", "System Mouse Unavailable (Using In-Launcher Cursor)", wmsg)
            self._emit_sse("uinput_warning", {"available": False, "reason": uinput_err, "message": wmsg})

        for d in devs_list:
            self._maybe_migrate_ui_map_for_device(d)

        self._emit_sse("state", self.state_snapshot())
        self._push_tester_frame(force=True)

    def _update_stick_nav_edges(self):
        with self._lock:
            lx = ly = 0.0
            for am in self._axes_by_dev.values():
                if abs(am.get("lx", 0.0)) > abs(lx):
                    lx = float(am.get("lx", 0.0))
                if abs(am.get("ly", 0.0)) > abs(ly):
                    ly = float(am.get("ly", 0.0))
            press_t = 0.46
            rel_t = 0.22
            nxt = {
                "left": (lx < -rel_t) if self._stick_dirs["left"] else (lx < -press_t),
                "right": (lx > rel_t) if self._stick_dirs["right"] else (lx > press_t),
                "up": (ly < -rel_t) if self._stick_dirs["up"] else (ly < -press_t),
                "down": (ly > rel_t) if self._stick_dirs["down"] else (ly > press_t),
            }
            changes = []
            for dname, val in nxt.items():
                if val != self._stick_dirs[dname]:
                    self._stick_dirs[dname] = val
                    changes.append((dname, val))
        if changes:
            for dname, pressed in changes:
                if pressed:
                    self._record_last_event("stick", f"stick:{dname}")
            roles = self._action_target_roles()
            if roles:
                for dname, pressed in changes:
                    self._emit_sse("action", {
                        "action": dname,
                        "pressed": pressed,
                        "source": "stick",
                        "ts": time.time(),
                    }, target_roles=roles)

    def _handle_event(self, ev):
        global _MOUSE_MODE_ACTIVE, _MOUSE_MODE_SEQ
        etype = str(ev.get("type") or "")

        if etype == "hello":
            self._apply_state_payload(ev)
            return
        if etype == "reply":
            rdata = ev.get("data")
            if ev.get("ok") and isinstance(rdata, dict):
                if "devices" in rdata and "owner" in rdata:
                    self._apply_state_payload(rdata)
                elif "owner" in rdata:
                    with self._lock:
                        prev_owner = self._owner
                        self._owner = str(rdata.get("owner") or self._owner)
                        if "game_running" in rdata:
                            self._game_running = bool(rdata["game_running"])
                        if "grabbed" in rdata:
                            self._grabbed = bool(rdata["grabbed"])
                        new_owner = self._owner
                        if new_owner != "guide_bar":
                            self._guide_open = False
                            self._last_guide_open = False
                    if prev_owner != new_owner:
                        self._log_owner_change(prev_owner, new_owner, "reply-owner-reconcile")
                        self._emit_sse("state", self.state_snapshot())
            return

        if etype == "device_added":
            dev = ev.get("device") if isinstance(ev.get("device"), dict) else None
            if dev and dev.get("device_id"):
                did = str(dev["device_id"])
                with self._lock:
                    self._devices[did] = dev
                    if dev.get("devnode"):
                        self._opened_devnodes.add(str(dev["devnode"]))
                        try:
                            self._opened_devnodes.add(os.path.realpath(str(dev["devnode"])))
                        except OSError:
                            pass
                self._maybe_migrate_ui_map_for_device(dev)
                self._emit_sse("devices", self.state_snapshot())
                self._push_tester_frame(force=True)
            return

        if etype == "device_removed":
            dev = ev.get("device") if isinstance(ev.get("device"), dict) else {}
            did = str(dev.get("device_id") or "")
            dn = str(dev.get("devnode") or "")
            with self._lock:
                self._devices.pop(did, None)
                self._pressed_actions.pop(did, None)
                self._axes_by_dev.pop(did, None)
                if dn:
                    self._opened_devnodes.discard(dn)
                    try:
                        self._opened_devnodes.discard(os.path.realpath(dn))
                    except OSError:
                        pass
            self._emit_sse("devices", self.state_snapshot())
            self._push_tester_frame(force=True)
            return

        if etype == "owner_changed":
            reason = str(ev.get("reason") or "daemon")
            close_stale_guide = False
            with self._lock:
                prev_owner = self._owner
                ev_owner = str(ev.get("owner") or "")
                in_guide_grace = (
                    bool(self._guide_open)
                    and ev_owner
                    and ev_owner != "guide_bar"
                    and (time.monotonic() - self._guide_open_ts) < 1.8
                    and reason not in ("lease_expired", "emergency_ungrab")
                )
                if ev_owner and not in_guide_grace:
                    self._owner = ev_owner
                if "game_running" in ev:
                    self._game_running = bool(ev["game_running"])
                if "grabbed" in ev:
                    self._grabbed = bool(ev["grabbed"])
                new_owner = self._owner
                if not in_guide_grace and new_owner != "guide_bar" and self._guide_open:
                    self._guide_open = False
                    self._last_guide_open = False
                    close_stale_guide = True
            self._record_last_event("owner_changed", f"owner:{new_owner} ({reason})")
            if prev_owner != new_owner or reason in ("lease_expired", "client_disconnected", "emergency_ungrab"):
                self._log_owner_change(prev_owner, new_owner, f"daemon:{reason}")
            if close_stale_guide:
                with _active_lock:
                    _BRIDGE_STATE["guideOpen"] = False
                    seq_now = int(_GUIDE_TOGGLE_SEQ)
                self._emit_sse("guide_sync", {
                    "open": False,
                    "guideOpen": False,
                    "seq": seq_now,
                    "guideToggleSeq": seq_now,
                    "nativeGuideLayer": _effective_native_guide_layer(),
                    "focusedGame": False,
                    "ts": time.time(),
                })
            self._emit_sse("state", self.state_snapshot())
            return

        if etype == "emergency_ungrab":
            reason = str(ev.get("reason") or "chord")
            with self._lock:
                prev_owner = self._owner
                had_guide = bool(self._guide_open)
                self._owner = str(ev.get("owner") or "launcher")
                self._grabbed = False
                self._mouse_active = False
                self._guide_open = False
                self._last_guide_open = False
                new_owner = self._owner
            with _active_lock:
                _BRIDGE_STATE["guideOpen"] = False
                seq_now = int(_GUIDE_TOGGLE_SEQ)
            self._record_last_event("emergency_ungrab", f"emergency_ungrab ({reason})")
            self._log_owner_change(prev_owner, new_owner, f"emergency_ungrab:{reason}", guide_open=False, grabbed=False)
            if had_guide:
                self._emit_sse("guide_sync", {
                    "open": False,
                    "guideOpen": False,
                    "seq": seq_now,
                    "guideToggleSeq": seq_now,
                    "nativeGuideLayer": _effective_native_guide_layer(),
                    "focusedGame": False,
                    "ts": time.time(),
                })
            self._emit_sse("state", self.state_snapshot())
            return

        if etype in ("tap", "long_press") and ev.get("action") == "guide":
            self._record_last_event(etype, f"{etype}:guide")
            # Authoritative backend Guide handling with 450ms debounce so consumer-control/virtual-pad/focus
            # glitches can never immediately close Quick Guide right after it opens, and slightly longer
            # presses (>=900ms) still toggle Guide cleanly instead of being silently dropped.
            _trigger_global_guide_toggle(force_open=None, resume_game=True, debounce_s=0.45)
            return

        if etype == "long_press" and ev.get("action") == "select":
            self._record_last_event("long_press", "long_press:select")
            ui_cfg = (load_config().get("ui") or {})
            mode = str(ui_cfg.get("selectHoldExitMode") or "apps")
            if mode not in ("apps", "all"):
                mode = "apps"
            if _has_active_launch_session():
                stopped = exit_focused_launched_target(mode)
                if stopped > 0:
                    log("buildslate-input Select long-press [mode=%s]: stopped %d" % (mode, stopped))
                    _set_launcher_layer(keep_above=False, focus=True, minimize=False)
                    _focus_launcher_window()
                    self.sync_game_state(False)
            self._emit_sse("select_long_press", {"mode": mode, "ts": time.time()})
            return

        if etype == "mouse_mode":
            active = bool(ev.get("active"))
            self._record_last_event("mouse_mode", f"mouse_mode:{'on' if active else 'off'}")
            uinput_ok = bool(ev.get("uinput_available", self._mouse_available))
            uinput_err = str(ev.get("uinput_error") or self._mouse_unavailable_reason or "")
            warn_now = False
            with self._lock:
                self._mouse_active = active
                if ev.get("mode"):
                    self._mouse_mode = str(ev["mode"])
                self._mouse_available = uinput_ok
                self._mouse_unavailable_reason = uinput_err
                if active and not uinput_ok and not self._uinput_warned:
                    self._uinput_warned = True
                    warn_now = True
            with _active_lock:
                _MOUSE_MODE_ACTIVE = active
                _MOUSE_MODE_SEQ += 1
            if uinput_ok:
                _show_desktop_mouse_osd(active)
            elif warn_now:
                wmsg = f"System mouse unavailable ({uinput_err or 'no /dev/uinput permission'}) — using in-launcher fallback cursor. Open Self-Check to fix."
                log("[input-service] %s" % wmsg)
                _de_push_notification("Input Service", "System Mouse Unavailable (Using In-Launcher Cursor)", wmsg)
                self._emit_sse("uinput_warning", {"available": False, "reason": uinput_err, "message": wmsg})
            self._emit_sse("mouse_mode", {
                "active": active,
                "mode": self._mouse_mode,
                "mouseAvailable": uinput_ok,
                "mouseUnavailableReason": uinput_err,
                "seq": _MOUSE_MODE_SEQ,
                "ts": time.time(),
            })
            return

        if etype == "button":
            did = str(ev.get("device_id") or "")
            svc_act = str(ev.get("action") or "")
            pressed = bool(ev.get("pressed"))
            src = str(ev.get("source") or "evdev")
            raw_code = ev.get("raw_code")
            if svc_act:
                self._record_last_event("button", f"button:{svc_act} ({'down' if pressed else 'up'})")
            with self._lock:
                hset = self._pressed_actions.setdefault(did, set())
                if pressed:
                    hset.add(svc_act)
                else:
                    hset.discard(svc_act)
                dpad_ok = bool(self._dpad_enabled)
                mouse_on = bool(self._mouse_active)
                mouse_avail = bool(self._mouse_available)

            self._push_tester_frame(force=False)

            if svc_act == "guide":
                return
            # Suppress D-Pad navigation when user disabled D-Pad in Settings (Tester still receives it above)
            if not dpad_ok and src in ("hat", "dpad") and svc_act in ("up", "down", "left", "right"):
                return
            # When system /dev/uinput mouse mode is active & available, don't forward click/nav buttons into menus
            if mouse_on and mouse_avail and svc_act not in ("back", "select"):
                return

            ui_act = _SERVICE_ACTION_TO_UI_ACTION.get(svc_act)
            if ui_act:
                roles = self._action_target_roles()
                if roles:
                    self._emit_sse("action", {
                        "action": ui_act,
                        "serviceAction": svc_act,
                        "pressed": pressed,
                        "source": src,
                        "rawCode": raw_code,
                        "deviceId": did,
                        "ts": time.time(),
                    }, target_roles=roles)
            return

        if etype == "axis":
            did = str(ev.get("device_id") or "")
            axis = str(ev.get("axis") or "")
            try:
                val = float(ev.get("value", 0.0))
            except (TypeError, ValueError):
                val = 0.0
            with self._lock:
                self._axes_by_dev.setdefault(did, {})[axis] = val
                mouse_on = bool(self._mouse_active)
                mouse_avail = bool(self._mouse_available)
            if axis in ("lx", "ly") and not (mouse_on and mouse_avail):
                self._update_stick_nav_edges()
            self._push_tester_frame(force=False)
            if mouse_on and not mouse_avail:
                self._push_fallback_cursor_axes(force=False)
            return

    def _mark_fallback_active(self, reason):
        with self._lock:
            was_connected = self._connected
            self._connected = False
            self._sock = None
            self._opened_devnodes.clear()
            self._pressed_actions.clear()
            self._axes_by_dev.clear()
            self._stick_dirs = {"left": False, "right": False, "up": False, "down": False}
            should_notify = (was_connected or not self._fallback_notified)
            self._fallback_notified = True
        if should_notify:
            msg = f"Input service: Not running (using fallback). {reason} Open Settings -> Controls -> Self-Check to fix."
            log("[input-service] %s" % msg)
            _de_push_notification("Input Service", "Input Service Not Running (Using Fallback)", msg)
            self._emit_sse("state", self.state_snapshot())

    def _loop(self):
        while True:
            sp = _input_socket_path()
            if not os.path.exists(sp):
                if (time.monotonic() - self._startup_ts) >= 2.0:
                    self._mark_fallback_active("buildslate-input socket not found.")
                time.sleep(1.0)
                continue
            sock = None
            try:
                sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                sock.settimeout(1.0)
                sock.connect(sp)
                sock.setblocking(False)
                was_fallback = self._fallback_notified
                with self._lock:
                    self._sock = sock
                    self._connected = True
                    self._ever_connected = True
                    self._fallback_notified = False
                    self._guide_open = False
                    self._last_guide_open = False
                    session_now = bool(_has_active_launch_session())
                    self._owner = "game" if session_now else "launcher"
                with _active_lock:
                    _BRIDGE_STATE["guideOpen"] = False
                self._last_cfg_sig = None
                self._last_game_running = not session_now
                self.send_command({
                    "cmd": "hello",
                    "client": "buildslate-de-launcher",
                    "subscribe": [
                        "button",
                        "tap",
                        "long_press",
                        "chord",
                        "axis",
                        "mouse_mode",
                        "owner_changed",
                        "device_added",
                        "device_removed",
                        "emergency_ungrab",
                    ],
                })
                self.sync_config_now(force=True)
                self.sync_game_state(None)
                log("[input-service] Connected to standalone buildslate-input service at %s" % sp)
                if was_fallback:
                    _de_push_notification("Input Service", "Input Service Running", "Reconnected to buildslate-input. Legacy fallback reader paused.")
                self._emit_sse("state", self.state_snapshot())
                buf = bytearray()
                while True:
                    self._sync_runtime_state()
                    rlist, _, _ = select.select([sock], [], [], 0.25)
                    if not rlist:
                        continue
                    try:
                        chunk = sock.recv(8192)
                    except BlockingIOError:
                        continue
                    if not chunk:
                        break
                    buf.extend(chunk)
                    while b"\n" in buf:
                        idx = buf.index(b"\n")
                        raw = bytes(buf[:idx]).strip()
                        del buf[: idx + 1]
                        if not raw:
                            continue
                        try:
                            msg = json.loads(raw.decode("utf-8", "replace"))
                            if isinstance(msg, dict):
                                self._handle_event(msg)
                        except Exception:
                            pass
            except Exception as exc:
                self._mark_fallback_active(f"Disconnected from buildslate-input ({exc}).")
            else:
                self._mark_fallback_active("buildslate-input connection closed.")
            finally:
                if sock is not None:
                    try:
                        sock.close()
                    except OSError:
                        pass
            time.sleep(1.0)


_INPUT_SERVICE_BRIDGE = _InputServiceBridge()


def _use_native_guide_layer():
    return bool(
        _OVERLAY_GUIDE_LAYER
        and _OVERLAY_HOST_PROC is not None
        and _OVERLAY_HOST_PROC.poll() is None
    )


def _effective_native_guide_layer():
    """Only route Quick Guide to the GTK/WebKit layer-shell WebView when legacy web mode is active and its SSE stream is connected."""
    if _NATIVE_SHELL_ACTIVE:
        return False
    return bool(_use_native_guide_layer() and _INPUT_SERVICE_BRIDGE.has_guide_sse_client())


def _plan_guide_wm_transition(next_open, native_layer, resume_game, has_active_session, has_last_fg):
    """Pure window-manager plan for Quick Guide transitions — prevents redundant layer/fullscreen flashes on Wayland."""
    has_fg = bool(has_active_session or has_last_fg)
    if next_open:
        if native_layer:
            return {
                "capture_fg": True,
                "minimize_steam": False,
                "set_layer": None,
                "sync_overlay": True,
                "signal_overlay_hide": False,
                "close_bp": False,
                "focus_game": False,
                "minimize_launcher": False,
                "focus_launcher": False,
                "clear_last_fg": False,
            }
        return {
            "capture_fg": True,
            "minimize_steam": True,
            "set_layer": (True, True),
            "sync_overlay": False,
            "signal_overlay_hide": False,
            "close_bp": False,
            "focus_game": False,
            "minimize_launcher": False,
            "focus_launcher": False,
            "clear_last_fg": False,
        }
    if native_layer:
        if resume_game and has_fg:
            return {
                "capture_fg": False,
                "minimize_steam": False,
                "set_layer": None,
                "sync_overlay": False,
                "signal_overlay_hide": True,
                "close_bp": True,
                "focus_game": True,
                "minimize_launcher": False,
                "focus_launcher": False,
                "clear_last_fg": True,
            }
        if not resume_game:
            return {
                "capture_fg": False,
                "minimize_steam": False,
                "set_layer": None,
                "sync_overlay": False,
                "signal_overlay_hide": True,
                "close_bp": False,
                "focus_game": False,
                "minimize_launcher": False,
                "focus_launcher": True,
                "clear_last_fg": True,
            }
        return {
            "capture_fg": False,
            "minimize_steam": False,
            "set_layer": None,
            "sync_overlay": False,
            "signal_overlay_hide": True,
            "close_bp": False,
            "focus_game": False,
            "minimize_launcher": False,
            "focus_launcher": False,
            "clear_last_fg": True,
        }
    if resume_game and has_fg:
        return {
            "capture_fg": False,
            "minimize_steam": True,
            "set_layer": (False, False),
            "sync_overlay": False,
            "signal_overlay_hide": False,
            "close_bp": False,
            "focus_game": True,
            "minimize_launcher": True,
            "focus_launcher": False,
            "clear_last_fg": True,
        }
    return {
        "capture_fg": False,
        "minimize_steam": False,
        "set_layer": None,
        "sync_overlay": False,
        "signal_overlay_hide": False,
        "close_bp": False,
        "focus_game": False,
        "minimize_launcher": False,
        "focus_launcher": True,
        "clear_last_fg": True,
    }


def _trigger_global_guide_toggle(force_open=None, resume_game=True, debounce_s=0.55, open_settings=False, block_wm=False, source="generic"):
    """Toggle or set Quick Guide overlay state without blocking the input-service socket loop.

    Deduplicates secondary triggers (e.g. a slow labwc rc.xml python3 subprocess or Qt QML
    Keys.onReleased arriving 0.5-1.4s after kernel evdev already handled the same Super tap)
    so pressing Windows/Super never flashes Home/Guide for 1 second and immediately closes it.
    """
    global _GUIDE_TOGGLE_SEQ, _GUIDE_LAST_TOGGLE_TS, _GUIDE_WM_GEN, _LAST_FOREGROUND_WIN
    now = time.monotonic()
    src = str(source or "generic").strip().lower()
    eff_debounce = float(debounce_s or 0.0)
    if force_open is None and src in ("compositor", "qml"):
        eff_debounce = max(eff_debounce, 1.50)
    with _active_lock:
        if force_open is None and eff_debounce > 0 and (now - _GUIDE_LAST_TOGGLE_TS < eff_debounce):
            return bool(_BRIDGE_STATE.get("guideOpen")), False
        _GUIDE_LAST_TOGGLE_TS = now
        if force_open is None:
            next_open = not bool(_BRIDGE_STATE.get("guideOpen"))
        else:
            next_open = bool(force_open)
        _GUIDE_TOGGLE_SEQ += 1
        _GUIDE_WM_GEN += 1
        seq_now = _GUIDE_TOGGLE_SEQ
        wm_gen = _GUIDE_WM_GEN
        _BRIDGE_STATE["guideOpen"] = next_open

    use_native_layer = _effective_native_guide_layer()
    _INPUT_SERVICE_BRIDGE.set_guide_open(next_open, resume_game=resume_game)

    # Immediately notify connected UI & wake native overlay process so there is zero KWin/D-Bus lag.
    if not DRY_LAUNCH and use_native_layer and _OVERLAY_HOST_PROC is not None:
        try:
            sig_wake = getattr(signal, "SIGUSR1", None) if next_open else getattr(signal, "SIGUSR2", None)
            if sig_wake:
                os.kill(_OVERLAY_HOST_PROC.pid, sig_wake)
        except OSError:
            pass

    _INPUT_SERVICE_BRIDGE._emit_sse("guide_sync", {
        "open": next_open,
        "guideOpen": next_open,
        "seq": seq_now,
        "guideToggleSeq": seq_now,
        "nativeGuideLayer": use_native_layer,
        "focusedGame": False,
        "openSettings": bool(open_settings and not next_open),
        "ts": time.time(),
    })

    if DRY_LAUNCH:
        return next_open, False

    def _apply_wm_changes():
        global _LAST_FOREGROUND_WIN
        with _GUIDE_WM_LOCK:
            with _active_lock:
                if _GUIDE_WM_GEN != wm_gen:
                    return False
            if _OVERLAY_GUIDE_LAYER and (_OVERLAY_HOST_PROC is None or _OVERLAY_HOST_PROC.poll() is not None):
                _sync_native_overlay_host(force_wake=True)
            native_now = _effective_native_guide_layer()
            focused_game = False
            if steam_running():
                _suppress_steam_bigpicture_burst()
            with _active_lock:
                if _GUIDE_WM_GEN != wm_gen:
                    return False
            plan = _plan_guide_wm_transition(
                next_open=next_open,
                native_layer=native_now,
                resume_game=resume_game,
                has_active_session=_has_active_launch_session(),
                has_last_fg=bool(_LAST_FOREGROUND_WIN),
            )
            if plan["capture_fg"]:
                _capture_foreground_before_guide()
            if plan["signal_overlay_hide"]:
                try:
                    if hasattr(signal, "SIGUSR2") and _OVERLAY_HOST_PROC is not None:
                        os.kill(_OVERLAY_HOST_PROC.pid, signal.SIGUSR2)
                except OSError:
                    pass
            if plan["minimize_steam"]:
                _minimize_steam_windows()
            if plan["set_layer"] is not None:
                ka, foc = plan["set_layer"]
                _set_launcher_layer(keep_above=ka, focus=foc)
            if plan["sync_overlay"]:
                _sync_native_overlay_host(force_wake=True)
            if plan["close_bp"]:
                _close_steam_bigpicture_only()
            if plan["minimize_launcher"]:
                _minimize_launcher_window()
            if plan["focus_game"]:
                focused_game = _focus_active_run_target()
            if plan["focus_launcher"]:
                _focus_launcher_window()
            if plan["clear_last_fg"]:
                _LAST_FOREGROUND_WIN = None
            return focused_game

    if block_wm:
        focused_res = bool(_apply_wm_changes())
        return next_open, focused_res
    threading.Thread(target=_apply_wm_changes, daemon=True, name="guide-wm-sync").start()
    return next_open, False


_KEY_LEFTMETA = 125
_KEY_RIGHTMETA = 126
_SUPER_KEY_CODES = frozenset({_KEY_LEFTMETA, _KEY_RIGHTMETA})
_ALT_KEY_CODES = frozenset({56, 100})
_KEY_G = 34
_KEY_HOME = 102
_KEY_MUTE = 113
_KEY_VOLUMEDOWN = 114
_KEY_VOLUMEUP = 115
_MEDIA_VOLUME_KEY_CODES = frozenset({_KEY_MUTE, _KEY_VOLUMEDOWN, _KEY_VOLUMEUP})
_HW_VOLUME_LOCK = threading.Lock()
_LAST_HW_VOL_TS = 0.0
_LAST_HW_MUTE_TS = 0.0


def _dispatch_hw_volume_key(ev_code, ev_val):
    global _LAST_HW_VOL_TS, _LAST_HW_MUTE_TS
    if ev_code not in _MEDIA_VOLUME_KEY_CODES:
        return False
    now = time.monotonic()
    if ev_code == _KEY_MUTE:
        if ev_val != 1:
            return False
        with _HW_VOLUME_LOCK:
            if (now - _LAST_HW_MUTE_TS) < 0.25:
                return False
            _LAST_HW_MUTE_TS = now
        threading.Thread(target=lambda: set_system_mute(None), daemon=True, name="hw-mute-key").start()
        return True
    if ev_val not in (1, 2):
        return False
    with _HW_VOLUME_LOCK:
        if (now - _LAST_HW_VOL_TS) < 0.04:
            return False
        _LAST_HW_VOL_TS = now
    delta = 0.05 if ev_code == _KEY_VOLUMEUP else -0.05
    threading.Thread(target=lambda: step_system_volume(delta, unmute_on_raise=True), daemon=True, name="hw-vol-key").start()
    return True


class _KeyboardShortcutTracker:
    """Tracks physical keyboard shortcuts (bare Windows/Super tap, Super+G, Alt+Home).

    Bare Windows/Super triggers ONLY on key release when no other key was pressed while
    Super was held (so Super+G, Super+Tab, Super+Left/Right/Up, etc. never misfire).
    Stale keys (e.g. after a missed key-up or SYN_DROPPED) auto-expire so bare Super
    can never get permanently wedged.
    """

    def __init__(self, super_max_tap_s: float = 1.25, stale_key_s: float = 4.0):
        self.held = set()
        self._held_ts = {}
        self.super_solo_pending = False
        self.super_pressed_at = 0.0
        self.super_max_tap_s = float(super_max_tap_s)
        self.stale_key_s = float(stale_key_s)

    def reset(self):
        self.held.clear()
        self._held_ts.clear()
        self.super_solo_pending = False
        self.super_pressed_at = 0.0

    def _prune_stale(self, now: float):
        if not self._held_ts:
            return
        t_now = float(now)
        stale = [c for c, ts in self._held_ts.items() if (t_now - ts) > self.stale_key_s]
        for c in stale:
            self._held_ts.pop(c, None)
            self.held.discard(c)
        if not (self.held & _SUPER_KEY_CODES):
            self.super_solo_pending = False

    def process_key(self, code: int, value: int, now: float):
        t_now = float(now)
        self._prune_stale(t_now)
        if value == 2:
            # Kernel key auto-repeat: refresh timestamp without re-firing shortcuts
            self.held.add(code)
            self._held_ts[code] = t_now
            return None

        if value == 1:
            if code in _SUPER_KEY_CODES:
                already_super = bool(self.held & _SUPER_KEY_CODES)
                other_held = bool(self.held - _SUPER_KEY_CODES)
                if other_held:
                    self.super_solo_pending = False
                elif not already_super:
                    self.super_solo_pending = True
                    self.super_pressed_at = t_now
                self.held.add(code)
                self._held_ts[code] = t_now
                return None

            # Any other key pressed while Super is held cancels bare-Super tap
            self.super_solo_pending = False
            self.held.add(code)
            self._held_ts[code] = t_now
            has_super = bool(self.held & _SUPER_KEY_CODES)
            has_alt = bool(self.held & _ALT_KEY_CODES)
            if (code == _KEY_G and has_super) or (code == _KEY_HOME and has_alt):
                return "guide_toggle"
            return None

        if value == 0:
            was_super = code in _SUPER_KEY_CODES
            self.held.discard(code)
            self._held_ts.pop(code, None)
            if was_super and self.super_solo_pending and not (self.held & _SUPER_KEY_CODES):
                self.super_solo_pending = False
                elapsed = t_now - self.super_pressed_at
                if 0.0 <= elapsed <= self.super_max_tap_s:
                    return "guide_toggle"
            return None

        return None


def _js_select_exit_watcher():
    global _MOUSE_MODE_ACTIVE, _MOUSE_MODE_SEQ, _MOUSE_MODE_FORCE_SEQ, _GUIDE_TOGGLE_SEQ, _GUIDE_LAST_TOGGLE_TS, _LAST_FOREGROUND_WIN
    HOLD_SECONDS = 2.5
    STICK_DEAD = 14000
    CURSOR_DEAD = 6000
    REPEAT_INITIAL_S = 0.21
    REPEAT_RATE_S = 0.09
    CURSOR_TICK_S = 0.016

    fds = {}       # js_fd -> path
    ev_fds = {}    # ev_fd -> path (gamepads / controller consumer nodes)
    kbd_fds = {}   # kbd_fd -> path (physical keyboards for global Super tap / Super+G / Alt+Home)
    media_fds = {} # media_fd -> path (read-only HID Consumer Control / remote volume & mute keys)
    kbd_trackers = {}  # kbd_fd -> _KeyboardShortcutTracker (per-device so multi-HID receivers never interfere)
    ev_meta = {}   # ev_fd -> metadata from _read_evdev_gamepad_meta
    ev_btns = {}   # ev_fd -> {slot: float}
    ev_axes = {}   # ev_fd -> {role: raw_int}
    dev_meta = {}  # js_fd -> {"name": str, "bmap": dict, "phantom": bool}
    ax_maps = {}   # js_fd -> {axis_idx: role}
    ax_vals = {}   # js_fd -> {role: raw_int}
    btn_vals = {}  # js_fd -> {w3c_idx: float}
    held = {}      # (fd, btn) -> press_start_monotonic
    bp_btns_down = set()
    bp_mouse_active = False
    prev_mouse_active = False
    prev_session_active = False
    last_force_seq = 0
    triggered = False
    last_scan = 0.0
    last_focus_chk = 0.0
    last_pad_event_ms = 0
    launcher_focused = True

    bridge = _VirtualInputBridge()
    nav_dir = None
    nav_deadline = 0.0
    lt_down = False
    rt_down = False
    last_cursor_tick = 0.0
    last_scroll_tick = 0.0

    def _sync_live_pad_state(mouse_active_now):
        non_phantom = [f for f, m in dev_meta.items() if not m.get("phantom")]
        ev_list = list(ev_meta.keys())
        if not non_phantom and not ev_list:
            with _active_lock:
                _LIVE_PAD_STATE["connected"] = False
                _LIVE_PAD_STATE["hasSeparatePaddles"] = False
                _LIVE_PAD_STATE["paddleSource"] = "none"
                _LIVE_PAD_STATE["suppressed"] = bool(mouse_active_now)
            return
        # Aggregate physical js* + evdev state in 32-button + 4-axis format so back paddles B17..B31 are preserved
        out_btns = [0.0] * 32
        out_axes = [0.0, 0.0, 0.0, 0.0]
        primary_name = (
            (dev_meta[non_phantom[0]].get("name") if non_phantom else "")
            or (ev_meta[ev_list[0]].get("name") if ev_list else "")
            or "Xbox 360 Controller (BuildSlateDE Bridge)"
        )
        primary_driver = ""
        primary_vendor = ""
        primary_product = ""
        all_codes = []
        for ef in ev_list:
            em = ev_meta.get(ef, {})
            if not primary_driver and em.get("driver"):
                primary_driver = em.get("driver") or ""
                primary_vendor = em.get("vendor") or ""
                primary_product = em.get("product") or ""
            for c in (em.get("codes") or []):
                if c not in all_codes:
                    all_codes.append(c)
            ebv = ev_btns.get(ef, {})
            for bi in range(32):
                val = float(ebv.get(bi, 0.0))
                if val > out_btns[bi]:
                    out_btns[bi] = val
            # Only fill axes from evdev if no js* device is providing them
            if not non_phantom:
                eav = ev_axes.get(ef, {})
                for ai, role in enumerate(("lx", "ly", "rx", "ry")):
                    norm = max(-1.0, min(1.0, float(eav.get(role, 0)) / 32767.0))
                    if abs(norm) < 0.05:
                        norm = 0.0
                    if abs(norm) > abs(out_axes[ai]):
                        out_axes[ai] = norm
                lt_n = max(0.0, min(1.0, (float(eav.get("lt", -32767)) + 32767.0) / 65534.0))
                rt_n = max(0.0, min(1.0, (float(eav.get("rt", -32767)) + 32767.0) / 65534.0))
                if lt_n > out_btns[6]:
                    out_btns[6] = lt_n if lt_n > 0.03 else 0.0
                if rt_n > out_btns[7]:
                    out_btns[7] = rt_n if rt_n > 0.03 else 0.0
                hx = eav.get("hatx", 0)
                hy = eav.get("haty", 0)
                if hy < -16000:
                    out_btns[12] = 1.0
                elif hy > 16000:
                    out_btns[13] = 1.0
                if hx < -16000:
                    out_btns[14] = 1.0
                elif hx > 16000:
                    out_btns[15] = 1.0
        for f in non_phantom:
            bv = btn_vals.get(f, {})
            for bi in range(32):
                val = float(bv.get(bi, 0.0))
                if val > out_btns[bi]:
                    out_btns[bi] = val
            av = ax_vals.get(f, {})
            for ai, role in enumerate(("lx", "ly", "rx", "ry")):
                raw = av.get(role, 0)
                norm = max(-1.0, min(1.0, float(raw) / 32767.0))
                if abs(norm) < 0.04:
                    norm = 0.0
                if abs(norm) > abs(out_axes[ai]):
                    out_axes[ai] = norm
            lt_norm = max(0.0, min(1.0, (float(av.get("lt", -32767)) + 32767.0) / 65534.0))
            rt_norm = max(0.0, min(1.0, (float(av.get("rt", -32767)) + 32767.0) / 65534.0))
            if lt_norm > out_btns[6]:
                out_btns[6] = lt_norm if lt_norm > 0.03 else 0.0
            if rt_norm > out_btns[7]:
                out_btns[7] = rt_norm if rt_norm > 0.03 else 0.0
            hx = av.get("hatx", 0)
            hy = av.get("haty", 0)
            if hy < -16000:
                out_btns[12] = 1.0
            elif hy > 16000:
                out_btns[13] = 1.0
            if hx < -16000:
                out_btns[14] = 1.0
            elif hx > 16000:
                out_btns[15] = 1.0

        has_paddle_code = any((c == 0x13F or 0x224 <= c <= 0x227 or 0x2C0 <= c <= 0x2CF or c in (0x132, 0x135)) for c in all_codes)
        drv_low = primary_driver.lower()
        name_low = primary_name.lower()
        if "xone" in drv_low or "xpadneo" in drv_low:
            proto = "xone-gip"
            paddle_src = "xone-gip"
            has_sep = True
        elif drv_low == "xpad" or "xbox 360" in name_low:
            proto = "xinput-360"
            paddle_src = "dinput-evdev" if has_paddle_code else "none"
            has_sep = has_paddle_code
        else:
            proto = "dinput"
            paddle_src = "dinput-evdev" if (has_paddle_code or any(out_btns[17:])) else "none"
            has_sep = has_paddle_code or any(out_btns[17:])

        with _active_lock:
            _LIVE_PAD_STATE["connected"] = True
            _LIVE_PAD_STATE["id"] = primary_name
            _LIVE_PAD_STATE["name"] = primary_name
            _LIVE_PAD_STATE["driver"] = primary_driver
            _LIVE_PAD_STATE["vendor"] = primary_vendor
            _LIVE_PAD_STATE["product"] = primary_product
            _LIVE_PAD_STATE["protocol"] = proto
            _LIVE_PAD_STATE["hasSeparatePaddles"] = bool(has_sep)
            _LIVE_PAD_STATE["paddleSource"] = paddle_src
            _LIVE_PAD_STATE["evdevKeycodes"] = all_codes[:48]
            _LIVE_PAD_STATE["axes"] = out_axes
            _LIVE_PAD_STATE["buttons"] = out_btns
            _LIVE_PAD_STATE["suppressed"] = bool(mouse_active_now)
            _LIVE_PAD_STATE["lastEventAt"] = int(last_pad_event_ms)

    try:
        while True:
            mode, select_indices, bridge_mode, action_btns, bp_mode, cursor_speed = _watcher_settings()
            # Include both common Xbox (6) and PlayStation/8BitDo (8) Select/View/Share indices
            select_indices = set(select_indices or {6, 8}) | {6, 8}
            want_all = (mode == "all")
            session_active = _has_active_launch_session()
            exit_active = _has_active_exit_target(want_all) or session_active
            now = time.monotonic()
            if now - last_focus_chk >= 0.45:
                last_focus_chk = now
                launcher_focused = _is_launcher_window_focused()
            with _active_lock:
                manual_mouse = bool(_MOUSE_MODE_ACTIVE)
                force_seq_now = int(_MOUSE_MODE_FORCE_SEQ)
                guide_open_now = bool(_BRIDGE_STATE.get("guideOpen"))
                _BRIDGE_STATE["evdevKeyboardActive"] = bool(kbd_fds)
            # Whenever the last launched app exits, immediately restore BuildSlateOS Home focus
            # (clears keepBelow and restores input focus even if buildslate-input is disconnected).
            if prev_session_active and not session_active and not guide_open_now and not DRY_LAUNCH:
                threading.Thread(target=_focus_launcher_window, daemon=True, name="watcher-restore-home").start()
            prev_session_active = session_active
            # Atomically sync explicit UI/API mouse-mode ON/OFF commands so turning OFF never sticks ON
            if force_seq_now != last_force_seq:
                last_force_seq = force_seq_now
                bp_mouse_active = manual_mouse
                prev_mouse_active = manual_mouse
                if not manual_mouse:
                    bp_btns_down.clear()
            # Only run automatic input bridge when an actual launched app/game session requests keys/hybrid (never from Wayland focus misfires)
            system_bridge_active = bool(session_active and bridge_mode in ("hybrid", "keys") and not guide_open_now)
            bridge_keys_active = system_bridge_active or bp_mouse_active

            # When standalone buildslate-input is connected, yield ALL controller reading to it while
            # keeping ONLY the real-keyboard shortcut watcher (Super+G / Alt+Home) active and
            # skipping every devnode opened by buildslate-input (including BT consumer-control devices).
            service_connected = _INPUT_SERVICE_BRIDGE.connected
            excluded_nodes = _INPUT_SERVICE_BRIDGE.opened_devnodes() if service_connected else set()
            if service_connected:
                if fds or ev_fds:
                    _close_js_fds(fds)
                    _close_js_fds(ev_fds)
                    ev_meta.clear()
                    ev_btns.clear()
                    ev_axes.clear()
                    dev_meta.clear()
                    ax_maps.clear()
                    ax_vals.clear()
                    btn_vals.clear()
                    held.clear()
                    bp_btns_down.clear()
                    bridge.close()
                    _sync_live_pad_state(False)
                # Close any keyboard fd whose devnode buildslate-input has opened
                for kfd, kpath in list(kbd_fds.items()):
                    if kpath in excluded_nodes or os.path.realpath(kpath) in excluded_nodes:
                        try:
                            os.close(kfd)
                        except OSError:
                            pass
                        kbd_fds.pop(kfd, None)
                        kbd_trackers.pop(kfd, None)

            if now - last_scan >= 1.5:
                last_scan = now
                if not service_connected:
                    existing_paths = set(fds.values())
                    for path in sorted(glob.glob("/dev/input/js*"))[:8]:
                        if path in existing_paths:
                            continue
                        try:
                            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
                            fds[fd] = path
                            dname, bmap, is_ph = _detect_js_device_info(fd)
                            dev_meta[fd] = {"name": dname, "bmap": bmap, "phantom": is_ph}
                            ax_maps[fd] = _detect_js_axis_map(fd)
                            ax_vals[fd] = {}
                            btn_vals[fd] = {}
                        except OSError:
                            pass
                existing_ev = set(ev_fds.values()) | set(kbd_fds.values()) | set(media_fds.values())
                for evp in _sort_evdev_paths(glob.glob("/dev/input/event*"), limit=128):
                    if evp in existing_ev:
                        continue
                    if service_connected and (evp in excluded_nodes or os.path.realpath(evp) in excluded_nodes):
                        continue
                    fd = None
                    try:
                        fd = os.open(evp, os.O_RDONLY | os.O_NONBLOCK)
                        if not service_connected:
                            meta = _read_evdev_gamepad_meta(fd, evp)
                            if meta:
                                ev_fds[fd] = evp
                                ev_meta[fd] = meta
                                ev_btns[fd] = {}
                                ev_axes[fd] = {}
                                continue
                        if _is_evdev_keyboard_device(fd, evp, excluded_devnodes=excluded_nodes):
                            kbd_fds[fd] = evp
                            kbd_trackers[fd] = _KeyboardShortcutTracker()
                        elif _is_evdev_media_volume_device(fd, evp, excluded_devnodes=excluded_nodes):
                            media_fds[fd] = evp
                        else:
                            os.close(fd)
                    except OSError:
                        if fd is not None:
                            try:
                                os.close(fd)
                            except OSError:
                                pass
                if not service_connected:
                    _sync_live_pad_state(bp_mouse_active)

            all_watch_fds = (
                list(kbd_fds.keys()) + list(media_fds.keys())
                if service_connected
                else (list(fds.keys()) + list(ev_fds.keys()) + list(kbd_fds.keys()) + list(media_fds.keys()))
            )
            if not all_watch_fds:
                if not service_connected:
                    _sync_live_pad_state(bp_mouse_active)
                    if not bridge_keys_active and not bp_mouse_active:
                        bridge.close()
                time.sleep(0.35 if service_connected else 0.45)
                continue

            try:
                wait_s = 0.25 if service_connected else (CURSOR_TICK_S if (bridge_keys_active or bp_mouse_active) else 0.08)
                readable, _, _ = select.select(all_watch_fds, [], [], wait_s)
            except (OSError, ValueError):
                _close_js_fds(fds)
                _close_js_fds(ev_fds)
                _close_js_fds(kbd_fds)
                _close_js_fds(media_fds)
                kbd_trackers.clear()
                ev_meta.clear()
                ev_btns.clear()
                ev_axes.clear()
                dev_meta.clear()
                ax_maps.clear()
                ax_vals.clear()
                btn_vals.clear()
                held.clear()
                bp_btns_down.clear()
                _sync_live_pad_state(bp_mouse_active)
                time.sleep(0.25)
                continue

            now = time.monotonic()
            for fd in readable:
                if fd in kbd_fds:
                    tracker = kbd_trackers.setdefault(fd, _KeyboardShortcutTracker())
                    while True:
                        try:
                            chunk = os.read(fd, _INPUT_EVENT.size)
                        except BlockingIOError:
                            break
                        except OSError:
                            try:
                                os.close(fd)
                            except OSError:
                                pass
                            kbd_fds.pop(fd, None)
                            kbd_trackers.pop(fd, None)
                            break
                        if not chunk or len(chunk) < _INPUT_EVENT.size:
                            break
                        _, _, ev_t, ev_c, ev_v = _INPUT_EVENT.unpack(chunk)
                        if ev_t == 0 and ev_c == 3:
                            # EV_SYN / SYN_DROPPED: kernel dropped events, clear held key state
                            tracker.reset()
                        elif ev_t == _EV_KEY:
                            if ev_c in _MEDIA_VOLUME_KEY_CODES:
                                _dispatch_hw_volume_key(ev_c, ev_v)
                            # Real keyboard shortcuts ONLY (bare Windows/Super tap, Super+G, Alt+Home); never consumer-control Guide
                            act_kbd = tracker.process_key(ev_c, ev_v, now)
                            if act_kbd == "guide_toggle":
                                _trigger_global_guide_toggle(force_open=None, resume_game=True, debounce_s=0.45, source="evdev")
                    continue
                if fd in media_fds:
                    while True:
                        try:
                            chunk = os.read(fd, _INPUT_EVENT.size)
                        except BlockingIOError:
                            break
                        except OSError:
                            try:
                                os.close(fd)
                            except OSError:
                                pass
                            media_fds.pop(fd, None)
                            break
                        if not chunk or len(chunk) < _INPUT_EVENT.size:
                            break
                        _, _, ev_t, ev_c, ev_v = _INPUT_EVENT.unpack(chunk)
                        if ev_t == _EV_KEY and ev_c in _MEDIA_VOLUME_KEY_CODES:
                            _dispatch_hw_volume_key(ev_c, ev_v)
                    continue
                if service_connected:
                    continue

                if fd in ev_fds:
                    em = ev_meta.get(fd, {})
                    ebmap = em.get("bmap", {})
                    abs_meta = em.get("abs", {})
                    ebvals = ev_btns.setdefault(fd, {})
                    eavals = ev_axes.setdefault(fd, {})
                    while True:
                        try:
                            chunk = os.read(fd, _INPUT_EVENT.size)
                        except BlockingIOError:
                            break
                        except OSError:
                            try:
                                os.close(fd)
                            except OSError:
                                pass
                            ev_fds.pop(fd, None)
                            ev_meta.pop(fd, None)
                            ev_btns.pop(fd, None)
                            ev_axes.pop(fd, None)
                            for k in [k for k in bp_btns_down if k[0] == fd]:
                                bp_btns_down.discard(k)
                            break
                        if not chunk or len(chunk) < _INPUT_EVENT.size:
                            break
                        _, _, ev_t, ev_c, ev_v = _INPUT_EVENT.unpack(chunk)
                        if ev_t == _EV_KEY:
                            slot = ebmap.get(ev_c)
                            # Always handle hardware BTN_MODE (0x13c), KEY_HOMEPAGE (0xac), KEY_GUIDE (0x16a), or mapped guide slot
                            is_ev_guide = (ev_c in (0x13C, 0xAC, 0x16A)) or (slot is not None and slot in action_btns.get("guideIndices", {16}))
                            if is_ev_guide and ev_v == 1:
                                if session_active or not DRY_LAUNCH:
                                    _trigger_global_guide_toggle(force_open=None, resume_game=True, debounce_s=0.65)

                            if slot is not None and 0 <= slot < 32:
                                ebvals[slot] = 1.0 if ev_v else 0.0
                                last_pad_event_ms = int(time.time() * 1000)
                                if slot in select_indices:
                                    key = (fd, slot)
                                    if ev_v:
                                        if key not in held:
                                            held[key] = now
                                    else:
                                        held.pop(key, None)
                                if slot in action_btns.get("backPaddles", {17, 18}):
                                    bkey = (fd, slot)
                                    if ev_v:
                                        bp_btns_down.add(bkey)
                                        if bp_mode == "toggle":
                                            bp_mouse_active = not bp_mouse_active
                                            manual_mouse = bp_mouse_active
                                            with _active_lock:
                                                _MOUSE_MODE_ACTIVE = bp_mouse_active
                                                _MOUSE_MODE_FORCE_SEQ += 1
                                                last_force_seq = _MOUSE_MODE_FORCE_SEQ
                                    else:
                                        bp_btns_down.discard(bkey)
                        elif ev_t == _EV_ABS:
                            role_map = em.get("axis_roles") or {0x00: "lx", 0x01: "ly", 0x03: "rx", 0x04: "ry", 0x02: "lt", 0x05: "rt", 0x09: "rt", 0x0A: "lt", 0x10: "hatx", 0x11: "haty"}
                            role = role_map.get(ev_c)
                            if role:
                                mn, mx = abs_meta.get(ev_c, (-32767, 32767))
                                span = max(1, mx - mn)
                                if role in ("hatx", "haty"):
                                    eavals[role] = -32767 if ev_v < 0 else (32767 if ev_v > 0 else 0)
                                else:
                                    norm_i = int(round((((ev_v - mn) / float(span)) * 2.0 - 1.0) * 32767.0))
                                    eavals[role] = max(-32767, min(32767, norm_i))
                                if abs(ev_v) > 2:
                                    last_pad_event_ms = int(time.time() * 1000)
                    continue

                amap = ax_maps.get(fd, {})
                avals = ax_vals.setdefault(fd, {})
                bvals = btn_vals.setdefault(fd, {})
                dinfo = dev_meta.get(fd, {})
                bmap = dinfo.get("bmap", {})
                is_ph = bool(dinfo.get("phantom"))
                while True:
                    try:
                        chunk = os.read(fd, _JS_EVENT.size)
                    except BlockingIOError:
                        break
                    except OSError:
                        try:
                            os.close(fd)
                        except OSError:
                            pass
                        fds.pop(fd, None)
                        dev_meta.pop(fd, None)
                        ax_maps.pop(fd, None)
                        ax_vals.pop(fd, None)
                        btn_vals.pop(fd, None)
                        for k in [k for k in held if k[0] == fd]:
                            held.pop(k, None)
                        for k in [k for k in bp_btns_down if k[0] == fd]:
                            bp_btns_down.discard(k)
                        break
                    if not chunk or len(chunk) < _JS_EVENT.size:
                        break
                    _, value, ev_type_raw, number = _JS_EVENT.unpack(chunk)
                    ev_type = ev_type_raw & 0x7F  # strip JS_EVENT_INIT bit (0x80)
                    is_init = bool(ev_type_raw & 0x80)
                    if not is_ph and not is_init:
                        last_pad_event_ms = int(time.time() * 1000)

                    if ev_type == 1:
                        w3c_idx = bmap.get(number, number) if not is_ph else number
                        if not is_ph and 0 <= w3c_idx < 32:
                            bvals[w3c_idx] = 1.0 if value else 0.0
                        btn_candidates = {number} if is_ph else {number, w3c_idx}
                        # Match configured guide slots OR standard BTN_MODE (w3c_idx == 16 when bmap exists)
                        js_guide_hit = bool((not is_ph and w3c_idx == 16) or (btn_candidates & action_btns.get("guideIndices", {16})))
                        if js_guide_hit and not is_init and value:
                            # Debounced global Guide button (650ms) so evdev + js* + browser Gamepad API never double-toggle
                            if session_active or not DRY_LAUNCH:
                                _trigger_global_guide_toggle(force_open=None, resume_game=True, debounce_s=0.65)

                        if (btn_candidates & select_indices) and not is_init:
                            key = (fd, number)
                            if value:
                                if key not in held:
                                    held[key] = now
                            else:
                                held.pop(key, None)

                        if not is_init and (btn_candidates & action_btns.get("backPaddles", {17, 18})):
                            bkey = (fd, number)
                            if value:
                                bp_btns_down.add(bkey)
                                if bp_mode == "toggle":
                                    bp_mouse_active = not bp_mouse_active
                                    manual_mouse = bp_mouse_active
                                    with _active_lock:
                                        _MOUSE_MODE_ACTIVE = bp_mouse_active
                                        _MOUSE_MODE_FORCE_SEQ += 1
                                        last_force_seq = _MOUSE_MODE_FORCE_SEQ
                            else:
                                bp_btns_down.discard(bkey)

                        mouse_cursor_on = bp_mouse_active or (session_active and bridge_mode == "hybrid" and not guide_open_now)
                        if not is_init and bp_mouse_active and action_btns.get("confirm", 0) in btn_candidates:
                            lt_now = bool(value)
                            if lt_now != lt_down:
                                lt_down = lt_now
                                bridge.set_button(_BTN_LEFT, lt_down)
                        elif not is_init and bridge_keys_active:
                            if value and action_btns.get("confirm", 0) in btn_candidates:
                                bridge.tap_key(_KEY_ENTER)
                            elif value and action_btns.get("back", 1) in btn_candidates:
                                bridge.tap_key(_KEY_ESC)
                            elif value and action_btns.get("up") in btn_candidates:
                                bridge.tap_key(_KEY_UP)
                            elif value and action_btns.get("down") in btn_candidates:
                                bridge.tap_key(_KEY_DOWN)
                            elif value and action_btns.get("left") in btn_candidates:
                                bridge.tap_key(_KEY_LEFT)
                            elif value and action_btns.get("right") in btn_candidates:
                                bridge.tap_key(_KEY_RIGHT)
                            elif mouse_cursor_on and action_btns.get("lt") in btn_candidates:
                                lt_now = bool(value)
                                if lt_now != lt_down:
                                    lt_down = lt_now
                                    bridge.set_button(_BTN_LEFT, lt_down)
                            elif mouse_cursor_on and action_btns.get("rt") in btn_candidates:
                                rt_now = bool(value)
                                if rt_now != rt_down:
                                    rt_down = rt_now
                                    bridge.set_button(_BTN_RIGHT, rt_down)

                    elif ev_type == 2:
                        role = amap.get(number)
                        if role:
                            avals[role] = value

            if service_connected:
                continue

            # Evaluate hold/modifier states for Back-Paddle Mouse Mode
            merged = {}
            for av in ax_vals.values():
                for k, v in av.items():
                    if abs(v) > abs(merged.get(k, 0)):
                        merged[k] = v

            if bp_mode == "hold":
                bp_mouse_active = bool(bp_btns_down) or manual_mouse
            elif bp_mode == "modifier":
                rstick_moving = abs(merged.get("rx", 0)) > CURSOR_DEAD or abs(merged.get("ry", 0)) > CURSOR_DEAD
                if not held and not manual_mouse:
                    bp_mouse_active = False
                elif rstick_moving or manual_mouse:
                    bp_mouse_active = True
                    # Cancel Select-hold-to-close timer immediately when Select acts as mouse modifier
                    if held:
                        triggered = True
            # Note: In "toggle" mode, bp_mouse_active is flipped ONLY on paddle press OR force_seq_now change above!

            _sync_live_pad_state(bp_mouse_active)

            if bp_mouse_active != prev_mouse_active:
                prev_mouse_active = bp_mouse_active
                with _active_lock:
                    _MOUSE_MODE_ACTIVE = bp_mouse_active
                    _MOUSE_MODE_SEQ += 1
                _show_desktop_mouse_osd(bp_mouse_active)

            # Hold Select for 2.5s ONLY exits the currently focused app/game opened by BuildSlateDE
            if exit_active:
                if not held:
                    triggered = False
                elif not triggered:
                    earliest = min(held.values())
                    if now - earliest >= HOLD_SECONDS:
                        triggered = True
                        stopped = exit_focused_launched_target(mode)
                        if stopped > 0:
                            log("Select held (%.1fs) on focused launched target [mode=%s]: stopped %d" % (HOLD_SECONDS, mode, stopped))
                            _set_launcher_layer(keep_above=False, focus=True, minimize=False)
                            _focus_launcher_window()
                        held.clear()
                        continue

            cursor_active = bool(bp_mouse_active or (session_active and bridge_mode == "hybrid" and not guide_open_now))
            if bridge_keys_active or cursor_active:
                bridge.ensure_open()
            else:
                if lt_down:
                    bridge.set_button(_BTN_LEFT, False)
                    lt_down = False
                if rt_down:
                    bridge.set_button(_BTN_RIGHT, False)
                    rt_down = False
                bridge.close()

            # Per-App Input Bridge: Arrow keys from Left Stick + D-Pad
            if bridge_keys_active and not bp_mouse_active:
                cur_dir = None
                hx = merged.get("hatx", 0)
                hy = merged.get("haty", 0)
                lx = merged.get("lx", 0)
                ly = merged.get("ly", 0)
                if hy < -16000:
                    cur_dir = _KEY_UP
                elif hy > 16000:
                    cur_dir = _KEY_DOWN
                elif hx < -16000:
                    cur_dir = _KEY_LEFT
                elif hx > 16000:
                    cur_dir = _KEY_RIGHT
                elif abs(lx) > STICK_DEAD or abs(ly) > STICK_DEAD:
                    if abs(lx) >= abs(ly):
                        cur_dir = _KEY_RIGHT if lx > 0 else _KEY_LEFT
                    else:
                        cur_dir = _KEY_DOWN if ly > 0 else _KEY_UP

                if cur_dir is None:
                    nav_dir = None
                elif cur_dir != nav_dir:
                    nav_dir = cur_dir
                    nav_deadline = now + REPEAT_INITIAL_S
                    bridge.tap_key(cur_dir)
                elif now >= nav_deadline:
                    nav_deadline = max(now + 0.02, nav_deadline + REPEAT_RATE_S)
                    bridge.tap_key(cur_dir)

            if cursor_active:
                lt_raw = merged.get("lt", -32767)
                rt_raw = merged.get("rt", -32767)
                lt_now = lt_raw > 6000
                rt_now = rt_raw > 6000
                if lt_now != lt_down:
                    lt_down = lt_now
                    bridge.set_button(_BTN_LEFT, lt_down)
                if rt_now != rt_down:
                    rt_down = rt_now
                    bridge.set_button(_BTN_RIGHT, rt_down)

                if bp_mouse_active and now - last_scroll_tick >= 0.085:
                    ly_s = merged.get("ly", 0)
                    if abs(ly_s) > STICK_DEAD:
                        last_scroll_tick = now
                        bridge.scroll_rel(1 if ly_s < 0 else -1)

                if now - last_cursor_tick >= CURSOR_TICK_S:
                    last_cursor_tick = now
                    rx = merged.get("rx", 0)
                    ry = merged.get("ry", 0)
                    dx = 0.0
                    dy = 0.0
                    if abs(rx) > CURSOR_DEAD:
                        norm_x = (abs(rx) - CURSOR_DEAD) / float(32767 - CURSOR_DEAD)
                        dx = (1 if rx > 0 else -1) * (norm_x ** 1.35) * 16.0 * cursor_speed
                    if abs(ry) > CURSOR_DEAD:
                        norm_y = (abs(ry) - CURSOR_DEAD) / float(32767 - CURSOR_DEAD)
                        dy = (1 if ry > 0 else -1) * (norm_y ** 1.35) * 16.0 * cursor_speed
                    if dx or dy:
                        bridge.move_rel(dx, dy)
    except Exception as e:
        log("Select/Bridge watcher stopped:", e)
    finally:
        bridge.close()
        _close_js_fds(fds)
        _close_js_fds(ev_fds)


def _start_select_exit_watcher():
    if not sys.platform.startswith("linux"):
        return
    _INPUT_SERVICE_BRIDGE.start()
    threading.Thread(target=_js_select_exit_watcher, daemon=True, name="js-select-watcher").start()


def _run(argv, needs_steam, cwd=None, env=None, track_item_id=None, item_type="game", title="", appid=None, item_id=None, fallback_argv=None, item_obj=None, cdp_port=0):
    proc = None
    try:
        if needs_steam and not steam_running():
            start_steam_silent()
            for _ in range(20):
                if steam_running():
                    break
                time.sleep(0.25)
            time.sleep(1.2)
        full_env = dict(os.environ)
        full_env.update(env or {})
        # Inject MangoHud FPS telemetry/overlay into launched games & graphics apps (excluding Chromium/Firefox browsers)
        try:
            ui_cfg = (load_config().get("ui") or {})
            phud = ui_cfg.get("performanceHud") if isinstance(ui_cfg.get("performanceHud"), dict) else {}
            cmd_head = os.path.basename(str(argv[0] if argv else "")).lower()
            is_browser_cmd = cmd_head in (
                "chromium", "chromium-browser", "google-chrome", "google-chrome-stable",
                "brave-browser", "microsoft-edge", "microsoft-edge-stable", "firefox",
            ) or any(str(a).startswith("--app=") for a in (argv or []))
            if phud.get("enabled", False):
                _sync_native_overlay_host(force_wake=True)
            if not is_browser_cmd and phud.get("mangohud", True) is not False:
                mh_cfg, mh_live_dir = _sync_mangohud_config_files(ui_cfg)
                mh_conf_fp = _mangohud_conf_path()
                mh_conf_dir = os.path.dirname(mh_conf_fp)
                if not _has_active_launch_session():
                    _cleanup_mangohud_live_logs(max_age_s=2.0)
                full_env["MANGOHUD"] = "1"
                full_env["MANGOHUD_CONFIGFILE"] = mh_conf_fp
                full_env["MANGOHUD_CONFIG"] = mh_cfg
                if not needs_steam and argv:
                    if cmd_head == "flatpak" and len(argv) >= 2 and str(argv[1]) == "run":
                        fp_extra = []
                        if not any(str(a).startswith("--filesystem=" + mh_live_dir) for a in argv):
                            fp_extra.append("--filesystem=%s:create" % mh_live_dir)
                        if not any(str(a).startswith("--filesystem=" + mh_conf_dir) for a in argv):
                            fp_extra.append("--filesystem=%s:ro" % mh_conf_dir)
                        if not any(str(a).startswith("--env=MANGOHUD=") for a in argv):
                            fp_extra.append("--env=MANGOHUD=1")
                        if not any(str(a).startswith("--env=MANGOHUD_CONFIGFILE=") for a in argv):
                            fp_extra.append("--env=MANGOHUD_CONFIGFILE=" + mh_conf_fp)
                        if not any(str(a).startswith("--env=MANGOHUD_CONFIG=") for a in argv):
                            fp_extra.append("--env=MANGOHUD_CONFIG=" + mh_cfg)
                        if fp_extra:
                            argv = list(argv[:2]) + fp_extra + list(argv[2:])
                    elif shutil.which("mangohud") and cmd_head != "mangohud":
                        argv = ["mangohud"] + list(argv)
        except Exception:
            pass
        t0 = time.time()
        if needs_steam:
            # Detach Steam/Proton stdio completely so child game processes never inherit open pipes
            proc = subprocess.Popen(argv, cwd=cwd, env=full_env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True)
            _register_active_run(proc, item_type, title, appid=appid, item_id=item_id, track_item_id=track_item_id)
            proc.wait()
            err_bytes = b""
        else:
            proc = subprocess.Popen(argv, cwd=cwd, env=full_env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, close_fds=True, start_new_session=True)
            _register_active_run(proc, item_type, title, appid=appid, item_id=item_id, track_item_id=track_item_id)
            if cdp_port > 0:
                is_luna_cdp = ("luna" in str(item_id or "").lower()) or any("luna.amazon" in str(a).lower() for a in (argv or []))
                _start_cloud_gamepad_cdp_bridge(cdp_port, proc, is_luna=is_luna_cdp)
            # Immediately hand off focus away from our fullscreen kiosk launcher so the launched app/game is never trapped behind our loading screen!
            def _handoff_non_steam_window(target_pid, target_title, target_obj):
                try:
                    time.sleep(0.75)
                    with _active_lock:
                        still_guide = bool(_BRIDGE_STATE.get("guideOpen"))
                        _BRIDGE_STATE["phase"] = "Running"
                    if not still_guide:
                        _set_launcher_layer(keep_above=False, minimize=True)
                        _minimize_launcher_window()
                        toks = list(_match_tokens_for_item(target_obj)) if target_obj else ([target_title] if target_title else [])
                        _focus_window_by_query(title=target_title or "", pid=target_pid, tokens=toks)
                except Exception:
                    pass
            threading.Thread(target=_handoff_non_steam_window, args=(proc.pid, title, item_obj), daemon=True).start()
            _, err_bytes = proc.communicate()
        elapsed = time.time() - t0
        if proc.returncode != 0 and elapsed < 2.5:
            err_txt = (err_bytes or b"").decode("utf-8", "replace").strip()
            log("Process exited quickly (%s, rc=%s):" % (title or argv[0], proc.returncode), err_txt[:400])
            if fallback_argv:
                log("Retrying with fallback argv:", " ".join(fallback_argv))
                _unregister_active_run(proc.pid)
                proc = subprocess.Popen(fallback_argv, cwd=cwd, env=full_env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True)
                _register_active_run(proc, item_type, title, appid=appid, item_id=item_id, track_item_id=track_item_id)
                proc.wait()
                elapsed = time.time() - t0
        # Handle detached launchers (gtk-launch, xdg-open, flatpak run, AppImage/Electron wrappers)
        if track_item_id and elapsed < 15.0:
            time.sleep(1.5)
            for _tick in range(14400):
                with _active_lock:
                    still_reg = any(e.get("pid") == proc.pid for e in _ACTIVE_RUNS)
                if not still_reg:
                    break
                pids_alive, f_alive = _find_proc_pids_for_query(item=item_obj, tid=str(item_id or ""), t_title=title)
                if not pids_alive and not f_alive and not (item_obj and item_obj.get("_url") and _webapp_pids()):
                    break
                time.sleep(1.5)
    except Exception as e:
        log("Launch failed:", e)
        if fallback_argv:
            try:
                proc = subprocess.Popen(fallback_argv, cwd=cwd, env=dict(os.environ, **(env or {})), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True)
                _register_active_run(proc, item_type, title, appid=appid, item_id=item_id, track_item_id=track_item_id)
                proc.wait()
            except Exception as e2:
                log("Fallback launch failed:", e2)
    finally:
        if proc is not None:
            _unregister_active_run(proc.pid)
        if not _has_active_launch_session():
            _clear_launch_tracking(clear_steam=True)


def _find_already_running_target(item, raise_argv=None, raise_cwd=None, raise_env=None):
    """Focus an already-running game/app window ONLY if a verified matching process or Steam AppID is actually active.
    Also handles single-instance background daemons (e.g. Easy Effects --gapplication-service) by signaling the existing
    instance to present its window and focusing it without trapping the launcher on 'Starting...'."""
    iid = str(item.get("id") or "")
    title = str(item.get("title") or "").strip()
    appid = str(item.get("_appid") or "")
    kind = str(item.get("_kind") or "")
    tokens = list(_match_tokens_for_item(item))
    focused = False
    found_daemon_pids = []
    with _active_lock:
        for e in _ACTIVE_RUNS:
            if (iid and e.get("item_id") == iid) or (appid and e.get("appid") == appid) or (title and e.get("title", "").lower() == title.lower()):
                if _focus_window_by_query(title=title, pid=e.get("pid"), tokens=tokens):
                    focused = True
                    break
    if not focused and appid:
        if appid in _detect_running_steam_appids():
            if _focus_window_by_query(title=title, tokens=tokens):
                focused = True
    elif not focused:
        if item.get("_url"):
            for wpid in _webapp_pids():
                if _focus_window_by_query(title=title, pid=wpid, tokens=tokens):
                    focused = True
                    break
        if not focused and kind not in ("steam", "shortcut"):
            pids, f_ids = _find_proc_pids_for_query(item=item, tid=iid, t_title=title)
            found_daemon_pids = list(pids)
            for pid_i in list(pids)[:12]:
                if _focus_window_by_query(title=title, pid=pid_i, tokens=tokens):
                    focused = True
                    break
            if not focused and (f_ids or pids) and (title or tokens):
                if _focus_window_by_query(title=title, tokens=tokens):
                    focused = True
            # Single-instance tray/background service (e.g., Easy Effects, Discord, OBS):
            # Process is already running with no mapped window yet -> signal it via argv and raise its window.
            if not focused and (found_daemon_pids or f_ids) and raise_argv and (item.get("type") == "app" or kind in ("custom", "desktop")):
                try:
                    full_env = dict(os.environ)
                    full_env.update(raise_env or {})
                    subprocess.Popen(
                        raise_argv,
                        cwd=raise_cwd,
                        env=full_env,
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        close_fds=True,
                        start_new_session=True,
                    )
                    for _ in range(8):
                        time.sleep(0.14)
                        for pid_i in found_daemon_pids[:6]:
                            if _focus_window_by_query(title=title, pid=pid_i, tokens=tokens):
                                focused = True
                                break
                        if focused:
                            break
                        if _focus_window_by_query(title=title, tokens=tokens):
                            focused = True
                            break
                    if not focused:
                        # Single-instance activation command succeeded even if compositor didn't expose window yet
                        focused = True
                except Exception as e:
                    log("Single-instance raise failed:", e)
    if focused:
        _minimize_launcher_window()
        return True
    return False


def launch_item(item, bridge_mode="off"):
    """Returns (ok, message)."""
    global _PENDING_LAUNCH_UNTIL, _LAUNCH_GUARD_TOKEN
    kind = item["_kind"]
    item_type = item.get("type") or "game"
    needs_steam, cwd, env = False, None, {}
    track_id = None
    cdp_port = 0
    appid = item.get("_appid")
    if kind in ("steam", "shortcut"):
        base = steam_argv()
        if not base and not DRY_LAUNCH:
            return False, "Steam was not found on this computer"
        sbase = _mangohud_flatpak_steam_argv(base or ["steam"])
        if kind == "steam" and appid and str(appid).isdigit():
            argv = sbase + ["-silent", "-nofriendsui", "-applaunch", str(appid)]
        else:
            argv = sbase + ["-silent", "-nofriendsui", item["_uri"]]
        env["SteamTenfoot"] = "0"
        env["STEAM_GAMEPADUI"] = "0"
        needs_steam = True
    elif kind == "storefront":
        runner = str(item.get("_runner") or "steam")
        uri = str(item.get("_uri") or "")
        store_app = str(item.get("_storeApp") or "")
        if runner == "steam":
            base = steam_argv()
            if not base and not DRY_LAUNCH:
                return False, "Steam was not found on this computer"
            sbase = _mangohud_flatpak_steam_argv(base or ["steam"])
            aid_s = str(appid or store_app or "")
            if aid_s.isdigit():
                argv = sbase + ["-silent", "-nofriendsui", "-applaunch", aid_s]
            else:
                argv = sbase + ["-silent", "-nofriendsui", uri]
            env["SteamTenfoot"] = "0"
            env["STEAM_GAMEPADUI"] = "0"
            needs_steam = True
        elif runner == "webapp" and (item.get("_url") or item.get("launchUrl")):
            url_target = item.get("_url") or item.get("launchUrl")
            prof = item.get("_cloudProfile") or item.get("cloudProfile") or ("xbox" if "xbox.com" in str(url_target).lower() else "luna" if "luna.amazon" in str(url_target).lower() else "cloud")
            argv, cdp_port = _cloud_webapp_launch_spec(url_target, profile_slug=prof, enable_cdp=True)
            track_id = item["id"]
        elif runner == "psremote":
            cmd_ps = _find_flatpak_or_bin(["chiaki-ng", "chiaki4deck", "chiaki"], ["io.github.streetpea.Chiaki4deck", "io.github.streetpea.ChiakiNG", "re.chiaki.Chiaki"])
            if not cmd_ps:
                return False, "Chiaki-ng / Chiaki4deck not installed — click Install Chiaki-ng in the PS Remote Play tab"
            ps_host = str(item.get("_psHost") or item.get("psHost") or "").strip()
            ps_nick = str(item.get("_psNickname") or item.get("psNickname") or "").strip()
            if ps_host and ps_nick:
                argv = list(cmd_ps) + ["stream", ps_nick, ps_host]
            else:
                argv = list(cmd_ps)
            track_id = item["id"]
        elif runner == "steamlink":
            cmd_sl = _find_flatpak_or_bin(["steamlink"], ["com.valvesoftware.SteamLink"])
            if not cmd_sl:
                return False, "Steam Link client not installed — click Install Steam Link in the Steam Link tab"
            argv = cmd_sl
            track_id = item["id"]
        elif runner == "xboxgp-greenlight":
            cmd_gl = _find_flatpak_or_bin(["greenlight"], ["io.github.unknownskl.greenlight"])
            if not cmd_gl:
                return False, "Greenlight Xbox client not installed — click Install Greenlight in the Game Pass tab"
            argv = cmd_gl
            track_id = item["id"]
        elif runner in ("nile", "heroic-amazon"):
            nile_bin = _find_nile_bin()
            hbase = _heroic_argv()
            if nile_bin and store_app:
                argv = [nile_bin, "launch", store_app]
            elif uri and hbase:
                argv = ["xdg-open", uri]
            elif hbase and store_app:
                argv = hbase + ["launch", store_app]
            elif uri:
                argv = ["xdg-open", uri]
            else:
                return False, "Nile CLI or Heroic Games Launcher is required to launch Amazon Games"
            track_id = item["id"]
        else:
            if item.get("installed") is False:
                return False, "This game is not installed yet — click Install first."
            p_exec = str(item.get("_path") or "").strip()
            if p_exec and os.path.isfile(p_exec):
                cwd = os.path.dirname(p_exec)
                if p_exec.lower().endswith(".exe"):
                    proton_cmd = shutil.which("umu-run") or shutil.which("wine")
                    if proton_cmd:
                        argv = [proton_cmd, p_exec]
                    elif _heroic_argv() and store_app:
                        argv = _heroic_argv() + ["--no-gui", "launch", store_app]
                    else:
                        return False, "Wine / umu-run or Heroic is required to run Windows GOG builds"
                else:
                    if not os.access(p_exec, os.X_OK):
                        argv = ["bash", p_exec]
                    else:
                        argv = [p_exec]
            else:
                hbase = _heroic_argv()
                gogdl = _find_gogdl_bin()
                if hbase and store_app:
                    argv = hbase + ["--no-gui", "launch", store_app]
                elif runner in ("heroic-gog", "gog", "gog-local") and gogdl and store_app:
                    gog_dir = str(item.get("_installDir") or os.path.join(HOME, "Games", "GOG"))
                    argv = [gogdl, "launch", gog_dir, store_app, "--platform=linux"]
                elif runner == "heroic-epic" and _find_legendary_bin() and store_app:
                    argv = [_find_legendary_bin(), "launch", store_app]
                else:
                    return False, "Heroic Games Launcher or local game binary is required to run this title"
            track_id = item["id"]
    elif kind == "custom":
        cmd, err = custom_command(item)
        if err:
            log("Cannot launch", item["title"], "-", err)
            return False, err
        argv, cwd, env = cmd["argv"], cmd["cwd"], cmd["env"]
        track_id = item["id"]
    elif item.get("_argv"):
        argv = item["_argv"]
        track_id = item["id"]
    elif item.get("_url"):
        u_t = str(item.get("_url") or "")
        if "luna.amazon" in u_t.lower() or "xbox.com/play" in u_t.lower():
            prof = "xboxgp" if "xbox.com" in u_t.lower() else "luna"
            argv, cdp_port = _cloud_webapp_launch_spec(u_t, profile_slug=prof, enable_cdp=True)
        else:
            argv = webapp_argv(u_t, item.get("_ua"))
        track_id = item["id"]
    elif item.get("_uri"):
        argv = ["xdg-open", str(item["_uri"])]
        track_id = item["id"]
    else:
        return False, "Nothing to launch"

    if not DRY_LAUNCH and _find_already_running_target(item, raise_argv=argv, raise_cwd=cwd, raise_env=env):
        log("FOCUS EXISTING WINDOW:", item["title"])
        return True, "focused"

    is_cloud_gamepad_webapp = bool(
        (item.get("_url") or item.get("launchUrl") or item.get("_runner") == "webapp")
        and (
            str(item.get("id") or "").startswith(("luna-", "xboxgp-"))
            or "luna.amazon" in str(item.get("_url") or item.get("launchUrl") or "").lower()
            or "xbox.com/play" in str(item.get("_url") or item.get("launchUrl") or "").lower()
        )
    )
    if bridge_mode in ("hybrid", "keys", "off"):
        clean_bridge = bridge_mode
    elif is_cloud_gamepad_webapp:
        # Let Chromium pass native Web Gamepad API + CDP shim directly to Luna/xCloud without fighting arrow keys
        clean_bridge = "off"
    else:
        clean_bridge = "hybrid"
    log("LAUNCH:", item["title"], "->", " ".join(argv), "[bridge=%s]" % clean_bridge, ("[cdp=%d]" % cdp_port) if cdp_port else "", ("[cwd=%s]" % cwd) if cwd else "", ("[env=%s]" % env) if env else "")
    if DRY_LAUNCH:
        return True, "dry run"
    tokens = list(_match_tokens_for_item(item))
    with _active_lock:
        _PENDING_LAUNCH_UNTIL = time.monotonic() + (12.0 if needs_steam else 4.0)
        _LAUNCH_GUARD_TOKEN += 1
        guard_token = _LAUNCH_GUARD_TOKEN
        if kind in ("steam", "storefront") and appid:
            _PENDING_STEAM_APPIDS[str(appid)] = time.monotonic()
        _BRIDGE_STATE["mode"] = clean_bridge
        _BRIDGE_STATE["item_id"] = str(item.get("id") or "")
        _BRIDGE_STATE["title"] = str(item.get("title") or "")
        _BRIDGE_STATE["appid"] = str(appid or "")
        _BRIDGE_STATE["phase"] = "Launching Steam silently…" if needs_steam else "Starting…"
    if needs_steam:
        threading.Thread(
            target=_steam_launch_guard,
            args=(guard_token, appid, item.get("title") or "", tokens),
            daemon=True,
            name="steam-launch-guard",
        ).start()
    threading.Thread(
        target=_run,
        args=(argv, needs_steam, cwd, env, track_id, item_type, item.get("title") or "", appid, item.get("id") or "", None, item, cdp_port),
        daemon=True,
    ).start()
    return True, "ok"


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = "CouchLauncher/" + VERSION

    def log_message(self, fmt, *args):
        if VERBOSE:
            sys.stderr.write("http: " + fmt % args + "\n")

    def _send(self, code, body=b"", ctype="text/plain; charset=utf-8", headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj).encode(), "application/json")

    def _read_json(self, max_bytes=1048576):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > max_bytes:
                return None
            d = json.loads(self.rfile.read(n) or b"{}")
            return d if isinstance(d, dict) else {}
        except Exception:
            return None

    def _local_only(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        origin = self.headers.get("Origin")
        if host not in ("127.0.0.1", "localhost"):
            return False
        if origin and urlparse(origin).hostname not in ("127.0.0.1", "localhost"):
            return False
        return True

    def _extract_request_token(self):
        tok = (self.headers.get("X-BuildSlate-Token") or "").strip()
        if tok:
            return tok
        auth = (self.headers.get("Authorization") or "").strip()
        if auth.lower().startswith("bearer "):
            return auth[7:].strip()
        return ""

    def _has_valid_header_token(self):
        tok = self._extract_request_token()
        return bool(tok) and hmac.compare_digest(tok, SESSION_TOKEN)

    def _has_valid_session_cookie(self):
        raw_cookie = self.headers.get("Cookie") or ""
        if not raw_cookie:
            return False
        try:
            jar = SimpleCookie()
            jar.load(raw_cookie)
            morsel = jar.get(SESSION_COOKIE_NAME)
            val = morsel.value if morsel else ""
            return bool(val) and hmac.compare_digest(val, SESSION_TOKEN)
        except Exception:
            return False

    def _session_cookie_header(self):
        return "%s=%s; Path=/; HttpOnly; SameSite=Strict" % (SESSION_COOKIE_NAME, SESSION_TOKEN)

    def _reject_missing_token(self):
        return self._json(401, {
            "ok": False,
            "code": "MISSING_SESSION_TOKEN",
            "error": "Missing session token",
        })

    def _file(self, path):
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if path.endswith(".js"):
            ctype = "application/javascript; charset=utf-8"
        elif path.endswith(".css"):
            ctype = "text/css; charset=utf-8"
        elif path.endswith(".svg"):
            ctype = "image/svg+xml"
        size = os.path.getsize(path)
        start, end, code = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)$", rng.strip())
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = int(m.group(2)) if m.group(2) else size - 1
                else:
                    start = max(0, size - int(m.group(2)))
                end = min(end, size - 1)
                if start > end or start >= size:
                    return self._send(416, b"", headers={"Content-Range": "bytes */%d" % size})
                code = 206
        length = end - start + 1
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        if code == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(65536, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _serve_app_asset(self, rel_path):
        clean = os.path.normpath(rel_path).lstrip("/")
        if clean.startswith(".."):
            return self._send(403, b"forbidden")
        target = os.path.realpath(os.path.join(APP_DIR, clean))
        app_real = os.path.realpath(APP_DIR)
        if not (target == app_real or target.startswith(app_real + os.sep)):
            return self._send(403, b"forbidden")
        if os.path.isfile(target):
            return self._file(target)
        return self._send(404, b"not found")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self._local_only():
            return self._send(403, b"forbidden")
        parsed = urlparse(self.path)
        path = parsed.path
        lib = self.server.library

        if path in ("/", "/index.html"):
            return self._serve_app_asset("index.html")
        if path in ("/styles.css", "/icon.svg") or (path.startswith("/js/") and path.endswith(".js")):
            return self._serve_app_asset(path.lstrip("/"))

        # Single-use launch nonce exchange sets HttpOnly SameSite=Strict session cookie
        if path == "/auth/launch":
            qs = parse_qs(parsed.query)
            nonce = (qs.get("nonce") or [""])[0]
            nxt = (qs.get("next") or [""])[0].strip().lower()
            if not _consume_launch_nonce(nonce):
                return self._reject_missing_token()
            loc = "/?overlay=guide" if nxt == "guide" else "/"
            return self._send(302, b"", headers={
                "Location": loc,
                "Set-Cookie": self._session_cookie_header(),
            })

        # Fallback browser bootstrap: exchanges HttpOnly SameSite=Strict cookie for in-memory token
        if path == "/api/auth/token":
            sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
            if sfs and sfs not in ("same-origin", "none"):
                return self._reject_missing_token()
            if not (self._has_valid_session_cookie() or self._has_valid_header_token()):
                return self._reject_missing_token()
            return self._json(200, {"ok": True, "token": SESSION_TOKEN})

        # Browser-tag media/script/SSE/download endpoints allow either header token OR HttpOnly SameSite=Strict session cookie
        if path == "/library.js" or path.startswith("/art/") or path in ("/api/local-file", "/api/theme/proxy", "/api/config/export", "/api/input/stream"):
            sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
            if path == "/api/input/stream" and sfs and sfs not in ("same-origin", "none"):
                return self._reject_missing_token()
            if not (self._has_valid_header_token() or self._has_valid_session_cookie()):
                return self._reject_missing_token()
        elif path.startswith("/api/"):
            if not self._has_valid_header_token():
                return self._reject_missing_token()

        if path == "/library.js":
            body = ("window.LIBRARY = " + json.dumps(lib.public()) + ";\n").encode()
            return self._send(200, body, "application/javascript; charset=utf-8")
        if path == "/api/library":
            lib.get(force=True)
            return self._json(200, lib.public())
        if path == "/api/launch-status":
            with _active_lock:
                bmode = str(_BRIDGE_STATE.get("mode") or "off")
                btitle = str(_BRIDGE_STATE.get("title") or "")
                bphase = str(_BRIDGE_STATE.get("phase") or "")
                gseq = int(_GUIDE_TOGGLE_SEQ)
                gopen = bool(_BRIDGE_STATE.get("guideOpen"))
                mm_on = bool(_MOUSE_MODE_ACTIVE)
                mm_seq = int(_MOUSE_MODE_SEQ)
                shell_metrics = dict(_SHELL_METRICS) if _SHELL_METRICS else None
                osd_rem_ms = max(0, int((_OSD_BANNER_UNTIL - time.monotonic()) * 1000.0)) if _OSD_BANNER_TEXT else 0
                osd_obj = {"text": _OSD_BANNER_TEXT, "expiresInMs": osd_rem_ms} if osd_rem_ms > 0 else None
            focused_tgt = _get_focused_launched_target(True) if _has_active_launch_session() else None
            try:
                _ui_cfg = (load_config().get("ui") or {})
                gside = str(_ui_cfg.get("guideSide") or "right").strip().lower()
                ui_scale_pref = str(_ui_cfg.get("uiScale") or "auto").strip().lower()
                guide_scale_pref = "0.55"
                guide_width_pref = _clamp_guide_width(_ui_cfg.get("guideWidth"))
            except Exception:
                gside = "right"
                ui_scale_pref = "auto"
                guide_scale_pref = "0.55"
                guide_width_pref = GUIDE_DEFAULT_WIDTH_PX
            return self._json(200, {
                "ok": True,
                "running": _has_active_launch_session(),
                "bridgeMode": bmode,
                "title": btitle,
                "launchPhase": bphase,
                "guideToggleSeq": gseq,
                "guideOpen": gopen,
                "evdevKeyboardActive": bool(_BRIDGE_STATE.get("evdevKeyboardActive")),
                "guideSide": "left" if gside == "left" else "right",
                "uiScale": ui_scale_pref or "auto",
                "guideScale": guide_scale_pref,
                "guideWidth": guide_width_pref,
                "shellMetrics": shell_metrics,
                "nativeGuideLayer": _effective_native_guide_layer(),
                "osdBanner": osd_obj,
                "mouseModeActive": mm_on,
                "mouseModeSeq": mm_seq,
                "canExitFocused": bool(focused_tgt),
                "focusedTitle": (focused_tgt.get("title") if focused_tgt else ""),
            })

        if path == "/api/steam/config-status":
            return self._json(200, {"ok": True, **_inspect_steam_silent_config(lib.root)})
        if path == "/api/steamcmd/status":
            return self._json(200, {"ok": True, **_get_steamcmd_status(lib.root)})
        if path == "/api/system/vpn-scan-downloads":
            return self._json(200, {"ok": True, "files": _scan_downloads_for_vpn_confs()})

        if path == "/api/system/volume":
            cur_v = get_system_volume()
            return self._json(200, {
                "ok": True,
                "volume": cur_v,
                "volumePct": int(round(cur_v * 100)),
                "volumeSeq": get_volume_event_seq(),
                "muted": get_system_mute(),
            })
        if path == "/api/system/app-audio":
            return self._json(200, {"ok": True, "streams": _list_app_audio_streams()})
        if path == "/api/system/performance":
            return self._json(200, _read_performance_telemetry())
        if path == "/api/system/proton-tools":
            cfg = load_config()
            pt_map = cfg.get("proton_tools") if isinstance(cfg.get("proton_tools"), dict) else {}
            return self._json(200, {"ok": True, "tools": _list_proton_tools(lib.root), "assigned": pt_map})
        if path == "/api/system/quick-status":
            return self._json(200, {"ok": True, **_quick_controls_status()})

        if path == "/api/desktop/boot-health":
            return self._json(200, {"ok": True, "version": VERSION, "pid": os.getpid()})
        if path == "/api/desktop/rollback/status":
            return self._json(200, {"ok": True, **_resolve_install_info()})
        if path == "/api/desktop/ui-mode":
            return self._json(200, _desktop_ui_mode_info())
        if path == "/api/desktop/session":
            return self._json(200, _desktop_session_info())
        if path == "/api/desktop/update/config":
            return self._json(200, {"ok": True, **_get_update_repo()})
        if path == "/api/desktop/update/check":
            return self._json(200, _desktop_check_update())
        if path == "/api/desktop/update/status":
            return self._json(200, _desktop_update_status())
        if path == "/api/desktop/displays":
            return self._json(200, _desktop_list_displays())
        if path == "/api/desktop/network":
            return self._json(200, _desktop_network_status())
        if path == "/api/desktop/bluetooth":
            return self._json(200, _desktop_bluetooth_status())
        if path == "/api/desktop/audio-devices":
            return self._json(200, _desktop_audio_devices())
        if path == "/api/desktop/storage":
            return self._json(200, {"ok": True, "drives": _desktop_storage_list()})
        if path == "/api/desktop/power-profile":
            return self._json(200, {"ok": True, "profile": _desktop_power_profile()})
        if path == "/api/desktop/notifications":
            with _DE_NOTIF_LOCK:
                notifs = list(_DE_NOTIFICATIONS)
            return self._json(200, {"ok": True, "notifications": notifs, "unread": sum(1 for n in notifs if not n.get("read"))})
        if path == "/api/desktop/windows":
            return self._json(200, {"ok": True, "windows": _desktop_windows_list()})

        if path == "/api/system/tasks":
            lib_items, _ = lib.get()
            tasks = _list_running_tasks(lib_items)
            return self._json(200, {"ok": True, "tasks": tasks})
        if path == "/api/system/scanner":
            return self._json(200, {"ok": True, "apps": scan_native_linux_apps(load_config())})
        if path in ("/api/gamepad-state", "/api/gamepad-live"):
            with _active_lock:
                snap = dict(_LIVE_PAD_STATE)
                snap["axes"] = list(snap.get("axes") or [0.0, 0.0, 0.0, 0.0])
                snap["buttons"] = list(snap.get("buttons") or [0.0] * 32)
            return self._json(200, {"ok": True, **snap})
        if path == "/api/input/state":
            return self._json(200, _INPUT_SERVICE_BRIDGE.state_snapshot())
        if path == "/api/input/stream":
            qs = parse_qs(parsed.query)
            role = (qs.get("role") or ["launcher"])[0]
            cid, q = _INPUT_SERVICE_BRIDGE.register_sse(role=role)
            try:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
                self.send_header("Connection", "keep-alive")
                self.send_header("X-Accel-Buffering", "no")
                self.end_headers()
                # Initial 2KB SSE comment padding flushes libsoup3/WebKitGTK stream buffers immediately
                self.wfile.write((":" + (" " * 2048) + "\n\n").encode("utf-8"))
                init_frame = "event: state\ndata: %s\n\n" % json.dumps(_INPUT_SERVICE_BRIDGE.state_snapshot(), separators=(",", ":"))
                self.wfile.write(init_frame.encode("utf-8"))
                self.wfile.flush()
                while True:
                    try:
                        item = q.get(timeout=_INPUT_SERVICE_BRIDGE.HEARTBEAT_INTERVAL_S)
                        ev_name = str(item.get("event") or "message")
                        if ev_name == "__close__":
                            break
                        ev_json = json.dumps(item.get("data"), separators=(",", ":"))
                        chunk = f"event: {ev_name}\ndata: {ev_json}\n\n".encode("utf-8")
                    except queue.Empty:
                        hb_json = json.dumps({"ts": time.time(), "connected": _INPUT_SERVICE_BRIDGE.connected}, separators=(",", ":"))
                        chunk = f"event: heartbeat\ndata: {hb_json}\n\n".encode("utf-8")
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass
            finally:
                _INPUT_SERVICE_BRIDGE.unregister_sse(cid)
            return
        if path == "/api/gamepad/diagnostics":
            return self._json(200, {"ok": True, **_collect_gamepad_diagnostics()})
        if path == "/api/storefronts/oauth/status":
            with _active_lock:
                ost = dict(_OAUTH_STATE)
            payload = {"ok": True, **ost}
            if ost.get("status") == "done":
                st_now = get_storefronts_status(lib.root)
                payload["status"] = st_now
                payload["oauthStatus"] = ost.get("status")
                for k, v in st_now.items():
                    if k != "status":
                        payload[k] = v
            else:
                payload["oauthStatus"] = ost.get("status")
            return self._json(200, payload)
        if path == "/api/storefronts/status":
            sf_st = get_storefronts_status(lib.root)
            sf_st["steamcmdAvailable"] = bool(_find_steamcmd_bin())
            sf_st["steamcmdUser"] = _find_steamcmd_login_user(lib.root) or ""
            return self._json(200, {"ok": True, **sf_st})
        if path == "/api/hidden":
            cfg = load_config()
            return self._json(200, {"ok": True, "hidden": list(cfg.get("hidden", []) or [])})
        if path == "/api/cache/stats":
            cfg = load_config()
            file_count = 0
            total_bytes = 0
            if os.path.isdir(MEDIA_DIR):
                for cur, _, files in os.walk(MEDIA_DIR):
                    for fn in files:
                        fp = os.path.join(cur, fn)
                        try:
                            total_bytes += os.path.getsize(fp)
                            file_count += 1
                        except OSError:
                            pass
            mc = cfg.get("meta_cache") if isinstance(cfg.get("meta_cache"), dict) else {}
            msc = cfg.get("music_cache") if isinstance(cfg.get("music_cache"), dict) else {}
            return self._json(200, {
                "ok": True,
                "files": file_count,
                "totalBytes": total_bytes,
                "cachedInfoCount": sum(1 for v in mc.values() if isinstance(v, dict) and v),
                "cachedMusicCount": sum(1 for v in msc.values() if isinstance(v, dict) and v.get("status") == "ok"),
            })
        if path == "/api/config":
            cfg = load_config()
            safe_cfg = dict(cfg)
            if safe_cfg.get("steamgriddb_api_key"):
                safe_cfg["steamgriddb_api_key"] = ""
            return self._json(200, {"ok": True, "ui": cfg.get("ui", {}), "config": safe_cfg, "sgdb": _sgdb_key_status(cfg)})
        if path == "/api/config/security-status":
            return self._json(200, {"ok": True, **_get_security_status(load_config())})
        if path == "/api/input/self-check":
            return self._json(200, _run_input_self_check())
        if path == "/api/config/backups":
            return self._json(200, _list_config_backups())
        if path == "/api/config/export":
            cfg = load_config()
            return self._send(
                200,
                json.dumps(cfg, indent=2).encode(),
                "application/json",
                headers={"Content-Disposition": 'attachment; filename="buildslate-de-config.json"'},
            )
        if path == "/api/places":
            return self._json(200, {"places": detect_places()})
        if path == "/api/fonts":
            return self._json(200, {"fonts": scan_fonts()})
        if path == "/api/browse":
            qs = parse_qs(parsed.query)
            p = (qs.get("path") or [""])[0]
            mode = (qs.get("mode") or ["exec"])[0]
            try:
                return self._json(200, browse(p, mode))
            except ValueError as e:
                return self._json(400, {"error": str(e)})
        if path == "/api/local-file":
            p = (parse_qs(parsed.query).get("path") or [""])[0]
            if not p or not os.path.isabs(p):
                return self._send(400, b"bad path")
            rp = os.path.realpath(p)
            ext = os.path.splitext(rp)[1].lower().lstrip(".")
            if ext not in SAFE_LOCAL_EXT or not os.path.isfile(rp):
                return self._send(404, b"not found")
            return self._file(rp)

        if path == "/api/sgdb/key":
            return self._json(200, {"ok": True, **_sgdb_key_status(load_config())})

        if path == "/api/sgdb/search":
            q = (parse_qs(parsed.query).get("q") or [""])[0]
            cfg = load_config()
            if not get_sgdb_key(cfg):
                return self._json(400, {"ok": False, "needsSgdbKey": True, "results": [], "error": SGDB_NO_KEY_ERROR})
            return self._json(200, {"ok": True, "results": sgdb_search(q, cfg)})

        if path == "/api/sgdb/assets":
            qs = parse_qs(parsed.query)
            gid = (qs.get("gameId") or ["0"])[0]
            kind = (qs.get("kind") or ["grid"])[0]
            types = (qs.get("types") or ["all"])[0]
            dims = (qs.get("dimensions") or [""])[0]
            if not gid.isdigit():
                return self._json(400, {"error": "Invalid SteamGridDB gameId"})
            cfg = load_config()
            if not get_sgdb_key(cfg):
                return self._json(400, {"ok": False, "needsSgdbKey": True, "assets": [], "error": SGDB_NO_KEY_ERROR})
            return self._json(200, {"ok": True, "assets": sgdb_assets(int(gid), kind, cfg, types=types, dimensions=dims)})

        if path == "/api/theme/auto":
            item_id = (parse_qs(parsed.query).get("id") or [""])[0]
            it = lib.by_id(item_id)
            if not it:
                return self._json(404, {"error": "Item not found"})
            cfg = load_config()
            theme = resolve_theme_music(it, cfg)
            return self._json(200, {"ok": True, "theme": theme})

        if path == "/api/theme/search":
            qs = parse_qs(parsed.query)
            item_id = (qs.get("id") or [""])[0]
            q = (qs.get("q") or [""])[0].strip()
            src_filter = (qs.get("source") or ["all"])[0].strip().lower()
            it = lib.by_id(item_id) if item_id else None
            cfg = load_config()
            if not q and it:
                q = it.get("title") or ""
            res = resolve_theme_music(it or {"id": "search", "title": q}, cfg, custom_query=q, source_filter=src_filter)
            return self._json(200, {"ok": True, "candidates": res.get("candidates") or []})

        if path == "/api/theme/detect-silence":
            qs = parse_qs(parsed.query)
            item_id = (qs.get("id") or [""])[0].strip()
            cfg = load_config()
            mc = cfg.get("music_cache") if isinstance(cfg.get("music_cache"), dict) else {}
            entry = mc.get(item_id) if isinstance(mc.get(item_id), dict) else {}
            local_path = str(entry.get("localPath") or "").strip()
            if not local_path or not os.path.isfile(local_path):
                ov = cfg.get("media_overrides") if isinstance(cfg.get("media_overrides"), dict) else {}
                cand_p = str((ov.get(item_id) or {}).get("music") or "")
                if os.path.isabs(cand_p) and os.path.isfile(cand_p):
                    local_path = cand_p
            trim_sec = 0.0
            detected = False
            if local_path and os.path.isfile(local_path) and shutil.which("ffmpeg"):
                try:
                    r = subprocess.run(
                        ["ffmpeg", "-hide_banner", "-i", local_path, "-t", "25", "-af", "silencedetect=noise=-42dB:d=0.15", "-f", "null", "-"],
                        capture_output=True,
                        text=True,
                        timeout=8,
                    )
                    err_out = r.stderr or ""
                    ms = re.search(r"silence_start:\s*([0-9.]+)", err_out)
                    me = re.search(r"silence_end:\s*([0-9.]+)", err_out)
                    if ms and me and float(ms.group(1)) <= 0.18:
                        trim_sec = round(max(0.0, min(20.0, float(me.group(1)) - 0.05)), 2)
                        detected = True
                except Exception:
                    pass
            return self._json(200, {"ok": True, "id": item_id, "trimStartSec": trim_sec, "detected": detected})

        if path == "/api/fix-match/search":
            qs = parse_qs(parsed.query)
            q = (qs.get("q") or [""])[0].strip()
            if not q:
                return self._json(200, {"ok": True, "matches": []})
            cfg = load_config()
            matches = []
            used_sgdb = set()
            steam_items = []
            try:
                sr = _http_get_json("https://store.steampowered.com/api/storesearch/?term=%s&l=english&cc=us" % urllib.parse.quote(q), timeout=6)
                steam_items = sr.get("items") or []
            except Exception:
                pass
            sgdb_items = sgdb_search(q, cfg)
            norm = lambda s: re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()
            for st in steam_items[:12]:
                title = str(st.get("name") or "").strip()
                aid = int(st.get("id") or 0) or None
                if not title:
                    continue
                sg = next((s for s in sgdb_items if norm(s.get("name")) == norm(title)), None)
                if sg:
                    used_sgdb.add(sg["id"])
                matches.append({
                    "title": title,
                    "steamAppId": aid,
                    "sgdbId": sg["id"] if sg else None,
                    "releaseDate": "",
                    "source": "Steam + SGDB" if sg else "Steam Store",
                })
            for sg in sgdb_items[:14]:
                if sg["id"] in used_sgdb:
                    continue
                rd = sg.get("release_date")
                rel = str(time.gmtime(int(rd)).tm_year) if rd else ""
                matches.append({
                    "title": sg["name"],
                    "steamAppId": None,
                    "sgdbId": sg["id"],
                    "releaseDate": rel,
                    "source": "SteamGridDB",
                })
            return self._json(200, {"ok": True, "matches": matches[:20]})

        if path == "/api/registry/warmup-status":
            return self._json(200, {
                "ok": True,
                **_get_flathub_warmup_status(),
                "storefront": _get_storefront_warmup_status(),
                "inputService": _get_input_repair_status(),
            })

        if path == "/api/storefronts/install-status":
            return self._json(200, {"ok": True, **_get_sf_install_snapshot()})

        if path == "/api/storefronts/steam-libraries":
            return self._json(200, {"ok": True, "libraries": list_steam_install_libraries(lib.root)})

        if path == "/api/registry/catalog":
            qs = parse_qs(parsed.query)
            q_str = (qs.get("q") or [""])[0].strip()
            sort_mode = (qs.get("sort") or ["popular"])[0].strip().lower()
            lib_items, _ = lib.get()
            cfg = load_config()
            plat = "win32" if sys.platform.startswith("win") else "linux"
            live_entries = fetch_flathub_live_catalog(q_str)
            seen_fids = set()
            merged_entries = []
            for entry in list(CURATED_REGISTRY_CATALOG) + list(live_entries):
                fid = entry.get("flatpakId") or entry.get("id")
                if fid in seen_fids:
                    continue
                seen_fids.add(fid)
                merged_entries.append(entry)
            out = []
            for entry in merged_entries:
                eid = entry["id"]
                inst_id = _find_registry_installed_entry(entry, lib_items, cfg)
                job = _REGISTRY_JOBS.get(eid)
                out.append({
                    **entry,
                    "icon": _resolve_registry_icon(entry),
                    "supported": plat in entry.get("platforms", []),
                    "method": "flatpak" if entry.get("flatpakId") else "web",
                    "packageRef": entry.get("flatpakId") or entry.get("webUrl") or eid,
                    "installed": bool(inst_id or (job and job.get("status") == "installed")),
                    "libraryId": inst_id,
                    "job": job,
                })
            if sort_mode == "az":
                out.sort(key=lambda e: str(e.get("title") or "").lower())
            elif sort_mode == "updated":
                out.sort(key=lambda e: (-int(e.get("updatedAt") or 0), str(e.get("title") or "").lower()))
            elif sort_mode == "category":
                out.sort(key=lambda e: (str(e.get("discoverGroup") or "zzz").lower(), str(e.get("title") or "").lower()))
            return self._json(200, {"ok": True, "platform": plat, "liveCount": len(live_entries), "items": out})

        if path == "/api/registry/status":
            eid = (parse_qs(parsed.query).get("id") or [""])[0].strip()
            if eid:
                return self._json(200, {"ok": True, "job": _REGISTRY_JOBS.get(eid) or {"id": eid, "status": "idle", "progress": 0, "message": ""}})
            return self._json(200, {"ok": True, "jobs": _REGISTRY_JOBS})

        if path == "/api/registry/info":
            qs = parse_qs(parsed.query)
            eid = (qs.get("id") or [""])[0].strip()
            fid = (qs.get("flatpakId") or [""])[0].strip()
            entry = next((e for e in CURATED_REGISTRY_CATALOG if e["id"] == eid), None) or _DYNAMIC_REGISTRY_MAP.get(eid)
            if not fid and entry:
                fid = str(entry.get("flatpakId") or "")
            info = {
                "id": eid or (entry and entry.get("id")) or "",
                "title": (entry and entry.get("title")) or fid or eid,
                "description": (entry and entry.get("description")) or "",
                "longDescription": (entry and entry.get("description")) or "",
                "method": "flatpak" if fid else "web",
                "packageRef": fid or (entry and entry.get("webUrl")) or "",
                "icon": (entry and entry.get("icon")) or "",
                "version": "",
                "developer": "",
                "license": "",
                "installedSize": 0,
                "downloadSize": 0,
                "screenshots": [],
            }
            if fid:
                try:
                    data = _http_get_json("https://flathub.org/api/v2/appstream/" + urllib.parse.quote(fid), timeout=4)
                    if isinstance(data, dict):
                        if data.get("name"):
                            info["title"] = str(data["name"])
                        if data.get("summary"):
                            info["description"] = str(data["summary"])
                        if data.get("description"):
                            info["longDescription"] = _strip_html(str(data["description"])) or info["description"]
                        if data.get("icon"):
                            info["icon"] = str(data["icon"])
                        if data.get("developer_name"):
                            info["developer"] = str(data["developer_name"])
                        if data.get("project_license"):
                            info["license"] = str(data["project_license"])
                        rels = data.get("releases") or []
                        if rels and isinstance(rels[0], dict) and rels[0].get("version"):
                            info["version"] = str(rels[0]["version"])
                        bundle = data.get("bundle") if isinstance(data.get("bundle"), dict) else {}
                        info["installedSize"] = int(bundle.get("installed_size") or data.get("installed_size") or 0)
                        info["downloadSize"] = int(bundle.get("download_size") or data.get("download_size") or 0)
                        shots = []
                        for s in (data.get("screenshots") or [])[:4]:
                            if isinstance(s, dict):
                                sizes = s.get("sizes") or []
                                src = (sizes[0].get("src") if sizes and isinstance(sizes[0], dict) else None) or s.get("preview_url") or ""
                                if isinstance(src, str) and src.startswith("http"):
                                    shots.append(src)
                        info["screenshots"] = shots
                except Exception:
                    pass
            return self._json(200, {"ok": True, "info": info})

        if path == "/api/theme/proxy":
            raw_url = (parse_qs(parsed.query).get("url") or [""])[0]
            parsed_u = urlparse(raw_url)
            if parsed_u.scheme not in ("http", "https"):
                return self._send(400, b"bad url")
            try:
                hdrs = {"User-Agent": "CouchLauncher/" + VERSION}
                if self.headers.get("Range"):
                    hdrs["Range"] = self.headers["Range"]
                r = urllib.request.Request(raw_url, headers=hdrs)
                with urllib.request.urlopen(r, timeout=15) as resp:
                    self.send_response(resp.status)
                    for hk in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"):
                        hv = resp.headers.get(hk)
                        if hv:
                            self.send_header(hk, hv)
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as e:
                return self._json(502, {"error": str(e)})
            return

        if path == "/api/game-info":
            qs = parse_qs(parsed.query)
            item_id = (qs.get("id") or [""])[0]
            it = lib.by_id(item_id)
            cfg = load_config()
            if not it:
                sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
                cat = sf.get("catalog") if isinstance(sf.get("catalog"), list) else []
                c_hit = next((c for c in cat if isinstance(c, dict) and str(c.get("id")) == item_id), None)
                q_title = (qs.get("title") or [""])[0].strip()
                q_appid_s = (qs.get("appid") or [""])[0].strip()
                aid = int(q_appid_s) if q_appid_s.isdigit() else (int(c_hit.get("appid") or 0) if c_hit else 0)
                if not aid and item_id.startswith("steam-") and item_id[6:].isdigit():
                    aid = int(item_id[6:])
                if c_hit or aid > 0 or q_title:
                    it = {
                        "id": item_id,
                        "title": (c_hit and c_hit.get("title")) or q_title or ("Steam App " + str(aid)),
                        "type": (c_hit and c_hit.get("type")) or "game",
                        "source": (c_hit and c_hit.get("source")) or ("Steam" if aid else "Storefront"),
                        "_appid": aid or None,
                        "installed": False,
                    }
            if not it:
                return self._json(404, {"error": "Item not found"})
            info_data = fetch_online_game_info(it, cfg)
            if lib.by_id(item_id):
                lib.get(force=True)
                updated = next((g for g in lib.public()["games"] if g["id"] == item_id), None)
            else:
                updated = None
            return self._json(200, {"ok": True, "info": info_data, "item": updated})

        m = re.match(r"^/art/([A-Za-z0-9_.:-]+)/(grid|hero|logo|video|music)$", path)
        if m:
            it = lib.by_id(m.group(1), include_catalog=True)
            f = it and it["_files"].get(m.group(2))
            if f and os.path.isfile(f):
                return self._file(f)
        return self._send(404, b"not found")

    def do_POST(self):
        if not self._local_only():
            return self._send(403, b"forbidden")
        parsed = urlparse(self.path)
        path = parsed.path
        lib = self.server.library

        if not self._has_valid_header_token():
            return self._reject_missing_token()

        if path == "/api/auth/session-cookie":
            return self._send(
                200,
                json.dumps({"ok": True}).encode(),
                "application/json",
                headers={"Set-Cookie": self._session_cookie_header()},
            )

        if path == "/api/auth/mint-nonce":
            return self._json(200, {"ok": True, "nonce": _mint_launch_nonce(30.0)})

        if path == "/api/upload-splash":
            qs = parse_qs(parsed.query)
            kind = "audio" if (qs.get("kind") or ["video"])[0] == "audio" else "video"
            orig_name = (qs.get("filename") or [("splash.mp3" if kind == "audio" else "splash.webm")])[0]
            raw_ext = os.path.splitext(orig_name)[1].lower()
            allowed_vid = {".webm", ".mp4", ".mkv", ".mov", ".gif"}
            allowed_aud = {".mp3", ".wav", ".ogg", ".opus", ".m4a", ".flac"}
            ext = raw_ext if raw_ext in (allowed_aud if kind == "audio" else allowed_vid) else (".mp3" if kind == "audio" else ".webm")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self._json(400, {"error": "bad Content-Length"})
            if length <= 0 or length > 45 * 1024 * 1024:
                return self._json(400, {"error": "Upload must be 1 byte to 45 MB"})
            data = self.rfile.read(length)
            os.makedirs(MEDIA_DIR, exist_ok=True)
            digest = hashlib.sha256(data).hexdigest()[:16]
            fname = "splash-%s-%s%s" % (kind, digest, ext)
            target = os.path.join(MEDIA_DIR, fname)
            with open(target, "wb") as f:
                f.write(data)
            url = "/api/local-file?path=" + urllib.parse.quote(target)
            return self._json(200, {"ok": True, "url": url, "path": target, "name": orig_name})

        json_limit = 20 * 1024 * 1024 if path in ("/api/set-item-media", "/api/system/install-app") else 1048576
        req = self._read_json(max_bytes=json_limit)
        if req is None:
            return self._json(400, {"error": "bad request"})

        if path == "/api/launch":
            req_id = str(req.get("id", "")).strip()
            it = lib.by_id(req_id)
            if not it and req_id:
                st_sf = get_storefronts_status(lib.root)
                cat_hit = next((c for c in (st_sf.get("catalog") or []) if isinstance(c, dict) and str(c.get("id") or "") == req_id), None)
                if cat_hit:
                    it = {
                        "id": cat_hit["id"],
                        "title": cat_hit.get("title") or req_id,
                        "type": cat_hit.get("type") or "app",
                        "source": cat_hit.get("source") or "Storefront",
                        "_kind": "storefront",
                        "_runner": cat_hit.get("runner") or "steam",
                        "_uri": cat_hit.get("launchUri") or cat_hit.get("uri") or "",
                        "_url": cat_hit.get("launchUrl") or "",
                        "_cloudProfile": cat_hit.get("cloudProfile") or "",
                        "_storeApp": cat_hit.get("storeApp") or "",
                        "_appid": cat_hit.get("appid") or "",
                        "_psHost": cat_hit.get("psHost") or "",
                        "_psNickname": cat_hit.get("psNickname") or "",
                    }
            if not it:
                return self._json(404, {"error": "Not in your library"})
            bmode = str(req.get("bridgeMode") or "")
            ok, msg = launch_item(it, bridge_mode=bmode)
            return self._json(200 if ok else 500, {
                "ok": ok,
                "error": None if ok else msg,
                "focusedExisting": bool(ok and msg == "focused"),
            })

        if path == "/api/system/volume":
            vol = req.get("volume")
            if vol is not None:
                set_system_volume(vol)
            cur_v = get_system_volume()
            return self._json(200, {
                "ok": True,
                "volume": cur_v,
                "volumePct": int(round(cur_v * 100)),
                "volumeSeq": get_volume_event_seq(),
                "muted": get_system_mute(),
            })

        if path == "/api/system/app-audio":
            ok, msg = _set_app_audio_stream(req.get("id"), volume=req.get("volume"), muted=req.get("muted"))
            return self._json(200 if ok else 400, {"ok": ok, "message": msg, "streams": _list_app_audio_streams()})

        if path == "/api/system/performance-config":
            def upd_perf(d):
                u = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                ph = u.get("performanceHud") if isinstance(u.get("performanceHud"), dict) else {}
                if "enabled" in req:
                    ph["enabled"] = bool(req.get("enabled"))
                if "hudEnabled" in req:
                    ph["enabled"] = bool(req.get("hudEnabled"))
                if "mangohud" in req:
                    ph["mangohud"] = bool(req.get("mangohud"))
                if "mangohudEnabled" in req:
                    ph["mangohud"] = bool(req.get("mangohudEnabled"))
                if req.get("position") in ("top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"):
                    ph["position"] = req["position"]
                if req.get("level") in ("fps", "minimal", "compact", "detailed"):
                    ph["level"] = "fps" if req["level"] == "minimal" else req["level"]
                u["performanceHud"] = ph
                d["ui"] = u
            update_user_config(upd_perf)
            _sync_mangohud_config_files()
            _sync_native_overlay_host(force_wake=True)
            return self._json(200, _read_performance_telemetry())

        if path == "/api/system/power":
            pact = str(req.get("action") or "").strip().lower()
            if pact in ("logout", "switch_session", "switch_desktop", "shutdown", "reboot", "hibernate") and req.get("confirmed") is not True:
                return self._json(400, {"ok": False, "requiresConfirm": True, "error": "Confirmation required for " + pact})
            ok, msg = _perform_power_action(pact, target_session=req.get("session") or "plasma")
            return self._json(200 if ok else 400, {"ok": ok, "message": msg, "error": None if ok else msg})

        if path == "/api/desktop/session-config":
            patch = {}
            if "preferredCompositor" in req:
                patch["compositor"] = str(req.get("preferredCompositor") or "auto")
            if "preferredShell" in req:
                patch["shell"] = str(req.get("preferredShell") or "auto")
            sconf = _de_write_session_conf(patch)
            def save_de(d):
                de = d.get("desktop_env") if isinstance(d.get("desktop_env"), dict) else {}
                if "autoSleepMinutes" in req:
                    de["autoSleepMinutes"] = max(0, min(240, int(req.get("autoSleepMinutes") or 0)))
                if isinstance(req.get("lockPin"), str):
                    de["lockPin"] = re.sub(r"[^0-9A-Za-z]", "", req["lockPin"])[:12]
                d["desktop_env"] = de
            update_user_config(save_de)
            _de_push_notification("BuildSlateDE", "Session Preferences Saved", "Compositor: %s · Shell: %s" % (sconf.get("compositor"), sconf.get("shell")))
            return self._json(200, _desktop_session_info())

        if path == "/api/desktop/unlock":
            de_cfg = (load_config().get("desktop_env") or {})
            saved_pin = str(de_cfg.get("lockPin") or "").strip()
            if saved_pin and str(req.get("pin") or "").strip() != saved_pin:
                return self._json(401, {"ok": False, "error": "Incorrect PIN"})
            return self._json(200, {"ok": True})

        if path == "/api/desktop/boot-ok":
            if os.environ.get("BUILDSLATE_DE_RECOVERY_BOOT") != "1":
                _clear_pending_update_marker()
            return self._json(200, {"ok": True, "version": VERSION})
        if path == "/api/desktop/rollback":
            code, payload = _desktop_apply_rollback(req)
            return self._json(code, payload)
        if path == "/api/desktop/ui-mode":
            code, payload = _desktop_set_ui_mode(req)
            return self._json(code, payload)
        if path == "/api/desktop/displays":
            return self._json(200, _desktop_apply_display(req))
        if path == "/api/desktop/update/config":
            raw_repo = req.get("repo")
            if raw_repo is None:
                raw_repo = req.get("updateRepo")
            if raw_repo is None or not isinstance(raw_repo, str):
                return self._json(400, {"ok": False, "error": "repo must be a string"})
            cleaned = raw_repo.strip()
            if not cleaned or cleaned.lower() in ("default", "reset"):
                norm_repo = ""
            else:
                try:
                    norm_repo = _normalize_github_repo(cleaned)
                except ValueError as e:
                    return self._json(400, {"ok": False, "error": str(e)})
            def _save_update_repo(d):
                de = d.get("desktop_env")
                if not isinstance(de, dict):
                    de = {}
                if norm_repo and norm_repo.lower() != DEFAULT_UPDATE_REPO.lower():
                    de["updateRepo"] = norm_repo
                else:
                    de.pop("updateRepo", None)
                d["desktop_env"] = de
            try:
                update_user_config(_save_update_repo)
            except (ValueError, OSError) as e:
                return self._json(500, {"ok": False, "error": str(e)})
            info = _get_update_repo()
            with _DE_UPDATE_LOCK:
                if not _DE_UPDATE_STATE.get("running"):
                    _DE_UPDATE_STATE["stage"] = "idle"
                    _DE_UPDATE_STATE["message"] = ""
                    _DE_UPDATE_STATE["error"] = ""
            msg = (
                "Update repository set to %s." % info["repo"]
                if info["isCustom"]
                else "Update repository reset to default (%s)." % info["repo"]
            )
            log("[update-config]", msg)
            return self._json(200, {"ok": True, "message": msg, **info})
        if path == "/api/desktop/update/apply":
            return self._json(200, _desktop_apply_update(req))
        if path == "/api/desktop/update/cancel":
            return self._json(200, _desktop_cancel_update())

        if path == "/api/desktop/network/wifi-toggle":
            if shutil.which("nmcli"):
                st = _desktop_network_status()
                nxt = bool(req["enabled"]) if isinstance(req.get("enabled"), bool) else (not st["wifiEnabled"])
                subprocess.run(["nmcli", "radio", "wifi", "on" if nxt else "off"], capture_output=True, timeout=6)
            return self._json(200, _desktop_network_status())

        if path == "/api/desktop/network/wifi-connect":
            ssid = re.sub(r"[\r\n\0]", "", str(req.get("ssid") or "")).strip()[:64]
            pw = str(req.get("password") or "")
            if not ssid:
                return self._json(400, {"ok": False, "error": "Missing Wi-Fi SSID"})
            if shutil.which("nmcli"):
                cmd = ["nmcli", "dev", "wifi", "connect", ssid]
                if pw:
                    cmd += ["password", pw]
                r = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
                if r.returncode != 0:
                    return self._json(400, {"ok": False, "error": (r.stderr or r.stdout or "Wi-Fi connect failed").strip()})
            _de_push_notification("Network", "Wi-Fi Connected", "Connected to %s" % ssid)
            return self._json(200, {"ok": True, "message": "Connected to " + ssid, **_desktop_network_status()})

        if path == "/api/desktop/network/wifi-disconnect":
            if shutil.which("nmcli"):
                st = _desktop_network_status()
                if st.get("activeSsid"):
                    subprocess.run(["nmcli", "con", "down", "id", st["activeSsid"]], capture_output=True, timeout=8)
            return self._json(200, {"ok": True, "message": "Disconnected from Wi-Fi", **_desktop_network_status()})

        if path == "/api/desktop/bluetooth/action":
            act = str(req.get("action") or "").strip().lower()
            mac = str(req.get("mac") or "").strip()
            if shutil.which("bluetoothctl"):
                if act == "power":
                    st = _desktop_bluetooth_status()
                    nxt = bool(req["enabled"]) if isinstance(req.get("enabled"), bool) else (not st["powered"])
                    subprocess.run(["bluetoothctl", "power", "on" if nxt else "off"], capture_output=True, timeout=5)
                elif act == "scan":
                    subprocess.Popen(["bluetoothctl", "--timeout", "8", "scan", "on"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                elif re.match(r"^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$", mac):
                    if act in ("connect", "pair"):
                        subprocess.run(["bluetoothctl", "pair", mac], capture_output=True, timeout=8)
                        subprocess.run(["bluetoothctl", "trust", mac], capture_output=True, timeout=5)
                        subprocess.run(["bluetoothctl", "connect", mac], capture_output=True, timeout=10)
                        _de_push_notification("Bluetooth", "Device Connected", mac)
                    elif act == "disconnect":
                        subprocess.run(["bluetoothctl", "disconnect", mac], capture_output=True, timeout=8)
                    elif act == "forget":
                        subprocess.run(["bluetoothctl", "remove", mac], capture_output=True, timeout=8)
            return self._json(200, _desktop_bluetooth_status())

        if path == "/api/desktop/audio-devices":
            if shutil.which("pactl"):
                dsink = str(req.get("defaultSink") or "").strip()
                dsrc = str(req.get("defaultSource") or "").strip()
                if dsink and re.match(r"^[A-Za-z0-9._:-]+$", dsink):
                    subprocess.run(["pactl", "set-default-sink", dsink], capture_output=True, timeout=4)
                if dsrc and re.match(r"^[A-Za-z0-9._:-]+$", dsrc):
                    subprocess.run(["pactl", "set-default-source", dsrc], capture_output=True, timeout=4)
            return self._json(200, _desktop_audio_devices())

        if path == "/api/desktop/storage/action":
            dev_id = re.sub(r"[^A-Za-z0-9_-]", "", str(req.get("id") or ""))
            act = str(req.get("action") or "").lower()
            if dev_id and shutil.which("udisksctl"):
                blk = "/dev/" + dev_id
                if act == "eject":
                    subprocess.run(["udisksctl", "unmount", "-b", blk], capture_output=True, timeout=10)
                    _de_push_notification("Storage", "Drive Ejected", blk)
                elif act == "mount":
                    subprocess.run(["udisksctl", "mount", "-b", blk], capture_output=True, timeout=10)
            return self._json(200, {"ok": True, "drives": _desktop_storage_list()})

        if path == "/api/desktop/power-profile":
            prof = str(req.get("profile") or "balanced").strip().lower()
            if prof in ("power-saver", "balanced", "performance") and shutil.which("powerprofilesctl"):
                subprocess.run(["powerprofilesctl", "set", prof], capture_output=True, timeout=4)
            return self._json(200, {"ok": True, "profile": _desktop_power_profile()})

        if path == "/api/desktop/notifications/mark-read":
            with _DE_NOTIF_LOCK:
                for n in _DE_NOTIFICATIONS:
                    n["read"] = True
                notifs = list(_DE_NOTIFICATIONS)
            return self._json(200, {"ok": True, "unread": 0, "notifications": notifs})

        if path == "/api/desktop/notifications/dismiss":
            nid = str(req.get("id") or "")
            with _DE_NOTIF_LOCK:
                _DE_NOTIFICATIONS[:] = [n for n in _DE_NOTIFICATIONS if n.get("id") != nid]
                notifs = list(_DE_NOTIFICATIONS)
            return self._json(200, {"ok": True, "notifications": notifs, "unread": sum(1 for n in notifs if not n.get("read"))})

        if path == "/api/desktop/notifications/clear":
            with _DE_NOTIF_LOCK:
                _DE_NOTIFICATIONS.clear()
            return self._json(200, {"ok": True, "notifications": [], "unread": 0})

        if path == "/api/desktop/notifications/test":
            created = _de_push_notification("BuildSlateDE", str(req.get("title") or "Desktop Notification Ready"), str(req.get("body") or "Linux notifications are active in BuildSlateDE."))
            with _DE_NOTIF_LOCK:
                notifs = list(_DE_NOTIFICATIONS)
            return self._json(200, {"ok": True, "notification": created, "notifications": notifs, "unread": sum(1 for n in notifs if not n.get("read"))})

        if path == "/api/desktop/windows/action":
            wid = str(req.get("id") or "")
            act = str(req.get("action") or "").lower()
            if act == "focus":
                _focus_running_task(item_id=wid, title=wid)
            elif act == "close":
                _terminate_running_task(item_id=wid, title=wid)
            return self._json(200, {"ok": True, "windows": _desktop_windows_list()})

        if path == "/api/desktop/shell-metrics":
            try:
                sw = max(320, min(16384, int(req.get("screenW") or 0)))
                sh = max(240, min(16384, int(req.get("screenH") or 0)))
                sc = round(max(0.5, min(1.5, float(req.get("scale") or 0.85))), 2)
                raw_dw = req.get("drawerWidthPx")
                if raw_dw is None:
                    try:
                        cfg_ui = (load_config().get("ui") or {})
                        dw = _clamp_guide_width(cfg_ui.get("guideWidth"))
                    except Exception:
                        dw = GUIDE_DEFAULT_WIDTH_PX
                else:
                    dw = int(raw_dw)
                dw = max(GUIDE_MIN_WIDTH_PX, min(int(round(sw * 0.95)), dw))
                with _active_lock:
                    _SHELL_METRICS.clear()
                    _SHELL_METRICS.update({"screenW": sw, "screenH": sh, "scale": sc, "drawerWidthPx": dw})
                _wake_native_overlay_host()
                return self._json(200, {"ok": True, "shellMetrics": dict(_SHELL_METRICS)})
            except Exception as e:
                return self._json(400, {"ok": False, "error": str(e)})

        if path == "/api/desktop/guide-scale":
            try:
                norm_gs = "0.55"

                def save_gs(d):
                    u = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                    u["guideScale"] = norm_gs
                    d["ui"] = u

                update_user_config(save_gs)
                _wake_native_overlay_host()
                return self._json(200, {"ok": True, "guideScale": norm_gs})
            except Exception as e:
                return self._json(400, {"ok": False, "error": str(e)})

        if path == "/api/desktop/guide-width":
            try:
                norm_gw = _clamp_guide_width(req.get("guideWidth"))

                def save_gw(d):
                    u = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                    u["guideWidth"] = norm_gw
                    d["ui"] = u

                update_user_config(save_gw)
                with _active_lock:
                    if _SHELL_METRICS:
                        sw_cur = int(_SHELL_METRICS.get("screenW") or 1920)
                        _SHELL_METRICS["drawerWidthPx"] = max(
                            GUIDE_MIN_WIDTH_PX,
                            min(int(round(sw_cur * 0.95)), norm_gw),
                        )
                _wake_native_overlay_host()
                return self._json(200, {"ok": True, "guideWidth": norm_gw})
            except Exception as e:
                return self._json(400, {"ok": False, "error": str(e)})

        if path == "/api/item/proton":
            iid = str(req.get("id") or "").strip()
            tool = str(req.get("tool") or "auto").strip() or "auto"
            if not iid:
                return self._json(400, {"ok": False, "error": "Missing item id"})
            it = lib.by_id(iid)
            aid = str(req.get("appid") or (it and it.get("_appid")) or "").strip()
            if not aid and iid.startswith("steam-") and iid[6:].isdigit():
                aid = iid[6:]
            def save_pt(d):
                pm = d.get("proton_tools") if isinstance(d.get("proton_tools"), dict) else {}
                if tool == "auto":
                    pm.pop(iid, None)
                else:
                    pm[iid] = tool
                d["proton_tools"] = pm
            update_user_config(save_pt)
            steam_written = _write_steam_compat_mapping(aid, tool, lib.root) if aid.isdigit() else False
            return self._json(200, {"ok": True, "id": iid, "tool": tool, "steamUpdated": steam_written})

        if path == "/api/system/quick-action":
            ok, msg, st = _perform_quick_action(req.get("action"), req)
            return self._json(200 if ok else 400, {"ok": ok, "message": msg, "error": None if ok else msg, **st})

        if path == "/api/system/mouse-mode":
            global _MOUSE_MODE_ACTIVE, _MOUSE_MODE_SEQ, _MOUSE_MODE_FORCE_SEQ
            next_on = bool(req.get("enabled") if "enabled" in req else req.get("active"))
            with _active_lock:
                _MOUSE_MODE_ACTIVE = next_on
                _MOUSE_MODE_SEQ += 1
                _MOUSE_MODE_FORCE_SEQ += 1
                seq_now = _MOUSE_MODE_SEQ
            if _INPUT_SERVICE_BRIDGE.connected:
                _INPUT_SERVICE_BRIDGE.set_mouse_mode(active=next_on)
            else:
                _show_desktop_mouse_osd(next_on)
            return self._json(200, {"ok": True, "enabled": next_on, "active": next_on, "seq": seq_now})

        if path == "/api/steam/apply-silent-config":
            ok_sc, msg_sc, files_sc = _apply_steam_silent_config(lib.root)
            return self._json(200 if ok_sc else 400, {"ok": ok_sc, "message": msg_sc, "files": files_sc, **_inspect_steam_silent_config(lib.root)})

        if path == "/api/steamcmd/install":
            ok_i, msg_i = _install_steamcmd_binary()
            return self._json(200 if ok_i else 500, {"ok": ok_i, "message": msg_i, **_get_steamcmd_status(lib.root)})

        if path == "/api/steamcmd/login":
            ok_l, logged_in, needs_guard, msg_l = _login_steamcmd_account(
                req.get("username"), req.get("password"), req.get("guardCode") or ""
            )
            return self._json(200 if ok_l else 400, {
                "ok": ok_l, "loggedIn": logged_in, "needsGuard": needs_guard, "message": msg_l,
                **_get_steamcmd_status(lib.root),
            })

        if path == "/api/system/surfshark-import":
            conf_path = os.path.expanduser(str(req.get("path") or "").strip())
            if not conf_path or not os.path.isfile(conf_path) or not conf_path.lower().endswith(".conf"):
                return self._json(400, {"ok": False, "error": "Please select a valid WireGuard .conf file."})
            if not shutil.which("nmcli"):
                return self._json(400, {"ok": False, "error": "NetworkManager (nmcli) is required to import WireGuard profiles."})
            r_imp = subprocess.run(["nmcli", "connection", "import", "type", "wireguard", "file", conf_path], capture_output=True, text=True, timeout=10)
            if r_imp.returncode == 0 and req.get("connect", True):
                prof_name = os.path.splitext(os.path.basename(conf_path))[0]
                subprocess.run(["nmcli", "connection", "up", prof_name], capture_output=True, text=True, timeout=8)
            st_vpn = _quick_controls_status()
            if r_imp.returncode == 0:
                return self._json(200, {"ok": True, "message": "Imported & connected WireGuard VPN profile!", **st_vpn})
            return self._json(400, {"ok": False, "error": (r_imp.stderr or r_imp.stdout or "Import failed").strip()[:180], **st_vpn})

        if path == "/api/system/guide-toggle":
            resume_game = bool(req.get("resumeGame", True))
            src = str(req.get("source") or "generic")
            next_open, focused_game = _trigger_global_guide_toggle(force_open=None, resume_game=resume_game, debounce_s=0.45, source=src)
            return self._json(200, {"ok": True, "open": next_open, "keepAbove": next_open, "focusedGame": focused_game})

        if path == "/api/system/guide-layer":
            open_flag = bool(req.get("open"))
            resume_game = bool(req.get("resumeGame", True))
            open_settings = bool(req.get("openSettings", False))
            next_open, focused_game = _trigger_global_guide_toggle(
                force_open=open_flag,
                resume_game=resume_game,
                debounce_s=0.0,
                open_settings=open_settings,
            )
            return self._json(200, {"ok": True, "open": next_open, "keepAbove": next_open, "focusedGame": focused_game})

        if path == "/api/system/focus":
            item_obj = lib.by_id(str(req.get("id") or "")) if req.get("id") else None
            toks = list(_match_tokens_for_item(item_obj)) if item_obj else None
            ok = _focus_window_by_query(title=req.get("title") or (item_obj and item_obj.get("title")) or "", pid=req.get("pid"), tokens=toks)
            if ok:
                _minimize_launcher_window()
            return self._json(200, {"ok": ok, "error": None if ok else "Window not found"})

        if path == "/api/system/terminate":
            tid = str(req.get("id") or "").strip()
            t_title = str(req.get("title") or "").strip()
            t_title_low = t_title.lower()
            t_pid = req.get("pid")
            item_obj = lib.by_id(tid) if tid else None
            if not item_obj and (t_title or req.get("path") or req.get("appid")):
                item_obj = {
                    "id": tid,
                    "title": t_title,
                    "path": str(req.get("path") or ""),
                    "_appid": str(req.get("appid") or ""),
                }
            if not t_title and item_obj:
                t_title = str(item_obj.get("title") or "").strip()
                t_title_low = t_title.lower()
            stopped = 0
            my_pid = os.getpid()
            parent_pid = os.getppid()
            browser_pids = set(_launcher_browser_pids())
            targeted_pids = set()
            match_tokens = _match_tokens_for_item(item_obj) if item_obj else set()
            if t_title:
                _add_candidate_tokens(match_tokens, t_title)

            with _active_lock:
                for e in list(_ACTIVE_RUNS):
                    ep = e.get("pid")
                    et = (e.get("title") or "").lower()
                    match = (
                        (not tid and not t_title_low and not t_pid)
                        or (tid and (str(ep) == tid or e.get("item_id") == tid or e.get("appid") == tid))
                        or (t_pid and str(ep) == str(t_pid))
                        or (t_title_low and (et == t_title_low or t_title_low in et or et in t_title_low))
                    )
                    if match:
                        if ep:
                            targeted_pids.add(int(ep))
                        _unregister_active_run(ep)
                if item_obj and item_obj.get("_appid"):
                    _PENDING_STEAM_APPIDS.pop(str(item_obj.get("_appid")), None)
                elif tid:
                    _PENDING_STEAM_APPIDS.pop(tid, None)

            if t_pid and str(t_pid).isdigit():
                targeted_pids.add(int(t_pid))
            elif tid.isdigit():
                targeted_pids.add(int(tid))

            matched_pids, flatpak_apps = _find_proc_pids_for_query(item=item_obj, tid=tid, t_title=t_title)
            for fapp in flatpak_apps:
                if shutil.which("flatpak"):
                    try:
                        r = subprocess.run(["flatpak", "kill", fapp], capture_output=True, timeout=3)
                        if r.returncode == 0:
                            stopped += 1
                    except Exception:
                        pass
            targeted_pids |= set(matched_pids)

            # KDE Wayland graceful/force window close via kdotool
            if shutil.which("kdotool") and (match_tokens or targeted_pids):
                for wid, wpid, _wname in _kdotool_find_windows(
                    tokens=list(match_tokens),
                    pids=list(targeted_pids),
                    exclude_pids=browser_pids | {my_pid, parent_pid},
                ):
                    try:
                        r = subprocess.run(["kdotool", "windowclose", wid], capture_output=True, timeout=2)
                        if r.returncode == 0:
                            stopped += 1
                    except Exception:
                        pass
                    if wpid and wpid not in (my_pid, parent_pid) and wpid not in browser_pids:
                        targeted_pids.add(wpid)

            # X11 window close via wmctrl
            if shutil.which("wmctrl") and (match_tokens or t_title_low):
                try:
                    r = subprocess.run(["wmctrl", "-lpx"], capture_output=True, text=True, timeout=2)
                    for ln in (r.stdout or "").splitlines():
                        parts = ln.split(None, 5)
                        if len(parts) < 6:
                            continue
                        wid, wpid_s, wclass, wtitle = parts[0], parts[2], parts[3].lower(), parts[5].strip()
                        if "couch launcher" in wtitle.lower():
                            continue
                        wpid = int(wpid_s) if wpid_s.isdigit() else 0
                        if wpid in browser_pids or wpid in (my_pid, parent_pid):
                            continue
                        wlow = wtitle.lower()
                        if (t_title_low and (t_title_low in wlow or t_title_low in wclass)) or any(tk in wlow or tk in wclass for tk in match_tokens):
                            subprocess.run(["wmctrl", "-ic", wid], capture_output=True, timeout=2)
                            if wpid > 0:
                                targeted_pids.add(wpid)
                            else:
                                stopped += 1
                except Exception:
                    pass

            if targeted_pids:
                targeted_pids |= _collect_descendant_pids(targeted_pids)
                protected_set = browser_pids | {my_pid, parent_pid}
                targeted_pids = {p for p in targeted_pids if not _is_protected_system_pid(p, protected_set)}

            killed_once = set()
            for pval in list(targeted_pids):
                if not pval or pval in killed_once or _is_protected_system_pid(pval, browser_pids | {my_pid, parent_pid}):
                    continue
                killed_once.add(pval)
                try:
                    os.kill(pval, signal.SIGTERM)
                    stopped += 1
                except Exception:
                    pass

            if targeted_pids:
                time.sleep(0.35)
                for pval in list(targeted_pids):
                    if _is_protected_system_pid(pval, browser_pids | {my_pid, parent_pid}):
                        continue
                    try:
                        os.kill(pval, 0)
                        os.kill(pval, signal.SIGKILL)
                        stopped += 1
                    except OSError:
                        pass

            if not _has_active_launch_session():
                _clear_launch_tracking(clear_steam=True)
            return self._json(200, {"ok": True, "stopped": stopped})

        if path == "/api/resume-launcher":
            _clear_launch_tracking(clear_steam=True)
            _INPUT_SERVICE_BRIDGE.reset_home_owner(reason="resume-launcher")
            return self._json(200, {"ok": True})

        if path == "/api/exit-running":
            mode = "all" if str(req.get("mode", "apps")) == "all" else "apps"
            focused_only = req.get("focusedOnly", True) is not False
            stopped = exit_focused_launched_target(mode) if focused_only else exit_running_items(mode)
            _INPUT_SERVICE_BRIDGE.sync_game_state(None)
            return self._json(200, {"ok": True, "stopped": stopped, "mode": mode, "focusedOnly": focused_only})

        if path == "/api/rescan":
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/config":
            ui = req.get("ui")
            if not isinstance(ui, dict):
                return self._json(400, {"error": "ui must be an object"})

            def save_ui(d):
                d["ui"] = ui

            try:
                update_user_config(save_ui)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            _INPUT_SERVICE_BRIDGE.sync_config_now(force=True)
            _wake_native_overlay_host()
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/config/import":
            imported = req.get("config")
            if not isinstance(imported, dict):
                return self._json(400, {"error": "Invalid config.json object"})

            def replace_cfg(d):
                for k in ("steam_autostart", "hidden", "apps", "custom_games", "media_overrides", "title_overrides", "description_overrides", "type_overrides", "input_bridge_overrides", "custom_playtime", "ui"):
                    if k in imported:
                        d[k] = imported[k]

            try:
                update_user_config(replace_cfg)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            _INPUT_SERVICE_BRIDGE.sync_config_now(force=True)
            lib.get(force=True)
            return self._json(200, {"ok": True, "library": lib.public()})

        if path == "/api/config/backups/create":
            try:
                load_config()
                with _cfg_lock:
                    created = _create_config_backup("manual", skip_if_identical=False)
                if not created:
                    return self._json(500, {"ok": False, "error": "Could not create settings backup."})
                info_out = _list_config_backups()
                info_out["backup"] = created
                info_out["message"] = "Saved settings backup (%s)." % created["label"]
                return self._json(200, info_out)
            except Exception as e:
                return self._json(500, {"ok": False, "error": "Backup failed: %s" % e})

        if path == "/api/config/backups/restore":
            if not req.get("confirmed"):
                return self._json(400, {"ok": False, "requiresConfirm": True, "error": "Confirmation required to restore settings backup."})
            ok, msg, detail = _restore_config_backup(req.get("backupId"))
            if not ok:
                return self._json(400, {"ok": False, "error": msg})
            lib.get(force=True)
            out = {"ok": True, "message": msg}
            if isinstance(detail, dict):
                out.update(detail)
            out["backups"] = _list_config_backups().get("backups", [])
            return self._json(200, out)

        if path == "/api/config/notices/ack":
            _ack_config_notices()
            return self._json(200, {"ok": True})

        if path == "/api/set-item-media":
            item_id = str(req.get("id", ""))
            kind = str(req.get("kind", ""))
            media_path = req.get("path")
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id) or kind not in KINDS:
                return self._json(400, {"error": "Invalid item or media kind"})
            saved_path = None
            if media_path is not None and str(media_path).strip():
                media_path = str(media_path).strip()
                if media_path.startswith("data:") or media_path.startswith(("http://", "https://")):
                    if kind not in ("grid", "hero", "logo"):
                        return self._json(400, {"error": "Custom data/remote URL is only supported for artwork"})
                    try:
                        saved_path = download_media_asset(item_id, kind, media_path)
                    except Exception as e:
                        return self._json(400, {"error": "Could not save custom artwork: %s" % e})
                elif os.path.isabs(media_path) and os.path.isfile(media_path):
                    _delete_local_media_kind(item_id, kind, keep_path=media_path)
                    saved_path = media_path
                else:
                    return self._json(400, {"error": "Selected media file does not exist"})
            else:
                _delete_local_media_kind(item_id, kind)
                saved_path = None

            def set_ov(d):
                ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                item_ov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                if saved_path:
                    item_ov[kind] = saved_path
                    ov[item_id] = item_ov
                else:
                    item_ov.pop(kind, None)
                    if not item_ov:
                        ov.pop(item_id, None)
                    else:
                        ov[item_id] = item_ov
                d["media_overrides"] = ov

            try:
                update_user_config(set_ov)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            return self._json(200, {"ok": True, "path": saved_path})

        if path == "/api/media/cache":
            item_id = str(req.get("id", ""))
            kind = str(req.get("kind", ""))
            url = str(req.get("url") or "").strip()
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id) or kind not in ("grid", "hero", "logo", "music") or not url:
                return self._json(400, {"error": "Invalid cache request"})
            _mirror_remote_media_async(item_id, kind, url, lib=lib)
            return self._json(200, {"ok": True})

        if path == "/api/sgdb/apply":
            item_id = str(req.get("id", ""))
            kind = str(req.get("kind", ""))
            url = str(req.get("url", ""))
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id) or kind not in ("grid", "hero", "logo") or not url:
                return self._json(400, {"error": "Invalid SteamGridDB apply request"})
            try:
                saved_path = download_media_asset(item_id, kind, url)
                def set_sgdb(d):
                    ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                    iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                    iov[kind] = saved_path
                    ov[item_id] = iov
                    d["media_overrides"] = ov
                update_user_config(set_sgdb)
            except Exception as e:
                return self._json(500, {"error": "Download failed: %s" % e})
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/sgdb/key":
            raw_key = req.get("apiKey")
            if raw_key is None:
                raw_key = req.get("key")
            if raw_key is None or not isinstance(raw_key, str):
                return self._json(400, {"ok": False, "error": "apiKey must be a string"})
            clean_key = raw_key.strip()
            if len(clean_key) > 128 or any(ch.isspace() or ord(ch) < 33 or ord(ch) > 126 for ch in clean_key):
                return self._json(400, {"ok": False, "error": "Invalid SteamGridDB API key format."})
            def save_sgdb_key(d):
                d["steamgriddb_api_key"] = clean_key
            try:
                update_user_config(save_sgdb_key)
                _harden_secret_permissions(record_report=True)
            except (ValueError, OSError) as e:
                return self._json(500, {"ok": False, "error": str(e)})
            st = _sgdb_key_status(load_config())
            msg = "SteamGridDB API key saved." if clean_key else "SteamGridDB API key cleared."
            return self._json(200, {"ok": True, "message": msg, **st})

        if path == "/api/input/install-service":
            uninstall = bool(req.get("uninstall")) or str(req.get("action") or "").lower() == "uninstall"
            ok, payload = _install_or_uninstall_input_service(uninstall=uninstall)
            return self._json(200 if ok else 400, payload)

        if path == "/api/input/service-action":
            ok, payload = _input_service_action(req.get("action"))
            return self._json(200 if ok else 400, payload)

        if path == "/api/input/owner":
            owner = str(req.get("owner") or "").strip().lower()
            if owner not in ("game", "launcher", "guide_bar"):
                return self._json(400, {"ok": False, "error": "Invalid owner (expected game, launcher, or guide_bar)."})
            lease = req.get("leaseSeconds")
            reason = str(req.get("reason") or "api-request").strip()[:80]
            if owner == "launcher":
                # Never let passive window focus/visibility blips steal ownership away from an active Quick Guide!
                with _active_lock:
                    guide_now = bool(_BRIDGE_STATE.get("guideOpen"))
                snap_now = _INPUT_SERVICE_BRIDGE.state_snapshot()
                if reason in ("window-focus", "visibilitychange", "focus") and (guide_now or snap_now.get("owner") == "guide_bar"):
                    return self._json(200, {"ok": True, "owner": snap_now.get("owner") or "guide_bar", "forwarded": False, "ignored": "guide_open", "state": snap_now})
                sent = _INPUT_SERVICE_BRIDGE.reset_home_owner(reason=reason)
            else:
                sent = _INPUT_SERVICE_BRIDGE.set_owner(owner, lease_seconds=lease, reason=reason)
            return self._json(200, {"ok": True, "owner": owner, "forwarded": bool(sent), "state": _INPUT_SERVICE_BRIDGE.state_snapshot()})

        if path == "/api/input/tester":
            active = bool(req.get("active"))
            cnt = _INPUT_SERVICE_BRIDGE.set_tester_active(active)
            return self._json(200, {"ok": True, "active": active, "testerClients": cnt, "snapshot": _INPUT_SERVICE_BRIDGE.tester_snapshot()})

        if path == "/api/input/mapping":
            ui_map = req.get("map")
            if not isinstance(ui_map, dict):
                return self._json(400, {"ok": False, "error": "map must be a JSON object"})
            snap = _INPUT_SERVICE_BRIDGE.state_snapshot()
            devs = [d for d in (snap.get("devices") or []) if d.get("role") == "gamepad"]
            req_v = str(req.get("vendor") or "").strip().lower()
            req_p = str(req.get("product") or "").strip().lower()
            target_dev = None
            if req_v and req_p:
                for d in devs:
                    if str(d.get("vendor") or "").lower() == req_v and str(d.get("product") or "").lower() == req_p:
                        target_dev = d
                        break
                if target_dev is None:
                    target_dev = {
                        "vendor": req_v,
                        "product": req_p,
                        "name": str(req.get("name") or f"Controller {req_v}:{req_p}"),
                        "key_codes": req.get("keyCodes") if isinstance(req.get("keyCodes"), list) else [],
                        "abs_codes": req.get("absCodes") if isinstance(req.get("absCodes"), list) else [],
                    }
            elif devs:
                target_dev = devs[0]
            if not target_dev:
                return self._json(200, {
                    "ok": True,
                    "savedToService": False,
                    "mappingsDir": _input_mappings_dir(),
                    "message": "Saved in config.json (plug in a controller to write its per-controller input-mappings file).",
                })
            try:
                if bool(req.get("reset")):
                    vid = str(target_dev.get("vendor") or "0000").lower().zfill(4)
                    pid = str(target_dev.get("product") or "0000").lower().zfill(4)
                    override_fp = os.path.join(_input_mappings_dir(), f"{vid}_{pid}.json")
                    if os.path.isfile(override_fp):
                        os.unlink(override_fp)
                    reloaded = _INPUT_SERVICE_BRIDGE.send_command({"cmd": "reload_mappings"})
                    log("[input-service] Reset per-controller map %s to SDL defaults (reloaded=%s)" % (override_fp, reloaded))
                    return self._json(200, {
                        "ok": True,
                        "savedToService": True,
                        "reset": True,
                        "path": override_fp,
                        "reloaded": bool(reloaded),
                        "mappingsDir": _input_mappings_dir(),
                    })
                translated = _translate_ui_map_to_service_mapping(ui_map, target_dev, source_tag="custom-user")
                saved_fp = _save_service_mapping_file(translated["vendor"], translated["product"], translated)
                reloaded = _INPUT_SERVICE_BRIDGE.send_command({"cmd": "reload_mappings"})
                log("[input-service] Saved custom controller map to %s (reloaded=%s)" % (saved_fp, reloaded))
                return self._json(200, {
                    "ok": True,
                    "savedToService": True,
                    "path": saved_fp,
                    "reloaded": bool(reloaded),
                    "mappingsDir": _input_mappings_dir(),
                })
            except Exception as exc:
                return self._json(400, {"ok": False, "error": str(exc)})

        if path == "/api/input/fallback-notice":
            ev_kind = str(req.get("event") or "fallback").strip().lower()
            reason = str(req.get("reason") or "").strip()[:200]
            if ev_kind == "recovered":
                msg = reason or "Input service stream reconnected. Legacy polling paused."
                log("[input-service] %s" % msg)
                _de_push_notification("Input Service", "Input Service Running", msg)
            else:
                msg = reason or "Input stream dropped — switched to legacy controller fallback."
                log("[input-service] %s" % msg)
                _de_push_notification("Input Service", "Input Service Not Running (Using Fallback)", msg)
            return self._json(200, {"ok": True})

        if path == "/api/sgdb/refetch":
            item_id = str(req.get("id", ""))
            it = lib.by_id(item_id)
            if not it:
                return self._json(404, {"error": "Item not found"})
            cfg = load_config()
            if not get_sgdb_key(cfg):
                return self._json(400, {"ok": False, "needsSgdbKey": True, "error": SGDB_NO_KEY_ERROR})
            matches = sgdb_search(it.get("title") or "", cfg)
            if not matches:
                return self._json(404, {"error": "No SteamGridDB matches found"})
            sgdb_id = matches[0]["id"]
            applied = {}
            for kind in ("grid", "hero", "logo"):
                assets = sgdb_assets(sgdb_id, kind, cfg, types="all")
                chosen = pick_preferred_sgdb_asset(assets, kind)
                if chosen:
                    try:
                        applied[kind] = download_media_asset(item_id, kind, chosen["url"])
                    except Exception:
                        pass
            if applied:
                def save_refetched(d):
                    ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                    iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                    iov.update(applied)
                    ov[item_id] = iov
                    d["media_overrides"] = ov
                update_user_config(save_refetched)
            lib.get(force=True)
            return self._json(200, {"ok": True, "applied": list(applied.keys())})

        if path == "/api/theme/select":
            item_id = str(req.get("id", ""))
            url = req.get("url")
            track_title = str(req.get("title") or "")
            source = str(req.get("source") or "Custom")
            mode = str(req.get("mode") or "")
            if not re.match(r"^[A-Za-z0-9_.-]+$", item_id):
                return self._json(400, {"error": "Invalid item id"})
            local_saved = None
            raw_u = _resolve_proxy_or_raw_url(url) if url else ""
            if mode == "reset" or not url:
                _delete_local_media_kind(item_id, "music")
            elif os.path.isabs(raw_u) and os.path.isfile(raw_u):
                _delete_local_media_kind(item_id, "music", keep_path=raw_u)
                local_saved = raw_u
            elif raw_u.startswith(("http://", "https://")) and not DRY_LAUNCH:
                try:
                    local_saved = download_media_asset(item_id, "music", raw_u)
                except Exception as e:
                    log("Theme immediate cache fallback:", e)
                    _delete_local_media_kind(item_id, "music")
                    _mirror_remote_media_async(item_id, "music", raw_u, lib=lib, track_title=track_title, track_source=source)
            def set_theme(d):
                mc = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                prev_mc = mc.get(item_id) if isinstance(mc.get(item_id), dict) else {}
                if mode == "reset":
                    mc.pop(item_id, None)
                    iov.pop("music", None)
                elif not url:
                    mc[item_id] = {"status": "disabled", "title": "", "source": "", "url": "", "candidates": prev_mc.get("candidates") or []}
                    iov.pop("music", None)
                else:
                    existing_cands = prev_mc.get("candidates") or []
                    stored_url = ("art/%s/music?v=%d" % (item_id, int(time.time()))) if local_saved else str(url)
                    mc[item_id] = {
                        "status": "ok",
                        "title": track_title,
                        "source": source,
                        "url": stored_url,
                        "localPath": local_saved or "",
                        "trimStartSec": float(req.get("trimStartSec")) if req.get("trimStartSec") is not None else 0.0,
                        "autoTrim": bool(req.get("autoTrim", prev_mc.get("autoTrim", True))),
                        "candidates": existing_cands,
                    }
                    iov["music"] = local_saved or str(url)
                if iov:
                    ov[item_id] = iov
                else:
                    ov.pop(item_id, None)
                d["music_cache"] = mc
                d["media_overrides"] = ov
            try:
                update_user_config(set_theme)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            return self._json(200, {"ok": True, "localPath": local_saved})

        if path == "/api/theme/trim":
            item_id = str(req.get("id") or "").strip()
            if not re.match(r"^[A-Za-z0-9_.-]+$", item_id):
                return self._json(400, {"ok": False, "error": "Invalid item id"})
            try:
                trim_sec = round(max(0.0, min(25.0, float(req.get("trimStartSec") or 0.0))), 2)
            except Exception:
                trim_sec = 0.0
            auto_trim = bool(req.get("autoTrim", True))
            def save_trim(d):
                mc = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                cur = dict(mc.get(item_id) or {"status": "ok", "title": "", "source": "", "url": "", "candidates": []})
                cur["trimStartSec"] = trim_sec
                cur["autoTrim"] = auto_trim
                mc[item_id] = cur
                d["music_cache"] = mc
            update_user_config(save_trim)
            lib.get(force=True)
            return self._json(200, {"ok": True, "id": item_id, "trimStartSec": trim_sec, "autoTrim": auto_trim})

        if path == "/api/playtime/record":
            item_id = str(req.get("id", ""))
            mins = int(req.get("minutes") or 0)
            mode = str(req.get("mode") or "add")
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id):
                return self._json(400, {"error": "Invalid item id"})
            def save_pt(d):
                cp = d.get("custom_playtime") if isinstance(d.get("custom_playtime"), dict) else {}
                if mode == "set":
                    cp[item_id] = max(0, mins)
                else:
                    cp[item_id] = int(cp.get(item_id) or 0) + max(0, mins)
                d["custom_playtime"] = cp
            try:
                update_user_config(save_pt)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/set-item-meta":
            item_id = str(req.get("id", ""))
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id):
                return self._json(400, {"error": "Invalid item id"})
            has_title = "title" in req
            has_type = "type" in req
            has_bridge = "inputBridge" in req
            has_desc = "description" in req
            title = str(req.get("title", "")).strip()[:80]
            item_type = req.get("type")
            bridge_val = req.get("inputBridge")
            desc_val = str(req.get("description", "")).strip()[:2000]

            def set_meta(d):
                if has_title:
                    tov = d.get("title_overrides") if isinstance(d.get("title_overrides"), dict) else {}
                    if title:
                        tov[item_id] = title
                    else:
                        tov.pop(item_id, None)
                    d["title_overrides"] = tov
                if has_desc:
                    dov = d.get("description_overrides") if isinstance(d.get("description_overrides"), dict) else {}
                    if desc_val:
                        dov[item_id] = desc_val
                    else:
                        dov.pop(item_id, None)
                    d["description_overrides"] = dov
                if has_type:
                    tyov = d.get("type_overrides") if isinstance(d.get("type_overrides"), dict) else {}
                    if item_type in ("game", "app"):
                        tyov[item_id] = item_type
                    else:
                        tyov.pop(item_id, None)
                    d["type_overrides"] = tyov
                if has_bridge:
                    bov = d.get("input_bridge_overrides") if isinstance(d.get("input_bridge_overrides"), dict) else {}
                    if bridge_val in ("auto", "hybrid", "keys", "off"):
                        bov[item_id] = bridge_val
                    else:
                        bov.pop(item_id, None)
                    d["input_bridge_overrides"] = bov

            try:
                update_user_config(set_meta)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/add-game":
            p = str(req.get("path", ""))
            title = str(req.get("title", "")).strip()[:80]
            if not os.path.isabs(p) or not os.path.isfile(p):
                return self._json(400, {"error": "That file does not exist"})
            if not is_runnable(p):
                return self._json(400, {"error": "Choose a .exe, .sh, AppImage or executable file"})
            title = title or default_title(p)
            cid = custom_id(title, p)

            def add(d):
                lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
                if not any(isinstance(c, dict) and c.get("id") == cid for c in lst):
                    lst.append({"id": cid, "title": title, "path": p, "addedAt": int(time.time())})
                d["custom_games"] = lst

            try:
                update_user_config(add)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            if os.path.splitext(p)[1].lower() in (".sh", ".appimage") and not os.access(p, os.X_OK):
                try:
                    os.chmod(p, os.stat(p).st_mode | 0o111)
                except OSError:
                    pass
            lib.get(force=True)
            log("Added game:", title, "->", p)
            return self._json(200, {"ok": True, "id": cid})

        if path == "/api/sgdb/prefetch":
            items, _ = lib.get(force=True)
            cfg = load_config()
            updated = 0
            for it in items:
                if it["id"] in ("__add", "empty"):
                    continue
                files = it.get("_files") or {}
                if all(k in files for k in ("grid", "hero", "logo")):
                    continue
                try:
                    info_d = fetch_online_game_info(it, cfg)
                    if info_d:
                        updated += 1
                except Exception:
                    pass
            lib.get(force=True)
            return self._json(200, {"ok": True, "updated": updated, "library": lib.public()})

        if path == "/api/hide-game":
            item_id = str(req.get("id", ""))
            if not re.match(r"^[A-Za-z0-9_.:-]+$", item_id):
                return self._json(400, {"error": "Invalid item id"})
            def do_hide(d):
                h = d.get("hidden") if isinstance(d.get("hidden"), list) else []
                if item_id not in h:
                    h.append(item_id)
                d["hidden"] = h
            update_user_config(do_hide)
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/unhide-all":
            item_id = str(req.get("id") or "")
            def do_unhide(d):
                if item_id:
                    h = d.get("hidden") if isinstance(d.get("hidden"), list) else []
                    d["hidden"] = [x for x in h if x != item_id]
                else:
                    d["hidden"] = []
            update_user_config(do_unhide)
            lib.get(force=True)
            return self._json(200, {"ok": True})

        if path == "/api/storefronts/oauth/start":
            st_key = str(req.get("store") or req.get("provider") or "").strip().lower()
            try:
                ost = _start_storefront_oauth(st_key, lib=lib)
                return self._json(200, {"ok": True, **ost, "oauthStatus": ost.get("status")})
            except Exception as ex:
                return self._json(400, {"ok": False, "error": str(ex)})

        if path == "/api/storefronts/oauth/complete":
            st_key = str(req.get("store") or req.get("provider") or "").strip().lower()
            raw_code = str(req.get("code") or req.get("url") or "").strip()
            try:
                user, cnt, msg = _complete_storefront_oauth(st_key, raw_code, lib=lib)
                st_now = get_storefronts_status(lib.root)
                return self._json(200, {
                    "ok": True,
                    "oauthStatus": "done",
                    "user": user,
                    "synced": cnt,
                    "message": msg,
                    "status": st_now,
                    **st_now,
                })
            except Exception as ex:
                return self._json(400, {"ok": False, "error": str(ex)})

        if path == "/api/storefronts/oauth/cancel":
            with _active_lock:
                pid_to_stop = int(_OAUTH_STATE.get("pid") or 0)
                _OAUTH_STATE.update({"active": False, "status": "cancelled", "pid": 0, "message": "Sign-in cancelled"})
            if pid_to_stop > 0:
                try:
                    os.kill(pid_to_stop, signal.SIGTERM)
                except OSError:
                    pass
            return self._json(200, {"ok": True, "oauthStatus": "cancelled"})

        if path == "/api/storefronts/link":
            provider = str(req.get("provider") or req.get("store") or "").strip().lower()
            action = str(req.get("action") or "link").strip().lower()
            msg = "Storefront updated"
            if provider == "steam":
                cfg_now = load_config()
                sf_now = cfg_now.get("storefronts") if isinstance(cfg_now.get("storefronts"), dict) else {}
                sid = str(req.get("steamId") or "").strip()
                api_key = str(req.get("steamApiKey") or req.get("apiKey") or "").strip()
                has_key_field = ("steamApiKey" in req) or ("apiKey" in req)
                if action == "unlink":
                    def unl_st(d):
                        sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                        sf["steamId"] = ""
                        sf["steamApiKey"] = ""
                        sf["catalog"] = [c for c in (sf.get("catalog") or []) if c.get("source") != "Steam"]
                        d["storefronts"] = sf
                    update_user_config(unl_st)
                    msg = "Unlinked Steam account"
                elif action == "autodetect":
                    det_sid = sid or str(detect_steam_id64(lib.root) or sf_now.get("steamId") or "").strip()
                    if not re.match(r"^\d{17}$", det_sid):
                        return self._json(400, {"error": "No 17-digit SteamID64 detected locally — enter it manually"})
                    def auto_st(d):
                        sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                        sf["steamId"] = det_sid
                        sf["steamAutoDetected"] = True
                        if api_key or has_key_field:
                            sf["steamApiKey"] = api_key
                        d["storefronts"] = sf
                    update_user_config(auto_st)
                    msg = "Auto-detected Steam account (" + det_sid[-4:] + ")"
                else:
                    eff_sid = sid or str(sf_now.get("steamId") or detect_steam_id64(lib.root) or "").strip()
                    if not re.match(r"^\d{17}$", eff_sid):
                        return self._json(400, {"error": "SteamID64 must be a 17-digit number"})
                    def lnk_st(d):
                        sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                        sf["steamId"] = eff_sid
                        if api_key or has_key_field:
                            sf["steamApiKey"] = api_key
                        d["storefronts"] = sf
                    update_user_config(lnk_st)
                    msg = "Linked Steam account"
            elif provider in ("gog", "epic", "amazon", "luna", "psremote", "steamlink", "xboxgp"):
                username = str(req.get("username") or req.get("host") or "").strip()[:60]
                provider_labels = {
                    "gog": "GOG",
                    "epic": "Epic",
                    "amazon": "Amazon Games",
                    "luna": "Amazon Luna",
                    "psremote": "PS Remote Play",
                    "steamlink": "Steam Link",
                    "xboxgp": "Xbox Game Pass",
                }
                if action in ("login-web", "heroic-login"):
                    web_urls = {
                        "gog": _GOG_AUTH_URL,
                        "epic": _EPIC_AUTH_URL,
                        "amazon": "https://www.amazon.com/ap/signin?openid.pape.max_auth_age=0&openid.return_to=https%3A%2F%2Fwww.amazon.com%2F&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=amzn_sonic_games_launcher&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0",
                        "luna": "https://luna.amazon.com/",
                        "xboxgp": "https://www.xbox.com/play",
                        "psremote": "https://www.playstation.com/remote-play/",
                        "steamlink": "https://store.steampowered.com/app/353380/Steam_Link/",
                    }
                    url = web_urls.get(provider, "")
                    if not DRY_LAUNCH:
                        if provider == "luna":
                            argv_luna, cdp_l = _cloud_webapp_launch_spec("https://luna.amazon.com/", profile_slug="luna", enable_cdp=True)
                            p_l = subprocess.Popen(argv_luna, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                            if cdp_l > 0:
                                _start_cloud_gamepad_cdp_bridge(cdp_l, p_l, is_luna=True)
                        elif provider == "xboxgp":
                            argv_xb, cdp_x = _cloud_webapp_launch_spec("https://www.xbox.com/play", profile_slug="xboxgp", enable_cdp=True)
                            p_x = subprocess.Popen(argv_xb, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                            if cdp_x > 0:
                                _start_cloud_gamepad_cdp_bridge(cdp_x, p_x)
                        else:
                            hbase = _heroic_argv() if (action == "heroic-login" and provider in ("gog", "epic", "amazon")) else None
                            if hbase:
                                subprocess.Popen(hbase, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                            elif url and shutil.which("xdg-open"):
                                subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                    st_now = get_storefronts_status(lib.root)
                    return self._json(200, {"ok": True, "opened": True, "message": "Opened " + provider_labels[provider] + " login", "status": st_now, **st_now})
                if action == "unlink":
                    if provider == "gog":
                        for fn in ("gog_auth.json", "gog_library.json"):
                            fp = os.path.join(CONFIG_DIR, fn)
                            if os.path.isfile(fp):
                                try:
                                    os.remove(fp)
                                except OSError:
                                    pass
                    elif provider == "epic":
                        for fn in ("epic_auth.json", "epic_library.json"):
                            fp = os.path.join(CONFIG_DIR, fn)
                            if os.path.isfile(fp):
                                try:
                                    os.remove(fp)
                                except OSError:
                                    pass
                        leg_u = os.path.join(HOME, ".config", "legendary", "user.json")
                        lu_obj = _read_json_file(leg_u)
                        if isinstance(lu_obj, dict) and lu_obj.get("_couchLauncherManaged"):
                            try:
                                os.remove(leg_u)
                            except OSError:
                                pass
                if action != "unlink" and provider in ("gog", "epic"):
                    _, _, h_chk = scan_heroic_and_storefronts()
                    has_local_auth = bool(h_chk.get("gogLinked") if provider == "gog" else h_chk.get("epicLinked"))
                    if not has_local_auth and not username:
                        return self._json(400, {
                            "ok": False,
                            "error": ("Click Log In to %s to sign in with your account." % provider_labels[provider]),
                        })
                def upd_other(d):
                    sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                    if action == "unlink":
                        sf[provider + "Linked"] = False
                        sf[provider + "User"] = ""
                        sf[provider + "Host"] = ""
                        src_name = provider_labels[provider]
                        sf["catalog"] = [c for c in (sf.get("catalog") or []) if c.get("source") != src_name]
                    else:
                        sf[provider + "Linked"] = True
                        sf[provider + "User"] = username or (provider_labels[provider] + " Connected")
                        if provider in ("psremote", "steamlink") and username:
                            sf[provider + "Host"] = username
                    d["storefronts"] = sf
                update_user_config(upd_other)
                msg = ("Signed out of " if action == "unlink" else "Linked ") + provider_labels[provider]
            else:
                return self._json(400, {"error": "Unknown storefront provider"})
            lib.get(force=True)
            st_now = get_storefronts_status(lib.root)
            return self._json(200, {"ok": True, "message": msg, "status": st_now, **st_now})

        if path == "/api/storefronts/psremote/discover":
            consoles = _discover_playstation_consoles(timeout_sec=1.6)
            return self._json(200, {"ok": True, "consoles": consoles, "found": len(consoles)})

        if path == "/api/storefronts/psremote/pair":
            host = str(req.get("host") or "").strip()[:80]
            nickname = str(req.get("nickname") or req.get("name") or "PlayStation").strip()[:60]
            console_type = str(req.get("consoleType") or "PS5").strip().upper()
            if console_type not in ("PS4", "PS5"):
                console_type = "PS5"
            psn_id_raw = str(req.get("psnAccountId") or req.get("accountId") or "").strip()
            psn_b64 = _encode_psn_account_id(psn_id_raw) if psn_id_raw else ""
            pin = re.sub(r"\D+", "", str(req.get("pin") or ""))[:8]
            if not host:
                return self._json(400, {"ok": False, "error": "Enter your PlayStation's local IP address (e.g. 192.168.1.50)"})
            cli_registered = False
            cli_note = ""
            cmd_ps = _find_flatpak_or_bin(["chiaki-ng", "chiaki4deck", "chiaki"], ["io.github.streetpea.Chiaki4deck", "io.github.streetpea.ChiakiNG", "re.chiaki.Chiaki"])
            if cmd_ps and psn_b64 and len(pin) == 8 and not DRY_LAUNCH:
                try:
                    reg_cmd = list(cmd_ps) + ["register", "--host", host, "--psn-account-id", psn_b64, "--pin", pin]
                    r = subprocess.run(reg_cmd, capture_output=True, text=True, timeout=12)
                    if r.returncode == 0:
                        cli_registered = True
                    else:
                        cli_note = (r.stderr or r.stdout or "").strip()[:180]
                except Exception as e:
                    cli_note = str(e)[:140]
            def save_ps_pair(d):
                sf_d = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                lst = sf_d.get("psremoteConsoles") if isinstance(sf_d.get("psremoteConsoles"), list) else []
                lst = [c for c in lst if isinstance(c, dict) and str(c.get("host") or "").strip() != host]
                lst.append({
                    "host": host,
                    "nickname": nickname,
                    "consoleType": console_type,
                    "psnAccountIdB64": psn_b64,
                    "registered": cli_registered,
                    "pairedAt": int(time.time()),
                })
                sf_d["psremoteConsoles"] = lst
                sf_d["psremoteLinked"] = True
                sf_d["psremoteUser"] = "%s (%s)" % (nickname, host)
                sf_d["psremoteHost"] = host
                d["storefronts"] = sf_d
            update_user_config(save_ps_pair)
            lib.get(force=True)
            st_now = get_storefronts_status(lib.root)
            msg = ("Paired %s (%s) with Chiaki" % (nickname, host)) if cli_registered else ("Saved %s (%s) — launch Chiaki-ng to stream" % (nickname, host))
            return self._json(200, {"ok": True, "cliRegistered": cli_registered, "note": cli_note, "message": msg, "status": st_now, **st_now})

        if path == "/api/storefronts/amazon/auth":
            nile_bin = _find_nile_bin()
            if nile_bin and not DRY_LAUNCH:
                try:
                    subprocess.Popen([nile_bin, "auth", "--login"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                    st_now = get_storefronts_status(lib.root)
                    return self._json(200, {"ok": True, "opened": True, "method": "nile", "message": "Opened Amazon Games login — click Sync Games after signing in", "status": st_now, **st_now})
                except Exception as e:
                    return self._json(500, {"ok": False, "error": "Could not launch nile auth: " + str(e)})
            hbase = _heroic_argv()
            if hbase and not DRY_LAUNCH:
                subprocess.Popen(hbase, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                st_now = get_storefronts_status(lib.root)
                return self._json(200, {"ok": True, "opened": True, "method": "heroic", "message": "Opened Heroic to sign into Amazon Games (Nile) — click Sync Games after signing in", "status": st_now, **st_now})
            return self._json(400, {"ok": False, "error": "Install Heroic Games Launcher or Nile CLI to link Amazon Games"})

        if path == "/api/storefronts/cloud-shortcut":
            store_key = str(req.get("store") or "").strip().lower()
            action = str(req.get("action") or "add").strip().lower()
            if store_key not in ("luna", "xboxgp"):
                return self._json(400, {"ok": False, "error": "Cloud shortcuts are supported for Amazon Luna and Xbox Game Pass"})
            title = str(req.get("title") or "").strip()[:80]
            url = str(req.get("url") or "").strip()[:400]
            sid = str(req.get("id") or "").strip()
            field = "lunaShortcuts" if store_key == "luna" else "xboxgpShortcuts"
            if action == "remove":
                def rm_sc(d):
                    sf_d = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                    lst = sf_d.get(field) if isinstance(sf_d.get(field), list) else []
                    sf_d[field] = [x for x in lst if isinstance(x, dict) and str(x.get("id") or "") != sid and str(x.get("url") or "") != url]
                    d["storefronts"] = sf_d
                update_user_config(rm_sc)
                lib.get(force=True)
                st_now = get_storefronts_status(lib.root)
                return self._json(200, {"ok": True, "message": "Removed cloud shortcut", "status": st_now, **st_now})
            if not title or not url.startswith(("http://", "https://")):
                return self._json(400, {"ok": False, "error": "Enter a game title and valid https:// cloud URL"})
            slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:32] or str(int(time.time()))
            new_id = ("%s-%s" % (store_key, slug))
            def add_sc(d):
                sf_d = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                lst = sf_d.get(field) if isinstance(sf_d.get(field), list) else []
                lst = [x for x in lst if isinstance(x, dict) and str(x.get("id") or "") != new_id]
                lst.append({"id": new_id, "title": title, "url": url, "addedAt": int(time.time())})
                sf_d[field] = lst
                sf_d[store_key + "Linked"] = True
                d["storefronts"] = sf_d
            update_user_config(add_sc)
            lib.get(force=True)
            st_now = get_storefronts_status(lib.root)
            return self._json(200, {"ok": True, "id": new_id, "message": "Added " + title + " shortcut", "status": st_now, **st_now})

        if path == "/api/storefronts/sync":
            cfg = load_config()
            sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
            target_store = str(req.get("store") or req.get("provider") or "all").strip().lower()
            steam_id = str(req.get("steamId") or sf.get("steamId") or detect_steam_id64(lib.root) or "").strip()
            api_key = str(req.get("steamApiKey") or req.get("apiKey") or sf.get("steamApiKey") or "").strip()
            catalog = []
            warnings = []
            if target_store in ("all", "steam") and steam_id and re.match(r"^\d{17}$", steam_id):
                st_games, err = fetch_steam_owned_games(steam_id, api_key)
                if err:
                    warnings.append(err)
                catalog.extend(st_games)
            if target_store in ("all", "gog") and os.path.isfile(os.path.join(CONFIG_DIR, "gog_auth.json")) and not DRY_LAUNCH:
                try:
                    _sync_gog_direct()
                except Exception as ex:
                    warnings.append("GOG sync: %s" % ex)
            if target_store in ("all", "epic") and os.path.isfile(os.path.join(CONFIG_DIR, "epic_auth.json")) and not DRY_LAUNCH:
                try:
                    _sync_epic_direct()
                except Exception as ex:
                    warnings.append("Epic sync: %s" % ex)
            nile_bin = _find_nile_bin()
            if nile_bin and target_store in ("all", "amazon") and not DRY_LAUNCH:
                try:
                    subprocess.run([nile_bin, "library", "sync"], timeout=12, capture_output=True)
                except Exception:
                    pass
            _, heroic_catalog, h_status = scan_heroic_and_storefronts()
            if target_store != "all":
                # Keep existing catalog entries from other stores intact when syncing a single store
                existing_other = [
                    c for c in (sf.get("catalog") or [])
                    if isinstance(c, dict) and (
                        (target_store == "steam" and c.get("source") != "Steam")
                        or (target_store == "gog" and c.get("source") != "GOG")
                        or (target_store == "epic" and c.get("source") != "Epic")
                        or (target_store not in ("steam", "gog", "epic"))
                    )
                ]
                if target_store == "steam":
                    heroic_filtered = [c for c in heroic_catalog if c.get("source") in ("GOG", "Epic")]
                    existing_other = [c for c in existing_other if c.get("source") not in ("GOG", "Epic")]
                elif target_store == "gog":
                    heroic_filtered = [c for c in heroic_catalog if c.get("source") == "GOG"]
                elif target_store == "epic":
                    heroic_filtered = [c for c in heroic_catalog if c.get("source") == "Epic"]
                else:
                    heroic_filtered = []
                catalog.extend(existing_other)
                catalog.extend(heroic_filtered)
            else:
                catalog.extend(heroic_catalog)
            leg_bin = _find_legendary_bin()
            if leg_bin and (sf.get("epicLinked") or h_status["epicLinked"]) and not DRY_LAUNCH:
                try:
                    subprocess.run([leg_bin, "sync-saves"], timeout=4, capture_output=True)
                except Exception:
                    pass

            def save_sync(d):
                cur_sf = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                if steam_id:
                    cur_sf["steamId"] = steam_id
                if api_key:
                    cur_sf["steamApiKey"] = api_key
                cur_sf["catalog"] = catalog
                cur_sf["lastSyncAt"] = int(time.time())
                d["storefronts"] = cur_sf
            update_user_config(save_sync)
            lib.get(force=True)
            st_now = get_storefronts_status(lib.root)
            return self._json(200, {"ok": True, "warnings": warnings, "synced": len(catalog), "status": st_now, **st_now})

        if path == "/api/storefronts/install":
            item_id = str(req.get("id") or "").strip()
            it = lib.by_id(item_id)
            cfg = load_config()
            sf = cfg.get("storefronts") if isinstance(cfg.get("storefronts"), dict) else {}
            cat = sf.get("catalog") if isinstance(sf.get("catalog"), list) else []
            c_hit = next((c for c in cat if isinstance(c, dict) and str(c.get("id")) == item_id), None)

            appid = 0
            for cand in (req.get("appid"), it and it.get("_appid"), c_hit and c_hit.get("appid")):
                try:
                    if int(cand or 0) > 0:
                        appid = int(cand)
                        break
                except Exception:
                    pass
            if not appid and item_id.startswith("steam-") and item_id[6:].isdigit():
                appid = int(item_id[6:])

            runner = str(req.get("runner") or (it and it.get("_runner")) or (c_hit and c_hit.get("runner")) or ("steam" if appid else "")).strip()
            launch_url = str(req.get("launchUrl") or (it and (it.get("_url") or it.get("launchUrl"))) or (c_hit and c_hit.get("launchUrl")) or "").strip()
            if runner == "webapp" or (launch_url and item_id.startswith(("luna-", "xboxgp-cloud"))):
                return self._json(200, {
                    "ok": True,
                    "launchInstead": True,
                    "launchUrl": launch_url or ("https://luna.amazon.com" if item_id.startswith("luna") else "https://www.xbox.com/play"),
                    "message": "Cloud service is ready to stream — launching directly",
                    **_get_sf_install_snapshot(),
                })
            if not runner:
                src_guess = str(req.get("source") or (c_hit and c_hit.get("source")) or "").lower()
                if src_guess == "gog":
                    runner = "heroic-gog"
                elif src_guess == "epic":
                    runner = "heroic-epic"
                elif "amazon" in src_guess:
                    runner = "nile" if _find_nile_bin() else "heroic-amazon"
                elif "ps remote" in src_guess:
                    runner = "psremote"
                elif "steam link" in src_guess:
                    runner = "steamlink"
                elif "xbox" in src_guess:
                    runner = "xboxgp-greenlight"
                else:
                    runner = "steam"
            store_app = str(req.get("storeApp") or (it and it.get("_storeApp")) or (c_hit and c_hit.get("storeApp")) or "").strip()
            uri = str(req.get("installUri") or req.get("uri") or (it and (it.get("_installUri") or it.get("_uri"))) or (c_hit and c_hit.get("installUri")) or "").strip()
            if runner == "steam" and appid > 0:
                uri = "steam://install/" + str(appid)
            elif runner in ("heroic-gog", "heroic-epic", "heroic-amazon") and store_app and not uri:
                uri = "heroic://install/" + store_app
            elif runner == "psremote" and not uri:
                uri = "flatpak:io.github.streetpea.Chiaki4deck"
            elif runner == "steamlink" and not uri:
                uri = "flatpak:com.valvesoftware.SteamLink"
            elif runner == "xboxgp-greenlight" and not uri:
                uri = "flatpak:io.github.unknownskl.greenlight"
            title = str(req.get("title") or (it and it.get("title")) or (c_hit and c_hit.get("title")) or item_id).strip()
            if runner == "steam" and appid > 0:
                existing_sf = _find_existing_steam_manifest(appid, lib.root if lib else None, title=title)
                if existing_sf:
                    try:
                        if lib:
                            lib.get(force=True)
                    except Exception:
                        pass
                    snap = _get_sf_install_snapshot()
                    return self._json(200, {
                        "ok": True,
                        "alreadyInstalled": True,
                        "installed": True,
                        "libraryPath": existing_sf.get("lib_path") or "",
                        "message": "%s is already installed on %s — added to Installed" % (title or existing_sf.get("name") or item_id, _human_drive_label(existing_sf.get("lib_path") or "")),
                        **snap,
                    })
            grid = str(req.get("grid") or (c_hit and c_hit.get("grid")) or (_steam_cdn_art(appid)["grid"] if appid else "")).strip()
            source = str(req.get("source") or (it and it.get("source")) or (c_hit and c_hit.get("source")) or ("Steam" if runner == "steam" else "Storefront"))
            library_path = str(req.get("libraryPath") or "").strip()
            library_label = str(req.get("libraryLabel") or "").strip()
            try:
                library_index = int(req.get("libraryIndex")) if req.get("libraryIndex") is not None else -1
            except Exception:
                library_index = -1

            if not uri and not store_app and not appid:
                return self._json(400, {"ok": False, "error": "Cannot determine install target for " + (title or item_id)})

            job = {
                "id": item_id or ("steam-" + str(appid)),
                "title": title,
                "source": source,
                "appid": appid,
                "runner": runner,
                "storeApp": store_app,
                "uri": uri,
                "grid": grid,
                "libraryPath": library_path,
                "libraryLabel": library_label,
                "libraryIndex": library_index,
                "progress": 0,
                "bytesDownloaded": 0,
                "bytesToDownload": 0,
                "status": "Starting…",
                "startedAt": time.time(),
            }
            queued = False
            with _SF_INSTALL_LOCK:
                cur_act = _SF_INSTALL_STATE["active"]
                already_active = bool(cur_act and cur_act.get("id") == job["id"])
                already_queued = any(x.get("id") == job["id"] for x in _SF_INSTALL_STATE["queue"])
                if already_active or already_queued:
                    snap = {
                        "active": dict(_SF_INSTALL_STATE["active"]) if isinstance(_SF_INSTALL_STATE["active"], dict) else None,
                        "queue": [dict(x) for x in _SF_INSTALL_STATE["queue"]],
                        "queueCount": len(_SF_INSTALL_STATE["queue"]),
                        "lastInstalledId": _SF_INSTALL_STATE["lastInstalledId"],
                        "lastInstalledTitle": _SF_INSTALL_STATE["lastInstalledTitle"],
                    }
                    return self._json(200, {"ok": True, "uri": uri, "queued": already_queued, "message": title + " is already in the install queue", **snap})
                if cur_act is None:
                    ok, final_uri, err = _dispatch_storefront_install_cmd(job, lib)
                    if not ok:
                        return self._json(500, {"ok": False, "error": err or "Could not start installer"})
                    job["uri"] = final_uri
                    _SF_INSTALL_STATE["active"] = job
                else:
                    job["status"] = "Queued"
                    _SF_INSTALL_STATE["queue"].append(job)
                    queued = True
            _ensure_sf_install_monitor(lib)
            snap = _get_sf_install_snapshot()
            dest_note = (" to " + library_label) if library_label else ""
            msg = ("Queued " + title + dest_note) if queued else ("Installing " + title + dest_note)
            return self._json(200, {"ok": True, "uri": job["uri"], "queued": queued, "libraryPath": library_path, "message": msg, **snap})

        if path == "/api/storefronts/install-cancel":
            cancel_id = str(req.get("id") or "").strip()
            procs_to_kill = []
            with _SF_INSTALL_LOCK:
                if not cancel_id:
                    _SF_INSTALL_STATE["active"] = None
                    _SF_INSTALL_STATE["queue"] = []
                    procs_to_kill.extend(_SF_INSTALL_PROCS.values())
                    _SF_INSTALL_PROCS.clear()
                else:
                    if _SF_INSTALL_STATE["active"] and _SF_INSTALL_STATE["active"].get("id") == cancel_id:
                        _SF_INSTALL_STATE["active"] = None
                    p = _SF_INSTALL_PROCS.pop(cancel_id, None)
                    if p:
                        procs_to_kill.append(p)
                    _SF_INSTALL_STATE["queue"] = [x for x in _SF_INSTALL_STATE["queue"] if x.get("id") != cancel_id]
            for p in procs_to_kill:
                try:
                    os.killpg(os.getpgid(p.pid), signal.SIGTERM)
                except Exception:
                    try:
                        p.terminate()
                    except Exception:
                        pass
            return self._json(200, {"ok": True, **_get_sf_install_snapshot()})

        if path == "/api/storefronts/queue-reorder":
            qid = str(req.get("id") or "").strip()
            direction = str(req.get("direction") or "").strip().lower()
            if not qid or direction not in ("up", "down", "top", "remove"):
                return self._json(400, {"ok": False, "error": "Invalid queue reorder request"})
            with _SF_INSTALL_LOCK:
                q = list(_SF_INSTALL_STATE["queue"])
                idx = next((i for i, x in enumerate(q) if x.get("id") == qid), -1)
                if idx >= 0:
                    if direction == "remove":
                        q.pop(idx)
                    elif direction == "top" and idx > 0:
                        q.insert(0, q.pop(idx))
                    elif direction == "up" and idx > 0:
                        q[idx - 1], q[idx] = q[idx], q[idx - 1]
                    elif direction == "down" and idx < len(q) - 1:
                        q[idx + 1], q[idx] = q[idx], q[idx + 1]
                    _SF_INSTALL_STATE["queue"] = q
            return self._json(200, {"ok": True, **_get_sf_install_snapshot()})

        if path == "/api/storefronts/uninstall":
            item_id = str(req.get("id") or "").strip()
            it = lib.by_id(item_id, include_catalog=True)
            delete_saves = bool(req.get("deleteSavesAndProton", False))
            target_path = str(req.get("path") or (it and (it.get("_path") or it.get("path"))) or "").strip()
            req_argv = req.get("_argv") or req.get("argv") or (it and it.get("_argv")) or []
            req_title = str(req.get("title") or (it and it.get("title")) or item_id).strip()
            req_source = str(req.get("source") or (it and it.get("source")) or "").strip()
            appid = int(req.get("appid") or (it and it.get("_appid")) or 0)
            if not appid and item_id.startswith("steam-") and item_id[6:].isdigit():
                appid = int(item_id[6:])
            uri = str(req.get("uri") or req.get("installUri") or (it and it.get("_uninstallUri")) or "").strip()
            flatpak_id_hint = str(req.get("flatpakId") or (it and it.get("_flatpakId")) or "").strip()
            runner = str(req.get("runner") or (it and it.get("_runner")) or "").strip()
            is_webapp = (runner == "webapp") or bool(it and (it.get("_url") or it.get("launchUrl"))) or item_id.startswith(("luna-", "xboxgp-cloud"))
            if not runner:
                if is_webapp:
                    runner = "webapp"
                elif appid > 0:
                    runner = "steam"
                elif flatpak_id_hint or req_source.lower() in ("flatpak", "flathub"):
                    runner = "flatpak"
                elif req_source.lower() == "snap" or "/snap/" in target_path or any("/snap/" in str(a) for a in (req_argv or [])):
                    runner = "snap"
                elif it and it.get("_kind") == "custom":
                    runner = "custom"
                else:
                    runner = "custom"
            store_app = str(req.get("storeApp") or (it and it.get("_storeApp")) or "").strip()
            if runner == "psremote" and not uri:
                uri = "flatpak:io.github.streetpea.Chiaki4deck"
            elif runner == "steamlink" and not uri:
                uri = "flatpak:com.valvesoftware.SteamLink"
            elif runner == "xboxgp-greenlight" and not uri:
                uri = "flatpak:io.github.unknownskl.greenlight"

            def _rmtree_force(target_dir):
                def _on_err(func, p, _exc):
                    try:
                        os.chmod(p, 0o700)
                        func(p)
                    except Exception:
                        pass
                shutil.rmtree(target_dir, onerror=_on_err)

            def _fmt_freed(nbytes):
                if nbytes >= 1024 ** 3:
                    return "%.2f GB" % (nbytes / float(1024 ** 3))
                if nbytes >= 1024 ** 2:
                    return "%.0f MB" % (nbytes / float(1024 ** 2))
                return ""

            def _cleanup_config_entries(rem_id):
                if not rem_id:
                    return
                def _clean(d):
                    if isinstance(d.get("custom_games"), list):
                        d["custom_games"] = [g for g in d["custom_games"] if not (isinstance(g, dict) and g.get("id") == rem_id)]
                    if isinstance(d.get("apps"), list):
                        d["apps"] = [a for a in d["apps"] if not (isinstance(a, dict) and a.get("id") == rem_id)]
                    sf_d = d.get("storefronts") if isinstance(d.get("storefronts"), dict) else {}
                    changed_sf = False
                    for sk in ("lunaShortcuts", "xboxgpShortcuts"):
                        if isinstance(sf_d.get(sk), list):
                            sf_d[sk] = [x for x in sf_d[sk] if not (isinstance(x, dict) and x.get("id") == rem_id)]
                            changed_sf = True
                    if changed_sf:
                        d["storefronts"] = sf_d
                update_user_config(_clean)

            freed_bytes = 0
            removed_paths = []
            if not DRY_LAUNCH:
                # 0. Webapp / cloud shortcut removal
                if is_webapp:
                    _cleanup_config_entries(item_id)
                    if item_id in ("youtube", "twitch"):
                        update_user_config(lambda d: d.__setitem__("hidden", list(dict.fromkeys((d.get("hidden") or []) + [item_id]))))
                    lib.get(force=True)
                    return self._json(200, {"ok": True, "removed": True, "message": "Removed " + req_title})

                # 1. Real Steam disk uninstall (SteamCMD + direct disk removal across all Steam drives, keeps saves/Proton unless delete_saves=True)
                if runner == "steam" and appid > 0:
                    aid_s = str(appid)
                    sc_bin = _find_steamcmd_bin()
                    if sc_bin:
                        try:
                            subprocess.run([sc_bin, "+login", "anonymous", "+app_uninstall", aid_s, "+quit"], capture_output=True, text=True, timeout=25)
                        except Exception:
                            pass
                    for lp in steam_library_paths(lib.root):
                        sa = os.path.join(lp, "steamapps")
                        mf = os.path.join(sa, "appmanifest_%s.acf" % aid_s)
                        installdir = ""
                        if os.path.isfile(mf):
                            try:
                                parsed = parse_text_vdf(read_text(mf))
                                st_d = _walk_vdf_ci(parsed, "AppState") or parsed.get("AppState", {})
                                if isinstance(st_d, dict):
                                    installdir = str(st_d.get("installdir") or "").strip()
                            except Exception:
                                pass
                        if installdir and "/" not in installdir and "\\" not in installdir and installdir not in (".", ".."):
                            gdir = _resolve_steam_install_dir(lp, installdir) or os.path.join(sa, "common", installdir)
                            if gdir and os.path.isdir(gdir):
                                freed_bytes += _dir_size_bytes(gdir, max_files=25000)
                                _rmtree_force(gdir)
                                if not os.path.exists(gdir):
                                    removed_paths.append(gdir)
                        if os.path.isfile(mf):
                            try:
                                os.remove(mf)
                                removed_paths.append(mf)
                            except OSError:
                                pass
                        for tmp_sub in ("downloading", "temp"):
                            tdir = os.path.join(sa, tmp_sub, aid_s)
                            if os.path.isdir(tdir):
                                freed_bytes += _dir_size_bytes(tdir, max_files=10000)
                                _rmtree_force(tdir)
                        if delete_saves:
                            for sv_sub in ("compatdata", "shadercache"):
                                sdir = os.path.join(sa, sv_sub, aid_s)
                                if os.path.isdir(sdir):
                                    freed_bytes += _dir_size_bytes(sdir, max_files=15000)
                                    _rmtree_force(sdir)
                                    if not os.path.exists(sdir):
                                        removed_paths.append(sdir)
                    if delete_saves:
                        for sr in find_all_steam_roots(lib.root):
                            for udir in glob.glob(os.path.join(glob.escape(sr), "userdata", "*", aid_s)):
                                if os.path.isdir(udir):
                                    freed_bytes += _dir_size_bytes(udir, max_files=8000)
                                    _rmtree_force(udir)
                                    if not os.path.exists(udir):
                                        removed_paths.append(udir)
                    if steam_running() and not _has_active_launch_session():
                        threading.Thread(target=_start_steam_silent_background, daemon=True).start()
                    lib.get(force=True)
                    freed_lbl = _fmt_freed(freed_bytes)
                    save_note = "saves & Proton data deleted" if delete_saves else "saves & Proton data kept"
                    msg = "Uninstalled from Steam & disk%s (%s)" % ((" · freed " + freed_lbl) if freed_lbl else "", save_note)
                    return self._json(200, {"ok": True, "headless": True, "removed": bool(removed_paths), "freedBytes": freed_bytes, "keptSaves": not delete_saves, "message": msg})

                # 2. Flatpak uninstall (apps, Chiaki-ng, Greenlight, Steam Link, Desktop Flatpaks)
                flatpak_ids = []
                if flatpak_id_hint:
                    flatpak_ids.append(flatpak_id_hint)
                if uri.startswith("flatpak:"):
                    flatpak_ids.append(uri[len("flatpak:"):].strip())
                elif runner == "psremote":
                    flatpak_ids.extend(["io.github.streetpea.Chiaki4deck", "io.github.streetpea.ChiakiNG", "re.chiaki.Chiaki"])
                elif runner == "steamlink":
                    flatpak_ids.append("com.valvesoftware.SteamLink")
                elif runner == "xboxgp-greenlight":
                    flatpak_ids.append("io.github.unknownskl.greenlight")
                elif req_argv and len(req_argv) >= 3 and os.path.basename(str(req_argv[0])) == "flatpak" and str(req_argv[1]) == "run":
                    for arg_tok in req_argv[2:]:
                        st_tok = str(arg_tok).strip()
                        if st_tok and not st_tok.startswith("-") and "." in st_tok:
                            flatpak_ids.append(st_tok)
                            break
                if target_path.lower().endswith(".desktop") and os.path.isfile(target_path):
                    try:
                        d_txt = read_text(target_path)
                        m_xfp = re.search(r"^X-Flatpak=(.+)$", d_txt, flags=re.M)
                        if m_xfp:
                            flatpak_ids.append(m_xfp.group(1).strip())
                        m_ex = re.search(r"flatpak\s+run\s+(?:--[^\s]+\s+)*([A-Za-z0-9_.-]+\.[A-Za-z0-9_.-]+)", d_txt)
                        if m_ex:
                            flatpak_ids.append(m_ex.group(1).strip())
                    except Exception:
                        pass

                if flatpak_ids and shutil.which("flatpak"):
                    uninstalled = False
                    extra = ["--delete-data"] if delete_saves else []
                    for fid in dict.fromkeys(flatpak_ids):
                        r = subprocess.run(["flatpak", "uninstall", "--user", "-y"] + extra + [fid], capture_output=True, text=True, timeout=90)
                        if r.returncode != 0:
                            r = subprocess.run(["flatpak", "uninstall", "-y"] + extra + [fid], capture_output=True, text=True, timeout=90)
                        if r.returncode == 0:
                            uninstalled = True
                            removed_paths.append("flatpak:" + fid)
                    _cleanup_config_entries(item_id)
                    lib.get(force=True)
                    save_note = "app data deleted" if delete_saves else "user data kept"
                    return self._json(200, {"ok": True, "uninstalled": uninstalled, "keptSaves": not delete_saves, "message": ("Uninstalled Flatpak (%s)" % save_note) if uninstalled else "Removed app"})

                # 2b. Snap uninstall
                snap_pkg = ""
                if runner == "snap" or req_source.lower() == "snap" or "/snap/" in target_path:
                    m_snap = re.search(r"/snap/(?:bin/)?([A-Za-z0-9_-]+)", target_path or " ".join(str(x) for x in (req_argv or [])))
                    if m_snap:
                        snap_pkg = m_snap.group(1)
                if snap_pkg and shutil.which("snap"):
                    r_sn = subprocess.run(["snap", "remove", snap_pkg], capture_output=True, text=True, timeout=90)
                    _cleanup_config_entries(item_id)
                    lib.get(force=True)
                    if r_sn.returncode == 0:
                        return self._json(200, {"ok": True, "uninstalled": True, "message": "Uninstalled Snap package " + snap_pkg})

                # 3. Heroic (Epic / GOG / Amazon) & standalone GOG real disk uninstall
                if runner in ("heroic-epic", "heroic-gog", "heroic-amazon", "nile", "gog-local") or store_app:
                    uninstalled_disk = False
                    if runner in ("nile", "heroic-amazon") and store_app and _find_nile_bin():
                        r_n = subprocess.run([_find_nile_bin(), "uninstall", store_app], capture_output=True, text=True, timeout=90)
                        if r_n.returncode == 0:
                            uninstalled_disk = True
                    heroic_jsons = [
                        os.path.join(HOME, ".config/heroic/legendaryConfig/legendary/installed.json"),
                        os.path.join(HOME, ".config/heroic/gog_store/installed.json"),
                        os.path.join(HOME, ".config/heroic/nile_config/nile/installed.json"),
                        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/legendaryConfig/legendary/installed.json"),
                        os.path.join(HOME, ".var/app/com.heroicgameslauncher.hgl/config/heroic/gog_store/installed.json"),
                    ]
                    protected_roots = {os.path.realpath(p) for p in ("/", HOME, "/usr", "/opt", "/var", os.path.join(HOME, "Desktop"), os.path.join(HOME, "Downloads"), os.path.join(HOME, "Documents"))}
                    for hj in heroic_jsons:
                        if not os.path.isfile(hj):
                            continue
                        try:
                            hdata = json.loads(read_text(hj) or "{}")
                        except Exception:
                            continue
                        changed_hj = False
                        if isinstance(hdata, dict) and store_app and store_app in hdata and isinstance(hdata[store_app], dict):
                            ip = str(hdata[store_app].get("install_path") or "").strip()
                            if ip and os.path.isdir(ip) and os.path.realpath(ip) not in protected_roots:
                                freed_bytes += _dir_size_bytes(ip, max_files=25000)
                                _rmtree_force(ip)
                                removed_paths.append(ip)
                                uninstalled_disk = True
                            del hdata[store_app]
                            changed_hj = True
                        elif isinstance(hdata, dict) and isinstance(hdata.get("installed"), list):
                            new_list = []
                            for ent in hdata["installed"]:
                                if isinstance(ent, dict) and str(ent.get("appName") or ent.get("app_id") or "") == store_app:
                                    ip = str(ent.get("install_path") or ent.get("path") or "").strip()
                                    if ip and os.path.isdir(ip) and os.path.realpath(ip) not in protected_roots:
                                        freed_bytes += _dir_size_bytes(ip, max_files=25000)
                                        _rmtree_force(ip)
                                        removed_paths.append(ip)
                                        uninstalled_disk = True
                                    changed_hj = True
                                else:
                                    new_list.append(ent)
                            if changed_hj:
                                hdata["installed"] = new_list
                        if changed_hj:
                            try:
                                with open(hj + ".tmp", "w", encoding="utf-8") as f:
                                    json.dump(hdata, f, indent=2)
                                os.replace(hj + ".tmp", hj)
                            except Exception:
                                pass
                    # Also remove standalone GOG folder if it contains goggame-<store_app>.info inside protected GOG roots
                    inst_dir = str((it and it.get("_installDir")) or "").strip()
                    if inst_dir and os.path.isdir(inst_dir) and os.path.realpath(inst_dir) not in protected_roots and store_app:
                        if os.path.isfile(os.path.join(inst_dir, "goggame-%s.info" % store_app)):
                            freed_bytes += _dir_size_bytes(inst_dir, max_files=25000)
                            _rmtree_force(inst_dir)
                            removed_paths.append(inst_dir)
                            uninstalled_disk = True
                    if delete_saves and store_app:
                        for gp in glob.glob(os.path.join(HOME, "Games/Heroic/Prefixes/*")):
                            if store_app.lower() in os.path.basename(gp).lower() and os.path.isdir(gp):
                                freed_bytes += _dir_size_bytes(gp, max_files=15000)
                                _rmtree_force(gp)
                                removed_paths.append(gp)
                    lib.get(force=True)
                    freed_lbl = _fmt_freed(freed_bytes)
                    save_note = "saves & prefix deleted" if delete_saves else "saves & prefix kept"
                    return self._json(200, {"ok": True, "removed": uninstalled_disk, "freedBytes": freed_bytes, "keptSaves": not delete_saves, "message": "Uninstalled%s (%s)" % ((" · freed " + freed_lbl) if freed_lbl else "", save_note)})

                # 4. Custom / native local game / .desktop app / AppImage removal
                _cleanup_config_entries(item_id)
                safe_home = os.path.realpath(HOME)
                local_apps_dir = os.path.realpath(os.path.join(HOME, ".local/share/applications"))
                if target_path and os.path.exists(target_path):
                    rp = os.path.realpath(target_path)
                    if rp.startswith(safe_home + os.sep) and rp.lower().endswith(".appimage") and os.path.isfile(rp):
                        try:
                            freed_bytes += os.path.getsize(rp)
                            os.remove(rp)
                            removed_paths.append(rp)
                        except OSError:
                            pass
                    elif rp.startswith(local_apps_dir + os.sep) and rp.lower().endswith(".desktop") and os.path.isfile(rp):
                        try:
                            os.remove(rp)
                            removed_paths.append(rp)
                        except OSError:
                            pass
                # Check if auto-detected system .desktop still keeps item visible after cleanup; if so, hide it
                lib.get(force=True)
                if item_id and any(x.get("id") == item_id for x in lib.items):
                    update_user_config(lambda d: d.__setitem__("hidden", list(dict.fromkeys((d.get("hidden") or []) + [item_id]))))
                    lib.get(force=True)
            else:
                # Dry-launch / test mode cleanup
                _cleanup_config_entries(item_id)
                lib.get(force=True)
            freed_lbl = _fmt_freed(freed_bytes)
            msg = ("Uninstalled " + req_title if removed_paths else "Removed " + req_title) + ((" · freed " + freed_lbl) if freed_lbl else "")
            return self._json(200, {"ok": True, "uri": uri, "removed": bool(removed_paths), "freedBytes": freed_bytes, "keptSaves": not delete_saves, "message": msg})

        if path == "/api/remove-game":
            cid = str(req.get("id", ""))
            if not re.match(r"^[A-Za-z0-9_.:-]+$", cid):
                return self._json(400, {"error": "Invalid id"})
            def rem(d):
                lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
                d["custom_games"] = [c for c in lst if not (isinstance(c, dict) and c.get("id") == cid)]
            try:
                update_user_config(rem)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            log("Removed custom game:", cid)
            return self._json(200, {"ok": True})

        if path == "/api/system/install-app":
            app_info = req.get("app")
            if not isinstance(app_info, dict) or not app_info.get("title"):
                return self._json(400, {"error": "Invalid app info"})
            title = str(app_info["title"]).strip()[:80]
            p = str(app_info.get("_path") or "")
            argv = [str(x) for x in app_info.get("_argv")] if isinstance(app_info.get("_argv"), list) else []
            if not p and not argv:
                return self._json(400, {"error": "No executable path or command for this app"})
            itype = app_info.get("type") if app_info.get("type") in ("game", "app") else "app"
            source = str(app_info.get("source") or "Added").strip()[:40]
            cid = str(app_info.get("id") or "")
            if not re.match(r"^[A-Za-z0-9_.:-]+$", cid):
                cid = custom_id(title, p or " ".join(argv) or title)

            applied_art = {}
            for kind in ("grid", "hero", "logo"):
                art_val = app_info.get(kind)
                if isinstance(art_val, str) and art_val.strip():
                    try:
                        applied_art[kind] = download_media_asset(cid, kind, art_val.strip())
                    except Exception:
                        pass

            def add_scanned(d):
                lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
                if not any(isinstance(c, dict) and (c.get("id") == cid or str(c.get("title", "")).lower() == title.lower()) for c in lst):
                    entry = {"id": cid, "title": title, "type": itype, "source": source, "addedAt": int(time.time())}
                    if p:
                        entry["path"] = p
                    if argv:
                        entry["argv"] = argv
                    lst.append(entry)
                d["custom_games"] = lst
                if applied_art:
                    ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                    iov = ov.get(cid) if isinstance(ov.get(cid), dict) else {}
                    iov.update(applied_art)
                    ov[cid] = iov
                    d["media_overrides"] = ov
                if app_info.get("sgdbId"):
                    mc = d.get("meta_cache") if isinstance(d.get("meta_cache"), dict) else {}
                    cur_m = mc.get(cid) if isinstance(mc.get(cid), dict) else {}
                    cur_m["sgdbId"] = int(app_info["sgdbId"])
                    mc[cid] = cur_m
                    d["meta_cache"] = mc
                if app_info.get("musicDisabled"):
                    msc = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                    msc[cid] = {"status": "disabled", "title": "", "source": "", "url": "", "candidates": []}
                    d["music_cache"] = msc
                    ui = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                    muted = list(ui.get("mutedThemeIds")) if isinstance(ui.get("mutedThemeIds"), list) else []
                    if cid not in muted:
                        muted.append(cid)
                    ui["mutedThemeIds"] = muted
                    d["ui"] = ui
                elif app_info.get("music"):
                    msc = d.get("music_cache") if isinstance(d.get("music_cache"), dict) else {}
                    m_url = str(app_info["music"])
                    m_title = str(app_info.get("musicTitle") or (title + " Theme"))
                    m_src = str(app_info.get("musicSource") or "User Picked")
                    msc[cid] = {"status": "ok", "title": m_title, "source": m_src, "url": m_url, "candidates": [{"title": m_title, "url": m_url, "source": m_src}]}
                    d["music_cache"] = msc
                if isinstance(app_info.get("tabAssignments"), list):
                    ui = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                    ta = ui.get("tabAssignments") if isinstance(ui.get("tabAssignments"), dict) else {}
                    ta[cid] = [str(x) for x in app_info.get("tabAssignments") if str(x).strip()]
                    ui["tabAssignments"] = ta
                    d["ui"] = ui
                if isinstance(app_info.get("customTabIds"), list):
                    ui = d.get("ui") if isinstance(d.get("ui"), dict) else {}
                    ct_list = ui.get("customTabs") if isinstance(ui.get("customTabs"), list) else []
                    wanted_ct = {str(x) for x in app_info.get("customTabIds")}
                    for ct in ct_list:
                        if isinstance(ct, dict) and ct.get("id") in wanted_ct:
                            ids = list(ct.get("itemIds")) if isinstance(ct.get("itemIds"), list) else []
                            if cid not in ids:
                                ids.append(cid)
                            ct["itemIds"] = ids
                    ui["customTabs"] = ct_list
                    d["ui"] = ui

            try:
                update_user_config(add_scanned)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            log("Installed native app:", title)
            return self._json(200, {"ok": True, "id": cid})

        if path == "/api/fix-match/apply":
            item_id = str(req.get("id") or "")
            it = lib.by_id(item_id, include_catalog=True)
            if not it or not re.match(r"^[A-Za-z0-9_.:-]+$", item_id):
                return self._json(404, {"error": "Item not found"})
            next_title = str(req.get("title") or "").strip()[:80]
            update_title = req.get("updateTitle", True)
            update_art = req.get("updateArt", True)
            steam_appid = int(req.get("steamAppId") or 0) or 0
            sgdb_id = int(req.get("sgdbId") or 0) or 0
            cfg = load_config()
            if not sgdb_id and next_title:
                m = sgdb_search(next_title, cfg)
                if m:
                    sgdb_id = m[0]["id"]
            if not steam_appid and next_title:
                try:
                    srch = _http_get_json("https://store.steampowered.com/api/storesearch/?term=%s&l=english&cc=US" % urllib.parse.quote(next_title), timeout=6)
                    s_items = srch.get("items") if isinstance(srch, dict) else []
                    if isinstance(s_items, list) and s_items:
                        best_s = next((x for x in s_items if str(x.get("name") or "").strip().lower() == next_title.lower()), s_items[0])
                        if best_s and best_s.get("id"):
                            steam_appid = int(best_s["id"])
                except Exception:
                    pass
            info_updates = {}
            if steam_appid:
                info_updates["appid"] = steam_appid
                try:
                    det = _http_get_json("https://store.steampowered.com/api/appdetails?appids=%d&l=english" % steam_appid, timeout=7)
                    d = (det.get(str(steam_appid)) or {}).get("data")
                    if isinstance(d, dict):
                        info_updates["description"] = _strip_html(d.get("short_description"))
                        info_updates["genres"] = [g.get("description") for g in (d.get("genres") or []) if g.get("description")][:4]
                        info_updates["releaseDate"] = (d.get("release_date") or {}).get("date") or ""
                        info_updates["developers"] = d.get("developers") or []
                        info_updates["infoChecked"] = True
                except Exception:
                    pass
            # Fallback to Wikipedia REST summary for non-Steam apps/emulators/games so description always refreshes
            if not info_updates.get("description") and next_title:
                try:
                    wiki = _http_get_json("https://en.wikipedia.org/api/rest_v1/page/summary/%s" % urllib.parse.quote(next_title.replace(" ", "_")), timeout=5)
                    if isinstance(wiki, dict) and wiki.get("extract") and wiki.get("type") != "disambiguation":
                        info_updates["description"] = str(wiki["extract"]).strip()[:480]
                        info_updates["infoChecked"] = True
                except Exception:
                    pass
            if sgdb_id:
                info_updates["sgdbId"] = sgdb_id
            info_updates["sgdbChecked"] = True
            applied_art = {}
            if update_art and sgdb_id:
                for kind in ("grid", "hero", "logo"):
                    assets = sgdb_assets(sgdb_id, kind, cfg, types="all")
                    chosen = pick_preferred_sgdb_asset(assets, kind)
                    if chosen and chosen.get("url"):
                        try:
                            applied_art[kind] = download_media_asset(item_id, kind, chosen["url"])
                        except Exception:
                            pass
            def apply_fm(d):
                if update_title and next_title:
                    tov = d.get("title_overrides") if isinstance(d.get("title_overrides"), dict) else {}
                    tov[item_id] = next_title
                    d["title_overrides"] = tov
                # Clear stale manual description override so old text never persists after Fix Match
                dov = d.get("description_overrides") if isinstance(d.get("description_overrides"), dict) else {}
                if item_id in dov:
                    del dov[item_id]
                    d["description_overrides"] = dov
                mc = d.get("meta_cache") if isinstance(d.get("meta_cache"), dict) else {}
                cur = dict(mc.get(item_id)) if isinstance(mc.get(item_id), dict) else {}
                # Purge stale description & metadata fields before merging new match info
                for stale_k in ("description", "genres", "releaseDate", "developers", "infoChecked"):
                    cur.pop(stale_k, None)
                cur.update(info_updates)
                mc[item_id] = cur
                d["meta_cache"] = mc
                if applied_art:
                    ov = d.get("media_overrides") if isinstance(d.get("media_overrides"), dict) else {}
                    iov = ov.get(item_id) if isinstance(ov.get(item_id), dict) else {}
                    iov.update(applied_art)
                    ov[item_id] = iov
                    d["media_overrides"] = ov
            update_user_config(apply_fm)
            lib.get(force=True)
            updated = next((g for g in lib.public()["games"] if g["id"] == item_id), None)
            return self._json(200, {"ok": True, "item": updated, "info": info_updates})

        if path == "/api/registry/check-installed":
            eid = str(req.get("id") or "").strip()
            entry = next((e for e in CURATED_REGISTRY_CATALOG if e["id"] == eid), None) or _DYNAMIC_REGISTRY_MAP.get(eid)
            if not entry:
                return self._json(200, {"ok": True, "installed": False})
            lib_items, _ = lib.get()
            det = _detect_registry_existing_install(entry, lib_items, load_config())
            return self._json(200, {"ok": True, **det})

        if path == "/api/registry/mark-installed":
            eid = str(req.get("id") or "").strip()
            entry = next((e for e in CURATED_REGISTRY_CATALOG if e["id"] == eid), None) or _DYNAMIC_REGISTRY_MAP.get(eid)
            if not entry:
                return self._json(404, {"error": "Unknown curated registry app"})
            lib_items, _ = lib.get()
            det = _detect_registry_existing_install(entry, lib_items, load_config())
            cid = "registry-" + re.sub(r"[^A-Za-z0-9_-]+", "-", str(eid)).strip("-")
            if det.get("kind") == "library" and det.get("existingId"):
                return self._json(200, {"ok": True, "id": det["existingId"], "message": "%s is already in your library!" % entry["title"]})
            is_emu = entry.get("category") == "emulator" or entry.get("discoverGroup") == "emulators"
            itype = "game" if (is_emu or entry.get("discoverGroup") == "games" or entry.get("type") == "game") else "app"
            src = "Emulator" if is_emu else ("Game" if itype == "game" else "App")
            def link_existing(d):
                lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
                rec = next((c for c in lst if isinstance(c, dict) and c.get("id") == cid), None)
                if rec is None:
                    rec = {"id": cid}
                    lst.append(rec)
                rec.update({
                    "title": entry["title"],
                    "type": itype,
                    "source": src,
                    "addedAt": int(time.time()),
                })
                if det.get("path"):
                    rec["path"] = det["path"]
                if det.get("argv"):
                    rec["argv"] = det["argv"]
                d["custom_games"] = lst
            update_user_config(link_existing)
            lib.get(force=True)
            return self._json(200, {"ok": True, "id": cid, "message": "Moved %s to Installed using your existing installation!" % entry["title"]})

        if path == "/api/registry/install":
            eid = str(req.get("id") or "").strip()
            entry = next((e for e in CURATED_REGISTRY_CATALOG if e["id"] == eid), None) or _DYNAMIC_REGISTRY_MAP.get(eid)
            if not entry:
                return self._json(404, {"error": "Unknown curated registry app"})
            if (_REGISTRY_JOBS.get(eid) or {}).get("status") == "installing":
                return self._json(200, {"ok": True, "job": _REGISTRY_JOBS[eid]})
            job = {"id": eid, "title": entry["title"], "status": "installing", "progress": 15, "message": "Preparing %s..." % entry["title"]}
            _REGISTRY_JOBS[eid] = job
            threading.Thread(target=_run_registry_install_worker, args=(entry, lib), daemon=True).start()
            return self._json(200, {"ok": True, "job": job})

        return self._send(404, b"not found")


# ---------------------------------------------------------------- browser / native shell host
def shell_candidates(url, session_mode=False):
    """Return ordered list of (backend_name, argv) candidates for resilient failover."""
    preferred_shell = (os.environ.get("COUCH_DE_SHELL_BACKEND") or _de_read_session_conf().get("shell") or "auto").lower()
    shell_host = os.path.join(APP_DIR, "session", "buildslate-de-shell.py")
    candidates = []

    def _probe_host(backend_name):
        if not os.path.isfile(shell_host):
            return False
        try:
            chk = subprocess.run(
                [sys.executable, shell_host, "--probe", "--backend", backend_name],
                capture_output=True,
                timeout=4,
            )
            return chk.returncode == 0
        except Exception:
            return False

    def _launch_url_for_candidate():
        p = urlparse(url)
        if p.scheme in ("http", "https") and p.netloc:
            return "%s://%s/auth/launch?nonce=%s" % (p.scheme, p.netloc, _mint_launch_nonce(30.0))
        return url

    if preferred_shell not in ("chromium", "firefox"):
        if preferred_shell in ("auto", "webkitgtk") and _probe_host("webkitgtk"):
            candidates.append(("webkitgtk", [sys.executable, shell_host, _launch_url_for_candidate(), "--reload-url", url, "--backend", "webkitgtk"]))
        if preferred_shell in ("auto", "qtwebengine") and _probe_host("qtwebengine"):
            candidates.append(("qtwebengine", [sys.executable, shell_host, _launch_url_for_candidate(), "--reload-url", url, "--backend", "qtwebengine"]))

    profile = os.path.join(CONFIG_DIR, "browser-profile")
    os.makedirs(profile, exist_ok=True)
    is_x11 = (os.environ.get("XDG_SESSION_TYPE", "").lower() == "x11") and not os.environ.get("WAYLAND_DISPLAY")

    ch = chromium_path()
    if ch:
        # Clear stale SingletonLock files left behind by prior crashed sessions so Chromium never exits early
        for lock_name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
            lp = os.path.join(profile, lock_name)
            try:
                if os.path.lexists(lp):
                    os.unlink(lp)
            except Exception:
                pass
        ozone_flag = "--ozone-platform=x11" if is_x11 else "--ozone-platform-hint=auto"
        ch_cmd = [
            ch, "--kiosk", "--class=buildslate-de-shell", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check",
            "--autoplay-policy=no-user-gesture-required", "--disable-infobars",
            "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
            "--enable-features=VaapiVideoDecoder,VaapiIgnoreDriverChecks", ozone_flag, _launch_url_for_candidate(),
        ]
        if preferred_shell == "chromium":
            candidates.insert(0, ("chromium", ch_cmd))
        else:
            candidates.append(("chromium", ch_cmd))

    ff = which_any("firefox")
    if ff:
        try:
            with open(os.path.join(profile, "user.js"), "w") as f:
                f.write(
                    'user_pref("media.autoplay.default", 0);\n'
                    'user_pref("media.autoplay.blocking_policy", 0);\n'
                    'user_pref("browser.shell.checkDefaultBrowser", false);\n'
                    'user_pref("media.ffmpeg.vaapi.enabled", true);\n'
                )
        except Exception:
            pass
        ff_cmd = [ff, "--kiosk", "--no-remote", "--profile", profile, _launch_url_for_candidate()]
        if preferred_shell == "firefox":
            candidates.insert(0, ("firefox", ff_cmd))
        else:
            candidates.append(("firefox", ff_cmd))

    return candidates


def browser_command(url, session_mode=False):
    cands = shell_candidates(url, session_mode=session_mode)
    if not cands:
        return None
    name, cmd = cands[0]
    os.environ["COUCH_DE_SHELL_ACTIVE"] = name
    return cmd


# ---------------------------------------------------------------- installer (desktop icon + native DE)
def install():
    dest = os.path.join(HOME, ".local/share/buildslate-de")
    prev_dest = dest + ".prev"
    os.makedirs(dest, exist_ok=True)

    # Save previous app-mode install into ~/.local/share/buildslate-de.prev before overwriting (preserves steamcmd/ and never touches ~/.config)
    backed_up_prev = False
    prev_ver = ""
    if os.path.isfile(os.path.join(dest, "launcher.py")) and os.path.realpath(APP_DIR) != os.path.realpath(dest):
        prev_ver = _read_launcher_version(os.path.join(dest, "launcher.py"))
        backed_up_prev = _backup_user_de_tree(dest, prev_dest)

    for name in _DE_RUNTIME_FILES:
        src, dst = os.path.join(APP_DIR, name), os.path.join(dest, name)
        if os.path.isfile(src) and os.path.realpath(src) != os.path.realpath(dst):
            shutil.copy2(src, dst)

    for sub in ("js", "session"):
        s_src = os.path.join(APP_DIR, sub)
        s_dst = os.path.join(dest, sub)
        if os.path.isdir(s_src) and os.path.realpath(s_src) != os.path.realpath(s_dst):
            os.makedirs(s_dst, exist_ok=True)
            for fn in os.listdir(s_src):
                sp = os.path.join(s_src, fn)
                if os.path.isfile(sp):
                    shutil.copy2(sp, os.path.join(s_dst, fn))

    native_src = os.path.join(APP_DIR, "native")
    native_dst = os.path.join(dest, "native")
    if os.path.isdir(native_src) and os.path.realpath(native_src) != os.path.realpath(native_dst):
        shutil.copytree(
            native_src,
            native_dst,
            dirs_exist_ok=True,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "build", "tests"),
        )

    _chmod_de_tree_exec(dest)
    if backed_up_prev:
        _write_pending_update_marker(dest, prev_dest, VERSION, prev_ver)

    runner_path = os.path.join(dest, "session", "buildslate-de-app-runner")
    exec_line = (
        'Exec=bash "%s"' % runner_path
        if os.path.isfile(runner_path)
        else 'Exec=python3 "%s"' % os.path.join(dest, "launcher.py")
    )
    entry = (
        "[Desktop Entry]\nType=Application\nName=BuildSlateDE\nComment=BuildSlateDE & Game Launcher\n"
        "%s\nIcon=%s\nTerminal=false\nCategories=Game;System;\n"
        % (exec_line, os.path.join(dest, "icon.svg"))
    )
    placed = []
    apps = os.path.join(HOME, ".local/share/applications")
    os.makedirs(apps, exist_ok=True)
    targets = [os.path.join(apps, "buildslate-de.desktop")]

    desk = None
    try:
        out = subprocess.run(["xdg-user-dir", "DESKTOP"], capture_output=True, text=True, timeout=5).stdout.strip()
        desk = out or None
    except Exception:
        pass
    desk = desk or os.path.join(HOME, "Desktop")
    if os.path.isdir(desk):
        targets.append(os.path.join(desk, "Launcher.desktop"))

    for t in targets:
        with open(t, "w") as f:
            f.write(entry)
        os.chmod(t, 0o755)
        if shutil.which("gio"):
            subprocess.run(["gio", "set", t, "metadata::trusted", "true"], capture_output=True)
        placed.append(t)
    log("Installed to", dest, "and", ", ".join(placed))
    extra_prev = (
        "\nPrevious version (v%s) was saved in %s." % (prev_ver or "unknown", prev_dest)
        if backed_up_prev
        else ""
    )
    info("BuildSlateDE %s is installed.%s\n\nTo install as a full Native Linux Desktop Environment at your login screen, run:\nsudo %s/install-de.sh" % (VERSION, extra_prev, dest))
    return 0


def install_desktop_environment(uninstall=False):
    script = os.path.join(APP_DIR, "install-de.sh")
    if not os.path.isfile(script):
        alert("install-de.sh not found next to launcher.py")
        return 1
    cmd = ["bash", script]
    if uninstall:
        cmd.append("--uninstall")
    return subprocess.call(cmd)


def _last_native_error_path():
    return os.path.join(_state_dir(), "last-native-error.txt")


def _read_last_native_error():
    try:
        with open(_last_native_error_path(), "r", encoding="utf-8", errors="replace") as f:
            return f.read().strip()[:400]
    except Exception:
        return ""


def _write_last_native_error(msg):
    path = _last_native_error_path()
    text = str(msg or "").strip()[:400]
    try:
        if not text:
            if os.path.exists(path):
                os.remove(path)
            return
        os.makedirs(_state_dir(), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        os.replace(tmp, path)
    except Exception:
        pass


def _force_native_path():
    return os.path.join(_state_dir(), "force-native")


def _is_force_native():
    if os.environ.get("BUILDSLATE_FORCE_NATIVE") == "1":
        return True
    try:
        with open(_force_native_path(), "r", encoding="utf-8", errors="ignore") as f:
            return f.read().strip().lower() in ("1", "true", "yes", "on", "native")
    except Exception:
        return False


def _set_force_native(enabled):
    flag = bool(enabled)
    path = _force_native_path()
    try:
        if not flag:
            os.environ.pop("BUILDSLATE_FORCE_NATIVE", None)
            if os.path.exists(path):
                os.remove(path)
            return
        os.makedirs(_state_dir(), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write("1\n")
        os.replace(tmp, path)
    except Exception as e:
        log("Warning: could not update force-native:", e)


def _prompt_force_native_failure(reason_text, log_path):
    """Show a zero-terminal native dialog when Force Native is ON and Native Shell crashed."""
    msg = (
        "Force Native Shell is enabled, so BuildSlateDE did not silently switch to the Web Shell.\n\n"
        "Reason: %s\n\n"
        "Log: %s\n\n"
        "Retry Native Shell, or disable Force Native and open the Web Shell?"
    ) % (reason_text or "Native shell exited unexpectedly.", log_path)
    if shutil.which("kdialog"):
        try:
            rc = subprocess.call(
                [
                    "kdialog",
                    "--title", "BuildSlateOS Native Shell Error",
                    "--yesno", msg,
                    "--yes-label", "Retry Native Shell",
                    "--no-label", "Open Web Shell",
                ],
                timeout=300,
            )
            return "retry" if rc == 0 else "web"
        except Exception:
            pass
    if shutil.which("zenity"):
        try:
            rc = subprocess.call(
                [
                    "zenity", "--question",
                    "--title=BuildSlateOS Native Shell Error",
                    "--text=" + msg,
                    "--ok-label=Retry Native Shell",
                    "--cancel-label=Open Web Shell",
                ],
                timeout=300,
            )
            return "retry" if rc == 0 else "web"
        except Exception:
            pass
    return "exit"


def _ui_mode_path():
    return os.path.join(_state_dir(), "ui-mode")


def _get_ui_mode():
    if _is_force_native():
        return "native"
    try:
        with open(_ui_mode_path(), "r", encoding="utf-8", errors="ignore") as f:
            val = f.read().strip().lower()
            if val == "legacy":
                return "legacy"
    except Exception:
        pass
    return "native"


def _set_ui_mode(mode):
    clean = "legacy" if str(mode).strip().lower() == "legacy" else "native"
    try:
        os.makedirs(_state_dir(), exist_ok=True)
        mp = _ui_mode_path()
        tmp = mp + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(clean + "\n")
        os.replace(tmp, mp)
    except Exception as e:
        log("Warning: could not update ui-mode:", e)


def _native_qt_ready():
    try:
        import importlib.util
        has_pyside = importlib.util.find_spec("PySide6") is not None
    except Exception:
        has_pyside = False
    ls_paths = (
        "/usr/lib64/libLayerShellQtInterface.so",
        "/usr/lib64/libLayerShellQtInterface.so.6",
        "/usr/lib/libLayerShellQtInterface.so",
        "/usr/lib/x86_64-linux-gnu/libLayerShellQtInterface.so",
        "/usr/lib/aarch64-linux-gnu/libLayerShellQtInterface.so",
    )
    return has_pyside and any(os.path.exists(p) for p in ls_paths)


def _check_native_pyside_modules():
    """Verify PySide6 + QtCore/QtGui/QtQml/QtQuick specs without importing GUI libs."""
    import importlib.util
    required = ("PySide6", "PySide6.QtCore", "PySide6.QtGui", "PySide6.QtQml", "PySide6.QtQuick")
    for mod in required:
        try:
            if importlib.util.find_spec(mod) is None:
                return False, mod
        except Exception:
            return False, mod
    return True, ""


def _desktop_ui_mode_info():
    native_entry = os.path.join(APP_DIR, "native", "ui", "shell", "main.py")
    native_exists = os.path.isfile(native_entry)
    pyside_ok, missing_mod = _check_native_pyside_modules()
    fallback_msg = _LAST_NATIVE_FALLBACK_REASON or _read_last_native_error()
    if not fallback_msg and native_exists and not pyside_ok:
        fallback_msg = "Missing Python Qt6 module: %s (run System Update to install python3-pyside6)." % (missing_mod or "PySide6")
    return {
        "ok": True,
        "activeShell": "native" if _NATIVE_SHELL_ACTIVE else "web",
        "mode": _get_ui_mode(),
        "forceNative": _is_force_native(),
        "nativeEntryExists": native_exists,
        "pysideAvailable": pyside_ok,
        "missingModule": missing_mod,
        "nativeReady": _native_qt_ready(),
        "canSwitchToNative": native_exists and pyside_ok,
        "lastError": fallback_msg,
        "version": VERSION,
    }


def _desktop_set_ui_mode(req_body=None):
    req = req_body if isinstance(req_body, dict) else {}
    has_force_toggle = "forceNative" in req
    raw_mode = str(req.get("mode") or "").strip().lower()
    if not raw_mode and has_force_toggle:
        force_val = bool(req.get("forceNative"))
        _set_force_native(force_val)
        if force_val:
            _set_ui_mode("native")
            os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)
        return 200, {
            "ok": True,
            "mode": _get_ui_mode(),
            "forceNative": _is_force_native(),
            "restarting": False,
            "switching": False,
            "message": (
                "Force Native Shell on Boot enabled. BuildSlateDE will refuse to silently fall back to the Web Shell."
                if force_val
                else "Force Native Shell on Boot disabled. Automatic Web fallback is back on."
            ),
            "version": VERSION,
        }
    if raw_mode not in ("native", "legacy"):
        return 400, {"ok": False, "error": "mode must be 'native' or 'legacy'"}
    info = _desktop_ui_mode_info()
    if raw_mode == "native":
        if not info["nativeEntryExists"]:
            return 400, {"ok": False, "error": "The new native shell files are not present in this install yet."}
        if not info["pysideAvailable"]:
            return 400, {
                "ok": False,
                "error": "PySide6 is not installed on this PC yet. Run System Update to install it automatically.",
            }
    if has_force_toggle:
        _set_force_native(bool(req.get("forceNative")))
    elif raw_mode == "legacy":
        _set_force_native(False)
    _set_ui_mode(raw_mode)
    if raw_mode == "native":
        os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)
    want_restart = bool(req.get("restart", False))
    will_restart = bool(want_restart and not DRY_LAUNCH)
    msg = (
        "Switching to the new BuildSlateOS native shell…"
        if raw_mode == "native"
        else "Switching to the legacy web shell (v0.7.41 UI)…"
    )
    if will_restart:
        global _SHELL_SWITCH_TARGET
        if raw_mode == "native":
            has_managed = (
                (_LAUNCHER_BROWSER_PROC is not None and _LAUNCHER_BROWSER_PROC.poll() is None)
                or bool(_launcher_browser_pids())
            )
            if not has_managed:
                will_restart = False
                msg = "Saved Native Shell mode. Restart BuildSlateDE to open the native shell."
            else:
                _SHELL_SWITCH_TARGET = raw_mode
                def _delayed_switch_to_native():
                    time.sleep(0.3)
                    _terminate_launcher_browsers()
                threading.Thread(target=_delayed_switch_to_native, daemon=True, name="ui-mode-switch-native").start()
        else:
            _SHELL_SWITCH_TARGET = raw_mode
            def _delayed_switch_restart():
                time.sleep(0.3)
                _perform_power_action("restart")
            threading.Thread(target=_delayed_switch_restart, daemon=True, name="ui-mode-restart").start()
    return 200, {
        "ok": True,
        "mode": raw_mode,
        "forceNative": _is_force_native(),
        "restarting": will_restart,
        "switching": will_restart,
        "message": msg if want_restart else ("Saved UI mode: %s" % raw_mode),
        "version": VERSION,
    }


def _build_native_shell_launch_profiles(base_env):
    """Return ordered (label, env_patch) launch profiles: default -> xcb -> software."""
    profiles = []
    explicit_plat = str(base_env.get("QT_QPA_PLATFORM") or "").strip()
    has_wayland = bool(base_env.get("WAYLAND_DISPLAY"))
    has_display = bool(base_env.get("DISPLAY"))

    if explicit_plat:
        primary_plat = explicit_plat
        primary_label = explicit_plat
    elif has_wayland:
        primary_plat = "wayland;xcb"
        primary_label = "wayland;xcb"
    elif has_display:
        primary_plat = "xcb"
        primary_label = "xcb"
    else:
        primary_plat = ""
        primary_label = "default"

    primary_patch = {}
    if primary_plat:
        primary_patch["QT_QPA_PLATFORM"] = primary_plat
    profiles.append((primary_label, primary_patch))

    # If Wayland compositor negotiation crashes (or qt6-qtwayland is missing/broken),
    # try XWayland (xcb) explicitly before giving up.
    if has_display and primary_plat != "xcb":
        profiles.append(("xcb", {"QT_QPA_PLATFORM": "xcb"}))

    # Final safety net: Qt Quick software renderer bypasses GPU/Mesa/Vulkan/EGL crashes.
    sw_plat = "xcb" if has_display else primary_plat
    sw_patch = {
        "QT_QUICK_BACKEND": "software",
        "QSG_RHI_BACKEND": "software",
        "LIBGL_ALWAYS_SOFTWARE": "1",
    }
    if sw_plat:
        sw_patch["QT_QPA_PLATFORM"] = sw_plat
    sw_label = "%s+software" % (sw_plat or "default")
    if base_env.get("QT_QUICK_BACKEND") != "software":
        profiles.append((sw_label, sw_patch))

    return profiles


def _try_launch_native_shell(session_mode=False, backend_url="", session_token=""):
    global _LAST_NATIVE_FALLBACK_REASON, _NATIVE_SHELL_ACTIVE, _NATIVE_SHELL_PROC
    force_native = _is_force_native()
    native_entry = os.path.join(APP_DIR, "native", "ui", "shell", "main.py")
    if not os.path.isfile(native_entry):
        _LAST_NATIVE_FALLBACK_REASON = "Native shell files are missing from this install."
        _write_last_native_error(_LAST_NATIVE_FALLBACK_REASON)
        return None
    if not force_native and os.environ.get("BUILDSLATE_FORCE_LEGACY") == "1":
        return None
    if not force_native and _get_ui_mode() == "legacy":
        return None
    pyside_ok, missing_mod = _check_native_pyside_modules()
    if not pyside_ok:
        _LAST_NATIVE_FALLBACK_REASON = (
            "Missing Python Qt6 module: %s (run System Update to install python3-pyside6)."
            % (missing_mod or "PySide6")
        )
        _write_last_native_error(_LAST_NATIVE_FALLBACK_REASON)
        log("Native shell skipped:", _LAST_NATIVE_FALLBACK_REASON)
        return None

    base_env = dict(os.environ)
    base_env.pop("COUCH_DE_SHELL_ACTIVE", None)
    base_env["BUILDSLATE_DE_HOME"] = APP_DIR
    base_env["BUILDSLATE_MANAGED_LAUNCH"] = "1"
    if backend_url:
        base_env["BUILDSLATE_BACKEND_URL"] = str(backend_url).rstrip("/")
    if session_token:
        base_env["BUILDSLATE_SESSION_TOKEN"] = str(session_token)
    if session_mode:
        base_env["BUILDSLATE_DE_SESSION"] = "1"

    profiles = _build_native_shell_launch_profiles(base_env)
    max_attempts = len(profiles)
    attempt = 0
    rc = 0
    elapsed = 0.0
    last_profile_label = profiles[0][0]
    tried_labels = []
    log_path = os.path.join(_state_dir(), "native-shell.log")
    while attempt < max_attempts:
        profile_label, env_patch = profiles[attempt]
        attempt += 1
        last_profile_label = profile_label
        tried_labels.append(profile_label)
        env = dict(base_env)
        env.update(env_patch)
        _LAST_NATIVE_FALLBACK_REASON = ""
        _write_last_native_error("")
        _NATIVE_SHELL_ACTIVE = True
        _stop_native_overlay_host()
        try:
            os.makedirs(_state_dir(), exist_ok=True)
        except Exception:
            pass
        log(
            "Launching Native BuildSlateOS Qt6/QML shell:",
            native_entry,
            "(backend:", backend_url or "offline",
            ", profile=%s, forceNative=%s, attempt=%d/%d)" % (profile_label, force_native, attempt, max_attempts),
        )
        started_at = time.monotonic()
        log_fh = None
        try:
            log_fh = open(log_path, "w", encoding="utf-8", errors="replace")
            proc = subprocess.Popen(
                [sys.executable, native_entry],
                env=env,
                stdout=log_fh,
                stderr=log_fh,
                start_new_session=True,
            )
            _NATIVE_SHELL_PROC = proc
            rc = proc.wait()
        except Exception as e:
            _LAST_NATIVE_FALLBACK_REASON = "Native shell failed to start (%s): %s" % (profile_label, e)
            _write_last_native_error(_LAST_NATIVE_FALLBACK_REASON)
            log("Native shell failed to start (%s): %s" % (profile_label, e))
            rc = 1
        finally:
            _NATIVE_SHELL_PROC = None
            _NATIVE_SHELL_ACTIVE = False
            if log_fh is not None:
                try:
                    log_fh.close()
                except Exception:
                    pass
        elapsed = time.monotonic() - started_at
        if rc == 42:
            _LAST_NATIVE_FALLBACK_REASON = ""
            _write_last_native_error("")
            _set_force_native(False)
            log("User requested switch back to legacy web shell (v0.7.41 UI).")
            os.environ["BUILDSLATE_FORCE_LEGACY"] = "1"
            return None
        if rc == 0:
            _write_last_native_error("")
            return 0
        if attempt < max_attempts and elapsed < 15.0:
            log(
                "Native shell exited early (profile=%s, rc=%s after %.1fs) — retrying with next fallback profile (%s)..."
                % (profile_label, rc, elapsed, profiles[attempt][0])
            )
            time.sleep(0.6)
            continue
        break

    if rc != 0 and elapsed < 15.0:
        tail_detail = ""
        try:
            with open(log_path, "r", encoding="utf-8", errors="replace") as rf:
                raw_lines = [ln.strip() for ln in rf.read().splitlines() if ln.strip()]
                meaningful = [
                    ln for ln in raw_lines
                    if ln.lower() not in ("failed to load main.qml",)
                ]
                chosen = meaningful[-8:] if meaningful else raw_lines[-8:]
                if chosen:
                    tail_detail = " | ".join(chosen)[:600]
        except Exception:
            pass
        tried_str = " -> ".join(tried_labels) if tried_labels else last_profile_label
        _LAST_NATIVE_FALLBACK_REASON = (
            "Native shell exited (code %s, tried %s): %s" % (rc, tried_str, tail_detail)
            if tail_detail
            else "Native shell crashed on startup (code %s after %.1fs, tried %s). Check %s" % (rc, elapsed, tried_str, log_path)
        )
        _write_last_native_error(_LAST_NATIVE_FALLBACK_REASON)
        if force_native:
            log("Force Native active: refusing silent Web fallback (rc=%s after %.1fs, tried=%s). %s" % (rc, elapsed, tried_str, tail_detail))
            choice = _prompt_force_native_failure(_LAST_NATIVE_FALLBACK_REASON, log_path)
            if choice == "retry":
                return _try_launch_native_shell(session_mode=session_mode, backend_url=backend_url, session_token=session_token)
            if choice == "web":
                _set_force_native(False)
                _set_ui_mode("legacy")
                os.environ["BUILDSLATE_FORCE_LEGACY"] = "1"
                return None
            return int(rc)
        log("Native shell exited early (rc=%s after %.1fs, tried=%s) — safely falling back to legacy web shell. %s" % (rc, elapsed, tried_str, tail_detail))
        return None
    if rc == 0:
        _write_last_native_error("")
    return int(rc)


def main():
    global VERBOSE, DRY_LAUNCH
    ap = argparse.ArgumentParser(description="BuildSlateDE — Native Linux Desktop Environment & Game Launcher")
    ap.add_argument("--port", type=int, default=8777)
    ap.add_argument("--steam-root", help="Steam folder, if it is somewhere unusual")
    ap.add_argument("--no-browser", action="store_true", help="only run the server")
    ap.add_argument("--dry-launch", action="store_true", help="print launch commands instead of running them")
    ap.add_argument("--install", action="store_true", help="install BuildSlateDE user application shortcut")
    ap.add_argument("--install-de", action="store_true", help="install BuildSlateDE as a native Linux login-screen Desktop Environment")
    ap.add_argument("--uninstall-de", action="store_true", help="remove BuildSlateDE login-screen Desktop Environment")
    ap.add_argument("--session", action="store_true", help="run as the active Native Linux Desktop Environment session shell")
    ap.add_argument("--legacy", action="store_true", help="force the legacy web shell (v0.7.41 UI) for this launch")
    ap.add_argument("--force-native", action="store_true", help="force Native Qt6/QML shell on boot and never silently fall back to the web shell")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()
    VERBOSE, DRY_LAUNCH = args.verbose, args.dry_launch
    if args.session:
        os.environ["COUCH_DE_SESSION"] = "1"
    if args.force_native:
        os.environ["BUILDSLATE_FORCE_NATIVE"] = "1"
        os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)
    elif args.legacy and not _is_force_native():
        os.environ["BUILDSLATE_FORCE_LEGACY"] = "1"
    mig_receipt = _migrate_legacy_config_dir()
    open_log()
    log("BuildSlateDE", VERSION, "starting", "(session mode)" if args.session else "(app mode)")
    if mig_receipt:
        log(
            "Copied %d file(s) from %s to %s (old folder kept untouched as backup)"
            % (int(mig_receipt.get("copiedFiles") or 0), LEGACY_CONFIG_DIR, CONFIG_DIR)
        )

    if args.install_de or args.uninstall_de:
        return install_desktop_environment(uninstall=args.uninstall_de)

    if args.install:
        try:
            return install()
        except Exception as e:
            alert("Install failed: %s" % e)
            return 1

    cfg = load_config()
    library = Library(args.steam_root)

    server = None
    for port in range(args.port, args.port + 15):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if not server:
        alert("Could not start BuildSlateDE: no free network port near %d." % args.port)
        return 1
    global _SERVER_PORT, _SERVER_REF, _LAUNCHER_BROWSER_PROC
    server.library = library
    _SERVER_PORT = int(server.server_address[1])
    _SERVER_REF = server
    url = "http://127.0.0.1:%d/" % _SERVER_PORT
    _write_runtime_session_token(_SERVER_PORT)
    perm_report = _harden_secret_permissions(record_report=True)
    if perm_report.get("changedFiles"):
        changed_desc = ", ".join(
            "%s (%s->600)" % (f["path"], f["previousMode"])
            for f in perm_report["changedFiles"]
        )
        log("Locked secret file permissions to owner-only 600:", changed_desc)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def _initial_hydrate():
        try:
            items, meta = library.get(force=True)
            log(
                "Library: %d games (%d added by you), %d apps (Steam %s)"
                % (meta["games"], meta["added"], meta["apps"], "found" if meta["steam_found"] else "NOT found")
            )
            if cfg.get("steam_autostart", True) and meta["steam_found"] and not DRY_LAUNCH:
                threading.Thread(target=start_steam_silent, daemon=True, name="steam-silent-boot").start()
        except Exception as e:
            log("Initial library hydration warning:", e)

    if args.session:
        # In DE session mode, paint the shell immediately without blocking on Steam scan
        threading.Thread(target=_initial_hydrate, daemon=True, name="session-hydrate").start()
    else:
        _initial_hydrate()

    if not DRY_LAUNCH:
        _sync_mangohud_config_files(cfg.get("ui") if isinstance(cfg.get("ui"), dict) else None)
        _start_select_exit_watcher()
        if args.legacy or _get_ui_mode() == "legacy" or os.environ.get("BUILDSLATE_FORCE_LEGACY") == "1":
            threading.Thread(target=_sync_native_overlay_host, daemon=True, name="overlay-host-boot").start()
    _start_flathub_warmup_async()
    _start_storefront_warmup_async(library)
    _start_input_service_repair_async()

    if args.no_browser:
        log("Serving on", url, "(Ctrl+C to stop)")
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            _stop_native_overlay_host()
            _remove_runtime_session_token()
            return 0

    global _SHELL_SWITCH_TARGET, _SHELL_RESTART_REQUESTED
    force_legacy_once = bool(args.legacy and not _is_force_native())
    last_rc = 0
    try:
        while True:
            _SHELL_SWITCH_TARGET = None
            if not args.dry_launch and not force_legacy_once:
                native_rc = _try_launch_native_shell(
                    session_mode=bool(args.session),
                    backend_url=url,
                    session_token=SESSION_TOKEN,
                )
                if native_rc is not None:
                    if _SHELL_SWITCH_TARGET == "legacy":
                        log("Switching in-place from native Qt6/QML shell to legacy web shell (no logout).")
                        _SHELL_SWITCH_TARGET = None
                        force_legacy_once = True
                        os.environ["BUILDSLATE_FORCE_LEGACY"] = "1"
                        continue
                    if _SHELL_RESTART_REQUESTED:
                        log("Restart requested — keeping Wayland session alive while relaunching.")
                        time.sleep(5.0)
                        continue
                    return native_rc
            force_legacy_once = False
            if not DRY_LAUNCH:
                threading.Thread(target=_sync_native_overlay_host, daemon=True, name="overlay-host-legacy").start()

            candidates = shell_candidates(url, session_mode=bool(args.session))
            if not candidates:
                alert("No supported shell host or browser found. Install webkitgtk6.0/webkit2gtk4.1, Chromium, or Firefox.")
                return 1

            for idx, (backend_name, cmd) in enumerate(candidates):
                os.environ["COUCH_DE_SHELL_ACTIVE"] = backend_name
                log("Opening shell host [%s]" % backend_name)
                started_at = time.monotonic()
                shell_env = dict(os.environ)
                if backend_name in ("webkitgtk", "qtwebengine"):
                    shell_env["BUILDSLATE_DE_API_TOKEN"] = SESSION_TOKEN
                _LAUNCHER_BROWSER_PROC = subprocess.Popen(cmd, env=shell_env, start_new_session=True)
                last_rc = _LAUNCHER_BROWSER_PROC.wait()
                elapsed = time.monotonic() - started_at
                log("Shell host [%s] exited rc=%s after %.1fs" % (backend_name, last_rc, elapsed))
                if _SHELL_SWITCH_TARGET == "native" or _SHELL_RESTART_REQUESTED:
                    break
                # If the backend returned 42 (unsupported), crashed (< 6s non-zero), OR exited prematurely (< 3s in session mode),
                # automatically fail over to the next candidate instead of dropping back to SDDM!
                premature_session_exit = bool(args.session) and elapsed < 3.0
                if idx + 1 < len(candidates) and (last_rc == 42 or (last_rc != 0 and elapsed < 6.0) or premature_session_exit):
                    log("Failing over from [%s] to next shell candidate..." % backend_name)
                    continue
                break

            if _SHELL_SWITCH_TARGET == "native":
                log("Switching in-place from legacy web shell to native Qt6/QML shell (no logout).")
                _SHELL_SWITCH_TARGET = None
                _LAUNCHER_BROWSER_PROC = None
                os.environ.pop("BUILDSLATE_FORCE_LEGACY", None)
                os.environ.pop("COUCH_DE_SHELL_ACTIVE", None)
                continue

            if _SHELL_RESTART_REQUESTED:
                log("Restart requested — keeping Wayland session alive while relaunching.")
                time.sleep(5.0)
                continue

            break
    finally:
        _stop_native_overlay_host()
        _remove_runtime_session_token()
        _LAUNCHER_BROWSER_PROC = None
        server.shutdown()
    return int(last_rc) if last_rc != 42 else 1


if __name__ == "__main__":
    sys.exit(main())
