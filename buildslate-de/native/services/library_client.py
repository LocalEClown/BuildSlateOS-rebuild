"""Pure-Python backend & library client for BuildSlateOS Native Shell.

Connects to the existing v0.7.41 launcher.py HTTP API on loopback (using
BUILDSLATE_BACKEND_URL + BUILDSLATE_SESSION_TOKEN / X-BuildSlate-Token) so
the user's real Steam, GOG, Epic, emulator, streaming, and custom games/apps,
artwork, dock pins, theme, quick toggles, running tasks, and input stream all
work right away with zero duplication and zero fake/dummy entries.

Falls back cleanly to reading ~/.config/buildslate-de/config.json if the HTTP
backend is not running yet.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

VALID_THEMES = ("dark", "midnight", "black", "light")

BUILTIN_TOP_TABS: List[Dict[str, str]] = [
    {"id": "recent", "label": "Recent"},
    {"id": "games", "label": "Games"},
    {"id": "apps", "label": "Apps"},
    {"id": "streaming", "label": "Streaming"},
    {"id": "non_steam", "label": "Non-Steam"},
    {"id": "emulators", "label": "Emulators"},
    {"id": "steam", "label": "Steam"},
    {"id": "gog", "label": "GOG"},
    {"id": "epic", "label": "Epic"},
    {"id": "favorites", "label": "Favorites"},
]

CORE_ALWAYS_VISIBLE_TABS = {"recent", "games", "apps", "favorites"}

_FALLBACK_PALETTE = (
    "#334155",
    "#1e3a5f",
    "#3b2657",
    "#1f4d4f",
    "#4f2d38",
    "#283655",
    "#2d4739",
    "#4a3525",
)


def normalize_theme(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in VALID_THEMES:
        return val
    return "dark"


def compute_accent_color(item: Dict[str, Any]) -> str:
    raw = str(item.get("color") or "").strip()
    if raw.startswith("#") and len(raw) in (4, 7):
        return raw
    seed = str(item.get("id") or item.get("title") or "item")
    idx = int(hashlib.sha256(seed.encode("utf-8", errors="ignore")).hexdigest()[:8], 16)
    return _FALLBACK_PALETTE[idx % len(_FALLBACK_PALETTE)]


def item_initial(title: str) -> str:
    clean = str(title or "").strip()
    if not clean:
        return "?"
    return clean[0].upper()


def format_playtime(minutes: Any) -> str:
    try:
        mins = int(minutes or 0)
    except (TypeError, ValueError):
        return ""
    if mins <= 0:
        return ""
    if mins < 60:
        return f"{mins} min"
    hrs = mins / 60.0
    if hrs >= 100:
        return f"{int(round(hrs))} hrs"
    return f"{hrs:.1f} hrs"


def format_card_playtime(minutes: Any) -> str:
    """Compact playtime label matching screenshot ('11h played', '45m played')."""
    try:
        mins = int(minutes or 0)
    except (TypeError, ValueError):
        return ""
    if mins <= 0:
        return ""
    if mins < 60:
        return f"{mins}m played"
    hrs = int(round(mins / 60.0))
    return f"{max(1, hrs)}h played"


def _source_lower(item: Dict[str, Any]) -> str:
    return str(item.get("source") or "").strip().lower()


def _runner_lower(item: Dict[str, Any]) -> str:
    return str(item.get("runner") or "").strip().lower()


def _type_lower(item: Dict[str, Any]) -> str:
    return str(item.get("type") or "game").strip().lower()


def _matches_tab(item: Dict[str, Any], tab_id: str, ui_cfg: Dict[str, Any]) -> bool:
    tid = str(tab_id or "").strip().lower()
    item_id = str(item.get("id") or "")
    itype = _type_lower(item)
    src = _source_lower(item)
    runner = _runner_lower(item)
    title_low = str(item.get("title") or "").lower()

    favs = {str(x) for x in (ui_cfg.get("favs") or []) if x}
    tab_assignments = ui_cfg.get("tabAssignments") if isinstance(ui_cfg.get("tabAssignments"), dict) else {}
    assigned = tab_assignments.get(item_id)
    assigned_set = set()
    if isinstance(assigned, list):
        assigned_set = {str(x).strip().lower() for x in assigned if x}
    elif isinstance(assigned, str) and assigned.strip():
        assigned_set = {assigned.strip().lower()}

    if tid in assigned_set:
        return True
    if tid == "favorites":
        return item_id in favs
    if tid == "recent":
        return True
    if tid == "games":
        return itype != "app"
    if tid == "apps":
        return itype == "app"
    if tid == "steam":
        return "steam" in src or runner == "steam"
    if tid == "gog":
        return "gog" in src or runner == "gog"
    if tid == "epic":
        return "epic" in src or runner == "epic"
    if tid == "streaming":
        return (
            "stream" in src
            or "cloud" in src
            or "luna" in src
            or "geforce" in src
            or "xbox" in src
            or "chiaki" in src
            or "moonlight" in src
            or any(k in title_low for k in ("moonlight", "chiaki", "geforce now", "xbox cloud", "amazon luna", "parsec"))
        )
    if tid == "emulators":
        return (
            "emulat" in src
            or "retroarch" in title_low
            or "dolphin" in title_low
            or "pcsx2" in title_low
            or "rpcs3" in title_low
            or "duckstation" in title_low
            or "cemu" in title_low
            or "ryujinx" in title_low
            or "ppsspp" in title_low
        )
    if tid == "non_steam":
        return itype != "app" and "steam" not in src and runner != "steam"
    return False


def filter_items_for_tab(
    items: List[Dict[str, Any]],
    tab_id: str,
    ui_cfg: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    tid = str(tab_id or "recent").strip().lower()
    show_uninstalled = bool(cfg.get("showStorefrontUninstalled", False))
    visible = [
        it
        for it in items
        if isinstance(it, dict)
        and it.get("id")
        and (show_uninstalled or it.get("installed", True) is not False)
    ]

    if tid == "recent":
        recent_ids = [str(x) for x in (cfg.get("recentLaunchedIds") or []) if x]
        hide_favs = bool(cfg.get("hideFavoritesInRecent", False))
        favs = {str(x) for x in (cfg.get("favs") or []) if x}
        rank = {iid: idx for idx, iid in enumerate(recent_ids)}
        pool = [it for it in visible if not (hide_favs and str(it.get("id")) in favs)]
        return sorted(
            pool,
            key=lambda it: (
                0 if str(it.get("id")) in rank else 1,
                rank.get(str(it.get("id")), 999999),
                0 if it.get("installed", True) else 1,
                str(it.get("title") or "").lower(),
            ),
        )

    matched = [it for it in visible if _matches_tab(it, tid, cfg)]
    return sorted(matched, key=lambda it: str(it.get("title") or "").lower())


def build_tabs(
    items: List[Dict[str, Any]],
    ui_cfg: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    hidden = {str(x).strip().lower() for x in (cfg.get("topTabsHidden") or []) if x}
    builtin_map = {t["id"]: t["label"] for t in BUILTIN_TOP_TABS}
    custom_raw = cfg.get("customTabs") if isinstance(cfg.get("customTabs"), list) else []
    custom_map: Dict[str, str] = {}
    for ct in custom_raw:
        if isinstance(ct, dict) and ct.get("id") and ct.get("label"):
            cid = str(ct["id"]).strip().lower()
            custom_map[cid] = str(ct["label"]).strip()

    ordered_ids: List[str] = []
    for raw_id in (cfg.get("topTabsOrder") or []):
        cid = str(raw_id or "").strip().lower()
        if cid and cid not in ordered_ids and (cid in builtin_map or cid in custom_map):
            ordered_ids.append(cid)
    for t in BUILTIN_TOP_TABS:
        if t["id"] not in ordered_ids:
            ordered_ids.append(t["id"])
    for cid in custom_map:
        if cid not in ordered_ids:
            ordered_ids.append(cid)

    tabs: List[Dict[str, Any]] = []
    for tid in ordered_ids:
        if tid in hidden:
            continue
        label = builtin_map.get(tid) or custom_map.get(tid) or tid.title()
        count = len(filter_items_for_tab(items, tid, cfg))
        if tid in CORE_ALWAYS_VISIBLE_TABS or tid in custom_map or count > 0:
            tabs.append({"id": tid, "label": label, "count": count})

    if not tabs:
        tabs.append({"id": "recent", "label": "Recent", "count": len(items)})
    return tabs


def build_dock_items(
    items: List[Dict[str, Any]],
    ui_cfg: Optional[Dict[str, Any]] = None,
    max_items: int = 7,
) -> List[Dict[str, Any]]:
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    by_id = {str(it.get("id")): it for it in items if isinstance(it, dict) and it.get("id")}
    chosen: List[Dict[str, Any]] = []
    seen = set()

    for key in ("dockPinnedIds", "favs", "recentLaunchedIds"):
        raw_list = cfg.get(key)
        if not isinstance(raw_list, list):
            continue
        for iid in raw_list:
            sid = str(iid or "")
            if sid in by_id and sid not in seen:
                seen.add(sid)
                chosen.append(by_id[sid])
                if len(chosen) >= max_items:
                    return chosen
    return chosen


def resolve_art_url(raw_art: Any, use_provider: bool = True) -> str:
    s = str(raw_art or "").strip()
    if not s:
        return ""
    if s.startswith("image://"):
        return s
    if s.startswith(("https://", "http://")):
        return s
    if s.startswith("file://"):
        return s
    if s.startswith("/"):
        if use_provider and s.startswith(("/art/", "/api/local-file")):
            return "image://art/" + urllib.parse.quote(s.lstrip("/"), safe="/?=&%:-_.")
        if Path(s).is_file():
            return "file://" + s
        return ""
    # Relative path from lib.public(), e.g. "art/<id>/grid?v=123"
    if use_provider:
        return "image://art/" + urllib.parse.quote(s.lstrip("/"), safe="/?=&%:-_.")
    return ""


def enrich_item_for_qml(
    item: Dict[str, Any],
    ui_cfg: Optional[Dict[str, Any]] = None,
    running_ids: Optional[set] = None,
    use_art_provider: bool = True,
) -> Dict[str, Any]:
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    favs = {str(x) for x in (cfg.get("favs") or []) if x}
    iid = str(item.get("id") or "")
    title = str(item.get("title") or iid or "Untitled")
    itype = _type_lower(item)
    src = str(item.get("source") or ("App" if itype == "app" else "Game"))
    playtime_str = format_playtime(item.get("playtimeMinutes"))
    grid_url = resolve_art_url(item.get("grid") or item.get("gridFallback"), use_art_provider)
    hero_url = resolve_art_url(item.get("hero"), use_art_provider) or grid_url
    logo_url = resolve_art_url(item.get("logo"), use_art_provider)
    desc = str(item.get("description") or "").strip()
    return {
        "id": iid,
        "title": title,
        "type": itype,
        "source": src,
        "installed": item.get("installed", True) is not False,
        "favorite": iid in favs,
        "running": bool(running_ids and iid in running_ids),
        "color": compute_accent_color(item),
        "initial": item_initial(title),
        "playtime": playtime_str,
        "playtimeShort": format_card_playtime(item.get("playtimeMinutes")),
        "playtimeMinutes": int(item.get("playtimeMinutes") or 0),
        "description": desc,
        "gridUrl": grid_url,
        "heroUrl": hero_url,
        "logoUrl": logo_url,
        "hasArt": bool(grid_url),
        "execPath": str(item.get("path") or ""),
    }


def default_config_path() -> Path:
    xdg = os.environ.get("XDG_CONFIG_HOME", "").strip()
    base = Path(xdg) if xdg else (Path.home() / ".config")
    return base / "buildslate-de" / "config.json"


def load_offline_library(config_path: Optional[Path] = None) -> Dict[str, Any]:
    """Read real user config.json directly when backend HTTP server isn't running."""
    path = config_path or default_config_path()
    if not path.is_file():
        return {"live": False, "games": [], "ui": {}, "meta": {"offline": True}}
    try:
        cfg = json.loads(path.read_text(encoding="utf-8", errors="replace"))
    except (OSError, json.JSONDecodeError):
        return {"live": False, "games": [], "ui": {}, "meta": {"offline": True}}
    if not isinstance(cfg, dict):
        return {"live": False, "games": [], "ui": {}, "meta": {"offline": True}}

    ui_cfg = cfg.get("ui") if isinstance(cfg.get("ui"), dict) else {}
    hidden = {str(x) for x in (cfg.get("hidden") or []) if x}
    media_ov = cfg.get("media_overrides") if isinstance(cfg.get("media_overrides"), dict) else {}
    title_ov = cfg.get("title_overrides") if isinstance(cfg.get("title_overrides"), dict) else {}
    desc_ov = cfg.get("description_overrides") if isinstance(cfg.get("description_overrides"), dict) else {}
    meta_cache = cfg.get("meta_cache") if isinstance(cfg.get("meta_cache"), dict) else {}

    out: List[Dict[str, Any]] = []

    def _add_entries(raw_entries: Any, default_type: str, default_source: str) -> None:
        if not isinstance(raw_entries, list):
            return
        for idx, entry in enumerate(raw_entries):
            if not isinstance(entry, dict):
                continue
            eid = str(entry.get("id") or f"{default_type}:{idx}")
            if eid in hidden:
                continue
            ov_media = media_ov.get(eid) if isinstance(media_ov.get(eid), dict) else {}
            mc = meta_cache.get(eid) if isinstance(meta_cache.get(eid), dict) else {}
            item = {
                "id": eid,
                "title": str(title_ov.get(eid) or entry.get("title") or entry.get("name") or eid),
                "type": str(entry.get("type") or default_type),
                "source": str(entry.get("source") or default_source),
                "installed": True,
                "path": str(entry.get("path") or entry.get("exec") or ""),
                "grid": str(ov_media.get("grid") or entry.get("grid") or entry.get("icon") or ""),
                "hero": str(ov_media.get("hero") or entry.get("hero") or ""),
                "logo": str(ov_media.get("logo") or entry.get("logo") or ""),
                "description": str(desc_ov.get(eid) or mc.get("description") or entry.get("description") or ""),
                "playtimeMinutes": int(entry.get("playtimeMinutes") or 0),
            }
            out.append(item)

    _add_entries(cfg.get("custom_games"), "game", "Added")
    _add_entries(cfg.get("apps"), "app", "App")
    return {
        "live": False,
        "games": out,
        "ui": ui_cfg,
        "meta": {"offline": True, "games": len(out)},
    }


def _discover_runtime_backend() -> Tuple[str, str]:
    url = os.environ.get("BUILDSLATE_BACKEND_URL", "").strip().rstrip("/")
    tok = os.environ.get("BUILDSLATE_SESSION_TOKEN", "").strip()
    if url:
        return url, tok
    cands: List[Path] = []
    xdg_rt = os.environ.get("XDG_RUNTIME_DIR", "").strip()
    if xdg_rt:
        cands.append(Path(xdg_rt) / "buildslate-de" / "session.token")
    xdg_st = os.environ.get("XDG_STATE_HOME", "").strip()
    st_base = Path(xdg_st) if xdg_st else (Path.home() / ".local" / "state")
    cands.append(st_base / "buildslate-de" / "session.token")
    for fp in cands:
        try:
            if fp.is_file():
                data = json.loads(fp.read_text(encoding="utf-8", errors="replace"))
                if isinstance(data, dict) and data.get("token"):
                    port = int(data.get("port") or 8777)
                    return f"http://127.0.0.1:{port}", str(data["token"]).strip()
        except (OSError, ValueError, json.JSONDecodeError):
            continue
    return "", ""


class BackendClient:
    """Thin loopback HTTP client for launcher.py's existing v0.7.41 API."""

    def __init__(
        self,
        backend_url: Optional[str] = None,
        session_token: Optional[str] = None,
        timeout: float = 5.0,
    ) -> None:
        disc_url, disc_tok = _discover_runtime_backend()
        self.backend_url = (backend_url if backend_url is not None else disc_url).strip().rstrip("/")
        self.session_token = (session_token if session_token is not None else disc_tok).strip()
        self.timeout = float(timeout)

    @property
    def configured(self) -> bool:
        return bool(self.backend_url)

    def _headers(self, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        hdrs: Dict[str, str] = {"Accept": "application/json"}
        if self.session_token:
            hdrs["X-BuildSlate-Token"] = self.session_token
        if extra:
            hdrs.update(extra)
        return hdrs

    def _request_json(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        timeout: Optional[float] = None,
    ) -> Tuple[bool, int, Dict[str, Any]]:
        if not self.backend_url:
            return False, 0, {"error": "Backend not connected"}
        full_url = f"{self.backend_url}{path}"
        data = None
        hdrs = self._headers()
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        req = urllib.request.Request(full_url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout if timeout is None else timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                parsed = json.loads(raw) if raw.strip() else {}
                return True, int(resp.status), parsed if isinstance(parsed, dict) else {"data": parsed}
        except urllib.error.HTTPError as exc:
            try:
                raw = exc.read().decode("utf-8", errors="replace")
                parsed = json.loads(raw) if raw.strip() else {}
            except Exception:
                parsed = {}
            if not isinstance(parsed, dict):
                parsed = {}
            parsed.setdefault("error", f"HTTP {exc.code}")
            return False, int(exc.code), parsed
        except Exception as exc:
            return False, 0, {"error": str(exc)}

    def fetch_library(self) -> Dict[str, Any]:
        if self.configured:
            ok, _, data = self._request_json("GET", "/api/library", timeout=8.0)
            if ok and isinstance(data.get("games"), list):
                return data
        return load_offline_library()

    def fetch_quick_status(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/system/quick-status", timeout=3.0)
        return data if ok else {"ok": False}

    def fetch_launch_status(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/launch-status", timeout=3.0)
        return data if ok else {"ok": False, "running": False}

    def fetch_tasks(self) -> List[Dict[str, Any]]:
        ok, _, data = self._request_json("GET", "/api/system/tasks", timeout=3.0)
        tasks = data.get("tasks") if ok else None
        return [t for t in tasks if isinstance(t, dict)] if isinstance(tasks, list) else []

    def fetch_performance(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/system/performance", timeout=2.5)
        return data if ok else {"ok": False}

    def fetch_input_state(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/input/state", timeout=2.5)
        return data if ok else {"ok": False, "gamepadCount": 0}

    def launch_item(self, item_id: str) -> Tuple[bool, str]:
        iid = str(item_id or "").strip()
        if not iid:
            return False, "No item selected."
        ok, _, data = self._request_json("POST", "/api/launch", {"id": iid}, timeout=12.0)
        if ok and data.get("ok"):
            return True, "Focused running app." if data.get("focusedExisting") else "Launching…"
        return False, str(data.get("error") or "Could not launch item.")

    def rescan_library(self) -> Tuple[bool, str]:
        ok, _, data = self._request_json("POST", "/api/rescan", {}, timeout=12.0)
        if ok:
            return True, "Library refreshed."
        return False, str(data.get("error") or "Could not rescan library.")

    def quick_action(self, action: str, payload: Optional[Dict[str, Any]] = None) -> Tuple[bool, str, Dict[str, Any]]:
        body = dict(payload or {})
        body["action"] = str(action or "").strip()
        ok, _, data = self._request_json("POST", "/api/system/quick-action", body, timeout=8.0)
        msg = str(data.get("message") or data.get("error") or "")
        return bool(ok and data.get("ok", ok)), msg, data

    def set_volume(self, volume: int) -> Tuple[bool, Dict[str, Any]]:
        clamped = max(0, min(150, int(volume)))
        ok, _, data = self._request_json("POST", "/api/system/volume", {"volume": clamped}, timeout=4.0)
        return ok, data

    def focus_running(self, item_id: str = "", title: str = "", pid: Any = None) -> bool:
        body: Dict[str, Any] = {}
        if item_id:
            body["id"] = item_id
        if title:
            body["title"] = title
        if pid is not None:
            body["pid"] = pid
        ok, _, data = self._request_json("POST", "/api/system/focus", body, timeout=5.0)
        return bool(ok and data.get("ok", False))

    def terminate_running(self, item_id: str = "", title: str = "", pid: Any = None) -> Tuple[bool, str]:
        body: Dict[str, Any] = {}
        if item_id:
            body["id"] = item_id
        if title:
            body["title"] = title
        if pid is not None:
            body["pid"] = pid
        ok, _, data = self._request_json("POST", "/api/system/terminate", body, timeout=6.0)
        return bool(ok and data.get("ok", ok)), str(data.get("message") or data.get("error") or "")

    def power_action(self, action: str, confirmed: bool = True) -> Tuple[bool, str]:
        ok, _, data = self._request_json(
            "POST",
            "/api/system/power",
            {"action": str(action or "").strip().lower(), "confirmed": bool(confirmed)},
            timeout=6.0,
        )
        return bool(ok and data.get("ok", False)), str(data.get("message") or data.get("error") or "")

    def save_ui_patch(self, patch: Dict[str, Any]) -> bool:
        if not self.configured or not isinstance(patch, dict):
            return False
        ok, _, cfg_resp = self._request_json("GET", "/api/config", timeout=4.0)
        if not ok:
            return False
        ui = dict(cfg_resp.get("ui") or {}) if isinstance(cfg_resp.get("ui"), dict) else {}
        ui.update(patch)
        ok_post, _, _ = self._request_json("POST", "/api/config", {"ui": ui}, timeout=5.0)
        return ok_post

    def fetch_art_bytes(self, provider_id: str) -> bytes:
        """Fetch /art/* or /api/local-file bytes strictly from our loopback backend."""
        if not self.configured:
            return b""
        clean = urllib.parse.unquote(str(provider_id or "")).lstrip("/")
        if not clean.startswith(("art/", "api/local-file")):
            return b""
        url = f"{self.backend_url}/{clean}"
        parsed = urllib.parse.urlsplit(url)
        backend_parsed = urllib.parse.urlsplit(self.backend_url)
        if parsed.scheme != backend_parsed.scheme or parsed.netloc != backend_parsed.netloc:
            return b""
        req = urllib.request.Request(url, headers=self._headers({"Accept": "*/*"}))
        try:
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                if resp.status != 200:
                    return b""
                return resp.read(12 * 1024 * 1024)
        except Exception:
            return b""

    def stream_input_events(
        self,
        on_event: Callable[[str, Dict[str, Any]], None],
        stop_event: threading.Event,
    ) -> None:
        """Long-running SSE listener for /api/input/stream?role=launcher."""
        if not self.configured:
            return
        url = f"{self.backend_url}/api/input/stream?role=launcher"
        backoff = 1.0
        while not stop_event.is_set():
            try:
                req = urllib.request.Request(
                    url,
                    headers=self._headers({"Accept": "text/event-stream"}),
                )
                with urllib.request.urlopen(req, timeout=30.0) as resp:
                    backoff = 1.0
                    cur_event = "message"
                    data_lines: List[str] = []
                    for raw_line in resp:
                        if stop_event.is_set():
                            return
                        line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                        if not line:
                            if data_lines:
                                payload_str = "\n".join(data_lines)
                                data_lines.clear()
                                try:
                                    payload = json.loads(payload_str)
                                except json.JSONDecodeError:
                                    payload = {}
                                if isinstance(payload, dict):
                                    on_event(cur_event, payload)
                            cur_event = "message"
                            continue
                        if line.startswith(":"):
                            continue
                        if line.startswith("event:"):
                            cur_event = line[6:].strip()
                        elif line.startswith("data:"):
                            data_lines.append(line[5:].lstrip())
            except Exception:
                if stop_event.is_set():
                    return
                stop_event.wait(backoff)
                backoff = min(backoff * 2.0, 8.0)
