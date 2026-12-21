/* Visual Dolphin / Explorer-style 10-foot controller & mouse file browser */
(function () {
  const ICONS = {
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
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5L5 20"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="15" height="14" rx="2"/><path d="M17 9l5-3v12l-5-3z"/></svg>',
    font: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20L10.5 4h3L20 20M6.8 14h10.4"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    json: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 4H6a2 2 0 00-2 2v4a2 2 0 01-2 2 2 2 0 012 2v4a2 2 0 002 2h2M16 4h2a2 2 0 012 2v4a2 2 0 002 2 2 2 0 00-2 2v4a2 2 0 01-2 2h-2"/></svg>',
  };

  function iconForPlace(p) {
    return ICONS[p.icon] || ICONS.folder;
  }

  function iconForEntry(e) {
    if (e.dir || e.kind === "dir") return { svg: ICONS.folder, cls: "kind-dir" };
    if (e.kind === "exe") return { svg: ICONS.exe, cls: "kind-exe" };
    if (e.kind === "sh") return { svg: ICONS.sh, cls: "kind-sh" };
    if (e.kind === "appimage") return { svg: ICONS.appimage, cls: "kind-appimage" };
    if (e.kind === "desktop") return { svg: ICONS.desktopFile, cls: "kind-desktop" };
    if (e.kind === "image") return { svg: ICONS.image, cls: "kind-image" };
    if (e.kind === "video") return { svg: ICONS.video, cls: "kind-video" };
    if (e.kind === "font") return { svg: ICONS.font, cls: "kind-font" };
    if (e.kind === "audio") return { svg: ICONS.audio, cls: "kind-audio" };
    if (e.kind === "json") return { svg: ICONS.json, cls: "kind-json" };
    return { svg: ICONS.appimage, cls: "kind-bin" };
  }

  function formatBytes(n) {
    if (!n || n <= 0) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function formatDate(ts) {
    if (!ts) return "—";
    try {
      return new Date(ts * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch (e) {
      return "—";
    }
  }

  const MODE_LABELS = {
    exec: "Executables & Launchers",
    image: "Images & Artwork",
    video: "Videos & Animated GIFs",
    font: "Fonts (.ttf, .otf, .woff2)",
    audio: "Audio (.wav, .ogg, .mp3)",
    json: "Config Profiles (.json)",
    all: "All Files",
  };

  let state = {
    open: false,
    title: "Browse Files",
    mode: "exec",
    path: "",
    parent: "",
    places: [],
    breadcrumbs: [],
    entries: [],
    filteredEntries: [],
    history: [],
    histIdx: -1,
    query: "",
    focusZone: "list", // "places" | "list"
    placeIdx: 0,
    listIdx: 0,
    onSelect: null,
    onCancel: null,
  };
  let previewDebounceTimer = null;

  const $ = (s) => document.querySelector(s);

  function applyFilter() {
    const q = state.query.trim().toLowerCase();
    state.filteredEntries = q
      ? state.entries.filter((e) => e.name.toLowerCase().includes(q))
      : state.entries.slice();
    if (state.listIdx >= state.filteredEntries.length) {
      state.listIdx = Math.max(0, state.filteredEntries.length - 1);
    }
  }

  async function navigateTo(path, opts = {}) {
    try {
      const qs = new URLSearchParams();
      if (path) qs.set("path", path);
      qs.set("mode", state.mode);
      const r = await fetch("/api/browse?" + qs.toString());
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        if (window.toast) window.toast(j.error || "Missing session token");
        return false;
      }
      if (!r.ok) {
        if (window.toast) window.toast(j.error || "Could not open folder");
        return false;
      }
      state.path = j.path || "";
      state.parent = j.parent || "";
      if (!opts.fromHistory && state.path) {
        if (state.histIdx < state.history.length - 1) {
          state.history = state.history.slice(0, state.histIdx + 1);
        }
        if (state.history[state.histIdx] !== state.path) {
          state.history.push(state.path);
          state.histIdx = state.history.length - 1;
        }
      }
      state.places = Array.isArray(j.places) ? j.places : [];
      state.breadcrumbs = Array.isArray(j.breadcrumbs) ? j.breadcrumbs : [];
      state.entries = Array.isArray(j.entries) ? j.entries : [];
      state.query = "";
      const filterInput = $("#fb-filter");
      if (filterInput) filterInput.value = "";
      applyFilter();
      state.listIdx = 0;
      const pIdx = state.places.findIndex((p) => p.path === state.path);
      if (pIdx >= 0) state.placeIdx = pIdx;
      render();
      return true;
    } catch (e) {
      if (window.toast) window.toast("Launcher helper is not running");
      return false;
    }
  }

  function goHistoryBack() {
    if (state.histIdx > 0) {
      state.histIdx -= 1;
      navigateTo(state.history[state.histIdx], { fromHistory: true });
      return true;
    }
    if (state.parent && state.path !== state.parent) {
      navigateTo(state.parent);
      return true;
    }
    return false;
  }

  function goHistoryForward() {
    if (state.histIdx >= 0 && state.histIdx < state.history.length - 1) {
      state.histIdx += 1;
      navigateTo(state.history[state.histIdx], { fromHistory: true });
      return true;
    }
    return false;
  }

  function renderPlaces() {
    const box = $("#fb-places");
    if (!box) return;
    box.innerHTML = "";
    let lastGroup = "";
    state.places.forEach((p, k) => {
      if (p.group && p.group !== lastGroup) {
        lastGroup = p.group;
        const g = document.createElement("div");
        g.className = "fb-place-group";
        g.textContent = p.group;
        box.appendChild(g);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fb-place-btn"
        + (state.path === p.path ? " active" : "")
        + (state.focusZone === "places" && k === state.placeIdx ? " focus" : "");
      btn.setAttribute("aria-label", "Open " + p.name);

      const ic = document.createElement("span");
      ic.className = "fb-place-icon";
      ic.innerHTML = iconForPlace(p);

      const txt = document.createElement("span");
      txt.className = "fb-place-text";
      const nm = document.createElement("span");
      nm.className = "fb-place-name";
      nm.textContent = p.name;
      txt.appendChild(nm);
      if (p.sub) {
        const sub = document.createElement("span");
        sub.className = "fb-place-sub";
        sub.textContent = p.sub;
        txt.appendChild(sub);
      }
      btn.append(ic, txt);
      btn.addEventListener("click", () => {
        state.focusZone = "list";
        state.placeIdx = k;
        navigateTo(p.path);
      });
      box.appendChild(btn);
    });
  }

  function renderBreadcrumbs() {
    const bar = $("#fb-breadcrumbs");
    if (!bar) return;
    bar.innerHTML = "";
    if (!state.breadcrumbs.length) {
      const span = document.createElement("span");
      span.className = "fb-crumb-current";
      span.textContent = state.path || "Places";
      bar.appendChild(span);
      return;
    }
    state.breadcrumbs.forEach((c, idx) => {
      if (idx > 0) {
        const sep = document.createElement("span");
        sep.className = "fb-crumb-sep";
        sep.textContent = "›";
        bar.appendChild(sep);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fb-crumb" + (idx === state.breadcrumbs.length - 1 ? " current" : "");
      btn.textContent = c.name === "/" ? "Root" : c.name;
      btn.addEventListener("click", () => navigateTo(c.path));
      bar.appendChild(btn);
    });
  }

  function renderPreview() {
    const box = $("#fb-preview");
    if (!box) return;
    box.innerHTML = "";
    const entry = state.filteredEntries[state.listIdx];
    if (!entry) {
      box.innerHTML = '<div class="fb-preview-empty">Select a folder or file to inspect details</div>';
      return;
    }
    const thumb = document.createElement("div");
    thumb.className = "fb-preview-thumb";
    if (!entry.dir && entry.kind === "image") {
      const img = document.createElement("img");
      img.src = "/api/local-file?path=" + encodeURIComponent(entry.path);
      img.alt = entry.name;
      img.referrerPolicy = "no-referrer";
      thumb.appendChild(img);
    } else if (!entry.dir && entry.kind === "video") {
      const vid = document.createElement("video");
      vid.src = "/api/local-file?path=" + encodeURIComponent(entry.path);
      vid.muted = true;
      vid.loop = true;
      vid.autoplay = true;
      vid.playsInline = true;
      thumb.appendChild(vid);
    } else {
      const infoIcon = iconForEntry(entry);
      const wrap = document.createElement("div");
      wrap.className = "fb-preview-bigicon " + infoIcon.cls;
      wrap.innerHTML = infoIcon.svg;
      thumb.appendChild(wrap);
    }

    const title = document.createElement("div");
    title.className = "fb-preview-name";
    title.textContent = entry.name;

    const meta = document.createElement("div");
    meta.className = "fb-preview-meta";
    meta.innerHTML = `
      <div><span>Type</span><b>${entry.typeLabel || (entry.dir ? "Folder" : "File")}</b></div>
      <div><span>Size</span><b class="tabular">${entry.dir ? "Folder" : formatBytes(entry.size)}</b></div>
      <div><span>Modified</span><b>${formatDate(entry.mtime)}</b></div>
    `;

    const action = document.createElement("button");
    action.type = "button";
    action.className = "fb-choose-btn";
    action.textContent = entry.dir ? "Open Folder" : "Choose File";
    action.addEventListener("click", () => activateEntry(entry));

    box.append(thumb, title, meta, action);
  }

  function renderEntries() {
    const list = $("#fb-list");
    if (!list) return;
    list.innerHTML = "";
    if (!state.filteredEntries.length) {
      const empty = document.createElement("div");
      empty.className = "fb-empty";
      empty.textContent = state.query
        ? "No matching files in this folder."
        : "No matching folders or files (" + (MODE_LABELS[state.mode] || "Files") + ").";
      list.appendChild(empty);
      return;
    }

    state.filteredEntries.forEach((entry, k) => {
      const focused = state.focusZone === "list" && k === state.listIdx;
      const row = document.createElement("button");
      row.type = "button";
      row.className = "fb-row" + (focused ? " focus" : "");
      row.setAttribute("aria-label", entry.name + " " + (entry.typeLabel || ""));

      const icInfo = iconForEntry(entry);
      const ic = document.createElement("span");
      ic.className = "fb-row-icon " + icInfo.cls;
      ic.innerHTML = icInfo.svg;

      const name = document.createElement("span");
      name.className = "fb-row-name";
      name.textContent = entry.name;

      const kind = document.createElement("span");
      kind.className = "fb-row-type";
      kind.textContent = entry.typeLabel || (entry.dir ? "Folder" : "File");

      const size = document.createElement("span");
      size.className = "fb-row-size tabular";
      size.textContent = entry.dir ? "—" : formatBytes(entry.size);

      row.append(ic, name, kind, size);
      row.addEventListener("click", () => {
        state.focusZone = "list";
        if (state.listIdx === k) {
          activateEntry(entry);
        } else {
          state.listIdx = k;
          updateFocusSelection(true);
        }
      });
      row.addEventListener("dblclick", () => activateEntry(entry));
      list.appendChild(row);
    });

    const focusedEl = list.querySelector(".fb-row.focus");
    if (focusedEl) focusedEl.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  function schedulePreviewRender() {
    clearTimeout(previewDebounceTimer);
    previewDebounceTimer = setTimeout(() => {
      if (state.open) renderPreview();
    }, 85);
  }

  function updateFocusSelection(previewDirty) {
    const closeBtn = $("#fb-close-btn");
    if (closeBtn) {
      closeBtn.classList.toggle("focus", state.focusZone === "close");
    }
    const placesBox = $("#fb-places");
    if (placesBox) {
      const placeBtns = placesBox.querySelectorAll(".fb-place-btn");
      for (let idx = 0; idx < placeBtns.length; idx++) {
        const btn = placeBtns[idx];
        const on = state.focusZone === "places" && idx === state.placeIdx;
        if (btn.classList.contains("focus") !== on) {
          btn.classList.toggle("focus", on);
        }
        if (on) btn.scrollIntoView({ block: "nearest", behavior: "auto" });
      }
    }
    const listBox = $("#fb-list");
    if (listBox) {
      const rows = listBox.querySelectorAll(".fb-row");
      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const on = state.focusZone === "list" && idx === state.listIdx;
        if (row.classList.contains("focus") !== on) {
          row.classList.toggle("focus", on);
        }
        if (on) row.scrollIntoView({ block: "nearest", behavior: "auto" });
      }
    }
    if (previewDirty) schedulePreviewRender();
  }

  function render() {
    const titleEl = $("#fb-title");
    const modeEl = $("#fb-mode-label");
    if (titleEl) titleEl.textContent = state.title;
    if (modeEl) modeEl.textContent = MODE_LABELS[state.mode] || "Files";
    const upBtn = $("#fb-up-btn");
    if (upBtn) upBtn.disabled = !state.parent;
    renderPlaces();
    renderBreadcrumbs();
    renderEntries();
    renderPreview();
    updateFocusSelection(false);
  }

  function activateEntry(entry) {
    if (!entry) return;
    if (entry.dir) {
      navigateTo(entry.path);
    } else if (typeof state.onSelect === "function") {
      const cb = state.onSelect;
      close(false);
      cb(entry.path, entry);
    }
  }

  function open(opts) {
    state.open = true;
    state.title = opts.title || "Browse Files";
    state.mode = opts.mode || "exec";
    state.history = [];
    state.histIdx = -1;
    state.onSelect = opts.onSelect || null;
    state.onCancel = opts.onCancel || null;
    state.focusZone = "list";
    $("#fb-modal").classList.remove("hidden");
    navigateTo(opts.startPath || "");
  }

  function close(triggerCancel = true) {
    clearTimeout(previewDebounceTimer);
    state.open = false;
    $("#fb-modal").classList.add("hidden");
    if (triggerCancel && typeof state.onCancel === "function") {
      state.onCancel();
    }
  }

  function handleAction(action) {
    if (!state.open) return false;
    if (action === "back") {
      close(true);
      return true;
    }
    if (action === "prevTab") {
      goHistoryBack();
      return true;
    }
    if (action === "nextTab") {
      goHistoryForward();
      return true;
    }

    if (state.focusZone === "close") {
      if (action === "confirm") {
        close(true);
        return true;
      }
      if (action === "down") {
        state.focusZone = state.filteredEntries.length ? "list" : "places";
      } else if (action === "left") {
        state.focusZone = "places";
      } else if (action === "right" && state.filteredEntries.length) {
        state.focusZone = "list";
      }
      updateFocusSelection(false);
      return true;
    }

    if (state.focusZone === "places") {
      if (action === "up") {
        if (state.placeIdx > 0) state.placeIdx--;
        else state.focusZone = "close";
      }
      else if (action === "down" && state.placeIdx < state.places.length - 1) state.placeIdx++;
      else if (action === "right") state.focusZone = "list";
      else if (action === "confirm") {
        const p = state.places[state.placeIdx];
        if (p) { state.focusZone = "list"; navigateTo(p.path); }
        return true;
      }
      updateFocusSelection(false);
      return true;
    }

    // List zone
    const n = state.filteredEntries.length;
    if (action === "left") {
      state.focusZone = "places";
      updateFocusSelection(false);
      return true;
    }
    const prevIdx = state.listIdx;
    if (action === "up") {
      if (n > 0 && state.listIdx > 0) state.listIdx--;
      else state.focusZone = "close";
    }
    else if (action === "down" && state.listIdx < n - 1) state.listIdx++;
    else if (action === "confirm") {
      if (n && state.filteredEntries[state.listIdx]) {
        activateEntry(state.filteredEntries[state.listIdx]);
      }
      return true;
    }
    updateFocusSelection(state.listIdx !== prevIdx);
    return true;
  }

  function bindStaticControls() {
    const upBtn = $("#fb-up-btn");
    if (upBtn) upBtn.addEventListener("click", () => { if (state.parent) navigateTo(state.parent); });
    const closeBtn = $("#fb-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", () => close(true));
    const filterInput = $("#fb-filter");
    if (filterInput) {
      filterInput.addEventListener("input", () => {
        state.query = filterInput.value;
        applyFilter();
        renderEntries();
        renderPreview();
      });
    }
  }

  window.FileBrowser = {
    open,
    close,
    isOpen: () => state.open,
    handleAction,
    bindStaticControls,
  };
})();
