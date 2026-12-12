#!/usr/bin/env python3
"""
Couch launcher v0.1 - helper for Linux.

Reads your Steam library (including non-Steam shortcuts, which is where GOG games,
DRM-free games and EmuDeck/ES-DE entries usually live), lets you add your own
programs and games, serves the launcher screen (index.html) on localhost, starts
games, and opens the screen in a fullscreen browser. When you close the browser,
everything shuts down.

Only the Python standard library is used.
Double-click "Install Launcher" once (see SETUP.txt); after that use the desktop icon.
"""
import argparse
import glob
import json
import mimetypes
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = "0.1"
APP_DIR = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.expanduser("~")
CONFIG_DIR = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(HOME, ".config"), "custom-launcher")
CONFIG_FILE = os.path.join(CONFIG_DIR, "config.json")
MEDIA_DIR = os.path.join(CONFIG_DIR, "media")   # media/<id>/grid.jpg, hero.jpg, video.mp4, music.mp3
LOG_FILE = os.path.join(CONFIG_DIR, "launcher.log")

KINDS = {
    "grid": ("jpg", "jpeg", "png", "webp"),
    "hero": ("jpg", "jpeg", "png", "webp"),
    "video": ("mp4", "webm"),
    "music": ("mp3", "ogg", "opus", "m4a", "wav", "flac"),
}
IMG_EXT = {"jpg", "jpeg", "png", "webp"}
RUN_EXT = {".exe", ".sh", ".appimage", ".desktop"}
HIDE_PREFIXES = ("Proton", "Steam Linux Runtime", "Steamworks Common Redistributables", "Steam Runtime")
EMU_WORDS = ("retroarch", "dolphin", "pcsx2", "rpcs3", "ppsspp", "duckstation", "cemu", "citra", "melonds",
             "xemu", "es-de", "emulationstation", "emudeck", "flycast", "mgba", "snes9x", "ryujinx", "yuzu")
PS5_UA = "Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15"

DEFAULT_CONFIG = {
    "steam_autostart": True,
    "hidden": [],
    "apps": [
        {"id": "youtube", "title": "YouTube", "url": "https://www.youtube.com/tv", "user_agent": PS5_UA},
        {"id": "twitch", "title": "Twitch", "url": "https://www.twitch.tv"},
    ],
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


# ---------------------------------------------------------------- config
_cfg_lock = threading.Lock()


def read_user_config(strict=False):
    try:
        with open(CONFIG_FILE) as f:
            d = json.load(f)
        if not isinstance(d, dict):
            raise ValueError("config.json must contain an object")
        return d
    except FileNotFoundError:
        return {}
    except Exception as e:
        if strict:
            raise ValueError("config.json has a mistake (%s). Fix it or delete it." % e)
        log("Could not read config.json:", e)
        return {}


def update_user_config(fn):
    with _cfg_lock:
        d = read_user_config(strict=True)
        fn(d)
        os.makedirs(CONFIG_DIR, exist_ok=True)
        tmp = CONFIG_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(d, f, indent=2)
        os.replace(tmp, CONFIG_FILE)


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    try:
        os.makedirs(CONFIG_DIR, exist_ok=True)
        if not os.path.exists(CONFIG_FILE):
            with open(CONFIG_FILE, "w") as f:
                json.dump(DEFAULT_CONFIG, f, indent=2)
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
def find_steam_root(override=None):
    cands = [override] if override else []
    cands += [
        os.path.join(HOME, ".local/share/Steam"),
        os.path.join(HOME, ".steam/steam"),
        os.path.join(HOME, ".steam/root"),
        os.path.join(HOME, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
        os.path.join(HOME, ".var/app/com.valvesoftware.Steam/data/Steam"),
    ]
    for c in cands:
        if c and (os.path.isdir(os.path.join(c, "steamapps")) or os.path.isdir(os.path.join(c, "userdata"))):
            return os.path.realpath(c)
    return None


def steam_library_paths(root):
    paths = [root]
    for rel in ("steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"):
        p = os.path.join(root, rel)
        if not os.path.isfile(p):
            continue
        try:
            data = parse_text_vdf(read_text(p)).get("libraryfolders", {})
        except Exception:
            continue
        for v in data.values():
            path = v.get("path") if isinstance(v, dict) else v
            if isinstance(path, str) and os.path.isdir(path):
                paths.append(os.path.realpath(path))
        break
    seen, out = set(), []
    for p in paths:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def scan_steam_games(root):
    items = []
    seen = set()
    for lib in steam_library_paths(root):
        for mf in glob.glob(os.path.join(glob.escape(lib), "steamapps", "appmanifest_*.acf")):
            try:
                st = parse_text_vdf(read_text(mf)).get("AppState", {})
                appid, name = st.get("appid"), st.get("name")
                flags = int(st.get("StateFlags", "0") or 0)
            except Exception:
                continue
            if not appid or not name or appid in seen or not (flags & 4):
                continue
            if name.startswith(HIDE_PREFIXES):
                continue
            seen.add(appid)
            items.append({
                "id": "steam-" + appid, "title": name, "type": "game", "source": "Steam",
                "_kind": "steam", "_appid": int(appid),
                "_uri": "steam://rungameid/" + appid,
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


# ---------------------------------------------------------------- your own games (Add a game)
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
        if not isinstance(c, dict) or not c.get("path") or not c.get("title"):
            continue
        cid = str(c.get("id") or "")
        if not re.match(r"^[A-Za-z0-9_-]+$", cid):
            continue
        items.append({"id": cid, "title": str(c["title"]), "type": "game", "source": "Added",
                      "_kind": "custom", "_path": str(c["path"])})
    return items


def browse_roots():
    user = os.environ.get("USER") or os.path.basename(HOME)
    rows = [{"name": "Home", "path": HOME, "dir": True}]
    for label, p in (("/mnt", "/mnt"), ("External drives", "/run/media/" + user), ("/media", "/media"),
                     ("Whole computer (/)", "/")):
        if os.path.isdir(p):
            rows.append({"name": label, "path": p, "dir": True})
    return rows


def browse(path):
    """Folder listing for the in-app file picker: folders plus things that can be launched."""
    if not path:
        return {"path": "", "parent": None, "entries": browse_roots()}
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
            if os.path.isdir(full):
                dirs.append({"name": name, "path": full, "dir": True})
            elif is_runnable(full):
                files.append({"name": name, "path": full, "dir": False})
        except OSError:
            continue
    entries = (dirs + files)[:600]
    return {"path": p, "parent": os.path.dirname(p) if p != "/" else "", "entries": entries}


def custom_command(item):
    """Returns (command dict, error message)."""
    path = item["_path"]
    if not os.path.isfile(path):
        return None, "Can't find %s (is the drive or NAS mounted?)" % path
    ext = os.path.splitext(path)[1].lower()
    env = {}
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
        g = shutil.which("gio")
        if not g:
            return None, "Cannot open .desktop files here"
        argv = [g, "launch", path]
    elif os.access(path, os.X_OK):
        argv = [path]
    elif ext == ".sh":
        argv = ["sh", path]
    else:
        return None, "This file is not executable"
    return {"argv": argv, "env": env, "cwd": os.path.dirname(path)}, None


# ---------------------------------------------------------------- apps
def which_any(*names):
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def chromium_path():
    return which_any("chromium-browser", "chromium", "google-chrome-stable", "google-chrome", "brave-browser")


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
        argv = [ch, "--app=" + url, "--start-fullscreen", "--user-data-dir=" + os.path.join(CONFIG_DIR, "webapp-profile"),
                "--no-first-run", "--autoplay-policy=no-user-gesture-required"]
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


def find_media(item, root):
    out = {}
    d = os.path.join(MEDIA_DIR, item["id"])
    for kind, exts in KINDS.items():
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
    if item.get("_path"):   # your own games: pick up artwork sitting next to the program
        gd = glob.escape(os.path.dirname(item["_path"]))
        if "grid" not in out:
            g = first_glob([os.path.join(gd, n + ".*") for n in ("grid", "poster", "cover", "folder")])
            if g:
                out["grid"] = g
        if "hero" not in out:
            h = first_glob([os.path.join(gd, n + ".*") for n in ("hero", "background", "fanart")])
            if h:
                out["hero"] = h
    return out


# ---------------------------------------------------------------- library cache
class Library:
    def __init__(self, steam_override=None):
        self.steam_override = steam_override
        self.lock = threading.Lock()
        self.stamp = 0
        self.items = []
        self.meta = {}
        self.root = None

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
        custom = scan_custom(cfg)
        games = sorted(steam_items + custom, key=lambda i: i["title"].lower())
        apps = detect_apps(cfg)
        hidden = set(cfg.get("hidden", []))
        all_items = [i for i in games + apps if i["id"] not in hidden and i["title"] not in hidden]
        for it in all_items:
            try:
                it["_files"] = find_media(it, root)
            except Exception as e:
                log("Media lookup problem for", it["title"], e)
                it["_files"] = {}
        self.items = all_items
        self.meta = {"steam_found": bool(root), "games": len(games), "apps": len(apps), "added": len(custom)}
        self.stamp = time.time()
        if VERBOSE:
            log("scan:", self.meta)

    def by_id(self, item_id):
        items, _ = self.get()
        for it in items:
            if it["id"] == item_id:
                return it
        return None

    def public(self):
        items, meta = self.get()
        out = []
        for it in items:
            p = {k: v for k, v in it.items() if not k.startswith("_")}
            p["hltb"] = None
            if it["_kind"] == "custom":
                p["added"] = True
            for kind in it["_files"]:
                p[kind] = "art/%s/%s" % (it["id"], kind)
            out.append(p)
        return {"live": True, "version": VERSION, "meta": meta, "games": out}


# ---------------------------------------------------------------- launching
def steam_argv():
    p = shutil.which("steam")
    if p:
        return [p]
    if os.path.isdir(os.path.join(HOME, ".var/app/com.valvesoftware.Steam")) and shutil.which("flatpak"):
        return ["flatpak", "run", "com.valvesoftware.Steam"]
    return None


def steam_running():
    try:
        for pid in os.listdir("/proc"):
            if pid.isdigit():
                try:
                    with open("/proc/%s/comm" % pid) as f:
                        if f.read().strip() == "steam":
                            return True
                except OSError:
                    pass
    except OSError:
        pass
    return False


def start_steam_silent():
    base = steam_argv()
    if not base or steam_running():
        return
    log("Starting Steam in the background")
    subprocess.Popen(base + ["-silent"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def _run(argv, needs_steam, cwd=None, env=None):
    try:
        if needs_steam and not steam_running():
            start_steam_silent()
            for _ in range(50):
                if steam_running():
                    break
                time.sleep(0.5)
            time.sleep(8)  # let Steam finish starting before handing it the game
        full_env = dict(os.environ)
        full_env.update(env or {})
        subprocess.Popen(argv, cwd=cwd, env=full_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    except Exception as e:
        log("Launch failed:", e)


def launch_item(item):
    """Returns (ok, message)."""
    kind = item["_kind"]
    needs_steam, cwd, env = False, None, {}
    if kind in ("steam", "shortcut"):
        base = steam_argv()
        if not base and not DRY_LAUNCH:
            return False, "Steam was not found on this computer"
        argv = (base or ["steam"]) + [item["_uri"]]
        needs_steam = True
    elif kind == "custom":
        cmd, err = custom_command(item)
        if err:
            log("Cannot launch", item["title"], "-", err)
            return False, err
        argv, cwd, env = cmd["argv"], cmd["cwd"], cmd["env"]
    elif item.get("_argv"):
        argv = item["_argv"]
    elif item.get("_url"):
        argv = webapp_argv(item["_url"], item.get("_ua"))
    else:
        return False, "Nothing to launch"
    log("LAUNCH:", item["title"], "->", " ".join(argv), ("[cwd=%s]" % cwd) if cwd else "", ("[env=%s]" % env) if env else "")
    if DRY_LAUNCH:
        return True, "dry run"
    threading.Thread(target=_run, args=(argv, needs_steam, cwd, env), daemon=True).start()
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

    def _read_json(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            d = json.loads(self.rfile.read(min(n, 8192)) or b"{}")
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

    def _file(self, path):
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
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
        self.send_header("Cache-Control", "max-age=300")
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

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self._local_only():
            return self._send(403, b"forbidden")
        parsed = urlparse(self.path)
        path = parsed.path
        lib = self.server.library
        if path in ("/", "/index.html"):
            idx = os.path.join(APP_DIR, "index.html")
            if not os.path.isfile(idx):
                return self._send(404, b"index.html is missing next to launcher.py")
            return self._file(idx)
        if path == "/library.js":
            body = ("window.LIBRARY = " + json.dumps(lib.public()) + ";\n").encode()
            return self._send(200, body, "application/javascript; charset=utf-8")
        if path == "/api/library":
            lib.get(force=True)
            return self._json(200, lib.public())
        if path == "/api/browse":
            p = (parse_qs(parsed.query).get("path") or [""])[0]
            try:
                return self._json(200, browse(p))
            except ValueError as e:
                return self._json(400, {"error": str(e)})
        m = re.match(r"^/art/([A-Za-z0-9_-]+)/(grid|hero|video|music)$", path)
        if m:
            it = lib.by_id(m.group(1))
            f = it and it["_files"].get(m.group(2))
            if f and os.path.isfile(f):
                return self._file(f)
        return self._send(404, b"not found")

    def do_POST(self):
        if not self._local_only():
            return self._send(403, b"forbidden")
        path = urlparse(self.path).path
        lib = self.server.library
        req = self._read_json()
        if req is None:
            return self._json(400, {"error": "bad request"})

        if path == "/api/launch":
            it = lib.by_id(str(req.get("id", "")))
            if not it:
                return self._json(404, {"error": "Not in your library"})
            ok, msg = launch_item(it)
            return self._json(200 if ok else 500, {"ok": ok, "error": None if ok else msg})

        if path == "/api/rescan":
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
                    lst.append({"id": cid, "title": title, "path": p})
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

        if path == "/api/remove-game":
            rid = str(req.get("id", ""))

            def rm(d):
                lst = d.get("custom_games") if isinstance(d.get("custom_games"), list) else []
                d["custom_games"] = [c for c in lst if not (isinstance(c, dict) and c.get("id") == rid)]

            try:
                update_user_config(rm)
            except (ValueError, OSError) as e:
                return self._json(500, {"error": str(e)})
            lib.get(force=True)
            log("Removed added game:", rid)
            return self._json(200, {"ok": True})

        return self._send(404, b"not found")


# ---------------------------------------------------------------- browser
def browser_command(url):
    profile = os.path.join(CONFIG_DIR, "browser-profile")
    os.makedirs(profile, exist_ok=True)
    ch = chromium_path()
    if ch:
        return [ch, "--kiosk", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check",
                "--autoplay-policy=no-user-gesture-required", "--disable-infobars",
                "--enable-features=VaapiVideoDecoder,VaapiIgnoreDriverChecks", "--ozone-platform-hint=auto", url]
    ff = which_any("firefox")
    if ff:
        with open(os.path.join(profile, "user.js"), "w") as f:
            f.write('user_pref("media.autoplay.default", 0);\n'
                    'user_pref("media.autoplay.blocking_policy", 0);\n'
                    'user_pref("browser.shell.checkDefaultBrowser", false);\n'
                    'user_pref("media.ffmpeg.vaapi.enabled", true);\n')
        return [ff, "--kiosk", "--no-remote", "--profile", profile, url]
    return None


# ---------------------------------------------------------------- installer (desktop icon)
def install():
    dest = os.path.join(HOME, ".local/share/couch-launcher")
    os.makedirs(dest, exist_ok=True)
    for name in ("launcher.py", "index.html", "icon.svg"):
        src, dst = os.path.join(APP_DIR, name), os.path.join(dest, name)
        if os.path.isfile(src) and os.path.realpath(src) != os.path.realpath(dst):
            shutil.copy2(src, dst)
    os.chmod(os.path.join(dest, "launcher.py"), 0o755)

    entry = ("[Desktop Entry]\nType=Application\nName=Launcher\nComment=Couch launcher\n"
             'Exec=python3 "%s"\nIcon=%s\nTerminal=false\nCategories=Game;\n'
             % (os.path.join(dest, "launcher.py"), os.path.join(dest, "icon.svg")))
    placed = []
    apps = os.path.join(HOME, ".local/share/applications")
    os.makedirs(apps, exist_ok=True)
    targets = [os.path.join(apps, "couch-launcher.desktop")]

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
    info("Launcher %s is installed.\n\nLook for \"Launcher\" on your desktop and in the application menu." % VERSION)
    return 0


def main():
    global VERBOSE, DRY_LAUNCH
    ap = argparse.ArgumentParser(description="Couch launcher helper")
    ap.add_argument("--port", type=int, default=8777)
    ap.add_argument("--steam-root", help="Steam folder, if it is somewhere unusual")
    ap.add_argument("--no-browser", action="store_true", help="only run the server")
    ap.add_argument("--dry-launch", action="store_true", help="print launch commands instead of running them")
    ap.add_argument("--install", action="store_true", help="add the Launcher icon to the desktop and menu")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()
    VERBOSE, DRY_LAUNCH = args.verbose, args.dry_launch
    open_log()
    log("Launcher", VERSION, "starting")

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
        alert("Could not start the launcher: no free network port near %d." % args.port)
        return 1
    server.library = library
    url = "http://127.0.0.1:%d/" % server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()

    items, meta = library.get(force=True)
    log("Library: %d games (%d added by you), %d apps (Steam %s)" %
        (meta["games"], meta["added"], meta["apps"], "found" if meta["steam_found"] else "NOT found"))
    if cfg.get("steam_autostart", True) and meta["steam_found"] and not DRY_LAUNCH:
        start_steam_silent()

    if args.no_browser:
        log("Serving on", url, "(Ctrl+C to stop)")
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            return 0

    cmd = browser_command(url)
    if not cmd:
        alert("No supported browser found. Please install Firefox or Chromium, then start the launcher again.")
        return 1
    log("Opening:", " ".join(cmd))
    try:
        subprocess.call(cmd)
    finally:
        server.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
