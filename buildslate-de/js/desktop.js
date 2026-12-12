/* BuildSlateDE v0.7.16 — Native Linux Desktop Environment Shell Controller
 * Control Center mirrors Settings 2's exact 3-pane layout, card UI, and
 * controller/keyboard state machine (nav <-> nav-foot <-> cards <-> editing),
 * plus automatic in-app GitHub update launch + session relogin/restart.
 */
(function () {
  const $ = (s, r = document) => r.querySelector(s);

  const ARROW_LEFT_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;
  const ARROW_RIGHT_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;

  const DE_TABS = [
    { id: "session", label: "Session & Install", desc: "System status, one-click GitHub updates, Wayland/X11 compositor, and native installer" },
    { id: "displays", label: "Displays", desc: "Monitors, resolution, refresh rate, scaling, HDR/VRR, Night Light, and brightness" },
    { id: "network", label: "Wi-Fi & Network", desc: "Wireless networks, Ethernet connection, IP address, and VPN integration" },
    { id: "bluetooth", label: "Bluetooth", desc: "Pair and manage wireless controllers, headphones, and keyboards" },
    { id: "audio", label: "Audio Devices", desc: "PipeWire / PulseAudio default output sinks and microphone inputs" },
    { id: "storage", label: "Storage & Drives", desc: "Mounted NVMe, SSD, and USB drives with safe eject and file browser access" },
    { id: "power", label: "Power & Security", desc: "Linux power profile, sleep timer, and Lock Screen PIN" },
  ];

  const state = {
    hubOpen: false,
    hubPane: "nav", // "nav" | "nav-foot" | "cards"
    hubCatIdx: 0,
    hubCardIdx: 0,
    hubMultiIdx: 0,
    hubFootIdx: 0,
    hubEditing: false,
    hubVertLockUntil: 0,
    hubCards: [],
    wifiPwDraft: "",
    pinDraft: "",
    updateInfo: null,
    updateStatus: null,
    updatePollTimer: null,
    winOpen: false,
    winFocusIdx: 0,
    locked: false,
    lockTimer: null,
    session: null,
    displays: null,
    network: null,
    bluetooth: null,
    audio: null,
    storage: [],
    notifications: [],
    unreadNotifs: 0,
    windows: [],
    wifiPromptSsid: null,
    selectedDisplayOutput: "",
    initialized: false,
    hooks: {
      toast: (m) => console.log("[BuildSlateDE]", m),
      openFileBrowser: null,
      openGuide: null,
      openPower: null,
      openOsk: null,
      getUiScale: null,
      getEffectiveUiScale: null,
      setUiScale: null,
      playSfx: () => {},
      onOverlayChange: () => {},
      onUpdateChange: () => {},
    },
  };

  function currentVersion() {
    const raw = (state.session && state.session.version) || (window.LIBRARY && window.LIBRARY.version) || "0.7.16";
    return String(raw).replace(/^v/i, "");
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatUptime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${Math.max(1, m)}m`;
  }

  function formatRelTime(ts) {
    const diff = Math.max(0, Math.floor((Date.now() - Number(ts || Date.now())) / 1000));
    if (diff < 60) return "Just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    return `${Math.floor(diff / 3600)}h ago`;
  }

  async function apiGet(url) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      const j = await r.json();
      return j || { ok: false };
    } catch {
      return { ok: false };
    }
  }

  async function apiPost(url, payload) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      });
      const j = await r.json().catch(() => ({ ok: false }));
      return { status: r.status, ok: r.ok && j.ok !== false, data: j };
    } catch {
      return { status: 0, ok: false, data: { ok: false, error: "Network request failed" } };
    }
  }

  /* ---------- Top Bar Native DE System Tray ---------- */
  function renderTray() {
    const host = $("#de-tray-slot");
    if (!host) return;
    const sess = state.session || {};
    const winCount = Number(sess.openWindowCount ?? state.windows.length ?? 0);
    const unread = Number(state.unreadNotifs || 0);
    const wifiOn = sess.wifiEnabled !== false;
    const btOn = sess.bluetoothPowered !== false;
    const btConn = Number(sess.bluetoothConnectedCount || 0);
    const bat = sess.battery;

    const batHtml = bat && bat.present
      ? `<button type="button" id="de-tray-power" class="st-icon-btn de-tray-btn" title="Battery ${bat.percent}%${bat.charging ? " (Charging)" : ""} · Power &amp; Security" aria-label="Battery ${bat.percent} percent">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="18" height="10" rx="2"/><line x1="22" y1="11" x2="22" y2="13"/>${bat.charging ? '<path d="M11 9l-2 3h4l-2 3"/>' : `<rect x="4.5" y="9.5" width="${Math.max(2, Math.round((bat.percent / 100) * 13))}" height="5" rx="1" fill="currentColor" stroke="none"/>`}</svg>
          <span class="de-tray-txt tabular">${bat.percent}%</span>
        </button>`
      : "";

    host.innerHTML = `
      <button type="button" id="de-tray-windows" class="st-icon-btn de-tray-btn ${winCount > 0 ? "active" : ""}" title="Open Windows Overview (Alt+Tab)" aria-label="Open Windows (${winCount})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/></svg>
        <span class="de-tray-txt tabular">${winCount}</span>
      </button>
      <button type="button" id="de-tray-wifi" class="st-icon-btn de-tray-btn ${wifiOn ? "active" : ""}" title="${wifiOn ? (sess.activeSsid ? "Wi-Fi: " + sess.activeSsid : "Wi-Fi Connected") : "Wi-Fi Off"}" aria-label="Wi-Fi and Network">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0114.08 0"/><path d="M1.42 9a16 16 0 0121.16 0"/><path d="M8.53 16.11a6 6 0 016.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>
      </button>
      <button type="button" id="de-tray-bt" class="st-icon-btn de-tray-btn ${btOn ? "active" : ""}" title="Bluetooth ${btOn ? (btConn > 0 ? `(${btConn} connected)` : "On") : "Off"}" aria-label="Bluetooth Devices">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/></svg>
      </button>
      ${batHtml}
      <button type="button" id="de-tray-notifs" class="st-icon-btn de-tray-btn ${unread > 0 ? "active" : ""}" title="Desktop Notifications (${unread} unread)" aria-label="Desktop Notifications (${unread} unread)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>
        ${unread > 0 ? `<span class="de-tray-count tabular">${unread}</span>` : ""}
      </button>
      <button type="button" id="de-tray-hub" class="st-icon-btn de-tray-btn" title="Desktop Control Center (Displays, Wi-Fi, Bluetooth, Storage, Session)" aria-label="Open Desktop Control Center">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
      </button>
    `;

    $("#de-tray-windows")?.addEventListener("click", () => openWindows());
    $("#de-tray-wifi")?.addEventListener("click", () => open("network"));
    $("#de-tray-bt")?.addEventListener("click", () => open("bluetooth"));
    $("#de-tray-power")?.addEventListener("click", () => open("power"));
    $("#de-tray-hub")?.addEventListener("click", () => open("session"));
    $("#de-tray-notifs")?.addEventListener("click", () => {
      if (typeof state.hooks.openGuide === "function") {
        state.hooks.openGuide("notifs");
      } else {
        open("session");
      }
    });
  }

  /* ---------- Refreshers ---------- */
  async function refreshSession() {
    const j = await apiGet("/api/desktop/session");
    if (j && j.ok) {
      state.session = j;
      if (typeof j.unreadNotifications === "number") state.unreadNotifs = j.unreadNotifications;
      const badge = $("#de-hub-version-badge");
      if (badge && j.version) badge.textContent = "v" + String(j.version).replace(/^v/i, "");
      renderTray();
    }
    return state.session;
  }

  async function refreshNotifications() {
    const j = await apiGet("/api/desktop/notifications");
    if (j && j.ok) {
      state.notifications = Array.isArray(j.notifications) ? j.notifications : [];
      state.unreadNotifs = Number(j.unread || 0);
      renderTray();
    }
    renderNotifications();
    return state.notifications;
  }

  async function refreshWindows() {
    const j = await apiGet("/api/desktop/windows");
    if (j && j.ok) {
      state.windows = Array.isArray(j.windows) ? j.windows : [];
      if (state.session) state.session.openWindowCount = state.windows.length;
      renderTray();
    }
    if (state.winOpen) renderWindowsModal();
    return state.windows;
  }

  async function refreshActiveHubTab() {
    const tab = (DE_TABS[state.hubCatIdx] || DE_TABS[0]).id;
    if (tab === "session" || tab === "power") {
      await refreshSession();
    } else if (tab === "displays") {
      const j = await apiGet("/api/desktop/displays");
      if (j && j.ok) {
        state.displays = j;
        if (!state.selectedDisplayOutput && Array.isArray(j.displays) && j.displays[0]) {
          state.selectedDisplayOutput = j.displays[0].output;
        }
      }
    } else if (tab === "network") {
      const j = await apiGet("/api/desktop/network");
      if (j && j.ok) state.network = j;
    } else if (tab === "bluetooth") {
      const j = await apiGet("/api/desktop/bluetooth");
      if (j && j.ok) state.bluetooth = j;
    } else if (tab === "audio") {
      const j = await apiGet("/api/desktop/audio-devices");
      if (j && j.ok) state.audio = j;
    } else if (tab === "storage") {
      const j = await apiGet("/api/desktop/storage");
      if (j && j.ok) state.storage = Array.isArray(j.drives) ? j.drives : [];
    }
    if (state.hubOpen) renderHub();
  }

  function notifyUpdateChange() {
    if (state.hubOpen) renderHub();
    if (typeof state.hooks.onUpdateChange === "function") {
      try {
        state.hooks.onUpdateChange(getUpdateCardUiState());
      } catch {}
    }
  }

  function getUpdateCardUiState() {
    const ver = String(currentVersion() || "0.7.16").replace(/^v/i, "");
    const curTag = `v${ver}`;
    const upd = state.updateInfo || null;
    const ust = state.updateStatus || null;
    const stage = String((ust && ust.stage) || "idle");
    const stageFallbackPct = {
      checking: 15,
      starting: 8,
      downloading: 35,
      extracting: 68,
      installing: 86,
      restarting: 100,
      done: 100,
    };
    const isBusy = Boolean((ust && ust.running) || stage === "checking" || stage === "restarting" || stage === "done");

    if (isBusy) {
      const rawPct = ust && typeof ust.progressPct === "number" && Number.isFinite(ust.progressPct)
        ? ust.progressPct
        : (stageFallbackPct[stage] ?? 20);
      const pct = Math.max(2, Math.min(100, Math.round(rawPct)));
      const targetVer = String((ust && ust.latestVersion) || (upd && upd.latestVersion) || curTag);
      const stageWords = {
        checking: "Checking for updates…",
        starting: `Starting update ${targetVer}…`,
        downloading: `Downloading ${targetVer}…`,
        extracting: `Extracting ${targetVer}…`,
        installing: `Installing ${targetVer}…`,
        restarting: `Installed ${targetVer} · Restarting…`,
        done: `Installed ${targetVer} · Complete`,
      };
      const actionLabel = stage === "checking"
        ? "Checking…"
        : (stage === "restarting" || stage === "done")
          ? "Restarting…"
          : `Updating… ${pct}%`;
      return {
        mode: "busy",
        label: stage === "checking" ? "Checking for Updates" : `Updating BuildSlateDE (${targetVer})`,
        desc: String((ust && ust.message) || stageWords[stage] || "Updating BuildSlateDE…"),
        actionLabel,
        actionVariant: "busy",
        disabled: true,
        progressPct: pct,
        progressLabel: `${stageWords[stage] || "Updating…"} (${pct}%)`,
      };
    }

    if (upd && upd.updateAvailable) {
      const latestTag = String(upd.latestVersion || curTag);
      const errMsg = stage === "error" && ust && (ust.error || ust.message);
      return {
        mode: "install",
        label: `Update Available (${latestTag})`,
        desc: errMsg
          ? `${errMsg} — press Install and Update to retry.`
          : `New release ${latestTag} found (Installed: ${upd.currentVersion || curTag}). Press Install and Update to apply and relogin.`,
        actionLabel: "Install and Update",
        actionVariant: "ready",
        disabled: false,
        progressPct: null,
        progressLabel: "",
      };
    }

    let desc = `Installed: ${curTag} · Repository: LocalEClown/BuildSlateOS-rebuild`;
    if (stage === "error" && ust && (ust.error || ust.message)) {
      desc = String(ust.error || ust.message);
    } else if (ust && ust.message) {
      desc = String(ust.message);
    } else if (upd) {
      desc = `Up to date: ${upd.latestVersion || curTag} (Installed: ${upd.currentVersion || curTag})`;
    }

    return {
      mode: "check",
      label: "System Update",
      desc,
      actionLabel: "Check Updates",
      actionVariant: "default",
      disabled: false,
      progressPct: null,
      progressLabel: "",
    };
  }

  /* ---------- Live In-App Updater ---------- */
  function stopUpdatePoller() {
    if (state.updatePollTimer) {
      clearInterval(state.updatePollTimer);
      state.updatePollTimer = null;
    }
  }

  function startUpdatePoller() {
    stopUpdatePoller();
    state.updatePollTimer = setInterval(async () => {
      const st = await apiGet("/api/desktop/update/status");
      if (!st || !st.ok) return;
      state.updateStatus = st;
      notifyUpdateChange();
      if (!st.running) {
        stopUpdatePoller();
        if (st.stage === "restarting" || st.stage === "done") {
          state.hooks.toast(st.message || "Update installed! Restarting session…");
          if (st.shouldReloadShell) {
            setTimeout(() => window.location.reload(), 1100);
          }
        } else if (st.stage === "error") {
          state.hooks.toast(st.error || st.message || "Update failed");
        }
      }
    }, 350);
  }

  async function checkUpdates() {
    if (state.updateStatus && state.updateStatus.running) return;
    state.updateStatus = {
      ok: true,
      running: true,
      stage: "checking",
      progressPct: 15,
      message: "Checking LocalEClown/BuildSlateOS-rebuild releases on GitHub…",
    };
    notifyUpdateChange();
    const res = await apiGet("/api/desktop/update/check");
    if (res && res.ok) {
      state.updateInfo = res;
      state.updateStatus = {
        ok: true,
        running: false,
        stage: "checked",
        progressPct: 0,
        message: res.updateAvailable
          ? `New release ${res.latestVersion} is ready (Installed: ${res.currentVersion})`
          : `Up to date: ${res.latestVersion} (Current: ${res.currentVersion})`,
      };
      state.hooks.toast(
        res.updateAvailable
          ? `Update ${res.latestVersion} found — ready to Install and Update!`
          : `Up to date (${res.latestVersion})`
      );
    } else {
      state.updateStatus = {
        ok: false,
        running: false,
        stage: "error",
        progressPct: 0,
        error: "Could not reach GitHub update server",
      };
    }
    notifyUpdateChange();
  }

  async function launchUpdate() {
    if (state.updateStatus && state.updateStatus.running) return;
    state.updateStatus = {
      ok: true,
      running: true,
      stage: "starting",
      progressPct: 8,
      latestVersion: (state.updateInfo && state.updateInfo.latestVersion) || `v${currentVersion()}`,
      message: "Launching in-app update from LocalEClown/BuildSlateOS-rebuild…",
    };
    notifyUpdateChange();
    state.hooks.toast("Installing BuildSlateDE update…");
    const r = await apiPost("/api/desktop/update/apply", {
      assetUrl: (state.updateInfo && state.updateInfo.assetUrl) || "",
      latestVersion: (state.updateInfo && state.updateInfo.latestVersion) || "",
    });
    if (r.ok) {
      state.updateStatus = r.data;
      notifyUpdateChange();
      if (r.data && r.data.running) {
        startUpdatePoller();
      } else if (r.data && (r.data.stage === "restarting" || r.data.stage === "done")) {
        state.hooks.toast(r.data.message || "Update installed! Restarting session…");
        if (r.data.shouldReloadShell) {
          setTimeout(() => window.location.reload(), 1100);
        }
      }
    } else {
      state.updateStatus = {
        ok: false,
        running: false,
        stage: "error",
        progressPct: 0,
        error: (r.data && (r.data.error || r.data.message)) || "Update failed to launch",
      };
      state.hooks.toast(state.updateStatus.error);
      notifyUpdateChange();
    }
  }

  /* ---------- Live Slide-in OS Notification Popup ---------- */
  function showNotifPopup(appName, title, body) {
    const stack = $("#de-notif-stack");
    if (!stack) return;
    const card = document.createElement("div");
    card.className = "de-notif-toast";
    card.setAttribute("role", "status");
    card.innerHTML = `
      <div class="de-notif-toast-head">
        <span class="de-notif-app">${escHtml(appName || "BuildSlateDE")}</span>
        <span class="de-notif-time">Now</span>
      </div>
      <strong>${escHtml(title || "Notification")}</strong>
      ${body ? `<p>${escHtml(body)}</p>` : ""}
    `;
    stack.prepend(card);
    requestAnimationFrame(() => card.classList.add("in"));
    setTimeout(() => {
      card.classList.remove("in");
      setTimeout(() => card.remove(), 260);
    }, 4200);
  }

  /* ---------- Notification Center Inside Quick Guide Bar ---------- */
  function renderNotifications() {
    const listEl = $("#guide-notifs-list");
    if (!listEl) return;
    const items = state.notifications || [];
    if (!items.length) {
      listEl.innerHTML = `<div class="guide-task-empty">No notifications right now. Hardware events, Wi-Fi changes, and app alerts appear here.</div>`;
      return;
    }
    listEl.innerHTML = items.map((n) => `
      <div class="de-notif-item ${n.read ? "" : "unread"}" data-notif-id="${escHtml(n.id)}">
        <div class="de-notif-item-head">
          <span class="de-notif-app">${escHtml(n.app)}</span>
          <span class="de-notif-time tabular">${escHtml(formatRelTime(n.timestamp))}</span>
        </div>
        <strong class="de-notif-title">${escHtml(n.title)}</strong>
        ${n.body ? `<p class="de-notif-body">${escHtml(n.body)}</p>` : ""}
        <div class="de-notif-acts">
          <button type="button" class="ed-mini" data-notif-dismiss="${escHtml(n.id)}">Dismiss</button>
        </div>
      </div>
    `).join("");

    listEl.querySelectorAll("[data-notif-dismiss]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await apiPost("/api/desktop/notifications/dismiss", { id: btn.dataset.notifDismiss });
        if (res.ok) {
          state.notifications = res.data.notifications || [];
          state.unreadNotifs = Number(res.data.unread || 0);
          renderTray();
          renderNotifications();
        }
      });
    });
  }

  /* ---------- Control Center Card Descriptors (Settings 2 Exact Pattern) ---------- */
  function getHubCards() {
    const tab = (DE_TABS[state.hubCatIdx] || DE_TABS[0]).id;
    const ver = currentVersion();

    if (tab === "session") {
      const s = state.session || {
        version: ver,
        isDesktopSession: true,
        sessionType: "wayland",
        compositor: "labwc",
        preferredCompositor: "auto",
        shellBackend: "webkitgtk",
        preferredShell: "auto",
        deInstalled: true,
        autologinEnabled: false,
        hostname: "couch-linux",
        username: "deck",
        distro: "Linux",
        kernel: "Linux",
        uptimeSec: 0,
        cpu: "Detecting…",
        gpu: "Detecting…",
        ramTotalGb: 16,
        availableSessions: [],
      };
      const otherSessions = (s.availableSessions || []).filter((x) => !x.active);
      const updUi = getUpdateCardUiState();

      const compOpts = [
        { value: "auto", label: "Auto (kwin_wayland → labwc)" },
        { value: "kwin_wayland", label: "kwin_wayland" },
        { value: "labwc", label: "labwc" },
        { value: "gamescope", label: "gamescope" },
        { value: "cage", label: "cage" },
        { value: "openbox", label: "openbox (X11)" },
      ];
      const shellOpts = [
        { value: "auto", label: "Auto (WebKitGTK → Chromium)" },
        { value: "webkitgtk", label: "Native WebKitGTK" },
        { value: "qtwebengine", label: "Native Qt6 WebEngine" },
        { value: "chromium", label: "Chromium Kiosk" },
        { value: "firefox", label: "Firefox Kiosk" },
      ];

      const cards = [
        {
          sectionHeader: "System Update (LocalEClown/BuildSlateOS-rebuild)",
          label: updUi.label,
          desc: updUi.desc,
          progressPct: updUi.progressPct,
          progressLabel: updUi.progressLabel,
          action: true,
          actionVariant: updUi.actionVariant,
          actionDisabled: updUi.disabled,
          getActionLabel: () => updUi.actionLabel,
          run: () => {
            if (updUi.disabled) return;
            if (updUi.mode === "install") launchUpdate();
            else checkUpdates();
          },
        },
        {
          sectionHeader: "Compositor & Native Shell Host",
          label: "Wayland / X11 Compositor",
          desc: "Select compositor backend for desktop sessions and gamescope HDR/FSR",
          getOptions: () => compOpts,
          getIndex: () => Math.max(0, compOpts.findIndex((o) => o.value === (s.preferredCompositor || "auto"))),
          setIndex: async (idx) => {
            const choice = compOpts[idx].value;
            const r = await apiPost("/api/desktop/session-config", { preferredCompositor: choice });
            if (r.ok) {
              await refreshSession();
              state.hooks.toast("Compositor set to " + choice);
            }
          },
        },
        {
          label: "Desktop Shell Renderer",
          desc: "Native WebKitGTK / Qt6 borderless host removes external browser chrome",
          getOptions: () => shellOpts,
          getIndex: () => Math.max(0, shellOpts.findIndex((o) => o.value === (s.preferredShell || "auto"))),
          setIndex: async (idx) => {
            const choice = shellOpts[idx].value;
            const r = await apiPost("/api/desktop/session-config", { preferredShell: choice });
            if (r.ok) {
              await refreshSession();
              state.hooks.toast("Shell renderer set to " + choice);
            }
          },
        },
        {
          label: "Boot Directly into BuildSlateDE (SDDM Auto-Login)",
          desc: "Skip display manager login prompt on boot and launch BuildSlateDE automatically",
          getOptions: () => [{ value: false, label: "Disabled" }, { value: true, label: "Enabled" }],
          getIndex: () => (s.autologinEnabled ? 1 : 0),
          setIndex: async (idx) => {
            const next = idx === 1;
            const r = await apiPost("/api/desktop/session-config", { autologinEnabled: next });
            if (r.ok) {
              await refreshSession();
              state.hooks.toast(next ? "SDDM Auto-Login enabled" : "SDDM Auto-Login disabled");
            }
          },
        },
        {
          sectionHeader: "System Overview",
          label: "Session Mode",
          desc: `${(s.sessionType || "wayland").toUpperCase()} · ${s.compositor || "labwc"} · ${s.shellBackend || "webkitgtk"}`,
          readonly: true,
          getReadonlyLabel: () => (s.isDesktopSession ? "Native Linux DE" : "App Window Mode"),
        },
        {
          label: "Operating System",
          desc: `${s.kernel || "Linux"} · Up ${formatUptime(s.uptimeSec)}`,
          readonly: true,
          getReadonlyLabel: () => s.distro || "Linux",
        },
        {
          label: "Hardware & Login",
          desc: `${s.cpu || "CPU"} · ${s.gpu || "GPU"} · ${Number(s.ramTotalGb || 16)} GB RAM`,
          readonly: true,
          getReadonlyLabel: () => `${s.username || "user"}@${s.hostname || "linux"}`,
        },
        {
          sectionHeader: "Installer & Diagnostics",
          label: `Download BuildSlateDE v${ver} Package`,
          desc: `Download buildslate-de-v${ver}-linux.tar.gz for offline or fresh Linux installation`,
          action: true,
          getActionLabel: () => "Download",
          run: () => {
            const a = document.createElement("a");
            a.href = "/api/download-linux-bundle";
            a.download = `buildslate-de-v${ver}-linux.tar.gz`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            state.hooks.toast(`Downloading buildslate-de-v${ver}-linux.tar.gz…`);
          },
        },
        {
          label: "Send Test Notification",
          desc: "Preview native BuildSlateDE slide-in desktop notification alerts",
          action: true,
          getActionLabel: () => "Send Test",
          run: async () => {
            const r = await apiPost("/api/desktop/notifications/test", {
              title: "BuildSlateDE Notification Daemon Active",
              body: "Desktop alerts from Steam, Bluetooth, USB drives, and Linux apps will appear here.",
            });
            if (r.ok) {
              await refreshNotifications();
              showNotifPopup("BuildSlateDE", r.data.notification.title, r.data.notification.body);
            }
          },
        },
      ];

      if (otherSessions.length) {
        otherSessions.forEach((osess, i) => {
          cards.push({
            sectionHeader: i === 0 ? "Switch Desktop Session" : undefined,
            label: `Switch to ${osess.name}`,
            desc: `Log out of BuildSlateDE and start ${osess.name} via your display manager`,
            action: true,
            getActionLabel: () => "Switch",
            run: async () => {
              const r = await apiPost("/api/system/power", { action: "switch_session", session: osess.id, confirmed: true });
              if (r.ok) state.hooks.toast(r.data.message || "Switching desktop session…");
            },
          });
        });
      }
      return cards;
    }

    if (tab === "displays") {
      const d = state.displays || { displays: [], brightness: 80, nightLightEnabled: false, nightLightTemp: 4500 };
      const list = Array.isArray(d.displays) ? d.displays : [];
      const cur = list.find((x) => x.output === state.selectedDisplayOutput) || list[0];
      if (cur) state.selectedDisplayOutput = cur.output;

      const applyCurDisplay = async (patch) => {
        if (!cur) return;
        const payload = Object.assign({
          output: cur.output,
          resolution: cur.resolution,
          refreshHz: cur.refreshHz,
          scale: cur.scale,
          vrr: cur.vrr,
          hdr: cur.hdr,
        }, patch);
        const r = await apiPost("/api/desktop/displays", payload);
        if (r.ok) {
          state.displays = r.data;
          refreshNotifications();
          state.hooks.toast(`Display ${cur.output} updated`);
          renderHub();
        }
      };

      const cards = [];
      if (list.length) {
        cards.push({
          sectionHeader: "Connected Outputs",
          label: "Active Display Output",
          desc: "Select which monitor or TV to configure below",
          multiToggle: true,
          isActionButtons: false,
          items: list.map((m) => ({
            id: m.output,
            label: `${m.name || m.output} (${m.resolution} @ ${m.refreshHz}Hz)`,
            checked: cur && m.output === cur.output,
          })),
          onSelect: (id) => {
            state.selectedDisplayOutput = id;
            renderHub();
          },
        });
      }
      if (cur) {
        const modes = (cur.modes && cur.modes.length ? cur.modes : [cur.resolution]).map((m) => ({ value: m, label: m }));
        const rates = (cur.rates && cur.rates.length ? cur.rates : [cur.refreshHz]).map((hz) => ({ value: Number(hz), label: `${hz} Hz` }));
        const scales = [1.0, 1.25, 1.5, 1.75, 2.0].map((sc) => ({ value: sc, label: `${Math.round(sc * 100)}%` }));

        cards.push(
          {
            sectionHeader: `Display Mode (${cur.output})`,
            label: "Resolution",
            desc: "Native Wayland / X11 display mode",
            getOptions: () => modes,
            getIndex: () => Math.max(0, modes.findIndex((m) => m.value === cur.resolution)),
            setIndex: (idx) => applyCurDisplay({ resolution: modes[idx].value }),
          },
          {
            label: "Refresh Rate",
            desc: "Output frame cadence",
            getOptions: () => rates,
            getIndex: () => Math.max(0, rates.findIndex((r) => r.value === Number(cur.refreshHz))),
            setIndex: (idx) => applyCurDisplay({ refreshHz: rates[idx].value }),
          },
          {
            label: "UI Scaling",
            desc: "HiDPI / 4K living-room TV scale",
            getOptions: () => scales,
            getIndex: () => {
              let best = 0;
              let minDiff = Infinity;
              scales.forEach((sc, i) => {
                const diff = Math.abs(sc.value - Number(cur.scale || 1));
                if (diff < minDiff) { minDiff = diff; best = i; }
              });
              return best;
            },
            setIndex: (idx) => applyCurDisplay({ scale: scales[idx].value }),
          },
          {
            label: "Adaptive Sync (VRR / FreeSync)",
            desc: "Eliminates screen tearing in labwc & gamescope",
            getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
            getIndex: () => (cur.vrr ? 1 : 0),
            setIndex: (idx) => applyCurDisplay({ vrr: idx === 1 }),
          },
          {
            label: "HDR Output",
            desc: "High Dynamic Range when supported by display & gamescope",
            getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
            getIndex: () => (cur.hdr ? 1 : 0),
            setIndex: (idx) => applyCurDisplay({ hdr: idx === 1 }),
          },
        );
      }

      const brightOpts = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((v) => ({ value: v, label: `${v}%` }));
      cards.push(
        {
          sectionHeader: "Brightness & Night Light",
          label: "Display Brightness",
          desc: "Controlled via Linux backlight / brightnessctl",
          getOptions: () => brightOpts,
          getIndex: () => {
            const curB = Number(d.brightness ?? 80);
            let best = 0;
            let minDiff = Infinity;
            brightOpts.forEach((o, i) => {
              const diff = Math.abs(o.value - curB);
              if (diff < minDiff) { minDiff = diff; best = i; }
            });
            return best;
          },
          setIndex: async (idx) => {
            const r = await apiPost("/api/desktop/displays", { brightness: brightOpts[idx].value });
            if (r.ok) state.displays = r.data;
          },
        },
        {
          label: "Night Light",
          desc: `Warm color temperature for late-night sessions (${Number(d.nightLightTemp || 4500)}K)`,
          getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
          getIndex: () => (d.nightLightEnabled ? 1 : 0),
          setIndex: async (idx) => {
            const r = await apiPost("/api/desktop/displays", { nightLightEnabled: idx === 1 });
            if (r.ok) {
              state.displays = r.data;
              renderHub();
            }
          },
        },
        {
          label: "Launcher Interface Scale",
          desc: "Scale all shell menus, cards, top bar, and dock (independent of Linux monitor scaling)",
          getOptions: () => {
            const effPct = typeof state.hooks.getEffectiveUiScale === "function"
              ? Math.round(state.hooks.getEffectiveUiScale() * 100)
              : 85;
            return [
              { value: "auto", label: `Auto (${effPct}%)` },
              { value: "0.65", label: "65% (Tiny)" },
              { value: "0.70", label: "70% (Small)" },
              { value: "0.75", label: "75% (Compact)" },
              { value: "0.80", label: "80%" },
              { value: "0.85", label: "85% (Balanced)" },
              { value: "0.90", label: "90%" },
              { value: "1.00", label: "100% (Large)" },
              { value: "1.10", label: "110% (XL)" },
            ];
          },
          getIndex: () => {
            const cur = typeof state.hooks.getUiScale === "function" ? String(state.hooks.getUiScale() || "auto") : "auto";
            const vals = ["auto", "0.65", "0.70", "0.75", "0.80", "0.85", "0.90", "1.00", "1.10"];
            const k = vals.indexOf(cur);
            return k >= 0 ? k : 0;
          },
          setIndex: (idx) => {
            const vals = ["auto", "0.65", "0.70", "0.75", "0.80", "0.85", "0.90", "1.00", "1.10"];
            if (typeof state.hooks.setUiScale === "function") {
              state.hooks.setUiScale(vals[idx] || "auto");
              renderHub();
            }
          },
        },
      );
      return cards;
    }

    if (tab === "network") {
      const net = state.network || { wifiEnabled: true, ethernetConnected: false, ethernetName: "", activeSsid: "", ipAddress: "", networks: [] };
      const cards = [
        {
          sectionHeader: "Connection Status",
          label: "Ethernet",
          desc: net.ethernetName || "No wired link detected",
          readonly: true,
          getReadonlyLabel: () => (net.ethernetConnected ? "Connected" : "Unplugged"),
        },
        {
          label: "Wi-Fi",
          desc: `IP: ${net.ipAddress || "—"}`,
          readonly: true,
          getReadonlyLabel: () => (net.wifiEnabled ? (net.activeSsid || "Not Connected") : "Disabled"),
        },
        {
          label: "Wi-Fi Radio",
          desc: "Enable or disable wireless networking via NetworkManager",
          getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
          getIndex: () => (net.wifiEnabled ? 1 : 0),
          setIndex: async (idx) => {
            const r = await apiPost("/api/desktop/network/wifi-toggle", { enabled: idx === 1 });
            if (r.ok) {
              state.network = r.data;
              await refreshSession();
              renderHub();
            }
          },
        },
        {
          label: "Rescan Networks",
          desc: "Scan nearby 2.4 GHz and 5 GHz wireless access points",
          action: true,
          getActionLabel: () => "Rescan",
          run: async () => {
            await refreshActiveHubTab();
            state.hooks.toast("Wi-Fi networks refreshed");
          },
        },
      ];

      if (state.wifiPromptSsid) {
        cards.push({
          sectionHeader: "Wi-Fi Passphrase",
          label: `Connect to ${state.wifiPromptSsid}`,
          desc: "Enter WPA/WPA2 passphrase (press Enter or click Connect)",
          input: true,
          inputId: "de-wifi-pw",
          inputType: "password",
          placeholder: "Wi-Fi passphrase…",
          value: state.wifiPwDraft,
          actionLabel: "Connect",
          onChange: (val) => { state.wifiPwDraft = val; },
          onSubmit: async (password) => {
            const ssid = state.wifiPromptSsid;
            const r = await apiPost("/api/desktop/network/wifi-connect", { ssid, password });
            if (r.ok) {
              state.wifiPromptSsid = null;
              state.wifiPwDraft = "";
              state.network = r.data;
              await refreshSession();
              refreshNotifications();
              state.hooks.toast(`Connected to ${ssid}`);
              renderHub();
            } else {
              state.hooks.toast((r.data && r.data.error) || "Wi-Fi connection failed");
            }
          },
          secondaryLabel: "Cancel",
          onSecondary: () => {
            state.wifiPromptSsid = null;
            state.wifiPwDraft = "";
            renderHub();
          },
        });
      }

      const nets = Array.isArray(net.networks) ? net.networks : [];
      if (nets.length) {
        nets.forEach((w, i) => {
          cards.push({
            sectionHeader: i === 0 ? "Available Wireless Networks" : undefined,
            label: w.ssid,
            desc: `Signal ${w.signal}% · ${w.security || "Open"}${w.connected ? " · Connected" : ""}`,
            action: true,
            getActionLabel: () => (w.connected ? "Disconnect" : "Connect"),
            run: async () => {
              if (w.connected) {
                const r = await apiPost("/api/desktop/network/wifi-disconnect", {});
                if (r.ok) {
                  state.network = r.data;
                  await refreshSession();
                  renderHub();
                  state.hooks.toast("Disconnected from Wi-Fi");
                }
                return;
              }
              if (!w.saved) {
                state.wifiPromptSsid = w.ssid;
                state.wifiPwDraft = "";
                renderHub();
                setTimeout(() => $("#de-wifi-pw")?.focus(), 40);
                return;
              }
              const r = await apiPost("/api/desktop/network/wifi-connect", { ssid: w.ssid });
              if (r.ok) {
                state.network = r.data;
                await refreshSession();
                refreshNotifications();
                renderHub();
                state.hooks.toast(`Connected to ${w.ssid}`);
              } else {
                state.hooks.toast((r.data && r.data.error) || "Wi-Fi connection failed");
              }
            },
          });
        });
      } else {
        cards.push({
          sectionHeader: "Available Wireless Networks",
          label: "No Wi-Fi Networks Found",
          desc: net.wifiEnabled ? "Press Rescan Networks above to search again" : "Turn Wi-Fi Radio On to scan nearby networks",
          readonly: true,
          getReadonlyLabel: () => "Empty",
        });
      }
      return cards;
    }

    if (tab === "bluetooth") {
      const bt = state.bluetooth || { powered: true, scanning: false, devices: [] };
      const cards = [
        {
          sectionHeader: "Bluetooth Adapter",
          label: "Bluetooth Radio",
          desc: "Power wireless controller, audio, and keyboard adapter via BlueZ",
          getOptions: () => [{ value: false, label: "Off" }, { value: true, label: "On" }],
          getIndex: () => (bt.powered ? 1 : 0),
          setIndex: async (idx) => {
            const r = await apiPost("/api/desktop/bluetooth/action", { action: "power", enabled: idx === 1 });
            if (r.ok) {
              state.bluetooth = r.data;
              await refreshSession();
              renderHub();
            }
          },
        },
        {
          label: "Scan for Devices",
          desc: "Discover nearby gamepads, headsets, and keyboards in pairing mode",
          action: true,
          getActionLabel: () => (bt.scanning ? "Scanning…" : "Scan"),
          run: async () => {
            const r = await apiPost("/api/desktop/bluetooth/action", { action: "scan" });
            if (r.ok) {
              state.bluetooth = r.data;
              renderHub();
              state.hooks.toast("Scanning for nearby Bluetooth devices…");
            }
          },
        },
      ];

      const devs = Array.isArray(bt.devices) ? bt.devices : [];
      if (devs.length) {
        devs.forEach((dev, i) => {
          const desc = `${dev.kind || "device"} · ${dev.mac}${dev.battery != null ? ` · Battery ${dev.battery}%` : ""}${dev.connected ? " · Connected" : (dev.paired ? " · Paired" : " · Available")}`;
          const btns = [];
          if (dev.connected) {
            btns.push({ id: "disconnect", label: "Disconnect", checked: true });
          } else {
            btns.push({ id: dev.paired ? "connect" : "pair", label: dev.paired ? "Connect" : "Pair & Connect", checked: false });
          }
          if (dev.paired) {
            btns.push({ id: "forget", label: "Forget", checked: false, danger: true });
          }
          cards.push({
            sectionHeader: i === 0 ? "Controllers, Audio & Peripherals" : undefined,
            label: dev.name,
            desc,
            multiToggle: true,
            items: btns,
            onSelect: async (act) => {
              const r = await apiPost("/api/desktop/bluetooth/action", { action: act, mac: dev.mac });
              if (r.ok) {
                state.bluetooth = r.data;
                await refreshSession();
                refreshNotifications();
                renderHub();
                if (r.data.message) state.hooks.toast(r.data.message);
              }
            },
          });
        });
      } else {
        cards.push({
          sectionHeader: "Controllers, Audio & Peripherals",
          label: "No Bluetooth Devices Found",
          desc: "Put your controller in pairing mode and run Scan for Devices",
          readonly: true,
          getReadonlyLabel: () => "Empty",
        });
      }
      return cards;
    }

    if (tab === "audio") {
      const au = state.audio || { defaultSink: "", defaultSource: "", sinks: [], sources: [] };
      const cards = [];
      const sinks = Array.isArray(au.sinks) ? au.sinks : [];
      if (sinks.length) {
        sinks.forEach((s, i) => {
          const active = s.id === au.defaultSink;
          cards.push({
            sectionHeader: i === 0 ? "Audio Output Device (PipeWire / PulseAudio)" : undefined,
            label: s.name,
            desc: `${active ? "Active Output" : "Available"} · ${Number(s.volume || 75)}%`,
            action: true,
            getActionLabel: () => (active ? "Selected ✓" : "Use Output"),
            run: async () => {
              const r = await apiPost("/api/desktop/audio-devices", { defaultSink: s.id });
              if (r.ok) {
                state.audio = r.data;
                refreshNotifications();
                renderHub();
                state.hooks.toast("Default audio output switched");
              }
            },
          });
        });
      } else {
        cards.push({
          sectionHeader: "Audio Output Device (PipeWire / PulseAudio)",
          label: "No Audio Outputs Detected",
          desc: "Check PipeWire / PulseAudio audio services",
          readonly: true,
          getReadonlyLabel: () => "None",
        });
      }

      const sources = Array.isArray(au.sources) ? au.sources : [];
      if (sources.length) {
        sources.forEach((s, i) => {
          const active = s.id === au.defaultSource;
          cards.push({
            sectionHeader: i === 0 ? "Microphone Input Device" : undefined,
            label: s.name,
            desc: active ? "Active Microphone" : "Available",
            action: true,
            getActionLabel: () => (active ? "Selected ✓" : "Use Input"),
            run: async () => {
              const r = await apiPost("/api/desktop/audio-devices", { defaultSource: s.id });
              if (r.ok) {
                state.audio = r.data;
                renderHub();
                state.hooks.toast("Default microphone switched");
              }
            },
          });
        });
      } else {
        cards.push({
          sectionHeader: "Microphone Input Device",
          label: "No Microphone Inputs Detected",
          desc: "Connect a headset or USB mic to configure input devices",
          readonly: true,
          getReadonlyLabel: () => "None",
        });
      }
      return cards;
    }

    if (tab === "storage") {
      const drives = state.storage || [];
      if (!drives.length) {
        return [{
          sectionHeader: "Mounted Drives & Removable Media",
          label: "No Storage Volumes Detected",
          desc: "Plug in a USB drive or microSD card and refresh",
          readonly: true,
          getReadonlyLabel: () => "Empty",
        }];
      }
      return drives.map((dr, i) => {
        const pct = Math.min(100, Math.round((Number(dr.usedGb || 0) / Math.max(1, Number(dr.totalGb || 1))) * 100));
        const freeGb = Math.max(0, Number(dr.totalGb || 0) - Number(dr.usedGb || 0));
        const btns = [];
        if (dr.mounted) btns.push({ id: "browse", label: "Browse Files", checked: true });
        if (dr.removable) btns.push({ id: dr.mounted ? "eject" : "mount", label: dr.mounted ? "Safe Eject" : "Mount", checked: false });
        const desc = `${dr.device} · ${dr.fs} · ${dr.mountpoint} — ${dr.usedGb} GB / ${dr.totalGb} GB (${pct}%) · ${freeGb} GB free`;
        if (btns.length) {
          return {
            sectionHeader: i === 0 ? "Mounted Drives & Removable Media" : undefined,
            label: dr.label,
            desc,
            progressPct: pct,
            multiToggle: true,
            items: btns,
            onSelect: async (act) => {
              if (act === "browse") {
                close();
                if (typeof state.hooks.openFileBrowser === "function") {
                  state.hooks.openFileBrowser(dr.mountpoint);
                }
                return;
              }
              const r = await apiPost("/api/desktop/storage/action", { id: dr.id, action: act });
              if (r.ok) {
                state.storage = r.data.drives || [];
                refreshNotifications();
                renderHub();
                if (r.data.message) state.hooks.toast(r.data.message);
              }
            },
          };
        }
        return {
          sectionHeader: i === 0 ? "Mounted Drives & Removable Media" : undefined,
          label: dr.label,
          desc,
          progressPct: pct,
          readonly: true,
          getReadonlyLabel: () => `${freeGb} GB free`,
        };
      });
    }

    // power
    const s = state.session || {};
    const curProf = s.powerProfile || "balanced";
    const sleepMin = Number(s.autoSleepMinutes ?? 30);
    const profOpts = [
      { id: "power-saver", label: "Power Saver", checked: curProf === "power-saver" },
      { id: "balanced", label: "Balanced", checked: curProf === "balanced" },
      { id: "performance", label: "Performance", checked: curProf === "performance" },
    ];
    const sleepOpts = [
      { value: 0, label: "Never" },
      { value: 15, label: "15 minutes" },
      { value: 30, label: "30 minutes" },
      { value: 60, label: "1 hour" },
      { value: 120, label: "2 hours" },
    ];
    return [
      {
        sectionHeader: "Linux Power Profile",
        label: "Performance Mode",
        desc: "Switch CPU & GPU TDP policy via powerprofilesctl",
        multiToggle: true,
        items: profOpts,
        onSelect: async (prof) => {
          const r = await apiPost("/api/desktop/power-profile", { profile: prof });
          if (r.ok) {
            if (state.session) state.session.powerProfile = r.data.profile;
            refreshNotifications();
            renderHub();
            state.hooks.toast("Power profile: " + r.data.profile);
          }
        },
      },
      {
        sectionHeader: "Sleep & Lock Screen Security",
        label: "Auto-Suspend on Idle",
        desc: "Put PC to sleep when no controller or keyboard input is detected",
        getOptions: () => sleepOpts,
        getIndex: () => Math.max(0, sleepOpts.findIndex((o) => o.value === sleepMin)),
        setIndex: async (idx) => {
          const r = await apiPost("/api/desktop/session-config", { autoSleepMinutes: sleepOpts[idx].value });
          if (r.ok) {
            await refreshSession();
            state.hooks.toast("Auto-sleep updated");
          }
        },
      },
      {
        label: "Lock Screen PIN",
        desc: s.hasLockPin
          ? "PIN protection is active on Lock Screen"
          : "Optional — leave blank for instant one-click / A-button unlock",
        input: true,
        inputId: "de-pin-input",
        inputType: "password",
        maxLength: 12,
        placeholder: s.hasLockPin ? "New PIN or blank to clear" : "Set optional PIN…",
        value: state.pinDraft,
        actionLabel: "Save PIN",
        onChange: (val) => { state.pinDraft = val; },
        onSubmit: async (pin) => {
          const r = await apiPost("/api/desktop/session-config", { lockPin: pin });
          if (r.ok) {
            state.pinDraft = "";
            await refreshSession();
            renderHub();
            state.hooks.toast(pin ? "Lock Screen PIN saved" : "Lock Screen PIN cleared");
          }
        },
      },
      {
        label: "Lock Screen Now",
        desc: "Engage the BuildSlateDE Lock Screen immediately (Ctrl+Alt+L)",
        action: true,
        getActionLabel: () => "Lock Now",
        run: () => {
          close();
          lock();
        },
      },
      {
        label: "Open Power & Session Menu",
        desc: "Restart shell, log out, switch desktop, suspend, reboot, or shut down",
        action: true,
        getActionLabel: () => "Open Menu",
        run: () => {
          close();
          if (typeof state.hooks.openPower === "function") state.hooks.openPower();
        },
      },
    ];
  }

  /* ---------- Settings 2 Identical Render & Focus Helpers ---------- */
  function syncHubFootFocus() {
    $("#de-hub-refresh-btn")?.classList.toggle("focus", state.hubPane === "nav-foot" && state.hubFootIdx === 0);
    $("#de-hub-close-btn")?.classList.toggle("focus", state.hubPane === "nav-foot" && state.hubFootIdx === 1);
  }

  function renderHubSidebar() {
    const nav = $("#de-hub-nav");
    if (!nav) return;
    nav.innerHTML = "";
    DE_TABS.forEach((t, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s2-nav-btn"
        + (idx === state.hubCatIdx ? " active" : "")
        + (state.hubPane === "nav" && idx === state.hubCatIdx ? " focus" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(idx === state.hubCatIdx));
      b.textContent = t.label;
      b.addEventListener("click", () => {
        state.hubCatIdx = idx;
        state.hubCardIdx = 0;
        state.hubMultiIdx = 0;
        state.hubEditing = false;
        state.hubPane = "cards";
        state.wifiPromptSsid = null;
        renderHub();
        refreshActiveHubTab();
      });
      nav.appendChild(b);
    });
    syncHubFootFocus();
  }

  function renderHubHeader() {
    const meta = DE_TABS[state.hubCatIdx] || DE_TABS[0];
    const tEl = $("#de-hub-cat-title");
    const sEl = $("#de-hub-cat-sub");
    if (tEl) tEl.textContent = meta.label;
    if (sEl) sEl.textContent = meta.desc;
    const badge = $("#de-hub-version-badge");
    if (badge) badge.textContent = "v" + currentVersion();
    const hint = $("#de-hub-nav-hint");
    if (hint) {
      hint.textContent = state.hubEditing
        ? "Left/Right: Change value · A / B: Done editing"
        : "A: Edit / Select · Left: Categories · LB/RB: Tab · B: Close";
    }
  }

  function stepHubOption(card, delta, wrap = false) {
    if (!card || typeof card.getOptions !== "function") return false;
    const opts = card.getOptions();
    if (!opts.length) return false;
    const cur = Math.max(0, Math.min(opts.length - 1, card.getIndex()));
    const next = wrap
      ? (cur + delta + opts.length) % opts.length
      : Math.max(0, Math.min(opts.length - 1, cur + delta));
    if (next === cur) return false;
    card.setIndex(next);
    state.hooks.playSfx("move");
    return true;
  }

  function updateFocusedHubCardDom(idx, card) {
    const box = $("#de-hub-body");
    if (!box || !card || typeof card.getOptions !== "function") {
      renderHub();
      return;
    }
    const cards = box.querySelectorAll(".s2-card");
    const c = cards[idx];
    if (!c) { renderHub(); return; }
    const opts = card.getOptions();
    const curIdx = Math.max(0, Math.min(opts.length - 1, card.getIndex()));
    const canLeft = curIdx > 0;
    const canRight = curIdx < opts.length - 1;
    const valEl = c.querySelector(".srow-val");
    const leftBtn = c.querySelector(".srow-arrow.left");
    const rightBtn = c.querySelector(".srow-arrow.right");
    if (valEl) valEl.textContent = (opts[curIdx] && opts[curIdx].label) || "";
    if (leftBtn) {
      leftBtn.classList.toggle("disabled", !canLeft);
      leftBtn.disabled = !canLeft;
    }
    if (rightBtn) {
      rightBtn.classList.toggle("disabled", !canRight);
      rightBtn.disabled = !canRight;
    }
  }

  function updateHubFocusOnly() {
    const navBtns = document.querySelectorAll("#de-hub-nav .s2-nav-btn");
    navBtns.forEach((b, idx) => {
      b.classList.toggle("active", idx === state.hubCatIdx);
      b.classList.toggle("focus", state.hubPane === "nav" && idx === state.hubCatIdx);
    });
    syncHubFootFocus();
    renderHubHeader();
    const cards = document.querySelectorAll("#de-hub-body .s2-card");
    cards.forEach((c, idx) => {
      const on = state.hubPane === "cards" && idx === state.hubCardIdx;
      c.classList.toggle("focus", on);
      c.classList.toggle("editing", on && state.hubEditing);
      c.setAttribute("aria-selected", String(on));
      if (on) c.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }

  function findHubMultiRowNeighbor(cardEl, curIdx, dir) {
    if (!cardEl) return null;
    const btns = Array.from(cardEl.querySelectorAll(".s2-multi-btn"));
    if (btns.length < 2) return null;
    const rects = btns.map((b) => b.getBoundingClientRect());
    const cur = rects[curIdx];
    if (!cur) return null;
    const curCy = cur.top + cur.height / 2;
    const curCx = cur.left + cur.width / 2;
    const cands = [];
    for (let i = 0; i < rects.length; i++) {
      if (i === curIdx) continue;
      const r = rects[i];
      const cy = r.top + r.height / 2;
      const cx = r.left + r.width / 2;
      const dy = cy - curCy;
      if (dir === "up" && dy >= -8) continue;
      if (dir === "down" && dy <= 8) continue;
      cands.push({ idx: i, ady: Math.abs(dy), dx: Math.abs(cx - curCx) });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => a.ady - b.ady);
    const band = cands.filter((c) => c.ady <= cands[0].ady + 14);
    band.sort((a, b) => a.dx - b.dx);
    return band[0].idx;
  }

  function renderHubBody() {
    const cardsBox = $("#de-hub-body");
    if (!cardsBox) return;
    const list = getHubCards();
    state.hubCards = list;
    if (state.hubCardIdx >= list.length) state.hubCardIdx = Math.max(0, list.length - 1);

    cardsBox.innerHTML = "";
    list.forEach((s, k) => {
      if (s.sectionHeader) {
        const hdr = document.createElement("div");
        hdr.className = "settings-group-title s2-group-title";
        hdr.textContent = s.sectionHeader;
        cardsBox.appendChild(hdr);
      }
      const focused = state.hubPane === "cards" && k === state.hubCardIdx;
      const editingThis = focused && state.hubEditing;
      const card = document.createElement("div");
      card.className = "s2-card" + (focused ? " focus" : "") + (editingThis ? " editing" : "");
      card.setAttribute("role", "option");
      card.setAttribute("aria-selected", String(focused));

      const info = document.createElement("div");
      info.className = "s2-card-info";
      const lbl = document.createElement("div");
      lbl.className = "s2-card-label";
      lbl.textContent = s.label;
      info.appendChild(lbl);
      if (s.desc) {
        const desc = document.createElement("div");
        desc.className = "s2-card-desc";
        desc.textContent = s.desc;
        info.appendChild(desc);
      }
      if (typeof s.progressPct === "number") {
        const pct = Math.max(0, Math.min(100, Math.round(s.progressPct)));
        const wrap = document.createElement("div");
        wrap.className = "s2-update-prog-wrap";
        if (s.progressLabel) {
          const meta = document.createElement("div");
          meta.className = "s2-update-prog-meta tabular";
          meta.innerHTML = `<span>${escHtml(s.progressLabel)}</span><span>${pct}%</span>`;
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

      if (s.multiToggle && Array.isArray(s.items) && s.items.length) {
        card.classList.add("s2-card-multi");
        const group = document.createElement("div");
        group.className = "s2-multi-group";
        s.items.forEach((item, mIdx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "s2-multi-btn"
            + (item.checked ? " checked" : "")
            + (item.danger ? " danger" : "")
            + (editingThis && mIdx === state.hubMultiIdx ? " subfocus" : "");
          btn.innerHTML = item.checked
            ? `<span class="srow-check">✓</span><span>${escHtml(item.label)}</span>`
            : `<span>${escHtml(item.label)}</span>`;
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            state.hubPane = "cards";
            state.hubCardIdx = k;
            state.hubMultiIdx = mIdx;
            s.onSelect(item.id);
          });
          group.appendChild(btn);
        });
        card.appendChild(group);
        card.addEventListener("click", () => {
          state.hubPane = "cards";
          state.hubCardIdx = k;
          state.hubEditing = true;
          state.hubMultiIdx = Math.max(0, Math.min(s.items.length - 1, state.hubMultiIdx));
          renderHub();
        });
      } else if (typeof s.getOptions === "function") {
        const opts = s.getOptions();
        const curIdx = Math.max(0, Math.min(opts.length - 1, s.getIndex()));
        const canLeft = curIdx > 0;
        const canRight = curIdx < opts.length - 1;

        const ctrl = document.createElement("div");
        ctrl.className = "srow-ctrl";

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "srow-arrow left" + (canLeft ? "" : " disabled");
        leftBtn.disabled = !canLeft;
        leftBtn.setAttribute("aria-label", `Previous option for ${s.label}`);
        leftBtn.innerHTML = ARROW_LEFT_SVG;
        leftBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          state.hubPane = "cards";
          state.hubCardIdx = k;
          if (stepHubOption(s, -1, false)) {
            updateFocusedHubCardDom(k, s);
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
          state.hubPane = "cards";
          state.hubCardIdx = k;
          if (stepHubOption(s, 1, false)) {
            updateFocusedHubCardDom(k, s);
          }
        });

        ctrl.append(leftBtn, valEl, rightBtn);
        card.appendChild(ctrl);

        card.addEventListener("click", () => {
          state.hubPane = "cards";
          state.hubCardIdx = k;
          stepHubOption(s, 1, true);
          renderHub();
        });
      } else if (s.input) {
        const wrap = document.createElement("div");
        wrap.className = "s2-input-ctrl";
        const inp = document.createElement("input");
        inp.type = s.inputType || "text";
        if (s.inputId) inp.id = s.inputId;
        if (s.maxLength) inp.maxLength = s.maxLength;
        inp.className = "de-text-input";
        inp.placeholder = s.placeholder || "";
        inp.value = s.value || "";
        inp.setAttribute("aria-label", s.label);
        inp.addEventListener("click", (ev) => ev.stopPropagation());
        inp.addEventListener("input", () => {
          if (typeof s.onChange === "function") s.onChange(inp.value);
        });
        inp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            ev.stopPropagation();
            if (typeof s.onSubmit === "function") s.onSubmit(inp.value);
          }
        });
        const submitBtn = document.createElement("button");
        submitBtn.type = "button";
        submitBtn.className = "ed-mini primary";
        submitBtn.textContent = s.actionLabel || "Apply";
        submitBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          state.hubPane = "cards";
          state.hubCardIdx = k;
          if (typeof s.onSubmit === "function") s.onSubmit(inp.value);
        });
        wrap.append(inp, submitBtn);
        if (s.secondaryLabel && typeof s.onSecondary === "function") {
          const secBtn = document.createElement("button");
          secBtn.type = "button";
          secBtn.className = "ed-mini";
          secBtn.textContent = s.secondaryLabel;
          secBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            s.onSecondary();
          });
          wrap.appendChild(secBtn);
        }
        card.appendChild(wrap);
        card.addEventListener("click", () => {
          state.hubPane = "cards";
          state.hubCardIdx = k;
          inp.focus();
          updateHubFocusOnly();
        });
      } else if (s.action) {
        const act = document.createElement("span");
        const variant = s.actionVariant || "";
        act.className = "srow-act"
          + (variant === "ready" ? " update-ready" : "")
          + (s.actionDisabled ? " disabled" : "");
        act.innerHTML = `<span>${escHtml(s.getActionLabel ? s.getActionLabel() : "Open")}</span>${ARROW_RIGHT_SVG}`;
        card.appendChild(act);
        card.addEventListener("click", () => {
          state.hubPane = "cards";
          state.hubCardIdx = k;
          state.hubEditing = false;
          if (!s.actionDisabled && typeof s.run === "function") s.run();
          updateHubFocusOnly();
        });
      } else {
        const ro = document.createElement("span");
        ro.className = "srow-readonly tabular";
        ro.textContent = s.getReadonlyLabel ? s.getReadonlyLabel() : "";
        card.appendChild(ro);
        card.addEventListener("click", () => {
          state.hubPane = "cards";
          state.hubCardIdx = k;
          state.hubEditing = false;
          updateHubFocusOnly();
        });
      }

      cardsBox.appendChild(card);
    });

    const focusCard = cardsBox.querySelector(".s2-card.focus");
    if (focusCard) focusCard.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  function renderHub() {
    if (!state.hubOpen) return;
    renderHubSidebar();
    renderHubHeader();
    renderHubBody();
  }

  function open(tabId) {
    const modal = $("#de-hub-modal");
    if (!modal) return;
    if (tabId) {
      const idx = DE_TABS.findIndex((t) => t.id === tabId);
      if (idx >= 0) state.hubCatIdx = idx;
    }
    state.hubPane = tabId && tabId !== "session" ? "cards" : "nav";
    state.hubCardIdx = 0;
    state.hubMultiIdx = 0;
    state.hubFootIdx = 0;
    state.hubEditing = false;
    state.wifiPromptSsid = null;
    state.hubOpen = true;
    modal.classList.remove("hidden");
    renderHub();
    refreshActiveHubTab();
    state.hooks.onOverlayChange("de-hub", true);
  }

  function close() {
    const modal = $("#de-hub-modal");
    if (!modal) return;
    stopUpdatePoller();
    state.hubOpen = false;
    state.hubEditing = false;
    state.wifiPromptSsid = null;
    modal.classList.add("hidden");
    if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    state.hooks.onOverlayChange("de-hub", false);
  }

  /* ---------- Window Overview Modal (Alt+Tab / Top Bar Windows) ---------- */
  function openWindows() {
    const modal = $("#de-windows-modal");
    if (!modal) return;
    state.winOpen = true;
    state.winFocusIdx = 0;
    modal.classList.remove("hidden");
    refreshWindows();
    state.hooks.onOverlayChange("de-windows", true);
  }

  function closeWindows() {
    const modal = $("#de-windows-modal");
    if (!modal) return;
    state.winOpen = false;
    modal.classList.add("hidden");
    state.hooks.onOverlayChange("de-windows", false);
  }

  function updateWindowsFocusVisuals() {
    const modal = $("#de-windows-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    const btns = Array.from(modal.querySelectorAll("button"));
    if (!btns.length) return;
    state.winFocusIdx = Math.max(0, Math.min(btns.length - 1, state.winFocusIdx));
    btns.forEach((b, i) => b.classList.toggle("keyfocus", i === state.winFocusIdx));
  }

  function renderWindowsModal() {
    const list = $("#de-windows-list");
    if (!list) return;
    const wins = state.windows || [];
    if (!wins.length) {
      list.innerHTML = `<div class="guide-task-empty">No open application windows. Launch a game or app from your shelves to manage windows here.</div>`;
      updateWindowsFocusVisuals();
      return;
    }
    list.innerHTML = wins.map((w) => `
      <div class="de-win-card ${w.focused ? "focused" : ""}">
        <div class="de-win-head">
          <div>
            <strong>${escHtml(w.title)}</strong>
            <small class="tabular">${escHtml(w.appId)} · PID ${w.pid} · ${w.minimized ? "Minimized" : (w.tile && w.tile !== "none" ? "Tiled: " + w.tile : "Active")}</small>
          </div>
          ${w.focused ? `<span class="de-win-active-lbl">Focused</span>` : ""}
        </div>
        <div class="de-win-acts">
          <button type="button" class="ed-mini primary" data-win-act="focus" data-win-id="${escHtml(w.id)}">Focus</button>
          <button type="button" class="ed-mini" data-win-act="tile_left" data-win-id="${escHtml(w.id)}">Snap Left</button>
          <button type="button" class="ed-mini" data-win-act="tile_right" data-win-id="${escHtml(w.id)}">Snap Right</button>
          <button type="button" class="ed-mini" data-win-act="maximize" data-win-id="${escHtml(w.id)}">Maximize</button>
          <button type="button" class="ed-mini danger" data-win-act="close" data-win-id="${escHtml(w.id)}">Close</button>
        </div>
      </div>
    `).join("");

    list.querySelectorAll("[data-win-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.winAct;
        const id = btn.dataset.winId;
        const r = await apiPost("/api/desktop/windows/action", { id, action: act });
        if (r.ok) {
          state.windows = r.data.windows || [];
          if (state.session) state.session.openWindowCount = state.windows.length;
          renderTray();
          renderWindowsModal();
          state.hooks.toast(act === "close" ? "Window closed" : `Window action: ${act.replace("_", " ")}`);
        }
      });
    });
    updateWindowsFocusVisuals();
  }

  /* ---------- Native Desktop Lock Screen Overlay ---------- */
  function updateLockClock() {
    const now = new Date();
    const tEl = $("#de-lock-time");
    const dEl = $("#de-lock-date");
    if (tEl) {
      tEl.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (dEl) {
      dEl.textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
    }
  }

  function lock() {
    const ov = $("#de-lock-screen");
    if (!ov) return;
    state.locked = true;
    const s = state.session || {};
    const uEl = $("#de-lock-user");
    const mEl = $("#de-lock-meta");
    const pinWrap = $("#de-lock-pin-wrap");
    const pinIn = $("#de-lock-pin-input");
    const errEl = $("#de-lock-error");
    if (uEl) uEl.textContent = s.username || "deck";
    if (mEl) mEl.textContent = `${s.hostname || "couch-linux"} · ${s.compositor || "labwc"} (${(s.sessionType || "wayland").toUpperCase()})`;
    if (pinWrap) pinWrap.classList.toggle("hidden", !s.hasLockPin);
    if (pinIn) pinIn.value = "";
    if (errEl) errEl.textContent = "";
    updateLockClock();
    clearInterval(state.lockTimer);
    state.lockTimer = setInterval(updateLockClock, 1000);
    ov.classList.remove("hidden");
    state.hooks.onOverlayChange("de-lock", true);
    if (s.hasLockPin && pinIn) pinIn.focus();
    else $("#de-lock-unlock-btn")?.focus();
  }

  async function attemptUnlock() {
    const pinIn = $("#de-lock-pin-input");
    const errEl = $("#de-lock-error");
    const pin = pinIn ? pinIn.value : "";
    const r = await apiPost("/api/desktop/unlock", { pin });
    if (!r.ok) {
      if (errEl) errEl.textContent = (r.data && r.data.error) || "Incorrect PIN";
      if (pinIn) { pinIn.value = ""; pinIn.focus(); }
      return;
    }
    state.locked = false;
    clearInterval(state.lockTimer);
    state.lockTimer = null;
    $("#de-lock-screen")?.classList.add("hidden");
    state.hooks.onOverlayChange("de-lock", false);
    state.hooks.toast("Session unlocked");
  }

  /* ---------- Exact Settings 2 3-Pane Navigation Handler ---------- */
  function hubAction(a) {
    const list = state.hubCards || [];
    const s = list[state.hubCardIdx];
    const now = performance.now();

    if (a === "back") {
      if (state.hubEditing) {
        state.hubEditing = false;
        state.hooks.playSfx("back");
        renderHub();
        return;
      }
      state.hooks.playSfx("back");
      close();
      return;
    }

    if (a === "prevTab" || a === "nextTab") {
      state.hubEditing = false;
      const delta = a === "nextTab" ? 1 : -1;
      state.hubCatIdx = (state.hubCatIdx + delta + DE_TABS.length) % DE_TABS.length;
      state.hubCardIdx = 0;
      state.hubMultiIdx = 0;
      state.hooks.playSfx("move");
      renderHub();
      refreshActiveHubTab();
      return;
    }

    if (state.hubPane === "nav") {
      if (a === "up") {
        state.hubVertLockUntil = now + 220;
        if (state.hubCatIdx > 0) {
          state.hubCatIdx--;
          state.hubCardIdx = 0;
          state.hubMultiIdx = 0;
          refreshActiveHubTab();
        } else {
          state.hubPane = "nav-foot";
          state.hubFootIdx = 1;
        }
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "down") {
        state.hubVertLockUntil = now + 220;
        if (state.hubCatIdx < DE_TABS.length - 1) {
          state.hubCatIdx++;
          state.hubCardIdx = 0;
          state.hubMultiIdx = 0;
          refreshActiveHubTab();
        } else {
          state.hubPane = "nav-foot";
          state.hubFootIdx = 0;
        }
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "right" || a === "confirm") {
        if (a === "right" && now < state.hubVertLockUntil) return;
        state.hubPane = "cards";
        state.hubEditing = false;
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      return;
    }

    if (state.hubPane === "nav-foot") {
      if (a === "up") {
        state.hubVertLockUntil = now + 220;
        if (state.hubFootIdx > 0) {
          state.hubFootIdx = 0;
        } else {
          state.hubPane = "nav";
          state.hubCatIdx = DE_TABS.length - 1;
          state.hubCardIdx = 0;
          refreshActiveHubTab();
        }
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "down") {
        state.hubVertLockUntil = now + 220;
        if (state.hubFootIdx < 1) {
          state.hubFootIdx = 1;
        } else {
          state.hubPane = "nav";
          state.hubCatIdx = 0;
          state.hubCardIdx = 0;
          refreshActiveHubTab();
        }
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "left") {
        state.hubFootIdx = 0;
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "right") {
        if (state.hubFootIdx === 0) {
          state.hubFootIdx = 1;
        } else {
          state.hubPane = "cards";
          state.hubEditing = false;
        }
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "confirm") {
        state.hooks.playSfx("confirm");
        if (state.hubFootIdx === 0) {
          refreshActiveHubTab().then(() => state.hooks.toast("Hardware status refreshed"));
        } else {
          close();
        }
        return;
      }
      return;
    }

    // state.hubPane === "cards"
    const sMultiItems = s && s.multiToggle && Array.isArray(s.items) ? s.items : [];
    if (state.hubEditing) {
      if (a === "up" || a === "down") {
        state.hubVertLockUntil = now + 220;
        if (s && s.multiToggle && sMultiItems.length) {
          const cardEl = $("#de-hub-body .s2-card.editing");
          const neighborIdx = findHubMultiRowNeighbor(cardEl, state.hubMultiIdx, a);
          if (neighborIdx !== null) {
            state.hubMultiIdx = neighborIdx;
            state.hooks.playSfx("move");
            renderHub();
            return;
          }
        }
        state.hubEditing = false;
        if (list.length) {
          state.hubCardIdx = a === "up" ? (state.hubCardIdx - 1 + list.length) % list.length : (state.hubCardIdx + 1) % list.length;
        }
        state.hubMultiIdx = 0;
        state.hooks.playSfx("move");
        renderHub();
        return;
      }
      if (a === "left" || a === "right") {
        const delta = a === "right" ? 1 : -1;
        if (s && s.multiToggle && sMultiItems.length) {
          const nextIdx = Math.max(0, Math.min(sMultiItems.length - 1, state.hubMultiIdx + delta));
          if (nextIdx !== state.hubMultiIdx) {
            state.hubMultiIdx = nextIdx;
            state.hooks.playSfx("move");
            renderHub();
          }
          return;
        }
        if (s && typeof s.getOptions === "function") {
          if (stepHubOption(s, delta, false)) {
            updateFocusedHubCardDom(state.hubCardIdx, s);
          }
          return;
        }
      }
      if (a === "confirm") {
        if (s && s.multiToggle && sMultiItems.length) {
          const item = sMultiItems[state.hubMultiIdx] || sMultiItems[0];
          if (item && typeof s.onSelect === "function") {
            state.hooks.playSfx("confirm");
            s.onSelect(item.id);
          }
          return;
        }
        state.hubEditing = false;
        state.hooks.playSfx("confirm");
        renderHub();
      }
      return;
    }

    // Card browsing mode (state.hubEditing === false)
    if (a === "up") {
      state.hubVertLockUntil = now + 220;
      if (list.length) state.hubCardIdx = (state.hubCardIdx - 1 + list.length) % list.length;
      state.hubMultiIdx = 0;
      state.hooks.playSfx("move");
      updateHubFocusOnly();
      return;
    }
    if (a === "down") {
      state.hubVertLockUntil = now + 220;
      if (list.length) state.hubCardIdx = (state.hubCardIdx + 1) % list.length;
      state.hubMultiIdx = 0;
      state.hooks.playSfx("move");
      updateHubFocusOnly();
      return;
    }
    if (a === "left") {
      if (now < state.hubVertLockUntil) return;
      state.hubPane = "nav";
      state.hubEditing = false;
      state.hooks.playSfx("move");
      renderHub();
      return;
    }
    if (a === "right") {
      return;
    }

    if (a === "confirm" && s) {
      if ((s.multiToggle && sMultiItems.length) || typeof s.getOptions === "function") {
        state.hubEditing = true;
        if (s.multiToggle && sMultiItems.length) {
          const activeIdx = sMultiItems.findIndex((x) => x.checked);
          state.hubMultiIdx = activeIdx >= 0 ? activeIdx : 0;
        }
        state.hooks.playSfx("confirm");
        renderHub();
        return;
      }
      if (s.input && s.inputId) {
        const inp = document.getElementById(s.inputId);
        state.hooks.playSfx("confirm");
        if (inp) {
          inp.focus();
          if (typeof state.hooks.openOsk === "function") state.hooks.openOsk(inp);
        }
        return;
      }
      if (s.action && typeof s.run === "function") {
        state.hooks.playSfx("confirm");
        s.run();
      }
    }
  }

  function handleAction(action) {
    if (state.locked) {
      if (action === "confirm") {
        state.hooks.playSfx("confirm");
        attemptUnlock();
      }
      return true;
    }
    if (state.hubOpen) {
      hubAction(action);
      return true;
    }
    if (state.winOpen) {
      if (action === "back") {
        state.hooks.playSfx("back");
        closeWindows();
        return true;
      }
      const modal = $("#de-windows-modal");
      const btns = modal ? Array.from(modal.querySelectorAll("button")) : [];
      if (btns.length && (action === "up" || action === "down" || action === "left" || action === "right")) {
        const delta = (action === "down" || action === "right") ? 1 : -1;
        state.winFocusIdx = (state.winFocusIdx + delta + btns.length) % btns.length;
        state.hooks.playSfx("move");
        updateWindowsFocusVisuals();
        return true;
      }
      if (action === "confirm" && btns[state.winFocusIdx]) {
        state.hooks.playSfx("confirm");
        btns[state.winFocusIdx].click();
        return true;
      }
      return true;
    }
    return false;
  }

  function init(hooks) {
    if (hooks && typeof hooks === "object") {
      Object.assign(state.hooks, hooks);
    }
    if (state.initialized) return;
    state.initialized = true;

    $("#de-hub-close-btn")?.addEventListener("click", close);
    $("#de-hub-refresh-btn")?.addEventListener("click", () => {
      refreshActiveHubTab().then(() => state.hooks.toast("Hardware status refreshed"));
    });
    $("#de-hub-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "de-hub-modal") close();
    });

    $("#de-windows-close-btn")?.addEventListener("click", closeWindows);
    $("#de-windows-refresh-btn")?.addEventListener("click", () => refreshWindows());
    $("#de-windows-modal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "de-windows-modal") closeWindows();
    });

    $("#de-lock-unlock-btn")?.addEventListener("click", attemptUnlock);
    $("#de-lock-pin-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        attemptUnlock();
      }
    });
    $("#de-lock-suspend-btn")?.addEventListener("click", async () => {
      const r = await apiPost("/api/system/power", { action: "suspend", confirmed: true });
      if (r.ok) state.hooks.toast(r.data.message || "Suspending PC…");
    });

    $("#guide-notifs-clear-btn")?.addEventListener("click", async () => {
      const r = await apiPost("/api/desktop/notifications/clear", {});
      if (r.ok) {
        state.notifications = [];
        state.unreadNotifs = 0;
        renderTray();
        renderNotifications();
        state.hooks.toast("Notifications cleared");
      }
    });
    $("#guide-notifs-test-btn")?.addEventListener("click", async () => {
      const r = await apiPost("/api/desktop/notifications/test", {});
      if (r.ok) {
        state.notifications = r.data.notifications || [];
        state.unreadNotifs = Number(r.data.unread || 0);
        renderTray();
        renderNotifications();
        if (r.data.notification) {
          showNotifPopup(r.data.notification.app, r.data.notification.title, r.data.notification.body);
        }
      }
    });

    Promise.allSettled([refreshSession(), refreshNotifications(), refreshWindows()]);
  }

  window.DesktopShell = {
    init,
    open,
    close,
    openWindows,
    closeWindows,
    lock,
    unlock: attemptUnlock,
    isOpen: () => state.hubOpen || state.winOpen || state.locked,
    isHubOpen: () => state.hubOpen,
    isWindowsOpen: () => state.winOpen,
    isLocked: () => state.locked,
    handleAction,
    renderTray,
    refreshSession,
    refreshNotifications,
    refreshWindows,
    showNotifPopup,
    checkUpdates,
    launchUpdate,
    getUpdateCardUiState,
    markNotificationsRead: async () => {
      const r = await apiPost("/api/desktop/notifications/mark-read", {});
      if (r.ok) {
        state.notifications = r.data.notifications || [];
        state.unreadNotifs = 0;
        renderTray();
        renderNotifications();
      }
    },
  };
})();
