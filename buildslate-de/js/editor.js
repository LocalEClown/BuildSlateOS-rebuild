/* Pencil Icon Live Edit Mode (WYSIWYG Editor), HUD Positioning, Drag & Drop, Row/Card/Theme/Font/Audio Controls */
(function () {
  const $ = (s) => document.querySelector(s);

  let active = false;
  let activeTab = "layout"; // "layout" | "rows" | "hud" | "background" | "type"
  let selectedHud = "heroInfo";
  let grabbedCard = null; // { rowId, itemId } for controller/keyboard reorder
  let dragCard = null;    // { rowId, itemId } for HTML5 drag-and-drop
  let dragRowId = null;
  let ctx = null;         // injected from app.js
  let fontsCache = null;

  function init(appCtx) {
    ctx = appCtx;
    bindToolbar();
    bindHudDirectDrag();
  }

  function isActive() { return active; }
  function getSelectedHud() { return selectedHud; }
  function getGrabbedCard() { return grabbedCard; }
  function setGrabbedCard(val) { grabbedCard = val; }

  function toggle(force) {
    if (!ctx) return;
    const ui = ctx.getUi();
    if (ui.editLock && (force === undefined || force === true)) {
      ctx.toast("Editing is locked (Kiosk Mode). Unlock in Settings.");
      return;
    }
    const next = typeof force === "boolean" ? force : !active;
    active = next;
    grabbedCard = null;
    document.body.classList.toggle("edit-mode", active);
    const btn = $("#edit-toggle-btn");
    if (btn) btn.setAttribute("aria-pressed", String(active));
    const drawer = $("#edit-drawer");
    if (drawer) drawer.classList.toggle("hidden", !active);

    if (active) {
      if (!fontsCache) fetchFonts();
      renderDrawer();
    } else {
      ctx.persistUiConfig();
    }
    ctx.renderAll();
  }

  async function fetchFonts() {
    try {
      const r = await fetch("/api/fonts");
      const j = await r.json();
      fontsCache = Array.isArray(j.fonts) ? j.fonts : [];
      if (active && activeTab === "type") renderDrawer();
    } catch (e) {
      fontsCache = [];
    }
  }

  function commit(mutator) {
    const ui = ctx.getUi();
    ctx.history.push(ui);
    mutator(ui);
    ctx.applyStyles();
    ctx.renderAll();
    if (active) renderDrawer();
    ctx.scheduleSave();
  }

  function undo() {
    const prev = ctx.history.undo(ctx.getUi());
    if (!prev) return;
    ctx.setUi(prev);
    ctx.applyStyles();
    ctx.renderAll();
    renderDrawer();
    ctx.scheduleSave();
    ctx.toast("Undid change");
  }

  function redo() {
    const next = ctx.history.redo(ctx.getUi());
    if (!next) return;
    ctx.setUi(next);
    ctx.applyStyles();
    ctx.renderAll();
    renderDrawer();
    ctx.scheduleSave();
    ctx.toast("Redid change");
  }

  function bindToolbar() {
    const undoBtn = $("#edit-undo-btn");
    const redoBtn = $("#edit-redo-btn");
    const addRowBtn = $("#edit-new-row-btn");
    const exportBtn = $("#edit-export-btn");
    const importBtn = $("#edit-import-btn");
    const importFile = $("#import-file-input");
    const doneBtn = $("#edit-done-btn");

    if (undoBtn) undoBtn.addEventListener("click", undo);
    if (redoBtn) redoBtn.addEventListener("click", redo);
    if (addRowBtn) addRowBtn.addEventListener("click", () => openRowModal(null));
    if (doneBtn) doneBtn.addEventListener("click", () => toggle(false));

    if (exportBtn) {
      exportBtn.addEventListener("click", async () => {
        try {
          const r = await fetch("/api/config/export");
          const text = await r.text();
          const blob = new Blob([text], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "buildslate-de-config.json";
          a.click();
          URL.revokeObjectURL(a.href);
          ctx.toast("Exported config.json");
        } catch (e) {
          const blob = new Blob([JSON.stringify({ ui: ctx.getUi() }, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "buildslate-de-config.json";
          a.click();
          ctx.toast("Exported local profile");
        }
      });
    }

    if (importBtn && importFile) {
      importBtn.addEventListener("click", () => importFile.click());
      importFile.addEventListener("change", async () => {
        const f = importFile.files && importFile.files[0];
        if (!f) return;
        try {
          const parsed = JSON.parse(await f.text());
          await applyImportedConfig(parsed);
        } catch (e) {
          ctx.toast("Invalid JSON profile");
        }
        importFile.value = "";
      });
    }

    document.querySelectorAll(".edit-tab-btn").forEach((b) => {
      b.addEventListener("click", () => {
        activeTab = b.dataset.tab;
        renderDrawer();
      });
    });
  }

  async function applyImportedConfig(parsed) {
    if (!parsed || typeof parsed !== "object") {
      ctx.toast("Invalid config file");
      return;
    }
    const uiPatch = parsed.ui && typeof parsed.ui === "object" ? parsed.ui : parsed;
    try {
      const r = await fetch("/api/config/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: parsed.ui ? parsed : { ui: uiPatch } }),
      });
      if (r.ok) {
        await ctx.reloadLibrary(null);
      }
    } catch (e) {}
    ctx.history.push(ctx.getUi());
    ctx.setUi(window.LauncherState.normalizeUiConfig(uiPatch));
    ctx.applyStyles();
    ctx.renderAll();
    renderDrawer();
    ctx.toast("Imported config.json profile");
  }

  /* ---------- Direct pointer dragging for HUD elements in Edit Mode ---------- */
  function bindHudDirectDrag() {
    document.querySelectorAll("[data-hud]").forEach((el) => {
      el.addEventListener("pointerdown", (e) => {
        if (!active) return;
        // Let buttons inside topbar still click if not dragging
        if (e.target.closest("button") && el.dataset.hud === "topbar") return;
        const hk = el.dataset.hud;
        selectedHud = hk;
        activeTab = "hud";
        renderDrawer();

        const startX = e.clientX;
        const startY = e.clientY;
        const ui = ctx.getUi();
        const origX = ui.hud[hk].x || 0;
        const origY = ui.hud[hk].y || 0;
        let moved = false;

        const onMove = (ev) => {
          const z = parseFloat(document.documentElement.style.zoom) || 1;
          const dx = Math.round((ev.clientX - startX) / z);
          const dy = Math.round((ev.clientY - startY) / z);
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
            if (!moved) {
              ctx.history.push(ctx.getUi());
              moved = true;
            }
            ui.hud[hk].x = Math.max(-600, Math.min(600, origX + dx));
            ui.hud[hk].y = Math.max(-400, Math.min(400, origY + dy));
            ctx.applyStyles();
            updateHudInputDisplays();
          }
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          if (moved) ctx.scheduleSave();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
    });
  }

  function updateHudInputDisplays() {
    const ui = ctx.getUi();
    const h = ui.hud[selectedHud];
    if (!h) return;
    const xEl = $("#hud-x-slider");
    const yEl = $("#hud-y-slider");
    const xVal = $("#hud-x-val");
    const yVal = $("#hud-y-val");
    if (xEl) xEl.value = h.x;
    if (yEl) yEl.value = h.y;
    if (xVal) xVal.textContent = h.x + "px";
    if (yVal) yVal.textContent = h.y + "px";
  }

  /* ---------- Row & Card Drag-and-Drop / Reordering ---------- */
  function attachRowDnD(rowEl, rowObj) {
    if (!active) return;
    const handle = rowEl.querySelector(".row-drag-handle");
    if (handle) {
      handle.setAttribute("draggable", "true");
      handle.addEventListener("dragstart", (e) => {
        dragRowId = rowObj.id;
        dragCard = null;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", rowObj.id);
        rowEl.classList.add("dragging");
      });
      handle.addEventListener("dragend", () => {
        dragRowId = null;
        rowEl.classList.remove("dragging");
        document.querySelectorAll(".shelf.drop-target").forEach((s) => s.classList.remove("drop-target"));
      });
    }

    rowEl.addEventListener("dragover", (e) => {
      if (!active) return;
      if (dragRowId && dragRowId !== rowObj.id) {
        e.preventDefault();
        rowEl.classList.add("drop-target");
      } else if (dragCard) {
        e.preventDefault();
        rowEl.classList.add("drop-target");
      }
    });
    rowEl.addEventListener("dragleave", () => rowEl.classList.remove("drop-target"));
    rowEl.addEventListener("drop", (e) => {
      e.preventDefault();
      rowEl.classList.remove("drop-target");
      if (dragRowId && dragRowId !== rowObj.id) {
        reorderRows(dragRowId, rowObj.id);
        dragRowId = null;
      } else if (dragCard) {
        moveCardToRow(dragCard.itemId, dragCard.rowId, rowObj.id, null);
        dragCard = null;
      }
    });
  }

  function attachCardDnD(tileEl, rowObj, item) {
    if (!active) return;
    tileEl.setAttribute("draggable", "true");
    tileEl.addEventListener("dragstart", (e) => {
      e.stopPropagation();
      dragCard = { rowId: rowObj.id, itemId: item.id };
      dragRowId = null;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", item.id);
      tileEl.classList.add("dragging");
    });
    tileEl.addEventListener("dragend", () => {
      dragCard = null;
      tileEl.classList.remove("dragging");
      document.querySelectorAll(".tile.drop-target, .shelf.drop-target").forEach((el) => el.classList.remove("drop-target"));
    });
    tileEl.addEventListener("dragover", (e) => {
      if (!dragCard || dragCard.itemId === item.id) return;
      e.preventDefault();
      e.stopPropagation();
      tileEl.classList.add("drop-target");
    });
    tileEl.addEventListener("dragleave", () => tileEl.classList.remove("drop-target"));
    tileEl.addEventListener("drop", (e) => {
      if (!dragCard || dragCard.itemId === item.id) return;
      e.preventDefault();
      e.stopPropagation();
      tileEl.classList.remove("drop-target");
      moveCardToRow(dragCard.itemId, dragCard.rowId, rowObj.id, item.id);
      dragCard = null;
    });
  }

  function reorderRows(sourceId, targetId) {
    commit((ui) => {
      const s = ui.rows.findIndex((r) => r.id === sourceId);
      const t = ui.rows.findIndex((r) => r.id === targetId);
      if (s < 0 || t < 0 || s === t) return;
      const [moved] = ui.rows.splice(s, 1);
      ui.rows.splice(t, 0, moved);
    });
  }

  function shiftRow(rowId, delta) {
    commit((ui) => {
      const idx = ui.rows.findIndex((r) => r.id === rowId);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= ui.rows.length) return;
      const [moved] = ui.rows.splice(idx, 1);
      ui.rows.splice(target, 0, moved);
    });
  }

  function moveCardToRow(itemId, fromRowId, toRowId, beforeItemId) {
    commit((ui) => {
      const allItems = ctx.getItems();
      const fromRow = ui.rows.find((r) => r.id === fromRowId);
      const toRow = ui.rows.find((r) => r.id === toRowId);
      if (!toRow) return;

      // Ensure cardOrder arrays are materialized for affected rows
      const ensureOrder = (row) => {
        const current = window.LauncherState.resolveRowItems(row, allItems, ctx.getTopTab(), ui).map((x) => x.id);
        ui.cardOrder[row.id] = current;
        return ui.cardOrder[row.id];
      };

      const targetOrder = ensureOrder(toRow);
      if (fromRowId !== toRowId && fromRow) {
        const srcOrder = ensureOrder(fromRow);
        const sIdx = srcOrder.indexOf(itemId);
        if (sIdx >= 0) srcOrder.splice(sIdx, 1);
        if (fromRow.filter === "manual") {
          fromRow.itemIds = fromRow.itemIds.filter((x) => x !== itemId);
        }
        if (!toRow.itemIds.includes(itemId)) {
          toRow.itemIds.push(itemId);
        }
      }

      const existingIdx = targetOrder.indexOf(itemId);
      if (existingIdx >= 0) targetOrder.splice(existingIdx, 1);
      if (beforeItemId) {
        const bIdx = targetOrder.indexOf(beforeItemId);
        if (bIdx >= 0) targetOrder.splice(bIdx, 0, itemId);
        else targetOrder.push(itemId);
      } else {
        targetOrder.push(itemId);
      }
    });
  }

  function shiftGrabbedCard(rowObj, itemId, delta) {
    if (!ctx || !rowObj || !itemId || (delta !== -1 && delta !== 1)) {
      return { moved: false, newIdx: -1 };
    }
    const ui = ctx.getUi();
    const allItems = ctx.getItems();
    const resolved = window.LauncherState.resolveRowItems(rowObj, allItems, ctx.getTopTab(), ui);
    const ids = resolved.map((x) => x.id);
    const idx = ids.indexOf(itemId);

    if (idx < 0 || itemId === "__add" || itemId === "empty") {
      return { moved: false, newIdx: idx };
    }

    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= ids.length) {
      return { moved: false, newIdx: idx };
    }

    const neighborId = ids[targetIdx];
    if (neighborId === "__add" || neighborId === "empty") {
      return { moved: false, newIdx: idx };
    }

    if (rowObj.id === "row-main" || rowObj.builtin) {
      const favs = Array.isArray(ui.favs) ? ui.favs.slice() : [];
      const itemFavIdx = favs.indexOf(itemId);
      const neighborFavIdx = favs.indexOf(neighborId);
      if (itemFavIdx < 0 || neighborFavIdx < 0) {
        return { moved: false, newIdx: idx };
      }
      const fTmp = favs[itemFavIdx];
      favs[itemFavIdx] = favs[neighborFavIdx];
      favs[neighborFavIdx] = fTmp;
      ui.favs = favs;
    }

    const order = ids.slice();
    const tmp = order[idx];
    order[idx] = order[targetIdx];
    order[targetIdx] = tmp;
    if (!ui.cardOrder) ui.cardOrder = {};
    ui.cardOrder[rowObj.id] = order;

    return { moved: true, newIdx: targetIdx };
  }

  /* ---------- Card Layout Modal (Title, Row Placement, Shortcut to Game Options) ---------- */
  function openCardModal(item, rowObj) {
    const modal = $("#card-modal");
    if (!modal) return;
    $("#card-modal-title").textContent = "Card Layout: " + item.title;
    const body = $("#card-modal-body");
    body.innerHTML = "";

    const renameRow = document.createElement("div");
    renameRow.className = "cm-group";
    renameRow.innerHTML = `<label class="cm-label" for="cm-title-input">Display Title</label>
      <div class="cm-inline"><input id="cm-title-input" type="text" maxlength="80" value="${escapeHtml(item.title)}"><button type="button" id="cm-rename-btn" class="ed-btn primary">Rename</button></div>`;
    body.appendChild(renameRow);

    const ui = ctx.getUi();
    const rowGroup = document.createElement("div");
    rowGroup.className = "cm-group";
    const rowOpts = ui.rows.map((r) => `<option value="${escapeHtml(r.id)}" ${rowObj && r.id === rowObj.id ? "selected" : ""}>${escapeHtml(r.title)}</option>`).join("");
    rowGroup.innerHTML = `<label class="cm-label" for="cm-row-select">Pin / Move to Row</label>
      <div class="cm-inline"><select id="cm-row-select">${rowOpts}</select><button type="button" id="cm-move-row-btn" class="ed-btn">Add / Move</button></div>`;
    body.appendChild(rowGroup);

    const optGroup = document.createElement("div");
    optGroup.className = "cm-group";
    optGroup.innerHTML = `<div class="cm-label">Artwork & Category</div>
      <button type="button" id="cm-open-options" class="ed-btn">Open Game Options (Box Art, SteamGridDB, Game/App)</button>`;
    body.appendChild(optGroup);

    if (item.added) {
      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "ed-btn danger";
      rmBtn.textContent = "Remove Added Game from Launcher";
      rmBtn.addEventListener("click", async () => {
        await fetch("/api/remove-game", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) });
        modal.classList.add("hidden");
        await ctx.reloadLibrary(null);
        ctx.toast("Removed " + item.title);
      });
      body.appendChild(rmBtn);
    }

    modal.classList.remove("hidden");

    $("#cm-rename-btn").addEventListener("click", async () => {
      const title = $("#cm-title-input").value.trim();
      await fetch("/api/set-item-meta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, title }) });
      modal.classList.add("hidden");
      await ctx.reloadLibrary(item.id);
      ctx.toast("Updated title");
    });

    $("#cm-open-options").addEventListener("click", () => {
      modal.classList.add("hidden");
      window.GameDetails.open(item, "options");
    });

    $("#cm-move-row-btn").addEventListener("click", () => {
      const targetRowId = $("#cm-row-select").value;
      moveCardToRow(item.id, rowObj ? rowObj.id : targetRowId, targetRowId, null);
      modal.classList.add("hidden");
      ctx.toast("Updated row placement");
    });

    $("#card-modal-close").onclick = () => modal.classList.add("hidden");
  }

  /* ---------- Row Create / Edit Modal ---------- */
  function openRowModal(rowObj) {
    const modal = $("#row-modal");
    if (!modal) return;
    const isNew = !rowObj;
    const draft = rowObj ? JSON.parse(JSON.stringify(rowObj)) : {
      id: "row-" + Date.now(),
      title: "Custom Shelf",
      filter: "manual",
      layout: "carousel",
      aspect: "inherit",
      cardScale: 1.0,
      visibleCards: 6,
      hideTitle: false,
      itemIds: [],
      builtin: false,
    };

    $("#row-modal-title").textContent = isNew ? "Create Custom Row" : "Edit Row: " + draft.title;
    const body = $("#row-modal-body");
    body.innerHTML = `
      <div class="cm-group">
        <label class="cm-label" for="rm-title">Row Title</label>
        <input id="rm-title" type="text" maxlength="48" value="${escapeHtml(draft.title)}">
      </div>
      <div class="cm-group">
        <label class="cm-label" for="rm-filter">Source Filter</label>
        <select id="rm-filter">
          <option value="manual" ${draft.filter === "manual" ? "selected" : ""}>Custom (Manually Added / Dragged Cards)</option>
          <option value="all_with_add" ${draft.filter === "all_with_add" ? "selected" : ""}>All Library + Add Tile</option>
          <option value="all" ${draft.filter === "all" ? "selected" : ""}>All Library</option>
          <option value="games" ${draft.filter === "games" ? "selected" : ""}>All Games</option>
          <option value="steam" ${draft.filter === "steam" ? "selected" : ""}>Steam Games</option>
          <option value="gog_nonsteam" ${draft.filter === "gog_nonsteam" ? "selected" : ""}>GOG & Non-Steam</option>
          <option value="emulator" ${draft.filter === "emulator" ? "selected" : ""}>Emulators</option>
          <option value="added" ${draft.filter === "added" ? "selected" : ""}>Added Games</option>
          <option value="apps" ${draft.filter === "apps" ? "selected" : ""}>Apps & Streaming</option>
          <option value="favorites" ${draft.filter === "favorites" ? "selected" : ""}>Favorites</option>
        </select>
      </div>
      <div class="cm-grid2">
        <div class="cm-group">
          <label class="cm-label" for="rm-layout">Row Layout</label>
          <select id="rm-layout">
            <option value="carousel" ${draft.layout === "carousel" ? "selected" : ""}>Horizontal Carousel</option>
            <option value="grid" ${draft.layout === "grid" ? "selected" : ""}>Multi-Row Grid</option>
          </select>
        </div>
        <div class="cm-group">
          <label class="cm-label" for="rm-aspect">Card Aspect Ratio</label>
          <select id="rm-aspect">
            <option value="inherit" ${draft.aspect === "inherit" ? "selected" : ""}>Inherit Global</option>
            <option value="2:3" ${draft.aspect === "2:3" ? "selected" : ""}>Portrait (2:3)</option>
            <option value="16:9" ${draft.aspect === "16:9" ? "selected" : ""}>Landscape (16:9)</option>
            <option value="1:1" ${draft.aspect === "1:1" ? "selected" : ""}>Square (1:1)</option>
          </select>
        </div>
      </div>
      <div class="cm-grid2">
        <div class="cm-group">
          <label class="cm-label" for="rm-scale">Card Scale (<span id="rm-scale-val">${draft.cardScale.toFixed(2)}x</span>)</label>
          <input id="rm-scale" type="range" min="0.7" max="1.45" step="0.05" value="${draft.cardScale}">
        </div>
        <div class="cm-group">
          <label class="cm-label" for="rm-count">Cards Per View (<span id="rm-count-val">${draft.visibleCards}</span>)</label>
          <input id="rm-count" type="range" min="3" max="10" step="1" value="${draft.visibleCards}">
        </div>
      </div>
      <label class="ed-check"><input id="rm-hidetitle" type="checkbox" ${draft.hideTitle ? "checked" : ""}> Hide Row Title</label>
      <div class="cm-actions">
        <button type="button" id="rm-save" class="ed-btn primary">${isNew ? "Create Row" : "Save Row"}</button>
        ${!isNew ? '<button type="button" id="rm-delete" class="ed-btn danger">Delete Row</button>' : ""}
      </div>
    `;
    modal.classList.remove("hidden");

    $("#rm-scale").addEventListener("input", (e) => { $("#rm-scale-val").textContent = Number(e.target.value).toFixed(2) + "x"; });
    $("#rm-count").addEventListener("input", (e) => { $("#rm-count-val").textContent = e.target.value; });

    $("#rm-save").addEventListener("click", () => {
      const updated = {
        ...draft,
        title: $("#rm-title").value.trim() || "Untitled Row",
        filter: $("#rm-filter").value,
        layout: $("#rm-layout").value,
        aspect: $("#rm-aspect").value,
        cardScale: Number($("#rm-scale").value),
        visibleCards: Number($("#rm-count").value),
        hideTitle: $("#rm-hidetitle").checked,
      };
      commit((ui) => {
        if (isNew) ui.rows.push(updated);
        else {
          const k = ui.rows.findIndex((r) => r.id === updated.id);
          if (k >= 0) ui.rows[k] = updated;
        }
      });
      modal.classList.add("hidden");
    });

    const del = $("#rm-delete");
    if (del) {
      del.addEventListener("click", () => {
        commit((ui) => {
          ui.rows = ui.rows.filter((r) => r.id !== draft.id);
        });
        modal.classList.add("hidden");
      });
    }
    $("#row-modal-close").onclick = () => modal.classList.add("hidden");
  }

  /* ---------- Live Edit Studio Drawer ---------- */
  function renderDrawer() {
    const body = $("#edit-drawer-body");
    if (!body) return;
    const ui = ctx.getUi();

    const undoBtn = $("#edit-undo-btn");
    const redoBtn = $("#edit-redo-btn");
    if (undoBtn) undoBtn.disabled = !ctx.history.canUndo();
    if (redoBtn) redoBtn.disabled = !ctx.history.canRedo();

    document.querySelectorAll(".edit-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === activeTab);
    });

    if (activeTab === "layout") {
      body.innerHTML = `
        <div class="ed-section">
          <div class="ed-sec-title">Margins & Spacing</div>
          ${sliderHtml("ed-mtop", "Top Margin", ui.layout.marginTop, 20, 220, 2, "px")}
          ${sliderHtml("ed-mleft", "Left Margin", ui.layout.marginLeft, 20, 180, 2, "px")}
          ${sliderHtml("ed-rspace", "Vertical Row Spacing", ui.layout.rowSpacing, 8, 80, 2, "px")}
          ${sliderHtml("ed-cgap", "Horizontal Card Gap", ui.layout.cardGap, 6, 48, 2, "px")}
          ${sliderHtml("ed-cradius", "Card Corner Radius", ui.layout.cardRadius, 0, 36, 1, "px")}
          ${sliderHtml("ed-cheight", "Card Base Height", ui.layout.cardBaseHeight, 140, 360, 4, "px")}
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Profile & Safety</div>
          <label class="ed-check"><input id="ed-herometa" type="checkbox" ${ui.showHeroMeta ? "checked" : ""}> Show Game Source & Favorite Metadata</label>
          <label class="ed-check"><input id="ed-autohide" type="checkbox" ${ui.autoHideEmptyRows ? "checked" : ""}> Auto-hide empty rows outside Edit Mode</label>
          <label class="ed-check"><input id="ed-lock" type="checkbox" ${ui.editLock ? "checked" : ""}> Lock Edit Mode (Kiosk Mode)</label>
        </div>
      `;
      bindSlider("ed-mtop", (v) => (ui.layout.marginTop = v), "px");
      bindSlider("ed-mleft", (v) => (ui.layout.marginLeft = v), "px");
      bindSlider("ed-rspace", (v) => (ui.layout.rowSpacing = v), "px");
      bindSlider("ed-cgap", (v) => (ui.layout.cardGap = v), "px");
      bindSlider("ed-cradius", (v) => (ui.layout.cardRadius = v), "px");
      bindSlider("ed-cheight", (v) => (ui.layout.cardBaseHeight = v), "px");
      $("#ed-herometa").addEventListener("change", (e) => commit((u) => { u.showHeroMeta = e.target.checked; }));
      $("#ed-autohide").addEventListener("change", (e) => commit((u) => { u.autoHideEmptyRows = e.target.checked; }));
      $("#ed-lock").addEventListener("change", (e) => {
        commit((u) => { u.editLock = e.target.checked; });
        if (e.target.checked) toggle(false);
      });
      return;
    }

    if (activeTab === "rows") {
      const rowsHtml = ui.rows.map((r, idx) => `
        <div class="ed-row-item">
          <span class="ed-row-name">${escapeHtml(r.title)} <small>${r.layout} · ${r.filter}</small></span>
          <div class="ed-row-acts">
            <button type="button" class="ed-mini" data-rmove="${r.id}" data-dir="-1" ${idx === 0 ? "disabled" : ""} aria-label="Move ${escapeHtml(r.title)} up">↑</button>
            <button type="button" class="ed-mini" data-rmove="${r.id}" data-dir="1" ${idx === ui.rows.length - 1 ? "disabled" : ""} aria-label="Move ${escapeHtml(r.title)} down">↓</button>
            <button type="button" class="ed-mini" data-redit="${r.id}">Edit</button>
          </div>
        </div>
      `).join("");

      body.innerHTML = `
        <div class="ed-section">
          <div class="ed-sec-head">
            <span class="ed-sec-title">Shelves & Rows</span>
            <button type="button" id="ed-add-row-inline" class="ed-mini primary">+ Add Row</button>
          </div>
          <div class="ed-row-list">${rowsHtml}</div>
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Card Appearance & Focus Effects</div>
          <div class="ed-field">
            <label for="ed-aspect">Aspect Ratio</label>
            <select id="ed-aspect">
              <option value="2:3" ${ui.cards.aspectRatio === "2:3" ? "selected" : ""}>Portrait (2:3)</option>
              <option value="16:9" ${ui.cards.aspectRatio === "16:9" ? "selected" : ""}>Landscape (16:9)</option>
              <option value="1:1" ${ui.cards.aspectRatio === "1:1" ? "selected" : ""}>Square (1:1)</option>
            </select>
          </div>
          <div class="ed-field">
            <label for="ed-titleplace">Card Title Placement</label>
            <select id="ed-titleplace">
              <option value="auto" ${ui.cards.titlePlacement === "auto" ? "selected" : ""}>Poster-First (Hide on Cover Art)</option>
              <option value="below" ${ui.cards.titlePlacement === "below" ? "selected" : ""}>Below Card</option>
              <option value="overlay" ${ui.cards.titlePlacement === "overlay" ? "selected" : ""}>Overlaid at Bottom</option>
              <option value="focus" ${ui.cards.titlePlacement === "focus" ? "selected" : ""}>Visible Only on Focus</option>
              <option value="hidden" ${ui.cards.titlePlacement === "hidden" ? "selected" : ""}>Hidden</option>
            </select>
          </div>
          <div class="ed-field">
            <label for="ed-scrollalign">Scroll Alignment</label>
            <select id="ed-scrollalign">
              <option value="center" ${ui.layout.scrollAlign === "center" ? "selected" : ""}>Centered</option>
              <option value="left" ${ui.layout.scrollAlign === "left" ? "selected" : ""}>Left-Locked</option>
            </select>
          </div>
          ${sliderHtml("ed-fscale", "Active Zoom Scale", ui.cards.focusScale, 1.0, 1.25, 0.01, "x")}
          ${sliderHtml("ed-fborder", "Focus Border Width", ui.cards.focusBorderThickness, 0, 6, 1, "px")}
          ${sliderHtml("ed-fglow", "Focus Glow Intensity", ui.cards.focusGlow, 0, 48, 2, "px")}
          ${sliderHtml("ed-fdim", "Unfocused Dimming", ui.cards.unfocusedDim, 0.25, 1.0, 0.05, "")}
          <div class="ed-field">
            <label for="ed-fcolor">Focus Border Color</label>
            <div class="ed-color-row">
              <input id="ed-fcolor" type="color" value="${ui.cards.focusBorderColor || ui.accentColor}">
              <button type="button" id="ed-fcolor-reset" class="ed-mini">Use Accent</button>
            </div>
          </div>
        </div>
      `;

      $("#ed-add-row-inline").addEventListener("click", () => openRowModal(null));
      body.querySelectorAll("[data-rmove]").forEach((b) => {
        b.addEventListener("click", () => shiftRow(b.dataset.rmove, Number(b.dataset.dir)));
      });
      body.querySelectorAll("[data-redit]").forEach((b) => {
        b.addEventListener("click", () => {
          const r = ui.rows.find((x) => x.id === b.dataset.redit);
          if (r) openRowModal(r);
        });
      });
      $("#ed-aspect").addEventListener("change", (e) => commit((u) => { u.cards.aspectRatio = e.target.value; }));
      $("#ed-titleplace").addEventListener("change", (e) => commit((u) => { u.cards.titlePlacement = e.target.value; }));
      $("#ed-scrollalign").addEventListener("change", (e) => commit((u) => { u.layout.scrollAlign = e.target.value; }));
      bindSlider("ed-fscale", (v) => (ui.cards.focusScale = v), "x");
      bindSlider("ed-fborder", (v) => (ui.cards.focusBorderThickness = v), "px");
      bindSlider("ed-fglow", (v) => (ui.cards.focusGlow = v), "px");
      bindSlider("ed-fdim", (v) => (ui.cards.unfocusedDim = v), "");
      $("#ed-fcolor").addEventListener("input", (e) => {
        ui.cards.focusBorderColor = e.target.value;
        ctx.applyStyles();
      });
      $("#ed-fcolor").addEventListener("change", (e) => commit((u) => { u.cards.focusBorderColor = e.target.value; }));
      $("#ed-fcolor-reset").addEventListener("click", () => commit((u) => { u.cards.focusBorderColor = ""; }));
      return;
    }

    if (activeTab === "hud") {
      const h = ui.hud[selectedHud] || ui.hud.heroInfo;
      const hudNames = {
        heroInfo: "Active Game Title & Meta",
        clock: "Clock & Date Widget",
        topbar: "Top Status & Filter Bar",
        dock: "Bottom Favorites Dock",
      };
      const anchors = [
        ["top-left", "Top-Left"], ["top-center", "Top-Center"], ["top-right", "Top-Right"],
        ["center-left", "Center-Left"], ["bottom-left", "Bottom-Left"], ["bottom-center", "Bottom-Center"], ["bottom-right", "Bottom-Right"],
      ];
      body.innerHTML = `
        <div class="ed-section">
          <div class="ed-sec-title">Click any HUD element on screen, or choose:</div>
          <div class="ed-hud-pills">
            ${Object.keys(hudNames).map((k) => `<button type="button" class="ed-mini ${k === selectedHud ? "primary" : ""}" data-hudsel="${k}">${hudNames[k]}</button>`).join("")}
          </div>
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">${hudNames[selectedHud]}</div>
          ${sliderHtml("hud-x-slider", "X Offset", h.x || 0, -600, 600, 4, "px", "hud-x-val")}
          ${sliderHtml("hud-y-slider", "Y Offset", h.y || 0, -400, 400, 4, "px", "hud-y-val")}
          ${sliderHtml("hud-fs-slider", "Font Size", h.fontSize || 24, 11, 96, 1, "px")}
          <div class="ed-sec-title" style="margin-top:10px">Corner Anchor Presets</div>
          <div class="ed-anchor-grid">
            ${anchors.map(([id, label]) => `<button type="button" class="ed-mini ${h.anchor === id ? "primary" : ""}" data-anchor="${id}">${label}</button>`).join("")}
            <button type="button" id="hud-reset-btn" class="ed-mini">Reset Pos</button>
          </div>
          <label class="ed-check" style="margin-top:10px"><input id="hud-vis" type="checkbox" ${h.visible !== false ? "checked" : ""}> Visible on Screen</label>
        </div>
      `;

      body.querySelectorAll("[data-hudsel]").forEach((b) => {
        b.addEventListener("click", () => { selectedHud = b.dataset.hudsel; renderDrawer(); ctx.renderAll(); });
      });
      bindSlider("hud-x-slider", (v) => { ui.hud[selectedHud].x = v; }, "px", "hud-x-val");
      bindSlider("hud-y-slider", (v) => { ui.hud[selectedHud].y = v; }, "px", "hud-y-val");
      bindSlider("hud-fs-slider", (v) => { ui.hud[selectedHud].fontSize = v; }, "px");
      body.querySelectorAll("[data-anchor]").forEach((b) => {
        b.addEventListener("click", () => commit((u) => {
          u.hud[selectedHud].anchor = b.dataset.anchor;
          u.hud[selectedHud].x = 0;
          u.hud[selectedHud].y = 0;
        }));
      });
      $("#hud-reset-btn").addEventListener("click", () => commit((u) => {
        u.hud[selectedHud] = Object.assign({}, window.LauncherState.DEFAULT_HUD[selectedHud]);
      }));
      $("#hud-vis").addEventListener("change", (e) => commit((u) => { u.hud[selectedHud].visible = e.target.checked; }));
      return;
    }

    if (activeTab === "background") {
      const bg = ui.background;
      body.innerHTML = `
        <div class="ed-section">
          <div class="ed-sec-title">Backdrop Mode</div>
          <div class="ed-field">
            <label for="bg-mode">Source</label>
            <select id="bg-mode">
              <option value="dynamic" ${bg.mode === "dynamic" ? "selected" : ""}>Dynamic Game Hero Crossfade</option>
              <option value="hybrid" ${bg.mode === "hybrid" ? "selected" : ""}>Dynamic Hero + Fallback Wallpaper</option>
              <option value="wallpaper" ${bg.mode === "wallpaper" ? "selected" : ""}>Static Custom Wallpaper</option>
              <option value="video" ${bg.mode === "video" ? "selected" : ""}>Looping Custom Video / GIF</option>
            </select>
          </div>
          <div class="ed-btn-pair">
            <button type="button" id="bg-pick-wall" class="ed-btn">Choose Wallpaper</button>
            <button type="button" id="bg-pick-vid" class="ed-btn">Choose Video / GIF</button>
          </div>
          <div class="ed-path-note">${escapeHtml(bg.mode === "video" ? (bg.videoPath || "No custom video selected") : (bg.wallpaperPath || "No custom wallpaper selected"))}</div>
          <label class="ed-check"><input id="bg-gamevid" type="checkbox" ${bg.enableGameVideo ? "checked" : ""}> Play Game Trailers on Focus</label>
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Image Filters & Scrim</div>
          ${sliderHtml("bg-blur", "Gaussian Blur", bg.blur, 0, 40, 1, "px")}
          ${sliderHtml("bg-dim", "Dark Vignette Dimmer", bg.dimmer, 0, 95, 1, "%")}
          ${sliderHtml("bg-bright", "Brightness", bg.brightness, 40, 150, 2, "%")}
          ${sliderHtml("bg-contrast", "Contrast", bg.contrast, 60, 160, 2, "%")}
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Theme & Accent</div>
          <div class="ed-field">
            <label for="ed-theme">Theme Preset</label>
            <select id="ed-theme">
              <option value="dark" ${ui.theme === "dark" ? "selected" : ""}>Dark Slate</option>
              <option value="midnight" ${ui.theme === "midnight" ? "selected" : ""}>Midnight Blue</option>
              <option value="black" ${ui.theme === "black" ? "selected" : ""}>OLED Black</option>
              <option value="light" ${ui.theme === "light" ? "selected" : ""}>Light Frosted</option>
            </select>
          </div>
          <div class="ed-field">
            <label for="ed-accent">Accent Color</label>
            <div class="ed-color-row">
              <input id="ed-accent" type="color" value="${ui.accentColor}">
              ${["#6ee7ff", "#a78bfa", "#a3e635", "#fb7185", "#fbbf24"].map((c) => `<button type="button" class="ed-swatch" style="background:${c}" data-swatch="${c}" aria-label="Accent ${c}"></button>`).join("")}
            </div>
          </div>
        </div>
      `;

      $("#bg-mode").addEventListener("change", (e) => commit((u) => { u.background.mode = e.target.value; ctx.refreshMedia(true); }));
      $("#bg-gamevid").addEventListener("change", (e) => commit((u) => { u.background.enableGameVideo = e.target.checked; ctx.refreshMedia(true); }));
      $("#bg-pick-wall").addEventListener("click", () => {
        window.FileBrowser.open({
          title: "Choose Background Wallpaper",
          mode: "image",
          onSelect: (path) => commit((u) => {
            u.background.wallpaperPath = path;
            if (u.background.mode === "dynamic") u.background.mode = "wallpaper";
            ctx.refreshMedia(true);
          }),
        });
      });
      $("#bg-pick-vid").addEventListener("click", () => {
        window.FileBrowser.open({
          title: "Choose Looping Video / GIF",
          mode: "video",
          onSelect: (path) => commit((u) => {
            u.background.videoPath = path;
            u.background.mode = "video";
            ctx.refreshMedia(true);
          }),
        });
      });
      bindSlider("bg-blur", (v) => (ui.background.blur = v), "px");
      bindSlider("bg-dim", (v) => (ui.background.dimmer = v), "%");
      bindSlider("bg-bright", (v) => (ui.background.brightness = v), "%");
      bindSlider("bg-contrast", (v) => (ui.background.contrast = v), "%");
      $("#ed-theme").addEventListener("change", (e) => commit((u) => { u.theme = e.target.value; }));
      $("#ed-accent").addEventListener("input", (e) => { ui.accentColor = e.target.value; ctx.applyStyles(); });
      $("#ed-accent").addEventListener("change", (e) => commit((u) => { u.accentColor = e.target.value; }));
      body.querySelectorAll("[data-swatch]").forEach((b) => {
        b.addEventListener("click", () => commit((u) => { u.accentColor = b.dataset.swatch; }));
      });
      return;
    }

    if (activeTab === "type") {
      const tp = ui.typography;
      const wg = ui.widgets;
      const au = ui.audio;
      const fontOpts = [
        { value: "system", label: "System UI Default" },
        { value: "Plus Jakarta Sans", label: "Plus Jakarta Sans" },
        { value: "Outfit", label: "Outfit" },
        { value: "Manrope", label: "Manrope" },
        { value: "JetBrains Mono", label: "JetBrains Mono" },
      ];
      (fontsCache || []).forEach((f) => {
        fontOpts.push({ value: "local:" + f.path, label: f.name + " (Local " + f.ext.toUpperCase() + ")" });
      });

      const currentFontVal = tp.customFontPath ? "local:" + tp.customFontPath : tp.fontFamily;

      body.innerHTML = `
        <div class="ed-section">
          <div class="ed-sec-title">Typography & Glassmorphism</div>
          <div class="ed-field">
            <label for="tp-font">Font Family</label>
            <select id="tp-font">
              ${fontOpts.map((o) => `<option value="${escapeHtml(o.value)}" ${currentFontVal === o.value ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}
            </select>
          </div>
          <button type="button" id="tp-pick-font" class="ed-btn">Load .ttf / .otf Font File…</button>
          <div class="ed-field" style="margin-top:8px">
            <label for="tp-weight">Font Weight</label>
            <select id="tp-weight">
              <option value="300" ${tp.fontWeight === 300 ? "selected" : ""}>300 Light</option>
              <option value="400" ${tp.fontWeight === 400 ? "selected" : ""}>400 Regular</option>
              <option value="500" ${tp.fontWeight === 500 ? "selected" : ""}>500 Medium</option>
              <option value="600" ${tp.fontWeight === 600 ? "selected" : ""}>600 SemiBold</option>
              <option value="700" ${tp.fontWeight === 700 ? "selected" : ""}>700 Bold</option>
            </select>
          </div>
          <label class="ed-check"><input id="tp-shadow" type="checkbox" ${tp.dropShadow ? "checked" : ""}> Text Drop Shadow</label>
          ${sliderHtml("tp-glass", "Glassmorphism Blur", Math.min(12, Number(tp.glassBlur) || 0), 0, 12, 1, "px")}
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Top Status Bar Widgets</div>
          <label class="ed-check"><input id="wg-clock" type="checkbox" ${wg.showClock ? "checked" : ""}> Show Clock</label>
          <label class="ed-check"><input id="wg-24h" type="checkbox" ${wg.clock24h ? "checked" : ""}> 24-Hour Clock Format</label>
          <label class="ed-check"><input id="wg-date" type="checkbox" ${wg.showDate ? "checked" : ""}> Show Date</label>
          <label class="ed-check"><input id="wg-icons" type="checkbox" ${wg.showStatusIcons ? "checked" : ""}> Show Controller & Audio Status Icons</label>
        </div>
        <div class="ed-section">
          <div class="ed-sec-title">Audio & UI Navigation SFX</div>
          <label class="ed-check"><input id="au-music" type="checkbox" ${au.enableMusic ? "checked" : ""}> Game Background Music</label>
          <label class="ed-check"><input id="au-sfx" type="checkbox" ${au.enableSfx ? "checked" : ""}> UI Navigation Sound Effects</label>
          <div class="ed-field">
            <label for="au-preset">Navigation Sound Pack</label>
            <select id="au-preset">
              ${window.LauncherAudio.SFX_PRESETS.map((p) => `<option value="${p.id}" ${(au.sfxPreset || "glass") === p.id ? "selected" : ""}>${p.label}</option>`).join("")}
            </select>
          </div>
          ${sliderHtml("au-vol", "SFX Volume", Math.round(au.sfxVolume * 100), 5, 100, 5, "%")}
          <div class="ed-btn-pair">
            <button type="button" id="au-pick-move" class="ed-mini">Move SFX (.wav/.ogg)</button>
            <button type="button" id="au-pick-ok" class="ed-mini">Confirm SFX</button>
            <button type="button" id="au-pick-back" class="ed-mini">Back SFX</button>
            <button type="button" id="au-reset-sfx" class="ed-mini">Use Built-in</button>
          </div>
        </div>
      `;

      $("#tp-font").addEventListener("change", (e) => {
        const val = e.target.value;
        commit((u) => {
          if (val.startsWith("local:")) {
            u.typography.customFontPath = val.slice(6);
            u.typography.customFontName = val.split("/").pop().replace(/\.[^.]+$/, "");
            u.typography.fontFamily = "custom";
          } else {
            u.typography.customFontPath = "";
            u.typography.customFontName = "";
            u.typography.fontFamily = val;
          }
        });
      });
      $("#tp-pick-font").addEventListener("click", () => {
        window.FileBrowser.open({
          title: "Choose Custom Font (.ttf / .otf)",
          mode: "font",
          onSelect: (path) => commit((u) => {
            u.typography.customFontPath = path;
            u.typography.customFontName = path.split("/").pop().replace(/\.[^.]+$/, "");
            u.typography.fontFamily = "custom";
          }),
        });
      });
      $("#tp-weight").addEventListener("change", (e) => commit((u) => { u.typography.fontWeight = Number(e.target.value); }));
      $("#tp-shadow").addEventListener("change", (e) => commit((u) => { u.typography.dropShadow = e.target.checked; }));
      bindSlider("tp-glass", (v) => {
        ui.typography.glassBlur = Math.max(0, Math.min(12, v));
        ui.typography.glassBlurCustomized = true;
      }, "px");

      $("#wg-clock").addEventListener("change", (e) => commit((u) => { u.widgets.showClock = e.target.checked; }));
      $("#wg-24h").addEventListener("change", (e) => commit((u) => { u.widgets.clock24h = e.target.checked; }));
      $("#wg-date").addEventListener("change", (e) => commit((u) => { u.widgets.showDate = e.target.checked; }));
      $("#wg-icons").addEventListener("change", (e) => commit((u) => { u.widgets.showStatusIcons = e.target.checked; }));

      $("#au-music").addEventListener("change", (e) => commit((u) => {
        u.audio.enableMusic = e.target.checked;
        ctx.refreshMedia(true);
        window.LauncherAudio.showAudioOsd("Theme Music", u.audio.enableMusic ? "On" : "Off", u.audio.enableMusic ? 1 : 0, u.audio, true);
      }));
      $("#au-sfx").addEventListener("change", (e) => commit((u) => {
        u.audio.enableSfx = e.target.checked;
        window.LauncherAudio.showAudioOsd("UI Sounds", u.audio.enableSfx ? "On" : "Off", u.audio.enableSfx ? 1 : 0, u.audio, false);
      }));
      $("#au-preset").addEventListener("change", (e) => commit((u) => {
        u.audio.sfxPreset = e.target.value;
        u.audio.enableSfx = true;
        window.LauncherAudio.playSfx("move", u.audio);
        window.LauncherAudio.showAudioOsd("Sound Pack", window.LauncherAudio.getPresetLabel(u.audio.sfxPreset), undefined, u.audio, false);
      }));
      bindSlider("au-vol", (v) => {
        ui.audio.sfxVolume = v / 100;
        window.LauncherAudio.showAudioOsd("SFX Volume", v + "%", ui.audio.sfxVolume, ui.audio, true);
      }, "%");

      const pickSfx = (key, label) => {
        window.FileBrowser.open({
          title: "Choose " + label + " Sound (.wav / .ogg)",
          mode: "audio",
          onSelect: (path) => commit((u) => { u.audio[key] = path; u.audio.sfxPreset = "custom"; }),
        });
      };
      $("#au-pick-move").addEventListener("click", () => pickSfx("sfxMovePath", "Move"));
      $("#au-pick-ok").addEventListener("click", () => pickSfx("sfxConfirmPath", "Confirm"));
      $("#au-pick-back").addEventListener("click", () => pickSfx("sfxBackPath", "Back"));
      $("#au-reset-sfx").addEventListener("click", () => commit((u) => {
        u.audio.sfxPreset = "glass";
        u.audio.sfxMovePath = "";
        u.audio.sfxMoveData = "";
        u.audio.sfxMoveName = "";
        u.audio.sfxConfirmPath = "";
        u.audio.sfxConfirmData = "";
        u.audio.sfxConfirmName = "";
        u.audio.sfxBackPath = "";
        u.audio.sfxBackData = "";
        u.audio.sfxBackName = "";
      }));
    }
  }

  function sliderHtml(id, label, value, min, max, step, unit, valId) {
    const vid = valId || (id + "-val");
    const display = Number(step) < 1 ? Number(value).toFixed(2) : String(value);
    return `
      <div class="ed-slider-row">
        <div class="ed-slider-head"><label for="${id}">${label}</label><span id="${vid}" class="tabular">${display}${unit}</span></div>
        <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">
      </div>
    `;
  }

  function bindSlider(id, setter, unit, valId) {
    const el = document.getElementById(id);
    if (!el) return;
    const vid = valId || (id + "-val");
    let pushed = false;
    el.addEventListener("input", (e) => {
      if (!pushed) {
        ctx.history.push(ctx.getUi());
        pushed = true;
      }
      const v = Number(e.target.value);
      setter(v);
      const vEl = document.getElementById(vid);
      if (vEl) vEl.textContent = (Number(el.step) < 1 ? v.toFixed(2) : String(v)) + unit;
      ctx.applyStyles();
    });
    el.addEventListener("change", () => {
      pushed = false;
      ctx.scheduleSave();
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  window.LiveEditor = {
    init,
    isActive,
    toggle,
    undo,
    redo,
    getSelectedHud,
    getGrabbedCard,
    setGrabbedCard,
    attachRowDnD,
    attachCardDnD,
    shiftRow,
    shiftGrabbedCard,
    moveCardToRow,
    openCardModal,
    openRowModal,
    renderDrawer,
    applyImportedConfig,
  };
})();
