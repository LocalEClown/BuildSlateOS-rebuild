/* Winhanced-style Game Details, Game Options, Animated Art & Filters, Theme Music Picker */
(function () {
  const $ = (s, r = document) => r.querySelector(s);

  const ICONS = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starFilled: '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 01-1.11 1.79l-1.78.9A2 2 0 005 15.24V16a1 1 0 001 1h12a1 1 0 001-1v-.76a2 2 0 00-1.11-1.79l-1.78-.9A2 2 0 0115 10.76V7a1 1 0 011-1 2 2 0 000-4H8a2 2 0 000 4 1 1 0 011 1z"/></svg>',
    pinFilled: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 3a2 2 0 010 4v3.76a2 2 0 001.11 1.79l1.78.9A2 2 0 0120 15.24V16a1 1 0 01-1 1h-6v5h-2v-5H5a1 1 0 01-1-1v-.76a2 2 0 011.11-1.79l1.78-.9A2 2 0 008 10.76V7a2 2 0 010-4h8z"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    speakerOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 010 7.07"/><path d="M19.07 4.93a10 10 0 010 14.14"/></svg>',
    speakerOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M23 9l-6 6M17 9l6 6"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M18.36 6.64a9 9 0 11-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>',
  };

  function isWebappShortcut(it) {
    return Boolean(it && (it.runner === "webapp" || it.launchUrl));
  }

  function canUninstallItem(it) {
    if (!it || it.id === "__add" || it.id === "empty") return false;
    if (it.id === "luna-hub" || it.id === "xboxgp-cloud") return false;
    if (isWebappShortcut(it)) return true;
    return it.installed !== false || Boolean(it.added);
  }

  function triggerUninstallItem(it, triggerBtn) {
    if (!it) return;
    const isWebapp = isWebappShortcut(it);
    const doUninstall = async (deleteSavesAndProton = false) => {
      if (triggerBtn) triggerBtn.disabled = true;
      try {
        const r = await fetch("/api/storefronts/uninstall", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: it.id,
            title: it.title || "",
            appid: it.appid || 0,
            runner: it.runner || "",
            launchUrl: it.launchUrl || "",
            source: it.source || "",
            path: it.path || "",
            argv: Array.isArray(it._argv) ? it._argv : (Array.isArray(it.argv) ? it.argv : []),
            flatpakId: it.flatpakId || "",
            deleteSavesAndProton: Boolean(deleteSavesAndProton),
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          close();
          await ctx.reloadLibrary(null);
          ctx.toast(j.message || ((isWebapp ? "Removed " : "Uninstalled ") + it.title));
        } else {
          ctx.toast(j.error || ((isWebapp ? "Could not remove " : "Could not uninstall ") + it.title));
          if (triggerBtn) triggerBtn.disabled = false;
        }
      } catch (e) {
        ctx.toast(isWebapp ? "Remove request failed" : "Uninstall request failed");
        if (triggerBtn) triggerBtn.disabled = false;
      }
    };
    if (typeof ctx.confirmAction === "function") {
      if (isWebapp) {
        ctx.confirmAction({
          title: "Remove " + it.title + "?",
          body: "This will remove " + it.title + " from your BuildSlateDE library.",
          confirmLabel: "Remove",
          onConfirm: () => doUninstall(false),
        });
      } else {
        ctx.confirmAction({
          title: "Uninstall " + it.title + "?",
          body: "This will permanently uninstall " + it.title + " from your PC. Your saves and Proton / Wine data are kept unless you check the box below.",
          confirmLabel: "Uninstall",
          checkboxLabel: "Also delete saves, app data & Proton / Wine prefix data",
          checkboxDefault: false,
          onConfirm: (checked) => doUninstall(Boolean(checked)),
        });
      }
    } else {
      doUninstall(false);
    }
  }

  const SGDB_SIZE_OPTIONS = {
    grid: [
      ["all", "All sizes"],
      ["600x900", "600×900 (Portrait)"],
      ["660x930", "660×930"],
      ["342x482", "342×482"],
      ["920x430", "920×430 (Wide)"],
      ["460x215", "460×215"],
      ["square", "Square (1:1)"],
    ],
    hero: [
      ["all", "All sizes"],
      ["1920x620", "1920×620"],
      ["3840x1240", "3840×1240"],
      ["1600x650", "1600×650"],
    ],
    logo: [
      ["all", "All sizes"],
      ["wide", "Wide"],
      ["square", "Square"],
    ],
  };

  let ctx = null;
  let animCleanupTimer = null;
  let closeTimer = null;
  let taskPollTimer = null;
  let activeSheetAnim = null;
  let activeModalAnim = null;
  let state = {
    open: false,
    item: null,
    info: null,
    loadingInfo: false,
    isRunning: false,
    runningTaskPid: 0,
    runningScopeUnit: "",
    runningSharedWarning: "",
    view: "overview", // "overview" | "options" | "sgdb"
    optionsTab: "artwork", // "general" | "artwork" | "music" | "manage"
    sgdbKind: "grid", // "grid" | "hero" | "logo"
    sgdbStep: "games", // "games" | "assets"
    sgdbQuery: "",
    sgdbAnimFilter: "all", // "all" | "animated" | "static"
    sgdbSizeFilter: "all",
    sgdbMatches: [],
    sgdbMatchIdx: 0,
    sgdbSelectedGame: null,
    sgdbAssets: [],
    sgdbAssetIdx: 0,
    sgdbLoading: false,
    sgdbError: "",
    musicQuery: "",
    musicSource: "all",
    musicCandidates: [],
    musicSearching: false,
    musicPreviewUrl: "",
    musicTrimOpen: false,
    fixMatchOpen: false,
    fixMatchQuery: "",
    fixMatchResults: [],
    fixMatchFilter: "all", // "all" | "sgdb" | "steam"
    fixMatchLoading: false,
    fixMatchError: "",
    customArtOpen: false,
    customArtTab: "image", // "image" | "text"
    customArtKind: "grid", // "grid" (600x900) | "hero" (1920x620) | "logo" (800x350)
    customArtBgPreset: "slate",
    customArtFit: "cover", // "cover" | "contain" | "stretch"
    customArtZoom: 1.0,
    customArtScaleX: 1.0,
    customArtScaleY: 1.0,
    customArtOffsetX: 0,
    customArtOffsetY: 0,
    customArtRepeatMode: "off", // "off" | "grid" | "stagger"
    customArtRepeatGap: 48,
    customArtFileName: "",
    customArtImageObj: null,
    customArtSaving: false,
    customArtIconsOpen: false,
    customArtText: "",
    customArtTextFont: "Outfit",
    customArtTextColor: "#ffffff",
    customArtTextWeight: "700",
    customArtTextSize: 64,
    customArtTextVAlign: "center", // "top" | "center" | "bottom"
    customArtTextHAlign: "center", // "left" | "center" | "right"
    customArtTextDropShadow: true,
    originRect: null,
    focusIdx: 0,
    suspended: false,
    protonTools: [],
    protonLoaded: false,
    protonOverrides: {},
    protonPickerOpen: false,
  };

  const CUSTOM_ART_FONTS = [
    { id: "Outfit", label: "Outfit", family: '"Outfit", sans-serif' },
    { id: "Plus Jakarta Sans", label: "Jakarta", family: '"Plus Jakarta Sans", sans-serif' },
    { id: "Barlow Condensed", label: "Condensed", family: '"Barlow Condensed", sans-serif' },
    { id: "Anton", label: "Anton", family: '"Anton", Impact, sans-serif' },
    { id: "Playfair Display", label: "Serif", family: '"Playfair Display", Georgia, serif' },
    { id: "JetBrains Mono", label: "Mono", family: '"JetBrains Mono", monospace' },
  ];

  const CUSTOM_ART_TEXT_COLORS = [
    "#ffffff", "#f8fafc", "#cbd5e1", "#0f172a",
    "#38bdf8", "#6ee7ff", "#a78bfa", "#f472b6",
    "#fb7185", "#f97316", "#facc15", "#4ade80",
  ];

  const BASIC_LINUX_ICONS = [
    {
      id: "terminal",
      label: "Terminal",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="20" y="34" width="216" height="188" rx="28" fill="#1e293b" stroke="#38bdf8" stroke-width="10"/><path d="M68 92l44 36-44 36" fill="none" stroke="#38bdf8" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><line x1="126" y1="164" x2="188" y2="164" stroke="#e2e8f0" stroke-width="16" stroke-linecap="round"/></svg>',
    },
    {
      id: "gamepad",
      label: "Gamepad",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="M56 76h144c26 0 42 22 44 50l4 44c2 22-14 38-34 38-14 0-24-8-34-22l-14-18H90l-14 18c-10 14-20 22-34 22-20 0-36-16-34-38l4-44c2-28 18-50 44-50z" fill="#312e81" stroke="#a5b4fc" stroke-width="10"/><path d="M84 104v44M62 126h44" stroke="#f8fafc" stroke-width="14" stroke-linecap="round"/><circle cx="174" cy="112" r="10" fill="#38bdf8"/><circle cx="196" cy="134" r="10" fill="#f472b6"/><circle cx="152" cy="134" r="10" fill="#4ade80"/><circle cx="174" cy="156" r="10" fill="#facc15"/></svg>',
    },
    {
      id: "retro",
      label: "Arcade Stick",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="34" y="148" width="188" height="68" rx="18" fill="#18181b" stroke="#f59e0b" stroke-width="10"/><rect x="116" y="76" width="24" height="74" rx="8" fill="#cbd5e1"/><circle cx="128" cy="60" r="30" fill="#ef4444" stroke="#fecaca" stroke-width="6"/><rect x="64" y="172" width="38" height="20" rx="6" fill="#f59e0b"/><circle cx="178" cy="182" r="12" fill="#38bdf8"/></svg>',
    },
    {
      id: "media",
      label: "Streaming Play",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><circle cx="128" cy="128" r="98" fill="#7f1d1d" stroke="#f87171" stroke-width="10"/><polygon points="104,80 184,128 104,176" fill="#ffffff"/></svg>',
    },
    {
      id: "tv",
      label: "Display / TV",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="24" y="44" width="208" height="136" rx="20" fill="#0f172a" stroke="#60a5fa" stroke-width="10"/><polygon points="108,88 164,112 108,136" fill="#60a5fa"/><line x1="88" y1="208" x2="168" y2="208" stroke="#94a3b8" stroke-width="14" stroke-linecap="round"/><line x1="128" y1="180" x2="128" y2="208" stroke="#94a3b8" stroke-width="14"/></svg>',
    },
    {
      id: "music",
      label: "Audio Player",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><circle cx="128" cy="128" r="96" fill="#064e3b" stroke="#34d399" stroke-width="10"/><path d="M108 164V74l72-16v90" fill="none" stroke="#ecfdf5" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/><circle cx="88" cy="166" r="22" fill="#34d399"/><circle cx="160" cy="150" r="22" fill="#34d399"/></svg>',
    },
    {
      id: "globe",
      label: "Web App",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><circle cx="128" cy="128" r="94" fill="#0c4a6e" stroke="#38bdf8" stroke-width="10"/><ellipse cx="128" cy="128" rx="46" ry="94" fill="none" stroke="#bae6fd" stroke-width="8"/><line x1="34" y1="128" x2="222" y2="128" stroke="#bae6fd" stroke-width="8"/><line x1="48" y1="84" x2="208" y2="84" stroke="#bae6fd" stroke-width="7"/><line x1="48" y1="172" x2="208" y2="172" stroke="#bae6fd" stroke-width="7"/></svg>',
    },
    {
      id: "flatpak",
      label: "Linux Package",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><polygon points="128,28 218,78 218,178 128,228 38,178 38,78" fill="#1e3a8a" stroke="#93c5fd" stroke-width="10" stroke-linejoin="round"/><polyline points="38,78 128,128 218,78" fill="none" stroke="#93c5fd" stroke-width="10"/><line x1="128" y1="128" x2="128" y2="228" stroke="#93c5fd" stroke-width="10"/></svg>',
    },
    {
      id: "wine",
      label: "Proton / Wine",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="M74 38h108v42c0 34-22 60-54 60s-54-26-54-60V38z" fill="#881337" stroke="#fda4af" stroke-width="10" stroke-linejoin="round"/><line x1="128" y1="140" x2="128" y2="212" stroke="#fda4af" stroke-width="12"/><line x1="86" y1="214" x2="170" y2="214" stroke="#fda4af" stroke-width="12" stroke-linecap="round"/></svg>',
    },
    {
      id: "folder",
      label: "Files / Folder",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="M26 68c0-12 10-22 22-22h54l22 24h84c12 0 22 10 22 22v100c0 12-10 22-22 22H48c-12 0-22-10-22-22V68z" fill="#0369a1" stroke="#7dd3fc" stroke-width="10" stroke-linejoin="round"/></svg>',
    },
    {
      id: "gear",
      label: "Utility Gear",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><circle cx="128" cy="128" r="82" fill="#1e293b" stroke="#94a3b8" stroke-width="16" stroke-dasharray="28 16"/><circle cx="128" cy="128" r="46" fill="#0f172a" stroke="#e2e8f0" stroke-width="12"/><circle cx="128" cy="128" r="18" fill="#38bdf8"/></svg>',
    },
    {
      id: "code",
      label: "Script / Binary",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="28" y="36" width="200" height="184" rx="24" fill="#111827" stroke="#a78bfa" stroke-width="10"/><path d="M96 96l-36 32 36 32M160 96l36 32-36 32M138 82l-20 92" fill="none" stroke="#c4b5fd" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    },
    {
      id: "penguin",
      label: "Linux Tux",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><ellipse cx="128" cy="138" rx="68" ry="82" fill="#0f172a" stroke="#cbd5e1" stroke-width="8"/><ellipse cx="128" cy="152" rx="44" ry="58" fill="#f8fafc"/><circle cx="106" cy="96" r="10" fill="#ffffff"/><circle cx="150" cy="96" r="10" fill="#ffffff"/><circle cx="106" cy="96" r="5" fill="#0f172a"/><circle cx="150" cy="96" r="5" fill="#0f172a"/><polygon points="112,112 144,112 128,132" fill="#f59e0b"/><ellipse cx="92" cy="216" rx="22" ry="12" fill="#f59e0b"/><ellipse cx="164" cy="216" rx="22" ry="12" fill="#f59e0b"/></svg>',
    },
    {
      id: "chip",
      label: "Emulator Core",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="56" y="56" width="144" height="144" rx="20" fill="#1e293b" stroke="#2dd4bf" stroke-width="10"/><rect x="92" y="92" width="72" height="72" rx="10" fill="#0f766e" stroke="#99f6e4" stroke-width="6"/><path d="M88 32v24M128 32v24M168 32v24M88 200v24M128 200v24M168 200v24M32 88h24M32 128h24M32 168h24M200 88h24M200 128h24M200 168h24" stroke="#5eead4" stroke-width="10" stroke-linecap="round"/></svg>',
    },
  ];
  window.CouchBasicLinuxIcons = BASIC_LINUX_ICONS;

  const CUSTOM_ART_SPECS = {
    grid: { label: "Box Art", w: 600, h: 900, ratioText: "600×900 (2:3)" },
    hero: { label: "Hero Banner", w: 1920, h: 620, ratioText: "1920×620" },
    logo: { label: "Game Logo", w: 800, h: 350, ratioText: "800×350" },
  };

  const CUSTOM_ART_BG_PRESETS = [
    { id: "transparent", label: "Transparent", type: "transparent", c1: "transparent", c2: "transparent" },
    { id: "slate", label: "Deep Slate", type: "solid", c1: "#0f172a", c2: "#0f172a" },
    { id: "obsidian", label: "Obsidian", type: "solid", c1: "#09090b", c2: "#09090b" },
    { id: "ocean", label: "Deep Ocean", type: "gradient", c1: "#0c4a6e", c2: "#0f172a" },
    { id: "ember", label: "Crimson Ember", type: "gradient", c1: "#7f1d1d", c2: "#18181b" },
    { id: "emerald", label: "Emerald Dusk", type: "gradient", c1: "#064e3b", c2: "#09090b" },
    { id: "violet", label: "Royal Violet", type: "gradient", c1: "#4c1d95", c2: "#0f172a" },
    { id: "sunset", label: "Warm Sunset", type: "gradient", c1: "#9a3412", c2: "#1e1b4b" },
  ];

  function init(appCtx) {
    ctx = appCtx;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeUrl(u) {
    if (!u) return "";
    if (/^\/api\//i.test(u) || /%[0-9A-Fa-f]{2}/.test(u)) return u;
    return encodeURI(u);
  }

  function isVideoUrl(u, flag) {
    if (flag) return true;
    return /\.(webm|mp4)(\?|$)/i.test(String(u || ""));
  }

  function formatPlaytimeExact(minutes) {
    const m = Math.max(0, Math.floor(Number(minutes) || 0));
    if (m === 0) return "0m";
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return rem + "m";
    if (rem === 0) return h + "h 0m";
    return h + "h " + rem + "m";
  }

  function isOpen() {
    return state.open;
  }

  function refreshCurrentItem() {
    if (!state.item || !ctx) return;
    const latest = ctx.getItems().find((x) => x.id === state.item.id)
      || (typeof ctx.findCatalogItemById === "function" ? ctx.findCatalogItemById(state.item.id) : null);
    if (latest) {
      state.item = Object.assign({}, state.item, latest);
      if (latest.metaInfo) state.info = Object.assign({}, state.info || {}, latest.metaInfo);
      if (latest.themeMeta && Array.isArray(latest.themeMeta.candidates) && !state.musicCandidates.length) {
        state.musicCandidates = latest.themeMeta.candidates;
      }
    }
  }

  function patchOverviewMetadataDom() {
    const it = state.item;
    if (!it) return;
    const sheet = $("#gd-sheet");
    if (!sheet) return;
    const oldMeta = sheet.querySelector(".gd-overview-meta");
    if (oldMeta) {
      oldMeta.outerHTML = renderOverviewBody(it);
    }
    const oldBar = sheet.querySelector(".gd-bar");
    if (oldBar) {
      const tmp = document.createElement("div");
      tmp.innerHTML = renderActionBar(it);
      const newStats = tmp.querySelector(".gd-stats");
      const curStats = oldBar.querySelector(".gd-stats");
      if (newStats && curStats) {
        curStats.replaceWith(newStats);
      }
    }
  }

  async function fetchGameInfo(item) {
    if (!item) return;
    const prevGrid = item.grid || "";
    const prevHero = item.hero || "";
    const prevLogo = item.logo || "";
    state.loadingInfo = true;
    const descEl = $("#gd-sheet .gd-desc");
    if (descEl && !(state.info && state.info.description) && !item.description) {
      descEl.textContent = "Loading summary and online artwork details…";
    }
    try {
      const qs = new URLSearchParams({ id: item.id });
      if (item.title) qs.set("title", item.title);
      if (item.appid) qs.set("appid", String(item.appid));
      const r = await fetch("/api/game-info?" + qs.toString());
      if (r.ok) {
        const j = await r.json();
        if (state.open && state.item && state.item.id === item.id) {
          if (j.info) {
            state.info = j.info;
            if (j.info.description && !state.item.description) {
              state.item.description = j.info.description;
            }
          }
          if (j.item) {
            await ctx.reloadLibrary(item.id);
            refreshCurrentItem();
          }
        }
      }
    } catch (e) {}
    if (state.open && state.item && state.item.id === item.id) {
      state.loadingInfo = false;
      const cur = state.item;
      const artChanged = (cur.grid || "") !== prevGrid || (cur.hero || "") !== prevHero || (cur.logo || "") !== prevLogo;
      if (artChanged || state.view !== "overview") {
        if (artChanged) {
          render();
        } else {
          patchOverviewMetadataDom();
        }
      } else {
        patchOverviewMetadataDom();
      }
    }
  }

  function cancelRunningAnims() {
    clearTimeout(animCleanupTimer);
    clearTimeout(closeTimer);
    if (activeSheetAnim) {
      try { activeSheetAnim.cancel(); } catch (e) {}
      activeSheetAnim = null;
    }
    if (activeModalAnim) {
      try { activeModalAnim.cancel(); } catch (e) {}
      activeModalAnim = null;
    }
  }

  function getAnimIntensity(ui) {
    const v = Number(ui && ui.cardAnimIntensity);
    return Number.isFinite(v) ? Math.max(0.5, Math.min(1.6, v)) : 1.0;
  }

  function runOpenAnimation(originRect) {
    const modal = $("#gd-modal");
    const sheet = $("#gd-sheet");
    if (!modal || !sheet) return;
    cancelRunningAnims();

    const ui = ctx ? ctx.getUi() : {};
    const mode = (ui && ui.cardOpenAnim) || "zoom";
    const intensity = getAnimIntensity(ui);
    modal.classList.remove("anim-zoom", "anim-slide", "anim-flip", "anim-side", "anim-unfold", "anim-glow", "anim-fade", "anim-pop", "anim-none", "is-closing", "is-entering");
    sheet.style.transition = "";
    sheet.style.transform = "";
    sheet.style.opacity = "";
    sheet.style.filter = "";
    sheet.style.boxShadow = "";

    const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const effMode = prefersReduced ? "none" : mode;
    modal.classList.add("anim-" + effMode);

    if (effMode === "none" || typeof sheet.animate !== "function") return;

    const modalFadeDur = effMode === "fade" ? Math.round(680 * (0.88 + intensity * 0.18)) : 230;
    if (typeof modal.animate === "function") {
      activeModalAnim = modal.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: modalFadeDur, easing: "ease-out", fill: "none" }
      );
    }

    if (effMode === "zoom") {
      if (originRect && originRect.width > 0 && originRect.height > 0) {
        const target = sheet.getBoundingClientRect();
        if (target.width > 0 && target.height > 0) {
          const dx = (originRect.left + originRect.width / 2) - (target.left + target.width / 2);
          const dy = (originRect.top + originRect.height / 2) - (target.top + target.height / 2);
          const sx = Math.max(0.16, Math.min(0.95, originRect.width / target.width));
          const sy = Math.max(0.16, Math.min(0.95, originRect.height / target.height));
          const dur = Math.round(360 * (0.88 + intensity * 0.14));
          activeSheetAnim = sheet.animate(
            [
              { transform: `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.2 },
              { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
            ],
            { duration: dur, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
          );
          return;
        }
      }
      activeSheetAnim = sheet.animate(
        [
          { transform: `scale(${Math.max(0.55, 0.84 - (intensity - 1) * 0.12).toFixed(3)})`, opacity: 0 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: Math.round(350 * (0.88 + intensity * 0.14)), easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "slide") {
      const startY = Math.round(window.innerHeight * Math.min(1.15, 0.96 + (intensity - 1) * 0.16));
      const dur = Math.round(410 * (0.88 + intensity * 0.16));
      activeSheetAnim = sheet.animate(
        [
          { transform: `translate3d(0, ${startY}px, 0) scale(${Math.max(0.9, 0.97 - (intensity - 1) * 0.04).toFixed(3)})`, opacity: 0.15 },
          { transform: `translate3d(0, ${Math.round(-8 * intensity)}px, 0) scale(1)`, opacity: 1, offset: 0.82 },
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
        ],
        { duration: dur, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "flip") {
      const rx = Math.round(44 * Math.min(1.5, 0.8 + intensity * 0.25));
      const dur = Math.round(460 * (0.88 + intensity * 0.14));
      activeSheetAnim = sheet.animate(
        [
          { transform: `perspective(1200px) rotateX(${rx}deg) translateY(${Math.round(38 * intensity)}px) scale(0.84)`, opacity: 0 },
          { transform: "perspective(1200px) rotateX(0deg) translateY(0) scale(1)", opacity: 1 },
        ],
        { duration: dur, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "glow") {
      const accent1 = (ui && ui.accentColor) || "#38bdf8";
      const accent2 = (ui && ui.highlightColor) || "#a855f7";
      const spread = Math.round(52 * intensity);
      const ring = Math.max(2, Math.round(3 * Math.min(1.5, intensity)));
      const dur = Math.round(470 * (0.88 + intensity * 0.16));
      activeSheetAnim = sheet.animate(
        [
          {
            transform: `scale(${Math.max(0.84, 0.93 - (intensity - 1) * 0.05).toFixed(3)})`,
            opacity: 0,
            filter: `brightness(${(1.65 + (intensity - 1) * 0.35).toFixed(2)}) saturate(1.45)`,
            boxShadow: `0 0 0 ${ring}px ${accent1}, 0 0 ${spread}px ${accent1}, 0 0 ${Math.round(spread * 1.6)}px ${accent2}`,
          },
          {
            transform: "scale(1.01)",
            opacity: 1,
            filter: "brightness(1.2) saturate(1.2)",
            boxShadow: `0 0 0 2px ${accent2}, 0 0 ${Math.round(spread * 0.85)}px ${accent1}, 0 0 ${Math.round(spread * 1.25)}px ${accent2}`,
            offset: 0.45,
          },
          {
            transform: "scale(1)",
            opacity: 1,
            filter: "brightness(1) saturate(1)",
            boxShadow: "0 28px 90px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 255, 255, 0.14)",
          },
        ],
        { duration: dur, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "fade") {
      const dur = Math.round(780 * (0.88 + intensity * 0.22));
      activeSheetAnim = sheet.animate(
        [
          { opacity: 0, filter: "blur(8px)" },
          { opacity: 0.58, filter: "blur(2.5px)", offset: 0.52 },
          { opacity: 1, filter: "blur(0px)" },
        ],
        { duration: dur, easing: "cubic-bezier(0.22, 0.1, 0.25, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "pop") {
      const startScale = Math.max(0.28, 0.54 - (intensity - 1) * 0.16);
      const overScale = 1 + 0.068 * intensity;
      const underScale = 1 - 0.015 * intensity;
      const dur = Math.round(420 * (0.88 + intensity * 0.16));
      activeSheetAnim = sheet.animate(
        [
          { transform: `scale(${startScale.toFixed(3)}) translate3d(0, ${Math.round(18 * intensity)}px, 0)`, opacity: 0 },
          { transform: `scale(${overScale.toFixed(3)}) translate3d(0, -4px, 0)`, opacity: 1, offset: 0.62 },
          { transform: `scale(${underScale.toFixed(3)}) translate3d(0, 0, 0)`, opacity: 1, offset: 0.84 },
          { transform: "scale(1) translate3d(0, 0, 0)", opacity: 1 },
        ],
        { duration: dur, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "side") {
      const startX = Math.round(window.innerWidth * Math.min(1.15, 0.96 + (intensity - 1) * 0.16));
      const dur = Math.round(400 * (0.88 + intensity * 0.16));
      activeSheetAnim = sheet.animate(
        [
          { transform: `translate3d(${startX}px, 0, 0) scale(${Math.max(0.9, 0.97 - (intensity - 1) * 0.04).toFixed(3)})`, opacity: 0.15 },
          { transform: `translate3d(${Math.round(-8 * intensity)}px, 0, 0) scale(1)`, opacity: 1, offset: 0.82 },
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
        ],
        { duration: dur, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
      );
      return;
    }

    if (effMode === "unfold") {
      const target = sheet.getBoundingClientRect();
      let dx = 0;
      let dy = 0;
      let sx = 0.24;
      let sy = 0.36;
      if (originRect && originRect.width > 0 && originRect.height > 0 && target.width > 0 && target.height > 0) {
        dx = (originRect.left + originRect.width / 2) - (target.left + target.width / 2);
        dy = (originRect.top + originRect.height / 2) - (target.top + target.height / 2);
        sx = Math.max(0.16, Math.min(0.9, originRect.width / target.width));
        sy = Math.max(0.18, Math.min(0.9, originRect.height / target.height));
      }
      const persp = Math.round(1350 / Math.max(0.7, Math.min(1.3, intensity)));
      const midSx = Math.min(1, sx * (1.2 + 0.24 * intensity));
      const midSy = Math.max(0.22, sy * 0.68);
      const dur = Math.round(540 * (0.9 + intensity * 0.14));
      activeSheetAnim = sheet.animate(
        [
          { transform: `perspective(${persp}px) translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0) rotateY(180deg) rotateZ(-6deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.55 },
          { transform: `perspective(${persp}px) translate3d(${Math.round(dx * 0.4)}px, ${Math.round(dy * 0.4)}px, 40px) rotateY(90deg) rotateZ(0deg) scale(${midSx.toFixed(3)}, ${midSy.toFixed(3)})`, opacity: 0.92, offset: 0.38 },
          { transform: `perspective(${persp}px) translate3d(0, 0, 20px) rotateY(12deg) scale(1.01, ${(0.86 + (intensity - 1) * 0.04).toFixed(3)})`, opacity: 1, offset: 0.74 },
          { transform: `perspective(${persp}px) translate3d(0, 0, 0) rotateY(0deg) scale(1, 1)`, opacity: 1 },
        ],
        { duration: dur, easing: "cubic-bezier(0.18, 0.9, 0.24, 1)", fill: "none" }
      );
    }
  }

  function doesTaskMatchItem(task, it) {
    if (!task || !it) return false;
    if (task.id && it.id && String(task.id) === String(it.id)) return true;
    const tApp = Number(task.appid || 0);
    const iApp = Number(it.appid || 0);
    if (tApp > 0 && iApp > 0 && tApp === iApp) return true;
    const tTitle = String(task.title || "").trim().toLowerCase();
    const iTitle = String(it.title || "").trim().toLowerCase();
    if (tTitle && iTitle && (tTitle === iTitle || tTitle.includes(iTitle) || iTitle.includes(tTitle))) return true;
    return false;
  }

  function syncPowerButtonDom() {
    const btn = $("#gd-power-btn");
    if (!btn || !state.item) return;
    btn.classList.toggle("power-active", Boolean(state.isRunning));
    btn.classList.toggle("power-idle", !state.isRunning);
    const lbl = state.isRunning ? ("Close " + state.item.title) : (state.item.title + " is not running");
    btn.title = lbl;
    btn.setAttribute("aria-label", lbl);
  }

  async function pollRunningStatus(item) {
    if (!item || !state.open) return;
    try {
      const r = await fetch("/api/system/tasks");
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (!state.open || !state.item || state.item.id !== item.id) return;
      const tasks = (j && Array.isArray(j.tasks)) ? j.tasks : [];
      const match = tasks.find((t) => doesTaskMatchItem(t, item)) || null;
      state.isRunning = Boolean(match);
      state.runningTaskPid = match && match.pid ? Number(match.pid) : 0;
      state.runningScopeUnit = match && match.scopeUnit ? String(match.scopeUnit) : "";
      state.runningSharedWarning = match && match.sharedProfileWarning ? String(match.sharedProfileWarning) : "";
      syncPowerButtonDom();
    } catch (e) {}
  }

  async function requestCloseOrKill(it, force, triggerBtn) {
    if (!it) return;
    const run = async () => {
      if (triggerBtn) triggerBtn.disabled = true;
      try {
        const r = await fetch("/api/close-item", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: it.id,
            title: it.title,
            path: it.path || "",
            appid: it.appid || 0,
            pid: state.runningTaskPid || 0,
            scopeUnit: state.runningScopeUnit || "",
            force: Boolean(force),
            timeout: 5.0,
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          if (j.timedOut && !force) {
            ctx.toast(it.title + " is still closing — use Force Quit if it stays stuck");
            if (typeof ctx.confirmAction === "function") {
              ctx.confirmAction({
                title: "App Still Closing",
                body: `${it.title} did not close within 5 seconds.${j.sharedProfileWarning ? " " + j.sharedProfileWarning : ""}`,
                confirmLabel: "Force Quit",
                cancelLabel: "Wait (B)",
                onConfirm: () => requestCloseOrKill(it, true, triggerBtn),
              });
            }
          } else {
            const label = force ? "Force quit " : "Closed ";
            ctx.toast(j.stopped > 0 ? (label + it.title) : ("No active process found for " + it.title));
          }
        } else {
          ctx.toast((j && j.error) || ((force ? "Could not force quit " : "Could not close ") + it.title));
        }
        await pollRunningStatus(it);
      } catch (e) {
        ctx.toast(force ? "Force quit request failed" : "Close request failed");
      } finally {
        if (triggerBtn) triggerBtn.disabled = false;
      }
    };
    if (state.runningSharedWarning && typeof ctx.confirmAction === "function") {
      ctx.confirmAction({
        title: (force ? "Force Quit " : "Close ") + it.title + "?",
        body: state.runningSharedWarning,
        confirmLabel: force ? "Force Quit" : "Close",
        cancelLabel: "Cancel (B)",
        onConfirm: () => { run(); },
      });
      return;
    }
    if (state.runningSharedWarning) {
      ctx.toast(state.runningSharedWarning);
    }
    await run();
  }

  async function loadProtonTools() {
    try {
      const r = await fetch("/api/system/proton-tools");
      if (!r.ok) return;
      const j = await r.json().catch(() => null);
      if (j && j.ok && Array.isArray(j.tools)) {
        state.protonTools = j.tools;
        state.protonOverrides = (j.overrides && typeof j.overrides === "object") ? j.overrides : {};
        state.protonLoaded = true;
        if (state.open && state.view === "options" && state.optionsTab === "manage") {
          render();
        }
      }
    } catch (e) {}
  }

  async function saveProtonTool(toolId) {
    if (!state.item) return;
    const it = state.item;
    const clean = String(toolId || "auto").trim() || "auto";
    try {
      const r = await fetch("/api/item/proton", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: it.id, appid: it.appid || 0, tool: clean }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        if (clean === "auto") delete state.protonOverrides[it.id];
        else state.protonOverrides[it.id] = clean;
        it.protonTool = clean === "auto" ? "" : clean;
        state.protonPickerOpen = false;
        const found = state.protonTools.find((t) => t.id === clean);
        const lbl = found ? found.name : clean;
        ctx.toast("Compatibility layer set to " + lbl + (j.steamUpdated ? " (synced to Steam)" : ""));
        render();
        focusByKey("proton-select");
      } else {
        ctx.toast((j && j.error) || "Could not update Proton layer");
      }
    } catch (e) {
      ctx.toast("Could not update Proton layer");
    }
  }

  async function saveThemeTrim(trimStartSec, autoTrim) {
    if (!state.item) return;
    const it = state.item;
    const cleanSec = Math.round(Math.max(0, Math.min(20, Number(trimStartSec) || 0)) * 10) / 10;
    const cleanAuto = Boolean(autoTrim);
    if (!it.themeMeta || typeof it.themeMeta !== "object") {
      it.themeMeta = { status: it.music ? "ok" : "none", title: "", source: "", url: it.music || "", candidates: [] };
    }
    it.themeMeta.trimStartSec = cleanSec;
    it.themeMeta.autoTrim = cleanAuto;
    if (window.LauncherAudio && typeof window.LauncherAudio.setTrimOffset === "function") {
      window.LauncherAudio.setTrimOffset(cleanSec);
    }
    try {
      await fetch("/api/theme/trim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: it.id, trimStartSec: cleanSec, autoTrim: cleanAuto }),
      });
    } catch (e) {}
  }

  function open(item, initialView, originRect) {
    if (!item) return;
    clearTimeout(closeTimer);
    clearInterval(taskPollTimer);
    taskPollTimer = null;
    state.open = true;
    state.item = item;
    state.info = item.metaInfo ? Object.assign({}, item.metaInfo) : null;
    state.loadingInfo = false;
    state.isRunning = false;
    state.runningTaskPid = 0;
    state.view = initialView || "overview";
    state.optionsTab = "artwork";
    state.sgdbKind = "grid";
    state.sgdbStep = "games";
    state.sgdbQuery = item.title || "";
    state.sgdbAnimFilter = "all";
    state.sgdbSizeFilter = "all";
    state.sgdbMatches = [];
    state.sgdbAssets = [];
    state.sgdbMatchIdx = 0;
    state.sgdbAssetIdx = 0;
    state.sgdbSelectedGame = null;
    state.sgdbError = "";
    state.musicQuery = item.title || "";
    state.musicSource = "all";
    state.musicCandidates = (item.themeMeta && Array.isArray(item.themeMeta.candidates)) ? item.themeMeta.candidates.slice() : [];
    state.musicSearching = false;
    state.musicPreviewUrl = "";
    state.fixMatchOpen = false;
    state.fixMatchQuery = item.title || "";
    state.fixMatchResults = [];
    state.fixMatchFilter = "all";
    state.fixMatchLoading = false;
    state.fixMatchError = "";
    state.customArtOpen = false;
    state.customArtKind = "grid";
    state.customArtTab = "image";
    state.customArtBgPreset = "slate";
    state.customArtFit = "cover";
    state.customArtZoom = 1.0;
    state.customArtScaleX = 1.0;
    state.customArtScaleY = 1.0;
    state.customArtOffsetX = 0;
    state.customArtOffsetY = 0;
    state.customArtRepeatMode = "off";
    state.customArtRepeatGap = 48;
    state.customArtFileName = "";
    state.customArtImageObj = null;
    state.customArtText = "";
    state.customArtTextFont = "Outfit";
    state.customArtTextWeight = "700";
    state.customArtTextSize = 64;
    state.customArtTextColor = "#ffffff";
    state.customArtTextDropShadow = true;
    state.customArtTextHAlign = "center";
    state.customArtTextVAlign = "center";
    state.customArtSaving = false;
    state.originRect = originRect || null;
    state.focusIdx = 0;

    $("#gd-modal").classList.remove("hidden");
    render();
    runOpenAnimation(originRect);
    focusByKey(state.view === "options" ? "tab-" + state.optionsTab : "play");
    pollRunningStatus(item);
    taskPollTimer = setInterval(() => {
      if (state.open && state.item) pollRunningStatus(state.item);
    }, 3000);

    const isDemoArt = (u) => !u || /^\/demo-art\//i.test(String(u));
    const infoReady = Boolean(state.info && state.info.infoChecked);
    const sgdbDone = Boolean(state.info && state.info.sgdbChecked);
    const artMissing = !sgdbDone && (isDemoArt(item.grid) || isDemoArt(item.hero) || isDemoArt(item.logo));
    if (!infoReady || artMissing) {
      fetchGameInfo(item);
    }
    if (!state.protonLoaded) {
      loadProtonTools();
    }
  }

  function finishClose() {
    cancelRunningAnims();
    clearInterval(taskPollTimer);
    taskPollTimer = null;
    const closedId = state.item ? state.item.id : null;
    state.open = false;
    state.isRunning = false;
    state.runningTaskPid = 0;
    state.musicPreviewUrl = "";
    const modal = $("#gd-modal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("is-closing", "is-entering");
    }
    if (ctx && typeof ctx.onModalClosed === "function") {
      ctx.onModalClosed(closedId);
    }
  }

  function close() {
    if (!state.open) return;
    clearInterval(taskPollTimer);
    taskPollTimer = null;
    cancelRunningAnims();
    const modal = $("#gd-modal");
    const sheet = $("#gd-sheet");
    const ui = ctx ? ctx.getUi() : {};
    const mode = (ui && ui.cardOpenAnim) || "zoom";
    const intensity = getAnimIntensity(ui);
    const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!modal || !sheet || mode === "none" || prefersReduced || typeof sheet.animate !== "function") {
      finishClose();
      return;
    }
    state.open = false;
    modal.classList.add("is-closing");

    const dur = mode === "fade"
      ? Math.round(440 * (0.88 + intensity * 0.16))
      : Math.round(230 * (0.85 + intensity * 0.12));
    if (typeof modal.animate === "function") {
      activeModalAnim = modal.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: dur, easing: "ease-in", fill: "forwards" }
      );
    }

    const slideOutY = Math.round(window.innerHeight * 0.85);
    const sideOutX = Math.round(window.innerWidth * 0.85);
    const accent1 = (ui && ui.accentColor) || "#38bdf8";
    const exitMap = {
      slide: [{ transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 }, { transform: `translate3d(0, ${slideOutY}px, 0) scale(0.95)`, opacity: 0.1 }],
      flip: [{ transform: "perspective(1200px) rotateX(0deg) scale(1)", opacity: 1 }, { transform: "perspective(1200px) rotateX(-24deg) scale(0.88)", opacity: 0 }],
      glow: [
        { transform: "scale(1)", opacity: 1, boxShadow: `0 0 24px ${accent1}` },
        { transform: "scale(0.92)", opacity: 0, filter: "brightness(1.3)", boxShadow: `0 0 0 2px ${accent1}` },
      ],
      fade: [{ opacity: 1, filter: "blur(0px)" }, { opacity: 0, filter: "blur(5px)" }],
      pop: [{ transform: "scale(1)", opacity: 1 }, { transform: `scale(${Math.max(0.55, 0.78 - (intensity - 1) * 0.1).toFixed(3)})`, opacity: 0 }],
      side: [{ transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 }, { transform: `translate3d(${sideOutX}px, 0, 0) scale(0.95)`, opacity: 0.1 }],
      unfold: [{ transform: "perspective(1200px) rotateY(0deg) scale(1)", opacity: 1 }, { transform: "perspective(1200px) rotateY(90deg) scale(0.65, 0.45)", opacity: 0 }],
    };
    const exitFrames = exitMap[mode] || [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0.92)", opacity: 0 }];

    activeSheetAnim = sheet.animate(exitFrames, { duration: dur, easing: "ease-in", fill: "forwards" });
    closeTimer = setTimeout(finishClose, dur + 8);
  }

  function suspendHidden() {
    if (!state.open && !state.suspended) return false;
    clearTimeout(closeTimer);
    cancelRunningAnims();
    state.open = false;
    state.suspended = true;
    const modal = $("#gd-modal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("is-closing", "is-entering");
    }
    return true;
  }

  function resumeSuspended(focusKey = "") {
    if (!state.suspended || !state.item) return false;
    state.suspended = false;
    state.open = true;
    const modal = $("#gd-modal");
    if (modal) {
      modal.classList.remove("hidden", "is-closing", "is-entering");
    }
    render();
    if (focusKey) focusByKey(focusKey);
    else applyFocusRing();
    return true;
  }

  async function runSgdbSearch(query) {
    const q = String(query || state.sgdbQuery || "").trim();
    if (!q) return;
    state.sgdbQuery = q;
    state.sgdbStep = "games";
    state.sgdbLoading = true;
    state.sgdbError = "";
    state.sgdbMatches = [];
    state.sgdbMatchIdx = 0;
    render();
    try {
      const r = await fetch("/api/sgdb/search?q=" + encodeURIComponent(q));
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        state.sgdbError = j.error || "Missing session token";
      } else if (!r.ok) {
        state.sgdbError = j.error || "Could not query SteamGridDB";
      } else {
        state.sgdbMatches = Array.isArray(j.results) ? j.results : [];
      }
    } catch (e) {
      state.sgdbError = "Launcher helper offline";
    }
    state.sgdbLoading = false;
    render();
    focusByKey(state.sgdbMatches.length ? "sgdb-m-0" : "sgdb-search");
  }

  async function loadSgdbAssets(gameObj, kind) {
    if (!gameObj) return;
    state.sgdbSelectedGame = gameObj;
    const nextKind = kind || state.sgdbKind || "grid";
    if (nextKind !== state.sgdbKind) {
      state.sgdbSizeFilter = "all";
    }
    state.sgdbKind = nextKind;
    state.sgdbStep = "assets";
    state.sgdbLoading = true;
    state.sgdbError = "";
    state.sgdbAssets = [];
    state.sgdbAssetIdx = 0;
    render();
    try {
      const dims = state.sgdbSizeFilter && state.sgdbSizeFilter !== "all" ? state.sgdbSizeFilter : "";
      const url = "/api/sgdb/assets?gameId=" + encodeURIComponent(gameObj.id)
        + "&kind=" + encodeURIComponent(state.sgdbKind)
        + "&types=" + encodeURIComponent(state.sgdbAnimFilter || "all")
        + (dims ? "&dimensions=" + encodeURIComponent(dims) : "");
      const r = await fetch(url);
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        state.sgdbError = j.error || "Missing session token";
      } else if (!r.ok) {
        state.sgdbError = j.error || "Could not load artwork";
      } else {
        state.sgdbAssets = Array.isArray(j.assets) ? j.assets : [];
      }
    } catch (e) {
      state.sgdbError = "Launcher helper offline";
    }
    state.sgdbLoading = false;
    render();
    focusByKey(state.sgdbAssets.length ? "sgdb-a-0" : "sgdb-back");
  }

  async function applySgdbAsset(asset) {
    if (!asset || !state.item) return;
    const itemId = state.item.id;
    const kind = state.sgdbKind;
    ctx.toast("Downloading " + kind + " artwork…");
    try {
      const r = await fetch("/api/sgdb/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: itemId, kind, url: asset.url }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        ctx.toast(j.error || "Missing session token");
        return;
      }
      if (!r.ok) {
        ctx.toast(j.error || "Failed to apply artwork");
        return;
      }
      await ctx.reloadLibrary(itemId);
      refreshCurrentItem();
      state.view = "options";
      state.optionsTab = "artwork";
      render();
      focusByKey("sgdb-" + kind);
      ctx.toast("Updated " + kind + " from SteamGridDB");
    } catch (e) {
      ctx.toast("Launcher helper is not running");
    }
  }

  async function refetchArtwork() {
    if (!state.item) return;
    ctx.toast("Fetching SteamGridDB artwork…");
    try {
      const r = await fetch("/api/sgdb/refetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: state.item.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        ctx.toast(j.error || "Missing session token");
        return;
      }
      if (!r.ok) {
        ctx.toast(j.error || "No artwork matches found");
        return;
      }
      await ctx.reloadLibrary(state.item.id);
      refreshCurrentItem();
      render();
      ctx.toast(j.applied && j.applied.length ? "Updated: " + j.applied.join(", ") : "Artwork checked");
    } catch (e) {
      ctx.toast("Launcher helper is not running");
    }
  }

  async function resetArtwork() {
    if (!state.item) return;
    for (const k of ["grid", "hero", "logo", "video", "music"]) {
      await fetch("/api/set-item-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: state.item.id, kind: k, path: null }),
      });
    }
    await ctx.reloadLibrary(state.item.id);
    refreshCurrentItem();
    render();
    ctx.toast("Reset artwork to defaults");
  }

  function uploadLocalMedia(kind, mode, titleLabel) {
    if (!state.item) return;
    const item = state.item;
    $("#gd-modal").classList.add("hidden");
    window.FileBrowser.open({
      title: titleLabel + " — " + item.title,
      mode,
      onSelect: async (path) => {
        if (kind === "music") {
          const url = "/api/local-file?path=" + encodeURIComponent(path);
          await fetch("/api/theme/select", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: item.id, url, title: path.split("/").pop(), source: "Local File" }),
          });
        } else {
          await fetch("/api/set-item-media", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: item.id, kind, path }),
          });
        }
        $("#gd-modal").classList.remove("hidden");
        await ctx.reloadLibrary(item.id);
        refreshCurrentItem();
        ctx.toast("Updated " + kind);
        render();
      },
      onCancel: () => {
        $("#gd-modal").classList.remove("hidden");
        render();
      },
    });
  }

  async function searchThemes(query, sourceOverride) {
    if (!state.item) return;
    const q = String(query !== undefined ? query : (state.musicQuery || state.item.title || "")).trim();
    if (!q) return;
    if (sourceOverride) state.musicSource = sourceOverride;
    const src = state.musicSource || "all";
    state.musicQuery = q;
    state.musicSearching = true;
    render();
    try {
      const r = await fetch(
        "/api/theme/search?id=" + encodeURIComponent(state.item.id)
        + "&q=" + encodeURIComponent(q)
        + "&source=" + encodeURIComponent(src)
      );
      if (r.ok) {
        const j = await r.json();
        state.musicCandidates = Array.isArray(j.candidates) ? j.candidates : [];
      }
    } catch (e) {
      ctx.toast("Could not search themes");
    }
    state.musicSearching = false;
    render();
    if (sourceOverride) {
      focusByKey("music-src-" + sourceOverride);
    } else {
      focusByKey(state.musicCandidates.length ? "music-cand-0" : "music-search");
    }
  }

  function isSgdbMatch(m) {
    if (!m) return false;
    if (m.sgdbId) return true;
    return /steamgriddb|sgdb/i.test(String(m.source || ""));
  }

  function isSteamMatch(m) {
    if (!m) return false;
    if (m.steamAppId && !isSgdbMatch(m)) return true;
    return /steam\s*store|steam/i.test(String(m.source || "")) && !isSgdbMatch(m);
  }

  function getFilteredFixMatchResults() {
    const all = Array.isArray(state.fixMatchResults) ? state.fixMatchResults : [];
    if (state.fixMatchFilter === "sgdb") return all.filter(isSgdbMatch);
    if (state.fixMatchFilter === "steam") return all.filter((m) => Boolean(m.steamAppId) || isSteamMatch(m));
    return all;
  }

  async function runFixMatchSearch(query) {
    if (!state.item) return;
    const q = String(query !== undefined ? query : (state.fixMatchQuery || state.item.title || "")).trim();
    if (!q) return;
    state.fixMatchQuery = q;
    state.fixMatchLoading = true;
    state.fixMatchError = "";
    state.fixMatchResults = [];
    render();
    try {
      const r = await fetch("/api/fix-match/search?id=" + encodeURIComponent(state.item.id) + "&q=" + encodeURIComponent(q));
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        const raw = Array.isArray(j.matches) ? j.matches : (Array.isArray(j.results) ? j.results : []);
        // Always prioritize SteamGridDB matches ahead of Steam Store results
        const sgdbFirst = raw.filter(isSgdbMatch);
        const others = raw.filter((m) => !isSgdbMatch(m));
        state.fixMatchResults = sgdbFirst.concat(others);
      } else {
        state.fixMatchError = (j && j.error) || "Fix Match search failed";
      }
    } catch (e) {
      state.fixMatchError = "Offline — cannot search SteamGridDB / Steam right now.";
    }
    state.fixMatchLoading = false;
    render();
    const visible = getFilteredFixMatchResults();
    focusByKey(visible.length ? "fm-use-0" : "fm-input");
  }

  async function applyFixMatch(match) {
    if (!state.item || !match) return;
    try {
      const r = await fetch("/api/fix-match/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: state.item.id,
          title: match.title,
          steamAppId: match.steamAppId || undefined,
          sgdbId: match.sgdbId || undefined,
          updateTitle: true,
          updateArt: true,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        ctx.toast((j && j.error) || "Could not apply Fix Match");
        return;
      }
      // Clear stale description & metadata immediately so old text never lingers
      const nextInfo = (j.info && typeof j.info === "object") ? Object.assign({}, j.info) : {};
      state.info = Object.assign({}, nextInfo);
      if (state.item) {
        if (j.item && typeof j.item === "object") {
          state.item = Object.assign({}, state.item, j.item);
        }
        if (match.title) state.item.title = (j.item && j.item.title) || match.title;
        state.item.description = nextInfo.description || "";
        state.item.metaInfo = Object.assign({}, nextInfo);
      }
      await ctx.reloadLibrary(state.item.id);
      refreshCurrentItem();
      if (state.item) {
        const refreshedInfo = (state.item.metaInfo && typeof state.item.metaInfo === "object")
          ? Object.assign({}, state.item.metaInfo, nextInfo)
          : Object.assign({}, nextInfo);
        state.info = refreshedInfo;
        state.item.metaInfo = refreshedInfo;
        if (nextInfo.description) {
          state.item.description = nextInfo.description;
        }
      }
      if (typeof ctx.refreshMedia === "function") ctx.refreshMedia(true);
      state.fixMatchOpen = false;
      state.view = "overview";
      render();
      if (state.item && !(state.info && state.info.description)) {
        fetchGameInfo(state.item);
      }
      focusByKey("play");
      ctx.toast("Matched to " + (match.title || state.item.title));
    } catch (e) {
      ctx.toast("Fix Match request failed");
    }
  }

  function renderCustomArtToCanvas(canvas, targetW, targetH) {
    if (!canvas) return;
    canvas.width = targetW;
    canvas.height = targetH;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, targetW, targetH);

    const preset = CUSTOM_ART_BG_PRESETS.find((p) => p.id === state.customArtBgPreset) || CUSTOM_ART_BG_PRESETS[1];
    if (preset.type === "solid") {
      c.fillStyle = preset.c1;
      c.fillRect(0, 0, targetW, targetH);
    } else if (preset.type === "gradient") {
      const grad = c.createLinearGradient(0, 0, targetW, targetH);
      grad.addColorStop(0, preset.c1);
      grad.addColorStop(1, preset.c2);
      c.fillStyle = grad;
      c.fillRect(0, 0, targetW, targetH);
    }

    const img = state.customArtImageObj;
    if (img && img.naturalWidth && img.naturalHeight) {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const zoom = Math.max(0.1, Math.min(3.0, Number(state.customArtZoom) || 1.0));
      const sx = Math.max(0.2, Math.min(3.0, Number(state.customArtScaleX) || 1.0));
      const sy = Math.max(0.2, Math.min(3.0, Number(state.customArtScaleY) || 1.0));
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = "high";

      const repeatMode = state.customArtRepeatMode === "grid" || state.customArtRepeatMode === "stagger"
        ? state.customArtRepeatMode
        : "off";

      if (repeatMode !== "off") {
        const base = Math.min(targetW, targetH) * (state.customArtKind === "hero" ? 0.36 : 0.28) * zoom;
        let tw = base;
        let th = base;
        if (state.customArtFit !== "stretch") {
          const ratio = iw / Math.max(1, ih);
          if (ratio >= 1) {
            tw = base;
            th = base / ratio;
          } else {
            th = base;
            tw = base * ratio;
          }
        }
        tw = Math.max(18, tw * sx);
        th = Math.max(18, th * sy);
        const gap = Math.max(0, Math.min(260, Number(state.customArtRepeatGap ?? 48)));
        const stepX = Math.max(20, tw + gap);
        const stepY = Math.max(20, th + gap);
        const stagger = repeatMode === "stagger";
        const panX = ((Number(state.customArtOffsetX) || 0) * targetW) % stepX;
        const panY = ((Number(state.customArtOffsetY) || 0) * targetH) % stepY;
        const colsEnd = Math.ceil(targetW / stepX) + 2;
        const rowsEnd = Math.ceil(targetH / stepY) + 2;
        for (let row = -2; row <= rowsEnd; row++) {
          const rowOffset = stagger && (Math.abs(row) % 2 === 1) ? stepX * 0.5 : 0;
          const py = row * stepY + panY;
          for (let col = -2; col <= colsEnd; col++) {
            const px = col * stepX + rowOffset + panX;
            c.drawImage(img, px, py, tw, th);
          }
        }
      } else {
        let dw = targetW;
        let dh = targetH;

        if (state.customArtFit === "cover") {
          const scale = Math.max(targetW / iw, targetH / ih) * zoom;
          dw = iw * scale;
          dh = ih * scale;
        } else if (state.customArtFit === "contain") {
          const scale = Math.min(targetW / iw, targetH / ih) * zoom;
          dw = iw * scale;
          dh = ih * scale;
        } else {
          dw = targetW * zoom;
          dh = targetH * zoom;
        }
        dw *= sx;
        dh *= sy;

        const dx = (targetW - dw) / 2 + (Number(state.customArtOffsetX) || 0) * targetW;
        const dy = (targetH - dh) / 2 + (Number(state.customArtOffsetY) || 0) * targetH;
        c.drawImage(img, dx, dy, dw, dh);
      }
    }

    const rawText = String(state.customArtText || "").trim();
    if (rawText) {
      const fontDef = CUSTOM_ART_FONTS.find((f) => f.id === state.customArtTextFont) || CUSTOM_ART_FONTS[0];
      const weight = String(state.customArtTextWeight || "700");
      const baseScale = state.customArtKind === "hero" ? 1.35 : (state.customArtKind === "logo" ? 1.15 : 1.0);
      const fontSize = Math.max(18, Math.round((Number(state.customArtTextSize) || 64) * baseScale));
      const padX = Math.round(targetW * 0.08);
      const padY = Math.round(targetH * 0.08);
      const maxWidth = Math.max(120, targetW - padX * 2);
      const fontDecl = `${weight} ${fontSize}px ${fontDef.family}`;

      if (document.fonts && typeof document.fonts.check === "function" && typeof document.fonts.load === "function") {
        if (!document.fonts.check(`${weight} 24px "${fontDef.id}"`)) {
          document.fonts.load(`${weight} 24px "${fontDef.id}"`).then(() => {
            if (state.open && state.customArtOpen) updateCustomArtPreview();
          }).catch(() => {});
        }
      }

      c.save();
      c.font = fontDecl;
      c.textBaseline = "middle";
      const hAlign = state.customArtTextHAlign === "left" || state.customArtTextHAlign === "right" ? state.customArtTextHAlign : "center";
      c.textAlign = hAlign;

      // Word wrap respecting explicit line breaks
      const lines = [];
      for (const para of rawText.split(/\r?\n/)) {
        const words = para.split(/\s+/).filter(Boolean);
        if (!words.length) {
          lines.push("");
          continue;
        }
        let cur = words[0];
        for (let i = 1; i < words.length; i++) {
          const test = cur + " " + words[i];
          if (c.measureText(test).width <= maxWidth) {
            cur = test;
          } else {
            lines.push(cur);
            cur = words[i];
          }
        }
        lines.push(cur);
      }

      const lineH = Math.round(fontSize * 1.16);
      const totalH = lines.length * lineH;
      const anchorX = hAlign === "left" ? padX : (hAlign === "right" ? targetW - padX : targetW / 2);
      let startY = targetH / 2 - totalH / 2 + lineH / 2;
      if (state.customArtTextVAlign === "top") {
        startY = padY + lineH / 2;
      } else if (state.customArtTextVAlign === "bottom") {
        startY = targetH - padY - totalH + lineH / 2;
      }

      if (state.customArtTextDropShadow) {
        c.shadowColor = "rgba(0, 0, 0, 0.88)";
        c.shadowBlur = Math.max(8, Math.round(fontSize * 0.24));
        c.shadowOffsetX = Math.max(2, Math.round(fontSize * 0.05));
        c.shadowOffsetY = Math.max(3, Math.round(fontSize * 0.09));
      } else {
        c.shadowColor = "transparent";
        c.shadowBlur = 0;
        c.shadowOffsetX = 0;
        c.shadowOffsetY = 0;
      }
      c.fillStyle = state.customArtTextColor || "#ffffff";

      lines.forEach((ln, idx) => {
        const ly = startY + idx * lineH;
        c.fillText(ln, anchorX, ly, maxWidth);
      });
      c.restore();
    }
  }

  function updateCustomArtPreview() {
    const canvas = $("#gd-ca-canvas");
    const spec = CUSTOM_ART_SPECS[state.customArtKind] || CUSTOM_ART_SPECS.grid;
    if (canvas) {
      renderCustomArtToCanvas(canvas, spec.w, spec.h);
    }
    const zoomLbl = $("#gd-ca-zoom-lbl");
    if (zoomLbl) zoomLbl.textContent = Math.round((Number(state.customArtZoom) || 1) * 100) + "%";
    const sxLbl = $("#gd-ca-sx-lbl");
    if (sxLbl) sxLbl.textContent = Math.round((Number(state.customArtScaleX) || 1) * 100) + "%";
    const syLbl = $("#gd-ca-sy-lbl");
    if (syLbl) syLbl.textContent = Math.round((Number(state.customArtScaleY) || 1) * 100) + "%";
    const repGapLbl = $("#gd-ca-rep-gap-lbl");
    if (repGapLbl) repGapLbl.textContent = Math.round(Number(state.customArtRepeatGap ?? 48)) + "px";
    const tsLbl = $("#gd-ca-text-size-lbl");
    if (tsLbl) tsLbl.textContent = Math.round(Number(state.customArtTextSize) || 64) + "px";
  }

  async function saveCustomArt() {
    if (!state.item || state.customArtSaving) return;
    const spec = CUSTOM_ART_SPECS[state.customArtKind] || CUSTOM_ART_SPECS.grid;
    state.customArtSaving = true;
    render();
    try {
      const fontDef = CUSTOM_ART_FONTS.find((f) => f.id === state.customArtTextFont) || CUSTOM_ART_FONTS[0];
      if (document.fonts && typeof document.fonts.load === "function") {
        await document.fonts.load(`${state.customArtTextWeight || "700"} 48px "${fontDef.id}"`).catch(() => {});
        if (document.fonts.ready) await document.fonts.ready;
      }
      const off = document.createElement("canvas");
      renderCustomArtToCanvas(off, spec.w, spec.h);
      const dataUrl = state.customArtBgPreset === "transparent"
        ? off.toDataURL("image/png")
        : off.toDataURL("image/jpeg", 0.92);
      const r = await fetch("/api/set-item-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: state.item.id, kind: state.customArtKind, path: dataUrl }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || (j && j.ok === false)) {
        ctx.toast((j && j.error) || "Could not save custom artwork");
      } else {
        await ctx.reloadLibrary(state.item.id);
        refreshCurrentItem();
        if (typeof ctx.refreshMedia === "function") ctx.refreshMedia(true);
        state.customArtOpen = false;
        ctx.toast("Saved custom " + spec.label + " (" + spec.w + "×" + spec.h + ")");
      }
    } catch (e) {
      ctx.toast("Failed to export custom artwork");
    }
    state.customArtSaving = false;
    render();
    focusByKey("custom-art-open");
  }

  async function autoDetectTheme() {
    if (!state.item) return;
    state.musicSearching = true;
    render();
    try {
      if (window.LauncherAudio && window.LauncherAudio.clearSessionTheme) {
        window.LauncherAudio.clearSessionTheme(state.item.id);
      }
      await fetch("/api/theme/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: state.item.id, mode: "reset" }),
      });
      const r = await fetch("/api/theme/auto?id=" + encodeURIComponent(state.item.id));
      if (r.ok) {
        const j = await r.json();
        const th = j && j.theme;
        state.musicCandidates = (th && Array.isArray(th.candidates)) ? th.candidates : [];
        await ctx.reloadLibrary(state.item.id);
        refreshCurrentItem();
        if (th && th.status === "ok" && th.url && window.LauncherAudio) {
          window.LauncherAudio.previewTrack(th.url, ctx.getUi().audio);
          state.musicPreviewUrl = th.url;
          ctx.toast("Theme loaded from " + th.source);
        } else {
          ctx.toast("No automatic theme found — try searching below");
        }
      }
    } catch (e) {
      ctx.toast("Theme detection offline");
    }
    state.musicSearching = false;
    render();
  }

  function isItemThemeMuted(it) {
    if (!it) return false;
    const ui = ctx ? ctx.getUi() : null;
    const listMuted = Boolean(ui && Array.isArray(ui.mutedThemeIds) && ui.mutedThemeIds.includes(it.id));
    return listMuted || Boolean(it.themeMeta && it.themeMeta.status === "disabled");
  }

  function toggleItemThemeMute(it) {
    if (!it || !ctx) return;
    const ui = ctx.getUi();
    if (!Array.isArray(ui.mutedThemeIds)) ui.mutedThemeIds = [];
    const currentlyMuted = isItemThemeMuted(it);

    if (currentlyMuted) {
      ui.mutedThemeIds = ui.mutedThemeIds.filter((x) => x !== it.id);
      if (it.themeMeta && it.themeMeta.status === "disabled") {
        it.themeMeta.status = it.music ? "ok" : "";
      }
      if (typeof ctx.scheduleSave === "function") ctx.scheduleSave();
      if (typeof ctx.refreshMedia === "function") ctx.refreshMedia(true);
      ctx.toast("Theme music enabled for " + it.title);
    } else {
      if (!ui.mutedThemeIds.includes(it.id)) ui.mutedThemeIds.push(it.id);
      if (!it.themeMeta) it.themeMeta = {};
      it.themeMeta.status = "disabled";
      if (window.LauncherAudio) window.LauncherAudio.stopMusic();
      state.musicPreviewUrl = "";
      if (typeof ctx.scheduleSave === "function") ctx.scheduleSave();
      ctx.toast("Theme music muted for " + it.title);
    }
    render();
  }

  async function selectThemeTrack(cand) {
    if (!state.item) return;
    try {
      const ui = ctx ? ctx.getUi() : null;
      if (ui) {
        if (!Array.isArray(ui.mutedThemeIds)) ui.mutedThemeIds = [];
        if (cand) {
          ui.mutedThemeIds = ui.mutedThemeIds.filter((x) => x !== state.item.id);
        } else if (!ui.mutedThemeIds.includes(state.item.id)) {
          ui.mutedThemeIds.push(state.item.id);
        }
        if (typeof ctx.scheduleSave === "function") ctx.scheduleSave();
      }
      const payload = cand
        ? { id: state.item.id, url: cand.url, title: cand.title, source: cand.source }
        : { id: state.item.id, url: null };
      const r = await fetch("/api/theme/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (r.ok) {
        const resJson = await r.json().catch(() => null);
        const savedUrl = (resJson && resJson.url) || (cand && cand.url) || "";
        await ctx.reloadLibrary(state.item.id);
        refreshCurrentItem();
        if (window.LauncherAudio) {
          if (cand && savedUrl) {
            window.LauncherAudio.previewTrack(savedUrl, ctx.getUi().audio);
            state.musicPreviewUrl = savedUrl;
          } else {
            window.LauncherAudio.stopMusic();
            state.musicPreviewUrl = "";
          }
        }
        render();
        ctx.toast(cand ? "Set theme: " + cand.title : "Muted theme music for this game");
      }
    } catch (e) {
      ctx.toast("Could not save theme choice");
    }
  }

  async function saveTitleAndType(nextTitle, nextType) {
    if (!state.item) return;
    const payload = { id: state.item.id };
    if (typeof nextTitle === "string") payload.title = nextTitle.trim();
    if (nextType === "game" || nextType === "app") payload.type = nextType;
    const r = await fetch("/api/set-item-meta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (r.ok) {
      await ctx.reloadLibrary(state.item.id);
      refreshCurrentItem();
      if (typeof nextTitle === "string" && nextTitle.trim()) {
        const syncedTitle = state.item.title || nextTitle.trim();
        state.fixMatchQuery = syncedTitle;
        state.musicQuery = syncedTitle;
        state.sgdbQuery = syncedTitle;
      }
      render();
      ctx.toast(nextType ? "Marked as " + (nextType === "app" ? "App (instant launch)" : "Game (opens details)") : "Updated title");
    }
  }

  async function saveDescription(nextDescription) {
    if (!state.item) return;
    const desc = String(nextDescription === undefined ? "" : nextDescription).trim();
    const r = await fetch("/api/set-item-meta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: state.item.id, description: desc }),
    });
    if (r.ok) {
      await ctx.reloadLibrary(state.item.id);
      refreshCurrentItem();
      if (state.info && typeof state.info === "object") {
        state.info.description = desc;
      }
      render();
      ctx.toast(desc ? "Updated description" : "Cleared custom description");
    } else {
      ctx.toast("Could not save description");
    }
  }

  async function saveInputBridge(nextMode) {
    if (!state.item) return;
    const mode = ["auto", "hybrid", "keys", "off"].includes(nextMode) ? nextMode : "auto";
    const r = await fetch("/api/set-item-meta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: state.item.id, inputBridge: mode }),
    });
    if (r.ok) {
      await ctx.reloadLibrary(state.item.id);
      refreshCurrentItem();
      render();
      const labels = {
        auto: "Auto (Apps: Keys + Cursor · Games: Native)",
        hybrid: "Keys + Cursor Bridge",
        keys: "Keys Only (D-Pad/Stick Arrows + A/B)",
        off: "Off (Native Controller Only)",
      };
      ctx.toast("In-App Input Bridge: " + (labels[mode] || mode));
    }
  }

  function getFocusableTargets() {
    const sheet = $("#gd-sheet");
    if (!sheet) return [];
    return [...sheet.querySelectorAll("[data-gd-focus]")];
  }

  function applyFocusRing() {
    const list = getFocusableTargets();
    if (!list.length) return;
    if (state.focusIdx < 0) state.focusIdx = 0;
    if (state.focusIdx >= list.length) state.focusIdx = list.length - 1;
    const activeTarget = list[state.focusIdx];
    const sheet = $("#gd-sheet");
    if (
      sheet &&
      document.activeElement &&
      sheet.contains(document.activeElement) &&
      document.activeElement !== activeTarget &&
      /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)
    ) {
      document.activeElement.blur();
    }
    list.forEach((el, idx) => {
      const on = idx === state.focusIdx;
      el.classList.toggle("gd-keyfocus", on);
      if (on) {
        const container = el.closest(".gd-sgdb-assets, .gd-sgdb-list, .gd-music-list, .gd-fm-list, .gd-sheet");
        if (container) {
          const cr = container.getBoundingClientRect();
          const er = el.getBoundingClientRect();
          if (er.top < cr.top + 10) {
            container.scrollTop = Math.max(0, container.scrollTop - (cr.top - er.top + 16));
            el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
          } else if (er.bottom > cr.bottom - 10) {
            container.scrollTop += (er.bottom - cr.bottom + 16);
            el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
          }
        }
      }
    });
  }

  function focusByKey(key) {
    const list = getFocusableTargets();
    const idx = list.findIndex((el) => el.dataset.gdFocus === key);
    if (idx >= 0) {
      state.focusIdx = idx;
      applyFocusRing();
    }
  }

  function findSpatialNeighborIdx(targets, curIdx, direction) {
    if (!targets.length) return -1;
    const curEl = targets[curIdx];
    if (!curEl) return 0;
    const cur = curEl.getBoundingClientRect();
    const cx = cur.left + cur.width / 2;
    const cy = cur.top + cur.height / 2;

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

      targets.forEach((el, i) => {
        if (i === curIdx) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) return;
        const rx = r.left + r.width / 2;
        const ry = r.top + r.height / 2;
        if ((rx - cx) * dirSign <= 6) return;

        const vertGap = intervalDist(cur.top, cur.bottom, r.top, r.bottom);
        const edgeGap = direction === "right" ? Math.max(0, r.left - cur.right) : Math.max(0, cur.left - r.right);
        const score = edgeGap + Math.abs(rx - cx) * 0.12 + Math.abs(ry - cy) * 0.55 + vertGap * 9;

        if (vertGap <= 12) {
          if (score < bestSameBandScore) {
            bestSameBandScore = score;
            bestSameBandIdx = i;
          }
        } else if (vertGap <= Math.max(36, cur.height * 0.9)) {
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
      });
      if (bestSameBandIdx >= 0) return bestSameBandIdx;
      return bestIdx >= 0 ? bestIdx : curIdx;
    }

    const curFocus = curEl.dataset.gdFocus || "";
    if (direction === "down" && (curFocus === "music-input" || curFocus === "music-search" || curFocus === "music-auto")) {
      const allSrcIdx = targets.findIndex((el) => el.dataset.gdFocus === "music-src-all");
      if (allSrcIdx >= 0) return allSrcIdx;
    }
    if (direction === "up" && curFocus.startsWith("music-src-")) {
      const mInputIdx = targets.findIndex((el) => el.dataset.gdFocus === "music-input");
      if (mInputIdx >= 0) return mInputIdx;
    }

    const candidates = [];
    for (let i = 0; i < targets.length; i++) {
      if (i === curIdx) continue;
      const r = targets[i].getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) continue;
      const rx = r.left + r.width / 2;
      const ry = r.top + r.height / 2;
      const minDeltaY = Math.max(6, Math.min(cur.height, r.height) * 0.25);
      if (direction === "down" && ry - cy > minDeltaY) {
        candidates.push({ i, r, rx, ry });
      } else if (direction === "up" && cy - ry > minDeltaY) {
        candidates.push({ i, r, rx, ry });
      }
    }
    if (!candidates.length) return curIdx;

    const anchorEdge = direction === "down"
      ? Math.min(...candidates.map((c) => c.r.top))
      : Math.max(...candidates.map((c) => c.r.bottom));
    const nearestBand = candidates.filter((c) => (
      direction === "down" ? c.r.top <= anchorEdge + 34 : c.r.bottom >= anchorEdge - 34
    ));
    const pool = nearestBand.length ? nearestBand : candidates;

    if (cur.width >= 180 || /^(INPUT|TEXTAREA|SELECT)$/.test(curEl.tagName)) {
      const overlapping = pool.filter((c) => intervalDist(cur.left, cur.right, c.r.left, c.r.right) <= 4);
      if (overlapping.length > 1) {
        overlapping.sort((a, b) => a.r.left - b.r.left);
        return overlapping[0].i;
      }
    }

    for (const c of pool) {
      const edgeGap = direction === "down" ? Math.max(0, c.r.top - cur.bottom) : Math.max(0, cur.top - c.r.bottom);
      const horizOverlapDist = intervalDist(cur.left, cur.right, c.r.left, c.r.right);
      const score = horizOverlapDist * 2.4 + Math.abs(c.rx - cx) * 0.45 + edgeGap * 0.25;
      if (score < bestScore) { bestScore = score; bestIdx = c.i; }
    }

    return bestIdx >= 0 ? bestIdx : curIdx;
  }

  function handleAction(action) {
    if (!state.open) return false;
    const targets = getFocusableTargets();

    if (action === "back") {
      if (
        document.activeElement &&
        $("#gd-sheet") &&
        $("#gd-sheet").contains(document.activeElement) &&
        /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)
      ) {
        document.activeElement.blur();
        applyFocusRing();
        return true;
      }
      if (state.view === "options" && state.optionsTab === "general" && state.fixMatchOpen) {
        state.fixMatchOpen = false;
        render();
        focusByKey("fix-match");
        return true;
      }
      if (state.view === "options" && state.optionsTab === "artwork" && state.customArtOpen) {
        state.customArtOpen = false;
        render();
        focusByKey("custom-art-open");
        return true;
      }
      if (state.view === "sgdb") {
        if (state.sgdbStep === "assets") {
          state.sgdbStep = "games";
          render();
          focusByKey(state.sgdbMatches.length ? "sgdb-m-" + (state.sgdbMatchIdx || 0) : "sgdb-back");
          return true;
        }
        state.view = "options";
        state.optionsTab = "artwork";
        render();
        focusByKey("sgdb");
        return true;
      }
      if (state.view === "options") {
        state.view = "overview";
        render();
        focusByKey("play");
        return true;
      }
      close();
      return true;
    }

    if (action === "prevTab" || action === "nextTab") {
      const dir = action === "nextTab" ? 1 : -1;
      if (state.view === "options") {
        const order = ["artwork", "general", "music", "manage"];
        const curIdx = Math.max(0, order.indexOf(state.optionsTab));
        state.optionsTab = order[(curIdx + dir + order.length) % order.length];
        render();
        focusByKey("tab-" + state.optionsTab);
        return true;
      }
      if (state.view === "sgdb") {
        const kinds = ["grid", "hero", "logo"];
        const curIdx = Math.max(0, kinds.indexOf(state.sgdbKind));
        const nextKind = kinds[(curIdx + dir + kinds.length) % kinds.length];
        state.sgdbKind = nextKind;
        state.sgdbSizeFilter = "all";
        if (state.sgdbStep === "assets" && state.sgdbSelectedGame) {
          loadSgdbAssets(state.sgdbSelectedGame, nextKind);
        } else {
          render();
          focusByKey("sgdb-k-" + nextKind);
        }
        return true;
      }
      return false;
    }

    if (action === "favorite") {
      if (state.item) {
        ctx.toggleFavById(state.item.id);
        render();
      }
      return true;
    }

    if (action === "dockShortcut") {
      if (state.item && typeof ctx.toggleDockPinById === "function") {
        ctx.toggleDockPinById(state.item.id);
        render();
      }
      return true;
    }

    if (action === "left" || action === "right" || action === "up" || action === "down") {
      if (targets.length) {
        const nextIdx = findSpatialNeighborIdx(targets, state.focusIdx, action);
        if (nextIdx >= 0 && nextIdx !== state.focusIdx) {
          state.focusIdx = nextIdx;
          const nextEl = targets[nextIdx];
          if (nextEl && nextEl.dataset.sgdbMatchIdx !== undefined) {
            state.sgdbMatchIdx = Number(nextEl.dataset.sgdbMatchIdx);
          }
          applyFocusRing();
        }
      }
      return true;
    }

    if (action === "confirm") {
      const el = targets[state.focusIdx];
      if (el) {
        if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
          el.focus();
          if (typeof el.select === "function") el.select();
        } else {
          el.click();
        }
      }
      return true;
    }

    return false;
  }

  function renderActionBar(it) {
    const ui = ctx.getUi();
    const isFav = (ui.favs || []).includes(it.id);
    const isPinnedDock = (ui.dockPinnedIds || []).includes(it.id);
    const hltb = it.hltb || null;
    const isOptions = state.view === "options";
    const ptExact = formatPlaytimeExact(it.playtimeMinutes);
    const ptSrc = it.playtimeSource ? " · " + escapeHtml(it.playtimeSource) : "";
    const isUninstalled = it.installed === false;
    return `
      <div class="gd-bar">
        <button type="button" id="gd-play-btn" class="gd-play-btn" data-gd-focus="play">
          ${ICONS.play}
          <span>${isUninstalled ? "Install" : "Play"}</span>
        </button>
        <div class="gd-stats">
          <div class="gd-stat">
            <small>Total Playtime${ptSrc}</small>
            <b class="tabular">${ptExact}</b>
          </div>
          <div class="gd-stat">
            <small>Category</small>
            <b>${it.type === "app" ? "App" : "Game"}</b>
          </div>
          ${it.type !== "app" ? `
            <div class="gd-stat">
              <small>Main Story</small>
              <b class="tabular">${hltb ? hltb[0] + " h" : "N/A"}</b>
            </div>
            <div class="gd-stat">
              <small>Main + Extras</small>
              <b class="tabular">${hltb ? hltb[1] + " h" : "N/A"}</b>
            </div>
            <div class="gd-stat">
              <small>Completionist</small>
              <b class="tabular">${hltb ? hltb[2] + " h" : "N/A"}</b>
            </div>
          ` : ""}
        </div>
        <div class="gd-bar-tools">
          <button type="button" id="gd-options-btn" class="gd-icon-btn ${isOptions ? "active" : ""}" data-gd-focus="options" title="Game Options" aria-label="Game Options">
            ${ICONS.gear}
          </button>
          <button type="button" id="gd-power-btn" class="gd-icon-btn ${state.isRunning ? "power-active" : "power-idle"}" data-gd-focus="power" title="${state.isRunning ? ("Force Close " + escapeHtml(it.title)) : (escapeHtml(it.title) + " is not running")}" aria-label="${state.isRunning ? ("Force Close " + escapeHtml(it.title)) : (escapeHtml(it.title) + " is not running")}">
            ${ICONS.power}
          </button>
          <button type="button" id="gd-music-toggle-btn" class="gd-icon-btn ${isItemThemeMuted(it) ? "music-off" : "music-on"}" data-gd-focus="music-toggle" title="${isItemThemeMuted(it) ? "Theme Music Muted (Enable)" : "Theme Music On (Mute)"}" aria-label="${isItemThemeMuted(it) ? "Enable Theme Music" : "Mute Theme Music"}">
            ${isItemThemeMuted(it) ? ICONS.speakerOff : ICONS.speakerOn}
          </button>
          <button type="button" id="gd-fav-btn" class="gd-icon-btn ${isFav ? "fav-on" : ""}" data-gd-focus="fav" title="${isFav ? "Remove from Favorites" : "Favorite (Pin Left of Shelf)"}" aria-label="${isFav ? "Remove from Favorites" : "Favorite (Pin Left of Shelf)"}">
            ${isFav ? ICONS.starFilled : ICONS.star}
          </button>
          <button type="button" id="gd-pin-btn" class="gd-icon-btn ${isPinnedDock ? "pin-on" : ""}" data-gd-focus="pin" title="${isPinnedDock ? "Unpin from Dock" : "Pin to Dock"}" aria-label="${isPinnedDock ? "Unpin from Dock" : "Pin to Dock"}">
            ${isPinnedDock ? ICONS.pinFilled : ICONS.pin}
          </button>
          ${canUninstallItem(it) ? `
          <button type="button" id="gd-uninstall-btn" class="gd-icon-btn uninstall-btn" data-gd-focus="uninstall" title="${isWebappShortcut(it) ? "Remove" : "Uninstall"} ${escapeHtml(it.title)}" aria-label="${isWebappShortcut(it) ? "Remove" : "Uninstall"} ${escapeHtml(it.title)}">
            ${ICONS.trash}
          </button>
          ` : ""}
        </div>
      </div>
    `;
  }

  function renderOverviewBody(it) {
    const info = state.info || {};
    const metaTop = [];
    if (Array.isArray(info.genres) && info.genres.length) metaTop.push(info.genres.slice(0, 3).join(" / "));
    if (typeof info.playingNow === "number" && info.playingNow > 0) {
      metaTop.push(info.playingNow.toLocaleString() + " playing now");
    }
    const subParts = [];
    if (info.releaseDate) subParts.push("Released " + info.releaseDate);
    if (Array.isArray(info.developers) && info.developers.length) subParts.push(info.developers[0]);
    if (Array.isArray(info.publishers) && info.publishers.length && info.publishers[0] !== (info.developers && info.developers[0])) {
      subParts.push(info.publishers[0]);
    }

    const descText = info.description
      ? escapeHtml(info.description)
      : (state.loadingInfo
        ? "Loading summary and online artwork details…"
        : (it.added && it.path ? "Local game shortcut: " + escapeHtml(it.path) : "Ready to launch from BuildSlateDE."));

    return `
      <div class="gd-overview-meta">
        ${metaTop.length ? `<div class="gd-meta-line">${metaTop.map((m) => `<span>${escapeHtml(m)}</span>`).join('<span aria-hidden="true">·</span>')}</div>` : ""}
        <p class="gd-desc">${descText}</p>
        ${subParts.length ? `<div class="gd-sub-line">${subParts.map((s) => `<span>${escapeHtml(s)}</span>`).join('<span aria-hidden="true">·</span>')}</div>` : ""}
      </div>
    `;
  }

  function renderArtPreview(url, isVid, cls, fallbackText) {
    if (!url) return `<span class="gd-art-empty">${escapeHtml(fallbackText)}</span>`;
    if (isVid) {
      return `<video src="${escapeHtml(safeUrl(url))}" autoplay loop muted playsinline preload="metadata"></video>`;
    }
    return `<img src="${escapeHtml(safeUrl(url))}" alt="${escapeHtml(cls)}" referrerpolicy="no-referrer">`;
  }

  function renderOptionsPanel(it) {
    const tabs = [
      ["artwork", "Choose artwork"],
      ["general", "General"],
      ["music", "Music"],
      ["manage", "Manage"],
    ];

    let bodyHtml = "";
    if (state.optionsTab === "artwork") {
      if (state.customArtOpen) {
        const spec = CUSTOM_ART_SPECS[state.customArtKind] || CUSTOM_ART_SPECS.grid;
        const kinds = [
          ["grid", "Box Art · 600×900"],
          ["hero", "Hero · 1920×620"],
          ["logo", "Logo · 800×350"],
        ];
        const fits = [
          ["cover", "Cover"],
          ["contain", "Contain"],
          ["stretch", "Stretch"],
        ];
        const weights = [
          ["300", "Light"],
          ["400", "Regular"],
          ["700", "Bold"],
          ["900", "Black"],
        ];
        const caTab = state.customArtTab === "text" ? "text" : "image";
        bodyHtml = `
          <div class="gd-ca-studio">
            <div class="gd-ca-top">
              <button type="button" id="gd-ca-back" class="gd-mini-btn" data-gd-focus="ca-back">← Back to Artwork</button>
              <div class="gd-seg-group" role="tablist" aria-label="Canvas aspect preset">
                ${kinds.map(([k, lbl]) => `<button type="button" class="gd-seg-btn ${state.customArtKind === k ? "active" : ""}" data-ca-kind="${k}" data-gd-focus="ca-kind-${k}">${lbl}</button>`).join("")}
              </div>
              <button type="button" id="gd-ca-save" class="gd-mini-btn accent" data-gd-focus="ca-save" ${state.customArtSaving ? "disabled" : ""}>${state.customArtSaving ? "Saving…" : "Save to Card"}</button>
            </div>
            <div class="gd-ca-workspace">
              <div class="gd-ca-stage kind-${state.customArtKind}">
                <canvas id="gd-ca-canvas" class="gd-ca-canvas kind-${state.customArtKind}" width="${spec.w}" height="${spec.h}"></canvas>
                <div class="gd-ca-stage-meta tabular">${escapeHtml(spec.label)} · ${escapeHtml(spec.ratioText)}${state.customArtFileName ? " · " + escapeHtml(state.customArtFileName) : ""}</div>
              </div>
              <div class="gd-ca-controls">
                <div class="gd-ca-tabs" role="tablist" aria-label="Custom artwork tool tabs">
                  <button type="button" class="gd-seg-btn ${caTab === "image" ? "active" : ""}" data-ca-tab="image" data-gd-focus="ca-tab-image">Image &amp; Icons</button>
                  <button type="button" class="gd-seg-btn ${caTab === "text" ? "active" : ""}" data-ca-tab="text" data-gd-focus="ca-tab-text">Text Overlay</button>
                </div>
                ${caTab === "image" ? `
                  <div class="gd-ca-group">
                    <span>Import Image or Basic Linux Icons</span>
                    <div class="gd-inline">
                      <button type="button" id="gd-ca-upload-btn" class="gd-mini-btn accent" data-gd-focus="ca-upload">Choose Image File…</button>
                      <button type="button" id="gd-ca-icons-btn" class="gd-mini-btn ${state.customArtIconsOpen ? "active" : ""}" data-gd-focus="ca-icons-toggle">Basic Linux Icons</button>
                      ${state.customArtImageObj ? '<button type="button" id="gd-ca-clear-img" class="gd-mini-btn" data-gd-focus="ca-clear-img">Clear Image</button>' : ""}
                      <input id="gd-ca-file-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
                    </div>
                    ${state.customArtIconsOpen ? `
                      <div class="gd-ca-icons-drawer">
                        <div class="gd-ca-icons-grid">
                          ${BASIC_LINUX_ICONS.map((ic) => `<button type="button" class="gd-ca-icon-btn" data-ca-linux-icon="${ic.id}" data-gd-focus="ca-icon-${ic.id}" title="${escapeHtml(ic.label)}">${ic.svg}<span>${escapeHtml(ic.label)}</span></button>`).join("")}
                        </div>
                      </div>
                    ` : ""}
                  </div>
                  <div class="gd-ca-group">
                    <span>Image Fit Mode</span>
                    <div class="gd-seg-group">
                      ${fits.map(([fid, flbl]) => `<button type="button" class="gd-seg-btn ${state.customArtFit === fid ? "active" : ""}" data-ca-fit="${fid}" data-gd-focus="ca-fit-${fid}">${flbl}</button>`).join("")}
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Background Preset</span>
                    <div class="gd-ca-swatches">
                      ${CUSTOM_ART_BG_PRESETS.map((p) => {
                        const bgStyle = p.type === "transparent"
                          ? "background:repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 12px 12px"
                          : (p.type === "gradient"
                            ? `background:linear-gradient(135deg, ${p.c1}, ${p.c2})`
                            : `background:${p.c1}`);
                        return `<button type="button" class="gd-ca-swatch ${state.customArtBgPreset === p.id ? "active" : ""}" style="${bgStyle}" title="${escapeHtml(p.label)}" aria-label="${escapeHtml(p.label)}" data-ca-bg="${p.id}" data-gd-focus="ca-bg-${p.id}"></button>`;
                      }).join("")}
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Zoom &amp; Position Nudge</span>
                    <div class="gd-ca-nudge-bar">
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn" id="gd-ca-zoom-out" data-gd-focus="ca-zoom-out">−</button>
                        <button type="button" class="gd-seg-btn tabular" id="gd-ca-zoom-lbl" data-gd-focus="ca-zoom-reset">${Math.round((Number(state.customArtZoom) || 1) * 100)}%</button>
                        <button type="button" class="gd-seg-btn" id="gd-ca-zoom-in" data-gd-focus="ca-zoom-in">+</button>
                      </div>
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn" data-ca-nudge="left" data-gd-focus="ca-nudge-l" aria-label="Nudge Left">←</button>
                        <button type="button" class="gd-seg-btn" data-ca-nudge="up" data-gd-focus="ca-nudge-u" aria-label="Nudge Up">↑</button>
                        <button type="button" class="gd-seg-btn" data-ca-nudge="down" data-gd-focus="ca-nudge-d" aria-label="Nudge Down">↓</button>
                        <button type="button" class="gd-seg-btn" data-ca-nudge="right" data-gd-focus="ca-nudge-r" aria-label="Nudge Right">→</button>
                        <button type="button" class="gd-seg-btn" data-ca-nudge="center" data-gd-focus="ca-nudge-c">Center</button>
                      </div>
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Stretch Width (X) &amp; Height (Y)</span>
                    <div class="gd-ca-nudge-bar">
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn" id="gd-ca-sx-out" data-gd-focus="ca-sx-out">X−</button>
                        <span class="gd-seg-btn tabular" id="gd-ca-sx-lbl">${Math.round((Number(state.customArtScaleX) || 1) * 100)}%</span>
                        <button type="button" class="gd-seg-btn" id="gd-ca-sx-in" data-gd-focus="ca-sx-in">X+</button>
                      </div>
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn" id="gd-ca-sy-out" data-gd-focus="ca-sy-out">Y−</button>
                        <span class="gd-seg-btn tabular" id="gd-ca-sy-lbl">${Math.round((Number(state.customArtScaleY) || 1) * 100)}%</span>
                        <button type="button" class="gd-seg-btn" id="gd-ca-sy-in" data-gd-focus="ca-sy-in">Y+</button>
                      </div>
                      <button type="button" class="gd-mini-btn" id="gd-ca-stretch-reset" data-gd-focus="ca-stretch-reset">1×1</button>
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Step &amp; Repeat Wallpaper Pattern</span>
                    <div class="gd-ca-nudge-bar">
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn ${state.customArtRepeatMode === "off" ? "active" : ""}" data-ca-repeat="off" data-gd-focus="ca-rep-off">Off</button>
                        <button type="button" class="gd-seg-btn ${state.customArtRepeatMode === "grid" ? "active" : ""}" data-ca-repeat="grid" data-gd-focus="ca-rep-grid">Grid</button>
                        <button type="button" class="gd-seg-btn ${state.customArtRepeatMode === "stagger" ? "active" : ""}" data-ca-repeat="stagger" data-gd-focus="ca-rep-stagger">Stagger</button>
                      </div>
                      ${state.customArtRepeatMode !== "off" ? `
                        <div class="gd-seg-group">
                          <button type="button" class="gd-seg-btn" id="gd-ca-rep-gap-out" data-gd-focus="ca-rep-gap-out">Gap−</button>
                          <span class="gd-seg-btn tabular" id="gd-ca-rep-gap-lbl">${Math.round(Number(state.customArtRepeatGap ?? 48))}px</span>
                          <button type="button" class="gd-seg-btn" id="gd-ca-rep-gap-in" data-gd-focus="ca-rep-gap-in">Gap+</button>
                        </div>
                      ` : ""}
                    </div>
                  </div>
                ` : `
                  <div class="gd-ca-group">
                    <span>Custom Text (Box Art, Hero Banner &amp; Game Logo)</span>
                    <div class="gd-inline">
                      <input id="gd-ca-text-input" type="text" maxlength="90" value="${escapeHtml(state.customArtText)}" placeholder="Enter title or label text…" data-gd-focus="ca-text-input">
                      <button type="button" id="gd-ca-text-use-title" class="gd-mini-btn accent" data-gd-focus="ca-text-title">Use Title</button>
                      ${state.customArtText ? '<button type="button" id="gd-ca-text-clear" class="gd-mini-btn" data-gd-focus="ca-text-clear">Clear</button>' : ""}
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Font Style</span>
                    <div class="gd-seg-group gd-ca-font-row">
                      ${CUSTOM_ART_FONTS.map((f) => `<button type="button" class="gd-seg-btn ${state.customArtTextFont === f.id ? "active" : ""}" style="font-family:${escapeHtml(f.family)}" data-ca-font="${escapeHtml(f.id)}" data-gd-focus="ca-font-${escapeHtml(f.id)}">${escapeHtml(f.label)}</button>`).join("")}
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Thickness (Weight) &amp; Font Size</span>
                    <div class="gd-ca-nudge-bar">
                      <div class="gd-seg-group">
                        ${weights.map(([w, wl]) => `<button type="button" class="gd-seg-btn ${String(state.customArtTextWeight) === w ? "active" : ""}" data-ca-weight="${w}" data-gd-focus="ca-weight-${w}">${wl}</button>`).join("")}
                      </div>
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn" id="gd-ca-text-size-out" data-gd-focus="ca-ts-out">A−</button>
                        <span class="gd-seg-btn tabular" id="gd-ca-text-size-lbl">${Math.round(Number(state.customArtTextSize) || 64)}px</span>
                        <button type="button" class="gd-seg-btn" id="gd-ca-text-size-in" data-gd-focus="ca-ts-in">A+</button>
                      </div>
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Text Color &amp; Drop Shadow</span>
                    <div class="gd-ca-swatches gd-ca-text-colors">
                      ${CUSTOM_ART_TEXT_COLORS.map((col) => `<button type="button" class="gd-ca-swatch ${String(state.customArtTextColor).toLowerCase() === col.toLowerCase() ? "active" : ""}" style="background:${col}" title="${col}" aria-label="Color ${col}" data-ca-text-color="${col}" data-gd-focus="ca-tcol-${col.slice(1)}"></button>`).join("")}
                      <input type="color" id="gd-ca-text-color-picker" class="gd-ca-color-picker" value="${escapeHtml(state.customArtTextColor || "#ffffff")}" title="Custom text color" aria-label="Custom text color" data-gd-focus="ca-tcol-pick">
                      <button type="button" id="gd-ca-text-shadow" class="gd-mini-btn ${state.customArtTextDropShadow ? "active" : ""}" data-gd-focus="ca-text-shadow">Drop Shadow ${state.customArtTextDropShadow ? "On" : "Off"}</button>
                    </div>
                  </div>
                  <div class="gd-ca-group">
                    <span>Text Position &amp; Alignment</span>
                    <div class="gd-ca-nudge-bar">
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn ${state.customArtTextHAlign === "left" ? "active" : ""}" data-ca-halign="left" data-gd-focus="ca-ha-left">Left</button>
                        <button type="button" class="gd-seg-btn ${state.customArtTextHAlign === "center" ? "active" : ""}" data-ca-halign="center" data-gd-focus="ca-ha-center">Center</button>
                        <button type="button" class="gd-seg-btn ${state.customArtTextHAlign === "right" ? "active" : ""}" data-ca-halign="right" data-gd-focus="ca-ha-right">Right</button>
                      </div>
                      <div class="gd-seg-group">
                        <button type="button" class="gd-seg-btn ${state.customArtTextVAlign === "top" ? "active" : ""}" data-ca-valign="top" data-gd-focus="ca-va-top">Top</button>
                        <button type="button" class="gd-seg-btn ${state.customArtTextVAlign === "center" ? "active" : ""}" data-ca-valign="center" data-gd-focus="ca-va-center">Middle</button>
                        <button type="button" class="gd-seg-btn ${state.customArtTextVAlign === "bottom" ? "active" : ""}" data-ca-valign="bottom" data-gd-focus="ca-va-bottom">Bottom</button>
                      </div>
                    </div>
                  </div>
                `}
              </div>
            </div>
          </div>
        `;
      } else {
        const gridIsVid = isVideoUrl(it.grid, it.gridIsVideo);
        const heroIsVid = isVideoUrl(it.hero, it.heroIsVideo);
        bodyHtml = `
          <div class="gd-art-grid">
            <div class="gd-art-card">
              <div class="gd-art-head">
                <span>Box art</span>
                <button type="button" class="gd-mini-btn" data-gd-open-sgdb-kind="grid" data-gd-focus="sgdb-grid">SteamGridDB</button>
              </div>
              <div class="gd-art-preview box">
                ${renderArtPreview(it.grid, gridIsVid, "Box art", it.title[0] || "?")}
              </div>
            </div>
            <div class="gd-art-card">
              <div class="gd-art-head">
                <span>Hero art</span>
                <button type="button" class="gd-mini-btn" data-gd-open-sgdb-kind="hero" data-gd-focus="sgdb-hero">SteamGridDB</button>
              </div>
              <div class="gd-art-preview hero">
                ${renderArtPreview(it.hero, heroIsVid, "Hero art", "No Hero")}
              </div>
            </div>
            <div class="gd-art-card">
              <div class="gd-art-head">
                <span>Game logo</span>
                <button type="button" class="gd-mini-btn" data-gd-open-sgdb-kind="logo" data-gd-focus="sgdb-logo">SteamGridDB</button>
              </div>
              <div class="gd-art-preview logo">
                ${renderArtPreview(it.logo, false, "Game logo", "No Logo")}
              </div>
            </div>
          </div>
          <div class="gd-opt-footer">
            <div class="gd-inline">
              <button type="button" id="gd-open-sgdb" class="gd-mini-btn accent" data-gd-focus="sgdb">Browse SteamGridDB</button>
              <button type="button" id="gd-open-custom-art" class="gd-mini-btn" data-gd-focus="custom-art-open">Create Custom Art</button>
            </div>
            <div class="gd-opt-footer-right">
              <button type="button" id="gd-refetch-btn" class="gd-mini-btn" data-gd-focus="refetch">Re-fetch artwork</button>
              <button type="button" id="gd-reset-art-btn" class="gd-mini-btn" data-gd-focus="reset-art">Reset changes</button>
            </div>
          </div>
        `;
      }
    } else if (state.optionsTab === "general") {
      const ui = ctx.getUi();
      const assignedTabs = (window.LauncherState && typeof window.LauncherState.getItemTabAssignments === "function")
        ? window.LauncherState.getItemTabAssignments(it, ui)
        : [];
      const tabPlacementChoices = [
        { id: "games", label: "Games" },
        { id: "apps", label: "Apps" },
        { id: "streaming", label: "Streaming" },
        { id: "non_steam", label: "Non-Steam" },
        { id: "emulators", label: "Emulators" },
        { id: "steam", label: "Steam" },
        { id: "gog", label: "GOG" },
        { id: "epic", label: "Epic" },
      ].concat(
        (Array.isArray(ui.customTabs) ? ui.customTabs : [])
          .filter((ct) => ct && ct.id && ct.label)
          .map((ct) => ({ id: ct.id, label: ct.label, custom: true }))
      );
      const bridgeMode = ["auto", "hybrid", "keys", "off"].includes(it.inputBridge) ? it.inputBridge : "auto";
      const bridgeNote = bridgeMode === "auto"
        ? (it.type === "app"
          ? "Auto active for Apps: Left Stick / D-Pad → Arrow keys, A → Enter, B → Esc, Right Stick → Mouse Cursor, LT/RT → Click."
          : "Auto stays Off for Games so native controller input works untouched (select Keys or Keys + Cursor if a game needs keyboard navigation).")
        : (bridgeMode === "hybrid"
          ? "Sends keyboard arrows (Stick/D-Pad), Enter/Esc (A/B), and moves cursor with Right Stick + LT/RT clicks."
          : (bridgeMode === "keys"
            ? "Sends keyboard arrows (Left Stick / D-Pad), Enter (A), and Escape (B) while launched."
            : "Bridge disabled for this title — native controller input only."));
      const fmEmbeddedHtml = state.fixMatchOpen ? renderEmbeddedFixMatch() : "";
      const titleInputVal = (state.fixMatchOpen && state.fixMatchQuery) ? state.fixMatchQuery : it.title;
      const descInputVal = String(it.description || (state.info && state.info.description) || "");
      const showCategoryControl = Boolean(ui && ui.holdAppToOpenCard);
      bodyHtml = `
        <div class="gd-form-grid">
          <div class="gd-field">
            <label for="gd-rename-input">Display Title</label>
            <div class="gd-inline">
              <input id="gd-rename-input" type="text" maxlength="80" value="${escapeHtml(titleInputVal)}" data-gd-focus="rename-input">
              <button type="button" id="gd-rename-save" class="gd-mini-btn accent" data-gd-focus="save-title">Save Title</button>
              <button type="button" id="gd-fix-match" class="gd-mini-btn ${state.fixMatchOpen ? "active" : ""}" data-gd-focus="fix-match">${state.fixMatchOpen ? "Hide Fix Match" : "Fix Match…"}</button>
            </div>
            ${fmEmbeddedHtml}
          </div>
          <div class="gd-field">
            <label for="gd-desc-input">Description</label>
            <textarea id="gd-desc-input" class="gd-desc-input" rows="3" maxlength="1200" placeholder="Add or edit a description for this game or app…" data-gd-focus="desc-input">${escapeHtml(descInputVal)}</textarea>
            <div class="gd-inline gd-desc-actions">
              <button type="button" id="gd-desc-save" class="gd-mini-btn accent" data-gd-focus="save-desc">Save Description</button>
            </div>
          </div>
          ${showCategoryControl ? `
            <div class="gd-field">
              <span>Library Category (Controls Launch Behavior)</span>
              <div class="gd-seg-group">
                <button type="button" id="gd-type-game" class="gd-seg-btn ${it.type === "game" ? "active" : ""}" data-gd-focus="type-game">Game (Opens Details)</button>
                <button type="button" id="gd-type-app" class="gd-seg-btn ${it.type === "app" ? "active" : ""}" data-gd-focus="type-app">App (Instant Launch)</button>
              </div>
            </div>
          ` : ""}
          <div class="gd-field">
            <span>Top Navigation Tabs (Multi-Select Placement)</span>
            <p class="gd-sub-note">Choose every built-in or custom top tab where this card appears.</p>
            <div class="gd-tab-assign-wrap">
              ${tabPlacementChoices.map((tc) => {
                const checked = assignedTabs.includes(tc.id);
                return `<button type="button" class="s2-multi-btn ${checked ? "checked" : ""}" data-gd-tab-assign="${escapeHtml(tc.id)}" data-gd-focus="tab-assign-${escapeHtml(tc.id)}"><span class="srow-check">${checked ? "✓" : ""}</span><span>${escapeHtml(tc.label)}</span></button>`;
              }).join("")}
            </div>
          </div>
          <div class="gd-field">
            <span>Controller Input Bridge (In-App Navigation & Cursor)</span>
            <p class="gd-sub-note">${escapeHtml(bridgeNote)}</p>
            <div class="gd-seg-group">
              <button type="button" class="gd-seg-btn ${bridgeMode === "auto" ? "active" : ""}" data-gd-bridge-mode="auto" data-gd-focus="bridge-auto">Auto</button>
              <button type="button" class="gd-seg-btn ${bridgeMode === "hybrid" ? "active" : ""}" data-gd-bridge-mode="hybrid" data-gd-focus="bridge-hybrid">Keys + Cursor</button>
              <button type="button" class="gd-seg-btn ${bridgeMode === "keys" ? "active" : ""}" data-gd-bridge-mode="keys" data-gd-focus="bridge-keys">Keys Only</button>
              <button type="button" class="gd-seg-btn ${bridgeMode === "off" ? "active" : ""}" data-gd-bridge-mode="off" data-gd-focus="bridge-off">Off</button>
            </div>
          </div>
        </div>
      `;
    } else if (state.optionsTab === "music") {
      const tm = it.themeMeta || null;
      const activeText = tm && tm.status === "disabled"
        ? "Theme music disabled for this title."
        : (it.music
          ? `Active: ${(tm && tm.title) ? escapeHtml(tm.title) : "Theme Audio"} · ${(tm && tm.source) ? escapeHtml(tm.source) : "Assigned"}`
          : "No theme assigned yet — stays quiet until auto-detected on dwell or chosen below.");
      const cands = state.musicCandidates.length
        ? state.musicCandidates
        : (tm && Array.isArray(tm.candidates) ? tm.candidates : []);
      const vgmSources = [
        ["all", "All Sources"],
        ["khinsider", "KHInsider"],
        ["zophar", "Zophar's Domain"],
        ["youtube", "YouTube"],
      ];

      bodyHtml = `
        <div class="gd-form-grid">
          <div class="gd-field">
            <span>Game Theme Music (KHInsider · Zophar's Domain · Steam · YouTube)</span>
            <p class="gd-sub-note">${activeText}</p>
            <div class="gd-inline">
              <input id="gd-music-input" type="search" value="${escapeHtml(state.musicQuery)}" placeholder="Search theme music or OST track…" data-gd-focus="music-input">
              <button type="button" id="gd-music-search-btn" class="gd-mini-btn accent" data-gd-focus="music-search">Search Theme</button>
              <button type="button" id="gd-music-auto-btn" class="gd-mini-btn" data-gd-focus="music-auto">Auto-Detect</button>
              <button type="button" id="gd-music-trim-toggle" class="gd-mini-btn ${state.musicTrimOpen ? "accent" : ""}" data-gd-focus="music-trim-toggle" aria-expanded="${state.musicTrimOpen ? "true" : "false"}">${state.musicTrimOpen ? "Hide Trim" : "Trim"}</button>
            </div>
            <div class="gd-vgm-filters" role="group" aria-label="Theme audio sources">
              ${vgmSources.map(([sid, slabel]) => `<button type="button" class="gd-vgm-pill ${state.musicSource === sid ? "active" : ""}" data-gd-music-src="${sid}" data-gd-focus="music-src-${sid}">${slabel}</button>`).join("")}
            </div>
          </div>
          ${state.musicTrimOpen ? `
            <div class="gd-field gd-music-trim-box" id="gd-music-trim-box">
              <div class="gd-music-trim-head">
                <div>
                  <span>Intro Dead-Air Trimmer</span>
                  <p class="gd-sub-note">Automatically skips quiet intro silence, or drag/nudge to start later in the track.</p>
                </div>
                <button type="button" id="gd-music-autotrim-btn" class="gd-mini-btn ${(tm && tm.autoTrim === false) ? "" : "accent"}" data-gd-focus="music-autotrim">${(tm && tm.autoTrim === false) ? "Auto-Trim: Off" : "Auto-Trim: On"}</button>
              </div>
              <div class="gd-music-trim-controls">
                <button type="button" id="gd-music-trim-dec" class="gd-mini-btn" data-gd-focus="music-trim-dec">-0.5s</button>
                <input id="gd-music-trim-slider" type="range" min="0" max="20" step="0.2" value="${Number((tm && tm.trimStartSec) || 0).toFixed(1)}" aria-label="Manual intro start offset in seconds" data-gd-focus="music-trim-slider">
                <button type="button" id="gd-music-trim-inc" class="gd-mini-btn" data-gd-focus="music-trim-inc">+0.5s</button>
                <span id="gd-music-trim-val" class="gd-music-trim-val tabular">${Number((tm && tm.trimStartSec) || 0).toFixed(1)}s</span>
                <button type="button" id="gd-music-trim-test" class="gd-mini-btn accent" data-gd-focus="music-trim-test">Test Start</button>
              </div>
            </div>
          ` : ""}
          ${state.musicSearching
            ? '<div class="gd-sgdb-status">Searching KHInsider, Zophar\'s Domain, Steam &amp; YouTube…</div>'
            : (cands.length ? `
              <div class="gd-music-list">
                ${cands.map((c, idx) => {
                  const isActive = it.music === c.url;
                  const isPrev = state.musicPreviewUrl === c.url;
                  return `
                    <div class="gd-music-row ${isActive ? "active" : ""}">
                      <div class="gd-music-info">
                        <strong>${escapeHtml(c.title)}</strong>
                        <small>${escapeHtml(c.source || "Online")}${c.duration ? " · " + Math.floor(c.duration / 60) + ":" + String(c.duration % 60).padStart(2, "0") : ""}</small>
                      </div>
                      <div class="gd-music-acts">
                        <button type="button" class="gd-mini-btn" data-gd-music-prev="${idx}" data-gd-focus="music-prev-${idx}">${isPrev ? "Stop" : "Preview"}</button>
                        <button type="button" class="gd-mini-btn ${isActive ? "accent" : ""}" data-gd-music-use="${idx}" data-gd-focus="music-cand-${idx}">${isActive ? "Active" : "Use Track"}</button>
                        <button type="button" class="gd-mini-btn ${state.musicTrimOpen ? "accent" : ""}" data-gd-music-trim="${idx}" data-gd-focus="music-trim-row-${idx}">Trim</button>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            ` : "")}
          <div class="gd-opt-footer">
            <button type="button" id="gd-up-music" class="gd-mini-btn" data-gd-focus="up-music">Import Local Audio…</button>
            <button type="button" id="gd-clear-music" class="gd-mini-btn" data-gd-focus="clear-music">Mute / Disable Theme</button>
          </div>
        </div>
      `;
    } else {
      const canUninstall = canUninstallItem(it);
      const statusLabel = it.installed === false ? "Not Installed (Owned)" : "Installed";
      const showProton = it.type === "game" || ["Steam", "GOG", "Epic", "Amazon", "Added"].includes(it.source);
      const currentProton = String(state.protonOverrides[it.id] || it.protonTool || "auto");
      const toolsList = state.protonTools.length
        ? state.protonTools
        : [
          { id: "auto", name: "Steam Default (Auto)", label: "Steam Default (Auto)", source: "Default" },
          { id: "proton_experimental", name: "Proton Experimental", label: "Proton Experimental", source: "Steam" },
          { id: "proton_9", name: "Proton 9.0", label: "Proton 9.0", source: "Steam" },
        ];
      const hasCurrent = toolsList.some((t) => t.id === currentProton);
      const optsList = hasCurrent ? toolsList : toolsList.concat([{ id: currentProton, name: currentProton, label: currentProton, source: "Custom" }]);
      const currentOpt = optsList.find((t) => t.id === currentProton) || optsList[0];
      const protonTitle = (t) => String((t && (t.name || t.label || t.id)) || "Proton");
      const protonSrc = (t) => {
        const s = String((t && t.source) || "").trim();
        return s && s.toLowerCase() !== "default" ? s : "";
      };
      bodyHtml = `
        <div class="gd-form-grid">
          ${showProton ? `
            <div class="gd-field">
              <span>Compatibility Layer (Proton / Wine)</span>
              <p class="gd-sub-note">Choose the Proton version used to run this title${it.appid ? " (syncs to Steam CompatToolMapping)" : ""}.</p>
              <div class="gd-proton-picker ${state.protonPickerOpen ? "open" : ""}">
                <button type="button" id="gd-proton-picker-btn" class="gd-proton-picker-btn" aria-expanded="${state.protonPickerOpen ? "true" : "false"}" data-gd-focus="proton-select">
                  <span>${escapeHtml(protonTitle(currentOpt))}${protonSrc(currentOpt) ? " (" + escapeHtml(protonSrc(currentOpt)) + ")" : ""}</span>
                  <span class="gd-proton-chev" aria-hidden="true">${state.protonPickerOpen ? "▴" : "▾"}</span>
                </button>
                ${state.protonPickerOpen ? `
                  <div id="gd-proton-options" class="gd-proton-options" role="listbox" aria-label="Compatibility layers">
                    ${optsList.map((t, idx) => `
                      <button type="button" class="gd-proton-opt ${t.id === currentProton ? "active" : ""}" data-gd-proton-opt="${escapeHtml(t.id)}" data-gd-focus="proton-opt-${idx}" role="option" aria-selected="${t.id === currentProton ? "true" : "false"}">
                        <span>${escapeHtml(protonTitle(t))}${protonSrc(t) ? " <small>(" + escapeHtml(protonSrc(t)) + ")</small>" : ""}</span>
                        <span class="gd-proton-check">${t.id === currentProton ? "✓" : ""}</span>
                      </button>
                    `).join("")}
                  </div>
                ` : ""}
              </div>
            </div>
          ` : ""}
          <div class="gd-field">
            <span>Source &amp; Target</span>
            <p class="gd-sub-note">${escapeHtml(it.source)} · ${statusLabel}${it.appid ? " · Steam AppID " + it.appid : ""}${it.path ? " · " + escapeHtml(it.path) : ""}</p>
            <div class="gd-inline">
              ${it.installed !== false ? '<button type="button" id="gd-highlight-home" class="gd-mini-btn accent" data-gd-focus="highlight-home">Highlight in Home</button>' : ""}
              <button type="button" id="gd-close-app" class="gd-mini-btn" data-gd-focus="close-app">Close</button>
              <button type="button" id="gd-force-close" class="gd-mini-btn danger" data-gd-focus="force-close">Force Quit</button>
              <button type="button" id="gd-up-video" class="gd-mini-btn" data-gd-focus="up-video">Set Trailer Video</button>
              <button type="button" id="gd-refresh-meta" class="gd-mini-btn" data-gd-focus="refresh-meta">Refresh Online Info</button>
              <button type="button" id="gd-hide-item" class="gd-mini-btn" data-gd-focus="hide-item">Hide from Library</button>
              ${canUninstall ? `<button type="button" id="gd-uninstall-item" class="gd-mini-btn danger" data-gd-focus="uninstall-item">${isWebappShortcut(it) ? "Remove Shortcut" : "Uninstall"}</button>` : ""}
              ${it.added ? '<button type="button" id="gd-remove-added" class="gd-mini-btn danger" data-gd-focus="remove-added">Remove Added Game</button>' : ""}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <section class="gd-options">
        <div class="gd-opt-head">
          <div class="gd-opt-title">
            <span class="gd-opt-kicker">Game Options</span>
            <strong>${escapeHtml(it.title)}</strong>
          </div>
          <div class="gd-seg-group" role="tablist">
            ${tabs.map(([id, label]) => `<button type="button" class="gd-seg-btn ${state.optionsTab === id ? "active" : ""}" data-gd-opt-tab="${id}" data-gd-focus="tab-${id}">${label}</button>`).join("")}
          </div>
        </div>
        <div class="gd-opt-body">${bodyHtml}</div>
      </section>
    `;
  }

  function renderSgdbPanel() {
    const kinds = [
      ["grid", "Box art"],
      ["hero", "Hero art"],
      ["logo", "Logo"],
    ];
    const animOpts = [
      ["all", "All"],
      ["animated", "Animated"],
      ["static", "Static"],
    ];
    const sizeOpts = SGDB_SIZE_OPTIONS[state.sgdbKind] || SGDB_SIZE_OPTIONS.grid;

    let filterRowHtml = "";
    if (state.sgdbStep === "assets") {
      filterRowHtml = `
        <div class="gd-sgdb-filters">
          <div class="gd-seg-group" aria-label="Filter artwork motion">
            ${animOpts.map(([id, label]) => `<button type="button" class="gd-seg-btn ${state.sgdbAnimFilter === id ? "active" : ""}" data-gd-sgdb-anim="${id}" data-gd-focus="sgdb-anim-${id}">${label}</button>`).join("")}
          </div>
          <label class="gd-size-wrap">
            <span class="sr-only">Artwork size</span>
            <select id="gd-sgdb-size" class="gd-size-select" data-gd-focus="sgdb-size">
              ${sizeOpts.map(([val, label]) => `<option value="${escapeHtml(val)}" ${state.sgdbSizeFilter === val ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
            </select>
          </label>
        </div>
      `;
    }

    let content = "";
    if (state.sgdbLoading) {
      content = '<div class="gd-sgdb-status">Searching SteamGridDB…</div>';
    } else if (state.sgdbError) {
      content = `<div class="gd-sgdb-status error">${escapeHtml(state.sgdbError)}</div>`;
    } else if (state.sgdbStep === "games") {
      if (!state.sgdbMatches.length) {
        content = '<div class="gd-sgdb-status">No matching games found on SteamGridDB. Try adjusting the search term.</div>';
      } else {
        content = `
          <div class="gd-sgdb-count">Select a game · Matches: <span class="tabular">${state.sgdbMatches.length}</span></div>
          <div class="gd-sgdb-list" role="listbox">
            ${state.sgdbMatches.map((m, idx) => `
              <button type="button" class="gd-sgdb-row ${idx === state.sgdbMatchIdx ? "selected" : ""}" data-sgdb-match-idx="${idx}" data-gd-focus="sgdb-m-${idx}">
                <span class="gd-sgdb-name">${escapeHtml(m.name)}</span>
                <span class="gd-sgdb-id tabular">SGDB ${m.id}</span>
              </button>
            `).join("")}
          </div>
          <div class="gd-sgdb-foot">
            <span>Choose the correct game, then select its artwork.</span>
            <button type="button" id="gd-sgdb-use-btn" class="gd-mini-btn accent" data-gd-focus="sgdb-use">Use Selected</button>
          </div>
        `;
      }
    } else {
      if (!state.sgdbAssets.length) {
        content = `<div class="gd-sgdb-status">No ${state.sgdbAnimFilter !== "all" ? state.sgdbAnimFilter + " " : ""}${state.sgdbKind} artwork matches these filters for "${escapeHtml(state.sgdbSelectedGame ? state.sgdbSelectedGame.name : "")}".</div>`;
      } else {
        content = `
          <div class="gd-sgdb-count">${escapeHtml(state.sgdbSelectedGame ? state.sgdbSelectedGame.name : "")} · <span class="tabular">${state.sgdbAssets.length}</span> ${state.sgdbKind} options</div>
          <div class="gd-sgdb-assets kind-${state.sgdbKind}">
            ${state.sgdbAssets.map((a, idx) => {
              const rawThumb = a.thumb || a.url;
              const vid = /\.(webm|mp4)(\?|$)/i.test(String(rawThumb || ""));
              const src = safeUrl(rawThumb);
              return `
                <button type="button" class="gd-sgdb-asset" data-sgdb-asset-idx="${idx}" data-gd-focus="sgdb-a-${idx}">
                  <div class="gd-sgdb-thumb">
                    ${vid
                      ? `<video src="${escapeHtml(src)}" autoplay loop muted playsinline preload="metadata"></video>`
                      : `<img src="${escapeHtml(src)}" alt="${escapeHtml(a.style || state.sgdbKind)}" referrerpolicy="no-referrer" loading="lazy">`}
                  </div>
                  <div class="gd-sgdb-ameta">
                    <span>${escapeHtml(a.style || "official")}${a.isAnimated ? ' · <em class="gd-anim-tag">Animated</em>' : ""}</span>
                    <span class="tabular">${a.width && a.height ? a.width + "×" + a.height : ""}</span>
                  </div>
                </button>
              `;
            }).join("")}
          </div>
        `;
      }
    }

    return `
      <section class="gd-sgdb">
        <div class="gd-sgdb-bar">
          <button type="button" id="gd-sgdb-back" class="gd-icon-btn" data-gd-focus="sgdb-back" aria-label="Back">${ICONS.back}</button>
          <input id="gd-sgdb-input" type="search" value="${escapeHtml(state.sgdbQuery)}" placeholder="Search SteamGridDB for a game by name…" data-gd-focus="sgdb-input">
          <button type="button" id="gd-sgdb-search-btn" class="gd-mini-btn" data-gd-focus="sgdb-search">Search</button>
          <div class="gd-seg-group">
            ${kinds.map(([k, label]) => `<button type="button" class="gd-seg-btn ${state.sgdbKind === k ? "active" : ""}" data-gd-sgdb-kind="${k}" data-gd-focus="sgdb-k-${k}">${label}</button>`).join("")}
          </div>
        </div>
        ${filterRowHtml}
        ${content}
      </section>
    `;
  }

  function renderEmbeddedFixMatch() {
    const visible = getFilteredFixMatchResults();
    const filterTabs = [
      ["all", "All Sources"],
      ["sgdb", "SteamGridDB"],
      ["steam", "Steam Store"],
    ];

    let listHtml = "";
    if (state.fixMatchLoading) {
      listHtml = '<div class="gd-sgdb-status">Searching SteamGridDB &amp; Steam Store…</div>';
    } else if (state.fixMatchError) {
      listHtml = `<div class="gd-sgdb-status error">${escapeHtml(state.fixMatchError)}</div>`;
    } else if (!visible.length) {
      listHtml = '<div class="gd-sgdb-status">No matching titles for this filter — try another source or search query above.</div>';
    } else {
      listHtml = `
        <div class="gd-sgdb-count">Matches Found: <span class="tabular">${visible.length}</span> · SteamGridDB prioritized</div>
        <div class="gd-fm-list" role="listbox">
          ${visible.map((m, idx) => {
            const ids = [
              m.sgdbId ? `SGDB ${m.sgdbId}` : "",
              m.steamAppId ? `Steam AppID ${m.steamAppId}` : "",
            ].filter(Boolean).join(" · ");
            const thumb = safeUrl(m.grid || m.hero || "");
            const srcLabel = isSgdbMatch(m) ? "SteamGridDB" : (m.source || "Steam Store");
            return `
              <div class="gd-fm-row">
                ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" class="gd-fm-thumb" referrerpolicy="no-referrer">` : ""}
                <div class="gd-fm-meta">
                  <strong>${escapeHtml(m.title)}</strong>
                  <small>${escapeHtml(srcLabel)}${ids ? " · " + escapeHtml(ids) : ""}</small>
                </div>
                <button type="button" class="gd-mini-btn accent gd-fm-apply" data-fm-idx="${idx}" data-gd-focus="fm-use-${idx}">Use Match</button>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    return `
      <div class="gd-fm-embedded">
        <div class="gd-fm-head">
          <div class="gd-inline gd-fm-search-row">
            <button type="button" id="gd-fm-search-btn" class="gd-mini-btn accent" data-gd-focus="fm-search">Search Match</button>
            <span class="gd-fm-hint">Uses the Display Title field above</span>
          </div>
          <div class="gd-seg-group" role="group" aria-label="Filter Fix Match sources">
            ${filterTabs.map(([fid, flbl]) => `<button type="button" class="gd-seg-btn ${state.fixMatchFilter === fid ? "active" : ""}" data-fm-filter="${fid}" data-gd-focus="fm-flt-${fid}">${flbl}</button>`).join("")}
          </div>
        </div>
        ${listHtml}
      </div>
    `;
  }

  function formatDetailSourceTag(it) {
    if (!it) return "";
    const src = String(it.source || "").trim();
    if (it.type === "app") {
      if (!src || src === "App" || src === "Added") return "App";
      if (/^flatpak$/i.test(src)) return "Flatpak-App";
      if (/^snap$/i.test(src)) return "Snap-App";
      if (/desktop\s*app/i.test(src)) return "Desktop App";
      if (/app$/i.test(src)) return src;
      return src + "-App";
    }
    return src || "Game";
  }

  function render() {
    const sheet = $("#gd-sheet");
    if (!sheet || !state.open || !state.item) return;
    const it = state.item;
    const ui = ctx ? ctx.getUi() : {};
    const hMode = (ui && ui.cardDetailsHeight) || "tall";
    sheet.className = "gd-sheet height-" + hMode;
    const heroUrl = it.hero || it.grid || "";
    const heroIsVid = isVideoUrl(heroUrl, it.hero ? it.heroIsVideo : it.gridIsVideo);
    const compactHeader = state.view !== "overview";

    sheet.innerHTML = `
      <div class="gd-hero ${compactHeader ? "compact" : ""}" style="${heroUrl && !heroIsVid ? `background-image:url(&quot;${safeUrl(heroUrl)}&quot;)` : `--c:${it.color || "#334155"}`}">
        ${heroUrl && heroIsVid ? `<video class="gd-hero-vid" src="${escapeHtml(safeUrl(heroUrl))}" autoplay loop muted playsinline></video>` : ""}
        <div class="gd-hero-scrim"></div>
        <div class="gd-hero-top">
          <div class="gd-brand">
            ${it.logo
              ? `<img class="gd-logo-img" src="${escapeHtml(safeUrl(it.logo))}" alt="${escapeHtml(it.title)}" referrerpolicy="no-referrer"><h2 id="gd-title" class="sr-only">${escapeHtml(it.title)}</h2>`
              : `<h2 id="gd-title" class="gd-hero-title">${escapeHtml(it.title)}</h2>`}
          </div>
          <div class="gd-hero-right">
            <span class="gd-source-tag">${escapeHtml(formatDetailSourceTag(it))}</span>
            <button type="button" id="gd-close-btn" class="gd-icon-btn round" data-gd-focus="close" aria-label="Close Details">${ICONS.close}</button>
          </div>
        </div>
        ${state.view === "overview" ? renderOverviewBody(it) : ""}
      </div>
      <div class="gd-content">
        ${renderActionBar(it)}
        ${state.view === "options" ? renderOptionsPanel(it) : ""}
        ${state.view === "sgdb" ? renderSgdbPanel() : ""}
      </div>
    `;

    bindEvents();
    if (state.view === "options" && state.optionsTab === "artwork" && state.customArtOpen) {
      updateCustomArtPreview();
    }
    applyFocusRing();
  }

  function bindEvents() {
    const it = state.item;
    const playBtn = $("#gd-play-btn");
    if (playBtn) {
      playBtn.onclick = async () => {
        if (it.installed === false) {
          const runInstallWithDrive = async (driveChoice) => {
            playBtn.disabled = true;
            try {
              const payload = {
                id: it.id,
                title: it.title || "",
                appid: it.appid || 0,
                runner: it.runner || "",
                storeApp: it.storeApp || "",
                installUri: it.installUri || "",
                uri: it.launchUri || it.launch || "",
                source: it.source || "",
                grid: it.grid || "",
              };
              if (driveChoice && driveChoice.path) {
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
              if (r.ok && j.ok) {
                ctx.toast(j.message || (j.alreadyInstalled ? (it.title + " is already installed") : ("Installing " + it.title)));
                if (typeof ctx.onStorefrontInstallStarted === "function") {
                  ctx.onStorefrontInstallStarted(j);
                }
                close();
              } else {
                ctx.toast(j.error || "Could not start install");
                playBtn.disabled = false;
              }
            } catch (e) {
              ctx.toast("Storefront install failed");
              playBtn.disabled = false;
            }
          };

          if (typeof ctx.openStorefrontDrivePicker === "function") {
            ctx.openStorefrontDrivePicker(it, (driveChoice) => {
              if (driveChoice) runInstallWithDrive(driveChoice);
            });
            return;
          }
          await runInstallWithDrive(null);
          return;
        }
        close();
        ctx.activate(it);
      };
    }

    const closeBtn = $("#gd-close-btn");
    if (closeBtn) closeBtn.onclick = close;

    const powerBtn = $("#gd-power-btn");
    if (powerBtn) {
      powerBtn.onclick = () => {
        if (!state.isRunning) return;
        requestCloseOrKill(it, false, powerBtn);
      };
    }

    const musicToggleBtn = $("#gd-music-toggle-btn");
    if (musicToggleBtn) {
      musicToggleBtn.onclick = () => toggleItemThemeMute(it);
    }

    const pinBtn = $("#gd-pin-btn");
    if (pinBtn) {
      pinBtn.onclick = () => {
        if (typeof ctx.toggleDockPinById === "function") ctx.toggleDockPinById(it.id);
        render();
      };
    }

    const barUninstallBtn = $("#gd-uninstall-btn");
    if (barUninstallBtn) {
      barUninstallBtn.onclick = () => triggerUninstallItem(it, barUninstallBtn);
    }

    const favBtn = $("#gd-fav-btn");
    if (favBtn) {
      favBtn.onclick = () => {
        ctx.toggleFavById(it.id);
        render();
      };
    }

    const optBtn = $("#gd-options-btn");
    if (optBtn) {
      optBtn.onclick = () => {
        state.view = state.view === "options" ? "overview" : "options";
        render();
        focusByKey(state.view === "options" ? "tab-" + state.optionsTab : "play");
      };
    }

    document.querySelectorAll("[data-gd-opt-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.optionsTab = btn.dataset.gdOptTab;
        render();
        focusByKey("tab-" + state.optionsTab);
      };
    });

    document.querySelectorAll("[data-gd-open-sgdb-kind]").forEach((btn) => {
      btn.onclick = () => {
        const rInp = $("#gd-rename-input");
        const activeTitle = (rInp && rInp.value.trim()) ? rInp.value.trim() : (state.sgdbQuery || it.title || "");
        state.view = "sgdb";
        state.sgdbKind = btn.dataset.gdOpenSgdbKind || "grid";
        state.sgdbSizeFilter = "all";
        state.sgdbStep = "games";
        state.sgdbQuery = activeTitle;
        state.focusIdx = 0;
        runSgdbSearch(state.sgdbQuery);
      };
    });

    const upMusic = $("#gd-up-music");
    if (upMusic) upMusic.onclick = () => uploadLocalMedia("music", "audio", "Choose Background Music");
    const clearMusic = $("#gd-clear-music");
    if (clearMusic) clearMusic.onclick = () => selectThemeTrack(null);

    const musicInp = $("#gd-music-input");
    if (musicInp) {
      musicInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          searchThemes(musicInp.value);
        }
      });
    }
    const musicSearchBtn = $("#gd-music-search-btn");
    if (musicSearchBtn) {
      musicSearchBtn.onclick = () => {
        const inp = $("#gd-music-input");
        searchThemes(inp ? inp.value : state.musicQuery);
      };
    }
    const musicAutoBtn = $("#gd-music-auto-btn");
    if (musicAutoBtn) musicAutoBtn.onclick = autoDetectTheme;
    document.querySelectorAll("[data-gd-music-src]").forEach((btn) => {
      btn.onclick = () => {
        const nextSrc = btn.dataset.gdMusicSrc || "all";
        state.musicSource = nextSrc;
        const inp = $("#gd-music-input");
        searchThemes(inp ? inp.value : state.musicQuery, nextSrc);
      };
    });

    const trimSlider = $("#gd-music-trim-slider");
    const trimValEl = $("#gd-music-trim-val");
    const trimAutoBtn = $("#gd-music-autotrim-btn");
    const trimDecBtn = $("#gd-music-trim-dec");
    const trimIncBtn = $("#gd-music-trim-inc");
    const trimTestBtn = $("#gd-music-trim-test");
    const getCurAutoTrim = () => !(it.themeMeta && it.themeMeta.autoTrim === false);
    const getCurTrimSec = () => Number((it.themeMeta && it.themeMeta.trimStartSec) || 0);
    if (trimAutoBtn) {
      trimAutoBtn.onclick = async () => {
        const nextAuto = !getCurAutoTrim();
        await saveThemeTrim(getCurTrimSec(), nextAuto);
        ctx.toast(nextAuto ? "Auto-Trim Dead Air: On" : "Auto-Trim Dead Air: Off");
        render();
        focusByKey("music-autotrim");
      };
    }
    if (trimSlider) {
      trimSlider.oninput = () => {
        const v = Number(trimSlider.value) || 0;
        if (trimValEl) trimValEl.textContent = v.toFixed(1) + "s";
      };
      trimSlider.onchange = async () => {
        const v = Number(trimSlider.value) || 0;
        await saveThemeTrim(v, getCurAutoTrim());
        ctx.toast("Intro start set to " + v.toFixed(1) + "s");
      };
    }
    if (trimDecBtn) {
      trimDecBtn.onclick = async () => {
        const next = Math.max(0, Math.round((getCurTrimSec() - 0.5) * 10) / 10);
        await saveThemeTrim(next, getCurAutoTrim());
        render();
        focusByKey("music-trim-dec");
      };
    }
    if (trimIncBtn) {
      trimIncBtn.onclick = async () => {
        const next = Math.min(20, Math.round((getCurTrimSec() + 0.5) * 10) / 10);
        await saveThemeTrim(next, getCurAutoTrim());
        render();
        focusByKey("music-trim-inc");
      };
    }
    if (trimTestBtn) {
      trimTestBtn.onclick = () => {
        const trackUrl = it.music || (cands[0] && cands[0].url) || "";
        if (!trackUrl || !window.LauncherAudio) {
          ctx.toast("Assign or search a theme track first");
          return;
        }
        const offset = getCurTrimSec();
        window.LauncherAudio.previewTrack(trackUrl, ctx.getUi().audio, null, offset);
        state.musicPreviewUrl = trackUrl;
        ctx.toast("Playing from " + offset.toFixed(1) + "s");
      };
    }

    const cands = state.musicCandidates.length
      ? state.musicCandidates
      : ((it.themeMeta && Array.isArray(it.themeMeta.candidates)) ? it.themeMeta.candidates : []);
    document.querySelectorAll("[data-gd-music-prev]").forEach((btn) => {
      btn.onclick = () => {
        const cand = cands[Number(btn.dataset.gdMusicPrev)];
        if (!cand || !window.LauncherAudio) return;
        if (state.musicPreviewUrl === cand.url) {
          window.LauncherAudio.stopMusic();
          state.musicPreviewUrl = "";
        } else {
          window.LauncherAudio.previewTrack(cand.url, ctx.getUi().audio, null, getCurTrimSec());
          state.musicPreviewUrl = cand.url;
        }
        render();
      };
    });
    const trimToggleBtn = $("#gd-music-trim-toggle");
    if (trimToggleBtn) {
      trimToggleBtn.onclick = () => {
        state.musicTrimOpen = !state.musicTrimOpen;
        render();
        focusByKey(state.musicTrimOpen ? "music-autotrim" : "music-trim-toggle");
      };
    }
    document.querySelectorAll("[data-gd-music-trim]").forEach((btn) => {
      btn.onclick = () => {
        state.musicTrimOpen = !state.musicTrimOpen;
        render();
        focusByKey(state.musicTrimOpen ? "music-trim-slider" : ("music-trim-row-" + btn.dataset.gdMusicTrim));
      };
    });
    document.querySelectorAll("[data-gd-music-use]").forEach((btn) => {
      btn.onclick = () => {
        const cand = cands[Number(btn.dataset.gdMusicUse)];
        if (cand) selectThemeTrack(cand);
      };
    });

    const fixMatchBtn = $("#gd-fix-match");
    if (fixMatchBtn) {
      fixMatchBtn.onclick = () => {
        state.fixMatchOpen = !state.fixMatchOpen;
        if (state.fixMatchOpen) {
          const rInp = $("#gd-rename-input");
          state.fixMatchQuery = (rInp && rInp.value.trim()) ? rInp.value.trim() : (it.title || "");
          state.fixMatchFilter = "all";
          runFixMatchSearch(state.fixMatchQuery);
        } else {
          render();
          focusByKey("fix-match");
        }
      };
    }
    const closeAppBtn = $("#gd-close-app");
    if (closeAppBtn) {
      closeAppBtn.onclick = () => requestCloseOrKill(it, false, closeAppBtn);
    }
    const forceCloseBtn = $("#gd-force-close");
    if (forceCloseBtn) {
      forceCloseBtn.onclick = () => requestCloseOrKill(it, true, forceCloseBtn);
    }
    const fmSearchBtn = $("#gd-fm-search-btn");
    if (fmSearchBtn) {
      fmSearchBtn.onclick = () => {
        const rInp = $("#gd-rename-input");
        const q = (rInp && rInp.value.trim()) ? rInp.value.trim() : (state.fixMatchQuery || it.title || "");
        state.fixMatchQuery = q;
        runFixMatchSearch(q);
      };
    }
    document.querySelectorAll("[data-fm-filter]").forEach((btn) => {
      btn.onclick = () => {
        const nextFlt = btn.dataset.fmFilter || "all";
        state.fixMatchFilter = nextFlt;
        render();
        focusByKey("fm-flt-" + nextFlt);
      };
    });
    const visibleFm = getFilteredFixMatchResults();
    document.querySelectorAll("[data-fm-idx]").forEach((btn) => {
      btn.onclick = () => {
        const m = visibleFm[Number(btn.dataset.fmIdx)];
        if (m) applyFixMatch(m);
      };
    });

    // Custom Artwork Creator bindings
    const openCustomArt = $("#gd-open-custom-art");
    if (openCustomArt) {
      openCustomArt.onclick = () => {
        state.customArtOpen = true;
        state.customArtKind = "grid";
        render();
        focusByKey("ca-upload");
      };
    }
    const caBack = $("#gd-ca-back");
    if (caBack) {
      caBack.onclick = () => {
        state.customArtOpen = false;
        render();
        focusByKey("custom-art-open");
      };
    }
    const caSave = $("#gd-ca-save");
    if (caSave) caSave.onclick = saveCustomArt;

    document.querySelectorAll("[data-ca-kind]").forEach((btn) => {
      btn.onclick = () => {
        const nextKind = btn.dataset.caKind || "grid";
        state.customArtKind = nextKind;
        if (nextKind === "logo" && state.customArtBgPreset === "slate") {
          state.customArtBgPreset = "transparent";
        }
        render();
        focusByKey("ca-kind-" + nextKind);
      };
    });
    document.querySelectorAll("[data-ca-fit]").forEach((btn) => {
      btn.onclick = () => {
        const nextFit = btn.dataset.caFit || "cover";
        state.customArtFit = nextFit;
        render();
        focusByKey("ca-fit-" + nextFit);
      };
    });
    document.querySelectorAll("[data-ca-bg]").forEach((btn) => {
      btn.onclick = () => {
        const nextBg = btn.dataset.caBg || "slate";
        state.customArtBgPreset = nextBg;
        render();
        focusByKey("ca-bg-" + nextBg);
      };
    });
    const caUploadBtn = $("#gd-ca-upload-btn");
    const caFileInp = $("#gd-ca-file-input");
    if (caUploadBtn && caFileInp) {
      caUploadBtn.onclick = () => caFileInp.click();
      caFileInp.onchange = () => {
        const f = caFileInp.files && caFileInp.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            state.customArtImageObj = img;
            state.customArtFileName = f.name;
            state.customArtZoom = 1.0;
            state.customArtOffsetX = 0;
            state.customArtOffsetY = 0;
            render();
            focusByKey("ca-save");
          };
          img.onerror = () => ctx.toast("Could not read image file");
          img.src = String(reader.result || "");
        };
        reader.readAsDataURL(f);
      };
    }
    const caIconsBtn = $("#gd-ca-icons-btn");
    if (caIconsBtn) {
      caIconsBtn.onclick = () => {
        state.customArtIconsOpen = !state.customArtIconsOpen;
        render();
        focusByKey("ca-icons-toggle");
      };
    }
    document.querySelectorAll("[data-ca-linux-icon]").forEach((btn) => {
      btn.onclick = () => {
        const iconId = btn.dataset.caLinuxIcon;
        const found = BASIC_LINUX_ICONS.find((x) => x.id === iconId);
        if (!found) return;
        const img = new Image();
        img.onload = () => {
          state.customArtImageObj = img;
          state.customArtFileName = "Icon: " + found.label;
          state.customArtFit = "contain";
          state.customArtZoom = 0.85;
          state.customArtOffsetX = 0;
          state.customArtOffsetY = 0;
          state.customArtIconsOpen = false;
          render();
          focusByKey("ca-save");
        };
        img.onerror = () => ctx.toast("Could not load Basic Linux Icon");
        img.src = "data:image/svg+xml;utf8," + encodeURIComponent(found.svg);
      };
    });
    const caClearImg = $("#gd-ca-clear-img");
    if (caClearImg) {
      caClearImg.onclick = () => {
        state.customArtImageObj = null;
        state.customArtFileName = "";
        state.customArtZoom = 1.0;
        state.customArtOffsetX = 0;
        state.customArtOffsetY = 0;
        render();
        focusByKey("ca-upload");
      };
    }
    const caZoomOut = $("#gd-ca-zoom-out");
    if (caZoomOut) {
      caZoomOut.onclick = () => {
        state.customArtZoom = Math.max(0.1, Math.round(((Number(state.customArtZoom) || 1) - 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caZoomIn = $("#gd-ca-zoom-in");
    if (caZoomIn) {
      caZoomIn.onclick = () => {
        state.customArtZoom = Math.min(3.0, Math.round(((Number(state.customArtZoom) || 1) + 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caZoomReset = $("#gd-ca-zoom-lbl");
    if (caZoomReset) {
      caZoomReset.onclick = () => {
        state.customArtZoom = 1.0;
        state.customArtOffsetX = 0;
        state.customArtOffsetY = 0;
        updateCustomArtPreview();
      };
    }
    const caSxOut = $("#gd-ca-sx-out");
    if (caSxOut) {
      caSxOut.onclick = () => {
        state.customArtScaleX = Math.max(0.2, Math.round(((Number(state.customArtScaleX) || 1) - 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caSxIn = $("#gd-ca-sx-in");
    if (caSxIn) {
      caSxIn.onclick = () => {
        state.customArtScaleX = Math.min(3.0, Math.round(((Number(state.customArtScaleX) || 1) + 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caSyOut = $("#gd-ca-sy-out");
    if (caSyOut) {
      caSyOut.onclick = () => {
        state.customArtScaleY = Math.max(0.2, Math.round(((Number(state.customArtScaleY) || 1) - 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caSyIn = $("#gd-ca-sy-in");
    if (caSyIn) {
      caSyIn.onclick = () => {
        state.customArtScaleY = Math.min(3.0, Math.round(((Number(state.customArtScaleY) || 1) + 0.1) * 10) / 10);
        updateCustomArtPreview();
      };
    }
    const caStretchReset = $("#gd-ca-stretch-reset");
    if (caStretchReset) {
      caStretchReset.onclick = () => {
        state.customArtScaleX = 1.0;
        state.customArtScaleY = 1.0;
        updateCustomArtPreview();
      };
    }
    document.querySelectorAll("[data-ca-repeat]").forEach((btn) => {
      btn.onclick = () => {
        const nextMode = btn.dataset.caRepeat || "off";
        state.customArtRepeatMode = nextMode;
        render();
        focusByKey("ca-rep-" + nextMode);
      };
    });
    const caRepGapOut = $("#gd-ca-rep-gap-out");
    if (caRepGapOut) {
      caRepGapOut.onclick = () => {
        state.customArtRepeatGap = Math.max(0, (Number(state.customArtRepeatGap ?? 48) - 12));
        updateCustomArtPreview();
      };
    }
    const caRepGapIn = $("#gd-ca-rep-gap-in");
    if (caRepGapIn) {
      caRepGapIn.onclick = () => {
        state.customArtRepeatGap = Math.min(260, (Number(state.customArtRepeatGap ?? 48) + 12));
        updateCustomArtPreview();
      };
    }
    document.querySelectorAll("[data-ca-nudge]").forEach((btn) => {
      btn.onclick = () => {
        const dir = btn.dataset.caNudge;
        const step = 0.04;
        if (dir === "left") state.customArtOffsetX -= step;
        else if (dir === "right") state.customArtOffsetX += step;
        else if (dir === "up") state.customArtOffsetY -= step;
        else if (dir === "down") state.customArtOffsetY += step;
        else if (dir === "center") { state.customArtOffsetX = 0; state.customArtOffsetY = 0; }
        updateCustomArtPreview();
      };
    });
    document.querySelectorAll("[data-ca-tab]").forEach((btn) => {
      btn.onclick = () => {
        const nextTab = btn.dataset.caTab === "text" ? "text" : "image";
        state.customArtTab = nextTab;
        render();
        focusByKey("ca-tab-" + nextTab);
      };
    });
    const caTextInp = $("#gd-ca-text-input");
    if (caTextInp) {
      caTextInp.addEventListener("focus", () => focusByKey("ca-text-input"));
      caTextInp.addEventListener("input", () => {
        state.customArtText = caTextInp.value;
        updateCustomArtPreview();
      });
    }
    const caTextUseTitle = $("#gd-ca-text-use-title");
    if (caTextUseTitle) {
      caTextUseTitle.onclick = () => {
        state.customArtText = it.title || "";
        render();
        focusByKey("ca-text-title");
      };
    }
    const caTextClear = $("#gd-ca-text-clear");
    if (caTextClear) {
      caTextClear.onclick = () => {
        state.customArtText = "";
        render();
        focusByKey("ca-text-input");
      };
    }
    document.querySelectorAll("[data-ca-font]").forEach((btn) => {
      btn.onclick = () => {
        const fid = btn.dataset.caFont || "Outfit";
        state.customArtTextFont = fid;
        render();
        focusByKey("ca-font-" + fid);
      };
    });
    document.querySelectorAll("[data-ca-weight]").forEach((btn) => {
      btn.onclick = () => {
        const w = btn.dataset.caWeight || "700";
        state.customArtTextWeight = w;
        render();
        focusByKey("ca-weight-" + w);
      };
    });
    const caTsOut = $("#gd-ca-text-size-out");
    if (caTsOut) {
      caTsOut.onclick = () => {
        state.customArtTextSize = Math.max(18, (Number(state.customArtTextSize) || 64) - 6);
        updateCustomArtPreview();
      };
    }
    const caTsIn = $("#gd-ca-text-size-in");
    if (caTsIn) {
      caTsIn.onclick = () => {
        state.customArtTextSize = Math.min(180, (Number(state.customArtTextSize) || 64) + 6);
        updateCustomArtPreview();
      };
    }
    document.querySelectorAll("[data-ca-text-color]").forEach((btn) => {
      btn.onclick = () => {
        const col = btn.dataset.caTextColor || "#ffffff";
        state.customArtTextColor = col;
        render();
        focusByKey("ca-tcol-" + col.slice(1));
      };
    });
    const caColorPick = $("#gd-ca-text-color-picker");
    if (caColorPick) {
      caColorPick.addEventListener("input", () => {
        state.customArtTextColor = caColorPick.value || "#ffffff";
        updateCustomArtPreview();
      });
    }
    const caShadowBtn = $("#gd-ca-text-shadow");
    if (caShadowBtn) {
      caShadowBtn.onclick = () => {
        state.customArtTextDropShadow = !state.customArtTextDropShadow;
        render();
        focusByKey("ca-text-shadow");
      };
    }
    document.querySelectorAll("[data-ca-halign]").forEach((btn) => {
      btn.onclick = () => {
        const ha = btn.dataset.caHalign || "center";
        state.customArtTextHAlign = ha;
        render();
        focusByKey("ca-ha-" + ha);
      };
    });
    document.querySelectorAll("[data-ca-valign]").forEach((btn) => {
      btn.onclick = () => {
        const va = btn.dataset.caValign || "center";
        state.customArtTextVAlign = va;
        render();
        focusByKey("ca-va-" + va);
      };
    });

    const upVid = $("#gd-up-video");
    if (upVid) upVid.onclick = () => uploadLocalMedia("video", "video", "Choose Trailer Video");
    const refreshMeta = $("#gd-refresh-meta");
    if (refreshMeta) refreshMeta.onclick = () => fetchGameInfo(it);

    const openSgdb = $("#gd-open-sgdb");
    if (openSgdb) {
      openSgdb.onclick = () => {
        const rInp = $("#gd-rename-input");
        const activeTitle = (rInp && rInp.value.trim()) ? rInp.value.trim() : (state.sgdbQuery || it.title || "");
        state.view = "sgdb";
        state.sgdbStep = "games";
        state.sgdbQuery = activeTitle;
        state.focusIdx = 0;
        runSgdbSearch(state.sgdbQuery);
      };
    }

    const refetchBtn = $("#gd-refetch-btn");
    if (refetchBtn) refetchBtn.onclick = refetchArtwork;
    const resetArtBtn = $("#gd-reset-art-btn");
    if (resetArtBtn) resetArtBtn.onclick = resetArtwork;

    const renameInp = $("#gd-rename-input");
    if (renameInp) {
      renameInp.addEventListener("focus", () => focusByKey("rename-input"));
      renameInp.addEventListener("input", () => {
        const v = renameInp.value;
        state.fixMatchQuery = v;
        state.musicQuery = v;
        state.sgdbQuery = v;
      });
      renameInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (state.fixMatchOpen) {
            state.fixMatchQuery = renameInp.value.trim();
            runFixMatchSearch(state.fixMatchQuery);
          } else {
            saveTitleAndType(renameInp.value, undefined);
            renameInp.blur();
          }
        }
      });
    }
    const saveTitleBtn = $("#gd-rename-save");
    if (saveTitleBtn) {
      saveTitleBtn.onclick = () => {
        const inp = $("#gd-rename-input");
        if (inp) saveTitleAndType(inp.value, undefined);
      };
    }
    const descInp = $("#gd-desc-input");
    if (descInp) {
      descInp.addEventListener("focus", () => focusByKey("desc-input"));
    }
    const saveDescBtn = $("#gd-desc-save");
    if (saveDescBtn) {
      saveDescBtn.onclick = () => {
        const inp = $("#gd-desc-input");
        if (inp) saveDescription(inp.value);
      };
    }
    const typeGame = $("#gd-type-game");
    if (typeGame) typeGame.onclick = () => saveTitleAndType(undefined, "game");
    const typeApp = $("#gd-type-app");
    if (typeApp) typeApp.onclick = () => saveTitleAndType(undefined, "app");
    document.querySelectorAll("[data-gd-tab-assign]").forEach((btn) => {
      btn.onclick = () => {
        const tabId = btn.dataset.gdTabAssign;
        if (!tabId || typeof ctx.toggleItemTabAssignment !== "function") return;
        ctx.toggleItemTabAssignment(it.id, tabId);
        render();
        focusByKey("tab-assign-" + tabId);
      };
    });
    document.querySelectorAll("[data-gd-bridge-mode]").forEach((btn) => {
      btn.onclick = () => saveInputBridge(btn.dataset.gdBridgeMode);
    });

    const protonPickerBtn = $("#gd-proton-picker-btn");
    if (protonPickerBtn) {
      protonPickerBtn.onclick = () => {
        state.protonPickerOpen = !state.protonPickerOpen;
        render();
        if (state.protonPickerOpen) {
          const activeOpt = document.querySelector(".gd-proton-opt.active") || document.querySelector("[data-gd-proton-opt]");
          if (activeOpt && activeOpt.dataset.gdFocus) focusByKey(activeOpt.dataset.gdFocus);
        } else {
          focusByKey("proton-select");
        }
      };
    }
    document.querySelectorAll("[data-gd-proton-opt]").forEach((btn) => {
      btn.onclick = () => {
        const toolId = btn.dataset.gdProtonOpt || "auto";
        saveProtonTool(toolId);
      };
    });

    const hideBtn = $("#gd-hide-item");
    if (hideBtn) {
      hideBtn.onclick = async () => {
        try {
          const r = await fetch("/api/hide-game", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: it.id }),
          });
          if (r.ok) {
            close();
            await ctx.reloadLibrary(null);
            ctx.toast("Hidden " + it.title + " (restore in Settings > Library)");
          } else {
            ctx.toast("Could not hide item");
          }
        } catch (e) {
          ctx.toast("Could not hide item");
        }
      };
    }

    const highlightHomeBtn = $("#gd-highlight-home");
    if (highlightHomeBtn) {
      highlightHomeBtn.onclick = () => {
        close();
        if (typeof ctx.highlightItemInHome === "function") {
          ctx.highlightItemInHome(it);
        }
      };
    }

    const uninstallBtn = $("#gd-uninstall-item");
    if (uninstallBtn) {
      uninstallBtn.onclick = () => triggerUninstallItem(it, uninstallBtn);
    }

    const rmAdded = $("#gd-remove-added");
    if (rmAdded) {
      rmAdded.onclick = async () => {
        await fetch("/api/remove-game", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: it.id }) });
        close();
        await ctx.reloadLibrary(null);
        ctx.toast("Removed " + it.title);
      };
    }

    // SteamGridDB controls
    const sgdbBack = $("#gd-sgdb-back");
    if (sgdbBack) {
      sgdbBack.onclick = () => {
        if (state.sgdbStep === "assets") {
          state.sgdbStep = "games";
          render();
          focusByKey(state.sgdbMatches.length ? "sgdb-m-" + (state.sgdbMatchIdx || 0) : "sgdb-back");
        } else {
          state.view = "options";
          state.optionsTab = "artwork";
          render();
          focusByKey("sgdb");
        }
      };
    }
    const sgdbInp = $("#gd-sgdb-input");
    if (sgdbInp) {
      sgdbInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          runSgdbSearch(sgdbInp.value);
        }
      });
    }
    const sgdbSearchBtn = $("#gd-sgdb-search-btn");
    if (sgdbSearchBtn) {
      sgdbSearchBtn.onclick = () => {
        const inp = $("#gd-sgdb-input");
        runSgdbSearch(inp ? inp.value : state.sgdbQuery);
      };
    }
    document.querySelectorAll("[data-gd-sgdb-kind]").forEach((btn) => {
      btn.onclick = () => {
        const nextKind = btn.dataset.gdSgdbKind;
        state.sgdbKind = nextKind;
        state.sgdbSizeFilter = "all";
        if (state.sgdbStep === "assets" && state.sgdbSelectedGame) {
          loadSgdbAssets(state.sgdbSelectedGame, nextKind);
        } else {
          render();
        }
      };
    });
    document.querySelectorAll("[data-gd-sgdb-anim]").forEach((btn) => {
      btn.onclick = () => {
        state.sgdbAnimFilter = btn.dataset.gdSgdbAnim || "all";
        if (state.sgdbStep === "assets" && state.sgdbSelectedGame) {
          loadSgdbAssets(state.sgdbSelectedGame, state.sgdbKind);
        }
      };
    });
    const sizeSel = $("#gd-sgdb-size");
    if (sizeSel) {
      sizeSel.onchange = () => {
        state.sgdbSizeFilter = sizeSel.value || "all";
        if (state.sgdbStep === "assets" && state.sgdbSelectedGame) {
          loadSgdbAssets(state.sgdbSelectedGame, state.sgdbKind);
        }
      };
    }

    document.querySelectorAll("[data-sgdb-match-idx]").forEach((row) => {
      row.onclick = () => {
        const idx = Number(row.dataset.sgdbMatchIdx);
        const match = state.sgdbMatches[idx];
        if (!match) return;
        if (state.sgdbMatchIdx === idx) {
          loadSgdbAssets(match, state.sgdbKind);
        } else {
          state.sgdbMatchIdx = idx;
          render();
        }
      };
      row.ondblclick = () => {
        const idx = Number(row.dataset.sgdbMatchIdx);
        const match = state.sgdbMatches[idx];
        if (match) loadSgdbAssets(match, state.sgdbKind);
      };
    });
    const useBtn = $("#gd-sgdb-use-btn");
    if (useBtn) {
      useBtn.onclick = () => {
        const match = state.sgdbMatches[state.sgdbMatchIdx];
        if (match) loadSgdbAssets(match, state.sgdbKind);
      };
    }
    document.querySelectorAll("[data-sgdb-asset-idx]").forEach((card) => {
      card.onclick = () => {
        const idx = Number(card.dataset.sgdbAssetIdx);
        const asset = state.sgdbAssets[idx];
        if (asset) applySgdbAsset(asset);
      };
    });
  }

  function refresh() {
    if (state.open) render();
  }

  window.GameDetails = {
    init,
    open,
    close,
    refresh,
    isOpen,
    suspendHidden,
    resumeSuspended,
    focusByKey,
    handleAction,
  };
})();
