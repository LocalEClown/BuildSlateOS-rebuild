/* Steam-style Raw Gamepad API Tester & Click-to-Rebind Input Mapper */
(function () {
  const $ = (s, r = document) => r.querySelector(s);

  const BINDINGS = [
    { key: "confirm", label: "Confirm / Select (A)", desc: "Open card, confirm option, or hold on apps" },
    { key: "back", label: "Back / Cancel (B)", desc: "Close menus or step back (Hold 2.5s to exit Tester)" },
    { key: "grabAction", label: "Grab / Move Card (Y)", desc: "Hold to reorder cards on shelves" },
    { key: "dockShortcut", label: "Pin to Front (X)", desc: "Pin focused item to the start of the row" },
    { key: "prevTab", label: "Previous Filter Tab (LB)", desc: "Switch left across All / Games / Apps / Favorites" },
    { key: "nextTab", label: "Next Filter Tab (RB)", desc: "Switch right across All / Games / Apps / Favorites" },
    { key: "lt", label: "Left Trigger (LT)", desc: "Jump to leftmost card on main screen (or left-click in mouse mode)" },
    { key: "rt", label: "Right Trigger (RT)", desc: "Jump to rightmost card on main screen (or right-click in mouse mode)" },
    { key: "sortCards", label: "Sort Tab Cards (R3)", desc: "Cycle card order (Recent / A–Z / Date Added / Size) on non-Recent tabs" },
    { key: "select", label: "Select / Exit Hold", desc: "Hold for 2.5s to exit running app/game to Home" },
    { key: "settings", label: "Start (Settings)", desc: "Open or close Launcher Settings" },
    { key: "dpadUp", label: "D-Pad Up", desc: "Accepts Button OR Axis/Hat D-Pad input" },
    { key: "dpadDown", label: "D-Pad Down", desc: "Accepts Button OR Axis/Hat D-Pad input" },
    { key: "dpadLeft", label: "D-Pad Left", desc: "Accepts Button OR Axis/Hat D-Pad input" },
    { key: "dpadRight", label: "D-Pad Right", desc: "Accepts Button OR Axis/Hat D-Pad input" },
    { key: "guide", label: "Guide / Home Button", desc: "Side overlay trigger index" },
    { key: "backPaddleLeft", label: "Left Back Paddle (L4)", desc: "Left rear grip / Hold for mouse cursor mode" },
    { key: "backPaddleRight", label: "Right Back Paddle (R4)", desc: "Right rear grip / Hold for mouse cursor mode" },
  ];

  const WIZARD_STEPS = [
    { key: "confirm", prompt: "Press A / Bottom Face Button (Confirm)" },
    { key: "back", prompt: "Press B / Right Face Button (Back)" },
    { key: "dockShortcut", prompt: "Press X / Left Face Button (Pin / Space)" },
    { key: "grabAction", prompt: "Press Y / Top Face Button (Grab / Move)" },
    { key: "prevTab", prompt: "Press LB / Left Bumper" },
    { key: "nextTab", prompt: "Press RB / Right Bumper" },
    { key: "lt", prompt: "Pull LT / Left Trigger fully" },
    { key: "rt", prompt: "Pull RT / Right Trigger fully" },
    { key: "select", prompt: "Press Select / View / Share" },
    { key: "settings", prompt: "Press Start / Menu" },
    { key: "dpadUp", prompt: "Press D-Pad UP" },
    { key: "dpadDown", prompt: "Press D-Pad DOWN" },
    { key: "dpadLeft", prompt: "Press D-Pad LEFT" },
    { key: "dpadRight", prompt: "Press D-Pad RIGHT" },
    { key: "guide", prompt: "Press Guide / Home button (or Skip)" },
    { key: "backPaddleLeft", prompt: "Press Left Back Paddle L4 (or Skip)" },
    { key: "backPaddleRight", prompt: "Press Right Back Paddle R4 (or Skip)" },
  ];

  const PRESETS = [
    {
      id: "standard",
      label: "Standard (SDL / XInput)",
      patch: { confirm: 0, back: 1, dockShortcut: 2, grabAction: 3, prevTab: 4, nextTab: 5, lt: 6, rt: 7, select: 8, settings: 9, sortCards: 11, dpadUp: 12, dpadDown: 13, dpadLeft: 14, dpadRight: 15, guide: 16, backPaddleLeft: 17, backPaddleRight: 18 },
      customized: false,
    },
    {
      id: "dinput-generic",
      label: "DInput Generic (Hat Axis 9 + Extended B17/18)",
      patch: {
        confirm: 1, back: 2, dockShortcut: 0, grabAction: 3, prevTab: 4, nextTab: 5,
        lt: 6, rt: 7, select: 8, settings: 9, sortCards: 11, guide: 12,
        dpadUp: "hat:9:up", dpadDown: "hat:9:down", dpadLeft: "hat:9:left", dpadRight: "hat:9:right",
        backPaddleLeft: 17, backPaddleRight: 18,
      },
      customized: true,
    },
    {
      id: "linux-raw-xbox",
      label: "Linux Raw Xbox (B6/B7 + Axes 6/7)",
      patch: {
        confirm: 0, back: 1, dockShortcut: 2, grabAction: 3, prevTab: 4, nextTab: 5,
        select: 6, settings: 7, guide: 8, sortCards: 10, lt: "axis:2:+1", rt: "axis:5:+1",
        dpadUp: "axis:7:-1", dpadDown: "axis:7:+1", dpadLeft: "axis:6:-1", dpadRight: "axis:6:+1", backPaddleLeft: 17, backPaddleRight: 18,
      },
      customized: true,
    },
    {
      id: "hid-generic",
      label: "HID Generic (B6/7 LB/RB, B10/11)",
      patch: { confirm: 0, back: 1, dockShortcut: 3, grabAction: 4, prevTab: 6, nextTab: 7, lt: 8, rt: 9, select: 10, settings: 11, sortCards: 11, guide: 12, dpadUp: 13, dpadDown: 14, dpadLeft: 15, dpadRight: 16, backPaddleLeft: 17, backPaddleRight: 18 },
      customized: true,
    },
  ];

  let ctx = null;
  let openState = false;
  let testMode = false; // OFF by default so menu navigation & click-to-rebind work cleanly
  let listeningKey = null;
  let wizardState = null; // { active: true, stepIdx: 0, collected: {} }
  let wizardArmedAt = 0;
  let diagData = null;
  let rafId = null;
  let idleTimerId = null;
  let padConnBound = false;
  let listenArmedAt = 0;
  let lastBoundAt = 0;
  let activePadIdx = 0;
  let focusKey = "ct-testmode";
  let prevSignalsSnapshot = new Map(); // padIdx -> { buttons: Set<number>, hats: Set<string>, activeAxes: Set<string>, axes: number[] }
  let armBaselineSnapshot = new Map(); // captured once on armListening so gradual pulls stay detectable
  const padRestAxes = new Map(); // padIndex -> calibrated rest baseline per axis
  let kbDpad = { up: false, down: false, left: false, right: false };
  let kbListenerBound = false;
  let domCache = null;
  let unsubTesterFrame = null;
  let unsubStatusChange = null;

  function getInputService() {
    return window.BuildSlateInputService || null;
  }

  function isServiceMode() {
    const svc = getInputService();
    return Boolean(svc && typeof svc.isServiceActive === "function" && svc.isServiceActive());
  }

  function syncMappingToService(uiMap, opts = {}) {
    const svc = getInputService();
    if (!svc || typeof svc.saveCustomMapping !== "function") return;
    const pads = getConnectedPads();
    const pad = pickDisplayPad(pads);
    const payload = {
      map: uiMap || {},
      reset: Boolean(opts.reset),
    };
    if (pad) {
      if (pad._vendor) payload.vendor = pad._vendor;
      if (pad._product) payload.product = pad._product;
      if (pad.id) payload.name = pad.id;
    }
    svc.saveCustomMapping(payload).then((res) => {
      if (res && res.ok && res.savedToService && res.path && window.toast && opts.announcePath) {
        window.toast(`Saved per-controller map to ${res.path}`);
      }
    }).catch(() => {});
  }

  function isOpen() {
    return openState;
  }

  function isTestMode() {
    return openState && testMode;
  }

  function justBoundRecently() {
    return performance.now() - lastBoundAt < 320;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isBtnPressed(b) {
    return Boolean(b && (b.pressed || (typeof b.value === "number" && b.value > 0.28)));
  }

  function getPadRestAxes(pad) {
    if (!pad || !pad.axes) return [];
    const axes = Array.from(pad.axes, (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
    const now = performance.now();
    const isStandard = pad.mapping === "standard";
    const isDinput = pad._protocol === "dinput";
    const isLinuxRawXpadShape = Boolean(pad.buttons && pad.buttons.length === 11 && axes.length >= 6);
    let st = padRestAxes.get(pad.index);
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
      padRestAxes.set(pad.index, st);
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

  function resolveTesterPadMap(pad, uiMap, customized) {
    const base = uiMap || {};
    if (!pad || customized) return base;
    const isRaw = !pad.mapping || pad.mapping !== "standard";
    const btnCount = pad.buttons ? pad.buttons.length : 0;
    const axisCount = pad.axes ? pad.axes.length : 0;
    const rest = getPadRestAxes(pad);
    const r2 = typeof rest[2] === "number" ? rest[2] : 0;
    const r5 = typeof rest[5] === "number" ? rest[5] : 0;
    if (isRaw && btnCount >= 10 && btnCount <= 12 && (axisCount >= 8 || (axisCount >= 6 && (r2 <= -0.65 || r5 <= -0.65)))) {
      return Object.assign({}, base, {
        select: 6,
        settings: 7,
        guide: 8,
        lt: "axis:2:+1",
        rt: "axis:5:+1",
      });
    }
    return base;
  }

  function computeTriggerRatio(axisVal, restBase, sign = 1) {
    const v = typeof axisVal === "number" && Number.isFinite(axisVal) ? axisVal : 0;
    const base = typeof restBase === "number" && Number.isFinite(restBase) ? restBase : 0;
    if (base <= -0.65 && sign > 0) return Math.max(0, Math.min(1, (v + 1) / 2));
    if (base >= 0.65 && sign < 0) return Math.max(0, Math.min(1, (1 - v) / 2));
    return Math.max(0, Math.min(1, sign > 0 ? v : -v));
  }

  function getTriggerStrengthForSpec(pad, spec, fallbackBtnIdx, fallbackAxisIdx, customized = false) {
    if (!pad) return 0;
    const rest = getPadRestAxes(pad);
    let val = 0;
    if (typeof spec === "number") {
      const b = pad.buttons[spec];
      if (b) val = Math.max(val, b.pressed ? 1 : (typeof b.value === "number" ? b.value : 0));
    } else if (typeof spec === "string") {
      const am = spec.match(/^(?:axis|trig):(\d+):(\+1|-1)$/);
      if (am) {
        const ax = Number(am[1]);
        const sign = am[2] === "+1" ? 1 : -1;
        val = Math.max(val, computeTriggerRatio(pad.axes[ax], rest[ax], sign));
      }
    }
    if (!customized && val < 0.02 && typeof fallbackBtnIdx === "number" && pad.buttons[fallbackBtnIdx]) {
      const fb = pad.buttons[fallbackBtnIdx];
      val = Math.max(val, fb.pressed ? 1 : (typeof fb.value === "number" ? fb.value : 0));
    }
    if (!customized && val < 0.02 && typeof fallbackAxisIdx === "number" && pad.axes.length > fallbackAxisIdx && (rest[fallbackAxisIdx] ?? 0) <= -0.65) {
      val = Math.max(val, computeTriggerRatio(pad.axes[fallbackAxisIdx], rest[fallbackAxisIdx], 1));
    }
    return Math.max(0, Math.min(1, val));
  }

  function getStickAxesValues(pad) {
    if (!pad || !pad.axes) return { lx: 0, ly: 0, rx: 0, ry: 0 };
    const rest = getPadRestAxes(pad);
    const axes = pad.axes;
    const a = (idx) => (typeof axes[idx] === "number" && Number.isFinite(axes[idx]) ? axes[idx] : 0);
    const b = (idx) => (typeof rest[idx] === "number" && Number.isFinite(rest[idx]) ? rest[idx] : 0);
    const lx = a(0);
    const ly = a(1);
    if (pad.mapping === "standard" || pad._evdevOnly || axes.length <= 4) {
      return { lx, ly, rx: a(2), ry: a(3) };
    }
    const b2Neg = b(2) <= -0.65;
    const b3Neg = b(3) <= -0.65;
    const b4Center = Math.abs(b(4)) < 0.65;
    const b5Center = Math.abs(b(5)) < 0.65;
    if (axes.length >= 6 && pad._protocol !== "dinput" && b2Neg && !b3Neg && b4Center) {
      return { lx, ly, rx: a(3), ry: a(4) };
    }
    if (axes.length >= 6 && !b2Neg && b3Neg && b5Center) {
      return { lx, ly, rx: a(2), ry: a(5) };
    }
    if (axes.length >= 6 && b2Neg && b3Neg && b4Center && b5Center) {
      return { lx, ly, rx: a(4), ry: a(5) };
    }
    return { lx, ly, rx: a(2), ry: a(3) };
  }

  function decodeHatAxes9(hat, restVal) {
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

  function onTesterKeyChange(pressed, e) {
    if (!openState) return;
    let dir = null;
    if (e.key === "ArrowUp") dir = "up";
    else if (e.key === "ArrowDown") dir = "down";
    else if (e.key === "ArrowLeft") dir = "left";
    else if (e.key === "ArrowRight") dir = "right";
    if (!dir) return;
    if (kbDpad[dir] !== pressed) {
      kbDpad[dir] = pressed;
    }
    if (testMode) e.preventDefault();
  }

  const onTesterKeyDown = (e) => onTesterKeyChange(true, e);
  const onTesterKeyUp = (e) => onTesterKeyChange(false, e);

  function setKbListeners(attach) {
    if (attach && !kbListenerBound) {
      window.addEventListener("keydown", onTesterKeyDown, true);
      window.addEventListener("keyup", onTesterKeyUp, true);
      kbListenerBound = true;
    } else if (!attach && kbListenerBound) {
      window.removeEventListener("keydown", onTesterKeyDown, true);
      window.removeEventListener("keyup", onTesterKeyUp, true);
      kbListenerBound = false;
      kbDpad = { up: false, down: false, left: false, right: false };
    }
  }

  function isBindingSpecActive(pad, spec) {
    if (!pad || spec === undefined || spec === null) return false;
    if (typeof spec === "number") {
      return isBtnPressed(pad.buttons[spec]);
    }
    if (typeof spec === "string") {
      const am = spec.match(/^(?:axis|trig):(\d+):(\+1|-1)$/);
      if (am) {
        const ax = Number(am[1]);
        const sign = am[2] === "+1" ? 1 : -1;
        const val = pad.axes[ax];
        if (typeof val !== "number" || !Number.isFinite(val)) return false;
        const rest = getPadRestAxes(pad);
        const base = typeof rest[ax] === "number" ? rest[ax] : 0;
        if (sign > 0 && base <= -0.65) return val > -0.25;
        if (sign < 0 && base >= 0.65) return val < 0.25;
        return sign > 0 ? val > 0.52 : val < -0.52;
      }
      const hm = spec.match(/^hat:(\d+):(up|down|left|right)$/);
      if (hm) {
        const ax = Number(hm[1]);
        const dir = hm[2];
        const rest = getPadRestAxes(pad);
        if (ax === 8 || ax === 9) return decodeHatAxes9(pad.axes[ax], rest[ax]).includes(dir);
      }
    }
    return false;
  }

  function formatBindingSpec(spec) {
    if (typeof spec === "number") return "Button " + spec;
    if (typeof spec === "string") {
      const am = spec.match(/^(?:axis|trig):(\d+):(\+1|-1)$/);
      if (am) return `Axis ${am[1]} (${am[2] === "+1" ? "+" : "-"})`;
      const hm = spec.match(/^hat:(\d+):(up|down|left|right)$/);
      if (hm) return `Axis ${hm[1]} Hat (${hm[2].toUpperCase()})`;
    }
    return "—";
  }

  function extractActiveDpadSignals(pad, gmap) {
    const state = { up: false, down: false, left: false, right: false };
    if (!pad) return state;

    const checks = [
      ["up", gmap && gmap.dpadUp !== undefined ? gmap.dpadUp : 12],
      ["down", gmap && gmap.dpadDown !== undefined ? gmap.dpadDown : 13],
      ["left", gmap && gmap.dpadLeft !== undefined ? gmap.dpadLeft : 14],
      ["right", gmap && gmap.dpadRight !== undefined ? gmap.dpadRight : 15],
    ];
    checks.forEach(([dir, spec]) => {
      if (isBindingSpecActive(pad, spec)) state[dir] = true;
    });

    // Standard buttons 12..15
    [[12, "up"], [13, "down"], [14, "left"], [15, "right"]].forEach(([idx, dir]) => {
      if (!state[dir] && isBtnPressed(pad.buttons[idx])) state[dir] = true;
    });

    // Hat switch on axes[9] (or axes[8] on 9-axis controllers)
    const restHat = getPadRestAxes(pad);
    if (pad.axes.length >= 10) {
      for (const dir of decodeHatAxes9(pad.axes[9], restHat[9])) state[dir] = true;
    } else if (pad.axes.length === 9) {
      for (const dir of decodeHatAxes9(pad.axes[8], restHat[8])) state[dir] = true;
    }

    // Raw Linux D-Pad axes[6] / axes[7]
    if (pad.axes.length >= 8) {
      const ax6 = pad.axes[6];
      const ax7 = pad.axes[7];
      if (typeof ax6 === "number") {
        if (ax6 < -0.48) state.left = true;
        else if (ax6 > 0.48) state.right = true;
      }
      if (typeof ax7 === "number") {
        if (ax7 < -0.48) state.up = true;
        else if (ax7 > 0.48) state.down = true;
      }
    } else if (pad.axes.length >= 6) {
      // Some HID raw controllers report D-Pad on axes[4]/axes[5] (only if centered at rest, not -1 resting trigger)
      const rest = getPadRestAxes(pad);
      if (Math.abs(rest[4] ?? 0) < 0.65 && Math.abs(rest[5] ?? 0) < 0.65) {
        const ax4 = pad.axes[4];
        const ax5 = pad.axes[5];
        if (typeof ax4 === "number") {
          if (ax4 < -0.52) state.left = true;
          else if (ax4 > 0.52) state.right = true;
        }
        if (typeof ax5 === "number") {
          if (ax5 < -0.52) state.up = true;
          else if (ax5 > 0.52) state.down = true;
        }
      }
    }

    return state;
  }

  function extractMergedDpadSignals(pads, gmap) {
    const out = { up: false, down: false, left: false, right: false };
    pads.forEach((p) => {
      const s = extractActiveDpadSignals(p, gmap);
      if (s.up) out.up = true;
      if (s.down) out.down = true;
      if (s.left) out.left = true;
      if (s.right) out.right = true;
    });
    if (testMode) {
      if (kbDpad.up) out.up = true;
      if (kbDpad.down) out.down = true;
      if (kbDpad.left) out.left = true;
      if (kbDpad.right) out.right = true;
    }
    return out;
  }

  function getConnectedPads() {
    if (isServiceMode()) {
      const svc = getInputService();
      return svc && typeof svc.getTesterPads === "function" ? svc.getTesterPads() : [];
    }
    if (typeof window.getBuildSlateGamepads === "function") {
      return window.getBuildSlateGamepads();
    }
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const list = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i]) list.push(raw[i]);
    }
    return list;
  }

  function padHasAnyActivity(p) {
    if (!p) return false;
    if (p.buttons.some((b) => isBtnPressed(b))) return true;
    const rest = getPadRestAxes(p);
    if (p.axes.length >= 10 && decodeHatAxes9(p.axes[9], rest[9]).length > 0) return true;
    if (p.axes.length === 9 && decodeHatAxes9(p.axes[8], rest[8]).length > 0) return true;
    if (p.axes.length >= 8 && (Math.abs(p.axes[6] || 0) > 0.48 || Math.abs(p.axes[7] || 0) > 0.48)) return true;
    for (let i = 0; i < Math.min(6, p.axes.length); i++) {
      const v = typeof p.axes[i] === "number" ? p.axes[i] : 0;
      const b = typeof rest[i] === "number" ? rest[i] : 0;
      if (Math.abs(v - b) > 0.35) return true;
    }
    return false;
  }

  function pickDisplayPad(pads) {
    if (!pads.length) return null;
    for (let i = 0; i < pads.length; i++) {
      if (padHasAnyActivity(pads[i])) {
        activePadIdx = i;
        return pads[i];
      }
    }
    if (activePadIdx >= pads.length) activePadIdx = 0;
    return pads[activePadIdx] || pads[0];
  }

  function snapshotSignalsByPad(pads) {
    const map = new Map();
    pads.forEach((p, idx) => {
      const buttons = new Set();
      p.buttons.forEach((b, bIdx) => {
        if (isBtnPressed(b)) buttons.add(bIdx);
      });
      const restAxes = getPadRestAxes(p).slice();
      const hats = new Set();
      if (p.axes.length >= 10) {
        decodeHatAxes9(p.axes[9], restAxes[9]).forEach((dir) => hats.add("hat:9:" + dir));
      }
      if (p.axes.length === 9) {
        decodeHatAxes9(p.axes[8], restAxes[8]).forEach((dir) => hats.add("hat:8:" + dir));
      }
      const axes = Array.from(p.axes || [], (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
      map.set(idx, { buttons, hats, axes, restAxes });
    });
    return map;
  }

  function armListening(key) {
    wizardState = null;
    listeningKey = key;
    listenArmedAt = performance.now();
    const snap = snapshotSignalsByPad(getConnectedPads());
    prevSignalsSnapshot = snap;
    armBaselineSnapshot = snap;
    render();
  }

  function startAutoMapWizard() {
    listeningKey = null;
    wizardState = { active: true, stepIdx: 0, collected: {} };
    wizardArmedAt = performance.now();
    const snap = snapshotSignalsByPad(getConnectedPads());
    prevSignalsSnapshot = snap;
    armBaselineSnapshot = snap;
    render();
    wakeLiveDom();
  }

  function stepWizard(action) {
    if (!wizardState || !wizardState.active) return;
    if (action.type === "back") {
      wizardState.stepIdx = Math.max(0, wizardState.stepIdx - 1);
      wizardArmedAt = performance.now();
      const snap = snapshotSignalsByPad(getConnectedPads());
      prevSignalsSnapshot = snap;
      armBaselineSnapshot = snap;
      render();
      return;
    }
    const curStep = WIZARD_STEPS[wizardState.stepIdx];
    if (action.type === "record" && curStep) {
      wizardState.collected[curStep.key] = action.spec;
    }
    const nextIdx = wizardState.stepIdx + 1;
    if (nextIdx >= WIZARD_STEPS.length) {
      if (ctx) {
        const ui = ctx.getUi();
        if (!ui.gamepad || typeof ui.gamepad !== "object") {
          ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
        }
        if (!ui.gamepad.map || typeof ui.gamepad.map !== "object") {
          ui.gamepad.map = {};
        }
        Object.assign(ui.gamepad.map, wizardState.collected);
        ui.gamepad.customized = true;
        if (typeof ctx.onSave === "function") ctx.onSave();
        syncMappingToService(ui.gamepad.map, { announcePath: true });
      }
      const count = Object.keys(wizardState.collected).length;
      wizardState = null;
      lastBoundAt = performance.now();
      focusKey = "ct-wizard";
      if (window.toast) window.toast(`Auto-Map complete (${count} bindings saved)`);
      render();
      return;
    }
    wizardState.stepIdx = nextIdx;
    wizardArmedAt = performance.now();
    const snap = snapshotSignalsByPad(getConnectedPads());
    prevSignalsSnapshot = snap;
    armBaselineSnapshot = snap;
    render();
  }

  function cancelListening() {
    listeningKey = null;
    wizardState = null;
    armBaselineSnapshot = new Map();
    render();
  }

  function applyBinding(key, spec) {
    if (!ctx) return;
    const ui = ctx.getUi();
    if (!ui.gamepad || typeof ui.gamepad !== "object") {
      ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
    }
    if (!ui.gamepad.map || typeof ui.gamepad.map !== "object") {
      ui.gamepad.map = {};
    }
    ui.gamepad.map[key] = spec;
    ui.gamepad.customized = true;
    listeningKey = null;
    lastBoundAt = performance.now();
    focusKey = "bind-" + key;
    const pretty = formatBindingSpec(spec);
    if (typeof ctx.onSave === "function") ctx.onSave();
    syncMappingToService(ui.gamepad.map, { announcePath: false });
    if (window.toast) window.toast("Bound " + key + " → " + pretty);
    render();
  }

  function applyPreset(presetId) {
    if (!ctx) return;
    const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
    const ui = ctx.getUi();
    if (!ui.gamepad || typeof ui.gamepad !== "object") {
      ui.gamepad = window.LauncherState.defaultUiConfig().gamepad;
    }
    ui.gamepad.map = Object.assign({}, preset.patch);
    ui.gamepad.customized = preset.customized;
    listeningKey = null;
    if (typeof ctx.onSave === "function") ctx.onSave();
    syncMappingToService(ui.gamepad.map, { reset: !preset.customized, announcePath: preset.customized });
    if (window.toast) window.toast("Applied preset: " + preset.label);
    render();
  }

  function resetDefaults() {
    if (!ctx) return;
    const def = window.LauncherState.defaultUiConfig().gamepad;
    const ui = ctx.getUi();
    ui.gamepad = JSON.parse(JSON.stringify(def));
    listeningKey = null;
    if (typeof ctx.onSave === "function") ctx.onSave();
    syncMappingToService(ui.gamepad.map, { reset: true, announcePath: false });
    if (window.toast) window.toast("Controller mapping reset to defaults");
    render();
  }

  function getFocusableTargets() {
    const sheet = $("#ct-sheet");
    if (!sheet) return [];
    return [...sheet.querySelectorAll("[data-ct-focus]")];
  }

  function ensureScrollVisible(el) {
    if (!el) return;
    const container = el.closest(".ct-pane");
    if (!container) return;
    const cr = container.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.top < cr.top + 8 || er.bottom > cr.bottom - 8) {
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
    }
  }

  function applyFocusRing() {
    const list = getFocusableTargets();
    if (!list.length) return;
    let idx = list.findIndex((el) => el.dataset.ctFocus === focusKey);
    if (idx < 0) idx = 0;
    focusKey = list[idx].dataset.ctFocus;
    list.forEach((el, i) => {
      const on = i === idx && !testMode;
      el.classList.toggle("ct-keyfocus", on);
      if (on) ensureScrollVisible(el);
    });
  }

  function findNeighborKey(direction) {
    const list = getFocusableTargets();
    if (!list.length) return focusKey;
    const curIdx = Math.max(0, list.findIndex((el) => el.dataset.ctFocus === focusKey));
    const cur = list[curIdx].getBoundingClientRect();
    const cx = cur.left + cur.width / 2;
    const cy = cur.top + cur.height / 2;

    let bestIdx = -1;
    let bestScore = Infinity;

    list.forEach((el, i) => {
      if (i === curIdx) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) return;
      const rx = r.left + r.width / 2;
      const ry = r.top + r.height / 2;

      if (direction === "left" && rx >= cx - 6) return;
      if (direction === "right" && rx <= cx + 6) return;
      if (direction === "up" && ry >= cy - 6) return;
      if (direction === "down" && ry <= cy + 6) return;

      const dx = Math.abs(rx - cx);
      const dy = Math.abs(ry - cy);
      const score = (direction === "left" || direction === "right")
        ? dx + dy * 2.2
        : dy + dx * 0.45;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    });

    if (bestIdx >= 0) return list[bestIdx].dataset.ctFocus;
    return focusKey;
  }

  function handleAction(a) {
    if (!openState) return false;
    if (listeningKey || (wizardState && wizardState.active)) {
      if (a === "back") cancelListening();
      return true;
    }
    if (testMode) {
      return true;
    }

    if (a === "up" || a === "down" || a === "left" || a === "right") {
      const next = findNeighborKey(a);
      if (next !== focusKey) {
        focusKey = next;
        applyFocusRing();
      }
      return true;
    }
    if (a === "confirm") {
      const target = getFocusableTargets().find((el) => el.dataset.ctFocus === focusKey);
      if (target) target.click();
      return true;
    }
    if (a === "back") {
      if (window.toast) window.toast("Hold B for 2.0s (or select Close) to exit Tester");
      return true;
    }
    return false;
  }

  function updateBHoldProgress(pct, remainingSec, active) {
    const hud = (domCache && domCache.hud) || $("#ct-b-hold-hud");
    const fill = (domCache && domCache.holdFill) || $("#ct-b-hold-fill");
    const txt = (domCache && domCache.holdTxt) || $("#ct-b-hold-txt");
    if (!hud) return;
    hud.classList.toggle("active", Boolean(active));
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct * 100)).toFixed(1)}%`;
    if (txt) {
      txt.textContent = active
        ? `Hold B to Exit (${remainingSec.toFixed(1)}s)`
        : "Hold B for 2.0s to exit Tester";
    }
  }

  function assessPadDiagnostics(pad) {
    const svc = getInputService();
    const svcState = svc && typeof svc.getState === "function" ? svc.getState() : null;
    const svcRunning = isServiceMode();
    const mapDir = (svcState && svcState.mappingsDir) || "~/.config/buildslate-de/input-mappings";

    if (svcRunning) {
      const mouseWarn = svcState && svcState.mouseAvailable === false;
      const vid = pad && pad._vendor ? pad._vendor : "<vid>";
      const pid = pad && pad._product ? pad._product : "<pid>";
      const mapSrc = (pad && pad._mappingSource) ? pad._mappingSource : "SDL GameControllerDB";
      const mapFile = `${mapDir}/${vid}_${pid}.json`;
      if (!pad) {
        return {
          protoLabel: "Input service: Running",
          paddleBadge: mouseWarn ? "Mouse Fallback (No /dev/uinput)" : "Live buildslate-input Stream (≤60 Hz)",
          ok: !mouseWarn,
          detail: mouseWarn
            ? "buildslate-input is running, but /dev/uinput permission is missing (using in-launcher fallback cursor). Open Settings → Controls → Self-Check to fix. Press any button on your controller to inspect live signals."
            : `Showing live controller state from buildslate-input (udev hotplug). Custom rebinds save per controller to ${mapDir}/<vid>_<pid>.json.`,
        };
      }
      return {
        protoLabel: `Input service: Running · ${mapSrc}`,
        paddleBadge: mouseWarn
          ? "Mouse Fallback (No /dev/uinput)"
          : ((pad._hasSeparatePaddles ? "L4 / R4 Paddles Active ✓" : `buildslate-input (${vid}:${pid})`)),
        ok: !mouseWarn,
        detail: mouseWarn
          ? `Showing live events from buildslate-input (${pad._devnode || "evdev"}). System mouse unavailable (no /dev/uinput permission — open Self-Check to fix). Custom map file: ${mapFile}`
          : `Showing live events from buildslate-input (${pad._devnode || "evdev"}, owner: ${svcState ? svcState.owner : "launcher"}). Custom rebinds save to ${mapFile}.`,
      };
    }

    const name = pad ? String(pad.id || "").toLowerCase() : "";
    const drv = pad && pad._driver ? String(pad._driver).toLowerCase() : "";
    const codes = (pad && Array.isArray(pad._evdevKeycodes)) ? pad._evdevKeycodes : [];
    const btnLen = pad && pad.buttons ? pad.buttons.length : 0;
    const hasPaddleCodes = Boolean(
      (pad && pad._hasSeparatePaddles)
      || btnLen >= 18
      || codes.some((c) => c === 0x13f || (c >= 0x224 && c <= 0x227) || (c >= 0x2c0 && c <= 0x2cf)),
    );
    const fallbackHint = "Input service: Not running (using fallback) — open Settings → Controls → Self-Check to install or start buildslate-input without a terminal.";

    if (!pad) {
      return {
        protoLabel: "Input service: Not running (using fallback)",
        paddleBadge: "Open Self-Check to Enable Service",
        ok: false,
        detail: `${fallbackHint} Press any button to test fallback signals.`,
      };
    }
    if (drv.includes("xone") || drv.includes("xpadneo") || (pad._protocol === "xone-gip")) {
      return {
        protoLabel: "Input service: Not running (using fallback)",
        paddleBadge: `Xbox GIP (${drv || "xone"}) · Fallback`,
        ok: false,
        detail: `${fallbackHint} Currently reading Xbox GIP over legacy fallback.`,
      };
    }
    if (drv === "xpad" || pad._protocol === "xinput-360" || (pad.mapping === "standard" && (name.includes("xbox 360") || name.includes("xinput")))) {
      return {
        protoLabel: "Input service: Not running (using fallback)",
        paddleBadge: hasPaddleCodes ? "XInput + Grips · Fallback" : "Xbox 360 XInput · Fallback",
        ok: false,
        detail: `${fallbackHint} Currently reading XInput over legacy fallback.`,
      };
    }
    return {
      protoLabel: "Input service: Not running (using fallback)",
      paddleBadge: pad._evdevOnly ? "Evdev Fallback Active" : "Web Gamepad Fallback Active",
      ok: false,
      detail: `${fallbackHint} Rebinds currently save to config.json and will auto-copy to ${mapDir}/<vid>_<pid>.json once the service connects.`,
    };
  }

  function render() {
    const modal = $("#ct-modal");
    const sheet = $("#ct-sheet");
    if (!modal || !sheet || !openState || !ctx) return;
    const ui = ctx.getUi();
    const gpCfg = (ui && ui.gamepad) || {};
    const rawMap = gpCfg.map || {};

    const pads = getConnectedPads();
    const activePad = pickDisplayPad(pads);
    const map = resolveTesterPadMap(activePad, rawMap, Boolean(gpCfg.customized));
    const dpadState = extractMergedDpadSignals(pads, map);
    const diag = assessPadDiagnostics(activePad);

    const btnCount = activePad ? Math.max(20, activePad.buttons.length) : 20;
    const btnTags = { 17: "L4", 18: "R4", 19: "L5", 20: "R5" };
    const buttonsHtml = Array.from({ length: btnCount }, (_, i) => {
      const b = activePad && activePad.buttons[i];
      const pressed = isBtnPressed(b);
      const val = b ? b.value.toFixed(2) : "0.00";
      const tag = btnTags[i] ? ` (${btnTags[i]})` : "";
      return `
        <div class="ct-btn-cell ${pressed ? "pressed" : ""}" data-ct-btn="${i}">
          <span class="ct-btn-idx tabular">B${i}${tag}</span>
          <span class="ct-btn-val tabular">${val}</span>
        </div>
      `;
    }).join("");

    const axisCount = activePad ? Math.max(4, activePad.axes.length) : 4;
    const axesHtml = Array.from({ length: axisCount }, (_, i) => {
      const val = activePad && typeof activePad.axes[i] === "number" ? activePad.axes[i] : 0;
      const clamped = Math.max(-1, Math.min(1, val));
      const pct = ((clamped + 1) / 2) * 100;
      return `
        <div class="ct-axis-row" data-ct-axis="${i}">
          <span class="ct-axis-lbl tabular">Axis ${i}</span>
          <div class="ct-axis-track">
            <div class="ct-axis-center"></div>
            <div class="ct-axis-pip" style="left:${pct.toFixed(1)}%"></div>
          </div>
          <span class="ct-axis-val tabular">${val.toFixed(2)}</span>
        </div>
      `;
    }).join("");

    const { lx, ly, rx, ry } = getStickAxesValues(activePad);
    const ltVal = getTriggerStrengthForSpec(activePad, map.lt, 6, 2, Boolean(gpCfg.customized));
    const rtVal = getTriggerStrengthForSpec(activePad, map.rt, 7, 5, Boolean(gpCfg.customized));

    const mapHtml = BINDINGS.map((b) => {
      const spec = (wizardState && wizardState.active && wizardState.collected[b.key] !== undefined)
        ? wizardState.collected[b.key]
        : map[b.key];
      const isWizardCur = Boolean(wizardState && wizardState.active && WIZARD_STEPS[wizardState.stepIdx]?.key === b.key);
      const isListening = listeningKey === b.key || isWizardCur;
      return `
        <button type="button" class="ct-map-row ${isListening ? "listening" : ""}" data-ct-bind="${b.key}" data-ct-focus="bind-${b.key}">
          <div class="ct-map-info">
            <span class="ct-map-name">${escapeHtml(b.label)}</span>
            <span class="ct-map-desc">${escapeHtml(b.desc)}</span>
          </div>
          <span class="ct-map-val tabular">${isListening ? "Press input…" : escapeHtml(formatBindingSpec(spec))}</span>
        </button>
      `;
    }).join("");

    const dpadActiveDirs = ["up", "down", "left", "right"].filter((d) => dpadState[d]).map((d) => d.toUpperCase());
    const wizStep = wizardState && wizardState.active ? WIZARD_STEPS[wizardState.stepIdx] : null;
    const wizardHtml = wizStep
      ? `
        <div id="ct-wizard-hud" class="ct-wizard-hud">
          <div class="ct-wizard-copy">
            <strong>Auto-Map Step ${wizardState.stepIdx + 1} / ${WIZARD_STEPS.length}</strong>
            <span>${escapeHtml(wizStep.prompt)}</span>
          </div>
          <div class="ct-wizard-actions">
            <button type="button" id="ct-wiz-back" class="ed-mini">Back</button>
            <button type="button" id="ct-wiz-skip" class="ed-mini">Skip Step</button>
            <button type="button" id="ct-wiz-cancel" class="ed-mini">Cancel</button>
          </div>
        </div>
      `
      : "";

    sheet.innerHTML = `
      <header class="ct-head">
        <div>
          <h2>Controller Tester &amp; Input Mapper</h2>
          <p class="ct-sub">${activePad
            ? `${escapeHtml(activePad.id)} · ${escapeHtml(activePad.mapping || "raw evdev/hid")} mapping · ${activePad.buttons.length} buttons, ${activePad.axes.length} axes`
            : "No controller signal detected yet — press any button, trigger, or D-Pad on your controller"}</p>
        </div>
        <div class="ct-head-actions">
          <button type="button" id="ct-wizard-btn" class="ed-mini ${wizStep ? "primary" : ""}" data-ct-focus="ct-wizard" title="Walk through every button, trigger, D-Pad direction, and L4/R4 back paddle">
            ${wizStep ? "Calibrating…" : "Auto-Map Controller"}
          </button>
          <button type="button" id="ct-testmode-btn" class="ed-mini ${testMode ? "primary" : ""}" data-ct-focus="ct-testmode">
            ${testMode ? "Test Mode: ON" : "Test Mode: OFF"}
          </button>
          <button type="button" id="ct-preset-dinput-btn" class="ed-mini" data-ct-focus="ct-preset-dinput" title="Generic DirectInput layout (B1=A, B2=B, B0=X, Hat Axis 9 D-Pad, B17/18 Paddles)">DInput Generic</button>
          <button type="button" id="ct-preset-xbox-btn" class="ed-mini" data-ct-focus="ct-preset-xbox" title="Use Linux Raw Xbox evdev indices (B6=Select, B7=Start, Axes 2/5 Triggers, Axes 6/7 D-Pad)">Linux Raw Xbox</button>
          <button type="button" id="ct-preset-hid-btn" class="ed-mini" data-ct-focus="ct-preset-hid" title="Use Android/HID Generic gap indices (B3=X, B4=Y, B6/7=LB/RB, B8/9=LT/RT)">HID Generic</button>
          <button type="button" id="ct-reset-btn" class="ed-mini" data-ct-focus="ct-reset">Reset</button>
          <button type="button" id="ct-close-btn" class="ed-mini" data-ct-focus="ct-close">Close</button>
        </div>
      </header>

      ${wizardHtml}

      <div id="ct-b-hold-hud" class="ct-b-hold-hud">
        <span id="ct-b-hold-txt">Hold B for 2.0s to exit Tester</span>
        <div class="ct-b-hold-track"><div id="ct-b-hold-fill" class="ct-b-hold-fill"></div></div>
      </div>

      <div class="ct-body">
        <section class="ct-pane ct-live-pane" aria-label="Live controller state">
          <div class="ct-pane-title">Live Hardware Signals ${testMode ? "· TEST CAPTURE ACTIVE" : "· NAVIGATION ENABLED"}</div>
          <div class="ct-diag-bar ${diag.ok ? "ok" : "warn"}">
            <div class="ct-diag-badges">
              <span class="ct-diag-badge">${escapeHtml(diag.protoLabel)}</span>
              <span class="ct-diag-badge ${diag.ok ? "ok" : "warn"}">${escapeHtml(diag.paddleBadge)}</span>
            </div>
            <p class="ct-diag-note">${escapeHtml(diag.detail)}</p>
          </div>
          <div class="ct-sticks">
            <div class="ct-stick-box">
              <div class="ct-stick-pad">
                <div class="ct-stick-cross"></div>
                <div id="ct-dot-l" class="ct-stick-dot" style="transform:translate(${(lx * 34).toFixed(1)}px, ${(ly * 34).toFixed(1)}px)"></div>
              </div>
              <span class="ct-stick-cap tabular">Left Stick (<span id="ct-xy-l">${lx.toFixed(2)}, ${ly.toFixed(2)}</span>)</span>
            </div>
            <div class="ct-stick-box">
              <div id="ct-dpad-pad" class="ct-dpad-pad" aria-label="D-Pad live indicator">
                <div id="ct-dp-up" class="ct-dpad-dir up ${dpadState.up ? "pressed" : ""}">▲</div>
                <div id="ct-dp-left" class="ct-dpad-dir left ${dpadState.left ? "pressed" : ""}">◀</div>
                <div class="ct-dpad-dir center">+</div>
                <div id="ct-dp-right" class="ct-dpad-dir right ${dpadState.right ? "pressed" : ""}">▶</div>
                <div id="ct-dp-down" class="ct-dpad-dir down ${dpadState.down ? "pressed" : ""}">▼</div>
              </div>
              <span class="ct-stick-cap tabular">D-Pad (<span id="ct-dpad-state">${dpadActiveDirs.length ? dpadActiveDirs.join("+") : "Idle"}</span>)</span>
            </div>
            <div class="ct-stick-box">
              <div class="ct-stick-pad">
                <div class="ct-stick-cross"></div>
                <div id="ct-dot-r" class="ct-stick-dot" style="transform:translate(${(rx * 34).toFixed(1)}px, ${(ry * 34).toFixed(1)}px)"></div>
              </div>
              <span class="ct-stick-cap tabular">Right Stick (<span id="ct-xy-r">${rx.toFixed(2)}, ${ry.toFixed(2)}</span>)</span>
            </div>
          </div>

          <div class="ct-triggers">
            <div class="ct-trig-box">
              <div class="ct-trig-head">
                <span class="ct-trig-lbl">LT Trigger</span>
                <span id="ct-trig-lt-val" class="ct-trig-val tabular">${Math.round(ltVal * 100)}%</span>
              </div>
              <div class="ct-trig-track"><div id="ct-trig-lt-fill" class="ct-trig-fill ${ltVal > 0.28 ? "active" : ""}" style="width:${(ltVal * 100).toFixed(1)}%"></div></div>
            </div>
            <div class="ct-trig-box">
              <div class="ct-trig-head">
                <span class="ct-trig-lbl">RT Trigger</span>
                <span id="ct-trig-rt-val" class="ct-trig-val tabular">${Math.round(rtVal * 100)}%</span>
              </div>
              <div class="ct-trig-track"><div id="ct-trig-rt-fill" class="ct-trig-fill ${rtVal > 0.28 ? "active" : ""}" style="width:${(rtVal * 100).toFixed(1)}%"></div></div>
            </div>
          </div>

          <div class="ct-sub-heading">Raw &amp; Evdev Button Indices (0 – ${btnCount - 1})</div>
          <div id="ct-btn-grid" class="ct-btn-grid">${buttonsHtml}</div>

          <div class="ct-sub-heading">Raw Analog Axes &amp; Hat Switches</div>
          <div id="ct-axes-list" class="ct-axes-list">${axesHtml}</div>
        </section>

        <section class="ct-pane ct-map-pane" aria-label="Input remapping">
          <div class="ct-pane-title">Click-to-Rebind Actions</div>
          <p class="ct-map-note">${wizStep
            ? `Auto-Map active: ${escapeHtml(wizStep.prompt)}`
            : (listeningKey
              ? "Listening for next button, trigger pull, D-Pad direction, or hat/axis… Press any control (Esc to cancel)."
              : (testMode
                ? "Test Mode is ON: menu navigation is paused so all controller inputs act as test signals. Click Test Mode OFF or hold B (2.0s) to return."
                : "Use Auto-Map Controller for fast DInput setup, or click any row to rebind buttons, analog triggers, D-Pad axes, and L4/R4 back paddles."))}</p>
          <div class="ct-map-list">${mapHtml}</div>
        </section>
      </div>
    `;

    domCache = {
      btnGrid: $("#ct-btn-grid"),
      btnCells: [...sheet.querySelectorAll("[data-ct-btn]")].map((cell) => ({
        cell,
        valEl: cell.querySelector(".ct-btn-val"),
      })),
      axisRows: [...sheet.querySelectorAll("[data-ct-axis]")].map((row) => ({
        row,
        pip: row.querySelector(".ct-axis-pip"),
        valEl: row.querySelector(".ct-axis-val"),
      })),
      hud: $("#ct-b-hold-hud"),
      holdFill: $("#ct-b-hold-fill"),
      holdTxt: $("#ct-b-hold-txt"),
      dotL: $("#ct-dot-l"),
      dotR: $("#ct-dot-r"),
      xyL: $("#ct-xy-l"),
      xyR: $("#ct-xy-r"),
      dpUp: $("#ct-dp-up"),
      dpDown: $("#ct-dp-down"),
      dpLeft: $("#ct-dp-left"),
      dpRight: $("#ct-dp-right"),
      dpState: $("#ct-dpad-state"),
      trigLtFill: $("#ct-trig-lt-fill"),
      trigLtVal: $("#ct-trig-lt-val"),
      trigRtFill: $("#ct-trig-rt-fill"),
      trigRtVal: $("#ct-trig-rt-val"),
    };

    $("#ct-wizard-btn").onclick = () => {
      if (wizardState && wizardState.active) cancelListening();
      else startAutoMapWizard();
    };
    $("#ct-wiz-back")?.addEventListener("click", () => stepWizard({ type: "back" }));
    $("#ct-wiz-skip")?.addEventListener("click", () => stepWizard({ type: "skip" }));
    $("#ct-wiz-cancel")?.addEventListener("click", () => cancelListening());
    $("#ct-testmode-btn").onclick = () => {
      testMode = !testMode;
      focusKey = "ct-testmode";
      render();
    };
    $("#ct-preset-dinput-btn").onclick = () => applyPreset("dinput-generic");
    $("#ct-preset-xbox-btn").onclick = () => applyPreset("linux-raw-xbox");
    $("#ct-preset-hid-btn").onclick = () => applyPreset("hid-generic");
    $("#ct-close-btn").onclick = () => close();
    $("#ct-reset-btn").onclick = () => resetDefaults();
    sheet.querySelectorAll("[data-ct-bind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.ctBind;
        focusKey = "bind-" + k;
        if (listeningKey === k) cancelListening();
        else armListening(k);
      });
    });

    applyFocusRing();
  }

  function detectNewBindingFromSnapshots(prevMap, curMap, baselineMap) {
    for (const [pIdx, cur] of curMap.entries()) {
      const prev = prevMap.get(pIdx) || { buttons: new Set(), hats: new Set(), axes: [], restAxes: [] };
      const base = (baselineMap && baselineMap.get(pIdx)) || prev;

      // 1. Check newly pressed physical buttons (including D-Pad B12-B15 & analog triggers reporting as buttons)
      for (const btnIdx of cur.buttons) {
        if (!base.buttons.has(btnIdx) && !prev.buttons.has(btnIdx)) return btnIdx;
      }

      // 2. Check Axis 8 / Axis 9 hat switch transitions
      for (const hatSpec of cur.hats) {
        if (!base.hats.has(hatSpec) && !prev.hats.has(hatSpec)) return hatSpec;
      }

      // 3. Check raw D-Pad axes & trigger axes (Axes 6/7, 4/5, 2/3, 8+) using armed baseline
      const priorityAxes = [];
      for (const idx of [6, 7, 4, 5, 2, 3]) {
        if (idx < cur.axes.length) priorityAxes.push(idx);
      }
      for (let i = 8; i < cur.axes.length; i++) {
        if (i !== 9) priorityAxes.push(i);
      }

      const baseAxes = (base.axes && base.axes.length) ? base.axes : (cur.restAxes || []);
      for (const idx of priorityAxes) {
        const curVal = cur.axes[idx] ?? 0;
        const prevVal = idx < prev.axes.length ? prev.axes[idx] : 0;
        const baseVal = idx < baseAxes.length ? baseAxes[idx] : prevVal;

        // Analog triggers resting near -1.0 -> pulled toward +1.0
        if (baseVal <= -0.65) {
          if (curVal - baseVal >= 0.55) return `axis:${idx}:+1`;
          continue;
        }
        // Inverted analog triggers resting near +1.0 -> pulled toward -1.0
        if (baseVal >= 0.65) {
          if (baseVal - curVal >= 0.55) return `axis:${idx}:-1`;
          continue;
        }

        const thr = (idx === 6 || idx === 7 || idx === 4 || idx === 5) ? 0.54 : 0.62;
        if (curVal >= thr && prevVal < thr && baseVal < thr) return `axis:${idx}:+1`;
        if (curVal <= -thr && prevVal > -thr && baseVal > -thr) return `axis:${idx}:-1`;
      }
    }
    return null;
  }

  function updateLiveDom() {
    if (!openState) return;
    const pads = getConnectedPads();
    const activePad = pickDisplayPad(pads);
    const ui = ctx ? ctx.getUi() : null;
    const gpCfg = (ui && ui.gamepad) || {};
    const gmap = resolveTesterPadMap(activePad, gpCfg.map || {}, Boolean(gpCfg.customized));

    if (activePad) {
      const targetBtnCells = Math.max(20, activePad.buttons.length);
      if (!domCache || !domCache.btnGrid || domCache.btnCells.length !== targetBtnCells || domCache.axisRows.length !== Math.max(4, activePad.axes.length)) {
        render();
      } else {
        for (let i = 0; i < domCache.btnCells.length; i++) {
          const b = activePad.buttons[i];
          const entry = domCache.btnCells[i];
          const pressed = isBtnPressed(b);
          if (entry) {
            entry.cell.classList.toggle("pressed", pressed);
            if (entry.valEl) entry.valEl.textContent = (b ? b.value : 0).toFixed(2);
          }
        }

        activePad.axes.forEach((val, i) => {
          const entry = domCache.axisRows[i];
          if (!entry) return;
          const clamped = Math.max(-1, Math.min(1, val));
          const pct = ((clamped + 1) / 2) * 100;
          if (entry.pip) entry.pip.style.left = pct.toFixed(1) + "%";
          if (entry.valEl) entry.valEl.textContent = val.toFixed(2);
        });

        const { lx, ly, rx, ry } = getStickAxesValues(activePad);
        const ltVal = getTriggerStrengthForSpec(activePad, gmap.lt, 6, 2, Boolean(gpCfg.customized));
        const rtVal = getTriggerStrengthForSpec(activePad, gmap.rt, 7, 5, Boolean(gpCfg.customized));
        if (domCache.dotL) domCache.dotL.style.transform = `translate(${(lx * 34).toFixed(1)}px, ${(ly * 34).toFixed(1)}px)`;
        if (domCache.dotR) domCache.dotR.style.transform = `translate(${(rx * 34).toFixed(1)}px, ${(ry * 34).toFixed(1)}px)`;
        if (domCache.xyL) domCache.xyL.textContent = `${lx.toFixed(2)}, ${ly.toFixed(2)}`;
        if (domCache.xyR) domCache.xyR.textContent = `${rx.toFixed(2)}, ${ry.toFixed(2)}`;
        if (domCache.trigLtFill) {
          domCache.trigLtFill.style.width = `${(ltVal * 100).toFixed(1)}%`;
          domCache.trigLtFill.classList.toggle("active", ltVal > 0.28);
        }
        if (domCache.trigLtVal) domCache.trigLtVal.textContent = `${Math.round(ltVal * 100)}%`;
        if (domCache.trigRtFill) {
          domCache.trigRtFill.style.width = `${(rtVal * 100).toFixed(1)}%`;
          domCache.trigRtFill.classList.toggle("active", rtVal > 0.28);
        }
        if (domCache.trigRtVal) domCache.trigRtVal.textContent = `${Math.round(rtVal * 100)}%`;
      }
    }

    if (domCache) {
      const dpad = extractMergedDpadSignals(pads, gmap);
      if (domCache.dpUp) domCache.dpUp.classList.toggle("pressed", dpad.up);
      if (domCache.dpDown) domCache.dpDown.classList.toggle("pressed", dpad.down);
      if (domCache.dpLeft) domCache.dpLeft.classList.toggle("pressed", dpad.left);
      if (domCache.dpRight) domCache.dpRight.classList.toggle("pressed", dpad.right);
      if (domCache.dpState) {
        const dirs = ["up", "down", "left", "right"].filter((d) => dpad[d]).map((d) => d.toUpperCase());
        domCache.dpState.textContent = dirs.length ? dirs.join("+") : "Idle";
      }
    }

    if (listeningKey && performance.now() - listenArmedAt > 140) {
      const currentMap = snapshotSignalsByPad(pads);
      const detected = detectNewBindingFromSnapshots(prevSignalsSnapshot, currentMap, armBaselineSnapshot);
      prevSignalsSnapshot = currentMap;
      if (detected !== null) {
        armBaselineSnapshot = new Map();
        applyBinding(listeningKey, detected);
      }
    } else if (wizardState && wizardState.active && performance.now() - wizardArmedAt > 200) {
      const currentMap = snapshotSignalsByPad(pads);
      const detected = detectNewBindingFromSnapshots(prevSignalsSnapshot, currentMap, armBaselineSnapshot);
      prevSignalsSnapshot = currentMap;
      if (detected !== null) {
        stepWizard({ type: "record", spec: detected });
      }
    }

    if (isServiceMode()) {
      // Driven by ≤60 Hz tester_frame SSE pushes from buildslate-input (zero polling while idle)
      return;
    }

    if (listeningKey || (wizardState && wizardState.active) || testMode || pads.length > 0) {
      rafId = requestAnimationFrame(updateLiveDom);
    } else {
      idleTimerId = setTimeout(updateLiveDom, 150);
    }
  }

  function wakeLiveDom() {
    if (!openState) return;
    cancelAnimationFrame(rafId);
    rafId = null;
    clearTimeout(idleTimerId);
    idleTimerId = null;
    if (isServiceMode()) {
      updateLiveDom();
      return;
    }
    rafId = requestAnimationFrame(updateLiveDom);
  }

  function setPadConnListener(enable) {
    if (enable && !padConnBound) {
      window.addEventListener("gamepadconnected", wakeLiveDom);
      window.addEventListener("gamepaddisconnected", wakeLiveDom);
      padConnBound = true;
    } else if (!enable && padConnBound) {
      window.removeEventListener("gamepadconnected", wakeLiveDom);
      window.removeEventListener("gamepaddisconnected", wakeLiveDom);
      padConnBound = false;
    }
  }

  function open(appCtx) {
    ctx = appCtx;
    openState = true;
    testMode = false; // Default OFF so user can navigate & select actions cleanly
    listeningKey = null;
    wizardState = null;
    focusKey = (appCtx && appCtx.startWizard) ? "ct-wizard" : "ct-testmode";
    domCache = null;
    setKbListeners(true);
    setPadConnListener(true);
    const svc = getInputService();
    if (svc) {
      if (typeof svc.setTesterActive === "function") svc.setTesterActive(true);
      if (typeof svc.onTesterFrame === "function") {
        if (unsubTesterFrame) unsubTesterFrame();
        unsubTesterFrame = svc.onTesterFrame(() => {
          if (openState) updateLiveDom();
        });
      }
      if (typeof svc.onStatusChange === "function") {
        if (unsubStatusChange) unsubStatusChange();
        unsubStatusChange = svc.onStatusChange(() => {
          if (openState) {
            render();
            wakeLiveDom();
          }
        });
      }
    }
    const modal = $("#ct-modal");
    if (modal) modal.classList.remove("hidden");
    fetch("/api/gamepad/diagnostics")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.ok) {
          diagData = d;
          if (openState) render();
        }
      })
      .catch(() => {});
    if (appCtx && appCtx.startWizard) {
      startAutoMapWizard();
    } else {
      render();
      wakeLiveDom();
    }
  }

  function close() {
    if (!openState) return;
    openState = false;
    testMode = false;
    listeningKey = null;
    wizardState = null;
    domCache = null;
    setKbListeners(false);
    setPadConnListener(false);
    if (unsubTesterFrame) { unsubTesterFrame(); unsubTesterFrame = null; }
    if (unsubStatusChange) { unsubStatusChange(); unsubStatusChange = null; }
    const svc = getInputService();
    if (svc && typeof svc.setTesterActive === "function") {
      svc.setTesterActive(false);
    }
    cancelAnimationFrame(rafId);
    rafId = null;
    clearTimeout(idleTimerId);
    idleTimerId = null;
    const modal = $("#ct-modal");
    if (modal) modal.classList.add("hidden");
    if (ctx && typeof ctx.onClose === "function") ctx.onClose();
  }

  window.ControllerTester = {
    isOpen,
    isTestMode,
    justBoundRecently,
    open,
    close,
    handleAction,
    updateBHoldProgress,
    cancelListening,
    startAutoMapWizard,
    isListening: () => Boolean(listeningKey || (wizardState && wizardState.active)),
  };
})();
