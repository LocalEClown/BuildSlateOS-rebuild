/* Main BuildSlateDE v0.7.41 application runtime */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const IS_GUIDE_OVERLAY_ONLY = (() => {
    try {
      return new URLSearchParams(location.search).get("overlay") === "guide";
    } catch (e) {
      return false;
    }
  })();
  if (IS_GUIDE_OVERLAY_ONLY && document.body) {
    document.body.classList.add("guide-overlay-only");
  }

  const FALLBACK_ITEMS = [
    { id: "hades", title: "Hades", type: "game", source: "Steam", color: "#9f1239", hltb: [22, 35, 95], launch: "steam://rungameid/1145360", logo: "https://cdn2.steamgriddb.com/logo/923cac285a4b2e03d3d618857c250eee.png" },
    { id: "witcher", title: "The Witcher 3", type: "game", source: "GOG", color: "#475569", hltb: [51, 103, 174], launch: "goggalaxy://openGameView/1495134320", logo: "https://cdn2.steamgriddb.com/logo/be37636fec7514e291c13c1024c56a9b.png" },
    { id: "celeste", title: "Celeste", type: "game", source: "Steam", color: "#be185d", hltb: [8, 14, 36], launch: "steam://rungameid/504230", logo: "https://cdn2.steamgriddb.com/logo/2eace51d8f796d04991c831a07059758.png" },
    { id: "hollow", title: "Hollow Knight", type: "game", source: "Steam", color: "#334155", hltb: [27, 41, 64], launch: "steam://rungameid/367520", logo: "https://cdn2.steamgriddb.com/logo/6d4e59d5963286dfe2e696258bb10d1c.png" },
    { id: "pcsx2", title: "PCSX2 (Shadow of the Colossus)", type: "game", source: "Emulator", color: "#0f766e", hltb: [8, 12, 24], launch: "steam://rungameid/2147483649" },
    { id: "youtube", title: "YouTube", type: "app", source: "App", color: "#b91c1c", hltb: null, launch: "https://www.youtube.com/tv" },
    { id: "twitch", title: "Twitch", type: "app", source: "App", color: "#6d28d9", hltb: null, launch: "https://www.twitch.tv" },
  ];

  const PALETTE = ["#9f1239", "#475569", "#1d4ed8", "#b45309", "#be185d", "#334155", "#b91c1c", "#6d28d9", "#15803d", "#0f766e"];
  const CARD_ANIMS = [
    { id: "zoom", label: "Zoom Expand" },
    { id: "slide", label: "Slide Up Sheet" },
    { id: "flip", label: "3D Flip Reveal" },
    { id: "side", label: "Side Glide" },
    { id: "unfold", label: "3D Unfold" },
    { id: "glow", label: "Neon Glow" },
    { id: "fade", label: "Smooth Fade" },
    { id: "pop", label: "Crisp Pop" },
    { id: "none", label: "Instant" },
  ];
  const TOP_TABS = [
    { id: "recent", label: "Recent" },
    { id: "games", label: "Games" },
    { id: "apps", label: "Apps" },
    { id: "non_steam", label: "Non-Steam" },
    { id: "emulators", label: "Emulators" },
    { id: "steam", label: "Steam" },
    { id: "gog", label: "GOG" },
    { id: "epic", label: "Epic" },
    { id: "favorites", label: "Favorites" },
  ];

  function getAllTopTabs() {
    return window.LauncherState.getOrderedTopTabs(ui).orderedAll;
  }

  function getVisibleTopTabs() {
    return window.LauncherState.getOrderedTopTabs(ui).visible;
  }

  function getActiveTopTab() {
    const visible = getVisibleTopTabs();
    if (topTabIdx >= visible.length) topTabIdx = Math.max(0, visible.length - 1);
    return visible[topTabIdx] || TOP_TABS[0];
  }
  const THEMES = ["dark", "midnight", "black", "light"];
  const THEME_LABELS = { dark: "Dark", midnight: "Midnight", black: "OLED Black", light: "Light" };
  const SPLASH_STYLES = ["shuffle", "bloom", "lines", "orbit", "video"];
  const SPLASH_GREETINGS = [
    // Normal
    "Welcome Back",
    "Ready to Play",
    "Player One Ready",
    "Pick Up & Play",
    "Press Start",
    "Let’s Play Something",
    "Cozy Mode Engaged",
    // Formal
    "At Your Service",
    "Welcome, Esteemed Player",
    "System Initialized",
    "Your Library Awaits",
    "A Splendid Time to Play",
    "Good Day, Commander",
    "Greetings, Traveler",
    // Funny
    "Just One More Turn…",
    "Hydrate Before You Respawn",
    "The Backlog Grows Stronger",
    "Zero Chores Detected",
    "Sleep Is Optional Tonight",
    "Saving Progress Soon™",
    "Definitely Working Hard",
    // Weird
    "The Couch Remembers You",
    "Pixels Are Waking Up",
    "Time Is a Flat Cartridge",
    "A Wild Controller Appeared",
    "Feeding Hamsters in the GPU",
    "Tuning Reality to 60Hz",
    "Summoning Frame Rates…",
  ];

  function pickSplashGreeting() {
    let last = "";
    try { last = localStorage.getItem("couch_last_greeting") || ""; } catch (e) {}
    const pool = SPLASH_GREETINGS.length > 1 && last
      ? SPLASH_GREETINGS.filter((g) => g !== last)
      : SPLASH_GREETINGS;
    const chosen = pool[Math.floor(Math.random() * pool.length)] || "Welcome Back";
    try { localStorage.setItem("couch_last_greeting", chosen); } catch (e) {}
    return chosen;
  }

  let ITEMS = [];
  let ui = window.LauncherState.defaultUiConfig();
  const history = new window.LauncherState.UndoHistory(40);

  let topTabIdx = 0;
  let zone = "rows"; // "top" | "rows" | "dock" | "settings" | "name" | "list"
  let prevZone = "rows";
  let rowIdx = 0;
  let colIdx = 0;
  let didx = 0;
  let sIdx = 0;
  let topBtnIdx = 0;
  let renderedRows = []; // [{ row, items }]
  let gamepadCount = 0;
  let saveTimer = null;
  let splashActive = !IS_GUIDE_OVERLAY_ONLY;
  let skipSplash = () => { splashActive = false; };
  let pendingFilterSlideDir = 0; // +1: moving right (new cards enter from right -> left), -1: moving left
  let trackNeedsSnap = true;
  let pendingImportSlot = "move";
  let launchedSession = null;
  let launchPollTimer = null;
  let launchFocusIdx = 0;
  let holdScrubbing = false;
  let dockGrabId = null;
  let dockGrabSnapshot = null;
  let runningTasksList = [];
  let runningTasksLoaded = false;
  let runningTasksLoading = false;
  let customTabEditId = null;
  let customTabDraftSelected = new Set();
  let customTabFilter = "all";
  let customTabFocusIdx = 0;
  let customTabPrevZone = "settings";
  let addAppTabToken = 0;
  let lastSettingsSession = null;
  let s2LastAnimFocusKey = "";
  let s2LastAnimValKey = "";
  let s2ActiveAnims = [];
  let s2AnimLoopTimer = null;
  let s2AnimPreviewPaused = false;
  let sfDrivePickerState = null;

  const imgOk = new Set();
  const imgBad = new Set();
  let curBackdropKey = null;
  let vidTimer = null;
  let vidToken = 0;
  let heroFlip = 0;
  let mediaItem = null;
  let loadedFontPath = "";
  let toastTimer = null;
  let pendingAddPath = null;
  let addingGame = false;
  let listModalState = null;
  let preGrabSnapshot = null;

  function toast(msg) {
    let t = $("#toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2000);
  }
  window.toast = toast;

  function safeMediaUrl(u) {
    if (!u) return "";
    if (/^(?:\/api\/|data:|blob:)/i.test(u) || /%[0-9A-Fa-f]{2}/.test(u)) return u;
    return encodeURI(u);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isVideoMedia(url, flag) {
    if (flag) return true;
    return /\.(webm|mp4)(\?|$)/i.test(String(url || ""));
  }

  function formatPlaytimeHours(minutes) {
    const m = Math.max(0, Math.floor(Number(minutes) || 0));
    if (m === 0) return "";
    if (m < 60) return "<1h played";
    return Math.round(m / 60) + "h played";
  }

  function cssUrl(u) {
    return 'url("' + safeMediaUrl(u) + '")';
  }

  const autoFocusedArtIds = new Set();
  let sgdbPrefetchPromise = null;
  let hasAutoPrefetched = false;

  const ITEM_CACHE_KEY = "buildslate-de-item-cache-v1";

  function loadClientItemCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(ITEM_CACHE_KEY) || "{}");
      return (raw && typeof raw === "object") ? raw : {};
    } catch (e) {
      return {};
    }
  }

  function saveClientItemCache(items) {
    try {
      const cache = loadClientItemCache();
      (items || []).forEach((it) => {
        if (!it || it.id === "__add" || it.id === "empty") return;
        const entry = {};
        if (it.grid && !isPlaceholderArt(it.grid)) entry.grid = it.grid;
        if (it.hero && !isPlaceholderArt(it.hero)) entry.hero = it.hero;
        if (it.logo && !isPlaceholderArt(it.logo)) entry.logo = it.logo;
        if (it.gridIsVideo) entry.gridIsVideo = true;
        if (it.heroIsVideo) entry.heroIsVideo = true;
        if (it.music) entry.music = it.music;
        if (it.themeMeta) entry.themeMeta = it.themeMeta;
        if (it.metaInfo) entry.metaInfo = it.metaInfo;
        if (Object.keys(entry).length) cache[it.id] = entry;
      });
      localStorage.setItem(ITEM_CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
  }

  function isPlaceholderArt(u) {
    return !u || /^\/demo-art\//i.test(String(u));
  }

  function itemNeedsSgdbArt(it) {
    if (!it || it.id === "__add" || it.id === "empty") return false;
    if (it.metaInfo && it.metaInfo.sgdbChecked) return false;
    return isPlaceholderArt(it.grid) || isPlaceholderArt(it.hero) || isPlaceholderArt(it.logo);
  }

  function loadImg(url, cb) {
    if (imgOk.has(url)) return cb(true);
    if (imgBad.has(url)) return cb(false);
    const im = new Image();
    im.referrerPolicy = "no-referrer";
    im.onload = () => { imgOk.add(url); cb(true); };
    im.onerror = () => { imgBad.add(url); cb(false); };
    im.src = safeMediaUrl(url);
  }

  const dockFrameCache = new Map();
  const dockFramePending = new Map();

  function computeDockThumbSize(srcW, srcH, maxSide = 160) {
    const w = Math.max(1, Number(srcW) || maxSide);
    const h = Math.max(1, Number(srcH) || maxSide);
    const scale = Math.min(1, maxSide / Math.max(w, h));
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale)),
    };
  }

  function isExternalRemoteUrl(u) {
    if (!/^https?:\/\//i.test(u)) return false;
    try {
      return new URL(u, window.location.href).origin !== window.location.origin;
    } catch (e) {
      return true;
    }
  }

  function rasterizeMediaFrame(mediaEl, srcW, srcH) {
    try {
      const { width, height } = computeDockThumbSize(srcW, srcH, 160);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return "";
      ctx.drawImage(mediaEl, 0, 0, width, height);
      return canvas.toDataURL("image/png");
    } catch (e) {
      return "";
    }
  }

  function loadStaticDockFrame(url, isVid, cb) {
    if (!url) { cb(""); return; }
    if (dockFrameCache.has(url)) {
      cb(dockFrameCache.get(url));
      return;
    }
    const resolved = safeMediaUrl(url);
    if (/\.svg(\?|$)/i.test(resolved)) {
      loadImg(url, (ok) => cb(ok ? resolved : ""));
      return;
    }

    if (dockFramePending.has(url)) {
      dockFramePending.get(url).push(cb);
      return;
    }
    const queue = [cb];
    dockFramePending.set(url, queue);

    const finish = (result) => {
      dockFramePending.delete(url);
      if (result) dockFrameCache.set(url, result);
      queue.forEach((fn) => fn(result || ""));
    };

    const external = isExternalRemoteUrl(resolved);

    if (isVideoMedia(url, isVid)) {
      const v = document.createElement("video");
      let settled = false;
      let timer = null;
      const cleanup = () => {
        clearTimeout(timer);
        v.onloadeddata = null;
        v.onerror = null;
        try { v.pause(); } catch (e) {}
        try { v.removeAttribute("src"); v.load(); } catch (e) {}
      };
      const capture = () => {
        if (settled) return;
        settled = true;
        const dataUrl = (v.videoWidth && v.videoHeight) ? rasterizeMediaFrame(v, v.videoWidth, v.videoHeight) : "";
        cleanup();
        finish(dataUrl);
      };
      v.muted = true;
      v.playsInline = true;
      v.autoplay = false;
      v.preload = "auto";
      if (external) v.crossOrigin = "anonymous";
      v.onloadeddata = capture;
      v.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        finish("");
      };
      timer = setTimeout(() => {
        if (settled) return;
        if (v.readyState >= 2 && v.videoWidth) capture();
        else { settled = true; cleanup(); finish(""); }
      }, 6000);
      v.src = resolved;
      return;
    }

    const attemptImage = (useCors) => {
      const im = new Image();
      im.referrerPolicy = "no-referrer";
      if (useCors) im.crossOrigin = "anonymous";
      im.onload = () => {
        imgOk.add(url);
        const dataUrl = rasterizeMediaFrame(im, im.naturalWidth, im.naturalHeight);
        finish(dataUrl || resolved);
      };
      im.onerror = () => {
        if (useCors) {
          attemptImage(false);
          return;
        }
        imgBad.add(url);
        finish("");
      };
      im.src = resolved;
    };

    attemptImage(external);
  }

  function applyUpdatedItemArtwork(updated) {
    if (!updated || !updated.id) return false;
    let changed = false;
    const patch = (target) => {
      if (!target) return;
      ["grid", "hero", "logo", "gridIsVideo", "heroIsVideo", "metaInfo"].forEach((k) => {
        if (updated[k] !== undefined && updated[k] !== target[k]) {
          target[k] = updated[k];
          changed = true;
        }
      });
    };
    patch(ITEMS.find((x) => x.id === updated.id));
    if (window.LIBRARY && Array.isArray(window.LIBRARY.games)) {
      patch(window.LIBRARY.games.find((x) => x.id === updated.id));
    }
    if (changed) saveClientItemCache(ITEMS);
    return changed;
  }

  async function autoFetchFocusedArtwork(it) {
    if (!it || !window.LIBRARY || !window.LIBRARY.live) return;
    if (!itemNeedsSgdbArt(it) || autoFocusedArtIds.has(it.id)) return;
    autoFocusedArtIds.add(it.id);
    try {
      const r = await fetch("/api/game-info?id=" + encodeURIComponent(it.id));
      if (!r.ok) return;
      const j = await r.json();
      if (j && j.item && applyUpdatedItemArtwork(j.item)) {
        renderShelves();
        renderDock();
        updateFocusVisuals();
        if (mediaItem && mediaItem.id === it.id) {
          mediaItem = ITEMS.find((x) => x.id === it.id) || mediaItem;
          showBackdrop(mediaItem, true);
        }
      }
    } catch (e) {}
  }

  async function autoPrefetchLibraryArtwork(force = false) {
    if (!(window.LIBRARY && window.LIBRARY.live)) return;
    if (!force && hasAutoPrefetched) return;
    if (sgdbPrefetchPromise) return sgdbPrefetchPromise;

    const needsAny = force || ITEMS.some(itemNeedsSgdbArt);
    if (!needsAny) {
      hasAutoPrefetched = true;
      return;
    }

    sgdbPrefetchPromise = (async () => {
      try {
        const r = await fetch("/api/sgdb/prefetch", { method: "POST" });
        if (!r.ok) return;
        const j = await r.json();
        hasAutoPrefetched = true;
        if (j && j.library && Array.isArray(j.library.games)) {
          const cur = currentItem();
          const curId = cur && cur.id;
          const prevZone = zone;
          const prevDockEntry = prevZone === "dock" ? dockEntries()[didx] : null;

          window.LIBRARY = j.library;
          applyLibrary();
          renderShelves();
          renderDock();

          if (curId && prevZone === "rows") {
            const curRow = renderedRows[rowIdx];
            let nextCol = curRow ? curRow.items.findIndex((x) => x.id === curId) : -1;
            if (nextCol >= 0) {
              colIdx = nextCol;
            } else {
              for (let rIdx = 0; rIdx < renderedRows.length; rIdx++) {
                const c = renderedRows[rIdx].items.findIndex((x) => x.id === curId);
                if (c >= 0) { rowIdx = rIdx; colIdx = c; break; }
              }
            }
          } else if (prevDockEntry) {
            const entries = dockEntries();
            const nextDidx = entries.findIndex((e) =>
              (prevDockEntry.settings && e.settings)
              || (prevDockEntry.edit && e.edit)
              || (prevDockEntry.it && e.it && e.it.id === prevDockEntry.it.id)
            );
            if (nextDidx >= 0) didx = nextDidx;
          }

          updateFocusVisuals();
          const focused = currentItem();
          if (focused) {
            mediaItem = focused;
            showBackdrop(focused, true);
          }
        }
      } catch (e) {
      } finally {
        sgdbPrefetchPromise = null;
      }
    })();

    return sgdbPrefetchPromise;
  }

  function applyLibrary() {
    const L = window.LIBRARY;
    if (L && Array.isArray(L.games) && L.games.length) {
      ITEMS = L.games.map((g) => Object.assign({}, g));
    } else if (L && L.live) {
      ITEMS = [{ id: "empty", title: L.meta && !L.meta.steam_found ? "Steam not found" : "No games found", type: "app", source: "Help" }];
    } else {
      ITEMS = FALLBACK_ITEMS.map((g) => Object.assign({}, g));
    }
    if (!L || L.live) {
      ITEMS.push({ id: "__add", title: "Add Apps & Games", type: "app", source: "Store & Directory" });
    }
    const clientCache = loadClientItemCache();
    ITEMS.forEach((it, k) => {
      it.type = it.type || "game";
      it.color = it.color || PALETTE[k % PALETTE.length];
      it.source = it.source || (it.type === "app" ? "App" : "Local");
      const cached = clientCache[it.id];
      if (cached) {
        if (isPlaceholderArt(it.grid) && cached.grid) {
          it.grid = cached.grid;
          if (cached.gridIsVideo) it.gridIsVideo = true;
        }
        if (isPlaceholderArt(it.hero) && cached.hero) {
          it.hero = cached.hero;
          if (cached.heroIsVideo) it.heroIsVideo = true;
        }
        if (isPlaceholderArt(it.logo) && cached.logo) it.logo = cached.logo;
        if (!it.music && cached.music) it.music = cached.music;
        if (!it.themeMeta && cached.themeMeta) it.themeMeta = cached.themeMeta;
        if (!it.metaInfo && cached.metaInfo) it.metaInfo = cached.metaInfo;
      }
    });
    saveClientItemCache(ITEMS);
  }

  let peekTimer = null;
  function flashFilters() {
    document.body.classList.add("filter-peek");
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => {
      document.body.classList.remove("filter-peek");
    }, 3500);
  }

  function loadSavedUi() {
    const L = window.LIBRARY;
    let raw = null;
    if (L && L.ui && typeof L.ui === "object" && Object.keys(L.ui).length) {
      raw = L.ui;
    } else {
      try {
        const local = localStorage.getItem("buildslate-de-ui-v013")
          || localStorage.getItem("buildslate-de-ui-v012")
          || localStorage.getItem("buildslate-de-ui-v011");
        if (local) raw = JSON.parse(local);
      } catch (e) {}
    }
    ui = window.LauncherState.normalizeUiConfig(raw);
    ui.favs = (ui.favs || []).filter((id) => ITEMS.some((i) => i.id === id));
    ui.dockPinnedIds = (ui.dockPinnedIds || []).filter((id) => ITEMS.some((i) => i.id === id));
    if (!ui.favs.length && !raw && !(window.LIBRARY && window.LIBRARY.live)) {
      ui.favs = ITEMS.filter((i) => i.id !== "__add" && i.id !== "empty").slice(0, 3).map((i) => i.id);
    }
  }

  function scheduleSave() {
    try { localStorage.setItem("buildslate-de-ui-v013", JSON.stringify(ui)); } catch (e) {}
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistUiConfig, 400);
  }

  async function persistUiConfig() {
    try { localStorage.setItem("buildslate-de-ui-v013", JSON.stringify(ui)); } catch (e) {}
    if (!(window.LIBRARY && window.LIBRARY.live)) return;
    try {
      await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ui }),
      });
    } catch (e) {}
  }

  function ensureCustomFontLoaded() {
    const tp = ui.typography;
    if (tp.customFontPath && tp.customFontPath !== loadedFontPath) {
      loadedFontPath = tp.customFontPath;
      let styleEl = $("#custom-font-style");
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "custom-font-style";
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `@font-face { font-family: "LauncherCustomFont"; src: url("/api/local-file?path=${encodeURIComponent(tp.customFontPath)}"); font-display: swap; }`;
    }
  }

  let guideOverlayMetrics = { screenW: 0, screenH: 0, scale: 0, drawerWidthPx: 0 };
  let lastReportedShellMetricsSig = "";
  let shellMetricsReportTimer = null;

  function computeScaleFromViewport(wRaw, hRaw, modeRaw) {
    const modeStr = String(modeRaw ?? "auto").trim().toLowerCase();
    if (modeStr !== "auto" && modeStr !== "") {
      const parsed = Number(modeStr);
      if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 1.5) {
        return Math.round(parsed * 100) / 100;
      }
    }
    const w = Math.max(320, Number(wRaw) || 1920);
    const h = Math.max(240, Number(hRaw) || 1080);
    const ratio = Math.min(w / 1920, h / 1080);
    const clamped = Math.max(0.45, Math.min(1.15, ratio));
    return Math.round(clamped * 100) / 100;
  }

  function computeUiScaleValue() {
    if (IS_GUIDE_OVERLAY_ONLY) {
      const gmScale = Number(guideOverlayMetrics.scale);
      const modeStr = String((ui && ui.uiScale) ?? "auto").trim().toLowerCase();
      if (modeStr !== "auto" && modeStr !== "") {
        const parsed = Number(modeStr);
        if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 1.5) {
          return Math.round(parsed * 100) / 100;
        }
      }
      if (Number.isFinite(gmScale) && gmScale >= 0.5 && gmScale <= 1.5) {
        return Math.round(gmScale * 100) / 100;
      }
      if (guideOverlayMetrics.screenW >= 320 && guideOverlayMetrics.screenH >= 240) {
        return computeScaleFromViewport(guideOverlayMetrics.screenW, guideOverlayMetrics.screenH, modeStr);
      }
      return 0.85;
    }
    return computeScaleFromViewport(window.innerWidth, window.innerHeight, ui && ui.uiScale);
  }

  let activeUiScale = 0.85;
  let lastAppliedZoom = "";
  let localGuideWidthPushAt = 0;
  let guideWidthSyncTimer = null;

  const LOCKED_GUIDE_SCALE = 0.55;
  const GUIDE_DEFAULT_WIDTH_PX = 380;
  const GUIDE_MIN_WIDTH_PX = 240;
  const GUIDE_MAX_WIDTH_PX = 760;
  const GUIDE_WIDTH_STEP_PX = 20;
  const GUIDE_WIDTH_OPTIONS = (() => {
    const out = [];
    for (let w = GUIDE_MIN_WIDTH_PX; w <= GUIDE_MAX_WIDTH_PX; w += GUIDE_WIDTH_STEP_PX) {
      out.push({ value: w, label: w === GUIDE_DEFAULT_WIDTH_PX ? `${w}px (Default)` : `${w}px` });
    }
    return out;
  })();

  function normalizeGuideWidthPx(rawVal) {
    const n = Number(rawVal);
    if (!Number.isFinite(n)) return GUIDE_DEFAULT_WIDTH_PX;
    return Math.max(GUIDE_MIN_WIDTH_PX, Math.min(GUIDE_MAX_WIDTH_PX, Math.round(n)));
  }

  function computeGuideScaleInfo() {
    const baseScale = computeUiScaleValue();
    return { isAuto: false, locked: true, baseScale, scale: LOCKED_GUIDE_SCALE };
  }

  function applyGuideWidthCss() {
    const ov = $("#guide-overlay");
    if (!ov) return;
    const widthPx = normalizeGuideWidthPx(ui && ui.guideWidth);
    const cssWidthPx = Math.round(widthPx / LOCKED_GUIDE_SCALE);
    ov.style.setProperty("--guide-drawer-w", `${cssWidthPx}px`);
  }

  function renderGuideWidthControl() {
    const widthPx = normalizeGuideWidthPx(ui && ui.guideWidth);
    const rng = $("#guide-width-range");
    if (rng && String(rng.value) !== String(widthPx)) {
      rng.value = String(widthPx);
    }
    const valEl = $("#guide-width-val");
    if (valEl) valEl.textContent = `${widthPx}px`;
    const resetBtn = $("#guide-width-reset-btn");
    if (resetBtn) resetBtn.disabled = widthPx === GUIDE_DEFAULT_WIDTH_PX;
  }

  function pushGuideWidthToBackend(widthPx, immediate = false) {
    clearTimeout(guideWidthSyncTimer);
    if (!(window.LIBRARY && window.LIBRARY.live)) return;
    const send = () => {
      fetch("/api/desktop/guide-width", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guideWidth: widthPx }),
      }).catch(() => {});
    };
    if (immediate) send();
    else guideWidthSyncTimer = setTimeout(send, 80);
  }

  function setGuideWidthSetting(rawVal, opts = {}) {
    const commit = opts.commit !== false;
    const immediatePush = Boolean(opts.immediatePush);
    const nextW = normalizeGuideWidthPx(rawVal);
    ui.guideWidth = nextW;
    localGuideWidthPushAt = Date.now();
    applyGuideWidthCss();
    renderGuideWidthControl();
    if (!IS_GUIDE_OVERLAY_ONLY) reportShellMetrics(activeUiScale);
    if (opts.pushBackend !== false) {
      pushGuideWidthToBackend(nextW, immediatePush);
    }
    scheduleSave();
    if (commit) {
      persistUiConfig();
    }
  }

  function reportShellMetrics(scaleVal) {
    if (IS_GUIDE_OVERLAY_ONLY || !(window.LIBRARY && window.LIBRARY.live)) return;
    const sw = Math.max(320, Math.round(Number(window.innerWidth) || 1920));
    const sh = Math.max(240, Math.round(Number(window.innerHeight) || 1080));
    const sc = Math.round(Number(scaleVal || activeUiScale || 0.85) * 100) / 100;
    const gScale = computeGuideScaleInfo().scale || LOCKED_GUIDE_SCALE;
    const prefW = normalizeGuideWidthPx(ui && ui.guideWidth);
    const dw = Math.max(GUIDE_MIN_WIDTH_PX, Math.min(prefW, Math.round(sw * 0.92)));
    const sig = `${sw}x${sh}@${sc}:${gScale}:${dw}`;
    if (sig === lastReportedShellMetricsSig) return;
    lastReportedShellMetricsSig = sig;
    clearTimeout(shellMetricsReportTimer);
    shellMetricsReportTimer = setTimeout(() => {
      fetch("/api/desktop/shell-metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ screenW: sw, screenH: sh, scale: sc, drawerWidthPx: dw }),
      }).catch(() => {});
    }, 60);
  }

  function applyGuideOverlayMetricsPayload(m) {
    if (!IS_GUIDE_OVERLAY_ONLY || !m || typeof m !== "object") return false;
    const sw = Number(m.screenW) || 0;
    const sh = Number(m.screenH) || 0;
    const sc = Number(m.scale) || 0;
    const dw = Number(m.drawerWidthPx) || 0;
    let changed = false;
    if (sw >= 320 && sw !== guideOverlayMetrics.screenW) {
      guideOverlayMetrics.screenW = Math.round(sw);
      changed = true;
    }
    if (sh >= 240 && sh !== guideOverlayMetrics.screenH) {
      guideOverlayMetrics.screenH = Math.round(sh);
      changed = true;
    }
    if (sc >= 0.5 && sc <= 1.5 && Math.round(sc * 100) / 100 !== guideOverlayMetrics.scale) {
      guideOverlayMetrics.scale = Math.round(sc * 100) / 100;
      changed = true;
    }
    if (dw >= GUIDE_MIN_WIDTH_PX && dw !== guideOverlayMetrics.drawerWidthPx) {
      guideOverlayMetrics.drawerWidthPx = Math.round(dw);
      changed = true;
    }
    if (Date.now() - localGuideWidthPushAt > 1500) {
      const mw = Number(m.guideWidth || m.drawerWidthPx);
      if (Number.isFinite(mw) && mw >= GUIDE_MIN_WIDTH_PX) {
        const nextW = normalizeGuideWidthPx(mw);
        if (nextW !== normalizeGuideWidthPx(ui && ui.guideWidth)) {
          ui.guideWidth = nextW;
          changed = true;
        }
      }
    }
    if (changed) applyStyles();
    return changed;
  }

  function computeEffectiveGlassBlurPx() {
    if (document.body && document.body.classList.contains("modal-backdrop-open")) return 0;
    const tp = (ui && ui.typography) || {};
    const customized = Boolean(tp.glassBlurCustomized);
    const raw = tp.glassBlur;
    if (!customized && (raw === undefined || raw === null || Number(raw) === 22)) return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(12, Math.round(n)));
  }

  function syncGlassBlurVars() {
    const root = document.documentElement;
    const glassPx = computeEffectiveGlassBlurPx();
    root.style.setProperty("--glass-blur", glassPx + "px");
    root.style.setProperty("--glass-filter", glassPx > 0 ? `blur(${glassPx}px)` : "none");
  }

  function computeBackgroundFilterValue(bg) {
    const b = Math.max(0, Math.min(40, Number(bg && bg.blur) || 0));
    const br = Math.max(20, Math.min(160, bg && bg.brightness !== undefined ? Number(bg.brightness) : 100));
    const ct = Math.max(40, Math.min(160, bg && bg.contrast !== undefined ? Number(bg.contrast) : 100));
    if (b === 0 && br === 100 && ct === 100) return "none";
    return `blur(${b}px) brightness(${br}%) contrast(${ct}%)`;
  }

  function isMenuVideoSuspended() {
    return Boolean(
      document.hidden
      || holdScrubbing
      || launchedSession
      || (document.body && document.body.classList.contains("modal-backdrop-open"))
    );
  }

  function applyStyles() {
    const root = document.documentElement;
    activeUiScale = computeUiScaleValue();
    const guideScaleInfo = computeGuideScaleInfo();
    root.style.setProperty("--ui-scale", String(activeUiScale));
    if (IS_GUIDE_OVERLAY_ONLY && window.__NATIVE_GUIDE_ZOOM__) {
      if (lastAppliedZoom !== "") {
        lastAppliedZoom = "";
        root.style.zoom = "";
      }
    } else {
      const nextZoom = String(IS_GUIDE_OVERLAY_ONLY ? guideScaleInfo.scale : activeUiScale);
      if (nextZoom !== lastAppliedZoom) {
        lastAppliedZoom = nextZoom;
        root.style.zoom = nextZoom;
      }
    }
    if (!IS_GUIDE_OVERLAY_ONLY) {
      reportShellMetrics(activeUiScale);
      const ov = $("#guide-overlay");
      if (ov) {
        const rel = Math.max(0.4, Math.min(2.2, guideScaleInfo.scale / (activeUiScale || 0.85)));
        ov.style.setProperty("--guide-rel-zoom", String(Math.round(rel * 1000) / 1000));
      }
    }
    applyGuideWidthCss();
    renderGuideWidthControl();
    root.dataset.theme = ui.theme || "dark";
    root.style.setProperty("--accent", ui.accentColor || "#6ee7ff");
    root.style.setProperty("--accent2", ui.highlightColor || "#a855f7");
    root.style.setProperty("--margin-top", ui.layout.marginTop + "px");
    root.style.setProperty("--margin-left", ui.layout.marginLeft + "px");
    root.style.setProperty("--row-spacing", ui.layout.rowSpacing + "px");
    root.style.setProperty("--card-gap", ui.layout.cardGap + "px");
    root.style.setProperty("--card-radius", ui.layout.cardRadius + "px");
    root.style.setProperty("--card-h", ui.layout.cardBaseHeight + "px");

    root.style.setProperty("--focus-scale", String(ui.cards.focusScale));
    root.style.setProperty("--focus-border-w", ui.cards.focusBorderThickness + "px");
    root.style.setProperty("--focus-border-c", ui.cards.focusBorderColor || ui.accentColor || "#6ee7ff");
    root.style.setProperty("--focus-glow", ui.cards.focusGlow + "px");
    root.style.setProperty("--unfocused-dim", String(ui.cards.unfocusedDim));

    root.style.setProperty("--bg-blur", ui.background.blur + "px");
    root.style.setProperty("--bg-dim", (ui.background.dimmer / 100).toFixed(2));
    root.style.setProperty("--bg-bright", ui.background.brightness + "%");
    root.style.setProperty("--bg-contrast", ui.background.contrast + "%");
    root.style.setProperty("--bg-filter", computeBackgroundFilterValue(ui.background));

    ensureCustomFontLoaded();
    let fontStack = 'system-ui, -apple-system, "Segoe UI", sans-serif';
    if (ui.typography.customFontPath) {
      fontStack = '"LauncherCustomFont", ' + fontStack;
    } else if (ui.typography.fontFamily && ui.typography.fontFamily !== "system") {
      fontStack = '"' + ui.typography.fontFamily + '", ' + fontStack;
    }
    root.style.setProperty("--font-main", fontStack);
    root.style.setProperty("--font-weight", String(ui.typography.fontWeight || 600));
    syncGlassBlurVars();
    document.body.classList.toggle("text-shadow-on", Boolean(ui.typography.dropShadow));

    // Apply HUD positioning & visibility
    Object.keys(ui.hud).forEach((hk) => {
      const el = document.querySelector('[data-hud="' + hk + '"]');
      if (!el) return;
      const h = ui.hud[hk];
      el.classList.toggle("hud-hidden", h.visible === false);
      el.classList.toggle("hud-selected", window.LiveEditor.isActive() && window.LiveEditor.getSelectedHud() === hk);
      el.dataset.anchor = h.anchor || "top-left";
      el.style.setProperty("--hud-x", (h.x || 0) + "px");
      el.style.setProperty("--hud-y", (h.y || 0) + "px");
      if (hk === "heroInfo") {
        const t = $("#info-title");
        if (t) t.style.fontSize = (h.fontSize || 54) + "px";
      } else {
        el.style.fontSize = (h.fontSize || 16) + "px";
      }
    });

    // Kiosk edit lock hides pencil button
    const editBtn = $("#edit-toggle-btn");
    if (editBtn) editBtn.classList.toggle("hidden", Boolean(ui.editLock));
  }

  /* ---------- Background Media Engine ---------- */
  function clearHero() {
    document.querySelectorAll("#bg .hero").forEach((l) => l.classList.remove("on"));
  }
  function clearHeroVid() {
    const hv = $("#hero-vid");
    if (!hv) return;
    hv.classList.remove("on");
    hv.pause();
    if (hv.hasAttribute("src")) {
      hv.removeAttribute("src");
      hv.load();
    }
  }
  function stopVideo() {
    clearTimeout(vidTimer);
    const v = $("#bgvid");
    const t = ++vidToken;
    v.classList.remove("on");
    setTimeout(() => {
      if (t === vidToken) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    }, 600);
  }
  function startVideoUrl(url, key) {
    const v = $("#bgvid");
    ++vidToken;
    v.onplaying = () => { if (curBackdropKey === key) v.classList.add("on"); };
    v.onerror = () => v.classList.remove("on");
    v.muted = true;
    v.loop = true;
    v.src = url;
    if (!isMenuVideoSuspended()) v.play().catch(() => {});
    else v.pause();
  }

  function showBackdrop(it, forceRefresh) {
    const bgCfg = ui.background;
    const customImgEl = $("#bg-custom-img");
    const heroUrl = it && (it.hero || it.grid);
    const key = bgCfg.mode + ":" + (bgCfg.wallpaperPath || "") + ":" + (bgCfg.videoPath || "") + ":" + (it ? it.id : "none") + ":" + (heroUrl || "");
    if (key === curBackdropKey && !forceRefresh) return;
    curBackdropKey = key;

    // Mode 1: Custom Video / GIF Loop
    if (bgCfg.mode === "video" && bgCfg.videoPath) {
      clearHero();
      clearHeroVid();
      const lower = bgCfg.videoPath.toLowerCase();
      const url = "/api/local-file?path=" + encodeURIComponent(bgCfg.videoPath);
      if (lower.endsWith(".gif")) {
        stopVideo();
        customImgEl.style.backgroundImage = cssUrl(url);
        customImgEl.classList.add("on");
      } else {
        customImgEl.classList.remove("on");
        startVideoUrl(url, key);
      }
      return;
    }

    // Mode 2: Static Custom Wallpaper
    if (bgCfg.mode === "wallpaper" && bgCfg.wallpaperPath) {
      stopVideo();
      clearHero();
      clearHeroVid();
      const url = "/api/local-file?path=" + encodeURIComponent(bgCfg.wallpaperPath);
      customImgEl.style.backgroundImage = cssUrl(url);
      customImgEl.classList.add("on");
      return;
    }

    // Mode 3: Dynamic Hero (or Hybrid Hero + Fallback Wallpaper)
    stopVideo();
    if (heroUrl) {
      customImgEl.classList.remove("on");
      if (isVideoMedia(heroUrl, it && it.heroIsVideo)) {
        clearHero();
        const hv = $("#hero-vid");
        if (hv) {
          hv.onplaying = () => { if (curBackdropKey === key) hv.classList.add("on"); };
          hv.onerror = () => clearHeroVid();
          hv.muted = true;
          hv.loop = true;
          hv.src = safeMediaUrl(heroUrl);
          if (!isMenuVideoSuspended()) hv.play().catch(() => {});
          else hv.pause();
        }
      } else {
        clearHeroVid();
        loadImg(heroUrl, (ok) => {
          if (curBackdropKey !== key) return;
          if (!ok) {
            clearHero();
            return;
          }
          const layers = document.querySelectorAll("#bg .hero");
          heroFlip ^= 1;
          layers[heroFlip].style.backgroundImage = cssUrl(heroUrl);
          layers[heroFlip].classList.add("on");
          layers[heroFlip ^ 1].classList.remove("on");
        });
      }
    } else {
      clearHero();
      clearHeroVid();
      if (bgCfg.mode === "hybrid" && bgCfg.wallpaperPath) {
        customImgEl.style.backgroundImage = cssUrl("/api/local-file?path=" + encodeURIComponent(bgCfg.wallpaperPath));
        customImgEl.classList.add("on");
      } else {
        customImgEl.classList.remove("on");
      }
    }

    if (it && it.video && bgCfg.enableGameVideo) {
      vidTimer = setTimeout(() => {
        if (curBackdropKey === key) startVideoUrl(safeMediaUrl(it.video), key);
      }, 1000);
    }
  }

  function applyMedia(it, forceRefresh) {
    if (it) {
      mediaItem = it;
      autoFetchFocusedArtwork(it);
    }
    showBackdrop(mediaItem, forceRefresh);
    const itemMuted = Boolean(
      mediaItem && Array.isArray(ui.mutedThemeIds) && ui.mutedThemeIds.includes(mediaItem.id)
    );
    const audioForMedia = Object.assign({}, ui.audio, { _itemMuted: itemMuted });
    window.LauncherAudio.playMusicFor(mediaItem, audioForMedia, () => {
      toast("Press any key to turn on music");
    });
    window.LauncherAudio.scheduleAutoTheme(mediaItem, audioForMedia, null, () => {
      toast("Press any key to turn on music");
    });
  }

  /* ---------- Clock & Status Widgets ---------- */
  let lastClockTimeText = "";
  let lastClockDateText = "";
  let lastStatusIconKey = "";

  function tickClock() {
    const clockEl = $("#clock-time");
    const dateEl = $("#clock-date");
    const wg = ui.widgets;
    const widgetRoot = $("#clock-widget");
    if (!widgetRoot) return;

    const now = new Date();
    if (clockEl) {
      clockEl.classList.toggle("hidden", !wg.showClock);
      const nextTime = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: !wg.clock24h,
      });
      if (nextTime !== lastClockTimeText) {
        lastClockTimeText = nextTime;
        clockEl.textContent = nextTime;
      }
    }
    if (dateEl) {
      dateEl.classList.toggle("hidden", !wg.showDate);
      const nextDate = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
      if (nextDate !== lastClockDateText) {
        lastClockDateText = nextDate;
        dateEl.textContent = nextDate;
      }
    }
    renderStatusIcons();
  }

  function renderStatusIcons() {
    const box = $("#status-icons");
    if (!box) return;
    const wg = ui.widgets;
    const sfxOn = ui.audio.enableSfx || ui.audio.enableMusic;
    const key = `${Boolean(wg.showStatusIcons)}:${gamepadCount}:${Boolean(sfxOn)}`;
    if (key === lastStatusIconKey && (box.childElementCount > 0 || !wg.showStatusIcons)) return;
    lastStatusIconKey = key;
    box.classList.toggle("hidden", !wg.showStatusIcons);
    if (!wg.showStatusIcons) return;

    const padIcon = gamepadCount > 0
      ? `<span class="st-icon active" title="Controller connected (${gamepadCount})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="10" rx="5"/><path d="M7 12h4M9 10v4"/><circle cx="15.5" cy="13" r="1"/><circle cx="17.5" cy="11" r="1"/></svg></span>`
      : "";
    const soundBtn = `<button type="button" id="st-mute-btn" class="st-icon-btn ${sfxOn ? "active" : ""}" title="${sfxOn ? "Mute Launcher Audio" : "Unmute Launcher Audio"}" aria-label="Toggle Launcher Audio">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4V5z"/>${sfxOn ? '<path d="M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14"/>' : '<path d="M22 9l-6 6M16 9l6 6"/>'}</svg>
    </button>`;
    box.innerHTML = padIcon + soundBtn;
    const mb = $("#st-mute-btn");
    if (mb) {
      mb.addEventListener("click", () => {
        const next = !(ui.audio.enableSfx || ui.audio.enableMusic);
        ui.audio.enableSfx = next;
        ui.audio.enableMusic = next;
        renderStatusIcons();
        applyMedia(mediaItem, true);
        scheduleSave();
        window.LauncherAudio.showAudioOsd("Launcher Audio", next ? "On" : "Muted", next ? 1 : 0, ui.audio, next);
      });
    }
  }

  /* ---------- Universal 2D Spatial Modal Focus Helpers ---------- */
  function isElementVisible(el) {
    if (!el || el.disabled) return false;
    if (el.closest(".hidden")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getModalTargets(modal, selector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled)') {
    if (!modal) return [];
    return [...modal.querySelectorAll(selector)].filter(isElementVisible);
  }

  function getInitialContentFocusIdx(targets) {
    if (!targets || !targets.length) return 0;
    const contentIdx = targets.findIndex((el) => {
      if (el.closest(".panel-head")) return false;
      if (/(close|refresh)-btn$/i.test(el.id || "")) return false;
      return true;
    });
    return contentIdx >= 0 ? contentIdx : 0;
  }

  function findSpatialTarget(targets, curIdx, dir) {
    if (!targets || !targets.length) return 0;
    const safeIdx = Math.max(0, Math.min(targets.length - 1, curIdx));
    const cur = targets[safeIdx];
    const curR = cur.getBoundingClientRect();
    const curCx = curR.left + curR.width / 2;
    const curCy = curR.top + curR.height / 2;

    const rects = targets.map((el, idx) => {
      const r = el.getBoundingClientRect();
      return { idx, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    });

    if (dir === "down" || dir === "up") {
      const candidates = rects.filter((item) => {
        if (item.idx === safeIdx) return false;
        if (dir === "down") return item.r.top >= curR.bottom - 6 || item.cy > curCy + 14;
        return item.r.bottom <= curR.top + 6 || item.cy < curCy - 14;
      });
      if (!candidates.length) return safeIdx;
      const edgeY = dir === "down"
        ? Math.min(...candidates.map((c) => c.cy))
        : Math.max(...candidates.map((c) => c.cy));
      const band = candidates.filter((c) => Math.abs(c.cy - edgeY) <= 24);
      band.sort((a, b) => Math.abs(a.cx - curCx) - Math.abs(b.cx - curCx));
      return band[0].idx;
    }

    if (dir === "left" || dir === "right") {
      const sameRow = rects.filter((item) => {
        if (item.idx === safeIdx) return false;
        const rowTol = Math.max(14, Math.min(curR.height, item.r.height) * 0.6);
        const overlap = Math.min(curR.bottom, item.r.bottom) - Math.max(curR.top, item.r.top);
        if (overlap < 4) return false;
        if (Math.abs(item.cy - curCy) > rowTol) return false;
        return dir === "left" ? item.cx < curCx - 4 : item.cx > curCx + 4;
      });
      if (!sameRow.length) return safeIdx;
      sameRow.sort((a, b) => (dir === "left" ? b.cx - a.cx : a.cx - b.cx));
      return sameRow[0].idx;
    }
    return safeIdx;
  }

  /* ---------- Unified Add Apps & Games Hub (Discover + Installed Software + Directory + Storefronts) ---------- */
  const STOREFRONT_TABS = ["steam", "gog", "epic", "amazon", "luna", "psremote", "steamlink", "xboxgp"];
  const STOREFRONT_META = {
    steam: { source: "Steam", label: "Steam", title: "Steam Library", kind: "steam", subtitle: "Steam Account", hint: "Enter your 17-digit SteamID64 or auto-detect from local Steam login" },
    gog: { source: "GOG", label: "GOG", title: "GOG Library", kind: "heroic", subtitle: "GOG / Heroic", hint: "Link via Heroic / gogdl or GOG account name" },
    epic: { source: "Epic", label: "Epic", title: "Epic Games Library", kind: "heroic", subtitle: "Epic Games / Heroic", hint: "Link via Heroic / legendary or Epic Games display name" },
    amazon: { source: "Amazon Games", label: "Amazon Games", title: "Amazon Games Library", kind: "amazon", subtitle: "Amazon Games / Heroic (Nile)", hint: "Link via Heroic / Nile or your Amazon Games display name" },
    luna: { source: "Amazon Luna", label: "Amazon Luna", title: "Amazon Luna Cloud Library", kind: "cloud", subtitle: "Amazon Luna Cloud Gaming", hint: "Link your Amazon Luna account and launch cloud titles directly", launchUrl: "https://luna.amazon.com" },
    psremote: { source: "PS Remote Play", label: "PS Remote Play", title: "PS Remote Play (Chiaki)", kind: "remote", subtitle: "PS Remote Play / Chiaki-ng", hint: "Link your PSN / Chiaki host to stream PS4 & PS5 games" },
    steamlink: { source: "Steam Link", label: "Steam Link", title: "Steam Link Library", kind: "remote", subtitle: "Steam Link Remote Play", hint: "Link a host PC or launch Steam Link streaming directly" },
    xboxgp: { source: "Xbox Game Pass", label: "Xbox Game Pass", title: "Xbox Game Pass & Cloud", kind: "cloud", subtitle: "Xbox Game Pass / Cloud & Greenlight", hint: "Link your Xbox gamertag and launch Xbox Cloud Gaming or Greenlight", launchUrl: "https://www.xbox.com/play" },
  };
  function isStorefrontTab(id) {
    return STOREFRONT_TABS.includes(id);
  }
  function storefrontSourceFor(id) {
    return (STOREFRONT_META[id] && STOREFRONT_META[id].source) || "Steam";
  }

  const ADD_APP_TABS = ["discover", "installed", "directory", ...STOREFRONT_TABS];
  let addAppTab = "discover";
  let addAppFocusIdx = 0;
  let addAppPrevZone = "rows";
  let addSfFilter = "all"; // "all" | "installed" | "uninstalled"
  let addSfStatus = null;

  let addDirPath = "";
  let addDirParent = "";
  let addDirPlaces = [];
  let addDirCrumbs = [];
  let addDirEntries = [];
  let addDirLoading = false;

  let scannerApps = [];
  let scannerFilter = "all";
  let scannerLoadedOnce = false;

  let prepState = null;
  let prepFocusIdx = 0;
  let prepSearchSeq = 0;
  let prepFixMatchSeq = 0;

  async function focusNewlyInstalledItem(addedId, itemType, addedSource, preferredTabs = null) {
    const prepModal = $("#prepare-card-modal");
    if (prepModal) prepModal.classList.add("hidden");
    prepState = null;
    const modal = $("#add-app-modal");
    if (modal) modal.classList.add("hidden");
    clearInterval(registryPollTimer);
    registryPollTimer = null;
    zone = "rows";
    document.body.classList.remove("dock-open");
    await reloadLibrary(addedId || null);

    const found = addedId ? ITEMS.find((x) => x.id === addedId) : null;
    const effectiveType = (found && found.type) || itemType || "app";
    const effectiveSource = (found && found.source) || addedSource || "";
    const isEmu = (found && window.LauncherState.isEmulatorItem(found))
      || effectiveSource === "Emulator"
      || itemType === "emulator";
    const isStream = Boolean(found && window.LauncherState.isStreamingItem(found));
    const visibleTabs = getVisibleTopTabs();
    const defaultOrder = isEmu
      ? ["emulators", "games", "recent"]
      : (isStream
        ? ["streaming", "apps", "non_steam", "recent"]
        : (effectiveType === "app" ? ["apps", "non_steam", "recent"] : ["non_steam", "games", "recent"]));
    const preferredOrder = Array.isArray(preferredTabs) && preferredTabs.length
      ? preferredTabs.concat(defaultOrder)
      : defaultOrder;
    let targetTabIdx = -1;
    for (const tid of preferredOrder) {
      const k = visibleTabs.findIndex((t) => t.id === tid);
      if (k >= 0) { targetTabIdx = k; break; }
    }
    if (targetTabIdx >= 0) {
      switchTopTab(targetTabIdx, 0);
      topBtnIdx = targetTabIdx;
    }
    renderAll();

    if (addedId) {
      for (let r = 0; r < renderedRows.length; r++) {
        const c = renderedRows[r].items.findIndex((x) => x.id === addedId);
        if (c >= 0) {
          rowIdx = r;
          colIdx = c;
          break;
        }
      }
      updateFocusVisuals();
      positionTracks(true);
      const tile = $(".tile.focus");
      if (tile) {
        tile.classList.remove("just-installed");
        void tile.offsetWidth;
        tile.classList.add("just-installed");
        setTimeout(() => tile.classList.remove("just-installed"), 1800);
      }
    }
    flashFilters();
  }

  function updatePrepareTypeButtons() {
    if (!prepState) return;
    document.querySelectorAll("[data-prep-type]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.prepType === prepState.type);
    });
    const st = $("#prep-type-stat");
    if (st) st.textContent = prepState.type === "game" ? "Game" : "App";
  }

  function getPrepareGatesState() {
    if (!prepState) {
      return { titleOk: false, tabsOk: false, artOk: false, musicOk: false, allOk: false };
    }
    const titleVal = String($("#prep-title-input")?.value ?? prepState.title ?? "").trim();
    const titleOk = titleVal.length > 0;
    const tabsOk = (Array.isArray(prepState.selectedTabs) ? prepState.selectedTabs.length : 0)
      + (Array.isArray(prepState.selectedCustomTabIds) ? prepState.selectedCustomTabIds.length : 0) > 0;
    const artOk = Boolean(prepState.grid || prepState.logo);
    const musicOk = prepState.musicChoice === "off"
      || (prepState.musicChoice === "track" && Boolean(prepState.music));
    return {
      titleOk,
      tabsOk,
      artOk,
      musicOk,
      allOk: titleOk && tabsOk && artOk && musicOk,
    };
  }

  function syncPrepareSheetChrome() {
    if (!prepState) return;
    const gates = getPrepareGatesState();
    const titleVal = String($("#prep-title-input")?.value ?? prepState.title ?? "").trim();
    const heroTitle = $("#prep-hero-title");
    if (heroTitle) {
      heroTitle.textContent = titleVal || "Prepare Card";
      heroTitle.classList.toggle("sr-only", Boolean(prepState.logo));
    }
    const heroBg = $("#prep-hero-bg");
    if (heroBg) {
      const hUrl = prepState.hero || prepState.grid || "";
      heroBg.style.backgroundImage = hUrl ? cssUrl(hUrl) : "";
    }
    const heroLogo = $("#prep-hero-logo");
    if (heroLogo) {
      heroLogo.innerHTML = prepState.logo
        ? `<img src="${safeMediaUrl(prepState.logo)}" alt="" referrerpolicy="no-referrer">`
        : "";
    }
    const srcBadge = $("#prep-source-badge");
    if (srcBadge) srcBadge.textContent = (prepState.appItem && prepState.appItem.source) || "Added";
    const typeStat = $("#prep-type-stat");
    if (typeStat) typeStat.textContent = prepState.type === "game" ? "Game" : "App";

    const gateLabels = {
      title: gates.titleOk ? "Title ✓" : "Title *",
      tabs: gates.tabsOk ? "Top Tabs ✓" : "Top Tabs *",
      art: gates.artOk ? "Box / Logo ✓" : "Box / Logo *",
      music: gates.musicOk ? (prepState.musicChoice === "off" ? "Music: Off ✓" : "Music ✓") : "Music *",
    };
    const gateBools = { title: gates.titleOk, tabs: gates.tabsOk, art: gates.artOk, music: gates.musicOk };
    document.querySelectorAll("#prep-gates .prep-gate-pill").forEach((pill) => {
      const k = pill.dataset.gate;
      if (!k) return;
      pill.classList.toggle("done", Boolean(gateBools[k]));
      pill.textContent = gateLabels[k] || k;
    });

    const musicBarBtn = $("#prep-bar-music-btn");
    if (musicBarBtn) {
      const musicOn = prepState.musicChoice === "track" && Boolean(prepState.music);
      musicBarBtn.classList.toggle("music-on", musicOn);
      musicBarBtn.classList.toggle("music-off", !musicOn);
      musicBarBtn.title = prepState.musicChoice === "off"
        ? "Theme Music: Off"
        : (musicOn ? ("Theme Music: " + (prepState.musicTitle || "Selected")) : "Theme Music Required (Choose Track or Off)");
    }

    const confirmBtn = $("#prep-confirm-btn");
    if (confirmBtn) {
      confirmBtn.classList.toggle("ready", gates.allOk);
    }
  }

  function renderPrepareTabAssignments() {
    const wrap = $("#prep-tab-assign-wrap");
    if (!wrap || !prepState) return;
    const choices = [
      { id: "games", label: "Games", custom: false },
      { id: "apps", label: "Apps", custom: false },
      { id: "streaming", label: "Streaming", custom: false },
      { id: "non_steam", label: "Non-Steam", custom: false },
      { id: "emulators", label: "Emulators", custom: false },
      { id: "steam", label: "Steam", custom: false },
      { id: "gog", label: "GOG", custom: false },
      { id: "epic", label: "Epic", custom: false },
    ].concat(
      (Array.isArray(ui.customTabs) ? ui.customTabs : [])
        .filter((ct) => ct && ct.id && ct.label)
        .map((ct) => ({ id: ct.id, label: ct.label, custom: true }))
    );

    wrap.innerHTML = "";
    choices.forEach((tc) => {
      const listRef = tc.custom ? prepState.selectedCustomTabIds : prepState.selectedTabs;
      const checked = listRef.includes(tc.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "s2-multi-btn" + (checked ? " checked" : "");
      btn.innerHTML = `<span class="srow-check">${checked ? "✓" : ""}</span><span>${escapeHtml(tc.label)}</span>`;
      btn.addEventListener("click", () => {
        if (!prepState) return;
        const arr = tc.custom ? prepState.selectedCustomTabIds : prepState.selectedTabs;
        const i = arr.indexOf(tc.id);
        if (i >= 0) arr.splice(i, 1);
        else arr.push(tc.id);
        renderPrepareTabAssignments();
        syncPrepareSheetChrome();
        updatePrepareFocusRing(false);
      });
      wrap.appendChild(btn);
    });
    syncPrepareSheetChrome();
  }

  function renderPrepareFixMatchDrawer() {
    const drawer = $("#prep-fix-match-drawer");
    const btn = $("#prep-fix-match-btn");
    if (btn && prepState) {
      btn.classList.toggle("active", Boolean(prepState.fixMatchOpen));
      btn.textContent = prepState.fixMatchOpen ? "Hide Fix Match" : "Fix Match…";
    }
    if (!drawer || !prepState) return;
    drawer.classList.toggle("hidden", !prepState.fixMatchOpen);
    if (!prepState.fixMatchOpen) return;

    if (prepState.fixMatchLoading) {
      drawer.innerHTML = '<div class="scanner-empty">Searching Steam &amp; SteamGridDB matches…</div>';
      return;
    }
    const matches = Array.isArray(prepState.fixMatchMatches) ? prepState.fixMatchMatches : [];
    if (!matches.length) {
      drawer.innerHTML = '<div class="scanner-empty">No matches found — edit the Display Title and click Save / Search.</div>';
      return;
    }
    drawer.innerHTML = "";
    const list = document.createElement("div");
    list.className = "gd-fm-results";
    matches.slice(0, 12).forEach((m) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "gd-fm-row";
      const srcTag = m.source === "steam" ? "Steam" : "SteamGridDB";
      const artUrl = m.thumb || m.hero || "";
      row.innerHTML = `
        <div class="gd-fm-thumb">${artUrl ? `<img src="${safeMediaUrl(artUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "<span>?</span>"}</div>
        <div class="gd-fm-meta">
          <strong>${escapeHtml(m.title || m.name || "Unknown")}</strong>
          <small>${escapeHtml(srcTag)}${m.steamAppId ? " · AppID " + m.steamAppId : (m.sgdbId ? " · SGDB #" + m.sgdbId : "")}</small>
        </div>
        <span class="gd-fm-apply">Use Match</span>
      `;
      row.addEventListener("click", () => {
        if (!prepState) return;
        const matchedTitle = m.title || m.name || prepState.title;
        prepState.title = matchedTitle;
        const inp = $("#prep-title-input");
        if (inp) inp.value = matchedTitle;
        prepState.fixMatchOpen = false;
        renderPrepareFixMatchDrawer();
        syncPrepareSheetChrome();
        if (m.sgdbId) {
          selectPrepareSgdbMatch({ id: m.sgdbId, name: matchedTitle });
        } else {
          searchPrepareMedia();
        }
        toast(`Matched "${matchedTitle}"`);
      });
      list.appendChild(row);
    });
    drawer.appendChild(list);
  }

  async function runPrepareFixMatchSearch() {
    if (!prepState) return;
    const q = String($("#prep-title-input")?.value || prepState.title || prepState.appItem.title || "").trim();
    if (!q) return;
    prepState.fixMatchLoading = true;
    renderPrepareFixMatchDrawer();
    const mySeq = ++prepFixMatchSeq;
    try {
      const r = await fetch(`/api/fix-match/search?q=${encodeURIComponent(q)}`);
      const j = await r.json().catch(() => ({}));
      if (!prepState || mySeq !== prepFixMatchSeq) return;
      prepState.fixMatchMatches = Array.isArray(j.results) ? j.results : [];
    } catch (e) {
      if (!prepState || mySeq !== prepFixMatchSeq) return;
      prepState.fixMatchMatches = [];
    }
    prepState.fixMatchLoading = false;
    renderPrepareFixMatchDrawer();
    updatePrepareFocusRing(false);
  }

  function applyPrepareLinuxIcon(iconObj, targetKind) {
    if (!prepState || !iconObj || !iconObj.svg) return;
    const kind = targetKind === "logo" ? "logo" : "grid";
    const w = kind === "logo" ? 800 : 600;
    const h = kind === "logo" ? 350 : 900;
    const img = new Image();
    img.onload = () => {
      if (!prepState) return;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx2d = canvas.getContext("2d");
      if (kind === "grid") {
        const g = ctx2d.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, "#0f172a");
        g.addColorStop(1, "#1e293b");
        ctx2d.fillStyle = g;
        ctx2d.fillRect(0, 0, w, h);
      } else {
        ctx2d.clearRect(0, 0, w, h);
      }
      const padScale = kind === "logo" ? 0.72 : 0.62;
      const side = Math.min(w, h) * padScale;
      ctx2d.drawImage(img, (w - side) / 2, (h - side) / 2, side, side);
      const dataUrl = kind === "logo" ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.92);
      prepState[kind] = dataUrl;
      prepState.linuxIconsOpen = false;
      renderPrepareLinuxIconsDrawer();
      renderPrepareArtChoices();
      syncPrepareSheetChrome();
      updatePrepareFocusRing(false);
      toast(`Applied Linux Icon "${iconObj.label}" to ${kind === "logo" ? "Game Logo" : "Box Art"}`);
    };
    img.src = "data:image/svg+xml;utf8," + encodeURIComponent(iconObj.svg);
  }

  function renderPrepareLinuxIconsDrawer() {
    const drawer = $("#prep-linux-icons-drawer");
    const toggleBtn = $("#prep-linux-icons-btn");
    if (toggleBtn && prepState) {
      toggleBtn.classList.toggle("active", Boolean(prepState.linuxIconsOpen));
    }
    if (!drawer || !prepState) return;
    drawer.classList.toggle("hidden", !prepState.linuxIconsOpen);
    if (!prepState.linuxIconsOpen) return;
    const icons = Array.isArray(window.CouchBasicLinuxIcons) ? window.CouchBasicLinuxIcons : [];
    drawer.innerHTML = "";
    icons.forEach((ic) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "gd-ca-icon-btn";
      b.title = ic.label;
      b.innerHTML = `${ic.svg}<span>${escapeHtml(ic.label)}</span>`;
      b.addEventListener("click", () => {
        if (!prepState) return;
        const tgtKind = prepState.artKind === "logo" ? "logo" : "grid";
        applyPrepareLinuxIcon(ic, tgtKind);
      });
      drawer.appendChild(b);
    });
  }

  function renderPrepareArtChoices() {
    const box = $("#prep-art-box");
    const meta = $("#prep-art-meta");
    const choices = $("#prep-art-choices");
    const artGrid = $("#prep-art-grid");
    const artPane = $("#prep-art-pane");
    const musicPane = $("#prep-music-pane");
    if (!prepState) return;
    const activeTab = prepState.tab || "grid";
    document.querySelectorAll("[data-prep-tab]").forEach((btn) => {
      const on = btn.dataset.prepTab === activeTab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
    if (artPane) artPane.classList.toggle("hidden", activeTab === "music");
    if (musicPane) musicPane.classList.toggle("hidden", activeTab !== "music");
    syncPrepareSheetChrome();
    if (activeTab === "music") {
      renderPrepareMusicList();
      return;
    }

    const kind = ["grid", "hero", "logo"].includes(activeTab) ? activeTab : "grid";
    prepState.artKind = kind;
    const curUrl = prepState[kind] || "";
    const list = (prepState.assetsByKind && Array.isArray(prepState.assetsByKind[kind])) ? prepState.assetsByKind[kind] : [];
    const idx = Math.max(0, Number((prepState.artIndex && prepState.artIndex[kind]) || 0));

    if (box) {
      box.classList.toggle("kind-hero", kind === "hero");
      box.classList.toggle("kind-logo", kind === "logo");
      box.classList.toggle("hero-preview", kind === "hero" || kind === "logo");
      if (curUrl) {
        box.innerHTML = `<img src="${safeMediaUrl(curUrl)}" alt="" referrerpolicy="no-referrer">`;
      } else {
        box.textContent = prepState.artLoading ? "Searching…" : "Empty";
      }
    }
    if (meta) {
      const slotName = kind === "hero" ? "Hero Banner" : (kind === "logo" ? "Game Logo" : "Box Art");
      if (prepState.artLoading) meta.textContent = "Searching SteamGridDB…";
      else if (String(curUrl).startsWith("data:")) meta.textContent = `${slotName}: Custom Image / Linux Icon ✓`;
      else if (list.length) meta.textContent = `${slotName} ${Math.min(idx + 1, list.length)} / ${list.length}${prepState.selectedMatchName ? " · " + prepState.selectedMatchName : ""}`;
      else if (prepState.selectedMatchName) meta.textContent = `Match: ${prepState.selectedMatchName} (No ${slotName})`;
      else meta.textContent = `Pick ${slotName} or use Basic Linux Icons`;
    }
    if (choices) {
      choices.innerHTML = "";
      (prepState.matches || []).slice(0, 6).forEach((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ed-mini" + (prepState.sgdbId === m.id ? " active" : "");
        b.textContent = m.name;
        b.addEventListener("click", () => selectPrepareSgdbMatch(m));
        choices.appendChild(b);
      });
    }
    renderPrepareLinuxIconsDrawer();
    if (artGrid) {
      artGrid.classList.toggle("kind-hero", kind === "hero");
      artGrid.classList.toggle("kind-logo", kind === "logo");
      artGrid.innerHTML = "";
      if (prepState.artLoading && !list.length) {
        artGrid.innerHTML = '<div class="scanner-empty">Loading SteamGridDB artwork…</div>';
      } else if (!list.length) {
        artGrid.innerHTML = '<div class="scanner-empty">No SteamGridDB options in this slot — upload custom art or pick a Basic Linux Icon.</div>';
      } else {
        list.slice(0, 24).forEach((asset, aIdx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          const isSel = (asset.url && curUrl === asset.url) || aIdx === idx;
          btn.className = "prep-art-thumb"
            + (kind === "hero" ? " kind-hero" : (kind === "logo" ? " kind-logo" : ""))
            + (isSel ? " active" : "");
          btn.title = asset.style ? `${asset.style} (${asset.width || "?"}×${asset.height || "?"})` : "Select artwork";
          btn.innerHTML = `<img src="${safeMediaUrl(asset.thumb || asset.url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
          btn.addEventListener("click", () => selectPrepareArtAsset(kind, aIdx));
          artGrid.appendChild(btn);
        });
      }
    }
  }

  function setPrepareTab(tab) {
    if (!prepState || !["grid", "hero", "logo", "music"].includes(tab)) return;
    prepState.tab = tab;
    if (tab !== "music") prepState.artKind = tab;
    renderPrepareArtChoices();
    updatePrepareFocusRing(false);
  }

  function selectPrepareArtAsset(kind, idx) {
    if (!prepState || !["grid", "hero", "logo"].includes(kind)) return;
    const list = (prepState.assetsByKind && Array.isArray(prepState.assetsByKind[kind])) ? prepState.assetsByKind[kind] : [];
    const chosen = list[idx];
    if (!chosen || !chosen.url) return;
    prepState.artIndex[kind] = idx;
    prepState[kind] = chosen.url;
    renderPrepareArtChoices();
    updatePrepareFocusRing(false);
  }

  function renderPrepareMusicList() {
    const listEl = $("#prep-music-list");
    if (!listEl || !prepState) return;
    if (prepState.musicLoading) {
      listEl.innerHTML = '<div class="scanner-empty">Searching theme tracks…</div>';
      return;
    }
    listEl.innerHTML = "";
    const isOff = prepState.musicChoice === "off";
    const noneBtn = document.createElement("button");
    noneBtn.type = "button";
    noneBtn.className = "ed-mini" + (isOff ? " active" : "");
    noneBtn.textContent = isOff ? "Theme Music: Off (Checked ✓)" : "Check Off — No Theme Music";
    noneBtn.addEventListener("click", () => {
      if (!prepState) return;
      prepState.musicChoice = "off";
      prepState.music = "";
      prepState.musicTitle = "";
      prepState.musicSource = "";
      prepState.previewingUrl = "";
      window.LauncherAudio.stopMusic();
      renderPrepareMusicList();
      syncPrepareSheetChrome();
      updatePrepareFocusRing(false);
    });
    listEl.appendChild(noneBtn);

    const cands = prepState.musicCandidates || [];
    if (!cands.length) {
      const empty = document.createElement("div");
      empty.className = "scanner-empty";
      empty.textContent = "No theme music tracks found for this title — check Off above to proceed.";
      listEl.appendChild(empty);
      return;
    }
    cands.slice(0, 8).forEach((cand) => {
      const row = document.createElement("div");
      row.className = "scanner-row";
      const info = document.createElement("div");
      info.className = "scanner-row-meta";
      info.innerHTML = `<strong>${escapeHtml(cand.title || "Theme Track")}</strong><span>${escapeHtml(cand.source || "OST")}</span>`;
      const acts = document.createElement("div");
      acts.className = "scanner-row-acts";

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "ed-mini";
      prevBtn.textContent = prepState.previewingUrl === cand.url ? "Stop" : "Preview";
      prevBtn.addEventListener("click", () => {
        if (!prepState) return;
        if (prepState.previewingUrl === cand.url) {
          prepState.previewingUrl = "";
          window.LauncherAudio.stopMusic();
        } else {
          prepState.previewingUrl = cand.url;
          window.LauncherAudio.previewTrack(cand.url, ui.audio);
        }
        renderPrepareMusicList();
        updatePrepareFocusRing(false);
      });

      const selBtn = document.createElement("button");
      selBtn.type = "button";
      const isSelected = prepState.musicChoice === "track" && prepState.music === cand.url;
      selBtn.className = isSelected ? "ed-mini active" : "ed-btn primary";
      selBtn.textContent = isSelected ? "Selected ✓" : "Use";
      selBtn.addEventListener("click", () => {
        if (!prepState) return;
        prepState.musicChoice = "track";
        prepState.music = cand.url;
        prepState.musicTitle = cand.title || "";
        prepState.musicSource = cand.source || "";
        prepState.previewingUrl = cand.url;
        window.LauncherAudio.previewTrack(cand.url, ui.audio);
        renderPrepareMusicList();
        syncPrepareSheetChrome();
        updatePrepareFocusRing(false);
      });

      acts.append(prevBtn, selBtn);
      row.append(info, acts);
      listEl.appendChild(row);
    });
  }

  async function selectPrepareSgdbMatch(match) {
    if (!prepState || !match) return;
    prepState.sgdbId = match.id;
    prepState.selectedMatchName = match.name;
    prepState.artLoading = true;
    renderPrepareArtChoices();
    const mySeq = prepSearchSeq;
    try {
      const [gRes, hRes, lRes] = await Promise.all([
        fetch(`/api/sgdb/assets?gameId=${encodeURIComponent(match.id)}&kind=grid&types=all`).then((r) => r.json()).catch(() => ({})),
        fetch(`/api/sgdb/assets?gameId=${encodeURIComponent(match.id)}&kind=hero&types=all`).then((r) => r.json()).catch(() => ({})),
        fetch(`/api/sgdb/assets?gameId=${encodeURIComponent(match.id)}&kind=logo&types=all`).then((r) => r.json()).catch(() => ({})),
      ]);
      if (!prepState || mySeq !== prepSearchSeq) return;
      const gList = Array.isArray(gRes.assets) ? gRes.assets : [];
      const hList = Array.isArray(hRes.assets) ? hRes.assets : [];
      const lList = Array.isArray(lRes.assets) ? lRes.assets : [];
      prepState.assetsByKind = { grid: gList, hero: hList, logo: lList };
      prepState.artIndex = { grid: 0, hero: 0, logo: 0 };
      if (!String(prepState.grid || "").startsWith("data:") && gList[0] && gList[0].url) prepState.grid = gList[0].url;
      if (!String(prepState.hero || "").startsWith("data:") && hList[0] && hList[0].url) prepState.hero = hList[0].url;
      if (!String(prepState.logo || "").startsWith("data:") && lList[0] && lList[0].url) prepState.logo = lList[0].url;
    } catch (e) {}
    if (!prepState || mySeq !== prepSearchSeq) return;
    prepState.artLoading = false;
    renderPrepareArtChoices();
    syncPrepareSheetChrome();
    updatePrepareFocusRing(false);
  }

  async function searchPrepareMedia() {
    if (!prepState) return;
    const q = String(prepState.title || prepState.appItem.title || "").trim();
    if (!q) return;
    const mySeq = ++prepSearchSeq;
    prepState.artLoading = true;
    prepState.musicLoading = true;
    renderPrepareArtChoices();
    renderPrepareMusicList();

    fetch(`/api/sgdb/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(prepState.type)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!prepState || mySeq !== prepSearchSeq) return;
        const matches = Array.isArray(j.results) ? j.results : [];
        prepState.matches = matches;
        if (matches[0]) {
          selectPrepareSgdbMatch(matches[0]);
        } else {
          prepState.artLoading = false;
          renderPrepareArtChoices();
        }
      })
      .catch(() => {
        if (!prepState || mySeq !== prepSearchSeq) return;
        prepState.artLoading = false;
        renderPrepareArtChoices();
      });

    fetch(`/api/theme/search?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!prepState || mySeq !== prepSearchSeq) return;
        prepState.musicCandidates = Array.isArray(j.candidates) ? j.candidates : [];
        prepState.musicLoading = false;
        renderPrepareMusicList();
        updatePrepareFocusRing(false);
      })
      .catch(() => {
        if (!prepState || mySeq !== prepSearchSeq) return;
        prepState.musicCandidates = [];
        prepState.musicLoading = false;
        renderPrepareMusicList();
      });
  }

  function updatePrepareFocusRing(resetInitial = false) {
    const modal = $("#prepare-card-modal");
    if (!modal || zone !== "prepare-card") return;
    const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
    if (!targets.length) return;
    if (resetInitial || prepFocusIdx < 0 || prepFocusIdx >= targets.length) {
      const inpIdx = targets.findIndex((el) => el.id === "prep-title-input");
      prepFocusIdx = inpIdx >= 0 ? inpIdx : getInitialContentFocusIdx(targets);
    }
    targets.forEach((el, idx) => {
      const on = idx === prepFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function openPrepareCardModal(appItem, onImported = null, onCancelled = null) {
    const modal = $("#prepare-card-modal");
    if (!modal || !appItem) return;
    const cmdDesc = appItem._path || (Array.isArray(appItem._argv) ? appItem._argv.join(" ") : "");
    prepState = {
      appItem,
      title: appItem.title || "App",
      type: appItem.type === "game" ? "game" : "app",
      tab: "grid",
      grid: "",
      hero: "",
      logo: "",
      artKind: "grid",
      assetsByKind: { grid: [], hero: [], logo: [] },
      artIndex: { grid: 0, hero: 0, logo: 0 },
      sgdbId: null,
      selectedMatchName: "",
      matches: [],
      artLoading: true,
      music: "",
      musicTitle: "",
      musicSource: "",
      musicChoice: "",
      musicCandidates: [],
      musicLoading: true,
      previewingUrl: "",
      selectedTabs: [],
      selectedCustomTabIds: [],
      fixMatchOpen: false,
      fixMatchLoading: false,
      fixMatchMatches: [],
      linuxIconsOpen: false,
      prevZone: zone,
      onImported: typeof onImported === "function" ? onImported : null,
      onCancelled: typeof onCancelled === "function" ? onCancelled : null,
    };
    const sub = $("#prep-source-sub");
    if (sub) sub.textContent = `${appItem.source || "System"} · ${cmdDesc || "Select title, top tabs, art, and music (or off)"}`;
    const titleInp = $("#prep-title-input");
    if (titleInp) titleInp.value = prepState.title;
    updatePrepareTypeButtons();
    renderPrepareTabAssignments();
    renderPrepareFixMatchDrawer();
    renderPrepareArtChoices();
    syncPrepareSheetChrome();
    modal.classList.remove("hidden");
    zone = "prepare-card";
    searchPrepareMedia();
    updatePrepareFocusRing(true);
  }

  function closePrepareCardModal() {
    const modal = $("#prepare-card-modal");
    if (modal) modal.classList.add("hidden");
    window.LauncherAudio.stopMusic();
    const cancelCb = prepState && prepState.onCancelled;
    const restore = (prepState && prepState.prevZone) || "add-app";
    prepState = null;
    if (typeof cancelCb === "function") {
      cancelCb();
      return;
    }
    zone = restore;
    if (zone === "add-app") updateAddAppFocusRing(false);
    else updateFocusVisuals();
  }

  function flashPrepGateAlert(el) {
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove("gate-alert");
    void el.offsetWidth;
    el.classList.add("gate-alert");
    setTimeout(() => el.classList.remove("gate-alert"), 1200);
  }

  async function confirmPrepareImport() {
    if (!prepState || prepState.submitting) return;
    const gates = getPrepareGatesState();
    if (!gates.allOk) {
      const missing = [];
      if (!gates.titleOk) missing.push("Display Title");
      if (!gates.tabsOk) missing.push("Top Navigation Tab");
      if (!gates.artOk) missing.push("Box Art / Game Logo");
      if (!gates.musicOk) missing.push("Theme Music (or Off)");
      toast("Required to finish: " + missing.join(", "));
      if (!gates.titleOk) flashPrepGateAlert($("#prep-gate-general"));
      else if (!gates.tabsOk) flashPrepGateAlert($("#prep-gate-tabs"));
      else if (!gates.artOk) {
        if (prepState.tab === "music") setPrepareTab("grid");
        flashPrepGateAlert($("#prep-art-pane"));
      } else if (!gates.musicOk) {
        setPrepareTab("music");
        flashPrepGateAlert($("#prep-music-pane"));
      }
      return;
    }

    prepState.submitting = true;
    const btn = $("#prep-confirm-btn");
    const btnSpan = btn ? btn.querySelector("span") : null;
    if (btn) btn.disabled = true;
    if (btnSpan) btnSpan.textContent = "Adding Card…";
    const title = String($("#prep-title-input")?.value || prepState.title || prepState.appItem.title).trim();
    const chosenTabs = prepState.selectedTabs.slice();
    const chosenCustomTabs = prepState.selectedCustomTabIds.slice();
    const musicOff = prepState.musicChoice === "off";
    const payloadApp = Object.assign({}, prepState.appItem, {
      title: title || prepState.appItem.title,
      type: prepState.type,
      grid: prepState.grid || undefined,
      hero: prepState.hero || undefined,
      logo: prepState.logo || undefined,
      sgdbId: prepState.sgdbId || undefined,
      music: musicOff ? undefined : (prepState.music || undefined),
      musicTitle: musicOff ? undefined : (prepState.musicTitle || undefined),
      musicSource: musicOff ? undefined : (prepState.musicSource || undefined),
      musicDisabled: musicOff,
      tabAssignments: chosenTabs,
      customTabIds: chosenCustomTabs,
    });
    try {
      const r = await fetch("/api/system/install-app", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app: payloadApp }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        const addedId = j.id || null;
        if (addedId) {
          if (!ui.tabAssignments || typeof ui.tabAssignments !== "object" || Array.isArray(ui.tabAssignments)) {
            ui.tabAssignments = {};
          }
          if (chosenTabs.length) ui.tabAssignments[addedId] = chosenTabs.slice();
          if (chosenCustomTabs.length && Array.isArray(ui.customTabs)) {
            ui.customTabs.forEach((ct) => {
              if (!ct || !chosenCustomTabs.includes(ct.id)) return;
              if (!Array.isArray(ct.itemIds)) ct.itemIds = [];
              if (!ct.itemIds.includes(addedId)) ct.itemIds.push(addedId);
            });
          }
          if (musicOff) {
            if (!Array.isArray(ui.mutedThemeIds)) ui.mutedThemeIds = [];
            if (!ui.mutedThemeIds.includes(addedId)) ui.mutedThemeIds.push(addedId);
          }
          scheduleSave();
          persistUiConfig();
        }
        prepState.appItem.alreadyAdded = true;
        window.LauncherAudio.stopMusic();
        toast(`Imported "${payloadApp.title}" into library!`);
        renderScannerResults();
        const customCb = prepState.onImported;
        if (typeof customCb === "function") {
          const modal = $("#prepare-card-modal");
          if (modal) modal.classList.add("hidden");
          prepState = null;
          await reloadLibrary(addedId);
          customCb(addedId);
        } else {
          await focusNewlyInstalledItem(
            addedId,
            payloadApp.type,
            payloadApp.source,
            chosenTabs.concat(chosenCustomTabs)
          );
        }
      } else {
        toast((j && j.error) || "Import failed");
      }
    } catch (e) {
      toast("Import request error");
    } finally {
      if (btn) btn.disabled = false;
      if (btnSpan) btnSpan.textContent = "Complete Setup & Add";
      if (prepState) prepState.submitting = false;
    }
  }

  const ADD_DIR_ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>',
    desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    downloads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>',
    pictures: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>',
    games: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 12.5h4M9 10.5v4"/><circle cx="15.5" cy="13.5" r="1"/><circle cx="17.5" cy="11.5" r="1"/></svg>',
    apps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 13h18"/><circle cx="17" cy="15.5" r="1"/></svg>',
    usb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="7" width="12" height="13" rx="2"/><path d="M9 7V3h6v4"/><path d="M10 12h4"/></svg>',
    root: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="1"/><circle cx="7" cy="17" r="1"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 012-2h4.2a2 2 0 011.4.58L12.4 6.4A1 1 0 0013.1 6.7H19a2 2 0 012 2V18a2 2 0 01-2 2H5a2 2 0 01-2-2V6z"/></svg>',
    exe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M8 9h8M8 13h5M8 17h3"/></svg>',
    sh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M12 15h5"/></svg>',
    appimage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2z"/><path d="M12 22V11.5M20 6.5l-8 5-8-5"/></svg>',
    desktopFile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h9l5 5v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M14 3v6h6"/></svg>',
  };

  let addDirSelectedEntry = null;

  function getAddDirEntryIcon(entry) {
    if (!entry || entry.dir || entry.kind === "dir") return { svg: ADD_DIR_ICONS.folder, cls: "kind-dir" };
    if (entry.kind === "exe") return { svg: ADD_DIR_ICONS.exe, cls: "kind-exe" };
    if (entry.kind === "sh") return { svg: ADD_DIR_ICONS.sh, cls: "kind-sh" };
    if (entry.kind === "appimage") return { svg: ADD_DIR_ICONS.appimage, cls: "kind-appimage" };
    if (entry.kind === "desktop") return { svg: ADD_DIR_ICONS.desktopFile, cls: "kind-desktop" };
    return { svg: ADD_DIR_ICONS.appimage, cls: "kind-bin" };
  }

  function openAddDirEntry(entry) {
    if (!entry) return;
    if (entry.dir) {
      loadAddDir(entry.path);
      return;
    }
    const fileName = String(entry.name || entry.path.split("/").pop() || "App");
    const cleanTitle = fileName.replace(/\.(exe|sh|appimage|desktop)$/i, "").replace(/[_.]+/g, " ").trim() || "Custom App";
    const lower = fileName.toLowerCase();
    const guessedType = /\.(sh|appimage|exe)$/i.test(lower) ? "game" : "app";
    openPrepareCardModal(
      { title: cleanTitle, type: guessedType, source: "Added", _kind: "custom", _path: entry.path },
      (addedId) => focusNewlyInstalledItem(addedId, guessedType, "Added"),
      () => {
        const modal = $("#add-app-modal");
        if (modal) modal.classList.remove("hidden");
        zone = "add-app";
        syncAddAppPanes();
        updateAddAppFocusRing(false);
      }
    );
  }

  function renderAddDirPreview(entry) {
    const box = $("#add-dir-preview");
    if (!box) return;
    box.innerHTML = "";
    if (!entry) {
      box.innerHTML = '<div class="fb-preview-empty">Select a folder or executable file to inspect details</div>';
      return;
    }
    const iconInfo = getAddDirEntryIcon(entry);
    const thumb = document.createElement("div");
    thumb.className = "fb-preview-thumb";
    const big = document.createElement("div");
    big.className = "fb-preview-icon " + iconInfo.cls;
    big.innerHTML = iconInfo.svg;
    thumb.appendChild(big);

    const name = document.createElement("div");
    name.className = "fb-preview-name";
    name.textContent = entry.name || entry.path;

    const meta = document.createElement("div");
    meta.className = "fb-preview-meta";
    const typeLabel = entry.dir ? "Folder" : String(entry.kind || "Executable").toUpperCase();
    const sizeLabel = entry.dir ? "—" : (entry.size ? formatDownloadSize(entry.size) : "—");
    meta.innerHTML = `
      <div><span>Type</span><b>${escapeHtml(typeLabel)}</b></div>
      <div><span>Size</span><b class="tabular">${escapeHtml(sizeLabel)}</b></div>
      <div class="fb-preview-path"><span>Path</span><b>${escapeHtml(entry.path || "")}</b></div>
    `;

    const actBtn = document.createElement("button");
    actBtn.type = "button";
    actBtn.className = "ed-btn primary add-dir-preview-act";
    actBtn.textContent = entry.dir ? "Open Folder" : "Prepare Card…";
    actBtn.addEventListener("click", () => openAddDirEntry(entry));

    box.append(thumb, name, meta, actBtn);
  }

  function renderAddDir() {
    const placesEl = $("#add-dir-places");
    const crumbsEl = $("#add-dir-crumbs");
    const listEl = $("#add-dir-list");
    const upBtn = $("#add-dir-up-btn");
    if (!listEl) return;
    if (upBtn) upBtn.disabled = !addDirParent || addDirParent === addDirPath;

    if (placesEl) {
      placesEl.innerHTML = "";
      let lastGroup = "";
      addDirPlaces.forEach((p) => {
        if (p.group && p.group !== lastGroup) {
          lastGroup = p.group;
          const g = document.createElement("div");
          g.className = "fb-place-group";
          g.textContent = p.group;
          placesEl.appendChild(g);
        }
        const b = document.createElement("button");
        b.type = "button";
        b.className = "fb-place-btn" + (addDirPath === p.path ? " active" : "");
        b.setAttribute("aria-label", "Open " + (p.name || p.path));

        const ic = document.createElement("span");
        ic.className = "fb-place-icon";
        ic.innerHTML = ADD_DIR_ICONS[p.icon] || ADD_DIR_ICONS.folder;

        const txt = document.createElement("span");
        txt.className = "fb-place-text";
        const nm = document.createElement("span");
        nm.className = "fb-place-name";
        nm.textContent = p.name || p.path;
        txt.appendChild(nm);
        if (p.sub) {
          const sub = document.createElement("span");
          sub.className = "fb-place-sub";
          sub.textContent = p.sub;
          txt.appendChild(sub);
        }
        b.append(ic, txt);
        b.addEventListener("click", () => loadAddDir(p.path));
        placesEl.appendChild(b);
      });
    }

    if (crumbsEl) {
      crumbsEl.innerHTML = "";
      if (!addDirCrumbs.length) {
        const sp = document.createElement("span");
        sp.className = "fb-crumb-current";
        sp.textContent = addDirPath || "Places";
        crumbsEl.appendChild(sp);
      } else {
        addDirCrumbs.forEach((c, idx) => {
          if (idx > 0) {
            const sep = document.createElement("span");
            sep.className = "fb-crumb-sep";
            sep.textContent = "›";
            crumbsEl.appendChild(sep);
          }
          const cb = document.createElement("button");
          cb.type = "button";
          cb.className = "fb-crumb" + (idx === addDirCrumbs.length - 1 ? " current" : "");
          cb.textContent = c.name === "/" ? "Root" : (c.name || "/");
          cb.addEventListener("click", () => loadAddDir(c.path));
          crumbsEl.appendChild(cb);
        });
      }
    }

    if (addDirLoading) {
      listEl.innerHTML = '<div class="scanner-empty">Loading folder contents…</div>';
      renderAddDirPreview(null);
      return;
    }

    const q = String($("#add-dir-search")?.value || "").trim().toLowerCase();
    const filtered = addDirEntries.filter((e) => !q || String(e.name || "").toLowerCase().includes(q));
    listEl.innerHTML = "";
    if (!filtered.length) {
      listEl.innerHTML = '<div class="fb-empty">No matching folders or runnable files in this folder.</div>';
      addDirSelectedEntry = null;
      renderAddDirPreview(null);
      return;
    }
    if (!addDirSelectedEntry || !filtered.some((e) => e.path === addDirSelectedEntry.path)) {
      addDirSelectedEntry = filtered[0];
    }
    filtered.forEach((entry) => {
      const iconInfo = getAddDirEntryIcon(entry);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fb-row" + (entry.dir ? " is-dir" : " is-file") + (addDirSelectedEntry && addDirSelectedEntry.path === entry.path ? " selected" : "");
      btn.setAttribute("role", "option");

      const ic = document.createElement("span");
      ic.className = "fb-row-icon " + iconInfo.cls;
      ic.innerHTML = iconInfo.svg;

      const nm = document.createElement("span");
      nm.className = "fb-row-name";
      nm.textContent = entry.name || entry.path;

      const kindLabel = entry.dir ? "Folder" : String(entry.kind || "File").toUpperCase();
      const kd = document.createElement("span");
      kd.className = "fb-row-kind";
      kd.textContent = kindLabel;

      const sz = document.createElement("span");
      sz.className = "fb-row-size tabular";
      sz.textContent = entry.dir ? "" : (entry.size ? formatDownloadSize(entry.size) : "");

      btn.append(ic, nm, kd, sz);
      btn.addEventListener("mouseenter", () => {
        addDirSelectedEntry = entry;
        renderAddDirPreview(entry);
      });
      btn.addEventListener("focus", () => {
        addDirSelectedEntry = entry;
        renderAddDirPreview(entry);
      });
      btn.addEventListener("click", () => {
        addDirSelectedEntry = entry;
        renderAddDirPreview(entry);
        openAddDirEntry(entry);
      });
      listEl.appendChild(btn);
    });
    renderAddDirPreview(addDirSelectedEntry);
  }

  async function loadAddDir(pathStr) {
    const reqToken = addAppTabToken;
    addDirLoading = true;
    addDirSelectedEntry = null;
    if (zone === "add-app" && addAppTab === "directory") renderAddDir();
    try {
      const qs = new URLSearchParams({ mode: "exec" });
      if (pathStr) qs.set("path", pathStr);
      const r = await fetch("/api/browse?" + qs.toString());
      const j = await r.json().catch(() => ({}));
      if (r.ok && j) {
        addDirPath = j.path || "";
        addDirParent = j.parent || "";
        addDirPlaces = Array.isArray(j.places) ? j.places : [];
        addDirCrumbs = Array.isArray(j.breadcrumbs) ? j.breadcrumbs : [];
        addDirEntries = Array.isArray(j.entries) ? j.entries : [];
      }
    } catch (e) {}
    addDirLoading = false;
    if (reqToken !== addAppTabToken || zone !== "add-app" || addAppTab !== "directory") return;
    renderAddDir();
    updateAddAppFocusRing(false);
  }

  function getAddAppTargets() {
    if (discoverInfoOpen) {
      const ov = $("#discover-info-overlay");
      return getModalTargets(ov, "button:not(:disabled)");
    }
    const modal = $("#add-app-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled), select:not(:disabled)");
  }

  function syncAddAppPanes() {
    const isStoreTab = isStorefrontTab(addAppTab);
    document.querySelectorAll("[data-add-app-tab]").forEach((btn) => {
      const active = btn.dataset.addAppTab === addAppTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $("#add-app-pane-discover")?.classList.toggle("hidden", addAppTab !== "discover");
    $("#add-app-pane-installed")?.classList.toggle("hidden", addAppTab !== "installed");
    $("#add-app-pane-directory")?.classList.toggle("hidden", addAppTab !== "directory");
    $("#add-app-pane-storefront")?.classList.toggle("hidden", !isStoreTab);
  }

  function updateAddAppFocusRing(resetInitial = false) {
    if (discoverInfoOpen) {
      updateDiscoverInfoFocusRing(resetInitial);
      return;
    }
    const modal = $("#add-app-modal");
    if (!modal || zone !== "add-app") return;
    const targets = getAddAppTargets();
    if (!targets.length) return;
    if (resetInitial || addAppFocusIdx < 0 || addAppFocusIdx >= targets.length) {
      addAppFocusIdx = getInitialContentFocusIdx(targets);
    }
    targets.forEach((el, idx) => {
      const on = idx === addAppFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }

  function renderAddAppStorefront() {
    const noteEl = $("#add-sf-account-note");
    const resEl = $("#add-sf-results");
    if (!resEl) return;

    document.querySelectorAll("[data-add-sf-status]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.addSfStatus === addSfFilter);
    });

    const storeKey = isStorefrontTab(addAppTab) ? addAppTab : "steam";
    const targetSource = storefrontSourceFor(storeKey);
    const st = addSfStatus || storefrontStatus || { steam: {}, gog: {}, epic: {}, amazon: {}, luna: {}, psremote: {}, steamlink: {}, xboxgp: {}, counts: {}, catalog: [] };
    const sObj = st[storeKey] || {};
    const isLinked = Boolean(sObj.connected || st[storeKey + "Linked"]);
    const supportsDirectOAuth = storeKey === "gog" || storeKey === "epic" || storeKey === "amazon";
    const loginBtn = $("#add-sf-login-btn");
    if (loginBtn) {
      loginBtn.classList.toggle("hidden", !supportsDirectOAuth);
      if (supportsDirectOAuth) {
        const prettyName = storeKey === "gog" ? "GOG" : (storeKey === "epic" ? "Epic" : "Amazon");
        loginBtn.textContent = isLinked ? "Switch Account" : ("Log In to " + prettyName);
      }
    }

    if (noteEl) {
      const nameStr = sObj.username || sObj.steamId || sObj.email || sObj.accountId || sObj.host || "";
      if (supportsDirectOAuth) {
        noteEl.textContent = isLinked
          ? `${targetSource} signed in${nameStr ? " (" + nameStr + ")" : ""} · Click Sync Owned anytime to refresh games`
          : `${targetSource} not signed in — click Log In above to sign into your account and sync games directly`;
      } else {
        noteEl.textContent = isLinked
          ? `${targetSource} connected${nameStr ? " (" + nameStr + ")" : ""} · Use Full Library to link/unlink account`
          : `${targetSource} not linked — click Sync Owned or Full Library… to configure or pull your library`;
      }
    }

    const matchesTargetSource = (src) => src === targetSource || (addAppTab === "amazon" && (src === "Amazon" || src === "Amazon Games"));
    const combinedMap = new Map();
    ITEMS.forEach((it) => {
      if (!it || it.id === "__add" || it.id === "empty") return;
      if (!matchesTargetSource(it.source)) return;
      combinedMap.set(it.id, Object.assign({}, it, { installed: it.installed !== false, _itemRef: it }));
    });
    (Array.isArray(st.catalog) ? st.catalog : []).forEach((c) => {
      if (!c || !matchesTargetSource(c.source)) return;
      const existing = combinedMap.get(c.id)
        || [...combinedMap.values()].find((x) => x.title.toLowerCase() === String(c.title || "").toLowerCase());
      if (existing) {
        if (c.grid && !existing.grid) existing.grid = c.grid;
        if (typeof c.installed === "boolean") existing.installed = c.installed;
        existing._catalogId = c.id;
      } else {
        combinedMap.set(c.id, Object.assign({}, c, { _catalogId: c.id }));
      }
    });

    const q = String($("#add-sf-search")?.value || "").trim().toLowerCase();
    const list = [...combinedMap.values()].filter((g) => {
      if (addSfFilter === "installed" && !g.installed) return false;
      if (addSfFilter === "uninstalled" && g.installed) return false;
      if (q && !String(g.title || "").toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => Number(Boolean(b.installed)) - Number(Boolean(a.installed)) || String(a.title || "").localeCompare(String(b.title || "")));

    if (!list.length) {
      resEl.innerHTML = `<div class="scanner-empty">No ${escapeHtml(targetSource)} titles found in this view. Click Sync Owned or open Full Library… to pull your full library.</div>`;
      if (zone === "add-app") updateAddAppFocusRing(false);
      return;
    }

    resEl.innerHTML = "";
    list.forEach((g) => {
      const row = document.createElement("div");
      row.className = "scanner-row";

      const main = document.createElement("div");
      main.className = "scanner-row-main";
      main.style.cursor = "default";
      if (g.grid && !isVideoMedia(g.grid, g.gridIsVideo)) {
        const im = document.createElement("img");
        im.className = "reg-icon";
        im.src = safeMediaUrl(g.grid);
        im.alt = "";
        im.loading = "lazy";
        im.referrerPolicy = "no-referrer";
        main.appendChild(im);
      } else {
        const fb = document.createElement("span");
        fb.className = "reg-icon-fallback cat-games";
        fb.textContent = (g.title || "?")[0].toUpperCase();
        main.appendChild(fb);
      }
      const meta = document.createElement("div");
      meta.className = "scanner-row-meta";
      const subParts = [
        g.source,
        g.installed ? "Installed" : "Not Installed",
        g.playtimeMinutes > 0 ? formatPlaytimeHours(g.playtimeMinutes) : "",
      ].filter(Boolean);
      meta.innerHTML = `<strong>${escapeHtml(g.title)}</strong><span>${escapeHtml(subParts.join(" · "))}</span>`;
      main.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "scanner-row-acts";

      const isCloudWebapp = g.runner === "webapp" || Boolean(g.launchUrl);
      if ((g.installed && g._itemRef) || isCloudWebapp) {
        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "ed-btn primary";
        playBtn.textContent = isCloudWebapp ? "Launch" : "Play";
        playBtn.addEventListener("click", () => {
          closeAddAppModal(true);
          activate(g._itemRef || Object.assign({}, g, { id: g._catalogId || g.id, installed: true }));
        });
        acts.appendChild(playBtn);
        if (g._itemRef) {
          const cardBtn = document.createElement("button");
          cardBtn.type = "button";
          cardBtn.className = "ed-mini";
          cardBtn.textContent = "Card";
          cardBtn.addEventListener("click", () => {
            closeAddAppModal(true);
            window.GameDetails.open(g._itemRef, "overview", null);
          });
          acts.appendChild(cardBtn);
        }
      } else if (!g.installed) {
        const instBtn = document.createElement("button");
        instBtn.type = "button";
        instBtn.className = "ed-btn primary";
        instBtn.textContent = "Install";
        instBtn.addEventListener("click", () => {
          const targetId = g._catalogId || g.id;
          const driveItem = {
            id: targetId,
            title: g.title || targetId,
            source: g.source || "Steam",
            appid: g.appid || 0,
            runner: g.runner || "",
            storeApp: g.storeApp || "",
            grid: g.grid || "",
            sizeBytes: g.sizeBytes || 0,
          };
          openStorefrontDrivePicker(driveItem, async (driveChoice) => {
            if (!driveChoice) return;
            instBtn.disabled = true;
            try {
              const payload = { id: targetId, runner: g.runner || "", launchUrl: g.launchUrl || "", storeApp: g.storeApp || "", title: g.title || targetId, source: g.source || "" };
              if (driveChoice.path) {
                payload.libraryPath = driveChoice.path;
                payload.libraryLabel = driveChoice.label || "";
                if (typeof driveChoice.index === "number") payload.libraryIndex = driveChoice.index;
              }
              const r = await fetch("/api/storefronts/install", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              });
              const j = await r.json().catch(() => ({}));
              if (r.ok && j.ok && j.launchInstead) {
                closeAddAppModal(true);
                activate(g._itemRef || Object.assign({}, g, { id: targetId, installed: true }));
                return;
              }
              if (r.ok && j.ok && j.alreadyInstalled) {
                toast(j.message || (g.title + " is already installed — added to Installed"));
                await reloadLibrary(null);
                await refreshAddAppStorefront();
                return;
              }
              toast((r.ok && j.ok) ? (j.message || "Install started") : (j.error || "Install failed"));
              if (r.ok && j.ok) {
                startStorefrontInstallPolling(j);
                await refreshAddAppStorefront();
              } else {
                instBtn.disabled = false;
              }
            } catch (e) {
              toast("Install failed");
              instBtn.disabled = false;
            }
          });
        });
        acts.appendChild(instBtn);
      }
      const targetUninstallId = g._catalogId || g.id;
      const canRemoveShortcut = isCloudWebapp && targetUninstallId !== "luna-hub" && targetUninstallId !== "xboxgp-cloud";
      if ((g.installed && !isCloudWebapp && targetUninstallId) || canRemoveShortcut) {
        const unBtn = document.createElement("button");
        unBtn.type = "button";
        unBtn.className = "ed-mini danger";
        unBtn.textContent = canRemoveShortcut ? "Remove" : "Uninstall";
        unBtn.setAttribute("aria-label", (canRemoveShortcut ? "Remove " : "Uninstall ") + (g.title || "item"));
        unBtn.addEventListener("click", () => {
          const runUninstall = async (deleteSaves = false) => {
            unBtn.disabled = true;
            try {
              const r = await fetch("/api/storefronts/uninstall", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: targetUninstallId,
                  title: g.title || "",
                  appid: g.appid || 0,
                  runner: g.runner || "",
                  launchUrl: g.launchUrl || "",
                  source: g.source || "",
                  path: g.path || "",
                  flatpakId: g.flatpakId || "",
                  deleteSavesAndProton: Boolean(deleteSaves),
                }),
              });
              const j = await r.json().catch(() => ({}));
              toast((r.ok && j.ok) ? (j.message || (canRemoveShortcut ? "Removed" : "Uninstalled")) : (j.error || "Uninstall failed"));
              if (r.ok && j.ok) {
                await reloadLibrary(null);
                await refreshAddAppStorefront();
              } else {
                unBtn.disabled = false;
              }
            } catch (e) {
              unBtn.disabled = false;
            }
          };
          confirmAction({
            title: (canRemoveShortcut ? "Remove " : "Uninstall ") + g.title + "?",
            body: canRemoveShortcut
              ? ("This will remove " + g.title + " from your BuildSlateDE library.")
              : ("This will uninstall " + g.title + " from your PC. Saves and Proton/Wine data are kept unless checked below."),
            confirmLabel: canRemoveShortcut ? "Remove" : "Uninstall",
            checkboxLabel: canRemoveShortcut ? "" : "Also delete saves, app data & Proton / Wine prefix data",
            checkboxDefault: false,
            onConfirm: (checked) => runUninstall(Boolean(checked)),
          });
        });
        acts.appendChild(unBtn);
      }

      row.append(main, acts);
      resEl.appendChild(row);
    });
    if (zone === "add-app") updateAddAppFocusRing(false);
  }

  async function refreshAddAppStorefront() {
    const reqToken = addAppTabToken;
    try {
      const r = await fetch("/api/storefronts/status");
      if (r.ok) {
        addSfStatus = await r.json();
        storefrontStatus = addSfStatus;
      }
    } catch (e) {}
    if (reqToken !== addAppTabToken || zone !== "add-app" || !isStorefrontTab(addAppTab)) return;
    renderAddAppStorefront();
  }

  function openAddAppModal(initialTab = "discover") {
    const modal = $("#add-app-modal");
    if (!modal) return;
    const token = ++addAppTabToken;
    closeDiscoverInfo(true);
    addAppTab = ADD_APP_TABS.includes(initialTab) ? initialTab : "discover";
    if (zone !== "add-app") addAppPrevZone = zone;
    modal.classList.remove("hidden");
    zone = "add-app";
    syncAddAppPanes();
    addAppFocusIdx = -1;
    if (addAppTab === "discover") {
      if (registryCatalog.length && !registryQuery) {
        renderRegistryResults();
        updateAddAppFocusRing(true);
      }
      if (!registryCatalog.length || !registryFullHydrated) {
        fetchRegistryCatalog(registryQuery, { quiet: Boolean(registryCatalog.length) }).then(() => {
          if (token === addAppTabToken && zone === "add-app" && addAppTab === "discover") updateAddAppFocusRing(true);
        });
      }
    } else if (addAppTab === "directory") {
      if (addDirEntries.length) {
        renderAddDir();
        updateAddAppFocusRing(true);
      } else {
        loadAddDir(addDirPath).then(() => {
          if (token === addAppTabToken && zone === "add-app" && addAppTab === "directory") updateAddAppFocusRing(true);
        });
      }
    } else if (isStorefrontTab(addAppTab)) {
      renderAddAppStorefront();
      refreshAddAppStorefront().then(() => {
        if (token === addAppTabToken && zone === "add-app" && isStorefrontTab(addAppTab)) updateAddAppFocusRing(true);
      });
    } else {
      runScannerFetch().then(() => {
        if (token === addAppTabToken && zone === "add-app" && addAppTab === "installed") updateAddAppFocusRing(true);
      });
    }
    updateAddAppFocusRing(true);
  }

  function switchAddAppTab(nextTab) {
    if (!ADD_APP_TABS.includes(nextTab) || nextTab === addAppTab) return;
    const token = ++addAppTabToken;
    closeDiscoverInfo(true);
    addAppTab = nextTab;
    syncAddAppPanes();
    addAppFocusIdx = -1;
    if (addAppTab === "discover") {
      if (registryCatalog.length) {
        renderRegistryResults();
        updateAddAppFocusRing(true);
      } else {
        fetchRegistryCatalog().then(() => {
          if (token === addAppTabToken && zone === "add-app" && addAppTab === "discover") updateAddAppFocusRing(true);
        });
      }
    } else if (addAppTab === "directory") {
      if (!addDirEntries.length) {
        loadAddDir(addDirPath).then(() => {
          if (token === addAppTabToken && zone === "add-app" && addAppTab === "directory") updateAddAppFocusRing(true);
        });
      } else {
        renderAddDir();
        updateAddAppFocusRing(true);
      }
    } else if (isStorefrontTab(addAppTab)) {
      renderAddAppStorefront();
      refreshAddAppStorefront().then(() => {
        if (token === addAppTabToken && zone === "add-app" && addAppTab === nextTab) updateAddAppFocusRing(true);
      });
    } else {
      runScannerFetch().then(() => {
        if (token === addAppTabToken && zone === "add-app" && addAppTab === "installed") updateAddAppFocusRing(true);
      });
    }
    updateAddAppFocusRing(true);
  }

  function closeAddAppModal(restorePrev = true) {
    closeDiscoverInfo(true);
    const modal = $("#add-app-modal");
    if (modal) modal.classList.add("hidden");
    // Keep background registry polling alive if an install is in progress so completed apps appear on Home
    const hasInstalling = registryCatalog.some((e) => e.installing);
    if (!hasInstalling) {
      clearInterval(registryPollTimer);
      registryPollTimer = null;
    }
    if (!restorePrev) return;
    zone = addAppPrevZone === "settings" ? "settings" : "rows";
    if (zone === "settings") renderActiveSettings();
    else renderAll();
  }

  function openScannerModal() { openAddAppModal("installed"); }
  function closeScannerModal() { closeAddAppModal(true); }

  function renderScannerResults() {
    const resContainer = $("#scanner-results");
    if (!resContainer) return;
    document.querySelectorAll("[data-scanner-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.scannerFilter === scannerFilter);
    });
    const q = String($("#scanner-search")?.value || "").trim().toLowerCase();
    const list = scannerApps.filter((a) => {
      if (scannerFilter !== "all" && a.source !== scannerFilter) return false;
      if (q && !a.title.toLowerCase().includes(q) && !String(a.source || "").toLowerCase().includes(q)) return false;
      return true;
    });

    if (!list.length) {
      resContainer.innerHTML = '<div class="scanner-empty">No matching installed applications found.</div>';
      updateAddAppFocusRing(false);
      return;
    }

    resContainer.innerHTML = "";
    list.forEach((appItem) => {
      const rowEl = document.createElement("div");
      rowEl.className = "scanner-row";
      const meta = document.createElement("div");
      meta.className = "scanner-row-meta";
      const cmdDesc = appItem._path || (Array.isArray(appItem._argv) ? appItem._argv.join(" ") : "");
      meta.innerHTML = `<strong>${escapeHtml(appItem.title)}</strong><span>${escapeHtml(appItem.source)} · ${escapeHtml(cmdDesc)}</span>`;

      const acts = document.createElement("div");
      acts.className = "scanner-row-acts";

      const impBtn = document.createElement("button");
      impBtn.type = "button";
      impBtn.className = appItem.alreadyAdded ? "ed-mini" : "ed-btn primary";
      impBtn.textContent = appItem.alreadyAdded ? "Added ✓" : "Import";
      impBtn.disabled = Boolean(appItem.alreadyAdded);
      impBtn.addEventListener("click", () => {
        openPrepareCardModal(appItem);
      });

      const unBtn = document.createElement("button");
      unBtn.type = "button";
      unBtn.className = "ed-mini danger";
      unBtn.textContent = "Uninstall";
      unBtn.setAttribute("aria-label", "Uninstall " + (appItem.title || "application"));
      unBtn.addEventListener("click", () => {
        confirmAction({
          title: "Uninstall " + appItem.title + "?",
          body: "This will uninstall " + appItem.title + " (" + (appItem.source || "App") + ") from your PC and remove it from BuildSlateDE.",
          confirmLabel: "Uninstall",
          checkboxLabel: "Also delete user app data & config files",
          checkboxDefault: false,
          onConfirm: async (checked) => {
            unBtn.disabled = true;
            try {
              const r = await fetch("/api/storefronts/uninstall", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: appItem.id || "",
                  title: appItem.title || "",
                  source: appItem.source || "Desktop App",
                  path: appItem._path || appItem.path || "",
                  argv: Array.isArray(appItem._argv) ? appItem._argv : [],
                  flatpakId: appItem.flatpakId || "",
                  deleteSavesAndProton: Boolean(checked),
                }),
              });
              const j = await r.json().catch(() => ({}));
              toast((r.ok && j.ok) ? (j.message || ("Uninstalled " + appItem.title)) : (j.error || ("Could not uninstall " + appItem.title)));
              if (r.ok && j.ok) {
                await runScannerFetch();
                await reloadLibrary(null);
              } else {
                unBtn.disabled = false;
              }
            } catch (e) {
              toast("Uninstall failed");
              unBtn.disabled = false;
            }
          },
        });
      });

      acts.append(impBtn, unBtn);
      rowEl.append(meta, acts);
      resContainer.appendChild(rowEl);
    });
    updateAddAppFocusRing(false);
  }

  async function runScannerFetch() {
    const reqToken = addAppTabToken;
    const resContainer = $("#scanner-results");
    if (!resContainer) return;
    if (!scannerLoadedOnce) {
      resContainer.innerHTML = '<div class="scanner-empty">Scanning system for installed apps, Flatpaks, and Snaps…</div>';
    }
    try {
      const resp = await fetch("/api/system/scanner");
      const j = await resp.json();
      const addOpen = !$("#add-app-modal")?.classList.contains("hidden");
      if (reqToken !== addAppTabToken && addOpen && addAppTab !== "installed") return;
      if (j.ok && Array.isArray(j.apps)) {
        scannerApps = j.apps;
        scannerLoadedOnce = true;
        if (addOpen && addAppTab === "installed") renderScannerResults();
      } else if (addOpen && addAppTab === "installed") {
        resContainer.innerHTML = '<div class="scanner-empty">Failed to scan system apps.</div>';
      }
    } catch (e) {
      const addOpen = !$("#add-app-modal")?.classList.contains("hidden");
      if (reqToken === addAppTabToken && addOpen && addAppTab === "installed") {
        resContainer.innerHTML = '<div class="scanner-empty">Scanner request error.</div>';
      }
    }
  }

  /* ---------- Full-Screen Storefront Library (8 Platforms) ---------- */
  const STOREFRONT_STATUS_FILTERS = ["all", "installed", "uninstalled"];
  let storefrontTab = "steam";
  let storefrontStatusFilter = "all"; // "all" | "installed" | "uninstalled"
  let storefrontStatus = null;
  let storefrontFocusIdx = 0;
  let storefrontPrevZone = "rows";
  let sfInstallState = null;
  let sfInstallPollTimer = null;
  let sfLastInstalledId = null;
  let gdOpenedFromStorefront = false;

  function hasActiveDownloads() {
    const st = sfInstallState;
    if (!st || typeof st !== "object") return false;
    return Boolean(st.active || (Array.isArray(st.queue) && st.queue.length > 0));
  }

  function formatSpeedHuman(bytesPerSec) {
    const bps = Number(bytesPerSec) || 0;
    if (bps <= 0) return "";
    const mb = bps / (1024 * 1024);
    if (mb >= 1) return mb.toFixed(1) + " MB/s";
    return Math.max(1, Math.round(bps / 1024)) + " KB/s";
  }

  function renderStorefrontInstallBar() {
    const bar = $("#sf-install-bar");
    if (!bar) return;
    const st = sfInstallState;
    const active = st && st.active ? st.active : null;
    const queue = st && Array.isArray(st.queue) ? st.queue : [];
    const recent = st && Array.isArray(st.recent) ? st.recent : [];
    const latestDone = !active && recent.length ? recent[0] : null;
    if (!active && !queue.length && !latestDone) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      delete bar.dataset.itemId;
      delete bar.dataset.isActive;
      return;
    }
    const item = active || latestDone;
    const rawTotBytes = Math.max(0, Number(item.bytesToDownload) || 0);
    const rawDlBytes = Math.max(0, Number(item.bytesDownloaded) || 0);
    const clampedDlBytes = rawTotBytes > 0 ? Math.min(rawDlBytes, rawTotBytes) : rawDlBytes;
    const rawPct = rawTotBytes > 0
      ? (clampedDlBytes / rawTotBytes) * 100
      : Number(item.progress);
    const pct = Number.isFinite(rawPct)
      ? Math.max(0, Math.min(100, rawPct))
      : (item.status === "installed" ? 100 : 0);
    const isDone = item.status === "installed";
    const isErr = item.status === "error";
    const hasBytes = clampedDlBytes > 0;
    const isPreparing = !isDone && !isErr && pct <= 0 && !hasBytes;
    const isDownloading = !isDone && !isErr && !isPreparing;
    const speedTxt = isDownloading ? formatSpeedHuman(item.bytesPerSec) : "";
    const baseStatus = item.statusText || (isDone ? "Installed — ready on Home" : (isErr ? "Install error" : (isDownloading ? "Downloading…" : "Searching & preparing install…")));
    const statusLabel = speedTxt ? `${baseStatus} · ${speedTxt}` : baseStatus;
    const pctText = isDone ? "100%" : (isErr ? "Err" : (isPreparing ? "Prep…" : `${Math.round(pct)}%`));
    const fillWidth = isDone ? "100%" : (isPreparing ? "100%" : `${Math.max(3, pct).toFixed(1)}%`);

    const nextItemId = String(item.id || item.title || "");
    const nextActiveFlag = active ? "1" : "0";
    const existingFill = bar.querySelector(".sf-ib-fill");

    if (bar.dataset.itemId === nextItemId && bar.dataset.isActive === nextActiveFlag && existingFill) {
      bar.classList.remove("hidden");
      const subEl = bar.querySelector(".sf-ib-sub");
      if (subEl && subEl.textContent !== statusLabel) subEl.textContent = statusLabel;
      const pctEl = bar.querySelector(".sf-ib-pct");
      if (pctEl && pctEl.textContent !== pctText) pctEl.textContent = pctText;
      existingFill.classList.toggle("done", isDone);
      existingFill.classList.toggle("preparing", isPreparing);
      existingFill.classList.toggle("downloading", isDownloading);
      existingFill.classList.remove("indeterminate");
      if (existingFill.style.width !== fillWidth) existingFill.style.width = fillWidth;
      const titleRow = bar.querySelector(".sf-ib-title-row");
      let qBadge = bar.querySelector(".sf-ib-queue");
      if (queue.length > 0) {
        const qTxt = `+${queue.length} queued`;
        if (!qBadge && titleRow) {
          qBadge = document.createElement("span");
          qBadge.className = "sf-ib-queue tabular";
          titleRow.appendChild(qBadge);
        }
        if (qBadge && qBadge.textContent !== qTxt) qBadge.textContent = qTxt;
      } else if (qBadge) {
        qBadge.remove();
      }
      return;
    }

    const queueBadge = queue.length > 0
      ? `<span class="sf-ib-queue tabular">+${queue.length} queued</span>`
      : "";
    const thumbHtml = item.grid && !isVideoMedia(item.grid, false)
      ? `<img class="sf-ib-thumb" src="${safeMediaUrl(item.grid)}" alt="" referrerpolicy="no-referrer">`
      : `<div class="sf-ib-thumb sf-ib-thumb-fallback">${escapeHtml(String(item.title || "?")[0] || "?")}</div>`;
    bar.dataset.itemId = nextItemId;
    bar.dataset.isActive = nextActiveFlag;
    bar.classList.remove("hidden");
    const fillStateCls = isDone ? "done" : (isPreparing ? "preparing" : (isDownloading ? "downloading" : ""));
    bar.innerHTML = `
      <div class="sf-ib-left" id="sf-ib-open-downloads" style="cursor:pointer" title="Open Downloads Manager (Y)">
        ${thumbHtml}
        <div class="sf-ib-meta">
          <div class="sf-ib-title-row">
            <span class="sf-ib-title">${escapeHtml(item.title || "Installing game")}</span>
            ${queueBadge}
          </div>
          <div class="sf-ib-sub">${escapeHtml(statusLabel)}</div>
        </div>
      </div>
      <div class="sf-ib-progress-wrap">
        <div class="sf-ib-track">
          <div class="sf-ib-fill ${fillStateCls}" style="width:${fillWidth}"></div>
        </div>
        <span class="sf-ib-pct tabular">${pctText}</span>
        <button type="button" class="ed-mini" id="sf-ib-manager-btn">Downloads (Y)</button>
        <button type="button" class="ed-mini sf-ib-dismiss" id="sf-ib-dismiss-btn">${active ? "Cancel" : "Dismiss"}</button>
      </div>
    `;
    $("#sf-ib-open-downloads")?.addEventListener("click", () => openDownloadsModal());
    $("#sf-ib-manager-btn")?.addEventListener("click", () => openDownloadsModal());
    const dismissBtn = $("#sf-ib-dismiss-btn");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", async () => {
        if (!active) {
          sfInstallState = Object.assign({}, sfInstallState || {}, { recent: [] });
          renderStorefrontInstallBar();
          renderDock();
          if (zone === "downloads") renderDownloadsModal();
        } else {
          try {
            await fetch("/api/storefronts/install-cancel", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: item.id }),
            });
          } catch (e) {}
          pollStorefrontInstallStatus();
        }
      });
    }
  }

  async function pollStorefrontInstallStatus() {
    try {
      const r = await fetch("/api/storefronts/install-status");
      if (!r.ok) return;
      const snap = await r.json().catch(() => null);
      if (!snap) return;
      const prevDoneId = sfInstallState && sfInstallState.lastInstalledId;
      sfInstallState = snap;
      if (snap.lastInstalledId) {
        sfLastInstalledId = snap.lastInstalledId;
      }
      renderStorefrontInstallBar();
      renderDock();
      if (zone === "downloads") renderDownloadsModal();
      if (snap.lastInstalledId && snap.lastInstalledId !== prevDoneId) {
        await reloadLibrary(null);
        if (zone === "storefront") {
          refreshStorefrontStatus();
        }
      }
      if (!snap.active && !(Array.isArray(snap.queue) && snap.queue.length)) {
        if (sfInstallPollTimer) {
          clearInterval(sfInstallPollTimer);
          sfInstallPollTimer = null;
        }
      }
    } catch (e) {}
  }

  function startStorefrontInstallPolling(initialSnap) {
    if (initialSnap && typeof initialSnap === "object") {
      sfInstallState = initialSnap;
      if (initialSnap.lastInstalledId) sfLastInstalledId = initialSnap.lastInstalledId;
      else if (initialSnap.active && initialSnap.active.id) sfLastInstalledId = initialSnap.active.id;
      renderStorefrontInstallBar();
      renderDock();
      if (zone === "downloads") renderDownloadsModal();
    }
    if (sfInstallPollTimer) clearInterval(sfInstallPollTimer);
    sfInstallPollTimer = setInterval(pollStorefrontInstallStatus, 1400);
    pollStorefrontInstallStatus();
  }

  /* ---------- Steam-Downloads-Style Downloads Manager Modal ---------- */
  let downloadsPrevZone = "rows";
  let downloadsFocusIdx = 0;

  function openDownloadsModal() {
    const modal = $("#downloads-modal");
    if (!modal) return;
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    if (zone !== "downloads") downloadsPrevZone = zone;
    modal.classList.remove("hidden");
    zone = "downloads";
    downloadsFocusIdx = -1;
    renderDownloadsModal();
    pollStorefrontInstallStatus();
    if (hasActiveDownloads() && !sfInstallPollTimer) {
      startStorefrontInstallPolling(sfInstallState);
    }
  }

  function closeDownloadsModal() {
    const modal = $("#downloads-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    zone = downloadsPrevZone && downloadsPrevZone !== "downloads" ? downloadsPrevZone : "rows";
    if (zone === "storefront") updateStorefrontFocusRing();
    else updateFocusVisuals();
  }

  function updateDownloadsFocusRing() {
    const modal = $("#downloads-modal");
    if (!modal || zone !== "downloads") return;
    const targets = getModalTargets(modal, "button:not(:disabled)");
    if (!targets.length) return;
    if (downloadsFocusIdx < 0 || downloadsFocusIdx >= targets.length) {
      downloadsFocusIdx = getInitialContentFocusIdx(targets);
    }
    targets.forEach((el, idx) => {
      const on = idx === downloadsFocusIdx;
      el.classList.toggle("focus", on);
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }

  async function reorderDownloadQueueAction(id, action) {
    try {
      const r = await fetch("/api/storefronts/queue-reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        sfInstallState = j;
        renderStorefrontInstallBar();
        renderDock();
        renderDownloadsModal();
      } else {
        toast(j.error || "Could not update download queue");
      }
    } catch (e) {
      toast("Queue update failed");
    }
  }

  async function cancelDownloadAction(id) {
    try {
      const r = await fetch("/api/storefronts/install-cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        sfInstallState = j;
        toast("Download cancelled");
      }
    } catch (e) {}
    renderStorefrontInstallBar();
    renderDock();
    renderDownloadsModal();
    pollStorefrontInstallStatus();
  }

  function renderDownloadsModal() {
    const body = $("#downloads-body");
    const speedPill = $("#downloads-speed-pill");
    if (!body) return;
    const st = sfInstallState || {};
    const active = st.active || null;
    const queue = Array.isArray(st.queue) ? st.queue : [];
    const recent = Array.isArray(st.recent) ? st.recent : [];

    if (speedPill) {
      if (active) {
        const sp = formatSpeedHuman(active.bytesPerSec);
        const pct = Math.max(0, Math.min(100, Math.round(Number(active.progress) || 0)));
        speedPill.textContent = sp ? `${sp} · ${pct}%` : (pct > 0 ? `${pct}%` : "Preparing…");
      } else if (queue.length) {
        speedPill.textContent = `${queue.length} queued`;
      } else {
        speedPill.textContent = "Idle";
      }
    }

    const parts = [];

    if (active) {
      const totBytes = Math.max(0, Number(active.bytesToDownload) || 0);
      const rawDlBytes = Math.max(0, Number(active.bytesDownloaded) || 0);
      const dlBytes = totBytes > 0 ? Math.min(rawDlBytes, totBytes) : rawDlBytes;
      const derivedPct = totBytes > 0 ? (dlBytes / totBytes) * 100 : (Number(active.progress) || 0);
      const pct = Math.max(0, Math.min(100, derivedPct));
      const bytesTxt = totBytes > 0
        ? `${formatBytesHuman(dlBytes)} / ${formatBytesHuman(totBytes)}`
        : (dlBytes > 0 ? formatBytesHuman(dlBytes) : "Allocating disk space…");
      const speedTxt = formatSpeedHuman(active.bytesPerSec) || (pct > 0 ? "Downloading…" : "Preparing…");
      const artHtml = active.grid && !isVideoMedia(active.grid, false)
        ? `<img src="${safeMediaUrl(active.grid)}" alt="" referrerpolicy="no-referrer">`
        : escapeHtml(String(active.title || "?").slice(0, 2).toUpperCase());
      const driveTxt = active.libraryLabel || active.libraryPath || "Default Steam Library";
      parts.push(`
        <div class="dl-section-head"><span>Active Transfer</span><span>${escapeHtml(active.source || "Storefront")}</span></div>
        <div class="dl-hero-card">
          <div class="dl-hero-art">${artHtml}</div>
          <div class="dl-hero-main">
            <div class="dl-hero-top">
              <div>
                <div class="dl-hero-title">${escapeHtml(active.title || "Installing game")}</div>
                <div class="dl-hero-meta">
                  <span>Drive: <strong>${escapeHtml(driveTxt)}</strong></span>
                  <span>· ${escapeHtml(active.statusText || "Downloading…")}</span>
                </div>
              </div>
              <span class="dl-speed-badge tabular">${escapeHtml(speedTxt)}</span>
            </div>
            <div>
              <div class="dl-hero-track">
                <div class="dl-hero-fill" style="width:${Math.max(2, pct).toFixed(1)}%"></div>
              </div>
              <div class="dl-hero-stats" style="margin-top:6px">
                <span>${escapeHtml(bytesTxt)}</span>
                <strong>${Math.round(pct)}%</strong>
              </div>
            </div>
            <div class="dl-hero-acts">
              <button type="button" class="ed-mini danger" data-dl-cancel="${escapeHtml(active.id || "")}">Stop / Cancel Download</button>
            </div>
          </div>
        </div>
      `);
    }

    if (queue.length) {
      parts.push(`<div class="dl-section-head"><span>Up Next (${queue.length})</span><span>Reorder Queue</span></div>`);
      parts.push(`<div class="dl-queue-list">${queue.map((q, idx) => `
        <div class="dl-queue-row">
          <div class="dl-queue-info">
            <div class="dl-queue-title">#${idx + 1} · ${escapeHtml(q.title || "Queued title")}</div>
            <div class="dl-queue-sub">${escapeHtml(q.source || "Storefront")}${q.libraryLabel ? " · " + escapeHtml(q.libraryLabel) : ""}</div>
          </div>
          <div class="dl-queue-acts">
            ${idx > 0 ? `<button type="button" class="ed-mini" data-dl-q-id="${escapeHtml(q.id)}" data-dl-q-act="top">Top</button>` : ""}
            ${idx > 0 ? `<button type="button" class="ed-mini" data-dl-q-id="${escapeHtml(q.id)}" data-dl-q-act="up">↑</button>` : ""}
            ${idx < queue.length - 1 ? `<button type="button" class="ed-mini" data-dl-q-id="${escapeHtml(q.id)}" data-dl-q-act="down">↓</button>` : ""}
            <button type="button" class="ed-mini danger" data-dl-q-id="${escapeHtml(q.id)}" data-dl-q-act="remove">Remove</button>
          </div>
        </div>
      `).join("")}</div>`);
    }

    if (recent.length) {
      parts.push(`<div class="dl-section-head"><span>Recently Completed (${recent.length})</span><span>Ready</span></div>`);
      parts.push(`<div class="dl-queue-list">${recent.map((rc, rIdx) => `
        <div class="dl-completed-row">
          <div class="dl-queue-info">
            <div class="dl-queue-title">${escapeHtml(rc.title || "Installed title")}</div>
            <div class="dl-queue-sub">${escapeHtml(rc.source || "Storefront")} · ${escapeHtml(rc.statusText || "Installed")}</div>
          </div>
          <div class="dl-queue-acts">
            <button type="button" class="ed-mini" data-dl-highlight-idx="${rIdx}">Highlight in Home</button>
            <button type="button" class="ed-btn primary" data-dl-play-idx="${rIdx}">Play</button>
          </div>
        </div>
      `).join("")}</div>`);
    }

    if (!parts.length) {
      parts.push(`<div class="dl-empty">No active downloads or queued installs. Pick any game in Steam, GOG, Epic, or Amazon Games to start downloading.</div>`);
    }

    body.innerHTML = parts.join("");

    body.querySelectorAll("[data-dl-cancel]").forEach((btn) => {
      btn.addEventListener("click", () => cancelDownloadAction(btn.dataset.dlCancel || ""));
    });
    body.querySelectorAll("[data-dl-q-id]").forEach((btn) => {
      btn.addEventListener("click", () => reorderDownloadQueueAction(btn.dataset.dlQId || "", btn.dataset.dlQAct || ""));
    });
    body.querySelectorAll("[data-dl-highlight-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rc = recent[Number(btn.dataset.dlHighlightIdx)];
        if (rc) highlightItemInHome(rc);
      });
    });
    body.querySelectorAll("[data-dl-play-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rc = recent[Number(btn.dataset.dlPlayIdx)];
        if (!rc) return;
        const found = ITEMS.find((x) => x.id === rc.id) || rc;
        closeDownloadsModal();
        if (zone === "storefront") closeStorefrontModal();
        activate(found);
      });
    });

    if (zone === "downloads") updateDownloadsFocusRing();
  }

  /* ---------- Reusable In-App Confirmation Modal ---------- */
  let confirmActionState = null;

  function updateConfirmActionFocusRing() {
    const modal = $("#confirm-action-modal");
    const checkRow = $("#confirm-action-check-row");
    const cancelBtn = $("#confirm-action-cancel");
    const altBtn = $("#confirm-action-alt");
    const okBtn = $("#confirm-action-ok");
    if (!confirmActionState || !modal || modal.classList.contains("hidden")) return;
    const hasCheck = Boolean(confirmActionState.hasCheckbox);
    const hasAlt = Boolean(confirmActionState.hasAlt);
    const checkOn = hasCheck && confirmActionState.focusIdx === 0;
    const cancelIdx = hasCheck ? 1 : 0;
    const altIdx = hasAlt ? (cancelIdx + 1) : -1;
    const okIdx = hasAlt ? (altIdx + 1) : (cancelIdx + 1);

    [checkRow, cancelBtn, altBtn, okBtn].forEach((el) => {
      if (el) {
        el.classList.remove("keyfocus", "focus");
      }
    });

    if (checkRow && checkOn) {
      checkRow.classList.add("keyfocus", "focus");
    }
    if (cancelBtn && confirmActionState.focusIdx === cancelIdx) {
      cancelBtn.classList.add("keyfocus", "focus");
      cancelBtn.focus();
    }
    if (altBtn && hasAlt && confirmActionState.focusIdx === altIdx) {
      altBtn.classList.add("keyfocus", "focus");
      altBtn.focus();
    }
    if (okBtn && confirmActionState.focusIdx === okIdx) {
      okBtn.classList.add("keyfocus", "focus");
      okBtn.focus();
    }
  }

  function closeConfirmActionModal(choice = false) {
    const modal = $("#confirm-action-modal");
    const checkEl = $("#confirm-action-check");
    const st = confirmActionState;
    const checked = Boolean(st && st.hasCheckbox && checkEl && checkEl.checked);
    confirmActionState = null;
    if (modal) modal.classList.add("hidden");
    if (st && st.prevZone) zone = st.prevZone;
    if (choice === "alt" && st && typeof st.onAlt === "function") {
      st.onAlt(checked);
    } else if (choice === true && st && typeof st.onConfirm === "function") {
      st.onConfirm(checked);
    } else if (!choice && st && typeof st.onCancel === "function") {
      st.onCancel();
    }
  }

  function confirmAction(opts = {}) {
    const modal = $("#confirm-action-modal");
    if (!modal) {
      if (typeof opts.onConfirm === "function") opts.onConfirm(Boolean(opts.checkboxDefault));
      return;
    }
    const titleEl = $("#confirm-action-title");
    const bodyEl = $("#confirm-action-body");
    const okBtn = $("#confirm-action-ok");
    const altBtn = $("#confirm-action-alt");
    const cancelBtn = $("#confirm-action-cancel");
    const checkRow = $("#confirm-action-check-row");
    const checkEl = $("#confirm-action-check");
    const checkLbl = $("#confirm-action-check-label");
    if (titleEl) titleEl.textContent = opts.title || "Confirm Action";
    if (bodyEl) bodyEl.textContent = opts.body || "Are you sure you want to proceed?";
    if (okBtn) {
      okBtn.textContent = opts.confirmLabel || "Confirm";
      okBtn.classList.toggle("danger", opts.tone !== "primary" && opts.tone !== "secondary");
      okBtn.classList.toggle("primary", opts.tone === "primary");
    }
    const hasAlt = Boolean(opts.altLabel && typeof opts.onAlt === "function");
    if (altBtn) {
      altBtn.classList.toggle("hidden", !hasAlt);
      if (hasAlt) altBtn.textContent = String(opts.altLabel);
    }
    if (cancelBtn) cancelBtn.textContent = opts.cancelLabel || "Cancel (B)";
    const hasCheckbox = Boolean(opts.checkboxLabel);
    if (checkRow) checkRow.classList.toggle("hidden", !hasCheckbox);
    if (checkLbl && hasCheckbox) checkLbl.textContent = String(opts.checkboxLabel);
    if (checkEl) checkEl.checked = Boolean(opts.checkboxDefault);
    const defaultIdx = hasAlt ? (hasCheckbox ? 2 : 1) : (hasCheckbox ? 1 : 0);
    confirmActionState = {
      prevZone: zone,
      hasCheckbox,
      hasAlt,
      focusIdx: defaultIdx,
      onConfirm: opts.onConfirm || null,
      onAlt: opts.onAlt || null,
      onCancel: opts.onCancel || null,
    };
    modal.classList.remove("hidden");
    updateConfirmActionFocusRing();
  }

  /* ---------- v0.5.5 Silent Steam Installer (SteamCMD) Modal ---------- */
  let steamCmdModalOpen = false;
  let steamCmdPrevZone = "rows";
  let steamCmdFocusIdx = 0;

  function getSteamCmdTargets() {
    const modal = $("#steamcmd-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
  }

  function updateSteamCmdFocusRing(resetInitial = false) {
    if (!steamCmdModalOpen) return;
    const targets = getSteamCmdTargets();
    if (!targets.length) return;
    if (resetInitial || steamCmdFocusIdx < 0 || steamCmdFocusIdx >= targets.length) {
      steamCmdFocusIdx = Math.min(1, targets.length - 1);
    }
    targets.forEach((el, idx) => {
      const on = idx === steamCmdFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
      }
    });
  }

  function renderSteamCmdStatus(st) {
    const box = $("#steamcmd-status-box");
    const installBtn = $("#steamcmd-install-btn");
    const userIn = $("#steamcmd-user-input");
    if (!box) return;
    const s = st && typeof st === "object" ? st : {};
    box.classList.remove("ok", "warn");
    if (s.installing) {
      box.classList.add("warn");
      box.textContent = s.status || "Installing SteamCMD…";
    } else if (s.installed && s.loggedIn) {
      box.classList.add("ok");
      box.textContent = `Ready — SteamCMD installed and signed in as ${s.username || "Steam user"}. Silent drive-targeted installs are active.`;
    } else if (s.installed) {
      box.classList.add("warn");
      box.textContent = "SteamCMD is installed — complete Step 2 (one-time Steam sign-in) to enable silent drive installs without Steam pop-ups.";
    } else {
      box.textContent = s.error
        ? ("SteamCMD not installed: " + s.error)
        : "SteamCMD is not installed yet. Click Auto-Install SteamCMD below to set it up automatically.";
    }
    if (installBtn) {
      installBtn.disabled = Boolean(s.installing);
      installBtn.textContent = s.installing ? "Installing…" : (s.installed ? "Reinstall / Verify SteamCMD" : "Auto-Install SteamCMD");
    }
    if (userIn && !userIn.value && s.username) {
      userIn.value = s.username;
    }
    if (steamCmdModalOpen) updateSteamCmdFocusRing(false);
  }

  async function refreshSteamCmdStatus() {
    try {
      const r = await fetch("/api/steamcmd/status");
      if (r.ok) {
        const j = await r.json().catch(() => ({}));
        renderSteamCmdStatus(j);
        return j;
      }
    } catch (e) {}
    return null;
  }

  function openSteamCmdModal() {
    const modal = $("#steamcmd-modal");
    if (!modal) return;
    if (!steamCmdModalOpen) steamCmdPrevZone = zone;
    steamCmdModalOpen = true;
    modal.classList.remove("hidden");
    const passIn = $("#steamcmd-pass-input");
    const guardIn = $("#steamcmd-guard-input");
    if (passIn) passIn.value = "";
    if (guardIn) guardIn.value = "";
    refreshSteamCmdStatus();
    updateSteamCmdFocusRing(true);
  }

  function closeSteamCmdModal() {
    if (!steamCmdModalOpen) return;
    steamCmdModalOpen = false;
    $("#steamcmd-modal")?.classList.add("hidden");
    const passIn = $("#steamcmd-pass-input");
    if (passIn) passIn.value = "";
    zone = steamCmdPrevZone || "rows";
  }

  /* ---------- v0.7.19 SteamGridDB Personal API Key Modal ---------- */
  let sgdbKeyModalOpen = false;
  let sgdbKeyPrevZone = "rows";
  let sgdbKeyFocusIdx = 0;
  let sgdbKeyStatus = { configured: false, masked: "", source: "none" };

  function getSgdbKeyTargets() {
    const modal = $("#sgdb-key-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
  }

  function updateSgdbKeyFocusRing(resetInitial = false) {
    if (!sgdbKeyModalOpen) return;
    const targets = getSgdbKeyTargets();
    if (!targets.length) return;
    if (resetInitial || sgdbKeyFocusIdx < 0 || sgdbKeyFocusIdx >= targets.length) {
      const inpIdx = targets.findIndex((el) => el.id === "sgdb-key-input");
      sgdbKeyFocusIdx = inpIdx >= 0 ? inpIdx : 0;
    }
    targets.forEach((el, idx) => {
      const on = idx === sgdbKeyFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
      }
    });
  }

  function renderSgdbKeyStatus(st) {
    const box = $("#sgdb-key-status-box");
    const clearBtn = $("#sgdb-key-clear-btn");
    if (st && typeof st === "object") {
      sgdbKeyStatus = {
        configured: Boolean(st.configured),
        masked: String(st.masked || ""),
        source: String(st.source || "none"),
      };
    }
    if (box) {
      box.classList.remove("ok", "warn");
      if (sgdbKeyStatus.configured) {
        box.classList.add("ok");
        const srcTxt = sgdbKeyStatus.source === "env" ? " (from environment)" : " (saved owner-only in ~/.config/buildslate-de/config.json)";
        box.textContent = `Key Configured (${sgdbKeyStatus.masked || "••••"})${srcTxt}. Automatic SteamGridDB artwork downloads are enabled.`;
      } else {
        box.classList.add("warn");
        box.textContent = "No SteamGridDB API key set. BuildSlateDE still works normally with Steam artwork, local images, and Linux icons — paste your own free key below if you want SteamGridDB artwork.";
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !sgdbKeyStatus.configured || sgdbKeyStatus.source === "env";
    }
    if (sgdbKeyModalOpen) updateSgdbKeyFocusRing(false);
    if (zone === "settings") renderActiveSettings();
  }

  async function refreshSgdbKeyStatus() {
    try {
      const r = await fetch("/api/sgdb/key");
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        renderSgdbKeyStatus(j);
        return j;
      }
      if (r.status === 401) {
        toast(j.error || "Missing session token");
      }
    } catch (e) {}
    return null;
  }

  function openSgdbKeyModal() {
    const modal = $("#sgdb-key-modal");
    if (!modal) return;
    if (!sgdbKeyModalOpen) sgdbKeyPrevZone = zone;
    sgdbKeyModalOpen = true;
    modal.classList.remove("hidden");
    const inp = $("#sgdb-key-input");
    if (inp) inp.value = "";
    renderSgdbKeyStatus(sgdbKeyStatus);
    refreshSgdbKeyStatus();
    updateSgdbKeyFocusRing(true);
  }

  function closeSgdbKeyModal() {
    if (!sgdbKeyModalOpen) return;
    sgdbKeyModalOpen = false;
    $("#sgdb-key-modal")?.classList.add("hidden");
    const inp = $("#sgdb-key-input");
    if (inp) inp.value = "";
    zone = sgdbKeyPrevZone || "rows";
    if (zone === "settings") renderActiveSettings();
    else updateFocusVisuals();
  }

  /* ---------- Developer Mode: GitHub Update Repository Modal ---------- */
  let updateRepoModalOpen = false;
  let updateRepoPrevZone = "settings";
  let updateRepoFocusIdx = 0;
  let updateRepoStatus = {
    repo: "LocalEClown/BuildSlateOS-rebuild",
    defaultRepo: "LocalEClown/BuildSlateOS-rebuild",
    isCustom: false,
    source: "default",
    repoUrl: "https://github.com/LocalEClown/BuildSlateOS-rebuild",
  };

  function getUpdateRepoTargets() {
    const modal = $("#update-repo-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
  }

  function updateUpdateRepoFocusRing(resetInitial = false) {
    if (!updateRepoModalOpen) return;
    const targets = getUpdateRepoTargets();
    if (!targets.length) return;
    if (resetInitial || updateRepoFocusIdx < 0 || updateRepoFocusIdx >= targets.length) {
      const inpIdx = targets.findIndex((el) => el.id === "update-repo-input");
      updateRepoFocusIdx = inpIdx >= 0 ? inpIdx : 0;
    }
    targets.forEach((el, idx) => {
      const on = idx === updateRepoFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
      }
    });
  }

  function renderUpdateRepoStatus(st, fillInput = false) {
    const box = $("#update-repo-status-box");
    const resetBtn = $("#update-repo-reset-btn");
    const inp = $("#update-repo-input");
    if (st && typeof st === "object") {
      updateRepoStatus = {
        repo: String(st.repo || "LocalEClown/BuildSlateOS-rebuild"),
        defaultRepo: String(st.defaultRepo || "LocalEClown/BuildSlateOS-rebuild"),
        isCustom: Boolean(st.isCustom),
        source: String(st.source || "default"),
        repoUrl: String(st.repoUrl || `https://github.com/${st.repo || "LocalEClown/BuildSlateOS-rebuild"}`),
      };
    }
    if (fillInput && inp) {
      inp.value = updateRepoStatus.repo;
    }
    if (box) {
      box.classList.remove("ok", "warn");
      box.classList.add(updateRepoStatus.isCustom ? "warn" : "ok");
      const modeTxt = updateRepoStatus.source === "env"
        ? "Environment override (BUILDSLATE_UPDATE_REPO)"
        : updateRepoStatus.isCustom
          ? "Custom GitHub repository (saved in ~/.config/buildslate-de/config.json)"
          : "Default BuildSlateDE repository";
      box.textContent = `Active: ${updateRepoStatus.repo} (${updateRepoStatus.repoUrl}) — ${modeTxt}.`;
    }
    if (resetBtn) {
      resetBtn.disabled = !updateRepoStatus.isCustom || updateRepoStatus.source === "env";
    }
    if (updateRepoModalOpen) updateUpdateRepoFocusRing(false);
    if (zone === "settings") renderActiveSettings();
  }

  async function refreshUpdateRepoConfig(fillInput = false) {
    try {
      const r = await fetch("/api/desktop/update/config");
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        renderUpdateRepoStatus(j, fillInput);
        return j;
      }
    } catch (e) {}
    return null;
  }

  function openUpdateRepoModal() {
    const modal = $("#update-repo-modal");
    if (!modal) return;
    if (!updateRepoModalOpen) updateRepoPrevZone = zone;
    updateRepoModalOpen = true;
    modal.classList.remove("hidden");
    const cur = (window.DesktopShell && typeof window.DesktopShell.getUpdateRepoInfo === "function")
      ? window.DesktopShell.getUpdateRepoInfo()
      : updateRepoStatus;
    renderUpdateRepoStatus(cur, true);
    refreshUpdateRepoConfig(true);
    updateUpdateRepoFocusRing(true);
  }

  function closeUpdateRepoModal() {
    if (!updateRepoModalOpen) return;
    updateRepoModalOpen = false;
    $("#update-repo-modal")?.classList.add("hidden");
    zone = updateRepoPrevZone || "settings";
    if (zone === "settings") renderActiveSettings();
    else updateFocusVisuals();
  }

  async function saveUpdateRepoConfig(rawValue, checkAfter = false) {
    const saveBtn = $("#update-repo-save-btn");
    const checkBtn = $("#update-repo-save-check-btn");
    const resetBtn = $("#update-repo-reset-btn");
    if (saveBtn) saveBtn.disabled = true;
    if (checkBtn) checkBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;
    try {
      let res;
      if (window.DesktopShell && typeof window.DesktopShell.setUpdateRepo === "function") {
        res = await window.DesktopShell.setUpdateRepo(rawValue);
      } else {
        const r = await fetch("/api/desktop/update/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repo: rawValue }),
        });
        const j = await r.json().catch(() => ({}));
        res = (r.ok && j.ok) ? { ok: true, data: j } : { ok: false, error: j.error || "Could not save GitHub repository" };
      }
      if (res && res.ok && res.data) {
        renderUpdateRepoStatus(res.data, true);
        toast(res.data.message || `Update repository saved (${res.data.repo}).`);
        if (checkAfter && window.DesktopShell && typeof window.DesktopShell.checkUpdates === "function") {
          closeUpdateRepoModal();
          window.DesktopShell.checkUpdates();
        }
      } else {
        toast((res && res.error) || "Invalid GitHub repository. Use owner/repo or https://github.com/owner/repo.");
      }
    } catch (e) {
      toast("Could not save GitHub repository.");
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      if (checkBtn) checkBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = !updateRepoStatus.isCustom || updateRepoStatus.source === "env";
      if (updateRepoModalOpen) updateUpdateRepoFocusRing(false);
    }
  }

  /* ---------- v0.7.21 Controller Input Service (buildslate-input) Self-Check Modal ---------- */
  let inputSelfCheckModalOpen = false;
  let inputSelfCheckPrevZone = "rows";
  let inputSelfCheckFocusIdx = 0;
  let inputSelfCheckReport = null;
  let inputSelfCheckBusy = false;

  function getInputSelfCheckTargets() {
    const modal = $("#input-selfcheck-modal");
    return getModalTargets(modal, "button:not(:disabled)");
  }

  function updateInputSelfCheckFocusRing(resetInitial = false) {
    if (!inputSelfCheckModalOpen) return;
    const targets = getInputSelfCheckTargets();
    if (!targets.length) return;
    if (resetInitial || inputSelfCheckFocusIdx < 0 || inputSelfCheckFocusIdx >= targets.length) {
      const pref = targets.findIndex((el) => el.id === "input-selfcheck-install-btn") >= 0
        ? targets.findIndex((el) => el.id === "input-selfcheck-install-btn")
        : 0;
      inputSelfCheckFocusIdx = pref;
    }
    targets.forEach((el, idx) => {
      const on = idx === inputSelfCheckFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        el.focus({ preventScroll: true });
      }
    });
  }

  function formatInputServiceLastEvent(ev) {
    if (!ev || typeof ev !== "object") return "None yet";
    const summary = String(ev.summary || ev.type || "").trim();
    if (!summary) return "None yet";
    const rawTs = Number(ev.ts) || 0;
    const ms = rawTs > 1e12 ? rawTs : (rawTs > 0 ? rawTs * 1000 : 0);
    if (ms > 0) {
      const d = new Date(ms);
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      const ss = String(d.getSeconds()).padStart(2, "0");
      return `${summary} @ ${hh}:${mm}:${ss}`;
    }
    return summary;
  }

  function updateInputSelfCheckLiveLine() {
    const liveEl = $("#input-selfcheck-live");
    if (!liveEl) return;
    const r = inputSelfCheckReport;
    const ls = (r && r.liveState && typeof r.liveState === "object") ? r.liveState : null;
    const streamOk = Boolean(inputServiceState.streamConnected);
    const svcConnected = Boolean(inputServiceState.connected || (ls && ls.connected));
    const owner = svcConnected
      ? String(inputServiceState.owner || (ls && ls.owner) || "launcher")
      : (streamOk ? "fallback" : String((ls && ls.owner) || "fallback"));
    const gameRunning = Boolean(streamOk ? inputServiceState.gameRunning : (ls && ls.gameRunning));
    const guideOpenNow = Boolean(streamOk ? (inputServiceState.guideOpen || guideOpen) : ((ls && ls.guideOpen) || guideOpen));
    const streamText = streamOk
      ? (svcConnected ? "Connected (Service)" : "Connected (Fallback)")
      : "Disconnected (Fallback)";
    const lastEv = inputServiceState.lastEvent || (ls && ls.lastEvent) || null;
    liveEl.textContent =
      `Owner: ${owner}`
      + ` · Game running: ${gameRunning ? "Yes" : "No"}`
      + ` · Guide open: ${guideOpenNow ? "Yes" : "No"}`
      + ` · Stream: ${streamText}`
      + ` · Last event: ${formatInputServiceLastEvent(lastEv)}`;
  }

  function renderInputSelfCheckReport(rep, bannerText = "") {
    const summaryEl = $("#input-selfcheck-summary");
    const listEl = $("#input-selfcheck-list");
    const installBtn = $("#input-selfcheck-install-btn");
    const toggleBtn = $("#input-selfcheck-toggle-btn");
    const restartBtn = $("#input-selfcheck-restart-btn");
    const steamBtn = $("#input-selfcheck-steam-btn");
    const uninstallBtn = $("#input-selfcheck-uninstall-btn");

    if (rep && typeof rep === "object") {
      inputSelfCheckReport = rep;
    }
    const r = inputSelfCheckReport;
    const svcRunning = Boolean((r && r.daemonRunning) || isInputServiceActive());
    updateInputSelfCheckLiveLine();

    if (summaryEl) {
      summaryEl.classList.remove("ok", "warn");
      if (!r) {
        if (bannerText && /fail|error|could not|denied|missing/i.test(bannerText)) {
          summaryEl.classList.add("warn");
        }
        summaryEl.textContent = bannerText || "Running controller input service self-check…";
      } else {
        const hasBannerErr = Boolean(bannerText && /fail|error|could not|denied|stopped/i.test(bannerText));
        if (r.status === "ok" && !hasBannerErr && inputServiceState.mouseAvailable) summaryEl.classList.add("ok");
        else summaryEl.classList.add("warn");
        const modeNote = r.daemonRunning
          ? `Input service: Running (owner: ${r.owner || inputServiceState.owner || "launcher"}, udev: ${r.udevMode || "active"})`
          : "Input service: Not running (using fallback)";
        const mouseNote = (r.daemonRunning && !inputServiceState.mouseAvailable)
          ? " · System mouse unavailable (using in-launcher fallback cursor)"
          : "";
        summaryEl.textContent = (bannerText ? `${bannerText} — ` : "") + `${r.headline || ""} · ${modeNote}${mouseNote}`;
      }
    }

    if (listEl) {
      listEl.textContent = "";
      const checks = (r && Array.isArray(r.checks)) ? r.checks : [];
      const badgeLabels = { ok: "OK", warn: "CHECK", error: "FIX NEEDED" };
      checks.forEach((c) => {
        const card = document.createElement("div");
        card.className = "helper-status-box " + (c.status === "ok" ? "ok" : "warn");
        card.style.margin = "0";

        const head = document.createElement("div");
        head.style.fontWeight = "700";
        head.style.marginBottom = "4px";
        head.textContent = `[${badgeLabels[c.status] || "INFO"}] ${c.title || ""}`;
        card.appendChild(head);

        const body = document.createElement("div");
        body.textContent = c.summary || "";
        card.appendChild(body);

        if (c.fix) {
          const fixEl = document.createElement("div");
          fixEl.style.marginTop = "4px";
          fixEl.style.opacity = "0.9";
          fixEl.textContent = "How to fix: " + c.fix;
          card.appendChild(fixEl);
        }
        listEl.appendChild(card);
      });
    }

    const steamCheck = (r && Array.isArray(r.checks))
      ? r.checks.find((c) => c.id === "steam_input")
      : null;
    if (installBtn) {
      installBtn.disabled = inputSelfCheckBusy || (r && r.installerAvailable === false);
      installBtn.textContent = svcRunning ? "Repair Permissions & Service" : "Install Permissions & Enable Service";
    }
    if (toggleBtn) {
      toggleBtn.disabled = inputSelfCheckBusy;
      toggleBtn.textContent = svcRunning ? "Stop Input Service (Temporary)" : "Start Input Service";
      toggleBtn.dataset.nextAction = svcRunning ? "stop" : "start";
    }
    if (restartBtn) {
      restartBtn.disabled = inputSelfCheckBusy;
    }
    if (steamBtn) {
      steamBtn.disabled = inputSelfCheckBusy;
      steamBtn.style.display = (steamCheck && steamCheck.status !== "ok") ? "" : "none";
    }
    if (uninstallBtn) {
      uninstallBtn.disabled = inputSelfCheckBusy || (r && r.installerAvailable === false);
    }

    if (inputSelfCheckModalOpen) updateInputSelfCheckFocusRing(false);
    if (zone === "settings") renderActiveSettings();
  }

  async function runInputSelfCheck(bannerText = "") {
    if (inputSelfCheckBusy) return null;
    inputSelfCheckBusy = true;
    renderInputSelfCheckReport(inputSelfCheckReport, bannerText || "Checking buildslate-input, permissions, and Steam Input…");
    try {
      const r = await fetch("/api/input/self-check");
      const j = await r.json().catch(() => ({}));
      inputSelfCheckBusy = false;
      if (r.status === 401) {
        toast(j.error || "Missing session token");
        renderInputSelfCheckReport(null, j.error || "Missing session token");
        return null;
      }
      if (r.ok && j.ok) {
        renderInputSelfCheckReport(j, bannerText);
        return j;
      }
      renderInputSelfCheckReport(null, j.error || "Self-check failed.");
      return null;
    } catch (e) {
      inputSelfCheckBusy = false;
      renderInputSelfCheckReport(null, "Could not reach local backend for self-check.");
      return null;
    }
  }

  function openInputSelfCheckModal() {
    const modal = $("#input-selfcheck-modal");
    if (!modal) return;
    if (!inputSelfCheckModalOpen) inputSelfCheckPrevZone = zone;
    inputSelfCheckModalOpen = true;
    modal.classList.remove("hidden");
    renderInputSelfCheckReport(inputSelfCheckReport);
    runInputSelfCheck();
    updateInputSelfCheckFocusRing(true);
  }

  function closeInputSelfCheckModal() {
    if (!inputSelfCheckModalOpen) return;
    inputSelfCheckModalOpen = false;
    $("#input-selfcheck-modal")?.classList.add("hidden");
    zone = inputSelfCheckPrevZone || "rows";
    if (zone === "settings") renderActiveSettings();
    else updateFocusVisuals();
  }

  window.openBuildSlateInputSelfCheck = openInputSelfCheckModal;

  /* ---------- v0.5.5 Guided 3-Step VPN Setup Modal ---------- */
  let vpnSetupModalOpen = false;
  let vpnSetupPrevZone = "rows";
  let vpnSetupFocusIdx = 0;

  function getVpnSetupTargets() {
    const modal = $("#vpn-setup-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
  }

  function updateVpnSetupFocusRing(resetInitial = false) {
    if (!vpnSetupModalOpen) return;
    const targets = getVpnSetupTargets();
    if (!targets.length) return;
    if (resetInitial || vpnSetupFocusIdx < 0 || vpnSetupFocusIdx >= targets.length) {
      const scanIdx = targets.findIndex((el) => el.id === "vpn-scan-downloads-btn");
      vpnSetupFocusIdx = scanIdx >= 0 ? scanIdx : 0;
    }
    targets.forEach((el, idx) => {
      const on = idx === vpnSetupFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
      }
    });
  }

  function renderVpnDetectedFiles(files) {
    const list = $("#vpn-detected-list");
    if (!list) return;
    const arr = Array.isArray(files) ? files : [];
    if (!arr.length) {
      list.innerHTML = '<div class="guide-task-empty">No WireGuard .conf files found in ~/Downloads or ~/Desktop yet. Download one from Surfshark, then click Auto-Scan ~/Downloads again.</div>';
      if (vpnSetupModalOpen) updateVpnSetupFocusRing(false);
      return;
    }
    list.innerHTML = "";
    arr.forEach((f) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vpn-conf-btn";
      btn.innerHTML = `<div><strong>${escapeHtml(f.name || "WireGuard Profile")}</strong><small>${escapeHtml(f.path || "")}</small></div><span class="ed-mini primary">Import &amp; Connect</span>`;
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          const ir = await fetch("/api/system/surfshark-import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: f.path, connect: true }),
          });
          const ij = await ir.json().catch(() => ({}));
          if (ir.ok && ij.ok) {
            toast(ij.message || "VPN profile imported & connected!");
            await refreshGuideQuickStatus();
            closeVpnSetupModal();
          } else {
            btn.disabled = false;
            toast((ij && ij.error) || "Could not import WireGuard profile");
          }
        } catch (e) {
          btn.disabled = false;
          toast("WireGuard import failed");
        }
      });
      list.appendChild(btn);
    });
    if (vpnSetupModalOpen) updateVpnSetupFocusRing(false);
  }

  async function scanVpnDownloads() {
    const list = $("#vpn-detected-list");
    if (list) list.innerHTML = '<div class="guide-task-empty">Scanning ~/Downloads and ~/Desktop for WireGuard .conf files…</div>';
    try {
      const r = await fetch("/api/system/vpn-scan-downloads");
      const j = r.ok ? await r.json().catch(() => ({})) : {};
      const files = Array.isArray(j.files) ? j.files : [];
      renderVpnDetectedFiles(files);
      toast(files.length ? `Found ${files.length} WireGuard .conf file${files.length === 1 ? "" : "s"}` : "No .conf files found in ~/Downloads yet");
    } catch (e) {
      renderVpnDetectedFiles([]);
    }
  }

  function openVpnSetupModal(initialFiles) {
    const modal = $("#vpn-setup-modal");
    if (!modal) return;
    if (!vpnSetupModalOpen) vpnSetupPrevZone = zone;
    vpnSetupModalOpen = true;
    modal.classList.remove("hidden");
    if (Array.isArray(initialFiles) && initialFiles.length) {
      renderVpnDetectedFiles(initialFiles);
    } else {
      scanVpnDownloads();
    }
    updateVpnSetupFocusRing(true);
  }

  function closeVpnSetupModal() {
    if (!vpnSetupModalOpen) return;
    vpnSetupModalOpen = false;
    $("#vpn-setup-modal")?.classList.add("hidden");
    zone = vpnSetupPrevZone || "rows";
  }

  /* ---------- v0.5.7 Direct Storefront OAuth Sign-In Modal ---------- */
  let sfOauthModalOpen = false;
  let sfOauthPrevZone = "rows";
  let sfOauthFocusIdx = 0;
  let sfOauthStore = "gog";
  let sfOauthPollTimer = null;
  let sfOauthCompleting = false;

  function getSfOauthTargets() {
    const modal = $("#sf-oauth-modal");
    return getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
  }

  function updateSfOauthFocusRing(resetInitial = false) {
    if (!sfOauthModalOpen) return;
    const targets = getSfOauthTargets();
    if (!targets.length) return;
    if (resetInitial || sfOauthFocusIdx < 0 || sfOauthFocusIdx >= targets.length) {
      const inputIdx = targets.findIndex((el) => el.id === "sf-oauth-reopen-btn");
      sfOauthFocusIdx = inputIdx >= 0 ? inputIdx : 0;
    }
    targets.forEach((el, idx) => {
      const on = idx === sfOauthFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (el.tagName === "BUTTON") el.focus({ preventScroll: true });
      }
    });
  }

  function stopSfOauthPolling() {
    if (sfOauthPollTimer) {
      clearInterval(sfOauthPollTimer);
      sfOauthPollTimer = null;
    }
  }

  function renderSfOauthStatus(j) {
    const box = $("#sf-oauth-status-box");
    const submitBtn = $("#sf-oauth-submit-btn");
    if (!box) return;
    const d = j && typeof j === "object" ? j : {};
    const state = String(d.oauthStatus || (typeof d.status === "string" ? d.status : "") || "waiting").toLowerCase();
    box.classList.remove("ok", "warn");
    if (state === "done") {
      box.classList.add("ok");
      box.textContent = d.message || "Signed in and synced!";
    } else if (state === "error") {
      box.classList.add("warn");
      box.textContent = d.error || d.message || "Sign-in error — paste redirect URL or code below and click Complete Sign-In.";
    } else if (state === "exchanging") {
      box.classList.add("warn");
      box.textContent = d.message || "Completing sign-in and syncing your games…";
    } else {
      box.classList.add("warn");
      box.textContent = d.message || "Sign in using the browser window. Your games will sync automatically.";
    }
    if (submitBtn) {
      submitBtn.disabled = Boolean(sfOauthCompleting || state === "exchanging");
      submitBtn.textContent = (sfOauthCompleting || state === "exchanging") ? "Signing In…" : "Complete Sign-In";
    }
    if (sfOauthModalOpen && document.activeElement?.id !== "sf-oauth-code-input") {
      updateSfOauthFocusRing(false);
    }
  }

  async function finishSfOauthSuccess(payload) {
    stopSfOauthPolling();
    closeStorefrontOAuthModal(false);
    const stNow = payload && payload.status && typeof payload.status === "object"
      ? payload.status
      : (payload && payload.steam ? payload : null);
    if (stNow) {
      storefrontStatus = stNow;
      addSfStatus = stNow;
    } else {
      await refreshStorefrontStatus();
      addSfStatus = storefrontStatus;
    }
    await reloadLibrary(null);
    if (!$("#storefront-modal")?.classList.contains("hidden")) renderStorefrontModal();
    if (!$("#add-app-modal")?.classList.contains("hidden") && typeof isStorefrontTab === "function" && isStorefrontTab(addAppTab)) {
      renderAddAppStorefront();
    }
    toast((payload && payload.message) || "Signed in and synced!");
  }

  async function pollSfOauthStatus() {
    if (!sfOauthModalOpen || sfOauthCompleting) return;
    try {
      const r = await fetch("/api/storefronts/oauth/status");
      if (!r.ok) return;
      const j = await r.json().catch(() => ({}));
      if (!sfOauthModalOpen) return;
      const state = String(j.oauthStatus || (typeof j.status === "string" ? j.status : "") || "").toLowerCase();
      renderSfOauthStatus(j);
      if (state === "done") {
        await finishSfOauthSuccess(j);
      }
    } catch (e) {}
  }

  async function submitStorefrontOAuthCode() {
    if (sfOauthCompleting) return;
    const rawCode = String($("#sf-oauth-code-input")?.value || "").trim();
    if (!rawCode) {
      toast("Paste the redirect URL or authorization code first");
      return;
    }
    sfOauthCompleting = true;
    renderSfOauthStatus({ oauthStatus: "exchanging", message: "Signing in and syncing your games…" });
    try {
      const r = await fetch("/api/storefronts/oauth/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: sfOauthStore, provider: sfOauthStore, code: rawCode }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        await finishSfOauthSuccess(j);
      } else {
        renderSfOauthStatus({ oauthStatus: "error", error: (j && j.error) || "Sign-in failed — check the redirect URL or code and try again." });
        toast((j && j.error) || "Could not complete sign-in");
      }
    } catch (e) {
      renderSfOauthStatus({ oauthStatus: "error", error: "Could not reach sign-in service." });
      toast("Sign-in request failed");
    } finally {
      sfOauthCompleting = false;
      if (sfOauthModalOpen) updateSfOauthFocusRing(false);
    }
  }

  async function openStorefrontOAuthModal(store) {
    const stKey = String(store || "gog").toLowerCase();
    const modal = $("#sf-oauth-modal");
    if (!modal) return;
    sfOauthStore = stKey;
    sfOauthCompleting = false;
    if (!sfOauthModalOpen) sfOauthPrevZone = zone;
    sfOauthModalOpen = true;

    const label = stKey === "gog" ? "GOG" : (stKey === "epic" ? "Epic Games" : "Amazon Games");
    const titleEl = $("#sf-oauth-title");
    const subEl = $("#sf-oauth-sub");
    const step2El = $("#sf-oauth-step2-desc");
    const codeIn = $("#sf-oauth-code-input");
    const fbRow = $("#sf-oauth-fallback-row");
    if (titleEl) titleEl.textContent = "Sign In to " + label;
    if (subEl) subEl.textContent = `Sign into your ${label} account directly to sync owned games — no Heroic or CLI required.`;
    if (step2El) {
      step2El.textContent = stKey === "gog"
        ? "If you signed in with an external browser, copy the final URL (embed.gog.com/on_login_success?...code=...) and paste it below."
        : (stKey === "epic"
          ? "If you signed in with an external browser, copy the authorizationCode JSON or redirect URL from epicgames.com/id/api/redirect and paste it below."
          : "Once you finish logging into Amazon Games in the browser window, your games sync automatically.");
    }
    if (fbRow) fbRow.classList.toggle("hidden", stKey === "amazon");
    if (codeIn) {
      codeIn.value = "";
      codeIn.placeholder = stKey === "gog"
        ? "Paste https://embed.gog.com/on_login_success?...code=... or code"
        : "Paste authorizationCode or redirect JSON";
    }

    modal.classList.remove("hidden");
    renderSfOauthStatus({ oauthStatus: "waiting", message: `Opening ${label} sign-in window…` });
    updateSfOauthFocusRing(true);

    try {
      const r = await fetch("/api/storefronts/oauth/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store: stKey, provider: stKey }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        renderSfOauthStatus(j);
      } else {
        renderSfOauthStatus({ oauthStatus: "error", error: (j && j.error) || `Could not open ${label} sign-in.` });
      }
    } catch (e) {
      renderSfOauthStatus({ oauthStatus: "error", error: `Could not start ${label} sign-in.` });
    }

    stopSfOauthPolling();
    sfOauthPollTimer = setInterval(pollSfOauthStatus, 1200);
  }

  function closeStorefrontOAuthModal(cancelRemote = true) {
    if (!sfOauthModalOpen) return;
    sfOauthModalOpen = false;
    stopSfOauthPolling();
    if (typeof oskOpen !== "undefined" && oskOpen && typeof closeOsk === "function") {
      closeOsk();
    }
    $("#sf-oauth-code-input")?.blur?.();
    $("#sf-oauth-modal")?.classList.add("hidden");
    if (cancelRemote) {
      fetch("/api/storefronts/oauth/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
    }
    zone = sfOauthPrevZone || "rows";
    if (zone === "storefront") updateStorefrontFocusRing();
    else if (zone === "add-app") updateAddAppFocusRing(false);
  }

  async function highlightItemInHome(item) {
    if (!item) return;
    if (confirmActionState) closeConfirmActionModal(false);
    if (sfDrivePickerState) closeStorefrontDrivePicker(null);
    if (window.GameDetails && window.GameDetails.isOpen()) window.GameDetails.close();
    if (!$("#downloads-modal")?.classList.contains("hidden")) {
      $("#downloads-modal")?.classList.add("hidden");
    }
    if (!$("#storefront-modal")?.classList.contains("hidden")) {
      $("#storefront-modal")?.classList.add("hidden");
    }

    const matchItem = () => {
      const targetId = item.id || item._catalogId || "";
      const titleLower = String(item.title || "").trim().toLowerCase();
      return ITEMS.find((x) => x.id === targetId)
        || (titleLower ? ITEMS.find((x) => String(x.title || "").trim().toLowerCase() === titleLower) : null);
    };
    let resolved = matchItem();
    if (!resolved) {
      await reloadLibrary(null);
      resolved = matchItem();
    }
    const targetId = resolved ? resolved.id : (item.id || item._catalogId);
    const titleStr = (resolved && resolved.title) || item.title || "Item";

    const findInCurrentRows = () => {
      for (let r = 0; r < renderedRows.length; r++) {
        const c = renderedRows[r].items.findIndex((x) => x.id === targetId);
        if (c >= 0) return { r, c };
      }
      return null;
    };

    const visibleTabs = getVisibleTopTabs();
    const customTabIds = (Array.isArray(ui.customTabs) ? ui.customTabs : [])
      .filter((ct) => ct && Array.isArray(ct.itemIds) && ct.itemIds.includes(targetId))
      .map((ct) => ct.id);
    const preferredOrder = [...customTabIds];
    if (resolved && resolved.source === "Steam") preferredOrder.push("steam");
    if (resolved && resolved.type === "app") preferredOrder.push("apps");
    else preferredOrder.push("games");
    preferredOrder.push("all", "recent");
    visibleTabs.forEach((t) => {
      if (!preferredOrder.includes(t.id)) preferredOrder.push(t.id);
    });

    let hit = null;
    let chosenTabLabel = "";
    for (const tabId of preferredOrder) {
      const tIdx = visibleTabs.findIndex((t) => t.id === tabId);
      if (tIdx < 0) continue;
      switchTopTab(tIdx, 0);
      topBtnIdx = tIdx;
      renderAll();
      hit = findInCurrentRows();
      if (hit) {
        chosenTabLabel = visibleTabs[tIdx].label || tabId;
        break;
      }
    }

    if (!hit) {
      zone = "rows";
      renderAll();
      toast(`"${titleStr}" is not yet visible on the Home screen`);
      return;
    }

    rowIdx = hit.r;
    colIdx = hit.c;
    zone = "rows";
    updateFocusVisuals();
    positionTracks();
    const tile = $(".tile.focus");
    if (tile) {
      tile.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
      tile.classList.remove("card-spotlight-pulse");
      void tile.offsetWidth;
      tile.classList.add("card-spotlight-pulse");
      setTimeout(() => tile.classList.remove("card-spotlight-pulse"), 3400);
    }
    toast(`Highlighted "${titleStr}" in ${chosenTabLabel} tab`);
  }

  function focusHomeItemById(targetId, pulseInstall = false) {
    if (!targetId) return false;
    const findInRows = () => {
      for (let r = 0; r < renderedRows.length; r++) {
        const c = renderedRows[r].items.findIndex((x) => x.id === targetId);
        if (c >= 0) return { r, c };
      }
      return null;
    };
    let hit = findInRows();
    if (!hit) {
      const visibleTabs = getVisibleTopTabs();
      const itemObj = ITEMS.find((x) => x.id === targetId);
      const preferredOrder = [];
      if (itemObj && itemObj.source === "Steam") preferredOrder.push("steam");
      preferredOrder.push("all", "games", "recent");
      for (const tabId of preferredOrder) {
        const tIdx = visibleTabs.findIndex((t) => t.id === tabId);
        if (tIdx >= 0) {
          switchTopTab(tIdx, 0);
          topBtnIdx = tIdx;
          renderAll();
          hit = findInRows();
          if (hit) break;
        }
      }
    }
    if (!hit) return false;
    rowIdx = hit.r;
    colIdx = hit.c;
    zone = "rows";
    updateFocusVisuals();
    positionTracks();
    if (pulseInstall) {
      const tile = $(".tile.focus");
      if (tile) {
        tile.classList.remove("just-installed");
        void tile.offsetWidth;
        tile.classList.add("just-installed");
        setTimeout(() => tile.classList.remove("just-installed"), 1800);
      }
    }
    return true;
  }

  function formatBytesHuman(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "—";
    const tb = 1024 * 1024 * 1024 * 1024;
    const gb = 1024 * 1024 * 1024;
    const mb = 1024 * 1024;
    if (b >= tb) return (b / tb).toFixed(2).replace(/\.00$/, "") + " TB";
    if (b >= gb) return (b / gb).toFixed(1).replace(/\.0$/, "") + " GB";
    return Math.max(1, Math.round(b / mb)) + " MB";
  }

  function updateSfDriveFocusRing() {
    const modal = $("#sf-drive-modal");
    if (!modal || !sfDrivePickerState) return;
    const cards = Array.from(modal.querySelectorAll("#sf-drive-list .sf-drive-card"));
    const closeBtn = $("#sf-drive-close-btn");
    cards.forEach((c) => c.classList.remove("keyfocus"));
    closeBtn?.classList.remove("keyfocus");
    if (sfDrivePickerState.focusClose && closeBtn) {
      closeBtn.classList.add("keyfocus");
      return;
    }
    if (!cards.length) {
      closeBtn?.classList.add("keyfocus");
      return;
    }
    sfDrivePickerState.focusIdx = Math.max(0, Math.min(cards.length - 1, sfDrivePickerState.focusIdx));
    const cur = cards[sfDrivePickerState.focusIdx];
    if (cur) {
      cur.classList.add("keyfocus");
      cur.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  function renderStorefrontDrivePicker() {
    const st = sfDrivePickerState;
    const modal = $("#sf-drive-modal");
    const gameEl = $("#sf-drive-game");
    const listEl = $("#sf-drive-list");
    const subEl = $("#sf-drive-sub");
    if (!st || !modal || !gameEl || !listEl) return;

    const it = st.item || {};
    const srcName = it.source || "Steam";
    if (subEl) {
      subEl.textContent = srcName === "Steam"
        ? "Pick a Steam library or mounted drive — installs silently in the background without Steam's popup"
        : `Pick a drive to install ${it.title || "this game"} silently in the background`;
    }

    gameEl.innerHTML = "";
    const thumbWrap = document.createElement("div");
    thumbWrap.className = "sf-drive-thumb";
    if (it.grid) {
      const img = document.createElement("img");
      img.src = it.grid;
      img.alt = "";
      thumbWrap.appendChild(img);
    } else {
      thumbWrap.textContent = (it.title || "G").slice(0, 2).toUpperCase();
    }
    const gMeta = document.createElement("div");
    gMeta.className = "sf-drive-game-meta";
    const gTitle = document.createElement("strong");
    gTitle.textContent = it.title || "Game";
    const gSub = document.createElement("span");
    const szTxt = (it.sizeBytes && it.sizeBytes > 0) ? ` · Approx. ${formatBytesHuman(it.sizeBytes)}` : "";
    gSub.textContent = `${srcName}${szTxt}`;
    gMeta.append(gTitle, gSub);
    gameEl.append(thumbWrap, gMeta);

    listEl.innerHTML = "";
    if (st.loading) {
      const ld = document.createElement("div");
      ld.className = "sf-drive-empty";
      ld.textContent = "Scanning Steam libraries and mounted drives…";
      listEl.appendChild(ld);
      updateSfDriveFocusRing();
      return;
    }
    const libs = Array.isArray(st.libraries) ? st.libraries : [];
    if (!libs.length) {
      const em = document.createElement("div");
      em.className = "sf-drive-empty";
      em.textContent = "No writable drives found. Press B to cancel.";
      listEl.appendChild(em);
      updateSfDriveFocusRing();
      return;
    }

    libs.forEach((lib, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sf-drive-card";
      btn.setAttribute("role", "option");
      const total = Number(lib.totalBytes) || 0;
      const free = Number(lib.freeBytes) || 0;
      const used = Number(lib.usedBytes) || Math.max(0, total - free);
      const usedPct = total > 0 ? Math.max(2, Math.min(100, Math.round((used / total) * 100))) : 0;

      const top = document.createElement("div");
      top.className = "sf-drive-card-top";
      const nameWrap = document.createElement("div");
      nameWrap.className = "sf-drive-card-title";
      const nameSpan = document.createElement("strong");
      nameSpan.textContent = lib.label || lib.path || `Drive ${idx + 1}`;
      nameWrap.appendChild(nameSpan);
      if (lib.isDefault) {
        const badge = document.createElement("span");
        badge.className = "sf-drive-badge default";
        badge.textContent = "Default";
        nameWrap.appendChild(badge);
      } else if (!lib.isSteamLibrary) {
        const badge = document.createElement("span");
        badge.className = "sf-drive-badge new";
        badge.textContent = "Create Library";
        nameWrap.appendChild(badge);
      }
      const freeSpan = document.createElement("span");
      freeSpan.className = "sf-drive-free tabular";
      freeSpan.textContent = `${formatBytesHuman(free)} free`;
      top.append(nameWrap, freeSpan);

      const pathEl = document.createElement("div");
      pathEl.className = "sf-drive-path";
      pathEl.textContent = lib.path || "";

      const barWrap = document.createElement("div");
      barWrap.className = "sf-drive-bar";
      const barFill = document.createElement("div");
      barFill.className = "sf-drive-bar-fill";
      barFill.style.width = usedPct + "%";
      barWrap.appendChild(barFill);

      const foot = document.createElement("div");
      foot.className = "sf-drive-foot tabular";
      const gamesTxt = lib.appsCount > 0 ? `${lib.appsCount} installed game${lib.appsCount === 1 ? "" : "s"}` : (lib.isSteamLibrary ? "Steam Library" : "Mounted Drive");
      foot.innerHTML = `<span>${gamesTxt}</span><span>${formatBytesHuman(used)} / ${formatBytesHuman(total)} used</span>`;

      btn.append(top, pathEl, barWrap, foot);
      btn.addEventListener("mouseenter", () => {
        if (!sfDrivePickerState) return;
        sfDrivePickerState.focusClose = false;
        sfDrivePickerState.focusIdx = idx;
        updateSfDriveFocusRing();
      });
      btn.addEventListener("click", () => {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        closeStorefrontDrivePicker(lib);
      });
      listEl.appendChild(btn);
    });
    updateSfDriveFocusRing();
  }

  async function openStorefrontDrivePicker(item, onSelect) {
    const modal = $("#sf-drive-modal");
    if (!modal) {
      if (typeof onSelect === "function") onSelect(null);
      return;
    }
    const prevZone = zone;
    sfDrivePickerState = {
      item: item || {},
      libraries: [],
      focusIdx: 0,
      focusClose: false,
      loading: true,
      onSelect: typeof onSelect === "function" ? onSelect : null,
      prevZone,
    };
    modal.classList.remove("hidden");
    zone = "sf-drive";
    renderStorefrontDrivePicker();
    try {
      const r = await fetch("/api/storefronts/steam-libraries");
      const j = r.ok ? await r.json().catch(() => ({})) : {};
      if (!sfDrivePickerState) return;
      const libs = Array.isArray(j.libraries) ? j.libraries : [];
      sfDrivePickerState.libraries = libs;
      sfDrivePickerState.loading = false;
      const defIdx = libs.findIndex((l) => l && l.isDefault);
      sfDrivePickerState.focusIdx = defIdx >= 0 ? defIdx : 0;
      renderStorefrontDrivePicker();
    } catch (e) {
      if (!sfDrivePickerState) return;
      sfDrivePickerState.loading = false;
      sfDrivePickerState.libraries = [];
      renderStorefrontDrivePicker();
    }
  }

  function closeStorefrontDrivePicker(selectedDrive = null) {
    const modal = $("#sf-drive-modal");
    const st = sfDrivePickerState;
    sfDrivePickerState = null;
    if (modal) modal.classList.add("hidden");
    if (st && st.prevZone) zone = st.prevZone;
    if (st && st.onSelect) {
      st.onSelect(selectedDrive);
    }
  }

  const storefrontFilterByTab = {};
  let psDiscoveredConsoles = [];
  let storefrontRenderSeq = 0;

  function openStorefrontModal(tab) {
    const modal = $("#storefront-modal");
    if (!modal) return;
    if (STOREFRONT_TABS.includes(tab)) storefrontTab = tab;
    if (zone !== "storefront") storefrontPrevZone = zone;
    storefrontStatusFilter = storefrontFilterByTab[storefrontTab] || "all";
    const sfSearch = $("#sf-search");
    if (sfSearch) sfSearch.value = "";
    storefrontRenderSeq += 1;
    const seq = storefrontRenderSeq;
    modal.classList.remove("hidden");
    zone = "storefront";
    storefrontFocusIdx = -1;
    // Render synchronously immediately so switching libraries never flashes the previous storefront
    renderStorefrontModal();
    refreshStorefrontStatus(seq);
    pollStorefrontInstallStatus();
  }

  async function closeStorefrontModal() {
    const modal = $("#storefront-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    if (sfInstallPollTimer && !hasActiveDownloads()) {
      clearInterval(sfInstallPollTimer);
      sfInstallPollTimer = null;
    }
    const highlightId = (sfInstallState && sfInstallState.lastInstalledId) || sfLastInstalledId;
    sfLastInstalledId = null;
    const addModalStillOpen = !$("#add-app-modal")?.classList.contains("hidden");
    zone = addModalStillOpen ? "add-app" : (storefrontPrevZone === "settings" ? "settings" : "rows");
    if (zone === "add-app") {
      updateAddAppFocusRing(false);
      return;
    }
    if (zone === "settings") {
      renderActiveSettings();
      return;
    }
    if (highlightId) {
      await reloadLibrary(null);
      if (!focusHomeItemById(highlightId, true)) {
        renderAll();
      }
    } else {
      renderAll();
    }
  }

  function getStorefrontGridCols() {
    const grid = $("#storefront-body .sf-grid");
    if (!grid) return 1;
    const cards = [...grid.querySelectorAll(".sf-game-card")];
    if (cards.length <= 1) return 1;
    const firstTop = cards[0].offsetTop;
    let cols = 0;
    for (const c of cards) {
      if (Math.abs(c.offsetTop - firstTop) <= 8) cols++;
      else break;
    }
    return Math.max(1, cols);
  }

  function updateStorefrontFocusRing() {
    const modal = $("#storefront-modal");
    if (!modal || zone !== "storefront") return;
    const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
    if (!targets.length) return;
    if (storefrontFocusIdx < 0 || storefrontFocusIdx >= targets.length) {
      storefrontFocusIdx = getInitialContentFocusIdx(targets);
    }
    const activeEl = targets[storefrontFocusIdx];
    const activeCard = activeEl ? activeEl.closest(".sf-game-card") : null;
    modal.querySelectorAll(".sf-game-card.sf-focused").forEach((c) => {
      if (c !== activeCard) c.classList.remove("sf-focused");
    });
    targets.forEach((el, idx) => {
      const on = idx === storefrontFocusIdx;
      el.classList.toggle("keyfocus", on);
    });
    if (activeCard) {
      activeCard.classList.add("sf-focused");
      activeCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  const DIRECT_APP_STORES = new Set(["psremote", "xboxgp", "luna", "steamlink"]);

  async function handleDockStorefrontActivate(storeKey, forceSetup = false) {
    const key = String(storeKey || "").trim().toLowerCase();
    if (!DIRECT_APP_STORES.has(key) || forceSetup) {
      openStorefrontModal(key);
      return;
    }
    let st = storefrontStatus;
    if (!st) {
      try {
        const r = await fetch("/api/storefronts/status");
        if (r.ok) {
          st = await r.json().catch(() => null);
          if (st) storefrontStatus = st;
        }
      } catch (e) {}
    }
    const s = (st && st[key]) || {};
    const extraCatalog = (st && Array.isArray(st.catalog)) ? st.catalog : [];
    const findDirectItem = () => {
      if (key === "luna") {
        return ITEMS.find((x) => x.id === "luna-hub" || /amazon\s*luna/i.test(String(x.title || "")))
          || extraCatalog.find((x) => x.id === "luna-hub" || x.source === "Amazon Luna")
          || { id: "luna-hub", title: "Amazon Luna", type: "app", source: "Amazon Luna", runner: "webapp", launchUrl: "https://luna.amazon.com" };
      }
      if (key === "psremote") {
        const ready = Boolean(s.clientDetected || s.clientAvailable || s.installed || s.chiakiInstalled);
        if (!ready) return null;
        return ITEMS.find((x) => /chiaki|ps\s*remote/i.test(String(x.title || "")) || String(x.id || "").includes("psremote"))
          || extraCatalog.find((x) => x.source === "PS Remote Play" && x.installed)
          || { id: "psremote-hub", title: "PS Remote Play (Chiaki-ng)", type: "app", source: "PS Remote Play", runner: "psremote" };
      }
      if (key === "xboxgp") {
        const ready = Boolean(s.greenlightDetected || s.greenlightAvailable || s.installed || s.greenlightInstalled);
        if (!ready) return null;
        return ITEMS.find((x) => /greenlight|xbox\s*game\s*pass/i.test(String(x.title || "")) || String(x.id || "").includes("xboxgp"))
          || extraCatalog.find((x) => x.source === "Xbox Game Pass" && x.installed)
          || { id: "xboxgp-greenlight", title: "Xbox Game Pass (Greenlight)", type: "app", source: "Xbox Game Pass", runner: "xboxgp-greenlight" };
      }
      if (key === "steamlink") {
        const ready = Boolean(s.clientDetected || s.clientAvailable || s.installed || s.connected);
        if (!ready) return null;
        return ITEMS.find((x) => /steam\s*link/i.test(String(x.title || "")) || String(x.id || "").includes("steamlink"))
          || extraCatalog.find((x) => x.source === "Steam Link" && x.installed)
          || { id: "steamlink-hub", title: "Steam Link", type: "app", source: "Steam Link", runner: "steamlink" };
      }
      return null;
    };
    const launchItem = findDirectItem();
    if (launchItem) {
      toast("Launching " + (launchItem.title || key) + "… (Press Y on Dock icon for Setup)");
      activate(launchItem);
      return;
    }
    openStorefrontModal(key);
  }

  function storefrontNavigate(dir) {
    const modal = $("#storefront-modal");
    if (!modal) return false;
    const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
    if (!targets.length) return false;
    if (storefrontFocusIdx < 0 || storefrontFocusIdx >= targets.length) {
      storefrontFocusIdx = getInitialContentFocusIdx(targets);
      updateStorefrontFocusRing();
      return true;
    }

    const cur = targets[storefrontFocusIdx];
    const headerTargets = targets.filter((el) => el.closest(".sf-head"));
    const toolbarTargets = targets.filter((el) => el.closest(".sf-toolbar"));
    const accountTargets = targets.filter((el) => el.closest(".sf-account-bar"));
    const getSfCardButtons = (card) => {
      if (!card) return [];
      if (card.matches("button")) return card.disabled ? [] : [card];
      return getModalTargets(card, "button:not(:disabled)");
    };
    const grid = $("#storefront-body .sf-grid");
    const cards = grid ? [...grid.querySelectorAll(".sf-game-card")].filter((c) => getSfCardButtons(c).length > 0) : [];
    const cols = getStorefrontGridCols();

    const curCard = cur.classList.contains("sf-game-card") ? cur : cur.closest(".sf-game-card");
    const zoneList = [];
    if (headerTargets.length) zoneList.push(headerTargets);
    if (toolbarTargets.length) zoneList.push(toolbarTargets);
    if (accountTargets.length) zoneList.push(accountTargets);

    // True 2D geometric spatial navigation fallback across all visible focusable elements in #storefront-modal
    const navigate2DGeometric = () => {
      const cr = cur.getBoundingClientRect();
      const cx = cr.left + cr.width / 2;
      const cy = cr.top + cr.height / 2;
      let bestIdx = -1;
      let bestScore = Infinity;
      for (let i = 0; i < targets.length; i++) {
        if (i === storefrontFocusIdx) continue;
        const r = targets[i].getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const tx = r.left + r.width / 2;
        const ty = r.top + r.height / 2;
        const dx = tx - cx;
        const dy = ty - cy;
        if (dir === "down" && dy <= 8) continue;
        if (dir === "up" && dy >= -8) continue;
        if (dir === "right" && dx <= 8) continue;
        if (dir === "left" && dx >= -8) continue;
        const primary = (dir === "up" || dir === "down") ? Math.abs(dy) : Math.abs(dx);
        const cross = (dir === "up" || dir === "down") ? Math.abs(dx) : Math.abs(dy);
        // Prefer same-row for left/right and closest vertical row for up/down
        if ((dir === "left" || dir === "right") && cross > Math.max(cr.height, r.height) * 1.15) continue;
        const score = primary + cross * ((dir === "up" || dir === "down") ? 0.45 : 2.2);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        storefrontFocusIdx = bestIdx;
        updateStorefrontFocusRing();
        return true;
      }
      return false;
    };

    if (curCard && cards.length) {
      const cardIdx = cards.indexOf(curCard);
      const cardBtns = getSfCardButtons(curCard);
      const btnSubIdx = Math.max(0, cardBtns.indexOf(cur));
      const row = Math.floor(cardIdx / cols);
      const col = cardIdx % cols;

      if (dir === "left") {
        if (btnSubIdx > 0) {
          storefrontFocusIdx = targets.indexOf(cardBtns[btnSubIdx - 1]);
          updateStorefrontFocusRing();
          return true;
        }
        if (cardIdx > 0) {
          const prevBtns = getSfCardButtons(cards[cardIdx - 1]);
          storefrontFocusIdx = targets.indexOf(prevBtns[prevBtns.length - 1] || prevBtns[0]);
          updateStorefrontFocusRing();
          return true;
        }
        return false;
      }
      if (dir === "right") {
        if (btnSubIdx < cardBtns.length - 1) {
          storefrontFocusIdx = targets.indexOf(cardBtns[btnSubIdx + 1]);
          updateStorefrontFocusRing();
          return true;
        }
        if (cardIdx < cards.length - 1) {
          const nextBtns = getSfCardButtons(cards[cardIdx + 1]);
          storefrontFocusIdx = targets.indexOf(nextBtns[0]);
          updateStorefrontFocusRing();
          return true;
        }
        return false;
      }
      if (dir === "down") {
        if (btnSubIdx < cardBtns.length - 1) {
          storefrontFocusIdx = targets.indexOf(cardBtns[btnSubIdx + 1]);
          updateStorefrontFocusRing();
          return true;
        }
        const nextCardIdx = cardIdx + cols;
        let destCard = null;
        if (nextCardIdx < cards.length) {
          destCard = cards[nextCardIdx];
        } else {
          const totalRows = Math.ceil(cards.length / cols);
          if (row < totalRows - 1) destCard = cards[cards.length - 1];
        }
        if (destCard) {
          const destBtns = getSfCardButtons(destCard);
          const pick = destBtns[0];
          storefrontFocusIdx = targets.indexOf(pick);
          updateStorefrontFocusRing();
          return true;
        }
        return navigate2DGeometric();
      }
      if (dir === "up") {
        if (btnSubIdx > 0) {
          storefrontFocusIdx = targets.indexOf(cardBtns[btnSubIdx - 1]);
          updateStorefrontFocusRing();
          return true;
        }
        if (row > 0) {
          const prevCardIdx = Math.max(0, cardIdx - cols);
          const destBtns = getSfCardButtons(cards[prevCardIdx]);
          const pick = destBtns[destBtns.length - 1] || destBtns[0];
          storefrontFocusIdx = targets.indexOf(pick);
          updateStorefrontFocusRing();
          return true;
        }
        if (navigate2DGeometric()) return true;
        const upperBand = zoneList[zoneList.length - 1];
        if (upperBand && upperBand.length) {
          const pickIdx = Math.min(upperBand.length - 1, Math.round((col / Math.max(1, cols - 1)) * (upperBand.length - 1)));
          storefrontFocusIdx = targets.indexOf(upperBand[pickIdx]);
          updateStorefrontFocusRing();
          return true;
        }
        return false;
      }
    }

    // Current focus is in header / toolbar / account band (supports multi-row platform bars like PS Remote Play!)
    const bandIdx = zoneList.findIndex((b) => b.includes(cur));
    if (bandIdx >= 0) {
      if (dir === "up" || dir === "down") {
        if (navigate2DGeometric()) return true;
      }
      const band = zoneList[bandIdx];
      const posInBand = band.indexOf(cur);
      if (dir === "left") {
        if (navigate2DGeometric()) return true;
        if (posInBand > 0) {
          storefrontFocusIdx = targets.indexOf(band[posInBand - 1]);
          updateStorefrontFocusRing();
          return true;
        }
        return false;
      }
      if (dir === "right") {
        if (navigate2DGeometric()) return true;
        if (posInBand < band.length - 1) {
          storefrontFocusIdx = targets.indexOf(band[posInBand + 1]);
          updateStorefrontFocusRing();
          return true;
        }
        return false;
      }
      if (dir === "up" && bandIdx > 0) {
        const prevBand = zoneList[bandIdx - 1];
        const ratio = band.length > 1 ? posInBand / (band.length - 1) : 0;
        const pick = prevBand[Math.min(prevBand.length - 1, Math.round(ratio * (prevBand.length - 1)))];
        storefrontFocusIdx = targets.indexOf(pick);
        updateStorefrontFocusRing();
        return true;
      }
      if (dir === "down") {
        if (bandIdx < zoneList.length - 1) {
          const nextBand = zoneList[bandIdx + 1];
          const ratio = band.length > 1 ? posInBand / (band.length - 1) : 0;
          const pick = nextBand[Math.min(nextBand.length - 1, Math.round(ratio * (nextBand.length - 1)))];
          storefrontFocusIdx = targets.indexOf(pick);
          updateStorefrontFocusRing();
          return true;
        }
        if (cards.length) {
          const ratio = band.length > 1 ? posInBand / (band.length - 1) : 0;
          const col = Math.min(cols - 1, Math.min(cards.length - 1, Math.round(ratio * Math.max(0, Math.min(cols, cards.length) - 1))));
          const cardBtns = getSfCardButtons(cards[col]);
          if (cardBtns.length) {
            storefrontFocusIdx = targets.indexOf(cardBtns[0]);
            updateStorefrontFocusRing();
            return true;
          }
        }
      }
    }

    if (navigate2DGeometric()) return true;
    const fallbackIdx = findSpatialTarget(targets, storefrontFocusIdx, dir);
    if (fallbackIdx !== storefrontFocusIdx) {
      storefrontFocusIdx = fallbackIdx;
      updateStorefrontFocusRing();
      return true;
    }
    return false;
  }

  async function refreshStorefrontStatus(seq) {
    const mySeq = typeof seq === "number" ? seq : ++storefrontRenderSeq;
    try {
      const r = await fetch("/api/storefronts/status");
      if (r.ok) {
        const nextSt = await r.json();
        if (mySeq !== storefrontRenderSeq) return;
        storefrontStatus = nextSt;
      }
    } catch (e) {}
    if (mySeq !== storefrontRenderSeq) return;
    renderStorefrontModal();
  }

  async function storefrontLinkAction(payload) {
    try {
      const reqPayload = Object.assign({}, payload || {});
      if (reqPayload.store && !reqPayload.provider) reqPayload.provider = reqPayload.store;
      if (reqPayload.provider && !reqPayload.store) reqPayload.store = reqPayload.provider;
      const r = await fetch("/api/storefronts/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqPayload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || "Could not update storefront link");
        return;
      }
      const nextStatus = j.status || (j.steam ? j : null);
      if (nextStatus) {
        storefrontStatus = nextStatus;
        addSfStatus = nextStatus;
      }
      toast(j.message || "Storefront updated");
      renderStorefrontModal();
      if (!$("#add-app-modal")?.classList.contains("hidden") && typeof isStorefrontTab === "function" && isStorefrontTab(addAppTab)) {
        renderAddAppStorefront();
      }
    } catch (e) {
      toast("Storefront request failed");
    }
  }

  async function storefrontSync(store) {
    toast("Syncing " + (store === "all" ? "storefronts" : String(store || "steam").toUpperCase()) + " library…");
    try {
      const reqPayload = { store, provider: store };
      if (store === "steam" || store === "all") {
        const typedSteamId = String($("#sf-steam-id")?.value || "").trim();
        const typedApiKey = String($("#sf-steam-key")?.value || "").trim();
        if (typedSteamId) reqPayload.steamId = typedSteamId;
        if (typedApiKey) reqPayload.apiKey = typedApiKey;
      }
      const r = await fetch("/api/storefronts/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqPayload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(j.error || "Sync failed");
        return;
      }
      const nextStatus = j.status || (j.steam ? j : null);
      if (nextStatus) {
        storefrontStatus = nextStatus;
        addSfStatus = nextStatus;
      }
      await reloadLibrary(null);
      renderStorefrontModal();
      if (!$("#add-app-modal")?.classList.contains("hidden") && typeof isStorefrontTab === "function" && isStorefrontTab(addAppTab)) {
        renderAddAppStorefront();
      }
      const extra = Number(j.synced || 0);
      toast(extra > 0 ? `Synced ${extra} catalog titles` : "Library sync complete");
    } catch (e) {
      toast("Storefront sync error");
    }
  }

  function renderStorefrontModal() {
    const body = $("#storefront-body");
    if (!body) return;
    const meta = STOREFRONT_META[storefrontTab] || STOREFRONT_META.steam;
    const titleEl = $("#storefront-title");
    if (titleEl) titleEl.textContent = meta.title || "Storefront Library";

    document.querySelectorAll("[data-sf-status]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.sfStatus === storefrontStatusFilter);
    });

    const st = storefrontStatus || { steam: {}, gog: {}, epic: {}, amazon: {}, luna: {}, psremote: {}, steamlink: {}, xboxgp: {}, counts: {}, catalog: [] };
    const counts = st.counts || {};
    const targetSource = meta.source || "Steam";

    const matchesSfSource = (src) => src === targetSource || (storefrontTab === "amazon" && (src === "Amazon" || src === "Amazon Games"));
    // Merge installed ITEMS with remote catalog (deduplicated by id / lowercase title)
    const combinedMap = new Map();
    ITEMS.forEach((it) => {
      if (!it || it.id === "__add" || it.id === "empty") return;
      if (!matchesSfSource(it.source)) return;
      combinedMap.set(it.id, Object.assign({}, it, { installed: it.installed !== false, _itemRef: it }));
    });
    (Array.isArray(st.catalog) ? st.catalog : []).forEach((c) => {
      if (!c || !matchesSfSource(c.source)) return;
      const existing = combinedMap.get(c.id)
        || [...combinedMap.values()].find((x) => x.title.toLowerCase() === String(c.title || "").toLowerCase());
      if (existing) {
        if (c.grid && !existing.grid) existing.grid = c.grid;
        if (c.gridFallback && !existing.gridFallback) existing.gridFallback = c.gridFallback;
        if (c.hero && !existing.hero) existing.hero = c.hero;
        if (c.logo && !existing.logo) existing.logo = c.logo;
        if (c.description && !existing.description) existing.description = c.description;
        if (c.metaInfo && !existing.metaInfo) existing.metaInfo = c.metaInfo;
        if (c.installUri && !existing.installUri) existing.installUri = c.installUri;
        if (c.uninstallUri && !existing.uninstallUri) existing.uninstallUri = c.uninstallUri;
        if (c.launchUri && !existing.launchUri) existing.launchUri = c.launchUri;
        if (c.runner && !existing.runner) existing.runner = c.runner;
        if (c.storeApp && !existing.storeApp) existing.storeApp = c.storeApp;
        if (c.appid && !existing.appid) existing.appid = c.appid;
        if (c.installed === true) existing.installed = true;
        if (c.sizeBytes > 0 && !(existing.sizeBytes > 0)) existing.sizeBytes = c.sizeBytes;
        if (c.friendsPlaying > 0) existing.friendsPlaying = c.friendsPlaying;
        if (c.achievementsTotal > 0) {
          existing.achievementsTotal = c.achievementsTotal;
          existing.achievementsUnlocked = c.achievementsUnlocked || 0;
        }
        existing._catalogId = c.id;
      } else {
        combinedMap.set(c.id, Object.assign({}, c, { _catalogId: c.id }));
      }
    });

    const sfQuery = String($("#sf-search")?.value || "").trim().toLowerCase();
    const allForStore = [...combinedMap.values()];
    const filteredList = allForStore.filter((g) => {
      if (storefrontStatusFilter === "installed" && !g.installed) return false;
      if (storefrontStatusFilter === "uninstalled" && g.installed) return false;
      if (sfQuery && !String(g.title || "").toLowerCase().includes(sfQuery)) return false;
      return true;
    }).sort((a, b) => Number(Boolean(b.installed)) - Number(Boolean(a.installed)) || String(a.title || "").localeCompare(String(b.title || "")));

    let accountBarHtml = "";
    if (storefrontTab === "steam") {
      const s = st.steam || {};
      const connected = Boolean(s.connected || st.steamLinked);
      const cmdHint = (s.steamcmdAvailable || st.steamcmdAvailable) ? " · SteamCMD silent drive installs ready" : "";
      accountBarHtml = `
        <div class="sf-account-bar">
          <div>
            <strong>Steam Account</strong>
            <p class="settings-sub">${connected ? ("Linked: " + escapeHtml(s.username || s.steamId || "Steam User") + (s.autoDetected ? " (Auto-detected)" : "") + cmdHint) : ("Enter your 17-digit SteamID64 or auto-detect from local Steam login" + cmdHint)}</p>
          </div>
          <div class="sf-field-row" style="margin:0;flex:1;justify-content:flex-end">
            <input id="sf-steam-id" type="text" placeholder="17-digit SteamID64" value="${escapeHtml(s.steamId || "")}" style="max-width:210px">
            <input id="sf-steam-key" type="password" placeholder="${s.hasApiKey ? "API Key saved (leave blank to keep)" : "Optional API Key"}" value="" style="max-width:190px">
            <button type="button" id="sf-steam-auto" class="ed-mini">Auto-Detect</button>
            <button type="button" id="sf-steam-save" class="ed-btn primary">Link</button>
            <button type="button" id="sf-steam-sync" class="ed-mini">Sync (${counts.steam || allForStore.length})</button>
            ${connected ? '<button type="button" id="sf-steam-unlink" class="ed-mini">Unlink</button>' : ""}
          </div>
        </div>
      `;
    } else if (storefrontTab === "gog") {
      const g = st.gog || {};
      const connected = Boolean(g.connected || st.gogLinked);
      const heroicAvailable = Boolean(g.heroicDetected || st.heroicDetected);
      accountBarHtml = `
        <div class="sf-account-bar">
          <div>
            <strong>GOG Account</strong>
            <p class="settings-sub">${connected ? ("Signed in as " + escapeHtml(g.username || g.email || "GOG User")) : "Sign in directly with your GOG account to sync your owned library — no Heroic required"}</p>
          </div>
          <div class="sf-field-row" style="margin:0;flex:1;justify-content:flex-end">
            <button type="button" id="sf-gog-login" class="ed-btn primary">${connected ? "Switch Account" : "Log In to GOG"}</button>
            <button type="button" id="sf-gog-sync" class="ed-mini">Sync (${counts.gog || allForStore.length})</button>
            ${heroicAvailable ? '<button type="button" id="sf-gog-heroic" class="ed-mini">Open Heroic</button>' : ""}
            ${connected ? '<button type="button" id="sf-gog-unlink" class="ed-mini">Sign Out</button>' : ""}
          </div>
        </div>
      `;
    } else if (storefrontTab === "epic") {
      const e = st.epic || {};
      const connected = Boolean(e.connected || st.epicLinked);
      const heroicAvailable = Boolean(e.heroicDetected || st.heroicDetected);
      accountBarHtml = `
        <div class="sf-account-bar">
          <div>
            <strong>Epic Games Account</strong>
            <p class="settings-sub">${connected ? ("Signed in as " + escapeHtml(e.username || e.accountId || "Epic User")) : "Sign in directly with your Epic Games account to sync your owned library — no Heroic required"}</p>
          </div>
          <div class="sf-field-row" style="margin:0;flex:1;justify-content:flex-end">
            <button type="button" id="sf-epic-login" class="ed-btn primary">${connected ? "Switch Account" : "Log In to Epic"}</button>
            <button type="button" id="sf-epic-sync" class="ed-mini">Sync (${counts.epic || allForStore.length})</button>
            ${heroicAvailable ? '<button type="button" id="sf-epic-heroic" class="ed-mini">Open Heroic</button>' : ""}
            ${connected ? '<button type="button" id="sf-epic-unlink" class="ed-mini">Sign Out</button>' : ""}
          </div>
        </div>
      `;
    } else if (storefrontTab === "psremote") {
      const pObj = st.psremote || {};
      const connected = Boolean(pObj.connected || st.psremoteLinked);
      const clientReady = Boolean(pObj.clientDetected || pObj.clientAvailable || pObj.installed);
      const savedConsoles = Array.isArray(pObj.consoles) ? pObj.consoles : [];
      const discPills = psDiscoveredConsoles.length
        ? `<div class="sf-console-pills">${psDiscoveredConsoles.map((c, idx) => `<button type="button" class="sf-console-pill" data-ps-disc-idx="${idx}">${escapeHtml(c.nickname || "PlayStation")} (${escapeHtml(c.consoleType || "PS5")}) · ${escapeHtml(c.host)}</button>`).join("")}</div>`
        : "";
      accountBarHtml = `
        <div class="sf-account-bar sf-platform-bar">
          <div class="sf-platform-head">
            <div>
              <strong>PS Remote Play · Chiaki-ng</strong>
              <p class="settings-sub">${connected ? ("Paired: " + escapeHtml(pObj.username || (savedConsoles.length + " console(s)"))) : "Scan your local network or enter your PS5/PS4 IP, PSN Account ID, and 8-digit Remote Play PIN."}${clientReady ? " · Chiaki-ng ready" : " · Chiaki-ng not installed"}</p>
            </div>
            <div class="sf-field-row" style="margin:0;justify-content:flex-end">
              <button type="button" id="sf-ps-discover" class="ed-mini">Scan Network</button>
              ${!clientReady ? '<button type="button" id="sf-ps-install-chiaki" class="ed-btn primary">Install Chiaki-ng</button>' : '<button type="button" id="sf-ps-launch-chiaki" class="ed-btn primary">Open Chiaki-ng</button><button type="button" id="sf-ps-uninstall-chiaki" class="ed-mini danger">Uninstall Chiaki-ng</button>'}
              ${connected ? '<button type="button" id="sf-generic-unlink" class="ed-mini">Unlink</button>' : ""}
            </div>
          </div>
          ${discPills}
          <div class="sf-platform-tools">
            <input id="sf-ps-host" type="text" placeholder="Console IP (e.g. 192.168.1.50)" value="${escapeHtml(pObj.host || (savedConsoles[0] && savedConsoles[0].host) || "")}" style="max-width:190px">
            <input id="sf-ps-nick" type="text" placeholder="Nickname (e.g. Living Room PS5)" value="${escapeHtml((savedConsoles[0] && savedConsoles[0].nickname) || "Living Room PS5")}" style="max-width:190px">
            <input id="sf-ps-account" type="text" placeholder="PSN Account ID (Base64 or numeric)" value="" style="max-width:210px">
            <input id="sf-ps-pin" type="text" maxlength="8" placeholder="8-digit Console PIN" value="" style="max-width:155px">
            <button type="button" id="sf-ps-pair" class="ed-btn primary">Pair Console</button>
          </div>
        </div>
      `;
    } else if (storefrontTab === "amazon") {
      const aObj = st.amazon || {};
      const connected = Boolean(aObj.connected || st.amazonLinked);
      const heroicAvailable = Boolean(aObj.heroicDetected || st.heroicDetected);
      accountBarHtml = `
        <div class="sf-account-bar">
          <div>
            <strong>Amazon Games</strong>
            <p class="settings-sub">${connected ? ("Signed in: " + escapeHtml(aObj.username || "Amazon Games")) : "Sign directly into Amazon Games to sync and install your owned PC games — no Heroic required"}</p>
          </div>
          <div class="sf-field-row" style="margin:0;flex:1;justify-content:flex-end">
            <button type="button" id="sf-amazon-login" class="ed-btn primary">${connected ? "Switch Account" : "Log In to Amazon"}</button>
            <button type="button" id="sf-generic-sync" class="ed-mini">Sync (${counts.amazon || allForStore.length})</button>
            ${heroicAvailable ? '<button type="button" id="sf-generic-heroic" class="ed-mini">Open Heroic</button>' : ""}
            ${connected ? '<button type="button" id="sf-generic-unlink" class="ed-mini">Sign Out</button>' : ""}
          </div>
        </div>
      `;
    } else if (storefrontTab === "luna" || storefrontTab === "xboxgp") {
      const pObj = st[storefrontTab] || {};
      const isLuna = storefrontTab === "luna";
      const placeholderUrl = isLuna ? "https://luna.amazon.com/game/..." : "https://www.xbox.com/play/games/...";
      const greenlightReady = Boolean(pObj.greenlightDetected || pObj.greenlightAvailable || pObj.installed);
      accountBarHtml = `
        <div class="sf-account-bar sf-platform-bar">
          <div class="sf-platform-head">
            <div>
              <strong>${isLuna ? "Amazon Luna Cloud (Standalone)" : "Xbox Game Pass · Greenlight"}</strong>
              <p class="settings-sub">${isLuna ? "Runs standalone in a persistent controller-ready session — no Heroic or CLI required." : "Unified Xbox Game Pass (xCloud) + Xbox Remote Play via Greenlight."}</p>
            </div>
            <div class="sf-field-row" style="margin:0;justify-content:flex-end">
              ${isLuna ? '<button type="button" id="sf-cloud-launch-hub" class="ed-btn primary">Launch Amazon Luna</button>' : (greenlightReady ? '<button type="button" id="sf-xbox-greenlight" class="ed-btn primary">Open Greenlight</button><button type="button" id="sf-cloud-launch-hub" class="ed-mini">Open xCloud Web</button><button type="button" id="sf-xbox-uninstall-gl" class="ed-mini danger">Uninstall Greenlight</button>' : '<button type="button" id="sf-xbox-install-gl" class="ed-btn primary">Install Greenlight</button><button type="button" id="sf-cloud-launch-hub" class="ed-mini">Launch xCloud Web</button>')}
            </div>
          </div>
          <div class="sf-platform-tools">
            <input id="sf-cloud-title" type="text" placeholder="Game Shortcut Title (e.g. Halo Infinite)" style="max-width:220px">
            <input id="sf-cloud-url" type="url" placeholder="${placeholderUrl}" style="flex:1;min-width:220px">
            <button type="button" id="sf-cloud-add" class="ed-mini">+ Pin Game Shortcut</button>
          </div>
        </div>
      `;
    } else {
      const pObj = st[storefrontTab] || {};
      const connected = Boolean(pObj.connected || st[storefrontTab + "Linked"]);
      const identity = pObj.username || pObj.host || pObj.accountId || "";
      const clientReady = Boolean(pObj.clientDetected || pObj.clientAvailable || pObj.installed);
      accountBarHtml = `
        <div class="sf-account-bar">
          <div>
            <strong>${escapeHtml(meta.subtitle || meta.label)}</strong>
            <p class="settings-sub">${connected ? ("Linked: " + escapeHtml(identity || meta.label)) : escapeHtml(meta.hint || ("Link your " + meta.label + " host"))}${storefrontTab === "steamlink" ? (clientReady ? " · Steam Link ready" : " · Steam Link not installed") : ""}</p>
          </div>
          <div class="sf-field-row" style="margin:0;flex:1;justify-content:flex-end">
            <input id="sf-generic-user" type="text" placeholder="Host PC name or label" value="${escapeHtml(identity)}" style="max-width:220px">
            <button type="button" id="sf-generic-save" class="ed-btn primary">Save Host</button>
            ${storefrontTab === "steamlink" ? (!clientReady ? '<button type="button" id="sf-sl-install" class="ed-btn primary">Install Steam Link</button>' : '<button type="button" id="sf-generic-open-hub" class="ed-btn primary">Launch Steam Link</button><button type="button" id="sf-sl-uninstall" class="ed-mini danger">Uninstall Steam Link</button>') : '<button type="button" id="sf-generic-open-hub" class="ed-mini">Launch</button>'}
            ${connected ? '<button type="button" id="sf-generic-unlink" class="ed-mini">Unlink</button>' : ""}
          </div>
        </div>
      `;
    }

    const cardsHtml = filteredList.length
      ? filteredList.map((g, idx) => {
          const fallbackUrl = g.gridFallback ? safeMediaUrl(g.gridFallback) : "";
          const coverHtml = g.grid && !isVideoMedia(g.grid, g.gridIsVideo)
            ? `<img src="${safeMediaUrl(g.grid)}" data-fallback="${escapeHtml(fallbackUrl)}" data-title="${escapeHtml(g.title)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<div class="sf-game-fallback">${escapeHtml(g.title)}</div>`;
          const statsParts = [];
          if (Number(g.sizeBytes) > 0) {
            const gb = Number(g.sizeBytes) / 1073741824;
            statsParts.push(`<span class="sf-game-stat">${gb >= 0.1 ? gb.toFixed(1) + " GB" : Math.max(1, Math.round(Number(g.sizeBytes) / 1048576)) + " MB"}</span>`);
          }
          if (Number(g.friendsPlaying) > 0) {
            const n = Number(g.friendsPlaying);
            statsParts.push(`<span class="sf-game-stat friends">${n} friend${n === 1 ? "" : "s"} playing</span>`);
          }
          if (Number(g.achievementsTotal) > 0) {
            statsParts.push(`<span class="sf-game-stat achv">🏆 ${Number(g.achievementsUnlocked || 0)}/${Number(g.achievementsTotal)}</span>`);
          }
          const metaRowHtml = statsParts.length
            ? `<div class="sf-game-meta-row">${statsParts.join("")}</div>`
            : "";
          const isCloudCard = g.runner === "webapp" || Boolean(g.launchUrl);
          const badgeTxt = isCloudCard ? "Cloud Ready" : (g.installed ? "Installed" : "Not Installed");
          const canHighlight = Boolean(g.installed || isCloudCard);
          return `
            <div class="sf-game-card" data-sf-idx="${idx}">
              <div class="card-inward-ripples" aria-hidden="true">
                <span class="card-inward-ring"></span>
                <span class="card-inward-ring"></span>
                <span class="card-inward-ring"></span>
                <span class="card-inward-ring"></span>
              </div>
              <div class="sf-card-surface">
                <button type="button" class="sf-card-open-btn" data-sf-open-idx="${idx}">
                  <div class="sf-game-cover">
                    ${coverHtml}
                    <span class="sf-game-status ${(g.installed || isCloudCard) ? "installed" : ""}">${badgeTxt}</span>
                  </div>
                  <div class="sf-game-body">
                    <div class="sf-game-title">${escapeHtml(g.title)}</div>
                    <div class="sf-game-sub">${escapeHtml(g.source)}${g.playtimeMinutes > 0 ? " · " + formatPlaytimeHours(g.playtimeMinutes) : ""}</div>
                    ${metaRowHtml}
                  </div>
                </button>
                ${canHighlight ? `<div class="sf-card-acts"><button type="button" class="ed-mini sf-highlight-btn" data-sf-highlight-idx="${idx}">Highlight in Home</button></div>` : ""}
              </div>
            </div>
          `;
        }).join("")
      : `<div class="scanner-empty">No ${escapeHtml(targetSource)} titles match this view. Link or Sync your ${escapeHtml(targetSource)} account above to browse your full library.</div>`;

    body.innerHTML = `
      ${accountBarHtml}
      <div class="sf-grid">${cardsHtml}</div>
    `;

    $("#sf-steam-auto")?.addEventListener("click", () => storefrontLinkAction({ store: "steam", action: "autodetect" }));
    $("#sf-steam-save")?.addEventListener("click", () => storefrontLinkAction({
      store: "steam",
      action: "link",
      steamId: $("#sf-steam-id")?.value || "",
      apiKey: $("#sf-steam-key")?.value || undefined,
    }));
    $("#sf-steam-sync")?.addEventListener("click", () => storefrontSync("steam"));
    $("#sf-steam-unlink")?.addEventListener("click", () => storefrontLinkAction({ store: "steam", action: "unlink" }));

    $("#sf-gog-login")?.addEventListener("click", () => openStorefrontOAuthModal("gog"));
    $("#sf-gog-heroic")?.addEventListener("click", () => storefrontLinkAction({ store: "gog", action: "heroic-login" }));
    $("#sf-gog-sync")?.addEventListener("click", () => storefrontSync("gog"));
    $("#sf-gog-unlink")?.addEventListener("click", () => storefrontLinkAction({ store: "gog", action: "unlink" }));

    $("#sf-epic-login")?.addEventListener("click", () => openStorefrontOAuthModal("epic"));
    $("#sf-epic-heroic")?.addEventListener("click", () => storefrontLinkAction({ store: "epic", action: "heroic-login" }));
    $("#sf-epic-sync")?.addEventListener("click", () => storefrontSync("epic"));
    $("#sf-epic-unlink")?.addEventListener("click", () => storefrontLinkAction({ store: "epic", action: "unlink" }));

    // Real PS Remote Play (Chiaki-ng) LAN discovery & pairing
    $("#sf-ps-discover")?.addEventListener("click", async () => {
      toast("Scanning local network for PS5 / PS4 consoles…");
      try {
        const r = await fetch("/api/storefronts/psremote/discover", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          psDiscoveredConsoles = Array.isArray(j.consoles) ? j.consoles : [];
          toast(psDiscoveredConsoles.length ? `Found ${psDiscoveredConsoles.length} PlayStation console(s)` : "No consoles answered on LAN — enter IP manually");
          renderStorefrontModal();
        } else {
          toast(j.error || "Console scan failed");
        }
      } catch (e) {
        toast("Console scan failed");
      }
    });
    body.querySelectorAll("[data-ps-disc-idx]").forEach((pill) => {
      pill.addEventListener("click", () => {
        const c = psDiscoveredConsoles[Number(pill.dataset.psDiscIdx)];
        if (!c) return;
        const hInp = $("#sf-ps-host");
        const nInp = $("#sf-ps-nick");
        if (hInp) hInp.value = c.host || "";
        if (nInp) nInp.value = c.nickname || "PlayStation";
        toast(`Selected ${c.nickname || "PlayStation"} (${c.host})`);
      });
    });
    $("#sf-ps-pair")?.addEventListener("click", async () => {
      const host = String($("#sf-ps-host")?.value || "").trim();
      const nickname = String($("#sf-ps-nick")?.value || "").trim() || "PlayStation";
      const psnAccountId = String($("#sf-ps-account")?.value || "").trim();
      const pin = String($("#sf-ps-pin")?.value || "").trim();
      try {
        const r = await fetch("/api/storefronts/psremote/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ host, nickname, consoleType: nickname.toUpperCase().includes("PS4") ? "PS4" : "PS5", psnAccountId, pin }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          if (j.status) storefrontStatus = j.status;
          await reloadLibrary(null);
          renderStorefrontModal();
          toast(j.message || "PlayStation paired");
        } else {
          toast(j.error || "Could not pair PlayStation");
        }
      } catch (e) {
        toast("Pairing request failed");
      }
    });
    $("#sf-ps-install-chiaki")?.addEventListener("click", async () => {
      const r = await fetch("/api/storefronts/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "psremote-chiaki", title: "Chiaki-ng (PS Remote Play)", source: "PS Remote", runner: "psremote", installUri: "flatpak:io.github.streetpea.Chiaki4deck" }),
      });
      const j = await r.json().catch(() => ({}));
      toast((r.ok && j.ok) ? (j.message || "Installing Chiaki-ng…") : (j.error || "Could not install Chiaki-ng"));
      if (r.ok && j.ok) startStorefrontInstallPolling(j);
    });
    $("#sf-ps-launch-chiaki")?.addEventListener("click", () => {
      const chiakiItem = allForStore.find((x) => x.runner === "psremote") || allForStore[0];
      closeStorefrontModal();
      activate(chiakiItem ? (chiakiItem._itemRef || chiakiItem) : { id: "psremote-hub", title: "PS Remote Play (Chiaki-ng)", type: "app", source: "PS Remote", runner: "psremote" });
    });
    $("#sf-ps-uninstall-chiaki")?.addEventListener("click", () => {
      confirmAction({
        title: "Uninstall Chiaki-ng?",
        body: "This will uninstall Chiaki-ng (PS Remote Play client) from your system.",
        confirmLabel: "Uninstall",
        onConfirm: async () => {
          try {
            const r = await fetch("/api/storefronts/uninstall", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: "psremote-hub", runner: "psremote" }),
            });
            const j = await r.json().catch(() => ({}));
            toast((r.ok && j.ok) ? (j.message || "Uninstalled Chiaki-ng") : (j.error || "Could not uninstall Chiaki-ng"));
            await reloadLibrary(null);
            await refreshStorefrontStatus();
          } catch (e) {
            toast("Uninstall failed");
          }
        },
      });
    });

    // Direct Amazon Games sign-in
    $("#sf-amazon-login")?.addEventListener("click", () => openStorefrontOAuthModal("amazon"));

    // Amazon Luna & Xbox Game Pass Cloud launch + pinned game shortcuts
    $("#sf-cloud-launch-hub")?.addEventListener("click", () => {
      const targetUrl = storefrontTab === "luna" ? "https://luna.amazon.com" : "https://www.xbox.com/play";
      const hubItem = allForStore.find((x) => x.runner === "webapp" || x.launchUrl) || {
        id: storefrontTab === "luna" ? "luna-hub" : "xboxgp-cloud",
        title: storefrontTab === "luna" ? "Amazon Luna Cloud Hub" : "Xbox Cloud Gaming (Game Pass)",
        type: "app",
        source: meta.source,
        runner: "webapp",
        launchUrl: targetUrl,
      };
      closeStorefrontModal();
      activate(hubItem._itemRef || hubItem);
    });
    $("#sf-xbox-greenlight")?.addEventListener("click", () => {
      const glItem = allForStore.find((x) => x.runner === "xboxgp-greenlight") || {
        id: "xboxgp-greenlight",
        title: "Xbox Remote Play (Greenlight)",
        type: "app",
        source: "Xbox Game Pass",
        runner: "xboxgp-greenlight",
      };
      closeStorefrontModal();
      activate(glItem._itemRef || glItem);
    });
    $("#sf-xbox-uninstall-gl")?.addEventListener("click", () => {
      confirmAction({
        title: "Uninstall Greenlight?",
        body: "This will uninstall the Greenlight Xbox Remote Play client from your system.",
        confirmLabel: "Uninstall",
        onConfirm: async () => {
          try {
            const r = await fetch("/api/storefronts/uninstall", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: "xboxgp-greenlight", runner: "xboxgp-greenlight" }),
            });
            const j = await r.json().catch(() => ({}));
            toast((r.ok && j.ok) ? (j.message || "Uninstalled Greenlight") : (j.error || "Could not uninstall Greenlight"));
            await reloadLibrary(null);
            await refreshStorefrontStatus();
          } catch (e) {
            toast("Uninstall failed");
          }
        },
      });
    });
    $("#sf-xbox-install-gl")?.addEventListener("click", async () => {
      const r = await fetch("/api/storefronts/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "xboxgp-greenlight", title: "Greenlight Xbox Client", source: "Xbox Game Pass", runner: "xboxgp-greenlight", installUri: "flatpak:io.github.unknownskl.greenlight" }),
      });
      const j = await r.json().catch(() => ({}));
      toast((r.ok && j.ok) ? (j.message || "Installing Greenlight…") : (j.error || "Could not install Greenlight"));
      if (r.ok && j.ok) startStorefrontInstallPolling(j);
    });
    $("#sf-cloud-add")?.addEventListener("click", async () => {
      const title = String($("#sf-cloud-title")?.value || "").trim();
      const url = String($("#sf-cloud-url")?.value || "").trim();
      try {
        const r = await fetch("/api/storefronts/cloud-shortcut", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ store: storefrontTab, action: "add", title, url }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          if (j.status) storefrontStatus = j.status;
          await reloadLibrary(null);
          renderStorefrontModal();
          toast(j.message || "Cloud shortcut added");
        } else {
          toast(j.error || "Could not add cloud shortcut");
        }
      } catch (e) {
        toast("Could not add cloud shortcut");
      }
    });

    $("#sf-sl-install")?.addEventListener("click", async () => {
      const r = await fetch("/api/storefronts/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "steamlink-hub", title: "Steam Link", source: "Steam Link", runner: "steamlink", installUri: "flatpak:com.valvesoftware.SteamLink" }),
      });
      const j = await r.json().catch(() => ({}));
      toast((r.ok && j.ok) ? (j.message || "Installing Steam Link…") : (j.error || "Could not install Steam Link"));
      if (r.ok && j.ok) startStorefrontInstallPolling(j);
    });
    $("#sf-sl-uninstall")?.addEventListener("click", () => {
      confirmAction({
        title: "Uninstall Steam Link?",
        body: "This will uninstall the Steam Link client from your system.",
        confirmLabel: "Uninstall",
        onConfirm: async () => {
          try {
            const r = await fetch("/api/storefronts/uninstall", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: "steamlink-hub", runner: "steamlink" }),
            });
            const j = await r.json().catch(() => ({}));
            toast((r.ok && j.ok) ? (j.message || "Uninstalled Steam Link") : (j.error || "Could not uninstall Steam Link"));
            await reloadLibrary(null);
            await refreshStorefrontStatus();
          } catch (e) {
            toast("Uninstall failed");
          }
        },
      });
    });

    $("#sf-generic-save")?.addEventListener("click", () => {
      const val = $("#sf-generic-user")?.value || "";
      storefrontLinkAction({ store: storefrontTab, action: "link", username: val, host: val });
    });
    $("#sf-generic-heroic")?.addEventListener("click", () => storefrontLinkAction({ store: storefrontTab, action: "heroic-login" }));
    $("#sf-generic-open-hub")?.addEventListener("click", () => {
      if (storefrontTab === "amazon") {
        openStorefrontOAuthModal("amazon");
        return;
      }
      const hubItem = allForStore[0];
      if (hubItem) {
        closeStorefrontModal();
        activate(hubItem._itemRef || hubItem);
      } else if (meta.launchUrl) {
        activate({ id: storefrontTab + "-hub", title: meta.label, type: "app", source: meta.source, launch: meta.launchUrl });
      }
    });
    $("#sf-generic-sync")?.addEventListener("click", () => storefrontSync(storefrontTab));
    $("#sf-generic-unlink")?.addEventListener("click", () => storefrontLinkAction({ store: storefrontTab, action: "unlink" }));

    body.querySelectorAll(".sf-game-cover img").forEach((imgEl) => {
      imgEl.addEventListener("error", () => {
        const fb = imgEl.dataset.fallback || "";
        if (fb && imgEl.dataset.triedFallback !== "1") {
          imgEl.dataset.triedFallback = "1";
          imgEl.src = fb;
          return;
        }
        const coverBox = imgEl.parentElement;
        if (coverBox) {
          const fbDiv = document.createElement("div");
          fbDiv.className = "sf-game-fallback";
          fbDiv.textContent = imgEl.dataset.title || "";
          imgEl.replaceWith(fbDiv);
        }
      });
    });

    body.querySelectorAll("[data-sf-open-idx]").forEach((openBtn) => {
      openBtn.addEventListener("click", () => {
        const g = filteredList[Number(openBtn.dataset.sfOpenIdx)];
        if (!g) return;
        const isCloudCard = g.runner === "webapp" || Boolean(g.launchUrl);
        const rect = openBtn.getBoundingClientRect();
        const targetItem = g._itemRef
          ? Object.assign({}, g._itemRef, {
              sizeBytes: g.sizeBytes || g._itemRef.sizeBytes || 0,
              friendsPlaying: g.friendsPlaying || g._itemRef.friendsPlaying || 0,
              achievementsTotal: g.achievementsTotal || g._itemRef.achievementsTotal || 0,
              achievementsUnlocked: g.achievementsUnlocked || g._itemRef.achievementsUnlocked || 0,
              description: g.description || g._itemRef.description || "",
              installed: isCloudCard ? true : g._itemRef.installed,
            })
          : Object.assign({}, g, {
              id: g._catalogId || g.id,
              _catalogId: g._catalogId || g.id,
              installed: isCloudCard ? true : Boolean(g.installed),
              type: g.type || "game",
              source: g.source || targetSource,
              launch: g.launch || g.launchUrl || g.launchUri || (g.appid ? ("steam://rungameid/" + g.appid) : ""),
              hltb: g.hltb || null,
            });
        gdOpenedFromStorefront = true;
        window.GameDetails.open(targetItem, "overview", rect);
      });
    });
    body.querySelectorAll("[data-sf-highlight-idx]").forEach((hlBtn) => {
      hlBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const g = filteredList[Number(hlBtn.dataset.sfHighlightIdx)];
        if (!g) return;
        highlightItemInHome(g._itemRef || g);
      });
    });
    renderStorefrontInstallBar();
    updateStorefrontFocusRing();
  }

  /* ---------- Console Boot Jingles Toggle Drawer Modal ---------- */
  let jinglesFocusIdx = 0;
  let jinglesPrevZone = "settings";

  function openJinglesModal() {
    const modal = $("#jingles-modal");
    if (!modal) return;
    if (zone !== "jingles") jinglesPrevZone = zone;
    modal.classList.remove("hidden");
    zone = "jingles";
    const allBtn = $("#jingles-all-btn");
    if (allBtn && window.LauncherAudio && Array.isArray(window.LauncherAudio.CONSOLE_JINGLE_IDS)) {
      allBtn.textContent = "Enable All (" + window.LauncherAudio.CONSOLE_JINGLE_IDS.length + ")";
    }
    renderJinglesModal();
    const targets = getModalTargets(modal, 'button:not(:disabled), input[type="checkbox"]:not(:disabled)');
    jinglesFocusIdx = getInitialContentFocusIdx(targets);
    updateJinglesFocusRing();
  }

  function closeJinglesModal() {
    const modal = $("#jingles-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    scheduleSave();
    zone = jinglesPrevZone === "settings" ? "settings" : "rows";
    if (zone === "settings") renderActiveSettings();
    else renderAll();
  }

  function updateJinglesFocusRing() {
    const modal = $("#jingles-modal");
    if (!modal || zone !== "jingles") return;
    const targets = getModalTargets(modal, 'button:not(:disabled), input[type="checkbox"]:not(:disabled)');
    if (jinglesFocusIdx >= targets.length) jinglesFocusIdx = Math.max(0, targets.length - 1);
    targets.forEach((el, idx) => {
      const on = idx === jinglesFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function renderJinglesModal() {
    const listEl = $("#jingles-list");
    if (!listEl) return;
    const allPresets = (window.LauncherAudio && Array.isArray(window.LauncherAudio.SPLASH_SOUND_PRESETS))
      ? window.LauncherAudio.SPLASH_SOUND_PRESETS.filter((p) => p.id !== "random" && p.id !== "custom")
      : [];
    const defaultIds = (window.LauncherAudio && Array.isArray(window.LauncherAudio.CONSOLE_JINGLE_IDS))
      ? window.LauncherAudio.CONSOLE_JINGLE_IDS
      : allPresets.map((p) => p.id);
    if (!Array.isArray(ui.splashSoundEnabledJingles)) {
      ui.splashSoundEnabledJingles = defaultIds.slice();
    }
    const enabledSet = new Set(ui.splashSoundEnabledJingles);

    listEl.innerHTML = "";
    allPresets.forEach((p) => {
      const row = document.createElement("div");
      row.className = "jingle-row";

      const label = document.createElement("label");
      label.className = "jingle-toggle-label";

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.jingleId = p.id;
      cb.checked = enabledSet.has(p.id);
      cb.addEventListener("change", () => {
        const set = new Set(Array.isArray(ui.splashSoundEnabledJingles) ? ui.splashSoundEnabledJingles : []);
        if (cb.checked) set.add(p.id);
        else set.delete(p.id);
        ui.splashSoundEnabledJingles = defaultIds.filter((id) => set.has(id));
        scheduleSave();
      });

      const txt = document.createElement("div");
      txt.className = "jingle-toggle-text";
      txt.innerHTML = `<strong>${escapeHtml(p.label)}</strong><small>${escapeHtml(p.desc || "Console boot chord progression")}</small>`;
      label.append(cb, txt);

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "ed-mini";
      prevBtn.textContent = "Preview";
      prevBtn.addEventListener("click", () => {
        window.LauncherAudio.previewSplashSound(p.id, ui);
      });

      row.append(label, prevBtn);
      listEl.appendChild(row);
    });
    updateJinglesFocusRing();
  }

  /* ---------- Live Flathub + Curated Store (Inside Unified Add an App Hub) ---------- */
  const REGISTRY_FILTERS = ["all", "apps", "games", "emulators", "utilities", "browsers"];
  let registryCatalog = [];
  let registryPlatform = "linux";
  let registryFilter = "all";
  let registrySort = "popular";
  let registryRenderLimit = 80;
  let registryQuery = "";
  let registrySearchTimer = null;
  let registryPollTimer = null;
  let registryFullHydrated = false;
  let registryFetchPromise = null;
  let discoverInfoOpen = false;
  let discoverInfoEntry = null;
  let discoverInfoFocusIdx = 0;

  function openRegistryModal() { openAddAppModal("discover"); }
  function closeRegistryModal() { closeAddAppModal(false); }
  function updateRegistryFocusRing() { updateAddAppFocusRing(false); }

  function resolveRegistryGroup(entry) {
    if (!entry) return "apps";
    if (REGISTRY_FILTERS.includes(entry.discoverGroup)) return entry.discoverGroup;
    if (entry.category === "emulator") return "emulators";
    if (entry.type === "game") return "games";
    return "apps";
  }

  function formatDownloadSize(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
    if (n >= 1024 * 1024) return Math.round(n / (1024 * 1024)) + " MB";
    return Math.round(n / 1024) + " KB";
  }

  function updateDiscoverInfoFocusRing(resetInitial = false) {
    const ov = $("#discover-info-overlay");
    if (!ov || !discoverInfoOpen) return;
    const targets = getModalTargets(ov, "button:not(:disabled)");
    if (!targets.length) return;
    if (resetInitial || discoverInfoFocusIdx < 0 || discoverInfoFocusIdx >= targets.length) {
      const instIdx = targets.findIndex((el) => el.id === "discover-info-install-btn");
      discoverInfoFocusIdx = instIdx >= 0 ? instIdx : 0;
    }
    targets.forEach((el, idx) => {
      const on = idx === discoverInfoFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function renderDiscoverInfoContent(entry, extra) {
    const ov = $("#discover-info-overlay");
    if (!ov || !entry) return;
    const iconEl = $("#discover-info-icon");
    const titleEl = $("#discover-info-title");
    const subEl = $("#discover-info-subtitle");
    const badgesEl = $("#discover-info-badges");
    const descEl = $("#discover-info-desc");
    const shotsEl = $("#discover-info-shots");
    const instBtn = $("#discover-info-install-btn");

    const info = Object.assign({}, entry, extra || {});
    const grp = resolveRegistryGroup(entry);
    const groupLabels = { apps: "App", games: "Game", emulators: "Emulator", utilities: "Utility", browsers: "Browser" };
    const pkgRef = info.packageRef || info.flatpakId || entry.packageRef || "";
    const isFlatpak = info.method === "flatpak" || Boolean(entry.flatpakId || (entry.linux && entry.linux.flatpakId));

    if (iconEl) {
      if (info.icon) {
        iconEl.src = safeMediaUrl(info.icon);
        iconEl.classList.remove("hidden");
      } else {
        iconEl.classList.add("hidden");
        iconEl.removeAttribute("src");
      }
    }
    if (titleEl) titleEl.textContent = info.title || entry.title;
    if (subEl) {
      const parts = [groupLabels[grp] || "App", isFlatpak ? "Flatpak (Flathub)" : "Web / Native Launcher"];
      if (pkgRef) parts.push(pkgRef);
      subEl.textContent = parts.join(" · ");
    }
    if (badgesEl) {
      const badges = [];
      badges.push(isFlatpak ? "Package: Flatpak" : `Package: ${info.method || "Web App"}`);
      const instSize = formatDownloadSize(info.installedSize);
      const dlSize = formatDownloadSize(info.downloadSize);
      if (instSize) badges.push("Size: " + instSize);
      else if (dlSize) badges.push("Download: " + dlSize);
      else badges.push(isFlatpak ? "Size: Streaming Metadata" : "Size: Cloud / Lightweight");
      if (info.version) badges.push("Version: " + info.version);
      if (info.developer) badges.push("Developer: " + info.developer);
      if (info.license) badges.push("License: " + info.license);
      badgesEl.innerHTML = badges.map((b) => `<span class="discover-info-badge">${escapeHtml(b)}</span>`).join("");
    }
    if (descEl) {
      descEl.textContent = String(info.longDescription || info.description || "No detailed package description available.");
    }
    if (shotsEl) {
      const shots = Array.isArray(info.screenshots) ? info.screenshots.filter(Boolean).slice(0, 4) : [];
      shotsEl.innerHTML = shots.map((s) => `<img src="${safeMediaUrl(s)}" alt="" loading="lazy" referrerpolicy="no-referrer">`).join("");
    }
    if (instBtn) {
      if (entry.installing) {
        instBtn.textContent = `Installing (${Math.round(entry.progress || 0)}%)`;
        instBtn.disabled = true;
      } else if (entry.installed) {
        instBtn.textContent = "Installed ✓";
        instBtn.disabled = true;
      } else if (entry.supported === false) {
        instBtn.textContent = "Linux Only";
        instBtn.disabled = true;
      } else {
        instBtn.textContent = "Install";
        instBtn.disabled = false;
      }
    }
  }

  async function openDiscoverInfo(entry) {
    const ov = $("#discover-info-overlay");
    if (!ov || !entry) return;
    discoverInfoOpen = true;
    discoverInfoEntry = entry;
    renderDiscoverInfoContent(entry, null);
    ov.classList.remove("hidden");
    updateDiscoverInfoFocusRing(true);

    const flatpakId = entry.flatpakId || (entry.linux && entry.linux.flatpakId) || entry.packageRef || "";
    try {
      const r = await fetch(`/api/registry/info?id=${encodeURIComponent(entry.id)}&flatpakId=${encodeURIComponent(flatpakId)}`);
      if (!r.ok || !discoverInfoOpen || discoverInfoEntry !== entry) return;
      const j = await r.json().catch(() => null);
      if (j && j.ok && j.info && discoverInfoOpen && discoverInfoEntry === entry) {
        renderDiscoverInfoContent(entry, j.info);
        updateDiscoverInfoFocusRing(false);
      }
    } catch (e) {}
  }

  function closeDiscoverInfo(silent = false) {
    const ov = $("#discover-info-overlay");
    if (ov) ov.classList.add("hidden");
    discoverInfoOpen = false;
    discoverInfoEntry = null;
    if (!silent && zone === "add-app") updateAddAppFocusRing(false);
  }

  function startRegistryPolling() {
    clearInterval(registryPollTimer);
    registryPollTimer = setInterval(async () => {
      try {
        const r = await fetch("/api/registry/status");
        if (!r.ok) return;
        const j = await r.json().catch(() => null);
        const statuses = (j && (j.jobs || j.statuses)) || null;
        if (!statuses || typeof statuses !== "object") return;

        let anyInstalling = false;
        let finishedEntry = null;
        registryCatalog.forEach((entry) => {
          const st = statuses[entry.id];
          if (!st) return;
          const prevStatus = entry.installStatus;
          const isDone = st.status === "installed" || st.status === "done";
          entry.installStatus = st.status;
          entry.progress = Number(st.progress || 0);
          entry.statusText = st.message || "";
          entry.installing = st.status === "installing";
          if (entry.installing) anyInstalling = true;
          if (isDone && prevStatus !== "installed" && prevStatus !== "done") {
            entry.installed = true;
            finishedEntry = { entry, addedId: st.libraryId || entry.libraryId || ("registry-" + entry.id.replace(/[^A-Za-z0-9_-]+/g, "-")) };
          }
          if (st.status === "error" && prevStatus !== "error") {
            toast(st.message || ("Install failed for " + entry.title));
          }
        });

        if (zone === "add-app" && addAppTab === "discover") {
          renderRegistryResults();
          if (discoverInfoOpen && discoverInfoEntry) {
            renderDiscoverInfoContent(discoverInfoEntry, null);
          }
        }
        if (finishedEntry) {
          closeDiscoverInfo(true);
          toast(finishedEntry.entry.title + " installed & added to library!");
          clearInterval(registryPollTimer);
          registryPollTimer = null;
          if (zone === "add-app") {
            const grp = resolveRegistryGroup(finishedEntry.entry);
            await focusNewlyInstalledItem(
              finishedEntry.addedId,
              grp === "emulators" ? "emulator" : (finishedEntry.entry.type || "app"),
              grp === "emulators" ? "Emulator" : ""
            );
          } else {
            await reloadLibrary(null);
            renderAll();
          }
          return;
        }
        if (!anyInstalling) {
          clearInterval(registryPollTimer);
          registryPollTimer = null;
        }
      } catch (e) {}
    }, 550);
  }

  function fetchRegistryCatalog(queryStr, opts = {}) {
    const resContainer = $("#registry-results");
    const q = queryStr !== undefined ? String(queryStr).trim() : String($("#registry-search")?.value || registryQuery || "").trim();
    const quiet = Boolean(opts && opts.quiet);
    const force = Boolean(opts && opts.force);
    if (!q && !force && registryFetchPromise) {
      return registryFetchPromise;
    }
    registryQuery = q;
    registryRenderLimit = 80;
    if (!quiet && resContainer && !registryCatalog.length) {
      resContainer.innerHTML = '<div class="scanner-empty">Loading Flathub catalog &amp; emulators…</div>';
    }
    const req = (async () => {
      try {
        const qs = new URLSearchParams();
        if (q) qs.set("q", q);
        if (registrySort) qs.set("sort", registrySort);
        const url = "/api/registry/catalog" + (qs.toString() ? "?" + qs.toString() : "");
        const r = await fetch(url);
        const j = await r.json().catch(() => ({}));
        const list = Array.isArray(j.items) ? j.items : (Array.isArray(j.catalog) ? j.catalog : null);
        if (r.ok && j.ok && list) {
          registryCatalog = list.map((entry) => {
            const job = entry.job || null;
            return Object.assign({}, entry, {
              installStatus: job ? job.status : (entry.installed ? "installed" : "idle"),
              progress: job ? Number(job.progress || 0) : 0,
              statusText: job ? (job.message || "") : "",
              installing: Boolean(job && job.status === "installing"),
            });
          });
          if (!q && registryCatalog.length > 0) registryFullHydrated = true;
          registryPlatform = j.platform || "linux";
          const sub = $("#registry-platform-sub");
          if (sub) {
            const platName = registryPlatform === "win32" ? "Windows (Winget)" : "Linux (Flathub / Package)";
            sub.textContent = `Platform detected: ${platName} · Installable store catalog (${registryCatalog.length})`;
          }
          if (zone === "add-app" && addAppTab === "discover") {
            renderRegistryResults();
            if (registryCatalog.some((e) => e.installing)) startRegistryPolling();
          }
        } else if (!quiet && resContainer && zone === "add-app" && addAppTab === "discover") {
          resContainer.innerHTML = '<div class="scanner-empty">Could not load Flathub &amp; store catalog.</div>';
        }
      } catch (e) {
        if (!quiet && resContainer && zone === "add-app" && addAppTab === "discover") {
          resContainer.innerHTML = '<div class="scanner-empty">Registry unavailable offline.</div>';
        }
      } finally {
        if (!q && registryFetchPromise === req) registryFetchPromise = null;
      }
    })();
    if (!q) registryFetchPromise = req;
    return req;
  }

  async function triggerRegistryInstall(entry, opts = {}) {
    if (!entry || entry.installing || entry.supported === false) return;
    if (!opts.forceInstall) {
      try {
        const cr = await fetch("/api/registry/check-installed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: entry.id }),
        });
        const cj = cr.ok ? await cr.json().catch(() => ({})) : {};
        if (cj && cj.installed) {
          const foundDesc = cj.label || cj.path || entry.title;
          confirmAction({
            title: `${entry.title} Is Already Installed`,
            body: `Detected an existing installation (${foundDesc}). Do you want to use your existing installation and move it to Installed, continue installing via Flathub anyway, or cancel?`,
            cancelLabel: "Cancel (B)",
            altLabel: "Move to Installed",
            confirmLabel: "Continue Installing",
            tone: "secondary",
            onAlt: async () => {
              try {
                const mr = await fetch("/api/registry/mark-installed", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ id: entry.id }),
                });
                const mj = await mr.json().catch(() => ({}));
                if (mr.ok && mj.ok) {
                  entry.installed = true;
                  entry.installing = false;
                  closeDiscoverInfo(true);
                  renderRegistryResults();
                  toast(mj.message || `Moved ${entry.title} to Installed`);
                  await reloadLibrary(mj.id || null);
                } else {
                  toast((mj && mj.error) || "Could not link existing installation");
                }
              } catch (e) {
                toast("Could not link existing installation");
              }
            },
            onConfirm: () => {
              triggerRegistryInstall(entry, { forceInstall: true });
            },
          });
          return;
        }
      } catch (e) {}
    }

    entry.installing = true;
    entry.installStatus = "installing";
    entry.progress = 12;
    entry.statusText = "Starting installer…";
    renderRegistryResults();
    if (discoverInfoOpen && discoverInfoEntry === entry) {
      renderDiscoverInfoContent(entry, null);
    }
    try {
      const r = await fetch("/api/registry/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        entry.installing = false;
        entry.installStatus = "error";
        entry.statusText = (j && j.error) || "Install failed";
        renderRegistryResults();
        toast(entry.statusText);
        return;
      }
      const job = j.job || j.status || null;
      if (job) {
        entry.installStatus = job.status;
        entry.progress = Number(job.progress || 18);
        entry.statusText = job.message || "Installing…";
        if (job.status === "installed" || job.status === "done") {
          entry.installing = false;
          entry.installed = true;
          closeDiscoverInfo(true);
          renderRegistryResults();
          toast(entry.title + " installed & added to library!");
          const grp = resolveRegistryGroup(entry);
          await focusNewlyInstalledItem(
            j.libraryId || entry.libraryId || ("registry-" + entry.id),
            grp === "emulators" ? "emulator" : (entry.type || "app"),
            grp === "emulators" ? "Emulator" : ""
          );
          return;
        }
      }
      startRegistryPolling();
    } catch (e) {
      entry.installing = false;
      entry.installStatus = "error";
      entry.statusText = "Install request error";
      renderRegistryResults();
      toast("Install request error");
    }
  }

  function renderRegistryResults() {
    const resContainer = $("#registry-results");
    if (!resContainer) return;
    document.querySelectorAll("[data-reg-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.regFilter === registryFilter);
    });
    const q = String($("#registry-search")?.value || registryQuery || "").trim().toLowerCase();
    const list = registryCatalog.filter((entry) => {
      if (entry.installed && !entry.installing) return false;
      const grp = resolveRegistryGroup(entry);
      if (registryFilter !== "all" && grp !== registryFilter) return false;
      if (q) {
        const hay = `${entry.title || ""} ${entry.description || ""} ${entry.packageRef || ""} ${grp}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (registrySort === "az") {
      list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
    } else if (registrySort === "updated") {
      list.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    } else if (registrySort === "category") {
      list.sort((a, b) => resolveRegistryGroup(a).localeCompare(resolveRegistryGroup(b)) || String(a.title || "").localeCompare(String(b.title || "")));
    }
    if (!list.length) {
      resContainer.innerHTML = `<div class="scanner-empty">${q ? "No matching installable packages on Flathub / store." : "All curated packages in this category are already installed."}</div>`;
      updateRegistryFocusRing();
      return;
    }

    resContainer.innerHTML = "";
    const groupLabels = { apps: "App", games: "Game", emulators: "Emulator", utilities: "Utility", browsers: "Browser" };
    const visibleList = list.slice(0, registryRenderLimit);
    visibleList.forEach((entry) => {
      const rowEl = document.createElement("div");
      rowEl.className = "scanner-row";

      const mainBtn = document.createElement("button");
      mainBtn.type = "button";
      mainBtn.className = "scanner-row-main";
      mainBtn.setAttribute("aria-label", `Inspect ${entry.title}`);
      mainBtn.addEventListener("click", () => openDiscoverInfo(entry));

      const grp = resolveRegistryGroup(entry);
      const catTag = groupLabels[grp] || "App";
      const makeFallbackIcon = () => {
        const fb = document.createElement("span");
        fb.className = "reg-icon-fallback cat-" + grp;
        const catSvgs = {
          games: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="6"/><path d="M7 12h4M9 10v4"/><circle cx="15.5" cy="11" r="1"/><circle cx="17.5" cy="13" r="1"/></svg>',
          emulators: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8v5H8zM9 17h2M14 17h1"/></svg>',
          browsers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13 13 0 000 18M12 3a13 13 0 010 18"/></svg>',
          utilities: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/></svg>',
          apps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/></svg>',
        };
        fb.innerHTML = catSvgs[grp] || catSvgs.apps;
        return fb;
      };
      const rawFid = String(entry.flatpakId || (entry.packageRef && /^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(entry.packageRef) ? entry.packageRef : "") || "").trim();
      const iconUrl = entry.icon || (rawFid ? `https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/${rawFid}.png` : "");

      if (iconUrl) {
        const ic = document.createElement("img");
        ic.className = "reg-icon";
        ic.src = safeMediaUrl(iconUrl);
        ic.alt = "";
        ic.loading = "lazy";
        ic.referrerPolicy = "no-referrer";
        ic.onerror = () => {
          if (!ic.dataset.fbTried64 && ic.src.includes("/128x128/")) {
            ic.dataset.fbTried64 = "1";
            ic.src = ic.src.replace("/128x128/", "/64x64/");
            return;
          }
          ic.replaceWith(makeFallbackIcon());
        };
        mainBtn.appendChild(ic);
      } else {
        mainBtn.appendChild(makeFallbackIcon());
      }

      const meta = document.createElement("div");
      meta.className = "scanner-row-meta";
      const pkgText = entry.packageRef || entry.packageLabel || entry.method || (entry.supported ? "Flatpak" : "Unavailable on OS");
      const progressHtml = entry.installing
        ? `<div class="reg-progress-wrap"><div class="reg-progress-fill" style="width:${Math.max(8, Math.min(100, entry.progress || 15))}%"></div></div><span style="margin-top:4px;display:block">${escapeHtml(entry.statusText || "Installing…")} (${Math.round(entry.progress || 0)}%)</span>`
        : (entry.installStatus === "error" && entry.statusText ? `<span style="color:#fca5a5">${escapeHtml(entry.statusText)}</span>` : "");

      meta.innerHTML = `
        <strong>${escapeHtml(entry.title)}</strong>
        <span>${escapeHtml(catTag)} · ${escapeHtml(entry.description || "")} · ${escapeHtml(pkgText)}</span>
        ${progressHtml}
      `;
      mainBtn.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "scanner-row-acts";

      const btn = document.createElement("button");
      btn.type = "button";
      if (entry.installing) {
        btn.className = "ed-mini";
        btn.textContent = `${Math.round(entry.progress || 0)}%`;
        btn.disabled = true;
      } else if (entry.supported === false) {
        btn.className = "ed-mini";
        btn.textContent = "Linux Only";
        btn.disabled = true;
      } else {
        btn.className = "ed-btn primary";
        btn.textContent = "Install";
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          triggerRegistryInstall(entry);
        });
      }

      acts.appendChild(btn);
      rowEl.append(mainBtn, acts);
      resContainer.appendChild(rowEl);
    });

    const remaining = list.length - visibleList.length;
    if (remaining > 0) {
      const moreWrap = document.createElement("div");
      moreWrap.className = "scanner-row-acts";
      moreWrap.style.justifyContent = "center";
      moreWrap.style.padding = "8px 0 4px";
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.id = "reg-load-more-btn";
      moreBtn.className = "ed-btn";
      moreBtn.textContent = `Load More (${remaining} remaining)`;
      moreBtn.addEventListener("click", () => {
        registryRenderLimit += 80;
        renderRegistryResults();
      });
      moreWrap.appendChild(moreBtn);
      resContainer.appendChild(moreWrap);
    }

    updateRegistryFocusRing();
  }

  /* ---------- Rendering Top Bar, Shelves, Cards & Dock ---------- */
  function switchTopTab(nextIdx, explicitDir) {
    const visibleTabs = getVisibleTopTabs();
    const clamped = Math.max(0, Math.min(visibleTabs.length - 1, nextIdx));
    if (clamped === topTabIdx) return;
    const dir = explicitDir || (clamped > topTabIdx ? 1 : -1);
    pendingFilterSlideDir = dir;
    topTabIdx = clamped;
    rowIdx = 0;
    colIdx = 0;
  }

  let lastRenderedTopBarKey = "";
  function renderTopBar(force = false) {
    const nav = $("#filters");
    const visibleTabs = getVisibleTopTabs();
    if (topTabIdx >= visibleTabs.length) topTabIdx = Math.max(0, visibleTabs.length - 1);
    const key = `${topTabIdx}|${zone}|${topBtnIdx}|${visibleTabs.map((t) => t.id).join(",")}`;
    if (!force && key === lastRenderedTopBarKey && nav && nav.children.length === visibleTabs.length) return;
    lastRenderedTopBarKey = key;
    nav.innerHTML = "";
    visibleTabs.forEach((tab, k) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (k === topTabIdx ? " active" : "") + (zone === "top" && topBtnIdx === k ? " keyfocus" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        switchTopTab(k, Math.sign(k - topTabIdx));
        topBtnIdx = k;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderAll();
      });
      nav.appendChild(btn);
    });
    const guideBtn = $("#guide-btn");
    if (guideBtn) guideBtn.classList.toggle("keyfocus", zone === "top" && topBtnIdx === visibleTabs.length);
    const gearBtn = $("#settings-btn");
    if (gearBtn) gearBtn.classList.toggle("keyfocus", zone === "top" && topBtnIdx === visibleTabs.length + 1);
    const powerBtn = $("#power-btn");
    if (powerBtn) powerBtn.classList.toggle("keyfocus", zone === "top" && topBtnIdx === visibleTabs.length + 2);
  }

  function computeAspectStyle(rowObj) {
    const ar = rowObj.aspect && rowObj.aspect !== "inherit" ? rowObj.aspect : ui.cards.aspectRatio;
    const baseH = Math.round(ui.layout.cardBaseHeight * (rowObj.cardScale || 1));
    if (ar === "16:9") {
      const w = Math.round((baseH * 0.72) * (16 / 9));
      const h = Math.round(baseH * 0.72);
      return { w, h, ratioClass: "ar-16-9" };
    }
    if (ar === "1:1") {
      const s = Math.round(baseH * 0.82);
      return { w: s, h: s, ratioClass: "ar-1-1" };
    }
    return { w: Math.round(baseH * (2 / 3)), h: baseH, ratioClass: "ar-2-3" };
  }

  function renderShelves() {
    const container = $("#shelves");
    container.innerHTML = "";
    const topTab = getActiveTopTab().id;
    const editOn = window.LiveEditor.isActive();

    renderedRows = [];
    ui.rows.forEach((r) => {
      const items = window.LauncherState.resolveRowItems(r, ITEMS, topTab, ui);
      if (!editOn && ui.autoHideEmptyRows && items.length === 0) return;
      renderedRows.push({ row: r, items });
    });

    if (rowIdx >= renderedRows.length) rowIdx = Math.max(0, renderedRows.length - 1);
    const activeEntry = renderedRows[rowIdx];
    if (activeEntry && colIdx >= activeEntry.items.length) {
      colIdx = Math.max(0, activeEntry.items.length - 1);
    }

    renderedRows.forEach((entry, rIdx) => {
      const { row, items } = entry;
      const shelf = document.createElement("section");
      shelf.className = "shelf" + (row.layout === "grid" ? " is-grid" : " is-carousel") + (rIdx === rowIdx && zone === "rows" ? " active-row" : "");
      shelf.dataset.rowId = row.id;

      // Row Header
      const showHeader = editOn || !row.hideTitle;
      if (showHeader) {
        const head = document.createElement("div");
        head.className = "shelf-head";
        const left = document.createElement("div");
        left.className = "shelf-title-wrap";
        if (editOn) {
          const dragH = document.createElement("span");
          dragH.className = "row-drag-handle";
          dragH.title = "Drag row to reorder";
          dragH.textContent = "⠿";
          left.appendChild(dragH);
        }
        const h2 = document.createElement("h2");
        h2.className = "shelf-title" + (row.hideTitle ? " muted-hidden" : "");
        h2.textContent = row.title + (row.hideTitle && editOn ? " (Hidden)" : "");
        const cnt = document.createElement("span");
        cnt.className = "shelf-count tabular";
        cnt.textContent = items.length ? String(items.length) : "Empty";
        left.append(h2, cnt);
        head.appendChild(left);

        if (editOn) {
          const tools = document.createElement("div");
          tools.className = "shelf-tools";
          tools.innerHTML = `
            <button type="button" class="ed-mini" data-act="up" aria-label="Move ${row.title} up">↑</button>
            <button type="button" class="ed-mini" data-act="down" aria-label="Move ${row.title} down">↓</button>
            <button type="button" class="ed-mini" data-act="mode">${row.layout === "grid" ? "Grid" : "Carousel"}</button>
            <button type="button" class="ed-mini" data-act="edit">Row Settings</button>
          `;
          tools.querySelector('[data-act="up"]').onclick = () => window.LiveEditor.shiftRow(row.id, -1);
          tools.querySelector('[data-act="down"]').onclick = () => window.LiveEditor.shiftRow(row.id, 1);
          tools.querySelector('[data-act="mode"]').onclick = () => {
            history.push(ui);
            row.layout = row.layout === "grid" ? "carousel" : "grid";
            renderAll();
            scheduleSave();
          };
          tools.querySelector('[data-act="edit"]').onclick = () => window.LiveEditor.openRowModal(row);
          head.appendChild(tools);
        }
        shelf.appendChild(head);
      }

      const { ratioClass } = computeAspectStyle(row);
      const track = document.createElement("div");
      track.className = (row.layout === "grid" ? "row-grid" : "row-track") + " " + ratioClass;
      track.style.setProperty("--row-scale", String(row.cardScale || 1));
      track.style.setProperty("--visible-cards", String(row.visibleCards || 6));

      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "row-empty";
        empty.textContent = editOn ? "Empty row — drag cards here or edit Row Settings" : "No items";
        track.appendChild(empty);
      } else {
        items.forEach((it, cIdx) => {
          const isFocused = zone === "rows" && rIdx === rowIdx && cIdx === colIdx;
          const grabbed = window.LiveEditor.getGrabbedCard();
          const isGrabbed = grabbed && grabbed.rowId === row.id && grabbed.itemId === it.id;

          const tile = document.createElement("button");
          tile.type = "button";
          tile.dataset.itemId = it.id;
          tile.className = `tile ${it.type} ${ratioClass} title-${ui.cards.titlePlacement}`
            + (it.id === "__add" ? " is-add-tile" : "")
            + (isFocused ? " focus" : "")
            + (it.installed === false ? " uninstalled" : "")
            + (isGrabbed ? " grabbed" : "");
          if (it.id !== "__add") {
            tile.style.setProperty("--c", it.color || "#475569");
          }
          tile.setAttribute("aria-label", it.title + " (" + it.source + (it.installed === false ? ", Not Installed" : "") + ")");

          if (isGrabbed) {
            const grabBadge = document.createElement("div");
            grabBadge.className = "tile-grab-badge";
            grabBadge.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M5 12l4-4M5 12l4 4M19 12l-4-4M19 12l-4 4"/></svg>`;
            tile.appendChild(grabBadge);
          }

          const frameWrap = document.createElement("div");
          frameWrap.className = "tile-frame-wrap";

          const ripples = document.createElement("div");
          ripples.className = "card-inward-ripples";
          ripples.setAttribute("aria-hidden", "true");
          ripples.innerHTML =
            '<span class="card-inward-ring"></span>' +
            '<span class="card-inward-ring"></span>' +
            '<span class="card-inward-ring"></span>' +
            '<span class="card-inward-ring"></span>';

          const frame = document.createElement("div");
          frame.className = "tile-frame";
          frameWrap.append(ripples, frame);

          const ini = document.createElement("div");
          if (it.id === "__add") {
            ini.className = "ini add-dock-ico";
            ini.innerHTML = DOCK_TOOL_ICONS.addApp;
          } else {
            ini.className = "ini";
            ini.textContent = it.title[0] || "?";
          }

          const badge = document.createElement("div");
          badge.className = "badge";
          badge.textContent = it.id === "__add" ? "Store" : (it.type === "app" ? "App" : it.source);

          frame.append(ini, badge);
          if (it.installed === false) {
            const uninstTag = document.createElement("span");
            uninstTag.className = "tile-uninstalled-tag";
            uninstTag.textContent = "Install";
            frame.appendChild(uninstTag);
          }

          if (it.grid) {
            if (isVideoMedia(it.grid, it.gridIsVideo)) {
              const vid = document.createElement("video");
              vid.className = "art art-vid";
              vid.src = safeMediaUrl(it.grid);
              const suspendVid = isMenuVideoSuspended() || (ui.homeShelfAnim === "focused" && !isFocused);
              vid.autoplay = !suspendVid;
              vid.loop = true;
              vid.muted = true;
              vid.playsInline = true;
              vid.preload = "metadata";
              if (suspendVid) {
                vid.pause();
              }
              frame.prepend(vid);
              tile.classList.add("has-art");
              ini.remove();
            } else {
              loadImg(it.grid, (ok) => {
                if (!ok) return;
                const art = document.createElement("div");
                art.className = "art";
                art.style.backgroundImage = cssUrl(it.grid);
                frame.prepend(art);
                tile.classList.add("has-art");
                ini.remove();
              });
            }
          }

          if (it.playtimeMinutes > 0 && ui.playtimeOnCards !== "hidden") {
            if (ui.playtimeOnCards === "all" || (ui.playtimeOnCards === "focused" && isFocused)) {
              const pt = document.createElement("div");
              pt.className = "tile-playtime tabular";
              pt.textContent = formatPlaytimeHours(it.playtimeMinutes);
              tile.appendChild(pt);
            }
          }

          if (ui.favs.includes(it.id)) {
            const star = document.createElement("div");
            star.className = "star";
            star.textContent = "★";
            frame.appendChild(star);
          }

          if (editOn) {
            const editChip = document.createElement("span");
            editChip.className = "tile-edit-tag";
            editChip.textContent = "Edit Art";
            frame.appendChild(editChip);
          }

          const name = document.createElement("div");
          name.className = "name";
          name.textContent = it.title;

          if (ui.cards.titlePlacement === "below") {
            tile.append(frameWrap, name);
          } else {
            frame.appendChild(name);
            tile.append(frameWrap);
          }

          tile.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            if (ui.holdAppToOpenCard && it.type === "app" && it.id !== "__add" && it.id !== "empty" && !editOn) {
              rowIdx = rIdx;
              colIdx = cIdx;
              zone = "rows";
              updateFocusVisuals();
              startHold("edit", it, tile, tile.getBoundingClientRect());
            }
          });
          tile.addEventListener("pointerup", (e) => {
            if (e.button !== 0) return;
            if (ui.holdAppToOpenCard && it.type === "app" && isHolding("edit")) {
              endHold("edit");
            }
          });
          tile.addEventListener("pointerleave", () => {
            if (it.type === "app" && isHolding("edit")) {
              cancelHold();
            }
          });
          tile.addEventListener("pointercancel", () => {
            if (it.type === "app" && isHolding("edit")) {
              cancelHold();
            }
          });
          tile.addEventListener("click", (e) => {
            if (Date.now() < suppressClickUntil) {
              e.preventDefault();
              return;
            }
            if (window.LiveEditor.getGrabbedCard()) {
              dispatch("confirm", false);
              return;
            }
            rowIdx = rIdx;
            colIdx = cIdx;
            zone = "rows";
            if (editOn) {
              window.LiveEditor.openCardModal(it, row);
            } else {
              updateFocusVisuals();
              if (ui.holdAppToOpenCard && it.type === "app") {
                if (!isHolding("edit")) activate(it);
              } else {
                selectTileItem(it, tile.getBoundingClientRect());
              }
            }
          });
          tile.addEventListener("contextmenu", (e) => {
            if (it.id === "__add" || it.id === "empty") return;
            e.preventDefault();
            rowIdx = rIdx;
            colIdx = cIdx;
            zone = "rows";
            updateFocusVisuals();
            window.GameDetails.open(it, "options", tile.getBoundingClientRect());
          });

          window.LiveEditor.attachCardDnD(tile, row, it);
          track.appendChild(tile);

          const isFav = topTab !== "favorites" && (ui.favs || []).includes(it.id);
          const nextIt = items[cIdx + 1];
          const nextIsFav = nextIt && (ui.favs || []).includes(nextIt.id);
          if (isFav && !nextIsFav && it.id !== "__add" && nextIt && nextIt.id !== "__add") {
            const div = document.createElement("div");
            div.className = "shelf-divider";
            track.appendChild(div);
          }
        });
      }

      shelf.appendChild(track);
      window.LiveEditor.attachRowDnD(shelf, row);
      container.appendChild(shelf);
    });

    trackNeedsSnap = true;
  }

  let lastScrollRowKey = "";
  function positionTracks() {
    const singleMode = document.body.classList.contains("single-row-mode");
    const shelves = document.querySelectorAll("#shelves .shelf");
    const slideDir = pendingFilterSlideDir;
    const snapNow = trackNeedsSnap;
    pendingFilterSlideDir = 0;
    trackNeedsSnap = false;

    shelves.forEach((shelf, rIdx) => {
      const track = shelf.querySelector(".row-track");
      if (!track) return;
      const tiles = [...track.children].filter((el) => el.classList.contains("tile"));
      if (!tiles.length) return;
      const targetIdx = ((zone === "rows" || zone === "top" || zone === "dock") && rIdx === rowIdx)
        ? Math.min(colIdx, tiles.length - 1)
        : 0;
      const t = tiles[targetIdx];
      let offset = 0;
      if (singleMode) {
        const vw = shelf.clientWidth || document.documentElement.clientWidth || window.innerWidth;
        offset = vw / 2 - t.offsetWidth / 2 - t.offsetLeft;
      } else if (ui.layout.scrollAlign === "left") {
        offset = -t.offsetLeft;
      } else {
        const vw = shelf.clientWidth || document.documentElement.clientWidth || window.innerWidth;
        const desired = vw * 0.32 - t.offsetWidth / 2;
        offset = Math.min(0, desired - t.offsetLeft);
      }

      if (slideDir !== 0) {
        const viewW = shelf.clientWidth || document.documentElement.clientWidth || window.innerWidth;
        const shift = slideDir * Math.round(Math.max(360, viewW * 0.42));
        track.style.transition = "none";
        track.style.opacity = "0";
        track.style.transform = `translateX(${Math.round(offset + shift)}px)`;
        void track.offsetWidth;
        track.style.transition = "";
        track.style.opacity = "1";
        track.style.transform = `translateX(${Math.round(offset)}px)`;
      } else if (snapNow) {
        track.style.transition = "none";
        track.style.transform = `translateX(${Math.round(offset)}px)`;
        void track.offsetWidth;
        track.style.transition = "";
      } else {
        track.style.transform = `translateX(${Math.round(offset)}px)`;
      }
    });

    if (!singleMode) {
      const scrollKey = `${zone}:${rowIdx}:${topTabIdx}`;
      if (scrollKey !== lastScrollRowKey) {
        lastScrollRowKey = scrollKey;
        const activeShelf = shelves[rowIdx];
        if (activeShelf && zone === "rows") {
          activeShelf.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }
    }
  }

  const DOCK_TOOL_ICONS = {
    steam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--accent)" d="M11.98 2a10 10 0 00-9.95 9.06l5.33 2.2a2.95 2.95 0 011.67-.52l2.38-3.45v-.05a3.9 3.9 0 113.9 3.9h-.09l-3.4 2.43a2.96 2.96 0 01-5.86.44l-3.83-1.58A10 10 0 1011.98 2z"/><circle cx="15.31" cy="9.2" r="2.1" fill="var(--accent2)"/><circle cx="9.95" cy="14.93" r="1.75" fill="var(--accent2)"/></svg>',
    gog: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--accent)" fill-rule="evenodd" d="M8.75 5.5c0 -0.966 0.784 -1.75 1.75 -1.75h3c0.966 0 1.75 0.784 1.75 1.75v3a1.75 1.75 0 0 1 -1.75 1.75h-3A1.75 1.75 0 0 1 8.75 8.5v-3Zm1.75 -0.25a0.25 0.25 0 0 0 -0.25 0.25v3c0 0.138 0.112 0.25 0.25 0.25h3a0.25 0.25 0 0 0 0.25 -0.25v-3a0.25 0.25 0 0 0 -0.25 -0.25h-3ZM0.75 5.5c0 -0.966 0.784 -1.75 1.75 -1.75h3c0.966 0 1.75 0.784 1.75 1.75V11a1.75 1.75 0 0 1 -1.75 1.75H1v-1.5h4.5a0.25 0.25 0 0 0 0.25 -0.25V5.5a0.25 0.25 0 0 0 -0.25 -0.25h-3a0.25 0.25 0 0 0 -0.25 0.25v3c0 0.138 0.112 0.25 0.25 0.25H5v1.5H2.5A1.75 1.75 0 0 1 0.75 8.5v-3ZM18.5 3.75a1.75 1.75 0 0 0 -1.75 1.75v3c0 0.966 0.784 1.75 1.75 1.75H21v-1.5h-2.5a0.25 0.25 0 0 1 -0.25 -0.25v-3a0.25 0.25 0 0 1 0.25 -0.25h3a0.25 0.25 0 0 1 0.25 0.25V11a0.25 0.25 0 0 1 -0.25 0.25H17v1.5h4.5A1.75 1.75 0 0 0 23.25 11V5.5a1.75 1.75 0 0 0 -1.75 -1.75h-3Z"/><path fill="var(--accent2)" fill-rule="evenodd" d="M7.75 16c0 -0.966 0.784 -1.75 1.75 -1.75h3c0.966 0 1.75 0.784 1.75 1.75v3a1.75 1.75 0 0 1 -1.75 1.75h-3A1.75 1.75 0 0 1 7.75 19v-3Zm1.75 -0.25a0.25 0.25 0 0 0 -0.25 0.25v3c0 0.138 0.112 0.25 0.25 0.25h3a0.25 0.25 0 0 0 0.25 -0.25v-3a0.25 0.25 0 0 0 -0.25 -0.25h-3Zm-7 -1.5A1.75 1.75 0 0 0 0.75 16v3c0 0.966 0.784 1.75 1.75 1.75h4v-1.5h-4a0.25 0.25 0 0 1 -0.25 -0.25v-3a0.25 0.25 0 0 1 0.25 -0.25h4v-1.5h-4Zm14.5 1.5a0.25 0.25 0 0 0 -0.25 0.25v4.5h-1.5V16c0 -0.966 0.784 -1.75 1.75 -1.75h6.25v6.25h-1.5v-4.75H20v4.75h-1.5v-4.75H17Z"/></svg>',
    epic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--accent)" d="M3.4 2h17.2v15.8L12 21.8l-8.6-4V2Z"/><path fill="#0b0e15" fill-rule="evenodd" clip-rule="evenodd" d="M4 1a1.5 1.5 0 0 0 -1.5 1.5v16a0.5 0.5 0 0 0 0.297 0.457l9 4a0.5 0.5 0 0 0 0.406 0l9 -4a0.5 0.5 0 0 0 0.297 -0.457v-16A1.5 1.5 0 0 0 20 1H4Zm10.25 11.75h-1.5v-8.5h1.5v8.5ZM8 18.5l4 2 4 -2H8ZM8 4.25H5.25v8.5H8v-1.5H6.75v-2H8v-1.5H6.75v-2H8v-1.5Zm2.5 0H8.75v8.5h1.5v-2.5h0.25a1.75 1.75 0 0 0 1.75 -1.75V6a1.75 1.75 0 0 0 -1.75 -1.75Zm0 4.5h-0.25v-3h0.25a0.25 0.25 0 0 1 0.25 0.25v2.5a0.25 0.25 0 0 1 -0.25 0.25Zm4.25 -3.25c0 -0.69 0.56 -1.25 1.25 -1.25h1.5c0.69 0 1.25 0.56 1.25 1.25v2h-1.5V5.75h-1v5.5h1V9.5h1.5v2c0 0.69 -0.56 1.25 -1.25 1.25H16c-0.69 0 -1.25 -0.56 -1.25 -1.25v-6ZM5.5 16.25h12v-1.5h-12v1.5Z"/><path fill="var(--accent2)" d="M8 18.5l4 2 4-2H8Z"/></svg>',
    amazon: '<svg viewBox="-6 -110 400 400" aria-hidden="true"><path fill="var(--accent)" fill-rule="evenodd" clip-rule="evenodd" d="M62.253 75.706c1.453-4.906 1.333-11.08 1.333-17.44v-45.52c0-2.186.534-8.426-.333-9.72-.867-1.293-4.2-1-6.533-1-6.667 0-9.627-.92-10.227 5.44l-.253.174c-5.227-4-10.2-7.8-19.787-7.627l-3.186.254a30.4 30.4 0 00-5.44 1.333A26.264 26.264 0 003.493 16 48.901 48.901 0 00.72 25.813a31.823 31.823 0 00-.507 10.054c.507 3.146.2 5.893.84 8.64C3.373 54.36 8 62.04 16.48 65.707a26.95 26.95 0 0014.84 1.853A27.975 27.975 0 0040.88 64l3.6-2.667h.08c.403 2.99.353 6.024-.147 9-1.493 8.52-4 11.387-12.493 12.907-2.381.421-4.813.48-7.213.173l-7.04-.92L7.347 80c-.77.15-1.407.692-1.68 1.426A53.593 53.593 0 006 91.826c1.187 1.974 5 2.76 7.387 3.52 8 2.547 20.92 3.774 29.586.76 9.92-3.413 16.2-10.093 19.28-20.4zM44.64 26.493V49.88a20.288 20.288 0 01-5.773 2.853c-14.12 4.427-19.454-5.493-19.454-18.52-.202-4 .307-8.005 1.507-11.826 1.24-3.2 3.16-6 6.293-7.294 1.12-.453 2.467-.346 3.68-.84a28.25 28.25 0 0110.4 1.6l3.12 1.48c.76 1.334.227 7.08.227 9.16zm56.76 44.6a34.218 34.218 0 0011.146-4.28l4.44-3.267c1.147 1.48.694 3.734 2.174 4.867s12.906 1.547 14 0c1.093-1.547.586-4.893.586-7.213V31.28c0-5.827.44-12.347-.92-16.933C129.64 3.56 120.52-.147 106.426 0L98.88.493a82.63 82.63 0 00-12.747 2.774c-1.813.626-4.587 1.093-5.333 2.76-.747 1.666-.6 10.453.413 11.146 1.493 1.027 8.667-1.333 10.667-1.76 5.786-1.253 18.986-2.533 22.213 1.6 2.32 2.987 1.933 8.814 1.88 14.174-1.333.32-3.627-.56-5.027-.84l-6.373-.667a23.973 23.973 0 00-7.04.253c-10.933 1.88-18.667 6.04-21.2 16.174-3.92 15.586 9.587 28.253 25.067 24.986zm-3.187-28.92c1.587-.933 3.56-.68 5.533-1.426 4.467 0 8.24.68 12 .84.68 1.493.187 9.106.16 11.4-3.186 4.226-16 8.44-20.36 2.426-3.133-4.44-1.04-11.066 2.667-13.24zm51.373 21.333c0 2.334-.28 4.64 1.174 5.534.826.493 2.786.253 4 .253 2.786 0 12.373.587 13.413-.76 1.333-1.667.587-10.426.587-13.493V18.453a25.8 25.8 0 018.133-3.026c4.507-1.054 10.48-1.067 12.733 1.933 1.987 2.667 1.68 7.413 1.68 12.067V54.76c0 3.44-.773 13.053 1.174 14.253 1.2.72 6.666.253 8.546.253 1.88 0 7.387.454 8.56-.426 1.573-1.187.92-9.707.92-12.747 0-12.56.027-25.133.08-37.72.64-1.053 3.267-1.48 4.533-1.92 5.52-1.946 14.16-3.226 16.84 2.174 1.334 2.8.92 7.893.92 12v25.12c0 2.986-.666 11.106.587 12.746.733.947 2.44.76 4.107.76 2.506 0 12.44.44 13.586-.427 1.654-1.253 1-6.32 1-9.133V33.627c0-10.987.854-21-4-27.254-8.693-11.333-31.613-5.266-40 1.934h-.333c-3.213-5.4-8.747-8.44-17.493-8.307l-3.52.253a40.28 40.28 0 00-7.04 1.587 54.13 54.13 0 00-8.467 4L167.2 8.36c-1.494-1.8-.587-4.72-2.667-5.947-.813-.493-11.56-.626-13.067-.253a2.67 2.67 0 00-1.426.92c-.88 1.333-.427 10.12-.427 12.653l-.027 47.773zm128.427 2.84c8.226 5.16 23.08 6.28 34.786 3.36 2.947-.733 8.694-1.773 9.72-4.186.316-3.347.37-6.712.16-10.067a2.438 2.438 0 00-1.08-1.253c-1.053-.453-2.666.32-3.693.587l-8.64 1.586c-3.147.6-6.365.716-9.547.347a52.48 52.48 0 01-6.666-.933c-6.56-1.987-10.92-6.88-10.987-15.254 1.56-.706 6.667-.16 8.8-.16h21.333c3.067 0 8 .627 9.88-.76 2.52-1.88 2.334-14.466 1.52-18.52C320.84 7.36 312.56-.24 295.933.053l-2.014.08-6.04.84c-6.48 1.627-12.066 4.614-15.666 9.134a34.25 34.25 0 00-4.947 8c-3.28 7.786-4.187 21.893-1.413 31.226 2.24 7.454 6.173 13.24 12.16 16.973v.04zm4.933-43.413c1.507-4.333 4-7.493 8.387-8.88l3.746-.72c9.947-.093 12.694 5.054 12.574 15.014-1.334.613-5.667.16-7.547.16h-18.08c-.547-1.4.493-4.374.92-5.614v.04zm103.533 17.6c-4-6.933-12.693-9.64-20.453-12.826-3.68-1.507-9.707-2.774-10.574-7.04-1.826-9.12 16.92-6.48 22.467-5.107 1.547.373 5.133 1.773 6.12.493.987-1.28.507-4.386.507-6.36 0-1.64.213-3.733-.427-4.786-.96-1.614-3.48-2.067-5.44-2.667a48.794 48.794 0 00-15.6-2.24l-4.787.333a38.757 38.757 0 00-8.706 2.334 19.793 19.793 0 00-10.667 10.386c-2.973 7.36-.187 17.12 4.28 20.707 5.333 4.307 12.573 6.76 19.44 9.56 3.467 1.413 7.4 2.227 8.133 6.373 1.987 11.267-19.346 7.187-25.733 5.534-1.333-.36-5.547-1.787-6.667-1.174-1.52.867-.92 5.134-.92 7.454 0 1.333-.2 3.226.334 4.106 1.6 2.667 10.44 4.347 14.333 5.12 15.467 3.067 29.227-2.16 34.2-11.906 2.493-4.707 2.947-13.494.16-18.334v.04z"/><path fill="var(--accent2)" d="M332.159 106.666l-2.933.174a50.03 50.03 0 00-8.467.92 58.529 58.529 0 00-18.026 6.293c-1.334.813-6.667 3.44-5.694 5.867.76 1.946 8.48.333 10.974.16 4.933-.334 7.346-.76 12-.747h8.546c2.556-.04 5.11.125 7.64.493a11.35 11.35 0 014.6 2.187c1.947 1.667 1.587 7.32.92 9.973a185.81 185.81 0 01-7.707 25.147c-.546 1.333-4.853 9.733-.08 8.72 2.16-.467 6.534-5.333 7.88-6.96 6.667-8.52 10.867-18.333 14-30.667.72-2.866 2.374-14.133.747-16.76-2.667-4.346-16.787-4.946-24.4-4.8zm-10.413 24l-7.627 3.347-12.653 4.773c-11.253 4.36-23.787 7.214-36.307 10.32l-14.666 2.76-17.267 2.267-5.533.413c-2.214.467-4.814.2-7.294.587-5.477.636-10.994.863-16.506.68l-12.493.08-8.974-.333-5.773-.334c-1.333-.266-2.907-.08-4.36-.346l-17.52-1.92c-5.187-.974-10.76-1.334-15.68-2.667l-4.107-.68-15.24-3.413c-10.88-3.4-21.693-6.054-31.853-9.974-11.28-4.36-23.053-9.12-33.026-15.013l-9.88-5.693c-1.8-1.08-3.254-2.667-6.12-2.667-2.134 1.053-2.787 2.44-1.334 4.947a16.965 16.965 0 003.854 3.773l4.533 4.187c6.533 5.2 13.093 10.546 20.2 15.173 6.133 4 12.666 7.4 19.106 11.147l9.64 4.613c5.507 2.427 11.227 4.933 17.014 7.2l14.84 4.947c8 2.666 16.706 4 25.333 6.12l18.187 2.666 5.866.427 9.894.747h3.6a40.52 40.52 0 0010.56.093l3.773-.093 4.613-.08 15.76-1.254c7.067-1.573 14.507-1.333 21.2-3.36l15.427-3.76a260.59 260.59 0 0027.08-9.48 192.203 192.203 0 0031.506-16.76c3.414-2.293 8.24-4 9.147-8.8.746-4.066-3.413-5.613-6.92-4.64z"/></svg>',
    luna: '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="dk-luna-grad" x1="15%" y1="5%" x2="85%" y2="95%"><stop offset="0%" stop-color="var(--accent)"/><stop offset="100%" stop-color="var(--accent2)"/></linearGradient></defs><path fill="url(#dk-luna-grad)" fill-rule="evenodd" clip-rule="evenodd" d="M8.333 4.143a3.143 3.143 0 0 1 6.286 0c0 0.146 -0.024 0.371 -0.053 0.65 -0.086 0.817 -0.22 2.09 0.053 3.151 0.367 1.425 2.258 4.986 3.904 6.14 0.394 0.277 0.856 0.516 1.33 0.76 1.51 0.779 3.147 1.624 3.147 3.966A4.19 4.19 0 0 1 18.81 23c-1.004 0 -1.8 -0.587 -2.645 -1.21 -0.483 -0.355 -0.982 -0.723 -1.546 -1 -1.549 -0.762 -8.033 -0.688 -9.114 -0.344 -0.47 0.15 -0.84 0.355 -1.173 0.54 -0.432 0.239 -0.799 0.443 -1.237 0.443A2.095 2.095 0 0 1 1 19.333c0 -1.085 1.176 -2.029 1.947 -2.648l0.148 -0.12c0.758 -0.614 3.51 -4.771 4.916 -8.375 0.405 -1.04 0.374 -2.033 0.341 -3.11a28.36 28.36 0 0 1 -0.019 -0.937ZM7.201 16.767c0.782 1.237 7.17 1.44 8.382 0 1.023 -1.215 -1.943 -7.104 -4.038 -7.255C9.449 9.36 6.418 15.53 7.2 16.767Z"/></svg>',
    psremote: '<svg viewBox="126 84 648 686" aria-hidden="true"><path fill="var(--accent2)" d="M440.5 105.2c-14.1 4.9-22.2 13.8-25.5 28.1-1.2 5.1-1.1 6.7.3 12.7 2.8 11.9 8.9 19.7 19.7 25.4 4.9 2.6 6.5 2.9 15 3 8.9 0 9.9-.2 15.5-3.3 7.5-4.1 10.8-7.1 15.4-14.1l3.6-5.5v-12c0-12.3-.1-12.5-5-20-4.4-6.7-11.1-11.9-17.5-13.6-6.1-1.6-17.8-2-21.5-.7zm2 136.7c-14.2 3.8-23.7 13.7-27.2 28.1-1.6 6.5-1.5 7.3.1 14.1 4.1 17.1 17.6 27.9 34.6 27.9 14.6 0 25.9-7.4 33-21.4 1.1-2 1.5-6.2 1.5-14 0-12.6-1.3-16.1-8.7-24.2-7.6-8.3-23.3-13.2-33.3-10.5z"/><path fill="var(--accent)" fill-rule="evenodd" clip-rule="evenodd" d="M299.5 340c-6 .4-13.5 1.4-16.5 2.3s-8.2 2.4-11.5 3.3-6.7 2.1-7.5 2.5c-.8.5-3.7 1.8-6.5 2.9-16.2 6.7-35.1 21.1-49.5 37.5-7.3 8.3-15.5 22.2-23.3 39.5-2.5 5.4-6.2 21.4-7.8 33.5-.6 4.4-1.4 9.6-1.9 11.5-.4 1.9-1.4 6.9-2 11-1.8 11.3-3.8 24.3-5.5 35.5-.9 5.5-2.2 14-3 19-.8 4.9-2 13-2.6 18-.5 4.9-1.4 10.4-2 12.1-.5 1.7-.9 4.5-.9 6.3 0 1.7-.7 6.4-1.5 10.4-1.3 6.7-2.1 12.6-4.5 33.5-.5 4.6-1.2 9.2-1.5 10.1-.9 3-3.7 29.1-4.2 40-.5 10.5 1.8 28.4 3.8 29.7.5.3.9 1.3.9 2.2 0 3.7 7.7 16.7 13.6 23.1 5.3 5.7 17.1 15.1 19.1 15.1.3 0 2.9 1.1 5.7 2.4 2.9 1.4 6.5 2.7 8.1 3.1 1.7.4 3.9 1 5 1.5 5.2 2.1 26.4 4.3 36.1 3.6 11.6-.7 25.9-2.8 27-3.8.4-.5 1.8-.8 3-.8 2.3 0 11.2-3.1 14.6-5 1-.6 2.3-1 3-1 4 0 25.2-13.7 32-20.7 7.4-7.5 25.1-30.3 33.3-42.8 2.2-3.3 4.2-6.2 4.5-6.5s1.2-1.7 2-3.2c1.9-3.4 10.4-17.1 15.5-25.1l4-6.2 70.9-.3c81-.3 72.1-1.4 78.5 10.2 3.9 7 13.6 22.3 16.6 26.1.8 1 1.5 2.3 1.5 2.7 0 .5.5 1.4 1 2.1.6.7 2.7 3.4 4.7 6.2 2 2.7 4.9 6.7 6.5 8.7 1.5 2 2.8 3.9 2.8 4.2s.8 1.4 1.8 2.4c.9 1 2.8 3.3 4.2 5.1 20.6 27.4 43.2 40.5 80.1 46.5 12.4 2.1 22.7 2 37.4-.3 14.4-2.3 18-3.3 26.3-7.2 3.5-1.6 6.5-2.9 6.8-2.9.9 0 8.6-5.9 13.2-10.2 8.9-8.2 12.3-13.5 18.6-29.1 3-7.5 3.9-24.5 2.2-43.7-1.7-18.9-4.1-38.8-5-41.7-.3-1-1-5.6-1.6-10.3-2.1-18.1-5.2-39-7-48-.5-2.5-1.1-7.9-1.5-12-.3-4.1-1-8.9-1.5-10.5-.5-1.7-1.4-6.4-2-10.5s-1.7-11.6-2.4-16.5c-.8-5-2.2-13.7-3-19.5-.9-5.8-1.9-11.4-2.3-12.5-.3-1.1-1-4.7-1.4-8-2.2-15.8-3.1-20.3-6-29.8-1.8-5.6-3.6-10.9-4-11.7s-1.8-3.8-3.1-6.5c-10.6-23.2-30.9-45.3-54.6-59.5-4.6-2.8-8.6-5-8.8-5-.3 0-3.3-1.3-6.7-2.8-3.4-1.6-8.9-3.7-12.2-4.6s-8.5-2.4-11.5-3.3c-11.2-3.2-45.9-3.3-55.1 0-2.4.8-6.4 2.1-8.9 2.7-4.3 1.2-14.3 5.4-20.5 8.7-8.6 4.4-16.2 8.7-18.9 10.6-1.7 1.2-4 2.8-5.1 3.4-1.1.7-4.4 2.7-7.3 4.5-3 1.8-6.3 3.9-7.5 4.5-1.7 1-12.6 1.3-43.6 1.3h-41.5l-6.9-4.3c-7.6-4.6-10.4-6.4-19.8-12-3.5-2.1-7.1-4.3-7.9-4.8s-3.5-1.9-6-3c-2.5-1.2-7.2-3.3-10.5-4.9-3.3-1.5-8.7-3.5-12-4.4-3.3-1-7-2.1-8.2-2.6-2.2-.9-9.2-1.7-21.3-2.4-3-.2-10.4 0-16.5.4zm26 34.7c12.4 2.4 21.6 6.5 42.3 19 6.2 3.7 12.7 7.6 14.4 8.5 1.6.9 4 2.5 5.2 3.6 1.1 1.1 3.9 2.9 6.1 4.1 3.9 2.1 5 2.1 57 2.1h53l8-5.2c4.4-2.8 11.6-7.5 16-10.3 4.4-2.9 11.2-7 15-9 3.9-2.1 7.5-4.1 8-4.5 2.1-1.5 19.3-7.4 24-8.3 6.7-1.3 22.6-1.2 30 .1 3.3.6 8.7 2 12 3.2 3.3 1.1 6.9 2.3 8 2.7 8.5 2.8 25.5 14.1 34.1 22.7 6.9 7 16.4 19.3 16.4 21.2 0 .8.3 1.4.8 1.4.8 0 3.4 4.7 5.3 9.5 3.8 9.7 5.9 16.3 5.9 18.7 0 1.5.5 3 1 3.3.6.3 1 2.7 1 5.3s.9 8.9 2 14.1 2 10.8 2 12.4c0 1.7.4 4.4.9 6.1s1.4 6.9 2 11.6 1.7 12.1 2.5 16.5 1.9 11.6 2.5 16c.7 4.4 1.6 10 2.1 12.5s1.1 7.4 1.5 11c.3 3.6 1.1 8.3 1.7 10.5 1 4 2 11.5 3.8 28 .5 4.9 1.5 11.1 2.1 13.7 1.1 4.7 1.9 11.7 3.9 31.3.5 5.5 1.5 14 2.1 19 1 7.7.9 10-.5 16.5-3.2 14.4-8 20.9-19.9 26.8-23.7 11.7-61 7.6-85.2-9.4-5.6-3.9-11.9-10.2-15.5-15.4-1.3-1.9-2.7-3.7-3.1-4-2.6-2-27.4-37.9-32.4-47-1.1-1.9-2.5-4.2-3.1-5-1.1-1.5-4.2-6.9-11.2-20-1.9-3.6-3.9-6.8-4.6-7.2-.6-.4-42.4-.8-92.8-.8h-91.7l-1.9 2.7c-1.7 2.5-6.3 10.6-11.2 19.9-.9 1.6-2.6 4.4-3.8 6.1s-2.2 3.4-2.2 3.8c0 .3-5.1 8.4-11.4 17.8-11 16.7-21.3 30.6-29.2 39.6-9.9 11.2-25.9 19.8-42.9 23.1-3.3.7-8.2 1.7-11 2.2-10.2 2.1-30.9-.9-41.5-6-6.9-3.3-14.9-11.3-17.4-17.2-1-2.5-2.3-5.4-2.8-6.6-1.8-3.9.3-39.8 3.1-53.4.6-3 1.6-10 2.1-15.5 1.7-16.4 3.8-31.2 7-49 .5-2.8 1.4-8.6 2-13s1.7-11.8 2.5-16.5c.9-4.7 2-12.1 2.6-16.5 1.1-8.3 1.7-12 4.3-27 1.7-9.2 3-17.9 4.5-29.5 1-7.7 3.7-18.2 5.7-22.7.8-1.7 1.4-3.5 1.4-4 0-1.4 3.2-7.6 4.7-9.1.7-.7 1.3-2 1.3-2.8 0-1.4.7-2.4 3.8-5.9.6-.7 1.2-1.8 1.2-2.4 0-2.4 18.6-20.9 26.5-26.3 13-9 32.3-16.8 41.4-16.8 2 0 4.3-.5 5.1-1 1.7-1.2 15.8-.7 23.5.7z"/></svg>',
    steamlink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--accent)" fill-rule="evenodd" clip-rule="evenodd" d="M12 1.8a10.2 10.2 0 1 0 0 20.4a10.2 10.2 0 1 0 0-20.4ZM7.7 7.8h8.6c1.2 0 2 .7 2.35 2l.95 4.2c.28 1.25-.38 2.5-1.6 2.8-1.05.24-2.1-.24-2.6-1.2l-.7-1.35c-.26-.5-.7-.75-1.25-.75h-2.9c-.55 0-.99.25-1.25.75l-.7 1.35c-.5.96-1.55 1.44-2.6 1.2-1.22-.3-1.88-1.55-1.6-2.8l.95-4.2c.35-1.3 1.15-2 2.35-2Z"/><circle cx="8.65" cy="10.85" r="1.85" fill="var(--accent2)"/><circle cx="15.35" cy="10.85" r="1.85" fill="var(--accent2)"/></svg>',
    xboxgp: '<svg viewBox="-1 -1 26 26" aria-hidden="true"><path fill="var(--accent)" d="M2.937 18.235A10.949 10.949 0 0 1 1 12a10.97 10.97 0 0 1 3.56 -8.103C5.948 4.351 7.566 5.3 9.224 6.58c-2.922 2.866 -5.076 6.828 -6.287 11.656ZM21.063 18.235A10.95 10.95 0 0 0 23 12a10.97 10.97 0 0 0 -3.56 -8.103c-1.387 0.454 -3.006 1.403 -4.664 2.681 2.922 2.867 5.075 6.83 6.287 11.657Z"/><path fill="var(--accent2)" d="M7.152 2.123A10.955 10.955 0 0 1 12 1c1.74 0 3.385 0.404 4.848 1.123A17.669 17.669 0 0 0 12 4.337a17.667 17.667 0 0 0 -4.848 -2.214ZM19.496 20.051A10.961 10.961 0 0 1 12 23c-2.896 0 -5.531 -1.12 -7.496 -2.95 1.2 -3.74 4.212 -7.87 7.496 -11.056 3.284 3.187 6.296 7.317 7.496 11.057Z"/></svg>',
    addApp: '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.8" stroke="var(--accent)"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" stroke="var(--accent)"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" stroke="var(--accent)"/><path d="M17.25 13.75v7M13.75 17.25h7" stroke="var(--accent2)"/></svg>',
    downloads: '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11" stroke="var(--accent2)"/><path d="M7.5 10.5L12 15l4.5-4.5" stroke="var(--accent2)"/><path d="M4 17.5v1.5a2 2 0 002 2h12a2 2 0 002-2v-1.5" stroke="var(--accent)"/></svg>',
  };

  function renderDock() {
    const dock = $("#dock");
    if (!dock) return;
    dock.innerHTML = "";
    const entries = dockEntries();
    if (didx >= entries.length) didx = Math.max(0, entries.length - 1);
    const editActive = window.LiveEditor.isActive();
    const hasPinnedCards = entries.some((x) => Boolean(x.it));
    let drewToolSep = false;

    entries.forEach((e, k) => {
      const isTool = Boolean(e.store || e.downloads || e.addApp || e.edit || e.settings);
      if (isTool && hasPinnedCards && !drewToolSep && k > 0) {
        const sp = document.createElement("div");
        sp.className = "sep";
        dock.appendChild(sp);
        drewToolSep = true;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      const kindCls = e.settings ? "gear" : (e.edit ? "tool-edit" : (e.downloads ? "tool-downloads" : (e.store ? "tool-store" : (e.addApp ? "tool-add-app" : e.it.type))));
      const isDockGrabbed = Boolean(e.it && dockGrabId && dockGrabId === e.it.id);
      btn.className = "dk " + kindCls + (zone === "dock" && k === didx ? " focus" : "") + (e.edit && editActive ? " active-tool" : "") + (isDockGrabbed ? " grabbed" : "");
      if (e.it && e.it.id) btn.dataset.dockKey = e.it.id;
      const label = e.settings ? "Settings" : (e.edit ? "Edit Layout" : (e.downloads || e.store || e.addApp ? e.title : e.it.title));
      btn.setAttribute("aria-label", label);
      if (e.store) btn.dataset.store = e.store;
      if (e.downloads) btn.id = "dock-downloads-btn";
      if (e.edit) {
        btn.id = "edit-toggle-btn";
        btn.setAttribute("aria-pressed", String(editActive));
      }

      if (e.settings) {
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" stroke="var(--accent2)"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>';
      } else if (e.edit) {
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9" stroke="var(--accent2)"/><path d="M16.5 3.5a2.121 2.121 0 113 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
      } else if (e.downloads) {
        const active = sfInstallState && sfInstallState.active;
        const qLen = sfInstallState && Array.isArray(sfInstallState.queue) ? sfInstallState.queue.length : 0;
        const badgeTxt = active ? `${Math.max(0, Math.min(100, Math.round(Number(active.progress) || 0)))}%` : `+${qLen}`;
        btn.innerHTML = `${DOCK_TOOL_ICONS.downloads}<span class="dk-dl-badge">${escapeHtml(badgeTxt)}</span>`;
      } else if (e.store) {
        btn.innerHTML = DOCK_TOOL_ICONS[e.store] || e.title[0];
      } else if (e.addApp) {
        btn.innerHTML = DOCK_TOOL_ICONS.addApp;
      } else {
        btn.style.setProperty("--c", e.it.color || "#475569");
        const ltr = document.createElement("span");
        ltr.textContent = e.it.title[0] || "?";
        btn.appendChild(ltr);
        if (e.it.grid) {
          loadStaticDockFrame(e.it.grid, e.it.gridIsVideo, (frameUrl) => {
            if (!frameUrl) return;
            btn.style.backgroundImage = cssUrl(frameUrl);
            btn.classList.add("has-art");
            ltr.remove();
          });
        }
      }
      const lb = document.createElement("span");
      lb.className = "lb";
      lb.textContent = label;
      btn.appendChild(lb);

      btn.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        if (ui.holdAppToOpenCard && e.it && e.it.type === "app" && e.it.id !== "__add" && e.it.id !== "empty") {
          didx = k;
          zone = "dock";
          updateFocusVisuals();
          startHold("edit", e.it, btn, btn.getBoundingClientRect());
        }
      });
      btn.addEventListener("pointerup", (ev) => {
        if (ev.button !== 0) return;
        if (ui.holdAppToOpenCard && e.it && e.it.type === "app" && isHolding("edit")) {
          endHold("edit");
        }
      });
      btn.addEventListener("pointerleave", () => {
        if (e.it && e.it.type === "app" && isHolding("edit")) {
          cancelHold();
        }
      });
      btn.addEventListener("pointercancel", () => {
        if (e.it && e.it.type === "app" && isHolding("edit")) {
          cancelHold();
        }
      });
      btn.addEventListener("click", (ev) => {
        if (Date.now() < suppressClickUntil) {
          ev.preventDefault();
          return;
        }
        if (e.settings) openSettings();
        else if (e.edit) window.LiveEditor.toggle();
        else if (e.downloads) openDownloadsModal();
        else if (e.store) handleDockStorefrontActivate(e.store, false);
        else if (e.addApp) openAddAppModal("discover");
        else if (ui.holdAppToOpenCard && e.it && e.it.type === "app") {
          if (!isHolding("edit")) activate(e.it);
        } else {
          selectTileItem(e.it, btn.getBoundingClientRect());
        }
      });
      dock.appendChild(btn);
    });
  }

  function dockEntries() {
    const pinnedIds = Array.isArray(ui.dockPinnedIds) ? ui.dockPinnedIds : [];
    const out = [
      ...pinnedIds.map((id) => ITEMS.find((i) => i.id === id)).filter(Boolean).map((it) => ({ it })),
    ];
    const enabledStores = Array.isArray(ui.dockStorefronts) ? ui.dockStorefronts : [];
    STOREFRONT_TABS.forEach((sid) => {
      if (enabledStores.includes(sid)) {
        const meta = STOREFRONT_META[sid];
        out.push({ store: sid, title: (meta && meta.label) || sid });
      }
    });
    if (hasActiveDownloads()) {
      out.push({ downloads: true, title: "Downloads" });
    }
    out.push({ addApp: true, title: "Add Apps & Games" });
    if (ui.developerMode && ui.showDockEdit !== false && !ui.editLock) {
      out.push({ edit: true });
    }
    out.push({ settings: true });
    return out;
  }

  function currentItem() {
    if (zone === "dock") {
      const e = dockEntries()[didx];
      return e && e.it ? e.it : null;
    }
    const r = renderedRows[rowIdx];
    return r && r.items[colIdx] ? r.items[colIdx] : null;
  }

  let scrubMediaTimer = null;
  let lastHeroTitleKey = "";

  function updateFocusVisuals(deferMedia = false) {
    const editOn = window.LiveEditor.isActive();
    const singleMode = !editOn && renderedRows.length === 1 && renderedRows[0].row.layout === "carousel";
    document.body.classList.toggle("single-row-mode", singleMode);
    document.body.classList.toggle("card-grabbing", Boolean(window.LiveEditor.getGrabbedCard()));
    document.body.classList.toggle("dock-open", zone === "dock");
    document.body.classList.toggle("menu-open", zone === "top");
    if (zone === "top") document.body.classList.remove("filter-peek");

    const shelves = document.querySelectorAll("#shelves .shelf");
    document.querySelectorAll("#shelves .shelf.active-row").forEach((el) => {
      if (zone !== "rows" || el !== shelves[rowIdx]) el.classList.remove("active-row");
    });
    if (zone === "rows" && shelves[rowIdx]) shelves[rowIdx].classList.add("active-row");

    const targetShelf = (zone === "rows" || zone === "top") ? shelves[rowIdx] : null;
    const targetTile = targetShelf ? targetShelf.querySelectorAll(".tile")[colIdx] : null;
    document.querySelectorAll("#shelves .tile.focus").forEach((t) => {
      if (t !== targetTile) t.classList.remove("focus");
    });
    if (targetTile && !targetTile.classList.contains("focus")) targetTile.classList.add("focus");

    positionTracks();
    renderTopBar();

    const dockBtns = [...$("#dock").querySelectorAll(".dk")];
    dockBtns.forEach((b, k) => b.classList.toggle("focus", zone === "dock" && k === didx));

    const it = currentItem();
    const metaBox = $("#info-meta");
    const titleBox = $("#info-title");

    const curDock = zone === "dock" ? dockEntries()[didx] : null;
    if (curDock && (curDock.settings || curDock.edit || curDock.downloads || curDock.store || curDock.addApp)) {
      clearTimeout(scrubMediaTimer);
      scrubMediaTimer = null;
      const toolTag = curDock.edit ? "edit" : (curDock.downloads ? "downloads" : (curDock.store ? "store-" + curDock.store : (curDock.addApp ? "add-app" : "settings")));
      const dockKey = `dock:${toolTag}:${ui.showHeroMeta ? 1 : 0}:${ui.theme}`;
      if (dockKey !== lastHeroTitleKey) {
        lastHeroTitleKey = dockKey;
        document.documentElement.style.setProperty("--c", "#64748b");
        if (titleBox) {
          titleBox.textContent = curDock.edit ? "Edit Layout" : (curDock.downloads || curDock.store || curDock.addApp ? curDock.title : "Settings");
          titleBox.classList.remove("has-logo");
        }
        if (metaBox) {
          metaBox.innerHTML = ui.showHeroMeta
            ? `<span>${THEME_LABELS[ui.theme] || "Dark"}</span><span aria-hidden="true">·</span><span>${ITEMS.filter((i) => i.type === "game").length} Games</span>`
            : "";
        }
      }
      window.LauncherAudio.playMusicFor(null, ui.audio);
      window.LauncherAudio.scheduleAutoTheme(null, ui.audio);
    } else if (it) {
      const hasLogo = Boolean(it.logo && !imgBad.has(it.logo));
      const heroTitleKey = `item:${it.id}:${it.title}:${hasLogo ? it.logo : ""}:${ui.showHeroMeta ? 1 : 0}:${ui.favs.includes(it.id) ? 1 : 0}`;
      if (heroTitleKey !== lastHeroTitleKey) {
        lastHeroTitleKey = heroTitleKey;
        document.documentElement.style.setProperty("--c", it.color || "#475569");
        if (titleBox) {
          if (hasLogo) {
            titleBox.innerHTML = `<img class="hero-logo-img" src="${safeMediaUrl(it.logo)}" alt="${escapeHtml(it.title)}" referrerpolicy="no-referrer"><span class="sr-only">${escapeHtml(it.title)}</span>`;
            titleBox.classList.add("has-logo");
            const logoImg = titleBox.querySelector("img");
            if (logoImg) {
              logoImg.addEventListener("error", () => {
                imgBad.add(it.logo);
                titleBox.textContent = it.title;
                titleBox.classList.remove("has-logo");
              }, { once: true });
            }
          } else {
            titleBox.textContent = it.title;
            titleBox.classList.remove("has-logo");
          }
        }
        if (metaBox) {
          if (ui.showHeroMeta) {
            const parts = [it.source || (it.type === "app" ? "App" : "Game")];
            if (it.installed === false) parts.push("Not Installed");
            if (ui.favs.includes(it.id)) parts.push("Favorite");
            if (it.added) parts.push("Added Game");
            metaBox.innerHTML = parts.map((p, i) => (i > 0 ? '<span aria-hidden="true">·</span>' : "") + `<span class="tabular">${p}</span>`).join("");
          } else {
            metaBox.innerHTML = "";
          }
        }
      }
      clearTimeout(scrubMediaTimer);
      if (deferMedia) {
        scrubMediaTimer = setTimeout(() => {
          scrubMediaTimer = null;
          if (!splashActive && !launchedSession) {
            const latest = currentItem();
            if (latest) applyMedia(latest, false);
          }
        }, 220);
      } else {
        scrubMediaTimer = null;
        applyMedia(it, false);
      }
    } else if (metaBox) {
      metaBox.innerHTML = "";
    }
  }

  function renderAll() {
    applyStyles();
    renderTopBar();
    renderShelves();
    renderDock();
    updateFocusVisuals();
    tickClock();
  }

  /* ---------- Unified Hold Wheel Controller (0.5s wait + 0.5s fill = 1.0s total) ---------- */
  const HOLD_TOTAL_MS = 1000;
  const HOLD_SHOW_DELAY = 500;
  let holdTimer = null;
  let holdShowTimer = null;
  let holdMode = null; // "edit" | "move"
  let holdItem = null;
  let holdElement = null;
  let holdOriginRect = null;
  let holdTriggered = false;
  let holdIndicatorEl = null;
  let suppressClickUntil = 0;

  function isHolding(mode) {
    if (!holdItem || holdTriggered) return false;
    return !mode || holdMode === mode;
  }

  function createHoldIndicator(isDock, mode) {
    const el = document.createElement("div");
    el.className = "app-hold-indicator";
    el.setAttribute("aria-hidden", "true");
    const r = isDock ? 16 : 24;
    const circ = (2 * Math.PI * r).toFixed(2);
    el.style.setProperty("--hold-circ", circ);
    const iconSvg = mode === "move"
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M5 12l4-4M5 12l4 4M19 12l-4-4M19 12l-4 4"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>`;
    const labelText = mode === "move" ? "Hold to move" : "Hold to open";

    el.innerHTML = `
      <div class="app-hold-spinner">
        <svg viewBox="0 0 ${isDock ? 42 : 58} ${isDock ? 42 : 58}">
          <circle class="bg" cx="${isDock ? 21 : 29}" cy="${isDock ? 21 : 29}" r="${r}"/>
          <circle class="bar" cx="${isDock ? 21 : 29}" cy="${isDock ? 21 : 29}" r="${r}"/>
        </svg>
        <div class="app-hold-icon">${iconSvg}</div>
      </div>
      <span class="app-hold-text">${labelText}</span>
    `;
    return el;
  }

  function startHold(mode, it, targetEl, originRect) {
    if (!it || it.id === "__add" || it.id === "empty") return false;
    if (mode === "edit" && it.type !== "app") return false;
    cancelHold();
    holdMode = mode;
    holdItem = it;
    holdElement = targetEl || null;
    holdOriginRect = originRect || (targetEl ? targetEl.getBoundingClientRect() : null);
    holdTriggered = false;

    holdShowTimer = setTimeout(() => {
      if (!holdItem || holdTriggered) return;
      if (holdElement) {
        const container = holdElement.querySelector(".tile-frame") || holdElement;
        const isDock = holdElement.classList.contains("dk");
        holdIndicatorEl = createHoldIndicator(isDock, holdMode);
        container.appendChild(holdIndicatorEl);
        void holdIndicatorEl.offsetWidth;
        holdIndicatorEl.classList.add("active");
      }
    }, HOLD_SHOW_DELAY);

    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      triggerHold();
    }, HOLD_TOTAL_MS);
    return true;
  }

  function activateGrabModeForItem(it) {
    const curRow = renderedRows[rowIdx];
    if (!it || it.id === "__add" || it.id === "empty" || !curRow) return;
    if (!Array.isArray(ui.favs) || !ui.favs.includes(it.id)) {
      toast("Only Starred Favorites and Dock items can be moved");
      return;
    }
    preGrabSnapshot = {
      cardOrder: JSON.parse(JSON.stringify(ui.cardOrder || {})),
      favs: (ui.favs || []).slice(),
      rows: JSON.parse(JSON.stringify(ui.rows || [])),
      rowIdx,
      colIdx,
    };
    history.push(ui);
    window.LiveEditor.setGrabbedCard({ rowId: curRow.row.id, itemId: it.id });
    window.LauncherAudio.playSfx("confirm", ui.audio);
    toast(`Moving "${it.title}" — Left/Right to place, Confirm to drop`);
    renderAll();
  }

  function activateDockGrabForEntry(entry) {
    if (!entry || !entry.it || !Array.isArray(ui.dockPinnedIds) || !ui.dockPinnedIds.includes(entry.it.id)) {
      toast("Only Starred Favorites and Dock items can be moved");
      return;
    }
    dockGrabSnapshot = (ui.dockPinnedIds || []).slice();
    dockGrabId = entry.it.id;
    window.LauncherAudio.playSfx("confirm", ui.audio);
    toast(`Moving dock item "${entry.it.title}" — Left/Right to reorder, Confirm to drop`);
    renderAll();
  }

  function triggerHold() {
    if (!holdItem || holdTriggered) return;
    holdTriggered = true;
    clearTimeout(holdTimer);
    holdTimer = null;
    suppressClickUntil = Date.now() + 600;

    const mode = holdMode;
    const it = holdItem;
    const origin = holdOriginRect;
    cleanupHoldIndicator();

    if (mode === "move") {
      if (zone === "dock") activateDockGrabForEntry(dockEntries()[didx]);
      else activateGrabModeForItem(it);
    } else {
      window.LauncherAudio.playSfx("confirm", ui.audio);
      window.GameDetails.open(it, "overview", origin || null);
    }

    setTimeout(() => {
      if (holdTriggered) {
        holdMode = null;
        holdItem = null;
        holdElement = null;
        holdOriginRect = null;
        holdTriggered = false;
      }
    }, 400);
  }

  function endHold(expectedMode) {
    if (!holdItem) return;
    if (expectedMode && holdMode !== expectedMode) return;
    clearTimeout(holdTimer);
    clearTimeout(holdShowTimer);
    holdTimer = null;
    holdShowTimer = null;
    cleanupHoldIndicator();

    const mode = holdMode;
    const it = holdItem;
    const wasTriggered = holdTriggered;

    holdMode = null;
    holdItem = null;
    holdElement = null;
    holdOriginRect = null;
    holdTriggered = false;

    if (wasTriggered) return;
    if (mode === "edit") {
      suppressClickUntil = Date.now() + 350;
      activate(it);
    } else if (mode === "move") {
      if (zone === "dock") activateDockGrabForEntry(dockEntries()[didx]);
      else activateGrabModeForItem(it);
    }
  }

  function cancelHold() {
    clearTimeout(holdTimer);
    clearTimeout(holdShowTimer);
    holdTimer = null;
    holdShowTimer = null;
    cleanupHoldIndicator();
    holdMode = null;
    holdItem = null;
    holdElement = null;
    holdOriginRect = null;
    holdTriggered = false;
  }

  function cleanupHoldIndicator() {
    if (holdIndicatorEl) {
      const el = holdIndicatorEl;
      el.classList.remove("active");
      setTimeout(() => el.remove(), 160);
      holdIndicatorEl = null;
    }
  }

  /* ---------- Actions & Launching ---------- */
  function selectTileItem(it, originRect, isHold = false) {
    if (!it) return;
    if (it.id === "__add") { openAddAppModal("discover"); return; }
    if (it.id === "empty") {
      toast(it.title === "Steam not found" ? "Install Steam, or choose Add a game" : "Add games in Steam, or choose Add a game");
      return;
    }
    if (it.type === "app" && ui.holdAppToOpenCard) {
      if (isHold) {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        window.GameDetails.open(it, "overview", originRect || null);
        return;
      }
      activate(it);
      return;
    }
    window.LauncherAudio.playSfx("confirm", ui.audio);
    window.GameDetails.open(it, "overview", originRect || null);
  }

  function resolveItemBridgeMode(it) {
    if (ui.gamepad && ui.gamepad.appInputBridge === false) return "off";
    const ov = it && it.inputBridge;
    if (ov === "off" || ov === "keys" || ov === "hybrid") return ov;
    if (!it) return "hybrid";
    const idStr = String(it.id || "");
    const launchStr = String(it.launchUrl || it.launch || "").toLowerCase();
    // Cloud game streaming sites (Amazon Luna & xCloud) need native Web Gamepad API pass-through without arrow-key hijacking
    if (idStr.startsWith("luna-") || idStr.startsWith("xboxgp-") || launchStr.includes("luna.amazon") || launchStr.includes("xbox.com/play")) {
      return "off";
    }
    if (it.type === "app" || it.runner === "webapp" || Boolean(it.launchUrl)) {
      return "hybrid";
    }
    return "off";
  }

  function setBackgroundVideosPaused(paused) {
    const hv = $("#hero-vid");
    const bv = $("#bgvid");
    [hv, bv].forEach((v) => {
      if (!v) return;
      try {
        if (paused) v.pause();
        else if (v.classList.contains("on") && v.getAttribute("src")) v.play().catch(() => {});
      } catch (e) {}
    });
    document.querySelectorAll(".art-vid").forEach((v) => {
      try {
        if (paused) v.pause();
        else if (v.getAttribute("src")) v.play().catch(() => {});
      } catch (e) {}
    });
  }

  let lastGuideToggleSeq = 0;
  let lastGuideToggleAt = 0;
  let lastGuideSyncAt = 0;
  let metaSoloPending = false;
  let metaSoloPressedAt = 0;
  const GUIDE_TOGGLE_DEBOUNCE_MS = 650;
  const GUIDE_KEYBOARD_DEDUPE_MS = 450;
  const SUPER_MAX_TAP_MS = 1250;
  let guideToggleBaselineReady = false;
  let lastBackendMouseSeq = 0;
  let mouseSeqBaselineReady = false;
  let lastCanExitFocused = false;
  let liveGuidePollTimer = null;
  let guideBackendSyncInFlight = null;
  let lastWindowFocusAt = 0;

  function isGuideButtonPressed(pad, guideSpec, gmap) {
    if (!pad) return false;
    if (isBindingPressed(pad, guideSpec)) return true;
    if (guideSpec !== 16 && pad.buttons && pad.buttons[16]) {
      const m = gmap || {};
      const slot16Claimed = Object.keys(m).some((k) => k !== "guide" && m[k] === 16);
      if (!slot16Claimed && isBindingPressed(pad, 16)) return true;
    }
    return false;
  }

  function syncGuidePressedLatch(pads) {
    try {
      const gpCfg = ui.gamepad || window.LauncherState.defaultUiConfig().gamepad;
      for (const p of (pads || [])) {
        if (!p) continue;
        const gmap = resolveEffectiveMapForPad(p, gpCfg);
        const guideSpec = gmap.guide !== undefined ? gmap.guide : 16;
        if (isGuideButtonPressed(p, guideSpec, gmap)) {
          window._guidePressedLast = true;
          return;
        }
      }
    } catch (e) {}
  }

  function handleLaunchStatusPayload(data) {
    if (!data || typeof data !== "object") return;
    if (IS_GUIDE_OVERLAY_ONLY && data.shellMetrics && typeof data.shellMetrics === "object") {
      applyGuideOverlayMetricsPayload(data.shellMetrics);
    }
    let needStyles = false;
    if (ui.guideScale !== "0.55") {
      ui.guideScale = "0.55";
      needStyles = true;
    }
    if (data.guideWidth !== undefined && data.guideWidth !== null && Date.now() - localGuideWidthPushAt > 1500) {
      const nextGw = normalizeGuideWidthPx(data.guideWidth);
      if (nextGw !== normalizeGuideWidthPx(ui.guideWidth)) {
        ui.guideWidth = nextGw;
        needStyles = true;
      }
    }
    if (needStyles) applyStyles();
    lastCanExitFocused = Boolean(data.canExitFocused);
    const mSeq = Number(data.mouseModeSeq) || 0;
    if (!mouseSeqBaselineReady) {
      mouseSeqBaselineReady = true;
      lastBackendMouseSeq = mSeq;
    } else if (mSeq > lastBackendMouseSeq) {
      lastBackendMouseSeq = mSeq;
      const nextOn = Boolean(data.mouseModeActive);
      virtualMouseManual = nextOn;
      backPaddleToggleOn = nextOn;
      mouseModeActive = nextOn;
      syncMouseModeUi({ flashOff: !nextOn });
      if (guideOpen) renderGuideQuickGrid();
    }
    const seq = Number(data.guideToggleSeq) || 0;
    if (!guideToggleBaselineReady) {
      guideToggleBaselineReady = true;
      lastGuideToggleSeq = seq;
      if (data.guideOpen && !guideOpen) {
        syncGuidePressedLatch(getMergedConnectedPads(performance.now()));
        openGuide(undefined, { fromBackendSync: true });
      }
      return;
    }
    if (seq > lastGuideToggleSeq) {
      lastGuideToggleSeq = seq;
      const wantOpen = data.guideOpen !== undefined ? Boolean(data.guideOpen) : !guideOpen;
      if (wantOpen === guideOpen) return;
      const nowMs = Date.now();
      if (nowMs - lastGuideToggleAt < 220) return;
      lastGuideToggleAt = nowMs;
      syncGuidePressedLatch(getMergedConnectedPads(performance.now()));
      if (wantOpen && !guideOpen) openGuide(undefined, { fromBackendSync: true });
      else if (!wantOpen && guideOpen) closeGuide({ resumeGame: true, fromBackendSync: true });
    }
  }

  function syncLiveGuideNow() {
    if (guideBackendSyncInFlight) return guideBackendSyncInFlight;
    guideBackendSyncInFlight = (async () => {
      try {
        const r = await fetch("/api/launch-status");
        if (r.ok) {
          const data = await r.json().catch(() => null);
          handleLaunchStatusPayload(data);
        }
      } catch (e) {}
    })().finally(() => {
      guideBackendSyncInFlight = null;
    });
    return guideBackendSyncInFlight;
  }

  function startLiveGuidePoller() {
    if (liveGuidePollTimer) clearTimeout(liveGuidePollTimer);
    const tick = async () => {
      if (!isInputServiceActive()) {
        await syncLiveGuideNow();
      }
      const fast = IS_GUIDE_OVERLAY_ONLY || Boolean(launchedSession) || (typeof document.hasFocus === "function" && !document.hasFocus());
      const delayMs = isInputServiceActive() ? 10000 : (IS_GUIDE_OVERLAY_ONLY ? 280 : (fast ? 420 : 1400));
      liveGuidePollTimer = setTimeout(tick, delayMs);
    };
    tick();
  }

  function pollLaunchStatus() {
    clearTimeout(launchPollTimer);
    if (!launchedSession) return;
    launchPollTimer = setTimeout(async () => {
      if (!launchedSession) return;
      try {
        const r = await fetch("/api/launch-status");
        if (r.ok) {
          const data = await r.json();
          handleLaunchStatusPayload(data);
          if (data && data.launchPhase) {
            const stEl = $("#launch-active-status");
            const displayPhase = (data.launchPhase === "Game active" || data.launchPhase === "Running")
              ? "Running — Press Return to Launcher or Hold Select to exit"
              : data.launchPhase;
            if (stEl && stEl.textContent !== displayPhase) {
              stEl.textContent = displayPhase;
            }
          }
          if (data && data.running) {
            launchedSession.seenActive = true;
          } else if (launchedSession && (launchedSession.seenActive || Date.now() - launchedSession.startedAt > 2500)) {
            exitSuspendedLaunchMode(false);
            return;
          }
        }
      } catch (e) {}
      if (launchedSession) pollLaunchStatus();
    }, 850);
  }

  function enterSuspendedLaunchMode(it) {
    clearTimeout(scrubMediaTimer);
    scrubMediaTimer = null;
    clearTimeout(launchPollTimer);
    const bridgeMode = resolveItemBridgeMode(it);
    launchedSession = {
      id: it.id,
      title: it.title,
      type: it.type,
      bridgeMode,
      startedAt: Date.now(),
      seenActive: false,
    };
    window.LauncherAudio.setSuspended(true);
    setBackgroundVideosPaused(true);
    document.body.classList.add("launching-mode");

    const ov = $("#launch-active-overlay");
    const heroBg = $("#launch-hero-bg");
    const coverCard = $("#launch-cover-card");
    const logoWrap = $("#launch-logo-wrap");
    const titleEl = $("#launch-active-title");
    const statusEl = $("#launch-active-status");

    const heroUrl = it.hero || it.grid || "";
    if (heroBg) {
      heroBg.style.backgroundImage = heroUrl && !isVideoMedia(heroUrl, it.heroIsVideo) ? cssUrl(heroUrl) : "";
      heroBg.style.backgroundColor = it.color || "#0f172a";
    }
    if (coverCard) {
      coverCard.innerHTML = "";
      coverCard.style.backgroundColor = it.color || "#1e293b";
      if (it.grid) {
        if (isVideoMedia(it.grid, it.gridIsVideo)) {
          const v = document.createElement("video");
          v.src = safeMediaUrl(it.grid);
          v.autoplay = true;
          v.loop = true;
          v.muted = true;
          v.playsInline = true;
          coverCard.appendChild(v);
        } else {
          const im = document.createElement("img");
          im.src = safeMediaUrl(it.grid);
          im.alt = "";
          im.referrerPolicy = "no-referrer";
          coverCard.appendChild(im);
        }
      } else {
        const fb = document.createElement("div");
        fb.className = "sf-game-fallback";
        fb.textContent = it.title || "Loading";
        coverCard.appendChild(fb);
      }
    }
    if (logoWrap) {
      logoWrap.innerHTML = it.logo && !imgBad.has(it.logo)
        ? `<img src="${safeMediaUrl(it.logo)}" alt="${escapeHtml(it.title)}" referrerpolicy="no-referrer">`
        : "";
    }
    if (titleEl) {
      titleEl.textContent = it.title || "";
      titleEl.classList.toggle("sr-only", Boolean(it.logo && !imgBad.has(it.logo)));
    }
    if (statusEl) statusEl.textContent = "Loading…";

    if (ov) {
      ov.classList.remove("hidden");
      ov.setAttribute("aria-hidden", "false");
    }
    launchFocusIdx = 0;
    updateLaunchOverlayFocusRing();
    pollLaunchStatus();
  }

  function updateLaunchOverlayFocusRing() {
    const resumeBtn = $("#launch-resume-btn");
    const forceBtn = $("#launch-force-stop-btn");
    const onOverlay = Boolean(launchedSession && !guideOpen);
    if (resumeBtn) resumeBtn.classList.toggle("keyfocus", onOverlay && launchFocusIdx === 0);
    if (forceBtn) forceBtn.classList.toggle("keyfocus", onOverlay && launchFocusIdx === 1);
  }

  async function launchForceStop() {
    const sess = launchedSession;
    const title = (sess && sess.title) || "App";
    if (window.LIBRARY && window.LIBRARY.live && sess) {
      try {
        await fetch("/api/system/terminate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: sess.id, title: sess.title }),
        });
      } catch (e) {}
      fetch("/api/resume-launcher", { method: "POST" }).catch(() => {});
    }
    exitSuspendedLaunchMode(true);
    toast(`Force stopped ${title}`);
  }

  function exitSuspendedLaunchMode(silent = false) {
    clearTimeout(launchPollTimer);
    launchPollTimer = null;
    if (!launchedSession) return;
    const finishedTitle = launchedSession.title;
    launchedSession = null;
    launchFocusIdx = 0;
    document.body.classList.remove("launching-mode");

    const ov = $("#launch-active-overlay");
    if (ov) {
      ov.classList.add("hidden");
      ov.setAttribute("aria-hidden", "true");
    }
    updateLaunchOverlayFocusRing();
    window.LauncherAudio.setSuspended(false);
    setBackgroundVideosPaused(false);
    applyMedia(mediaItem || currentItem(), true);
    if (!IS_GUIDE_OVERLAY_ONLY) syncInputServiceOwner("launcher", "exit-suspended");
    if (!silent) {
      toast("Returned to Launcher" + (finishedTitle ? " (" + finishedTitle + " closed)" : ""));
    }
  }

  function recordRecentLaunch(it) {
    if (!it || !it.id || it.id === "__add" || it.id === "empty") return;
    if (!Array.isArray(ui.recentLaunchedIds)) ui.recentLaunchedIds = [];
    ui.recentLaunchedIds = [it.id, ...ui.recentLaunchedIds.filter((x) => x !== it.id)].slice(0, 60);
    scheduleSave();
    if (getActiveTopTab().id === "recent") {
      renderShelves();
      const curRow = renderedRows[rowIdx];
      let foundIdx = curRow && Array.isArray(curRow.items)
        ? curRow.items.findIndex((x) => x && x.id === it.id)
        : -1;
      if (foundIdx >= 0) {
        colIdx = foundIdx;
      } else {
        for (let r = 0; r < renderedRows.length; r++) {
          const idx = (renderedRows[r].items || []).findIndex((x) => x && x.id === it.id);
          if (idx >= 0) {
            rowIdx = r;
            colIdx = idx;
            break;
          }
        }
      }
      updateFocusVisuals();
      positionTracks();
    }
  }

  function activate(it) {
    if (!it) return;
    if (it.id === "__add") { openAddAppModal("discover"); return; }
    if (it.id === "empty") {
      toast(it.title === "Steam not found" ? "Install Steam, or choose Add a game" : "Add games in Steam, or choose Add a game");
      return;
    }
    recordRecentLaunch(it);
    const bridgeMode = resolveItemBridgeMode(it);
    if (window.__TAURI__ && window.__TAURI__.core) {
      enterSuspendedLaunchMode(it);
      window.__TAURI__.core.invoke("launch", { target: it.launch, kind: it.type });
    } else if (window.LIBRARY && window.LIBRARY.live) {
      enterSuspendedLaunchMode(it);
      // Wait 120ms after suspending Web Audio / theme music so browser PipeWire streams settle cleanly before game launch
      setTimeout(() => {
        fetch("/api/launch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: it.id, bridgeMode }),
        }).then((r) => r.json().then((j) => {
          if (!r.ok) {
            exitSuspendedLaunchMode(true);
            toast(j.error || "Could not launch");
          } else if (j && j.focusedExisting) {
            exitSuspendedLaunchMode(true);
            toast("Focused open window: " + it.title);
          }
        })).catch(() => {
          exitSuspendedLaunchMode(true);
          toast("Launcher helper is not running");
        });
      }, 120);
    } else {
      window.LauncherAudio.playSfx("confirm", ui.audio);
      toast("Launch preview: " + it.title);
    }
  }

  function toggleDockPinById(itemId) {
    const it = ITEMS.find((i) => i.id === itemId);
    if (!it || it.id === "__add" || it.id === "empty") return;
    if (!Array.isArray(ui.dockPinnedIds)) ui.dockPinnedIds = [];
    const k = ui.dockPinnedIds.indexOf(it.id);
    if (k >= 0) {
      ui.dockPinnedIds.splice(k, 1);
      toast("Unpinned from dock: " + it.title);
    } else {
      ui.dockPinnedIds.push(it.id);
      toast("Pinned to dock: " + it.title);
    }
    scheduleSave();
    persistUiConfig();
    renderAll();
  }

  function toggleFavById(itemId) {
    const it = ITEMS.find((i) => i.id === itemId);
    if (!it || it.id === "__add" || it.id === "empty") return;
    if (!Array.isArray(ui.favs)) ui.favs = [];
    const k = ui.favs.indexOf(it.id);
    if (k >= 0) {
      ui.favs.splice(k, 1);
      toast("Removed from Favorites: " + it.title);
    } else {
      ui.favs.push(it.id);
      toast("Added to Favorites: " + it.title);
    }
    scheduleSave();
    persistUiConfig();
    renderAll();
  }

  function toggleFav() {
    const it = currentItem();
    if (it) toggleFavById(it.id);
  }

  /* ---------- Settings Modal ---------- */
  function customSoundLabel(slot) {
    const cap = slot[0].toUpperCase() + slot.slice(1);
    const name = ui.audio["sfx" + cap + "Name"];
    if (name) return name;
    const p = ui.audio["sfx" + cap + "Path"];
    if (p) return p.split("/").pop();
    return "Import file…";
  }

  function triggerCustomSoundImport(slot) {
    pendingImportSlot = slot;
    const inp = $("#settings-sfx-input");
    if (inp) inp.click();
  }

  function customSplashVideoLabel() {
    if (ui.splashVideoName) return ui.splashVideoName;
    if (ui.splashVideoPath) return ui.splashVideoPath.split("/").pop();
    if (ui.splashVideoData) return "Custom video loaded";
    return "Import movie…";
  }

  function customSplashSoundLabel() {
    if (ui.splashSoundName) return ui.splashSoundName;
    if (ui.splashSoundPath) return ui.splashSoundPath.split("/").pop();
    if (ui.splashSoundData) return "Custom audio loaded";
    return "Import audio…";
  }

  function triggerSplashVideoUpload() {
    const inp = $("#settings-splash-vid-input");
    if (inp) inp.click();
  }

  function triggerSplashSoundUpload() {
    const inp = $("#settings-splash-sound-input");
    if (inp) inp.click();
  }

  function browseSplashVideo() {
    closeSettings();
    window.FileBrowser.open({
      title: "Choose Startup Movie / Video (.webm / .mp4 / .gif)",
      mode: "video",
      onSelect: (p) => {
        ui.splashVideoPath = p;
        ui.splashVideoData = "";
        ui.splashVideoName = p.split("/").pop() || "startup-movie";
        ui.splashStyle = "video";
        scheduleSave();
        openSettings();
        toast("Startup movie set: " + ui.splashVideoName);
      },
      onCancel: () => openSettings(),
    });
  }

  function browseSplashSound() {
    closeSettings();
    window.FileBrowser.open({
      title: "Choose Splash Startup Sound (.mp3 / .wav / .ogg)",
      mode: "audio",
      onSelect: (p) => {
        ui.splashSoundPath = p;
        ui.splashSoundData = "";
        ui.splashSoundName = p.split("/").pop() || "startup-sound";
        ui.splashSoundPreset = "custom";
        ui.splashSoundEnabled = true;
        window.LauncherAudio.previewSplashSound("custom", ui);
        scheduleSave();
        openSettings();
        toast("Splash sound set: " + ui.splashSoundName);
      },
      onCancel: () => openSettings(),
    });
  }

  const SETTINGS_CATS = [
    { id: "desktop", label: "Desktop & System", desc: "Native Wayland/X11 session, displays, Wi-Fi, Bluetooth, audio, storage, and power" },
    { id: "controls", label: "Controls", desc: "Gamepad calibration, button mapping, and navigation preferences" },
    { id: "display", label: "Display", desc: "Theme, startup movies, animations, and card presentation" },
    { id: "audio", label: "Audio", desc: "Console boot jingles, theme music, and UI sound packs" },
    { id: "layout", label: "Layout", desc: "Top tabs, Quick Guide position, shelf density, and card menu behavior" },
    { id: "library", label: "Libraries", desc: "Dock storefronts, linked accounts, apps & emulators, and system tools" },
    { id: "tasks", label: "Running Tasks", desc: "Inspect open background games and apps, focus windows, or force close" },
    { id: "developer", label: "Developer", desc: "Advanced layout editor, dock customization, and kiosk lock" },
  ];
  const SETTINGS_GROUP_LABELS = {
    desktop: "Native Linux Desktop Environment",
    controls: "Controls & Controller Mapping",
    display: "Display & Appearance",
    audio: "Audio & Sound Effects",
    layout: "Tabs & Layout",
    library: "Libraries, Dock & System",
    tasks: "Running Tasks",
    developer: "Developer Options",
  };
  let settingsCatIdx = 0;
  let s2Pane = "nav"; // "nav" | "nav-foot" | "cards"
  let s2FootIdx = 0;  // 0 = Switch to Classic, 1 = Close (B)
  let s2Editing = false;
  let sMultiIdx = 0;
  let sTabGrabId = null;
  let sTabGrabSnapshot = null;
  let devModeFocusIdx = 0;
  let devModePrevZone = "settings";

  const ARROW_LEFT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
  const ARROW_RIGHT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

  const SPLASH_LABELS = {
    shuffle: "Random",
    bloom: "Bloom",
    lines: "Lines",
    orbit: "Orbit",
    video: "Custom Startup Movie",
  };

  const FADE_IN_OPTIONS = [
    { value: 0.3, label: "0.3s (Fast)" },
    { value: 0.5, label: "0.5s (Default)" },
    { value: 1.0, label: "1.0s (Gentle)" },
    { value: 1.5, label: "1.5s (Slow)" },
  ];

  const CARD_HEIGHT_OPTIONS = [
    { value: "compact", label: "Compact (52%)" },
    { value: "standard", label: "Standard (64%)" },
    { value: "tall", label: "Tall (76% Default)" },
    { value: "cinema", label: "Cinema (86%)" },
  ];

  const MAX_VISIBLE_CARDS_OPTIONS = [
    { value: 0, label: "Unlimited" },
    { value: 5, label: "5 Cards" },
    { value: 10, label: "10 Cards" },
    { value: 15, label: "15 Cards" },
    { value: 20, label: "20 Cards" },
    { value: 25, label: "25 Cards" },
    { value: 30, label: "30 Cards" },
  ];

  const CURSOR_SPEED_OPTIONS = [
    { value: 0.5, label: "0.5x (Precision)" },
    { value: 0.75, label: "0.75x (Slow)" },
    { value: 1.0, label: "1.0x (Default)" },
    { value: 1.5, label: "1.5x (Fast)" },
    { value: 2.0, label: "2.0x (Snappy)" },
    { value: 2.5, label: "2.5x (Turbo)" },
  ];

  const TWO_TONE_PRESETS = [
    { id: "cyber", label: "Cyber Cyan + Neon Violet", accent: "#6ee7ff", highlight: "#a855f7" },
    { id: "sunset", label: "Ember Orange + Rose Gold", accent: "#fb923c", highlight: "#f43f5e" },
    { id: "emerald", label: "Mint Emerald + Sky Blue", accent: "#34d399", highlight: "#38bdf8" },
    { id: "crimson", label: "Crimson Red + Amber", accent: "#ef4444", highlight: "#f59e0b" },
    { id: "cobalt", label: "Electric Cobalt + Aqua", accent: "#60a5fa", highlight: "#2dd4bf" },
    { id: "orchid", label: "Orchid Pink + Indigo", accent: "#f472b6", highlight: "#818cf8" },
    { id: "gold", label: "Solar Gold + Coral", accent: "#facc15", highlight: "#fb7185" },
  ];

  const ACCENT_COLOR_CHOICES = [
    { value: "#6ee7ff", label: "Cyber Cyan" },
    { value: "#38bdf8", label: "Sky Blue" },
    { value: "#60a5fa", label: "Electric Blue" },
    { value: "#34d399", label: "Mint Emerald" },
    { value: "#fb923c", label: "Ember Orange" },
    { value: "#f472b6", label: "Orchid Pink" },
    { value: "#ef4444", label: "Crimson Red" },
    { value: "#facc15", label: "Solar Gold" },
  ];

  const HIGHLIGHT_COLOR_CHOICES = [
    { value: "#a855f7", label: "Neon Violet" },
    { value: "#f43f5e", label: "Rose Coral" },
    { value: "#38bdf8", label: "Ice Blue" },
    { value: "#f59e0b", label: "Warm Amber" },
    { value: "#2dd4bf", label: "Aqua Teal" },
    { value: "#818cf8", label: "Soft Indigo" },
    { value: "#fb7185", label: "Flamingo Pink" },
    { value: "#ec4899", label: "Magenta" },
  ];

  const CARD_INTENSITY_OPTIONS = [
    { value: 0.5, label: "0.5× (Subtle)" },
    { value: 0.75, label: "0.75× (Soft)" },
    { value: 1.0, label: "1.0× (Balanced)" },
    { value: 1.25, label: "1.25× (Punchy)" },
    { value: 1.6, label: "1.6× (Grandiose)" },
  ];

  const getSettingsUpdateUi = () => {
    if (window.DesktopShell && typeof window.DesktopShell.getUpdateCardUiState === "function") {
      return window.DesktopShell.getUpdateCardUiState();
    }
    const ver = (window.LIBRARY && window.LIBRARY.version) || "0.7.41";
    const repo = (updateRepoStatus && updateRepoStatus.repo) || "LocalEClown/BuildSlateOS-rebuild";
    return {
      mode: "check",
      label: "System Update",
      desc: `Installed: v${ver} · Repository: ${repo}`,
      actionLabel: "Check Updates",
      actionVariant: "default",
      disabled: false,
      progressPct: null,
      progressLabel: "",
    };
  };

  const getSettingsSecurityUi = () => {
    if (window.DesktopShell && typeof window.DesktopShell.getSecurityCardUiState === "function") {
      return window.DesktopShell.getSecurityCardUiState();
    }
    return {
      label: "Session Token & Secret Files",
      readonly: "API Locked · Owner-Only (600)",
      desc: "Every local API call requires a per-session token, and stored secret/token files are locked to owner-only (600) permissions.",
    };
  };

  const getSettingsRollbackUi = () => {
    if (window.DesktopShell && typeof window.DesktopShell.getRollbackCardUiState === "function") {
      return window.DesktopShell.getRollbackCardUiState();
    }
    const ver = (window.LIBRARY && window.LIBRARY.version) || "0.7.41";
    return {
      label: "Roll Back to Previous Version",
      desc: `Installed: v${ver} · Previous: None saved yet. A backup is saved automatically on your next update.`,
      actionLabel: "No Previous Version",
      actionVariant: "default",
      disabled: true,
      canRollback: false,
      versionLabel: "Installed & Previous Version",
      versionDesc: "Shows the currently running BuildSlateDE version and any saved previous version ready for rollback.",
      versionReadonly: `Installed v${ver} · Previous None`,
      info: null,
    };
  };

  const getSettingsBackupUi = () => {
    if (window.DesktopShell && typeof window.DesktopShell.getBackupCardUiState === "function") {
      return window.DesktopShell.getBackupCardUiState();
    }
    return {
      busy: false,
      count: 0,
      selected: null,
      statusReadonly: "0 backups yet",
      statusDesc: "All settings are stored in ~/.config/buildslate-de/ with automatic backups before changes.",
      createLabel: "Save Backup Now",
      createDisabled: false,
      restoreLabel: "No Backups Yet",
      restoreDesc: "No saved settings backups are available yet.",
      restoreDisabled: true,
    };
  };

  const promptRollbackConfirm = () => {
    if (!window.DesktopShell || typeof window.DesktopShell.getRollbackInfo !== "function") return;
    const info = window.DesktopShell.getRollbackInfo();
    if (!info || !info.canRollback || info.busy) {
      toast("No previous version backup is available to roll back to.");
      return;
    }
    const curTag = `v${info.runningVersion}`;
    const prevTag = `v${info.previousVersion}`;
    const elevationNote = info.needsElevation
      ? " Because this is a system install, Linux will show a graphical administrator password prompt."
      : "";
    const title = info.isRecoveryBoot
      ? `Make Previous Version (${prevTag}) Permanent?`
      : `Roll Back to Previous Version (${prevTag})?`;
    const body = info.isRecoveryBoot
      ? `BuildSlateDE started in recovery mode using ${curTag}. Confirm to permanently swap ${info.installDir || "/opt/buildslate-de"} back to ${prevTag} and restart the shell.${elevationNote} Your settings in ~/.config will not be touched.`
      : `Swap ${info.installLabel} from ${curTag} back to ${prevTag} and restart BuildSlateDE.${elevationNote} Your settings in ~/.config will not be touched.`;
    confirmAction({
      title,
      body,
      confirmLabel: `Roll Back to ${prevTag}`,
      cancelLabel: "Cancel (B)",
      tone: "danger",
      onConfirm: () => {
        window.DesktopShell.runRollback();
      },
    });
  };

  const promptRestoreBackupConfirm = () => {
    if (!window.DesktopShell || typeof window.DesktopShell.getSelectedBackup !== "function") return;
    const sel = window.DesktopShell.getSelectedBackup();
    const bk = getSettingsBackupUi();
    if (!sel || bk.restoreDisabled) {
      toast("No settings backup is available to restore.");
      return;
    }
    confirmAction({
      title: "Restore Settings Backup?",
      body: `Restore "${sel.label}" into ~/.config/buildslate-de/config.json and reload BuildSlateDE? A Pre-Restore backup of your current settings will be saved automatically first so you can undo this if needed.`,
      confirmLabel: "Restore Backup",
      cancelLabel: "Cancel (B)",
      tone: "danger",
      onConfirm: () => {
        window.DesktopShell.runRestoreBackup(sel.id);
      },
    });
  };

  const promptUnverifiedUpdateConfirm = (st) => {
    const targetVer = String((st && st.latestVersion) || "this release");
    const fp = String((st && st.computedSha256) || "");
    const fpNote = fp ? ` Downloaded archive SHA-256: ${fp}.` : "";
    confirmAction({
      title: "No SHA-256 Checksum Found",
      body: `Release ${targetVer} does not include a SHA-256 checksum file, so BuildSlateDE stopped before installing as administrator.${fpNote} Only continue if you trust this older release.`,
      confirmLabel: "Install Without Checksum",
      cancelLabel: "Cancel (Recommended)",
      tone: "danger",
      onConfirm: () => {
        if (window.DesktopShell && typeof window.DesktopShell.launchUpdate === "function") {
          window.DesktopShell.launchUpdate({
            allowUnverified: true,
            confirmedSha256: fp,
            assetUrl: (st && st.assetUrl) || "",
            checksumUrl: (st && st.checksumUrl) || "",
            latestVersion: targetVer,
          });
        }
      },
    });
  };

  const SETTINGS = [
    /* --- Native Linux Desktop Environment --- */
    {
      group: "desktop",
      label: "System Update",
      getLabel: () => getSettingsUpdateUi().label,
      desc: "Check for new BuildSlateDE releases on GitHub and install SHA-256 verified updates automatically",
      getDesc: () => getSettingsUpdateUi().desc,
      getProgressPct: () => getSettingsUpdateUi().progressPct,
      getProgressLabel: () => getSettingsUpdateUi().progressLabel,
      action: true,
      getActionVariant: () => getSettingsUpdateUi().actionVariant,
      isActionDisabled: () => getSettingsUpdateUi().disabled,
      getActionLabel: () => getSettingsUpdateUi().actionLabel,
      run: () => {
        if (!window.DesktopShell) return;
        const u = getSettingsUpdateUi();
        if (u.disabled) return;
        if (u.mode === "cancel") window.DesktopShell.cancelUpdate();
        else if (u.mode === "confirm_unverified") promptUnverifiedUpdateConfirm(u.updateStatus);
        else if (u.mode === "install") window.DesktopShell.launchUpdate();
        else window.DesktopShell.checkUpdates();
      },
    },
    {
      group: "desktop",
      label: "Installed & Previous Version",
      getLabel: () => getSettingsRollbackUi().versionLabel,
      desc: "Shows your currently installed BuildSlateDE version and any saved previous version available for rollback",
      getDesc: () => getSettingsRollbackUi().versionDesc,
      readonly: true,
      getReadonlyLabel: () => getSettingsRollbackUi().versionReadonly,
    },
    {
      group: "desktop",
      label: "Roll Back to Previous Version",
      getLabel: () => getSettingsRollbackUi().label,
      desc: "Swap back to the previously installed BuildSlateDE version without touching your settings",
      getDesc: () => getSettingsRollbackUi().desc,
      action: true,
      getActionVariant: () => getSettingsRollbackUi().actionVariant,
      isActionDisabled: () => getSettingsRollbackUi().disabled,
      getActionLabel: () => getSettingsRollbackUi().actionLabel,
      run: () => {
        const rb = getSettingsRollbackUi();
        if (rb.disabled) return;
        promptRollbackConfirm();
      },
    },
    {
      group: "desktop",
      label: "Switch to New Native Version",
      desc: "Currently running: Web Shell. Switch to the native BuildSlateOS Qt6/QML home shell and Quick Guide bar",
      getDesc: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        if (info && info.lastError) return `Currently running: Web Shell. Last native error: ${info.lastError}`;
        if (info && info.canSwitchToNative === false) {
          return info.nativeEntryExists === false
            ? "Currently running: Web Shell. Native shell files are not installed yet."
            : "Currently running: Web Shell. PySide6 is not installed yet — run System Update to install it automatically.";
        }
        return "Currently running: Web Shell. Switch to the native BuildSlateOS Qt6/QML home shell and Quick Guide bar";
      },
      action: true,
      getActionVariant: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        return (info && info.canSwitchToNative === false) ? "default" : "ready";
      },
      isActionDisabled: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        return Boolean(info && info.canSwitchToNative === false);
      },
      getActionLabel: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        if (info && info.canSwitchToNative === false) return "Native Unavailable";
        if (info && info.lastError) return "Retry Native Shell";
        return "Switch to Native Shell";
      },
      run: () => {
        if (window.DesktopShell && typeof window.DesktopShell.switchUiMode === "function") {
          window.DesktopShell.switchUiMode("native", true);
        }
      },
    },
    {
      group: "desktop",
      label: "Force Native Shell on Boot",
      desc: "Always boot into the native Qt6/QML shell and retry instead of silently falling back to Web Shell",
      getDesc: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        return (info && info.forceNative)
          ? "ON — BuildSlateDE will boot straight into Native Shell and show a Retry / Open Web Shell prompt if it crashes."
          : "OFF — BuildSlateDE will automatically fall back to Web Shell if Native Shell crashes on startup.";
      },
      action: true,
      getActionVariant: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        return (info && info.forceNative) ? "ready" : "default";
      },
      getActionLabel: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
          ? window.DesktopShell.getUiModeInfo()
          : null;
        return (info && info.forceNative) ? "On (Tap to Turn Off)" : "Off (Tap to Force)";
      },
      run: () => {
        if (!window.DesktopShell || typeof window.DesktopShell.setForceNative !== "function") return;
        const info = window.DesktopShell.getUiModeInfo && window.DesktopShell.getUiModeInfo();
        const nextVal = !(info && info.forceNative);
        window.DesktopShell.setForceNative(nextVal, false);
      },
    },
    {
      group: "desktop",
      label: "Settings Folder & Backups",
      desc: "All settings live in ~/.config/buildslate-de/ with rotating automatic backups before saves",
      getDesc: () => getSettingsBackupUi().statusDesc,
      readonly: true,
      getReadonlyLabel: () => getSettingsBackupUi().statusReadonly,
    },
    {
      group: "desktop",
      label: "Save Settings Backup Now",
      desc: "Save a manual checkpoint of your current theme, layout, and library settings",
      action: true,
      isActionDisabled: () => getSettingsBackupUi().createDisabled,
      getActionLabel: () => getSettingsBackupUi().createLabel,
      run: () => {
        if (window.DesktopShell && !getSettingsBackupUi().createDisabled) {
          window.DesktopShell.createConfigBackup();
        }
      },
    },
    {
      group: "desktop",
      label: "Choose Settings Backup",
      desc: "Press A then Left/Right to pick which automatic or manual settings backup to restore",
      getOptions: () => (window.DesktopShell && typeof window.DesktopShell.getBackupOptions === "function")
        ? window.DesktopShell.getBackupOptions()
        : [{ value: "", label: "No backups saved yet" }],
      getIndex: () => (window.DesktopShell && typeof window.DesktopShell.getSelectedBackupIndex === "function")
        ? window.DesktopShell.getSelectedBackupIndex()
        : 0,
      setIndex: (idx) => {
        if (window.DesktopShell && typeof window.DesktopShell.setSelectedBackupIndex === "function") {
          window.DesktopShell.setSelectedBackupIndex(idx);
        }
      },
    },
    {
      group: "desktop",
      label: "Restore Settings Backup",
      desc: "Restore the selected settings backup and reload BuildSlateDE",
      getDesc: () => getSettingsBackupUi().restoreDesc,
      action: true,
      isActionDisabled: () => getSettingsBackupUi().restoreDisabled,
      getActionLabel: () => getSettingsBackupUi().restoreLabel,
      run: () => {
        if (getSettingsBackupUi().restoreDisabled) return;
        promptRestoreBackupConfirm();
      },
    },
    {
      group: "desktop",
      label: "Session Token & Secret Files",
      getLabel: () => getSettingsSecurityUi().label,
      desc: "Shows local API token lock and owner-only (600) secret file permission status",
      getDesc: () => getSettingsSecurityUi().desc,
      readonly: true,
      getReadonlyLabel: () => getSettingsSecurityUi().readonly,
    },
    {
      group: "desktop",
      label: "Desktop Control Center",
      desc: "Open the native Linux Desktop Control Center for Wayland/X11 session, displays, Wi-Fi, Bluetooth, audio, storage, and power",
      action: true,
      getActionLabel: () => "Open Control Center",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("session"); },
    },
    {
      group: "desktop",
      label: "Displays, Refresh Rate & HDR",
      desc: "Configure monitors, resolution, refresh rate, HiDPI scaling, HDR, VRR, Night Light, and brightness",
      action: true,
      getActionLabel: () => "Displays",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("displays"); },
    },
    {
      group: "desktop",
      label: "Wi-Fi & Network Manager",
      desc: "Scan wireless networks, connect with WPA passphrase, inspect IP addresses, and toggle Wi-Fi",
      action: true,
      getActionLabel: () => "Wi-Fi & Network",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("network"); },
    },
    {
      group: "desktop",
      label: "Bluetooth Controllers & Audio",
      desc: "Pair, connect, disconnect, and forget wireless gamepads, headsets, and keyboards",
      action: true,
      getActionLabel: () => "Bluetooth",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("bluetooth"); },
    },
    {
      group: "desktop",
      label: "Audio Output & Microphone Devices",
      desc: "Switch default PipeWire / PulseAudio speakers, HDMI/DisplayPort audio, and microphones",
      action: true,
      getActionLabel: () => "Audio Devices",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("audio"); },
    },
    {
      group: "desktop",
      label: "Storage, Drives & Safe Eject",
      desc: "Inspect NVMe/SSD/USB free space, browse files directly, or safely eject removable media",
      action: true,
      getActionLabel: () => "Storage & Drives",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("storage"); },
    },
    {
      group: "desktop",
      label: "Power Profile & Lock Screen PIN",
      desc: "Switch Linux power profile (Performance / Balanced / Power Saver) and configure Lock Screen PIN",
      action: true,
      getActionLabel: () => "Power & Security",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.open("power"); },
    },
    {
      group: "desktop",
      label: "Open Windows Overview (Alt+Tab)",
      desc: "Focus, tile left/right, maximize, or close open Wayland/X11 application windows",
      action: true,
      getActionLabel: () => "Window Overview",
      run: () => { closeSettings(); window.DesktopShell && window.DesktopShell.openWindows(); },
    },
    {
      group: "desktop",
      label: "Lock Desktop Session",
      desc: "Engage the BuildSlateDE Lock Screen immediately (Ctrl+Alt+L)",
      action: true,
      getActionLabel: () => "Lock Now",
      run: () => { closeSettings(); executePowerAction("lock", true); },
    },

    /* --- Controls & Controller Mapping --- */
    {
      group: "controls",
      label: "Controller Input Service — Self-Check",
      getDesc: () => getInputServiceSettingsDesc(),
      action: true,
      getActionLabel: () => {
        if (isInputServiceActive()) {
          if (!inputServiceState.mouseAvailable) return "Mouse Fallback · Check";
          if (inputSelfCheckReport && inputSelfCheckReport.status !== "ok") return "Needs Fix · Check";
          return "Running · Self-Check";
        }
        return "Fallback · Self-Check";
      },
      run: () => { openInputSelfCheckModal(); },
    },
    {
      group: "controls",
      label: "Controller Tester & Input Mapper",
      getDesc: () => (
        isInputServiceActive()
          ? `Input service: Running — inspect live buildslate-input events & rebind buttons (saved to ${inputServiceState.mappingsDir}/<vid>_<pid>.json)`
          : "Input service: Not running (using fallback) — inspect live signals & rebind buttons (open Self-Check above to enable buildslate-input)"
      ),
      action: true,
      getActionLabel: () => "Open Tester",
      run: () => {
        window.ControllerTester.open({
          getUi: () => ui,
          onSave: () => scheduleSave(),
          onClose: () => {
            if (zone === "settings") renderActiveSettings();
          },
        });
      },
    },
    {
      group: "controls",
      label: "Auto-Map Controller (Guided Wizard)",
      desc: "Step-by-step calibration for DInput, 3rd-party controllers, triggers, D-Pad & L4/R4 back paddles",
      action: true,
      getActionLabel: () => "Auto-Map",
      run: () => {
        window.ControllerTester.open({
          getUi: () => ui,
          onSave: () => scheduleSave(),
          startWizard: true,
          onClose: () => {
            if (zone === "settings") renderActiveSettings();
          },
        });
      },
    },
    {
      group: "controls",
      label: "D-Pad navigation",
      desc: "Enable D-Pad directional movement alongside the left analog stick",
      getOptions: () => [
        { value: true, label: "On (D-Pad + Stick)" },
        { value: false, label: "Off (Stick Only)" },
      ],
      getIndex: () => (ui.gamepad && ui.gamepad.dpadEnabled === false ? 1 : 0),
      setIndex: (idx) => {
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        ui.gamepad.dpadEnabled = idx === 0;
      },
    },
    {
      group: "controls",
      label: "Hold Select to exit",
      desc: "Hold Select for 2.5 seconds to close a launched app or game back to Home",
      getOptions: () => [
        { value: "apps", label: "Apps only" },
        { value: "all", label: "Both Games & Apps" },
      ],
      getIndex: () => (ui.selectHoldExitMode === "all" ? 1 : 0),
      setIndex: (idx) => { ui.selectHoldExitMode = idx === 1 ? "all" : "apps"; },
    },
    {
      group: "controls",
      label: "In-app controller bridge",
      desc: "Send D-Pad/Stick arrows, A/B Enter/Esc, and Right Stick cursor while using apps like YouTube",
      getOptions: () => [
        { value: true, label: "Auto (Apps: Keys + Cursor)" },
        { value: false, label: "Off (Native Only)" },
      ],
      getIndex: () => (ui.gamepad && ui.gamepad.appInputBridge === false ? 1 : 0),
      setIndex: (idx) => {
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        ui.gamepad.appInputBridge = idx === 0;
      },
    },
    {
      group: "controls",
      label: "Back-paddle mouse mode activation",
      desc: "How back-paddle virtual mouse & scroll engages (Right Stick = cursor, A/LT = click)",
      getOptions: () => [
        { value: "hold", label: "Hold Back Paddle" },
        { value: "toggle", label: "Paddle Toggle Switch" },
        { value: "modifier", label: "Select + Stick Modifier" },
      ],
      getIndex: () => {
        const m = ui.gamepad && ui.gamepad.backPaddleMode;
        return m === "toggle" ? 1 : (m === "modifier" ? 2 : 0);
      },
      setIndex: (idx) => {
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        ui.gamepad.backPaddleMode = idx === 1 ? "toggle" : (idx === 2 ? "modifier" : "hold");
      },
    },
    {
      group: "controls",
      label: "Virtual cursor speed",
      desc: "Pointer speed multiplier when Right-Stick virtual mouse mode is active",
      getOptions: () => CURSOR_SPEED_OPTIONS,
      getIndex: () => {
        const cur = Number(ui.gamepad && ui.gamepad.cursorSpeed) || 1.0;
        const k = CURSOR_SPEED_OPTIONS.findIndex((o) => Math.abs(o.value - cur) < 0.08);
        return k < 0 ? 2 : k;
      },
      setIndex: (idx) => {
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        ui.gamepad.cursorSpeed = (CURSOR_SPEED_OPTIONS[idx] || CURSOR_SPEED_OPTIONS[2]).value;
      },
    },
    {
      group: "controls",
      oskShortcutKey: "sortCards",
      label: "Sort Tab Cards Button",
      desc: "Cycle card order (Recent, Alphabetical, Date Added, Size on Disk) on every tab except Recent",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "sortCards") return "Press button…";
        const pad = getFirstActivePad();
        const eff = resolveEffectiveMapForPad(pad, ui.gamepad);
        const spec = eff.sortCards !== undefined ? eff.sortCards : 11;
        return formatOskBindingLabel(spec, pad);
      },
      run: () => startOskShortcutListen("sortCards"),
    },
    {
      group: "controls",
      sectionHeader: "On-Screen Keyboard Shortcuts",
      oskShortcutKey: "shift",
      label: "OSK: Shift / Caps Lock (Double-Tap)",
      desc: "Single press toggles Shift for 1 letter; double-tap locks CAPS LOCK until pressed again",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "shift") return "Press button…";
        const pad = getFirstActivePad();
        return formatOskBindingLabel(resolveEffectiveOskMapForPad(pad, ui.gamepad).shift, pad);
      },
      run: () => startOskShortcutListen("shift"),
    },
    {
      group: "controls",
      oskShortcutKey: "backspace",
      label: "OSK: Backspace",
      desc: "Controller button that deletes the last character while the On-Screen Keyboard is open",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "backspace") return "Press button…";
        const pad = getFirstActivePad();
        return formatOskBindingLabel(resolveEffectiveOskMapForPad(pad, ui.gamepad).backspace, pad);
      },
      run: () => startOskShortcutListen("backspace"),
    },
    {
      group: "controls",
      oskShortcutKey: "space",
      label: "OSK: Space",
      desc: "Controller button that inserts a space while typing on the On-Screen Keyboard",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "space") return "Press button…";
        const pad = getFirstActivePad();
        return formatOskBindingLabel(resolveEffectiveOskMapForPad(pad, ui.gamepad).space, pad);
      },
      run: () => startOskShortcutListen("space"),
    },
    {
      group: "controls",
      oskShortcutKey: "enter",
      label: "OSK: Enter / Done",
      desc: "Controller button that submits the text input and closes the On-Screen Keyboard",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "enter") return "Press button…";
        const pad = getFirstActivePad();
        return formatOskBindingLabel(resolveEffectiveOskMapForPad(pad, ui.gamepad).enter, pad);
      },
      run: () => startOskShortcutListen("enter"),
    },
    {
      group: "controls",
      oskShortcutKey: "clear",
      label: "OSK: Clear All Text",
      desc: "Controller button that clears the entire input field inside the On-Screen Keyboard",
      action: true,
      getActionLabel: () => {
        if (oskListenKey === "clear") return "Press button…";
        const pad = getFirstActivePad();
        return formatOskBindingLabel(resolveEffectiveOskMapForPad(pad, ui.gamepad).clear, pad);
      },
      run: () => startOskShortcutListen("clear"),
    },

    /* --- Display & Appearance --- */
    {
      group: "display",
      label: "UI Scale",
      desc: "Adjust overall size of menus, top bar, dock, and cards (Auto shrinks cleanly on compact & scaled displays)",
      getOptions: () => [
        { value: "auto", label: `Auto (${Math.round(computeUiScaleValue() * 100)}%)` },
        { value: "0.65", label: "65% (Tiny)" },
        { value: "0.70", label: "70% (Small)" },
        { value: "0.75", label: "75% (Compact)" },
        { value: "0.80", label: "80%" },
        { value: "0.85", label: "85% (Balanced)" },
        { value: "0.90", label: "90%" },
        { value: "1.00", label: "100% (Large)" },
        { value: "1.10", label: "110% (TV / XL)" },
      ],
      getIndex: () => {
        const cur = String(ui.uiScale || "auto");
        const vals = ["auto", "0.65", "0.70", "0.75", "0.80", "0.85", "0.90", "1.00", "1.10"];
        const k = vals.indexOf(cur);
        return k >= 0 ? k : 0;
      },
      setIndex: (idx) => {
        const vals = ["auto", "0.65", "0.70", "0.75", "0.80", "0.85", "0.90", "1.00", "1.10"];
        ui.uiScale = vals[idx] || "auto";
        applyStyles();
        positionTracks();
      },
    },
    {
      group: "display",
      label: "Theme",
      desc: "Color palette and surface contrast across the launcher",
      getOptions: () => THEMES.map((t) => ({ value: t, label: THEME_LABELS[t] || t })),
      getIndex: () => Math.max(0, THEMES.indexOf(ui.theme)),
      setIndex: (idx) => { ui.theme = THEMES[idx] || "dark"; applyStyles(); },
    },
    {
      group: "display",
      presetTwoTone: true,
      label: "2-Tone Color Preset",
      desc: "Pair primary accent and secondary highlight colors across focus borders, meters, and UI highlights",
      getOptions: () => {
        const curA = String(ui.accentColor || "#6ee7ff").toLowerCase();
        const curH = String(ui.highlightColor || "#a855f7").toLowerCase();
        const opts = TWO_TONE_PRESETS.map((p) => ({ value: p.id, label: p.label }));
        const matched = TWO_TONE_PRESETS.some((p) => p.accent === curA && p.highlight === curH);
        if (!matched) opts.push({ value: "custom", label: "Custom Dual (" + curA.toUpperCase() + " + " + curH.toUpperCase() + ")" });
        return opts;
      },
      getIndex: () => {
        const curA = String(ui.accentColor || "#6ee7ff").toLowerCase();
        const curH = String(ui.highlightColor || "#a855f7").toLowerCase();
        const k = TWO_TONE_PRESETS.findIndex((p) => p.accent === curA && p.highlight === curH);
        return k >= 0 ? k : TWO_TONE_PRESETS.length;
      },
      setIndex: (idx) => {
        const p = TWO_TONE_PRESETS[idx];
        if (!p) return;
        ui.accentColor = p.accent;
        ui.highlightColor = p.highlight;
        applyStyles();
      },
    },
    {
      group: "display",
      colorKey: "accentColor",
      label: "Primary Accent Color",
      desc: "Primary focus outline, active buttons, and left side of 2-tone gradients",
      getOptions: () => {
        const cur = String(ui.accentColor || "#6ee7ff").toLowerCase();
        const opts = ACCENT_COLOR_CHOICES.slice();
        if (!opts.some((o) => o.value.toLowerCase() === cur)) opts.push({ value: cur, label: cur.toUpperCase() });
        return opts;
      },
      getIndex: () => {
        const cur = String(ui.accentColor || "#6ee7ff").toLowerCase();
        const k = ACCENT_COLOR_CHOICES.findIndex((o) => o.value.toLowerCase() === cur);
        return k >= 0 ? k : ACCENT_COLOR_CHOICES.length;
      },
      setIndex: (idx) => {
        const cur = String(ui.accentColor || "#6ee7ff").toLowerCase();
        const opts = ACCENT_COLOR_CHOICES.slice();
        if (!opts.some((o) => o.value.toLowerCase() === cur)) opts.push({ value: cur, label: cur.toUpperCase() });
        const pick = opts[idx] || opts[0];
        if (pick) { ui.accentColor = pick.value; applyStyles(); }
      },
    },
    {
      group: "display",
      colorKey: "highlightColor",
      label: "Secondary Highlight Color",
      desc: "Secondary gradient highlight for Play CTA, focus rings, OSD meters, and Neon Glow",
      getOptions: () => {
        const cur = String(ui.highlightColor || "#a855f7").toLowerCase();
        const opts = HIGHLIGHT_COLOR_CHOICES.slice();
        if (!opts.some((o) => o.value.toLowerCase() === cur)) opts.push({ value: cur, label: cur.toUpperCase() });
        return opts;
      },
      getIndex: () => {
        const cur = String(ui.highlightColor || "#a855f7").toLowerCase();
        const k = HIGHLIGHT_COLOR_CHOICES.findIndex((o) => o.value.toLowerCase() === cur);
        return k >= 0 ? k : HIGHLIGHT_COLOR_CHOICES.length;
      },
      setIndex: (idx) => {
        const cur = String(ui.highlightColor || "#a855f7").toLowerCase();
        const opts = HIGHLIGHT_COLOR_CHOICES.slice();
        if (!opts.some((o) => o.value.toLowerCase() === cur)) opts.push({ value: cur, label: cur.toUpperCase() });
        const pick = opts[idx] || opts[0];
        if (pick) { ui.highlightColor = pick.value; applyStyles(); }
      },
    },
    {
      group: "display",
      label: "Splash style",
      desc: "Startup visual played on login (supports custom Steam startup movies)",
      getOptions: () => SPLASH_STYLES.map((s) => ({ value: s, label: SPLASH_LABELS[s] || s })),
      getIndex: () => Math.max(0, SPLASH_STYLES.indexOf(ui.splashStyle)),
      setIndex: (idx) => { ui.splashStyle = SPLASH_STYLES[idx] || "shuffle"; },
    },
    {
      group: "display",
      label: "Splash greetings",
      desc: "Show a different greeting (formal, funny, weird, normal) on every login",
      getOptions: () => [
        { value: "random", label: "Dynamic (Varied)" },
        { value: "classic", label: "Classic (Launcher)" },
      ],
      getIndex: () => (ui.splashGreetingMode === "classic" ? 1 : 0),
      setIndex: (idx) => { ui.splashGreetingMode = idx === 1 ? "classic" : "random"; },
    },
    {
      group: "display",
      label: "Upload startup movie / intro",
      desc: "Import a Steam or custom .webm, .mp4, or .gif file as your splash screen",
      action: true,
      getActionLabel: () => customSplashVideoLabel(),
      run: () => triggerSplashVideoUpload(),
    },
    {
      group: "display",
      label: "Browse local / Steam startup movie",
      desc: "Pick a startup video from your PC, USB drive, or Steam movies folder",
      action: true,
      getActionLabel: () => "Browse…",
      run: () => browseSplashVideo(),
    },
    {
      group: "display",
      label: "Clear custom startup movie",
      desc: "Remove imported splash video and revert to built-in animations",
      action: true,
      getActionLabel: () => "Clear",
      run: () => {
        ui.splashVideoPath = "";
        ui.splashVideoData = "";
        ui.splashVideoName = "";
        if (ui.splashStyle === "video") ui.splashStyle = "shuffle";
        toast("Cleared custom startup movie");
      },
    },
    {
      group: "display",
      isCardAnimSetting: true,
      label: "Card open animation",
      desc: "Transition effect when opening game or app details",
      getOptions: () => CARD_ANIMS.map((c) => ({ value: c.id, label: c.label })),
      getIndex: () => Math.max(0, CARD_ANIMS.findIndex((c) => c.id === (ui.cardOpenAnim || "zoom"))),
      setIndex: (idx) => { ui.cardOpenAnim = (CARD_ANIMS[idx] || CARD_ANIMS[0]).id; },
    },
    {
      group: "display",
      isCardAnimSetting: true,
      label: "Card animation intensity",
      desc: "Scale motion distance, overshoot, 3D angle, and neon spread of card open/close animations",
      getOptions: () => CARD_INTENSITY_OPTIONS,
      getIndex: () => {
        const cur = Number(ui.cardAnimIntensity) || 1.0;
        const k = CARD_INTENSITY_OPTIONS.findIndex((o) => Math.abs(o.value - cur) < 0.08);
        return k < 0 ? 2 : k;
      },
      setIndex: (idx) => {
        ui.cardAnimIntensity = (CARD_INTENSITY_OPTIONS[idx] || CARD_INTENSITY_OPTIONS[2]).value;
      },
    },
    {
      group: "display",
      label: "Home shelf animated video",
      desc: "Play animated artwork only on the focused card or all cards",
      getOptions: () => [
        { value: "focused", label: "Focused card only" },
        { value: "all", label: "All visible cards" },
      ],
      getIndex: () => (ui.homeShelfAnim === "all" ? 1 : 0),
      setIndex: (idx) => { ui.homeShelfAnim = idx === 1 ? "all" : "focused"; renderShelves(); },
    },
    {
      group: "display",
      label: "Playtime under cards",
      desc: "Choose when total playtime is shown beneath shelf cards",
      getOptions: () => [
        { value: "hidden", label: "Hidden" },
        { value: "focused", label: "Focused card only" },
        { value: "all", label: "All cards" },
      ],
      getIndex: () => {
        const cur = ui.playtimeOnCards || "focused";
        return cur === "hidden" ? 0 : (cur === "all" ? 2 : 1);
      },
      setIndex: (idx) => {
        ui.playtimeOnCards = idx === 0 ? "hidden" : (idx === 2 ? "all" : "focused");
        renderShelves();
      },
    },
    {
      group: "display",
      label: "Background video",
      desc: "Play game trailers in the backdrop while browsing",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.background.enableGameVideo ? 1 : 0),
      setIndex: (idx) => { ui.background.enableGameVideo = idx === 1; applyMedia(mediaItem, true); },
    },

    /* --- Audio & Sound Effects --- */
    {
      group: "audio",
      label: "Splash startup sound",
      desc: "Toggle the retro console boot chord progression on or off",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.splashSoundEnabled !== false ? 1 : 0),
      setIndex: (idx) => {
        ui.splashSoundEnabled = idx === 1;
        if (ui.splashSoundEnabled) window.LauncherAudio.previewSplashSound(ui.splashSoundPreset, ui);
        window.LauncherAudio.showAudioOsd("Boot Sound", ui.splashSoundEnabled ? "On" : "Off", ui.splashSoundEnabled ? 1 : 0, ui.audio, false);
      },
    },
    {
      group: "audio",
      label: "Splash sound style",
      desc: "Choose from 32 console boot chimes, Randomize at Launch, or a custom file",
      getOptions: () => window.LauncherAudio.SPLASH_SOUND_PRESETS.map((p) => ({ value: p.id, label: p.label })),
      getIndex: () => {
        const list = window.LauncherAudio.SPLASH_SOUND_PRESETS;
        const k = list.findIndex((p) => p.id === (ui.splashSoundPreset || "ps1"));
        return k < 0 ? 0 : k;
      },
      setIndex: (idx) => {
        const list = window.LauncherAudio.SPLASH_SOUND_PRESETS;
        const next = list[idx] || list[0];
        ui.splashSoundPreset = next.id;
        ui.splashSoundEnabled = true;
        window.LauncherAudio.previewSplashSound(next.id, ui);
        window.LauncherAudio.showAudioOsd("Splash Jingle", next.label, undefined, ui.audio, false);
      },
    },
    {
      group: "audio",
      label: "Configure enabled jingles",
      desc: "Toggle which of the 32 console boot jingles can play when Randomize at Launch is active",
      action: true,
      getActionLabel: () => {
        const total = window.LauncherAudio.CONSOLE_JINGLE_IDS.length;
        const pool = Array.isArray(ui.splashSoundEnabledJingles)
          ? ui.splashSoundEnabledJingles
          : window.LauncherAudio.CONSOLE_JINGLE_IDS;
        return pool.length + "/" + total + " Enabled";
      },
      run: () => openJinglesModal(),
    },
    {
      group: "audio",
      label: "Upload splash startup sound",
      desc: "Import a custom .mp3, .wav, or .ogg file for login startup audio",
      action: true,
      getActionLabel: () => customSplashSoundLabel(),
      run: () => triggerSplashSoundUpload(),
    },
    {
      group: "audio",
      label: "Browse local splash sound",
      desc: "Pick a custom startup sound file from your PC or external drive",
      action: true,
      getActionLabel: () => "Browse…",
      run: () => browseSplashSound(),
    },
    {
      group: "audio",
      label: "Music",
      desc: "Master toggle for background theme music",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.audio.enableMusic ? 1 : 0),
      setIndex: (idx) => {
        ui.audio.enableMusic = idx === 1;
        applyMedia(mediaItem, true);
        window.LauncherAudio.showAudioOsd("Theme Music", ui.audio.enableMusic ? "On" : "Off", ui.audio.enableMusic ? 1 : 0, ui.audio, true);
      },
    },
    {
      group: "audio",
      label: "Card music fade-in",
      desc: "Smooth volume fade-in when switching to a card with theme music",
      getOptions: () => FADE_IN_OPTIONS,
      getIndex: () => {
        const cur = typeof ui.audio.musicFadeInSeconds === "number" ? ui.audio.musicFadeInSeconds : 0.5;
        const k = FADE_IN_OPTIONS.findIndex((o) => Math.abs(o.value - cur) < 0.05);
        return k < 0 ? 1 : k;
      },
      setIndex: (idx) => {
        ui.audio.musicFadeInSeconds = (FADE_IN_OPTIONS[idx] || FADE_IN_OPTIONS[1]).value;
      },
    },
    {
      group: "audio",
      label: "Auto-fetch theme music",
      desc: "Automatically look up soundtracks for games without custom audio",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.audio.autoThemeMusic !== false ? 1 : 0),
      setIndex: (idx) => { ui.audio.autoThemeMusic = idx === 1; applyMedia(mediaItem, true); },
    },
    {
      group: "audio",
      label: "Permanent theme mute",
      desc: "Keep per-game theme mutes locked across sessions",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.permanentThemeMute ? 1 : 0),
      setIndex: (idx) => { ui.permanentThemeMute = idx === 1; },
    },
    {
      group: "audio",
      label: "UI navigation sounds",
      desc: "Play subtle audio feedback on controller and menu navigation",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.audio.enableSfx ? 1 : 0),
      setIndex: (idx) => {
        ui.audio.enableSfx = idx === 1;
        if (ui.audio.enableSfx) window.LauncherAudio.playSfx("move", ui.audio);
        window.LauncherAudio.showAudioOsd("UI Sounds", ui.audio.enableSfx ? "On" : "Off", ui.audio.enableSfx ? 1 : 0, ui.audio, false);
      },
    },
    {
      group: "audio",
      label: "Sound pack",
      desc: "Built-in or custom synthesized UI sound profile",
      getOptions: () => window.LauncherAudio.SFX_PRESETS.map((p) => ({ value: p.id, label: p.label })),
      getIndex: () => {
        const list = window.LauncherAudio.SFX_PRESETS;
        const k = list.findIndex((p) => p.id === (ui.audio.sfxPreset || "glass"));
        return k < 0 ? 0 : k;
      },
      setIndex: (idx) => {
        const list = window.LauncherAudio.SFX_PRESETS;
        const next = list[idx] || list[0];
        ui.audio.sfxPreset = next.id;
        ui.audio.enableSfx = true;
        window.LauncherAudio.playSfx("move", ui.audio);
        window.LauncherAudio.showAudioOsd("Sound Pack", next.label, undefined, ui.audio, false);
      },
    },
    {
      group: "audio",
      label: "Import Move sound",
      desc: "Choose a custom audio clip for navigation movement",
      action: true,
      getActionLabel: () => customSoundLabel("move"),
      run: () => triggerCustomSoundImport("move"),
    },
    {
      group: "audio",
      label: "Import Confirm sound",
      desc: "Choose a custom audio clip for confirming selections",
      action: true,
      getActionLabel: () => customSoundLabel("confirm"),
      run: () => triggerCustomSoundImport("confirm"),
    },
    {
      group: "audio",
      label: "Import Back sound",
      desc: "Choose a custom audio clip for backing out of menus",
      action: true,
      getActionLabel: () => customSoundLabel("back"),
      run: () => triggerCustomSoundImport("back"),
    },
    {
      group: "audio",
      label: "Reset custom sounds",
      desc: "Clear imported sound clips and restore built-in audio",
      action: true,
      getActionLabel: () => "Reset",
      run: () => {
        ["Move", "Confirm", "Back"].forEach((cap) => {
          ui.audio["sfx" + cap + "Data"] = "";
          ui.audio["sfx" + cap + "Name"] = "";
          ui.audio["sfx" + cap + "Path"] = "";
        });
        ui.splashSoundData = "";
        ui.splashSoundName = "";
        ui.splashSoundPath = "";
        if (ui.audio.sfxPreset === "custom") ui.audio.sfxPreset = "glass";
        if (ui.splashSoundPreset === "custom") ui.splashSoundPreset = "ps1";
        toast("Reset to built-in sounds");
      },
    },

    /* --- Dock & Layout --- */
    {
      group: "layout",
      label: "Hold A on apps to open card",
      desc: "On: press A to launch apps and hold A to open card; Off: apps & games both open card",
      getOptions: () => [
        { value: false, label: "Off (Same as Games)" },
        { value: true, label: "On (Hold for Card)" },
      ],
      getIndex: () => (ui.holdAppToOpenCard ? 1 : 0),
      setIndex: (idx) => { ui.holdAppToOpenCard = idx === 1; },
    },
    {
      group: "layout",
      label: "Hide Favorites in Recent Tab",
      desc: "Keep Starred Favorites out of the Recent tab while keeping them on Games, Apps, and Favorites",
      getOptions: () => [{ value: false, label: "Show Favorites" }, { value: true, label: "Hide in Recent" }],
      getIndex: () => (ui.hideFavoritesInRecent ? 1 : 0),
      setIndex: (idx) => {
        ui.hideFavoritesInRecent = idx === 1;
        renderShelves();
        positionTracks();
        scheduleSave();
        persistUiConfig();
      },
    },
    {
      group: "layout",
      label: "Top Navigation Tabs",
      desc: "Check/uncheck tabs (unchecked move below Hidden Tabs). Tap A to toggle; hold A (~0.4s) to grab & Left/Right to reorder",
      multiToggle: true,
      reorderable: true,
      getItems: () => {
        const ordered = window.LauncherState.getOrderedTopTabs(ui);
        const visList = Array.isArray(ui.topTabsHidden) && ui.topTabsHidden.length === ordered.orderedAll.length
          ? []
          : ordered.orderedAll.filter((t) => !(ui.topTabsHidden || []).includes(t.id));
        const hidList = ordered.hidden || [];
        const items = visList.map((t) => ({ id: t.id, label: t.label }));
        if (hidList.length) {
          items.push({ id: "__sep", sep: true });
          hidList.forEach((t) => items.push({ id: t.id, label: t.label }));
        }
        return items;
      },
      isChecked: (id) => !(Array.isArray(ui.topTabsHidden) && ui.topTabsHidden.includes(id)),
      toggle: (id) => {
        if (!id || id === "__sep") return;
        if (!Array.isArray(ui.topTabsHidden)) ui.topTabsHidden = [];
        const k = ui.topTabsHidden.indexOf(id);
        if (k >= 0) {
          ui.topTabsHidden.splice(k, 1);
          const ordered = window.LauncherState.getOrderedTopTabs(ui);
          const vis = ordered.orderedAll.filter((t) => !ui.topTabsHidden.includes(t.id) && t.id !== id).map((t) => t.id);
          vis.push(id);
          const hid = ordered.orderedAll.filter((t) => ui.topTabsHidden.includes(t.id)).map((t) => t.id);
          ui.topTabsOrder = vis.concat(hid);
        } else {
          if (getVisibleTopTabs().length <= 1) {
            toast("Keep at least one top tab visible");
            return;
          }
          if (sTabGrabId === id) {
            sTabGrabId = null;
            sTabGrabSnapshot = null;
          }
          ui.topTabsHidden.push(id);
          const ordered = window.LauncherState.getOrderedTopTabs(ui);
          const vis = ordered.orderedAll.filter((t) => !ui.topTabsHidden.includes(t.id)).map((t) => t.id);
          const hid = ordered.orderedAll.filter((t) => ui.topTabsHidden.includes(t.id) && t.id !== id).map((t) => t.id);
          hid.push(id);
          ui.topTabsOrder = vis.concat(hid);
        }
        renderTopBar(true);
        renderShelves();
        positionTracks();
        scheduleSave();
        persistUiConfig();
        window.LauncherAudio.playSfx("confirm", ui.audio);
      },
    },
    {
      group: "layout",
      label: "Custom Top Tabs",
      desc: "Create custom top navigation tabs, assign games or apps, or delete existing custom tabs",
      multiToggle: true,
      isActionButtons: true,
      getItems: () => [
        { id: "create_custom_tab", label: "+ Create Tab", primary: true },
        { id: "delete_custom_tab", label: "Delete Custom Tab", danger: true },
      ],
      isChecked: () => false,
      toggle: (id) => {
        if (id === "create_custom_tab") openCustomTabModal(null);
        else if (id === "delete_custom_tab") startDeleteCustomTabFlow();
      },
    },
    {
      group: "library",
      label: "Dock Storefronts & Libraries",
      desc: "Pin individual platform libraries (Steam, GOG, Epic, Amazon, Luna, PS Remote, Steam Link, Xbox Game Pass) to the bottom dock",
      multiToggle: true,
      items: [
        { id: "steam", label: "Steam" },
        { id: "gog", label: "GOG" },
        { id: "epic", label: "Epic" },
        { id: "amazon", label: "Amazon Games" },
        { id: "luna", label: "Amazon Luna" },
        { id: "psremote", label: "PS Remote Play" },
        { id: "steamlink", label: "Steam Link" },
        { id: "xboxgp", label: "Xbox Game Pass" },
      ],
      isChecked: (id) => Array.isArray(ui.dockStorefronts) && ui.dockStorefronts.includes(id),
      toggle: (id) => {
        if (!Array.isArray(ui.dockStorefronts)) ui.dockStorefronts = [];
        const idx = ui.dockStorefronts.indexOf(id);
        if (idx >= 0) ui.dockStorefronts.splice(idx, 1);
        else ui.dockStorefronts.push(id);
        renderDock();
        scheduleSave();
        window.LauncherAudio.playSfx("confirm", ui.audio);
      },
    },
    {
      group: "layout",
      label: "Quick Guide Bar Position",
      desc: "Slide the Quick Guide Bar drawer in from the right or left side of the screen",
      getOptions: () => [
        { value: "right", label: "Right (Default)" },
        { value: "left", label: "Left" },
      ],
      getIndex: () => (ui.guideSide === "left" ? 1 : 0),
      setIndex: (idx) => {
        ui.guideSide = idx === 1 ? "left" : "right";
        applyGuideSide();
      },
    },
    {
      group: "layout",
      label: "Quick Guide Bar Width",
      desc: "Adjust the on-screen width of the Quick Guide Bar drawer (240px–760px)",
      getOptions: () => GUIDE_WIDTH_OPTIONS,
      getIndex: () => {
        const cur = normalizeGuideWidthPx(ui && ui.guideWidth);
        let best = 0;
        let bestDiff = Infinity;
        GUIDE_WIDTH_OPTIONS.forEach((opt, idx) => {
          const diff = Math.abs(opt.value - cur);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = idx;
          }
        });
        return best;
      },
      setIndex: (idx) => {
        const opt = GUIDE_WIDTH_OPTIONS[idx] || GUIDE_WIDTH_OPTIONS[7];
        setGuideWidthSetting(opt.value, { commit: true, immediatePush: true });
      },
    },
    {
      group: "layout",
      label: "Auto-hide empty rows",
      desc: "Hide shelves that have zero matching games under the active tab",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.autoHideEmptyRows ? 1 : 0),
      setIndex: (idx) => { ui.autoHideEmptyRows = idx === 1; renderShelves(); positionTracks(); },
    },
    {
      group: "layout",
      label: "Card menu height",
      desc: "Vertical size of the Game & App Details sheet while keeping card width fixed",
      getOptions: () => CARD_HEIGHT_OPTIONS,
      getIndex: () => {
        const k = CARD_HEIGHT_OPTIONS.findIndex((o) => o.value === (ui.cardDetailsHeight || "tall"));
        return k < 0 ? 2 : k;
      },
      setIndex: (idx) => {
        ui.cardDetailsHeight = (CARD_HEIGHT_OPTIONS[idx] || CARD_HEIGHT_OPTIONS[2]).value;
        if (window.GameDetails && typeof window.GameDetails.refresh === "function") {
          window.GameDetails.refresh();
        }
      },
    },
    {
      group: "layout",
      label: "Max visible cards",
      desc: "Limit the maximum number of cards displayed per shelf row",
      getOptions: () => MAX_VISIBLE_CARDS_OPTIONS,
      getIndex: () => {
        const cur = Number(ui.layout && ui.layout.maxVisibleCards) || 0;
        const k = MAX_VISIBLE_CARDS_OPTIONS.findIndex((o) => o.value === cur);
        return k < 0 ? 0 : k;
      },
      setIndex: (idx) => {
        ui.layout.maxVisibleCards = (MAX_VISIBLE_CARDS_OPTIONS[idx] || MAX_VISIBLE_CARDS_OPTIONS[0]).value;
        colIdx = 0;
        renderShelves();
        positionTracks();
      },
    },

    /* --- Libraries & System --- */
    {
      group: "library",
      label: "Linked Accounts (Steam / GOG / Epic)",
      desc: "Link accounts, sync owned libraries, and manage remote installs",
      action: true,
      getActionLabel: () => "Open Hub",
      run: () => { closeSettings(); openStorefrontModal("steam"); },
    },
    {
      group: "library",
      label: "Show uninstalled games",
      desc: "Display owned but uninstalled Steam, GOG, and Epic titles directly on Home shelves",
      getOptions: () => [
        { value: false, label: "Hide Uninstalled" },
        { value: true, label: "Show Owned" },
      ],
      getIndex: () => (ui.showStorefrontUninstalled ? 1 : 0),
      setIndex: (idx) => {
        ui.showStorefrontUninstalled = idx === 1;
        scheduleSave();
        reloadLibrary(null);
      },
    },
    {
      group: "library",
      label: "Add an App",
      desc: "Install verified apps & emulators or scan installed system software",
      action: true,
      getActionLabel: () => "Open Hub",
      run: () => { closeSettings(); openAddAppModal("discover"); },
    },
    {
      group: "library",
      label: "Add a game shortcut",
      desc: "Browse files to add an external game or app shortcut",
      action: true,
      getActionLabel: () => "Browse",
      run: () => { closeSettings(); startAddFlow(); },
    },
    {
      group: "library",
      label: "Remove an added game",
      desc: "Remove a custom game shortcut from the launcher",
      action: true,
      getActionLabel: () => "Manage",
      run: () => { closeSettings(); startRemoveFlow(); },
    },
    {
      group: "library",
      label: "Hidden Games & Apps",
      desc: "Restore titles previously hidden from your library shelves",
      action: true,
      getActionLabel: () => "Manage",
      run: () => { closeSettings(); startUnhideFlow(); },
    },
    {
      group: "library",
      label: "Prefetch Missing Art & Music",
      desc: "Warm offline artwork & theme audio cache for every library item",
      action: true,
      getActionLabel: () => "Prefetch",
      run: () => { prefetchCacheNow(); },
    },
    {
      group: "library",
      label: "Rescan library",
      desc: "Scan for missing games, artwork, and music not yet cached on device",
      action: true,
      getActionLabel: () => "Rescan",
      run: () => { closeSettings(); rescan(); },
    },
    {
      group: "library",
      label: "Replay splash",
      desc: "Preview the startup splash animation, greeting, and boot jingle",
      action: true,
      getActionLabel: () => "Play",
      run: () => { closeSettings(); runSplash(); },
    },
    {
      group: "library",
      label: "Silent Steam Installer (SteamCMD)",
      desc: "Auto-install Valve's SteamCMD and sign in once so Steam games install silently to your chosen drive with zero pop-ups",
      action: true,
      getActionLabel: () => "Setup",
      run: () => { closeSettings(); openSteamCmdModal(); },
    },
    {
      group: "library",
      label: "Configure Steam Silent Startup",
      desc: "Disable Steam Big Picture on boot and enable Start Minimized (backs up local Steam config files first)",
      action: true,
      getActionLabel: () => "Configure",
      run: () => { closeSettings(); checkSteamSilentConfigPrompt(true); },
    },
    {
      group: "library",
      label: "SteamGridDB API Key",
      desc: "Optional personal API key from steamgriddb.com for downloading custom box art, heroes, and logos (saved owner-only). App works gracefully without one.",
      action: true,
      getActionLabel: () => (sgdbKeyStatus.configured ? `Configured (${sgdbKeyStatus.masked || "••••"})` : "Not Set (Optional)"),
      run: () => { openSgdbKeyModal(); },
    },
    {
      group: "library",
      get label() { return `Download BuildSlateDE Linux Installer (v${(window.LIBRARY && window.LIBRARY.version) || "0.7.41"})`; },
      get desc() { const v = (window.LIBRARY && window.LIBRARY.version) || "0.7.41"; return `Download buildslate-de-v${v}-linux.tar.gz to install BuildSlateDE as a full native Linux Desktop Environment or launcher`; },
      action: true,
      getActionLabel: () => "Download",
      run: () => {
        const v = (window.LIBRARY && window.LIBRARY.version) || "0.7.41";
        const a = document.createElement("a");
        a.href = "/api/download-linux-bundle";
        a.download = `buildslate-de-v${v}-linux.tar.gz`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast(`Downloading buildslate-de-v${v}-linux.tar.gz…`);
      },
    },
    {
      group: "library",
      label: "Version",
      desc: "Installed BuildSlateDE build version",
      readonly: true,
      getReadonlyLabel: () => "v" + ((window.LIBRARY && window.LIBRARY.version) || "0.7.41"),
    },

    /* --- Developer Mode (Gated) --- */
    {
      group: "developer",
      label: "Enable Developer Mode",
      desc: "Unlock Dock Edit button, Visual Layout Editor, and Kiosk Mode lock controls",
      getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
      getIndex: () => (ui.developerMode ? 1 : 0),
      setIndex: (idx) => {
        if (idx === 1 && !ui.developerMode) {
          openDevModeModal();
        } else if (idx === 0 && ui.developerMode) {
          ui.developerMode = false;
          ui.showDockEdit = false;
          if (window.LiveEditor && window.LiveEditor.isActive()) window.LiveEditor.toggle(false);
          applyStyles();
          renderDock();
          scheduleSave();
          toast("Developer Mode disabled");
        }
      },
    },
    {
      group: "developer",
      requiresDev: true,
      label: "Edit button on dock",
      desc: "Show or hide the pencil layout shortcut in the bottom dock",
      getOptions: () => [{ value: false, label: "Hide" }, { value: true, label: "Show" }],
      getIndex: () => (ui.showDockEdit ? 1 : 0),
      setIndex: (idx) => { ui.showDockEdit = idx === 1; renderDock(); },
    },
    {
      group: "developer",
      requiresDev: true,
      label: "Edit Lock (Kiosk Mode)",
      desc: "Lock layout changes and disable the Visual Edit Studio",
      getOptions: () => [{ value: false, label: "Unlocked" }, { value: true, label: "Locked" }],
      getIndex: () => (ui.editLock ? 1 : 0),
      setIndex: (idx) => {
        ui.editLock = idx === 1;
        if (ui.editLock && window.LiveEditor.isActive()) window.LiveEditor.toggle(false);
        applyStyles();
        renderDock();
      },
    },
    {
      group: "developer",
      requiresDev: true,
      label: "Open Visual Edit Studio",
      desc: "Customize row sizing, card styling, HUD, and typography",
      action: true,
      getActionLabel: () => (ui.editLock ? "Locked" : "Open"),
      run: () => {
        if (ui.editLock) { toast("Edit Lock is enabled"); return; }
        closeSettings();
        window.LiveEditor.toggle(true);
      },
    },
    {
      group: "developer",
      requiresDev: true,
      label: "GitHub Update Repository",
      desc: "Change the GitHub repository used for checking and installing BuildSlateDE updates",
      getDesc: () => {
        const info = (window.DesktopShell && typeof window.DesktopShell.getUpdateRepoInfo === "function")
          ? window.DesktopShell.getUpdateRepoInfo()
          : updateRepoStatus;
        const tag = info.isCustom ? "Custom" : "Default";
        return `Active (${tag}): ${info.repo} · Checks Releases, Tags, and default branch updates on GitHub.`;
      },
      action: true,
      getActionLabel: () => "Modify",
      run: () => {
        openUpdateRepoModal();
      },
    },
  ];

  function openDevModeModal() {
    const modal = $("#devmode-modal");
    if (!modal) return;
    if (zone !== "devmode") devModePrevZone = zone;
    modal.classList.remove("hidden");
    zone = "devmode";
    devModeFocusIdx = 0; // Default to Cancel for safety
    updateDevModeFocusRing();
  }

  function closeDevModeModal() {
    const modal = $("#devmode-modal");
    if (modal) modal.classList.add("hidden");
    zone = devModePrevZone === "settings" ? "settings" : "rows";
    if (zone === "settings") renderActiveSettings();
    else renderAll();
  }

  function confirmDevModeEnable() {
    ui.developerMode = true;
    ui.showDockEdit = true;
    applyStyles();
    renderDock();
    scheduleSave();
    toast("Developer Mode enabled");
    closeDevModeModal();
  }

  function updateDevModeFocusRing() {
    const modal = $("#devmode-modal");
    if (!modal || zone !== "devmode") return;
    const targets = getModalTargets(modal, "button:not(:disabled)");
    if (!targets.length) return;
    devModeFocusIdx = Math.max(0, Math.min(targets.length - 1, devModeFocusIdx));
    targets.forEach((el, idx) => el.classList.toggle("keyfocus", idx === devModeFocusIdx));
  }

  function getSettingMultiItems(s) {
    if (!s) return [];
    if (typeof s.getItems === "function") return s.getItems() || [];
    return Array.isArray(s.items) ? s.items : [];
  }

  async function refreshRunningTasks(showToast = false) {
    runningTasksLoading = true;
    runningTasksLoaded = true;
    if (zone === "settings" && (SETTINGS_CATS[settingsCatIdx] || {}).id === "tasks") {
      renderActiveSettings();
    }
    try {
      const r = await fetch("/api/system/tasks");
      const j = await r.json().catch(() => ({}));
      runningTasksList = (r.ok && j && Array.isArray(j.tasks)) ? j.tasks : [];
    } catch (e) {
      runningTasksList = [];
    }
    runningTasksLoading = false;
    if (zone === "settings" && (SETTINGS_CATS[settingsCatIdx] || {}).id === "tasks") {
      renderActiveSettings();
    }
    if (showToast) {
      toast(runningTasksList.length ? `Found ${runningTasksList.length} running task(s)` : "No running tasks found");
    }
  }

  async function focusRunningTask(task) {
    if (!task) return;
    try {
      const r = await fetch("/api/system/focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id, title: task.title, pid: task.pid }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        toast(`Focused "${task.title}"`);
      } else {
        toast((j && j.error) || "Could not focus window");
      }
    } catch (e) {
      toast("Focus request failed");
    }
  }

  async function terminateRunningTask(task) {
    if (!task) return;
    try {
      await fetch("/api/system/terminate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id, title: task.title, pid: task.pid }),
      });
      toast(`Force closed "${task.title}"`);
      await refreshRunningTasks(false);
    } catch (e) {
      toast("Terminate request failed");
    }
  }

  function deleteCustomTopTab(tabId) {
    if (!Array.isArray(ui.customTabs)) return;
    const target = ui.customTabs.find((t) => t && t.id === tabId);
    ui.customTabs = ui.customTabs.filter((t) => t && t.id !== tabId);
    ui.topTabsHidden = (ui.topTabsHidden || []).filter((id) => id !== tabId);
    if (Array.isArray(ui.topTabsOrder)) {
      ui.topTabsOrder = ui.topTabsOrder.filter((id) => id !== tabId);
    }
    if (sTabGrabId === tabId) {
      sTabGrabId = null;
      sTabGrabSnapshot = null;
    }
    scheduleSave();
    persistUiConfig();
    renderAll();
    if (zone === "settings") renderActiveSettings();
    if (target) toast(`Deleted custom tab "${target.label}"`);
  }

  function itemMatchesCustomTabFilter(it, filter) {
    if (!it || it.id === "__add" || it.id === "empty") return false;
    if (filter === "all") return true;
    if (filter === "steam") return it.source === "Steam";
    if (filter === "gog") return it.source === "GOG";
    if (filter === "epic") return it.source === "Epic";
    if (filter === "emulators") return window.LauncherState.isEmulatorItem(it);
    if (filter === "streaming") return window.LauncherState.isStreamingItem(it);
    if (filter === "apps") return it.type === "app" && !window.LauncherState.isStreamingItem(it);
    if (filter === "non_steam") {
      return !["Steam", "GOG", "Epic"].includes(it.source) && !window.LauncherState.isEmulatorItem(it);
    }
    return true;
  }

  function openCustomTabModal(tabId = null, restoreDraft = null) {
    const modal = $("#custom-tab-modal");
    if (!modal) return;
    if (restoreDraft) {
      customTabPrevZone = restoreDraft.prevZone || "settings";
      customTabEditId = restoreDraft.editId || null;
      customTabDraftSelected = new Set(restoreDraft.selected || []);
      customTabFilter = restoreDraft.filter || "all";
    } else {
      if (zone !== "custom-tab") customTabPrevZone = zone;
      customTabEditId = tabId || null;
      const existing = tabId ? (ui.customTabs || []).find((t) => t && t.id === tabId) : null;
      customTabDraftSelected = new Set(existing && Array.isArray(existing.itemIds) ? existing.itemIds : []);
      customTabFilter = "all";
    }
    const existing = customTabEditId ? (ui.customTabs || []).find((t) => t && t.id === customTabEditId) : null;
    const titleEl = $("#custom-tab-modal-title");
    const nameInp = $("#custom-tab-name-input");
    const delBtn = $("#custom-tab-delete-btn");
    if (titleEl) titleEl.textContent = existing ? `Edit Custom Tab: ${existing.label}` : "Create Custom Top Tab";
    if (nameInp) nameInp.value = restoreDraft ? (restoreDraft.label || "") : (existing ? existing.label : "");
    if (delBtn) delBtn.classList.toggle("hidden", !existing);
    modal.classList.remove("hidden");
    zone = "custom-tab";
    renderCustomTabItems();
    const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
    customTabFocusIdx = getInitialContentFocusIdx(targets);
    updateCustomTabFocusRing();
  }

  function closeCustomTabModal() {
    const modal = $("#custom-tab-modal");
    if (modal) modal.classList.add("hidden");
    zone = customTabPrevZone === "settings" ? "settings" : "rows";
    if (zone === "settings") renderActiveSettings();
    else renderAll();
  }

  function updateCustomTabFocusRing() {
    const modal = $("#custom-tab-modal");
    if (!modal || zone !== "custom-tab") return;
    const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
    if (!targets.length) return;
    customTabFocusIdx = Math.max(0, Math.min(targets.length - 1, customTabFocusIdx));
    targets.forEach((el, idx) => {
      const on = idx === customTabFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function renderCustomTabItems() {
    const container = $("#custom-tab-items");
    if (!container) return;
    document.querySelectorAll("[data-ctab-filter]").forEach((btn) => {
      const active = btn.dataset.ctabFilter === customTabFilter;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const countEl = $("#custom-tab-count");
    if (countEl) countEl.textContent = `${customTabDraftSelected.size} selected`;

    const q = String($("#custom-tab-search")?.value || "").trim().toLowerCase();
    const eligible = ITEMS.filter((it) => (
      itemMatchesCustomTabFilter(it, customTabFilter)
      && (!q || String(it.title || "").toLowerCase().includes(q) || String(it.source || "").toLowerCase().includes(q))
    ));
    container.innerHTML = "";
    if (!eligible.length) {
      container.innerHTML = '<div class="scanner-empty">No matching games or apps in this category.</div>';
      return;
    }
    eligible.forEach((it) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const on = customTabDraftSelected.has(it.id);
      btn.className = "sf-game-card custom-tab-card" + (on ? " checked" : "");
      const coverUrl = it.grid || it.hero || "";
      const coverHtml = coverUrl && !isVideoMedia(coverUrl, it.gridIsVideo)
        ? `<img src="${safeMediaUrl(coverUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : `<div class="sf-game-fallback">${escapeHtml(it.title)}</div>`;
      const srcLabel = it.type === "app" ? "App" : (it.source || "Game");
      btn.innerHTML = `
        <div class="card-inward-ripples" aria-hidden="true">
          <span class="card-inward-ring"></span>
          <span class="card-inward-ring"></span>
          <span class="card-inward-ring"></span>
          <span class="card-inward-ring"></span>
        </div>
        <div class="sf-card-surface">
          <div class="sf-game-cover">
            ${coverHtml}
            <span class="custom-tab-pick-badge">${on ? "✓" : ""}</span>
          </div>
          <div class="sf-game-body">
            <div class="sf-game-title">${escapeHtml(it.title)}</div>
            <div class="sf-game-sub">${escapeHtml(srcLabel)}</div>
          </div>
        </div>
      `;
      btn.addEventListener("click", () => {
        if (customTabDraftSelected.has(it.id)) customTabDraftSelected.delete(it.id);
        else customTabDraftSelected.add(it.id);
        renderCustomTabItems();
        updateCustomTabFocusRing();
      });
      container.appendChild(btn);
    });
  }

  function saveCustomTabModal() {
    const label = String($("#custom-tab-name-input")?.value || "").trim().slice(0, 32);
    if (!label) {
      toast("Enter a tab name");
      return;
    }
    if (!Array.isArray(ui.customTabs)) ui.customTabs = [];
    const itemIds = Array.from(customTabDraftSelected);
    if (customTabEditId) {
      const existing = ui.customTabs.find((t) => t && t.id === customTabEditId);
      if (existing) {
        existing.label = label;
        existing.itemIds = itemIds;
      }
      toast(`Updated tab "${label}" (${itemIds.length} items)`);
    } else {
      const newId = "ctab-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20) + "-" + Date.now().toString(36).slice(-4);
      ui.customTabs.push({ id: newId, label, itemIds });
      const ordered = window.LauncherState.getOrderedTopTabs(ui);
      const visIds = ordered.orderedAll.filter((t) => !(ui.topTabsHidden || []).includes(t.id)).map((t) => t.id);
      const hidIds = (ordered.hidden || []).map((t) => t.id);
      ui.topTabsOrder = visIds.concat(hidIds);
      toast(`Created tab "${label}" (${itemIds.length} items)`);
    }
    scheduleSave();
    persistUiConfig();
    renderAll();
    closeCustomTabModal();
  }

  function toggleItemTabAssignment(itemId, tabId) {
    const it = ITEMS.find((x) => x && x.id === itemId);
    if (!it || !tabId) return;
    const builtinSet = new Set(["games", "apps", "streaming", "non_steam", "emulators", "steam", "gog", "epic"]);
    if (builtinSet.has(tabId)) {
      if (!ui.tabAssignments || typeof ui.tabAssignments !== "object" || Array.isArray(ui.tabAssignments)) {
        ui.tabAssignments = {};
      }
      const curList = Array.isArray(ui.tabAssignments[itemId])
        ? ui.tabAssignments[itemId].slice()
        : window.LauncherState.getItemTabAssignments(it, ui).filter((id) => builtinSet.has(id));
      const idx = curList.indexOf(tabId);
      if (idx >= 0) curList.splice(idx, 1);
      else curList.push(tabId);
      ui.tabAssignments[itemId] = curList;
    } else if (Array.isArray(ui.customTabs)) {
      const ct = ui.customTabs.find((t) => t && t.id === tabId);
      if (ct) {
        if (!Array.isArray(ct.itemIds)) ct.itemIds = [];
        const idx = ct.itemIds.indexOf(itemId);
        if (idx >= 0) ct.itemIds.splice(idx, 1);
        else ct.itemIds.push(itemId);
      }
    }
    window.LauncherAudio.playSfx("confirm", ui.audio);
    scheduleSave();
    persistUiConfig();
    renderAll();
  }

  function visibleSettings() {
    const cat = (SETTINGS_CATS[settingsCatIdx] || SETTINGS_CATS[0]).id;
    const base = SETTINGS.filter((s) => s.group === cat && !(s.requiresDev && !ui.developerMode));
    if (cat === "layout") {
      const customRows = (Array.isArray(ui.customTabs) ? ui.customTabs : []).map((ct) => ({
        group: "layout",
        label: `Tab: ${ct.label}`,
        desc: `${(ct.itemIds || []).length} assigned item(s) — customize items or remove tab`,
        multiToggle: true,
        isActionButtons: true,
        items: [{ id: "edit", label: "Edit / Items" }, { id: "delete", label: "Delete", danger: true }],
        isChecked: () => false,
        toggle: (btnId) => {
          if (btnId === "edit") openCustomTabModal(ct.id);
          else deleteCustomTopTab(ct.id);
        },
      }));
      return [...base, ...customRows];
    }
    if (cat === "tasks") {
      if (!runningTasksLoaded) refreshRunningTasks(false);
      const out = [
        {
          group: "tasks",
          label: "Refresh Running Tasks",
          desc: "Scan open games, web apps, and desktop windows",
          action: true,
          getActionLabel: () => (runningTasksLoading ? "Scanning…" : "Refresh"),
          run: () => refreshRunningTasks(true),
        },
      ];
      if (!runningTasksList.length) {
        out.push({
          group: "tasks",
          label: runningTasksLoading ? "Scanning running tasks…" : "No active tasks open",
          desc: "Launched games, apps, and browser windows will show up here",
          readonly: true,
          getReadonlyLabel: () => "Idle",
        });
      } else {
        runningTasksList.forEach((t) => {
          out.push({
            group: "tasks",
            label: t.title || ("Task " + t.id),
            desc: `${t.type === "app" ? "App" : "Game"}${t.pid ? " · PID " + t.pid : ""}${t.source ? " · " + t.source : ""}`,
            multiToggle: true,
            isActionButtons: true,
            items: [{ id: "focus", label: "Focus Window" }, { id: "close", label: "Force Close", danger: true }],
            isChecked: () => false,
            toggle: (btnId) => {
              if (btnId === "focus") focusRunningTask(t);
              else terminateRunningTask(t);
            },
          });
        });
      }
      return out;
    }
    return base;
  }

  function isModernSettings() {
    return ui.settingsStyle !== "classic";
  }

  function syncSettingsVersionBadges() {
    const v = "v" + ((window.LIBRARY && window.LIBRARY.version) || "0.7.41");
    const s2Badge = $("#s2-version-badge");
    if (s2Badge) s2Badge.textContent = v;
    const hubBadge = $("#de-hub-version-badge");
    if (hubBadge) hubBadge.textContent = v;
    const s1Sub = $("#settings-version-sub");
    if (s1Sub) s1Sub.textContent = `Customize desktop environment, controls, audio, layout, and libraries · ${v}`;
  }

  function renderActiveSettings() {
    syncSettingsVersionBadges();
    if (isModernSettings()) renderSettings2();
    else renderSettings();
  }

  function setSettingsStyle(style) {
    ui.settingsStyle = style === "classic" ? "classic" : "modern";
    scheduleSave();
    if (zone === "settings") {
      $("#settings")?.classList.toggle("hidden", isModernSettings());
      $("#settings2")?.classList.toggle("hidden", !isModernSettings());
      s2Pane = "cards";
      renderActiveSettings();
    }
  }

  function stepSettingOption(s, delta, wrap = false) {
    if (!s || typeof s.getOptions !== "function") return false;
    const opts = s.getOptions();
    if (!opts.length) return false;
    const cur = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
    const next = wrap
      ? (cur + delta + opts.length) % opts.length
      : Math.max(0, Math.min(opts.length - 1, cur + delta));
    if (next === cur) return false;
    s.setIndex(next);
    window.LauncherAudio.playSfx("move", ui.audio);
    return true;
  }

  function renderSettings() {
    const tabsBox = $("#settings-tabs");
    if (tabsBox) {
      tabsBox.innerHTML = "";
      SETTINGS_CATS.forEach((cat, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "settings-tab" + (idx === settingsCatIdx ? " active" : "");
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(idx === settingsCatIdx));
        b.textContent = cat.label;
        b.addEventListener("click", () => {
          settingsCatIdx = idx;
          sIdx = 0;
          sMultiIdx = 0;
          renderSettings();
        });
        tabsBox.appendChild(b);
      });
    }

    const list = visibleSettings();
    if (sIdx >= list.length) sIdx = Math.max(0, list.length - 1);

    const box = $("#settings-rows");
    if (!box) return;
    box.innerHTML = "";

    list.forEach((s, k) => {
      if (s.sectionHeader) {
        const hdr = document.createElement("div");
        hdr.className = "settings-group-title";
        hdr.textContent = s.sectionHeader;
        box.appendChild(hdr);
      }
      const r = document.createElement("div");
      r.className = "srow" + (k === sIdx ? " focus" : "") + (s.oskShortcutKey && oskListenKey === s.oskShortcutKey ? " listening" : "");
      r.setAttribute("role", "option");
      r.setAttribute("aria-selected", String(k === sIdx));

      const info = document.createElement("div");
      info.className = "srow-info";
      const lbl = document.createElement("div");
      lbl.className = "srow-label";
      lbl.textContent = typeof s.getLabel === "function" ? s.getLabel() : s.label;
      info.appendChild(lbl);
      const cardDesc = typeof s.getDesc === "function" ? s.getDesc() : s.desc;
      if (cardDesc) {
        const desc = document.createElement("div");
        desc.className = "srow-desc";
        desc.textContent = cardDesc;
        info.appendChild(desc);
      }
      const progPct = typeof s.getProgressPct === "function" ? s.getProgressPct() : s.progressPct;
      if (typeof progPct === "number") {
        const pct = Math.max(0, Math.min(100, Math.round(progPct)));
        const progLbl = typeof s.getProgressLabel === "function" ? s.getProgressLabel() : (s.progressLabel || "");
        const wrap = document.createElement("div");
        wrap.className = "s2-update-prog-wrap";
        if (progLbl) {
          const meta = document.createElement("div");
          meta.className = "s2-update-prog-meta tabular";
          meta.innerHTML = `<span>${escapeHtml(progLbl)}</span><span>${pct}%</span>`;
          wrap.appendChild(meta);
        }
        const bar = document.createElement("div");
        bar.className = "de-drive-bar s2-card-progress";
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(pct));
        bar.innerHTML = `<div class="de-drive-fill" style="width:${pct}%"></div>`;
        wrap.appendChild(bar);
        info.appendChild(wrap);
      }
      r.appendChild(info);

      const multiItems = getSettingMultiItems(s);
      if (s.multiToggle && multiItems.length) {
        const wrap = document.createElement("div");
        wrap.className = "srow-multi";
        multiItems.forEach((item, mIdx) => {
          if (item.sep) {
            const sepEl = document.createElement("div");
            sepEl.className = "srow-multi-sep";
            sepEl.textContent = "Hidden Tabs";
            wrap.appendChild(sepEl);
            return;
          }
          const checked = !s.isActionButtons && s.isChecked(item.id);
          const isGrabbed = Boolean(s.reorderable && sTabGrabId && sTabGrabId === item.id);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.multiIdx = String(mIdx);
          btn.className = "srow-multi-btn"
            + (checked ? " checked" : "")
            + (isGrabbed ? " grabbed" : "")
            + (item.danger ? " danger" : "")
            + (k === sIdx && mIdx === sMultiIdx ? " subfocus" : "");
          btn.innerHTML = s.isActionButtons
            ? `<span>${escapeHtml(item.label)}</span>`
            : `<span class="srow-check">${checked ? "✓" : ""}</span><span>${escapeHtml(item.label)}</span>`;
          let holdTimer = null;
          let heldGrab = false;
          if (s.reorderable && checked) {
            btn.addEventListener("pointerdown", (ev) => {
              if (ev.button !== 0) return;
              heldGrab = false;
              clearTimeout(holdTimer);
              holdTimer = setTimeout(() => {
                heldGrab = true;
                sIdx = k;
                sMultiIdx = mIdx;
                sTabGrabSnapshot = Array.isArray(ui.topTabsOrder) ? ui.topTabsOrder.slice() : null;
                sTabGrabId = sTabGrabId === item.id ? null : item.id;
                window.LauncherAudio.playSfx("confirm", ui.audio);
                if (sTabGrabId) toast(`Grabbed "${item.label}" — D-Pad/Stick to reorder, A to place`);
                renderSettings();
              }, 350);
            });
            const clearHold = () => clearTimeout(holdTimer);
            btn.addEventListener("pointerup", clearHold);
            btn.addEventListener("pointerleave", clearHold);
            btn.addEventListener("pointercancel", clearHold);
          }
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (heldGrab) { heldGrab = false; return; }
            sIdx = k;
            sMultiIdx = mIdx;
            if (sTabGrabId === item.id) {
              sTabGrabId = null;
              sTabGrabSnapshot = null;
              renderSettings();
              return;
            }
            s.toggle(item.id);
            const nextItems = getSettingMultiItems(s);
            const keptIdx = nextItems.findIndex((x) => x && !x.sep && x.id === item.id);
            if (keptIdx >= 0) sMultiIdx = keptIdx;
            if (zone === "settings") renderSettings();
          });
          wrap.appendChild(btn);
        });
        r.appendChild(wrap);
        r.addEventListener("click", () => {
          sIdx = k;
          renderSettings();
        });
      } else if (typeof s.getOptions === "function") {
        const opts = s.getOptions();
        const curIdx = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
        const canLeft = curIdx > 0;
        const canRight = curIdx < opts.length - 1;

        const ctrl = document.createElement("div");
        ctrl.className = "srow-ctrl";

        if (s.presetTwoTone) {
          const dualSw = document.createElement("span");
          dualSw.className = "s2-color-swatch dual";
          dualSw.style.background = `linear-gradient(135deg, ${ui.accentColor || "#6ee7ff"}, ${ui.highlightColor || "#a855f7"})`;
          ctrl.appendChild(dualSw);
        } else if (s.colorKey) {
          const picker = document.createElement("input");
          picker.type = "color";
          picker.className = "s2-color-swatch";
          picker.style.padding = "0";
          picker.style.cursor = "pointer";
          picker.value = /^#[0-9a-fA-F]{6}$/.test(String(ui[s.colorKey] || "")) ? ui[s.colorKey] : "#6ee7ff";
          picker.setAttribute("aria-label", s.label);
          picker.addEventListener("click", (ev) => ev.stopPropagation());
          picker.addEventListener("input", () => {
            ui[s.colorKey] = picker.value;
            applyStyles();
            updateFocusedSettingRowDom(k, s);
            scheduleSave();
          });
          ctrl.appendChild(picker);
        }

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "srow-arrow left" + (canLeft ? "" : " disabled");
        leftBtn.disabled = !canLeft;
        leftBtn.setAttribute("aria-label", `Previous option for ${s.label}`);
        leftBtn.innerHTML = ARROW_LEFT_SVG;
        leftBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          sIdx = k;
          if (stepSettingOption(s, -1, false) && zone === "settings") {
            renderSettings();
            scheduleSave();
          }
        });

        const valEl = document.createElement("span");
        valEl.className = "srow-val";
        valEl.textContent = (opts[curIdx] && opts[curIdx].label) || "";

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "srow-arrow right" + (canRight ? "" : " disabled");
        rightBtn.disabled = !canRight;
        rightBtn.setAttribute("aria-label", `Next option for ${s.label}`);
        rightBtn.innerHTML = ARROW_RIGHT_SVG;
        rightBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          sIdx = k;
          if (stepSettingOption(s, 1, false) && zone === "settings") {
            renderSettings();
            scheduleSave();
          }
        });

        ctrl.append(leftBtn, valEl, rightBtn);
        r.appendChild(ctrl);

        r.addEventListener("click", () => {
          sIdx = k;
          stepSettingOption(s, 1, true);
          if (zone === "settings") { renderSettings(); scheduleSave(); }
        });
      } else if (s.action) {
        const act = document.createElement("span");
        const variant = typeof s.getActionVariant === "function" ? s.getActionVariant() : (s.actionVariant || "");
        const disabled = typeof s.isActionDisabled === "function" ? s.isActionDisabled() : Boolean(s.actionDisabled);
        act.className = "srow-act"
          + (variant === "ready" ? " update-ready" : "")
          + (disabled ? " disabled" : "");
        act.innerHTML = `<span>${escapeHtml(s.getActionLabel ? s.getActionLabel() : "Run")}</span>${ARROW_RIGHT_SVG}`;
        r.appendChild(act);
        r.addEventListener("click", () => {
          sIdx = k;
          if (!disabled) s.run();
          if (zone === "settings") { renderSettings(); scheduleSave(); }
        });
      } else {
        const ro = document.createElement("span");
        ro.className = "srow-readonly tabular";
        ro.textContent = s.getReadonlyLabel ? s.getReadonlyLabel() : "";
        r.appendChild(ro);
        r.addEventListener("click", () => {
          sIdx = k;
          if (zone === "settings") renderSettings();
        });
      }

      box.appendChild(r);
    });

    const focusedRow = box.querySelector(".srow.focus");
    if (focusedRow) focusedRow.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function updateFocusedSettingRowDom(idx, s) {
    const box = $("#settings-rows");
    if (!box || !s || typeof s.getOptions !== "function") {
      renderSettings();
      return;
    }
    const rows = box.querySelectorAll(".srow");
    const r = rows[idx];
    if (!r) {
      renderSettings();
      return;
    }
    const opts = s.getOptions();
    const curIdx = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
    const canLeft = curIdx > 0;
    const canRight = curIdx < opts.length - 1;
    const valEl = r.querySelector(".srow-val");
    const leftBtn = r.querySelector(".srow-arrow.left");
    const rightBtn = r.querySelector(".srow-arrow.right");
    const dualSw = r.querySelector(".s2-color-swatch.dual");
    const picker = r.querySelector('input[type="color"].s2-color-swatch');
    if (dualSw) dualSw.style.background = `linear-gradient(135deg, ${ui.accentColor || "#6ee7ff"}, ${ui.highlightColor || "#a855f7"})`;
    if (picker && s.colorKey && ui[s.colorKey]) picker.value = ui[s.colorKey];
    if (valEl) valEl.textContent = (opts[curIdx] && opts[curIdx].label) || "";
    if (leftBtn) {
      leftBtn.disabled = !canLeft;
      leftBtn.classList.toggle("disabled", !canLeft);
    }
    if (rightBtn) {
      rightBtn.disabled = !canRight;
      rightBtn.classList.toggle("disabled", !canRight);
    }
  }

  /* ---------- SteamOS-Style Settings 2 (Default) ---------- */
  function clearS2AnimPreviewPlayback() {
    if (s2AnimLoopTimer) {
      clearTimeout(s2AnimLoopTimer);
      s2AnimLoopTimer = null;
    }
    s2ActiveAnims.forEach((anim) => {
      try { anim.cancel(); } catch (e) {}
    });
    s2ActiveAnims = [];
  }

  function syncS2AnimPreviewToggleBtn() {
    const btn = $("#s2-anim-replay");
    if (!btn) return;
    btn.textContent = s2AnimPreviewPaused ? "Play Preview" : "Stop Preview";
    btn.setAttribute("aria-pressed", s2AnimPreviewPaused ? "true" : "false");
    btn.classList.toggle("is-paused", s2AnimPreviewPaused);
  }

  function playS2AnimPreviewNow() {
    if (s2AnimPreviewPaused) return;
    const cardEl = $("#s2-anim-card");
    const sheetEl = $("#s2-anim-sheet");
    const bgEl = $("#s2-anim-preview .s2-anim-backdrop");
    if (!cardEl || !sheetEl) return;
    clearS2AnimPreviewPlayback();

    const mode = ui.cardOpenAnim || "zoom";
    const intensity = Math.max(0.4, Math.min(2.0, Number(ui.cardAnimIntensity) || 1.0));
    const accent1 = ui.accentColor || "#6ee7ff";
    const accent2 = ui.highlightColor || "#a855f7";

    sheetEl.style.opacity = "1";
    sheetEl.style.transform = "none";
    sheetEl.style.filter = "none";
    sheetEl.style.boxShadow = "0 10px 26px rgba(0, 0, 0, 0.68)";
    cardEl.style.opacity = "0.85";
    cardEl.style.transform = "none";

    if (mode === "none" || typeof sheetEl.animate !== "function") return;

    if (bgEl && typeof bgEl.animate === "function") {
      s2ActiveAnims.push(bgEl.animate(
        [{ opacity: 0 }, { opacity: 1 }, { opacity: 0.7 }],
        { duration: 750, easing: "ease-out", fill: "none" }
      ));
    }
    s2ActiveAnims.push(cardEl.animate(
      [
        { transform: "scale(1)", opacity: 0.85 },
        { transform: `scale(${(1 + 0.08 * intensity).toFixed(3)})`, opacity: 1, offset: 0.35 },
        { transform: "scale(0.95)", opacity: 0.5 },
      ],
      { duration: 680, easing: "ease-out", fill: "none" }
    ));

    let kfs = [{ opacity: 0 }, { opacity: 1 }];
    let dur = Math.round(440 * (0.85 + intensity * 0.2));
    let easing = "cubic-bezier(0.16, 1, 0.3, 1)";

    if (mode === "zoom") {
      kfs = [
        { transform: "translate3d(-66px, 22px, 0) scale(0.22, 0.62)", opacity: 0.15 },
        { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      ];
    } else if (mode === "slide") {
      kfs = [
        { transform: `translate3d(0, ${Math.round(115 * Math.min(1.4, intensity))}px, 0) scale(0.94)`, opacity: 0.1 },
        { transform: `translate3d(0, ${Math.round(-5 * intensity)}px, 0) scale(1)`, opacity: 1, offset: 0.8 },
        { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      ];
    } else if (mode === "flip") {
      kfs = [
        { transform: `perspective(420px) rotateX(${Math.round(52 * Math.min(1.4, intensity))}deg) translateY(20px) scale(0.8)`, opacity: 0 },
        { transform: "perspective(420px) rotateX(0deg) translateY(0) scale(1)", opacity: 1 },
      ];
    } else if (mode === "side") {
      kfs = [
        { transform: `translate3d(${Math.round(160 * Math.min(1.4, intensity))}px, 0, 0) scale(0.95)`, opacity: 0.1 },
        { transform: `translate3d(${Math.round(-5 * intensity)}px, 0, 0) scale(1)`, opacity: 1, offset: 0.82 },
        { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      ];
    } else if (mode === "unfold") {
      dur = Math.round(620 * (0.88 + intensity * 0.16));
      kfs = [
        { transform: "translate3d(-66px, 22px, 0) perspective(460px) rotateZ(90deg) rotateY(170deg) scale(0.32, 0.56)", opacity: 0.3 },
        { transform: "translate3d(-24px, 8px, 0) perspective(460px) rotateZ(18deg) rotateY(70deg) scale(0.76, 0.52)", opacity: 0.92, offset: 0.55 },
        { transform: "translate3d(0, 0, 0) perspective(460px) rotateZ(0deg) rotateY(0deg) scale(1)", opacity: 1 },
      ];
    } else if (mode === "glow") {
      kfs = [
        { transform: "scale(0.88)", opacity: 0, filter: "brightness(1.7) saturate(1.4)", boxShadow: `0 0 0 2px ${accent1}, 0 0 22px ${accent1}, 0 0 34px ${accent2}` },
        { transform: "scale(1.02)", opacity: 1, filter: "brightness(1.2)", boxShadow: `0 0 0 2px ${accent2}, 0 0 18px ${accent1}`, offset: 0.5 },
        { transform: "scale(1)", opacity: 1, filter: "brightness(1)", boxShadow: "0 10px 26px rgba(0, 0, 0, 0.68)" },
      ];
    } else if (mode === "fade") {
      dur = Math.round(780 * (0.9 + intensity * 0.16));
      easing = "cubic-bezier(0.22, 0.1, 0.25, 1)";
      kfs = [
        { opacity: 0, filter: "blur(6px)" },
        { opacity: 0.65, filter: "blur(2px)", offset: 0.55 },
        { opacity: 1, filter: "blur(0px)" },
      ];
    } else if (mode === "pop") {
      easing = "cubic-bezier(0.22, 1.38, 0.36, 1)";
      const s0 = Math.max(0.45, 0.66 - (intensity - 1) * 0.14).toFixed(3);
      const ov = Math.min(1.16, 1.07 + (intensity - 1) * 0.05).toFixed(3);
      kfs = [
        { transform: `scale(${s0})`, opacity: 0 },
        { transform: `scale(${ov})`, opacity: 1, offset: 0.68 },
        { transform: "scale(0.985)", opacity: 1, offset: 0.88 },
        { transform: "scale(1)", opacity: 1 },
      ];
    }
    const mainAnim = sheetEl.animate(kfs, { duration: dur, easing, fill: "none" });
    s2ActiveAnims.push(mainAnim);
    const scheduleLoop = () => {
      if (s2AnimLoopTimer) clearTimeout(s2AnimLoopTimer);
      if (s2AnimPreviewPaused) return;
      s2AnimLoopTimer = setTimeout(() => {
        s2AnimLoopTimer = null;
        if (s2AnimPreviewPaused) return;
        const catNow = SETTINGS_CATS[settingsCatIdx] || SETTINGS_CATS[0];
        if (zone === "settings" && isModernSettings() && catNow && catNow.id === "display" && (ui.cardOpenAnim || "zoom") !== "none") {
          playS2AnimPreviewNow();
        }
      }, 2000);
    };
    if (mainAnim) {
      mainAnim.onfinish = scheduleLoop;
    } else {
      scheduleLoop();
    }
  }

  function syncS2AnimPreview(forceReplay = false) {
    const wrap = $("#s2-anim-preview");
    if (!wrap) return;
    syncS2AnimPreviewToggleBtn();
    const cat = SETTINGS_CATS[settingsCatIdx] || SETTINGS_CATS[0];
    const show = zone === "settings" && isModernSettings() && cat && cat.id === "display";
    wrap.classList.toggle("hidden", !show);
    if (!show) {
      s2LastAnimFocusKey = "";
      clearS2AnimPreviewPlayback();
      return;
    }
    const mode = ui.cardOpenAnim || "zoom";
    const intensity = Math.max(0.4, Math.min(2.0, Number(ui.cardAnimIntensity) || 1.0));
    const lblEl = $("#s2-anim-mode-lbl");
    const modeObj = CARD_ANIMS.find((c) => c.id === mode);
    const intLabel = intensity.toFixed(2).replace(/\.00$/, ".0").replace(/(\.\d)0$/, "$1");
    if (lblEl) lblEl.textContent = `${modeObj ? modeObj.label : mode} · ${intLabel}×`;

    if (s2AnimPreviewPaused) {
      clearS2AnimPreviewPlayback();
      return;
    }

    const list = visibleSettings();
    const curS = s2Pane === "cards" ? list[sIdx] : null;
    const curFocusKey = (curS && curS.isCardAnimSetting) ? curS.label : "";
    const curValKey = `${mode}:${intensity}`;

    const focusJustEntered = Boolean(curFocusKey && curFocusKey !== s2LastAnimFocusKey);
    const valueJustChanged = Boolean(s2LastAnimValKey && curValKey !== s2LastAnimValKey);
    const idleNotLooping = !s2AnimLoopTimer && !s2ActiveAnims.length && mode !== "none";
    s2LastAnimFocusKey = curFocusKey;
    s2LastAnimValKey = curValKey;

    if (forceReplay || focusJustEntered || valueJustChanged || idleNotLooping) {
      playS2AnimPreviewNow();
    }
  }
  function syncSettings2FootFocus() {
    $("#s2-to-classic-btn")?.classList.toggle("focus", s2Pane === "nav-foot" && s2FootIdx === 0);
    $("#s2-close-btn")?.classList.toggle("focus", s2Pane === "nav-foot" && s2FootIdx === 1);
  }

  function renderSettings2() {
    const nav = $("#s2-nav");
    const cat = SETTINGS_CATS[settingsCatIdx] || SETTINGS_CATS[0];
    if (nav) {
      nav.innerHTML = "";
      SETTINGS_CATS.forEach((c, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "s2-nav-btn"
          + (idx === settingsCatIdx ? " active" : "")
          + (s2Pane === "nav" && idx === settingsCatIdx ? " focus" : "");
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(idx === settingsCatIdx));
        b.textContent = c.label;
        b.addEventListener("click", () => {
          settingsCatIdx = idx;
          sIdx = 0;
          sMultiIdx = 0;
          s2Editing = false;
          s2Pane = "cards";
          renderSettings2();
        });
        nav.appendChild(b);
      });
    }
    syncSettings2FootFocus();

    const hintEl = $(".s2-nav-hint");
    if (hintEl) {
      hintEl.textContent = s2Editing
        ? "Left/Right: Change value · A / B: Done editing"
        : "A: Edit / Select · Left: Categories · LB/RB: Tab · B: Close";
    }

    const titleEl = $("#s2-cat-title");
    const subEl = $("#s2-cat-sub");
    if (titleEl) titleEl.textContent = cat.label;
    if (subEl) subEl.textContent = cat.desc || "";

    const list = visibleSettings();
    if (sIdx >= list.length) sIdx = Math.max(0, list.length - 1);

    const cardsBox = $("#s2-cards");
    if (!cardsBox) return;
    cardsBox.innerHTML = "";

    list.forEach((s, k) => {
      if (s.sectionHeader) {
        const hdr = document.createElement("div");
        hdr.className = "settings-group-title s2-group-title";
        hdr.textContent = s.sectionHeader;
        cardsBox.appendChild(hdr);
      }
      const focused = s2Pane === "cards" && k === sIdx;
      const editingThis = focused && s2Editing;
      const card = document.createElement("div");
      card.className = "s2-card" + (focused ? " focus" : "") + (editingThis ? " editing" : "") + (s.oskShortcutKey && oskListenKey === s.oskShortcutKey ? " listening" : "");
      card.setAttribute("role", "option");
      card.setAttribute("aria-selected", String(focused));

      const info = document.createElement("div");
      info.className = "s2-card-info";
      const lbl = document.createElement("div");
      lbl.className = "s2-card-label";
      lbl.textContent = typeof s.getLabel === "function" ? s.getLabel() : s.label;
      info.appendChild(lbl);
      const cardDesc = typeof s.getDesc === "function" ? s.getDesc() : s.desc;
      if (cardDesc) {
        const desc = document.createElement("div");
        desc.className = "s2-card-desc";
        desc.textContent = cardDesc;
        info.appendChild(desc);
      }
      const progPct = typeof s.getProgressPct === "function" ? s.getProgressPct() : s.progressPct;
      if (typeof progPct === "number") {
        const pct = Math.max(0, Math.min(100, Math.round(progPct)));
        const progLbl = typeof s.getProgressLabel === "function" ? s.getProgressLabel() : (s.progressLabel || "");
        const wrap = document.createElement("div");
        wrap.className = "s2-update-prog-wrap";
        if (progLbl) {
          const meta = document.createElement("div");
          meta.className = "s2-update-prog-meta tabular";
          meta.innerHTML = `<span>${escapeHtml(progLbl)}</span><span>${pct}%</span>`;
          wrap.appendChild(meta);
        }
        const bar = document.createElement("div");
        bar.className = "de-drive-bar s2-card-progress";
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(pct));
        bar.innerHTML = `<div class="de-drive-fill" style="width:${pct}%"></div>`;
        wrap.appendChild(bar);
        info.appendChild(wrap);
      }
      card.appendChild(info);

      const multiItems = getSettingMultiItems(s);
      if (s.multiToggle && multiItems.length) {
        card.classList.add("s2-card-multi");
        const group = document.createElement("div");
        group.className = "s2-multi-group";
        multiItems.forEach((item, mIdx) => {
          if (item.sep) {
            const sepEl = document.createElement("div");
            sepEl.className = "s2-multi-sep";
            sepEl.textContent = "Hidden Tabs";
            group.appendChild(sepEl);
            return;
          }
          const checked = !s.isActionButtons && s.isChecked(item.id);
          const isGrabbed = Boolean(s.reorderable && sTabGrabId && sTabGrabId === item.id);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.multiIdx = String(mIdx);
          btn.className = "s2-multi-btn"
            + (checked ? " checked" : "")
            + (isGrabbed ? " grabbed" : "")
            + (item.danger ? " danger" : "")
            + (editingThis && mIdx === sMultiIdx ? " subfocus" : "");
          btn.innerHTML = s.isActionButtons
            ? `<span>${escapeHtml(item.label)}</span>`
            : `<span class="srow-check">${checked ? "✓" : ""}</span><span>${escapeHtml(item.label)}</span>`;
          let holdTimer = null;
          let heldGrab = false;
          if (s.reorderable && checked) {
            btn.addEventListener("pointerdown", (ev) => {
              if (ev.button !== 0) return;
              heldGrab = false;
              clearTimeout(holdTimer);
              holdTimer = setTimeout(() => {
                heldGrab = true;
                s2Pane = "cards";
                sIdx = k;
                sMultiIdx = mIdx;
                s2Editing = true;
                sTabGrabSnapshot = Array.isArray(ui.topTabsOrder) ? ui.topTabsOrder.slice() : null;
                sTabGrabId = sTabGrabId === item.id ? null : item.id;
                window.LauncherAudio.playSfx("confirm", ui.audio);
                if (sTabGrabId) toast(`Grabbed "${item.label}" — D-Pad/Stick to reorder, A to place`);
                renderSettings2();
              }, 350);
            });
            const clearHold = () => clearTimeout(holdTimer);
            btn.addEventListener("pointerup", clearHold);
            btn.addEventListener("pointerleave", clearHold);
            btn.addEventListener("pointercancel", clearHold);
          }
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (heldGrab) { heldGrab = false; return; }
            s2Pane = "cards";
            sIdx = k;
            sMultiIdx = mIdx;
            if (sTabGrabId === item.id) {
              sTabGrabId = null;
              sTabGrabSnapshot = null;
              renderSettings2();
              return;
            }
            s.toggle(item.id);
            const nextItems = getSettingMultiItems(s);
            const keptIdx = nextItems.findIndex((x) => x && !x.sep && x.id === item.id);
            if (keptIdx >= 0) sMultiIdx = keptIdx;
            if (zone === "settings") renderSettings2();
          });
          group.appendChild(btn);
        });
        card.appendChild(group);
        card.addEventListener("click", () => {
          s2Pane = "cards";
          sIdx = k;
          s2Editing = true;
          const firstValid = multiItems.findIndex((x) => !x.sep);
          if (firstValid >= 0 && (!multiItems[sMultiIdx] || multiItems[sMultiIdx].sep)) {
            sMultiIdx = firstValid;
          }
          renderSettings2();
        });
      } else if (typeof s.getOptions === "function") {
        const opts = s.getOptions();
        const curIdx = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
        const canLeft = curIdx > 0;
        const canRight = curIdx < opts.length - 1;

        const ctrl = document.createElement("div");
        ctrl.className = "srow-ctrl";

        if (s.presetTwoTone) {
          const dualSw = document.createElement("span");
          dualSw.className = "s2-color-swatch dual";
          dualSw.style.background = `linear-gradient(135deg, ${ui.accentColor || "#6ee7ff"}, ${ui.highlightColor || "#a855f7"})`;
          ctrl.appendChild(dualSw);
        } else if (s.colorKey) {
          const picker = document.createElement("input");
          picker.type = "color";
          picker.className = "s2-color-swatch";
          picker.style.padding = "0";
          picker.style.cursor = "pointer";
          picker.value = /^#[0-9a-fA-F]{6}$/.test(String(ui[s.colorKey] || "")) ? ui[s.colorKey] : "#6ee7ff";
          picker.setAttribute("aria-label", s.label);
          picker.addEventListener("click", (ev) => ev.stopPropagation());
          picker.addEventListener("input", () => {
            s2Pane = "cards";
            sIdx = k;
            ui[s.colorKey] = picker.value;
            applyStyles();
            updateFocusedSetting2CardDom(k, s);
            scheduleSave();
          });
          ctrl.appendChild(picker);
        }

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "srow-arrow left" + (canLeft ? "" : " disabled");
        leftBtn.disabled = !canLeft;
        leftBtn.setAttribute("aria-label", `Previous option for ${s.label}`);
        leftBtn.innerHTML = ARROW_LEFT_SVG;
        leftBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          s2Pane = "cards";
          sIdx = k;
          if (stepSettingOption(s, -1, false) && zone === "settings") {
            renderSettings2();
            scheduleSave();
          }
        });

        const valEl = document.createElement("span");
        valEl.className = "srow-val";
        valEl.textContent = (opts[curIdx] && opts[curIdx].label) || "";

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "srow-arrow right" + (canRight ? "" : " disabled");
        rightBtn.disabled = !canRight;
        rightBtn.setAttribute("aria-label", `Next option for ${s.label}`);
        rightBtn.innerHTML = ARROW_RIGHT_SVG;
        rightBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          s2Pane = "cards";
          sIdx = k;
          if (stepSettingOption(s, 1, false) && zone === "settings") {
            renderSettings2();
            scheduleSave();
          }
        });

        ctrl.append(leftBtn, valEl, rightBtn);
        card.appendChild(ctrl);

        card.addEventListener("click", () => {
          s2Pane = "cards";
          sIdx = k;
          stepSettingOption(s, 1, true);
          if (zone === "settings") { renderSettings2(); scheduleSave(); }
        });
      } else if (s.action) {
        const act = document.createElement("span");
        const variant = typeof s.getActionVariant === "function" ? s.getActionVariant() : (s.actionVariant || "");
        const disabled = typeof s.isActionDisabled === "function" ? s.isActionDisabled() : Boolean(s.actionDisabled);
        act.className = "srow-act"
          + (variant === "ready" ? " update-ready" : "")
          + (disabled ? " disabled" : "");
        act.innerHTML = `<span>${escapeHtml(s.getActionLabel ? s.getActionLabel() : "Open")}</span>${ARROW_RIGHT_SVG}`;
        card.appendChild(act);
        card.addEventListener("click", () => {
          s2Pane = "cards";
          sIdx = k;
          s2Editing = false;
          if (!disabled) s.run();
          if (zone === "settings") { renderSettings2(); scheduleSave(); }
        });
      } else {
        const ro = document.createElement("span");
        ro.className = "srow-readonly tabular";
        ro.textContent = s.getReadonlyLabel ? s.getReadonlyLabel() : "";
        card.appendChild(ro);
        card.addEventListener("click", () => {
          s2Pane = "cards";
          sIdx = k;
          s2Editing = false;
          if (zone === "settings") renderSettings2();
        });
      }

      cardsBox.appendChild(card);
    });

    const focusCard = cardsBox.querySelector(".s2-card.focus");
    if (focusCard) focusCard.scrollIntoView({ block: "nearest", behavior: "auto" });
    syncS2AnimPreview(false);
  }

  function updateSettings2FocusOnly() {
    const navBtns = document.querySelectorAll("#s2-nav .s2-nav-btn");
    navBtns.forEach((b, idx) => {
      b.classList.toggle("active", idx === settingsCatIdx);
      b.classList.toggle("focus", s2Pane === "nav" && idx === settingsCatIdx);
    });
    syncSettings2FootFocus();
    const hintEl = $(".s2-nav-hint");
    if (hintEl) {
      hintEl.textContent = s2Editing
        ? "Left/Right: Change value · A / B: Done editing"
        : "A: Edit / Select · Left: Categories · LB/RB: Tab · B: Close";
    }
    const cards = document.querySelectorAll("#s2-cards .s2-card");
    cards.forEach((c, idx) => {
      const on = s2Pane === "cards" && idx === sIdx;
      c.classList.toggle("focus", on);
      c.classList.toggle("editing", on && s2Editing);
      c.setAttribute("aria-selected", String(on));
      if (on) c.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
    syncS2AnimPreview(false);
  }

  function updateFocusedSetting2CardDom(idx, s) {
    const box = $("#s2-cards");
    if (!box || !s || typeof s.getOptions !== "function") {
      renderSettings2();
      return;
    }
    const cards = box.querySelectorAll(".s2-card");
    const c = cards[idx];
    if (!c) { renderSettings2(); return; }
    const opts = s.getOptions();
    const curIdx = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
    const canLeft = curIdx > 0;
    const canRight = curIdx < opts.length - 1;
    const valEl = c.querySelector(".srow-val");
    const leftBtn = c.querySelector(".srow-arrow.left");
    const rightBtn = c.querySelector(".srow-arrow.right");
    const dualSw = c.querySelector(".s2-color-swatch.dual");
    const picker = c.querySelector('input[type="color"].s2-color-swatch');
    if (dualSw) dualSw.style.background = `linear-gradient(135deg, ${ui.accentColor || "#6ee7ff"}, ${ui.highlightColor || "#a855f7"})`;
    if (picker && s.colorKey && ui[s.colorKey]) picker.value = ui[s.colorKey];
    if (valEl) valEl.textContent = (opts[curIdx] && opts[curIdx].label) || "";
    if (leftBtn) { leftBtn.disabled = !canLeft; leftBtn.classList.toggle("disabled", !canLeft); }
    if (rightBtn) { rightBtn.disabled = !canRight; rightBtn.classList.toggle("disabled", !canRight); }
    syncS2AnimPreview(false);
  }

  let guideOpen = false;
  let guideFocusIdx = 0;
  let guideSubView = "main"; // "main" | "tasks" | "custom"
  let guideQuickExpanded = false;
  let guideAnimTimer = null;
  let guideAnimGen = 0;
  let guideQuickStatus = {
    muted: false,
    wifi: null,
    bluetooth: null,
    surfshark: null,
  };
  let guideTasksList = [];
  let oskOpen = false;
  let oskValue = "";
  let oskShiftMode = "off"; // "off" | "once" | "caps"
  let lastOskShiftTapAt = 0;
  let oskRowIdx = 0;
  let oskColIdx = 0;
  let oskHeaderFocusIdx = -1; // -1: keyboard grid, 0: Shortcuts btn, 1: Close btn
  let oskListenKey = null;
  let oskListenArmedAt = 0;
  let oskListenBaseline = new Set();
  let oskReturnToInput = null;
  let suppressOskUntil = 0;
  let activeOskInput = null;
  let virtualMouseManual = false;
  let backPaddleToggleOn = false;
  let backPaddlePressedLast = false;
  let mouseModeActive = false;
  let mouseClickLast = false;
  let mouseRightClickLast = false;
  let selectUsedAsModifier = false;
  let virtualCursorX = Math.round(window.innerWidth / 2);
  let virtualCursorY = Math.round(window.innerHeight / 2);

  const OSK_BTN_NAMES = {
    0: "A",
    1: "B",
    2: "X",
    3: "Y",
    4: "LB",
    5: "RB",
    6: "LT",
    7: "RT",
    8: "Select",
    9: "Start",
    10: "L3",
    11: "R3",
    12: "D-Up",
    13: "D-Down",
    14: "D-Left",
    15: "D-Right",
    16: "Guide",
  };
  const OSK_BADGE_SHORT = {
    0: "A",
    1: "B",
    2: "X",
    3: "Y",
    4: "LB",
    5: "RB",
    6: "LT",
    7: "RT",
    8: "Sel",
    9: "Start",
    10: "L3",
    11: "R3",
    16: "Guide",
  };

  const OSK_RAW_LINUX_BTN_NAMES = {
    0: "A",
    1: "B",
    2: "X",
    3: "Y",
    4: "LB",
    5: "RB",
    6: "Select",
    7: "Start",
    8: "Guide",
    9: "L3",
    10: "R3",
  };
  const OSK_RAW_LINUX_BADGE_SHORT = {
    0: "A",
    1: "B",
    2: "X",
    3: "Y",
    4: "LB",
    5: "RB",
    6: "Sel",
    7: "Start",
    8: "Guide",
    9: "L3",
    10: "R3",
  };

  const OSK_HID_BTN_NAMES = {
    0: "A",
    1: "B",
    3: "X",
    4: "Y",
    6: "LB",
    7: "RB",
    8: "LT",
    9: "RT",
    10: "Select",
    11: "Start",
    12: "Guide",
    13: "L3",
    14: "R3",
    15: "D-Left",
    16: "D-Right",
  };
  const OSK_HID_BADGE_SHORT = {
    0: "A",
    1: "B",
    3: "X",
    4: "Y",
    6: "LB",
    7: "RB",
    8: "LT",
    9: "RT",
    10: "Sel",
    11: "Start",
    12: "Guide",
    13: "L3",
    14: "R3",
  };

  let oskLayoutPage = "alpha"; // "alpha" | "symbols"
  let oskReturnContext = null;

  const padAxisBaselines = new Map();

  function getPadAxisBaseline(pad) {
    if (!pad || !pad.axes) return [];
    const axes = Array.from(pad.axes, (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
    const now = performance.now();
    const isStandard = pad.mapping === "standard";
    const isDinput = pad._protocol === "dinput" || isHidGenericPad(pad);
    const isLinuxRawXpadShape = Boolean(pad.buttons && pad.buttons.length === 11 && axes.length >= 6);
    let st = padAxisBaselines.get(pad.index);
    if (!st || !Array.isArray(st.base) || st.base.length !== axes.length) {
      st = {
        base: axes.slice(),
        prev: axes.slice(),
        confirmedCentered: axes.map((v, i) => (isStandard && i < 4) || (isDinput && i < 4 && Math.abs(v) < 0.25)),
        sawPositive: axes.map((v) => v >= 0.25),
        sawMovement: axes.map((v) => Math.abs(v) >= 0.35),
        centerSince: axes.map((v) => (Math.abs(v) < 0.18 ? now : 0)),
        negRestSince: axes.map((v) => (v <= -0.94 ? now : 0)),
      };
      padAxisBaselines.set(pad.index, st);
      return st.base;
    }
    for (let i = 0; i < axes.length; i++) {
      const v = axes[i];
      const pv = st.prev[i] ?? 0;
      if (i === 8 || i === 9) {
        if (Math.abs(v) <= 0.02 || Math.abs(v) > 1.05) st.base[i] = v;
        st.prev[i] = v;
        continue;
      }
      if (isStandard && i < 4) {
        st.base[i] = 0;
        st.confirmedCentered[i] = true;
        st.prev[i] = v;
        continue;
      }
      if (v >= 0.25) st.sawPositive[i] = true;
      if (Math.abs(v) >= 0.35) st.sawMovement[i] = true;
      if (Math.abs(v) < 0.18) {
        if (!st.centerSince[i]) st.centerSince[i] = now;
        if (now - st.centerSince[i] >= 120) {
          if (Math.abs(st.base[i]) > 0.65) {
            st.base[i] = 0;
            st.confirmedCentered[i] = true;
          } else if (st.sawMovement[i] || st.sawPositive[i]) {
            st.confirmedCentered[i] = true;
          }
        }
        st.negRestSince[i] = 0;
      } else {
        st.centerSince[i] = 0;
        const pairIdx = i === 2 ? 5 : 2;
        const pairAtNegRest = (axes[pairIdx] ?? 0) <= -0.94 || (st.base[pairIdx] ?? 0) <= -0.94;
        const isTriggerCand = !isStandard && !isDinput && (i === 2 || i === 5) && (pairAtNegRest || isLinuxRawXpadShape);
        if (isTriggerCand && !st.confirmedCentered[i] && v <= -0.94 && Math.abs(v - pv) <= 0.015) {
          if (!st.negRestSince[i]) st.negRestSince[i] = now;
          if (st.base[i] > -0.65 && !st.sawPositive[i] && now - st.negRestSince[i] >= 450) {
            st.base[i] = v;
          }
        } else {
          st.negRestSince[i] = 0;
        }
      }
      st.prev[i] = v;
    }
    return st.base;
  }

  function resolveRightStickForPad(pad, padBase) {
    const axes = (pad && pad.axes) || [];
    const base = padBase || [];
    const a = (idx) => (typeof axes[idx] === "number" && Number.isFinite(axes[idx]) ? axes[idx] : 0);
    const b = (idx) => (typeof base[idx] === "number" && Number.isFinite(base[idx]) ? base[idx] : 0);
    if (!pad || pad.mapping === "standard" || pad._evdevOnly || axes.length <= 4) {
      return { rx: a(2), ry: a(3) };
    }
    const b2Neg = b(2) <= -0.65;
    const b3Neg = b(3) <= -0.65;
    const b4Center = Math.abs(b(4)) < 0.65;
    const b5Center = Math.abs(b(5)) < 0.65;
    if (axes.length >= 6 && pad._protocol !== "dinput" && b2Neg && !b3Neg && b4Center) {
      return { rx: a(3), ry: a(4) };
    }
    if (axes.length >= 6 && !b2Neg && b3Neg && b5Center) {
      return { rx: a(2), ry: a(5) };
    }
    if (axes.length >= 6 && b2Neg && b3Neg && b4Center && b5Center) {
      return { rx: a(4), ry: a(5) };
    }
    return { rx: a(2), ry: a(3) };
  }

  function isHidGenericPad(pad) {
    const gpMap = ui && ui.gamepad && ui.gamepad.map;
    if (gpMap && gpMap.dockShortcut === 3 && gpMap.grabAction === 4) return true;
    return false;
  }

  function isRawLinuxPad(pad) {
    if (!pad || isHidGenericPad(pad)) return false;
    const isRaw = !pad.mapping || pad.mapping !== "standard";
    if (!isRaw || !pad.buttons || !pad.axes) return false;
    const btnCount = pad.buttons.length;
    if (btnCount < 10 || btnCount > 12) return false;
    if (pad.axes.length >= 8) return true;
    if (pad.axes.length >= 6) {
      const base = getPadAxisBaseline(pad);
      if ((base[2] ?? 0) <= -0.65 || (base[5] ?? 0) <= -0.65) return true;
    }
    return false;
  }

  function lookupMappedButtonName(btnIdx, pad, shortForm = false) {
    const activePad = pad || getFirstActivePad();
    const gpCfg = ui && ui.gamepad;
    const gmap = resolveEffectiveMapForPad(activePad, gpCfg);
    if (gmap && typeof gmap === "object") {
      const pairs = [
        ["confirm", "A", "A"],
        ["back", "B", "B"],
        ["dockShortcut", "X", "X"],
        ["grabAction", "Y", "Y"],
        ["prevTab", "LB", "LB"],
        ["nextTab", "RB", "RB"],
        ["lt", "LT", "LT"],
        ["rt", "RT", "RT"],
        ["select", "Select", "Sel"],
        ["settings", "Start", "Start"],
        ["l3", "L3", "L3"],
        ["r3", "R3", "R3"],
        ["guide", "Guide", "Guide"],
        ["backPaddleLeft", "L4", "L4"],
        ["backPaddleRight", "R4", "R4"],
        ["dpadUp", "D-Up", "Up"],
        ["dpadDown", "D-Down", "Dn"],
        ["dpadLeft", "D-Left", "Lt"],
        ["dpadRight", "D-Right", "Rt"],
      ];
      for (const [k, fullLbl, shortLbl] of pairs) {
        if (gmap[k] === btnIdx) return shortForm ? shortLbl : fullLbl;
      }
    }
    if (isHidGenericPad(activePad)) {
      const tbl = shortForm ? OSK_HID_BADGE_SHORT : OSK_HID_BTN_NAMES;
      if (tbl[btnIdx]) return tbl[btnIdx];
    }
    if (isRawLinuxPad(activePad)) {
      const tbl = shortForm ? OSK_RAW_LINUX_BADGE_SHORT : OSK_RAW_LINUX_BTN_NAMES;
      if (tbl[btnIdx]) return tbl[btnIdx];
    }
    return null;
  }

  function formatOskBindingLabel(spec, pad = null) {
    if (typeof spec === "number") {
      const mapped = lookupMappedButtonName(spec, pad, false);
      if (mapped) return mapped;
      return OSK_BTN_NAMES[spec] || ("Button " + spec);
    }
    if (typeof spec === "string") return spec;
    return "Unassigned";
  }

  function formatOskKeyBadge(spec, pad = null) {
    if (typeof spec === "number") {
      const mapped = lookupMappedButtonName(spec, pad, true);
      if (mapped) return mapped;
      return OSK_BADGE_SHORT[spec] || ("B" + spec);
    }
    if (typeof spec === "string") return spec.slice(0, 5);
    return "";
  }

  function startOskShortcutListen(key) {
    if (!key) return;
    oskListenKey = key;
    oskListenArmedAt = performance.now() + 260;
    oskListenBaseline = new Set();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.buttons) continue;
      p.buttons.forEach((b, idx) => {
        if (b && (b.pressed || b.value > 0.28)) oskListenBaseline.add(`${p.index}:${idx}`);
      });
    }
    toast("Press any controller button to bind (Esc cancels)");
    wakeInputLoop("osk-listen");
    if (zone === "settings") renderActiveSettings();
  }

  const GUIDE_BUILT_IN_TILES = [
    {
      id: "mute",
      label: "Mute All",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>',
    },
    {
      id: "mic_mute",
      label: "Mic Mute",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/><path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8"/></svg>',
    },
    {
      id: "fps_hud",
      label: "FPS Overlay",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="M6 14l3-4 3 2.5 3.5-5 2.5 3.5"/></svg>',
    },
    {
      id: "screenshot",
      label: "Screenshot",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    },
    {
      id: "game_mode",
      label: "Game Mode",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    },
    {
      id: "night_light",
      label: "Night Light",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>',
    },
    {
      id: "stay_awake",
      label: "Stay Awake",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 010 8h-1"/><path d="M2 8h16v9a4 4 0 01-4 4H6a4 4 0 01-4-4V8z"/><path d="M6 1v3M10 1v3M14 1v3"/></svg>',
    },
    {
      id: "wifi",
      label: "Wi-Fi",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0114.08 0"/><path d="M1.42 9a16 16 0 0121.16 0"/><path d="M8.53 16.11a6 6 0 016.95 0"/><circle cx="12" cy="20" r="1"/></svg>',
    },
    {
      id: "bluetooth",
      label: "Bluetooth",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5l11 11L12 23V1l5.5 5.5-11 11"/></svg>',
    },
    {
      id: "airplane_mode",
      label: "Airplane",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>',
    },
    {
      id: "dnd",
      label: "Do Not Disturb",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/><line x1="2" y1="2" x2="22" y2="22"/></svg>',
    },
    {
      id: "touchpad",
      label: "Touchpad",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15h18M12 15v5"/></svg>',
    },
    {
      id: "brightness_down",
      label: "Bright −",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
    },
    {
      id: "brightness_up",
      label: "Bright +",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v3M12 20v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M1 12h3M20 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12"/></svg>',
    },
    {
      id: "mouse_mode",
      label: "Mouse Mode",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 6v4"/></svg>',
    },
    {
      id: "surfshark",
      label: "Surfshark",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 4v6c0 5.5-3.8 10-8 11-4.2-1-8-5.5-8-11V6l8-4z"/><path d="M9 12l2 2 4-4"/></svg>',
    },
    {
      id: "system_monitor",
      label: "Sys Monitor",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
    },
    {
      id: "console",
      label: "Console",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
    },
    {
      id: "calculator",
      label: "Calculator",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2.5"/><path d="M8 6h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M16 15h0M8 19h4M16 19h0"/></svg>',
    },
    {
      id: "dolphin",
      label: "Dolphin",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6a2 2 0 012-2h4.2l1.8 2H19a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z"/></svg>',
    },
    {
      id: "pc_settings",
      label: "PC Settings",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l-.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
    },
    {
      id: "osk",
      label: "Keyboard",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h2M10 9h2M14 9h2M18 9h0M6 13h2M10 13h2M14 13h4M8 16h8"/></svg>',
    },
    {
      id: "music",
      label: "Theme Music",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    },
  ];

  const OSK_ROWS_ALPHA = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "Backspace"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
    ["Shift", "z", "x", "c", "v", "b", "n", "m", "Clear"],
    ["?123", "Space", ".", "-", "Enter"],
  ];

  const OSK_ROWS_SYMBOLS = [
    ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")", "Backspace"],
    ["-", "_", "=", "+", "[", "]", "{", "}", "\\", "|"],
    [";", ":", "'", "\"", ",", ".", "<", ">", "/", "?"],
    ["~", "`", "€", "£", "¥", "°", "•", "©", "Clear"],
    ["ABC", "Space", "/", ":", "Enter"],
  ];

  function getActiveOskRows() {
    return oskLayoutPage === "symbols" ? OSK_ROWS_SYMBOLS : OSK_ROWS_ALPHA;
  }

  function ensureQuickControlsConfig() {
    if (!ui.quickControls || typeof ui.quickControls !== "object") {
      ui.quickControls = window.LauncherState.defaultUiConfig().quickControls;
    }
    if (ui.quickControls.cols !== 4 && ui.quickControls.cols !== 5) ui.quickControls.cols = 4;
    const legacyIdMap = {
      mouseMode: "mouse_mode",
      sysmon: "system_monitor",
      pcSettings: "pc_settings",
      themeMusic: "music",
    };
    if (!Array.isArray(ui.quickControls.enabledIds)) {
      ui.quickControls.enabledIds = GUIDE_BUILT_IN_TILES.map((t) => t.id);
      ui.quickControls.v050Seeded = true;
    } else {
      ui.quickControls.enabledIds = Array.from(new Set(
        ui.quickControls.enabledIds.map((id) => legacyIdMap[id] || id).filter(Boolean)
      ));
      if (!ui.quickControls.v050Seeded && !ui.quickControls.customized) {
        const addDefaults = ["mouse_mode", "fps_hud", "game_mode", "night_light", "stay_awake", "mic_mute", "airplane_mode", "dnd", "touchpad", "brightness_down", "brightness_up"];
        addDefaults.forEach((id) => {
          if (!ui.quickControls.enabledIds.includes(id)) ui.quickControls.enabledIds.push(id);
        });
        ui.quickControls.v050Seeded = true;
      } else if (!ui.quickControls.customized && !ui.quickControls.enabledIds.includes("mouse_mode")) {
        ui.quickControls.enabledIds.push("mouse_mode");
      }
      if (!ui.quickControls.v0923Seeded && !ui.quickControls.enabledIds.includes("screenshot")) {
        const fpsIdx = ui.quickControls.enabledIds.indexOf("fps_hud");
        if (fpsIdx >= 0) ui.quickControls.enabledIds.splice(fpsIdx + 1, 0, "screenshot");
        else ui.quickControls.enabledIds.unshift("screenshot");
        ui.quickControls.v0923Seeded = true;
      }
    }
    if (!Array.isArray(ui.quickControls.customTiles)) {
      ui.quickControls.customTiles = [];
    }
    return ui.quickControls;
  }

  function ensurePerformanceHudConfig() {
    if (!ui.performanceHud || typeof ui.performanceHud !== "object") {
      ui.performanceHud = { enabled: false, mangohud: true, position: "top-center", level: "compact" };
    }
    const validPositions = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];
    if (!validPositions.includes(ui.performanceHud.position)) {
      ui.performanceHud.position = "top-center";
    }
    if (ui.performanceHud.level === "minimal") {
      ui.performanceHud.level = "fps";
    }
    if (!["fps", "compact", "detailed"].includes(ui.performanceHud.level)) {
      ui.performanceHud.level = "compact";
    }
    return ui.performanceHud;
  }

  function applyGuideSide() {
    const ov = $("#guide-overlay");
    if (!ov) return;
    ov.classList.toggle("side-left", ui.guideSide === "left");
  }

  function getGuideFocusTargets() {
    const ov = $("#guide-overlay");
    if (!ov || !guideOpen) return [];
    return getModalTargets(ov, "button:not(:disabled), input:not(:disabled), select:not(:disabled)");
  }

  function updateGuideFocusRing() {
    let targets = getGuideFocusTargets();
    if (!targets.length) {
      const ov = $("#guide-overlay");
      if (ov && guideOpen) {
        targets = [...ov.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)")]
          .filter((el) => !el.closest(".hidden") && getComputedStyle(el).display !== "none");
      }
    }
    if (!targets.length) return;
    if (guideFocusIdx >= targets.length) guideFocusIdx = targets.length - 1;
    if (guideFocusIdx < 0) guideFocusIdx = 0;
    targets.forEach((el, idx) => {
      const on = idx === guideFocusIdx;
      el.classList.toggle("keyfocus", on);
      if (on) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }

  let mouseBadgeOffTimer = null;

  function syncMouseModeUi(opts = {}) {
    const bpModeEl = $("#guide-bp-mode");
    if (bpModeEl && ui.gamepad) {
      bpModeEl.value = ui.gamepad.backPaddleMode || "hold";
    }
    const cur = $("#virtual-cursor");
    const badge = $("#mouse-mode-badge");
    const useSystemPointer = isSystemMouseHandledByService();
    const activeNow = useSystemPointer ? Boolean(inputServiceState.mouseActive) : Boolean(mouseModeActive);
    if (cur) {
      // Never show the duplicate DOM cursor when buildslate-input drives /dev/uinput directly
      cur.classList.toggle("hidden", !mouseModeActive || useSystemPointer);
      cur.style.transform = `translate3d(${Math.round(virtualCursorX)}px, ${Math.round(virtualCursorY)}px, 0)`;
    }
    if (badge) {
      if (mouseBadgeOffTimer) {
        clearTimeout(mouseBadgeOffTimer);
        mouseBadgeOffTimer = null;
      }
      if (activeNow) {
        badge.textContent = useSystemPointer ? "Mouse Mode: ON" : "Virtual Mouse: ON";
        badge.classList.remove("off", "hidden");
      } else if (opts && opts.flashOff) {
        badge.textContent = useSystemPointer ? "Mouse Mode: OFF" : "Virtual Mouse: OFF";
        badge.classList.add("off");
        badge.classList.remove("hidden");
        mouseBadgeOffTimer = setTimeout(() => {
          badge.classList.add("hidden");
          badge.classList.remove("off");
          mouseBadgeOffTimer = null;
        }, 1600);
      } else {
        badge.classList.add("hidden");
        badge.classList.remove("off");
      }
    }
    if (mouseModeActive && !useSystemPointer) wakeInputLoop("mouse-mode");
  }

  async function checkSteamSilentConfigPrompt(force = false) {
    if (!force && (ui.steamSilentConfigConsent === "accepted" || ui.steamSilentConfigConsent === "declined")) {
      return;
    }
    if (!force && (confirmActionState || zone !== "rows")) return;
    try {
      const r = await fetch("/api/steam/config-status");
      if (!r.ok) return;
      const st = await r.json().catch(() => null);
      if (!st || !st.ok) return;
      if (!st.needsSilentConfig) {
        if (force) toast("Steam is already configured for silent startup (no Big Picture popup)");
        return;
      }
      confirmAction({
        title: "Configure Steam Silent Startup?",
        body: "Steam is currently set to open in Big Picture or fullscreen when BuildSlateDE starts. Allow BuildSlateDE to back up your local Steam config files (.bak) and disable Big Picture startup + enable Start Minimized?",
        confirmLabel: "Allow & Configure",
        cancelLabel: "Not Now (B)",
        tone: "primary",
        onConfirm: async () => {
          ui.steamSilentConfigConsent = "accepted";
          scheduleSave();
          try {
            const ar = await fetch("/api/steam/apply-silent-config", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ confirmed: true }),
            });
            const aj = await ar.json().catch(() => ({}));
            if (ar.ok && aj.ok) {
              toast(aj.message || "Steam configured for silent background startup");
            } else {
              toast((aj && aj.error) || "Could not update Steam config");
            }
          } catch (e) {
            toast("Steam config update failed");
          }
        },
        onCancel: () => {
          ui.steamSilentConfigConsent = "declined";
          scheduleSave();
        },
      });
    } catch (e) {}
  }

  /* ---------- Per-App Audio Mixer (PipeWire / PulseAudio) ---------- */
  let guideAppAudioStreams = [];
  let guideAppAudioOpen = false;

  function syncGuideAppAudioAccordionUi() {
    const toggleBtn = $("#guide-app-audio-toggle");
    const panel = $("#guide-app-audio-panel");
    const countEl = $("#guide-app-audio-count");
    if (countEl) countEl.textContent = `(${guideAppAudioStreams.length})`;
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", guideAppAudioOpen ? "true" : "false");
      toggleBtn.classList.toggle("open", guideAppAudioOpen);
    }
    if (panel) panel.classList.toggle("hidden", !guideAppAudioOpen);
  }

  async function refreshGuideAppAudio() {
    const listEl = $("#guide-app-audio-list");
    try {
      const r = await fetch("/api/system/app-audio");
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j && Array.isArray(j.streams)) {
          guideAppAudioStreams = j.streams;
        }
      }
    } catch (e) {}
    syncGuideAppAudioAccordionUi();
    if (!listEl) return;
    if (!guideAppAudioStreams.length) {
      listEl.innerHTML = '<div class="guide-task-empty">No active app audio streams detected.</div>';
      return;
    }
    listEl.innerHTML = "";
    if (!ui.audioAppAliases || typeof ui.audioAppAliases !== "object") {
      ui.audioAppAliases = {};
    }
    guideAppAudioStreams.forEach((stream) => {
      const row = document.createElement("div");
      row.className = "guide-app-audio-row";

      const head = document.createElement("div");
      head.className = "guide-app-audio-head";

      const appKey = String(stream.appKey || stream.rawName || stream.app || stream.name || stream.id || "").toLowerCase();
      const friendlyName = (appKey && ui.audioAppAliases[appKey]) || stream.name || stream.app || "App Stream";

      const nameWrap = document.createElement("div");
      nameWrap.className = "guide-app-audio-name-wrap";

      const nameEl = document.createElement("span");
      nameEl.className = "guide-app-audio-name";
      nameEl.textContent = friendlyName;

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "guide-app-audio-rename-btn";
      renameBtn.title = "Rename app audio label";
      renameBtn.textContent = "✎";

      nameWrap.append(nameEl, renameBtn);

      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "ed-mini guide-app-mute-btn" + (stream.muted ? " active muted" : "");
      muteBtn.textContent = stream.muted ? "Muted" : "Mute";

      const rawVol = Number(stream.volume ?? 1);
      const pct = Math.max(0, Math.min(100, Math.round(rawVol > 1.5 ? rawVol : rawVol * 100)));
      stream.volume = pct / 100;
      const valEl = document.createElement("span");
      valEl.className = "guide-app-audio-pct tabular";
      valEl.textContent = pct + "%";

      head.append(nameWrap, valEl, muteBtn);

      const renameRow = document.createElement("div");
      renameRow.className = "guide-app-audio-rename-row hidden";
      const renameInput = document.createElement("input");
      renameInput.type = "text";
      renameInput.className = "guide-app-audio-rename-input";
      renameInput.placeholder = "Custom app name (leave blank to reset)";
      renameInput.value = (appKey && ui.audioAppAliases[appKey]) || friendlyName;
      const renameSaveBtn = document.createElement("button");
      renameSaveBtn.type = "button";
      renameSaveBtn.className = "ed-mini";
      renameSaveBtn.textContent = "Save";
      renameRow.append(renameInput, renameSaveBtn);

      const commitRename = () => {
        const nextVal = String(renameInput.value || "").trim();
        if (!ui.audioAppAliases || typeof ui.audioAppAliases !== "object") ui.audioAppAliases = {};
        if (nextVal) {
          ui.audioAppAliases[appKey] = nextVal;
          nameEl.textContent = nextVal;
        } else {
          delete ui.audioAppAliases[appKey];
          nameEl.textContent = stream.name || stream.app || "App Stream";
        }
        renameRow.classList.add("hidden");
        scheduleSave();
        persistUiConfig();
        toast(nextVal ? `Renamed audio slider to "${nextVal}"` : "Reset audio slider name");
      };
      renameBtn.addEventListener("click", () => {
        const willOpen = renameRow.classList.contains("hidden");
        renameRow.classList.toggle("hidden", !willOpen);
        if (willOpen) {
          renameInput.value = nameEl.textContent || "";
          renameInput.focus();
        }
        if (guideOpen && guideSubView === "main") updateGuideFocusRing();
      });
      renameSaveBtn.addEventListener("click", commitRename);
      renameInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          commitRename();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          renameRow.classList.add("hidden");
        }
      });

      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.value = String(pct);
      slider.className = "guide-app-audio-slider";
      slider.setAttribute("aria-label", `${friendlyName} volume`);

      let audioSendTimer = null;
      slider.addEventListener("input", () => {
        const nextPct = Math.max(0, Math.min(100, Number(slider.value) || 0));
        valEl.textContent = nextPct + "%";
        stream.volume = nextPct / 100;
        if (nextPct > 0 && stream.muted) {
          stream.muted = false;
          muteBtn.classList.remove("active", "muted");
          muteBtn.textContent = "Mute";
        }
        clearTimeout(audioSendTimer);
        audioSendTimer = setTimeout(() => {
          fetch("/api/system/app-audio", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: stream.id, volume: stream.volume, muted: nextPct > 0 ? false : undefined }),
          }).catch(() => {});
        }, 65);
      });

      muteBtn.addEventListener("click", async () => {
        stream.muted = !stream.muted;
        muteBtn.classList.toggle("active", stream.muted);
        muteBtn.classList.toggle("muted", stream.muted);
        muteBtn.textContent = stream.muted ? "Muted" : "Mute";
        try {
          await fetch("/api/system/app-audio", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: stream.id, muted: stream.muted }),
          });
        } catch (e) {}
      });

      row.append(head, renameRow, slider);
      listEl.appendChild(row);
    });
    if (guideOpen && guideSubView === "main") updateGuideFocusRing();
  }

  /* ---------- Performance Telemetry & Floating FPS HUD ---------- */
  let perfTelemetry = null;
  let perfPollTimer = null;

  async function syncPerformanceOverlayConfig() {
    const cfg = ensurePerformanceHudConfig();
    renderPerfHudOverlay();
    renderGuidePerfView();
    renderGuideQuickGrid();
    scheduleSave();
    try {
      await fetch("/api/system/performance-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
    } catch (e) {}
    syncPerformancePolling();
  }

  function renderPerfHudOverlay() {
    const el = $("#perf-hud-overlay");
    if (!el) return;
    const cfg = ensurePerformanceHudConfig();
    const p = perfTelemetry || {};
    const hideBecauseNative = Boolean(
      IS_GUIDE_OVERLAY_ONLY || (p.nativeOverlayActive && p.nativeOverlayLayerShell)
    );
    const show = Boolean(cfg.enabled) && !hideBecauseNative;
    el.classList.toggle("hidden", !show);
    el.classList.remove(
      "pos-top-left", "pos-top-center", "pos-top-right",
      "pos-bottom-left", "pos-bottom-center", "pos-bottom-right"
    );
    el.classList.add("pos-" + cfg.position);
    if (!show) return;
    const fps = p.fps !== undefined && p.fps !== null ? Math.round(Number(p.fps)) : "--";
    const ft = (p.frametimeMs ?? p.frameTimeMs) !== undefined && (p.frametimeMs ?? p.frameTimeMs) !== null
      ? Number(p.frametimeMs ?? p.frameTimeMs).toFixed(1)
      : "--";
    const cpu = p.cpuPct !== undefined && p.cpuPct !== null ? Math.round(Number(p.cpuPct)) + "%" : "--%";
    const gpu = p.gpuPct !== undefined && p.gpuPct !== null ? Math.round(Number(p.gpuPct)) + "%" : "--%";
    const temp = p.gpuTempC || p.cpuTempC || null;
    const tempTxt = temp ? `${Math.round(Number(temp))}°C` : "--°C";
    const ramTxt = p.ramUsedGb !== undefined && p.ramTotalGb
      ? `${Number(p.ramUsedGb).toFixed(1)}/${Number(p.ramTotalGb).toFixed(0)}G`
      : "--";

    if (cfg.level === "fps") {
      el.innerHTML = `<span class="perf-hud-chip fps accent tabular"><b>FPS</b> ${escapeHtml(String(fps))}</span>`;
    } else if (cfg.level === "detailed") {
      el.innerHTML = `
        <span class="perf-hud-chip fps accent tabular"><b>FPS</b> ${escapeHtml(String(fps))}</span>
        <span class="perf-hud-chip tabular"><b>FT</b> ${escapeHtml(String(ft))}ms</span>
        <span class="perf-hud-chip tabular"><b>CPU</b> ${escapeHtml(cpu)}</span>
        <span class="perf-hud-chip tabular"><b>GPU</b> ${escapeHtml(gpu)}</span>
        <span class="perf-hud-chip tabular"><b>TEMP</b> ${escapeHtml(tempTxt)}</span>
        <span class="perf-hud-chip tabular"><b>RAM</b> ${escapeHtml(ramTxt)}</span>
      `;
    } else {
      el.innerHTML = `
        <span class="perf-hud-chip fps accent tabular"><b>FPS</b> ${escapeHtml(String(fps))}</span>
        <span class="perf-hud-chip tabular"><b>CPU</b> ${escapeHtml(cpu)}</span>
        <span class="perf-hud-chip tabular"><b>GPU</b> ${escapeHtml(gpu)}</span>
        ${temp ? `<span class="perf-hud-chip tabular">${escapeHtml(tempTxt)}</span>` : ""}
      `;
    }
  }

  function renderGuidePerfView() {
    renderGuideWidthControl();
    const cfg = ensurePerformanceHudConfig();
    const p = perfTelemetry || {};
    const activeEl = $("#perf-active-title");
    if (activeEl) {
      activeEl.textContent = p.activeGame || (launchedSession && launchedSession.title) || "System Idle";
    }
    const fpsEl = $("#perf-fps-val");
    if (fpsEl) fpsEl.textContent = p.fps !== undefined && p.fps !== null ? `${Math.round(Number(p.fps))} FPS` : "-- FPS";
    const ftVal = p.frametimeMs ?? p.frameTimeMs;
    const ftEl = $("#perf-ft-val");
    if (ftEl) ftEl.textContent = ftVal !== undefined && ftVal !== null ? `${Number(ftVal).toFixed(1)} ms frame` : "-- ms frame";
    const cpuEl = $("#perf-cpu-val");
    if (cpuEl) cpuEl.textContent = p.cpuPct !== undefined && p.cpuPct !== null ? `${Math.round(Number(p.cpuPct))}%` : "--%";
    const cpuTempEl = $("#perf-cpu-temp");
    if (cpuTempEl) cpuTempEl.textContent = p.cpuTempC ? `${Math.round(Number(p.cpuTempC))} °C` : "-- °C";
    const gpuEl = $("#perf-gpu-val");
    if (gpuEl) gpuEl.textContent = p.gpuPct !== undefined && p.gpuPct !== null ? `${Math.round(Number(p.gpuPct))}%` : "--%";
    const gpuTempEl = $("#perf-gpu-temp");
    if (gpuTempEl) gpuTempEl.textContent = p.gpuTempC ? `${Math.round(Number(p.gpuTempC))} °C` : "-- °C";
    const ramEl = $("#perf-ram-val");
    if (ramEl) {
      ramEl.textContent = p.ramUsedGb !== undefined && p.ramTotalGb
        ? `${Number(p.ramUsedGb).toFixed(1)} / ${Number(p.ramTotalGb).toFixed(1)} GB`
        : "-- GB";
    }
    const ramSubEl = $("#perf-ram-sub");
    if (ramSubEl) ramSubEl.textContent = p.ramPct !== undefined && p.ramPct !== null ? `${Math.round(Number(p.ramPct))}% used` : "--% used";

    const hudBtn = $("#perf-hud-toggle-btn");
    if (hudBtn) {
      hudBtn.textContent = cfg.enabled ? "On" : "Off";
      hudBtn.classList.toggle("primary", Boolean(cfg.enabled));
    }
    const mhBtn = $("#perf-mangohud-toggle-btn");
    if (mhBtn) {
      mhBtn.textContent = cfg.mangohud ? "On" : "Off";
      mhBtn.classList.toggle("primary", Boolean(cfg.mangohud));
    }
    const mhNote = $("#perf-mangohud-note");
    if (mhNote) {
      const nativeLine = p.nativeOverlayActive && p.nativeOverlayLayerShell
        ? `Wayland layer-shell overlay active (${p.nativeOverlayBackend || "layer-shell"}${p.guideLayerActive ? ", transparent Guide enabled" : ""}) — stays visible above all apps & games.`
        : (p.nativeOverlayActive
          ? `Fallback overlay active (${p.nativeOverlayBackend || "window"}, no Wayland layer-shell) — install gtk4-layer-shell for above-fullscreen HUD & transparent Guide.`
          : (p.nativeOverlayBackend && p.nativeOverlayBackend !== "none" && p.nativeOverlayBackend !== "preview"
            ? `Overlay host stopped (${p.nativeOverlayBackend}) — toggle Floating HUD or check ~/.config/buildslate-de/overlay.log.`
            : "In-window HUD active; on Linux Wayland, install gtk4-layer-shell to float HUD & Guide above all apps & games."));
      const mhLine = (p.mangohudAvailable === false || p.mangohudInstalled === false)
        ? "MangoHud not detected on PATH — install mangohud to read live Vulkan/OpenGL FPS (home screen & web apps show -- FPS)."
        : "MangoHud detected — live FPS reads from Vulkan/OpenGL games & apps (home screen, browsers & non-3D apps show -- FPS).";
      mhNote.textContent = `${nativeLine} ${mhLine}`;
    }
    const posSel = $("#perf-pos-select");
    if (posSel) posSel.value = cfg.position;
    const lvlSel = $("#perf-level-select");
    if (lvlSel) lvlSel.value = cfg.level;
    renderGuideUpdateSection();
  }

  function renderGuideUpdateSection() {
    const u = getSettingsUpdateUi();
    const verEl = $("#guide-update-ver");
    if (verEl) {
      const v = String((window.LIBRARY && window.LIBRARY.version) || "0.7.41").replace(/^v/i, "");
      verEl.textContent = `Web Shell · v${v}`;
    }
    const titleEl = $("#guide-update-title");
    if (titleEl) titleEl.textContent = u.label || "System Update";
    const descEl = $("#guide-update-desc");
    if (descEl) descEl.textContent = u.desc || "Check GitHub for new BuildSlateDE releases and install updates in place.";

    const progWrap = $("#guide-update-prog-wrap");
    const progLbl = $("#guide-update-prog-label");
    const progPct = $("#guide-update-prog-pct");
    const progFill = $("#guide-update-prog-fill");
    const hasProg = u.progressPct !== null && u.progressPct !== undefined && Number.isFinite(Number(u.progressPct));
    if (progWrap) progWrap.classList.toggle("hidden", !hasProg);
    if (hasProg) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(u.progressPct))));
      if (progLbl) progLbl.textContent = u.progressLabel || u.desc || "Updating…";
      if (progPct) progPct.textContent = `${pct}%`;
      if (progFill) progFill.style.width = `${pct}%`;
    }

    const actBtn = $("#guide-update-action-btn");
    if (actBtn) {
      actBtn.textContent = u.actionLabel || "Check for Updates";
      actBtn.disabled = Boolean(u.disabled);
      actBtn.classList.toggle("primary", u.actionVariant === "ready");
    }

    const recheckBtn = $("#guide-update-recheck-btn");
    if (recheckBtn) {
      const showRecheck = !u.disabled && (u.mode === "install" || u.mode === "confirm_unverified");
      recheckBtn.classList.toggle("hidden", !showRecheck);
      recheckBtn.disabled = Boolean(u.disabled);
    }

    const nativeBtn = $("#guide-switch-native-btn");
    const nativeNote = $("#guide-native-note");
    const uiInfo = (window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function")
      ? window.DesktopShell.getUiModeInfo()
      : null;
    if (nativeBtn) {
      if (uiInfo && uiInfo.canSwitchToNative === false) {
        nativeBtn.textContent = "Native Shell Unavailable";
        nativeBtn.disabled = true;
      } else if (uiInfo && uiInfo.lastError) {
        nativeBtn.textContent = "Retry Native Shell";
        nativeBtn.disabled = false;
      } else {
        nativeBtn.textContent = "Switch to Native Shell";
        nativeBtn.disabled = false;
      }
    }
    const forceBtn = $("#guide-force-native-btn");
    if (forceBtn) {
      const forced = Boolean(uiInfo && uiInfo.forceNative);
      forceBtn.textContent = forced ? "Force Native on Boot: On" : "Force Native on Boot: Off";
      forceBtn.classList.toggle("primary", forced);
    }
    const nativeCopyBtn = $("#guide-native-copy-btn");
    if (nativeCopyBtn) {
      nativeCopyBtn.classList.toggle("hidden", !(uiInfo && uiInfo.lastError));
    }
    if (nativeNote) {
      let noteText = "";
      if (uiInfo && uiInfo.lastError) noteText = uiInfo.lastError;
      else if (uiInfo && uiInfo.canSwitchToNative === false) {
        noteText = uiInfo.nativeEntryExists === false
          ? "Native shell files are not installed yet."
          : "PySide6 is not installed yet — run System Update to install it automatically.";
      }
      nativeNote.textContent = noteText;
      nativeNote.classList.toggle("hidden", !noteText);
    }
    const modeReason = $("#shell-mode-reason");
    if (modeReason) {
      let reasonText = "";
      if (uiInfo && uiInfo.lastError) reasonText = uiInfo.lastError;
      else if (uiInfo && uiInfo.canSwitchToNative === false) {
        reasonText = uiInfo.nativeEntryExists === false
          ? "Native shell files are missing."
          : "PySide6 is missing — run System Update.";
      }
      modeReason.textContent = reasonText;
      modeReason.classList.toggle("hidden", !reasonText);
    }

    if (guideOpen && guideSubView === "perf") {
      const activeFocused = document.querySelector("#guide-overlay .keyfocus");
      if (!activeFocused || activeFocused.disabled || activeFocused.classList.contains("hidden")) {
        updateGuideFocusRing();
      }
    }
  }

  async function refreshPerformanceTelemetry() {
    try {
      const r = await fetch("/api/system/performance");
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j) perfTelemetry = j;
      }
    } catch (e) {}
    renderGuidePerfView();
    renderPerfHudOverlay();
  }

  function syncPerformancePolling() {
    const cfg = ensurePerformanceHudConfig();
    const needPoll = Boolean(cfg.enabled) || (guideOpen && guideSubView === "perf");
    if (needPoll && !perfPollTimer) {
      refreshPerformanceTelemetry();
      perfPollTimer = setInterval(refreshPerformanceTelemetry, 1200);
    } else if (!needPoll && perfPollTimer) {
      clearInterval(perfPollTimer);
      perfPollTimer = null;
    }
  }

  /* ---------- Power & Session Modal ---------- */
  let powerPrevZone = "rows";
  let powerFocusIdx = 0;
  let powerPendingAction = null;

  const POWER_ACTION_META = {
    lock: { label: "Lock Screen", destructive: false },
    suspend: { label: "Suspend PC", destructive: false },
    switch_session: { label: "Switch Desktop Environment", destructive: true, desc: "Return to your Linux display manager (SDDM / GDM) to pick another desktop session?" },
    logout: { label: "Log Out of BuildSlateDE", destructive: true, desc: "Close open desktop windows and end your BuildSlateDE session?" },
    restart_shell: { label: "Restart Desktop Shell", destructive: false },
    minimize: { label: "Minimize Shell", destructive: false },
    restart_launcher: { label: "Restart Desktop Shell", destructive: false },
    exit_launcher: { label: "Log Out of BuildSlateDE", destructive: true, desc: "Close open desktop windows and end your BuildSlateDE session?" },
    hibernate: { label: "Hibernate PC", destructive: true, desc: "Save current system state to disk and power off the PC?" },
    reboot: { label: "Reboot PC", destructive: true, desc: "Close all open applications and restart the PC now?" },
    shutdown: { label: "Shut Down PC", destructive: true, desc: "Close all open applications and shut down the PC now?" },
  };

  function getPowerTargets() {
    const modal = $("#power-modal");
    if (!modal || zone !== "power") return [];
    return getModalTargets(modal, "button:not(:disabled)");
  }

  function updatePowerFocusRing(resetInitial = false) {
    const targets = getPowerTargets();
    if (!targets.length) return;
    if (resetInitial || powerFocusIdx < 0 || powerFocusIdx >= targets.length) {
      powerFocusIdx = powerPendingAction
        ? Math.max(0, targets.indexOf($("#power-confirm-ok")))
        : getInitialContentFocusIdx(targets);
    }
    targets.forEach((el, idx) => {
      const isFoc = idx === powerFocusIdx;
      el.classList.toggle("keyfocus", isFoc);
      el.classList.toggle("focus", isFoc);
      if (isFoc && typeof el.focus === "function") el.focus();
    });
  }

  function hidePowerConfirm() {
    powerPendingAction = null;
    $("#power-confirm-view")?.classList.add("hidden");
    $("#power-main-view")?.classList.remove("hidden");
    updatePowerFocusRing(true);
  }

  function showPowerConfirm(actionId) {
    const meta = POWER_ACTION_META[actionId];
    if (!meta) return;
    powerPendingAction = actionId;
    const titleEl = $("#power-confirm-title");
    const descEl = $("#power-confirm-desc");
    const okBtn = $("#power-confirm-ok");
    if (titleEl) titleEl.textContent = meta.label + "?";
    if (descEl) descEl.textContent = meta.desc || "Are you sure you want to proceed?";
    if (okBtn) okBtn.textContent = "Confirm " + meta.label;
    $("#power-main-view")?.classList.add("hidden");
    $("#power-confirm-view")?.classList.remove("hidden");
    updatePowerFocusRing(true);
  }

  function openPowerModal() {
    const modal = $("#power-modal");
    if (!modal) return;
    if (guideOpen) closeGuide({ resumeGame: false });
    if (zone !== "power") powerPrevZone = zone;
    powerPendingAction = null;
    $("#power-confirm-view")?.classList.add("hidden");
    $("#power-main-view")?.classList.remove("hidden");
    modal.classList.remove("hidden");
    zone = "power";
    powerFocusIdx = -1;
    updatePowerFocusRing(true);
  }

  function closePowerModal() {
    const modal = $("#power-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    powerPendingAction = null;
    zone = powerPrevZone && powerPrevZone !== "power" ? powerPrevZone : "rows";
    updateFocusVisuals();
  }

  async function executePowerAction(actionId, confirmed = false) {
    const meta = POWER_ACTION_META[actionId];
    if (!meta) return;
    if (meta.destructive && !confirmed) {
      showPowerConfirm(actionId);
      return;
    }
    closePowerModal();
    if (actionId === "lock" && window.DesktopShell) {
      window.DesktopShell.lock();
    }
    try {
      const r = await fetch("/api/system/power", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionId, confirmed: true }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        if (actionId !== "lock") {
          toast(j.message || `${meta.label} triggered`);
        }
        if (actionId === "exit_launcher" || actionId === "exit" || actionId === "logout") {
          if (window.LIBRARY && window.LIBRARY.live) {
            setTimeout(() => {
              try { window.close(); } catch (e) {}
            }, 250);
          }
        }
      } else {
        toast((j && (j.error || j.message)) || `${meta.label} failed`);
      }
    } catch (e) {
      toast("Power helper unavailable");
    }
  }

  let _lastSeenVolumeSeq = -1;
  let _hwVolumePollTimer = null;

  function _resolveVolumePct(j) {
    if (!j || typeof j !== "object") return null;
    if (typeof j.volumePct === "number" && Number.isFinite(j.volumePct)) {
      return Math.max(0, Math.min(100, Math.round(j.volumePct)));
    }
    if (typeof j.volume === "number" && Number.isFinite(j.volume)) {
      return Math.max(0, Math.min(100, Math.round(j.volume > 1 ? j.volume : j.volume * 100)));
    }
    return null;
  }

  function _syncMasterVolumeUi(j, showOsdOnSeqChange) {
    const pct = _resolveVolumePct(j);
    if (pct !== null) {
      const masterEl = $("#guide-master-vol");
      const masterLbl = $("#guide-master-vol-lbl");
      if (masterEl) masterEl.value = pct;
      if (masterLbl) masterLbl.textContent = pct + "%";
    }
    if (typeof j.volumeSeq === "number" && Number.isFinite(j.volumeSeq)) {
      if (_lastSeenVolumeSeq < 0) {
        _lastSeenVolumeSeq = j.volumeSeq;
      } else if (j.volumeSeq > _lastSeenVolumeSeq) {
        _lastSeenVolumeSeq = j.volumeSeq;
        if (showOsdOnSeqChange && window.LauncherAudio && typeof window.LauncherAudio.showAudioOsd === "function") {
          const isMuted = Boolean(j.muted);
          const vPct = pct !== null ? pct : 75;
          window.LauncherAudio.showAudioOsd(
            isMuted ? "Master Volume (Muted)" : "Master Volume",
            isMuted ? "Muted" : (vPct + "%"),
            isMuted ? 0 : (vPct / 100),
            ui.audio,
            false
          );
        }
      }
    }
  }

  let _hwVolumePollInFlight = false;

  function startHardwareVolumeOsdWatcher() {
    if (_hwVolumePollTimer) return;
    _hwVolumePollTimer = setInterval(async () => {
      if (document.hidden || _hwVolumePollInFlight) return;
      _hwVolumePollInFlight = true;
      try {
        const r = await fetch("/api/system/volume");
        if (!r.ok) return;
        const j = await r.json().catch(() => null);
        if (j && j.ok) _syncMasterVolumeUi(j, true);
      } catch (e) {
      } finally {
        _hwVolumePollInFlight = false;
      }
    }, 180);
  }

  async function refreshGuideQuickStatus() {
    try {
      const r = await fetch("/api/system/quick-status");
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j && j.ok) {
          guideQuickStatus = Object.assign({}, guideQuickStatus, j);
          _syncMasterVolumeUi(j, false);
        }
      }
    } catch (e) {}
    renderGuideQuickGrid();
    if (guideOpen && guideSubView === "main") {
      updateGuideFocusRing();
    }
  }

  async function runGuideTileAction(tile) {
    if (!tile) return;
    if (tile.id === "fps_hud") {
      const cfg = ensurePerformanceHudConfig();
      cfg.enabled = !cfg.enabled;
      await syncPerformanceOverlayConfig();
      if (guideOpen) updateGuideFocusRing();
      toast(cfg.enabled ? "FPS & Performance Overlay ON" : "FPS & Performance Overlay OFF");
      return;
    }
    if (tile.id === "mouse_mode") {
      const nextOn = !mouseModeActive;
      virtualMouseManual = nextOn;
      backPaddleToggleOn = nextOn;
      mouseModeActive = nextOn;
      syncMouseModeUi({ flashOff: !nextOn });
      renderGuideQuickGrid();
      if (guideOpen) updateGuideFocusRing();
      toast(nextOn ? "Virtual Mouse: ON" : "Virtual Mouse: OFF");
      fetch("/api/system/mouse-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextOn, enabled: nextOn }),
      }).then((r) => r.ok ? r.json().catch(() => null) : null).then((j) => {
        const seqVal = j && (typeof j.seq === "number" ? j.seq : (typeof j.mouseModeSeq === "number" ? j.mouseModeSeq : null));
        if (seqVal !== null) {
          lastBackendMouseSeq = Math.max(lastBackendMouseSeq, seqVal);
        }
      }).catch(() => {});
      return;
    }
    if (tile.id === "osk") {
      closeGuide({ resumeGame: false });
      openOsk(null);
      return;
    }
    if (tile.id === "music") {
      if (!ui.audio) ui.audio = {};
      ui.audio.enableMusic = !ui.audio.enableMusic;
      applyMedia(mediaItem, true);
      scheduleSave();
      renderStatusIcons();
      renderGuideQuickGrid();
      if (guideOpen) updateGuideFocusRing();
      toast(ui.audio.enableMusic ? "Theme Music ON" : "Theme Music OFF");
      return;
    }

    if (tile.id === "screenshot") {
      if (guideOpen) closeGuide({ resumeGame: true });
      try {
        const r = await fetch("/api/system/quick-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "screenshot", delayMs: 350 }),
        });
        const j = await r.json().catch(() => ({}));
        toast((j && (j.message || j.error)) || (r.ok ? "Screenshot saved" : "Screenshot failed"));
      } catch (e) {
        toast("Screenshot failed");
      }
      return;
    }

    const actionMap = {
      mute: { action: "toggle_mute" },
      mic_mute: { action: "toggle_mic_mute" },
      screenshot: { action: "screenshot", delayMs: 350 },
      game_mode: { action: "toggle_game_mode" },
      night_light: { action: "toggle_night_light" },
      stay_awake: { action: "toggle_stay_awake" },
      airplane_mode: { action: "toggle_airplane_mode" },
      dnd: { action: "toggle_dnd" },
      touchpad: { action: "toggle_touchpad" },
      brightness_down: { action: "brightness_down" },
      brightness_up: { action: "brightness_up" },
      wifi: { action: "toggle_wifi" },
      bluetooth: { action: "toggle_bluetooth" },
      surfshark: { action: "toggle_surfshark" },
      system_monitor: { action: "launch_tool", tool: "sysmon" },
      console: { action: "launch_tool", tool: "terminal" },
      calculator: { action: "launch_tool", tool: "calculator" },
      dolphin: { action: "launch_tool", tool: "dolphin" },
      pc_settings: { action: "launch_tool", tool: "pc_settings" },
    };
    const payload = tile.isCustom
      ? { action: "run_custom", cmd: tile.cmd }
      : actionMap[tile.id];
    if (!payload) return;

    try {
      const r = await fetch("/api/system/quick-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      const mergedPatch = {};
      if (j && j.status && typeof j.status === "object") Object.assign(mergedPatch, j.status);
      if (j && typeof j === "object") {
        for (const k of [
          "muted", "micMuted", "volume", "wifiAvailable", "wifiEnabled", "wifiOn",
          "bluetoothAvailable", "bluetoothEnabled", "bluetoothOn",
          "surfsharkAvailable", "surfsharkInstalled", "surfsharkEnabled", "surfsharkOn",
          "nightLightEnabled", "nightLightOn", "stayAwakeEnabled", "stayAwakeOn",
          "gameModeEnabled", "gameModeOn", "airplaneModeEnabled", "airplaneOn",
          "dndEnabled", "dndOn", "touchpadEnabled", "brightness",
        ]) {
          if (j[k] !== undefined) mergedPatch[k] = j[k];
        }
      }
      if (Object.keys(mergedPatch).length) {
        guideQuickStatus = Object.assign({}, guideQuickStatus, mergedPatch);
        renderGuideQuickGrid();
      }
      if (j && j.needsWireguardImport && tile.id === "surfshark") {
        toast("Open Guided VPN Setup — auto-detects .conf files in ~/Downloads");
        closeGuide({ resumeGame: false });
        openVpnSetupModal(j.detectedConfs || []);
      } else if (r.ok && j.ok) {
        toast(j.message || `${tile.label} triggered`);
        if (payload.action === "launch_tool" || payload.action === "run_custom") {
          closeGuide({ resumeGame: false });
        } else {
          await refreshGuideQuickStatus();
        }
      } else {
        toast((j && (j.error || j.message)) || `${tile.label} unavailable`);
      }
    } catch (e) {
      toast("System control helper unavailable");
    }
    if (guideOpen) updateGuideFocusRing();
  }

  function renderGuideQuickGrid() {
    const grid = $("#guide-quick-grid");
    const colsBtn = $("#guide-grid-cols-btn");
    if (!grid) return;
    const qc = ensureQuickControlsConfig();
    const cols = qc.cols === 5 ? 5 : 4;
    grid.classList.toggle("cols-4", cols === 4);
    grid.classList.toggle("cols-5", cols === 5);
    if (colsBtn) colsBtn.textContent = cols === 5 ? "5×3" : "4×3";

    const enabledSet = new Set(qc.enabledIds);
    const tiles = GUIDE_BUILT_IN_TILES.filter((t) => enabledSet.has(t.id));
    qc.customTiles.forEach((ct) => {
      if (ct && ct.label && ct.cmd) {
        tiles.push({
          id: ct.id || ("custom-" + ct.label),
          label: ct.label,
          cmd: ct.cmd,
          isCustom: true,
          icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
        });
      }
    });

    const moreBtn = $("#guide-quick-more-btn");
    const collapsedLimit = cols * 2;
    const hasMoreRows = tiles.length > collapsedLimit;
    const hiddenCount = Math.max(0, tiles.length - collapsedLimit);

    grid.innerHTML = "";
    if (!tiles.length) {
      grid.innerHTML = '<div class="guide-task-empty" style="grid-column:1/-1">All quick tiles hidden — click Customize to enable tiles.</div>';
      if (moreBtn) moreBtn.classList.add("hidden");
      return;
    }

    tiles.forEach((tile, idx) => {
      let active = false;
      let unavailable = false;
      let subLabel = "";

      if (tile.id === "mute") {
        active = Boolean(guideQuickStatus.muted);
        subLabel = active ? "Muted" : "Audio On";
      } else if (tile.id === "mic_mute") {
        active = Boolean(guideQuickStatus.micMuted);
        subLabel = active ? "Muted" : "Live";
      } else if (tile.id === "fps_hud") {
        const cfg = ensurePerformanceHudConfig();
        active = Boolean(cfg.enabled);
        subLabel = active ? "On" : "Off";
      } else if (tile.id === "screenshot") {
        subLabel = "Capture";
      } else if (tile.id === "game_mode") {
        active = Boolean(guideQuickStatus.gameModeEnabled ?? guideQuickStatus.gameModeOn);
        subLabel = active ? "Active" : "Off";
      } else if (tile.id === "night_light") {
        active = Boolean(guideQuickStatus.nightLightEnabled ?? guideQuickStatus.nightLightOn);
        subLabel = active ? "Warm" : "Off";
      } else if (tile.id === "stay_awake") {
        active = Boolean(guideQuickStatus.stayAwakeEnabled ?? guideQuickStatus.stayAwakeOn);
        subLabel = active ? "Awake" : "Normal";
      } else if (tile.id === "airplane_mode") {
        active = Boolean(guideQuickStatus.airplaneModeEnabled ?? guideQuickStatus.airplaneOn);
        subLabel = active ? "On" : "Off";
      } else if (tile.id === "dnd") {
        active = Boolean(guideQuickStatus.dndEnabled ?? guideQuickStatus.dndOn);
        subLabel = active ? "Silenced" : "Off";
      } else if (tile.id === "touchpad") {
        active = guideQuickStatus.touchpadEnabled !== false;
        subLabel = active ? "Enabled" : "Disabled";
      } else if (tile.id === "brightness_down" || tile.id === "brightness_up") {
        const br = Number(guideQuickStatus.brightness);
        subLabel = Number.isFinite(br) && br > 0 ? `${Math.round(br)}%` : (tile.id === "brightness_up" ? "+10%" : "-10%");
      } else if (tile.id === "mouse_mode") {
        active = Boolean(mouseModeActive);
        subLabel = active ? "On" : "Off";
      } else if (tile.id === "wifi") {
        if (guideQuickStatus.wifiAvailable === false) {
          unavailable = true;
          subLabel = "No HW";
        } else {
          active = Boolean(guideQuickStatus.wifiOn !== undefined ? guideQuickStatus.wifiOn : guideQuickStatus.wifiEnabled);
          subLabel = active ? "On" : "Off";
        }
      } else if (tile.id === "bluetooth") {
        if (guideQuickStatus.bluetoothAvailable === false) {
          unavailable = true;
          subLabel = "No HW";
        } else {
          active = Boolean(guideQuickStatus.bluetoothOn !== undefined ? guideQuickStatus.bluetoothOn : guideQuickStatus.bluetoothEnabled);
          subLabel = active ? "On" : "Off";
        }
      } else if (tile.id === "surfshark") {
        const ssAvail = guideQuickStatus.surfsharkInstalled !== false && guideQuickStatus.surfsharkAvailable !== false;
        if (!ssAvail) {
          subLabel = "Setup";
        } else {
          active = Boolean(guideQuickStatus.surfsharkOn !== undefined ? guideQuickStatus.surfsharkOn : guideQuickStatus.surfsharkEnabled);
          subLabel = active ? "Connected" : "Off";
        }
      } else if (tile.id === "music") {
        active = Boolean(ui.audio && ui.audio.enableMusic);
        subLabel = active ? "On" : "Off";
      }

      const btn = document.createElement("button");
      btn.type = "button";
      const rowCollapsed = hasMoreRows && !guideQuickExpanded && idx >= collapsedLimit;
      btn.className = "guide-qtile"
        + (active ? " active" : "")
        + (unavailable ? " unavailable" : "")
        + (rowCollapsed ? " row-collapsed" : "");
      btn.innerHTML = `
        <span class="guide-qtile-ico">${tile.icon}</span>
        <span class="guide-qtile-lbl">${escapeHtml(tile.label)}</span>
        ${subLabel ? `<span class="guide-qtile-sub">${escapeHtml(subLabel)}</span>` : ""}
      `;
      btn.addEventListener("click", () => runGuideTileAction(tile));
      grid.appendChild(btn);
    });

    if (moreBtn) {
      moreBtn.classList.toggle("hidden", !hasMoreRows);
      moreBtn.classList.toggle("expanded", hasMoreRows && guideQuickExpanded);
      moreBtn.setAttribute("aria-expanded", String(hasMoreRows && guideQuickExpanded));
      moreBtn.textContent = guideQuickExpanded
        ? "Show Fewer Controls  ▴"
        : `More Quick Controls (+${hiddenCount})  ▾`;
    }
  }

  function renderGuideCustomView() {
    const qc = ensureQuickControlsConfig();
    $("#guide-cols-4-btn")?.classList.toggle("active", qc.cols === 4);
    $("#guide-cols-5-btn")?.classList.toggle("active", qc.cols === 5);

    const listEl = $("#guide-custom-tiles-list");
    if (!listEl) return;
    listEl.innerHTML = "";
    const enabledSet = new Set(qc.enabledIds);

    GUIDE_BUILT_IN_TILES.forEach((tile) => {
      const row = document.createElement("button");
      row.type = "button";
      const on = enabledSet.has(tile.id);
      row.className = "guide-custom-tile-row" + (on ? " checked" : "");
      row.innerHTML = `<span>${escapeHtml(tile.label)}</span><span class="srow-check">${on ? "✓" : ""}</span>`;
      row.addEventListener("click", () => {
        if (enabledSet.has(tile.id)) {
          qc.enabledIds = qc.enabledIds.filter((x) => x !== tile.id);
        } else {
          qc.enabledIds.push(tile.id);
        }
        qc.customized = true;
        qc.v050Seeded = true;
        scheduleSave();
        persistUiConfig();
        renderGuideCustomView();
        renderGuideQuickGrid();
        updateGuideFocusRing();
      });
      listEl.appendChild(row);
    });

    qc.customTiles.forEach((ct, idx) => {
      if (!ct) return;
      const row = document.createElement("div");
      row.className = "guide-custom-tile-row custom";
      row.innerHTML = `
        <div class="guide-custom-tile-meta">
          <strong>${escapeHtml(ct.label)}</strong>
          <small>${escapeHtml(ct.cmd)}</small>
        </div>
        <button type="button" class="ed-mini danger">Remove</button>
      `;
      row.querySelector("button").addEventListener("click", () => {
        qc.customTiles.splice(idx, 1);
        qc.customized = true;
        qc.v050Seeded = true;
        scheduleSave();
        persistUiConfig();
        renderGuideCustomView();
        renderGuideQuickGrid();
        updateGuideFocusRing();
      });
      listEl.appendChild(row);
    });
  }

  function setGuideSubView(view) {
    guideSubView = ["perf", "tasks", "notifs", "custom"].includes(view) ? view : "main";
    $("#guide-main-view")?.classList.toggle("hidden", guideSubView !== "main");
    $("#guide-perf-view")?.classList.toggle("hidden", guideSubView !== "perf");
    $("#guide-tasks-view")?.classList.toggle("hidden", guideSubView !== "tasks");
    $("#guide-notifs-view")?.classList.toggle("hidden", guideSubView !== "notifs");
    $("#guide-custom-view")?.classList.toggle("hidden", guideSubView !== "custom");
    $("#guide-back-btn")?.classList.toggle("hidden", guideSubView !== "custom");

    document.querySelectorAll(".guide-tab-btn[data-guide-tab]").forEach((btn) => {
      const on = btn.dataset.guideTab === guideSubView;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });

    const head = $("#guide-heading");
    const sub = $("#guide-sub");
    if (head && sub) {
      if (guideSubView === "perf") {
        head.textContent = "System";
        sub.textContent = "Live performance telemetry, overlay HUD, and system updates";
      } else if (guideSubView === "tasks") {
        head.textContent = "Running Tasks & Apps";
        sub.textContent = "Focus open windows or force terminate unresponsive apps";
      } else if (guideSubView === "notifs") {
        head.textContent = "Desktop Notifications";
        sub.textContent = "System alerts, device connections, and session notifications";
      } else if (guideSubView === "custom") {
        head.textContent = "Customize Quick Grid";
        sub.textContent = "Choose 4×3 or 5×3 grid layout, built-in toggles, or custom commands";
      } else {
        head.textContent = "Quick Guide Bar";
        sub.textContent = "Quick toggles, per-app volume mixer, system, alerts, and tasks";
      }
    }

    const body = $("#guide-body");
    if (body) body.scrollTop = 0;

    if (guideSubView === "tasks") refreshGuideTasks();
    else if (guideSubView === "perf") {
      renderGuidePerfView();
      refreshPerformanceTelemetry();
      if (window.DesktopShell) {
        if (typeof window.DesktopShell.refreshSession === "function") {
          window.DesktopShell.refreshSession().catch(() => {});
        }
        if (typeof window.DesktopShell.syncUpdateStatus === "function") {
          window.DesktopShell.syncUpdateStatus().catch(() => {});
        }
      }
    } else if (guideSubView === "notifs") {
      if (window.DesktopShell) {
        window.DesktopShell.refreshNotifications().then(() => {
          window.DesktopShell.markNotificationsRead();
        });
      }
    } else if (guideSubView === "custom") renderGuideCustomView();
    else {
      renderGuideQuickGrid();
      refreshGuideAppAudio();
    }

    syncPerformancePolling();
    guideFocusIdx = 0;
    updateGuideFocusRing();
    setTimeout(() => { if (guideOpen) updateGuideFocusRing(); }, 60);
  }

  async function openGuide(initialTab, opts = {}) {
    if (guideOpen) {
      if (initialTab) setGuideSubView(initialTab);
      return;
    }
    clearServiceTransientButtons();
    lastGuideToggleAt = Date.now();
    guideOpen = true;
    const animGen = ++guideAnimGen;
    if (guideAnimTimer) {
      clearTimeout(guideAnimTimer);
      guideAnimTimer = null;
    }
    const startTab = ["main", "perf", "tasks", "notifs", "custom"].includes(initialTab) ? initialTab : "main";
    guideSubView = startTab;
    guideFocusIdx = 0;
    applyGuideSide();
    const ov = $("#guide-overlay");
    if (ov) {
      if (!IS_GUIDE_OVERLAY_ONLY) {
        const wasHidden = ov.classList.contains("hidden");
        ov.classList.remove("guide-anim-out");
        if (wasHidden) {
          ov.classList.add("guide-anim-prep");
          ov.classList.remove("hidden");
          void ov.offsetWidth;
          requestAnimationFrame(() => {
            if (guideOpen && guideAnimGen === animGen) {
              ov.classList.remove("guide-anim-prep");
            }
          });
        } else {
          ov.classList.remove("guide-anim-prep");
        }
      } else {
        ov.classList.remove("hidden", "guide-anim-prep", "guide-anim-out");
      }
    }

    if (window.LIBRARY && window.LIBRARY.live && !opts.fromBackendSync) {
      fetch("/api/system/guide-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ open: true }),
      }).catch(() => {});
    }

    const musicEl = $("#guide-music-vol");
    const musicLbl = $("#guide-music-vol-lbl");
    if (musicEl && ui.audio) {
      const mPct = Math.round((ui.audio.musicVolume ?? 0.35) * 100);
      musicEl.value = mPct;
      if (musicLbl) musicLbl.textContent = mPct + "%";
    }

    const sfxEl = $("#guide-sfx-vol");
    const sfxLbl = $("#guide-sfx-vol-lbl");
    if (sfxEl && ui.audio) {
      const sPct = Math.round((ui.audio.sfxVolume ?? 0.55) * 100);
      sfxEl.value = sPct;
      if (sfxLbl) sfxLbl.textContent = sPct + "%";
    }

    syncMouseModeUi();
    setGuideSubView(startTab);
    setTimeout(() => { if (guideOpen) updateGuideFocusRing(); }, 290);
    await Promise.allSettled([refreshGuideQuickStatus(), refreshGuideTasks(), refreshGuideAppAudio()]);
    if (guideOpen) updateGuideFocusRing();
  }

  function closeGuide(opts = {}) {
    if (!guideOpen) return;
    clearServiceTransientButtons();
    lastGuideToggleAt = Date.now();
    guideOpen = false;
    const animGen = ++guideAnimGen;
    if (guideAnimTimer) {
      clearTimeout(guideAnimTimer);
      guideAnimTimer = null;
    }
    const ov = $("#guide-overlay");
    if (ov) {
      ov.querySelectorAll(".keyfocus").forEach((el) => el.classList.remove("keyfocus"));
      if (!IS_GUIDE_OVERLAY_ONLY && !ov.classList.contains("hidden")) {
        ov.classList.remove("guide-anim-prep");
        ov.classList.add("guide-anim-out");
        guideAnimTimer = setTimeout(() => {
          guideAnimTimer = null;
          if (!guideOpen && guideAnimGen === animGen) {
            ov.classList.add("hidden");
            ov.classList.remove("guide-anim-out");
          }
        }, 255);
      }
    }
    syncPerformancePolling();
    if (window.LIBRARY && window.LIBRARY.live && !opts.fromBackendSync) {
      const resumeGame = opts.resumeGame !== undefined ? Boolean(opts.resumeGame) : true;
      const openSettingsFlag = Boolean(opts.openSettings);
      fetch("/api/system/guide-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ open: false, resumeGame, openSettings: openSettingsFlag }),
      }).catch(() => {});
    }
  }

  function toggleGuide() {
    const nowMs = Date.now();
    if (nowMs - lastGuideToggleAt < GUIDE_TOGGLE_DEBOUNCE_MS) return;
    if (!IS_GUIDE_OVERLAY_ONLY && inputServiceState.nativeGuideLayer && window.LIBRARY && window.LIBRARY.live) {
      clearServiceTransientButtons();
      lastGuideToggleAt = nowMs;
      fetch("/api/system/guide-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeGame: true }),
      }).catch(() => {});
      return;
    }
    if (guideOpen) closeGuide();
    else openGuide();
  }

  function requestAuthoritativeGuideToggle() {
    const nowMs = Date.now();
    if (nowMs - lastGuideSyncAt < GUIDE_KEYBOARD_DEDUPE_MS) return;
    if (nowMs - lastGuideToggleAt < GUIDE_KEYBOARD_DEDUPE_MS) return;
    if (window.LIBRARY && window.LIBRARY.live) {
      clearServiceTransientButtons();
      lastGuideToggleAt = nowMs;
      fetch("/api/system/guide-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeGame: true }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data || data.ok === false || typeof data.open !== "boolean") return;
          if (!IS_GUIDE_OVERLAY_ONLY && (inputServiceState.nativeGuideLayer || data.nativeGuideLayer)) return;
          if (data.open && !guideOpen) {
            openGuide(undefined, { fromBackendSync: true });
          } else if (!data.open && guideOpen) {
            closeGuide({ resumeGame: true, fromBackendSync: true });
          }
        })
        .catch(() => {
          if (guideOpen) closeGuide();
          else openGuide();
        });
      return;
    }
    if (guideOpen) closeGuide();
    else openGuide();
  }

  function isSuperKeyEvent(e) {
    if (!e) return false;
    return (
      e.key === "Meta"
      || e.key === "OS"
      || e.code === "MetaLeft"
      || e.code === "MetaRight"
      || e.code === "OSLeft"
      || e.code === "OSRight"
    );
  }

  function guideAction(a) {
    if (a === "prevTab" || a === "nextTab") {
      const order = ["main", "perf", "tasks", "notifs"];
      const curIdx = Math.max(0, order.indexOf(guideSubView));
      const nextIdx = (curIdx + (a === "nextTab" ? 1 : -1) + order.length) % order.length;
      window.LauncherAudio.playSfx("move", ui.audio);
      setGuideSubView(order[nextIdx]);
      return;
    }
    let targets = getGuideFocusTargets();
    if (!targets.length) {
      const ov = $("#guide-overlay");
      if (ov && guideOpen) {
        targets = [...ov.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)")]
          .filter((el) => !el.closest(".hidden") && getComputedStyle(el).display !== "none");
      }
    }
    if (a === "back") {
      window.LauncherAudio.playSfx("back", ui.audio);
      if (guideSubView !== "main") {
        setGuideSubView("main");
      } else {
        closeGuide();
      }
      return;
    }
    if (!targets.length) return;
    if (guideFocusIdx >= targets.length) guideFocusIdx = targets.length - 1;
    if (guideFocusIdx < 0) guideFocusIdx = 0;
    const cur = targets[guideFocusIdx] || targets[0];

    if ((a === "left" || a === "right") && cur && cur.tagName === "INPUT" && cur.type === "range") {
      const stepMag = Number(cur.step) > 0 ? Number(cur.step) : 5;
      const minVal = cur.min !== "" && Number.isFinite(Number(cur.min)) ? Number(cur.min) : 0;
      const maxVal = cur.max !== "" && Number.isFinite(Number(cur.max)) ? Number(cur.max) : 100;
      const step = a === "right" ? stepMag : -stepMag;
      const curVal = Number(cur.value) || minVal;
      const nextVal = Math.max(minVal, Math.min(maxVal, curVal + step));
      cur.value = String(nextVal);
      cur.dispatchEvent(new Event("input", { bubbles: true }));
      window.LauncherAudio.playSfx("move", ui.audio);
      return;
    }
    if ((a === "left" || a === "right") && cur && cur.tagName === "SELECT") {
      const len = cur.options.length;
      if (len > 0) {
        const delta = a === "right" ? 1 : -1;
        cur.selectedIndex = (cur.selectedIndex + delta + len) % len;
        cur.dispatchEvent(new Event("change", { bubbles: true }));
        window.LauncherAudio.playSfx("move", ui.audio);
      }
      return;
    }

    const quickGrid = $("#guide-quick-grid");
    if (quickGrid && quickGrid.contains(cur) && (a === "left" || a === "right" || a === "up" || a === "down")) {
      const tiles = [...quickGrid.querySelectorAll(".guide-qtile:not(:disabled):not(.row-collapsed)")];
      const tIdx = tiles.indexOf(cur);
      const qc = ensureQuickControlsConfig();
      const cols = qc.cols === 5 ? 5 : 4;
      if (tIdx >= 0) {
        if (a === "left") {
          const nextT = (tIdx % cols) > 0 ? tIdx - 1 : tIdx;
          if (nextT !== tIdx) {
            guideFocusIdx = targets.indexOf(tiles[nextT]);
            window.LauncherAudio.playSfx("move", ui.audio);
            updateGuideFocusRing();
          }
          return;
        }
        if (a === "right") {
          const nextT = ((tIdx % cols) < (cols - 1) && tIdx + 1 < tiles.length) ? tIdx + 1 : tIdx;
          if (nextT !== tIdx) {
            guideFocusIdx = targets.indexOf(tiles[nextT]);
            window.LauncherAudio.playSfx("move", ui.audio);
            updateGuideFocusRing();
          }
          return;
        }
        if (a === "up" && tIdx - cols >= 0) {
          guideFocusIdx = targets.indexOf(tiles[tIdx - cols]);
          window.LauncherAudio.playSfx("move", ui.audio);
          updateGuideFocusRing();
          return;
        }
        if (a === "down" && tIdx + cols < tiles.length) {
          guideFocusIdx = targets.indexOf(tiles[tIdx + cols]);
          window.LauncherAudio.playSfx("move", ui.audio);
          updateGuideFocusRing();
          return;
        }
      }
    }

    if (a === "up" || a === "down" || a === "left" || a === "right") {
      const nextIdx = findSpatialTarget(targets, guideFocusIdx, a);
      if (nextIdx !== guideFocusIdx) {
        guideFocusIdx = nextIdx;
        window.LauncherAudio.playSfx("move", ui.audio);
        updateGuideFocusRing();
      }
      return;
    }
    if (a === "confirm" && cur) {
      window.LauncherAudio.playSfx("confirm", ui.audio);
      if (cur.tagName === "SELECT") {
        const len = cur.options.length;
        if (len > 0) {
          cur.selectedIndex = (cur.selectedIndex + 1) % len;
          cur.dispatchEvent(new Event("change", { bubbles: true }));
        }
      } else if (cur.tagName === "INPUT" && cur.type !== "range") {
        openOsk(cur);
      } else {
        cur.click();
      }
      setTimeout(() => { if (guideOpen) updateGuideFocusRing(); }, 40);
    }
  }

  async function refreshGuideTasks() {
    const listEl = $("#guide-tasks-list");
    const badgeEl = $("#guide-tasks-badge");
    const sumEl = $("#guide-tasks-summary");
    let tasks = [];
    try {
      const r = await fetch("/api/system/tasks");
      if (r.ok) {
        const d = await r.json();
        tasks = Array.isArray(d.tasks) ? d.tasks : [];
      }
    } catch (e) {}
    guideTasksList = tasks;
    if (badgeEl) badgeEl.textContent = String(tasks.length);
    if (sumEl) {
      sumEl.textContent = tasks.length
        ? `${tasks.length} active window${tasks.length === 1 ? "" : "s"} running — select to view & control`
        : "No active apps or games running";
    }
    if (!listEl) return;
    if (!tasks.length) {
      listEl.innerHTML = '<div class="guide-task-empty">No active background tasks running.</div>';
      return;
    }
    listEl.innerHTML = "";
    tasks.forEach((t) => {
      const row = document.createElement("div");
      row.className = "guide-task-item";
      const info = document.createElement("div");
      info.className = "guide-task-meta";
      info.innerHTML = `<strong>${escapeHtml(t.title || "Running Item")}</strong><small>${escapeHtml(t.type || "game")}${t.pid ? " · PID " + t.pid : ""}</small>`;

      const acts = document.createElement("div");
      acts.className = "guide-task-acts";

      const focBtn = document.createElement("button");
      focBtn.type = "button";
      focBtn.className = "ed-mini";
      focBtn.textContent = "Focus";
      focBtn.addEventListener("click", async () => {
        await focusRunningTask(t);
        closeGuide({ resumeGame: false });
      });

      const termBtn = document.createElement("button");
      termBtn.type = "button";
      termBtn.className = "ed-mini danger";
      termBtn.textContent = "Terminate";
      termBtn.addEventListener("click", async () => {
        try {
          const r = await fetch("/api/system/terminate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: t.id, title: t.title, pid: t.pid }),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) {
            toast("Terminated " + (t.title || "task"));
          } else {
            toast(j.error || "Cannot terminate protected process");
          }
          await refreshGuideTasks();
          updateGuideFocusRing();
        } catch (e) {
          toast("Could not terminate task");
        }
      });

      acts.append(focBtn, termBtn);
      row.append(info, acts);
      listEl.appendChild(row);
    });
  }

  function syncOskInputValue(emitChange = false) {
    const display = $("#osk-display");
    if (display) display.textContent = oskValue;
    if (activeOskInput) {
      activeOskInput.value = oskValue;
      activeOskInput.dispatchEvent(new Event("input", { bubbles: true }));
      if (emitChange) {
        activeOskInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }

  function syncOskCapsBadge() {
    const badge = $("#osk-caps-badge");
    if (badge) {
      badge.classList.toggle("hidden", oskShiftMode !== "caps");
    }
  }

  function flashOskKey(k) {
    const grid = $("#osk-grid");
    if (!grid || !k) return;
    const match = [...grid.querySelectorAll(".osk-key")].find((el) => el.dataset.oskKey === k);
    if (!match) return;
    match.classList.remove("is-pressed");
    void match.offsetWidth;
    match.classList.add("is-pressed");
    clearTimeout(match._oskFlashTimer);
    match._oskFlashTimer = setTimeout(() => {
      match.classList.remove("is-pressed");
    }, 190);
  }

  function triggerOskKey(k) {
    flashOskKey(k);
    if (k === "Close") {
      closeOsk();
      return;
    }
    if (k === "?123" || k === "ABC") {
      oskLayoutPage = k === "?123" ? "symbols" : "alpha";
      const rows = getActiveOskRows();
      oskRowIdx = Math.min(oskRowIdx, rows.length - 1);
      oskColIdx = 0;
      renderOskGrid();
      return;
    }
    if (k === "Backspace") {
      oskValue = oskValue.slice(0, -1);
      syncOskInputValue(false);
      return;
    }
    if (k === "Clear") {
      oskValue = "";
      syncOskInputValue(false);
      return;
    }
    if (k === "Shift") {
      oskShiftMode = oskShiftMode === "caps" ? "off" : (oskShiftMode === "once" ? "off" : "once");
      syncOskCapsBadge();
      renderOskGrid();
      flashOskKey("Shift");
      return;
    }
    if (k === "Space") {
      oskValue += " ";
      syncOskInputValue(false);
      return;
    }
    if (k === "Enter") {
      const target = activeOskInput;
      syncOskInputValue(true);
      setTimeout(() => {
        closeOsk();
        if (target && target.id === "name-input") submitAdd();
      }, 90);
      return;
    }
    const shifted = oskLayoutPage === "alpha" && oskShiftMode !== "off";
    oskValue += shifted ? k.toUpperCase() : k;
    syncOskInputValue(false);
    if (oskLayoutPage === "alpha" && k.length === 1 && oskShiftMode === "once") {
      oskShiftMode = "off";
      syncOskCapsBadge();
      renderOskGrid();
    }
  }

  function handleOskShiftPadPress(now) {
    if (oskLayoutPage === "symbols") {
      oskLayoutPage = "alpha";
      oskShiftMode = "once";
      lastOskShiftTapAt = now;
      syncOskCapsBadge();
      renderOskGrid();
      flashOskKey("Shift");
      return;
    }
    if (oskShiftMode === "caps") {
      oskShiftMode = "off";
      lastOskShiftTapAt = 0;
    } else if (now - lastOskShiftTapAt < 420) {
      oskShiftMode = "caps";
      lastOskShiftTapAt = 0;
      toast("Caps Lock ON");
    } else {
      oskShiftMode = oskShiftMode === "once" ? "off" : "once";
      lastOskShiftTapAt = now;
    }
    syncOskCapsBadge();
    renderOskGrid();
    flashOskKey("Shift");
  }

  function updateOskFocusVisuals() {
    const settingsBtn = $("#osk-settings-btn");
    const closeBtn = $("#osk-close-btn");
    if (settingsBtn) settingsBtn.classList.toggle("keyfocus", oskHeaderFocusIdx === 0);
    if (closeBtn) closeBtn.classList.toggle("keyfocus", oskHeaderFocusIdx === 1);
    const grid = $("#osk-grid");
    if (!grid) return;
    const rowEls = [...grid.querySelectorAll(".osk-row")];
    rowEls.forEach((rowEl, rIdx) => {
      const keys = [...rowEl.querySelectorAll(".osk-key")];
      keys.forEach((btn, cIdx) => {
        btn.classList.toggle("keyfocus", oskHeaderFocusIdx < 0 && rIdx === oskRowIdx && cIdx === oskColIdx);
      });
    });
  }

  function renderOskGrid() {
    const grid = $("#osk-grid");
    const display = $("#osk-display");
    const targetTitle = $("#osk-target-title");
    const pageBadge = $("#osk-page-badge");
    if (!grid || !display) return;
    display.textContent = oskValue;
    syncOskCapsBadge();
    if (pageBadge) pageBadge.textContent = oskLayoutPage === "symbols" ? "?123" : "ABC";
    if (targetTitle) {
      const lbl = activeOskInput && (activeOskInput.getAttribute("aria-label") || activeOskInput.placeholder);
      targetTitle.textContent = lbl ? `On-Screen Keyboard · ${lbl}` : "On-Screen Keyboard";
    }
    const activePad = getFirstActivePad();
    const oskMap = resolveEffectiveOskMapForPad(activePad, ui.gamepad);
    const keyShortcutMap = {
      Shift: formatOskKeyBadge(oskMap.shift, activePad),
      Backspace: formatOskKeyBadge(oskMap.backspace, activePad),
      Space: formatOskKeyBadge(oskMap.space, activePad),
      Enter: formatOskKeyBadge(oskMap.enter, activePad),
      Clear: formatOskKeyBadge(oskMap.clear, activePad),
    };
    const isShifted = oskLayoutPage === "alpha" && oskShiftMode !== "off";
    const rows = getActiveOskRows();
    oskRowIdx = Math.max(0, Math.min(rows.length - 1, oskRowIdx));
    oskColIdx = Math.max(0, Math.min((rows[oskRowIdx] || []).length - 1, oskColIdx));

    grid.innerHTML = "";
    rows.forEach((r, rIdx) => {
      const rowEl = document.createElement("div");
      rowEl.className = "osk-row";
      r.forEach((k, cIdx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.oskKey = k;
        const isPageToggle = k === "?123" || k === "ABC";
        btn.className = "osk-key"
          + (k === "Space" ? " space" : (isPageToggle ? " page-toggle" : (["Backspace", "Shift", "Clear", "Enter", "Close"].includes(k) ? " wide" : "")))
          + (k === "Shift" && oskShiftMode === "once" ? " shift-on" : "")
          + (k === "Shift" && oskShiftMode === "caps" ? " caps-on" : "")
          + (oskHeaderFocusIdx < 0 && rIdx === oskRowIdx && cIdx === oskColIdx ? " keyfocus" : "");
        const mainText = (k === "Shift" && oskShiftMode === "caps")
          ? "CAPS"
          : (isShifted && k.length === 1 && /[a-z]/i.test(k) ? k.toUpperCase() : k);
        const badgeText = keyShortcutMap[k] || "";
        btn.innerHTML = badgeText
          ? `<span>${escapeHtml(mainText)}</span><span class="osk-key-badge">${escapeHtml(badgeText)}</span>`
          : `<span>${escapeHtml(mainText)}</span>`;
        btn.addEventListener("click", () => {
          oskHeaderFocusIdx = -1;
          oskRowIdx = rIdx;
          oskColIdx = cIdx;
          window.LauncherAudio.playSfx("confirm", ui.audio);
          triggerOskKey(k);
          updateOskFocusVisuals();
        });
        rowEl.appendChild(btn);
      });
      grid.appendChild(rowEl);
    });
    updateOskFocusVisuals();
  }

  function openOsk(targetInput, opts = {}) {
    const candidate = (targetInput && (targetInput.tagName === "INPUT" || targetInput.tagName === "TEXTAREA"))
      ? targetInput
      : (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA") ? document.activeElement : null);
    activeOskInput = candidate;
    if (opts && typeof opts.value === "string") {
      oskValue = opts.value;
      if (activeOskInput) activeOskInput.value = oskValue;
    } else {
      oskValue = activeOskInput && typeof activeOskInput.value === "string" ? activeOskInput.value : "";
    }
    oskLayoutPage = opts && opts.layoutPage === "symbols" ? "symbols" : "alpha";
    oskShiftMode = "off";
    lastOskShiftTapAt = 0;
    oskRowIdx = 1;
    oskColIdx = 0;
    oskHeaderFocusIdx = -1;
    oskOpen = true;
    const modal = $("#osk-modal");
    if (modal) modal.classList.remove("hidden");
    renderOskGrid();
  }

  function closeOsk() {
    if (!oskOpen) return;
    oskOpen = false;
    suppressOskUntil = Date.now() + 280;
    const modal = $("#osk-modal");
    if (modal) modal.classList.add("hidden");
    if (activeOskInput && typeof activeOskInput.blur === "function") {
      activeOskInput.blur();
    }
    activeOskInput = null;
  }

  function openOskShortcutsSettings() {
    const callerInput = activeOskInput;
    const savedValue = oskValue;
    if (callerInput && typeof callerInput.value === "string") {
      callerInput.value = savedValue;
    }
    const savedLayoutPage = oskLayoutPage;
    let returnZone = zone;
    let gdFocusKey = "";
    let gdSuspended = false;

    if (window.GameDetails && window.GameDetails.isOpen()) {
      gdFocusKey = (callerInput && callerInput.dataset && callerInput.dataset.gdFocus) || "";
      gdSuspended = window.GameDetails.suspendHidden();
      returnZone = "gamedetails";
    } else if (guideOpen) {
      returnZone = "guide";
      $("#guide-overlay")?.classList.add("hidden");
      guideOpen = false;
    } else if (zone === "storefront") {
      $("#storefront-modal")?.classList.add("hidden");
    } else if (zone === "add-app") {
      $("#add-app-modal")?.classList.add("hidden");
    } else if (zone === "custom-tab") {
      $("#custom-tab-modal")?.classList.add("hidden");
    } else if (zone === "prepare-card") {
      $("#prepare-card-modal")?.classList.add("hidden");
    } else if (zone === "name") {
      $("#name-modal")?.classList.add("hidden");
    } else if (zone === "list") {
      $("#list-modal")?.classList.add("hidden");
    }

    oskReturnContext = {
      inputEl: callerInput || null,
      inputId: (callerInput && callerInput.id) || "",
      gdFocusKey,
      gdSuspended,
      zone: returnZone,
      guideSubView,
      value: savedValue,
      layoutPage: savedLayoutPage,
    };

    closeOsk();
    oskReturnToInput = callerInput || null;
    document.body.classList.add("settings-over-modal");

    if (zone !== "settings") {
      prevZone = returnZone === "settings" ? "rows" : returnZone;
      zone = "settings";
      $("#settings")?.classList.toggle("hidden", isModernSettings());
      $("#settings2")?.classList.toggle("hidden", !isModernSettings());
    }
    settingsCatIdx = 0; // Controls
    const ctrlList = SETTINGS.filter((s) => s.group === "controls" && !(s.requiresDev && !ui.developerMode));
    const firstOskIdx = ctrlList.findIndex((s) => Boolean(s.oskShortcutKey));
    sIdx = firstOskIdx >= 0 ? firstOskIdx : 0;
    sMultiIdx = 0;
    s2Editing = false;
    s2Pane = "cards";
    renderActiveSettings();
    setTimeout(() => {
      const targetEl = isModernSettings()
        ? $("#s2-cards .s2-card.focus")
        : $("#settings-rows .srow.focus");
      if (targetEl) targetEl.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 50);
  }

  function oskAction(a) {
    const rows = getActiveOskRows();
    if (a === "back") {
      window.LauncherAudio.playSfx("back", ui.audio);
      closeOsk();
      return;
    }
    if (a === "prevTab" || a === "nextTab") {
      oskLayoutPage = oskLayoutPage === "alpha" ? "symbols" : "alpha";
      const nextRows = getActiveOskRows();
      oskRowIdx = Math.min(oskRowIdx, nextRows.length - 1);
      oskColIdx = Math.min(oskColIdx, (nextRows[oskRowIdx] || []).length - 1);
      window.LauncherAudio.playSfx("move", ui.audio);
      renderOskGrid();
      return;
    }
    if (a === "dockShortcut") {
      window.LauncherAudio.playSfx("back", ui.audio);
      triggerOskKey("Backspace");
      return;
    }
    if (a === "grabAction") {
      window.LauncherAudio.playSfx("move", ui.audio);
      triggerOskKey("Space");
      return;
    }
    if (a === "sortCards") {
      return;
    }
    if (a === "up") {
      if (oskHeaderFocusIdx < 0 && oskRowIdx === 0) {
        oskHeaderFocusIdx = 1;
      } else if (oskHeaderFocusIdx >= 0) {
        oskHeaderFocusIdx = -1;
        oskRowIdx = rows.length - 1;
        oskColIdx = Math.min(oskColIdx, rows[oskRowIdx].length - 1);
      } else {
        oskRowIdx--;
        oskColIdx = Math.min(oskColIdx, rows[oskRowIdx].length - 1);
      }
      window.LauncherAudio.playSfx("move", ui.audio);
      updateOskFocusVisuals();
      return;
    }
    if (a === "down") {
      if (oskHeaderFocusIdx >= 0) {
        oskHeaderFocusIdx = -1;
        oskRowIdx = 0;
      } else if (oskRowIdx < rows.length - 1) {
        oskRowIdx++;
      } else {
        oskHeaderFocusIdx = 1;
      }
      oskColIdx = Math.min(oskColIdx, rows[oskRowIdx].length - 1);
      window.LauncherAudio.playSfx("move", ui.audio);
      updateOskFocusVisuals();
      return;
    }
    if (a === "left") {
      if (oskHeaderFocusIdx >= 0) {
        oskHeaderFocusIdx = oskHeaderFocusIdx === 0 ? 1 : 0;
      } else {
        const rowLen = rows[oskRowIdx].length;
        oskColIdx = (oskColIdx - 1 + rowLen) % rowLen;
      }
      window.LauncherAudio.playSfx("move", ui.audio);
      updateOskFocusVisuals();
      return;
    }
    if (a === "right") {
      if (oskHeaderFocusIdx >= 0) {
        oskHeaderFocusIdx = oskHeaderFocusIdx === 0 ? 1 : 0;
      } else {
        const rowLen = rows[oskRowIdx].length;
        oskColIdx = (oskColIdx + 1) % rowLen;
      }
      window.LauncherAudio.playSfx("move", ui.audio);
      updateOskFocusVisuals();
      return;
    }
    if (a === "confirm") {
      window.LauncherAudio.playSfx("confirm", ui.audio);
      if (oskHeaderFocusIdx === 0) {
        openOskShortcutsSettings();
      } else if (oskHeaderFocusIdx === 1) {
        closeOsk();
      } else {
        const key = (rows[oskRowIdx] || [])[oskColIdx];
        if (key) triggerOskKey(key);
      }
    }
  }

  document.addEventListener("focusin", (ev) => {
    const el = ev.target;
    if (!el || el.id === "osk-display" || oskOpen || Date.now() < suppressOskUntil) return;
    if ((el.tagName === "INPUT" && ["text", "search", "password", "email", "url"].includes(el.type)) || el.tagName === "TEXTAREA") {
      if (zone !== "settings" && !guideOpen && !(window.ControllerTester && window.ControllerTester.isOpen())) {
        openOsk(el);
      }
    }
  });

  function openSettings() {
    if (zone === "settings") return;
    prevZone = "rows";
    zone = "settings";
    const fresh = Boolean(lastSettingsSession && (Date.now() - lastSettingsSession.closedAt) < 300000);
    if (fresh) {
      settingsCatIdx = Math.max(0, Math.min(SETTINGS_CATS.length - 1, Number(lastSettingsSession.catIdx) || 0));
      sIdx = Math.max(0, Number(lastSettingsSession.sIdx) || 0);
      sMultiIdx = Math.max(0, Number(lastSettingsSession.sMultiIdx) || 0);
      s2Editing = false;
      s2FootIdx = Math.max(0, Math.min(1, Number(lastSettingsSession.s2FootIdx) || 0));
      s2Pane = ["nav", "nav-foot", "cards"].includes(lastSettingsSession.s2Pane) ? lastSettingsSession.s2Pane : "nav";
    } else {
      sIdx = 0;
      sMultiIdx = 0;
      s2Editing = false;
      s2FootIdx = 0;
      s2Pane = "nav";
      if (settingsCatIdx >= SETTINGS_CATS.length) settingsCatIdx = 0;
    }
    $("#settings")?.classList.toggle("hidden", isModernSettings());
    $("#settings2")?.classList.toggle("hidden", !isModernSettings());
    renderActiveSettings();
    if (window.DesktopShell) {
      if (typeof window.DesktopShell.refreshSession === "function") window.DesktopShell.refreshSession();
      if (typeof window.DesktopShell.refreshConfigBackups === "function") window.DesktopShell.refreshConfigBackups();
    }
    if (fresh && lastSettingsSession.scrollTop > 0) {
      const targetScroll = lastSettingsSession.scrollTop;
      requestAnimationFrame(() => {
        const scroller = isModernSettings() ? $("#s2-cards") : $("#settings-rows");
        if (scroller) scroller.scrollTop = targetScroll;
      });
    }
  }

  function closeSettings() {
    const scroller = isModernSettings() ? $("#s2-cards") : $("#settings-rows");
    lastSettingsSession = {
      closedAt: Date.now(),
      catIdx: settingsCatIdx,
      sIdx,
      sMultiIdx,
      s2Pane,
      s2FootIdx,
      scrollTop: scroller ? scroller.scrollTop : 0,
    };
    s2Editing = false;
    clearS2AnimPreviewPlayback();
    document.body.classList.remove("settings-over-modal");
    document.body.classList.remove("dock-open");
    $("#settings")?.classList.add("hidden");
    $("#settings2")?.classList.add("hidden");
    scheduleSave();

    const retCtx = oskReturnContext;
    oskReturnContext = null;
    oskReturnToInput = null;
    if (retCtx) {
      if (retCtx.gdSuspended && window.GameDetails && typeof window.GameDetails.resumeSuspended === "function") {
        zone = "rows";
        window.GameDetails.resumeSuspended(retCtx.gdFocusKey || "");
      } else if (retCtx.zone === "guide") {
        zone = "rows";
        openGuide().then(() => {
          if (retCtx.guideSubView && retCtx.guideSubView !== "main") setGuideSubView(retCtx.guideSubView);
        });
      } else if (retCtx.zone === "storefront") {
        $("#storefront-modal")?.classList.remove("hidden");
        zone = "storefront";
        updateStorefrontFocusRing();
      } else if (retCtx.zone === "add-app") {
        $("#add-app-modal")?.classList.remove("hidden");
        zone = "add-app";
        updateAddAppFocusRing(false);
      } else if (retCtx.zone === "custom-tab") {
        $("#custom-tab-modal")?.classList.remove("hidden");
        zone = "custom-tab";
        updateCustomTabFocusRing();
      } else if (retCtx.zone === "prepare-card") {
        $("#prepare-card-modal")?.classList.remove("hidden");
        zone = "prepare-card";
        updatePrepareFocusRing(false);
      } else if (retCtx.zone === "name") {
        $("#name-modal")?.classList.remove("hidden");
        zone = "name";
      } else if (retCtx.zone === "list" && listModalState) {
        $("#list-modal")?.classList.remove("hidden");
        zone = "list";
      } else {
        zone = "rows";
        renderAll();
      }

      let restoredInput = (retCtx.inputId ? document.getElementById(retCtx.inputId) : null)
        || (retCtx.gdFocusKey ? document.querySelector(`[data-gd-focus="${retCtx.gdFocusKey}"]`) : null)
        || (retCtx.inputEl && document.contains(retCtx.inputEl) ? retCtx.inputEl : null);
      openOsk(restoredInput, { value: retCtx.value || "", layoutPage: retCtx.layoutPage || "alpha" });
      return;
    }

    zone = "rows";
    renderAll();
    if (window.GameDetails && typeof window.GameDetails.refresh === "function") {
      window.GameDetails.refresh();
    }
  }

  function updateSettingsFocusOnly(nextIdx) {
    const box = $("#settings-rows");
    if (!box) {
      renderSettings();
      return;
    }
    const rows = box.querySelectorAll(".srow");
    if (!rows.length || !rows[nextIdx]) {
      renderSettings();
      return;
    }
    rows.forEach((row, idx) => {
      const on = idx === nextIdx;
      if (row.classList.contains("focus") !== on) row.classList.toggle("focus", on);
      row.setAttribute("aria-selected", String(on));
      if (on) row.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function stepMultiToggleIdx(items, curIdx, delta) {
    let next = curIdx + delta;
    while (next >= 0 && next < items.length && items[next] && items[next].sep) {
      next += delta;
    }
    if (next >= 0 && next < items.length) return next;
    return curIdx;
  }

  function findMultiRowNeighbor(containerSel, btnSel, curIdx, dir) {
    const btns = [...document.querySelectorAll(`${containerSel} ${btnSel}[data-multi-idx]`)];
    const curBtn = btns.find((b) => Number(b.dataset.multiIdx) === curIdx);
    if (!curBtn) return null;
    const curR = curBtn.getBoundingClientRect();
    const curCx = curR.left + curR.width / 2;
    const curCy = curR.top + curR.height / 2;
    const candidates = btns
      .map((b) => {
        const r = b.getBoundingClientRect();
        return {
          idx: Number(b.dataset.multiIdx),
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
          r,
        };
      })
      .filter((c) => (dir === "down" ? c.r.top >= curR.bottom - 4 || c.cy > curCy + 14 : c.r.bottom <= curR.top + 4 || c.cy < curCy - 14));
    if (!candidates.length) return null;
    const edgeY = dir === "down" ? Math.min(...candidates.map((c) => c.cy)) : Math.max(...candidates.map((c) => c.cy));
    const band = candidates.filter((c) => Math.abs(c.cy - edgeY) <= 22);
    band.sort((a, b) => Math.abs(a.cx - curCx) - Math.abs(b.cx - curCx));
    return band.length ? band[0].idx : null;
  }

  function settings2Action(a) {
    const list = visibleSettings();
    const s = list[sIdx];
    const now = performance.now();

    if (a === "back") {
      if (sTabGrabId) {
        if (Array.isArray(sTabGrabSnapshot)) ui.topTabsOrder = sTabGrabSnapshot.slice();
        sTabGrabId = null;
        sTabGrabSnapshot = null;
        window.LauncherAudio.playSfx("back", ui.audio);
        toast("Cancelled tab reorder");
        renderSettings2();
        return;
      }
      if (s2Editing) {
        s2Editing = false;
        window.LauncherAudio.playSfx("back", ui.audio);
        renderSettings2();
        return;
      }
      closeSettings();
      return;
    }
    if (a === "prevTab") {
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      s2Editing = false;
      settingsCatIdx = (settingsCatIdx - 1 + SETTINGS_CATS.length) % SETTINGS_CATS.length;
      sIdx = 0;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      renderSettings2();
      return;
    }
    if (a === "nextTab") {
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      s2Editing = false;
      settingsCatIdx = (settingsCatIdx + 1) % SETTINGS_CATS.length;
      sIdx = 0;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      renderSettings2();
      return;
    }

    if (s2Pane === "nav") {
      if (a === "up") {
        settingsVertLockUntil = now + 220;
        if (settingsCatIdx > 0) {
          settingsCatIdx--;
          sIdx = 0;
          sMultiIdx = 0;
        } else {
          s2Pane = "nav-foot";
          s2FootIdx = 1;
        }
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "down") {
        settingsVertLockUntil = now + 220;
        if (settingsCatIdx < SETTINGS_CATS.length - 1) {
          settingsCatIdx++;
          sIdx = 0;
          sMultiIdx = 0;
        } else {
          s2Pane = "nav-foot";
          s2FootIdx = 0;
        }
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "right" || a === "confirm") {
        if (a === "right" && now < settingsVertLockUntil) return;
        s2Pane = "cards";
        s2Editing = false;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      return;
    }

    if (s2Pane === "nav-foot") {
      if (a === "up") {
        settingsVertLockUntil = now + 220;
        if (s2FootIdx > 0) {
          s2FootIdx = 0;
        } else {
          s2Pane = "nav";
          settingsCatIdx = SETTINGS_CATS.length - 1;
          sIdx = 0;
        }
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "down") {
        settingsVertLockUntil = now + 220;
        if (s2FootIdx < 1) {
          s2FootIdx = 1;
        } else {
          s2Pane = "nav";
          settingsCatIdx = 0;
          sIdx = 0;
        }
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "left") {
        s2FootIdx = 0;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "right") {
        if (s2FootIdx === 0) {
          s2FootIdx = 1;
        } else {
          s2Pane = "cards";
          s2Editing = false;
        }
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "confirm") {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        if (s2FootIdx === 0) setSettingsStyle("classic");
        else closeSettings();
        return;
      }
      return;
    }

    // s2Pane === "cards"
    const sMultiItems = getSettingMultiItems(s);
    if (s2Editing) {
      if (a === "up" || a === "down") {
        settingsVertLockUntil = now + 220;
        if (sTabGrabId && s && s.reorderable && sMultiItems.length) {
          const neighborIdx = findMultiRowNeighbor(".s2-card.editing .s2-multi-group", ".s2-multi-btn", sMultiIdx, a);
          if (neighborIdx !== null) {
            const targetItem = sMultiItems[neighborIdx];
            if (targetItem && !targetItem.sep && s.isChecked(targetItem.id) && window.LauncherState.moveTopTabToTarget) {
              const res = window.LauncherState.moveTopTabToTarget(ui, sTabGrabId, targetItem.id);
              if (res && res.moved) {
                const nextItems = getSettingMultiItems(s);
                const nIdx = nextItems.findIndex((x) => x && x.id === sTabGrabId);
                if (nIdx >= 0) sMultiIdx = nIdx;
                renderTopBar(true);
                scheduleSave();
                persistUiConfig();
                window.LauncherAudio.playSfx("move", ui.audio);
                renderSettings2();
              }
            }
          }
          return;
        }
        if (!sTabGrabId && s && s.multiToggle && sMultiItems.length) {
          const neighborIdx = findMultiRowNeighbor(".s2-card.editing .s2-multi-group", ".s2-multi-btn", sMultiIdx, a);
          if (neighborIdx !== null) {
            sMultiIdx = neighborIdx;
            window.LauncherAudio.playSfx("move", ui.audio);
            renderSettings2();
            return;
          }
        }
        sTabGrabId = null;
        sTabGrabSnapshot = null;
        s2Editing = false;
        if (list.length) {
          sIdx = a === "up" ? (sIdx - 1 + list.length) % list.length : (sIdx + 1) % list.length;
        }
        sMultiIdx = 0;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderSettings2();
        return;
      }
      if (a === "left" || a === "right") {
        if (s && s.multiToggle && sMultiItems.length) {
          const delta = a === "right" ? 1 : -1;
          if (sTabGrabId && s.reorderable) {
            const res = window.LauncherState.shiftTopTabOrder(ui, sTabGrabId, delta);
            if (res && res.moved) {
              const nextItems = getSettingMultiItems(s);
              const nIdx = nextItems.findIndex((x) => x && x.id === sTabGrabId);
              if (nIdx >= 0) sMultiIdx = nIdx;
              renderTopBar(true);
              scheduleSave();
              persistUiConfig();
              window.LauncherAudio.playSfx("move", ui.audio);
              renderSettings2();
            }
            return;
          }
          const nextIdx = stepMultiToggleIdx(sMultiItems, sMultiIdx, delta);
          if (nextIdx !== sMultiIdx) {
            sMultiIdx = nextIdx;
            window.LauncherAudio.playSfx("move", ui.audio);
            renderSettings2();
          }
          return;
        }
        if (s && typeof s.getOptions === "function") {
          const delta = a === "right" ? 1 : -1;
          if (stepSettingOption(s, delta, false) && zone === "settings") {
            updateFocusedSetting2CardDom(sIdx, s);
            scheduleSave();
          }
          return;
        }
      }
      if (a === "confirm") {
        if (sTabGrabId) {
          sTabGrabId = null;
          sTabGrabSnapshot = null;
          renderTopBar(true);
          renderShelves();
          positionTracks();
          scheduleSave();
          persistUiConfig();
          window.LauncherAudio.playSfx("confirm", ui.audio);
          toast("Placed top tab");
          renderSettings2();
          return;
        }
        if (s && s.multiToggle && sMultiItems.length) {
          const item = sMultiItems[sMultiIdx] || sMultiItems.find((x) => !x.sep);
          if (item && !item.sep) {
            s.toggle(item.id);
            const nextItems = getSettingMultiItems(s);
            const keptIdx = nextItems.findIndex((x) => x && !x.sep && x.id === item.id);
            if (keptIdx >= 0) sMultiIdx = keptIdx;
          }
          if (zone === "settings") renderSettings2();
          return;
        }
        s2Editing = false;
        window.LauncherAudio.playSfx("confirm", ui.audio);
        renderSettings2();
        scheduleSave();
      }
      return;
    }

    // Card browsing mode (s2Editing === false)
    if (a === "up") {
      settingsVertLockUntil = now + 220;
      if (list.length) sIdx = (sIdx - 1 + list.length) % list.length;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      if (list[sIdx] && list[sIdx].multiToggle) renderSettings2();
      else updateSettings2FocusOnly();
      return;
    }
    if (a === "down") {
      settingsVertLockUntil = now + 220;
      if (list.length) sIdx = (sIdx + 1) % list.length;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      if (list[sIdx] && list[sIdx].multiToggle) renderSettings2();
      else updateSettings2FocusOnly();
      return;
    }
    if (a === "left") {
      if (now < settingsVertLockUntil) return;
      s2Pane = "nav";
      s2Editing = false;
      window.LauncherAudio.playSfx("move", ui.audio);
      renderSettings2();
      return;
    }
    if (a === "right") {
      return;
    }

    if (a === "confirm" && s) {
      if ((s.multiToggle && sMultiItems.length) || typeof s.getOptions === "function") {
        s2Editing = true;
        const firstValid = sMultiItems.findIndex((x) => !x.sep);
        if (firstValid >= 0 && (!sMultiItems[sMultiIdx] || sMultiItems[sMultiIdx].sep)) {
          sMultiIdx = firstValid;
        }
        window.LauncherAudio.playSfx("confirm", ui.audio);
        renderSettings2();
        return;
      }
      if (s.action && typeof s.run === "function") {
        s.run();
      }
      if (zone === "settings") { renderSettings2(); scheduleSave(); }
    }
  }

  function settingsAction(a) {
    if (isModernSettings()) {
      settings2Action(a);
      return;
    }
    const list = visibleSettings();
    const s = list[sIdx];
    const sMultiItems = getSettingMultiItems(s);
    const now = performance.now();
    if (a === "prevTab") {
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      settingsCatIdx = (settingsCatIdx - 1 + SETTINGS_CATS.length) % SETTINGS_CATS.length;
      sIdx = 0;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      renderSettings();
      return;
    }
    if (a === "nextTab") {
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      settingsCatIdx = (settingsCatIdx + 1) % SETTINGS_CATS.length;
      sIdx = 0;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      renderSettings();
      return;
    }
    if (a === "up") {
      settingsVertLockUntil = now + 220;
      if (sTabGrabId && s && s.reorderable && sMultiItems.length) {
        const neighborIdx = findMultiRowNeighbor(".srow.focus .srow-multi", ".srow-multi-btn", sMultiIdx, "up");
        if (neighborIdx !== null) {
          const targetItem = sMultiItems[neighborIdx];
          if (targetItem && !targetItem.sep && s.isChecked(targetItem.id) && window.LauncherState.moveTopTabToTarget) {
            const res = window.LauncherState.moveTopTabToTarget(ui, sTabGrabId, targetItem.id);
            if (res && res.moved) {
              const nextItems = getSettingMultiItems(s);
              const nIdx = nextItems.findIndex((x) => x && x.id === sTabGrabId);
              if (nIdx >= 0) sMultiIdx = nIdx;
              renderTopBar(true);
              scheduleSave();
              persistUiConfig();
              window.LauncherAudio.playSfx("move", ui.audio);
              renderSettings();
            }
          }
        }
        return;
      }
      if (!sTabGrabId && s && s.multiToggle && sMultiItems.length) {
        const neighborIdx = findMultiRowNeighbor(".srow.focus .srow-multi", ".srow-multi-btn", sMultiIdx, "up");
        if (neighborIdx !== null) {
          sMultiIdx = neighborIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          renderSettings();
          return;
        }
      }
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      if (list.length) sIdx = (sIdx - 1 + list.length) % list.length;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      if (list[sIdx] && list[sIdx].multiToggle) renderSettings();
      else updateSettingsFocusOnly(sIdx);
      return;
    }
    if (a === "down") {
      settingsVertLockUntil = now + 220;
      if (sTabGrabId && s && s.reorderable && sMultiItems.length) {
        const neighborIdx = findMultiRowNeighbor(".srow.focus .srow-multi", ".srow-multi-btn", sMultiIdx, "down");
        if (neighborIdx !== null) {
          const targetItem = sMultiItems[neighborIdx];
          if (targetItem && !targetItem.sep && s.isChecked(targetItem.id) && window.LauncherState.moveTopTabToTarget) {
            const res = window.LauncherState.moveTopTabToTarget(ui, sTabGrabId, targetItem.id);
            if (res && res.moved) {
              const nextItems = getSettingMultiItems(s);
              const nIdx = nextItems.findIndex((x) => x && x.id === sTabGrabId);
              if (nIdx >= 0) sMultiIdx = nIdx;
              renderTopBar(true);
              scheduleSave();
              persistUiConfig();
              window.LauncherAudio.playSfx("move", ui.audio);
              renderSettings();
            }
          }
        }
        return;
      }
      if (!sTabGrabId && s && s.multiToggle && sMultiItems.length) {
        const neighborIdx = findMultiRowNeighbor(".srow.focus .srow-multi", ".srow-multi-btn", sMultiIdx, "down");
        if (neighborIdx !== null) {
          sMultiIdx = neighborIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          renderSettings();
          return;
        }
      }
      sTabGrabId = null;
      sTabGrabSnapshot = null;
      if (list.length) sIdx = (sIdx + 1) % list.length;
      sMultiIdx = 0;
      window.LauncherAudio.playSfx("move", ui.audio);
      if (list[sIdx] && list[sIdx].multiToggle) renderSettings();
      else updateSettingsFocusOnly(sIdx);
      return;
    }
    if (a === "left" || a === "right") {
      if (now < settingsVertLockUntil) return;
      if (s && s.multiToggle && sMultiItems.length) {
        const delta = a === "right" ? 1 : -1;
        if (sTabGrabId && s.reorderable) {
          const res = window.LauncherState.shiftTopTabOrder(ui, sTabGrabId, delta);
          if (res && res.moved) {
            const nextItems = getSettingMultiItems(s);
            const nIdx = nextItems.findIndex((x) => x && x.id === sTabGrabId);
            if (nIdx >= 0) sMultiIdx = nIdx;
            renderTopBar(true);
            scheduleSave();
            persistUiConfig();
            window.LauncherAudio.playSfx("move", ui.audio);
            renderSettings();
          }
          return;
        }
        const nextIdx = stepMultiToggleIdx(sMultiItems, sMultiIdx, delta);
        if (nextIdx !== sMultiIdx) {
          sMultiIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          renderSettings();
        }
        return;
      }
      if (s && typeof s.getOptions === "function") {
        if (stepSettingOption(s, a === "right" ? 1 : -1, false) && zone === "settings") {
          updateFocusedSettingRowDom(sIdx, s);
          scheduleSave();
        }
      }
      return;
    }
    if (a === "confirm" && s) {
      if (sTabGrabId) {
        sTabGrabId = null;
        sTabGrabSnapshot = null;
        renderTopBar(true);
        renderShelves();
        positionTracks();
        scheduleSave();
        persistUiConfig();
        window.LauncherAudio.playSfx("confirm", ui.audio);
        toast("Placed top tab");
        renderSettings();
        return;
      }
      if (s.multiToggle && sMultiItems.length) {
        const item = sMultiItems[sMultiIdx] || sMultiItems.find((x) => !x.sep);
        if (item && !item.sep) {
          s.toggle(item.id);
          const nextItems = getSettingMultiItems(s);
          const keptIdx = nextItems.findIndex((x) => x && !x.sep && x.id === item.id);
          if (keptIdx >= 0) sMultiIdx = keptIdx;
        }
        if (zone === "settings") renderSettings();
        return;
      }
      if (typeof s.getOptions === "function") {
        stepSettingOption(s, 1, true);
      } else if (s.action && typeof s.run === "function") {
        s.run();
      }
      if (zone === "settings") { renderSettings(); scheduleSave(); }
      return;
    }
    if (a === "back") {
      if (sTabGrabId) {
        if (Array.isArray(sTabGrabSnapshot)) ui.topTabsOrder = sTabGrabSnapshot.slice();
        sTabGrabId = null;
        sTabGrabSnapshot = null;
        window.LauncherAudio.playSfx("back", ui.audio);
        toast("Cancelled tab reorder");
        renderSettings();
        return;
      }
      closeSettings();
    }
  }

  /* ---------- Add / Remove Game Flows (Using Dolphin File Browser) ---------- */
  function startAddFlow() {
    window.FileBrowser.open({
      title: "Add a Game or Program",
      mode: "exec",
      onSelect: (path) => askName(path),
      onCancel: () => { zone = "rows"; updateFocusVisuals(); },
    });
  }

  function askName(path) {
    pendingAddPath = path;
    const base = path.split("/").pop().replace(/\.(exe|sh|appimage|desktop)$/i, "").replace(/[_.]+/g, " ").trim() || "Game";
    $("#name-file").textContent = path;
    const inp = $("#name-input");
    inp.value = base;
    $("#name-modal").classList.remove("hidden");
    zone = "name";
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
  }

  async function submitAdd() {
    if (addingGame) return;
    addingGame = true;
    const title = $("#name-input").value.trim();
    try {
      const r = await fetch("/api/add-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pendingAddPath, title }),
      });
      const j = await r.json();
      if (!r.ok) { toast(j.error || "Could not add that"); return; }
      $("#name-input").blur();
      $("#name-modal").classList.add("hidden");
      zone = "rows";
      await reloadLibrary(j.id);
      toast("Added " + (title || "game"));
    } catch (e) {
      toast("Launcher helper is not running");
    } finally {
      addingGame = false;
    }
  }

  function startRemoveFlow() {
    const mine = ITEMS.filter((i) => i.added);
    if (!mine.length) { toast("You have not added any games yet"); return; }
    listModalState = {
      idx: 0,
      title: "Remove Added Game",
      subtitle: "Removes the shortcut from BuildSlateDE only. Game files remain untouched.",
      rows: mine.map((i) => ({ label: i.title, sub: "Remove", id: i.id })),
      onSelect: async (row) => {
        await fetch("/api/remove-game", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id }) });
        $("#list-modal").classList.add("hidden");
        listModalState = null;
        zone = "rows";
        await reloadLibrary(null);
        toast("Removed " + row.label);
      },
    };
    zone = "list";
    renderSimpleList();
    $("#list-modal").classList.remove("hidden");
  }

  function startDeleteCustomTabFlow() {
    const tabs = Array.isArray(ui.customTabs) ? ui.customTabs.filter((t) => t && t.id) : [];
    if (!tabs.length) {
      toast("No custom tabs to delete");
      return;
    }
    const callerZone = zone;
    listModalState = {
      idx: 0,
      prevZone: callerZone,
      title: "Delete Custom Tab",
      subtitle: "Select a custom top navigation tab to delete. Games & apps remain in your library.",
      rows: tabs.map((t) => ({
        id: t.id,
        label: t.label || t.id,
        sub: ((t.itemIds && t.itemIds.length) || 0) + " items · Delete",
      })),
      onSelect: (row) => {
        $("#list-modal").classList.add("hidden");
        listModalState = null;
        zone = callerZone === "settings" ? "settings" : "rows";
        deleteCustomTopTab(row.id);
        if (zone === "settings") renderActiveSettings();
        else updateFocusVisuals();
      },
    };
    zone = "list";
    renderSimpleList();
    $("#list-modal").classList.remove("hidden");
  }

  async function startUnhideFlow() {
    if (!(window.LIBRARY && window.LIBRARY.live)) {
      toast("Hidden games manager requires live backend");
      return;
    }
    try {
      const r = await fetch("/api/hidden");
      const j = await r.json().catch(() => ({}));
      const items = Array.isArray(j.items) ? j.items : [];
      if (!items.length) {
        toast("No hidden games or apps");
        return;
      }
      listModalState = {
        idx: 0,
        title: "Hidden Games & Apps",
        subtitle: "Select a hidden title to restore it to your library shelves.",
        rows: items.map((it) => ({ label: it.title || it.id, sub: (it.source ? it.source + " · " : "") + "Restore", id: it.id })),
        onSelect: async (row) => {
          await fetch("/api/hide-game", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: row.id, hidden: false }),
          });
          $("#list-modal").classList.add("hidden");
          listModalState = null;
          zone = "rows";
          await reloadLibrary(row.id);
          toast("Restored " + row.label);
        },
      };
      zone = "list";
      renderSimpleList();
      $("#list-modal").classList.remove("hidden");
    } catch (e) {
      toast("Could not load hidden items");
    }
  }

  async function prefetchCacheNow() {
    if (!(window.LIBRARY && window.LIBRARY.live)) {
      toast("Artwork cache prefetch is active in live Linux install");
      return;
    }
    toast("Prefetching missing SteamGridDB artwork & theme music…");
    hasAutoPrefetched = false;
    await autoPrefetchLibraryArtwork(true);
    try {
      const r = await fetch("/api/cache/stats");
      if (r.ok) {
        const s = await r.json();
        const totalFiles = Number(s.images || 0) + Number(s.videos || 0) + Number(s.audio || 0);
        const mb = typeof s.totalMb === "number" ? s.totalMb : Number(((Number(s.bytes) || 0) / (1024 * 1024)).toFixed(1));
        toast(`Cache ready: ${totalFiles} files (${mb} MB)`);
        return;
      }
    } catch (e) {}
    toast("Artwork & music prefetch finished");
  }

  function renderSimpleList() {
    if (!listModalState) return;
    $("#list-title").textContent = listModalState.title || "Manage Library";
    $("#list-path").textContent = listModalState.subtitle || "";
    const box = $("#list-rows");
    box.innerHTML = "";
    listModalState.rows.forEach((row, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lrow" + (k === listModalState.idx ? " focus" : "");
      const nm = document.createElement("span");
      nm.className = "lname";
      nm.textContent = row.label;
      const sb = document.createElement("span");
      sb.className = "lsub";
      sb.textContent = row.sub;
      b.append(nm, sb);
      b.addEventListener("click", () => listModalState.onSelect(row));
      box.appendChild(b);
    });
    const focused = box.querySelector(".lrow.focus");
    if (focused) focused.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  async function reloadLibrary(focusId) {
    try {
      const r = await fetch("/api/library");
      window.LIBRARY = await r.json();
    } catch (e) {
      toast("Could not reload library");
      return;
    }
    applyLibrary();
    if (window.LIBRARY.ui && Object.keys(window.LIBRARY.ui).length) {
      ui = window.LauncherState.normalizeUiConfig(window.LIBRARY.ui);
    }
    renderAll();
    if (focusId) {
      for (let r = 0; r < renderedRows.length; r++) {
        const c = renderedRows[r].items.findIndex((x) => x.id === focusId);
        if (c >= 0) { rowIdx = r; colIdx = c; updateFocusVisuals(); break; }
      }
    }
    const sfModalOpen = !$("#storefront-modal")?.classList.contains("hidden");
    const addModalSfOpen = !$("#add-app-modal")?.classList.contains("hidden") && typeof isStorefrontTab === "function" && isStorefrontTab(addAppTab);
    if (sfModalOpen || addModalSfOpen || storefrontStatus || addSfStatus) {
      try {
        const sr = await fetch("/api/storefronts/status");
        if (sr.ok) {
          const sj = await sr.json();
          storefrontStatus = sj;
          addSfStatus = sj;
          if (sfModalOpen) renderStorefrontModal();
          if (addModalSfOpen) renderAddAppStorefront();
        }
      } catch (e) {}
    }
  }

  async function rescan() {
    toast("Refreshing library & SteamGridDB artwork…");
    try {
      await fetch("/api/rescan", { method: "POST" });
    } catch (e) {}
    await reloadLibrary(null);
    await autoPrefetchLibraryArtwork(true);
    const n = ITEMS.filter((i) => i.type === "game").length;
    toast("Library refreshed: " + n + " games");
  }

  /* ---------- Splash Screen ---------- */
  function runSplash() {
    const params = new URLSearchParams(location.search);
    if (IS_GUIDE_OVERLAY_ONLY || params.get("autostart") === "1") {
      splashActive = false;
      window.LauncherAudio.notifySplashFinished();
      return;
    }
    const old = $("#splash");
    if (old) old.remove();
    const el = document.createElement("div");
    el.id = "splash";
    document.body.appendChild(el);

    const hasCustomVid = Boolean(ui.splashVideoData || ui.splashVideoPath);
    const styles = ["bloom", "lines", "orbit"];
    let pick = ui.splashStyle === "video" && hasCustomVid
      ? "video"
      : (styles.includes(ui.splashStyle) ? ui.splashStyle : styles[Math.floor(Math.random() * styles.length)]);

    el.className = "s-" + pick;
    let vidEl = null;
    let fallbackMs = 3050;

    if (pick === "video" && hasCustomVid) {
      const src = ui.splashVideoData || ("/api/local-file?path=" + encodeURIComponent(ui.splashVideoPath));
      const cleanSrc = String(src).toLowerCase().split("?")[0];
      if (cleanSrc.endsWith(".gif") || cleanSrc.startsWith("data:image/")) {
        const img = document.createElement("img");
        img.className = "splash-custom-vid";
        img.src = src;
        img.alt = "";
        el.appendChild(img);
        fallbackMs = 3750;
      } else {
        vidEl = document.createElement("video");
        vidEl.className = "splash-custom-vid";
        vidEl.src = src;
        vidEl.autoplay = true;
        vidEl.playsInline = true;
        // Mute video audio if PlayStation/custom splash sound is enabled so they don't clash
        vidEl.muted = ui.splashSoundEnabled !== false;
        el.appendChild(vidEl);
        fallbackMs = 5200;
        vidEl.play().catch(() => {
          if (vidEl && !vidEl.muted) {
            vidEl.muted = true;
            vidEl.play().catch(() => {});
          }
        });
      }
    } else {
      if (pick === "bloom") el.insertAdjacentHTML("beforeend", '<div class="glow"></div>');
      if (pick === "lines") for (let i = 0; i < 6; i++) {
        el.insertAdjacentHTML("beforeend", `<div class="bar" style="top:${i * 16}%;animation-delay:${i * 0.12}s"></div>`);
      }
      if (pick === "orbit") [30, 48, 66].forEach((s, i) => {
        el.insertAdjacentHTML("beforeend", `<div class="ring" style="width:${s}vmin;height:${s}vmin;animation-delay:${i * 0.18}s"></div>`);
      });
    }

    const t = document.createElement("div");
    t.className = "splash-text";
    t.textContent = ui.splashGreetingMode === "classic" ? "Launcher" : pickSplashGreeting();
    el.appendChild(t);

    const verBadge = document.createElement("div");
    verBadge.className = "splash-version-badge tabular";
    const splashVer = String((window.LIBRARY && window.LIBRARY.version) || "0.7.41").replace(/^v/i, "");
    verBadge.textContent = `v${splashVer}`;
    el.appendChild(verBadge);

    const loaderEl = document.createElement("div");
    loaderEl.id = "splash-flathub-loader";
    loaderEl.className = "splash-flathub-loader tabular hidden";
    el.appendChild(loaderEl);

    let done = false;
    let finishTimer = null;
    let warmupPollTimer = null;
    let flathubSynced = false;
    let lastInputSvcStatus = null;
    let renderedInputSvcFinal = false;

    const showStartupInputToast = (initialStatus) => {
      $("#startup-input-repair-toast")?.remove();
      const toastEl = document.createElement("div");
      toastEl.id = "startup-input-repair-toast";
      toastEl.className = "splash-flathub-loader startup-input-toast tabular";
      document.body.appendChild(toastEl);

      let pollId = null;
      let hideId = null;
      const renderLine = (st) => {
        const msg = (st && st.message) ? String(st.message) : "Checking Controller Input…";
        let cls = "";
        if (st && st.done) cls = st.ok ? " is-ok" : " is-error";
        toastEl.innerHTML = `<div class="splash-loader-line${cls}">${escapeHtml(msg)}</div>`;
      };
      const scheduleFade = (st) => {
        if (hideId) return;
        const holdMs = (st && !st.ok) ? 5500 : 2800;
        hideId = setTimeout(() => {
          toastEl.classList.add("out");
          setTimeout(() => toastEl.remove(), 380);
        }, holdMs);
      };

      renderLine(initialStatus);
      if (initialStatus && initialStatus.done && !initialStatus.loading) {
        scheduleFade(initialStatus);
        return;
      }

      const pollToast = async () => {
        try {
          const r = await fetch("/api/registry/warmup-status");
          if (!r.ok) return;
          const j = await r.json().catch(() => null);
          const inp = j && j.inputService && typeof j.inputService === "object" ? j.inputService : null;
          if (!inp) {
            clearInterval(pollId);
            pollId = null;
            toastEl.remove();
            return;
          }
          renderLine(inp);
          if (inp.done || !inp.loading) {
            clearInterval(pollId);
            pollId = null;
            scheduleFade(inp);
          }
        } catch (e) {}
      };
      pollToast();
      pollId = setInterval(pollToast, 350);
    };

    const pollSplashWarmup = async () => {
      if (done) return;
      try {
        const r = await fetch("/api/registry/warmup-status");
        if (!r.ok || done) return;
        const j = await r.json().catch(() => null);
        if (!j || done) return;
        const loaded = Number(j.loaded || 0);
        const total = Number(j.total || 0);
        const sf = j.storefront && typeof j.storefront === "object" ? j.storefront : null;
        const inp = j.inputService && typeof j.inputService === "object" ? j.inputService : null;
        if (inp) lastInputSvcStatus = inp;
        const lineItems = [];
        if (total > 0 && !j.done) {
          lineItems.push({ text: `Loading Flathub ${loaded}/${total}`, cls: "" });
        } else if (j.loading && !j.done) {
          lineItems.push({ text: "Loading Flathub…", cls: "" });
        } else if (j.done && loaded > 0) {
          lineItems.push({ text: `Flathub Ready · ${loaded}/${total || loaded}`, cls: "" });
          if (!flathubSynced && (!registryFullHydrated || registryCatalog.length < loaded)) {
            flathubSynced = true;
            fetchRegistryCatalog("", { quiet: true, force: true }).catch(() => {});
          }
        }
        if (sf) {
          const sfLoaded = Number(sf.loaded || 0);
          const sfTotal = Number(sf.total || 0);
          const sfLabel = sf.label || "Steam games";
          if (sfTotal > 0 && !sf.done) {
            lineItems.push({ text: `Loading ${sfLabel} ${sfLoaded}/${sfTotal}`, cls: "" });
          } else if (sf.loading && !sf.done) {
            lineItems.push({ text: `Loading ${sfLabel}…`, cls: "" });
          } else if (sf.done && sfTotal > 0) {
            lineItems.push({ text: `${sfLabel} Ready · ${sfLoaded}/${sfTotal}`, cls: "" });
          }
        }
        if (inp && inp.message) {
          let cls = "";
          if (inp.done) {
            cls = inp.ok ? " is-ok" : " is-error";
            renderedInputSvcFinal = true;
          }
          lineItems.push({ text: inp.message, cls });
        }
        if (lineItems.length) {
          loaderEl.innerHTML = lineItems.map((it) => `<div class="splash-loader-line${it.cls}">${escapeHtml(it.text)}</div>`).join("");
          loaderEl.classList.remove("hidden");
        }
        const sfFinished = !sf || sf.done || (!sf.loading && !sf.total);
        const inpFinished = !inp || inp.done || !inp.loading;
        if (j.done && sfFinished && inpFinished) {
          clearInterval(warmupPollTimer);
          warmupPollTimer = null;
        }
      } catch (e) {}
    };
    pollSplashWarmup();
    warmupPollTimer = setInterval(pollSplashWarmup, 250);

    splashActive = true;
    window.LauncherAudio.notifySplashStarted();
    window.LauncherAudio.playSplashSound(ui.splashSoundPreset || "ps1", ui);

    skipSplash = () => {
      if (done) return;
      done = true;
      clearTimeout(finishTimer);
      clearInterval(warmupPollTimer);
      warmupPollTimer = null;
      if (vidEl) {
        try { vidEl.pause(); } catch (e) {}
      }
      splashActive = false;
      el.classList.add("out");
      setTimeout(() => el.remove(), 600);
      const stillCheckingInput = !lastInputSvcStatus || !lastInputSvcStatus.done || lastInputSvcStatus.loading;
      const needsPostNotice = Boolean(
        lastInputSvcStatus
        && lastInputSvcStatus.done
        && (!lastInputSvcStatus.ok || lastInputSvcStatus.repaired || !renderedInputSvcFinal)
      );
      if (window.LIBRARY && window.LIBRARY.live && (stillCheckingInput || needsPostNotice)) {
        showStartupInputToast(lastInputSvcStatus);
      }
      if (!launchedSession) {
        window.LauncherAudio.notifySplashFinished();
      }
    };

    if (vidEl) {
      vidEl.addEventListener("ended", () => skipSplash(), { once: true });
      vidEl.addEventListener("loadedmetadata", () => {
        if (done) return;
        const d = Number(vidEl.duration);
        if (Number.isFinite(d) && d > 0.5) {
          clearTimeout(finishTimer);
          finishTimer = setTimeout(skipSplash, Math.min(9500, Math.max(3000, Math.round(d * 1000) + 650)));
        }
      }, { once: true });
    }
    finishTimer = setTimeout(skipSplash, fallbackMs);
  }

  /* ---------- Input (Keyboard + Gamepad) ---------- */
  const KEYMAP = {
    ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
    Home: "jumpFirst", End: "jumpLast", o: "sortCards",
    Enter: "confirm", " ": "confirm", Escape: "back", Backspace: "back",
    q: "prevTab", e: "nextTab", s: "favorite", i: "details", x: "dockShortcut", v: "splash", f: "fullscreen", t: "settings", p: "editMode", y: "grabAction", g: "guide",
  };
  const BTN = {
    0: "confirm", 1: "back", 2: "dockShortcut", 3: "grabAction", 4: "prevTab", 5: "nextTab",
    8: "fullscreen", 9: "settings", 12: "up", 13: "down", 14: "left", 15: "right",
  };

  function dispatch(a, fromPad, isRepeatStep = false) {
    if (a !== "guide" && !guideOpen && typeof document.hasFocus === "function" && !document.hasFocus()) return;
    window.LauncherAudio.unlock(ui.audio);
    if (fromPad) document.body.classList.add("pad-active");
    if (splashActive) { skipSplash(); return; }

    if (a === "guide" && !(window.ControllerTester && window.ControllerTester.isListening()) && !oskListenKey) {
      toggleGuide();
      return;
    }

    if (window.ControllerTester && window.ControllerTester.isOpen()) {
      if (window.ControllerTester.isListening()) {
        if (a === "back" && !fromPad) window.ControllerTester.cancelListening();
        return;
      }
      if (window.ControllerTester.isTestMode()) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") window.LauncherAudio.playSfx("move", ui.audio);
      else if (a === "confirm") window.LauncherAudio.playSfx("confirm", ui.audio);
      window.ControllerTester.handleAction(a);
      return;
    }

    if (oskOpen) {
      oskAction(a);
      return;
    }

    if (!confirmActionState && window.DesktopShell && window.DesktopShell.isOpen()) {
      window.DesktopShell.handleAction(a);
      return;
    }

    if (steamCmdModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeSteamCmdModal();
        return;
      }
      const targets = getSteamCmdTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, steamCmdFocusIdx, a);
        if (nextIdx !== steamCmdFocusIdx) {
          steamCmdFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSteamCmdFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[steamCmdFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (sgdbKeyModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeSgdbKeyModal();
        return;
      }
      const targets = getSgdbKeyTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, sgdbKeyFocusIdx, a);
        if (nextIdx !== sgdbKeyFocusIdx) {
          sgdbKeyFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSgdbKeyFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[sgdbKeyFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (updateRepoModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeUpdateRepoModal();
        return;
      }
      const targets = getUpdateRepoTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, updateRepoFocusIdx, a);
        if (nextIdx !== updateRepoFocusIdx) {
          updateRepoFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateUpdateRepoFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[updateRepoFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (inputSelfCheckModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeInputSelfCheckModal();
        return;
      }
      const targets = getInputSelfCheckTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, inputSelfCheckFocusIdx, a);
        if (nextIdx !== inputSelfCheckFocusIdx) {
          inputSelfCheckFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateInputSelfCheckFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[inputSelfCheckFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          tgt.click();
        }
      }
      return;
    }

    if (vpnSetupModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeVpnSetupModal();
        return;
      }
      const targets = getVpnSetupTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, vpnSetupFocusIdx, a);
        if (nextIdx !== vpnSetupFocusIdx) {
          vpnSetupFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateVpnSetupFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[vpnSetupFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (sfOauthModalOpen) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeStorefrontOAuthModal();
        return;
      }
      const targets = getSfOauthTargets();
      if (targets.length && (a === "up" || a === "down" || a === "left" || a === "right")) {
        const nextIdx = findSpatialTarget(targets, sfOauthFocusIdx, a);
        if (nextIdx !== sfOauthFocusIdx) {
          sfOauthFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSfOauthFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[sfOauthFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (guideOpen) {
      if (a === "settings") {
        if (IS_GUIDE_OVERLAY_ONLY) {
          closeGuide({ resumeGame: false, openSettings: true });
        } else {
          closeGuide({ resumeGame: false });
          openSettings();
        }
        return;
      }
      guideAction(a);
      return;
    }

    if (launchedSession) {
      if (a === "left" || a === "right" || a === "up" || a === "down") {
        launchFocusIdx = launchFocusIdx === 0 ? 1 : 0;
        window.LauncherAudio.playSfx("move", ui.audio);
        updateLaunchOverlayFocusRing();
        return;
      }
      if (a === "confirm") {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        const btn = launchFocusIdx === 1 ? $("#launch-force-stop-btn") : $("#launch-resume-btn");
        if (btn) btn.click();
        return;
      }
      if (a === "back") {
        const btn = $("#launch-resume-btn");
        if (btn) btn.click();
        return;
      }
      return;
    }

    if (zone === "power") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        if (powerPendingAction) hidePowerConfirm();
        else closePowerModal();
        return;
      }
      const targets = getPowerTargets();
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        const nextIdx = findSpatialTarget(targets, powerFocusIdx, a);
        if (nextIdx !== powerFocusIdx) {
          powerFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updatePowerFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[powerFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          tgt.click();
        }
      }
      return;
    }

    if (confirmActionState) {
      const hasCheck = Boolean(confirmActionState.hasCheckbox);
      const hasAlt = Boolean(confirmActionState.hasAlt);
      const cancelIdx = hasCheck ? 1 : 0;
      const altIdx = hasAlt ? (cancelIdx + 1) : -1;
      const okIdx = hasAlt ? (altIdx + 1) : (cancelIdx + 1);
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeConfirmActionModal(false);
        return;
      }
      if (a === "up" && hasCheck) {
        confirmActionState.focusIdx = 0;
        window.LauncherAudio.playSfx("move", ui.audio);
        updateConfirmActionFocusRing();
        return;
      }
      if (a === "down" && hasCheck && confirmActionState.focusIdx === 0) {
        confirmActionState.focusIdx = hasAlt ? altIdx : cancelIdx;
        window.LauncherAudio.playSfx("move", ui.audio);
        updateConfirmActionFocusRing();
        return;
      }
      if (a === "left" || a === "up") {
        confirmActionState.focusIdx = Math.max(cancelIdx, confirmActionState.focusIdx - 1);
        window.LauncherAudio.playSfx("move", ui.audio);
        updateConfirmActionFocusRing();
        return;
      }
      if (a === "right" || a === "down") {
        confirmActionState.focusIdx = Math.min(okIdx, confirmActionState.focusIdx + 1);
        window.LauncherAudio.playSfx("move", ui.audio);
        updateConfirmActionFocusRing();
        return;
      }
      if (a === "confirm") {
        if (hasCheck && confirmActionState.focusIdx === 0) {
          const checkEl = $("#confirm-action-check");
          if (checkEl) checkEl.checked = !checkEl.checked;
          window.LauncherAudio.playSfx("move", ui.audio);
          return;
        }
        window.LauncherAudio.playSfx("confirm", ui.audio);
        if (hasAlt && confirmActionState.focusIdx === altIdx) {
          closeConfirmActionModal("alt");
        } else {
          closeConfirmActionModal(confirmActionState.focusIdx === okIdx);
        }
      }
      return;
    }

    if (a === "settings") {
      if (sfDrivePickerState) closeStorefrontDrivePicker(null);
      if (window.FileBrowser && window.FileBrowser.isOpen()) window.FileBrowser.close(true);
      if (window.GameDetails && window.GameDetails.isOpen()) window.GameDetails.close();
      if (zone === "power") closePowerModal();
      if (zone === "downloads") closeDownloadsModal();
      if (zone === "custom-tab") closeCustomTabModal();
      if (zone === "prepare-card") closePrepareCardModal();
      if (zone === "jingles") closeJinglesModal();
      if (zone === "add-app") closeAddAppModal(false);
      if (zone === "devmode") closeDevModeModal();
      if (zone === "storefront") closeStorefrontModal();
      if (zone === "name") { $("#name-input").blur(); $("#name-modal").classList.add("hidden"); zone = "rows"; }
      if (zone === "list") { $("#list-modal").classList.add("hidden"); listModalState = null; zone = "rows"; }
      zone === "settings" ? closeSettings() : openSettings();
      return;
    }

    if (zone === "settings") {
      settingsAction(a);
      return;
    }

    if (zone === "downloads") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeDownloadsModal();
        return;
      }
      const modal = $("#downloads-modal");
      const targets = getModalTargets(modal, "button:not(:disabled)");
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        const nextIdx = findSpatialTarget(targets, downloadsFocusIdx, a);
        if (nextIdx !== downloadsFocusIdx) {
          downloadsFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateDownloadsFocusRing();
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[downloadsFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          tgt.click();
        }
      }
      return;
    }

    if (sfDrivePickerState) {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeStorefrontDrivePicker(null);
        return;
      }
      const libs = Array.isArray(sfDrivePickerState.libraries) ? sfDrivePickerState.libraries : [];
      if (a === "up") {
        if (sfDrivePickerState.focusClose) return;
        if (sfDrivePickerState.focusIdx > 0) {
          sfDrivePickerState.focusIdx--;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSfDriveFocusRing();
        } else {
          sfDrivePickerState.focusClose = true;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSfDriveFocusRing();
        }
        return;
      }
      if (a === "down") {
        if (sfDrivePickerState.focusClose && libs.length) {
          sfDrivePickerState.focusClose = false;
          sfDrivePickerState.focusIdx = 0;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSfDriveFocusRing();
        } else if (sfDrivePickerState.focusIdx < libs.length - 1) {
          sfDrivePickerState.focusIdx++;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateSfDriveFocusRing();
        }
        return;
      }
      if (a === "confirm") {
        if (sfDrivePickerState.focusClose || !libs.length) {
          window.LauncherAudio.playSfx("back", ui.audio);
          closeStorefrontDrivePicker(null);
        } else {
          const picked = libs[sfDrivePickerState.focusIdx];
          if (picked) {
            window.LauncherAudio.playSfx("confirm", ui.audio);
            closeStorefrontDrivePicker(picked);
          }
        }
        return;
      }
      return;
    }

    if (window.FileBrowser.isOpen()) {
      if (a === "up" || a === "down" || a === "left" || a === "right") window.LauncherAudio.playSfx("move", ui.audio);
      else if (a === "confirm") window.LauncherAudio.playSfx("confirm", ui.audio);
      else if (a === "back") window.LauncherAudio.playSfx("back", ui.audio);
      window.FileBrowser.handleAction(a);
      return;
    }

    if (window.GameDetails.isOpen()) {
      if (a === "up" || a === "down" || a === "left" || a === "right" || a === "prevTab" || a === "nextTab") window.LauncherAudio.playSfx("move", ui.audio);
      else if (a === "confirm") window.LauncherAudio.playSfx("confirm", ui.audio);
      else if (a === "back") window.LauncherAudio.playSfx("back", ui.audio);
      window.GameDetails.handleAction(a);
      return;
    }

    if (zone === "devmode") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeDevModeModal();
        return;
      }
      const modal = $("#devmode-modal");
      const targets = getModalTargets(modal, "button:not(:disabled)");
      if (!targets.length) return;
      if (a === "left" || a === "up") {
        devModeFocusIdx = Math.max(0, devModeFocusIdx - 1);
        window.LauncherAudio.playSfx("move", ui.audio);
        updateDevModeFocusRing();
        return;
      }
      if (a === "right" || a === "down") {
        devModeFocusIdx = Math.min(targets.length - 1, devModeFocusIdx + 1);
        window.LauncherAudio.playSfx("move", ui.audio);
        updateDevModeFocusRing();
        return;
      }
      if (a === "confirm") {
        const tgt = targets[devModeFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          tgt.click();
        }
      }
      return;
    }

    if (zone === "jingles") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeJinglesModal();
        return;
      }
      const modal = $("#jingles-modal");
      const targets = getModalTargets(modal, 'button:not(:disabled), input[type="checkbox"]:not(:disabled)');
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        const nextIdx = findSpatialTarget(targets, jinglesFocusIdx, a);
        if (nextIdx !== jinglesFocusIdx) {
          jinglesFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateJinglesFocusRing();
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[jinglesFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          tgt.click();
        }
      }
      return;
    }

    if (zone === "custom-tab") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeCustomTabModal();
        return;
      }
      const modal = $("#custom-tab-modal");
      const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        const nextIdx = findSpatialTarget(targets, customTabFocusIdx, a);
        if (nextIdx !== customTabFocusIdx) {
          customTabFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateCustomTabFocusRing();
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[customTabFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (zone === "prepare-card") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closePrepareCardModal();
        return;
      }
      const modal = $("#prepare-card-modal");
      const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        const nextIdx = findSpatialTarget(targets, prepFocusIdx, a);
        if (nextIdx !== prepFocusIdx) {
          prepFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updatePrepareFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[prepFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (zone === "add-app") {
      if (discoverInfoOpen) {
        if (a === "back") {
          window.LauncherAudio.playSfx("back", ui.audio);
          closeDiscoverInfo();
          return;
        }
        const targets = getAddAppTargets();
        if (!targets.length) return;
        if (a === "up" || a === "down" || a === "left" || a === "right") {
          const nextIdx = findSpatialTarget(targets, discoverInfoFocusIdx, a);
          if (nextIdx !== discoverInfoFocusIdx) {
            discoverInfoFocusIdx = nextIdx;
            window.LauncherAudio.playSfx("move", ui.audio);
            updateDiscoverInfoFocusRing(false);
          }
          return;
        }
        if (a === "confirm") {
          const tgt = targets[discoverInfoFocusIdx];
          if (tgt) {
            window.LauncherAudio.playSfx("confirm", ui.audio);
            tgt.click();
          }
        }
        return;
      }
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeAddAppModal(true);
        return;
      }
      if (a === "grabAction") {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        openDownloadsModal();
        return;
      }
      if (a === "prevTab" || a === "nextTab") {
        const curIdx = Math.max(0, ADD_APP_TABS.indexOf(addAppTab));
        const nextIdx = (curIdx + (a === "nextTab" ? 1 : -1) + ADD_APP_TABS.length) % ADD_APP_TABS.length;
        window.LauncherAudio.playSfx("move", ui.audio);
        switchAddAppTab(ADD_APP_TABS[nextIdx]);
        return;
      }
      const targets = getAddAppTargets();
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        if (addAppTab === "directory") {
          const modal = $("#add-app-modal");
          const cur = targets[addAppFocusIdx] || targets[0];
          const topTabs = getModalTargets(modal.querySelector(".panel-head, .add-app-mode-tabs")?.parentElement || modal, "#add-app-refresh-btn, #add-app-close-btn, .add-app-mode-tabs button:not(:disabled)").filter((el) => el.closest(".panel-head, .add-app-mode-tabs"));
          const toolbar = getModalTargets($("#add-app-pane-directory .add-dir-toolbar"), "button:not(:disabled), input:not(:disabled)");
          const places = getModalTargets($("#add-dir-places"), ".fb-place-btn:not(:disabled)");
          const listRows = getModalTargets($("#add-dir-list"), ".fb-row:not(:disabled)");
          const preview = getModalTargets($("#add-dir-preview"), "button:not(:disabled)");

          let nextEl = null;
          if (places.includes(cur)) {
            const pIdx = places.indexOf(cur);
            if (a === "up") nextEl = pIdx > 0 ? places[pIdx - 1] : (toolbar[0] || topTabs[0] || cur);
            else if (a === "down") nextEl = places[Math.min(places.length - 1, pIdx + 1)];
            else if (a === "right") nextEl = listRows.find((r) => r.classList.contains("selected")) || listRows[0] || preview[0] || cur;
          } else if (listRows.includes(cur)) {
            const lIdx = listRows.indexOf(cur);
            if (a === "up") nextEl = lIdx > 0 ? listRows[lIdx - 1] : (toolbar[toolbar.length - 1] || toolbar[0] || topTabs[0] || cur);
            else if (a === "down") nextEl = listRows[Math.min(listRows.length - 1, lIdx + 1)];
            else if (a === "left") nextEl = places.find((p) => p.classList.contains("active")) || places[0] || cur;
            else if (a === "right") nextEl = preview[0] || cur;
          } else if (preview.includes(cur)) {
            const vIdx = preview.indexOf(cur);
            if (a === "left") nextEl = listRows.find((r) => r.classList.contains("selected")) || listRows[0] || places[0] || cur;
            else if (a === "up") nextEl = vIdx > 0 ? preview[vIdx - 1] : (toolbar[toolbar.length - 1] || cur);
            else if (a === "down") nextEl = preview[Math.min(preview.length - 1, vIdx + 1)];
          } else if (toolbar.includes(cur)) {
            const tIdx = toolbar.indexOf(cur);
            if (a === "left" && tIdx > 0) nextEl = toolbar[tIdx - 1];
            else if (a === "right" && tIdx < toolbar.length - 1) nextEl = toolbar[tIdx + 1];
            else if (a === "down") nextEl = cur.id === "add-dir-up-btn" ? (places[0] || listRows[0] || cur) : (listRows[0] || places[0] || cur);
            else if (a === "up") nextEl = topTabs.find((b) => b.classList.contains("active")) || topTabs[0] || cur;
          } else {
            const mIdx = topTabs.indexOf(cur);
            if (a === "left" && mIdx > 0) nextEl = topTabs[mIdx - 1];
            else if (a === "right" && mIdx >= 0 && mIdx < topTabs.length - 1) nextEl = topTabs[mIdx + 1];
            else if (a === "down") nextEl = toolbar[0] || places[0] || listRows[0] || cur;
            else {
              const sIdxFallback = findSpatialTarget(targets, addAppFocusIdx, a);
              nextEl = targets[sIdxFallback];
            }
          }
          const nextIdx = nextEl ? targets.indexOf(nextEl) : addAppFocusIdx;
          if (nextIdx >= 0 && nextIdx !== addAppFocusIdx) {
            addAppFocusIdx = nextIdx;
            window.LauncherAudio.playSfx("move", ui.audio);
            updateAddAppFocusRing(false);
          }
          return;
        }
        const nextIdx = findSpatialTarget(targets, addAppFocusIdx, a);
        if (nextIdx !== addAppFocusIdx) {
          addAppFocusIdx = nextIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateAddAppFocusRing(false);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[addAppFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (zone === "storefront") {
      if (a === "back") {
        window.LauncherAudio.playSfx("back", ui.audio);
        closeStorefrontModal();
        return;
      }
      if (a === "grabAction") {
        window.LauncherAudio.playSfx("confirm", ui.audio);
        openDownloadsModal();
        return;
      }
      if (a === "prevTab" || a === "nextTab") {
        const curIdx = Math.max(0, STOREFRONT_STATUS_FILTERS.indexOf(storefrontStatusFilter));
        const nextIdx = (curIdx + (a === "nextTab" ? 1 : -1) + STOREFRONT_STATUS_FILTERS.length) % STOREFRONT_STATUS_FILTERS.length;
        storefrontStatusFilter = STOREFRONT_STATUS_FILTERS[nextIdx];
        storefrontFilterByTab[storefrontTab] = storefrontStatusFilter;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderStorefrontModal();
        const modal = $("#storefront-modal");
        const activeBtn = modal && modal.querySelector(`[data-sf-status="${storefrontStatusFilter}"]`);
        if (modal && activeBtn) {
          const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
          const idx = targets.indexOf(activeBtn);
          if (idx >= 0) {
            storefrontFocusIdx = idx;
            updateStorefrontFocusRing();
          }
        }
        return;
      }
      const modal = $("#storefront-modal");
      const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
      if (!targets.length) return;
      if (a === "up" || a === "down" || a === "left" || a === "right") {
        if (storefrontNavigate(a)) {
          window.LauncherAudio.playSfx("move", ui.audio);
        }
        return;
      }
      if (a === "confirm") {
        const tgt = targets[storefrontFocusIdx];
        if (tgt) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          if (tgt.tagName === "INPUT") openOsk(tgt);
          else tgt.click();
        }
      }
      return;
    }

    if (zone === "name") {
      if (a === "confirm") submitAdd();
      else if (a === "back") { $("#name-input").blur(); $("#name-modal").classList.add("hidden"); zone = "rows"; updateFocusVisuals(); }
      return;
    }

    if (zone === "list" && listModalState) {
      if (a === "up" && listModalState.idx > 0) listModalState.idx--;
      else if (a === "down" && listModalState.idx < listModalState.rows.length - 1) listModalState.idx++;
      else if (a === "confirm") { listModalState.onSelect(listModalState.rows[listModalState.idx]); return; }
      else if (a === "back") {
        const retZone = listModalState.prevZone === "settings" ? "settings" : "rows";
        $("#list-modal").classList.add("hidden");
        listModalState = null;
        zone = retZone;
        if (zone === "settings") renderActiveSettings();
        else updateFocusVisuals();
        return;
      }
      renderSimpleList();
      return;
    }

    if (a !== "confirm" && a !== "grabAction") cancelHold();

    if (a === "fullscreen") {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
      return;
    }
    if (a === "editMode") { window.LiveEditor.toggle(); return; }
    if (a === "splash" && zone !== "settings") { runSplash(); return; }
    if (a === "grabAction" && zone === "rows") {
      const activeGrab = window.LiveEditor.getGrabbedCard();
      if (activeGrab) {
        const it = currentItem();
        preGrabSnapshot = null;
        window.LiveEditor.setGrabbedCard(null);
        scheduleSave();
        persistUiConfig();
        window.LauncherAudio.playSfx("confirm", ui.audio);
        toast(it ? `Placed "${it.title}"` : "Placed card");
        renderAll();
        return;
      }
      const it = currentItem();
      activateGrabModeForItem(it);
      return;
    }
    if (a === "grabAction" && zone === "dock") {
      if (dockGrabId) {
        const it = ITEMS.find((x) => x.id === dockGrabId);
        dockGrabId = null;
        dockGrabSnapshot = null;
        scheduleSave();
        persistUiConfig();
        window.LauncherAudio.playSfx("confirm", ui.audio);
        toast(it ? `Placed "${it.title}" in dock` : "Placed dock item");
        renderAll();
        return;
      }
      activateDockGrabForEntry(dockEntries()[didx]);
      return;
    }
    if (a === "dockShortcut" && (zone === "rows" || zone === "dock")) {
      const it = currentItem();
      if (it && it.id !== "__add" && it.id !== "empty") {
        toggleDockPinById(it.id);
      }
      return;
    }
    if (a === "favorite" && (zone === "rows" || zone === "dock")) {
      if (zone === "dock") {
        const de = dockEntries()[didx];
        if (de && de.store && DIRECT_APP_STORES.has(de.store)) {
          window.LauncherAudio.playSfx("confirm", ui.audio);
          handleDockStorefrontActivate(de.store, true);
          return;
        }
      }
      toggleFav();
      return;
    }

    if (zone === "settings") {
      settingsAction(a);
      return;
    }

    if (zone === "top") {
      const visibleTabs = getVisibleTopTabs();
      const totalTop = visibleTabs.length + 3; // Visible Filters + Quick Guide + Settings + Power
      if (a === "prevTab" || a === "nextTab") {
        const dir = a === "nextTab" ? 1 : -1;
        const nextIdx = (topTabIdx + dir + visibleTabs.length) % visibleTabs.length;
        switchTopTab(nextIdx, dir);
        topBtnIdx = topTabIdx;
        window.LauncherAudio.playSfx("move", ui.audio);
        renderAll();
        return;
      }
      if (a === "left" && topBtnIdx > 0) {
        topBtnIdx--;
        if (topBtnIdx < visibleTabs.length && topBtnIdx !== topTabIdx) {
          switchTopTab(topBtnIdx, -1);
          renderShelves();
        }
      } else if (a === "right" && topBtnIdx < totalTop - 1) {
        topBtnIdx++;
        if (topBtnIdx < visibleTabs.length && topBtnIdx !== topTabIdx) {
          switchTopTab(topBtnIdx, 1);
          renderShelves();
        }
      } else if (a === "down" || a === "back") {
        zone = "rows";
      } else if (a === "confirm") {
        if (topBtnIdx < visibleTabs.length) {
          if (topBtnIdx !== topTabIdx) {
            switchTopTab(topBtnIdx, topBtnIdx > topTabIdx ? 1 : -1);
            renderShelves();
          }
          zone = "rows";
          window.LauncherAudio.playSfx("confirm", ui.audio);
          updateFocusVisuals();
          return;
        } else if (topBtnIdx === visibleTabs.length) {
          toggleGuide();
          return;
        } else if (topBtnIdx === visibleTabs.length + 1) {
          openSettings();
          return;
        } else {
          openPowerModal();
          return;
        }
      } else return;
      window.LauncherAudio.playSfx("move", ui.audio);
      updateFocusVisuals();
      return;
    }

    if (zone === "dock") {
      if (dockGrabId) {
        const pinned = Array.isArray(ui.dockPinnedIds) ? ui.dockPinnedIds : [];
        const curPos = pinned.indexOf(dockGrabId);
        if ((a === "left" || a === "right") && curPos >= 0) {
          const delta = a === "left" ? -1 : 1;
          const nextPos = Math.max(0, Math.min(pinned.length - 1, curPos + delta));
          if (nextPos !== curPos) {
            const dockEl = $("#dock");
            const prevLefts = new Map();
            if (dockEl) {
              dockEl.querySelectorAll(".dk[data-dock-key]").forEach((el) => {
                prevLefts.set(el.dataset.dockKey, el.getBoundingClientRect().left);
              });
            }
            const [mv] = pinned.splice(curPos, 1);
            pinned.splice(nextPos, 0, mv);
            didx = nextPos;
            window.LauncherAudio.playSfx("move", ui.audio);
            renderAll();
            if (dockEl && prevLefts.size) {
              const movedEls = [];
              dockEl.querySelectorAll(".dk[data-dock-key]").forEach((el) => {
                const oldLeft = prevLefts.get(el.dataset.dockKey);
                if (oldLeft === undefined) return;
                const newLeft = el.getBoundingClientRect().left;
                const dx = oldLeft - newLeft;
                if (Math.abs(dx) > 0.5) {
                  el.style.transition = "none";
                  el.style.translate = dx + "px 0px";
                  movedEls.push(el);
                }
              });
              if (movedEls.length) {
                void dockEl.offsetWidth;
                movedEls.forEach((el) => {
                  el.style.transition = "";
                  el.style.translate = "";
                });
              }
            }
          }
          return;
        }
        if (a === "confirm") {
          const it = ITEMS.find((x) => x.id === dockGrabId);
          dockGrabId = null;
          dockGrabSnapshot = null;
          scheduleSave();
          persistUiConfig();
          window.LauncherAudio.playSfx("confirm", ui.audio);
          toast(it ? `Placed "${it.title}" in dock` : "Placed dock item");
          renderAll();
          return;
        }
        if (a === "back") {
          if (Array.isArray(dockGrabSnapshot)) ui.dockPinnedIds = dockGrabSnapshot.slice();
          dockGrabId = null;
          dockGrabSnapshot = null;
          window.LauncherAudio.playSfx("back", ui.audio);
          toast("Cancelled dock move");
          renderAll();
          return;
        }
        return;
      }

      const n = dockEntries().length;
      const visibleTabs = getVisibleTopTabs();
      if (a === "prevTab" || a === "nextTab") {
        const dir = a === "nextTab" ? 1 : -1;
        const nextIdx = (topTabIdx + dir + visibleTabs.length) % visibleTabs.length;
        switchTopTab(nextIdx, dir);
        topBtnIdx = topTabIdx;
        window.LauncherAudio.playSfx("move", ui.audio);
        flashFilters();
        renderAll();
        return;
      }
      if (a === "left" && didx > 0) didx--;
      else if (a === "right" && didx < n - 1) didx++;
      else if (a === "up" || a === "back") zone = "rows";
      else if (a === "confirm") {
        const e = dockEntries()[didx];
        const dockFocus = $("#dock .dk.focus");
        if (!e) return;
        if (e.settings) openSettings();
        else if (e.edit) window.LiveEditor.toggle();
        else if (e.downloads) openDownloadsModal();
        else if (e.store) handleDockStorefrontActivate(e.store, false);
        else if (e.addApp) openAddAppModal("discover");
        else selectTileItem(e.it, dockFocus ? dockFocus.getBoundingClientRect() : null);
        return;
      } else return;
      window.LauncherAudio.playSfx("move", ui.audio);
      updateFocusVisuals();
      return;
    }

    // zone === "rows"
    document.body.classList.remove("top-hover");
    const activeGrab = window.LiveEditor.getGrabbedCard();
    if (activeGrab) {
      if (a === "prevTab" || a === "nextTab") return;

      const curRow = renderedRows[rowIdx];
      if (a === "left" || a === "right") {
        const delta = a === "left" ? -1 : 1;
        const rIdx = renderedRows.findIndex((r) => r.row.id === activeGrab.rowId);
        if (rIdx < 0) return;
        rowIdx = rIdx;
        const targetRowObj = renderedRows[rowIdx];
        const shelfEl = document.querySelectorAll("#shelves .shelf")[rowIdx];
        const track = shelfEl ? shelfEl.querySelector(".row-track, .row-grid") : null;

        const prevLefts = new Map();
        if (track) {
          track.querySelectorAll(".tile[data-item-id]").forEach((el) => {
            prevLefts.set(el.dataset.itemId, el.getBoundingClientRect().left);
          });
          const divEl = track.querySelector(".shelf-divider");
          if (divEl) prevLefts.set("__divider", divEl.getBoundingClientRect().left);
        }

        const res = window.LiveEditor.shiftGrabbedCard(targetRowObj.row, activeGrab.itemId, delta);
        if (!res || !res.moved) return;

        targetRowObj.items = window.LauncherState.resolveRowItems(targetRowObj.row, ITEMS, getActiveTopTab().id, ui);
        const foundIdx = targetRowObj.items.findIndex((x) => x.id === activeGrab.itemId);
        colIdx = foundIdx >= 0 ? foundIdx : res.newIdx;

        if (track) {
          const tileMap = new Map();
          track.querySelectorAll(".tile[data-item-id]").forEach((el) => {
            el.style.transition = "none";
            el.style.translate = "0px 0px";
            tileMap.set(el.dataset.itemId, el);
          });
          let dividerEl = track.querySelector(".shelf-divider");
          if (dividerEl) {
            dividerEl.style.transition = "none";
            dividerEl.style.translate = "0px 0px";
            dividerEl.remove();
          }
          const activeTabId = getActiveTopTab().id;
          targetRowObj.items.forEach((item, idx) => {
            const tileEl = tileMap.get(item.id);
            if (tileEl) track.appendChild(tileEl);
            const isFav = activeTabId !== "favorites" && (ui.favs || []).includes(item.id);
            const nextItem = targetRowObj.items[idx + 1];
            const nextIsFav = nextItem && (ui.favs || []).includes(nextItem.id);
            if (isFav && !nextIsFav && item.id !== "__add" && nextItem && nextItem.id !== "__add") {
              if (!dividerEl) {
                dividerEl = document.createElement("div");
                dividerEl.className = "shelf-divider";
              }
              track.appendChild(dividerEl);
            }
          });
        }

        trackNeedsSnap = false;
        updateFocusVisuals();

        if (track) {
          track.querySelectorAll(".tile[data-item-id]").forEach((el) => {
            const prev = prevLefts.get(el.dataset.itemId);
            if (prev === undefined) return;
            const base = el.getBoundingClientRect().left;
            const dx = prev - base;
            if (Math.abs(dx) > 0.5) el.style.translate = dx + "px 0";
          });
          const divEl = track.querySelector(".shelf-divider");
          if (divEl && prevLefts.has("__divider")) {
            const prev = prevLefts.get("__divider");
            const base = divEl.getBoundingClientRect().left;
            const dx = prev - base;
            if (Math.abs(dx) > 0.5) divEl.style.translate = dx + "px 0";
          }
          void track.offsetWidth;
          track.querySelectorAll(".tile[data-item-id], .shelf-divider").forEach((el) => {
            el.style.transition = "";
            el.style.translate = "0px 0px";
          });
        }

        window.LauncherAudio.playSfx("move", ui.audio);
        return;
      }

      if (a === "up" || a === "down") {
        if (renderedRows.length > 1) {
          const nextRowIdx = a === "up" ? rowIdx - 1 : rowIdx + 1;
          if (nextRowIdx >= 0 && nextRowIdx < renderedRows.length) {
            const targetRow = renderedRows[nextRowIdx].row;
            window.LiveEditor.moveCardToRow(activeGrab.itemId, activeGrab.rowId, targetRow.id, null);
            window.LiveEditor.setGrabbedCard({ rowId: targetRow.id, itemId: activeGrab.itemId });
            rowIdx = nextRowIdx;
            const resolvedNext = window.LauncherState.resolveRowItems(targetRow, ITEMS, getActiveTopTab().id, ui);
            const foundIdx = resolvedNext.findIndex((x) => x.id === activeGrab.itemId);
            if (foundIdx >= 0) colIdx = foundIdx;
            window.LauncherAudio.playSfx("move", ui.audio);
            renderAll();
          }
        }
        return;
      }

      if (a === "back") {
        if (preGrabSnapshot) {
          ui.cardOrder = preGrabSnapshot.cardOrder;
          ui.favs = preGrabSnapshot.favs || ui.favs;
          ui.rows = preGrabSnapshot.rows;
          rowIdx = preGrabSnapshot.rowIdx;
          colIdx = preGrabSnapshot.colIdx;
          preGrabSnapshot = null;
        }
        window.LiveEditor.setGrabbedCard(null);
        window.LauncherAudio.playSfx("back", ui.audio);
        toast("Cancelled move");
        renderAll();
        return;
      }

      if (a === "confirm") {
        const it = currentItem();
        preGrabSnapshot = null;
        window.LiveEditor.setGrabbedCard(null);
        scheduleSave();
        persistUiConfig();
        window.LauncherAudio.playSfx("confirm", ui.audio);
        toast(it ? `Placed "${it.title}"` : "Placed card");
        renderAll();
        return;
      }
      return;
    }

    if (a === "prevTab" || a === "nextTab") {
      const visibleTabs = getVisibleTopTabs();
      const dir = a === "nextTab" ? 1 : -1;
      const nextIdx = (topTabIdx + dir + visibleTabs.length) % visibleTabs.length;
      switchTopTab(nextIdx, dir);
      topBtnIdx = topTabIdx;
      window.LauncherAudio.playSfx("move", ui.audio);
      flashFilters();
      renderAll();
      return;
    }

    const curRow = renderedRows[rowIdx];
    if (a === "jumpFirst") {
      if (curRow && curRow.items.length && colIdx !== 0) {
        colIdx = 0;
        window.LauncherAudio.playSfx("move", ui.audio);
        updateFocusVisuals(false);
      }
      return;
    }
    if (a === "jumpLast") {
      if (curRow && curRow.items.length) {
        const lastIdx = curRow.items.length - 1;
        if (colIdx !== lastIdx) {
          colIdx = lastIdx;
          window.LauncherAudio.playSfx("move", ui.audio);
          updateFocusVisuals(false);
        }
      }
      return;
    }
    if (a === "sortCards") {
      const activeTab = getActiveTopTab();
      const tabId = activeTab ? activeTab.id : "all";
      if (tabId === "recent") {
        window.LauncherAudio.playSfx("back", ui.audio);
        toast("Recent tab is always ordered by most recently played");
        return;
      }
      const SORT_MODES = [
        { id: "recent", label: "Recent" },
        { id: "alphabetical", label: "Alphabetical" },
        { id: "date_added", label: "Date Added" },
        { id: "size_on_disk", label: "Size on Disk" },
      ];
      if (!ui.tabSort || typeof ui.tabSort !== "object") ui.tabSort = {};
      const curSort = ui.tabSort[tabId] || "recent";
      const curSIdx = Math.max(0, SORT_MODES.findIndex((m) => m.id === curSort));
      const nextMode = SORT_MODES[(curSIdx + 1) % SORT_MODES.length];
      ui.tabSort[tabId] = nextMode.id;
      const focusedBefore = currentItem();
      scheduleSave();
      window.LauncherAudio.playSfx("confirm", ui.audio);
      renderAll();
      if (focusedBefore) {
        const curItems = renderedRows[rowIdx] ? renderedRows[rowIdx].items : [];
        const newIdx = curItems.findIndex((x) => x.id === focusedBefore.id);
        colIdx = newIdx >= 0 ? newIdx : 0;
      } else {
        colIdx = 0;
      }
      updateFocusVisuals(false);
      toast(`${activeTab ? activeTab.label : "Tab"} sorted: ${nextMode.label}`);
      return;
    }
    if (a === "left") {
      if (colIdx > 0) colIdx--;
      else return;
    } else if (a === "right") {
      if (curRow && colIdx < curRow.items.length - 1) colIdx++;
      else return;
    } else if (a === "up") {
      if (rowIdx > 0) {
        rowIdx--;
        colIdx = Math.min(colIdx, Math.max(0, renderedRows[rowIdx].items.length - 1));
      } else {
        zone = "top";
        topBtnIdx = topTabIdx;
      }
    } else if (a === "down") {
      if (rowIdx < renderedRows.length - 1) {
        rowIdx++;
        colIdx = Math.min(colIdx, Math.max(0, renderedRows[rowIdx].items.length - 1));
      } else {
        const dockBtns = [...$("#dock").querySelectorAll(".dk")];
        if (dockBtns.length) {
          const libIdx = dockBtns.findIndex((b) => b.classList.contains("tool-store"));
          const addIdx = dockBtns.findIndex((b) => b.classList.contains("tool-add"));
          didx = libIdx >= 0 ? libIdx : (addIdx >= 0 ? addIdx : 0);
        } else {
          didx = 0;
        }
        zone = "dock";
      }
    } else if (a === "confirm") {
      const it = currentItem();
      const focusEl = $(".tile.focus");
      if (window.LiveEditor.isActive() && it) {
        window.LiveEditor.openCardModal(it, curRow ? curRow.row : null);
      } else {
        selectTileItem(it, focusEl ? focusEl.getBoundingClientRect() : null);
      }
      return;
    } else return;

    window.LauncherAudio.playSfx("move", ui.audio);
    updateFocusVisuals(Boolean(isRepeatStep));
  }

  function shouldHoldEditOnConfirm() {
    if (!ui.holdAppToOpenCard) return false;
    if (splashActive || window.FileBrowser.isOpen() || window.GameDetails.isOpen()) return false;
    if (window.LiveEditor.isActive() || window.LiveEditor.getGrabbedCard()) return false;
    if (zone !== "rows" && zone !== "dock") return false;
    const it = currentItem();
    return Boolean(it && it.type === "app" && it.id !== "__add" && it.id !== "empty");
  }

  function shouldHoldMoveOnGrab() {
    if (splashActive || window.FileBrowser.isOpen() || window.GameDetails.isOpen()) return false;
    if (window.LiveEditor.isActive() || window.LiveEditor.getGrabbedCard() || dockGrabId) return false;
    if (zone === "rows") {
      const it = currentItem();
      return Boolean(it && it.id !== "__add" && it.id !== "empty");
    }
    if (zone === "dock") {
      const e = dockEntries()[didx];
      return Boolean(e && e.it);
    }
    return false;
  }

  let settingsTabHoldTimer = null;
  let settingsTabHoldFired = false;
  let kbConfirmSettingsHold = false;

  function shouldHoldSettingsTabOnConfirm() {
    if (zone !== "settings" || sTabGrabId) return false;
    if (isModernSettings() && !s2Editing) return false;
    const list = visibleSettings();
    const s = list[sIdx];
    if (!s || !s.reorderable || !s.multiToggle) return false;
    const items = getSettingMultiItems(s);
    const curItem = items[sMultiIdx];
    return Boolean(curItem && !curItem.sep && s.isChecked(curItem.id));
  }

  function startSettingsTabHold() {
    clearTimeout(settingsTabHoldTimer);
    settingsTabHoldFired = false;
    settingsTabHoldTimer = setTimeout(() => {
      settingsTabHoldTimer = null;
      if (!shouldHoldSettingsTabOnConfirm()) return;
      const list = visibleSettings();
      const s = list[sIdx];
      const items = getSettingMultiItems(s);
      const curItem = items[sMultiIdx];
      if (!curItem || curItem.sep || !s.isChecked(curItem.id)) return;
      settingsTabHoldFired = true;
      sTabGrabSnapshot = Array.isArray(ui.topTabsOrder) ? ui.topTabsOrder.slice() : null;
      sTabGrabId = curItem.id;
      window.LauncherAudio.playSfx("confirm", ui.audio);
      toast(`Grabbed "${curItem.label}" — D-Pad/Stick to reorder, A to place`);
      renderActiveSettings();
    }, 420);
  }

  function endSettingsTabHold(fromPad) {
    if (settingsTabHoldTimer) {
      clearTimeout(settingsTabHoldTimer);
      settingsTabHoldTimer = null;
    }
    const fired = settingsTabHoldFired;
    settingsTabHoldFired = false;
    if (!fired) {
      dispatch("confirm", Boolean(fromPad));
    }
  }

  function resolveKeyAction(key) {
    if (!key) return undefined;
    return KEYMAP[key] || (key.length === 1 ? KEYMAP[key.toLowerCase()] : undefined);
  }

  const REPEAT_INITIAL_MS = 320;
  const REPEAT_INTERVAL_MS = 92;
  const DIR_RELEASE_GRACE_MS = 38;
  const DIR_REPEAT_ACTIONS = new Set(["left", "right", "up", "down"]);
  const OPPOSITE_DIR = { left: "right", right: "left", up: "down", down: "up" };
  const ANALOG_PRESS_THRESHOLD = 0.46;
  const ANALOG_RELEASE_THRESHOLD = 0.22;
  const SELECT_EXIT_HOLD_MS = 2500;
  const SELECT_HUD_SHOW_MS = 320;
  const SELECT_RING_CIRC = 163.36;
  const CT_B_EXIT_HOLD_MS = 2000;
  const MENU_B_EXIT_HOLD_MS = 1500;
  let settingsVertLockUntil = 0;

  const kbDown = new Set();
  const held = {};
  const dirLastSeenAt = {};
  const analogDirHeld = { left: false, right: false, up: false, down: false };
  let selectHoldStartedAt = 0;
  let selectHoldFired = false;
  let ctBHoldStartedAt = 0;
  let ctBHoldFired = false;
  let menuBHoldStartedAt = 0;
  let menuBHoldFired = false;

  function decodeHatSwitchAxes9(hat, restVal) {
    const out = [];
    if (typeof hat !== "number" || !Number.isFinite(hat)) return out;
    if (Math.abs(hat) > 1.05 || Math.abs(hat) <= 0.02) return out;
    if (typeof restVal === "number" && Number.isFinite(restVal) && Math.abs(restVal) >= 0.92 && Math.abs(restVal) <= 1.05 && Math.abs(hat - restVal) <= 0.14) {
      return out;
    }
    const near = (target) => Math.abs(hat - target) <= 0.16;
    if (near(-1.0) || near(-0.714) || near(1.0)) out.push("up");
    if (near(-0.714) || near(-0.428) || near(-0.142)) out.push("right");
    if (near(-0.142) || near(0.142) || near(0.428)) out.push("down");
    if (near(0.428) || near(0.714) || near(1.0)) out.push("left");
    return out;
  }

  function decodeAxisPairDpad(axX, axY) {
    const out = [];
    if (typeof axX === "number" && Number.isFinite(axX)) {
      if (axX < -0.5) out.push("left");
      else if (axX > 0.5) out.push("right");
    }
    if (typeof axY === "number" && Number.isFinite(axY)) {
      if (axY < -0.5) out.push("up");
      else if (axY > 0.5) out.push("down");
    }
    return out;
  }

  /* ---------- Step 3B: buildslate-input SSE Client & Service Bridge ---------- */
  const INPUT_STREAM_HEARTBEAT_TIMEOUT_MS = 26000;
  const SERVICE_BTN_TO_STD_IDX = {
    a: 0, confirm: 0,
    b: 1, back: 1,
    x: 2, west: 2, dockshortcut: 2,
    y: 3, north: 3, grabaction: 3,
    lb: 4, prevtab: 4,
    rb: 5, nexttab: 5,
    lt: 6, jumpfirst: 6,
    rt: 7, jumplast: 7,
    select: 8,
    start: 9, settings: 9,
    l3: 10,
    r3: 11, sortcards: 11,
    dpad_up: 12, up: 12,
    dpad_down: 13, down: 13,
    dpad_left: 14, left: 14,
    dpad_right: 15, right: 15,
    guide: 16,
    paddle_l: 17, paddle_l4: 17,
    paddle_r: 18, paddle_r4: 18,
  };
  const SERVICE_ACTION_TO_APP_ACTION = {
    confirm: "confirm",
    back: "back",
    dockShortcut: "dockShortcut",
    grabAction: "grabAction",
    prevTab: "prevTab",
    nextTab: "nextTab",
    jumpFirst: "jumpFirst",
    jumpLast: "jumpLast",
    settings: "settings",
    sortCards: "sortCards",
    west: "dockShortcut",
    north: "grabAction",
    lb: "prevTab",
    rb: "nextTab",
    lt: "jumpFirst",
    rt: "jumpLast",
    start: "settings",
    r3: "sortCards",
    up: "up",
    down: "down",
    left: "left",
    right: "right",
  };

  const inputServiceState = {
    mode: "fallback", // "service" | "fallback"
    connected: false,
    streamConnected: false,
    owner: "launcher",
    gameRunning: false,
    guideOpen: false,
    nativeGuideLayer: false,
    mouseActive: false,
    mouseMode: "hold",
    mouseAvailable: true,
    mouseUnavailableReason: "",
    dpadEnabled: true,
    devices: [],
    gamepadCount: 0,
    mappingsDir: "~/.config/buildslate-de/input-mappings",
    testerPads: [],
    lastHeartbeatAt: 0,
    lastReason: "",
    lastEvent: null,
    everConnected: false,
  };

  const serviceDown = new Set();
  const serviceDiscreteDirDown = new Set();
  const serviceButtonHeld = new Set();
  let serviceSelectDown = false;
  let serviceBackDown = false;
  let serviceLeftClickDown = false;
  let serviceRightClickDown = false;
  let serviceCursorAxes = { lx: 0, ly: 0, rx: 0, ry: 0 };

  let inputStreamAbort = null;
  let inputStreamEventSource = null;
  let inputStreamGen = 0;
  let inputStreamReconnectTimer = null;
  let inputStreamWatchdogTimer = null;
  let inputStreamRetryCount = 0;
  let lastAnnouncedServiceMode = null;
  let lastAnnouncedUinputAvailable = true;
  let lastAnnouncedMigrationKey = "";
  let inputStreamTesterListeners = new Set();
  let inputStreamStatusListeners = new Set();
  let lastOwnerSyncSent = "";
  let lastOwnerSyncAt = 0;

  function isInputServiceActive() {
    const liveReady = IS_GUIDE_OVERLAY_ONLY
      ? (window.location.protocol === "http:" || window.location.protocol === "https:")
      : Boolean(window.LIBRARY && window.LIBRARY.live);
    return Boolean(
      liveReady
      && inputServiceState.streamConnected
      && inputServiceState.connected
      && inputServiceState.mode === "service"
    );
  }

  function isSystemMouseHandledByService() {
    return Boolean(isInputServiceActive() && inputServiceState.mouseAvailable);
  }

  function getInputServiceSettingsDesc() {
    const mapPath = `${inputServiceState.mappingsDir || "~/.config/buildslate-de/input-mappings"}/<vid>_<pid>.json`;
    if (isInputServiceActive()) {
      if (!inputServiceState.mouseAvailable) {
        return `Input service: Running — system mouse unavailable (no /dev/uinput permission; using in-launcher fallback cursor). Open Self-Check to fix. Custom maps save to ${mapPath}.`;
      }
      return `Input service: Running — checks /dev/uinput, SDL mappings & Steam Input with one-click graphical install. Custom maps save to ${mapPath}.`;
    }
    return "Input service: Not running (using fallback) — open Self-Check to install or start buildslate-input without a terminal.";
  }

  function clearServiceTransientButtons() {
    serviceDown.clear();
    serviceDiscreteDirDown.clear();
    serviceButtonHeld.clear();
    serviceSelectDown = false;
    serviceBackDown = false;
    serviceLeftClickDown = false;
    serviceRightClickDown = false;
    serviceCursorAxes = { lx: 0, ly: 0, rx: 0, ry: 0 };
  }

  function notifyInputStatusListeners() {
    inputStreamStatusListeners.forEach((fn) => {
      try { fn(inputServiceState); } catch (e) {}
    });
    if (zone === "settings") renderActiveSettings();
    if (inputSelfCheckModalOpen) renderInputSelfCheckReport(inputSelfCheckReport);
  }

  function transitionInputServiceMode(nextMode, reason = "", notifyBackend = false) {
    const normalized = nextMode === "service" ? "service" : "fallback";
    inputServiceState.mode = normalized;
    inputServiceState.lastReason = reason || "";
    if (normalized === "service") {
      inputServiceState.everConnected = true;
      backendPadCache = null;
      if (inputServiceState.mouseAvailable && mouseModeActive) {
        mouseModeActive = false;
        syncMouseModeUi();
      }
    } else {
      clearServiceTransientButtons();
      inputServiceState.testerPads = [];
    }

    if (lastAnnouncedServiceMode !== normalized) {
      const prevMode = lastAnnouncedServiceMode;
      lastAnnouncedServiceMode = normalized;
      if (normalized === "fallback") {
        if (!IS_GUIDE_OVERLAY_ONLY) {
          toast("Input service: Not running (using fallback) — open Settings → Controls → Self-Check to fix.");
        }
        if (notifyBackend && window.LIBRARY && window.LIBRARY.live) {
          fetch("/api/input/fallback-notice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "fallback", reason: reason || "stream disconnected" }),
          }).catch(() => {});
        }
      } else if (prevMode === "fallback") {
        if (!IS_GUIDE_OVERLAY_ONLY) {
          toast("Input service: Running — reconnected to buildslate-input.");
        }
        if (notifyBackend && window.LIBRARY && window.LIBRARY.live) {
          fetch("/api/input/fallback-notice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "service", reason: reason || "reconnected" }),
          }).catch(() => {});
        }
      }
      notifyInputStatusListeners();
      wakeInputLoop("service-mode-" + normalized);
    } else {
      notifyInputStatusListeners();
    }
  }

  function maybeAnnounceUinputUnavailable(available, reason = "") {
    const ok = available !== false;
    inputServiceState.mouseAvailable = ok;
    inputServiceState.mouseUnavailableReason = ok ? "" : (reason || "No /dev/uinput write permission.");
    if (!ok && lastAnnouncedUinputAvailable) {
      lastAnnouncedUinputAvailable = false;
      if (!IS_GUIDE_OVERLAY_ONLY) {
        toast("System mouse unavailable (no /dev/uinput permission) — using in-launcher fallback cursor. Open Self-Check to fix.");
      }
      notifyInputStatusListeners();
    } else if (ok && !lastAnnouncedUinputAvailable) {
      lastAnnouncedUinputAvailable = true;
      if (mouseModeActive) {
        mouseModeActive = false;
        syncMouseModeUi();
      }
      notifyInputStatusListeners();
    }
  }

  function syncInputServiceOwner(owner, reason = "") {
    if (!window.LIBRARY || !window.LIBRARY.live) return;
    const target = String(owner || "launcher");
    const now = Date.now();
    const forceNow = reason === "exit-suspended" || reason === "guide-home" || reason === "guide-settings" || reason === "exit-to-home";
    if (!forceNow && target === lastOwnerSyncSent && (now - lastOwnerSyncAt) < 400) return;
    lastOwnerSyncSent = target;
    lastOwnerSyncAt = now;
    fetch("/api/input/owner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: target, reason }),
    }).catch(() => {});
  }

  function handleServiceMigrationEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    const key = `${ev.path || ""}|${ev.controller || ""}`;
    if (key && key === lastAnnouncedMigrationKey) return;
    lastAnnouncedMigrationKey = key;
    if (!IS_GUIDE_OVERLAY_ONLY) {
      const msg = ev.message
        || `Copied your custom controller map into ${ev.path || "~/.config/buildslate-de/input-mappings/"} (original kept as fallback).`;
      toast(msg);
    }
  }

  function handleServiceActionEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    const evType = String(ev.type || "");
    if (evType === "chord") {
      if (ev.chord === "select_mouse") {
        selectUsedAsModifier = true;
        $("#select-exit-hud")?.classList.add("hidden");
      }
      return;
    }
    const pressed = Boolean(ev.pressed);
    const rawAct = String(ev.action || "");
    const svcAct = String(ev.serviceAction || ev.button || rawAct || "").toLowerCase();
    const src = String(ev.source || "");

    if (svcAct) {
      if (pressed) serviceButtonHeld.add(svcAct);
      else serviceButtonHeld.delete(svcAct);
    }

    // Handle OSK custom button listener in service mode
    if (oskListenKey && pressed && svcAct && svcAct in SERVICE_BTN_TO_STD_IDX) {
      const now = performance.now();
      if (now >= oskListenArmedAt) {
        const bIdx = SERVICE_BTN_TO_STD_IDX[svcAct];
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        const boundAction = oskListenKey;
        const labelBound = formatOskBindingLabel(bIdx, { mapping: "standard" });
        if (boundAction === "sortCards") {
          if (!ui.gamepad.map || typeof ui.gamepad.map !== "object") {
            ui.gamepad.map = window.LauncherState.defaultUiConfig().gamepad.map;
          }
          ui.gamepad.map.sortCards = bIdx;
          ui.gamepad.customized = true;
        } else {
          if (!ui.gamepad.oskMap || typeof ui.gamepad.oskMap !== "object") {
            ui.gamepad.oskMap = { shift: 10, backspace: 2, space: 3, enter: 9, clear: 8 };
          }
          ui.gamepad.oskMap[boundAction] = bIdx;
          ui.gamepad.oskCustomized = true;
        }
        oskListenKey = null;
        oskListenBaseline.clear();
        window.LauncherAudio.playSfx("confirm", ui.audio);
        scheduleSave();
        toast(boundAction === "sortCards" ? `Bound Sort Tab Cards to ${labelBound}` : `Bound OSK ${boundAction} to ${labelBound}`);
        if (zone === "settings") renderActiveSettings();
        wakeInputLoop("service-osk-bind");
        return;
      }
    }

    if (svcAct === "guide" || rawAct === "guide") {
      // Guide button is owned by launcher.py (opens overlay / raises window and pushes guide_sync)
      return;
    }
    if (svcAct.startsWith("paddle_")) {
      // Back-paddle mouse mode is owned by buildslate-input (pushes mouse_mode)
      return;
    }

    if (svcAct === "select" || rawAct === "select") {
      serviceSelectDown = pressed;
      pollPad(performance.now());
      return;
    }
    if (svcAct === "back" || svcAct === "b" || rawAct === "back") {
      serviceBackDown = pressed;
    }
    if (svcAct === "confirm" || svcAct === "a" || svcAct === "lt" || rawAct === "confirm" || rawAct === "jumpFirst") {
      serviceLeftClickDown = serviceButtonHeld.has("confirm") || serviceButtonHeld.has("a") || serviceButtonHeld.has("lt");
    }
    if (svcAct === "rt" || rawAct === "jumpLast") {
      serviceRightClickDown = serviceButtonHeld.has("rt");
    }

    const gpCfg = ui.gamepad || window.LauncherState.defaultUiConfig().gamepad;
    const dpadOn = gpCfg.dpadEnabled !== false;
    const isDiscreteDir = (src === "dpad" || src === "hat");
    if (isDiscreteDir && !dpadOn && (rawAct === "up" || rawAct === "down" || rawAct === "left" || rawAct === "right")) {
      return;
    }

    const appAct = SERVICE_ACTION_TO_APP_ACTION[rawAct] || SERVICE_ACTION_TO_APP_ACTION[svcAct];
    if (appAct) {
      if (pressed) {
        serviceDown.add(appAct);
        if (isDiscreteDir && DIR_REPEAT_ACTIONS.has(appAct)) {
          serviceDiscreteDirDown.add(appAct);
        }
      } else {
        serviceDown.delete(appAct);
        serviceDiscreteDirDown.delete(appAct);
      }
    }
    // Process SSE press/release transitions immediately instead of waiting for requestAnimationFrame,
    // which can be throttled in WebKitGTK layer-shell overlays or cancelled by rapid press+release pairs.
    lastPadActivityAt = performance.now();
    pollPad(lastPadActivityAt);
  }

  function handleServiceSseMessage(eventName, data) {
    inputServiceState.lastHeartbeatAt = Date.now();
    if (eventName === "heartbeat") return;
    if (!data || typeof data !== "object") return;

    if (eventName === "state") {
      const wasConnected = inputServiceState.connected;
      inputServiceState.connected = Boolean(data.connected);
      inputServiceState.owner = String(data.owner || "launcher");
      inputServiceState.gameRunning = Boolean(data.gameRunning);
      inputServiceState.guideOpen = Boolean(data.guideOpen);
      inputServiceState.nativeGuideLayer = Boolean(data.nativeGuideLayer);
      inputServiceState.mouseActive = Boolean(data.mouseActive);
      inputServiceState.mouseMode = String(data.mouseMode || "hold");
      inputServiceState.dpadEnabled = data.dpadEnabled !== false;
      if (data.mappingsDir) inputServiceState.mappingsDir = String(data.mappingsDir);
      if (data.lastEvent && typeof data.lastEvent === "object") {
        inputServiceState.lastEvent = data.lastEvent;
      } else {
        inputServiceState.lastEvent = {
          type: "state",
          summary: `state:owner=${inputServiceState.owner}`,
          ts: Date.now(),
        };
      }
      if (Array.isArray(data.devices)) {
        inputServiceState.devices = data.devices;
        inputServiceState.gamepadCount = Number(data.gamepadCount) || data.devices.filter((d) => !d.consumer_only).length;
        if (inputServiceState.connected && inputServiceState.gamepadCount !== gamepadCount) {
          gamepadCount = inputServiceState.gamepadCount;
          renderStatusIcons();
        }
      }
      const nextMode = (data.mode === "service" && data.connected) ? "service" : "fallback";
      transitionInputServiceMode(nextMode, data.reason || "", false);
      if (nextMode === "service") {
        maybeAnnounceUinputUnavailable(data.mouseAvailable !== false, data.mouseUnavailableReason || "");
        if (!inputServiceState.mouseAvailable) {
          if (mouseModeActive !== inputServiceState.mouseActive) {
            mouseModeActive = inputServiceState.mouseActive;
            syncMouseModeUi({ flashOff: !mouseModeActive });
          }
        } else if (wasConnected !== inputServiceState.connected || inputServiceState.mouseActive) {
          syncMouseModeUi();
        }
        if (Array.isArray(data.migrations) && data.migrations.length > 0) {
          handleServiceMigrationEvent(data.migrations[data.migrations.length - 1]);
        }
      }
      if (IS_GUIDE_OVERLAY_ONLY) {
        const shouldBeOpen = Boolean(inputServiceState.guideOpen || inputServiceState.owner === "guide_bar");
        if (shouldBeOpen && !guideOpen) {
          openGuide(undefined, { fromBackendSync: true });
        } else if (shouldBeOpen && guideOpen) {
          updateGuideFocusRing();
        } else if (!shouldBeOpen && guideOpen) {
          closeGuide({ resumeGame: true, fromBackendSync: true });
        }
      }
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
      return;
    }

    if (eventName === "devices") {
      const devs = Array.isArray(data.devices) ? data.devices : [];
      const prevCount = inputServiceState.gamepadCount;
      inputServiceState.devices = devs;
      inputServiceState.gamepadCount = Number(data.gamepadCount) || devs.filter((d) => !d.consumer_only).length;
      inputServiceState.lastEvent = {
        type: "devices",
        summary: `devices:${inputServiceState.gamepadCount}`,
        ts: Date.now(),
      };
      if (isInputServiceActive()) {
        if (inputServiceState.gamepadCount !== gamepadCount) {
          const increased = inputServiceState.gamepadCount > prevCount;
          gamepadCount = inputServiceState.gamepadCount;
          renderStatusIcons();
          if (increased && !IS_GUIDE_OVERLAY_ONLY) toast("Controller connected");
        }
      }
      notifyInputStatusListeners();
      return;
    }

    if (eventName === "action") {
      const actLabel = String(data.action || data.serviceAction || "unknown");
      inputServiceState.lastEvent = {
        type: "action",
        summary: `action:${actLabel} (${data.pressed ? "down" : "up"})`,
        ts: Date.now(),
      };
      if (isInputServiceActive()) {
        handleServiceActionEvent(data);
      }
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
      return;
    }

    if (eventName === "guide_sync") {
      const wantOpen = data.guideOpen !== undefined ? Boolean(data.guideOpen) : Boolean(data.open);
      const seq = Number(data.guideToggleSeq !== undefined ? data.guideToggleSeq : data.seq) || 0;
      const nativeLayer = Boolean(data.nativeGuideLayer);
      lastGuideSyncAt = Date.now();
      if (seq > lastGuideToggleSeq) lastGuideToggleSeq = seq;
      guideToggleBaselineReady = true;
      inputServiceState.guideOpen = wantOpen;
      inputServiceState.nativeGuideLayer = nativeLayer;
      inputServiceState.lastEvent = {
        type: "guide_sync",
        summary: `guide_sync:${wantOpen ? "open" : "closed"}`,
        ts: Date.now(),
      };
      if (IS_GUIDE_OVERLAY_ONLY) {
        if (wantOpen && !guideOpen) {
          openGuide(undefined, { fromBackendSync: true });
        } else if (wantOpen && guideOpen) {
          updateGuideFocusRing();
        } else if (!wantOpen && guideOpen) {
          closeGuide({ resumeGame: true, fromBackendSync: true });
        }
      } else if (!nativeLayer) {
        if (wantOpen && !guideOpen) {
          openGuide(undefined, { fromBackendSync: true });
        } else if (!wantOpen && guideOpen) {
          closeGuide({ resumeGame: true, fromBackendSync: true });
        }
      } else if (!wantOpen && guideOpen) {
        closeGuide({ resumeGame: true, fromBackendSync: true });
      }
      if (!IS_GUIDE_OVERLAY_ONLY && !wantOpen && data.openSettings) {
        openSettings();
      }
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
      return;
    }

    if (eventName === "mouse_mode") {
      const active = Boolean(data.active);
      inputServiceState.mouseActive = active;
      inputServiceState.lastEvent = {
        type: "mouse_mode",
        summary: `mouse_mode:${active ? "on" : "off"}`,
        ts: Date.now(),
      };
      if (data.mode) inputServiceState.mouseMode = String(data.mode);
      if (data.mouseAvailable !== undefined) {
        maybeAnnounceUinputUnavailable(Boolean(data.mouseAvailable), data.mouseUnavailableReason || "");
      }
      if (active) {
        selectUsedAsModifier = true;
        selectHoldStartedAt = 0;
        $("#select-exit-hud")?.classList.add("hidden");
      }
      if (inputServiceState.mouseAvailable) {
        mouseModeActive = false;
        virtualMouseManual = false;
        backPaddleToggleOn = false;
        syncMouseModeUi({ flashOff: !active });
      } else {
        mouseModeActive = active;
        virtualMouseManual = active;
        backPaddleToggleOn = active;
        syncMouseModeUi({ flashOff: !active });
      }
      if (guideOpen) renderGuideQuickGrid();
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
      return;
    }

    if (eventName === "select_long_press") {
      selectHoldStartedAt = 0;
      selectHoldFired = true;
      inputServiceState.lastEvent = {
        type: "select_long_press",
        summary: "long_press:select",
        ts: Date.now(),
      };
      $("#select-exit-hud")?.classList.add("hidden");
      if (!IS_GUIDE_OVERLAY_ONLY && !(window.ControllerTester && window.ControllerTester.isTestMode())) {
        triggerExitToHome();
      }
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
      return;
    }

    if (eventName === "cursor_axes") {
      serviceCursorAxes = {
        lx: Number(data.lx) || 0,
        ly: Number(data.ly) || 0,
        rx: Number(data.rx) || 0,
        ry: Number(data.ry) || 0,
      };
      if (mouseModeActive && !inputServiceState.mouseAvailable) {
        wakeInputLoop("service-cursor-axes");
      }
      return;
    }

    if (eventName === "tester_frame") {
      const pads = Array.isArray(data.pads) ? data.pads : [];
      inputServiceState.testerPads = pads;
      inputStreamTesterListeners.forEach((fn) => {
        try { fn(pads, data); } catch (e) {}
      });
      return;
    }

    if (eventName === "uinput_warning") {
      inputServiceState.lastEvent = {
        type: "uinput_warning",
        summary: "uinput_warning:unavailable",
        ts: Date.now(),
      };
      maybeAnnounceUinputUnavailable(false, data.reason || "");
      return;
    }

    if (eventName === "migration") {
      inputServiceState.lastEvent = {
        type: "migration",
        summary: "migration:custom_map",
        ts: Date.now(),
      };
      handleServiceMigrationEvent(data);
      if (inputSelfCheckModalOpen) updateInputSelfCheckLiveLine();
    }
  }

  function scheduleInputStreamReconnect(reason = "") {
    if (inputStreamReconnectTimer) return;
    const delays = [1500, 2500, 4000, 5000];
    const delay = delays[Math.min(inputStreamRetryCount, delays.length - 1)];
    inputStreamRetryCount += 1;
    inputStreamReconnectTimer = setTimeout(() => {
      inputStreamReconnectTimer = null;
      startInputServiceStream();
    }, delay);
  }

  function startInputServiceStream() {
    const canStream = IS_GUIDE_OVERLAY_ONLY
      ? (window.location.protocol === "http:" || window.location.protocol === "https:")
      : Boolean(window.LIBRARY && window.LIBRARY.live);
    if (!canStream) return;
    if (IS_GUIDE_OVERLAY_ONLY && (!window.LIBRARY || !window.LIBRARY.live)) {
      window.LIBRARY = Object.assign({ live: true, items: [], version: "0.7.41" }, window.LIBRARY || {}, { live: true });
    }
    if (inputStreamAbort) {
      try { inputStreamAbort.abort(); } catch (e) {}
      inputStreamAbort = null;
    }
    if (inputStreamEventSource) {
      try { inputStreamEventSource.close(); } catch (e) {}
      inputStreamEventSource = null;
    }
    if (inputStreamWatchdogTimer) {
      clearInterval(inputStreamWatchdogTimer);
      inputStreamWatchdogTimer = null;
    }

    const streamGen = ++inputStreamGen;
    const role = IS_GUIDE_OVERLAY_ONLY ? "guide" : "launcher";
    const streamUrl = `/api/input/stream?role=${encodeURIComponent(role)}`;

    const startFetchStream = () => {
      if (streamGen !== inputStreamGen) return;
      const ctrl = new AbortController();
      inputStreamAbort = ctrl;

      (async () => {
        try {
          const res = await fetch(streamUrl, {
            method: "GET",
            headers: { Accept: "text/event-stream" },
            cache: "no-store",
            signal: ctrl.signal,
          });
          if (!res.ok || !res.body) {
            throw new Error(`HTTP ${res.status}`);
          }
          inputServiceState.streamConnected = true;
          inputServiceState.lastHeartbeatAt = Date.now();
          inputStreamRetryCount = 0;

          // Backup watchdog in case connection stalls silently without TCP close
          inputStreamWatchdogTimer = setInterval(() => {
            if (!inputServiceState.streamConnected) return;
            if (Date.now() - inputServiceState.lastHeartbeatAt > INPUT_STREAM_HEARTBEAT_TIMEOUT_MS) {
              try { ctrl.abort(); } catch (e) {}
            }
          }, 3000);

          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let curEvent = "message";
          let curDataLines = [];

          const flushFrame = () => {
            if (!curDataLines.length) {
              curEvent = "message";
              return;
            }
            const raw = curDataLines.join("\n");
            curDataLines = [];
            const evName = curEvent || "message";
            curEvent = "message";
            try {
              const parsed = JSON.parse(raw);
              handleServiceSseMessage(evName, parsed);
            } catch (e) {}
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            inputServiceState.lastHeartbeatAt = Date.now();
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              if (line === "") {
                flushFrame();
              } else if (line.startsWith(":")) {
                // comment keepalive
              } else if (line.startsWith("event:")) {
                curEvent = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                curDataLines.push(line.slice(5).trim());
              }
            }
          }
          // Stream closed cleanly — switch to fallback immediately (0ms delay)
          if (inputStreamAbort === ctrl) {
            inputServiceState.streamConnected = false;
            inputServiceState.connected = false;
            inputServiceState.lastEvent = { type: "stream", summary: "stream:closed", ts: Date.now() };
            transitionInputServiceMode("fallback", "input stream closed", true);
            scheduleInputStreamReconnect("closed");
          }
        } catch (err) {
          if (inputStreamAbort === ctrl) {
            inputServiceState.streamConnected = false;
            inputServiceState.connected = false;
            const why = (err && err.name === "AbortError") ? "heartbeat timeout" : ((err && err.message) || "stream error");
            inputServiceState.lastEvent = { type: "stream", summary: `stream:${why}`, ts: Date.now() };
            transitionInputServiceMode("fallback", why, true);
            scheduleInputStreamReconnect(why);
          }
        } finally {
          if (inputStreamWatchdogTimer) {
            clearInterval(inputStreamWatchdogTimer);
            inputStreamWatchdogTimer = null;
          }
        }
      })();
    };

    // Prefer native EventSource (authenticated via HttpOnly SameSite=Strict session cookie)
    // so WebKitGTK / libsoup3 delivers every small SSE action frame immediately with zero buffering.
    if (typeof EventSource === "function") {
      (async () => {
        try {
          if (window.BuildSlateAuth && typeof window.BuildSlateAuth.ensureReady === "function") {
            await window.BuildSlateAuth.ensureReady();
          }
          if (window.BuildSlateAuth && typeof window.BuildSlateAuth.syncCookie === "function") {
            await window.BuildSlateAuth.syncCookie(false);
          }
        } catch (e) {}
        if (streamGen !== inputStreamGen || inputStreamEventSource || inputStreamAbort) return;

        const sseEventNames = [
          "state",
          "devices",
          "action",
          "guide_sync",
          "mouse_mode",
          "select_long_press",
          "cursor_axes",
          "tester_frame",
          "uinput_warning",
          "migration",
          "heartbeat",
        ];

        const openEventSource = (allowCookieRetry) => {
          if (streamGen !== inputStreamGen || inputStreamEventSource || inputStreamAbort) return;
          let openedOnce = false;
          const es = new EventSource(streamUrl, { withCredentials: true });
          inputStreamEventSource = es;

          es.onopen = () => {
            if (inputStreamEventSource !== es) return;
            openedOnce = true;
            inputServiceState.streamConnected = true;
            inputServiceState.lastHeartbeatAt = Date.now();
            inputStreamRetryCount = 0;
            if (inputStreamWatchdogTimer) clearInterval(inputStreamWatchdogTimer);
            inputStreamWatchdogTimer = setInterval(() => {
              if (inputStreamEventSource !== es) return;
              if (Date.now() - inputServiceState.lastHeartbeatAt > INPUT_STREAM_HEARTBEAT_TIMEOUT_MS) {
                try { es.close(); } catch (e) {}
                inputStreamEventSource = null;
                inputServiceState.streamConnected = false;
                inputServiceState.connected = false;
                transitionInputServiceMode("fallback", "heartbeat timeout", true);
                scheduleInputStreamReconnect("heartbeat timeout");
              }
            }, 3000);
          };

          sseEventNames.forEach((evName) => {
            es.addEventListener(evName, (evt) => {
              if (inputStreamEventSource !== es) return;
              if (!openedOnce) {
                openedOnce = true;
                inputServiceState.streamConnected = true;
                inputStreamRetryCount = 0;
              }
              inputServiceState.lastHeartbeatAt = Date.now();
              try {
                const parsed = JSON.parse(evt.data);
                handleServiceSseMessage(evName, parsed);
              } catch (e) {}
            });
          });

          es.onerror = () => {
            if (inputStreamEventSource !== es) return;
            try { es.close(); } catch (e) {}
            inputStreamEventSource = null;
            if (inputStreamWatchdogTimer) {
              clearInterval(inputStreamWatchdogTimer);
              inputStreamWatchdogTimer = null;
            }
            if (!openedOnce) {
              if (allowCookieRetry && window.BuildSlateAuth && typeof window.BuildSlateAuth.syncCookie === "function") {
                window.BuildSlateAuth.syncCookie(true).then((ok) => {
                  if (streamGen !== inputStreamGen) return;
                  if (ok) openEventSource(false);
                  else startFetchStream();
                }).catch(() => {
                  if (streamGen === inputStreamGen) startFetchStream();
                });
                return;
              }
              // Fall back to authenticated fetch ReadableStream if EventSource cookie wasn't accepted
              startFetchStream();
              return;
            }
            inputServiceState.streamConnected = false;
            inputServiceState.connected = false;
            inputServiceState.lastEvent = { type: "stream", summary: "stream:disconnected", ts: Date.now() };
            transitionInputServiceMode("fallback", "input stream disconnected", true);
            scheduleInputStreamReconnect("disconnected");
          };
        };

        openEventSource(true);
      })();
      return;
    }

    startFetchStream();
  }

  window.BuildSlateInputService = {
    isServiceActive: () => isInputServiceActive(),
    getState: () => Object.assign({}, inputServiceState, {
      active: isInputServiceActive(),
      statusLabel: isInputServiceActive() ? "Input service: Running" : "Input service: Not running (using fallback)",
    }),
    getTesterPads: () => inputServiceState.testerPads.slice(),
    onTesterFrame: (fn) => {
      if (typeof fn === "function") inputStreamTesterListeners.add(fn);
      return () => inputStreamTesterListeners.delete(fn);
    },
    onStatusChange: (fn) => {
      if (typeof fn === "function") inputStreamStatusListeners.add(fn);
      return () => inputStreamStatusListeners.delete(fn);
    },
    setTesterActive: (active) => {
      if (!window.LIBRARY || !window.LIBRARY.live) return Promise.resolve();
      return fetch("/api/input/tester", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: Boolean(active) }),
      }).catch(() => {});
    },
    saveCustomMapping: (payload) => {
      if (!window.LIBRARY || !window.LIBRARY.live) return Promise.resolve({ ok: false });
      return fetch("/api/input/mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      }).then((r) => r.json().catch(() => ({ ok: false }))).catch(() => ({ ok: false }));
    },
    setOwner: (owner, reason = "") => syncInputServiceOwner(owner, reason),
  };

  let backendPadCache = null;
  let backendPadLastFetchAt = 0;
  let backendPadFetchInFlight = false;

  function maybeRefreshBackendPadState(nowMs, forceFast = false) {
    if (isInputServiceActive()) return;
    if (backendPadFetchInFlight) return;
    const testerActive = Boolean(window.ControllerTester && window.ControllerTester.isOpen());
    const padConnected = Boolean(backendPadCache && backendPadCache.connected);
    const interval = (testerActive || forceFast || padConnected) ? 38 : 1800;
    if (nowMs - backendPadLastFetchAt < interval) return;
    backendPadLastFetchAt = nowMs;
    backendPadFetchInFlight = true;
    fetch("/api/gamepad-state")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.ok) {
          backendPadCache = data;
          if (data.connected && currentInputPollMode !== "raf") {
            const hasExt = Array.isArray(data.buttons) && data.buttons.some((v, idx) => idx >= 0 && v > 0.28);
            if (hasExt) wakeInputLoop("backend-evdev");
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        backendPadFetchInFlight = false;
      });
  }

  function buildMergedGamepadWrapper(rawPad, backend) {
    const rawBtns = Array.from(rawPad.buttons || [], (b) => ({
      pressed: Boolean(b && b.pressed),
      value: b && typeof b.value === "number" ? b.value : (b && b.pressed ? 1 : 0),
    }));
    const backBtns = backend && backend.connected && Array.isArray(backend.buttons) ? backend.buttons : [];
    const totalBtns = Math.max(rawBtns.length, backBtns.length);
    const mergedBtns = new Array(totalBtns);
    for (let i = 0; i < totalBtns; i++) {
      const rb = rawBtns[i];
      const bv = typeof backBtns[i] === "number" ? backBtns[i] : 0;
      const rv = rb ? rb.value : 0;
      const pressed = Boolean((rb && rb.pressed) || rv > 0.28 || bv > 0.28);
      mergedBtns[i] = {
        pressed,
        value: Math.max(rv, bv),
      };
    }
    return {
      index: rawPad.index,
      id: rawPad.id || (backend && (backend.id || backend.name)) || "Gamepad",
      mapping: rawPad.mapping || "",
      connected: true,
      axes: Array.from(rawPad.axes || []),
      buttons: mergedBtns,
      _driver: backend && backend.driver ? backend.driver : "",
      _vendor: backend && backend.vendor ? backend.vendor : "",
      _product: backend && backend.product ? backend.product : "",
      _protocol: backend && backend.protocol ? backend.protocol : "",
      _hasSeparatePaddles: Boolean(backend && backend.hasSeparatePaddles),
      _paddleSource: backend && backend.paddleSource ? backend.paddleSource : "none",
      _evdevKeycodes: backend && Array.isArray(backend.evdevKeycodes) ? backend.evdevKeycodes : [],
    };
  }

  function getMergedConnectedPads(nowMs = performance.now()) {
    if (isInputServiceActive()) {
      return inputServiceState.testerPads.slice();
    }
    maybeRefreshBackendPadState(nowMs);
    const rawList = navigator.getGamepads ? navigator.getGamepads() : [];
    const out = [];
    for (let i = 0; i < rawList.length; i++) {
      const p = rawList[i];
      if (!p) continue;
      if (out.length === 0 && backendPadCache && backendPadCache.connected) {
        out.push(buildMergedGamepadWrapper(p, backendPadCache));
      } else {
        out.push(p);
      }
    }
    if (out.length === 0 && backendPadCache && backendPadCache.connected) {
      const backBtns = Array.isArray(backendPadCache.buttons) ? backendPadCache.buttons : [];
      out.push({
        index: 0,
        id: backendPadCache.id || backendPadCache.name || "Linux Evdev Controller",
        mapping: "",
        connected: true,
        axes: Array.isArray(backendPadCache.axes) ? backendPadCache.axes.slice() : [0, 0, 0, 0],
        buttons: backBtns.map((v) => ({ pressed: v > 0.28, value: typeof v === "number" ? v : 0 })),
        _evdevOnly: true,
        _driver: backendPadCache.driver || "",
        _vendor: backendPadCache.vendor || "",
        _product: backendPadCache.product || "",
        _protocol: backendPadCache.protocol || "dinput",
        _hasSeparatePaddles: Boolean(backendPadCache.hasSeparatePaddles),
        _paddleSource: backendPadCache.paddleSource || "none",
        _evdevKeycodes: Array.isArray(backendPadCache.evdevKeycodes) ? backendPadCache.evdevKeycodes : [],
      });
    }
    return out;
  }

  window.getBuildSlateGamepads = () => getMergedConnectedPads(performance.now());
  window.decodeHatSwitchWithRest = decodeHatSwitchAxes9;

  function isBindingPressed(pad, spec) {
    if (!pad || spec === undefined || spec === null) return false;
    if (typeof spec === "number") {
      const b = pad.buttons[spec];
      return Boolean(b && (b.pressed || (typeof b.value === "number" && b.value > 0.28)));
    }
    if (typeof spec === "string") {
      const am = spec.match(/^(?:axis|trig):(\d+):(\+1|-1)$/);
      if (am) {
        const ax = Number(am[1]);
        const sign = am[2] === "+1" ? 1 : -1;
        const val = pad.axes[ax];
        if (typeof val !== "number" || !Number.isFinite(val)) return false;
        const base = getPadAxisBaseline(pad);
        const restVal = typeof base[ax] === "number" ? base[ax] : 0;
        if (sign > 0 && restVal <= -0.65) return val > -0.25;
        if (sign < 0 && restVal >= 0.65) return val < 0.25;
        return sign > 0 ? val > 0.55 : val < -0.55;
      }
      const hm = spec.match(/^hat:(\d+):(up|down|left|right)$/);
      if (hm) {
        const ax = Number(hm[1]);
        const dir = hm[2];
        if (ax === 8 || ax === 9) {
          const base = getPadAxisBaseline(pad);
          return decodeHatSwitchAxes9(pad.axes[ax], base[ax]).includes(dir);
        }
      }
    }
    return false;
  }

  function getFirstActivePad() {
    const pads = getMergedConnectedPads(performance.now());
    return pads[0] || null;
  }

  function resolveEffectiveMapForPad(pad, gpCfg) {
    const base = (gpCfg && gpCfg.map) || {};
    if (!pad || (gpCfg && gpCfg.customized)) return base;
    if (isHidGenericPad(pad)) {
      return Object.assign({}, base, {
        confirm: 0, back: 1, dockShortcut: 3, grabAction: 4,
        prevTab: 6, nextTab: 7, lt: 8, rt: 9,
        select: 10, settings: 11, guide: 12, l3: 13, r3: 14, sortCards: 14,
      });
    }
    if (isRawLinuxPad(pad)) {
      return Object.assign({}, base, { select: 6, settings: 7, guide: 8, l3: 9, sortCards: 10, r3: 10, lt: "axis:2:+1", rt: "axis:5:+1" });
    }
    if ((!pad.mapping || pad.mapping !== "standard") && pad.axes && pad.axes.length >= 6) {
      const pBase = getPadAxisBaseline(pad);
      if ((pBase[2] ?? 0) <= -0.65 && (pBase[5] ?? 0) <= -0.65) {
        return Object.assign({}, base, { lt: "axis:2:+1", rt: "axis:5:+1" });
      }
    }
    return base;
  }

  function resolveEffectiveOskMapForPad(pad, gpCfg) {
    const rawOsk = (gpCfg && gpCfg.oskMap) || { shift: 10, backspace: 2, space: 3, enter: 9, clear: 8 };
    const out = Object.assign({ shift: 10, backspace: 2, space: 3, enter: 9, clear: 8 }, rawOsk);
    if (!(gpCfg && gpCfg.oskCustomized)) {
      const gmap = resolveEffectiveMapForPad(pad || getFirstActivePad(), gpCfg);
      if (gmap && typeof gmap === "object") {
        if (typeof gmap.dockShortcut === "number") out.backspace = gmap.dockShortcut;
        if (typeof gmap.grabAction === "number") out.space = gmap.grabAction;
        if (typeof gmap.l3 === "number") out.shift = gmap.l3;
        else if (isHidGenericPad(pad)) out.shift = 13;
        else if (isRawLinuxPad(pad)) out.shift = 9;
        if (typeof gmap.settings === "number") out.enter = gmap.settings;
        if (typeof gmap.select === "number") out.clear = gmap.select;
      }
    }
    return out;
  }

  async function triggerExitToHome() {
    exitSuspendedLaunchMode(true);
    const mode = ui.selectHoldExitMode === "all" ? "all" : "apps";
    let stopped = 0;
    try {
      const r = await fetch("/api/exit-running", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, focusedOnly: true }),
      });
      const j = await r.json().catch(() => ({}));
      stopped = Number(j && j.stopped) || 0;
    } catch (e) {}

    if (oskOpen) closeOsk();
    if (guideOpen) closeGuide({ resumeGame: false });
    if (zone === "power") closePowerModal();
    if ($("#power-modal") && !$("#power-modal").classList.contains("hidden")) {
      $("#power-modal").classList.add("hidden");
    }
    if (zone === "custom-tab") closeCustomTabModal();
    if ($("#custom-tab-modal") && !$("#custom-tab-modal").classList.contains("hidden")) {
      $("#custom-tab-modal").classList.add("hidden");
    }
    if (zone === "prepare-card") closePrepareCardModal();
    if ($("#prepare-card-modal") && !$("#prepare-card-modal").classList.contains("hidden")) {
      $("#prepare-card-modal").classList.add("hidden");
    }
    if (zone === "jingles") closeJinglesModal();
    if (zone === "add-app") closeAddAppModal(false);
    if (zone === "devmode") closeDevModeModal();
    if ($("#add-app-modal") && !$("#add-app-modal").classList.contains("hidden")) {
      $("#add-app-modal").classList.add("hidden");
    }
    if ($("#devmode-modal") && !$("#devmode-modal").classList.contains("hidden")) {
      $("#devmode-modal").classList.add("hidden");
    }
    if ($("#storefront-modal") && !$("#storefront-modal").classList.contains("hidden")) {
      $("#storefront-modal").classList.add("hidden");
    }
    if (window.ControllerTester && window.ControllerTester.isOpen()) window.ControllerTester.close();
    if (window.FileBrowser && window.FileBrowser.isOpen()) window.FileBrowser.close(true);
    if (window.GameDetails && window.GameDetails.isOpen()) window.GameDetails.close();
    if (window.LiveEditor && window.LiveEditor.isActive()) window.LiveEditor.toggle(false);
    if ($("#name-modal") && !$("#name-modal").classList.contains("hidden")) {
      $("#name-input").blur();
      $("#name-modal").classList.add("hidden");
    }
    if ($("#list-modal") && !$("#list-modal").classList.contains("hidden")) {
      $("#list-modal").classList.add("hidden");
      listModalState = null;
    }
    if (zone === "settings") {
      prevZone = "rows";
      closeSettings();
    }
    zone = "rows";
    topTabIdx = 0;
    topBtnIdx = 0;
    rowIdx = 0;
    colIdx = 0;
    renderAll();
    if (!IS_GUIDE_OVERLAY_ONLY) syncInputServiceOwner("launcher", "exit-to-home");

    const scopeLabel = mode === "all" ? "Games & Apps" : "Apps";
    toast(stopped > 0
      ? `Exited ${stopped} running ${stopped === 1 ? "process" : "processes"} — Returned Home`
      : `Returned to Home Menu (${scopeLabel})`);
  }

  function isAnySubMenuOpen() {
    if (launchedSession && !guideOpen) return false;
    if (window.ControllerTester && window.ControllerTester.isOpen()) return false;
    return Boolean(
      oskOpen
      || guideOpen
      || (window.FileBrowser && window.FileBrowser.isOpen())
      || (window.GameDetails && window.GameDetails.isOpen())
      || ["settings", "power", "add-app", "prepare-card", "custom-tab", "devmode", "storefront", "jingles", "name", "list"].includes(zone)
    );
  }

  function forceCloseActiveSubMenu() {
    if (oskOpen) closeOsk();
    if (guideOpen) closeGuide();
    if (zone === "power") {
      closePowerModal();
      return;
    }
    if (zone === "custom-tab") {
      closeCustomTabModal();
      return;
    }
    if (zone === "prepare-card") {
      closePrepareCardModal();
      return;
    }
    if (window.FileBrowser && window.FileBrowser.isOpen()) {
      window.FileBrowser.close(true);
      return;
    }
    if (window.GameDetails && window.GameDetails.isOpen()) {
      window.GameDetails.close();
      return;
    }
    if (zone === "devmode") {
      closeDevModeModal();
      return;
    }
    if (zone === "jingles") {
      closeJinglesModal();
      return;
    }
    if (zone === "add-app") {
      closeAddAppModal(true);
      return;
    }
    if (zone === "storefront") {
      closeStorefrontModal();
      return;
    }
    if (zone === "name") {
      $("#name-input")?.blur();
      $("#name-modal")?.classList.add("hidden");
      zone = "rows";
      updateFocusVisuals();
      return;
    }
    if (zone === "list") {
      const retZone = listModalState && listModalState.prevZone === "settings" ? "settings" : "rows";
      $("#list-modal")?.classList.add("hidden");
      listModalState = null;
      zone = retZone;
      if (zone === "settings") renderActiveSettings();
      else updateFocusVisuals();
      return;
    }
    if (zone === "settings") {
      closeSettings();
    }
  }

  function updateMenuBHold(now, isBDown) {
    const hud = $("#b-exit-hud");
    const txt = $("#b-exit-hud-text");
    const fill = $("#b-exit-fill");
    const active = isBDown && isAnySubMenuOpen();
    if (!active) {
      if (menuBHoldStartedAt > 0) {
        menuBHoldStartedAt = 0;
        menuBHoldFired = false;
        if (hud) hud.classList.add("hidden");
        if (fill) fill.style.width = "0%";
      }
      return;
    }
    if (menuBHoldFired) return;
    if (menuBHoldStartedAt <= 0) {
      menuBHoldStartedAt = Math.max(1, now);
      menuBHoldFired = false;
    }
    const elapsed = Math.max(0, now - menuBHoldStartedAt);
    if (elapsed >= 220) {
      const pct = Math.min(100, (elapsed / MENU_B_EXIT_HOLD_MS) * 100);
      const rem = Math.max(0, (MENU_B_EXIT_HOLD_MS - elapsed) / 1000).toFixed(1);
      if (hud) hud.classList.remove("hidden");
      if (txt) txt.textContent = `Hold B to close menu (${rem}s)`;
      if (fill) fill.style.width = `${pct.toFixed(1)}%`;
    }
    if (elapsed >= MENU_B_EXIT_HOLD_MS) {
      menuBHoldFired = true;
      menuBHoldStartedAt = 0;
      if (hud) hud.classList.add("hidden");
      if (fill) fill.style.width = "0%";
      window.LauncherAudio.playSfx("back", ui.audio);
      forceCloseActiveSubMenu();
    }
  }

  function updateSelectHoldHud(now, isSelectDown) {
    const hud = $("#select-exit-hud");
    const bar = $("#select-exit-bar");
    const secEl = $("#select-exit-sec");
    const scopeEl = $("#select-exit-scope");

    if (!isSelectDown) {
      if (selectHoldStartedAt > 0) {
        const heldMs = now - selectHoldStartedAt;
        const fired = selectHoldFired;
        const usedMod = selectUsedAsModifier;
        selectHoldStartedAt = 0;
        selectHoldFired = false;
        selectUsedAsModifier = false;
        if (hud) hud.classList.add("hidden");
        if (!fired && !usedMod && heldMs < SELECT_HUD_SHOW_MS && !(window.ControllerTester && window.ControllerTester.isOpen())) {
          dispatch("fullscreen", true);
        }
      }
      return;
    }

    if (window.ControllerTester && window.ControllerTester.isTestMode()) {
      if (hud) hud.classList.add("hidden");
      return;
    }
    if (selectUsedAsModifier) {
      if (hud) hud.classList.add("hidden");
      return;
    }

    if (selectHoldStartedAt <= 0) {
      selectHoldStartedAt = Math.max(1, now);
      selectHoldFired = false;
    }

    // Only allow Hold-Select-to-Exit when a BuildSlateDE-opened app/game actually holds focus
    const canExitFocusedTarget = Boolean(launchedSession || lastCanExitFocused);
    if (!canExitFocusedTarget) {
      if (hud) hud.classList.add("hidden");
      return;
    }

    const elapsed = Math.max(0, now - selectHoldStartedAt);
    if (elapsed >= SELECT_HUD_SHOW_MS && !selectHoldFired) {
      const pct = Math.min(1, elapsed / SELECT_EXIT_HOLD_MS);
      if (hud) hud.classList.remove("hidden");
      if (bar) bar.style.strokeDashoffset = String((SELECT_RING_CIRC * (1 - pct)).toFixed(2));
      if (secEl) secEl.textContent = Math.max(0, (SELECT_EXIT_HOLD_MS - elapsed) / 1000).toFixed(1) + "s";
      if (scopeEl) scopeEl.textContent = ui.selectHoldExitMode === "all" ? "Exit Focused Game / App" : "Exit Focused App";
    }
    if (elapsed >= SELECT_EXIT_HOLD_MS && !selectHoldFired) {
      selectHoldFired = true;
      if (hud) hud.classList.add("hidden");
      if (!isInputServiceActive()) {
        triggerExitToHome();
      }
    }
  }

  function updateTesterBHold(now, isBDown) {
    const testerOpen = Boolean(window.ControllerTester && window.ControllerTester.isOpen());
    if (!testerOpen || !isBDown || (window.ControllerTester && window.ControllerTester.isListening())) {
      if (ctBHoldStartedAt > 0) {
        ctBHoldStartedAt = 0;
        ctBHoldFired = false;
        if (window.ControllerTester) window.ControllerTester.updateBHoldProgress(0, 2.0, false);
      }
      return;
    }
    if (ctBHoldStartedAt <= 0) {
      ctBHoldStartedAt = Math.max(1, now);
      ctBHoldFired = false;
    }
    const elapsed = Math.max(0, now - ctBHoldStartedAt);
    const pct = Math.min(1, elapsed / CT_B_EXIT_HOLD_MS);
    const remSec = Math.max(0, (CT_B_EXIT_HOLD_MS - elapsed) / 1000);
    window.ControllerTester.updateBHoldProgress(pct, remSec, elapsed >= 180);
    if (elapsed >= CT_B_EXIT_HOLD_MS && !ctBHoldFired) {
      ctBHoldFired = true;
      ctBHoldStartedAt = 0;
      window.ControllerTester.close();
      toast("Exited Controller Tester");
    }
  }

  window.addEventListener("keydown", (e) => {
    const hasFocus = typeof document.hasFocus !== "function" || document.hasFocus();
    if (!hasFocus) return;
    if (isSuperKeyEvent(e)) {
      if (!oskListenKey && !e.repeat) {
        if (!e.ctrlKey && !e.altKey && !e.shiftKey) {
          metaSoloPending = true;
          metaSoloPressedAt = Date.now();
        } else {
          metaSoloPending = false;
        }
      }
      e.preventDefault();
      return;
    }
    // Any other key pressed while Windows/Super is held cancels bare-Super tap
    metaSoloPending = false;
    if (oskListenKey && e.key === "Escape") {
      e.preventDefault();
      cancelOskShortcutListening(true);
      return;
    }
    if (!oskListenKey && (e.key === "XF86HomePage" || e.key === "BrowserHome")) {
      e.preventDefault();
      // When buildslate-input is active, it owns hardware Guide/Consumer-Control events exclusively.
      // Handling keydown here too would open Guide on press and immediately close it on tap:guide release!
      if (!isInputServiceActive()) {
        toggleGuide();
      }
      return;
    }
    if (!oskListenKey && (
      (e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "g")
      || (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "g")
      || (e.altKey && !e.ctrlKey && !e.shiftKey && e.key === "Home")
    )) {
      e.preventDefault();
      requestAuthoritativeGuideToggle();
      return;
    }
    if (launchedSession && e.key === "Escape" && !guideOpen) {
      e.preventDefault();
      openGuide();
      return;
    }
    if (e.altKey && e.key === "Tab" && window.DesktopShell && !window.DesktopShell.isLocked()) {
      e.preventDefault();
      if (window.DesktopShell.isWindowsOpen()) window.DesktopShell.closeWindows();
      else window.DesktopShell.openWindows();
      return;
    }
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "l" && window.DesktopShell && !window.DesktopShell.isLocked()) {
      e.preventDefault();
      executePowerAction("lock", true);
      return;
    }
    const a = resolveKeyAction(e.key);
    if (window.ControllerTester && window.ControllerTester.isOpen()) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (window.ControllerTester.isListening()) window.ControllerTester.cancelListening();
        else window.ControllerTester.close();
        return;
      }
      if (!window.ControllerTester.isTestMode() && !window.ControllerTester.isListening()) {
        if (e.repeat && a && DIR_REPEAT_ACTIONS.has(a)) { e.preventDefault(); return; }
        if (a && DIR_REPEAT_ACTIONS.has(a)) { e.preventDefault(); kbDown.add(a); return; }
        if (a === "confirm") { e.preventDefault(); dispatch("confirm", false); return; }
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && window.LiveEditor.isActive()) {
      e.preventDefault();
      if (e.shiftKey) window.LiveEditor.redo();
      else window.LiveEditor.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && window.LiveEditor.isActive()) {
      e.preventDefault();
      window.LiveEditor.redo();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (oskOpen && tag !== "INPUT" && tag !== "TEXTAREA") {
      if (e.key === "Backspace") {
        e.preventDefault();
        window.LauncherAudio.playSfx("back", ui.audio);
        triggerOskKey("Backspace");
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        window.LauncherAudio.playSfx("move", ui.audio);
        triggerOskKey("Space");
        return;
      }
    }
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      if (e.key === "Enter" && zone === "name") { e.preventDefault(); dispatch("confirm", false); }
      else if (e.key === "Escape") { e.preventDefault(); dispatch("back", false); }
      return;
    }
    if (e.repeat) {
      if (a && (DIR_REPEAT_ACTIONS.has(a) || a === "confirm" || a === "grabAction")) {
        e.preventDefault();
      }
      return;
    }
    if (a && DIR_REPEAT_ACTIONS.has(a)) {
      e.preventDefault();
      if (!kbDown.has(a)) {
        kbDown.add(a);
        held[a] = performance.now() + REPEAT_INITIAL_MS;
        dispatch(a, false, false);
      }
      return;
    }
    if (a === "confirm" && shouldHoldSettingsTabOnConfirm()) {
      e.preventDefault();
      kbConfirmSettingsHold = true;
      startSettingsTabHold();
      return;
    }
    if (a === "confirm" && shouldHoldEditOnConfirm()) {
      e.preventDefault();
      const it = currentItem();
      const focusEl = $(".tile.focus") || $(".dk.focus");
      if (!isHolding("edit")) {
        startHold("edit", it, focusEl, focusEl ? focusEl.getBoundingClientRect() : null);
      }
      return;
    }
    if (a === "grabAction" && shouldHoldMoveOnGrab()) {
      e.preventDefault();
      const it = currentItem();
      const focusEl = $(".tile.focus");
      if (!isHolding("move")) {
        startHold("move", it, focusEl, focusEl ? focusEl.getBoundingClientRect() : null);
      }
      return;
    }
    if (a) { e.preventDefault(); dispatch(a, false); }
    wakeInputLoop("keydown");
  });

  window.addEventListener("keyup", (e) => {
    if (isSuperKeyEvent(e)) {
      const wasSolo = metaSoloPending;
      const elapsed = Date.now() - metaSoloPressedAt;
      metaSoloPending = false;
      metaSoloPressedAt = 0;
      if (wasSolo && !oskListenKey && elapsed >= 0 && elapsed <= SUPER_MAX_TAP_MS) {
        e.preventDefault();
        requestAuthoritativeGuideToggle();
      }
      wakeInputLoop("keyup");
      return;
    }
    const a = resolveKeyAction(e.key);
    if (a) {
      kbDown.delete(a);
      if (DIR_REPEAT_ACTIONS.has(a)) {
        delete dirLastSeenAt[a];
        if (typeof held[a] === "number") delete held[a];
      }
    }
    if (a === "confirm") {
      if (kbConfirmSettingsHold) {
        kbConfirmSettingsHold = false;
        endSettingsTabHold(false);
      }
      endHold("edit");
    } else if (a === "grabAction") {
      endHold("move");
    }
    wakeInputLoop("keyup");
  });

  window.addEventListener("mousedown", () => {
    metaSoloPending = false;
    metaSoloPressedAt = 0;
  }, true);

  window.addEventListener("blur", () => {
    metaSoloPending = false;
    metaSoloPressedAt = 0;
    kbDown.clear();
    for (const k of Object.keys(held)) delete held[k];
    analogDirHeld.left = false;
    analogDirHeld.right = false;
    analogDirHeld.up = false;
    analogDirHeld.down = false;
    document.body.classList.remove("top-hover");
    if (holdScrubbing) {
      holdScrubbing = false;
      document.body.classList.remove("hold-scrubbing");
    }
    wakeInputLoop("blur");
  });

  window.addEventListener("focus", () => {
    lastWindowFocusAt = performance.now();
    syncLiveGuideNow();
    wakeInputLoop("focus");
  });

  window.addEventListener("pointermove", (e) => {
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
    if (document.body.classList.contains("pad-active")) {
      document.body.classList.remove("pad-active");
    }
    const allowTopHover = zone === "rows" && !window.LiveEditor.isActive() && !window.FileBrowser.isOpen();
    if (allowTopHover) {
      if (e.clientY <= 36) {
        if (!document.body.classList.contains("top-hover")) document.body.classList.add("top-hover");
      } else if (e.clientY > 110) {
        if (document.body.classList.contains("top-hover")) document.body.classList.remove("top-hover");
      }
    } else if (document.body.classList.contains("top-hover")) {
      document.body.classList.remove("top-hover");
    }
  });

  let lastPadPollAt = 0;
  let padPollRafId = 0;
  let padPollTimerId = 0;
  let lastPadActivityAt = 0;
  let currentInputPollMode = "none";
  const lastPadAxesSnapshot = new Map();
  const INPUT_IDLE_COOLDOWN_MS = 600;
  const IDLE_PAD_POLL_MS = 55;

  const MODAL_PERF_ROOT_IDS = [
    "settings", "settings2", "devmode-modal", "gd-modal", "fb-modal", "list-modal", "name-modal",
    "card-modal", "row-modal", "ct-modal", "add-app-modal", "prepare-card-modal", "storefront-modal",
    "sf-drive-modal", "downloads-modal", "confirm-action-modal", "steamcmd-modal", "sgdb-key-modal", "update-repo-modal", "input-selfcheck-modal", "vpn-setup-modal",
    "sf-oauth-modal", "jingles-modal", "custom-tab-modal", "osk-modal", "power-modal", "de-hub-modal",
    "de-windows-modal", "guide-overlay", "de-lock-screen", "launch-active-overlay", "edit-drawer",
  ];
  let lastModalBackdropOpen = null;
  let modalPerfObserver = null;

  function isAnyModalPerfOpen() {
    for (let i = 0; i < MODAL_PERF_ROOT_IDS.length; i++) {
      const el = document.getElementById(MODAL_PERF_ROOT_IDS[i]);
      if (el && !el.classList.contains("hidden")) return true;
    }
    return false;
  }

  function syncModalBackdropPerfState() {
    const modalOpen = isAnyModalPerfOpen();
    if (modalOpen !== lastModalBackdropOpen) {
      lastModalBackdropOpen = modalOpen;
      document.body.classList.toggle("modal-backdrop-open", modalOpen);
      if (modalOpen) clearTimeout(vidTimer);
      syncGlassBlurVars();
    }
    setBackgroundVideosPaused(isMenuVideoSuspended());
  }

  function initModalPerfObserver() {
    if (modalPerfObserver || typeof MutationObserver !== "function") return;
    modalPerfObserver = new MutationObserver(() => syncModalBackdropPerfState());
    MODAL_PERF_ROOT_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) modalPerfObserver.observe(el, { attributes: true, attributeFilter: ["class"] });
    });
    syncModalBackdropPerfState();
  }

  function clearScheduledPadPoll() {
    if (padPollRafId) {
      cancelAnimationFrame(padPollRafId);
      padPollRafId = 0;
    }
    if (padPollTimerId) {
      clearTimeout(padPollTimerId);
      padPollTimerId = 0;
    }
  }

  function scheduleNextPadPoll(mode) {
    clearScheduledPadPoll();
    currentInputPollMode = mode;
    window.__BUILDSLATE_INPUT_MODE = mode;
    if (mode === "raf") {
      if (IS_GUIDE_OVERLAY_ONLY || document.hidden) {
        // WebKitGTK 6.0 layer-shell surfaces with HardwareAccelerationPolicy.NEVER can pause or throttle rAF;
        // use a 16ms timer so directional hold-repeat and fallback Gamepad polling stay responsive.
        padPollTimerId = setTimeout(() => pollPad(performance.now()), 16);
      } else {
        padPollRafId = requestAnimationFrame(pollPad);
      }
    } else if (mode === "idle-pad-timer") {
      padPollTimerId = setTimeout(() => pollPad(performance.now()), IDLE_PAD_POLL_MS);
    }
  }

  function wakeInputLoop(reason = "") {
    if (reason && reason !== "idle-check" && reason !== "boot" && reason !== "blur") {
      lastPadActivityAt = performance.now();
    }
    if (padPollRafId || padPollTimerId) {
      if (currentInputPollMode === "raf") return;
      clearScheduledPadPoll();
    }
    currentInputPollMode = "raf";
    window.__BUILDSLATE_INPUT_MODE = "raf";
    if (IS_GUIDE_OVERLAY_ONLY || document.hidden) {
      padPollTimerId = setTimeout(() => pollPad(performance.now()), 16);
    } else {
      padPollRafId = requestAnimationFrame(pollPad);
    }
  }

  function detectRawPadActivity(pads) {
    let anyMoved = false;
    const seenIndices = new Set();
    for (const p of pads) {
      if (!p) continue;
      seenIndices.add(p.index);
      const btns = p.buttons || [];
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (b && (b.pressed || (typeof b.value === "number" && b.value > 0.28))) {
          anyMoved = true;
          break;
        }
      }
      const axes = p.axes || [];
      const base = getPadAxisBaseline(p);
      const prevAxes = lastPadAxesSnapshot.get(p.index) || [];
      const currAxes = new Array(axes.length);
      for (let i = 0; i < axes.length; i++) {
        const v = typeof axes[i] === "number" && Number.isFinite(axes[i]) ? axes[i] : 0;
        currAxes[i] = v;
        if (!anyMoved) {
          const restVal = typeof base[i] === "number" ? base[i] : 0;
          if (i < 6 && Math.abs(v - restVal) > 0.14) anyMoved = true;
          else if (prevAxes.length > i && Math.abs(v - prevAxes[i]) > 0.035) anyMoved = true;
        }
      }
      lastPadAxesSnapshot.set(p.index, currAxes);
    }
    for (const idx of Array.from(lastPadAxesSnapshot.keys())) {
      if (!seenIndices.has(idx)) lastPadAxesSnapshot.delete(idx);
    }
    for (const idx of Array.from(padAxisBaselines.keys())) {
      if (!seenIndices.has(idx)) padAxisBaselines.delete(idx);
    }
    return anyMoved;
  }

  function decideInputPollMode(now, connectedPads, anyRawActivity, testerListening = false) {
    const svcActive = isInputServiceActive();
    const svcHeldNow = svcActive && (
      serviceDown.size > 0
      || serviceButtonHeld.size > 0
      || serviceSelectDown
      || serviceBackDown
      || (!inputServiceState.mouseAvailable && mouseModeActive)
    );
    if (
      (mouseModeActive && !isSystemMouseHandledByService())
      || Boolean(oskListenKey)
      || Boolean(testerListening)
      || kbDown.size > 0
      || Object.keys(held).length > 0
      || Boolean(selectHoldStartedAt > 0 || menuBHoldStartedAt > 0 || ctBHoldStartedAt > 0 || isHolding("edit") || isHolding("move"))
      || svcHeldNow
      || anyRawActivity
    ) {
      lastPadActivityAt = now;
      return "raf";
    }
    if (lastPadActivityAt > 0 && (now - lastPadActivityAt) < INPUT_IDLE_COOLDOWN_MS) {
      return "raf";
    }
    if (svcActive) {
      // Event-driven SSE mode: sleep completely at 0 CPU while idle until next action arrives
      return "none";
    }
    return connectedPads > 0 ? "idle-pad-timer" : "none";
  }

  function findScrollableUnderCursor(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el && el !== document.body && el !== document.documentElement) {
      const st = window.getComputedStyle(el);
      if ((st.overflowY === "auto" || st.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 2) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function pollPad(nowArg) {
    padPollRafId = 0;
    padPollTimerId = 0;
    const now = typeof nowArg === "number" ? nowArg : performance.now();
    const dtMs = lastPadPollAt > 0 ? Math.min(64, Math.max(4, now - lastPadPollAt)) : 16;
    lastPadPollAt = now;

    const serviceActive = isInputServiceActive();
    const pads = serviceActive ? [] : getMergedConnectedPads(now);
    const connected = serviceActive ? inputServiceState.gamepadCount : pads.length;
    if (connected !== gamepadCount) {
      gamepadCount = connected;
      renderStatusIcons();
    }
    const rawPadActivity = serviceActive ? false : (connected > 0 ? detectRawPadActivity(pads) : false);

    const gpCfg = ui.gamepad || window.LauncherState.defaultUiConfig().gamepad;
    const dpadOn = gpCfg.dpadEnabled !== false;
    const bpMode = ["hold", "toggle", "modifier"].includes(gpCfg.backPaddleMode) ? gpCfg.backPaddleMode : "hold";
    const curSpeed = Math.max(0.3, Math.min(3.0, Number(gpCfg.cursorSpeed) || 1.0));
    const windowFocused = typeof document.hasFocus !== "function" || document.hasFocus();
    const serviceOwnsThisPage = serviceActive && (
      IS_GUIDE_OVERLAY_ONLY
        ? (inputServiceState.owner === "guide_bar" || inputServiceState.guideOpen || guideOpen)
        : (
          inputServiceState.owner === "launcher"
          || guideOpen
          || (!inputServiceState.nativeGuideLayer && (inputServiceState.owner === "guide_bar" || inputServiceState.guideOpen))
        )
    );
    const canNavigateNow = windowFocused || serviceOwnsThisPage;

    const testerOpen = Boolean(window.ControllerTester && window.ControllerTester.isOpen());
    const testerBlockingNav = testerOpen && (
      window.ControllerTester.isTestMode()
      || window.ControllerTester.isListening()
      || window.ControllerTester.justBoundRecently()
    );

    const rawDown = new Set(windowFocused ? kbDown : []);
    const discreteDirDown = new Set(windowFocused ? kbDown : []);
    let anyPadDown = false;
    let selectDown = false;
    let testerBDown = false;
    let sawAxisLeft = false;
    let sawAxisRight = false;
    let sawAxisUp = false;
    let sawAxisDown = false;
    let backPaddleDown = false;
    let rStickX = 0;
    let rStickY = 0;
    let lStickScrollX = 0;
    let lStickScrollY = 0;
    let mouseClickBtnDown = false;
    let mouseRightBtnDown = false;
    let mouseBackPressed = false;

    if (serviceActive) {
      const oskMap = resolveEffectiveOskMapForPad(null, gpCfg);
      const oskBoundStdIndices = new Set();
      const isServiceStdIdxHeld = (spec) => {
        if (typeof spec !== "number") return false;
        for (const btnName of serviceButtonHeld) {
          if (SERVICE_BTN_TO_STD_IDX[btnName] === spec) return true;
        }
        return false;
      };
      if (oskOpen && canNavigateNow) {
        if (!window._oskBindDown) window._oskBindDown = {};
        if (!window._oskBindRepeatAt) window._oskBindRepeatAt = {};
        const oskPairs = [
          ["shift", oskMap.shift],
          ["backspace", oskMap.backspace],
          ["space", oskMap.space],
          ["enter", oskMap.enter],
          ["clear", oskMap.clear],
        ];
        for (const [kAct, spec] of oskPairs) {
          if (typeof spec === "number") oskBoundStdIndices.add(spec);
          const down = isServiceStdIdxHeld(spec);
          const tag = `svc:${kAct}`;
          if (down) {
            anyPadDown = true;
            if (!window._oskBindDown[tag]) {
              window._oskBindDown[tag] = true;
              window._oskBindRepeatAt[tag] = (kAct === "backspace" || kAct === "space") ? (now + 340) : Infinity;
              if (kAct === "shift") {
                window.LauncherAudio.playSfx("move", ui.audio);
                handleOskShiftPadPress(now);
              } else if (kAct === "backspace") {
                window.LauncherAudio.playSfx("back", ui.audio);
                triggerOskKey("Backspace");
              } else if (kAct === "space") {
                window.LauncherAudio.playSfx("move", ui.audio);
                triggerOskKey("Space");
              } else if (kAct === "enter") {
                window.LauncherAudio.playSfx("confirm", ui.audio);
                triggerOskKey("Enter");
              } else if (kAct === "clear") {
                window.LauncherAudio.playSfx("back", ui.audio);
                triggerOskKey("Clear");
              }
            } else if ((kAct === "backspace" || kAct === "space") && now >= (window._oskBindRepeatAt[tag] || Infinity)) {
              window._oskBindRepeatAt[tag] = now + 75;
              triggerOskKey(kAct === "backspace" ? "Backspace" : "Space");
            }
          } else {
            window._oskBindDown[tag] = false;
            delete window._oskBindRepeatAt[tag];
          }
        }
      }

      if (testerOpen && (serviceButtonHeld.has("back") || serviceButtonHeld.has("b"))) {
        testerBDown = true;
      }

      if (!testerBlockingNav) {
        if (serviceSelectDown && !(oskOpen && oskBoundStdIndices.has(8))) {
          selectDown = true;
          if (!launchedSession) anyPadDown = true;
        }
        if (canNavigateNow) {
          rStickX = serviceCursorAxes.rx;
          rStickY = serviceCursorAxes.ry;
          lStickScrollX = serviceCursorAxes.lx;
          lStickScrollY = serviceCursorAxes.ly;
          mouseClickBtnDown = serviceLeftClickDown;
          mouseRightBtnDown = serviceRightClickDown;
          mouseBackPressed = serviceBackDown;

          const appActToStdIdx = {
            confirm: 0, back: 1, dockShortcut: 2, grabAction: 3,
            prevTab: 4, nextTab: 5, jumpFirst: 6, jumpLast: 7,
            settings: 9, sortCards: 11,
          };
          for (const act of serviceDown) {
            if (oskOpen && act in appActToStdIdx && oskBoundStdIndices.has(appActToStdIdx[act])) continue;
            rawDown.add(act);
            if (serviceDiscreteDirDown.has(act)) discreteDirDown.add(act);
            anyPadDown = true;
          }
        }
      }
    }

    for (const p of pads) {
      if (!p) continue;
      const gmap = resolveEffectiveMapForPad(p, gpCfg);
      const selectSpec = gmap.select !== undefined ? gmap.select : 8;
      const backSpec = gmap.back !== undefined ? gmap.back : 1;
      const guideSpec = gmap.guide !== undefined ? gmap.guide : 16;
      const bpLeftSpec = gmap.backPaddleLeft !== undefined ? gmap.backPaddleLeft : (gmap.backPaddle !== undefined ? gmap.backPaddle : 17);
      const bpRightSpec = gmap.backPaddleRight !== undefined ? gmap.backPaddleRight : 18;
      const ltSpec = gmap.lt !== undefined ? gmap.lt : 6;
      const rtSpec = gmap.rt !== undefined ? gmap.rt : 7;
      const l3Spec = gmap.l3 !== undefined ? gmap.l3 : 10;
      const confirmSpec = gmap.confirm !== undefined ? gmap.confirm : 0;

      // Global Guide button stays active over apps, games, and modals (wait for initial focus sync if backend is handling raise)
      if (isGuideButtonPressed(p, guideSpec, gmap)) {
        if (!oskListenKey && !(testerOpen && window.ControllerTester.isListening())) {
          if (!window._guidePressedLast) {
            if (guideBackendSyncInFlight && (now - lastWindowFocusAt < 250)) {
              // Wait for immediate focus /api/launch-status response so held Guide doesn't double-toggle
            } else {
              window._guidePressedLast = true;
              toggleGuide();
            }
          }
        }
      } else {
        window._guidePressedLast = false;
      }

      if (oskListenKey && windowFocused) {
        if (now >= oskListenArmedAt) {
          for (let bIdx = 0; bIdx < p.buttons.length; bIdx++) {
            const keyTag = `${p.index}:${bIdx}`;
            const b = p.buttons[bIdx];
            const down = Boolean(b && (b.pressed || (typeof b.value === "number" && b.value > 0.28)));
            if (!down) {
              oskListenBaseline.delete(keyTag);
            } else if (!oskListenBaseline.has(keyTag)) {
              if (!ui.gamepad || typeof ui.gamepad !== "object") {
                ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
              }
              const labelBound = formatOskBindingLabel(bIdx, p);
              const boundAction = oskListenKey;
              if (boundAction === "sortCards") {
                if (!ui.gamepad.map || typeof ui.gamepad.map !== "object") {
                  ui.gamepad.map = window.LauncherState.defaultUiConfig().gamepad.map;
                }
                ui.gamepad.map.sortCards = bIdx;
                ui.gamepad.customized = true;
              } else {
                if (!ui.gamepad.oskMap || typeof ui.gamepad.oskMap !== "object") {
                  ui.gamepad.oskMap = { shift: 10, backspace: 2, space: 3, enter: 9, clear: 8 };
                }
                ui.gamepad.oskMap[boundAction] = bIdx;
                ui.gamepad.oskCustomized = true;
              }
              oskListenKey = null;
              oskListenBaseline.clear();
              window.LauncherAudio.playSfx("confirm", ui.audio);
              scheduleSave();
              toast(boundAction === "sortCards" ? `Bound Sort Tab Cards to ${labelBound}` : `Bound OSK ${boundAction} to ${labelBound}`);
              if (zone === "settings") renderActiveSettings();
              break;
            }
          }
        }
        continue;
      }

      const oskMap = resolveEffectiveOskMapForPad(p, gpCfg);
      const oskBoundSpecs = [];
      if (oskOpen && windowFocused) {
        if (!window._oskBindDown) window._oskBindDown = {};
        if (!window._oskBindRepeatAt) window._oskBindRepeatAt = {};
        const oskPairs = [
          ["shift", oskMap.shift],
          ["backspace", oskMap.backspace],
          ["space", oskMap.space],
          ["enter", oskMap.enter],
          ["clear", oskMap.clear],
        ];
        for (const [kAct, spec] of oskPairs) {
          if (spec !== undefined && spec !== null) oskBoundSpecs.push(spec);
          const down = isBindingPressed(p, spec);
          const tag = `p${p.index}:${kAct}`;
          if (down) {
            if (!window._oskBindDown[tag]) {
              window._oskBindDown[tag] = true;
              window._oskBindRepeatAt[tag] = (kAct === "backspace" || kAct === "space") ? (now + 340) : Infinity;
              if (kAct === "shift") {
                window.LauncherAudio.playSfx("move", ui.audio);
                handleOskShiftPadPress(now);
              } else if (kAct === "backspace") {
                window.LauncherAudio.playSfx("back", ui.audio);
                triggerOskKey("Backspace");
              } else if (kAct === "space") {
                window.LauncherAudio.playSfx("move", ui.audio);
                triggerOskKey("Space");
              } else if (kAct === "enter") {
                window.LauncherAudio.playSfx("confirm", ui.audio);
                triggerOskKey("Enter");
              } else if (kAct === "clear") {
                window.LauncherAudio.playSfx("back", ui.audio);
                triggerOskKey("Clear");
              }
            } else if ((kAct === "backspace" || kAct === "space") && now >= (window._oskBindRepeatAt[tag] || Infinity)) {
              window._oskBindRepeatAt[tag] = now + 75;
              triggerOskKey(kAct === "backspace" ? "Backspace" : "Space");
            }
          } else {
            window._oskBindDown[tag] = false;
            delete window._oskBindRepeatAt[tag];
          }
        }
      }

      if (testerOpen && isBindingPressed(p, backSpec)) {
        testerBDown = true;
      }

      if (!testerBlockingNav) {
        if (isBindingPressed(p, selectSpec) && !(oskOpen && oskBoundSpecs.includes(selectSpec))) {
          selectDown = true;
          if (!launchedSession) anyPadDown = true;
        }
        if (canNavigateNow) {
          if (isBindingPressed(p, bpLeftSpec) || isBindingPressed(p, bpRightSpec)) {
            backPaddleDown = true;
          }

          const padBase = getPadAxisBaseline(p);
          const { rx, ry } = resolveRightStickForPad(p, padBase);
          if (Math.hypot(rx, ry) > Math.hypot(rStickX, rStickY)) {
            rStickX = rx;
            rStickY = ry;
          }

          const lx = typeof p.axes[0] === "number" ? p.axes[0] : 0;
          const ly = typeof p.axes[1] === "number" ? p.axes[1] : 0;
          if (Math.hypot(lx, ly) > Math.hypot(lStickScrollX, lStickScrollY)) {
            lStickScrollX = lx;
            lStickScrollY = ly;
          }

          const ltPressed = isBindingPressed(p, ltSpec) || (!gpCfg.customized && (padBase[2] ?? 0) <= -0.65 && (p.axes[2] ?? -1) > -0.25);
          const rtPressed = isBindingPressed(p, rtSpec) || (!gpCfg.customized && (padBase[5] ?? 0) <= -0.65 && (p.axes[5] ?? -1) > -0.25);

          if (isBindingPressed(p, confirmSpec) || ltPressed) {
            mouseClickBtnDown = true;
          }
          if (rtPressed) {
            mouseRightBtnDown = true;
          }
          if (isBindingPressed(p, backSpec)) {
            mouseBackPressed = true;
          }

          const actionSpecs = [
            ["confirm", confirmSpec],
            ["back", backSpec],
            ["dockShortcut", gmap.dockShortcut ?? 2],
            ["grabAction", gmap.grabAction ?? 3],
            ["prevTab", gmap.prevTab ?? 4],
            ["nextTab", gmap.nextTab ?? 5],
            ["jumpFirst", ltSpec],
            ["jumpLast", rtSpec],
            ["sortCards", gmap.sortCards ?? gmap.r3 ?? 11],
            ["settings", gmap.settings ?? 9],
          ];
          if (dpadOn) {
            actionSpecs.push(
              ["up", gmap.dpadUp ?? 12],
              ["down", gmap.dpadDown ?? 13],
              ["left", gmap.dpadLeft ?? 14],
              ["right", gmap.dpadRight ?? 15],
            );
          }

          for (const [act, spec] of actionSpecs) {
            if (oskOpen && oskBoundSpecs.includes(spec)) continue;
            if (isBindingPressed(p, spec)) {
              rawDown.add(act);
              if (DIR_REPEAT_ACTIONS.has(act)) discreteDirDown.add(act);
              anyPadDown = true;
            }
          }

          const vertDomInSettings = zone === "settings" && Math.abs(ly) > ANALOG_RELEASE_THRESHOLD && Math.abs(ly) >= Math.abs(lx) * 0.85;
          if (!vertDomInSettings) {
            if (analogDirHeld.left ? lx < -ANALOG_RELEASE_THRESHOLD : lx < -ANALOG_PRESS_THRESHOLD) sawAxisLeft = true;
            if (analogDirHeld.right ? lx > ANALOG_RELEASE_THRESHOLD : lx > ANALOG_PRESS_THRESHOLD) sawAxisRight = true;
          }
          if (analogDirHeld.up ? ly < -ANALOG_RELEASE_THRESHOLD : ly < -ANALOG_PRESS_THRESHOLD) sawAxisUp = true;
          if (analogDirHeld.down ? ly > ANALOG_RELEASE_THRESHOLD : ly > ANALOG_PRESS_THRESHOLD) sawAxisDown = true;

          if (dpadOn) {
            const hasExplicitAxisDpad = ["dpadUp", "dpadDown", "dpadLeft", "dpadRight"].some((k) => typeof gmap[k] === "string");
            if (!hasExplicitAxisDpad) {
              if (p.axes.length >= 10) {
                for (const dir of decodeHatSwitchAxes9(p.axes[9], padBase[9])) {
                  rawDown.add(dir);
                  discreteDirDown.add(dir);
                  anyPadDown = true;
                }
              } else if (p.axes.length === 9) {
                for (const dir of decodeHatSwitchAxes9(p.axes[8], padBase[8])) {
                  rawDown.add(dir);
                  discreteDirDown.add(dir);
                  anyPadDown = true;
                }
              }
              if ((!p.mapping || p.mapping !== "standard") && p.axes.length >= 8) {
                for (const dir of decodeAxisPairDpad(p.axes[6], p.axes[7])) {
                  rawDown.add(dir);
                  discreteDirDown.add(dir);
                  anyPadDown = true;
                }
              }
            }
          }
        }
      }
    }

    if (!serviceActive) {
      if (!testerBlockingNav && canNavigateNow) {
        if (bpMode === "toggle" && backPaddleDown && !backPaddlePressedLast) {
          const nextMouse = !mouseModeActive;
          backPaddleToggleOn = nextMouse;
          virtualMouseManual = nextMouse;
          mouseModeActive = nextMouse;
          syncMouseModeUi({ flashOff: !nextMouse });
          if (guideOpen) renderGuideQuickGrid();
          toast(nextMouse ? "Mouse Mode ON (Back-Paddle)" : "Mouse Mode OFF");
          fetch("/api/system/mouse-mode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ active: nextMouse, enabled: nextMouse }),
          }).then((r) => r.ok ? r.json().catch(() => null) : null).then((j) => {
            const seqVal = j && (typeof j.seq === "number" ? j.seq : (typeof j.mouseModeSeq === "number" ? j.mouseModeSeq : null));
            if (seqVal !== null) lastBackendMouseSeq = Math.max(lastBackendMouseSeq, seqVal);
          }).catch(() => {});
        }
        backPaddlePressedLast = backPaddleDown;

        const modifierEngaged = bpMode === "modifier" && selectDown && Math.hypot(rStickX, rStickY) > 0.25;
        if (modifierEngaged) {
          selectUsedAsModifier = true;
        }

        const nextMouseActive = Boolean(
          virtualMouseManual
          || (bpMode === "hold" && backPaddleDown)
          || (bpMode === "toggle" && backPaddleToggleOn)
          || (bpMode === "modifier" && selectDown && (selectUsedAsModifier || Math.hypot(rStickX, rStickY) > 0.25))
        );

        if (nextMouseActive !== mouseModeActive) {
          mouseModeActive = nextMouseActive;
          syncMouseModeUi({ flashOff: !nextMouseActive });
        }
      } else {
        backPaddlePressedLast = backPaddleDown;
        if (mouseModeActive) {
          mouseModeActive = false;
          syncMouseModeUi();
        }
      }
    } else if (!canNavigateNow || testerBlockingNav) {
      if (mouseModeActive && !inputServiceState.mouseAvailable) {
        mouseModeActive = false;
        syncMouseModeUi();
      }
    }

    updateTesterBHold(now, testerBDown);
    updateMenuBHold(now, Boolean((windowFocused && kbDown.has("back")) || (canNavigateNow && mouseBackPressed)));
    updateSelectHoldHud(now, selectDown);

    if (!canNavigateNow) {
      for (const a of Object.keys(held)) delete held[a];
      analogDirHeld.left = false;
      analogDirHeld.right = false;
      analogDirHeld.up = false;
      analogDirHeld.down = false;
      if (holdScrubbing) {
        holdScrubbing = false;
        document.body.classList.remove("hold-scrubbing");
        setBackgroundVideosPaused(isMenuVideoSuspended());
      }
      scheduleNextPadPoll(decideInputPollMode(now, connected, rawPadActivity, Boolean(testerOpen && window.ControllerTester.isListening())));
      return;
    }

    if (mouseModeActive) {
      // Right Stick drives virtual pointer
      const magR = Math.hypot(rStickX, rStickY);
      if (magR > 0.14) {
        const gain = ((magR - 0.14) / 0.86) * 760 * curSpeed * (dtMs / 1000);
        virtualCursorX = Math.max(0, Math.min(window.innerWidth - 1, virtualCursorX + (rStickX / magR) * gain));
        virtualCursorY = Math.max(0, Math.min(window.innerHeight - 1, virtualCursorY + (rStickY / magR) * gain));
      }
      const curEl = $("#virtual-cursor");
      if (curEl) {
        const z = activeUiScale || 1;
        curEl.style.transform = `translate3d(${Math.round(virtualCursorX / z)}px, ${Math.round(virtualCursorY / z)}px, 0)`;
        curEl.classList.toggle("clicking", mouseClickBtnDown);
      }

      // Left Stick scrolls active container under cursor smoothly
      if (Math.abs(lStickScrollY) > 0.24 || Math.abs(lStickScrollX) > 0.24) {
        const scroller = findScrollableUnderCursor(virtualCursorX, virtualCursorY);
        const scrollGain = 520 * (dtMs / 1000);
        const dx = Math.abs(lStickScrollX) > 0.24 ? lStickScrollX * scrollGain : 0;
        const dy = Math.abs(lStickScrollY) > 0.24 ? lStickScrollY * scrollGain : 0;
        if (scroller) scroller.scrollBy(dx, dy);
        else window.scrollBy(dx, dy);
      }

      // A / LT synthetic left-click
      if (mouseClickBtnDown && !mouseClickLast) {
        const target = document.elementFromPoint(virtualCursorX, virtualCursorY);
        if (target && typeof target.click === "function") {
          target.click();
          if ((target.tagName === "INPUT" && ["text", "search", "password", "email", "url"].includes(target.type)) || target.tagName === "TEXTAREA") {
            openOsk(target);
          }
        }
      }
      mouseClickLast = mouseClickBtnDown;

      // RT synthetic contextmenu
      if (mouseRightBtnDown && !mouseRightClickLast) {
        const target = document.elementFromPoint(virtualCursorX, virtualCursorY);
        if (target) {
          target.dispatchEvent(new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: virtualCursorX,
            clientY: virtualCursorY,
          }));
        }
      }
      mouseRightClickLast = mouseRightBtnDown;

      // B in Mouse Mode closes virtual mouse manual / toggle if active
      if (mouseBackPressed && !held.__mouseBack) {
        held.__mouseBack = Infinity;
        if (oskOpen) closeOsk();
        else if (guideOpen) closeGuide();
        else if (virtualMouseManual || backPaddleToggleOn) {
          virtualMouseManual = false;
          backPaddleToggleOn = false;
          mouseModeActive = false;
          syncMouseModeUi({ flashOff: true });
          toast("Virtual Mouse: OFF");
          fetch("/api/system/mouse-mode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ active: false, enabled: false }),
          }).then((r) => r.ok ? r.json().catch(() => null) : null).then((j) => {
            const seqVal = j && (typeof j.seq === "number" ? j.seq : (typeof j.mouseModeSeq === "number" ? j.mouseModeSeq : null));
            if (seqVal !== null) lastBackendMouseSeq = Math.max(lastBackendMouseSeq, seqVal);
          }).catch(() => {});
        }
      } else if (!mouseBackPressed) {
        delete held.__mouseBack;
      }

      scheduleNextPadPoll(decideInputPollMode(now, connected, rawPadActivity, Boolean(testerOpen && window.ControllerTester.isListening())));
      return;
    }
    mouseClickLast = false;
    mouseRightClickLast = false;

    analogDirHeld.left = sawAxisLeft;
    analogDirHeld.right = sawAxisRight;
    analogDirHeld.up = sawAxisUp;
    analogDirHeld.down = sawAxisDown;

    if (sawAxisLeft) { rawDown.add("left"); anyPadDown = true; }
    if (sawAxisRight) { rawDown.add("right"); anyPadDown = true; }
    if (sawAxisUp) { rawDown.add("up"); anyPadDown = true; }
    if (sawAxisDown) { rawDown.add("down"); anyPadDown = true; }

    // Settings Up/Down Axis Guard: never let slight diagonals alter options while moving vertically
    if (zone === "settings") {
      if (rawDown.has("up") || rawDown.has("down")) {
        settingsVertLockUntil = Math.max(settingsVertLockUntil, now + 220);
        rawDown.delete("left");
        rawDown.delete("right");
      } else if (now < settingsVertLockUntil) {
        rawDown.delete("left");
        rawDown.delete("right");
      }
    }

    // Cancel opposite directional grace immediately when stick/D-Pad reverses direction,
    // and only apply brief release grace to discrete D-Pad/hat switches (stick uses hysteresis)
    const effectiveDown = new Set(rawDown);
    for (const dir of DIR_REPEAT_ACTIONS) {
      if (rawDown.has(dir)) {
        delete dirLastSeenAt[OPPOSITE_DIR[dir]];
      }
      if (discreteDirDown.has(dir)) {
        dirLastSeenAt[dir] = now;
      } else if (!rawDown.has(dir) && !rawDown.has(OPPOSITE_DIR[dir]) && (dir in held) && dirLastSeenAt[dir] && (now - dirLastSeenAt[dir] < DIR_RELEASE_GRACE_MS)) {
        effectiveDown.add(dir);
      }
    }

    for (const a of effectiveDown) {
      if (!(a in held)) {
        if (a === "confirm" && shouldHoldSettingsTabOnConfirm()) {
          if (anyPadDown) document.body.classList.add("pad-active");
          held[a] = { mode: "settingsTabHold", pad: anyPadDown && !kbDown.has(a) };
          startSettingsTabHold();
        } else if (a === "confirm" && shouldHoldEditOnConfirm()) {
          if (anyPadDown) document.body.classList.add("pad-active");
          const it = currentItem();
          const focusEl = $(".tile.focus") || $(".dk.focus");
          held[a] = { mode: "appEditHold" };
          startHold("edit", it, focusEl, focusEl ? focusEl.getBoundingClientRect() : null);
        } else if (a === "grabAction") {
          if (window.LiveEditor.getGrabbedCard() || dockGrabId) {
            held[a] = Infinity;
            dispatch("grabAction", anyPadDown, false);
          } else if (shouldHoldMoveOnGrab()) {
            if (anyPadDown) document.body.classList.add("pad-active");
            const it = currentItem();
            const focusEl = $(".tile.focus") || $(".dk.focus");
            held[a] = { mode: "moveHold" };
            startHold("move", it, focusEl, focusEl ? focusEl.getBoundingClientRect() : null);
          } else {
            held[a] = Infinity;
            dispatch("grabAction", anyPadDown, false);
          }
        } else {
          held[a] = DIR_REPEAT_ACTIONS.has(a) ? (now + REPEAT_INITIAL_MS) : Infinity;
          dispatch(a, anyPadDown && !kbDown.has(a), false);
        }
      } else if (DIR_REPEAT_ACTIONS.has(a) && typeof held[a] === "number" && now >= held[a]) {
        let nextDeadline = held[a] + REPEAT_INTERVAL_MS;
        if (nextDeadline < now - REPEAT_INTERVAL_MS) {
          nextDeadline = now + REPEAT_INTERVAL_MS;
        }
        held[a] = Math.max(now + 8, nextDeadline);
        dispatch(a, anyPadDown && !kbDown.has(a), true);
      }
    }

    for (const a of Object.keys(held)) {
      if (!effectiveDown.has(a)) {
        const entry = held[a];
        delete held[a];
        delete dirLastSeenAt[a];
        if (entry && entry.mode === "settingsTabHold") {
          endSettingsTabHold(Boolean(entry.pad));
        } else if (entry && entry.mode === "appEditHold") {
          endHold("edit");
        } else if (entry && entry.mode === "moveHold") {
          endHold("move");
        }
      }
    }

    const nextScrubbing = effectiveDown.has("left") || effectiveDown.has("right");
    if (nextScrubbing !== holdScrubbing) {
      holdScrubbing = nextScrubbing;
      document.body.classList.toggle("hold-scrubbing", holdScrubbing);
      setBackgroundVideosPaused(isMenuVideoSuspended());
    }

    scheduleNextPadPoll(decideInputPollMode(now, connected, rawPadActivity || anyPadDown, Boolean(testerOpen && window.ControllerTester.isListening())));
  }

  window.addEventListener("gamepadconnected", () => {
    if (isInputServiceActive()) return;
    gamepadCount = getMergedConnectedPads(performance.now()).length;
    renderStatusIcons();
    toast("Controller connected");
    wakeInputLoop("gamepadconnected");
  });
  window.addEventListener("gamepaddisconnected", () => {
    if (isInputServiceActive()) return;
    gamepadCount = getMergedConnectedPads(performance.now()).length;
    renderStatusIcons();
    wakeInputLoop("gamepaddisconnected");
  });

  function bindStaticButtons() {
    $("#guide-btn")?.addEventListener("click", () => toggleGuide());
    $("#settings-btn")?.addEventListener("click", openSettings);
    $("#power-btn")?.addEventListener("click", openPowerModal);
    startHardwareVolumeOsdWatcher();
    $("#power-close-btn")?.addEventListener("click", closePowerModal);
    $("#power-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "power-modal") closePowerModal();
    });
    document.querySelectorAll(".power-action-btn[data-power-action]").forEach((btn) => {
      btn.addEventListener("click", () => executePowerAction(btn.dataset.powerAction, false));
    });
    $("#power-confirm-cancel")?.addEventListener("click", hidePowerConfirm);
    $("#power-confirm-ok")?.addEventListener("click", () => {
      if (powerPendingAction) executePowerAction(powerPendingAction, true);
    });
    $("#settings-close-btn")?.addEventListener("click", closeSettings);
    $("#settings-to-modern-btn")?.addEventListener("click", () => setSettingsStyle("modern"));
    $("#s2-to-classic-btn")?.addEventListener("click", () => setSettingsStyle("classic"));
    $("#s2-close-btn")?.addEventListener("click", closeSettings);
    $("#s2-anim-replay")?.addEventListener("click", () => {
      s2AnimPreviewPaused = !s2AnimPreviewPaused;
      syncS2AnimPreviewToggleBtn();
      if (s2AnimPreviewPaused) {
        clearS2AnimPreviewPlayback();
      } else {
        playS2AnimPreviewNow();
      }
    });
    $("#sf-drive-close-btn")?.addEventListener("click", () => closeStorefrontDrivePicker(null));
    $("#sf-drive-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "sf-drive-modal") closeStorefrontDrivePicker(null);
    });

    $("#downloads-close-btn")?.addEventListener("click", closeDownloadsModal);
    $("#downloads-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "downloads-modal") closeDownloadsModal();
    });
    $("#downloads-clear-btn")?.addEventListener("click", () => {
      sfInstallState = Object.assign({}, sfInstallState || {}, { recent: [] });
      renderStorefrontInstallBar();
      renderDownloadsModal();
    });

    $("#confirm-action-cancel")?.addEventListener("click", () => closeConfirmActionModal(false));
    $("#confirm-action-alt")?.addEventListener("click", () => closeConfirmActionModal("alt"));
    $("#confirm-action-ok")?.addEventListener("click", () => closeConfirmActionModal(true));
    $("#confirm-action-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "confirm-action-modal") closeConfirmActionModal(false);
    });

    $("#steamcmd-close-btn")?.addEventListener("click", closeSteamCmdModal);
    $("#steamcmd-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "steamcmd-modal") closeSteamCmdModal();
    });
    $("#sgdb-key-close-btn")?.addEventListener("click", closeSgdbKeyModal);
    $("#sgdb-key-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "sgdb-key-modal") closeSgdbKeyModal();
    });
    $("#update-repo-close-btn")?.addEventListener("click", closeUpdateRepoModal);
    $("#update-repo-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "update-repo-modal") closeUpdateRepoModal();
    });
    $("#update-repo-reset-btn")?.addEventListener("click", () => {
      saveUpdateRepoConfig("", false);
    });
    $("#update-repo-save-btn")?.addEventListener("click", () => {
      const inp = $("#update-repo-input");
      saveUpdateRepoConfig(String((inp && inp.value) || "").trim(), false);
    });
    $("#update-repo-save-check-btn")?.addEventListener("click", () => {
      const inp = $("#update-repo-input");
      saveUpdateRepoConfig(String((inp && inp.value) || "").trim(), true);
    });
    $("#input-selfcheck-close-btn")?.addEventListener("click", closeInputSelfCheckModal);
    $("#input-selfcheck-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "input-selfcheck-modal") closeInputSelfCheckModal();
    });
    $("#input-selfcheck-rerun-btn")?.addEventListener("click", () => {
      runInputSelfCheck();
    });
    $("#input-selfcheck-install-btn")?.addEventListener("click", async () => {
      if (inputSelfCheckBusy) return;
      inputSelfCheckBusy = true;
      renderInputSelfCheckReport(inputSelfCheckReport, "Installing udev permissions and enabling buildslate-input (approve the KDE password prompt)…");
      try {
        const r = await fetch("/api/input/install-service", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "install" }),
        });
        const j = await r.json().catch(() => ({}));
        inputSelfCheckBusy = false;
        if (r.status === 401) {
          toast(j.error || "Missing session token");
          renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, j.error || "Missing session token");
        } else if (r.ok && j.ok) {
          toast(j.message || "Controller input service installed.");
          renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, j.message || "Installed successfully");
        } else {
          toast(j.error || "Could not install controller input service.");
          renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, j.error || "Install did not complete");
        }
      } catch (e) {
        inputSelfCheckBusy = false;
        toast("Could not run graphical input service installer.");
        renderInputSelfCheckReport(inputSelfCheckReport, "Could not contact backend installer.");
      }
    });
    $("#input-selfcheck-toggle-btn")?.addEventListener("click", async () => {
      if (inputSelfCheckBusy) return;
      const btn = $("#input-selfcheck-toggle-btn");
      const action = (btn && btn.dataset && btn.dataset.nextAction === "start") ? "start" : "stop";
      inputSelfCheckBusy = true;
      renderInputSelfCheckReport(
        inputSelfCheckReport,
        action === "stop"
          ? "Stopping buildslate-input temporarily (login autostart stays enabled)…"
          : "Starting buildslate-input service…"
      );
      try {
        const r = await fetch("/api/input/service-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const j = await r.json().catch(() => ({}));
        inputSelfCheckBusy = false;
        if (r.ok && j.ok) {
          const msg = j.message || (action === "stop"
            ? "buildslate-input stopped temporarily (still enabled at login). Fallback active."
            : "buildslate-input started.");
          toast(msg);
          renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, msg);
        } else {
          const errMsg = j.error || `Failed to ${action} buildslate-input (HTTP ${r.status})`;
          toast(errMsg);
          renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, errMsg);
        }
      } catch (e) {
        inputSelfCheckBusy = false;
        const errMsg = `Failed to ${action} buildslate-input: ${(e && e.message) || "network error"}`;
        toast(errMsg);
        renderInputSelfCheckReport(inputSelfCheckReport, errMsg);
      }
    });
    $("#input-selfcheck-restart-btn")?.addEventListener("click", async () => {
      if (inputSelfCheckBusy) return;
      inputSelfCheckBusy = true;
      renderInputSelfCheckReport(inputSelfCheckReport, "Restarting buildslate-input service…");
      try {
        const r = await fetch("/api/input/service-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "restart" }),
        });
        const j = await r.json().catch(() => ({}));
        inputSelfCheckBusy = false;
        const msg = (r.ok && j.ok) ? (j.message || "Service restarted.") : (j.error || "Could not restart service.");
        toast(msg);
        renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, msg);
      } catch (e) {
        inputSelfCheckBusy = false;
        toast("Could not restart buildslate-input service.");
        renderInputSelfCheckReport(inputSelfCheckReport, "Restart failed.");
      }
    });
    $("#input-selfcheck-steam-btn")?.addEventListener("click", async () => {
      if (inputSelfCheckBusy) return;
      inputSelfCheckBusy = true;
      renderInputSelfCheckReport(inputSelfCheckReport, "Checking Steam config to disable Guide-button stealing…");
      try {
        const r = await fetch("/api/input/service-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "fix_steam_guide" }),
        });
        const j = await r.json().catch(() => ({}));
        inputSelfCheckBusy = false;
        const msg = (r.ok && j.ok) ? (j.message || "Steam Guide setting updated.") : (j.error || "Close Steam first or change it in Steam Settings.");
        toast(msg);
        renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, msg);
      } catch (e) {
        inputSelfCheckBusy = false;
        toast("Could not update Steam Guide setting.");
        renderInputSelfCheckReport(inputSelfCheckReport, "Update failed.");
      }
    });
    $("#input-selfcheck-uninstall-btn")?.addEventListener("click", async () => {
      if (inputSelfCheckBusy) return;
      inputSelfCheckBusy = true;
      renderInputSelfCheckReport(inputSelfCheckReport, "Stopping service and removing udev rules (approve the KDE password prompt)…");
      try {
        const r = await fetch("/api/input/install-service", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "uninstall" }),
        });
        const j = await r.json().catch(() => ({}));
        inputSelfCheckBusy = false;
        const msg = (r.ok && j.ok) ? (j.message || "Controller input service removed.") : (j.error || "Uninstall did not complete.");
        toast(msg);
        renderInputSelfCheckReport(j.selfCheck || inputSelfCheckReport, msg);
      } catch (e) {
        inputSelfCheckBusy = false;
        toast("Could not uninstall controller input service.");
        renderInputSelfCheckReport(inputSelfCheckReport, "Uninstall failed.");
      }
    });
    $("#sgdb-key-save-btn")?.addEventListener("click", async () => {
      const inp = $("#sgdb-key-input");
      const rawKey = String((inp && inp.value) || "").trim();
      if (!rawKey) {
        toast("Paste your SteamGridDB API key first (or press Clear Key to remove it).");
        return;
      }
      const btn = $("#sgdb-key-save-btn");
      if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
      try {
        const r = await fetch("/api/sgdb/key", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: rawKey }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401) {
          toast(j.error || "Missing session token");
        } else if (r.ok && j.ok) {
          if (inp) inp.value = "";
          renderSgdbKeyStatus(j);
          toast(j.message || "SteamGridDB API key saved.");
        } else {
          toast(j.error || "Could not save SteamGridDB API key.");
        }
      } catch (e) {
        toast("Could not save SteamGridDB API key.");
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = "Save Key"; }
      }
    });
    $("#sgdb-key-clear-btn")?.addEventListener("click", async () => {
      const btn = $("#sgdb-key-clear-btn");
      if (btn) { btn.disabled = true; btn.textContent = "Clearing…"; }
      try {
        const r = await fetch("/api/sgdb/key", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: "" }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401) {
          toast(j.error || "Missing session token");
        } else if (r.ok && j.ok) {
          const inp = $("#sgdb-key-input");
          if (inp) inp.value = "";
          renderSgdbKeyStatus(j);
          toast(j.message || "SteamGridDB API key cleared.");
        } else {
          toast(j.error || "Could not clear SteamGridDB API key.");
        }
      } catch (e) {
        toast("Could not clear SteamGridDB API key.");
      } finally {
        if (btn) { btn.textContent = "Clear Key"; btn.disabled = !sgdbKeyStatus.configured || sgdbKeyStatus.source === "env"; }
      }
    });
    $("#steamcmd-install-btn")?.addEventListener("click", async () => {
      const btn = $("#steamcmd-install-btn");
      if (btn) { btn.disabled = true; btn.textContent = "Installing…"; }
      renderSteamCmdStatus({ installing: true, status: "Downloading & initializing SteamCMD…" });
      try {
        const r = await fetch("/api/steamcmd/install", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        const j = await r.json().catch(() => ({}));
        renderSteamCmdStatus(j);
        toast(j.message || (r.ok ? "SteamCMD installed!" : "SteamCMD install failed"));
      } catch (e) {
        toast("SteamCMD install failed");
        refreshSteamCmdStatus();
      }
    });
    $("#steamcmd-login-btn")?.addEventListener("click", async () => {
      const username = String($("#steamcmd-user-input")?.value || "").trim();
      const password = String($("#steamcmd-pass-input")?.value || "");
      const guardCode = String($("#steamcmd-guard-input")?.value || "").trim();
      const btn = $("#steamcmd-login-btn");
      if (!username) {
        toast("Enter your Steam username first");
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = "Signing in…"; }
      try {
        const r = await fetch("/api/steamcmd/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password, guardCode }),
        });
        const j = await r.json().catch(() => ({}));
        renderSteamCmdStatus(j);
        toast(j.message || (r.ok ? "Signed into SteamCMD!" : "SteamCMD sign-in failed"));
        if (r.ok && j.ok) {
          const pEl = $("#steamcmd-pass-input");
          const gEl = $("#steamcmd-guard-input");
          if (pEl) pEl.value = "";
          if (gEl) gEl.value = "";
        }
      } catch (e) {
        toast("SteamCMD sign-in failed");
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = "Sign In & Save Token"; }
      }
    });

    $("#vpn-setup-close-btn")?.addEventListener("click", closeVpnSetupModal);
    $("#vpn-setup-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "vpn-setup-modal") closeVpnSetupModal();
    });
    $("#vpn-open-surfshark-btn")?.addEventListener("click", () => {
      activate({ id: "surfshark-wireguard-web", title: "Surfshark WireGuard Setup", type: "app", runner: "webapp", launchUrl: "https://my.surfshark.com/vpn/manual-setup/main/wireguard" });
    });
    $("#vpn-scan-downloads-btn")?.addEventListener("click", () => scanVpnDownloads());
    $("#vpn-browse-file-btn")?.addEventListener("click", () => {
      closeVpnSetupModal();
      if (window.FileBrowser) {
        window.FileBrowser.open({
          mode: "all",
          title: "Select WireGuard .conf file",
          onPick: async (pickedPath) => {
            if (!pickedPath) return;
            try {
              const ir = await fetch("/api/system/surfshark-import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path: pickedPath, connect: true }),
              });
              const ij = await ir.json().catch(() => ({}));
              if (ir.ok && ij.ok) {
                toast(ij.message || "WireGuard VPN profile imported & connected!");
                await refreshGuideQuickStatus();
              } else {
                toast((ij && ij.error) || "Could not import WireGuard profile");
              }
            } catch (e) {
              toast("WireGuard import failed");
            }
          },
        });
      }
    });

    $("#devmode-cancel-btn")?.addEventListener("click", closeDevModeModal);
    $("#devmode-confirm-btn")?.addEventListener("click", confirmDevModeEnable);

    $("#add-app-close-btn")?.addEventListener("click", () => closeAddAppModal(true));
    $("#add-app-refresh-btn")?.addEventListener("click", () => {
      if (addAppTab === "discover") fetchRegistryCatalog(registryQuery, { force: true });
      else if (addAppTab === "directory") loadAddDir(addDirPath);
      else if (isStorefrontTab(addAppTab)) refreshAddAppStorefront();
      else runScannerFetch();
    });
    $("#add-dir-up-btn")?.addEventListener("click", () => {
      if (addDirParent) loadAddDir(addDirParent);
    });
    $("#add-dir-search")?.addEventListener("input", () => renderAddDir());
    document.querySelectorAll("[data-add-app-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchAddAppTab(btn.dataset.addAppTab || "discover"));
    });
    document.querySelectorAll("[data-scanner-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        scannerFilter = btn.dataset.scannerFilter || "all";
        renderScannerResults();
      });
    });
    const scannerSearch = $("#scanner-search");
    if (scannerSearch) scannerSearch.addEventListener("input", () => renderScannerResults());

    document.querySelectorAll("[data-add-sf-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        addSfFilter = btn.dataset.addSfStatus || "all";
        renderAddAppStorefront();
        const modal = $("#add-app-modal");
        if (modal && zone === "add-app") {
          const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled), select:not(:disabled)");
          const idx = targets.indexOf(btn);
          if (idx >= 0) {
            addAppFocusIdx = idx;
            updateAddAppFocusRing(false);
          }
        }
      });
    });
    $("#add-sf-search")?.addEventListener("input", () => renderAddAppStorefront());
    $("#add-sf-login-btn")?.addEventListener("click", () => {
      const storeKey = isStorefrontTab(addAppTab) ? addAppTab : "gog";
      openStorefrontOAuthModal(storeKey);
    });
    $("#add-sf-sync-btn")?.addEventListener("click", async () => {
      const storeKey = isStorefrontTab(addAppTab) ? addAppTab : "all";
      await storefrontSync(storeKey);
      addSfStatus = storefrontStatus;
      renderAddAppStorefront();
    });
    $("#add-sf-full-btn")?.addEventListener("click", () => {
      const storeKey = isStorefrontTab(addAppTab) ? addAppTab : "steam";
      closeAddAppModal(false);
      openStorefrontModal(storeKey);
    });
    $("#sf-oauth-close-btn")?.addEventListener("click", () => closeStorefrontOAuthModal());
    $("#sf-oauth-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "sf-oauth-modal") closeStorefrontOAuthModal();
    });
    $("#sf-oauth-reopen-btn")?.addEventListener("click", () => openStorefrontOAuthModal(sfOauthStore));
    $("#sf-oauth-submit-btn")?.addEventListener("click", () => submitStorefrontOAuthCode());
    $("#sf-oauth-code-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitStorefrontOAuthCode();
      }
    });

    const sfClose = $("#storefront-close-btn");
    if (sfClose) sfClose.addEventListener("click", closeStorefrontModal);
    document.querySelectorAll("[data-sf-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        storefrontStatusFilter = btn.dataset.sfStatus || "all";
        storefrontFilterByTab[storefrontTab] = storefrontStatusFilter;
        const modal = $("#storefront-modal");
        renderStorefrontModal();
        if (modal) {
          const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled)");
          const clickedIdx = targets.indexOf(btn);
          if (clickedIdx >= 0) {
            storefrontFocusIdx = clickedIdx;
            updateStorefrontFocusRing();
          }
        }
      });
    });
    const sfSearch = $("#sf-search");
    if (sfSearch) {
      sfSearch.addEventListener("input", () => {
        storefrontFocusIdx = -1;
        renderStorefrontModal();
      });
    }

    const jinglesClose = $("#jingles-close-btn");
    if (jinglesClose) jinglesClose.addEventListener("click", closeJinglesModal);
    const jinglesAll = $("#jingles-all-btn");
    if (jinglesAll) {
      jinglesAll.addEventListener("click", () => {
        ui.splashSoundEnabledJingles = window.LauncherAudio.CONSOLE_JINGLE_IDS.slice();
        scheduleSave();
        renderJinglesModal();
        toast("Enabled all " + ui.splashSoundEnabledJingles.length + " boot jingles");
      });
    }
    const jinglesNone = $("#jingles-none-btn");
    if (jinglesNone) {
      jinglesNone.addEventListener("click", () => {
        ui.splashSoundEnabledJingles = [];
        scheduleSave();
        renderJinglesModal();
        toast("Cleared enabled boot jingles");
      });
    }

    document.querySelectorAll("[data-reg-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        registryFilter = btn.dataset.regFilter || "all";
        registryRenderLimit = 80;
        renderRegistryResults();
        const modal = $("#add-app-modal");
        if (modal && zone === "add-app") {
          const targets = getModalTargets(modal, "button:not(:disabled), input:not(:disabled), select:not(:disabled)");
          const idx = targets.indexOf(btn);
          if (idx >= 0) {
            addAppFocusIdx = idx;
            updateAddAppFocusRing(false);
          }
        }
      });
    });
    $("#registry-sort")?.addEventListener("change", (ev) => {
      registrySort = String(ev.target.value || "popular");
      registryRenderLimit = 80;
      fetchRegistryCatalog(registryQuery);
    });
    const regSearch = $("#registry-search");
    if (regSearch) {
      regSearch.addEventListener("input", () => {
        registryQuery = String(regSearch.value || "");
        registryRenderLimit = 80;
        renderRegistryResults();
        clearTimeout(registrySearchTimer);
        registrySearchTimer = setTimeout(() => {
          if (zone === "add-app" && addAppTab === "discover") {
            fetchRegistryCatalog(registryQuery);
          }
        }, 320);
      });
    }

    $("#discover-info-close-btn")?.addEventListener("click", () => closeDiscoverInfo());
    $("#discover-info-back-btn")?.addEventListener("click", () => closeDiscoverInfo());
    $("#discover-info-install-btn")?.addEventListener("click", () => {
      if (discoverInfoEntry) triggerRegistryInstall(discoverInfoEntry);
    });

    $("#prep-close-btn")?.addEventListener("click", closePrepareCardModal);
    $("#prep-cancel-btn")?.addEventListener("click", closePrepareCardModal);
    $("#prep-confirm-btn")?.addEventListener("click", confirmPrepareImport);
    $("#prep-refetch-btn")?.addEventListener("click", () => {
      if (!prepState) return;
      prepState.title = String($("#prep-title-input")?.value || prepState.title || "").trim();
      syncPrepareSheetChrome();
      searchPrepareMedia();
    });
    $("#prep-fix-match-btn")?.addEventListener("click", () => {
      if (!prepState) return;
      prepState.fixMatchOpen = !prepState.fixMatchOpen;
      if (prepState.fixMatchOpen) {
        runPrepareFixMatchSearch();
      } else {
        renderPrepareFixMatchDrawer();
        updatePrepareFocusRing(false);
      }
    });
    $("#prep-linux-icons-btn")?.addEventListener("click", () => {
      if (!prepState) return;
      prepState.linuxIconsOpen = !prepState.linuxIconsOpen;
      renderPrepareLinuxIconsDrawer();
      updatePrepareFocusRing(false);
    });
    $("#prep-title-input")?.addEventListener("input", (ev) => {
      if (prepState) {
        prepState.title = String(ev.target.value || "");
        syncPrepareSheetChrome();
      }
    });
    document.querySelectorAll("[data-prep-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!prepState) return;
        prepState.type = btn.dataset.prepType === "game" ? "game" : "app";
        updatePrepareTypeButtons();
        syncPrepareSheetChrome();
        searchPrepareMedia();
      });
    });
    document.querySelectorAll("[data-prep-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setPrepareTab(btn.dataset.prepTab || "grid"));
    });
    $("#prep-art-upload-btn")?.addEventListener("click", () => $("#prep-art-file-input")?.click());
    $("#prep-art-file-input")?.addEventListener("change", (ev) => {
      const f = ev.target && ev.target.files && ev.target.files[0];
      if (ev.target) ev.target.value = "";
      if (!f || !prepState) return;
      if (f.size > 4 * 1024 * 1024) {
        toast("Custom image must be under 4 MB");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (!prepState) return;
        const kind = prepState.artKind || "grid";
        prepState[kind] = String(reader.result || "");
        renderPrepareArtChoices();
        syncPrepareSheetChrome();
        updatePrepareFocusRing(false);
        toast("Applied custom image to " + kind);
      };
      reader.readAsDataURL(f);
    });

    $("#custom-tab-close-btn")?.addEventListener("click", closeCustomTabModal);
    $("#custom-tab-cancel-btn")?.addEventListener("click", closeCustomTabModal);
    $("#custom-tab-save-btn")?.addEventListener("click", saveCustomTabModal);
    $("#custom-tab-delete-btn")?.addEventListener("click", () => {
      if (customTabEditId) {
        const delId = customTabEditId;
        closeCustomTabModal();
        deleteCustomTopTab(delId);
      }
    });
    document.querySelectorAll("[data-ctab-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        customTabFilter = btn.dataset.ctabFilter || "all";
        renderCustomTabItems();
        updateCustomTabFocusRing();
      });
    });
    $("#custom-tab-new-card-btn")?.addEventListener("click", () => {
      const draft = {
        editId: customTabEditId,
        label: String($("#custom-tab-name-input")?.value || ""),
        selected: new Set(customTabDraftSelected),
        filter: customTabFilter,
        prevZone: customTabPrevZone,
      };
      const modal = $("#custom-tab-modal");
      if (modal) modal.classList.add("hidden");
      window.FileBrowser.open({
        title: "Choose Game or App for Custom Card",
        mode: "exec",
        onSelect: (filePath) => {
          const base = filePath.split("/").pop().replace(/\.(exe|sh|appimage|desktop)$/i, "").replace(/[_.]+/g, " ").trim() || "Custom App";
          const lower = filePath.toLowerCase();
          const guessedType = /\.(sh|appimage|exe)$/i.test(lower) ? "game" : "app";
          openPrepareCardModal(
            { title: base, type: guessedType, source: "Added", _kind: "custom", _path: filePath },
            (addedId) => {
              if (addedId) draft.selected.add(addedId);
              openCustomTabModal(draft.editId, draft);
            },
            () => openCustomTabModal(draft.editId, draft)
          );
        },
        onCancel: () => openCustomTabModal(draft.editId, draft),
      });
    });
    $("#custom-tab-search")?.addEventListener("input", () => {
      renderCustomTabItems();
      updateCustomTabFocusRing();
    });

    const guideClose = $("#guide-close-btn");
    if (guideClose) guideClose.addEventListener("click", closeGuide);
    $("#guide-power-btn")?.addEventListener("click", () => openPowerModal());
    document.querySelectorAll(".guide-tab-btn[data-guide-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setGuideSubView(btn.dataset.guideTab || "main"));
    });
    $("#guide-app-audio-toggle")?.addEventListener("click", () => {
      guideAppAudioOpen = !guideAppAudioOpen;
      syncGuideAppAudioAccordionUi();
      if (guideAppAudioOpen) refreshGuideAppAudio();
      else updateGuideFocusRing();
    });
    $("#guide-app-audio-refresh")?.addEventListener("click", () => refreshGuideAppAudio());
    $("#perf-hud-toggle-btn")?.addEventListener("click", async () => {
      const cfg = ensurePerformanceHudConfig();
      cfg.enabled = !cfg.enabled;
      await syncPerformanceOverlayConfig();
    });
    $("#perf-mangohud-toggle-btn")?.addEventListener("click", async () => {
      const cfg = ensurePerformanceHudConfig();
      cfg.mangohud = !cfg.mangohud;
      await syncPerformanceOverlayConfig();
    });
    $("#perf-pos-select")?.addEventListener("change", async (ev) => {
      const cfg = ensurePerformanceHudConfig();
      cfg.position = String(ev.target.value || "top-right");
      await syncPerformanceOverlayConfig();
    });
    $("#perf-level-select")?.addEventListener("change", async (ev) => {
      const cfg = ensurePerformanceHudConfig();
      cfg.level = String(ev.target.value || "compact");
      await syncPerformanceOverlayConfig();
    });
    $("#guide-width-range")?.addEventListener("input", (ev) => {
      setGuideWidthSetting(ev.target.value, { commit: false, immediatePush: false });
    });
    $("#guide-width-range")?.addEventListener("change", (ev) => {
      setGuideWidthSetting(ev.target.value, { commit: true, immediatePush: true });
    });
    $("#guide-width-reset-btn")?.addEventListener("click", () => {
      setGuideWidthSetting(GUIDE_DEFAULT_WIDTH_PX, { commit: true, immediatePush: true });
      window.LauncherAudio.playSfx("confirm", ui.audio);
    });
    $("#guide-update-action-btn")?.addEventListener("click", () => {
      if (!window.DesktopShell) return;
      const u = getSettingsUpdateUi();
      if (u.disabled) return;
      if (u.mode === "cancel") window.DesktopShell.cancelUpdate();
      else if (u.mode === "confirm_unverified") promptUnverifiedUpdateConfirm(u.updateStatus);
      else if (u.mode === "install") window.DesktopShell.launchUpdate();
      else window.DesktopShell.checkUpdates();
    });
    $("#guide-update-recheck-btn")?.addEventListener("click", () => {
      if (!window.DesktopShell || typeof window.DesktopShell.checkUpdates !== "function") return;
      const u = getSettingsUpdateUi();
      if (u.disabled) return;
      window.DesktopShell.checkUpdates();
    });
    $("#guide-switch-native-btn")?.addEventListener("click", () => {
      if (!window.DesktopShell || typeof window.DesktopShell.switchUiMode !== "function") return;
      window.DesktopShell.switchUiMode("native", true);
    });
    $("#guide-force-native-btn")?.addEventListener("click", () => {
      if (!window.DesktopShell || typeof window.DesktopShell.setForceNative !== "function") return;
      const info = window.DesktopShell.getUiModeInfo && window.DesktopShell.getUiModeInfo();
      const nextVal = !(info && info.forceNative);
      window.DesktopShell.setForceNative(nextVal, false);
    });
    $("#guide-native-copy-btn")?.addEventListener("click", () => {
      const info = window.DesktopShell && typeof window.DesktopShell.getUiModeInfo === "function"
        ? window.DesktopShell.getUiModeInfo()
        : null;
      const txt = String((info && info.lastError) || "").trim();
      if (!txt) return;
      const done = () => { if (typeof showToast === "function") showToast("Copied native shell error."); };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(txt).then(done).catch(() => {});
      }
    });
    $("#guide-back-btn")?.addEventListener("click", () => setGuideSubView("main"));
    $("#guide-tasks-refresh-btn")?.addEventListener("click", () => refreshGuideTasks().then(() => updateGuideFocusRing()));
    $("#guide-grid-edit-btn")?.addEventListener("click", () => setGuideSubView("custom"));
    $("#guide-quick-more-btn")?.addEventListener("click", () => {
      guideQuickExpanded = !guideQuickExpanded;
      window.LauncherAudio.playSfx("confirm", ui.audio);
      renderGuideQuickGrid();
      updateGuideFocusRing();
    });
    $("#guide-grid-cols-btn")?.addEventListener("click", () => {
      const qc = ensureQuickControlsConfig();
      qc.cols = qc.cols === 5 ? 4 : 5;
      qc.customized = true;
      qc.v050Seeded = true;
      scheduleSave();
      persistUiConfig();
      renderGuideQuickGrid();
      updateGuideFocusRing();
    });
    $("#guide-cols-4-btn")?.addEventListener("click", () => {
      const qc = ensureQuickControlsConfig();
      qc.cols = 4;
      qc.customized = true;
      qc.v050Seeded = true;
      scheduleSave();
      persistUiConfig();
      renderGuideCustomView();
      renderGuideQuickGrid();
    });
    $("#guide-cols-5-btn")?.addEventListener("click", () => {
      const qc = ensureQuickControlsConfig();
      qc.cols = 5;
      qc.customized = true;
      qc.v050Seeded = true;
      scheduleSave();
      persistUiConfig();
      renderGuideCustomView();
      renderGuideQuickGrid();
    });
    $("#guide-custom-add-btn")?.addEventListener("click", () => {
      const lbl = String($("#guide-custom-label")?.value || "").trim();
      const cmd = String($("#guide-custom-cmd")?.value || "").trim();
      if (!lbl || !cmd) {
        toast("Enter both a tile label and Linux command");
        return;
      }
      const qc = ensureQuickControlsConfig();
      qc.customTiles.push({ id: "ct-" + Date.now().toString(36), label: lbl, cmd });
      qc.customized = true;
      qc.v050Seeded = true;
      if ($("#guide-custom-label")) $("#guide-custom-label").value = "";
      if ($("#guide-custom-cmd")) $("#guide-custom-cmd").value = "";
      scheduleSave();
      persistUiConfig();
      renderGuideCustomView();
      renderGuideQuickGrid();
      toast(`Added Quick Tile "${lbl}"`);
    });
    const guideHome = $("#guide-home-btn");
    if (guideHome) {
      guideHome.addEventListener("click", () => {
        if (IS_GUIDE_OVERLAY_ONLY) {
          closeGuide({ resumeGame: false });
          return;
        }
        closeGuide({ resumeGame: false });
        zone = "rows";
        rowIdx = 0;
        colIdx = 0;
        renderAll();
        syncInputServiceOwner("launcher", "guide-home");
      });
    }
    const guideSettings = $("#guide-settings-btn");
    if (guideSettings) {
      guideSettings.addEventListener("click", () => {
        if (IS_GUIDE_OVERLAY_ONLY) {
          closeGuide({ resumeGame: false, openSettings: true });
          return;
        }
        closeGuide({ resumeGame: false });
        openSettings();
        syncInputServiceOwner("launcher", "guide-settings");
      });
    }
    $("#osk-settings-btn")?.addEventListener("click", openOskShortcutsSettings);
    const oskClose = $("#osk-close-btn");
    if (oskClose) oskClose.addEventListener("click", closeOsk);
    $("#osk-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "osk-modal") closeOsk();
    });

    const masterVol = $("#guide-master-vol");
    const masterLbl = $("#guide-master-vol-lbl");
    if (masterVol) {
      masterVol.addEventListener("input", async () => {
        const val = Number(masterVol.value) / 100;
        if (masterLbl) masterLbl.textContent = masterVol.value + "%";
        window.LauncherAudio.showAudioOsd("Master Volume", masterVol.value + "%", val, ui.audio, true);
        try {
          const vr = await fetch("/api/system/volume", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ volume: val }),
          });
          if (vr.ok) {
            const vj = await vr.json().catch(() => null);
            if (vj && typeof vj.volumeSeq === "number") _lastSeenVolumeSeq = vj.volumeSeq;
          }
        } catch (e) {}
      });
    }

    const musicVol = $("#guide-music-vol");
    const musicLbl = $("#guide-music-vol-lbl");
    if (musicVol) {
      musicVol.addEventListener("input", () => {
        const val = Number(musicVol.value) / 100;
        if (musicLbl) musicLbl.textContent = musicVol.value + "%";
        if (ui.audio) ui.audio.musicVolume = val;
        window.LauncherAudio.setMusicVolume(val);
        window.LauncherAudio.showAudioOsd("Music Volume", musicVol.value + "%", val, ui.audio, true);
        scheduleSave();
      });
    }

    const sfxVol = $("#guide-sfx-vol");
    const sfxLbl = $("#guide-sfx-vol-lbl");
    if (sfxVol) {
      sfxVol.addEventListener("input", () => {
        const val = Number(sfxVol.value) / 100;
        if (sfxLbl) sfxLbl.textContent = sfxVol.value + "%";
        if (ui.audio) ui.audio.sfxVolume = val;
        window.LauncherAudio.showAudioOsd("SFX Volume", sfxVol.value + "%", val, ui.audio, true);
        scheduleSave();
      });
    }

    const bpModeSel = $("#guide-bp-mode");
    if (bpModeSel) {
      bpModeSel.addEventListener("change", () => {
        if (!ui.gamepad) ui.gamepad = {};
        ui.gamepad.backPaddleMode = bpModeSel.value;
        scheduleSave();
        toast("Back-paddle mode set to " + bpModeSel.value);
      });
    }
    const sfxInput = $("#settings-sfx-input");
    if (sfxInput) {
      sfxInput.addEventListener("change", () => {
        const file = sfxInput.files && sfxInput.files[0];
        sfxInput.value = "";
        if (!file) return;
        if (file.size > 2.5 * 1024 * 1024) {
          toast("Audio file must be under 2.5 MB");
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const cap = pendingImportSlot[0].toUpperCase() + pendingImportSlot.slice(1);
          ui.audio["sfx" + cap + "Data"] = String(reader.result || "");
          ui.audio["sfx" + cap + "Name"] = file.name;
          ui.audio.sfxPreset = "custom";
          ui.audio.enableSfx = true;
          window.LauncherAudio.playSfx(pendingImportSlot, ui.audio);
          if (zone === "settings") renderActiveSettings();
          scheduleSave();
          toast("Imported " + pendingImportSlot + " sound: " + file.name);
        };
        reader.readAsDataURL(file);
      });
    }

    async function uploadSplashMedia(file, kind) {
      try {
        const res = await fetch("/api/upload-splash?kind=" + encodeURIComponent(kind) + "&filename=" + encodeURIComponent(file.name), {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok && data.url) return data.url;
        }
      } catch (e) {}
      if (file.size <= 2.2 * 1024 * 1024) {
        return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }
      throw new Error("File is too large for offline fallback (>2MB)");
    }

    const splashSoundInput = $("#settings-splash-sound-input");
    if (splashSoundInput) {
      splashSoundInput.addEventListener("change", async () => {
        const file = splashSoundInput.files && splashSoundInput.files[0];
        splashSoundInput.value = "";
        if (!file) return;
        if (file.size > 15 * 1024 * 1024) {
          toast("Splash audio file must be under 15 MB");
          return;
        }
        try {
          const url = await uploadSplashMedia(file, "audio");
          ui.splashSoundData = url;
          ui.splashSoundPath = "";
          ui.splashSoundName = file.name;
          ui.splashSoundPreset = "custom";
          ui.splashSoundEnabled = true;
          window.LauncherAudio.previewSplashSound("custom", ui);
          if (zone === "settings") renderActiveSettings();
          scheduleSave();
          toast("Imported splash sound: " + file.name);
        } catch (err) {
          toast("Could not import splash sound: " + (err && err.message ? err.message : "error"));
        }
      });
    }

    const splashVidInput = $("#settings-splash-vid-input");
    if (splashVidInput) {
      splashVidInput.addEventListener("change", async () => {
        const file = splashVidInput.files && splashVidInput.files[0];
        splashVidInput.value = "";
        if (!file) return;
        if (file.size > 40 * 1024 * 1024) {
          toast("Startup movie must be under 40 MB");
          return;
        }
        try {
          toast("Importing startup movie…");
          const url = await uploadSplashMedia(file, "video");
          ui.splashVideoData = url;
          ui.splashVideoPath = "";
          ui.splashVideoName = file.name;
          ui.splashStyle = "video";
          if (zone === "settings") renderActiveSettings();
          scheduleSave();
          toast("Imported startup movie: " + file.name);
        } catch (err) {
          toast("Could not import startup movie: " + (err && err.message ? err.message : "error"));
        }
      });
    }
    const nameConfirm = $("#name-confirm-btn");
    if (nameConfirm) nameConfirm.addEventListener("click", submitAdd);
    const nameBack = $("#name-back-btn");
    if (nameBack) nameBack.addEventListener("click", () => dispatch("back", false));
    const listBack = $("#list-close-btn");
    if (listBack) listBack.addEventListener("click", () => {
      const retZone = listModalState && listModalState.prevZone === "settings" ? "settings" : "rows";
      $("#list-modal").classList.add("hidden");
      listModalState = null;
      zone = retZone;
      if (zone === "settings") renderActiveSettings();
      else updateFocusVisuals();
    });
    const launchResume = $("#launch-resume-btn");
    if (launchResume) {
      launchResume.addEventListener("click", () => {
        if (window.LIBRARY && window.LIBRARY.live) {
          fetch("/api/resume-launcher", { method: "POST" }).catch(() => {});
        }
        exitSuspendedLaunchMode(false);
      });
    }
    const launchForceStopBtn = $("#launch-force-stop-btn");
    if (launchForceStopBtn) {
      launchForceStopBtn.addEventListener("click", () => launchForceStop());
    }
  }

  function boot() {
    window.LauncherAudio.notifySplashStarted();
    if (window.BuildSlateAuth && typeof window.BuildSlateAuth.onMissingToken === "function") {
      window.BuildSlateAuth.onMissingToken((msg) => toast(msg || "Missing session token"));
    }
    applyLibrary();
    loadSavedUi();
    window.FileBrowser.bindStaticControls();
    window.GameDetails.init({
      getUi: () => ui,
      getItems: () => ITEMS,
      findCatalogItemById: (id) => (
        (storefrontStatus && Array.isArray(storefrontStatus.catalog) && storefrontStatus.catalog.find((c) => c.id === id))
        || (addSfStatus && Array.isArray(addSfStatus.catalog) && addSfStatus.catalog.find((c) => c.id === id))
        || null
      ),
      reloadLibrary,
      activate,
      toggleFavById,
      toggleDockPinById,
      toggleItemTabAssignment,
      scheduleSave,
      refreshMedia: (force) => applyMedia(mediaItem, force),
      toast,
      onStorefrontInstallStarted: (snap) => {
        startStorefrontInstallPolling(snap);
      },
      openStorefrontDrivePicker,
      highlightItemInHome,
      confirmAction,
      onModalClosed: () => {
        const sfModal = $("#storefront-modal");
        if (gdOpenedFromStorefront && sfModal && !sfModal.classList.contains("hidden")) {
          gdOpenedFromStorefront = false;
          zone = "storefront";
          updateStorefrontFocusRing();
          pollStorefrontInstallStatus();
        } else {
          gdOpenedFromStorefront = false;
          updateFocusVisuals();
        }
      },
    });
    window.LiveEditor.init({
      history,
      getUi: () => ui,
      setUi: (next) => { ui = next; },
      getItems: () => ITEMS,
      getTopTab: () => getActiveTopTab().id,
      applyStyles,
      renderAll,
      scheduleSave,
      persistUiConfig,
      reloadLibrary,
      refreshMedia: (force) => applyMedia(mediaItem, force),
      toast,
    });
    bindStaticButtons();
    syncSettingsVersionBadges();
    if (window.DesktopShell) {
      window.DesktopShell.init({
        toast,
        openFileBrowser: (dir) => {
          if (window.FileBrowser) {
            window.FileBrowser.open({
              startDir: dir || "/",
              title: "Browse " + (dir || "/"),
              mode: "any",
              onSelect: () => {},
            });
          }
        },
        openGuide: (tab) => {
          openGuide(tab || "main");
        },
        openPower: openPowerModal,
        openOsk: (el) => openOsk(el),
        confirmRollback: promptRollbackConfirm,
        confirmRestoreBackup: promptRestoreBackupConfirm,
        confirmUnverifiedUpdate: promptUnverifiedUpdateConfirm,
        onBackupRestored: (data) => {
          clearTimeout(saveTimer);
          try {
            if (data && data.ui && typeof data.ui === "object" && Object.keys(data.ui).length) {
              localStorage.setItem("buildslate-de-ui-v013", JSON.stringify(data.ui));
            } else {
              localStorage.removeItem("buildslate-de-ui-v013");
            }
          } catch (e) {}
          setTimeout(() => window.location.reload(), 900);
        },
        getUiScale: () => ui.uiScale || "auto",
        getEffectiveUiScale: () => activeUiScale,
        setUiScale: (val) => {
          ui.uiScale = val || "auto";
          applyStyles();
          positionTracks();
          scheduleSave();
          persistUiConfig();
        },
        playSfx: (k) => window.LauncherAudio.playSfx(k, ui.audio),
        onOverlayChange: () => {
          if (!window.DesktopShell.isOpen()) updateFocusVisuals();
        },
        onUpdateChange: () => {
          if (zone === "settings") renderActiveSettings();
          renderGuideUpdateSection();
        },
      });
    }
    applyGuideSide();
    renderPerfHudOverlay();
    syncPerformancePolling();
    startLiveGuidePoller();
    if (IS_GUIDE_OVERLAY_ONLY) {
      splashActive = false;
      window.LauncherAudio.notifySplashFinished();
      document.body.classList.add("guide-overlay-only");
      window.__applyGuideOverlayMetrics = (m) => {
        applyGuideOverlayMetricsPayload(m);
      };
      window.__onGuideLayerShown = () => {
        splashActive = false;
        serviceDown.clear();
        serviceButtonHeld.clear();
        serviceDiscreteDirDown.clear();
        for (const k of Object.keys(held)) delete held[k];
        applyStyles();
        if (!guideOpen) {
          openGuide("main", { fromBackendSync: true });
        } else {
          guideFocusIdx = 0;
          updateGuideFocusRing();
          Promise.allSettled([refreshGuideQuickStatus(), refreshGuideTasks(), refreshGuideAppAudio()]).then(() => {
            if (guideOpen) updateGuideFocusRing();
          });
        }
        setTimeout(() => {
          if (guideOpen) updateGuideFocusRing();
        }, 60);
        setTimeout(() => {
          if (guideOpen) updateGuideFocusRing();
        }, 290);
        if (!inputServiceState.streamConnected) {
          startInputServiceStream();
        }
        wakeInputLoop("guide-layer-shown");
      };
      window.__refreshGuideFocusRing = () => {
        splashActive = false;
        if (!guideOpen) {
          openGuide("main", { fromBackendSync: true });
        } else {
          updateGuideFocusRing();
        }
        if (!inputServiceState.streamConnected) {
          startInputServiceStream();
        }
        wakeInputLoop("guide-layer-post-reveal");
      };
      window.__onGuideLayerHidden = () => {
        serviceDown.clear();
        serviceButtonHeld.clear();
        serviceDiscreteDirDown.clear();
        for (const k of Object.keys(held)) delete held[k];
        if (guideOpen) {
          closeGuide({ resumeGame: true, fromBackendSync: true });
        }
      };
      openGuide("main", { fromBackendSync: true });
      syncLiveGuideNow();
      if (!window.LIBRARY || !window.LIBRARY.live) {
        fetch("/api/library").then((r) => (r.ok ? r.json() : null)).then((libData) => {
          if (libData && typeof libData === "object") {
            window.LIBRARY = libData;
            applyLibrary();
            if (!inputServiceState.streamConnected) startInputServiceStream();
          }
        }).catch(() => {});
      }
    } else {
      reportShellMetrics(activeUiScale);
      renderAll();
      pollStorefrontInstallStatus();
      refreshSgdbKeyStatus();
      autoPrefetchLibraryArtwork(false);
      // Warm full Discover catalog silently in the background during startup & post-warmup
      const ensureFullRegistryWarmup = async () => {
        try {
          const r = await fetch("/api/registry/warmup-status");
          const j = r.ok ? await r.json().catch(() => null) : null;
          if (j && j.done) {
            await fetchRegistryCatalog("", { quiet: true, force: true });
            return;
          }
        } catch (e) {}
        setTimeout(ensureFullRegistryWarmup, 900);
      };
      setTimeout(() => {
        fetchRegistryCatalog("", { quiet: true }).catch(() => {});
        ensureFullRegistryWarmup();
      }, 300);
      setInterval(tickClock, 15000);
    }
    let resizeScaleTimer = null;
    const syncViewportScaleNow = () => {
      if ((ui.uiScale || "auto") === "auto") {
        applyStyles();
      } else if (!IS_GUIDE_OVERLAY_ONLY) {
        reportShellMetrics(activeUiScale);
      }
      if (!IS_GUIDE_OVERLAY_ONLY) positionTracks();
    };
    window.addEventListener("load", syncViewportScaleNow);
    setTimeout(syncViewportScaleNow, 250);
    setTimeout(syncViewportScaleNow, 800);
    window.addEventListener("resize", () => {
      if ((ui.uiScale || "auto") === "auto") {
        clearTimeout(resizeScaleTimer);
        resizeScaleTimer = setTimeout(() => {
          applyStyles();
          if (!IS_GUIDE_OVERLAY_ONLY) positionTracks();
        }, 80);
      } else if (!IS_GUIDE_OVERLAY_ONLY) {
        reportShellMetrics(activeUiScale);
        positionTracks();
      }
    });
    window.addEventListener("focus", () => {
      lastWindowFocusAt = performance.now();
      if (!(IS_GUIDE_OVERLAY_ONLY && isInputServiceActive())) {
        syncLiveGuideNow();
      }
      const guideActiveNow = Boolean(guideOpen || inputServiceState.guideOpen || inputServiceState.owner === "guide_bar");
      if (!IS_GUIDE_OVERLAY_ONLY && !launchedSession && !guideActiveNow) {
        syncInputServiceOwner("launcher", "window-focus");
      }
      wakeInputLoop("window-focus");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        clearS2AnimPreviewPlayback();
        setBackgroundVideosPaused(true);
      } else {
        lastWindowFocusAt = performance.now();
        if (!(IS_GUIDE_OVERLAY_ONLY && isInputServiceActive())) {
          syncLiveGuideNow();
        }
        syncModalBackdropPerfState();
        syncS2AnimPreview(false);
        const guideActiveNow = Boolean(guideOpen || inputServiceState.guideOpen || inputServiceState.owner === "guide_bar");
        if (!IS_GUIDE_OVERLAY_ONLY && !launchedSession && !guideActiveNow) {
          syncInputServiceOwner("launcher", "visibilitychange");
        }
        wakeInputLoop("visibilitychange");
      }
    });
    initModalPerfObserver();
    if (!IS_GUIDE_OVERLAY_ONLY) {
      runSplash();
      setTimeout(() => checkSteamSilentConfigPrompt(false), 3200);
    }
    startInputServiceStream();
    pollPad(performance.now());
  }

  boot();
})();
