import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UndoStack,
  applyMaxVisibleCards,
  buildBreadcrumbs,
  buildDockItems,
  BUILTIN_TOP_TABS,
  canGrabShelfItem,
  canPlayCardMusic,
  clampCursorPos,
  cleanSgdbSearchTitle,
  computeAnalogCursorDelta,
  computeDockThumbSize,
  computeFadeDurationMs,
  computeFilterSlideDirection,
  computePostSplashMusicDelay,
  computeSplashHoldMs,
  computeTriggerNormalizedValue,
  decodeAxisPairDpad,
  decodeHatSwitch,
  DEFAULT_GAMEPAD_MAP,
  detectGamepadSignalTransition,
  getDefaultItemTabs,
  getSplashSoundPreset,
  filterSgdbAssets,
  findSpatialTargetIndex,
  formatPlaytimeExact,
  formatPlaytimeHours,
  getBoundedArrowState,
  getItemTabAssignments,
  getOrderedTopTabs,
  inferCacheExtension,
  isGamepadBindingPressed,
  isLocalCachedMediaUrl,
  isPlaceholderArt,
  isStreamingItem,
  isValidGamepadBinding,
  shiftTopTabOrder,
  mergeStorefrontCatalog,
  normalizeBackPaddleMode,
  normalizeCardOpenAnim,
  normalizeGamepadMap,
  normalizeInputBridgeMode,
  parseSteamOwnedGamesXml,
  pickPreferredSgdbAsset,
  pickSplashGreeting,
  rankSgdbMatches,
  resolveAnalogDirectionWithHysteresis,
  resolveEffectiveGamepadMap,
  resolveEffectiveInputBridge,
  SPLASH_GREETINGS,
  reorderRowsList,
  resolveRowItems,
  resolveSelectionAction,
  shiftDockPinnedItem,
  shiftGrabbedCardInRow,
  shouldSkipRemoteArtFetch,
  shouldSkipRemoteInfoFetch,
  shouldSkipRemoteMusicFetch,
  stepBackPaddleState,
  stepBoundedOptionIndex,
  stepScrollRepeatDeadline,
  stepTopBarIndex,
  toggleIdInList,
  CONSOLE_JINGLE_IDS,
  pickSplashJingleId,
  parseZopharSearchHtml,
  parseZopharAlbumTracksHtml,
  CURATED_REGISTRY_CATALOG,
  resolveRegistryEntryForPlatform,
  validatePrepareCardDraft,
  moveTopTabToTarget,
  sanitizeProcessTokens,
  resolveFlathubIconUrl,
  resolveRecentLaunchFocusIndex,
  DINPUT_GENERIC_GAMEPAD_MAP,
  mapEvdevKeycodeToSlot,
  classifyControllerProtocol,
  WIZARD_CALIBRATION_STEPS,
  createCalibrationWizardState,
  advanceCalibrationWizard,
  updateAxisBaselineTracker,
  resolveRightStickAxes,
  resolveLinuxAbsAxisRoles,
  type LibraryItem,
  type RowConfig,
} from './launcherLogic';

const SAMPLE_ROWS: RowConfig[] = [
  { id: 'r1', title: 'Steam', filter: 'steam', layout: 'carousel', aspect: 'inherit', cardScale: 1, visibleCards: 6, hideTitle: false, itemIds: [], builtin: true },
  { id: 'r2', title: 'GOG', filter: 'gog_nonsteam', layout: 'carousel', aspect: 'inherit', cardScale: 1, visibleCards: 6, hideTitle: false, itemIds: [], builtin: true },
  { id: 'r3', title: 'Custom', filter: 'manual', layout: 'grid', aspect: '16:9', cardScale: 1, visibleCards: 4, hideTitle: false, itemIds: ['celeste'], builtin: false },
];

const SAMPLE_ITEMS: LibraryItem[] = [
  { id: 'hades', title: 'Hades', type: 'game', source: 'Steam' },
  { id: 'celeste', title: 'Celeste', type: 'game', source: 'Steam' },
  { id: 'witcher', title: 'The Witcher 3', type: 'game', source: 'GOG' },
  { id: 'youtube', title: 'YouTube', type: 'app', source: 'App' },
  { id: '__add', title: 'Add a game', type: 'app', source: '+' },
];

test('reorderRowsList moves target row cleanly without mutating original', () => {
  const out = reorderRowsList(SAMPLE_ROWS, 'r3', 'r1');
  assert.deepEqual(out.map((r) => r.id), ['r3', 'r1', 'r2']);
  assert.deepEqual(SAMPLE_ROWS.map((r) => r.id), ['r1', 'r2', 'r3']);
});

test('resolveRowItems filters by source, topTab, manual pins, and custom cardOrder', () => {
  const steamItems = resolveRowItems(SAMPLE_ROWS[0], SAMPLE_ITEMS, 'all', [], { r1: ['celeste', 'hades'] });
  assert.deepEqual(steamItems.map((i) => i.id), ['celeste', 'hades']);

  const customFavs = resolveRowItems(SAMPLE_ROWS[2], SAMPLE_ITEMS, 'favorites', ['celeste'], {});
  assert.deepEqual(customFavs.map((i) => i.id), ['celeste']);

  const emptyApps = resolveRowItems(SAMPLE_ROWS[0], SAMPLE_ITEMS, 'apps', [], {});
  assert.equal(emptyApps.length, 0);
});

test('single-row all_with_add preserves mixed rail + add tile across top tabs', () => {
  const singleRow: RowConfig = {
    id: 'row-main',
    title: 'Library',
    filter: 'all_with_add',
    layout: 'carousel',
    aspect: 'inherit',
    cardScale: 1,
    visibleCards: 6,
    hideTitle: true,
    itemIds: [],
    builtin: true,
  };
  assert.deepEqual(resolveRowItems(singleRow, SAMPLE_ITEMS, 'all', [], {}).map((i) => i.id), ['hades', 'celeste', 'witcher', 'youtube', '__add']);
  assert.deepEqual(resolveRowItems(singleRow, SAMPLE_ITEMS, 'games', [], {}).map((i) => i.id), ['hades', 'celeste', 'witcher']);
  assert.deepEqual(resolveRowItems(singleRow, SAMPLE_ITEMS, 'apps', [], {}).map((i) => i.id), ['__add']);
  assert.deepEqual(resolveRowItems(singleRow, SAMPLE_ITEMS, 'streaming', [], {}).map((i) => i.id), ['youtube']);
  assert.deepEqual(resolveRowItems(singleRow, SAMPLE_ITEMS, 'favorites', ['celeste', 'youtube'], {}).map((i) => i.id), ['celeste', 'youtube']);
});

test('stepTopBarIndex traverses filters directly to Settings without Edit button', () => {
  assert.equal(stepTopBarIndex(3, 1, 4), 4); // Favorites -> Settings
  assert.equal(stepTopBarIndex(4, 1, 4), 4); // Clamped at Settings
  assert.equal(stepTopBarIndex(0, -1, 4), 0); // Clamped at All
});

test('buildDockItems places Edit next to Settings unless hidden or kiosk-locked', () => {
  assert.deepEqual(buildDockItems(['hades', 'youtube'], true, false), ['hades', 'youtube', '__edit', '__settings']);
  assert.deepEqual(buildDockItems(['hades', 'youtube'], false, false), ['hades', 'youtube', '__settings']);
  assert.deepEqual(buildDockItems(['hades'], true, true), ['hades', '__settings']);
});

test('resolveSelectionAction defaults apps to opening Details like games, and supports Hold-to-Open-Card mode', () => {
  assert.equal(resolveSelectionAction({ id: 'hades', type: 'game' }), 'details');
  assert.equal(resolveSelectionAction({ id: 'hades', type: 'game' }, { isHold: true }), 'details');
  // Default (holdAppToOpenCard=false): apps open Card Details on tap, matching games
  assert.equal(resolveSelectionAction({ id: 'youtube', type: 'app' }), 'details');
  assert.equal(resolveSelectionAction({ id: 'youtube', type: 'app' }, { holdAppToOpenCard: false }), 'details');
  // Hold mode (holdAppToOpenCard=true): tap launches app immediately, hold opens Card Details
  assert.equal(resolveSelectionAction({ id: 'youtube', type: 'app' }, { holdAppToOpenCard: true }), 'launch');
  assert.equal(resolveSelectionAction({ id: 'youtube', type: 'app' }, { isHold: true, holdAppToOpenCard: true }), 'details');
  assert.equal(resolveSelectionAction({ id: '__add', type: 'app' }), 'add');
  assert.equal(resolveSelectionAction({ id: 'empty', type: 'app' }), 'empty');
});

test('computeFilterSlideDirection slides incoming rail from right-to-left when moving right', () => {
  assert.equal(computeFilterSlideDirection(0, 1), 1);  // All -> Games
  assert.equal(computeFilterSlideDirection(1, 3), 1);  // Games -> Favorites
  assert.equal(computeFilterSlideDirection(2, 1), -1); // Apps -> Games
  assert.equal(computeFilterSlideDirection(3, 0, 1), 1); // Wrap right via RB
  assert.equal(computeFilterSlideDirection(0, 3, -1), -1); // Wrap left via LB
});

test('buildBreadcrumbs constructs clickable ancestor segments', () => {
  assert.deepEqual(buildBreadcrumbs('/home/deck/Games'), [
    { name: '/', path: '/' },
    { name: 'home', path: '/home' },
    { name: 'deck', path: '/home/deck' },
    { name: 'Games', path: '/home/deck/Games' },
  ]);
  assert.deepEqual(buildBreadcrumbs('/'), [{ name: '/', path: '/' }]);
});

test('UndoStack supports push, undo, redo, and clears future on branch', () => {
  const stack = new UndoStack<{ marginTop: number }>(5);
  stack.push({ marginTop: 80 });
  stack.push({ marginTop: 100 });
  assert.equal(stack.canUndo(), true);
  assert.equal(stack.canRedo(), false);

  const u1 = stack.undo({ marginTop: 120 });
  assert.deepEqual(u1, { marginTop: 100 });
  assert.equal(stack.canRedo(), true);

  const r1 = stack.redo({ marginTop: 100 });
  assert.deepEqual(r1, { marginTop: 120 });

  stack.undo({ marginTop: 120 });
  stack.push({ marginTop: 140 });
  assert.equal(stack.canRedo(), false);
});

test('playtime formatting displays hours on home screen and hours+minutes in card menu', () => {
  assert.equal(formatPlaytimeHours(0), '');
  assert.equal(formatPlaytimeHours(45), '<1h played');
  assert.equal(formatPlaytimeHours(1460), '24h played');

  assert.equal(formatPlaytimeExact(0), '0m');
  assert.equal(formatPlaytimeExact(45), '45m');
  assert.equal(formatPlaytimeExact(120), '2h 0m');
  assert.equal(formatPlaytimeExact(1463), '24h 23m');
});

test('pickPreferredSgdbAsset auto-picks animated hero when available and filters by motion & size', () => {
  const sample = [
    { id: 1, url: 'https://cdn.example/h1.jpg', width: 1920, height: 620, type: 'static' },
    { id: 2, url: 'https://cdn.example/h2.webm', width: 3840, height: 1240, type: 'animated', isAnimated: true },
    { id: 3, url: 'https://cdn.example/h3.png', width: 1600, height: 650, type: 'static' },
  ];
  assert.equal(pickPreferredSgdbAsset(sample, 'hero')?.id, 2);
  assert.deepEqual(filterSgdbAssets(sample, 'animated', 'all').map((a) => a.id), [2]);
  assert.deepEqual(filterSgdbAssets(sample, 'static', '1920x620').map((a) => a.id), [1]);
  assert.deepEqual(filterSgdbAssets(sample, 'all', '3840x1240').map((a) => a.id), [2]);
});

test('normalizeCardOpenAnim defaults safely to zoom, strips legacy rise/drop, and preserves v0.3.7 styles', () => {
  assert.equal(normalizeCardOpenAnim(undefined), 'zoom');
  assert.equal(normalizeCardOpenAnim('rise'), 'zoom');
  assert.equal(normalizeCardOpenAnim('drop'), 'zoom');
  assert.equal(normalizeCardOpenAnim('slide'), 'slide');
  assert.equal(normalizeCardOpenAnim('flip'), 'flip');
  assert.equal(normalizeCardOpenAnim('side'), 'side');
  assert.equal(normalizeCardOpenAnim('unfold'), 'unfold');
  assert.equal(normalizeCardOpenAnim('glow'), 'glow');
  assert.equal(normalizeCardOpenAnim('fade'), 'fade');
  assert.equal(normalizeCardOpenAnim('pop'), 'pop');
  assert.equal(normalizeCardOpenAnim('none'), 'none');
});

test('shiftGrabbedCardInRow swaps cards live, handles pinned boundary, and never crosses __add', () => {
  const mainRow: RowConfig = {
    id: 'row-main',
    title: 'Library',
    filter: 'all_with_add',
    layout: 'carousel',
    aspect: 'inherit',
    cardScale: 1,
    visibleCards: 6,
    hideTitle: true,
    itemIds: [],
    builtin: true,
  };
  let cardOrder: Record<string, string[]> = {};
  let pinned = ['hades', 'celeste'];

  let step = shiftGrabbedCardInRow(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned, 'celeste', -1);
  assert.equal(step.moved, true);
  assert.equal(step.newIdx, 0);
  assert.deepEqual(step.pinnedCardIds, ['celeste', 'hades']);
  cardOrder = step.cardOrder;
  pinned = step.pinnedCardIds;
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned).map((i) => i.id),
    ['celeste', 'hades', 'witcher', 'youtube', '__add'],
  );

  step = shiftGrabbedCardInRow(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned, 'hades', 1);
  assert.equal(step.moved, true);
  assert.equal(step.newIdx, 2);
  assert.deepEqual(step.pinnedCardIds, ['celeste']);
  cardOrder = step.cardOrder;
  pinned = step.pinnedCardIds;
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned).map((i) => i.id),
    ['celeste', 'witcher', 'hades', 'youtube', '__add'],
  );

  step = shiftGrabbedCardInRow(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned, 'youtube', 1);
  assert.equal(step.moved, false);
  assert.equal(step.newIdx, 3);

  step = shiftGrabbedCardInRow(mainRow, SAMPLE_ITEMS, 'all', [], cardOrder, pinned, 'witcher', -1);
  assert.equal(step.moved, true);
  assert.equal(step.newIdx, 0);
  assert.deepEqual(step.pinnedCardIds, ['witcher', 'celeste']);
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'all', [], step.cardOrder, step.pinnedCardIds).map((i) => i.id),
    ['witcher', 'celeste', 'hades', 'youtube', '__add'],
  );
});

test('findSpatialTargetIndex navigates vertically down from Play to below row without walking right across action icons', () => {
  const rects = [
    { left: 900, right: 942, top: 40, bottom: 82, width: 42, height: 42 },   // 0: close
    { left: 60, right: 210, top: 200, bottom: 248, width: 150, height: 48 }, // 1: play
    { left: 780, right: 822, top: 203, bottom: 245, width: 42, height: 42 }, // 2: mute
    { left: 832, right: 874, top: 203, bottom: 245, width: 42, height: 42 }, // 3: options gear
    { left: 884, right: 926, top: 203, bottom: 245, width: 42, height: 42 }, // 4: favorite star
    { left: 80, right: 200, top: 300, bottom: 336, width: 120, height: 36 }, // 5: options tab 1 below Play
    { left: 210, right: 330, top: 300, bottom: 336, width: 120, height: 36 }, // 6: options tab 2
  ];
  assert.equal(findSpatialTargetIndex(rects, 1, 'down'), 5);
  assert.equal(findSpatialTargetIndex(rects, 1, 'right'), 2);
  assert.equal(findSpatialTargetIndex(rects, 2, 'right'), 3);
  assert.equal(findSpatialTargetIndex(rects, 3, 'right'), 4);
  assert.equal(findSpatialTargetIndex(rects, 5, 'up'), 1);
  assert.equal(findSpatialTargetIndex(rects, 4, 'up'), 0);
});

test('toggleIdInList toggles target id cleanly for independent pin/dock/mute lists', () => {
  const r1 = toggleIdInList(['hades'], 'celeste');
  assert.equal(r1.added, true);
  assert.deepEqual(r1.next, ['hades', 'celeste']);
  const r2 = toggleIdInList(r1.next, 'hades');
  assert.equal(r2.added, false);
  assert.deepEqual(r2.next, ['celeste']);
});

test('stepBoundedOptionIndex and getBoundedArrowState clamp bounds and expose greyed-out arrows', () => {
  assert.deepEqual(getBoundedArrowState(0, 4), { canLeft: false, canRight: true });
  assert.deepEqual(getBoundedArrowState(1, 4), { canLeft: true, canRight: true });
  assert.deepEqual(getBoundedArrowState(3, 4), { canLeft: true, canRight: false });
  assert.deepEqual(getBoundedArrowState(0, 1), { canLeft: false, canRight: false });

  assert.equal(stepBoundedOptionIndex(0, -1, 4), 0);
  assert.equal(stepBoundedOptionIndex(0, 1, 4), 1);
  assert.equal(stepBoundedOptionIndex(3, 1, 4), 3);
  assert.equal(stepBoundedOptionIndex(3, -1, 4), 2);
});

test('SteamGridDB v0.2.10 auto-fetch helpers detect demo placeholders, clean emulator titles, and pick portrait box art', () => {
  assert.equal(isPlaceholderArt(undefined), true);
  assert.equal(isPlaceholderArt('/demo-art/hades-grid.svg'), true);
  assert.equal(isPlaceholderArt('https://cdn2.steamgriddb.com/grid/abc.png'), false);

  assert.equal(cleanSgdbSearchTitle('PCSX2 · Shadow of the Colossus'), 'Shadow of the Colossus');
  assert.equal(cleanSgdbSearchTitle('PCSX2 (Shadow of the Colossus)'), 'Shadow of the Colossus');
  assert.equal(cleanSgdbSearchTitle('Elden Ring Offline Linux'), 'Elden Ring');

  const grids = [
    { id: 10, url: 'https://cdn.example/wide.png', width: 920, height: 430, type: 'static' },
    { id: 11, url: 'https://cdn.example/portrait.png', width: 600, height: 900, type: 'static' },
    { id: 12, url: 'https://cdn.example/portrait.webm', width: 600, height: 900, type: 'animated', isAnimated: true },
  ];
  assert.equal(pickPreferredSgdbAsset(grids, 'grid')?.id, 12);
  assert.equal(pickPreferredSgdbAsset(grids.slice(0, 2), 'grid')?.id, 11);
});

test('on-device media & metadata cache skips redundant remote fetches when stored locally', () => {
  assert.equal(isLocalCachedMediaUrl('/api/cached-media/abc123.webp'), true);
  assert.equal(isLocalCachedMediaUrl('https://cdn2.steamgriddb.com/grid/x.png'), false);

  assert.equal(shouldSkipRemoteArtFetch({ curUrl: '/api/cached-media/abc123.webp', isLocalFilePresent: true }), true);
  assert.equal(shouldSkipRemoteArtFetch({ curUrl: '/api/cached-media/abc123.webp', isLocalFilePresent: false }), false);
  assert.equal(shouldSkipRemoteArtFetch({ curUrl: 'https://cdn2.steamgriddb.com/logo/x.png', isLocalFilePresent: false }), false);
  assert.equal(shouldSkipRemoteArtFetch({ curUrl: undefined, isLocalFilePresent: false, sgdbChecked: true }), true);

  assert.equal(shouldSkipRemoteInfoFetch(true, false), true);
  assert.equal(shouldSkipRemoteInfoFetch(true, true), false);
  assert.equal(shouldSkipRemoteInfoFetch(false, false), false);

  assert.equal(shouldSkipRemoteMusicFetch({ status: 'ok', url: '/api/cached-media/song.mp3' }, true), true);
  assert.equal(shouldSkipRemoteMusicFetch({ status: 'ok', url: '/api/cached-media/song.mp3' }, false), false);
  assert.equal(shouldSkipRemoteMusicFetch({ status: 'disabled', url: '' }, false), true);
  assert.equal(shouldSkipRemoteMusicFetch(null, false), false);

  assert.equal(inferCacheExtension('image/webp; charset=utf-8', 'https://cdn.example/a', 'grid'), 'webp');
  assert.equal(inferCacheExtension('audio/mpeg', 'https://cdn.example/track', 'music'), 'mp3');
  assert.equal(inferCacheExtension('', 'https://cdn.example/hero.webm?v=1', 'hero'), 'webm');
});

test('rankSgdbMatches prioritizes YouTube (Website) over YouTube VR', () => {
  const raw = [
    { id: 23614, name: 'YouTube VR', verified: true },
    { id: 36663, name: 'YouTube (Website)', verified: true },
    { id: 5287025, name: 'YouTube Music (Website)', verified: true },
    { id: 5329929, name: 'YouTube TV', verified: true },
  ];
  const ranked = rankSgdbMatches(raw, 'YouTube', 'app');
  assert.equal(ranked[0].id, 36663);
  assert.equal(ranked[0].name, 'YouTube (Website)');
});

test('computeDockThumbSize preserves box art aspect ratio while capping resolution for static dock icons', () => {
  assert.deepEqual(computeDockThumbSize(600, 900, 160), { width: 107, height: 160 });
  assert.deepEqual(computeDockThumbSize(920, 430, 160), { width: 160, height: 75 });
  assert.deepEqual(computeDockThumbSize(64, 64, 160), { width: 64, height: 64 });
});

test('canPlayCardMusic blocks card audio while splash screen is active and for 3s after splash finishes', () => {
  // While splash screen is active, music must NEVER play
  assert.equal(canPlayCardMusic({ splashActive: true, splashFinishedAt: 0, now: 1000 }), false);
  assert.equal(computePostSplashMusicDelay({ splashActive: true, splashFinishedAt: 0, now: 1000 }), Infinity);

  // Splash finished at t = 2200, checking at t = 3000 (only 800ms after splash finished)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 2200, now: 3000 }), false);
  assert.equal(computePostSplashMusicDelay({ splashActive: false, splashFinishedAt: 2200, now: 3000 }), 2200);

  // Splash finished at t = 2200, checking at t = 5199 (2999ms after splash finished)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 2200, now: 5199 }), false);
  assert.equal(computePostSplashMusicDelay({ splashActive: false, splashFinishedAt: 2200, now: 5199 }), 1);

  // Splash finished at t = 2200, checking at t = 5200 (exact 3000ms after splash finished)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 2200, now: 5200 }), true);
  assert.equal(computePostSplashMusicDelay({ splashActive: false, splashFinishedAt: 2200, now: 5200 }), 0);

  // Splash finished at t = 2200, checking at t = 6000 (> 3000ms after splash finished)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 2200, now: 6000 }), true);
  assert.equal(computePostSplashMusicDelay({ splashActive: false, splashFinishedAt: 2200, now: 6000 }), 0);

  // Splash was skipped at t = 500, checking at t = 2000 (1500ms after skip)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 500, now: 2000 }), false);
  // Splash was skipped at t = 500, checking at t = 3500 (3000ms after skip)
  assert.equal(canPlayCardMusic({ splashActive: false, splashFinishedAt: 500, now: 3500 }), true);
});

test('computeFadeDurationMs defaults card music fade in to 0.5s (500ms)', () => {
  assert.equal(computeFadeDurationMs(false), 500);
  assert.equal(computeFadeDurationMs(false, 0.5), 500);
  assert.equal(computeFadeDurationMs(false, 0.8), 800);
  assert.equal(computeFadeDurationMs(true), 170);
});

test('getSplashSoundPreset returns valid nostalgic two-note presets and falls back cleanly', () => {
  assert.equal(getSplashSoundPreset('ps1').id, 'ps1');
  assert.equal(getSplashSoundPreset('ps2').id, 'ps2');
  assert.equal(getSplashSoundPreset('ps3').id, 'ps3');
  assert.equal(getSplashSoundPreset('psp').id, 'psp');
  assert.equal(getSplashSoundPreset('custom').id, 'custom');
  assert.equal(getSplashSoundPreset('unknown').id, 'ps1');
});

test('pickSplashGreeting covers normal, formal, funny, and weird tones and avoids repeating the previous greeting', () => {
  const tones = new Set(SPLASH_GREETINGS.map((g) => g.tone));
  assert.equal(tones.has('normal'), true);
  assert.equal(tones.has('formal'), true);
  assert.equal(tones.has('funny'), true);
  assert.equal(tones.has('weird'), true);

  const first = pickSplashGreeting(undefined, () => 0);
  const second = pickSplashGreeting(first.text, () => 0);
  assert.notEqual(second.text, first.text);
});

test('resolveAnalogDirectionWithHysteresis prevents mid-scroll chatter between press and release thresholds', () => {
  // Below press threshold (0.58) stays false when idle
  const s1 = resolveAnalogDirectionWithHysteresis(0.45, 0, {});
  assert.equal(s1.right, false);

  // Exceeds press threshold -> true
  const s2 = resolveAnalogDirectionWithHysteresis(0.65, 0, s1);
  assert.equal(s2.right, true);

  // Wobbles down to 0.44 (between 0.36 release and 0.58 press) -> remains held true!
  const s3 = resolveAnalogDirectionWithHysteresis(0.44, 0, s2);
  assert.equal(s3.right, true);

  // Drops below 0.36 release threshold -> releases cleanly
  const s4 = resolveAnalogDirectionWithHysteresis(0.25, 0, s3);
  assert.equal(s4.right, false);
});

test('decodeHatSwitch decodes Linux D-Pad axes[9] hat values cleanly', () => {
  assert.deepEqual(decodeHatSwitch(-1.0), { left: false, right: false, up: true, down: false });
  assert.deepEqual(decodeHatSwitch(-0.428), { left: false, right: true, up: false, down: false });
  assert.deepEqual(decodeHatSwitch(0.142), { left: false, right: false, up: false, down: true });
  assert.deepEqual(decodeHatSwitch(0.714), { left: true, right: false, up: false, down: false });
  assert.deepEqual(decodeHatSwitch(3.285), { left: false, right: false, up: false, down: false });
});

test('applyMaxVisibleCards caps card count while preserving __add tile', () => {
  const list = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: 'g' + n })).concat([{ id: '__add' }]);
  assert.equal(applyMaxVisibleCards(list, 0).length, 8);
  const capped = applyMaxVisibleCards(list, 5);
  assert.equal(capped.length, 5);
  assert.equal(capped[capped.length - 1].id, '__add');
  assert.deepEqual(capped.slice(0, 4).map((x) => x.id), ['g1', 'g2', 'g3', 'g4']);
});

test('normalizeGamepadMap preserves valid custom indices and enforces defaults for LB/RB and Start', () => {
  const mapped = normalizeGamepadMap({ grabAction: 4, settings: 11, prevTab: -1 as unknown as number });
  assert.equal(mapped.grabAction, 4);
  assert.equal(mapped.settings, 11);
  assert.equal(mapped.prevTab, DEFAULT_GAMEPAD_MAP.prevTab);
  assert.equal(mapped.nextTab, 5);
});

test('decodeAxisPairDpad and resolveEffectiveGamepadMap support Linux raw evdev controllers', () => {
  assert.deepEqual(decodeAxisPairDpad(-1, 0), { left: true, right: false, up: false, down: false });
  assert.deepEqual(decodeAxisPairDpad(0, 1), { left: false, right: false, up: false, down: true });
  assert.deepEqual(decodeAxisPairDpad(0, 0), { left: false, right: false, up: false, down: false });

  const rawXbox = resolveEffectiveGamepadMap({ mapping: '', buttonsCount: 11, axesCount: 8 }, DEFAULT_GAMEPAD_MAP, false);
  assert.equal(rawXbox.select, 6);
  assert.equal(rawXbox.settings, 7);
  assert.equal(rawXbox.prevTab, 4);
  assert.equal(rawXbox.nextTab, 5);

  const customKeep = resolveEffectiveGamepadMap({ mapping: '', buttonsCount: 11, axesCount: 8 }, { ...DEFAULT_GAMEPAD_MAP, settings: 11, select: 10 }, true);
  assert.equal(customKeep.select, 10);
  assert.equal(customKeep.settings, 11);
});

test('axis and hat D-Pad binding specs are validated, preserved by normalizeGamepadMap, and evaluated accurately', () => {
  assert.equal(isValidGamepadBinding(12), true);
  assert.equal(isValidGamepadBinding('axis:6:-1'), true);
  assert.equal(isValidGamepadBinding('axis:7:+1'), true);
  assert.equal(isValidGamepadBinding('hat:9:up'), true);
  assert.equal(isValidGamepadBinding('hat:9:diag'), false);
  assert.equal(isValidGamepadBinding('axis:6:0'), false);
  assert.equal(isValidGamepadBinding(-1), false);

  const normalized = normalizeGamepadMap({
    dpadUp: 'axis:7:-1',
    dpadDown: 'axis:7:+1',
    dpadLeft: 'hat:9:left',
    dpadRight: 'invalid-spec',
    lt: 'axis:2:+1',
  });
  assert.equal(normalized.dpadUp, 'axis:7:-1');
  assert.equal(normalized.dpadDown, 'axis:7:+1');
  assert.equal(normalized.dpadLeft, 'hat:9:left');
  assert.equal(normalized.dpadRight, DEFAULT_GAMEPAD_MAP.dpadRight);
  assert.equal(normalized.lt, 'axis:2:+1');

  const buttons = [{ pressed: true }, { pressed: false }];
  const axes = [0, 0, 0.85, 0, 0, 0, -0.95, 0.9, 0, -1.0];
  assert.equal(isGamepadBindingPressed(buttons, axes, 0), true);
  assert.equal(isGamepadBindingPressed(buttons, axes, 1), false);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'axis:6:-1'), true);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'axis:6:+1'), false);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'axis:7:+1'), true);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'axis:2:+1'), true);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'hat:9:up'), true);
  assert.equal(isGamepadBindingPressed(buttons, axes, 'hat:9:down'), false);
  assert.equal(isGamepadBindingPressed([{ pressed: false, value: 0.72 }], axes, 0), true);
  assert.equal(isGamepadBindingPressed(buttons, [0, 0, 0, 0, 0, 0, 0, 0, -1.0, 0], 'hat:8:up'), true);
});

test('v0.3.4 resolves per-app input bridge, splash timing hold, and drift-free scroll repeat cadence', () => {
  assert.equal(normalizeInputBridgeMode('hybrid'), 'hybrid');
  assert.equal(normalizeInputBridgeMode('unknown'), 'auto');
  assert.equal(resolveEffectiveInputBridge('app', 'auto', true), 'hybrid');
  assert.equal(resolveEffectiveInputBridge('game', 'auto', true), 'off');
  assert.equal(resolveEffectiveInputBridge('game', 'keys', true), 'keys');
  assert.equal(resolveEffectiveInputBridge('app', 'hybrid', false), 'off');

  assert.equal(computeSplashHoldMs(), 3050);
  assert.equal(computeSplashHoldMs({ hasCustomVideo: true, isGif: true }), 3750);
  assert.equal(computeSplashHoldMs({ hasCustomVideo: true, videoDurationSec: 4.0 }), 4650);
  assert.equal(computeSplashHoldMs({ hasCustomVideo: true, videoDurationSec: 1.2 }), 3000);
  assert.equal(computeSplashHoldMs({ hasCustomVideo: true }), 5200);

  // Normal frame cadence advances cleanly from scheduled deadline instead of drifting
  assert.equal(stepScrollRepeatDeadline(1098, 1092, 92), 1184);
  // Large frame hitch catches up cleanly without burst-firing multiple steps
  assert.equal(stepScrollRepeatDeadline(1500, 1092, 92), 1592);
});

test('Phase 3 & 4: storefront filters, dock entries, back-paddle modes, virtual cursor, and catalog merge', () => {
  const allRow: RowConfig = { id: 'main', title: 'Library', filter: 'all', layout: 'carousel', aspect: 'inherit', cardScale: 1, visibleCards: 6, hideTitle: true, itemIds: [], builtin: true };
  const extItems: LibraryItem[] = [
    ...SAMPLE_ITEMS,
    { id: 'alan-wake-2', title: 'Alan Wake 2', type: 'game', source: 'Epic' },
  ];
  assert.deepEqual(resolveRowItems(allRow, extItems, 'steam', [], {}).map((x) => x.id), ['hades', 'celeste']);
  assert.deepEqual(resolveRowItems(allRow, extItems, 'gog', [], {}).map((x) => x.id), ['witcher']);
  assert.deepEqual(resolveRowItems(allRow, extItems, 'epic', [], {}).map((x) => x.id), ['alan-wake-2']);

  assert.deepEqual(buildDockItems(['hades'], true, false, true), [
    'hades', '__store_steam', '__store_gog', '__store_epic', '__scanner', '__edit', '__settings',
  ]);
  assert.deepEqual(buildDockItems(['hades'], true, true, true), [
    'hades', '__store_steam', '__store_gog', '__store_epic', '__scanner', '__settings',
  ]);

  assert.equal(normalizeBackPaddleMode('toggle'), 'toggle');
  assert.equal(normalizeBackPaddleMode('invalid'), 'hold');
  assert.equal(stepBackPaddleState({ mode: 'hold', paddlePressed: true, prevPaddlePressed: false, selectPressed: false, rightStickActive: false, prevActive: false }), true);
  assert.equal(stepBackPaddleState({ mode: 'hold', paddlePressed: false, prevPaddlePressed: true, selectPressed: false, rightStickActive: false, prevActive: true }), false);
  const t1 = stepBackPaddleState({ mode: 'toggle', paddlePressed: true, prevPaddlePressed: false, selectPressed: false, rightStickActive: false, prevActive: false });
  assert.equal(t1, true);
  const t2 = stepBackPaddleState({ mode: 'toggle', paddlePressed: true, prevPaddlePressed: true, selectPressed: false, rightStickActive: false, prevActive: t1 });
  assert.equal(t2, true);
  const t3 = stepBackPaddleState({ mode: 'toggle', paddlePressed: true, prevPaddlePressed: false, selectPressed: false, rightStickActive: false, prevActive: t2 });
  assert.equal(t3, false);
  assert.equal(stepBackPaddleState({ mode: 'modifier', paddlePressed: false, prevPaddlePressed: false, selectPressed: true, rightStickActive: true, prevActive: false }), true);
  assert.equal(stepBackPaddleState({ mode: 'modifier', paddlePressed: false, prevPaddlePressed: false, selectPressed: false, rightStickActive: true, prevActive: true }), false);

  assert.deepEqual(computeAnalogCursorDelta(0.05, -0.05, 1.0, 0.2), { dx: 0, dy: 0 });
  const delta = computeAnalogCursorDelta(1.0, -0.6, 1.5, 0.2);
  assert.equal(delta.dx > 20, true);
  assert.equal(delta.dy < 0, true);
  assert.deepEqual(clampCursorPos(-10, 2000, 1280, 720), { x: 2, y: 718 });

  const sampleXml = `
    <gamesList>
      <games>
        <game><appID>1145360</appID><name><![CDATA[Hades]]></name><hoursOnRecord>42.5</hoursOnRecord></game>
        <game><appID>367520</appID><name>Hollow &amp; Knight</name><hoursOnRecord>12.0</hoursOnRecord></game>
      </games>
    </gamesList>
  `;
  const parsed = parseSteamOwnedGamesXml(sampleXml);
  assert.deepEqual(parsed, [
    { appid: 1145360, title: 'Hades', playtimeMinutes: 2550 },
    { appid: 367520, title: 'Hollow & Knight', playtimeMinutes: 720 },
  ]);

  const merged = mergeStorefrontCatalog(
    [{ id: 'steam-1145360', title: 'Hades', type: 'game', source: 'Steam', appid: 1145360, installed: true }],
    [
      { id: 'steam-1145360', title: 'Hades', type: 'game', source: 'Steam', appid: 1145360, installed: false },
      { id: 'steam-367520', title: 'Hollow Knight', type: 'game', source: 'Steam', appid: 367520, installed: false },
    ],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].installed, true);
  assert.equal(merged[1].installed, false);
});

test('v0.3.7 Phases 4-6: 10 boot jingles randomize/toggle, Zophar HTML parser, and curated app/emulator registry', () => {
  assert.equal(CONSOLE_JINGLE_IDS.length, 10);
  assert.equal(pickSplashJingleId('gamecube', []), 'gamecube');
  assert.equal(pickSplashJingleId('random', ['gba', 'switch'], () => 0.75), 'switch');
  assert.equal(pickSplashJingleId('random', [], () => 0.0), 'ps1');
  assert.equal(pickSplashJingleId('custom'), 'custom');

  const albums = parseZopharSearchHtml(
    '<a href="/music/snes/chrono-trigger">Chrono Trigger OST</a><a href="/music/search">Search</a>',
  );
  assert.deepEqual(albums, [{ path: '/music/snes/chrono-trigger', title: 'Chrono Trigger OST' }]);
  const tracks = parseZopharAlbumTracksHtml(
    '<a href="https://fi.zophar.net/soundfiles/snes/chrono-trigger/02%20Chrono%20Trigger.mp3">Chrono Trigger Theme</a>',
  );
  assert.deepEqual(tracks, [
    {
      url: 'https://fi.zophar.net/soundfiles/snes/chrono-trigger/02%20Chrono%20Trigger.mp3',
      title: 'Chrono Trigger Theme',
    },
  ]);

  const ids = CURATED_REGISTRY_CATALOG.map((e) => e.id);
  for (const requiredId of ['vacuumtube', 'snes9x', 'dolphin', 'es-de', 'discord', 'plex', 'twitch', 'soundtv', 'xbox-cloud-gaming', 'amazon-luna']) {
    assert.equal(ids.includes(requiredId), true, `Missing ${requiredId} in catalog`);
  }
  const vtLinux = resolveRegistryEntryForPlatform(CURATED_REGISTRY_CATALOG.find((e) => e.id === 'vacuumtube')!, 'linux');
  assert.equal(vtLinux.supported, true);
  const vtWin = resolveRegistryEntryForPlatform(CURATED_REGISTRY_CATALOG.find((e) => e.id === 'vacuumtube')!, 'win32');
  assert.equal(vtWin.supported, false);
  const dolphinWin = resolveRegistryEntryForPlatform(CURATED_REGISTRY_CATALOG.find((e) => e.id === 'dolphin')!, 'win32');
  assert.equal(dolphinWin.supported, true);
  assert.equal(dolphinWin.method, 'winget');
});

test('v0.4.2 dual back paddles, custom top tabs, hideFavoritesInRecent, and Favorites/Dock-only grabbing', () => {
  assert.equal(DEFAULT_GAMEPAD_MAP.backPaddleLeft, 17);
  assert.equal(DEFAULT_GAMEPAD_MAP.backPaddleRight, 18);

  const migrated = normalizeGamepadMap({ backPaddle: 19, backPaddleRight: 20 });
  assert.equal(migrated.backPaddleLeft, 19);
  assert.equal(migrated.backPaddleRight, 20);

  const mainRow: RowConfig = {
    id: 'row-main',
    title: 'Library',
    filter: 'all_with_add',
    layout: 'carousel',
    aspect: 'inherit',
    cardScale: 1,
    visibleCards: 6,
    hideTitle: true,
    itemIds: [],
    builtin: true,
  };
  const customTabs = [{ id: 'custom-cozy', label: 'Cozy', itemIds: ['celeste', 'youtube'] }];
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'custom-cozy', ['hades'], {}, [], { customTabs }).map((i) => i.id),
    ['celeste', 'youtube'],
  );
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'recent', ['hades'], {}, [], { hideFavoritesInRecent: true }).map((i) => i.id),
    ['celeste', 'witcher', 'youtube', '__add'],
  );

  assert.equal(canGrabShelfItem('hades', ['hades', 'celeste']), true);
  assert.equal(canGrabShelfItem('witcher', ['hades', 'celeste']), false);
  assert.equal(canGrabShelfItem('__add', ['hades']), false);

  const dockMoved = shiftDockPinnedItem(['hades', 'celeste', 'youtube'], 'celeste', -1);
  assert.equal(dockMoved.moved, true);
  assert.equal(dockMoved.newIdx, 0);
  assert.deepEqual(dockMoved.dockPinnedIds, ['celeste', 'hades', 'youtube']);

  const dockOutOfBounds = shiftDockPinnedItem(['hades', 'celeste'], 'hades', -1);
  assert.equal(dockOutOfBounds.moved, false);
});

test('v0.4.3 ordered top navigation tabs, unchecked bottom grouping, and per-card multi-tab placement', () => {
  const customTabs = [{ id: 'custom-cozy', label: 'Cozy', itemIds: ['celeste'] }];
  const { visible, hidden } = getOrderedTopTabs(
    customTabs,
    ['steam', 'recent', 'custom-cozy', 'gog'],
    ['gog', 'epic'],
  );
  assert.deepEqual(
    visible.slice(0, 3).map((t) => t.id),
    ['steam', 'recent', 'custom-cozy'],
  );
  assert.equal(visible.some((t) => t.id === 'gog' || t.id === 'epic'), false);
  assert.deepEqual(hidden.map((t) => t.id), ['gog', 'epic']);

  const shifted = shiftTopTabOrder(
    visible.map((t) => t.id),
    hidden.map((t) => t.id),
    'recent',
    -1,
  );
  assert.equal(shifted.moved, true);
  assert.equal(shifted.topTabsOrder[0], 'recent');
  assert.equal(shifted.topTabsOrder[1], 'steam');

  const hades = SAMPLE_ITEMS.find((i) => i.id === 'hades')!;
  const celeste = SAMPLE_ITEMS.find((i) => i.id === 'celeste')!;
  const assignments = { hades: ['steam', 'non_steam', 'emulators'] };
  assert.deepEqual(getItemTabAssignments(hades, assignments, customTabs), ['steam', 'non_steam', 'emulators']);
  assert.deepEqual(getItemTabAssignments(celeste, assignments, customTabs), ['games', 'steam', 'custom-cozy']);

  const mainRow: RowConfig = {
    id: 'row-main',
    title: 'Library',
    filter: 'all_with_add',
    layout: 'carousel',
    aspect: 'inherit',
    cardScale: 1,
    visibleCards: 6,
    hideTitle: true,
    itemIds: [],
    builtin: true,
  };
  assert.deepEqual(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'emulators', [], {}, [], { tabAssignments: assignments }).map((i) => i.id),
    ['hades'],
  );
  assert.equal(
    resolveRowItems(mainRow, SAMPLE_ITEMS, 'games', [], {}, [], { tabAssignments: assignments }).some((i) => i.id === 'hades'),
    false,
  );
});

test('v0.4.4 Streaming tab placement after Apps, automatic streaming routing, and Prepare Card setup gates', () => {
  const tabIds = BUILTIN_TOP_TABS.map((t) => t.id);
  const appsIdx = tabIds.indexOf('apps');
  const streamIdx = tabIds.indexOf('streaming');
  assert.equal(streamIdx, appsIdx + 1);

  const netflix: LibraryItem = { id: 'netflix', title: 'Netflix', type: 'app', source: 'Added' };
  const plex: LibraryItem = { id: 'plex', title: 'Plex HTPC', type: 'app', source: 'Flatpak' };
  const obs: LibraryItem = { id: 'obs', title: 'OBS Studio', type: 'app', source: 'Flatpak' };
  assert.equal(isStreamingItem(netflix), true);
  assert.equal(isStreamingItem(plex), true);
  assert.equal(isStreamingItem(obs), false);

  assert.deepEqual(getDefaultItemTabs(netflix), ['streaming', 'non_steam']);
  assert.deepEqual(getDefaultItemTabs(obs), ['apps', 'non_steam']);

  const mainRow: RowConfig = {
    id: 'row-main',
    title: 'Library',
    filter: 'all',
    layout: 'carousel',
    aspect: 'inherit',
    cardScale: 1,
    visibleCards: 6,
    hideTitle: true,
    itemIds: [],
    builtin: true,
  };
  const items = [netflix, plex, obs];
  assert.deepEqual(resolveRowItems(mainRow, items, 'streaming', [], {}).map((x) => x.id), ['netflix', 'plex']);
  assert.deepEqual(resolveRowItems(mainRow, items, 'apps', [], {}).map((x) => x.id), ['obs']);
  assert.deepEqual(
    resolveRowItems(mainRow, items, 'apps', [], {}, [], { tabAssignments: { plex: ['apps', 'streaming'] } }).map((x) => x.id),
    ['plex', 'obs'],
  );

  const incomplete = validatePrepareCardDraft({ title: 'Plex', tabs: [], grid: '', logo: '', musicChoice: '' });
  assert.equal(incomplete.valid, false);
  assert.deepEqual(incomplete.missing, ['tabs', 'art', 'music']);

  const validWithOffMusic = validatePrepareCardDraft({
    title: 'Plex HTPC',
    tabs: ['streaming'],
    logo: '/api/cached-media/logo.png',
    musicChoice: 'off',
  });
  assert.equal(validWithOffMusic.valid, true);
  assert.deepEqual(validWithOffMusic.missing, []);

  const validWithTrack = validatePrepareCardDraft({
    title: 'Hollow Knight',
    tabs: ['games'],
    grid: '/api/cached-media/grid.png',
    musicChoice: 'track',
    music: '/api/theme/stream.mp3',
  });
  assert.equal(validWithTrack.valid, true);
});

test('v0.4.5 multi-row tab moveTopTabToTarget, process token sanitization, Flathub CDN icon resolution, and launch focus follow-through', () => {
  const vis = ['recent', 'games', 'apps', 'streaming', 'non_steam', 'emulators', 'steam', 'gog'];
  const hid = ['epic'];
  const movedUp = moveTopTabToTarget(vis, hid, 'emulators', 'games');
  assert.equal(movedUp.moved, true);
  assert.equal(movedUp.newIdx, 1);
  assert.deepEqual(movedUp.topTabsOrder, ['recent', 'emulators', 'games', 'apps', 'streaming', 'non_steam', 'steam', 'gog', 'epic']);
  const noop = moveTopTabToTarget(vis, hid, 'games', 'games');
  assert.equal(noop.moved, false);

  const arTokens = sanitizeProcessTokens({ title: 'AudioRelay', id: 'added-audiorelay', path: '/opt/audiorelay/bin/AudioRelay' });
  assert.equal(arTokens.includes('audiorelay'), true);
  assert.equal(arTokens.includes('audio'), false);

  const plexTokens = sanitizeProcessTokens({ title: 'Plex HTPC', flatpakId: 'tv.plex.PlexHTPC' });
  assert.equal(plexTokens.includes('tv.plex.plexhtpc'), true);
  assert.equal(plexTokens.includes('plexhtpc'), true);
  assert.equal(plexTokens.includes('plex'), true);

  assert.equal(
    resolveFlathubIconUrl({ flatpakId: 'org.mozilla.firefox' }),
    'https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/org.mozilla.firefox.png',
  );
  assert.equal(
    resolveFlathubIconUrl({ icon: 'https://example.com/custom.png', flatpakId: 'org.mozilla.firefox' }),
    'https://example.com/custom.png',
  );
  assert.equal(resolveFlathubIconUrl({}), '');

  const reorderedShelf = [{ id: 'witcher' }, { id: 'hades' }, { id: 'celeste' }, { id: '__add' }];
  assert.equal(resolveRecentLaunchFocusIndex(reorderedShelf, 'witcher', 2), 0);
  assert.equal(resolveRecentLaunchFocusIndex(reorderedShelf, 'celeste', 0), 2);
});

test('v0.7.12 raw WebKitGTK gamepad mapping, -1/+1 trigger baselines, analog button squeeze, and signal detection', () => {
  // Raw 17-button Xbox Series / DualSense / 8BitDo pad under Linux WebKitGTK (mapping: '') must NOT shift X/Y/LB/RB/LT/RT
  const rawWebKitStandard = resolveEffectiveGamepadMap({ mapping: '', buttonsCount: 17, axesCount: 4 }, DEFAULT_GAMEPAD_MAP, false);
  assert.equal(rawWebKitStandard.dockShortcut, 2);
  assert.equal(rawWebKitStandard.grabAction, 3);
  assert.equal(rawWebKitStandard.prevTab, 4);
  assert.equal(rawWebKitStandard.nextTab, 5);
  assert.equal(rawWebKitStandard.lt, 6);
  assert.equal(rawWebKitStandard.rt, 7);
  assert.equal(rawWebKitStandard.select, 8);
  assert.equal(rawWebKitStandard.settings, 9);

  // Raw Linux kernel xpad 11-button 6-axis or 8-axis with -1 resting trigger axes selects xpad trigger axes
  const restXpadAxes = [0, 0, -1, 0, 0, -1, 0, 0];
  const rawXpad = resolveEffectiveGamepadMap({ mapping: '', buttonsCount: 11, axesCount: 8 }, DEFAULT_GAMEPAD_MAP, false, restXpadAxes);
  assert.equal(rawXpad.select, 6);
  assert.equal(rawXpad.settings, 7);
  assert.equal(rawXpad.lt, 'axis:2:+1');
  assert.equal(rawXpad.rt, 'axis:5:+1');

  // Trigger half-pull from -1.0 rest (-1.0 -> -0.15) is pressed with baseline, while rest (-1.0) is false
  assert.equal(isGamepadBindingPressed([], [0, 0, -1, 0, 0, -1], 'axis:2:+1', restXpadAxes), false);
  assert.equal(isGamepadBindingPressed([], [0, 0, -0.15, 0, 0, -1], 'axis:2:+1', restXpadAxes), true);
  assert.equal(isGamepadBindingPressed([], [0, 0, -1, 0, 0, 0.25], 'axis:5:+1', restXpadAxes), true);

  // Inverted trigger resting at +1.0 pulled toward -1.0
  assert.equal(isGamepadBindingPressed([], [0, 0, 1, 0, 0, 0.1], 'trig:5:-1', [0, 0, 1, 0, 0, 1]), true);
  assert.equal(isGamepadBindingPressed([], [0, 0, 1, 0, 0, 0.98], 'trig:5:-1', [0, 0, 1, 0, 0, 1]), false);

  // Analog trigger button squeeze >= 0.28 registers cleanly even when .pressed is false
  assert.equal(isGamepadBindingPressed([undefined, undefined, undefined, undefined, undefined, undefined, { pressed: false, value: 0.35 }], [], 6), true);
  assert.equal(isGamepadBindingPressed([undefined, undefined, undefined, undefined, undefined, undefined, { pressed: false, value: 0.1 }], [], 6), false);

  // Normalized 0..1 trigger meter values across centered, -1-rest, and +1-rest axes
  assert.equal(computeTriggerNormalizedValue(-1, -1, 1), 0);
  assert.equal(computeTriggerNormalizedValue(0, -1, 1), 0.5);
  assert.equal(computeTriggerNormalizedValue(1, -1, 1), 1);
  assert.equal(computeTriggerNormalizedValue(0, 1, -1), 0.5);
  assert.equal(computeTriggerNormalizedValue(0.6, 0, 1), 0.6);

  // Signal transition detection catches gradual trigger pull from -1.0 against armed baseline
  assert.equal(isValidGamepadBinding('trig:2:+1'), true);
  const armedBase = { buttons: [], hats: [], axes: [0, 0, -1, 0, 0, -1, 0, 0] };
  const frameMid = { buttons: [], hats: [], axes: [0, 0, -0.35, 0, 0, -1, 0, 0] };
  assert.equal(detectGamepadSignalTransition(armedBase, frameMid, armedBase), 'axis:2:+1');

  // No false positive on resting -1 trigger axes when only button 2 is pressed
  const btnOnly = { buttons: [2], hats: [], axes: [0, 0, -1, 0, 0, -1, 0, 0] };
  assert.equal(detectGamepadSignalTransition(armedBase, btnOnly, armedBase), 2);
});

test('v0.7.13 stationary +1.0 hat guard, evdev paddle keycode slots, XInput/DInput classifier, and Auto-Map wizard', () => {
  // Stationary +1.0 hat on DInput resting baseline must NOT emit spurious up+left
  assert.deepEqual(decodeHatSwitch(1.0, 1.0), { left: false, right: false, up: false, down: false });
  assert.deepEqual(decodeHatSwitch(-1.0, 1.0), { left: false, right: false, up: true, down: false });
  assert.deepEqual(decodeHatSwitch(-0.428, 1.0), { left: false, right: true, up: false, down: false });
  assert.equal(isGamepadBindingPressed([], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.0], 'hat:9:up', [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.0]), false);

  // Evdev keycodes -> slots (including xone BTN_TRIGGER_HAPPY5..8 and DualSense/Steam BTN_GRIPL/R + legacy 0x120 DInput)
  assert.equal(mapEvdevKeycodeToSlot(0x2c4, [0x130, 0x131, 0x2c4, 0x2c5]), 17);
  assert.equal(mapEvdevKeycodeToSlot(0x2c5, [0x130, 0x131, 0x2c4, 0x2c5]), 18);
  assert.equal(mapEvdevKeycodeToSlot(0x224), 17);
  assert.equal(mapEvdevKeycodeToSlot(0x225), 18);
  assert.equal(mapEvdevKeycodeToSlot(0x120), 0);
  assert.equal(mapEvdevKeycodeToSlot(0x12d), 13);
  assert.equal(DINPUT_GENERIC_GAMEPAD_MAP.dpadUp, 'hat:9:up');

  // Controller protocol classifier accuracy
  const x360 = classifyControllerProtocol({
    name: 'Microsoft Xbox 360 Controller',
    mapping: 'standard',
    driver: 'xpad',
    vendor: '045e',
    evdevKeycodes: [0x130, 0x131, 0x133, 0x134],
    buttonsCount: 17,
  });
  assert.equal(x360.protocol, 'xinput-360');
  assert.equal(x360.hasSeparatePaddles, false);

  const xoneElite = classifyControllerProtocol({
    name: 'Microsoft Xbox Series Elite 2',
    driver: 'xone-gip',
    vendor: '045e',
    evdevKeycodes: [0x130, 0x131, 0x2c4, 0x2c5, 0x2c6, 0x2c7],
    buttonsCount: 21,
  });
  assert.equal(xoneElite.protocol, 'xone-gip');
  assert.equal(xoneElite.hasSeparatePaddles, true);
  assert.equal(xoneElite.paddleSource, 'xone-gip');

  const dinputPad = classifyControllerProtocol({
    name: '8BitDo Ultimate 2.4g DInput',
    mapping: '',
    driver: 'hid-generic',
    evdevKeycodes: [0x130, 0x131, 0x2c0, 0x2c1],
    buttonsCount: 19,
  });
  assert.equal(dinputPad.protocol, 'dinput');
  assert.equal(dinputPad.hasSeparatePaddles, true);
  assert.equal(dinputPad.paddleSource, 'dinput-evdev');

  // Auto-Map Calibration Wizard walks through steps, handles skip & back, and completes with collected patch
  let wiz = createCalibrationWizardState();
  assert.equal(wiz.active, true);
  assert.equal(wiz.stepIdx, 0);
  wiz = advanceCalibrationWizard(wiz, { type: 'record', spec: 1 }); // A -> B1
  wiz = advanceCalibrationWizard(wiz, { type: 'record', spec: 2 }); // B -> B2
  wiz = advanceCalibrationWizard(wiz, { type: 'back' }); // step back to B
  assert.equal(wiz.stepIdx, 1);
  wiz = advanceCalibrationWizard(wiz, { type: 'record', spec: 0 }); // overwrite B -> B0
  for (let i = 2; i < WIZARD_CALIBRATION_STEPS.length; i++) {
    if (WIZARD_CALIBRATION_STEPS[i].key === 'lt') {
      wiz = advanceCalibrationWizard(wiz, { type: 'record', spec: 'axis:3:+1' });
    } else if (WIZARD_CALIBRATION_STEPS[i].key === 'backPaddleLeft') {
      wiz = advanceCalibrationWizard(wiz, { type: 'record', spec: 17 });
    } else {
      wiz = advanceCalibrationWizard(wiz, { type: 'skip' });
    }
  }
  assert.equal(wiz.completed, true);
  assert.equal(wiz.active, false);
  assert.equal(wiz.collected.confirm, 1);
  assert.equal(wiz.collected.back, 0);
  assert.equal(wiz.collected.lt, 'axis:3:+1');
  assert.equal(wiz.collected.backPaddleLeft, 17);
});

test('v0.7.15 right joystick baseline never poisons after pushing left and preserves up/down across DInput & XInput', () => {
  // Regression: 8-axis DInput pad where axes[2]=RX, axes[3]=RY, axes[4..5]=0, axes[6..7]=hat
  let st = updateAxisBaselineTracker(null, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 0, mapping: '', protocol: 'dinput' });
  // First 2 seconds: move right stick up/down/right, then push FULL LEFT (-1.0) for 1.5 seconds, then release
  st = updateAxisBaselineTracker(st, [0, 0, 0.85, -0.75, 0, 0, 0, 0], { nowMs: 500, mapping: '', protocol: 'dinput' });
  st = updateAxisBaselineTracker(st, [0, 0, -1.0, 0, 0, 0, 0, 0], { nowMs: 1200, mapping: '', protocol: 'dinput' });
  st = updateAxisBaselineTracker(st, [0, 0, -1.0, 0, 0, 0, 0, 0], { nowMs: 2600, mapping: '', protocol: 'dinput' });
  st = updateAxisBaselineTracker(st, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 2800, mapping: '', protocol: 'dinput' });
  st = updateAxisBaselineTracker(st, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 3000, mapping: '', protocol: 'dinput' });
  assert.equal(st.base[2], 0, 'DInput right-stick X axis must NEVER latch to -1 trigger baseline');
  // Now push right stick UP (-0.9) and DOWN (+0.95): Y axis must remain fully responsive!
  assert.deepEqual(resolveRightStickAxes([0, 0, 0, -0.9, 0, 0, 0, 0], st.base, { mapping: '', protocol: 'dinput' }), { rx: 0, ry: -0.9 });
  assert.deepEqual(resolveRightStickAxes([0, 0, 0.4, 0.95, 0, 0, 0, 0], st.base, { mapping: '', protocol: 'dinput' }), { rx: 0.4, ry: 0.95 });

  // Regression: browser-native 19-button 8-axis DInput pad (NO backend protocol hint!)
  // Holding right stick FULL LEFT (-1.0) for 2.4s must NEVER latch base[2] to -1 or snap stick to (0,0)!
  let rawSt = updateAxisBaselineTracker(null, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 0, mapping: '', buttonCount: 19 });
  rawSt = updateAxisBaselineTracker(rawSt, [0, 0, -1.0, 0, 0, 0, 0, 0], { nowMs: 100, mapping: '', buttonCount: 19 });
  rawSt = updateAxisBaselineTracker(rawSt, [0, 0, -1.0, 0, 0, 0, 0, 0], { nowMs: 2500, mapping: '', buttonCount: 19 });
  assert.equal(rawSt.base[2], 0, 'Holding full left on 19-button raw DInput pad must NEVER latch axis 2 to -1');
  assert.deepEqual(resolveRightStickAxes([0, 0, -1.0, 0, 0, 0, 0, 0], rawSt.base, { mapping: '' }), { rx: -1.0, ry: 0 });
  rawSt = updateAxisBaselineTracker(rawSt, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 2600, mapping: '', buttonCount: 19 });
  rawSt = updateAxisBaselineTracker(rawSt, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 2760, mapping: '', buttonCount: 19 });
  assert.equal(rawSt.confirmedCentered[2], true);
  assert.deepEqual(resolveRightStickAxes([0, 0, 0, -0.85, 0, 0, 0, 0], rawSt.base, { mapping: '' }), { rx: 0, ry: -0.85 });

  // Raw Linux xpad (11 buttons): uninitialized [0..0] triggers settling to -1 promote cleanly
  let xpadInit = updateAxisBaselineTracker(null, [0, 0, 0, 0, 0, 0, 0, 0], { nowMs: 0, mapping: '', buttonCount: 11 });
  xpadInit = updateAxisBaselineTracker(xpadInit, [0, 0, -1, 0, 0, -1, 0, 0], { nowMs: 100, mapping: '', buttonCount: 11 });
  xpadInit = updateAxisBaselineTracker(xpadInit, [0, 0, -1, 0, 0, -1, 0, 0], { nowMs: 200, mapping: '', buttonCount: 11 });
  xpadInit = updateAxisBaselineTracker(xpadInit, [0, 0, -1, 0, 0, -1, 0, 0], { nowMs: 700, mapping: '', buttonCount: 11 });
  assert.equal(xpadInit.base[2], -1);
  assert.equal(xpadInit.base[5], -1);
  assert.deepEqual(resolveRightStickAxes([0, 0, -1, 0.6, -0.8, -1, 0, 0], xpadInit.base, { mapping: '' }), { rx: 0.6, ry: -0.8 });

  // Raw Linux xpad starting at -1 on connect: axes[2]=-1 (LT), axes[3]=RX, axes[4]=RY, axes[5]=-1 (RT)
  let xpadSt = updateAxisBaselineTracker(null, [0, 0, -1, 0, 0, -1, 0, 0], { nowMs: 0, mapping: '', protocol: 'xinput-360', buttonCount: 11 });
  xpadSt = updateAxisBaselineTracker(xpadSt, [0, 0, -1, -1.0, -1.0, -1, 0, 0], { nowMs: 1000, mapping: '', protocol: 'xinput-360', buttonCount: 11 });
  assert.equal(xpadSt.base[2], -1);
  assert.equal(xpadSt.base[3], 0);
  assert.equal(xpadSt.base[4], 0);
  assert.deepEqual(resolveRightStickAxes([0, 0, -1, 0.6, -0.8, -1, 0, 0], xpadSt.base, { mapping: '', protocol: 'xinput-360' }), { rx: 0.6, ry: -0.8 });

  // Raw 6-axis DInput with middle triggers: axes[2]=RX(0), axes[3]=LT(-1), axes[4]=RT(-1), axes[5]=RY(0)
  assert.deepEqual(resolveRightStickAxes([0, 0, 0.7, -1, -1, -0.85], [0, 0, 0, -1, -1, 0], { mapping: '', protocol: 'dinput' }), { rx: 0.7, ry: -0.85 });

  // Standard W3C gamepad always uses axes[2]/axes[3] even if axes.length >= 6
  assert.deepEqual(resolveRightStickAxes([0, 0, -0.5, 0.9, 0, 0], [0, 0, -1, 0, 0, 0], { mapping: 'standard' }), { rx: -0.5, ry: 0.9 });

  // Linux kernel ABS role mapping: DInput ABS_Z/ABS_RZ vs XInput ABS_RX/ABS_RY
  const dinput4 = resolveLinuxAbsAxisRoles([0x00, 0x01, 0x02, 0x05, 0x10, 0x11]);
  assert.equal(dinput4[0x02], 'rx');
  assert.equal(dinput4[0x05], 'ry');

  const dinput6GasBrake = resolveLinuxAbsAxisRoles([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x09, 0x0a, 0x10, 0x11]);
  assert.equal(dinput6GasBrake[0x02], 'rx');
  assert.equal(dinput6GasBrake[0x05], 'ry');
  assert.equal(dinput6GasBrake[0x0a], 'lt');
  assert.equal(dinput6GasBrake[0x09], 'rt');

  const xinputRoles = resolveLinuxAbsAxisRoles([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x10, 0x11]);
  assert.equal(xinputRoles[0x03], 'rx');
  assert.equal(xinputRoles[0x04], 'ry');
  assert.equal(xinputRoles[0x02], 'lt');
  assert.equal(xinputRoles[0x05], 'rt');
});








