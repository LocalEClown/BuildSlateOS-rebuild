export type HudPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type HudDensity = 'fps' | 'compact' | 'detailed';

export const VALID_HUD_POSITIONS: readonly HudPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export const VALID_HUD_DENSITIES: readonly HudDensity[] = ['fps', 'compact', 'detailed'];

/**
 * Normalizes incoming per-app volume values (either 0.0-1.5 float ratio or 0-150 integer percent)
 * into a consistent { ratio, percent } pair so lowering by 5% never collapses to 1% or mutes.
 */
export function normalizeAppAudioVolume(raw: unknown): { ratio: number; percent: number } | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(0, num);
  const pct = clamped <= 1.5 ? Math.round(clamped * 100) : Math.round(clamped);
  const safePct = Math.max(0, Math.min(150, pct));
  return {
    percent: safePct,
    ratio: Math.round((safePct / 100) * 100) / 100,
  };
}

export type CanonicalPowerAction =
  | 'minimize'
  | 'restart'
  | 'exit'
  | 'shutdown'
  | 'reboot'
  | 'hibernate';

export function resolvePowerAction(rawAction: unknown): CanonicalPowerAction | null {
  const act = String(rawAction || '').trim().toLowerCase();
  const map: Record<string, CanonicalPowerAction> = {
    minimize: 'minimize',
    minimize_launcher: 'minimize',
    restart: 'restart',
    restart_launcher: 'restart',
    exit: 'exit',
    exit_launcher: 'exit',
    quit: 'exit',
    shutdown: 'shutdown',
    reboot: 'reboot',
    hibernate: 'hibernate',
  };
  return map[act] ?? null;
}

export interface NormalizedHudConfig {
  enabled: boolean;
  mangohud: boolean;
  position: HudPosition;
  level: HudDensity;
}

export function normalizeHudConfig(raw: Record<string, unknown> | null | undefined): NormalizedHudConfig {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rawPos = String(input.position || 'top-right').trim().toLowerCase();
  const position: HudPosition = (VALID_HUD_POSITIONS as readonly string[]).includes(rawPos)
    ? (rawPos as HudPosition)
    : 'top-right';
  const rawLvl = String(input.level || 'compact').trim().toLowerCase();
  const mappedLvl = rawLvl === 'minimal' ? 'fps' : rawLvl;
  const level: HudDensity = (VALID_HUD_DENSITIES as readonly string[]).includes(mappedLvl)
    ? (mappedLvl as HudDensity)
    : 'compact';
  return {
    enabled: Boolean(input.enabled),
    mangohud: input.mangohud !== false,
    position,
    level,
  };
}

export function getMangoHudConfigString(cfg: NormalizedHudConfig): string {
  const levelMap: Record<HudDensity, string> = {
    fps: '1',
    compact: '2',
    detailed: '3',
  };
  return `preset=${levelMap[cfg.level]},position=${cfg.position}`;
}

/**
 * Scans mono/interleaved PCM float samples (-1..1) and returns the timestamp (in seconds)
 * where audio energy rises above the silence threshold (default ~-42 dB -> 0.008 RMS).
 */
export function detectLeadingSilenceSeconds(
  samples: Float32Array,
  sampleRate: number,
  thresholdRms = 0.008,
  maxScanSec = 20,
): number {
  if (!samples || !samples.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  const windowSamples = Math.max(64, Math.floor(sampleRate * 0.05)); // 50ms windows
  const maxSamples = Math.min(samples.length, Math.floor(sampleRate * maxScanSec));
  for (let offset = 0; offset + windowSamples <= maxSamples; offset += windowSamples) {
    let sumSq = 0;
    for (let i = 0; i < windowSamples; i++) {
      const s = samples[offset + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / windowSamples);
    if (rms >= thresholdRms) {
      const rawSec = offset / sampleRate;
      const trimmed = Math.max(0, rawSec - 0.05);
      return Math.round(trimmed * 10) / 10;
    }
  }
  return 0;
}

export function computeEffectiveTrimStart(
  manualTrimSec: number,
  autoTrimEnabled: boolean,
  autoDetectedSec: number,
): number {
  const manual = Number.isFinite(manualTrimSec) ? Math.max(0, Math.min(30, manualTrimSec)) : 0;
  if (manual > 0) return Math.round(manual * 10) / 10;
  if (!autoTrimEnabled) return 0;
  const autoSec = Number.isFinite(autoDetectedSec) ? Math.max(0, Math.min(20, autoDetectedSec)) : 0;
  return Math.round(autoSec * 10) / 10;
}

export function sanitizeRegistryItemId(rawId: string): string {
  const clean = String(rawId || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean ? `registry-${clean}` : 'registry-app';
}

export interface StorefrontActionPlan {
  action: 'launch_webapp' | 'install_steam_uri' | 'install_nile' | 'install_flatpak' | 'install_heroic' | 'unsupported';
  target: string;
}

export function resolveStorefrontAction(item: {
  id?: string;
  runner?: string;
  appid?: number;
  storeApp?: string;
  launchUrl?: string;
  installUri?: string;
}): StorefrontActionPlan {
  const runner = String(item.runner || '').trim().toLowerCase();
  const launchUrl = String(item.launchUrl || '').trim();
  const installUri = String(item.installUri || '').trim();
  const appid = Number(item.appid || 0);
  const storeApp = String(item.storeApp || '').trim();

  if (runner === 'webapp' || (launchUrl && /^https?:\/\//i.test(launchUrl))) {
    return { action: 'launch_webapp', target: launchUrl || 'https://luna.amazon.com' };
  }
  if ((runner === 'steam' || (!runner && appid > 0)) && appid > 0) {
    return { action: 'install_steam_uri', target: `steam://install/${appid}` };
  }
  if ((runner === 'nile' || runner === 'heroic-amazon') && storeApp) {
    return { action: 'install_nile', target: storeApp };
  }
  if (installUri.startsWith('flatpak:')) {
    return { action: 'install_flatpak', target: installUri.slice('flatpak:'.length) };
  }
  if ((runner === 'heroic-gog' || runner === 'heroic-epic') && storeApp) {
    return { action: 'install_heroic', target: `heroic://install/${storeApp}` };
  }
  return { action: 'unsupported', target: '' };
}

const PROTECTED_SYSTEM_PROCESS_NAMES = new Set([
  'systemd',
  'init',
  'plasmashell',
  'kwin_wayland',
  'kwin_x11',
  'kwin',
  'kded5',
  'kded6',
  'ksmserver',
  'startplasma-wayland',
  'startplasma-x11',
  'gnome-shell',
  'mutter',
  'wayfire',
  'hyprland',
  'sway',
  'xorg',
  'xwayland',
  'sddm',
  'gdm',
  'lightdm',
  'dbus-daemon',
  'dbus-broker',
  'pipewire',
  'pipewire-pulse',
  'wireplumber',
  'pulseaudio',
  'polkitd',
  'polkit-kde-authentication-agent-1',
  'xdg-desktop-portal',
  'xdg-desktop-portal-kde',
  'xdg-desktop-portal-gtk',
  'kglobalacceld',
  'kactivitymanagerd',
  'baloo_file',
]);

/**
 * Returns true if a process is a critical desktop/session/compositor/launcher daemon
 * that MUST NEVER be shown in Running Tasks or terminated by the user.
 */
export function isProtectedSystemProcess(
  comm: string,
  exe: string,
  pid: number,
  myPid: number,
  protectedPids?: ReadonlySet<number>,
): boolean {
  if (!Number.isFinite(pid) || pid <= 1) return true;
  if (pid === myPid) return true;
  if (protectedPids && protectedPids.has(pid)) return true;
  const c = String(comm || '').trim().toLowerCase();
  const base = String(exe || '').split('/').pop()?.trim().toLowerCase() || '';
  if (PROTECTED_SYSTEM_PROCESS_NAMES.has(c) || PROTECTED_SYSTEM_PROCESS_NAMES.has(base)) {
    return true;
  }
  if (
    c.startsWith('kwin') ||
    c.startsWith('plasma') ||
    c.startsWith('systemd') ||
    c.startsWith('xdg-desktop-portal') ||
    base.startsWith('kwin') ||
    base.startsWith('plasma')
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether a Steam appmanifest_*.acf represents a completed install
 * so downloads never stall permanently at 99%.
 */
export function isSteamAcfInstallDone(
  flags: number,
  bytesDownloaded: number,
  bytesToDownload: number,
  bytesStaged: number,
  bytesToStage: number,
): boolean {
  const f = Number(flags) || 0;
  const bDl = Number(bytesDownloaded) || 0;
  const bTot = Number(bytesToDownload) || 0;
  const bSt = Number(bytesStaged) || 0;
  const bStTot = Number(bytesToStage) || 0;
  const activeBits = 1024 | 256 | 512; // Downloading | Preallocating | Staging
  if (f === 4) return true;
  if ((f & 4) !== 0 && (f & activeBits) === 0) return true;
  if (bTot > 0 && bDl >= bTot && (bStTot <= 0 || bSt >= bStTot) && (f & activeBits) === 0) {
    return true;
  }
  return false;
}

const SYSTEM_AUDIO_STREAM_DENY = new Set([
  'plasmashell',
  'plasma',
  'kwin',
  'kwin_wayland',
  'kwin_x11',
  'pipewire',
  'wireplumber',
  'xdg-desktop-portal',
  'xdg-desktop-portal-kde',
  'speech-dispatcher',
  'speech-dispatcher-dummy',
  'libcanberra',
  'system settings',
  'notification',
]);

const FRIENDLY_AUDIO_APP_NAMES: Record<string, string> = {
  firefox: 'Firefox',
  'firefox-esr': 'Firefox',
  chrome: 'Google Chrome',
  chromium: 'Chromium',
  'chromium-browser': 'Chromium',
  brave: 'Brave Browser',
  'brave-browser': 'Brave Browser',
  discord: 'Discord',
  vesktop: 'Vesktop',
  spotify: 'Spotify',
  easyeffects: 'Easy Effects',
  'easy effects': 'Easy Effects',
  vlc: 'VLC Media Player',
  mpv: 'MPV Player',
  steam: 'Steam',
  steamwebhelper: 'Steam',
  obs: 'OBS Studio',
  'chiaki-ng': 'Chiaki-ng (PS Remote Play)',
  chiaki: 'Chiaki (PS Remote Play)',
  greenlight: 'Greenlight (Xbox)',
  moonlight: 'Moonlight',
  retroarch: 'RetroArch',
  dolphin: 'Dolphin',
  'dolphin-emu': 'Dolphin Emulator',
  pcsx2: 'PCSX2',
  rpcs3: 'RPCS3',
  wine64: 'Windows Game (Wine)',
  'wine64-preloader': 'Windows Game (Proton)',
};

export interface RawAudioStream {
  id: string;
  name: string;
  binary?: string;
  comm?: string;
  iconName?: string;
  nodeName?: string;
  mediaRole?: string;
  mediaName?: string;
  pid?: number;
  volume: number;
  muted?: boolean;
}

export interface FormattedAudioStream {
  id: string;
  appKey: string;
  name: string;
  rawName: string;
  volume: number;
  muted: boolean;
}

export function filterAndFormatAudioStreams(
  streams: readonly RawAudioStream[],
  aliases: Record<string, string> = {},
): FormattedAudioStream[] {
  const seenKeys = new Set<string>();
  const out: FormattedAudioStream[] = [];
  for (const s of streams || []) {
    const rawName = String(s.name || '').trim();
    const bin = String(s.binary || '').split('/').pop()?.trim().toLowerCase() || '';
    const comm = String(s.comm || '').trim().toLowerCase();
    const iconName = String(s.iconName || '').trim().toLowerCase();
    const nodeName = String(s.nodeName || '').trim().toLowerCase();
    const mediaRole = String(s.mediaRole || '').trim().toLowerCase();
    const mediaName = String(s.mediaName || '').trim().toLowerCase();
    const lowName = rawName.toLowerCase();
    const blob = `${lowName} ${bin} ${comm} ${iconName} ${nodeName} ${mediaName}`;
    if (
      mediaRole === 'event' ||
      mediaRole === 'notification' ||
      mediaRole === 'test' ||
      SYSTEM_AUDIO_STREAM_DENY.has(lowName) ||
      SYSTEM_AUDIO_STREAM_DENY.has(bin) ||
      SYSTEM_AUDIO_STREAM_DENY.has(comm) ||
      blob.includes('plasmashell') ||
      blob.includes('plasma-pa') ||
      blob.includes('plasma pa') ||
      blob.includes('libcanberra') ||
      blob.includes('notification sounds') ||
      blob.includes('system sounds') ||
      lowName === 'plasma' ||
      comm === 'plasmashell'
    ) {
      continue;
    }
    const appKey = (bin || comm || lowName || String(s.id)).replace(/[^a-z0-9._-]+/g, '-');
    if (seenKeys.has(appKey)) continue;
    seenKeys.add(appKey);
    const customAlias = aliases[appKey] || aliases[lowName];
    const friendly =
      (customAlias && customAlias.trim()) ||
      FRIENDLY_AUDIO_APP_NAMES[bin] ||
      FRIENDLY_AUDIO_APP_NAMES[comm] ||
      FRIENDLY_AUDIO_APP_NAMES[lowName] ||
      (rawName ? rawName.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : 'Application');
    out.push({
      id: String(s.id),
      appKey,
      name: friendly,
      rawName: rawName || bin || String(s.id),
      volume: Math.max(0, Math.min(150, Math.round(Number(s.volume) || 0))),
      muted: Boolean(s.muted),
    });
  }
  return out;
}

export interface QueueItemLike {
  id: string;
  [k: string]: unknown;
}

export function reorderDownloadQueue<T extends QueueItemLike>(
  queue: readonly T[],
  id: string,
  direction: 'up' | 'down' | 'top' | 'remove',
): T[] {
  const arr = queue.slice();
  const idx = arr.findIndex((x) => x.id === id);
  if (idx < 0) return arr;
  if (direction === 'remove') {
    arr.splice(idx, 1);
    return arr;
  }
  if (direction === 'top') {
    if (idx === 0) return arr;
    const [item] = arr.splice(idx, 1);
    arr.unshift(item);
    return arr;
  }
  if (direction === 'up' && idx > 0) {
    const tmp = arr[idx - 1];
    arr[idx - 1] = arr[idx];
    arr[idx] = tmp;
    return arr;
  }
  if (direction === 'down' && idx < arr.length - 1) {
    const tmp = arr[idx + 1];
    arr[idx + 1] = arr[idx];
    arr[idx] = tmp;
    return arr;
  }
  return arr;
}

export function resolveProtonLabel(tool: {
  id?: string;
  name?: string;
  label?: string;
  source?: string;
}): string {
  const title = String(tool.name || tool.label || tool.id || 'Proton').trim();
  const src = String(tool.source || '').trim();
  return src ? `${title} (${src})` : title;
}

export interface NormalizedDownloadProgress {
  bytesDownloaded: number;
  bytesToDownload: number;
  progress: number;
}

/**
 * Guarantees downloaded bytes never exceed total bytes (e.g. prevents 367 MB / 100 MB display)
 * and keeps progress cleanly bounded to 0-99 while running, or 100 when done.
 */
export function normalizeDownloadProgress(
  bytesDownloaded: number,
  bytesToDownload: number,
  rawPct = 0,
  done = false,
  bytesStagedTotal = 0,
): NormalizedDownloadProgress {
  let dl = Math.max(0, Math.floor(Number(bytesDownloaded) || 0));
  let tot = Math.max(0, Math.floor(Number(bytesToDownload) || 0));
  const stTot = Math.max(0, Math.floor(Number(bytesStagedTotal) || 0));

  if (done) {
    const finalTot = Math.max(tot, dl, stTot);
    return { bytesDownloaded: finalTot, bytesToDownload: finalTot, progress: 100 };
  }

  if (tot > 0 && dl > tot) {
    if (stTot >= dl) {
      tot = stTot;
    } else {
      dl = tot;
    }
  }

  let pct = Math.max(0, Math.min(99, Math.round(Number(rawPct) || 0)));
  if (tot > 0) {
    pct = Math.max(dl > 0 ? 1 : 0, Math.min(99, Math.round((dl / tot) * 100)));
  }

  return { bytesDownloaded: dl, bytesToDownload: tot, progress: pct };
}

export function needsSteamSilentConfig(vdfText: string): boolean {
  const txt = String(vdfText || '');
  if (!txt.trim()) return false;
  const bpStartup = /"StartupMode"\s*"1"/i.test(txt) || /"BigPictureInForeground"\s*"1"/i.test(txt);
  const startMinOff = /"StartMinimized"\s*"0"/i.test(txt);
  const hasStartMin = /"StartMinimized"\s*"1"/i.test(txt);
  return bpStartup || startMinOff || !hasStartMin;
}

export function patchSteamVdfSilentConfig(vdfText: string): { text: string; changed: boolean } {
  let out = String(vdfText || '');
  const orig = out;
  out = out.replace(/("StartupMode"\s*)"1"/gi, '$1"0"');
  out = out.replace(/("BigPictureInForeground"\s*)"1"/gi, '$1"0"');
  if (/"StartMinimized"\s*"[^"]*"/i.test(out)) {
    out = out.replace(/("StartMinimized"\s*)"[^"]*"/gi, '$1"1"');
  } else if (/"Steam"\s*\{/i.test(out)) {
    out = out.replace(/("Steam"\s*\{)/i, '$1\n\t\t"StartMinimized"\t\t"1"');
  }
  return { text: out, changed: out !== orig };
}

export interface UninstallPlan {
  removePaths: string[];
  keepPaths: string[];
}

export function planSteamUninstallPaths(
  libraryRoot: string,
  appid: number,
  installDir: string,
  deleteSavesAndProton: boolean,
): UninstallPlan {
  const cleanLib = String(libraryRoot || '').replace(/\/+$/, '');
  const safeDir = String(installDir || '').trim();
  const aid = Math.floor(Number(appid) || 0);
  if (!cleanLib || aid <= 0) return { removePaths: [], keepPaths: [] };

  const sa = `${cleanLib}/steamapps`;
  const removePaths: string[] = [
    `${sa}/appmanifest_${aid}.acf`,
    `${sa}/downloading/${aid}`,
    `${sa}/temp/${aid}`,
  ];
  if (safeDir && !safeDir.includes('/') && !safeDir.includes('\\') && safeDir !== '.' && safeDir !== '..') {
    removePaths.push(`${sa}/common/${safeDir}`);
  }

  const saveAndProtonPaths = [
    `${sa}/compatdata/${aid}`,
    `${sa}/shadercache/${aid}`,
  ];
  if (deleteSavesAndProton) {
    removePaths.push(...saveAndProtonPaths);
    return { removePaths, keepPaths: [] };
  }
  return { removePaths, keepPaths: saveAndProtonPaths };
}

export function nextPatchVersion(currentVersion: string): string {
  const m = String(currentVersion || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return '0.5.4';
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]) + 1;
  return `${major}.${minor}.${patch}`;
}

/**
 * Always emits explicit --user or --system scope for `flatpak install` so Flathub
 * never fails with "no remote chosen to resolve flathub, which exists in multiple installations".
 */
export function resolveFlatpakInstallArgs(
  flatpakId: string,
  remotes: { hasUserFlathub: boolean; hasSystemFlathub: boolean },
): string[] {
  const fid = String(flatpakId || '').trim();
  if (!fid) return [];
  if (remotes.hasUserFlathub) {
    return ['flatpak', 'install', '--user', '-y', '--noninteractive', 'flathub', fid];
  }
  if (remotes.hasSystemFlathub) {
    return ['flatpak', 'install', '--system', '-y', '--noninteractive', 'flathub', fid];
  }
  return ['flatpak', 'install', '--user', '-y', '--noninteractive', 'flathub', fid];
}

export interface DuplicateDetectCandidate {
  id?: string;
  title?: string;
  flatpakId?: string;
  binaryNames?: string[];
  aliases?: string[];
}

export interface InstalledAppLike {
  id: string;
  title: string;
  exec?: string;
  flatpakId?: string;
  runner?: string;
}

function normalizeMatchToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\.(appimage|desktop|sh|exe)$/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Detects if a catalog/Discover app is already installed locally as an AppImage,
 * native binary, .desktop entry, or Flatpak (e.g. ES-DE.AppImage vs Flathub ES-DE).
 */
export function detectDuplicateInstalledApp(
  entry: DuplicateDetectCandidate,
  installedItems: readonly InstalledAppLike[],
): InstalledAppLike | null {
  if (!entry || !Array.isArray(installedItems) || !installedItems.length) return null;
  const entryFid = String(entry.flatpakId || '').trim().toLowerCase();
  const entryTokens = new Set<string>();
  const addTok = (v?: string) => {
    const t = normalizeMatchToken(v || '');
    if (t.length >= 3) entryTokens.add(t);
  };
  addTok(entry.title);
  for (const a of entry.aliases || []) addTok(a);
  for (const b of entry.binaryNames || []) addTok(b);
  if (entryFid) {
    const lastSeg = entryFid.split('.').pop() || '';
    addTok(lastSeg);
  }

  for (const item of installedItems) {
    const itemFid = String(item.flatpakId || '').trim().toLowerCase();
    if (entryFid && itemFid && entryFid === itemFid) return item;

    const itemExec = String(item.exec || '').trim();
    const execBase = itemExec.split(/[\s/]+/).pop() || '';
    const itemTitleTok = normalizeMatchToken(item.title);
    const itemExecTok = normalizeMatchToken(execBase);

    if (itemTitleTok && entryTokens.has(itemTitleTok)) return item;
    if (itemExecTok && entryTokens.has(itemExecTok)) return item;
    for (const tok of entryTokens) {
      if (tok.length >= 4 && itemExecTok && (itemExecTok.includes(tok) || tok.includes(itemExecTok))) {
        return item;
      }
      if (tok.length >= 6 && itemTitleTok && (itemTitleTok.includes(tok) || tok.includes(itemTitleTok))) {
        return item;
      }
    }
  }
  return null;
}

export const DIRECT_APP_STORES = new Set(['psremote', 'xboxgp', 'luna', 'steamlink']);

export type DockAppAction = 'launch' | 'setup' | 'library';

/**
 * Direct-launch streaming Dock icons:
 * - A/Click launches immediately when ready, or opens Setup when missing/unpaired.
 * - Y (forceSetup=true) always opens Setup.
 * - Full storefronts (steam/gog/epic/amazon) open their library view.
 */
export function planDockAppAction(
  storeKey: string,
  status: { installed?: boolean; ready?: boolean; paired?: boolean } | null | undefined,
  opts?: { forceSetup?: boolean },
): DockAppAction {
  const key = String(storeKey || '').trim().toLowerCase();
  if (!DIRECT_APP_STORES.has(key)) return 'library';
  if (opts && opts.forceSetup) return 'setup';
  const st = status || {};
  if (key === 'luna') {
    return st.ready !== false ? 'launch' : 'setup';
  }
  if (st.ready || st.installed) return 'launch';
  return 'setup';
}

export interface MetaCacheLike {
  description?: string;
  genres?: string[];
  releaseDate?: string;
  developers?: string[];
  infoChecked?: boolean;
  sgdbChecked?: boolean;
  sgdbId?: number;
  title?: string;
  [k: string]: unknown;
}

/**
 * Purges stale description/metadata fields when Fix Match switches an item to a new title
 * so old descriptions never linger after re-matching.
 */
export function resetFixMatchMetadata(
  prevMeta: MetaCacheLike | null | undefined,
  nextMatch: {
    title?: string;
    sgdbId?: number;
    description?: string;
    genres?: string[];
    releaseDate?: string;
    developers?: string[];
  },
): MetaCacheLike {
  const next: MetaCacheLike = { ...(prevMeta || {}) };
  delete next.description;
  delete next.genres;
  delete next.releaseDate;
  delete next.developers;
  delete next.infoChecked;
  next.sgdbChecked = true;
  if (nextMatch.sgdbId) next.sgdbId = nextMatch.sgdbId;
  if (nextMatch.title) next.title = nextMatch.title;
  if (typeof nextMatch.description === 'string' && nextMatch.description.trim()) {
    next.description = nextMatch.description.trim();
    next.infoChecked = true;
  }
  if (Array.isArray(nextMatch.genres) && nextMatch.genres.length) {
    next.genres = nextMatch.genres;
  }
  if (typeof nextMatch.releaseDate === 'string' && nextMatch.releaseDate.trim()) {
    next.releaseDate = nextMatch.releaseDate.trim();
  }
  if (Array.isArray(nextMatch.developers) && nextMatch.developers.length) {
    next.developers = nextMatch.developers;
  }
  return next;
}

export interface AtomicMouseState {
  manual: boolean;
  paddleToggle: boolean;
  backendActive: boolean;
}

/**
 * Synchronizes Virtual Mouse ON/OFF state atomically so turning OFF clears manual,
 * paddle toggle, and backend active flags together (never stuck ON).
 */
export function reconcileAtomicMouseState(
  state: AtomicMouseState,
  command: { active: boolean; source?: 'manual' | 'paddle' | 'backend' },
): AtomicMouseState {
  if (!command.active) {
    return { manual: false, paddleToggle: false, backendActive: false };
  }
  const src = command.source || 'manual';
  return {
    manual: src === 'manual' ? true : state.manual,
    paddleToggle: src === 'paddle' ? true : state.paddleToggle,
    backendActive: true,
  };
}

/**
 * Debounces Quick Guide toggle events across backend watcher + browser Gamepad API
 * so pressing Guide once never immediately toggles the Quick Guide Bar back closed.
 */
export function shouldDebounceGuideToggle(
  lastToggleMs: number,
  nowMs: number,
  windowMs = 650,
): boolean {
  if (!Number.isFinite(lastToggleMs) || lastToggleMs <= 0) return false;
  return nowMs - lastToggleMs < windowMs;
}

/**
 * Determines whether a Steam appmanifest represents an installed game,
 * accepting either StateFlags bit 4 OR SizeOnDisk > 0 with an existing install directory.
 */
export function isSteamManifestInstalled(
  stateFlags: number,
  sizeOnDisk: number,
  installDirExists: boolean,
): boolean {
  const f = Number(stateFlags) || 0;
  const sz = Number(sizeOnDisk) || 0;
  if ((f & 4) !== 0) return true;
  if (sz > 0 && installDirExists) return true;
  return false;
}

/**
 * Exact grid movement inside Quick Guide Bar's Quick Controls tile grid so Left/Right
 * never jumps up to the 4x3/5x3 header buttons.
 */
export function navigateGuideGridStep(
  curIndex: number,
  totalTiles: number,
  cols: number,
  dir: 'left' | 'right' | 'up' | 'down',
): number | 'exit-up' | 'exit-down' {
  if (totalTiles <= 0 || cols <= 0) return 'exit-up';
  const idx = Math.max(0, Math.min(totalTiles - 1, curIndex));
  const row = Math.floor(idx / cols);
  const col = idx % cols;
  if (dir === 'left') return col > 0 ? idx - 1 : idx;
  if (dir === 'right') return (col < cols - 1 && idx + 1 < totalTiles) ? idx + 1 : idx;
  if (dir === 'up') return row > 0 ? idx - cols : 'exit-up';
  if (dir === 'down') {
    const nextIdx = idx + cols;
    if (nextIdx < totalTiles) return nextIdx;
    const lastRow = Math.floor((totalTiles - 1) / cols);
    if (row < lastRow) return totalTiles - 1;
    return 'exit-down';
  }
  return idx;
}

/**
 * Virtual mouse cursor MUST ONLY move when explicit Mouse Mode is ON,
 * or when a launched desktop/non-gamepad session explicitly requests hybrid mode.
 * Never keeps cursor moving just because compositor window focus is unknown on Wayland.
 */
export function shouldVirtualCursorMove(opts: {
  bpMouseActive: boolean;
  sessionActive: boolean;
  bridgeMode: string;
  guideOpen: boolean;
}): boolean {
  if (opts.bpMouseActive) return true;
  if (opts.sessionActive && opts.bridgeMode === 'hybrid' && !opts.guideOpen) return true;
  return false;
}

/**
 * Horizontal spatial navigation requires actual vertical bounding-box overlap so
 * pressing Left/Right never hops vertically onto an adjacent header or toolbar row.
 */
export function isHorizontalRowAligned(
  cur: { top: number; bottom: number; height: number },
  cand: { top: number; bottom: number; height: number },
): boolean {
  const overlap = Math.min(cur.bottom, cand.bottom) - Math.max(cur.top, cand.top);
  if (overlap < 4) return false;
  const curCy = (cur.top + cur.bottom) / 2;
  const candCy = (cand.top + cand.bottom) / 2;
  const tol = Math.max(16, Math.min(cur.height, cand.height) * 0.55);
  return Math.abs(candCy - curCy) <= tol;
}

/**
 * Resolves native Gamepad API launch config for cloud gaming PWAs like Amazon Luna.
 */
export function resolveCloudLaunchConfig(itemId: string, isFlatpakBrowser: boolean, userDataDir = ''): {
  bridgeMode: 'off' | 'hybrid';
  needsWindowsChromeUa: boolean;
  flatpakArgs: string[];
  disableFeatures: string[];
} {
  const isLuna = String(itemId || '').toLowerCase().startsWith('luna');
  const flatpakArgs: string[] = [];
  if (isFlatpakBrowser) {
    flatpakArgs.push('--device=all', '--filesystem=/run/udev:ro', '--filesystem=/dev/input:ro');
    if (userDataDir) flatpakArgs.push(`--filesystem=${userDataDir}:create`);
  }
  return {
    bridgeMode: isLuna ? 'off' : 'hybrid',
    needsWindowsChromeUa: isLuna,
    flatpakArgs,
    disableFeatures: ['HardwareMediaKeyHandling', 'AndroidUnknownGamepadExtraAxes'],
  };
}

/**
 * Identifies Linux hid-playstation / hid-nintendo / IMU / Touchpad dummy input nodes
 * that appear in Chromium Gamepad API with empty mapping and cause Amazon Luna to report
 * "Your controller is not ready for gameplay".
 */
export function isPhantomLinuxGamepad(pad: {
  id?: string;
  mapping?: string;
  buttons?: ReadonlyArray<unknown>;
  axes?: ReadonlyArray<unknown>;
} | null | undefined): boolean {
  if (!pad) return true;
  const idStr = String(pad.id || '').toLowerCase();
  const btnLen = Array.isArray(pad.buttons) ? pad.buttons.length : 0;
  if (/motion\s*sensors|imu|accelerometer|gyro|touchpad|consumer\s*control|keyboard|mouse/.test(idStr)) {
    return true;
  }
  if (btnLen > 0 && btnLen < 10 && pad.mapping !== 'standard') {
    return true;
  }
  return false;
}

/**
 * Extracts clean OAuth authorization codes from full redirect URLs, Epic JSON payloads,
 * or raw pasted codes for GOG, Epic Games, and Amazon Games.
 */
export function parseStorefrontOAuthCode(
  store: 'gog' | 'epic' | 'amazon',
  rawInput: string,
): string {
  const txt = String(rawInput || '').trim();
  if (!txt) return '';
  if (txt.startsWith('{')) {
    try {
      const obj = JSON.parse(txt) as Record<string, unknown>;
      const cand = obj.authorizationCode ?? obj.code ?? '';
      if (typeof cand === 'string' && cand.trim()) return cand.trim();
    } catch {
      // Fall through to regex/URL matching
    }
  }
  if (/^https?:\/\//i.test(txt)) {
    try {
      const u = new URL(txt);
      const qCode = u.searchParams.get('code')
        || u.searchParams.get('authorizationCode')
        || u.searchParams.get('openid.oa2.authorization_code');
      if (qCode && qCode.trim()) return qCode.trim();
    } catch {
      // Fall through
    }
  }
  const m = txt.match(/(?:authorizationCode|openid\.oa2\.authorization_code|code)["'=:\s]+([A-Za-z0-9._-]{6,})/i);
  if (m && m[1]) return m[1].trim();
  if (store && /^[A-Za-z0-9._-]{6,256}$/.test(txt)) return txt;
  return '';
}

/**
 * Evaluates whether a Dock streaming/remote icon is ready to launch directly,
 * accepting both backend (`clientDetected`/`greenlightDetected`) and preview (`installed`) keys.
 */
export function isDirectDockStoreReady(
  storeKey: string,
  status: { installed?: boolean; clientDetected?: boolean; greenlightDetected?: boolean; chiakiInstalled?: boolean; connected?: boolean } | null | undefined,
): boolean {
  const key = String(storeKey || '').trim().toLowerCase();
  const s = status || {};
  if (key === 'luna') return true;
  if (key === 'steamlink') return Boolean(s.clientDetected || s.installed || s.connected);
  if (key === 'psremote') return Boolean(s.clientDetected || s.chiakiInstalled || s.installed);
  if (key === 'xboxgp') return Boolean(s.greenlightDetected || s.installed);
  return false;
}

/**
 * Normalizes GOG CDN image URLs to vertical 2:3 box art (`_product_card_v2_mobile_slider_639.jpg`),
 * wide 1920x655 hero banners (`_bg_crop_1920x655.jpg`), or 256px tile fallbacks.
 */
export function normalizeGogArtworkUrl(
  url: string,
  kind: 'grid' | 'hero' | 'gridFallback' = 'grid',
): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  let normalized = raw.startsWith('//') ? `https:${raw}` : raw;
  const isGogCdn = /gog-statics\.com|gog\.com\/upload/i.test(normalized)
    || /_(?:product_tile_256|product_card_v2_mobile_slider_639|bg_crop_1920x655)\.(?:jpg|jpeg|png|webp)$/i.test(normalized);
  if (!isGogCdn) return normalized;
  normalized = normalized.replace(
    /_(?:product_tile_256|product_card_v2_mobile_slider_639|bg_crop_1920x655)\.(?:jpg|jpeg|png|webp)$/i,
    '',
  );
  if (/\.(?:jpg|jpeg|png|webp)$/i.test(normalized)) {
    return normalized;
  }
  if (kind === 'hero') return `${normalized}_bg_crop_1920x655.jpg`;
  if (kind === 'gridFallback') return `${normalized}_product_tile_256.jpg`;
  return `${normalized}_product_card_v2_mobile_slider_639.jpg`;
}

/**
 * Resolves safe GOG launch invocation without blind `xdg-open heroic://...` URL fallback
 * that launches unintended KDE handlers when Heroic is missing or a title isn't installed.
 */
export function planGogLaunch(
  item: {
    installed?: boolean;
    storeApp?: string;
    localExecPath?: string;
    installDir?: string;
  },
  caps: {
    heroicArgv?: string[] | null;
    gogdlBin?: string | null;
  },
): { ok: boolean; mode: 'local' | 'heroic' | 'gogdl' | 'not-installed' | 'missing-runner'; argv: string[]; error?: string } {
  if (item.installed === false) {
    return { ok: false, mode: 'not-installed', argv: [], error: 'This GOG game is not installed yet — click Install first.' };
  }
  if (item.localExecPath && item.localExecPath.trim()) {
    return { ok: true, mode: 'local', argv: [item.localExecPath.trim()] };
  }
  const appId = String(item.storeApp || '').trim();
  if (caps.heroicArgv && caps.heroicArgv.length > 0 && appId) {
    return { ok: true, mode: 'heroic', argv: [...caps.heroicArgv, '--no-gui', 'launch', appId] };
  }
  if (caps.gogdlBin && appId) {
    return {
      ok: true,
      mode: 'gogdl',
      argv: [caps.gogdlBin, 'launch', item.installDir || '.', appId, '--platform=linux'],
    };
  }
  return {
    ok: false,
    mode: 'missing-runner',
    argv: [],
    error: 'Heroic Games Launcher, gogdl, or a standalone GOG install is required to run this title',
  };
}

/**
 * Canonical Windows Chrome UA + Client Hints metadata used for Amazon Luna via CDP + navigator shim
 * so starting a cloud game never stops at "os not supported".
 */
export function buildLunaWindowsSpoofPayload() {
  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
  return {
    userAgent,
    platform: 'Win32',
    userAgentMetadata: {
      brands: [
        { brand: 'Not(A:Brand', version: '99' },
        { brand: 'Google Chrome', version: '133' },
        { brand: 'Chromium', version: '133' },
      ],
      fullVersionList: [
        { brand: 'Not(A:Brand', version: '99.0.0.0' },
        { brand: 'Google Chrome', version: '133.0.6943.142' },
        { brand: 'Chromium', version: '133.0.6943.142' },
      ],
      fullVersion: '133.0.6943.142',
      platform: 'Windows',
      platformVersion: '15.0.0',
      architecture: 'x86',
      model: '',
      mobile: false,
      bitness: '64',
      wow64: false,
    },
  };
}

/**
 * Determines whether an item can be uninstalled or removed from Couch Launcher.
 * Every installed game or app (Steam, GOG, Epic, Amazon, Flatpak, Snap, AppImage, Desktop App, Added, Webapp) is supported.
 */
export function canUninstallAnyItem(
  item: { installed?: boolean } | null | undefined,
): boolean {
  if (!item) return false;
  return item.installed !== false;
}

export function getUninstallActionLabel(
  item: { runner?: string; launchUrl?: string; flatpakId?: string; appid?: number } | null | undefined,
): 'Remove' | 'Uninstall' {
  if (!item) return 'Uninstall';
  if ((item.runner === 'webapp' || Boolean(item.launchUrl)) && !item.flatpakId && !item.appid) {
    return 'Remove';
  }
  return 'Uninstall';
}

/**
 * Strictly separates Amazon Games (local/Nile PC store) from Amazon Luna (cloud gaming)
 * while still tolerating legacy `"Amazon"` source labels for Amazon Games.
 */
export function matchesStorefrontSource(storeKey: string, itemSource: string): boolean {
  const key = String(storeKey || '').trim().toLowerCase();
  const src = String(itemSource || '').trim().toLowerCase();
  if (!key || !src) return false;
  if (key === 'amazon') return src === 'amazon games' || src === 'amazon';
  if (key === 'luna') return src === 'amazon luna';
  if (key === 'steam') return src === 'steam';
  if (key === 'gog') return src === 'gog';
  if (key === 'epic') return src === 'epic' || src === 'epic games';
  if (key === 'psremote') return src === 'ps remote play' || src === 'ps remote';
  if (key === 'steamlink') return src === 'steam link';
  if (key === 'xboxgp') return src === 'xbox game pass';
  return false;
}

/**
 * Computes MangoHud env + argv wrapping across games, native apps, and Flatpak apps
 * (excluding Chromium webapps) so the in-game FPS overlay works outside Launcher consistently.
 */
export function buildMangoHudInvocation(
  itemType: 'game' | 'app',
  argv: string[],
  phudCfg: { enabled?: boolean; mangohud?: boolean; position?: string; level?: string },
  opts: { needsSteam?: boolean; mangohudBin?: string | null; isWebapp?: boolean } = {},
): { argv: string[]; env: Record<string, string> } {
  if (!phudCfg.enabled || phudCfg.mangohud === false || opts.isWebapp || (itemType !== 'game' && itemType !== 'app')) {
    return { argv: [...argv], env: {} };
  }
  const posMap: Record<string, string> = {
    'top-left': 'top-left',
    'top-center': 'top-center',
    'top-right': 'top-right',
    'bottom-left': 'bottom-left',
    'bottom-center': 'bottom-center',
    'bottom-right': 'bottom-right',
  };
  const lvlMap: Record<string, string> = { fps: '1', minimal: '1', compact: '2', detailed: '3' };
  const pos = posMap[String(phudCfg.position || 'top-right')] || 'top-right';
  const lvl = lvlMap[String(phudCfg.level || 'compact')] || '2';
  const cfgStr = `preset=${lvl},position=${pos},no_display=0`;
  const env: Record<string, string> = { MANGOHUD: '1', MANGOHUD_CONFIG: cfgStr };
  const nextArgv = [...argv];
  if (nextArgv.length >= 2 && nextArgv[0].endsWith('flatpak') && nextArgv[1] === 'run') {
    nextArgv.splice(2, 0, '--env=MANGOHUD=1', `--env=MANGOHUD_CONFIG=${cfgStr}`);
  } else if (!opts.needsSteam && opts.mangohudBin && nextArgv.length > 0 && !nextArgv[0].endsWith('mangohud')) {
    nextArgv.unshift(opts.mangohudBin);
  }
  return { argv: nextArgv, env };
}

/**
 * Matches a gamepad action against BOTH raw kernel button number and JSIOCGBTNMAP W3C index,
 * resolving mismatched Guide / Select / Paddle indices across DualSense, Switch Pro, 8BitDo, and Luna pads.
 */
export function matchesGamepadButton(
  rawNum: number,
  w3cIdx: number,
  allowedSet: ReadonlySet<number>,
): boolean {
  if (allowedSet.has(rawNum)) return true;
  if (w3cIdx >= 0 && allowedSet.has(w3cIdx)) return true;
  return false;
}

