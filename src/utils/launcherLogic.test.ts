import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAppAudioVolume,
  resolvePowerAction,
  normalizeHudConfig,
  getMangoHudConfigString,
  detectLeadingSilenceSeconds,
  computeEffectiveTrimStart,
  sanitizeRegistryItemId,
  resolveStorefrontAction,
  isProtectedSystemProcess,
  isSteamAcfInstallDone,
  filterAndFormatAudioStreams,
  reorderDownloadQueue,
  resolveProtonLabel,
  normalizeDownloadProgress,
  needsSteamSilentConfig,
  patchSteamVdfSilentConfig,
  planSteamUninstallPaths,
  nextPatchVersion,
  resolveFlatpakInstallArgs,
  detectDuplicateInstalledApp,
  planDockAppAction,
  resetFixMatchMetadata,
  reconcileAtomicMouseState,
  shouldDebounceGuideToggle,
  isSteamManifestInstalled,
  navigateGuideGridStep,
  shouldVirtualCursorMove,
  isHorizontalRowAligned,
  resolveCloudLaunchConfig,
  isPhantomLinuxGamepad,
  parseStorefrontOAuthCode,
  isDirectDockStoreReady,
  normalizeGogArtworkUrl,
  planGogLaunch,
  buildLunaWindowsSpoofPayload,
  canUninstallAnyItem,
  getUninstallActionLabel,
  matchesStorefrontSource,
  buildMangoHudInvocation,
  matchesGamepadButton,
} from './launcherLogic';

test('normalizeAppAudioVolume keeps 0.95 at 95% instead of 1%', () => {
  assert.deepEqual(normalizeAppAudioVolume(0.95), { percent: 95, ratio: 0.95 });
  assert.deepEqual(normalizeAppAudioVolume(1.0), { percent: 100, ratio: 1 });
  assert.deepEqual(normalizeAppAudioVolume(0), { percent: 0, ratio: 0 });
  assert.deepEqual(normalizeAppAudioVolume(85), { percent: 85, ratio: 0.85 });
  assert.deepEqual(normalizeAppAudioVolume(0.5), { percent: 50, ratio: 0.5 });
});

test('resolvePowerAction accepts exit_launcher and restart_launcher aliases', () => {
  assert.equal(resolvePowerAction('exit_launcher'), 'exit');
  assert.equal(resolvePowerAction('exit'), 'exit');
  assert.equal(resolvePowerAction('restart_launcher'), 'restart');
  assert.equal(resolvePowerAction('restart'), 'restart');
  assert.equal(resolvePowerAction('minimize'), 'minimize');
  assert.equal(resolvePowerAction('shutdown'), 'shutdown');
  assert.equal(resolvePowerAction('reboot'), 'reboot');
  assert.equal(resolvePowerAction('hibernate'), 'hibernate');
  assert.equal(resolvePowerAction('bogus'), null);
});

test('normalizeHudConfig supports 3 densities (fps/compact/detailed) and 6 placements', () => {
  assert.deepEqual(normalizeHudConfig({ enabled: true, position: 'top-center', level: 'fps' }), {
    enabled: true,
    mangohud: true,
    position: 'top-center',
    level: 'fps',
  });
  assert.deepEqual(normalizeHudConfig({ enabled: true, position: 'bottom-center', level: 'minimal' }), {
    enabled: true,
    mangohud: true,
    position: 'bottom-center',
    level: 'fps',
  });
  assert.equal(
    getMangoHudConfigString(normalizeHudConfig({ enabled: true, position: 'bottom-center', level: 'fps' })),
    'preset=1,position=bottom-center',
  );
  assert.equal(
    getMangoHudConfigString(normalizeHudConfig({ enabled: true, position: 'top-left', level: 'detailed' })),
    'preset=3,position=top-left',
  );
});

test('detectLeadingSilenceSeconds identifies intro dead air accurately', () => {
  const sr = 1000;
  const buf = new Float32Array(sr * 5);
  // First 2.2 seconds silent, then strong tone
  for (let i = Math.floor(sr * 2.2); i < buf.length; i++) {
    buf[i] = 0.4 * Math.sin(i * 0.2);
  }
  const detected = detectLeadingSilenceSeconds(buf, sr);
  assert.ok(detected >= 2.0 && detected <= 2.2, `Expected ~2.15s, got ${detected}`);
  assert.equal(computeEffectiveTrimStart(0, true, detected), detected);
  assert.equal(computeEffectiveTrimStart(3.4, true, detected), 3.4);
  assert.equal(computeEffectiveTrimStart(0, false, detected), 0);
});

test('sanitizeRegistryItemId removes dots from Flathub app IDs', () => {
  const id = sanitizeRegistryItemId('flathub-com.github.wwmm.easyeffects');
  assert.equal(id, 'registry-flathub-com-github-wwmm-easyeffects');
  assert.match(id, /^[A-Za-z0-9_-]+$/);
});

test('resolveStorefrontAction routes luna-hub as webapp and Steam install URI', () => {
  assert.deepEqual(
    resolveStorefrontAction({ id: 'luna-hub', runner: 'webapp', launchUrl: 'https://luna.amazon.com' }),
    { action: 'launch_webapp', target: 'https://luna.amazon.com' },
  );
  assert.deepEqual(
    resolveStorefrontAction({ id: 'steam-1091500', runner: 'steam', appid: 1091500 }),
    { action: 'install_steam_uri', target: 'steam://install/1091500' },
  );
  assert.deepEqual(
    resolveStorefrontAction({ id: 'amazon-123', runner: 'heroic-amazon', storeApp: 'amzn1.adg.123' }),
    { action: 'install_nile', target: 'amzn1.adg.123' },
  );
});

test('isProtectedSystemProcess blocks plasmashell, kwin_wayland, systemd, and launcher PID', () => {
  assert.equal(isProtectedSystemProcess('plasmashell', '/usr/bin/plasmashell', 1200, 9999), true);
  assert.equal(isProtectedSystemProcess('kwin_wayland', '/usr/bin/kwin_wayland', 1100, 9999), true);
  assert.equal(isProtectedSystemProcess('systemd', '/lib/systemd/systemd', 1, 9999), true);
  assert.equal(isProtectedSystemProcess('python3', '/usr/bin/python3', 9999, 9999), true);
  assert.equal(isProtectedSystemProcess('hollow_knight.x', '/games/hollow_knight', 4321, 9999), false);
});

test('isSteamAcfInstallDone detects finished installs without sticking at 99%', () => {
  assert.equal(isSteamAcfInstallDone(4, 1000, 1000, 1000, 1000), true);
  assert.equal(isSteamAcfInstallDone(6, 5000, 5000, 5000, 5000), true);
  assert.equal(isSteamAcfInstallDone(1026, 4900, 5000, 0, 5000), false);
  assert.equal(isSteamAcfInstallDone(0, 5000, 5000, 5000, 5000), true);
});

test('filterAndFormatAudioStreams strips plasmashell, Plasma PA, comm, and notification streams', () => {
  const result = filterAndFormatAudioStreams(
    [
      { id: '1', name: 'plasmashell', binary: 'plasmashell', volume: 100 },
      { id: '2', name: 'Plasma PA', binary: '', comm: 'plasmashell', volume: 100 },
      { id: '2b', name: 'Audio Stream', iconName: 'plasmashell', mediaRole: 'notification', volume: 100 },
      { id: '3', name: 'firefox', binary: '/usr/lib/firefox/firefox', volume: 80 },
      { id: '4', name: 'easyeffects', binary: 'easyeffects', volume: 95 },
      { id: '5', name: 'wine64-preloader', binary: 'wine64-preloader', volume: 70 },
    ],
    { 'wine64-preloader': 'Elden Ring' },
  );
  assert.equal(result.length, 3);
  assert.deepEqual(
    result.map((r) => r.name),
    ['Firefox', 'Easy Effects', 'Elden Ring'],
  );
});

test('reorderDownloadQueue moves items up, down, top, and removes cleanly', () => {
  const q = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(reorderDownloadQueue(q, 'c', 'up').map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(reorderDownloadQueue(q, 'a', 'down').map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(reorderDownloadQueue(q, 'c', 'top').map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(reorderDownloadQueue(q, 'b', 'remove').map((x) => x.id), ['a', 'c']);
});

test('resolveProtonLabel never renders (steam) without a tool name', () => {
  assert.equal(
    resolveProtonLabel({ id: 'proton_experimental', label: 'Proton Experimental', source: 'steam' }),
    'Proton Experimental (steam)',
  );
  assert.equal(
    resolveProtonLabel({ id: 'GE-Proton9-20', name: 'GE-Proton9-20', source: 'custom' }),
    'GE-Proton9-20 (custom)',
  );
});

test('normalizeDownloadProgress never reports downloaded bytes exceeding total bytes (367 MB / 100 MB fix)', () => {
  // Without larger staged total, clamps downloaded <= total
  const clamped = normalizeDownloadProgress(367_000_000, 100_000_000, 99, false, 0);
  assert.equal(clamped.bytesDownloaded, 100_000_000);
  assert.equal(clamped.bytesToDownload, 100_000_000);
  assert.equal(clamped.progress, 99);

  // With larger staged total, adopts staged total so progress stays accurate
  const staged = normalizeDownloadProgress(367_000_000, 100_000_000, 45, false, 734_000_000);
  assert.equal(staged.bytesDownloaded, 367_000_000);
  assert.equal(staged.bytesToDownload, 734_000_000);
  assert.equal(staged.progress, 50);

  // Done reports 100% with matching downloaded/total
  const done = normalizeDownloadProgress(98_000_000, 100_000_000, 98, true);
  assert.deepEqual(done, { bytesDownloaded: 100_000_000, bytesToDownload: 100_000_000, progress: 100 });
});

test('Steam silent VDF detection and patching disables Big Picture startup and enables StartMinimized', () => {
  const sample = `"UserLocalConfigStore"\n{\n\t"Steam"\n\t{\n\t\t"StartupMode"\t\t"1"\n\t\t"BigPictureInForeground"\t\t"1"\n\t}\n}`;
  assert.equal(needsSteamSilentConfig(sample), true);
  const patched = patchSteamVdfSilentConfig(sample);
  assert.equal(patched.changed, true);
  assert.match(patched.text, /"StartupMode"\s*"0"/);
  assert.match(patched.text, /"BigPictureInForeground"\s*"0"/);
  assert.match(patched.text, /"StartMinimized"\s*"1"/);
  assert.equal(needsSteamSilentConfig(patched.text), false);
});

test('planSteamUninstallPaths keeps saves & Proton compatdata by default and deletes them when requested', () => {
  const keepPlan = planSteamUninstallPaths('/mnt/games/SteamLibrary', 1245620, 'ELDEN RING', false);
  assert.ok(keepPlan.removePaths.includes('/mnt/games/SteamLibrary/steamapps/common/ELDEN RING'));
  assert.ok(keepPlan.removePaths.includes('/mnt/games/SteamLibrary/steamapps/appmanifest_1245620.acf'));
  assert.ok(keepPlan.keepPaths.includes('/mnt/games/SteamLibrary/steamapps/compatdata/1245620'));

  const wipePlan = planSteamUninstallPaths('/mnt/games/SteamLibrary', 1245620, 'ELDEN RING', true);
  assert.ok(wipePlan.removePaths.includes('/mnt/games/SteamLibrary/steamapps/compatdata/1245620'));
  assert.equal(wipePlan.keepPaths.length, 0);
});

test('nextPatchVersion increments patch past .10 without bumping minor', () => {
  assert.equal(nextPatchVersion('0.5.3'), '0.5.4');
  assert.equal(nextPatchVersion('0.5.10'), '0.5.11');
  assert.equal(nextPatchVersion('v0.5.19'), '0.5.20');
});

test('resolveFlatpakInstallArgs always passes explicit --user or --system scope', () => {
  const userCmd = resolveFlatpakInstallArgs('org.es_de.frontend', { hasUserFlathub: true, hasSystemFlathub: true });
  assert.ok(userCmd.includes('--user'));
  assert.ok(!userCmd.includes('--system'));
  assert.equal(userCmd[userCmd.length - 1], 'org.es_de.frontend');

  const sysCmd = resolveFlatpakInstallArgs('org.es_de.frontend', { hasUserFlathub: false, hasSystemFlathub: true });
  assert.ok(sysCmd.includes('--system'));
  assert.ok(!sysCmd.includes('--user'));
});

test('detectDuplicateInstalledApp catches existing ES-DE AppImage when installing Flathub ES-DE', () => {
  const match = detectDuplicateInstalledApp(
    {
      title: 'EmulationStation Desktop Edition',
      flatpakId: 'org.es_de.frontend',
      aliases: ['ES-DE', 'EmulationStation-DE'],
    },
    [
      { id: 'custom-esde', title: 'ES-DE', exec: '/home/user/Applications/ES-DE_x64.AppImage' },
      { id: 'steam-400', title: 'Portal', exec: 'steam://rungameid/400' },
    ],
  );
  assert.ok(match);
  assert.equal(match?.id, 'custom-esde');

  const none = detectDuplicateInstalledApp(
    { title: 'RetroArch', flatpakId: 'org.libretro.RetroArch' },
    [{ id: 'steam-400', title: 'Portal', exec: 'steam://rungameid/400' }],
  );
  assert.equal(none, null);
});

test('planDockAppAction launches ready streaming apps directly and opens setup on missing or Y press', () => {
  assert.equal(planDockAppAction('psremote', { installed: true, ready: true }), 'launch');
  assert.equal(planDockAppAction('psremote', { installed: false, ready: false }), 'setup');
  assert.equal(planDockAppAction('psremote', { installed: true, ready: true }, { forceSetup: true }), 'setup');
  assert.equal(planDockAppAction('xboxgp', { installed: true }), 'launch');
  assert.equal(planDockAppAction('luna', {}), 'launch');
  assert.equal(planDockAppAction('luna', {}, { forceSetup: true }), 'setup');
  assert.equal(planDockAppAction('steamlink', { installed: false }), 'setup');
  assert.equal(planDockAppAction('steam', { installed: true }), 'library');
  assert.equal(planDockAppAction('epic', { installed: true }), 'library');
});

test('resetFixMatchMetadata purges stale description and metadata on re-match', () => {
  const prev = {
    description: 'Old wrong game description',
    genres: ['Horror'],
    releaseDate: '2018',
    developers: ['Old Studio'],
    infoChecked: true,
    sgdbId: 111,
  };
  const updated = resetFixMatchMetadata(prev, {
    title: 'Hades II',
    sgdbId: 5297303,
    description: 'Battle beyond the Underworld using dark sorcery.',
    genres: ['Action', 'Roguelike'],
  });
  assert.equal(updated.description, 'Battle beyond the Underworld using dark sorcery.');
  assert.deepEqual(updated.genres, ['Action', 'Roguelike']);
  assert.equal(updated.releaseDate, undefined);
  assert.equal(updated.developers, undefined);
  assert.equal(updated.infoChecked, true);

  // Even without a freshly fetched description, old description MUST be stripped
  const stripped = resetFixMatchMetadata(prev, { title: 'Custom App', sgdbId: 999 });
  assert.equal(stripped.description, undefined);
  assert.equal(stripped.infoChecked, undefined);
});

test('reconcileAtomicMouseState clears manual, paddleToggle, and backendActive when turned OFF', () => {
  const active = { manual: true, paddleToggle: true, backendActive: true };
  assert.deepEqual(reconcileAtomicMouseState(active, { active: false }), {
    manual: false,
    paddleToggle: false,
    backendActive: false,
  });
  assert.deepEqual(
    reconcileAtomicMouseState({ manual: false, paddleToggle: false, backendActive: false }, { active: true, source: 'manual' }),
    { manual: true, paddleToggle: false, backendActive: true },
  );
});

test('shouldDebounceGuideToggle blocks duplicate Guide close events within 650ms', () => {
  assert.equal(shouldDebounceGuideToggle(1000, 1120, 650), true);
  assert.equal(shouldDebounceGuideToggle(1000, 1649, 650), true);
  assert.equal(shouldDebounceGuideToggle(1000, 1650, 650), false);
  assert.equal(shouldDebounceGuideToggle(0, 100, 650), false);
});

test('isSteamManifestInstalled accepts bit 4 OR non-zero SizeOnDisk with existing folder', () => {
  assert.equal(isSteamManifestInstalled(4, 0, false), true);
  assert.equal(isSteamManifestInstalled(6, 5_000_000_000, true), true);
  assert.equal(isSteamManifestInstalled(2, 12_000_000_000, true), true);
  assert.equal(isSteamManifestInstalled(2, 12_000_000_000, false), false);
  assert.equal(isSteamManifestInstalled(0, 0, true), false);
});

test('navigateGuideGridStep locks Left/Right inside Quick Controls row and never jumps to 5x3 header', () => {
  assert.equal(navigateGuideGridStep(0, 12, 4, 'left'), 0);
  assert.equal(navigateGuideGridStep(3, 12, 4, 'right'), 3);
  assert.equal(navigateGuideGridStep(1, 12, 4, 'right'), 2);
  assert.equal(navigateGuideGridStep(1, 12, 4, 'up'), 'exit-up');
  assert.equal(navigateGuideGridStep(5, 12, 4, 'up'), 1);
  assert.equal(navigateGuideGridStep(9, 12, 4, 'down'), 'exit-down');
});

test('shouldVirtualCursorMove stops immediately when Mouse Mode is turned OFF', () => {
  assert.equal(shouldVirtualCursorMove({ bpMouseActive: false, sessionActive: false, bridgeMode: 'off', guideOpen: false }), false);
  assert.equal(shouldVirtualCursorMove({ bpMouseActive: false, sessionActive: true, bridgeMode: 'off', guideOpen: false }), false);
  assert.equal(shouldVirtualCursorMove({ bpMouseActive: true, sessionActive: false, bridgeMode: 'off', guideOpen: false }), true);
  assert.equal(shouldVirtualCursorMove({ bpMouseActive: false, sessionActive: true, bridgeMode: 'hybrid', guideOpen: false }), true);
  assert.equal(shouldVirtualCursorMove({ bpMouseActive: false, sessionActive: true, bridgeMode: 'hybrid', guideOpen: true }), false);
});

test('isHorizontalRowAligned prevents Left/Right from jumping to elements on another vertical row', () => {
  const tileRow0 = { top: 150, bottom: 222, height: 72 };
  const btn5x3Above = { top: 108, bottom: 136, height: 28 };
  const tileRow0Right = { top: 150, bottom: 222, height: 72 };
  assert.equal(isHorizontalRowAligned(tileRow0, btn5x3Above), false);
  assert.equal(isHorizontalRowAligned(tileRow0, tileRow0Right), true);
});

test('resolveCloudLaunchConfig gives Amazon Luna native Gamepad API pass-through and Flatpak udev/input/profile access', () => {
  const lunaFlatpak = resolveCloudLaunchConfig('luna-hub', true, '/home/user/.config/couch-launcher/cloud-profile-luna');
  assert.equal(lunaFlatpak.bridgeMode, 'off');
  assert.equal(lunaFlatpak.needsWindowsChromeUa, true);
  assert.ok(lunaFlatpak.flatpakArgs.includes('--device=all'));
  assert.ok(lunaFlatpak.flatpakArgs.includes('--filesystem=/run/udev:ro'));
  assert.ok(lunaFlatpak.flatpakArgs.includes('--filesystem=/dev/input:ro'));
  assert.ok(lunaFlatpak.flatpakArgs.includes('--filesystem=/home/user/.config/couch-launcher/cloud-profile-luna:create'));
  assert.ok(lunaFlatpak.disableFeatures.includes('AndroidUnknownGamepadExtraAxes'));
});

test('isDirectDockStoreReady matches backend clientDetected and greenlightDetected flags', () => {
  assert.equal(isDirectDockStoreReady('steamlink', { clientDetected: true }), true);
  assert.equal(isDirectDockStoreReady('steamlink', { clientDetected: false }), false);
  assert.equal(isDirectDockStoreReady('psremote', { clientDetected: true }), true);
  assert.equal(isDirectDockStoreReady('xboxgp', { greenlightDetected: true }), true);
  assert.equal(isDirectDockStoreReady('luna', {}), true);
});

test('isPhantomLinuxGamepad filters DualSense/Steam Deck IMU & Touchpad nodes that break Luna controller readiness', () => {
  assert.equal(isPhantomLinuxGamepad({ id: 'Sony Interactive Entertainment DualSense Wireless Controller Motion Sensors', mapping: '', buttons: [] }), true);
  assert.equal(isPhantomLinuxGamepad({ id: 'Sony Interactive Entertainment DualSense Wireless Controller Touchpad', mapping: '', buttons: [{}] }), true);
  assert.equal(isPhantomLinuxGamepad({ id: 'Microsoft X-Box 360 pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)', mapping: 'standard', buttons: new Array(17).fill({}) }), false);
  assert.equal(isPhantomLinuxGamepad({ id: '8BitDo Ultimate Wireless Controller', mapping: '', buttons: new Array(16).fill({}) }), false);
});

test('parseStorefrontOAuthCode extracts GOG, Epic, and Amazon authorization codes from redirect URLs, JSON, or raw tokens', () => {
  assert.equal(
    parseStorefrontOAuthCode('gog', 'https://embed.gog.com/on_login_success?origin=client&code=gog_abc123_token'),
    'gog_abc123_token',
  );
  assert.equal(
    parseStorefrontOAuthCode('epic', '{"redirectUrl":"https://localhost/launcher/authorized?code=abc","authorizationCode":"epic_9988776655"}'),
    'epic_9988776655',
  );
  assert.equal(
    parseStorefrontOAuthCode('amazon', 'https://www.amazon.com/?openid.oa2.authorization_code=amz_code_777&openid.ns=http://specs.openid.net/auth/2.0'),
    'amz_code_777',
  );
  assert.equal(parseStorefrontOAuthCode('gog', 'raw_token_value_1234'), 'raw_token_value_1234');
});

test('normalizeGogArtworkUrl converts horizontal 256px tiles to portrait 2:3 GOG covers while preserving fallback and non-GOG art', () => {
  const base = '//images.gog-statics.com/abcdef123456';
  assert.equal(
    normalizeGogArtworkUrl(base, 'grid'),
    'https://images.gog-statics.com/abcdef123456_product_card_v2_mobile_slider_639.jpg',
  );
  assert.equal(
    normalizeGogArtworkUrl('https://images.gog-statics.com/abcdef123456_product_tile_256.jpg', 'grid'),
    'https://images.gog-statics.com/abcdef123456_product_card_v2_mobile_slider_639.jpg',
  );
  assert.equal(
    normalizeGogArtworkUrl('https://images.gog-statics.com/abcdef123456_product_tile_256.jpg', 'gridFallback'),
    'https://images.gog-statics.com/abcdef123456_product_tile_256.jpg',
  );
  assert.equal(
    normalizeGogArtworkUrl('https://cdn2.steamgriddb.com/thumb/999.png', 'grid'),
    'https://cdn2.steamgriddb.com/thumb/999.png',
  );
});

test('planGogLaunch blocks uninstalled games, prefers direct local or --no-gui Heroic/gogdl, and never blindly calls xdg-open heroic://', () => {
  const blocked = planGogLaunch({ installed: false, storeApp: '123456' }, { heroicArgv: ['heroic'] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.mode, 'not-installed');

  const local = planGogLaunch(
    { installed: true, storeApp: '123456', localExecPath: '/home/deck/GOG Games/Cyberpunk/start.sh' },
    { heroicArgv: ['heroic'] },
  );
  assert.equal(local.ok, true);
  assert.equal(local.mode, 'local');

  const heroic = planGogLaunch({ installed: true, storeApp: '123456' }, { heroicArgv: ['flatpak', 'run', 'com.heroicgameslauncher.hgl'] });
  assert.equal(heroic.ok, true);
  assert.equal(heroic.mode, 'heroic');
  assert.ok(heroic.argv.includes('--no-gui'));
  assert.ok(!heroic.argv.some((a) => a.startsWith('heroic://')));

  const missing = planGogLaunch({ installed: true, storeApp: '123456' }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.mode, 'missing-runner');
});

test('buildLunaWindowsSpoofPayload supplies Windows Client Hints and Win32 platform for Amazon Luna', () => {
  const payload = buildLunaWindowsSpoofPayload();
  assert.equal(payload.platform, 'Win32');
  assert.equal(payload.userAgentMetadata.platform, 'Windows');
  assert.equal(payload.userAgentMetadata.architecture, 'x86');
  assert.equal(payload.userAgentMetadata.bitness, '64');
  assert.match(payload.userAgent, /Windows NT 10\.0; Win64; x64/);
});

test('canUninstallAnyItem supports all installed desktop apps, Flatpaks, Snaps, AppImages, games, and web shortcuts', () => {
  assert.equal(canUninstallAnyItem({ installed: true }), true);
  assert.equal(canUninstallAnyItem({ installed: false }), false);
  assert.equal(canUninstallAnyItem(null), false);
  assert.equal(getUninstallActionLabel({ runner: 'flatpak', flatpakId: 'net.pcsx2.PCSX2' }), 'Uninstall');
  assert.equal(getUninstallActionLabel({ runner: 'webapp', launchUrl: 'https://youtube.com' }), 'Remove');
});

test('matchesStorefrontSource strictly isolates Amazon Games from Amazon Luna', () => {
  assert.equal(matchesStorefrontSource('amazon', 'Amazon Games'), true);
  assert.equal(matchesStorefrontSource('amazon', 'Amazon'), true);
  assert.equal(matchesStorefrontSource('amazon', 'Amazon Luna'), false);
  assert.equal(matchesStorefrontSource('luna', 'Amazon Luna'), true);
  assert.equal(matchesStorefrontSource('luna', 'Amazon Games'), false);
});

test('buildMangoHudInvocation injects MangoHud for both games and Flatpak/native apps, skipping Chromium webapps', () => {
  const flatpakRes = buildMangoHudInvocation(
    'app',
    ['flatpak', 'run', 'io.github.streetpea.Chiaki4deck'],
    { enabled: true, mangohud: true, position: 'top-left', level: 'detailed' },
  );
  assert.equal(flatpakRes.env.MANGOHUD, '1');
  assert.ok(flatpakRes.argv.includes('--env=MANGOHUD=1'));
  assert.equal(flatpakRes.argv[2], '--env=MANGOHUD=1');

  const nativeAppRes = buildMangoHudInvocation(
    'app',
    ['/usr/bin/dolphin-emu'],
    { enabled: true, mangohud: true, position: 'top-right', level: 'compact' },
    { mangohudBin: '/usr/bin/mangohud' },
  );
  assert.equal(nativeAppRes.argv[0], '/usr/bin/mangohud');

  const webRes = buildMangoHudInvocation(
    'app',
    ['chromium', '--app=https://luna.amazon.com'],
    { enabled: true, mangohud: true },
    { isWebapp: true },
  );
  assert.deepEqual(webRes.env, {});
});

test('matchesGamepadButton accepts both raw kernel button numbers and W3C JSIOCGBTNMAP indices', () => {
  const guideSet = new Set([10, 12, 16]);
  // DualSense over hid-playstation where raw BTN_MODE is 8 or 13, mapped to W3C index 16
  assert.equal(matchesGamepadButton(13, 16, guideSet), true);
  assert.equal(matchesGamepadButton(10, 99, guideSet), true);
  assert.equal(matchesGamepadButton(0, 0, guideSet), false);
});

