"""BuildSlateOS standalone controller input service (buildslate-input)."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict

VERSION = "0.7.36"
PROTOCOL_VERSION = 1

DEFAULT_INPUT_CONFIG: Dict[str, Any] = {
    "mouse_mode": "hold",          # "hold" | "toggle" | "modifier"
    "cursor_speed": 1.0,
    "dpad_enabled": True,
    "deadzone": 0.18,
    "scroll_deadzone": 0.35,
    "scroll_interval_ms": 85,
    "guide_debounce_ms": 450,
    "hold_times_ms": {
        "default": 600,
        "select": 2500,
        "guide": 900,
        "start": 800,
    },
    "chords": [
        {"name": "guide_confirm", "buttons": ["guide", "confirm"]},
        {"name": "guide_back", "buttons": ["guide", "back"]},
        {"name": "guide_lb", "buttons": ["guide", "lb"]},
        {"name": "guide_rb", "buttons": ["guide", "rb"]},
        {"name": "select_start", "buttons": ["select", "start"]},
    ],
    "emergency_ungrab_chord": ["lb", "rb", "select", "start"],
    "emergency_ungrab_hold_ms": 1500,
    "grab_in_guide": True,
    "grab_in_mouse_mode": True,
    "grab_in_launcher": True,
    "grab_in_launcher_with_game": True,
    "owner_lease_seconds": 15.0,
}


def config_dir() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    return Path(base) / "buildslate-de"


def input_config_path() -> Path:
    return config_dir() / "input.json"


def mappings_dir() -> Path:
    return config_dir() / "input-mappings"


def runtime_dir() -> Path:
    xdg_rt = os.environ.get("XDG_RUNTIME_DIR")
    if xdg_rt and os.path.isdir(xdg_rt):
        return Path(xdg_rt) / "buildslate-de"
    state_base = os.environ.get("XDG_STATE_HOME") or os.path.join(os.path.expanduser("~"), ".local", "state")
    return Path(state_base) / "buildslate-de"


def socket_path() -> Path:
    override = os.environ.get("BUILDSLATE_INPUT_SOCKET")
    if override:
        return Path(override)
    return runtime_dir() / "input.sock"


def _deep_merge(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = dict(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_input_config(path: Path | None = None) -> Dict[str, Any]:
    cfg_path = path or input_config_path()
    data: Dict[str, Any] = {}
    try:
        if cfg_path.is_file():
            raw = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                data = raw
    except Exception:
        data = {}
    return _deep_merge(DEFAULT_INPUT_CONFIG, data)


def save_input_config(cfg: Dict[str, Any], path: Path | None = None) -> Path:
    cfg_path = path or input_config_path()
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    merged = _deep_merge(DEFAULT_INPUT_CONFIG, cfg)
    fd, tmp_name = tempfile.mkstemp(prefix=".input-cfg-", suffix=".tmp", dir=str(cfg_path.parent))
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(merged, handle, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, cfg_path)
        os.chmod(cfg_path, 0o600)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    return cfg_path
