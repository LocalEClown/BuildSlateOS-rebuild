/* Audio engine: game background music fade + multiple selectable SFX presets + custom audio import */
(function () {
  const SFX_PRESETS = [
    { id: "glass", label: "Soft Glass" },
    { id: "crisp", label: "Crisp Console" },
    { id: "wood", label: "Soft Wood" },
    { id: "minimal", label: "Subtle Tick" },
    { id: "custom", label: "Custom Imported" },
  ];

  const musicAudio = new Audio();
  musicAudio.loop = false;
  musicAudio.volume = 0;

  let musicTrack = null;
  let activeTrimStartSec = 0;
  const detectedSilenceCache = new Map();
  let musicTimer = null;
  let autoThemeTimer = null;
  let activeDwellId = null;
  let fadeTimer = null;
  let musicBlocked = false;
  let musicWarned = false;
  let audioCtx = null;

  // Custom loop handler so looping jumps cleanly back to activeTrimStartSec instead of replaying dead air
  musicAudio.addEventListener("ended", () => {
    if (!musicTrack || launcherSuspended) return;
    try {
      const target = activeTrimStartSec > 0 && (!Number.isFinite(musicAudio.duration) || activeTrimStartSec < musicAudio.duration - 1)
        ? activeTrimStartSec
        : 0;
      musicAudio.currentTime = target;
      musicAudio.play().catch(() => {});
    } catch (e) {}
  });
  const THEME_CACHE_KEY = "buildslate-de-theme-cache-v1";
  const sessionThemeCache = new Map();
  try {
    const savedThemes = JSON.parse(localStorage.getItem(THEME_CACHE_KEY) || "{}");
    if (savedThemes && typeof savedThemes === "object") {
      Object.entries(savedThemes).forEach(([id, entry]) => {
        if (entry && typeof entry === "object") {
          const u = String(entry.url || "").toLowerCase();
          if (u.includes("itunes.apple.com") || u.includes("deezer.com") || u.includes("cdns-preview")) return;
          sessionThemeCache.set(id, entry);
        }
      });
    }
  } catch (e) {}

  function persistThemeCache() {
    try {
      const obj = {};
      sessionThemeCache.forEach((v, k) => { obj[k] = v; });
      localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(obj));
    } catch (e) {}
  }

  function safeTrackSrc(url) {
    if (!url) return "";
    if (/^\/api\//i.test(url) || /%[0-9A-Fa-f]{2}/.test(url)) return url;
    return encodeURI(url);
  }

  function getCtx() {
    if (launcherSuspended) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function fadeAudio(target, cb, fadeOut = false, durationMs = null) {
    clearInterval(fadeTimer);
    const dur = durationMs || (fadeOut ? 170 : 500); // 0.5s smooth fade-in
    const startVol = musicAudio.volume;
    const diff = target - startVol;
    if (Math.abs(diff) < 0.005 || dur <= 0) {
      musicAudio.volume = target;
      if (cb) cb();
      return;
    }
    const startTime = performance.now();
    const intervalMs = 16;
    fadeTimer = setInterval(() => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1, elapsed / dur);
      musicAudio.volume = Math.max(0, Math.min(1, startVol + diff * progress));
      if (progress >= 1) {
        clearInterval(fadeTimer);
        musicAudio.volume = target;
        if (cb) cb();
      }
    }, intervalMs);
  }

  let splashScreenActive = true;
  let splashFinishedAt = 0;
  let musicAllowedAt = Infinity;
  let launcherSuspended = false;
  let pendingMusicItem = null;
  let pendingAudioCfg = null;
  let pendingOnBlocked = null;

  function isMusicAllowed() {
    return !launcherSuspended && !splashScreenActive && Date.now() >= musicAllowedAt;
  }

  function isSuspended() {
    return launcherSuspended;
  }

  function setSuspended(paused) {
    const next = Boolean(paused);
    if (launcherSuspended === next) return;
    launcherSuspended = next;
    if (next) {
      clearTimeout(musicTimer);
      clearTimeout(autoThemeTimer);
      clearInterval(fadeTimer);
      musicTrack = null;
      try {
        if (!musicAudio.paused) musicAudio.pause();
        musicAudio.volume = 0;
      } catch (e) {}
      stopActiveSplashAudio();
      try {
        if (audioCtx && audioCtx.state === "running") {
          audioCtx.suspend().catch(() => {});
        }
      } catch (e) {}
    } else {
      musicTrack = null;
      try { musicAudio.volume = 0; } catch (e) {}
      try {
        if (audioCtx && audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {});
        }
      } catch (e) {}
      if (pendingMusicItem && isMusicAllowed()) {
        clearTimeout(musicTimer);
        musicTimer = setTimeout(() => {
          if (!launcherSuspended && isMusicAllowed() && pendingMusicItem) {
            playMusicFor(pendingMusicItem, pendingAudioCfg, pendingOnBlocked);
          }
        }, 240);
      }
    }
  }

  function notifySplashStarted() {
    splashScreenActive = true;
    splashSoundPlayed = false;
    musicAllowedAt = Infinity;
    clearTimeout(musicTimer);
    clearTimeout(autoThemeTimer);
    try {
      if (!musicAudio.paused) {
        musicAudio.pause();
      }
      musicAudio.volume = 0;
    } catch (e) {}
  }

  function notifySplashFinished() {
    splashScreenActive = false;
    splashFinishedAt = Date.now();
    musicAllowedAt = splashFinishedAt + 3000;
    clearTimeout(musicTimer);
    musicTimer = setTimeout(() => {
      if (isMusicAllowed() && pendingMusicItem) {
        playMusicFor(pendingMusicItem, pendingAudioCfg, pendingOnBlocked);
      }
    }, 3000);
  }

  function setMusicVolume(vol) {
    const clean = Math.max(0, Math.min(1, Number(vol) || 0));
    if (pendingAudioCfg && typeof pendingAudioCfg === "object") {
      pendingAudioCfg.musicVolume = clean;
    }
    try {
      clearInterval(fadeTimer);
      if (!musicAudio.paused && isMusicAllowed()) {
        musicAudio.volume = clean;
      }
    } catch (e) {}
  }

  function blockMusicUntil(timestamp) {
    musicAllowedAt = Math.max(musicAllowedAt, timestamp);
    if (!isMusicAllowed()) {
      clearTimeout(musicTimer);
      try {
        if (!musicAudio.paused) {
          musicAudio.pause();
        }
        musicAudio.volume = 0;
      } catch (e) {}
    }
  }

  async function detectLeadingSilenceSecondsForUrl(url, itemId = "") {
    if (!url) return 0;
    const key = String(url);
    if (detectedSilenceCache.has(key)) return detectedSilenceCache.get(key);
    let detected = 0;
    if (itemId && window.LIBRARY && window.LIBRARY.live) {
      try {
        const r = await fetch("/api/theme/detect-silence?id=" + encodeURIComponent(itemId));
        if (r.ok) {
          const d = await r.json();
          if (d && d.detected && Number.isFinite(Number(d.trimStartSec))) {
            detected = Math.max(0, Math.min(20, Number(d.trimStartSec)));
            detectedSilenceCache.set(key, detected);
            return detected;
          }
        }
      } catch (e) {}
    }
    try {
      const ctx = getCtx();
      if (ctx) {
        const resp = await fetch(safeTrackSrc(url));
        if (resp.ok) {
          const buf = await resp.arrayBuffer();
          if (buf.byteLength > 0 && buf.byteLength <= 18 * 1024 * 1024) {
            const decoded = await ctx.decodeAudioData(buf.slice(0));
            const ch = decoded.getChannelData(0);
            const sr = decoded.sampleRate || 44100;
            const winSize = Math.max(256, Math.floor(sr * 0.05));
            const maxSamples = Math.min(ch.length, Math.floor(sr * 20));
            const threshold = 0.008;
            let firstSoundSec = 0;
            for (let i = 0; i + winSize <= maxSamples; i += winSize) {
              let sumSq = 0;
              for (let j = i; j < i + winSize; j++) {
                const v = ch[j];
                sumSq += v * v;
              }
              const rms = Math.sqrt(sumSq / winSize);
              if (rms >= threshold) {
                firstSoundSec = Math.max(0, (i / sr) - 0.04);
                break;
              }
            }
            detected = Math.round(Math.max(0, Math.min(20, firstSoundSec)) * 100) / 100;
          }
        }
      }
    } catch (e) {}
    detectedSilenceCache.set(key, detected);
    return detected;
  }

  function applyTrimSeek(offsetSec) {
    const clean = Math.max(0, Math.min(25, Number(offsetSec) || 0));
    activeTrimStartSec = clean;
    if (clean <= 0) return;
    const seekNow = () => {
      try {
        if (!Number.isFinite(musicAudio.duration) || clean < musicAudio.duration - 0.5) {
          if (Math.abs((musicAudio.currentTime || 0) - clean) > 0.15 && (musicAudio.currentTime || 0) < clean) {
            musicAudio.currentTime = clean;
          }
        }
      } catch (e) {}
    };
    if (musicAudio.readyState >= 1) seekNow();
    else musicAudio.addEventListener("loadedmetadata", seekNow, { once: true });
  }

  function setTrimOffset(sec) {
    const clean = Math.max(0, Math.min(25, Number(sec) || 0));
    activeTrimStartSec = clean;
    try {
      if (musicTrack && !musicAudio.paused && musicAudio.readyState >= 1) {
        if (!Number.isFinite(musicAudio.duration) || clean < musicAudio.duration - 0.5) {
          musicAudio.currentTime = clean;
        }
      }
    } catch (e) {}
  }

  function tryPlay(vol, onBlocked, fadeInSeconds = 0.5, forcePreview = false, trimStartSec = 0) {
    if (!forcePreview && !isMusicAllowed()) {
      return Promise.resolve();
    }
    if (launcherSuspended) {
      return Promise.resolve();
    }
    musicAudio.loop = false;
    musicAudio.volume = 0; // clean fade-in from 0
    applyTrimSeek(trimStartSec);
    return musicAudio.play()
      .then(() => {
        musicBlocked = false;
        if (trimStartSec > 0) applyTrimSeek(trimStartSec);
        fadeAudio(vol, null, false, Math.round((fadeInSeconds || 0.5) * 1000));
      })
      .catch((err) => {
        if (err && err.name === "AbortError") return;
        musicBlocked = true;
        if (forcePreview && typeof onBlocked === "function") {
          onBlocked();
          return;
        }
        if (!musicWarned) {
          musicWarned = true;
          setTimeout(() => {
            if (musicBlocked && typeof onBlocked === "function") onBlocked();
          }, 3000);
        }
      });
  }

  function playMusicFor(item, audioCfg, onBlocked) {
    pendingMusicItem = item;
    pendingAudioCfg = audioCfg;
    pendingOnBlocked = onBlocked;

    clearTimeout(musicTimer);

    if (!isMusicAllowed()) {
      try {
        if (!musicAudio.paused) {
          musicAudio.pause();
        }
        musicAudio.volume = 0;
      } catch (e) {}

      if (!splashScreenActive && Number.isFinite(musicAllowedAt)) {
        const remaining = Math.max(50, musicAllowedAt - Date.now());
        musicTimer = setTimeout(() => {
          if (isMusicAllowed() && pendingMusicItem) {
            playMusicFor(pendingMusicItem, pendingAudioCfg, pendingOnBlocked);
          }
        }, remaining);
      }
      return;
    }

    const enabled = audioCfg ? (audioCfg.enableMusic !== false && !audioCfg._itemMuted) : true;
    const vol = audioCfg && typeof audioCfg.musicVolume === "number" ? audioCfg.musicVolume : 0.35;
    const disabledByItem = item && item.themeMeta && item.themeMeta.status === "disabled";
    const cachedOk = item && !item.music && sessionThemeCache.get(item.id);
    const rawTrack = (item && !disabledByItem && enabled)
      ? (item.music || (cachedOk && cachedOk.status === "ok" ? cachedOk.url : null))
      : null;
    const meta = (item && item.themeMeta) || cachedOk || {};
    const manualTrim = Number(meta.trimStartSec) > 0 ? Number(meta.trimStartSec) : 0;
    const autoTrim = meta.autoTrim !== false;
    const cachedDet = rawTrack && detectedSilenceCache.has(rawTrack) ? detectedSilenceCache.get(rawTrack) : 0;
    const initialTrim = manualTrim > 0 ? manualTrim : (autoTrim ? cachedDet : 0);

    if (rawTrack === musicTrack) {
      activeTrimStartSec = initialTrim;
      if (rawTrack && !musicAudio.paused) fadeAudio(vol, null, false);
      return;
    }
    const fadeInSec = (audioCfg && typeof audioCfg.musicFadeInSeconds === "number") ? audioCfg.musicFadeInSeconds : 0.5;
    const stopDelayMs = rawTrack ? 180 : 60;
    musicTimer = setTimeout(() => {
      if (!isMusicAllowed()) return;
      fadeAudio(0, () => {
        if (!isMusicAllowed()) {
          musicAudio.pause();
          return;
        }
        musicTrack = rawTrack;
        if (!rawTrack) {
          activeTrimStartSec = 0;
          musicAudio.pause();
          return;
        }
        musicAudio.src = safeTrackSrc(rawTrack);
        tryPlay(vol, onBlocked, fadeInSec, false, initialTrim);
        if (autoTrim && manualTrim <= 0 && !detectedSilenceCache.has(rawTrack)) {
          const trackSnap = rawTrack;
          detectLeadingSilenceSecondsForUrl(rawTrack, item ? item.id : "").then((sec) => {
            if (sec > 0.15 && musicTrack === trackSnap) {
              activeTrimStartSec = sec;
              if ((musicAudio.currentTime || 0) < sec) {
                try { musicAudio.currentTime = sec; } catch (e) {}
              }
            }
          }).catch(() => {});
        }
      }, true);
    }, stopDelayMs);
  }

  function scheduleAutoTheme(item, audioCfg, onResolved, onBlocked) {
    clearTimeout(autoThemeTimer);
    if (launcherSuspended) return;
    activeDwellId = item ? item.id : null;
    if (!item || item.type !== "game" || item.id === "__add" || item.id === "empty") return;
    if (!audioCfg || audioCfg.enableMusic === false || audioCfg.autoThemeMusic === false || audioCfg._itemMuted) return;
    if (item.music) return;
    if (item.themeMeta && (item.themeMeta.status === "disabled" || item.themeMeta.status === "none")) return;
    const prev = sessionThemeCache.get(item.id);
    if (prev) {
      if (prev.status === "ok" && prev.url) {
        item.themeMeta = prev;
        item.music = prev.url;
        if (isMusicAllowed()) {
          playMusicFor(item, audioCfg, onBlocked);
        }
      }
      return;
    }
    if (!(window.LIBRARY && window.LIBRARY.live)) return;

    const targetId = item.id;
    autoThemeTimer = setTimeout(async () => {
      if (activeDwellId !== targetId) return;
      try {
        const res = await fetch("/api/theme/auto?id=" + encodeURIComponent(targetId));
        if (!res.ok) return;
        const data = await res.json();
        const theme = data && data.theme;
        if (!theme) return;
        sessionThemeCache.set(targetId, theme);
        persistThemeCache();
        item.themeMeta = theme;
        if (theme.status === "ok" && theme.url) {
          item.music = theme.url;
          if (activeDwellId === targetId && isMusicAllowed()) {
            playMusicFor(item, audioCfg, onBlocked);
          }
          if (typeof onResolved === "function") onResolved(item, theme);
        }
      } catch (e) {}
    }, 1500);
  }

  function previewTrack(url, audioCfg, onBlocked, trimStartSec = 0) {
    clearTimeout(musicTimer);
    clearInterval(fadeTimer);
    const vol = Math.max(0.05, audioCfg && typeof audioCfg.musicVolume === "number" ? audioCfg.musicVolume : 0.35);
    if (!url) {
      stopMusic();
      return;
    }
    musicTrack = url;
    musicAudio.loop = false;
    musicAudio.src = safeTrackSrc(url);
    try { musicAudio.load(); } catch (e) {}
    tryPlay(vol, onBlocked, 0.25, true, Number(trimStartSec) || 0);
  }

  function stopMusic() {
    clearTimeout(musicTimer);
    clearTimeout(autoThemeTimer);
    musicTrack = null;
    fadeAudio(0, () => {
      musicAudio.pause();
    }, true);
  }

  function clearSessionTheme(itemId) {
    if (itemId) sessionThemeCache.delete(itemId);
    else sessionThemeCache.clear();
    persistThemeCache();
  }

  function unlock(audioCfg) {
    getCtx();
    if (!isMusicAllowed()) return;
    if (musicBlocked && musicTrack) {
      const vol = audioCfg && typeof audioCfg.musicVolume === "number" ? audioCfg.musicVolume : 0.35;
      tryPlay(vol);
    }
  }

  function tone(ctx, now, type, f0, f1, dur, amp, delay) {
    const start = now + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    if (f1 && f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(amp, start + Math.min(0.004, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  function noiseClick(ctx, now, freq, dur, amp) {
    const len = Math.max(64, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(2.4, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(amp, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  function synthSfx(kind, volume, preset) {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = Math.max(0.02, Math.min(0.45, (volume || 0.55) * 0.22));
    const mode = preset && preset !== "custom" ? preset : "glass";

    if (mode === "crisp") {
      if (kind === "move") {
        noiseClick(ctx, now, 1800, 0.022, v * 0.7);
        tone(ctx, now, "sine", 190, 95, 0.025, v * 0.45);
      } else if (kind === "confirm") {
        noiseClick(ctx, now, 2200, 0.02, v * 0.5);
        tone(ctx, now, "sine", 587, 587, 0.06, v * 0.6);
        tone(ctx, now, "sine", 880, 880, 0.09, v * 0.55, 0.035);
      } else {
        tone(ctx, now, "sine", 240, 130, 0.055, v * 0.6);
      }
      return;
    }

    if (mode === "wood") {
      if (kind === "move") {
        tone(ctx, now, "sine", 320, 250, 0.036, v * 0.65);
      } else if (kind === "confirm") {
        tone(ctx, now, "sine", 392, 392, 0.055, v * 0.7);
        tone(ctx, now, "sine", 587, 587, 0.085, v * 0.65, 0.04);
      } else {
        tone(ctx, now, "sine", 270, 175, 0.065, v * 0.65);
      }
      return;
    }

    if (mode === "minimal") {
      if (kind === "move") {
        tone(ctx, now, "sine", 260, 220, 0.018, v * 0.4);
      } else if (kind === "confirm") {
        tone(ctx, now, "sine", 480, 520, 0.045, v * 0.5);
      } else {
        tone(ctx, now, "sine", 240, 180, 0.04, v * 0.45);
      }
      return;
    }

    // Default: "glass" — soft rounded water/glass drop
    if (kind === "move") {
      tone(ctx, now, "sine", 520, 440, 0.032, v * 0.48);
    } else if (kind === "confirm") {
      tone(ctx, now, "sine", 523.25, 523.25, 0.06, v * 0.55);
      tone(ctx, now, "sine", 783.99, 783.99, 0.095, v * 0.5, 0.032);
    } else {
      tone(ctx, now, "sine", 392, 277, 0.07, v * 0.5);
    }
  }

  function playSfx(kind, audioCfg) {
    if (launcherSuspended) return;
    if (!audioCfg || !audioCfg.enableSfx) return;
    const vol = typeof audioCfg.sfxVolume === "number" ? audioCfg.sfxVolume : 0.55;
    const preset = audioCfg.sfxPreset || "glass";

    let customData = "";
    let customPath = "";
    if (kind === "move") {
      customData = audioCfg.sfxMoveData || "";
      customPath = audioCfg.sfxMovePath || "";
    } else if (kind === "confirm") {
      customData = audioCfg.sfxConfirmData || "";
      customPath = audioCfg.sfxConfirmPath || "";
    } else if (kind === "back") {
      customData = audioCfg.sfxBackData || "";
      customPath = audioCfg.sfxBackPath || "";
    }

    const useCustom = preset === "custom" || Boolean(customData || customPath);
    if (useCustom && (customData || customPath)) {
      try {
        const src = customData || ("/api/local-file?path=" + encodeURIComponent(customPath));
        const sfx = new Audio(src);
        sfx.volume = Math.max(0, Math.min(1, vol));
        sfx.play().catch(() => synthSfx(kind, vol, preset));
        return;
      } catch (e) {}
    }
    synthSfx(kind, vol, preset);
  }

  const CONSOLE_JINGLE_IDS = [
    "ps1", "ps2", "ps3", "ps4", "ps5", "psp", "gba", "gamecube", "dreamcast",
    "xbox", "xbox360", "xboxseries", "saturn", "switch", "wii", "wiiu",
    "n64", "nds", "3ds", "genesis", "snes", "gameboy", "neogeo", "arcade",
    "cyberpunk", "dreamscape", "crystal", "sunrise", "starlight", "lofi", "retro80s", "zen",
  ];
  const SPLASH_SOUND_PRESETS = [
    { id: "ps1", label: "PS1 Dream (Fifth Swell)", desc: "Warm detuned ambient fifth swell into crystalline shimmer resolve" },
    { id: "ps2", label: "PS2 Cosmos (Tower Chime)", desc: "Deep oceanic rumble resonance into soaring celestial chord" },
    { id: "ps3", label: "PS3 Orchestra (String Fifth)", desc: "Lush orchestral detuned strings into harmonic concert chime" },
    { id: "ps4", label: "PS4 Flow (Oceanic Horizon)", desc: "Deep warm stereo sub swell with crystalline shimmering ambient tail" },
    { id: "ps5", label: "PS5 Astral (Prism Bloom)", desc: "Airy resonant fifth swell cascading through shimmering glass harp harmonics" },
    { id: "psp", label: "PSP Harmony (Airy Ping)", desc: "Crisp handheld acoustic ping resolving to pristine bell" },
    { id: "gba", label: "Game Boy Advance (Ping!)", desc: "Bright handheld C5–G5–C6 cascade with crisp classic ding" },
    { id: "gamecube", label: "GameCube (Marimba Roll)", desc: "Bouncy percussive marimba sequence ending in punchy accent hit" },
    { id: "dreamcast", label: "Dreamcast (Swirl Triad)", desc: "Dreamy shimmering waterbell chord sweeping into radiant resolve" },
    { id: "xbox", label: "Original Xbox (Synth Surge)", desc: "Futuristic filtered sci-fi turbine surge with digital resolve" },
    { id: "xbox360", label: "Xbox 360 (Blade Whoosh)", desc: "Crisp harmonic whoosh building into warm stereo brass & glass triad" },
    { id: "xboxseries", label: "Series Velvet (Choral Drone)", desc: "Sub-harmonic velvet drone blooming into a slow luminous major 9th chord" },
    { id: "saturn", label: "SEGA Saturn (FM Crystal)", desc: "Rich 90s FM electric-piano cascade with glittering bell tail" },
    { id: "switch", label: "Switch Click (Snap Triad)", desc: "Crisp dual-snap percussion followed by warm studio chime" },
    { id: "wii", label: "Wii Horizon (Airy Studio Ping)", desc: "Light, breezy, cheerful acoustic ping with sparkling marimba tail" },
    { id: "wiiu", label: "Wii U Panorama (Marimba Arpeggio)", desc: "Layered warm marimba arpeggio soaring into bright studio resolve" },
    { id: "n64", label: "Nintendo 64 (3D Crystal Chime)", desc: "Bright 3D crystal octave harp arpeggio into warm wooden resonance" },
    { id: "nds", label: "Nintendo DS (Dual Bell)", desc: "Signature bright dual-tone bell flourish with harmonic sparkle" },
    { id: "3ds", label: "Nintendo 3DS (Prism Chime)", desc: "Floating glassy pentatonic cascade with airy stereo tail" },
    { id: "genesis", label: "SEGA Genesis (FM Brass Punch)", desc: "Punchy 16-bit FM brass chord hit into warm bass groove" },
    { id: "snes", label: "Super Nintendo (Gaussian Pad)", desc: "Lush 16-bit Gaussian-interpolated synth bell swell into serene octave ring" },
    { id: "gameboy", label: "Classic Game Boy (Monochrome Ding)", desc: "Nostalgic dual square-wave 8-bit rising two-tone chime" },
    { id: "neogeo", label: "Neo Geo Arcade (SNK Fanfare)", desc: "Punchy FM brass rhythm stab resolving into heroic arcade triad" },
    { id: "arcade", label: "90s Arcade (Power Fanfare)", desc: "Bold brassy synth fanfare chord burst with punchy metallic strike" },
    { id: "cyberpunk", label: "Neon Pulse (Analog Synth)", desc: "Deep warm saw bass swell into luminous neon arpeggio" },
    { id: "dreamscape", label: "Ethereal Glow (Warm Glass Pad)", desc: "Soft, floating ambient chord with slow blooming harmonics" },
    { id: "crystal", label: "Crystal Peak (Ice Bells)", desc: "High sparkling pentatonic crystal bell cascade with long reverb" },
    { id: "sunrise", label: "Horizon Rise (Major Ninth)", desc: "Uplifting cinematic major ninth chord progression with acoustic warmth" },
    { id: "starlight", label: "Starlight Nova (Cosmic Shimmer)", desc: "Deep sub-bass pulse into high celestial shimmering fifths" },
    { id: "lofi", label: "Warm Vinyl (Chilled Rhodes)", desc: "Nostalgic Rhodes 7th chord with subtle tape warmth and gentle bell accent" },
    { id: "retro80s", label: "Synthwave 84 (Analog Poly-Synth)", desc: "Punchy 80s analog poly-synth chord hit with sweeping low-pass resonance" },
    { id: "zen", label: "Bamboo Garden (Wind Chime & Gong)", desc: "Deep resonant bronze gong tone followed by delicate bamboo water chime" },
    { id: "random", label: "Randomize at Launch", desc: "Picks randomly from your enabled jingles each launch" },
    { id: "custom", label: "Custom Sound File", desc: "User imported startup audio file (.mp3, .wav, .ogg)" },
  ];

  function getSplashPresetLabel(presetId) {
    const found = SPLASH_SOUND_PRESETS.find((p) => p.id === presetId);
    return found ? found.label : "PS1 Dream (Fifth Swell)";
  }

  let splashSoundPlayed = false;
  let activeSplashAudio = null;
  let lastPickedJingle = "";

  function stopActiveSplashAudio() {
    if (activeSplashAudio) {
      try {
        activeSplashAudio.pause();
        activeSplashAudio.currentTime = 0;
      } catch (e) {}
      activeSplashAudio = null;
    }
  }

  function resolveSplashPreset(presetId, cfg) {
    const raw = presetId || (cfg && cfg.splashSoundPreset) || "ps1";
    if (raw === "random") {
      const enabledRaw = cfg && Array.isArray(cfg.splashSoundEnabledJingles)
        ? cfg.splashSoundEnabledJingles.filter((id) => CONSOLE_JINGLE_IDS.includes(id))
        : [];
      const pool = enabledRaw.length ? enabledRaw : CONSOLE_JINGLE_IDS;
      const filtered = pool.length > 1 && lastPickedJingle ? pool.filter((x) => x !== lastPickedJingle) : pool;
      const chosen = filtered[Math.floor(Math.random() * filtered.length)] || pool[0];
      lastPickedJingle = chosen;
      return chosen;
    }
    return raw;
  }

  function spawnRichVoice(ctx, freq, start, dur, peak, opts = {}) {
    try {
      const detunes = opts.detune ? [-opts.detune, opts.detune] : [0];
      const attack = Math.max(0.008, opts.attack || 0.04);
      detunes.forEach((cents) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = opts.type || "sine";
        osc.frequency.setValueAtTime(freq, start);
        if (cents) osc.detune.setValueAtTime(cents, start);
        if (opts.endFreq) osc.frequency.exponentialRampToValueAtTime(opts.endFreq, start + Math.min(dur, opts.freqRampDur || dur * 0.7));

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peak / detunes.length, start + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        if (opts.lpStart) {
          const flt = ctx.createBiquadFilter();
          flt.type = opts.filterType || "lowpass";
          flt.Q.value = opts.q || 1.2;
          flt.frequency.setValueAtTime(opts.lpStart, start);
          if (opts.lpPeak) flt.frequency.exponentialRampToValueAtTime(opts.lpPeak, start + attack + 0.25);
          if (opts.lpEnd) flt.frequency.exponentialRampToValueAtTime(opts.lpEnd, start + dur);
          osc.connect(flt);
          flt.connect(gain);
        } else {
          osc.connect(gain);
        }
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.08);
      });
    } catch (e) {}
  }

  function playTwoNoteSplash(presetId, cfg, isPreview = false) {
    const audioCfg = (cfg && cfg.audio) || cfg || {};
    if (!isPreview && cfg && cfg.splashSoundEnabled === false) return;
    const preset = resolveSplashPreset(presetId, cfg);
    if (preset === "none") return;

    stopActiveSplashAudio();

    const vol = typeof audioCfg?.sfxVolume === "number" ? audioCfg.sfxVolume : 0.55;
    const amp = Math.max(0.04, Math.min(0.7, vol * 0.52));

    // Custom sound file handling
    const customData = (cfg && cfg.splashSoundData) || audioCfg.splashSoundData;
    const customPath = (cfg && cfg.splashSoundPath) || audioCfg.splashSoundPath;
    if (preset === "custom" && (customData || customPath)) {
      try {
        const src = customData || ("/api/local-file?path=" + encodeURIComponent(customPath));
        const sfx = new Audio(src);
        sfx.volume = Math.max(0, Math.min(1, vol));
        activeSplashAudio = sfx;
        sfx.play().catch(() => {});
        return;
      } catch (e) {}
    }

    const ctx = getCtx();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    if (preset === "ps1") {
      // PS1 Dream: Two-Note progression
      // Sub-bass warm drone (55Hz -> 73.4Hz)
      try {
        const subOsc = ctx.createOscillator();
        const subGain = ctx.createGain();
        subOsc.type = "sine";
        subOsc.frequency.setValueAtTime(55, now);
        subOsc.frequency.exponentialRampToValueAtTime(73.42, now + 1.2);
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.linearRampToValueAtTime(amp * 0.38, now + 0.35);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
        subOsc.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 3.4);
      } catch (e) {}

      // Note 1: Warm ambient 5th swell (D3 / A3 at 146.83Hz / 220Hz)
      [146.83, 220.0, 293.66].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const filter = ctx.createBiquadFilter();
          osc.type = i === 0 ? "sawtooth" : "triangle";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(450, now);
          filter.frequency.exponentialRampToValueAtTime(750, now + 0.5);
          filter.frequency.exponentialRampToValueAtTime(280, now + 2.8);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.28, now + 0.35);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 2.8);
        } catch (e) {}
      });

      // Note 2: Crystal resolution chime (F#5 / A5 / D6 at 739.99Hz / 880Hz / 1174.66Hz) starting at t + 0.48s
      const note2Start = now + 0.48;
      [739.99, 880.0, 1174.66, 1479.98].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, note2Start);
          gain.gain.setValueAtTime(0.0001, note2Start);
          gain.gain.linearRampToValueAtTime(amp * (0.35 - i * 0.06), note2Start + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, note2Start + 3.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(note2Start);
          osc.stop(note2Start + 3.4);
        } catch (e) {}
      });
    } else if (preset === "ps2") {
      // PS2 Cosmos: Two-Note oceanic swell & soaring celestial chime
      try {
        const subOsc = ctx.createOscillator();
        const subGain = ctx.createGain();
        subOsc.type = "sine";
        subOsc.frequency.setValueAtTime(38, now);
        subOsc.frequency.exponentialRampToValueAtTime(55, now + 1.4);
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.linearRampToValueAtTime(amp * 0.46, now + 0.45);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);
        subOsc.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 3.8);
      } catch (e) {}

      // Note 1: Ocean resonance fifth (A2 / E3 at 110Hz / 164.81Hz)
      [110.0, 164.81, 220.0].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const filter = ctx.createBiquadFilter();
          osc.type = i === 0 ? "sawtooth" : "sine";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(350, now);
          filter.frequency.exponentialRampToValueAtTime(650, now + 0.6);
          filter.frequency.exponentialRampToValueAtTime(200, now + 3.2);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.26, now + 0.4);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.0);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 3.2);
        } catch (e) {}
      });

      // Note 2: Celestial soaring chime (A4 / C#5 / E5 at 440Hz / 554.37Hz / 659.25Hz) at t + 0.6s
      const note2Start = now + 0.6;
      [440.0, 554.37, 659.25, 880.0].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i % 2 === 0 ? "triangle" : "sine";
          osc.frequency.setValueAtTime(f, note2Start);
          gain.gain.setValueAtTime(0.0001, note2Start);
          gain.gain.linearRampToValueAtTime(amp * (0.32 - i * 0.05), note2Start + 0.06);
          gain.gain.exponentialRampToValueAtTime(0.0001, note2Start + 3.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(note2Start);
          osc.stop(note2Start + 3.6);
        } catch (e) {}
      });
    } else if (preset === "ps3") {
      // PS3 Orchestra: Two-Note orchestral swell into harmonic chime
      [130.81, 196.0, 261.63].forEach((f) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const filter = ctx.createBiquadFilter();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(320, now);
          filter.frequency.linearRampToValueAtTime(620, now + 0.5);
          filter.frequency.exponentialRampToValueAtTime(240, now + 2.8);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.22, now + 0.35);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 3.0);
        } catch (e) {}
      });

      // Note 2: Harmonic concert chime (C5 / E5 / G5 at 523.25Hz / 659.25Hz / 783.99Hz) at t + 0.52s
      const note2Start = now + 0.52;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, note2Start);
          gain.gain.setValueAtTime(0.0001, note2Start);
          gain.gain.linearRampToValueAtTime(amp * (0.34 - i * 0.05), note2Start + 0.05);
          gain.gain.exponentialRampToValueAtTime(0.0001, note2Start + 3.4);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(note2Start);
          osc.stop(note2Start + 3.6);
        } catch (e) {}
      });
    } else if (preset === "psp") {
      // PSP Harmony: Handheld airy ping & pristine resolution chime
      [329.63, 493.88].forEach((f) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.28, now + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 1.3);
        } catch (e) {}
      });

      // Note 2: Pristine octave bell (E5 / G#5 / B5 / E6) at t + 0.38s
      const note2Start = now + 0.38;
      [659.25, 830.61, 987.77, 1318.51].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, note2Start);
          gain.gain.setValueAtTime(0.0001, note2Start);
          gain.gain.linearRampToValueAtTime(amp * (0.36 - i * 0.06), note2Start + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, note2Start + 2.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(note2Start);
          osc.stop(note2Start + 2.7);
        } catch (e) {}
      });
    } else if (preset === "gba") {
      // Game Boy Advance: Crisp bright cascade + unmistakable ping!
      [[0.0, 523.25, 0.25], [0.11, 659.25, 0.25], [0.22, 783.99, 0.3], [0.36, 1046.5, 1.3]].forEach(([off, f, dur]) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = off >= 0.36 ? "sine" : "triangle";
          osc.frequency.setValueAtTime(f, now + off);
          gain.gain.setValueAtTime(0.0001, now + off);
          gain.gain.linearRampToValueAtTime(amp * (off >= 0.36 ? 0.55 : 0.32), now + off + 0.014);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + off + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + off);
          osc.stop(now + off + dur + 0.06);
        } catch (e) {}
      });
    } else if (preset === "gamecube") {
      // GameCube: Bouncy marimba sequence resolving into punchy major hit
      const seq = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 587.33, 523.25, 440.0, 392.0];
      seq.forEach((f, i) => {
        const t = now + i * 0.085;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.38, t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.16);
        } catch (e) {}
      });
      const hitT = now + seq.length * 0.085 + 0.04;
      [130.81, 261.63, 392.0, 523.25].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i === 0 ? "sine" : "triangle";
          osc.frequency.setValueAtTime(f, hitT);
          gain.gain.setValueAtTime(0.0001, hitT);
          gain.gain.linearRampToValueAtTime(amp * 0.36, hitT + 0.018);
          gain.gain.exponentialRampToValueAtTime(0.0001, hitT + 1.1);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(hitT);
          osc.stop(hitT + 1.2);
        } catch (e) {}
      });
    } else if (preset === "dreamcast") {
      // Dreamcast: Shimmering waterbell sweep into dreamy Dmaj7 resolve
      [293.66, 369.99, 440.0, 554.37, 587.33, 739.99].forEach((f, i) => {
        const t = now + i * 0.095;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.34, t + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.9);
        } catch (e) {}
      });
    } else if (preset === "xbox") {
      // Original Xbox: Filtered sci-fi turbine surge + digital resolve chime
      try {
        const osc = ctx.createOscillator();
        const flt = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(65, now);
        osc.frequency.exponentialRampToValueAtTime(146.83, now + 0.85);
        flt.type = "bandpass";
        flt.Q.value = 3.2;
        flt.frequency.setValueAtTime(180, now);
        flt.frequency.exponentialRampToValueAtTime(1600, now + 0.85);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(amp * 0.38, now + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
        osc.connect(flt);
        flt.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.7);
      } catch (e) {}
      [293.66, 440.0, 587.33].forEach((f, i) => {
        const t = now + 0.55 + i * 0.04;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.28, t + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 2.0);
        } catch (e) {}
      });
    } else if (preset === "saturn") {
      // SEGA Saturn: FM crystal bell cascade (B3 -> F#4 -> A#4 -> C#5 -> F#5)
      [246.94, 369.99, 466.16, 554.37, 739.99, 987.77].forEach((f, i) => {
        const t = now + i * 0.11;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i < 2 ? "triangle" : "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * (0.32 - i * 0.03), t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.1);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 2.2);
        } catch (e) {}
      });
    } else if (preset === "switch") {
      // Switch Click: Crisp tactile snap + studio fifth triad
      [[0.0, 920, 420, 0.06], [0.16, 1320, 660, 0.07]].forEach(([off, f0, f1, dur]) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f0, now + off);
          osc.frequency.exponentialRampToValueAtTime(f1, now + off + dur);
          gain.gain.setValueAtTime(0.0001, now + off);
          gain.gain.linearRampToValueAtTime(amp * 0.52, now + off + 0.006);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + off + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + off);
          osc.stop(now + off + dur + 0.02);
        } catch (e) {}
      });
      [440.0, 659.25, 880.0].forEach((f) => {
        const t = now + 0.28;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.24, t + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.3);
        } catch (e) {}
      });
    } else if (preset === "n64") {
      // Nintendo 64: 3D Crystal Chime (Rapid Harp Cascade into warm resonance)
      [261.63, 329.63, 392.0, 523.25, 659.25, 783.99].forEach((f, i) => {
        const t = now + i * 0.045;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i < 3 ? "triangle" : "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * (0.32 - i * 0.03), t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.9);
        } catch (e) {}
      });
    } else if (preset === "genesis") {
      // SEGA Genesis: 16-Bit FM Slap Brass
      [185.0, 277.18, 369.99, 466.16].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(1600, now);
          filter.frequency.exponentialRampToValueAtTime(450, now + 0.45);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.32, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 1.5);
        } catch (e) {}
      });
    } else if (preset === "snes") {
      // Super Nintendo: Gaussian Interpolated Synth Pad & Bell
      [138.59, 207.65, 277.18, 415.3, 659.25].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.28, now + 0.25);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 2.3);
        } catch (e) {}
      });
      [830.61, 1318.51].forEach((f) => {
        const t = now + 0.32;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.22, t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.5);
        } catch (e) {}
      });
    } else if (preset === "ps4") {
      // PS4 Flow: Modern Oceanic Horizon Sub Swell
      try {
        const subOsc = ctx.createOscillator();
        const subGain = ctx.createGain();
        subOsc.type = "sine";
        subOsc.frequency.setValueAtTime(42, now);
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.linearRampToValueAtTime(amp * 0.44, now + 0.35);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
        subOsc.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 3.0);
      } catch (e) {}
      [146.83, 220.0, 369.99, 440.0, 659.25].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, now + 0.15);
          gain.gain.setValueAtTime(0.0001, now + 0.15);
          gain.gain.linearRampToValueAtTime(amp * 0.24, now + 0.45);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + 0.15);
          osc.stop(now + 3.4);
        } catch (e) {}
      });
    } else if (preset === "wii") {
      // Wii Horizon: Light Breezy Ping & Marimba Glissando
      [440.0, 554.37, 659.25, 880.0].forEach((f, i) => {
        const t = now + i * 0.06;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.32, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.3);
        } catch (e) {}
      });
    } else if (preset === "gameboy") {
      // Classic Game Boy: 8-Bit Two-Tone Ba-Ding
      [783.99, 1046.5].forEach((f, i) => {
        const t = now + i * 0.08;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "square";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.28, t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === 1 ? 1.4 : 0.09));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + (i === 1 ? 1.5 : 0.1));
        } catch (e) {}
      });
    } else if (preset === "arcade") {
      // 90s Arcade: Bold Power Fanfare Burst
      [146.83, 220.0, 293.66, 369.99, 587.33].forEach((f) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.35, now + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 1.7);
        } catch (e) {}
      });
    } else if (preset === "cyberpunk") {
      // Neon Pulse: Analog Moog Saw Bass & Neon Arpeggio
      try {
        const subOsc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const subGain = ctx.createGain();
        subOsc.type = "sawtooth";
        subOsc.frequency.setValueAtTime(55, now);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1400, now);
        filter.frequency.exponentialRampToValueAtTime(220, now + 1.2);
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.linearRampToValueAtTime(amp * 0.42, now + 0.08);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);
        subOsc.connect(filter);
        filter.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 2.1);
      } catch (e) {}
      [349.23, 523.25, 698.46, 830.61].forEach((f, i) => {
        const t = now + 0.14 + i * 0.05;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.25, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 1.4);
        } catch (e) {}
      });
    } else if (preset === "dreamscape") {
      // Ethereal Glow: Warm Glass Ambient Pad
      [116.54, 174.61, 293.66, 349.23, 523.25].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * (0.3 - i * 0.03), now + 0.4);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.0);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 3.2);
        } catch (e) {}
      });
    } else if (preset === "crystal") {
      // Crystal Peak: Ice Bells Cascade
      [587.33, 659.25, 783.99, 880.0, 1174.66, 1318.51].forEach((f, i) => {
        const t = now + i * 0.04;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.28, t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 2.0);
        } catch (e) {}
      });
    } else if (preset === "sunrise") {
      // Horizon Rise: Major Ninth Acoustic Swell
      [130.81, 196.0, 293.66, 329.63, 493.88, 587.33].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i < 2 ? "triangle" : "sine";
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.28, now + 0.3);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 2.8);
        } catch (e) {}
      });
    } else if (preset === "starlight") {
      // Starlight Nova: Cosmic Shimmer
      [164.81, 246.94, 369.99, 493.88, 739.99, 987.77].forEach((f, i) => {
        const t = now + i * 0.035;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(amp * 0.26, t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 2.4);
        } catch (e) {}
      });
    } else if (preset === "lofi") {
      // Warm Vinyl: Chilled Rhodes 7th Chord
      [146.83, 220.0, 277.18, 369.99, 440.0].forEach((f, i) => {
        try {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(1100, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.32, now + 0.06);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 2.1);
        } catch (e) {}
      });
    } else if (preset === "retro80s") {
      // Synthwave 84: Analog Poly-Synth Burst
      [155.56, 233.08, 311.13, 392.0, 466.16, 622.25].forEach((f) => {
        try {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(f, now);
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(2400, now);
          filter.frequency.exponentialRampToValueAtTime(650, now + 0.6);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(amp * 0.35, now + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 1.9);
        } catch (e) {}
      });
    } else if (preset === "zen") {
      // Bamboo Garden: Bronze Gong Tone & Water Chime
      spawnRichVoice(ctx, 110, now, 2.5, amp * 0.42, { type: "sine", attack: 0.03, endFreq: 108, detune: 3 });
      [739.99, 987.77, 1108.73, 1479.98].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + 0.22 + i * 0.085, 1.9, amp * 0.22, { type: "sine", attack: 0.015, detune: 4 });
      });
    } else if (preset === "ps5") {
      // PS5 Astral: Warm choral fifth swell into shimmering prism bell bloom
      spawnRichVoice(ctx, 73.42, now, 3.0, amp * 0.36, { type: "sine", attack: 0.32 });
      [146.83, 220.0, 293.66].forEach((f) => {
        spawnRichVoice(ctx, f, now + 0.05, 2.9, amp * 0.22, { type: "sawtooth", detune: 8, attack: 0.35, lpStart: 280, lpPeak: 950, lpEnd: 320 });
      });
      [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + 0.38 + i * 0.075, 2.7, amp * 0.24, { type: "sine", detune: 5, attack: 0.035 });
      });
    } else if (preset === "xbox360") {
      // Xbox 360 Blade Whoosh: Filtered turbine shimmer -> warm Fmaj9 stereo fanfare
      spawnRichVoice(ctx, 87.31, now, 1.4, amp * 0.34, { type: "sawtooth", endFreq: 174.61, freqRampDur: 0.55, lpStart: 240, lpPeak: 2400, lpEnd: 520, q: 2.2, attack: 0.14 });
      [174.61, 261.63, 349.23, 440.0, 523.25, 659.25].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + 0.34 + i * 0.035, 2.2, amp * 0.22, { type: i < 2 ? "triangle" : "sine", detune: 7, attack: 0.04 });
      });
    } else if (preset === "xboxseries") {
      // Series Velvet: Sub-harmonic drone blooming into slow major 9th chord
      spawnRichVoice(ctx, 48.99, now, 3.3, amp * 0.44, { type: "sine", attack: 0.45 });
      [97.99, 146.83, 220.0, 246.94, 369.99, 587.33].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + 0.12 + i * 0.055, 3.0, amp * 0.2, { type: i < 3 ? "sawtooth" : "sine", detune: 9, attack: 0.5, lpStart: 220, lpPeak: 820, lpEnd: 300 });
      });
    } else if (preset === "wiiu") {
      // Wii U Panorama: Airy rising marimba arpeggio into bright acoustic triad
      [293.66, 369.99, 440.0, 587.33, 739.99, 880.0].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + i * 0.065, 0.9, amp * 0.28, { type: "triangle", attack: 0.012 });
      });
      [293.66, 440.0, 587.33, 739.99].forEach((f) => {
        spawnRichVoice(ctx, f, now + 0.42, 2.1, amp * 0.24, { type: "sine", detune: 6, attack: 0.04 });
      });
    } else if (preset === "nds") {
      // Nintendo DS Dual Bell: Crisp signature 2-note chime + glassy fifth overtone
      [[0.0, 783.99, 0.26], [0.11, 1046.5, 1.65]].forEach(([off, f, dur]) => {
        spawnRichVoice(ctx, f, now + off, dur, amp * 0.42, { type: "sine", attack: 0.01 });
        spawnRichVoice(ctx, f * 2, now + off, dur * 0.75, amp * 0.14, { type: "sine", attack: 0.012 });
      });
      spawnRichVoice(ctx, 1567.98, now + 0.14, 1.5, amp * 0.16, { type: "sine", detune: 4, attack: 0.02 });
    } else if (preset === "3ds") {
      // Nintendo 3DS Prism: Shimmering pentatonic prism cascade
      [523.25, 659.25, 783.99, 987.77, 1318.51].forEach((f, i) => {
        spawnRichVoice(ctx, f, now + i * 0.055, 1.8, amp * (0.28 - i * 0.03), { type: "sine", detune: 5, attack: 0.018 });
      });
    } else if (preset === "neogeo") {
      // Neo Geo Arcade: Punchy FM brass rhythm hits resolving to heroic C major triad
      const stabs = [[0.0, 0.18], [0.16, 0.18], [0.34, 1.55]];
      stabs.forEach(([off, dur], step) => {
        const chord = step < 2 ? [196.0, 293.66, 392.0] : [261.63, 329.63, 392.0, 523.25];
        chord.forEach((f) => {
          spawnRichVoice(ctx, f, now + off, dur, amp * 0.26, { type: "sawtooth", detune: 6, attack: 0.014, lpStart: 1900, lpEnd: 620 });
        });
      });
    }
  }

  let osdHideTimer = null;
  function triggerOsdCue(level01, audioCfg) {
    if (launcherSuspended) return;
    if (audioCfg && audioCfg.enableSfx === false) return;
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const vol = typeof audioCfg?.sfxVolume === "number" ? audioCfg.sfxVolume : 0.55;
      const amp = Math.max(0.02, Math.min(0.28, vol * 0.26));
      const lvl = Math.max(0, Math.min(1, Number(level01) || 0));
      const freq = 340 + lvl * 540;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.075);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    } catch (e) {}
  }

  function showAudioOsd(label, valueText, level01, audioCfg, playCue = true) {
    const el = document.getElementById("osd-sound-popup");
    const lbl = document.getElementById("osd-sound-label");
    const val = document.getElementById("osd-sound-val");
    const fill = document.getElementById("osd-sound-fill");
    const ico = document.getElementById("osd-sound-ico");
    const hasBar = typeof level01 === "number" && Number.isFinite(level01);
    const barWrap = document.getElementById("osd-sound-bar-wrap");
    const isMutedState = /muted|off/i.test(String(valueText || "")) || (hasBar && level01 <= 0.001);
    if (el && lbl && val) {
      lbl.textContent = String(label || "Audio");
      val.textContent = String(valueText || "");
      el.classList.toggle("is-muted", isMutedState);
      if (ico) {
        ico.innerHTML = isMutedState
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 010 7.07"/><path d="M19.07 4.93a10 10 0 010 14.14"/></svg>';
      }
      if (barWrap && fill) {
        barWrap.hidden = !hasBar;
        if (hasBar) {
          fill.style.width = `${Math.round(Math.max(0, Math.min(1, level01)) * 100)}%`;
        }
      }
      el.hidden = false;
      el.classList.add("visible");
      clearTimeout(osdHideTimer);
      osdHideTimer = setTimeout(() => {
        el.classList.remove("visible");
        setTimeout(() => {
          if (!el.classList.contains("visible")) el.hidden = true;
        }, 200);
      }, 1700);
    }
    if (playCue) triggerOsdCue(hasBar ? level01 : 0.65, audioCfg);
  }

  function playSplashSound(presetId, cfg) {
    if (splashSoundPlayed) return;
    playTwoNoteSplash(presetId, cfg, false);
    splashSoundPlayed = true;
  }

  function previewSplashSound(presetId, cfg) {
    playTwoNoteSplash(presetId, cfg, true);
  }

  function playPsBootSound(audioCfg) {
    playSplashSound("ps1", audioCfg);
  }

  function getPresetLabel(presetId) {
    const found = SFX_PRESETS.find((p) => p.id === presetId);
    return found ? found.label : "Soft Glass";
  }

  window.LauncherAudio = {
    SFX_PRESETS,
    SPLASH_SOUND_PRESETS,
    CONSOLE_JINGLE_IDS,
    getPresetLabel,
    getSplashPresetLabel,
    playMusicFor,
    setMusicVolume,
    scheduleAutoTheme,
    previewTrack,
    stopMusic,
    setTrimOffset,
    detectLeadingSilenceSecondsForUrl,
    clearSessionTheme,
    unlock,
    playSfx,
    playPsBootSound,
    playSplashSound,
    previewSplashSound,
    showAudioOsd,
    triggerOsdCue,
    blockMusicUntil,
    notifySplashStarted,
    notifySplashFinished,
    isMusicAllowed,
    setSuspended,
    isSuspended,
  };
})();

