import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDesktopWindowAction,
  buildBackgroundFilterValue,
  buildCompositorFailoverChain,
  buildKscreenDoctorArgs,
  buildKwinGuideLayerScript,
  buildKwinScriptObjectPaths,
  buildShellRendererOrder,
  buildWaylandSessionDesktopEntry,
  buildWlrRandrArgs,
  buildX11SessionDesktopEntry,
  compareSemverTags,
  computeEffectiveUiScale,
  decideInputPollSchedule,
  deriveUpdateCardState,
  evaluateGlobalGuideKeyShortcut,
  formatNativePerfOverlayChips,
  GUIDE_OVERLAY_Z_INDEX,
  isLauncherShellWindow,
  isValidBluetoothMac,
  isValidDisplayOutputName,
  isValidResolutionString,
  normalizeCompositorChoice,
  normalizeDesktopPowerAction,
  normalizePowerProfile,
  normalizeShellBackendChoice,
  parseKscreenDoctorJson,
  pickUpdateReleaseAsset,
  planGuideLayerBackends,
  powerActionRequiresConfirmation,
  pushDesktopNotification,
  resolveActiveCompositor,
  resolveGuideButtonSlotSet,
  resolveUpdateTargetPlan,
  sanitizeGlassBlurPx,
  sanitizeWifiSsid,
  selectNativeOverlayBackend,
  shouldFailoverSessionProcess,
  shouldMinimizeShellOnAppLaunch,
  shouldTriggerGuideOnEvdev,
  sortEvdevEventPaths,
  stepControlCenterNav,
  verifyLockPin,
  type DesktopWindowItem,
} from './desktopLogic';

test('resolveActiveCompositor prefers labwc in Wayland auto mode and falls back cleanly', () => {
  assert.deepEqual(resolveActiveCompositor('auto', ['openbox', 'gamescope', 'labwc'], 'wayland'), {
    compositor: 'labwc',
    protocol: 'wayland',
  });
  assert.deepEqual(resolveActiveCompositor('gamescope', ['gamescope', 'labwc'], 'wayland'), {
    compositor: 'gamescope',
    protocol: 'wayland',
  });
  assert.deepEqual(resolveActiveCompositor('auto', ['openbox'], 'x11'), {
    compositor: 'openbox',
    protocol: 'x11',
  });
  assert.deepEqual(resolveActiveCompositor('auto', [], 'wayland'), {
    compositor: null,
    protocol: 'wayland',
  });
});

test('Wayland and X11 session desktop entries include valid FreeDesktop fields', () => {
  const wayland = buildWaylandSessionDesktopEntry('/usr/local/bin/buildslate-de-session');
  assert.match(wayland, /^\[Desktop Entry\]/m);
  assert.match(wayland, /Name=BuildSlateDE \(v0\.7\.16 — Wayland\)/);
  assert.match(wayland, /Exec=\/usr\/local\/bin\/buildslate-de-session --wayland/);
  assert.match(wayland, /DesktopNames=BuildSlateDE;wlroots/);

  const x11 = buildX11SessionDesktopEntry('/usr/local/bin/buildslate-de-session');
  assert.match(x11, /Name=BuildSlateDE \(v0\.7\.16 — X11 Fallback\)/);
  assert.match(x11, /Exec=\/usr\/local\/bin\/buildslate-de-session --x11/);
});

test('buildWlrRandrArgs validates output/resolution strictly and rejects injection attempts', () => {
  assert.deepEqual(
    buildWlrRandrArgs({
      output: 'HDMI-A-1',
      resolution: '3840x2160',
      refreshHz: 120,
      scale: 1.5,
      vrr: true,
    }),
    ['--output', 'HDMI-A-1', '--mode', '3840x2160@120Hz', '--scale', '1.50', '--adaptive-sync', 'enabled'],
  );

  assert.equal(
    buildWlrRandrArgs({
      output: 'HDMI-A-1; rm -rf /',
      resolution: '1920x1080',
      refreshHz: 60,
      scale: 1,
      vrr: false,
    }),
    null,
  );
  assert.equal(isValidDisplayOutputName('DP-2'), true);
  assert.equal(isValidDisplayOutputName('DP-2 && whoami'), false);
  assert.equal(isValidResolutionString('2560x1440'), true);
  assert.equal(isValidResolutionString('99999x10'), false);
});

test('Bluetooth MAC and Wi-Fi SSID validation guard shell parameters', () => {
  assert.equal(isValidBluetoothMac('AA:BB:CC:DD:EE:FF'), true);
  assert.equal(isValidBluetoothMac('AA:BB:CC:DD:EE:GG'), false);
  assert.equal(isValidBluetoothMac('AA:BB;id'), false);
  assert.equal(sanitizeWifiSsid('  LivingRoom_5G\r\n '), 'LivingRoom_5G');
});

test('Desktop power actions normalize and require confirmation for destructive actions', () => {
  assert.equal(normalizeDesktopPowerAction('lock_screen'), 'lock');
  assert.equal(normalizeDesktopPowerAction('sleep'), 'suspend');
  assert.equal(normalizeDesktopPowerAction('log_out'), 'logout');
  assert.equal(normalizeDesktopPowerAction('switch_desktop'), 'switch_session');
  assert.equal(normalizeDesktopPowerAction('restart_launcher'), 'restart_shell');
  assert.equal(normalizeDesktopPowerAction('unknown'), null);

  assert.equal(powerActionRequiresConfirmation('lock'), false);
  assert.equal(powerActionRequiresConfirmation('suspend'), false);
  assert.equal(powerActionRequiresConfirmation('restart_shell'), false);
  assert.equal(powerActionRequiresConfirmation('logout'), true);
  assert.equal(powerActionRequiresConfirmation('switch_session'), true);
  assert.equal(powerActionRequiresConfirmation('reboot'), true);
  assert.equal(powerActionRequiresConfirmation('shutdown'), true);
});

test('pushDesktopNotification suppresses normal toasts under DND but allows critical', () => {
  const r1 = pushDesktopNotification([], { app: 'Steam', title: 'Download Finished', body: 'Hades is ready', urgency: 'normal' }, true);
  assert.equal(r1.list.length, 1);
  assert.equal(r1.shouldPopToast, false);

  const r2 = pushDesktopNotification(r1.list, { app: 'Power', title: 'Low Battery', body: '5% remaining', urgency: 'critical' }, true);
  assert.equal(r2.list.length, 2);
  assert.equal(r2.shouldPopToast, true);
  assert.equal(r2.list[0].title, 'Low Battery');
});

test('applyDesktopWindowAction focuses, tiles, minimizes, and closes windows cleanly', () => {
  const initial: DesktopWindowItem[] = [
    { id: 'w1', title: 'Steam', appId: 'steam', pid: 101, workspace: 1, focused: true, minimized: false, tile: 'none' },
    { id: 'w2', title: 'Firefox', appId: 'firefox', pid: 202, workspace: 1, focused: false, minimized: false, tile: 'none' },
  ];
  const tiled = applyDesktopWindowAction(initial, 'w2', 'tile_left');
  assert.equal(tiled[0].focused, false);
  assert.equal(tiled[1].focused, true);
  assert.equal(tiled[1].tile, 'left');

  const minimized = applyDesktopWindowAction(tiled, 'w2', 'minimize');
  assert.equal(minimized[1].minimized, true);
  assert.equal(minimized[1].focused, false);

  const closed = applyDesktopWindowAction(minimized, 'w1', 'close');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].id, 'w2');
});

test('normalizers and lock PIN verification handle defaults and edge cases', () => {
  assert.equal(normalizeCompositorChoice('GAMESCOPE'), 'gamescope');
  assert.equal(normalizeCompositorChoice('invalid'), 'auto');
  assert.equal(normalizeShellBackendChoice('webkitgtk'), 'webkitgtk');
  assert.equal(normalizeShellBackendChoice('nope'), 'auto');
  assert.equal(normalizePowerProfile('performance'), 'performance');
  assert.equal(normalizePowerProfile('turbo'), 'balanced');

  assert.equal(verifyLockPin('', ''), true);
  assert.equal(verifyLockPin('2468', '2468'), true);
  assert.equal(verifyLockPin('2468', '1111'), false);
});

test('Wayland/X11 failover chain and fast-crash recovery prevent SDDM bounce-back loops', () => {
  assert.deepEqual(
    buildCompositorFailoverChain('auto', ['gamescope', 'kwin_wayland', 'labwc'], 'wayland'),
    ['kwin_wayland', 'labwc', 'gamescope'],
  );
  assert.deepEqual(
    buildCompositorFailoverChain('labwc', ['labwc', 'kwin_wayland'], 'wayland'),
    ['labwc', 'kwin_wayland'],
  );
  assert.deepEqual(buildCompositorFailoverChain('auto', [], 'x11'), ['direct-x11']);

  assert.equal(shouldFailoverSessionProcess(42, 0.2), true);
  assert.equal(shouldFailoverSessionProcess(43, 1.0), true);
  assert.equal(shouldFailoverSessionProcess(139, 1.5), true);
  assert.equal(shouldFailoverSessionProcess(0, 0.2, 6, true), true);
  assert.equal(shouldFailoverSessionProcess(0, 12.0, 6, true), false);
  assert.equal(shouldFailoverSessionProcess(1, 30.0, 6, true), false);
});

test('computeEffectiveUiScale adapts HiDPI/compact viewports and respects manual overrides', () => {
  assert.equal(computeEffectiveUiScale(1920, 1080, 'auto'), 0.85);
  assert.equal(computeEffectiveUiScale(2560, 1440, 'auto'), 0.95);
  assert.equal(computeEffectiveUiScale(1440, 900, 'auto'), 0.75);
  assert.equal(computeEffectiveUiScale(1280, 720, 'auto'), 0.72);
  assert.equal(computeEffectiveUiScale(960, 540, 'auto'), 0.65);
  assert.equal(computeEffectiveUiScale(1280, 720, 0.85), 0.85);
  assert.equal(computeEffectiveUiScale(1920, 1080, '0.75'), 0.75);
});

test('buildShellRendererOrder prefers GPU-accelerated Chromium first in auto mode', () => {
  assert.deepEqual(
    buildShellRendererOrder('auto', ['firefox', 'webkitgtk', 'chromium']),
    ['chromium', 'webkitgtk', 'firefox'],
  );
  assert.deepEqual(
    buildShellRendererOrder('webkitgtk', ['chromium', 'webkitgtk', 'firefox']),
    ['webkitgtk', 'chromium', 'firefox'],
  );
});

test('parseKscreenDoctorJson & buildKscreenDoctorArgs handle Fedora KDE kwin_wayland displays', () => {
  const sample = JSON.stringify({
    outputs: [
      {
        name: 'DP-1',
        connected: true,
        enabled: true,
        priority: 1,
        scale: 1.5,
        vrrPolicy: 2,
        hdr: true,
        currentModeId: '2',
        modes: [
          { id: '1', size: { width: 1920, height: 1080 }, refreshRate: 60 },
          { id: '2', size: { width: 2560, height: 1440 }, refreshRate: 144 },
        ],
      },
    ],
  });
  const parsed = parseKscreenDoctorJson(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].output, 'DP-1');
  assert.equal(parsed[0].resolution, '2560x1440');
  assert.equal(parsed[0].refreshHz, 144);
  assert.equal(parsed[0].scale, 1.5);
  assert.equal(parsed[0].vrr, true);
  assert.equal(parsed[0].hdr, true);

  assert.deepEqual(
    buildKscreenDoctorArgs({ output: 'DP-1', resolution: '2560x1440', refreshHz: 144, scale: 1.25, vrr: true, hdr: false }),
    ['output.DP-1.mode.2560x1440@144', 'output.DP-1.scale.1.25', 'output.DP-1.vrrpolicy.automatic', 'output.DP-1.hdr.disable'],
  );
});

test('isLauncherShellWindow & shouldMinimizeShellOnAppLaunch prevent black screen on Hold Select', () => {
  assert.equal(isLauncherShellWindow('BuildSlateDE — Native Linux Desktop Environment'), true);
  assert.equal(isLauncherShellWindow('Untitled', 'buildslate-de-shell', 'buildslate-de-shell'), true);
  assert.equal(isLauncherShellWindow('Firefox', 'firefox', 'firefox', 4200, [4200]), true);
  assert.equal(isLauncherShellWindow('Firefox', 'firefox', 'firefox', 5000, [4200]), false);
  assert.equal(shouldMinimizeShellOnAppLaunch(true), false);
  assert.equal(shouldMinimizeShellOnAppLaunch(false), true);
});

test('compareSemverTags compares dotted version tags numerically', () => {
  assert.equal(compareSemverTags('v0.7.13', '0.7.13'), 0);
  assert.equal(compareSemverTags('v0.10.0', 'v0.7.13'), 1);
  assert.equal(compareSemverTags('v0.6.2', 'v0.7.13'), -1);
  assert.equal(compareSemverTags('v1.0.0', 'v0.9.9'), 1);
});

test('stepControlCenterNav mirrors Settings 2 three-pane navigation and edit mode transitions', () => {
  let st = { pane: 'nav' as const, catIdx: 0, cardIdx: 0, footIdx: 0, multiIdx: 0, editing: false };
  // Down moves through categories, then into nav-foot
  let res = stepControlCenterNav(st, 'down', { catCount: 2, cardCount: 3 });
  assert.equal(res.state.pane, 'nav');
  assert.equal(res.state.catIdx, 1);
  res = stepControlCenterNav(res.state, 'down', { catCount: 2, cardCount: 3 });
  assert.equal(res.state.pane, 'nav-foot');
  assert.equal(res.state.footIdx, 0);
  res = stepControlCenterNav(res.state, 'confirm', { catCount: 2, cardCount: 3 });
  assert.equal(res.effect, 'foot_refresh');

  // Right from nav enters cards; Left from cards returns to nav
  res = stepControlCenterNav(st, 'right', { catCount: 7, cardCount: 4, cardKind: 'options' });
  assert.equal(res.state.pane, 'cards');
  assert.equal(res.state.editing, false);
  const backNav = stepControlCenterNav(res.state, 'left', { catCount: 7, cardCount: 4, cardKind: 'options' });
  assert.equal(backNav.state.pane, 'nav');

  // Confirm on options card enters editing mode; Left/Right steps option instead of switching tabs; Back exits editing
  res = stepControlCenterNav(res.state, 'confirm', { catCount: 7, cardCount: 4, cardKind: 'options' });
  assert.equal(res.state.editing, true);
  res = stepControlCenterNav(res.state, 'right', { catCount: 7, cardCount: 4, cardKind: 'options' });
  assert.equal(res.effect, 'step_option');
  assert.equal(res.delta, 1);
  assert.equal(res.state.pane, 'cards');
  res = stepControlCenterNav(res.state, 'back', { catCount: 7, cardCount: 4, cardKind: 'options' });
  assert.equal(res.state.editing, false);
  assert.equal(res.effect, 'none');

  // Confirm on action card runs action directly
  res = stepControlCenterNav(res.state, 'confirm', { catCount: 7, cardCount: 4, cardKind: 'action' });
  assert.equal(res.effect, 'run_action');
});

test('pickUpdateReleaseAsset selects Linux tar.gz release asset or falls back cleanly', () => {
  const fb = 'https://github.com/LocalEClown/BuildSlateOS-rebuild/archive/refs/heads/main.tar.gz';
  assert.equal(
    pickUpdateReleaseAsset(
      [
        { name: 'notes.txt', browser_download_url: 'https://example.com/notes.txt' },
        { name: 'buildslate-de-linux.tar.gz', browser_download_url: 'https://example.com/buildslate-de-linux.tar.gz' },
      ],
      fb,
    ),
    'https://example.com/buildslate-de-linux.tar.gz',
  );
  assert.equal(pickUpdateReleaseAsset([], fb), fb);
});

test('deriveUpdateCardState transitions Check Updates -> Install and Update with live progress bar', () => {
  const idle = deriveUpdateCardState(null, null, '0.7.13');
  assert.equal(idle.mode, 'check');
  assert.equal(idle.actionLabel, 'Check Updates');
  assert.equal(idle.progressPct, null);
  assert.equal(idle.disabled, false);

  const checking = deriveUpdateCardState(null, { running: true, stage: 'checking', progressPct: 15 }, '0.7.13');
  assert.equal(checking.mode, 'busy');
  assert.equal(checking.actionLabel, 'Checking…');
  assert.equal(checking.progressPct, 15);
  assert.equal(checking.disabled, true);

  const found = deriveUpdateCardState(
    { currentVersion: 'v0.7.13', latestVersion: 'v0.7.14', updateAvailable: true },
    { ok: true, running: false, stage: 'checked' },
    '0.7.13',
  );
  assert.equal(found.mode, 'install');
  assert.equal(found.actionLabel, 'Install and Update');
  assert.equal(found.actionVariant, 'ready');
  assert.equal(found.disabled, false);

  const downloading = deriveUpdateCardState(
    { currentVersion: 'v0.7.13', latestVersion: 'v0.7.14', updateAvailable: true },
    { ok: true, running: true, stage: 'downloading', progressPct: 44, latestVersion: 'v0.7.14' },
    '0.7.13',
  );
  assert.equal(downloading.mode, 'busy');
  assert.equal(downloading.actionLabel, 'Updating… 44%');
  assert.equal(downloading.progressPct, 44);
  assert.equal(downloading.disabled, true);
});

test('resolveUpdateTargetPlan always updates writable APP_DIR and guards system install elevation', () => {
  const userAndSystem = resolveUpdateTargetPlan({
    appDir: '/home/deck/.local/share/buildslate-de',
    appDirWritable: true,
    systemInstallDirExists: true,
    systemSessionExists: true,
    isRoot: false,
  });
  assert.equal(userAndSystem.copyToAppDir, true);
  assert.equal(userAndSystem.systemInstallRequired, false);
  assert.equal(userAndSystem.runSystemInstaller, true);

  const rootOwnedOpt = resolveUpdateTargetPlan({
    appDir: '/opt/buildslate-de',
    appDirWritable: false,
    systemInstallDirExists: true,
    systemSessionExists: true,
    isRoot: false,
  });
  assert.equal(rootOwnedOpt.copyToAppDir, false);
  assert.equal(rootOwnedOpt.systemInstallRequired, true);
  assert.equal(rootOwnedOpt.needsElevation, true);
});

test('decideInputPollSchedule eliminates idle 60-165Hz rAF spinning while keeping input responsive', () => {
  assert.equal(
    decideInputPollSchedule({
      connectedPads: 0,
      hasPadActivity: false,
      withinPadCooldown: false,
      windowFocused: true,
      kbDownCount: 0,
      heldCount: 0,
      mouseModeActive: false,
      holdScrubbing: false,
      oskListenActive: false,
      hasActiveHolds: false,
      launchedSessionActive: false,
    }),
    'none',
  );

  assert.equal(
    decideInputPollSchedule({
      connectedPads: 1,
      hasPadActivity: false,
      withinPadCooldown: false,
      windowFocused: true,
      kbDownCount: 0,
      heldCount: 0,
      mouseModeActive: false,
      holdScrubbing: false,
      oskListenActive: false,
      hasActiveHolds: false,
      launchedSessionActive: false,
    }),
    'idle-pad-timer',
  );

  assert.equal(
    decideInputPollSchedule({
      connectedPads: 1,
      hasPadActivity: true,
      withinPadCooldown: false,
      windowFocused: true,
      kbDownCount: 0,
      heldCount: 0,
      mouseModeActive: false,
      holdScrubbing: false,
      oskListenActive: false,
      hasActiveHolds: false,
      launchedSessionActive: false,
    }),
    'raf',
  );

  assert.equal(
    decideInputPollSchedule({
      connectedPads: 0,
      hasPadActivity: false,
      withinPadCooldown: false,
      windowFocused: true,
      kbDownCount: 1,
      heldCount: 0,
      mouseModeActive: false,
      holdScrubbing: false,
      oskListenActive: false,
      hasActiveHolds: false,
      launchedSessionActive: false,
    }),
    'raf',
  );
});

test('sanitizeGlassBlurPx and buildBackgroundFilterValue prevent stacked menu blurs and default filter passes', () => {
  assert.equal(sanitizeGlassBlurPx(22, false, false), 0);
  assert.equal(sanitizeGlassBlurPx(10, true, false), 10);
  assert.equal(sanitizeGlassBlurPx(28, true, false), 12);
  assert.equal(sanitizeGlassBlurPx(10, true, true), 0);
  assert.equal(sanitizeGlassBlurPx(0, true, false), 0);

  assert.equal(buildBackgroundFilterValue({ blur: 0, brightness: 100, contrast: 100 }), 'none');
  assert.equal(buildBackgroundFilterValue(null), 'none');
  assert.equal(buildBackgroundFilterValue({ blur: 6, brightness: 95, contrast: 110 }), 'blur(6px) brightness(95%) contrast(110%)');
});

test('v0.7.14 Guide overlay evdev triggers, KWin fullscreen layer script, and Wayland/X11 backend planning', () => {
  // Evdev BTN_MODE (0x13c) & KEY_HOMEPAGE (0xac) trigger Guide regardless of customization
  assert.equal(
    shouldTriggerGuideOnEvdev({ code: 0x13c, value: 1, mappedSlot: 16, guideSlots: [16] }),
    true,
  );
  assert.equal(
    shouldTriggerGuideOnEvdev({ code: 0xac, value: 1, mappedSlot: null, guideSlots: [16] }),
    true,
  );
  assert.equal(
    shouldTriggerGuideOnEvdev({ code: 0x13c, value: 0, mappedSlot: 16, guideSlots: [16] }),
    false,
  );
  // L3 (slot 10) must NOT falsely trigger Guide on standard controllers
  assert.equal(
    shouldTriggerGuideOnEvdev({ code: 0x13d, value: 1, mappedSlot: 10, guideSlots: resolveGuideButtonSlotSet({ customized: false, hasBtnMode: true }) }),
    false,
  );
  // Legacy DInput pad without BTN_MODE still detects slot 12 when unclaimed
  assert.deepEqual(resolveGuideButtonSlotSet({ customized: false, hasBtnMode: false }), [12, 16]);
  assert.deepEqual(resolveGuideButtonSlotSet({ customized: true, configuredGuide: 12 }), [12, 16]);

  // KWin script matches BuildSlateDE window class/caption, restores fullscreen + keepAbove, and lowers rival keepAbove windows
  const kwinJs = buildKwinGuideLayerScript({ launcherPids: [4321], keepAbove: true, focus: true, minimize: false });
  assert.match(kwinJs, /buildslatede/);
  assert.match(kwinJs, /buildslate-de-shell/);
  assert.match(kwinJs, /w\.fullScreen = true/);
  assert.match(kwinJs, /w\.keepAbove = ka/);
  assert.match(kwinJs, /if \(w\.keepAbove\) w\.keepAbove = false/);

  // Wayland backend planner runs shell_signal + native Wayland backends BEFORE XWayland wmctrl
  const waylandPlan = planGuideLayerBackends({
    isWayland: true,
    compositor: 'kwin_wayland',
    hasShellProc: true,
    hasWmctrl: true,
    hasKdotool: true,
    hasQdbus: true,
  });
  assert.equal(waylandPlan[0], 'shell_signal');
  assert.ok(waylandPlan.indexOf('kwin') < waylandPlan.indexOf('wmctrl'));

  const labwcPlan = planGuideLayerBackends({
    isWayland: true,
    compositor: 'labwc',
    hasShellProc: true,
    hasWlrctl: true,
    hasWmctrl: true,
  });
  assert.deepEqual(labwcPlan, ['shell_signal', 'wlrctl', 'wmctrl']);
  assert.equal(GUIDE_OVERLAY_Z_INDEX > 10040 && GUIDE_OVERLAY_Z_INDEX < 10050, true);
});

test('v0.7.16 KWin 6 script paths, numeric evdev ordering, global Guide shortcuts, and native floating overlay backend', () => {
  // KWin 6 moved script D-Bus objects to /Scripting/Script<id>, with Plasma 5 /<id> fallback
  assert.deepEqual(buildKwinScriptObjectPaths('14'), ['/Scripting/Script14', '/14']);
  assert.deepEqual(buildKwinScriptObjectPaths(''), []);

  // Numeric evdev sort prevents lexicographical [:24] truncation of event3..event9 & event25+
  const many = Array.from({ length: 34 }, (_, i) => `/dev/input/event${i}`).reverse();
  const sorted = sortEvdevEventPaths(many);
  assert.equal(sorted.length, 34);
  assert.equal(sorted[0], '/dev/input/event0');
  assert.equal(sorted[9], '/dev/input/event9');
  assert.equal(sorted[33], '/dev/input/event33');

  // Global evdev keyboard shortcuts (Super+G, Alt+Home, KEY_HOMEPAGE) work even while games have focus
  assert.equal(evaluateGlobalGuideKeyShortcut(new Set([125]), 34, 1), true);
  assert.equal(evaluateGlobalGuideKeyShortcut(new Set(), 34, 1), false);
  assert.equal(evaluateGlobalGuideKeyShortcut(new Set([56]), 102, 1), true);
  assert.equal(evaluateGlobalGuideKeyShortcut(new Set([125]), 34, 0), false);
  assert.equal(evaluateGlobalGuideKeyShortcut(new Set(), 172, 1), true);

  // Native floating overlay prefers Wayland layer-shell on Wayland and click-through GTK3/Qt on X11
  assert.equal(
    selectNativeOverlayBackend({ isWayland: true, hasGtk4: true, hasGtk4LayerShell: true, hasGtk3: true, hasGtk3LayerShell: true, hasQt6: true }),
    'gtk4-layer-shell',
  );
  assert.equal(
    selectNativeOverlayBackend({ isWayland: true, hasGtk4: true, hasGtk4LayerShell: false, hasGtk3: true, hasGtk3LayerShell: true, hasQt6: false }),
    'gtk3-layer-shell',
  );
  assert.equal(
    selectNativeOverlayBackend({ isWayland: false, hasGtk4: true, hasGtk4LayerShell: false, hasGtk3: true, hasGtk3LayerShell: false, hasQt6: true }),
    'gtk3-x11',
  );

  // Native Performance HUD chips adapt cleanly when game FPS is absent vs present
  const compactNoFps = formatNativePerfOverlayChips({ cpuPct: 24.6, gpuPct: 71.2, gpuTempC: 64, ramUsedGb: 10.2, ramTotalGb: 32, hudLevel: 'compact' });
  assert.deepEqual(compactNoFps, [
    { label: 'GPU', value: '71%', accent: true },
    { label: 'CPU', value: '25%' },
    { label: 'TEMP', value: '64°C' },
  ]);
  const detailedWithFps = formatNativePerfOverlayChips({ fps: 119.6, cpuPct: 30, gpuPct: 88, gpuTempC: 69, ramUsedGb: 12.4, ramTotalGb: 32, hudLevel: 'detailed' });
  assert.equal(detailedWithFps[0].label, 'FPS');
  assert.equal(detailedWithFps[0].value, '120');
  assert.equal(detailedWithFps[detailedWithFps.length - 1].label, 'RAM');
});


