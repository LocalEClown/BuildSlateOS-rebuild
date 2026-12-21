/* State, default UI configuration, undo/redo history, and row resolution */
(function () {
  const DEFAULT_ROWS = [
    {
      id: "row-main",
      title: "Library",
      filter: "all_with_add",
      layout: "carousel",
      aspect: "inherit",
      cardScale: 1.0,
      visibleCards: 6,
      hideTitle: true,
      itemIds: [],
      builtin: true,
    },
  ];

  const DEFAULT_HUD = {
    topbar: { x: 0, y: 0, anchor: "top-left", fontSize: 15, visible: true },
    clock: { x: 0, y: 0, anchor: "top-right", fontSize: 19, visible: true },
    heroInfo: { x: 0, y: 0, anchor: "top-left", fontSize: 54, visible: true },
    dock: { x: 0, y: 0, anchor: "bottom-center", fontSize: 13, visible: true },
  };

  const ALL_CONSOLE_JINGLE_IDS = [
    "ps1", "ps2", "ps3", "ps4", "ps5", "psp", "gba", "gamecube", "dreamcast",
    "xbox", "xbox360", "xboxseries", "saturn", "switch", "wii", "wiiu",
    "n64", "nds", "3ds", "genesis", "snes", "gameboy", "neogeo", "arcade",
    "cyberpunk", "dreamscape", "crystal", "sunrise", "starlight", "lofi", "retro80s", "zen",
  ];

  const BUILTIN_TOP_TABS = [
    { id: "recent", label: "Recent" },
    { id: "games", label: "Games" },
    { id: "apps", label: "Apps" },
    { id: "streaming", label: "Streaming" },
    { id: "non_steam", label: "Non-Steam" },
    { id: "emulators", label: "Emulators" },
    { id: "steam", label: "Steam" },
    { id: "gog", label: "GOG" },
    { id: "epic", label: "Epic" },
    { id: "favorites", label: "Favorites" },
  ];
  const ALL_TOP_TAB_IDS = BUILTIN_TOP_TABS.map((t) => t.id);

  function defaultUiConfig() {
    return {
      version: 4,
      theme: "dark",
      accentColor: "#6ee7ff",
      highlightColor: "#a855f7",
      splashStyle: "shuffle",
      splashGreetingMode: "random",
      splashVideoPath: "",
      splashVideoData: "",
      splashVideoName: "",
      splashSoundEnabled: true,
      splashSoundPreset: "ps1",
      splashSoundEnabledJingles: ALL_CONSOLE_JINGLE_IDS.slice(),
      splashSoundPath: "",
      splashSoundData: "",
      splashSoundName: "",
      editLock: false,
      developerMode: false,
      settingsStyle: "modern",
      uiScale: "auto",
      guideScale: "auto",
      guideSide: "right",
      showDockEdit: false,
      showStorefrontDock: false,
      dockStorefronts: [], // None by default until checked in dropdown
      showStorefrontUninstalled: false,
      performanceHud: {
        enabled: false,
        mangohud: true,
        position: "top-right",
        level: "compact",
      },
      autoHideEmptyRows: true,
      showHeroMeta: false,
      cardOpenAnim: "zoom",
      cardAnimIntensity: 1.0,
      homeShelfAnim: "focused",
      playtimeOnCards: "focused",
      permanentThemeMute: false,
      holdAppToOpenCard: false,
      cardDetailsHeight: "tall",
      selectHoldExitMode: "all",
      hideFavoritesInRecent: false,
      favs: [],
      dockPinnedIds: [],
      topTabsHidden: [],
      topTabsOrder: ALL_TOP_TAB_IDS.slice(),
      customTabs: [],
      tabAssignments: {},
      recentLaunchedIds: [],
      pinnedCardIds: [],
      mutedThemeIds: [],
      cardOrder: {},
      tabSort: {},
      layout: {
        marginTop: 72,
        marginLeft: 64,
        rowSpacing: 34,
        cardGap: 22,
        cardRadius: 14,
        cardBaseHeight: 262,
        scrollAlign: "center",
        maxVisibleCards: 0,
      },
      gamepad: {
        dpadEnabled: true,
        appInputBridge: true,
        backPaddleMode: "hold",
        cursorSpeed: 1.0,
        customized: false,
        oskCustomized: false,
        map: {
          confirm: 0,
          back: 1,
          dockShortcut: 2,
          grabAction: 3,
          prevTab: 4,
          nextTab: 5,
          lt: 6,
          rt: 7,
          select: 8,
          settings: 9,
          l3: 10,
          r3: 11,
          sortCards: 11,
          dpadUp: 12,
          dpadDown: 13,
          dpadLeft: 14,
          dpadRight: 15,
          guide: 16,
          backPaddleLeft: 17,
          backPaddleRight: 18,
        },
        oskMap: {
          shift: 10,
          backspace: 2,
          space: 3,
          enter: 9,
          clear: 8,
        },
      },
      quickControls: {
        cols: 4,
        enabledIds: [
          "mute", "mouse_mode", "wifi", "bluetooth",
          "surfshark", "system_monitor", "console", "calculator",
          "dolphin", "pc_settings", "osk", "music",
        ],
        customTiles: [],
        v050Seeded: false,
        customized: false,
      },
      audioAppAliases: {},
      cards: {
        aspectRatio: "2:3",
        titlePlacement: "auto",
        focusScale: 1.1,
        focusBorderThickness: 3,
        focusBorderColor: "",
        focusGlow: 26,
        unfocusedDim: 0.52,
      },
      background: {
        mode: "dynamic",
        wallpaperPath: "",
        videoPath: "",
        enableGameVideo: true,
        blur: 0,
        dimmer: 48,
        brightness: 100,
        contrast: 100,
      },
      typography: {
        fontFamily: "system",
        customFontPath: "",
        customFontName: "",
        fontWeight: 600,
        dropShadow: true,
        glassBlur: 0,
        glassBlurCustomized: false,
      },
      widgets: {
        showClock: true,
        clock24h: false,
        showDate: true,
        showStatusIcons: true,
      },
      audio: {
        enableMusic: true,
        autoThemeMusic: true,
        musicVolume: 0.35,
        musicFadeInSeconds: 0.5,
        enableSfx: true,
        sfxVolume: 0.55,
        sfxPreset: "glass",
        sfxMovePath: "",
        sfxMoveData: "",
        sfxMoveName: "",
        sfxConfirmPath: "",
        sfxConfirmData: "",
        sfxConfirmName: "",
        sfxBackPath: "",
        sfxBackData: "",
        sfxBackName: "",
      },
      rows: JSON.parse(JSON.stringify(DEFAULT_ROWS)),
      hud: JSON.parse(JSON.stringify(DEFAULT_HUD)),
    };
  }

  function deepMerge(base, patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    Object.keys(patch).forEach((k) => {
      const bv = out[k];
      const pv = patch[k];
      if (pv === undefined || pv === null) return;
      if (Array.isArray(pv)) {
        out[k] = pv.slice();
      } else if (typeof bv === "object" && bv !== null && !Array.isArray(bv) && typeof pv === "object") {
        out[k] = deepMerge(bv, pv);
      } else {
        out[k] = pv;
      }
    });
    return out;
  }

  function normalizeUiConfig(raw) {
    const def = defaultUiConfig();
    const merged = deepMerge(def, raw || {});
    if (!Array.isArray(merged.rows) || !merged.rows.length) {
      merged.rows = def.rows;
    } else {
      merged.rows = merged.rows.map((r, i) => ({
        id: String(r.id || "row-" + i),
        title: String(r.title || "Row " + (i + 1)),
        filter: String(r.filter || "manual"),
        layout: r.layout === "grid" ? "grid" : "carousel",
        aspect: ["inherit", "2:3", "16:9", "1:1"].includes(r.aspect) ? r.aspect : "inherit",
        cardScale: Math.max(0.65, Math.min(1.6, Number(r.cardScale) || 1.0)),
        visibleCards: Math.max(2, Math.min(12, Number(r.visibleCards) || 6)),
        hideTitle: Boolean(r.hideTitle),
        itemIds: Array.isArray(r.itemIds) ? r.itemIds.map(String) : [],
        builtin: Boolean(r.builtin),
      }));
    }
    Object.keys(DEFAULT_HUD).forEach((hk) => {
      merged.hud[hk] = deepMerge(DEFAULT_HUD[hk], (merged.hud && merged.hud[hk]) || {});
    });
    if (!Array.isArray(merged.pinnedCardIds)) merged.pinnedCardIds = [];
    if (!Array.isArray(merged.mutedThemeIds)) merged.mutedThemeIds = [];
    if (!Array.isArray(merged.favs)) merged.favs = [];
    if (Array.isArray(merged.dockPinnedIds)) {
      merged.dockPinnedIds = Array.from(new Set(merged.dockPinnedIds.map(String)));
    } else {
      merged.dockPinnedIds = [];
    }
    merged.hideFavoritesInRecent = Boolean(merged.hideFavoritesInRecent);
    if (Array.isArray(merged.customTabs)) {
      const seenTabs = new Set();
      merged.customTabs = merged.customTabs
        .filter((t) => t && typeof t === "object" && t.id && t.label)
        .map((t) => ({
          id: String(t.id),
          label: String(t.label).trim().slice(0, 28) || "Tab",
          itemIds: Array.isArray(t.itemIds) ? Array.from(new Set(t.itemIds.map(String))) : [],
        }))
        .filter((t) => {
          if (!t.id || ALL_TOP_TAB_IDS.includes(t.id) || seenTabs.has(t.id)) return false;
          seenTabs.add(t.id);
          return true;
        });
    } else {
      merged.customTabs = [];
    }
    const validTabIds = ALL_TOP_TAB_IDS.concat(merged.customTabs.map((t) => t.id));
    if (Array.isArray(merged.topTabsHidden)) {
      const cleaned = Array.from(new Set(merged.topTabsHidden.filter((id) => validTabIds.includes(id))));
      merged.topTabsHidden = cleaned.length >= validTabIds.length ? cleaned.slice(0, validTabIds.length - 1) : cleaned;
    } else {
      merged.topTabsHidden = [];
    }
    const hiddenTabSet = new Set(merged.topTabsHidden);
    if (Array.isArray(merged.topTabsOrder)) {
      const orderedClean = Array.from(new Set(merged.topTabsOrder.map(String).filter((id) => validTabIds.includes(id))));
      validTabIds.forEach((id) => {
        if (!orderedClean.includes(id)) orderedClean.push(id);
      });
      const visOrdered = orderedClean.filter((id) => !hiddenTabSet.has(id));
      const hidOrdered = orderedClean.filter((id) => hiddenTabSet.has(id));
      merged.topTabsOrder = visOrdered.concat(hidOrdered);
    } else {
      const visOrdered = validTabIds.filter((id) => !hiddenTabSet.has(id));
      const hidOrdered = validTabIds.filter((id) => hiddenTabSet.has(id));
      merged.topTabsOrder = visOrdered.concat(hidOrdered);
    }
    if (merged.tabAssignments && typeof merged.tabAssignments === "object" && !Array.isArray(merged.tabAssignments)) {
      const cleanAssign = {};
      const assignable = new Set(["games", "apps", "streaming", "non_steam", "emulators", "steam", "gog", "epic"]);
      Object.keys(merged.tabAssignments).forEach((itemId) => {
        const arr = merged.tabAssignments[itemId];
        if (Array.isArray(arr)) {
          cleanAssign[String(itemId)] = Array.from(new Set(arr.map(String).filter((tid) => assignable.has(tid))));
        }
      });
      merged.tabAssignments = cleanAssign;
    } else {
      merged.tabAssignments = {};
    }
    merged.holdAppToOpenCard = Boolean(merged.holdAppToOpenCard);
    merged.developerMode = Boolean(merged.developerMode);
    merged.settingsStyle = merged.settingsStyle === "classic" ? "classic" : "modern";
    merged.guideSide = merged.guideSide === "left" ? "left" : "right";
    merged.showDockEdit = Boolean(merged.showDockEdit);
    const VALID_DOCK_STORES = ["steam", "gog", "epic", "amazon", "luna", "psremote", "steamlink", "xboxgp"];
    merged.dockStorefronts = Array.isArray(merged.dockStorefronts)
      ? Array.from(new Set(merged.dockStorefronts.filter((s) => VALID_DOCK_STORES.includes(s))))
      : [];
    const rawPerf = (merged.performanceHud && typeof merged.performanceHud === "object") ? merged.performanceHud : {};
    const rawPerfLvl = rawPerf.level === "minimal" ? "fps" : rawPerf.level;
    merged.performanceHud = {
      enabled: Boolean(rawPerf.enabled),
      mangohud: rawPerf.mangohud !== false,
      position: ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"].includes(rawPerf.position) ? rawPerf.position : "top-right",
      level: ["fps", "compact", "detailed"].includes(rawPerfLvl) ? rawPerfLvl : "compact",
    };
    merged.recentLaunchedIds = Array.isArray(merged.recentLaunchedIds) ? merged.recentLaunchedIds.map(String) : [];
    merged.splashStyle = ["shuffle", "bloom", "lines", "orbit", "video"].includes(merged.splashStyle) ? merged.splashStyle : "shuffle";
    merged.splashGreetingMode = merged.splashGreetingMode === "classic" ? "classic" : "random";
    merged.splashVideoPath = String(merged.splashVideoPath || "");
    merged.splashVideoData = String(merged.splashVideoData || "");
    merged.splashVideoName = String(merged.splashVideoName || "");
    const JINGLE_IDS = ALL_CONSOLE_JINGLE_IDS;
    if (merged.splashSoundPreset === "none") {
      merged.splashSoundEnabled = false;
      merged.splashSoundPreset = "ps1";
    }
    merged.splashSoundEnabled = merged.splashSoundEnabled !== false;
    merged.splashSoundPreset = JINGLE_IDS.concat(["random", "custom"]).includes(merged.splashSoundPreset) ? merged.splashSoundPreset : "ps1";
    if (Array.isArray(merged.splashSoundEnabledJingles)) {
      const valid = merged.splashSoundEnabledJingles.filter((id) => JINGLE_IDS.includes(id));
      merged.splashSoundEnabledJingles = valid.length ? valid : JINGLE_IDS.slice();
    } else {
      merged.splashSoundEnabledJingles = JINGLE_IDS.slice();
    }
    merged.splashSoundPath = String(merged.splashSoundPath || "");
    merged.splashSoundData = String(merged.splashSoundData || "");
    merged.splashSoundName = String(merged.splashSoundName || "");
    if (!merged.audio || typeof merged.audio !== "object") merged.audio = {};
    merged.audio.musicFadeInSeconds = typeof merged.audio.musicFadeInSeconds === "number" ? Math.max(0.1, Math.min(5, merged.audio.musicFadeInSeconds)) : 0.5;
    merged.accentColor = /^#[0-9a-fA-F]{6}$/.test(String(merged.accentColor || "")) ? String(merged.accentColor) : "#6ee7ff";
    merged.highlightColor = /^#[0-9a-fA-F]{6}$/.test(String(merged.highlightColor || "")) ? String(merged.highlightColor) : "#a855f7";
    merged.cardOpenAnim = ["zoom", "slide", "flip", "side", "unfold", "glow", "fade", "pop", "none"].includes(merged.cardOpenAnim) ? merged.cardOpenAnim : "zoom";
    const animInt = Number(merged.cardAnimIntensity);
    merged.cardAnimIntensity = Number.isFinite(animInt) ? Math.max(0.5, Math.min(1.6, Math.round(animInt * 100) / 100)) : 1.0;
    merged.cardDetailsHeight = ["compact", "standard", "tall", "cinema"].includes(merged.cardDetailsHeight) ? merged.cardDetailsHeight : "tall";
    const rawScale = String(merged.uiScale ?? "auto").trim().toLowerCase();
    if (rawScale === "auto" || rawScale === "") {
      merged.uiScale = "auto";
    } else {
      const parsedScale = Number(rawScale);
      merged.uiScale = (Number.isFinite(parsedScale) && parsedScale >= 0.5 && parsedScale <= 1.5)
        ? (Math.round(parsedScale * 100) / 100).toFixed(2)
        : "auto";
    }
    const rawGuideScale = String(merged.guideScale ?? "auto").trim().toLowerCase();
    if (rawGuideScale === "auto" || rawGuideScale === "") {
      merged.guideScale = "auto";
    } else {
      const parsedGuideScale = Number(rawGuideScale);
      merged.guideScale = (Number.isFinite(parsedGuideScale) && parsedGuideScale >= 0.4 && parsedGuideScale <= 1.25)
        ? (Math.round(parsedGuideScale * 100) / 100).toFixed(2)
        : "auto";
    }
    merged.selectHoldExitMode = merged.selectHoldExitMode === "all" ? "all" : "apps";
    const mvc = Number(merged.layout && merged.layout.maxVisibleCards);
    merged.layout.maxVisibleCards = [0, 5, 10, 15, 20, 25, 30].includes(mvc) ? mvc : 0;
    merged.showStorefrontDock = Boolean(merged.dockStorefronts && merged.dockStorefronts.length > 0);
    merged.showStorefrontUninstalled = Boolean(merged.showStorefrontUninstalled);
    if (!merged.gamepad || typeof merged.gamepad !== "object") merged.gamepad = def.gamepad;
    merged.gamepad.dpadEnabled = merged.gamepad.dpadEnabled !== false;
    merged.gamepad.appInputBridge = merged.gamepad.appInputBridge !== false;
    merged.gamepad.backPaddleMode = ["hold", "toggle", "modifier"].includes(merged.gamepad.backPaddleMode)
      ? merged.gamepad.backPaddleMode
      : "hold";
    const curSpd = Number(merged.gamepad.cursorSpeed);
    merged.gamepad.cursorSpeed = Number.isFinite(curSpd) ? Math.max(0.3, Math.min(3.0, Math.round(curSpd * 10) / 10)) : 1.0;
    merged.gamepad.customized = Boolean(merged.gamepad.customized);
    merged.gamepad.oskCustomized = Boolean(merged.gamepad.oskCustomized);
    const rawMap = (merged.gamepad.map && typeof merged.gamepad.map === "object") ? merged.gamepad.map : {};
    const cleanMap = Object.assign({}, def.gamepad.map);
    const isValidBinding = (v) => (
      (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 31)
      || (typeof v === "string" && (/^axis:\d+:(?:\+1|-1)$/.test(v) || /^hat:\d+:(?:up|down|left|right)$/.test(v)))
    );
    Object.keys(def.gamepad.map).forEach((k) => {
      const idx = rawMap[k];
      if (isValidBinding(idx)) cleanMap[k] = idx;
    });
    if (rawMap.backPaddleLeft === undefined && isValidBinding(rawMap.backPaddle)) {
      cleanMap.backPaddleLeft = rawMap.backPaddle;
    }
    merged.gamepad.map = cleanMap;
    const rawOskMap = (merged.gamepad.oskMap && typeof merged.gamepad.oskMap === "object") ? merged.gamepad.oskMap : {};
    const cleanOskMap = Object.assign({}, def.gamepad.oskMap);
    Object.keys(def.gamepad.oskMap).forEach((k) => {
      const idx = rawOskMap[k];
      if (idx === null || idx === "" || idx === "none") {
        cleanOskMap[k] = null;
      } else if (isValidBinding(idx)) {
        cleanOskMap[k] = idx;
      }
    });
    merged.gamepad.oskMap = cleanOskMap;

    const rawQc = (merged.quickControls && typeof merged.quickControls === "object") ? merged.quickControls : {};
    const colsVal = Number(rawQc.cols) === 5 ? 5 : 4;
    const enabledIds = Array.isArray(rawQc.enabledIds)
      ? Array.from(new Set(rawQc.enabledIds.map(String).filter(Boolean)))
      : def.quickControls.enabledIds.slice();
    const customTiles = Array.isArray(rawQc.customTiles)
      ? rawQc.customTiles
        .filter((t) => t && typeof t === "object" && t.id && t.label && t.command)
        .map((t) => ({
          id: String(t.id),
          label: String(t.label).trim().slice(0, 24),
          command: String(t.command).trim().slice(0, 160),
        }))
      : [];
    merged.quickControls = {
      cols: colsVal,
      enabledIds,
      customTiles,
      v050Seeded: Boolean(rawQc.v050Seeded),
      customized: Boolean(rawQc.customized),
    };
    const rawAliases = (merged.audioAppAliases && typeof merged.audioAppAliases === "object" && !Array.isArray(merged.audioAppAliases))
      ? merged.audioAppAliases
      : {};
    const cleanAliases = {};
    Object.keys(rawAliases).forEach((k) => {
      const val = String(rawAliases[k] || "").trim().slice(0, 48);
      if (k && val) cleanAliases[String(k)] = val;
    });
    merged.audioAppAliases = cleanAliases;
    if (!merged.typography || typeof merged.typography !== "object") merged.typography = def.typography;
    const rawGb = Number(merged.typography.glassBlur);
    const gbCustomized = Boolean(raw && raw.typography && raw.typography.glassBlurCustomized);
    merged.typography.glassBlurCustomized = gbCustomized;
    if (!gbCustomized && raw && raw.typography && raw.typography.glassBlur === 22) {
      merged.typography.glassBlur = 0;
    } else {
      merged.typography.glassBlur = Number.isFinite(rawGb) ? Math.max(0, Math.min(12, Math.round(rawGb))) : 0;
    }
    return merged;
  }

  function isEmulatorItem(item) {
    if (!item) return false;
    if (item.source === "Emulator") return true;
    return /\b(retroarch|pcsx2|dolphin|rpcs3|ppsspp|yuzu|ryujinx|cemu|citra|duckstation|xemu|mame|es-de|snes9x|scummvm)\b/i.test(item.title || "");
  }

  function isStreamingItem(item) {
    if (!item || item.id === "__add" || item.id === "empty") return false;
    if (item.source === "Streaming") return true;
    const hay = `${item.title || ""} ${item.path || ""} ${item._uri || ""} ${item.id || ""}`;
    return /\b(netflix|plex|youtube|vacuumtube|soundtv|twitch|hulu|disney\+?|prime\s*video|spotify|kodi|jellyfin|stremio|crunchyroll|moonlight|xbox\s*cloud|xbox\s*game\s*pass|geforce\s*now|amazon\s*luna|ps\s*remote|chiaki|steam\s*link|apple\s*tv|peacock|paramount|tubi|pluto\s*tv)\b/i.test(hay);
  }

  const ASSIGNABLE_BUILTIN_TABS = ["games", "apps", "streaming", "non_steam", "emulators", "steam", "gog", "epic"];

  function getDefaultItemTabs(item) {
    if (!item || item.id === "__add" || item.id === "empty") return [];
    const tabs = [];
    const stream = isStreamingItem(item);
    if (item.type === "game") tabs.push("games");
    if (item.type === "app" && !stream) tabs.push("apps");
    if (stream) tabs.push("streaming");
    const emu = isEmulatorItem(item);
    if (emu) tabs.push("emulators");
    if (!["Steam", "GOG", "Epic"].includes(item.source) && !emu) tabs.push("non_steam");
    if (item.source === "Steam") tabs.push("steam");
    if (item.source === "GOG") tabs.push("gog");
    if (item.source === "Epic") tabs.push("epic");
    return tabs;
  }

  function getItemTabAssignments(item, ui) {
    if (!item || item.id === "__add" || item.id === "empty") return [];
    const map = ui && ui.tabAssignments && typeof ui.tabAssignments === "object" ? ui.tabAssignments : null;
    const explicit = map && Array.isArray(map[item.id]) ? map[item.id] : null;
    const builtin = explicit
      ? explicit.filter((id) => ASSIGNABLE_BUILTIN_TABS.includes(id))
      : getDefaultItemTabs(item);
    const custom = (ui && Array.isArray(ui.customTabs))
      ? ui.customTabs.filter((ct) => ct && Array.isArray(ct.itemIds) && ct.itemIds.includes(item.id)).map((ct) => ct.id)
      : [];
    return Array.from(new Set(builtin.concat(custom)));
  }

  function getOrderedTopTabs(ui) {
    const custom = (ui && Array.isArray(ui.customTabs))
      ? ui.customTabs
        .filter((t) => t && t.id && t.label)
        .map((t) => ({ id: String(t.id), label: String(t.label), custom: true, itemIds: Array.isArray(t.itemIds) ? t.itemIds : [] }))
      : [];
    const all = BUILTIN_TOP_TABS.concat(custom);
    const byId = new Map(all.map((t) => [t.id, t]));
    const hiddenSet = new Set(ui && Array.isArray(ui.topTabsHidden) ? ui.topTabsHidden : []);
    const orderedAll = [];
    const seen = new Set();
    const savedOrder = ui && Array.isArray(ui.topTabsOrder) ? ui.topTabsOrder : [];
    savedOrder.forEach((id) => {
      const t = byId.get(id);
      if (t && !seen.has(id)) {
        orderedAll.push(t);
        seen.add(id);
      }
    });
    all.forEach((t) => {
      if (!seen.has(t.id)) {
        orderedAll.push(t);
        seen.add(t.id);
      }
    });
    const visible = orderedAll.filter((t) => !hiddenSet.has(t.id));
    const hidden = orderedAll.filter((t) => hiddenSet.has(t.id));
    return {
      orderedAll,
      visible: visible.length ? visible : [orderedAll[0]],
      hidden,
    };
  }

  function shiftTopTabOrder(ui, tabId, delta) {
    if (!ui || !tabId) return { moved: false, topTabsOrder: [] };
    const { visible, hidden } = getOrderedTopTabs(ui);
    const visIds = visible.map((t) => t.id);
    const hidIds = hidden.map((t) => t.id);
    const idx = visIds.indexOf(tabId);
    const targetIdx = idx + (delta < 0 ? -1 : 1);
    if (idx < 0 || targetIdx < 0 || targetIdx >= visIds.length) {
      return { moved: false, topTabsOrder: visIds.concat(hidIds) };
    }
    const nextVis = visIds.slice();
    const tmp = nextVis[idx];
    nextVis[idx] = nextVis[targetIdx];
    nextVis[targetIdx] = tmp;
    ui.topTabsOrder = nextVis.concat(hidIds);
    return { moved: true, topTabsOrder: ui.topTabsOrder.slice() };
  }

  function moveTopTabToTarget(ui, tabId, targetId) {
    if (!ui || !tabId || !targetId || tabId === targetId) return { moved: false, newIdx: -1, topTabsOrder: [] };
    const { visible, hidden } = getOrderedTopTabs(ui);
    const visIds = visible.map((t) => t.id);
    const hidIds = hidden.map((t) => t.id);
    const srcIdx = visIds.indexOf(tabId);
    const dstIdx = visIds.indexOf(targetId);
    if (srcIdx < 0 || dstIdx < 0 || srcIdx === dstIdx) {
      return { moved: false, newIdx: srcIdx, topTabsOrder: visIds.concat(hidIds) };
    }
    const nextVis = visIds.slice();
    const [movedItem] = nextVis.splice(srcIdx, 1);
    nextVis.splice(dstIdx, 0, movedItem);
    ui.topTabsOrder = nextVis.concat(hidIds);
    return { moved: true, newIdx: dstIdx, topTabsOrder: ui.topTabsOrder.slice() };
  }

  function itemMatchesFilter(item, filter, topTab, favs, ui) {
    const customTab = (ui && Array.isArray(ui.customTabs))
      ? ui.customTabs.find((t) => t && t.id === topTab)
      : null;
    if (customTab) {
      if (item.id === "__add") return false;
      if (!Array.isArray(customTab.itemIds) || !customTab.itemIds.includes(item.id)) return false;
    } else if (topTab === "recent" || topTab === "all") {
      if (topTab === "recent" && ui && ui.hideFavoritesInRecent && (favs || []).includes(item.id)) {
        return false;
      }
    } else if (topTab === "favorites") {
      if (!(favs || []).includes(item.id)) return false;
    } else if (ASSIGNABLE_BUILTIN_TABS.includes(topTab)) {
      const map = ui && ui.tabAssignments && typeof ui.tabAssignments === "object" ? ui.tabAssignments : null;
      const explicit = map && Array.isArray(map[item.id]) ? map[item.id] : null;
      if (explicit) {
        if (!explicit.includes(topTab)) return false;
      } else {
        if (topTab === "games" && item.type !== "game") return false;
        if (topTab === "apps" && (item.type !== "app" || isStreamingItem(item))) return false;
        if (topTab === "streaming" && !isStreamingItem(item)) return false;
        if (topTab === "non_steam") {
          if (item.id === "__add") return false;
          if (["Steam", "GOG", "Epic"].includes(item.source) || isEmulatorItem(item)) return false;
        }
        if (topTab === "emulators" && !isEmulatorItem(item)) return false;
        if (topTab === "steam" && item.source !== "Steam") return false;
        if (topTab === "gog" && item.source !== "GOG") return false;
        if (topTab === "epic" && item.source !== "Epic") return false;
      }
    }

    if (filter === "all_with_add") return true;
    if (filter === "all") return item.id !== "__add";
    if (filter === "games") return item.type === "game";
    if (filter === "apps") return item.type === "app" && item.id !== "__add";
    if (filter === "steam") return item.source === "Steam";
    if (filter === "gog_nonsteam") return item.source === "GOG" || item.source === "Non-Steam";
    if (filter === "emulator") return isEmulatorItem(item);
    if (filter === "added") return item.source === "Added" || item.id === "__add";
    if (filter === "favorites") return (favs || []).includes(item.id);
    return false;
  }

  function resolveRowItems(row, allItems, topTab, ui) {
    const map = new Map(allItems.map((it) => [it.id, it]));
    let list = [];
    const favIds = (ui && Array.isArray(ui.favs)) ? ui.favs : [];
    const recentIds = (ui && Array.isArray(ui.recentLaunchedIds)) ? ui.recentLaunchedIds : [];
    const isMainRow = row.id === "row-main" || row.builtin;

    if (row.filter === "manual") {
      (row.itemIds || []).forEach((id) => {
        const it = map.get(id);
        if (it && !list.some((x) => x.id === it.id) && itemMatchesFilter(it, "all", topTab, favIds, ui)) list.push(it);
      });
    } else {
      allItems.forEach((it) => {
        if (itemMatchesFilter(it, row.filter, topTab, favIds, ui)) list.push(it);
      });
      (row.itemIds || []).forEach((id) => {
        const it = map.get(id);
        if (it && !list.some((x) => x.id === it.id) && itemMatchesFilter(it, "all", topTab, favIds, ui)) {
          list.push(it);
        }
      });
    }

    const order = ui && ui.cardOrder && Array.isArray(ui.cardOrder[row.id]) ? ui.cardOrder[row.id] : null;
    const orderRank = order && order.length ? new Map(order.map((id, idx) => [id, idx])) : null;
    const favRank = new Map(favIds.map((id, idx) => [id, idx]));
    const recRank = new Map(recentIds.map((id, idx) => [id, idx]));
    const validSorts = new Set(["recent", "alphabetical", "date_added", "size_on_disk"]);
    const rawTabSort = (topTab !== "recent" && ui && ui.tabSort && typeof ui.tabSort === "object")
      ? String(ui.tabSort[topTab] || "")
      : "";
    const activeTabSort = validSorts.has(rawTabSort) ? rawTabSort : "";

    list.sort((a, b) => {
      if (activeTabSort) {
        if (activeTabSort === "recent") {
          const ra = recRank.has(a.id) ? recRank.get(a.id) : 99999;
          const rb = recRank.has(b.id) ? recRank.get(b.id) : 99999;
          if (ra !== rb) return ra - rb;
          return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" });
        }
        if (activeTabSort === "alphabetical") {
          return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" });
        }
        if (activeTabSort === "date_added") {
          const da = Number(a.dateAdded) || 0;
          const db = Number(b.dateAdded) || 0;
          if (da !== db) return db - da;
          return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" });
        }
        if (activeTabSort === "size_on_disk") {
          const sa = Number(a.sizeBytes) || 0;
          const sb = Number(b.sizeBytes) || 0;
          if (sa !== sb) return sb - sa;
          return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" });
        }
      }

      if (isMainRow) {
        const aFav = favIds.includes(a.id);
        const bFav = favIds.includes(b.id);
        if (aFav && !bFav) return -1;
        if (!aFav && bFav) return 1;
        if (aFav && bFav) {
          const oa = orderRank && orderRank.has(a.id) ? orderRank.get(a.id) : 99999;
          const ob = orderRank && orderRank.has(b.id) ? orderRank.get(b.id) : 99999;
          if (oa !== ob) return oa - ob;
          return (favRank.get(a.id) ?? 99999) - (favRank.get(b.id) ?? 99999);
        }
      }

      if (topTab === "recent" || topTab === "all") {
        const ra = recRank.has(a.id) ? recRank.get(a.id) : 99999;
        const rb = recRank.has(b.id) ? recRank.get(b.id) : 99999;
        if (ra !== rb) return ra - rb;
      }

      if (orderRank) {
        const ra = orderRank.has(a.id) ? orderRank.get(a.id) : 99999;
        const rb = orderRank.has(b.id) ? orderRank.get(b.id) : 99999;
        if (ra !== rb) return ra - rb;
      }
      return 0;
    });
    const addIdx = list.findIndex((x) => x.id === "__add");
    let addItem = null;
    if (addIdx >= 0) {
      addItem = list.splice(addIdx, 1)[0];
    }
    if (addItem) {
      list.push(addItem);
    }

    const cap = ui && ui.layout && typeof ui.layout.maxVisibleCards === "number" ? Math.floor(ui.layout.maxVisibleCards) : 0;
    if (cap > 0 && list.length > cap) {
      if (addItem) {
        const regular = list.filter((x) => x.id !== "__add").slice(0, Math.max(1, cap - 1));
        list = regular.concat([addItem]);
      } else {
        list = list.slice(0, cap);
      }
    }

    return list;
  }

  class UndoHistory {
    constructor(maxDepth) {
      this.maxDepth = maxDepth || 40;
      this.past = [];
      this.future = [];
    }
    push(snapshot) {
      const serialized = JSON.stringify(snapshot);
      if (this.past.length && this.past[this.past.length - 1] === serialized) return;
      this.past.push(serialized);
      if (this.past.length > this.maxDepth) this.past.shift();
      this.future = [];
    }
    canUndo() { return this.past.length > 0; }
    canRedo() { return this.future.length > 0; }
    undo(currentSnapshot) {
      if (!this.past.length) return null;
      this.future.push(JSON.stringify(currentSnapshot));
      return JSON.parse(this.past.pop());
    }
    redo(currentSnapshot) {
      if (!this.future.length) return null;
      this.past.push(JSON.stringify(currentSnapshot));
      return JSON.parse(this.future.pop());
    }
    clear() {
      this.past = [];
      this.future = [];
    }
  }

  const SPATIAL_SCROLL_SELECTORS = ".gd-fm-list, .gd-sgdb-assets, .gd-sgdb-list, .gd-music-list, .scanner-results, .jingles-list, .sf-catalog-list, .prep-art-grid, .prep-music-list, .prep-gd-opt-body, .add-dir-list, .custom-tab-items, .sf-body-full, .guide-body, .ct-pane, .settings-rows";

  function findSpatialTargetIndex(rects, currentIndex, direction, scrollGroups) {
    if (!rects || !rects.length) return -1;
    const cur = rects[currentIndex];
    if (!cur) return 0;

    const cx = cur.left + cur.width / 2;
    const cy = cur.top + cur.height / 2;
    const curGroup = scrollGroups && scrollGroups[currentIndex] ? String(scrollGroups[currentIndex]) : "";

    const intervalDist = (a0, a1, b0, b1) => {
      if (a1 < b0) return b0 - a1;
      if (b1 < a0) return a0 - b1;
      return 0;
    };

    let bestIdx = -1;
    let bestScore = Infinity;

    if (direction === "left" || direction === "right") {
      const dirSign = direction === "right" ? 1 : -1;
      let bestSameBandIdx = -1;
      let bestSameBandScore = Infinity;

      for (let i = 0; i < rects.length; i++) {
        if (i === currentIndex) continue;
        const r = rects[i];
        if (!r || (r.width <= 0 && r.height <= 0)) continue;
        const rx = r.left + r.width / 2;
        const ry = r.top + r.height / 2;
        if ((rx - cx) * dirSign <= 6) continue;

        const vertGap = intervalDist(cur.top, cur.bottom, r.top, r.bottom);
        const edgeGap = direction === "right" ? Math.max(0, r.left - cur.right) : Math.max(0, cur.left - r.right);
        const score = edgeGap + Math.abs(rx - cx) * 0.15 + Math.abs(ry - cy) * 0.5 + vertGap * 8;

        if (vertGap <= 10) {
          if (score < bestSameBandScore) {
            bestSameBandScore = score;
            bestSameBandIdx = i;
          }
        } else if (vertGap <= Math.max(32, cur.height * 0.85)) {
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
      }
      if (bestSameBandIdx >= 0) return bestSameBandIdx;
      return bestIdx >= 0 ? bestIdx : currentIndex;
    }

    const candidates = [];
    for (let i = 0; i < rects.length; i++) {
      if (i === currentIndex) continue;
      const r = rects[i];
      if (!r || (r.width <= 0 && r.height <= 0)) continue;
      const rx = r.left + r.width / 2;
      const ry = r.top + r.height / 2;
      const minDeltaY = Math.max(6, Math.min(cur.height, r.height) * 0.25);
      const sameGroup = Boolean(curGroup && scrollGroups && scrollGroups[i] === curGroup);

      if (direction === "down" && ry - cy > minDeltaY) {
        candidates.push({ i, r, rx, ry, sameGroup });
      } else if (direction === "up" && cy - ry > minDeltaY) {
        candidates.push({ i, r, rx, ry, sameGroup });
      }
    }
    if (!candidates.length) return currentIndex;

    const samePool = curGroup ? candidates.filter((c) => c.sameGroup) : [];
    const pool = samePool.length ? samePool : candidates;

    const anchorEdge = direction === "down"
      ? Math.min(...pool.map((c) => c.r.top))
      : Math.max(...pool.map((c) => c.r.bottom));

    const nearestBand = pool.filter((c) => (
      direction === "down" ? c.r.top <= anchorEdge + 34 : c.r.bottom >= anchorEdge - 34
    ));
    const finalPool = nearestBand.length ? nearestBand : pool;

    if (cur.width >= 180) {
      const overlapping = finalPool.filter((c) => intervalDist(cur.left, cur.right, c.r.left, c.r.right) <= 4);
      if (overlapping.length > 1) {
        overlapping.sort((a, b) => a.r.left - b.r.left);
        return overlapping[0].i;
      }
    }

    for (const c of finalPool) {
      const edgeGap = direction === "down" ? Math.max(0, c.r.top - cur.bottom) : Math.max(0, cur.top - c.r.bottom);
      const horizOverlapDist = intervalDist(cur.left, cur.right, c.r.left, c.r.right);
      const score = horizOverlapDist * 2.4 + Math.abs(c.rx - cx) * 0.45 + edgeGap * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = c.i;
      }
    }

    return bestIdx >= 0 ? bestIdx : currentIndex;
  }

  function findSpatialElementIndex(elements, currentIndex, direction) {
    if (!elements || !elements.length) return -1;
    const scrollContainers = [];
    const scrollGroups = elements.map((el) => {
      const box = el && typeof el.closest === "function" ? el.closest(SPATIAL_SCROLL_SELECTORS) : null;
      if (!box) return "";
      let idx = scrollContainers.indexOf(box);
      if (idx < 0) {
        idx = scrollContainers.length;
        scrollContainers.push(box);
      }
      return "sc-" + idx;
    });
    const rects = elements.map((el) => {
      if (!el || typeof el.getBoundingClientRect !== "function") {
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      }
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    });
    return findSpatialTargetIndex(rects, currentIndex, direction, scrollGroups);
  }

  function shouldBlockSettingsHorizontal(options) {
    if (!options || !options.inSettings) return false;
    if (options.verticalActive) return true;
    if (options.now < options.verticalLockUntil) return true;
    const ax = Math.abs(Number(options.lx) || 0);
    const ay = Math.abs(Number(options.ly) || 0);
    if (ay > 0.34 && ay >= ax * 1.1) return true;
    return false;
  }

  window.LauncherState = {
    DEFAULT_ROWS,
    DEFAULT_HUD,
    BUILTIN_TOP_TABS,
    defaultUiConfig,
    normalizeUiConfig,
    resolveRowItems,
    isEmulatorItem,
    isStreamingItem,
    getDefaultItemTabs,
    getItemTabAssignments,
    getOrderedTopTabs,
    shiftTopTabOrder,
    moveTopTabToTarget,
    UndoHistory,
    findSpatialTargetIndex,
    findSpatialElementIndex,
    shouldBlockSettingsHorizontal,
  };
})();
