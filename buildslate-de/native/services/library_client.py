"""Pure-Python backend & library client for BuildSlateOS Native Shell.

Connects to the existing launcher.py HTTP API on loopback (using
BUILDSLATE_BACKEND_URL + BUILDSLATE_SESSION_TOKEN / X-BuildSlate-Token) so
the user's real Steam, GOG, Epic, emulator, streaming, and custom games/apps,
artwork, dock pins, theme, visual/layout settings, quick toggles, running tasks,
live telemetry, and input stream all work right away with zero duplication and
zero fake/dummy entries.

Falls back cleanly to reading ~/.config/buildslate-de/config.json if the HTTP
backend is not running yet.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

VALID_THEMES = ("dark", "midnight", "black", "light")
VALID_HUD_POSITIONS = (
    "top-right",
    "top-left",
    "top-center",
    "bottom-right",
    "bottom-left",
    "bottom-center",
)

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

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

_VERSION_LINE_RE = re.compile(r'^VERSION\s*=\s*["\']([^"\']+)["\']', re.M)


def read_disk_launcher_version(app_root: Optional[Path] = None) -> str:
    """Read VERSION directly from launcher.py on disk to verify whether an update actually wrote new files."""
    candidates: List[Path] = []
    if app_root is not None:
        candidates.append(app_root / "launcher.py")
    env_home = os.environ.get("BUILDSLATE_DE_HOME", "").strip()
    if env_home:
        candidates.append(Path(env_home) / "launcher.py")
    candidates.extend([
        Path("/opt/buildslate-de/launcher.py"),
        Path.home() / ".local" / "share" / "buildslate-de" / "launcher.py",
    ])
    for path in candidates:
        try:
            if path.is_file():
                head = path.read_text(encoding="utf-8", errors="replace")[:8192]
                m = _VERSION_LINE_RE.search(head)
                if m:
                    return m.group(1).strip()
        except OSError:
            continue
    return ""


def plan_update_button_action(
    update_busy: bool,
    restart_pending: bool,
    update_available: bool,
) -> str:
    """Pure state-machine decision for the Settings/Guide update button."""
    if update_busy:
        return "noop"
    if restart_pending:
        return "restart"
    if update_available:
        return "install"
    return "check"


def interpret_update_status_payload(
    payload: Optional[Dict[str, Any]],
    current_version: str,
) -> Dict[str, Any]:
    """Translate /api/desktop/update/status JSON into clean UI state for Native Shell."""
    st = payload if isinstance(payload, dict) else {}
    stage = str(st.get("stage") or "idle").strip().lower()
    running = bool(st.get("running", False))
    pct = _clamp_int(st.get("progressPct"), 0, 100, 0)
    latest_raw = str(st.get("latestVersion") or "").strip()
    latest_clean = latest_raw.lstrip("vV")
    target_tag = f"v{latest_clean}" if latest_clean else "latest"
    msg = str(st.get("message") or st.get("error") or "").strip()

    if stage in ("restarting", "done"):
        return {
            "busy": False,
            "available": False,
            "restartPending": True,
            "terminal": True,
            "latestVersion": latest_clean,
            "buttonLabel": f"Restart Now ({target_tag})",
            "statusMessage": msg or f"Updated to {target_tag}! Restarting BuildSlateOS…",
        }
    if stage == "needs_checksum_confirm":
        return {
            "busy": False,
            "available": True,
            "restartPending": False,
            "terminal": True,
            "needsChecksumConfirm": True,
            "computedSha256": str(st.get("computedSha256") or ""),
            "latestVersion": latest_clean,
            "buttonLabel": f"Install Unverified ({target_tag})",
            "statusMessage": msg or f"No SHA-256 checksum found for {target_tag}. Press again to confirm install.",
        }
    if stage in ("error", "cancelled"):
        return {
            "busy": False,
            "available": bool(latest_clean and latest_clean != str(current_version or "").lstrip("vV")),
            "restartPending": False,
            "terminal": True,
            "latestVersion": latest_clean,
            "buttonLabel": f"Retry Update ({target_tag})" if stage == "error" else "Check for Updates",
            "statusMessage": msg or ("Update failed." if stage == "error" else "Update cancelled."),
        }
    if running or stage in ("checking", "downloading", "verifying", "extracting", "installing"):
        stage_label = str(st.get("stageLabel") or stage.title() or "Updating").strip()
        btn = f"{stage_label} {pct}%…" if pct > 0 else f"{stage_label}…"
        return {
            "busy": True,
            "available": True,
            "restartPending": False,
            "terminal": False,
            "latestVersion": latest_clean,
            "buttonLabel": btn,
            "statusMessage": msg or f"{stage_label} {target_tag}…",
        }
    return {
        "busy": False,
        "available": False,
        "restartPending": False,
        "terminal": True,
        "latestVersion": latest_clean,
        "buttonLabel": "Check for Updates",
        "statusMessage": msg,
    }


def normalize_theme(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in VALID_THEMES:
        return val
    return "dark"


def _valid_hex(raw: Any, fallback: str) -> str:
    s = str(raw or "").strip()
    if _HEX_COLOR_RE.match(s):
        return s.lower()
    return fallback


def _clamp_int(raw: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        return max(lo, min(hi, int(round(float(raw)))))
    except (TypeError, ValueError):
        return fallback


def _clamp_float(raw: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        return max(lo, min(hi, float(raw)))
    except (TypeError, ValueError):
        return fallback


def extract_ui_tokens(ui_cfg: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Extract live visual/layout tokens matching styles.css + js/state.js defaults 1:1."""
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    layout = cfg.get("layout") if isinstance(cfg.get("layout"), dict) else {}
    cards = cfg.get("cards") if isinstance(cfg.get("cards"), dict) else {}
    bg = cfg.get("background") if isinstance(cfg.get("background"), dict) else {}
    widgets = cfg.get("widgets") if isinstance(cfg.get("widgets"), dict) else {}
    phud = cfg.get("performanceHud") if isinstance(cfg.get("performanceHud"), dict) else {}

    theme = normalize_theme(cfg.get("theme"))
    accent = _valid_hex(cfg.get("accentColor"), "#6ee7ff")
    accent2 = _valid_hex(cfg.get("highlightColor"), "#a855f7")
    focus_border_color = _valid_hex(cards.get("focusBorderColor"), accent)

    raw_dim = bg.get("dimmer", 48)
    try:
        dim_num = float(raw_dim)
        bg_dim = dim_num / 100.0 if dim_num > 1.0 else dim_num
    except (TypeError, ValueError):
        bg_dim = 0.48
    bg_dim = max(0.0, min(0.90, bg_dim))

    raw_pos = str(phud.get("position") or "top-right").strip().lower()
    hud_pos = raw_pos if raw_pos in VALID_HUD_POSITIONS else "top-right"

    gside = str(cfg.get("guideSide") or "right").strip().lower()
    guide_side = "left" if gside == "left" else "right"
    gp_cfg = cfg.get("gamepad") if isinstance(cfg.get("gamepad"), dict) else {}
    bp_mode = str(gp_cfg.get("backPaddleMode") or "hold").strip().lower()
    if bp_mode not in ("hold", "toggle", "modifier"):
        bp_mode = "hold"
    raw_lvl = phud.get("level", "compact")
    if isinstance(raw_lvl, int):
        hud_lvl_num = _clamp_int(raw_lvl, 1, 3, 2)
        hud_lvl_name = {1: "fps", 2: "compact", 3: "detailed"}.get(hud_lvl_num, "compact")
    else:
        s_lvl = str(raw_lvl or "compact").strip().lower()
        hud_lvl_name = "fps" if s_lvl in ("fps", "minimal") else ("detailed" if s_lvl == "detailed" else "compact")
        hud_lvl_num = {"fps": 1, "compact": 2, "detailed": 3}[hud_lvl_name]
    qcols = 5 if _clamp_int(cfg.get("quickGridCols"), 4, 5, 4) == 5 else 4
    qhidden = [str(x) for x in (cfg.get("quickHiddenTiles") or []) if x]

    audio_cfg = cfg.get("audio") if isinstance(cfg.get("audio"), dict) else {}
    splash_style = str(cfg.get("splashStyle") or "bloom").strip().lower()
    if splash_style not in ("bloom", "lines", "orbit", "random"):
        splash_style = "bloom"
    splash_greet = str(cfg.get("splashGreetings") or "random").strip().lower()
    if splash_greet not in ("random", "classic"):
        splash_greet = "random"
    shelf_vid = str(cfg.get("shelfVideoMode") or "focused").strip().lower()
    if shelf_vid not in ("focused", "all"):
        shelf_vid = "focused"
    raw_pt_mode = str(cfg.get("playtimeMode") or "").strip().lower()
    if raw_pt_mode in ("hidden", "focused", "all"):
        pt_mode = raw_pt_mode
    else:
        pt_mode = "all" if bool(cfg.get("playtimeOnCards", True)) else "hidden"
    hold_sel = str(gp_cfg.get("holdSelectToExit") or "apps").strip().lower()
    if hold_sel not in ("apps", "all"):
        hold_sel = "apps"

    return {
        "theme": theme,
        "accentColor": accent,
        "highlightColor": accent2,
        "userUiScale": _clamp_float(cfg.get("uiScale"), 0.65, 1.25, 1.0),
        "cardBaseHeight": _clamp_int(layout.get("cardBaseHeight"), 240, 460, 344),
        "cardGap": _clamp_int(layout.get("cardGap"), 12, 56, 28),
        "cardRadius": _clamp_int(layout.get("cardRadius"), 0, 32, 16),
        "cardMenuHeight": _clamp_int(layout.get("cardMenuHeight"), 480, 920, 700),
        "maxVisibleCards": _clamp_int(layout.get("maxVisibleCards"), 5, 25, 11),
        "focusScale": _clamp_float(cards.get("focusScale"), 1.04, 1.28, 1.15),
        "focusBorderThickness": _clamp_int(cards.get("focusBorderThickness"), 1, 6, 3),
        "focusBorderColor": focus_border_color,
        "focusGlow": _clamp_int(cards.get("focusGlow"), 0, 64, 36),
        "unfocusedDim": _clamp_float(cards.get("unfocusedDim"), 0.25, 1.0, 0.62),
        "bgDim": round(bg_dim, 3),
        "bgVideoEnabled": bool(bg.get("video", False)),
        "splashStyle": splash_style,
        "splashGreetings": splash_greet,
        "cardOpenAnim": str(cfg.get("cardOpenAnim") or "zoom").strip().lower(),
        "cardAnimIntensity": str(cfg.get("cardAnimIntensity") or "normal").strip().lower(),
        "shelfVideoMode": shelf_vid,
        "showClock": bool(widgets.get("showClock", True)),
        "showDate": bool(widgets.get("showDate", True)),
        "showStatusIcons": bool(widgets.get("showStatusIcons", True)),
        "clock24h": bool(widgets.get("clock24h", False)),
        "playtimeOnCards": bool(cfg.get("playtimeOnCards", pt_mode != "hidden")),
        "playtimeMode": pt_mode,
        "showHeroMeta": bool(cfg.get("showHeroMeta", True)),
        "holdAOnApps": bool(cfg.get("holdAOnApps", False)),
        "hideFavoritesInRecent": bool(cfg.get("hideFavoritesInRecent", False)),
        "showStorefrontUninstalled": bool(cfg.get("showStorefrontUninstalled", False)),
        "autoHideEmptyRows": bool(cfg.get("autoHideEmptyRows", True)),
        "guideSide": guide_side,
        "guideWidth": _clamp_int(cfg.get("guideWidth"), 240, 760, 380),
        "perfHudEnabled": bool(phud.get("enabled", False)),
        "perfHudMangohud": bool(phud.get("mangohud", False)),
        "perfHudPosition": hud_pos,
        "perfHudLevel": hud_lvl_num,
        "perfHudLevelName": hud_lvl_name,
        "backPaddleMode": bp_mode,
        "dpadNav": bool(gp_cfg.get("dpadNav", True)),
        "holdSelectToExit": hold_sel,
        "inAppControllerBridge": bool(gp_cfg.get("inAppControllerBridge", True)),
        "virtualCursorSpeed": _clamp_int(gp_cfg.get("cursorSpeed"), 4, 30, 14),
        "musicFadeIn": bool(audio_cfg.get("musicFadeIn", True)),
        "autoThemeMusic": bool(audio_cfg.get("autoThemeMusic", True)),
        "permanentThemeMute": bool(audio_cfg.get("permanentThemeMute", False)),
        "steamSilentAutostart": bool(cfg.get("steamSilentAutostart", False)),
        "developerMode": bool(cfg.get("developerMode", False)),
        "showDockEdit": bool(cfg.get("showDockEdit", False)),
        "editLock": bool(cfg.get("editLock", False)),
        "quickGridCols": qcols,
        "quickHiddenTiles": qhidden,
    }


def deep_merge_dict(base: Dict[str, Any], patch: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(base)
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge_dict(out[k], v)
        else:
            out[k] = v
    return out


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
    """Compact playtime label matching Web UI ('11h played', '45m played')."""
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


STOREFRONT_DOCK_ORDER: Tuple[str, ...] = (
    "steam",
    "gog",
    "epic",
    "amazon",
    "luna",
    "psremote",
    "steamlink",
    "xboxgp",
)

STOREFRONT_DOCK_META: Dict[str, Dict[str, str]] = {
    "steam": {"id": "steam", "icon": "steam", "label": "Steam", "tab": "steam"},
    "gog": {"id": "gog", "icon": "gog", "label": "GOG", "tab": "gog"},
    "epic": {"id": "epic", "icon": "epic", "label": "Epic Games", "tab": "epic"},
    "amazon": {"id": "amazon", "icon": "amazon", "label": "Amazon Games", "tab": "non_steam"},
    "luna": {"id": "luna", "icon": "luna", "label": "Amazon Luna", "tab": "streaming"},
    "psremote": {"id": "psremote", "icon": "psremote", "label": "PS Remote Play", "tab": "streaming"},
    "steamlink": {"id": "steamlink", "icon": "steamlink", "label": "Steam Link", "tab": "streaming"},
    "xboxgp": {"id": "xboxgp", "icon": "xboxgp", "label": "Xbox Cloud", "tab": "streaming"},
}


def build_dock_storefronts(ui_cfg: Optional[Dict[str, Any]] = None) -> List[Dict[str, str]]:
    """Return user-enabled dock storefront circles in canonical order."""
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    raw = cfg.get("dockStorefronts")
    if not isinstance(raw, list):
        return []
    enabled = {str(x or "").strip().lower() for x in raw if x}
    out: List[Dict[str, str]] = []
    for sid in STOREFRONT_DOCK_ORDER:
        if sid in enabled and sid in STOREFRONT_DOCK_META:
            out.append(dict(STOREFRONT_DOCK_META[sid]))
    return out


def parse_art_provider_request(provider_id: str) -> Tuple[str, int, str]:
    """Parse ArtImageProvider IDs into (mode, radius_px, inner_id).

    Supported forms:
      - 'circle/<inner>' -> ('circle', 0, '<inner>')
      - 'round/<radius>/<inner>' -> ('round', radius, '<inner>')
      - '<inner>' -> ('raw', 0, '<inner>')
    """
    raw = str(provider_id or "").lstrip("/")
    if raw.startswith("circle/"):
        return "circle", 0, raw[7:]
    if raw.startswith("round/"):
        parts = raw.split("/", 2)
        if len(parts) == 3:
            r = _clamp_int(parts[1], 0, 64, 16)
            return "round", r, parts[2]
    return "raw", 0, raw


def _provider_inner_for_raw(raw_art: Any, use_provider: bool = True) -> str:
    s = str(raw_art or "").strip()
    if not s:
        return ""
    if s.startswith("image://art/"):
        _, _, inner = parse_art_provider_request(s[len("image://art/"):])
        return inner
    if s.startswith(("https://", "http://")):
        return ""
    if s.startswith("file://"):
        local_path = urllib.parse.unquote(s[7:])
        if local_path and Path(local_path).is_file():
            return "local/" + urllib.parse.quote(local_path.lstrip("/"), safe="/:-_.")
        return ""
    if s.startswith("/"):
        if use_provider and s.startswith(("/art/", "/api/local-file")):
            return urllib.parse.quote(s.lstrip("/"), safe="/?=&%:-_.")
        if Path(s).is_file():
            return "local/" + urllib.parse.quote(s.lstrip("/"), safe="/:-_.")
        return ""
    if use_provider:
        return urllib.parse.quote(s.lstrip("/"), safe="/?=&%:-_.")
    return ""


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
    if use_provider:
        return "image://art/" + urllib.parse.quote(s.lstrip("/"), safe="/?=&%:-_.")
    return ""


def resolve_masked_art_url(
    raw_art: Any,
    mode: str = "raw",
    radius: int = 16,
    use_provider: bool = True,
) -> str:
    """Return an image://art/<mask>/... URL so QtQuick renders exact rounded/circular art."""
    inner = _provider_inner_for_raw(raw_art, use_provider=use_provider)
    if inner:
        if mode == "circle":
            return f"image://art/circle/{inner}"
        if mode == "round":
            r = _clamp_int(radius, 0, 64, 16)
            return f"image://art/round/{r}/{inner}"
        return f"image://art/{inner}"
    return resolve_art_url(raw_art, use_provider=use_provider)


def enrich_item_for_qml(
    item: Dict[str, Any],
    ui_cfg: Optional[Dict[str, Any]] = None,
    running_ids: Optional[set] = None,
    use_art_provider: bool = True,
) -> Dict[str, Any]:
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    tokens = extract_ui_tokens(cfg)
    card_radius = int(tokens["cardRadius"])
    favs = {str(x) for x in (cfg.get("favs") or []) if x}
    pinned_ids = {str(x) for x in (cfg.get("dockPinnedIds") or []) if x}
    iid = str(item.get("id") or "")
    title = str(item.get("title") or iid or "Untitled")
    itype = _type_lower(item)
    src = str(item.get("source") or ("App" if itype == "app" else "Game"))
    playtime_str = format_playtime(item.get("playtimeMinutes"))
    raw_grid = item.get("grid") or item.get("gridFallback")
    grid_url = resolve_art_url(raw_grid, use_art_provider)
    grid_rounded_url = resolve_masked_art_url(raw_grid, mode="round", radius=card_radius, use_provider=use_art_provider)
    dock_circle_url = resolve_masked_art_url(raw_grid, mode="circle", use_provider=use_art_provider)
    hero_url = resolve_art_url(item.get("hero"), use_art_provider) or grid_url
    logo_url = resolve_art_url(item.get("logo"), use_art_provider)
    desc = str(item.get("description") or "").strip()
    genres = item.get("genres") if isinstance(item.get("genres"), list) else []
    tab_assignments = cfg.get("tabAssignments") if isinstance(cfg.get("tabAssignments"), dict) else {}
    raw_assigned = tab_assignments.get(iid)
    if isinstance(raw_assigned, list):
        assigned_tabs = [str(x).strip().lower() for x in raw_assigned if x]
    elif isinstance(raw_assigned, str) and raw_assigned.strip():
        assigned_tabs = [raw_assigned.strip().lower()]
    else:
        assigned_tabs = []
    return {
        "id": iid,
        "title": title,
        "type": itype,
        "source": src,
        "runner": str(item.get("runner") or ""),
        "appid": int(item.get("appid") or 0) if str(item.get("appid") or "").isdigit() else 0,
        "installed": item.get("installed", True) is not False,
        "favorite": iid in favs,
        "pinned": iid in pinned_ids,
        "running": bool(running_ids and iid in running_ids),
        "color": compute_accent_color(item),
        "initial": item_initial(title),
        "playtime": playtime_str,
        "playtimeShort": format_card_playtime(item.get("playtimeMinutes")),
        "playtimeMinutes": int(item.get("playtimeMinutes") or 0),
        "description": desc,
        "genres": genres,
        "developer": str(item.get("developer") or ""),
        "releaseDate": str(item.get("releaseDate") or ""),
        "playersNow": int(item.get("playersNow") or 0),
        "hltbMain": str(item.get("hltbMain") or ""),
        "hltbExtra": str(item.get("hltbExtra") or ""),
        "hltbComp": str(item.get("hltbComp") or ""),
        "gridUrl": grid_url,
        "gridRoundedUrl": grid_rounded_url,
        "dockCircleUrl": dock_circle_url,
        "heroUrl": hero_url,
        "logoUrl": logo_url,
        "hasArt": bool(grid_url),
        "execPath": str(item.get("path") or ""),
        "inputBridge": str(item.get("inputBridge") or "auto"),
        "assignedTabs": assigned_tabs,
        "musicUrl": str(item.get("music") or ""),
        "musicTitle": str(item.get("musicTitle") or ""),
        "musicSource": str(item.get("musicSource") or ""),
        "musicTrimStart": float(item.get("musicTrimStart") or 0.0),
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
    """Thin loopback HTTP client for launcher.py's API."""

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

    def set_guide_layer(self, open_flag: bool, resume_game: bool = True) -> bool:
        if not self.configured:
            return False
        ok, _, _ = self._request_json(
            "POST",
            "/api/system/guide-layer",
            {"open": bool(open_flag), "resumeGame": bool(resume_game)},
            timeout=3.0,
        )
        return ok

    def toggle_guide_layer(self, resume_game: bool = True, source: str = "qml") -> Tuple[bool, bool]:
        if not self.configured:
            return False, False
        ok, _, data = self._request_json(
            "POST",
            "/api/system/guide-toggle",
            {"resumeGame": bool(resume_game), "source": str(source or "qml")},
            timeout=3.0,
        )
        return ok, bool(data.get("open")) if ok and isinstance(data, dict) else False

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

    def fetch_volume(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/system/volume", timeout=1.2)
        return data if ok and isinstance(data, dict) else {"ok": False}

    def set_volume(self, volume: int) -> Tuple[bool, Dict[str, Any]]:
        clamped = max(0, min(100, int(volume)))
        normalized = round(clamped / 100.0, 2)
        ok, _, data = self._request_json("POST", "/api/system/volume", {"volume": normalized}, timeout=4.0)
        return ok, data

    def focus_running(self, item_id: str = "", title: str = "", pid: Any = None) -> bool:
        body: Dict[str, Any] = {}
        if item_id:
            body["id"] = item_id
        if title:
            body["title"] = title
        if pid is not None and int(pid or 0) > 0:
            body["pid"] = int(pid)
        ok, _, data = self._request_json("POST", "/api/system/focus", body, timeout=5.0)
        return bool(ok and data.get("ok", False))

    def terminate_running(self, item_id: str = "", title: str = "", pid: Any = None) -> Tuple[bool, str]:
        body: Dict[str, Any] = {}
        if item_id:
            body["id"] = item_id
        if title:
            body["title"] = title
        if pid is not None and int(pid or 0) > 0:
            body["pid"] = int(pid)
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
        existing_ui = dict(cfg_resp.get("ui") or {}) if isinstance(cfg_resp.get("ui"), dict) else {}
        merged_ui = deep_merge_dict(existing_ui, patch)
        ok_post, _, _ = self._request_json("POST", "/api/config", {"ui": merged_ui}, timeout=5.0)
        return ok_post

    def fetch_game_info(self, item_id: str, title: str = "", appid: int = 0) -> Dict[str, Any]:
        if not self.configured or not item_id:
            return {}
        params = {"id": str(item_id)}
        if title:
            params["title"] = str(title)
        if appid and int(appid) > 0:
            params["appid"] = str(int(appid))
        qs = urllib.parse.urlencode(params)
        ok, _, data = self._request_json("GET", f"/api/game-info?{qs}", timeout=8.0)
        if not ok or not isinstance(data, dict):
            return {}
        info = data.get("info") if isinstance(data.get("info"), dict) else data
        hltb = info.get("hltb") if isinstance(info.get("hltb"), dict) else {}
        def _fmt_hltb(v: Any) -> str:
            try:
                f = float(v)
                if f > 0:
                    return f"{int(round(f))} h"
            except (TypeError, ValueError):
                pass
            s = str(v or "").strip()
            return s
        return {
            "description": str(info.get("description") or "").strip(),
            "genres": info.get("genres") if isinstance(info.get("genres"), list) else [],
            "developer": str(info.get("developer") or info.get("developers") or "").strip(),
            "releaseDate": str(info.get("releaseDate") or info.get("release_date") or "").strip(),
            "playersNow": int(info.get("playersNow") or info.get("currentPlayers") or 0),
            "hltbMain": _fmt_hltb(info.get("hltbMain") or hltb.get("main")),
            "hltbExtra": _fmt_hltb(info.get("hltbExtra") or hltb.get("mainExtra") or hltb.get("extra")),
            "hltbComp": _fmt_hltb(info.get("hltbComp") or hltb.get("completionist") or hltb.get("comp")),
        }

    def uninstall_item(self, item: Dict[str, Any], delete_saves: bool = False) -> Tuple[bool, str]:
        if not self.configured or not isinstance(item, dict) or not item.get("id"):
            return False, "Backend unavailable."
        body = {
            "id": str(item.get("id") or ""),
            "title": str(item.get("title") or ""),
            "appid": int(item.get("appid") or 0),
            "runner": str(item.get("runner") or ""),
            "source": str(item.get("source") or ""),
            "path": str(item.get("path") or item.get("execPath") or ""),
            "deleteSavesAndProton": bool(delete_saves),
        }
        ok, _, data = self._request_json("POST", "/api/storefronts/uninstall", body, timeout=15.0)
        msg = str(data.get("message") or data.get("error") or "")
        return bool(ok and data.get("ok", ok)), msg

    def set_item_meta(
        self,
        item_id: str,
        title: Optional[str] = None,
        description: Optional[str] = None,
        item_type: Optional[str] = None,
        input_bridge: Optional[str] = None,
    ) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        body: Dict[str, Any] = {"id": str(item_id)}
        if title is not None:
            body["title"] = str(title)
        if description is not None:
            body["description"] = str(description)
        if item_type is not None:
            body["type"] = str(item_type)
        if input_bridge is not None:
            body["inputBridge"] = str(input_bridge)
        ok, _, data = self._request_json("POST", "/api/set-item-meta", body, timeout=6.0)
        return bool(ok and data.get("ok", ok)), str(data.get("error") or data.get("message") or "")

    def set_item_media(self, item_id: str, kind: str, path: Optional[str] = None) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        body: Dict[str, Any] = {"id": str(item_id), "kind": str(kind), "path": path}
        ok, _, data = self._request_json("POST", "/api/set-item-media", body, timeout=10.0)
        return bool(ok and data.get("ok", ok)), str(data.get("error") or data.get("message") or "")

    def sgdb_search(self, query: str) -> Tuple[bool, List[Dict[str, Any]], str]:
        if not self.configured:
            return False, [], "Backend unavailable."
        qs = urllib.parse.urlencode({"q": str(query or "")})
        ok, _, data = self._request_json("GET", f"/api/sgdb/search?{qs}", timeout=10.0)
        results = data.get("results") if isinstance(data.get("results"), list) else []
        return bool(ok and data.get("ok", ok)), [r for r in results if isinstance(r, dict)], str(data.get("error") or "")

    def sgdb_assets(self, game_id: int, kind: str = "grid") -> Tuple[bool, List[Dict[str, Any]], str]:
        if not self.configured or int(game_id or 0) <= 0:
            return False, [], "Invalid game selection."
        qs = urllib.parse.urlencode({"gameId": str(int(game_id)), "kind": str(kind or "grid"), "types": "all"})
        ok, _, data = self._request_json("GET", f"/api/sgdb/assets?{qs}", timeout=10.0)
        assets = data.get("assets") if isinstance(data.get("assets"), list) else []
        return bool(ok and data.get("ok", ok)), [a for a in assets if isinstance(a, dict)], str(data.get("error") or "")

    def sgdb_apply(self, item_id: str, kind: str, url: str) -> Tuple[bool, str]:
        if not self.configured or not item_id or not url:
            return False, "Invalid artwork selection."
        ok, _, data = self._request_json(
            "POST",
            "/api/sgdb/apply",
            {"id": str(item_id), "kind": str(kind), "url": str(url)},
            timeout=15.0,
        )
        return bool(ok and data.get("ok", ok)), str(data.get("error") or data.get("message") or "")

    def sgdb_refetch(self, item_id: str) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        ok, _, data = self._request_json("POST", "/api/sgdb/refetch", {"id": str(item_id)}, timeout=18.0)
        if ok and data.get("ok", ok):
            applied = data.get("applied") if isinstance(data.get("applied"), list) else []
            return True, f"Updated artwork ({', '.join(applied) if applied else 'done'})."
        return False, str(data.get("error") or "Could not re-fetch artwork.")

    def theme_search(self, item_id: str, query: str = "") -> Tuple[bool, List[Dict[str, Any]], str]:
        if not self.configured:
            return False, [], "Backend unavailable."
        params = {"id": str(item_id or "")}
        if query:
            params["q"] = str(query)
        qs = urllib.parse.urlencode(params)
        ok, _, data = self._request_json("GET", f"/api/theme/search?{qs}", timeout=12.0)
        cands = data.get("candidates") if isinstance(data.get("candidates"), list) else []
        return bool(ok and data.get("ok", ok)), [c for c in cands if isinstance(c, dict)], str(data.get("error") or "")

    def theme_select(
        self,
        item_id: str,
        url: str = "",
        title: str = "",
        source: str = "Custom",
        mode: str = "",
    ) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        body: Dict[str, Any] = {
            "id": str(item_id),
            "url": str(url or ""),
            "title": str(title or ""),
            "source": str(source or "Custom"),
        }
        if mode:
            body["mode"] = str(mode)
        ok, _, data = self._request_json("POST", "/api/theme/select", body, timeout=15.0)
        return bool(ok and data.get("ok", ok)), str(data.get("error") or data.get("message") or "")

    def theme_trim(self, item_id: str, trim_sec: float = 0.0, auto_trim: bool = True) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        ok, _, data = self._request_json(
            "POST",
            "/api/theme/trim",
            {"id": str(item_id), "trimStartSec": float(trim_sec), "autoTrim": bool(auto_trim)},
            timeout=6.0,
        )
        return bool(ok and data.get("ok", ok)), str(data.get("error") or "")

    def fetch_proton_tools(self) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
        if not self.configured:
            return [], {}
        ok, _, data = self._request_json("GET", "/api/system/proton-tools", timeout=5.0)
        if not ok or not isinstance(data, dict):
            return [], {}
        tools = [t for t in (data.get("tools") or []) if isinstance(t, dict)]
        assigned = data.get("assigned") if isinstance(data.get("assigned"), dict) else {}
        return tools, {str(k): str(v) for k, v in assigned.items()}

    def set_item_proton(self, item_id: str, tool: str = "auto", appid: int = 0) -> Tuple[bool, str]:
        if not self.configured or not item_id:
            return False, "Backend unavailable."
        ok, _, data = self._request_json(
            "POST",
            "/api/item/proton",
            {"id": str(item_id), "tool": str(tool or "auto"), "appid": int(appid or 0)},
            timeout=6.0,
        )
        return bool(ok and data.get("ok", ok)), str(data.get("error") or "")

    def fetch_app_audio(self) -> List[Dict[str, Any]]:
        if not self.configured:
            return []
        ok, _, data = self._request_json("GET", "/api/system/app-audio", timeout=3.5)
        streams = data.get("streams") if ok and isinstance(data, dict) else None
        return [s for s in streams if isinstance(s, dict)] if isinstance(streams, list) else []

    def set_app_audio(self, stream_id: Any, volume: Optional[int] = None, muted: Optional[bool] = None) -> Tuple[bool, List[Dict[str, Any]]]:
        if not self.configured:
            return False, []
        body: Dict[str, Any] = {"id": stream_id}
        if volume is not None:
            body["volume"] = max(0, min(150, int(volume)))
        if muted is not None:
            body["muted"] = bool(muted)
        ok, _, data = self._request_json("POST", "/api/system/app-audio", body, timeout=4.0)
        streams = data.get("streams") if isinstance(data, dict) and isinstance(data.get("streams"), list) else []
        return bool(ok and data.get("ok", ok)), [s for s in streams if isinstance(s, dict)]

    def set_performance_config(
        self,
        enabled: Optional[bool] = None,
        mangohud: Optional[bool] = None,
        position: Optional[str] = None,
        level: Optional[str] = None,
    ) -> Tuple[bool, Dict[str, Any]]:
        if not self.configured:
            return False, {}
        body: Dict[str, Any] = {}
        if enabled is not None:
            body["enabled"] = bool(enabled)
        if mangohud is not None:
            body["mangohud"] = bool(mangohud)
        if position is not None:
            body["position"] = str(position)
        if level is not None:
            body["level"] = str(level)
        ok, _, data = self._request_json("POST", "/api/system/performance-config", body, timeout=5.0)
        return ok, data if isinstance(data, dict) else {}

    def set_guide_width(self, width_px: int) -> bool:
        if not self.configured:
            return False
        clamped = max(240, min(760, int(width_px)))
        ok, _, _ = self._request_json("POST", "/api/desktop/guide-width", {"guideWidth": clamped}, timeout=4.0)
        return ok

    def list_backups(self) -> List[Dict[str, Any]]:
        if not self.configured:
            return []
        ok, _, data = self._request_json("GET", "/api/config/backups", timeout=4.0)
        bks = data.get("backups") if ok and isinstance(data, dict) else None
        return [b for b in bks if isinstance(b, dict)] if isinstance(bks, list) else []

    def create_backup(self) -> Tuple[bool, str]:
        if not self.configured:
            return False, "Backend unavailable."
        ok, _, data = self._request_json("POST", "/api/config/backups/create", {}, timeout=6.0)
        return bool(ok and data.get("ok", ok)), str(data.get("message") or data.get("error") or "")

    def restore_latest_backup(self) -> Tuple[bool, str]:
        bks = self.list_backups()
        if not bks:
            return False, "No settings backups saved yet."
        latest_id = str(bks[0].get("id") or "")
        if not latest_id:
            return False, "Invalid backup entry."
        ok, _, data = self._request_json(
            "POST",
            "/api/config/backups/restore",
            {"confirmed": True, "backupId": latest_id},
            timeout=6.0,
        )
        return bool(ok and data.get("ok", ok)), str(data.get("message") or data.get("error") or "")

    def fetch_rollback_status(self) -> Dict[str, Any]:
        if not self.configured:
            return {}
        ok, _, data = self._request_json("GET", "/api/desktop/rollback/status", timeout=4.0)
        return data if ok and isinstance(data, dict) else {}

    def apply_rollback(self) -> Tuple[bool, str]:
        if not self.configured:
            return False, "Backend unavailable."
        ok, _, data = self._request_json("POST", "/api/desktop/rollback", {"confirmed": True}, timeout=15.0)
        return bool(ok and data.get("ok", ok)), str(data.get("message") or data.get("error") or "")

    def set_ui_mode(self, mode: str, force_native: Optional[bool] = None) -> Tuple[bool, str]:
        if not self.configured:
            return False, "Backend unavailable."
        body: Dict[str, Any] = {"mode": str(mode or "native")}
        if force_native is not None:
            body["forceNative"] = bool(force_native)
        ok, _, data = self._request_json("POST", "/api/desktop/ui-mode", body, timeout=5.0)
        return bool(ok and data.get("ok", ok)), str(data.get("message") or data.get("error") or "")

    def fetch_update_config(self) -> Dict[str, Any]:
        if not self.configured:
            return {}
        ok, _, data = self._request_json("GET", "/api/desktop/update/config", timeout=4.0)
        return data if ok and isinstance(data, dict) else {}

    def fetch_art_bytes(self, provider_id: str) -> bytes:
        """Fetch /art/*, /api/local-file, or approved local image file bytes."""
        _, _, inner = parse_art_provider_request(provider_id)
        clean = urllib.parse.unquote(str(inner or "")).lstrip("/")
        if clean.startswith("local/"):
            rel = clean[6:]
            target = Path("/" + rel).resolve()
            allowed_roots = (
                Path.home().resolve(),
                Path("/opt/buildslate-de").resolve(),
                Path("/usr/share/icons").resolve(),
                Path("/usr/share/pixmaps").resolve(),
                Path("/var/lib/flatpak").resolve(),
            )
            if target.is_file() and any(
                target == root or root in target.parents for root in allowed_roots
            ):
                try:
                    return target.read_bytes()[: 12 * 1024 * 1024]
                except OSError:
                    return b""
            return b""
        if not self.configured:
            return b""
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

    def check_desktop_update(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/desktop/update/check", timeout=12.0)
        out = dict(data) if isinstance(data, dict) else {}
        out.setdefault("ok", ok)
        return out

    def apply_desktop_update(self, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        ok, _, data = self._request_json("POST", "/api/desktop/update/apply", payload or {}, timeout=12.0)
        out = dict(data) if isinstance(data, dict) else {}
        out.setdefault("ok", ok)
        return out

    def get_desktop_update_status(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("GET", "/api/desktop/update/status", timeout=5.0)
        out = dict(data) if isinstance(data, dict) else {}
        out.setdefault("ok", ok)
        return out

    def cancel_desktop_update(self) -> Dict[str, Any]:
        ok, _, data = self._request_json("POST", "/api/desktop/update/cancel", {}, timeout=5.0)
        out = dict(data) if isinstance(data, dict) else {}
        out.setdefault("ok", ok)
        return out

    def stream_input_events(
        self,
        on_event: Callable[[str, Dict[str, Any]], None],
        stop_event: threading.Event,
    ) -> None:
        """Long-running SSE listener for /api/input/stream?role=launcher."""
        if not self.configured:
            return
        url = f"{self.backend_url}/api/input/stream?role=launcher"
        backoff = 0.25
        while not stop_event.is_set():
            try:
                req = urllib.request.Request(
                    url,
                    headers=self._headers({"Accept": "text/event-stream"}),
                )
                with urllib.request.urlopen(req, timeout=90.0) as resp:
                    backoff = 0.25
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
                backoff = min(backoff * 2.0, 2.0)
