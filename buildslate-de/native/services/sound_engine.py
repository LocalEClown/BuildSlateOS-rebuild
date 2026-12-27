"""Pure-Python UI SFX & Splash Startup Jingle engine for BuildSlateOS Native Shell.

Ports the Web UI synthesizer (buildslate-de/js/audio.js) to standard-library
Python PCM WAV generation + non-blocking system playback (pw-play / paplay /
aplay) with zero external Python dependencies and zero QtMultimedia imports.
"""

from __future__ import annotations

import math
import os
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SAMPLE_RATE = 44100

VALID_SFX_PRESETS: Tuple[str, ...] = ("glass", "crisp", "wood", "minimal")
VALID_SPLASH_PRESETS: Tuple[str, ...] = (
    "ps1",
    "ps2",
    "ps3",
    "ps5",
    "switch",
    "xbox",
    "dreamcast",
    "gamecube",
    "gba",
    "n64",
)
VALID_SFX_KINDS: Tuple[str, ...] = ("move", "confirm", "back")

SPLASH_PRESET_LABELS: Dict[str, str] = {
    "ps1": "PS1 Startup",
    "ps2": "PS2 Ambient",
    "ps3": "PS3 Orchestra",
    "ps5": "PS5 Shimmer",
    "switch": "Switch Click",
    "xbox": "Xbox Pulse",
    "dreamcast": "Dreamcast Spiral",
    "gamecube": "GameCube Chime",
    "gba": "GBA Ding",
    "n64": "N64 Classic",
}


def _clamp_float(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        return max(lo, min(hi, float(val)))
    except (TypeError, ValueError):
        return fallback


def normalize_sfx_preset(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    return val if val in VALID_SFX_PRESETS else "glass"


def normalize_splash_preset(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    return val if val in VALID_SPLASH_PRESETS else "ps1"


def extract_audio_config(ui_cfg: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Extract live audio & splash sound settings from config.json ui dict."""
    cfg = ui_cfg if isinstance(ui_cfg, dict) else {}
    audio = cfg.get("audio") if isinstance(cfg.get("audio"), dict) else {}
    raw_sfx_vol = audio.get("sfxVolume", 0.55)
    raw_mus_vol = audio.get("musicVolume", 0.35)
    # Accept either 0..1 float or 0..100 integer
    sfx_vol = _clamp_float(raw_sfx_vol, 0.0, 100.0, 0.55)
    if sfx_vol > 1.0:
        sfx_vol /= 100.0
    mus_vol = _clamp_float(raw_mus_vol, 0.0, 100.0, 0.35)
    if mus_vol > 1.0:
        mus_vol /= 100.0
    splash_style = str(cfg.get("splashStyle") or "bloom").strip().lower()
    if splash_style not in ("bloom", "lines", "orbit", "random"):
        splash_style = "bloom"
    return {
        "enableSfx": bool(audio.get("enableSfx", True)),
        "sfxVolume": round(max(0.0, min(1.0, sfx_vol)), 3),
        "sfxPreset": normalize_sfx_preset(audio.get("sfxPreset")),
        "enableMusic": bool(audio.get("enableMusic", True)),
        "musicVolume": round(max(0.0, min(1.0, mus_vol)), 3),
        "splashSoundEnabled": cfg.get("splashSoundEnabled", True) is not False,
        "splashSoundPreset": normalize_splash_preset(cfg.get("splashSoundPreset")),
        "splashStyle": splash_style,
    }


def _osc_sample(wave_type: str, phase: float) -> float:
    """Compute one oscillator sample for phase in radians."""
    if wave_type == "triangle":
        # Normalized -1..1 triangle wave
        t = (phase / (2.0 * math.pi)) % 1.0
        return 4.0 * abs(t - 0.5) - 1.0
    if wave_type == "sawtooth":
        t = (phase / (2.0 * math.pi)) % 1.0
        return 2.0 * t - 1.0
    if wave_type == "square":
        return 1.0 if math.sin(phase) >= 0.0 else -1.0
    return math.sin(phase)


def _mix_tone(
    buf: List[float],
    start_s: float,
    dur_s: float,
    f0: float,
    f1: float,
    gain: float,
    wave_type: str = "sine",
    attack_s: float = 0.004,
    exp_decay: bool = True,
) -> None:
    """Mix a frequency-swept enveloped tone into a float PCM buffer."""
    n_start = max(0, int(round(start_s * SAMPLE_RATE)))
    n_len = max(1, int(round(dur_s * SAMPLE_RATE)))
    n_end = min(len(buf), n_start + n_len)
    if n_start >= n_end:
        return
    phase = 0.0
    att_samples = max(1, int(round(attack_s * SAMPLE_RATE)))
    log_ratio = math.log(max(20.0, f1) / max(20.0, f0))
    for i in range(n_start, n_end):
        k = i - n_start
        u = k / float(n_len)
        freq = f0 * math.exp(log_ratio * u) if f0 > 0 and f1 > 0 else f0
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        if k < att_samples:
            env = k / float(att_samples)
        else:
            rem = (k - att_samples) / float(max(1, n_len - att_samples))
            if exp_decay:
                env = math.pow(0.002, rem)
            else:
                env = max(0.0, 1.0 - rem)
        buf[i] += _osc_sample(wave_type, phase) * gain * env


def _write_wav_bytes(samples: List[float], volume: float = 1.0) -> bytes:
    """Convert float -1..1 samples into 16-bit mono PCM WAV bytes."""
    vol = max(0.0, min(1.0, float(volume)))
    peak = max((abs(s) for s in samples), default=0.0)
    norm = 0.92 / peak if peak > 0.92 else 1.0
    scale = 32767.0 * norm * vol
    pcm = bytearray(len(samples) * 2)
    idx = 0
    for s in samples:
        v = int(max(-32767, min(32767, round(s * scale))))
        struct.pack_into("<h", pcm, idx, v)
        idx += 2

    import io

    bio = io.BytesIO()
    with wave.open(bio, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(pcm))
    return bio.getvalue()


def synthesize_ui_sfx_wav(kind: str, preset: str = "glass", volume: float = 0.55) -> bytes:
    """Synthesize a crisp UI sound effect matching buildslate-de/js/audio.js."""
    k = str(kind or "move").strip().lower()
    if k not in VALID_SFX_KINDS:
        k = "move"
    p = normalize_sfx_preset(preset)

    if p == "crisp":
        if k == "move":
            buf = [0.0] * int(0.055 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.048, 740.0, 960.0, 0.28, "triangle", attack_s=0.002)
        elif k == "confirm":
            buf = [0.0] * int(0.145 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.075, 580.0, 880.0, 0.34, "triangle", attack_s=0.002)
            _mix_tone(buf, 0.052, 0.088, 880.0, 1175.0, 0.32, "sine", attack_s=0.003)
        else:
            buf = [0.0] * int(0.115 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.105, 540.0, 320.0, 0.30, "triangle", attack_s=0.002)
    elif p == "wood":
        if k == "move":
            buf = [0.0] * int(0.068 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.058, 360.0, 260.0, 0.38, "sine", attack_s=0.002)
            _mix_tone(buf, 0.0, 0.032, 720.0, 480.0, 0.14, "triangle", attack_s=0.001)
        elif k == "confirm":
            buf = [0.0] * int(0.155 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.075, 420.0, 520.0, 0.36, "sine", attack_s=0.002)
            _mix_tone(buf, 0.058, 0.090, 630.0, 760.0, 0.30, "sine", attack_s=0.002)
        else:
            buf = [0.0] * int(0.120 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.105, 380.0, 210.0, 0.36, "sine", attack_s=0.002)
    elif p == "minimal":
        if k == "move":
            buf = [0.0] * int(0.038 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.032, 620.0, 680.0, 0.22, "sine", attack_s=0.002)
        elif k == "confirm":
            buf = [0.0] * int(0.088 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.078, 660.0, 880.0, 0.26, "sine", attack_s=0.002)
        else:
            buf = [0.0] * int(0.082 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.072, 480.0, 340.0, 0.24, "sine", attack_s=0.002)
    else:
        # "glass" (default Web UI crystalline shimmer)
        if k == "move":
            buf = [0.0] * int(0.072 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.064, 520.0, 700.0, 0.26, "sine", attack_s=0.003)
            _mix_tone(buf, 0.0, 0.048, 1040.0, 1400.0, 0.10, "sine", attack_s=0.002)
        elif k == "confirm":
            buf = [0.0] * int(0.185 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.11, 523.25, 783.99, 0.30, "sine", attack_s=0.003)
            _mix_tone(buf, 0.055, 0.125, 783.99, 1046.5, 0.28, "sine", attack_s=0.004)
            _mix_tone(buf, 0.055, 0.11, 1567.98, 2093.0, 0.09, "sine", attack_s=0.004)
        else:
            buf = [0.0] * int(0.140 * SAMPLE_RATE)
            _mix_tone(buf, 0.0, 0.125, 520.0, 310.0, 0.28, "sine", attack_s=0.003)
            _mix_tone(buf, 0.0, 0.090, 780.0, 465.0, 0.10, "triangle", attack_s=0.002)

    return _write_wav_bytes(buf, volume=max(0.05, min(1.0, volume)))


def synthesize_splash_wav(preset: str = "ps1", volume: float = 0.65) -> bytes:
    """Synthesize a console-inspired startup splash chime matching js/audio.js."""
    p = normalize_splash_preset(preset)

    if p == "switch":
        buf = [0.0] * int(0.45 * SAMPLE_RATE)
        _mix_tone(buf, 0.00, 0.07, 420.0, 160.0, 0.55, "triangle", attack_s=0.001)
        _mix_tone(buf, 0.14, 0.12, 980.0, 1480.0, 0.62, "sine", attack_s=0.001)
        _mix_tone(buf, 0.14, 0.08, 1960.0, 2960.0, 0.22, "triangle", attack_s=0.001)
    elif p == "gba":
        buf = [0.0] * int(0.85 * SAMPLE_RATE)
        _mix_tone(buf, 0.04, 0.22, 1046.5, 1046.5, 0.42, "sine", attack_s=0.004)
        _mix_tone(buf, 0.17, 0.62, 2093.0, 2093.0, 0.46, "sine", attack_s=0.004)
        _mix_tone(buf, 0.17, 0.48, 3135.96, 3135.96, 0.16, "triangle", attack_s=0.004)
    elif p == "ps5":
        buf = [0.0] * int(1.65 * SAMPLE_RATE)
        for idx, freq in enumerate((261.63, 392.0, 523.25, 659.25, 987.77)):
            _mix_tone(buf, 0.05 + idx * 0.09, 1.10, freq, freq * 1.004, 0.24, "sine", attack_s=0.06)
        _mix_tone(buf, 0.45, 1.15, 1567.98, 1567.98, 0.16, "sine", attack_s=0.08)
    elif p == "ps2":
        buf = [0.0] * int(1.75 * SAMPLE_RATE)
        for freq, g in ((110.0, 0.34), (164.81, 0.26), (220.0, 0.24), (329.63, 0.18), (440.0, 0.12)):
            _mix_tone(buf, 0.02, 1.65, freq * 0.96, freq, g, "sine", attack_s=0.22)
    elif p == "ps3":
        buf = [0.0] * int(1.55 * SAMPLE_RATE)
        for freq, start, g in (
            (220.0, 0.02, 0.24),
            (277.18, 0.08, 0.22),
            (329.63, 0.14, 0.24),
            (440.0, 0.20, 0.26),
            (659.25, 0.28, 0.18),
        ):
            _mix_tone(buf, start, 1.18, freq * 0.99, freq, g, "triangle", attack_s=0.18)
    elif p == "xbox":
        buf = [0.0] * int(1.45 * SAMPLE_RATE)
        _mix_tone(buf, 0.00, 0.70, 82.41, 110.0, 0.40, "sine", attack_s=0.08)
        _mix_tone(buf, 0.22, 1.10, 220.0, 329.63, 0.28, "sine", attack_s=0.10)
        _mix_tone(buf, 0.35, 0.95, 440.0, 659.25, 0.22, "triangle", attack_s=0.08)
    elif p == "dreamcast":
        buf = [0.0] * int(1.35 * SAMPLE_RATE)
        notes = (523.25, 659.25, 783.99, 1046.5, 1318.5)
        for i, freq in enumerate(notes):
            _mix_tone(buf, 0.04 + i * 0.11, 0.52, freq, freq, 0.28, "sine", attack_s=0.01)
    elif p == "gamecube":
        buf = [0.0] * int(1.25 * SAMPLE_RATE)
        notes = (523.25, 659.25, 783.99, 659.25, 1046.5)
        for i, freq in enumerate(notes):
            _mix_tone(buf, 0.03 + i * 0.12, 0.24 if i < 4 else 0.62, freq, freq, 0.34, "triangle", attack_s=0.004)
    elif p == "n64":
        buf = [0.0] * int(1.10 * SAMPLE_RATE)
        for i, freq in enumerate((261.63, 329.63, 392.0, 523.25)):
            _mix_tone(buf, 0.02 + i * 0.10, 0.55, freq, freq, 0.30, "triangle", attack_s=0.01)
    else:
        # "ps1" default: warm ethereal dual-swell harmonic chord
        buf = [0.0] * int(1.85 * SAMPLE_RATE)
        # First warm swell (Fmaj9)
        for freq, g in ((174.61, 0.30), (261.63, 0.24), (329.63, 0.22), (392.0, 0.18), (523.25, 0.14)):
            _mix_tone(buf, 0.02, 1.05, freq, freq * 1.003, g, "sine", attack_s=0.16)
        # Second bright shimmer resolution (Cmaj9)
        for freq, g in ((261.63, 0.26), (392.0, 0.24), (493.88, 0.20), (587.33, 0.18), (783.99, 0.14)):
            _mix_tone(buf, 0.55, 1.25, freq, freq * 1.002, g, "sine", attack_s=0.18)

    return _write_wav_bytes(buf, volume=max(0.05, min(1.0, volume)))


class SoundEngine:
    """Non-blocking cached WAV player for Native Shell UI SFX & Splash jingles."""

    def __init__(self, cache_dir: Optional[Path] = None) -> None:
        self._lock = threading.Lock()
        self._cfg: Dict[str, Any] = extract_audio_config({})
        self._cache_dir = cache_dir or self._default_cache_dir()
        try:
            self._cache_dir.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass
        self._player = self._detect_player()
        self._last_move_ts = 0.0
        self._cached_files: Dict[str, Path] = {}

    @staticmethod
    def _default_cache_dir() -> Path:
        xdg_rt = os.environ.get("XDG_RUNTIME_DIR", "").strip()
        if xdg_rt:
            return Path(xdg_rt) / "buildslate-native-sfx"
        return Path(tempfile.gettempdir()) / "buildslate-native-sfx"

    @staticmethod
    def _detect_player() -> Optional[str]:
        for cmd in ("pw-play", "paplay", "aplay"):
            found = shutil.which(cmd)
            if found:
                return found
        return None

    def update_config(self, ui_cfg: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        with self._lock:
            self._cfg = extract_audio_config(ui_cfg)
            return dict(self._cfg)

    def get_config(self) -> Dict[str, Any]:
        with self._lock:
            return dict(self._cfg)

    def _ensure_sfx_wav(self, kind: str, preset: str, vol_bucket: int) -> Optional[Path]:
        key = f"sfx-{preset}-{kind}-{vol_bucket}"
        with self._lock:
            existing = self._cached_files.get(key)
            if existing and existing.is_file():
                return existing
        path = self._cache_dir / f"{key}.wav"
        try:
            if not path.is_file():
                data = synthesize_ui_sfx_wav(kind, preset=preset, volume=vol_bucket / 100.0)
                path.write_bytes(data)
            with self._lock:
                self._cached_files[key] = path
            return path
        except OSError:
            return None

    def _ensure_splash_wav(self, preset: str, vol_bucket: int) -> Optional[Path]:
        key = f"splash-{preset}-{vol_bucket}"
        with self._lock:
            existing = self._cached_files.get(key)
            if existing and existing.is_file():
                return existing
        path = self._cache_dir / f"{key}.wav"
        try:
            if not path.is_file():
                data = synthesize_splash_wav(preset=preset, volume=vol_bucket / 100.0)
                path.write_bytes(data)
            with self._lock:
                self._cached_files[key] = path
            return path
        except OSError:
            return None

    def _play_file_async(self, wav_path: Path) -> bool:
        if not self._player or not wav_path.is_file():
            return False
        player_name = Path(self._player).name
        if player_name == "aplay":
            cmd = [self._player, "-q", str(wav_path)]
        else:
            cmd = [self._player, str(wav_path)]

        def _run() -> None:
            try:
                subprocess.Popen(
                    cmd,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
            except OSError:
                pass

        threading.Thread(target=_run, daemon=True, name="native-sfx-play").start()
        return True

    def play_sfx(self, kind: str, force_preset: str = "") -> bool:
        cfg = self.get_config()
        if not cfg.get("enableSfx", True) and not force_preset:
            return False
        vol = float(cfg.get("sfxVolume", 0.55))
        if vol <= 0.01 and not force_preset:
            return False
        k = str(kind or "move").strip().lower()
        if k not in VALID_SFX_KINDS:
            k = "move"
        now = time.monotonic()
        if k == "move" and not force_preset and (now - self._last_move_ts) < 0.045:
            return False
        if k == "move":
            self._last_move_ts = now

        preset = normalize_sfx_preset(force_preset or cfg.get("sfxPreset"))
        vol_bucket = max(10, min(100, int(round(max(vol, 0.35 if force_preset else vol) * 20)) * 5))
        wav_path = self._ensure_sfx_wav(k, preset, vol_bucket)
        if not wav_path:
            return False
        return self._play_file_async(wav_path)

    def play_splash(self, force_preset: str = "") -> bool:
        cfg = self.get_config()
        if not cfg.get("splashSoundEnabled", True) and not force_preset:
            return False
        preset = normalize_splash_preset(force_preset or cfg.get("splashSoundPreset"))
        vol = max(0.35, float(cfg.get("sfxVolume", 0.65)))
        vol_bucket = max(15, min(100, int(round(vol * 20)) * 5))
        wav_path = self._ensure_splash_wav(preset, vol_bucket)
        if not wav_path:
            return False
        return self._play_file_async(wav_path)
