import express, { type Request, type Response } from 'express';
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
import {
  cleanSgdbSearchTitle,
  CURATED_REGISTRY_CATALOG,
  inferCacheExtension,
  isLocalCachedMediaUrl,
  mergeStorefrontCatalog,
  parseSteamOwnedGamesXml,
  parseZopharAlbumTracksHtml,
  parseZopharSearchHtml,
  rankSgdbMatches,
  resolveRegistryEntryForPlatform,
  shouldSkipRemoteArtFetch,
  shouldSkipRemoteInfoFetch,
  shouldSkipRemoteMusicFetch,
  type SteamOwnedGameEntry,
} from './src/logic/launcherLogic';
import { parseStorefrontOAuthCode } from './src/utils/launcherLogic';
import {
  applyDesktopWindowAction,
  compareSemverTags,
  isValidBluetoothMac,
  isValidDisplayOutputName,
  isValidResolutionString,
  normalizeCompositorChoice,
  normalizeDesktopPowerAction,
  normalizePowerProfile,
  normalizeShellBackendChoice,
  pickUpdateReleaseAsset,
  powerActionRequiresConfirmation,
  pushDesktopNotification,
  sanitizeWifiSsid,
  type DesktopNotification,
  type DesktopWindowItem,
} from './src/logic/desktopLogic';

const PORT = 3000;
const APP_VERSION = '0.7.16';
const ROOT = process.cwd();
const LAUNCHER_DIR = path.resolve(ROOT, 'buildslate-de');
const DEMO_ART_DIR = path.resolve(ROOT, 'public', 'demo-art');
const DATA_DIR = path.resolve(ROOT, '.buildslate-de-data');
const MEDIA_CACHE_DIR = path.join(DATA_DIR, 'media');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

interface VirtualEntry {
  name: string;
  path: string;
  dir: boolean;
  kind: string;
  ext?: string;
  typeLabel: string;
  size: number;
  mtime: number;
}

interface GameItem {
  id: string;
  title: string;
  type: 'game' | 'app';
  source: string;
  color: string;
  appid?: number;
  hltb?: [number, number, number] | null;
  playtimeMinutes?: number;
  playtimeSource?: string;
  grid?: string;
  hero?: string;
  logo?: string;
  video?: string;
  music?: string;
  added?: boolean;
  path?: string;
  installed?: boolean;
  runner?: string;
  storeApp?: string;
  _argv?: string[];
  _uri?: string;
}

interface StorefrontCatalogItem {
  id: string;
  title: string;
  type: 'game' | 'app';
  source: 'Steam' | 'GOG' | 'Epic' | 'Amazon Games' | 'Amazon Luna' | 'PS Remote Play' | 'Steam Link' | 'Xbox Game Pass';
  color: string;
  appid?: number;
  installed: boolean;
  storeApp?: string;
  playtimeMinutes?: number;
  grid?: string;
  gridFallback?: string;
  hero?: string;
  logo?: string;
  launchUrl?: string;
  runner?: string;
  metaInfo?: string;
  description?: string;
}

interface StorefrontsState {
  steam: {
    steamId: string;
    apiKey: string;
    connected: boolean;
    autoDetected: boolean;
    username: string;
  };
  gog: {
    connected: boolean;
    username: string;
    email: string;
  };
  epic: {
    connected: boolean;
    username: string;
    accountId: string;
  };
  amazon: {
    connected: boolean;
    username: string;
    nileAvailable?: boolean;
  };
  luna: {
    connected: boolean;
    username: string;
    url: string;
    shortcuts?: Array<{ id: string; title: string; url: string }>;
  };
  psremote: {
    connected: boolean;
    username: string;
    installed?: boolean;
    clientAvailable: boolean;
    clientDetected?: boolean;
    consoles?: Array<{ host: string; nickname: string; consoleType: string; registered?: boolean }>;
  };
  steamlink: {
    connected: boolean;
    username: string;
    installed?: boolean;
    clientAvailable: boolean;
    clientDetected?: boolean;
    host?: string;
  };
  xboxgp: {
    connected: boolean;
    username: string;
    url: string;
    installed?: boolean;
    greenlightAvailable: boolean;
    greenlightDetected?: boolean;
    shortcuts?: Array<{ id: string; title: string; url: string }>;
  };
  catalog: StorefrontCatalogItem[];
}

const SGDB_BASE = 'https://www.steamgriddb.com/api/v2';
function getSgdbKey(): string {
  return process.env.STEAMGRIDDB_API_KEY || '09458f9d15a5ddea2ef7355dfb6e73dd';
}

const PLACES = [
  { id: 'home', name: 'Home', path: '/home/deck', icon: 'home', group: 'Places' },
  { id: 'desktop', name: 'Desktop', path: '/home/deck/Desktop', icon: 'desktop', group: 'Places' },
  { id: 'downloads', name: 'Downloads', path: '/home/deck/Downloads', icon: 'downloads', group: 'Places' },
  { id: 'pictures', name: 'Pictures', path: '/home/deck/Pictures', icon: 'pictures', group: 'Places' },
  { id: 'games', name: 'Games', path: '/home/deck/Games', icon: 'games', group: 'Places' },
  { id: 'mnt', name: '/mnt', path: '/mnt', icon: 'drive', group: 'Devices' },
  { id: 'usb1', name: 'Samsung_T7_USB', path: '/run/media/deck/Samsung_T7_USB', icon: 'usb', group: 'Devices', sub: '842 GB free / 1000 GB' },
  { id: 'root', name: 'Filesystem (/)', path: '/', icon: 'root', group: 'Devices' },
];

const NOW_TS = Math.floor(Date.now() / 1000);

const VIRTUAL_FS: Record<string, VirtualEntry[]> = {
  '/': [
    { name: 'home', path: '/home', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'mnt', path: '/mnt', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'run', path: '/run', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'usr', path: '/usr', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/home': [
    { name: 'deck', path: '/home/deck', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/home/deck': [
    { name: 'Desktop', path: '/home/deck/Desktop', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Downloads', path: '/home/deck/Downloads', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Games', path: '/home/deck/Games', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Pictures', path: '/home/deck/Pictures', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Applications', path: '/home/deck/Applications', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/home/deck/Desktop': [
    { name: 'Launcher.desktop', path: '/home/deck/Desktop/Launcher.desktop', dir: false, kind: 'desktop', ext: 'desktop', typeLabel: 'Desktop App', size: 280, mtime: NOW_TS },
  ],
  '/home/deck/Downloads': [
    { name: 'Balatro_Linux.AppImage', path: '/home/deck/Downloads/Balatro_Linux.AppImage', dir: false, kind: 'appimage', ext: 'appimage', typeLabel: 'AppImage', size: 68400000, mtime: NOW_TS },
    { name: 'Stardew_Valley.sh', path: '/home/deck/Downloads/Stardew_Valley.sh', dir: false, kind: 'sh', ext: 'sh', typeLabel: 'Shell Script', size: 2450, mtime: NOW_TS },
    { name: 'crimson-hero.svg', path: '/home/deck/Downloads/crimson-hero.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 4210, mtime: NOW_TS },
  ],
  '/home/deck/Games': [
    { name: 'Clair Obscur', path: '/home/deck/Games/Clair Obscur', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Factorio_SpaceAge.sh', path: '/home/deck/Games/Factorio_SpaceAge.sh', dir: false, kind: 'sh', ext: 'sh', typeLabel: 'Shell Script', size: 4120, mtime: NOW_TS },
    { name: 'HollowKnight_Silksong.exe', path: '/home/deck/Games/HollowKnight_Silksong.exe', dir: false, kind: 'exe', ext: 'exe', typeLabel: 'Windows EXE', size: 184200000, mtime: NOW_TS },
  ],
  '/home/deck/Games/Clair Obscur': [
    { name: 'Expedition33.exe', path: '/home/deck/Games/Clair Obscur/Expedition33.exe', dir: false, kind: 'exe', ext: 'exe', typeLabel: 'Windows EXE', size: 245000000, mtime: NOW_TS },
  ],
  '/home/deck/Pictures': [
    { name: 'Covers', path: '/home/deck/Pictures/Covers', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
    { name: 'Wallpapers', path: '/home/deck/Pictures/Wallpapers', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/home/deck/Pictures/Covers': [
    { name: 'hades-grid.svg', path: '/home/deck/Pictures/Covers/hades-grid.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 3200, mtime: NOW_TS },
    { name: 'celeste-grid.svg', path: '/home/deck/Pictures/Covers/celeste-grid.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 2900, mtime: NOW_TS },
    { name: 'hollow-grid.svg', path: '/home/deck/Pictures/Covers/hollow-grid.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 2800, mtime: NOW_TS },
    { name: 'witcher-grid.svg', path: '/home/deck/Pictures/Covers/witcher-grid.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 3100, mtime: NOW_TS },
  ],
  '/home/deck/Pictures/Wallpapers': [
    { name: 'wallpaper-nordic.svg', path: '/home/deck/Pictures/Wallpapers/wallpaper-nordic.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 4800, mtime: NOW_TS },
    { name: 'hero-crimson.svg', path: '/home/deck/Pictures/Wallpapers/hero-crimson.svg', dir: false, kind: 'image', ext: 'svg', typeLabel: 'SVG Image', size: 4200, mtime: NOW_TS },
  ],
  '/home/deck/Applications': [
    { name: 'ES-DE.AppImage', path: '/home/deck/Applications/ES-DE.AppImage', dir: false, kind: 'appimage', ext: 'appimage', typeLabel: 'AppImage', size: 95400000, mtime: NOW_TS },
  ],
  '/mnt': [
    { name: 'nas-games', path: '/mnt/nas-games', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/mnt/nas-games': [
    { name: 'Cyberpunk2077.exe', path: '/mnt/nas-games/Cyberpunk2077.exe', dir: false, kind: 'exe', ext: 'exe', typeLabel: 'Windows EXE', size: 512000000, mtime: NOW_TS },
  ],
  '/run': [
    { name: 'media', path: '/run/media', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/run/media': [
    { name: 'deck', path: '/run/media/deck', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/run/media/deck': [
    { name: 'Samsung_T7_USB', path: '/run/media/deck/Samsung_T7_USB', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
  '/run/media/deck/Samsung_T7_USB': [
    { name: 'Elden_Ring_Offline.exe', path: '/run/media/deck/Samsung_T7_USB/Elden_Ring_Offline.exe', dir: false, kind: 'exe', ext: 'exe', typeLabel: 'Windows EXE', size: 320000000, mtime: NOW_TS },
    { name: 'RetroArch.AppImage', path: '/run/media/deck/Samsung_T7_USB/RetroArch.AppImage', dir: false, kind: 'appimage', ext: 'appimage', typeLabel: 'AppImage', size: 118000000, mtime: NOW_TS },
  ],
  '/usr': [
    { name: 'share', path: '/usr/share', dir: true, kind: 'dir', typeLabel: 'Folder', size: 0, mtime: NOW_TS },
  ],
};

const VIRTUAL_PREVIEW_MAP: Record<string, string> = {
  '/home/deck/Downloads/crimson-hero.svg': 'hero-crimson.svg',
  '/home/deck/Pictures/Covers/hades-grid.svg': 'hades-grid.svg',
  '/home/deck/Pictures/Covers/celeste-grid.svg': 'celeste-grid.svg',
  '/home/deck/Pictures/Covers/hollow-grid.svg': 'hollow-grid.svg',
  '/home/deck/Pictures/Covers/witcher-grid.svg': 'witcher-grid.svg',
  '/home/deck/Pictures/Wallpapers/wallpaper-nordic.svg': 'wallpaper-nordic.svg',
  '/home/deck/Pictures/Wallpapers/hero-crimson.svg': 'hero-crimson.svg',
};

const INITIAL_BASE_GAMES: GameItem[] = [
  { id: 'steam-1145360', appid: 1145360, title: 'Hades', type: 'game', source: 'Steam', color: '#9f1239', hltb: [22, 35, 95], playtimeMinutes: 2898, playtimeSource: 'Steam', grid: '/demo-art/hades-grid.svg', hero: '/demo-art/hero-crimson.svg', logo: 'https://cdn2.steamgriddb.com/logo/923cac285a4b2e03d3d618857c250eee.png' },
  { id: 'steam-504230', appid: 504230, title: 'Celeste', type: 'game', source: 'Steam', color: '#be185d', hltb: [8, 14, 36], playtimeMinutes: 875, playtimeSource: 'Steam', grid: '/demo-art/celeste-grid.svg', hero: '/demo-art/wallpaper-nordic.svg', logo: 'https://cdn2.steamgriddb.com/logo/2eace51d8f796d04991c831a07059758.png' },
  { id: 'steam-367520', appid: 367520, title: 'Hollow Knight', type: 'game', source: 'Steam', color: '#334155', hltb: [27, 41, 64], playtimeMinutes: 2012, playtimeSource: 'Steam', grid: '/demo-art/hollow-grid.svg', hero: '/demo-art/wallpaper-nordic.svg', logo: 'https://cdn2.steamgriddb.com/logo/6d4e59d5963286dfe2e696258bb10d1c.png' },
  { id: 'shortcut-1495134320', title: 'The Witcher 3', type: 'game', source: 'GOG', color: '#475569', hltb: [51, 103, 174], playtimeMinutes: 4395, playtimeSource: 'GOG', grid: '/demo-art/witcher-grid.svg', hero: '/demo-art/hero-crimson.svg', logo: 'https://cdn2.steamgriddb.com/logo/be37636fec7514e291c13c1024c56a9b.png' },
  { id: 'shortcut-2147483649', title: 'PCSX2 · Shadow of the Colossus', type: 'game', source: 'Emulator', color: '#0f766e', hltb: [8, 12, 24], playtimeMinutes: 194, playtimeSource: 'Tracked' },
  { id: 'es-de', title: 'ES-DE', type: 'app', source: 'App', color: '#0284c7' },
  { id: 'app-youtube', title: 'YouTube', type: 'app', source: 'App', color: '#b91c1c' },
  { id: 'app-twitch', title: 'Twitch', type: 'app', source: 'App', color: '#6d28d9' },
];

let baseGames: GameItem[] = INITIAL_BASE_GAMES.map((g) => ({ ...g }));

let uiConfig: Record<string, unknown> = {};
const mediaOverrides: Record<string, Record<string, string>> = {};
const titleOverrides: Record<string, string> = {};
const descriptionOverrides: Record<string, string> = {};
const typeOverrides: Record<string, 'game' | 'app'> = {};
const inputBridgeOverrides: Record<string, string> = {};
const protonToolOverrides: Record<string, string> = {};
const customPlaytime: Record<string, number> = {};
let previewQuickState = {
  muted: false,
  volume: 0.75,
  micMuted: false,
  wifiAvailable: true,
  wifiEnabled: true,
  bluetoothAvailable: true,
  bluetoothEnabled: true,
  surfsharkAvailable: false,
  surfsharkEnabled: false,
  gameModeAvailable: true,
  gameModeEnabled: true,
  nightLightEnabled: false,
  stayAwakeEnabled: false,
  airplaneModeEnabled: false,
  dndEnabled: false,
  touchpadEnabled: true,
  brightness: 80,
};
const previewSteamCmdState = {
  installed: false,
  installing: false,
  loggedIn: false,
  username: '',
  path: '/home/deck/.local/share/buildslate-de/steamcmd/steamcmd.sh',
  status: '',
};
const previewVpnDetectedConfs = [
  { name: 'surfshark-us-ny.conf', path: '/home/deck/Downloads/surfshark-us-ny.conf', mtime: Date.now() - 120000 },
];
interface PreviewAppAudioStream {
  id: string;
  appKey: string;
  name: string;
  rawName: string;
  app: string;
  media: string;
  volume: number;
  muted: boolean;
}
const previewAppAudioStreams: PreviewAppAudioStream[] = [
  { id: 'stream-launcher', appKey: 'buildslate-de', name: 'BuildSlateDE Music', rawName: 'BuildSlateDE Music', app: 'BuildSlateDE Music', media: 'Theme Soundtrack', volume: 0.72, muted: false },
  { id: 'stream-game', appKey: 'hollow-knight', name: 'Hollow Knight', rawName: 'hollow_knight.x86_64', app: 'Hollow Knight', media: 'Game Audio', volume: 0.90, muted: false },
  { id: 'stream-browser', appKey: 'firefox', name: 'Firefox', rawName: 'firefox', app: 'Firefox', media: 'Media Playback', volume: 0.68, muted: false },
];
let previewGuideOpen = false;
let previewGuideToggleSeq = 0;
let previewMouseModeActive = false;
let previewMouseModeSeq = 0;
let previewSteamNeedsSilentConfig = true;
let simulatedRun: { id: string; title: string; type: string; bridgeMode: string; until: number } | null = null;
const metaCache: Record<string, Record<string, unknown>> = {};
const musicCache: Record<string, {
  status: 'ok' | 'disabled' | 'none';
  title: string;
  source: string;
  url: string;
  trimStartSec?: number;
  autoTrim?: boolean;
  candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }>;
}> = {};
const sourceUrlToFile: Record<string, string> = {};
let addedGames: GameItem[] = [];
const removedGameIds = new Set<string>();
const hiddenIds = new Set<string>();
const hiddenMeta: Record<string, { id: string; title: string; source: string }> = {};

function defaultStorefrontsState(): StorefrontsState {
  return {
    steam: { steamId: '', apiKey: '', connected: false, autoDetected: false, username: '' },
    gog: { connected: false, username: '', email: '' },
    epic: { connected: false, username: '', accountId: '' },
    amazon: { connected: false, username: '', nileAvailable: true },
    luna: { connected: true, username: 'Amazon Luna Cloud', url: 'https://luna.amazon.com', shortcuts: [] },
    psremote: { connected: false, username: '', installed: true, clientAvailable: true, clientDetected: true, consoles: [] },
    steamlink: { connected: true, username: 'Steam Link', installed: true, clientAvailable: true, clientDetected: true, host: '' },
    xboxgp: { connected: true, username: 'Xbox Game Pass', url: 'https://www.xbox.com/play', installed: true, greenlightAvailable: true, greenlightDetected: true, shortcuts: [] },
    catalog: [],
  };
}
let storefrontsState: StorefrontsState = defaultStorefrontsState();

function isLocalCachedFilePresent(localUrl?: string | null): boolean {
  if (!isLocalCachedMediaUrl(localUrl)) return false;
  const file = path.basename(String(localUrl).slice('/api/cached-media/'.length).split('?')[0]);
  if (!file || !/^[a-zA-Z0-9._-]+$/.test(file)) return false;
  return fs.existsSync(path.join(MEDIA_CACHE_DIR, file));
}

function saveStoreSync() {
  try {
    fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
    const payload = {
      version: 2,
      uiConfig,
      addedGames,
      removedGameIds: Array.from(removedGameIds),
      hiddenIds: Array.from(hiddenIds),
      hiddenMeta,
      storefrontsState,
      mediaOverrides,
      titleOverrides,
      descriptionOverrides,
      typeOverrides,
      inputBridgeOverrides,
      protonToolOverrides,
      customPlaytime,
      metaCache,
      musicCache,
      sourceUrlToFile,
    };
    const tmp = STORE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_FILE);
  } catch (e) {
    console.warn('Could not persist on-device store:', e);
  }
}

let storeSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleStoreSave() {
  if (storeSaveTimer) clearTimeout(storeSaveTimer);
  storeSaveTimer = setTimeout(() => {
    storeSaveTimer = null;
    saveStoreSync();
  }, 120);
}

function loadStoreSync() {
  try {
    fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    if (raw.uiConfig && typeof raw.uiConfig === 'object') uiConfig = raw.uiConfig;
    if (raw.sourceUrlToFile && typeof raw.sourceUrlToFile === 'object') {
      for (const [k, v] of Object.entries(raw.sourceUrlToFile)) {
        if (typeof v === 'string' && fs.existsSync(path.join(MEDIA_CACHE_DIR, path.basename(v)))) {
          sourceUrlToFile[k] = path.basename(v);
        }
      }
    }
    if (Array.isArray(raw.removedGameIds)) {
      for (const id of raw.removedGameIds) {
        if (typeof id === 'string') removedGameIds.add(id);
      }
    }
    if (Array.isArray(raw.hiddenIds)) {
      for (const id of raw.hiddenIds) {
        if (typeof id === 'string') hiddenIds.add(id);
      }
    }
    if (raw.hiddenMeta && typeof raw.hiddenMeta === 'object') {
      Object.assign(hiddenMeta, raw.hiddenMeta);
    }
    if (raw.storefrontsState && typeof raw.storefrontsState === 'object') {
      const defSf = defaultStorefrontsState();
      storefrontsState = {
        steam: { ...defSf.steam, ...(raw.storefrontsState.steam || {}) },
        gog: { ...defSf.gog, ...(raw.storefrontsState.gog || {}) },
        epic: { ...defSf.epic, ...(raw.storefrontsState.epic || {}) },
        amazon: { ...defSf.amazon, ...(raw.storefrontsState.amazon || {}) },
        luna: { ...defSf.luna, ...(raw.storefrontsState.luna || {}) },
        psremote: { ...defSf.psremote, ...(raw.storefrontsState.psremote || {}) },
        steamlink: { ...defSf.steamlink, ...(raw.storefrontsState.steamlink || {}) },
        xboxgp: { ...defSf.xboxgp, ...(raw.storefrontsState.xboxgp || {}) },
        catalog: Array.isArray(raw.storefrontsState.catalog) ? raw.storefrontsState.catalog : [],
      };
    }
    if (Array.isArray(raw.addedGames)) {
      addedGames = raw.addedGames.filter((g: any) => g && typeof g.id === 'string' && !removedGameIds.has(g.id));
    }
    if (raw.titleOverrides && typeof raw.titleOverrides === 'object') {
      Object.assign(titleOverrides, raw.titleOverrides);
    }
    if (raw.descriptionOverrides && typeof raw.descriptionOverrides === 'object') {
      Object.assign(descriptionOverrides, raw.descriptionOverrides);
    }
    if (raw.typeOverrides && typeof raw.typeOverrides === 'object') {
      Object.assign(typeOverrides, raw.typeOverrides);
    }
    if (raw.inputBridgeOverrides && typeof raw.inputBridgeOverrides === 'object') {
      Object.assign(inputBridgeOverrides, raw.inputBridgeOverrides);
    }
    if (raw.protonToolOverrides && typeof raw.protonToolOverrides === 'object') {
      Object.assign(protonToolOverrides, raw.protonToolOverrides);
    }
    if (raw.customPlaytime && typeof raw.customPlaytime === 'object') {
      Object.assign(customPlaytime, raw.customPlaytime);
    }
    if (raw.metaCache && typeof raw.metaCache === 'object') {
      Object.assign(metaCache, raw.metaCache);
    }
    if (raw.mediaOverrides && typeof raw.mediaOverrides === 'object') {
      for (const [id, ov] of Object.entries(raw.mediaOverrides)) {
        if (!ov || typeof ov !== 'object') continue;
        const cleanOv: Record<string, string> = {};
        for (const [kind, val] of Object.entries(ov as Record<string, unknown>)) {
          if (typeof val !== 'string' || !val) continue;
          if (isLocalCachedMediaUrl(val) && !isLocalCachedFilePresent(val)) continue;
          cleanOv[kind] = sourceUrlToFile[val] ? '/api/cached-media/' + sourceUrlToFile[val] : val;
        }
        if (Object.keys(cleanOv).length) mediaOverrides[id] = cleanOv;
      }
    }
    if (raw.musicCache && typeof raw.musicCache === 'object') {
      for (const [id, entry] of Object.entries(raw.musicCache)) {
        if (!entry || typeof entry !== 'object') continue;
        const mc = entry as any;
        let url = String(mc.url || '');
        if (isLocalCachedMediaUrl(url) && !isLocalCachedFilePresent(url)) {
          const orig = mc.candidates?.[0]?.rawUrl || '';
          url = orig && sourceUrlToFile[orig] ? '/api/cached-media/' + sourceUrlToFile[orig] : (orig ? '/api/theme/proxy?url=' + encodeURIComponent(orig) : '');
        }
        musicCache[id] = {
          status: mc.status || 'none',
          title: String(mc.title || ''),
          source: String(mc.source || ''),
          url,
          candidates: Array.isArray(mc.candidates) ? mc.candidates : [],
        };
      }
    }
    let migrated = false;
    if (metaCache['app-youtube'] && metaCache['app-youtube'].sgdbId === 23614) {
      delete metaCache['app-youtube'].sgdbId;
      delete metaCache['app-youtube'].sgdbChecked;
      delete mediaOverrides['app-youtube'];
      migrated = true;
    }
    baseGames = [
      ...INITIAL_BASE_GAMES.filter((g) => !removedGameIds.has(g.id)).map((g) => ({ ...g })),
      ...addedGames.map((g) => ({ ...g })),
    ];
    if (migrated) saveStoreSync();
  } catch (e) {
    console.warn('Could not load on-device store:', e);
  }
}

loadStoreSync();

function extractUnderlyingRemoteUrl(u?: string | null): string {
  const s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/theme/proxy?')) {
    try {
      const parsed = new URL('http://localhost' + s);
      return String(parsed.searchParams.get('url') || '');
    } catch {
      return '';
    }
  }
  return /^https?:\/\//i.test(s) ? s : '';
}

const assetDownloadInFlight = new Map<string, Promise<string>>();

async function cacheRemoteAsset(
  rawOrProxyUrl: string,
  kind: 'grid' | 'hero' | 'logo' | 'music',
): Promise<string> {
  if (!rawOrProxyUrl) return '';
  if (isLocalCachedFilePresent(rawOrProxyUrl)) return rawOrProxyUrl;
  const remoteUrl = extractUnderlyingRemoteUrl(rawOrProxyUrl);
  if (!remoteUrl) return rawOrProxyUrl;

  const existingFile = sourceUrlToFile[remoteUrl];
  if (existingFile && fs.existsSync(path.join(MEDIA_CACHE_DIR, existingFile))) {
    return '/api/cached-media/' + existingFile;
  }

  const inflight = assetDownloadInFlight.get(remoteUrl);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const hash = crypto.createHash('sha256').update(remoteUrl).digest('hex').slice(0, 20);
      const ctrl = new AbortController();
      const timeoutMs = kind === 'music' || kind === 'hero' ? 30000 : 15000;
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(remoteUrl, {
          headers: { 'User-Agent': `CouchLauncher/${APP_VERSION}` },
          signal: ctrl.signal,
        });
        if (!res.ok) return rawOrProxyUrl;
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (ct.startsWith('text/html') || ct.startsWith('application/json')) return rawOrProxyUrl;
        const len = Number(res.headers.get('content-length') || 0);
        const maxBytes = kind === 'music' || kind === 'hero' ? 75 * 1024 * 1024 : 25 * 1024 * 1024;
        if (len > maxBytes) return rawOrProxyUrl;

        const ext = inferCacheExtension(ct, remoteUrl, kind);
        const filename = `${kind}-${hash}.${ext}`;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length || buf.length > maxBytes) return rawOrProxyUrl;

        fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
        const dest = path.join(MEDIA_CACHE_DIR, filename);
        const tmp = dest + '.tmp';
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, dest);

        sourceUrlToFile[remoteUrl] = filename;
        scheduleStoreSave();
        return '/api/cached-media/' + filename;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return rawOrProxyUrl;
    }
  })().finally(() => {
    assetDownloadInFlight.delete(remoteUrl);
  });

  assetDownloadInFlight.set(remoteUrl, task);
  return task;
}

function stripHtml(raw: string): string {
  return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

function htmlUnescape(raw: string): string {
  return String(raw || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchJson(url: string, headers: Record<string, string> = {}, timeoutMs = 8000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CouchLauncher/0.1.3', Accept: 'application/json', ...headers },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url: string, timeoutMs = 7000): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CouchLauncher/0.1.3 (Linux)' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function isSgdbAssetAnimated(a: any): boolean {
  const t = String(a?.type || '').toLowerCase();
  const mime = String(a?.mime || '').toLowerCase();
  const url = String(a?.url || '').toLowerCase().split('?')[0];
  if (t === 'animated' || mime.includes('video/')) return true;
  return t !== 'static' && /\.(webm|webp|gif|apng)$/i.test(url);
}

function isSgdbAssetVideo(a: any): boolean {
  const mime = String(a?.mime || '').toLowerCase();
  const url = String(a?.url || '').toLowerCase().split('?')[0];
  return mime.includes('video/') || url.endsWith('.webm') || url.endsWith('.mp4');
}

function isPlaceholderArt(url?: string): boolean {
  if (!url) return true;
  return String(url).startsWith('/demo-art/');
}

async function sgdbSearch(q: string, itemType: 'game' | 'app' = 'game') {
  const raw = String(q || '').trim();
  if (!raw) return [];
  const cleaned = cleanSgdbSearchTitle(raw);
  const queries = cleaned && cleaned !== raw ? [cleaned, raw] : [raw];

  for (const term of queries) {
    try {
      const j = await fetchJson(`${SGDB_BASE}/search/autocomplete/${encodeURIComponent(term)}`, {
        Authorization: `Bearer ${getSgdbKey()}`,
      });
      if (j?.success && Array.isArray(j.data) && j.data.length) {
        const mapped = j.data.slice(0, 25).filter((g: any) => g?.id).map((g: any) => ({
          id: Number(g.id),
          name: String(g.name || ''),
          types: Array.isArray(g.types) ? g.types : [],
          verified: Boolean(g.verified),
          release_date: g.release_date ?? null,
        }));
        return rankSgdbMatches(mapped, raw, itemType);
      }
    } catch (e) {
      console.warn('SGDB search error:', e);
    }
  }
  return [];
}

async function sgdbAssets(gameId: number, kind: string, types = 'all', dimensions = '') {
  const ep = kind === 'hero' ? 'heroes' : kind === 'logo' ? 'logos' : 'grids';
  const params = ['nsfw=false', 'humor=any'];
  if (types === 'animated') params.push('types=animated');
  else if (types === 'static') params.push('types=static');
  else params.push('types=animated,static');

  const hadDefaultGridDims = kind === 'grid' && !dimensions;
  if (dimensions && !['all', 'square', 'wide'].includes(dimensions)) {
    params.push('dimensions=' + encodeURIComponent(dimensions));
  } else if (hadDefaultGridDims) {
    params.push('dimensions=600x900,342x482,660x930,460x215,920x430,512x512,1024x1024');
  }

  const url = `${SGDB_BASE}/${ep}/game/${gameId}?${params.join('&')}`;
  try {
    const j = await fetchJson(url, { Authorization: `Bearer ${getSgdbKey()}` });
    if (j?.success && Array.isArray(j.data)) {
      const items: any[] = [];
      for (const a of j.data.slice(0, 48)) {
        if (!a?.url) continue;
        const w = Number(a.width || 0);
        const h = Number(a.height || 0);
        if (dimensions === 'square' && !(w && h && Math.abs(w - h) <= 24)) continue;
        if (dimensions === 'wide' && !(w && h && w > h * 1.4)) continue;
        const anim = isSgdbAssetAnimated(a);
        if (types === 'animated' && !anim) continue;
        if (types === 'static' && anim) continue;
        items.push({
          id: a.id,
          url: a.url,
          thumb: a.thumb || a.url,
          width: w || undefined,
          height: h || undefined,
          style: a.style || 'official',
          type: anim ? 'animated' : 'static',
          mime: a.mime || '',
          isAnimated: anim,
          isVideo: isSgdbAssetVideo(a),
          score: a.score || 0,
          author: a.author?.name || '',
        });
      }
      if (!items.length && hadDefaultGridDims) {
        return await sgdbAssets(gameId, kind, types, 'all');
      }
      return items.slice(0, 36);
    }
  } catch (e) {
    console.warn('SGDB assets error:', e);
  }
  return [];
}

function pickPreferredSgdbAsset(assets: any[], kind: string) {
  if (!assets.length) return null;
  if (kind === 'hero') {
    const anim = assets.find((a) => a.isAnimated || a.isVideo);
    if (anim) return anim;
  }
  if (kind === 'grid') {
    const portraitAnim = assets.find((a) => (a.isAnimated || a.isVideo) && a.width && a.height && a.height > a.width);
    if (portraitAnim) return portraitAnim;
    const portrait = assets.find((a) => a.width && a.height && a.height > a.width);
    if (portrait) return portrait;
    const anim = assets.find((a) => a.isAnimated || a.isVideo);
    if (anim) return anim;
  }
  if (kind === 'logo') {
    const crisp = assets.find((a) => !a.isVideo);
    if (crisp) return crisp;
  }
  return assets[0];
}

const PIPED_INSTANCES = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];
const INVIDIOUS_INSTANCES = ['https://vid.puffyan.us', 'https://inv.nadeko.net', 'https://invidious.fdn.fr'];

async function searchYoutubeTheme(query: string) {
  const candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];
  const qEnc = encodeURIComponent(query);
  for (const base of PIPED_INSTANCES) {
    try {
      const sr = await fetchJson(`${base}/search?q=${qEnc}&filter=videos`, {}, 4500);
      for (const v of (sr?.items || []).slice(0, 4)) {
        const m = String(v?.url || '').match(/v=([A-Za-z0-9_-]{6,})/);
        if (!m) continue;
        const det = await fetchJson(`${base}/streams/${m[1]}`, {}, 4500);
        const best = (det?.audioStreams || []).sort((a: any, b: any) => Number(b.bitrate || 0) - Number(a.bitrate || 0))[0];
        if (best?.url) {
          candidates.push({
            title: String(det?.title || v?.title || query),
            url: '/api/theme/proxy?url=' + encodeURIComponent(best.url),
            rawUrl: best.url,
            source: 'YouTube',
            duration: Number(det?.duration || v?.duration || 0),
          });
        }
        if (candidates.length >= 3) return candidates;
      }
    } catch {}
  }
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      const sr = await fetchJson(`${base}/api/v1/search?q=${qEnc}&type=video`, {}, 4500);
      for (const v of (Array.isArray(sr) ? sr : []).slice(0, 3)) {
        if (!v?.videoId) continue;
        const det = await fetchJson(`${base}/api/v1/videos/${v.videoId}`, {}, 4500);
        const af = (det?.adaptiveFormats || []).filter((f: any) => String(f.type || '').startsWith('audio/') && f.url);
        if (af.length) {
          candidates.push({
            title: String(v.title || query),
            url: '/api/theme/proxy?url=' + encodeURIComponent(af[0].url),
            rawUrl: af[0].url,
            source: 'YouTube',
            duration: Number(v.lengthSeconds || 0),
          });
        }
        if (candidates.length >= 3) return candidates;
      }
    } catch {}
  }
  return candidates;
}

async function searchKhinsiderOst(title: string) {
  const candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];
  const q = String(title || '').replace(/[^a-zA-Z0-9\s]+/g, ' ').trim();
  if (!q) return candidates;
  try {
    const searchHtml = await fetchText(`https://downloads.khinsider.com/search?search=${encodeURIComponent(q)}`, 4500);
    const albumMatch = searchHtml.match(/href="(\/game-soundtracks\/album\/[^"]+)"[^>]*>([^<]+)</);
    if (albumMatch) {
      const [, albumPath, albumName] = albumMatch;
      const albumHtml = await fetchText('https://downloads.khinsider.com' + albumPath, 4500);
      const tracks: Array<{ prio: number; path: string; name: string }> = [];
      const seen = new Set<string>();
      const rx = /href="(\/game-soundtracks\/album\/[^"]+\.(?:mp3|flac|ogg)[^"]*)"[^>]*>([^<]+)</gi;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(albumHtml)) !== null) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        const name = htmlUnescape(m[2]).trim();
        const lower = name.toLowerCase();
        const prio = /(main theme|title|opening|menu)/.test(lower) ? 2 : 1;
        tracks.push({ prio, path: m[1], name });
      }
      tracks.sort((a, b) => b.prio - a.prio);
      for (const tr of tracks.slice(0, 4)) {
        try {
          const th = await fetchText('https://downloads.khinsider.com' + tr.path, 4000);
          const mp3 = th.match(/<audio[^>]+src="([^"]+)"/) || th.match(/href="(https?:\/\/[^"]+\.(?:mp3|ogg|m4a))"/i);
          if (mp3?.[1]) {
            candidates.push({
              title: `${tr.name} — ${htmlUnescape(albumName).trim()}`,
              url: '/api/theme/proxy?url=' + encodeURIComponent(mp3[1]),
              rawUrl: mp3[1],
              source: 'OST (KHInsider)',
              duration: 0,
            });
          }
        } catch {}
      }
    }
  } catch {}
  return candidates;
}

async function searchShortOstPreviews(title: string) {
  const candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];
  const q = String(title || '').replace(/[^a-zA-Z0-9\s]+/g, ' ').trim();
  if (!q) return candidates;
  try {
    const term = encodeURIComponent(`${q} Original Soundtrack`);
    const itunes = await fetchJson(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=8`, {}, 5000);
    const results = Array.isArray(itunes?.results) ? itunes.results : [];
    const qWords = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    const ranked = results
      .filter((r: any) => r?.previewUrl)
      .map((r: any) => {
        const alb = String(r.collectionName || '').toLowerCase();
        const trk = String(r.trackName || '').toLowerCase();
        let score = 0;
        if (/soundtrack|\bost\b|score/.test(alb)) score += 3;
        if (qWords.some((w) => alb.includes(w) || trk.includes(w))) score += 2;
        if (/main theme|title|opening|prologue/.test(trk)) score += 2;
        return { r, score };
      })
      .sort((a: any, b: any) => b.score - a.score);
    for (const { r } of ranked.slice(0, 4)) {
      candidates.push({
        title: `${r.trackName} — ${r.collectionName || r.artistName || 'OST'} (Preview)`,
        url: '/api/theme/proxy?url=' + encodeURIComponent(r.previewUrl),
        rawUrl: r.previewUrl,
        source: 'OST Preview (30s)',
        duration: 30,
      });
    }
  } catch {}

  if (!candidates.length) {
    try {
      const dz = await fetchJson(`https://api.deezer.com/search?q=${encodeURIComponent(`${q} Soundtrack`)}&limit=5`, {}, 5000);
      for (const tr of (Array.isArray(dz?.data) ? dz.data : []).slice(0, 4)) {
        if (!tr?.preview) continue;
        candidates.push({
          title: `${tr.title} — ${tr.album?.title || tr.artist?.name || 'OST'} (Preview)`,
          url: '/api/theme/proxy?url=' + encodeURIComponent(tr.preview),
          rawUrl: tr.preview,
          source: 'OST Preview (30s)',
          duration: 30,
        });
      }
    } catch {}
  }
  return candidates;
}

async function searchZopharOst(title: string) {
  const candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];
  const q = String(title || '').replace(/[^a-zA-Z0-9\s]+/g, ' ').trim();
  if (!q) return candidates;
  try {
    const searchHtml = await fetchText(`https://www.zophar.net/music/search?search=${encodeURIComponent(q)}`, 4500);
    const albums = parseZopharSearchHtml(searchHtml);
    if (albums.length) {
      const album = albums[0];
      const albumHtml = await fetchText('https://www.zophar.net' + album.path, 4500);
      const tracks = parseZopharAlbumTracksHtml(albumHtml);
      tracks.sort((a, b) => {
        const aPrio = /(main theme|title|opening|menu)/i.test(a.title) ? 1 : 0;
        const bPrio = /(main theme|title|opening|menu)/i.test(b.title) ? 1 : 0;
        return bPrio - aPrio;
      });
      for (const tr of tracks.slice(0, 5)) {
        candidates.push({
          title: `${tr.title} — ${album.title}`,
          url: '/api/theme/proxy?url=' + encodeURIComponent(tr.url),
          rawUrl: tr.url,
          source: "OST (Zophar's Domain)",
          duration: 0,
        });
      }
    }
  } catch {}
  return candidates;
}

async function resolveThemeMusic(
  item: GameItem | { id: string; title: string; appid?: number },
  customQuery?: string,
  sourceFilter: string = 'all',
) {
  const id = item.id;
  const srcMode = ['khinsider', 'zophar', 'youtube'].includes(sourceFilter) ? sourceFilter : 'all';
  if (!customQuery && srcMode === 'all' && musicCache[id]) {
    const existing = musicCache[id];
    const hasLocal = isLocalCachedFilePresent(existing.url);
    if (shouldSkipRemoteMusicFetch(existing, hasLocal)) {
      return existing;
    }
    if (existing.status === 'ok' && existing.url) {
      const sourceToCache = existing.candidates?.[0]?.rawUrl || existing.url;
      const localUrl = await cacheRemoteAsset(sourceToCache, 'music');
      if (isLocalCachedMediaUrl(localUrl)) {
        existing.url = localUrl;
        if (existing.candidates?.[0]) existing.candidates[0].url = localUrl;
        if (!mediaOverrides[id]) mediaOverrides[id] = {};
        mediaOverrides[id].music = localUrl;
        saveStoreSync();
      }
      return existing;
    }
  }

  const title = String(customQuery || titleOverrides[id] || item.title || '').trim();
  const info = metaCache[id] || {};
  const appid = item.appid || (typeof info.appid === 'number' ? info.appid : 0);
  const candidates: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];

  const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

  const tasks: Array<Promise<Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }>>> = [];

  if (srcMode === 'all' || srcMode === 'khinsider') {
    tasks.push(withTimeout(searchKhinsiderOst(title).catch(() => []), 3500, []));
  } else {
    tasks.push(Promise.resolve([]));
  }

  if (srcMode === 'all' || srcMode === 'zophar') {
    tasks.push(withTimeout(searchZopharOst(title).catch(() => []), 3500, []));
  } else {
    tasks.push(Promise.resolve([]));
  }

  if (srcMode === 'all' || srcMode === 'youtube') {
    tasks.push(
      withTimeout(
        searchYoutubeTheme(title + (customQuery ? '' : ' main theme ost'))
          .then((yt) =>
            yt.sort((a, b) => {
              const aFull = !a.duration || a.duration >= 60 ? 1 : 0;
              const bFull = !b.duration || b.duration >= 60 ? 1 : 0;
              return bFull - aFull || (b.duration || 0) - (a.duration || 0);
            }),
          )
          .catch(() => []),
        3800,
        [],
      ),
    );
  } else {
    tasks.push(Promise.resolve([]));
  }

  if (appid && srcMode === 'all') {
    tasks.push(
      withTimeout(
        (async () => {
          const out: Array<{ title: string; url: string; rawUrl?: string; source: string; duration?: number }> = [];
          try {
            const det = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english`, {}, 3500);
            const d = det?.[String(appid)]?.success ? det[String(appid)].data : null;
            const movies = Array.isArray(d?.movies) ? d.movies : [];
            for (const mv of movies.slice(0, 2)) {
              let murl = mv?.mp4?.['480'] || mv?.mp4?.max || mv?.webm?.['480'] || '';
              if (!murl && mv?.id) {
                const probe = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${mv.id}/movie480.mp4`;
                try {
                  const hr = await fetch(probe, { method: 'HEAD', signal: AbortSignal.timeout(2200) });
                  if (hr.ok) murl = probe;
                } catch {}
              }
              if (murl) {
                out.push({
                  title: String(mv.name || `${title} (Steam Preview)`),
                  url: '/api/theme/proxy?url=' + encodeURIComponent(murl),
                  rawUrl: murl,
                  source: 'Steam Store',
                  duration: 0,
                });
              }
            }
          } catch {}
          return out;
        })(),
        3800,
        [],
      ),
    );
  } else {
    tasks.push(Promise.resolve([]));
  }

  const [khRes, zpRes, ytRes, steamRes] = await Promise.all(tasks);
  candidates.push(...khRes, ...zpRes, ...ytRes);
  if (!candidates.length || customQuery || srcMode === 'all') {
    candidates.push(...steamRes);
  }

  // Priority 4: 30-second soundtrack previews only as last resort if no full-length track found
  if (!candidates.length) {
    const previews = await withTimeout(searchShortOstPreviews(title).catch(() => []), 2500, []);
    candidates.push(...previews);
  }

  let primaryUrl = candidates[0]?.url || '';
  if (!customQuery && candidates.length) {
    const sourceToCache = candidates[0].rawUrl || candidates[0].url;
    const cachedUrl = await cacheRemoteAsset(sourceToCache, 'music');
    if (isLocalCachedMediaUrl(cachedUrl)) {
      primaryUrl = cachedUrl;
      candidates[0].url = cachedUrl;
    }
  }

  const result = candidates.length
    ? { status: 'ok' as const, title: candidates[0].title, source: candidates[0].source, url: primaryUrl, candidates: candidates.slice(0, 8) }
    : { status: 'none' as const, title: '', source: '', url: '', candidates: [] };

  if (!customQuery) {
    musicCache[id] = result;
    if (result.status === 'ok' && isLocalCachedMediaUrl(result.url)) {
      if (!mediaOverrides[id]) mediaOverrides[id] = {};
      mediaOverrides[id].music = result.url;
    }
    saveStoreSync();
  }
  return result;
}

function buildBreadcrumbs(absPath: string) {
  if (!absPath) return [];
  const clean = absPath.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const crumbs = [{ name: '/', path: '/' }];
  if (clean === '/') return crumbs;
  let acc = '';
  for (const seg of clean.slice(1).split('/')) {
    acc += '/' + seg;
    crumbs.push({ name: seg, path: acc });
  }
  return crumbs;
}

function decoratePublicItem(g: GameItem | StorefrontCatalogItem) {
  const out: Record<string, unknown> = { ...g };
  if (typeof out.installed !== 'boolean') out.installed = true;
  if (titleOverrides[g.id]) out.title = titleOverrides[g.id];
  if (typeOverrides[g.id]) out.type = typeOverrides[g.id];
  if (inputBridgeOverrides[g.id]) out.inputBridge = inputBridgeOverrides[g.id];
  if (protonToolOverrides[g.id]) out.protonTool = protonToolOverrides[g.id];
  const baseMeta = metaCache[g.id] ? { ...metaCache[g.id] } : undefined;
  if (descriptionOverrides[g.id]) {
    out.description = descriptionOverrides[g.id];
    if (baseMeta) {
      baseMeta.description = descriptionOverrides[g.id];
    } else {
      out.metaInfo = { description: descriptionOverrides[g.id] };
    }
  }
  if (baseMeta) out.metaInfo = baseMeta;

  const baseMins = Number(g.playtimeMinutes || 0);
  const trackedMins = Number(customPlaytime[g.id] || 0);
  out.playtimeMinutes = baseMins + trackedMins;
  out.playtimeSource = (g as GameItem).playtimeSource || (trackedMins > 0 ? 'Tracked' : (g.type === 'game' ? g.source : ''));

  const mc = musicCache[g.id];
  if (mc) {
    out.themeMeta = mc;
    if (!out.music && mc.status === 'ok' && mc.url) {
      out.music = mc.url;
    }
  }

  const ov = mediaOverrides[g.id];
  if (ov) {
    for (const [k, p] of Object.entries(ov)) {
      if (/^(https?:\/\/|\/api\/|\/demo-art\/|data:)/i.test(p)) {
        out[k] = p;
      } else {
        out[k] = '/api/local-file?path=' + encodeURIComponent(p);
      }
    }
  }
  if (typeof out.grid === 'string' && out.grid.includes('gog-statics.com') && /_product_tile_256(\.[a-z0-9]+)$/i.test(out.grid)) {
    const orig = out.grid;
    out.grid = orig.replace(/_product_tile_256(\.[a-z0-9]+)$/i, '_product_card_v2_mobile_slider_639$1');
    if (!out.gridFallback) out.gridFallback = orig;
  }
  for (const kind of ['grid', 'hero'] as const) {
    const val = String(out[kind] || '').toLowerCase().split('?')[0];
    if (val.endsWith('.webm') || val.endsWith('.mp4')) {
      out[kind + 'IsVideo'] = true;
    }
  }
  return out;
}

function buildPublicLibrary() {
  const visibleBase = baseGames.filter((g) => !hiddenIds.has(g.id));
  const games = visibleBase.map((g) => decoratePublicItem(g));
  const showUninstalled = Boolean((uiConfig as any)?.showStorefrontUninstalled);
  if (showUninstalled && storefrontsState.catalog.length) {
    const presentIds = new Set(baseGames.map((g) => g.id));
    const presentAppids = new Set(baseGames.map((g) => g.appid).filter((a): a is number => typeof a === 'number' && a > 0));
    for (const catItem of storefrontsState.catalog) {
      if (catItem.installed) continue;
      if (hiddenIds.has(catItem.id)) continue;
      if (presentIds.has(catItem.id)) continue;
      if (catItem.appid && presentAppids.has(catItem.appid)) continue;
      games.push(decoratePublicItem(catItem));
    }
  }
  return {
    live: true,
    version: APP_VERSION,
    meta: {
      steam_found: true,
      games: games.filter((x) => x.type === 'game').length,
      apps: games.filter((x) => x.type === 'app').length,
      added: games.filter((x) => x.added).length,
      hidden: hiddenIds.size,
      uninstalled: storefrontsState.catalog.filter((c) => !c.installed).length,
    },
    games,
    ui: uiConfig,
  };
}

function saveDataUrlAsset(itemId: string, kind: string, dataUrl: string): string | null {
  const m = /^data:image\/([a-z0-9+.-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const sub = m[1].toLowerCase();
  const ext = sub.includes('svg') ? 'svg' : (sub.includes('png') ? 'png' : (sub.includes('webp') ? 'webp' : (sub.includes('gif') ? 'gif' : 'jpg')));
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > 20 * 1024 * 1024) return null;
  fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  const safeId = String(itemId || 'item').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKind = String(kind || 'grid').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${safeId}-${safeKind}-${hash}.${ext}`;
  const target = path.join(MEDIA_CACHE_DIR, filename);
  fs.writeFileSync(target, buf);
  return `/api/cached-media/${filename}`;
}

function matchesMode(entry: VirtualEntry, mode: string) {
  if (entry.dir) return true;
  if (mode === 'all') return true;
  if (mode === 'exec') return ['exe', 'sh', 'appimage', 'desktop', 'bin'].includes(entry.kind);
  return entry.kind === mode;
}

const app = express();
app.use(express.json({ limit: '25mb' }));

// Serve demo artwork, cached device media, and buildslate-de static assets
app.use('/demo-art', express.static(DEMO_ART_DIR));
app.use('/api/cached-media', express.static(MEDIA_CACHE_DIR, { maxAge: '365d', immutable: true }));
app.use('/js', express.static(path.join(LAUNCHER_DIR, 'js')));

app.get('/api/cache/stats', (_req: Request, res: Response) => {
  let files = 0;
  let totalBytes = 0;
  try {
    for (const f of fs.readdirSync(MEDIA_CACHE_DIR)) {
      if (f.endsWith('.tmp')) continue;
      const st = fs.statSync(path.join(MEDIA_CACHE_DIR, f));
      if (st.isFile()) {
        files++;
        totalBytes += st.size;
      }
    }
  } catch {}
  res.json({
    ok: true,
    files,
    totalBytes,
    cachedInfoCount: Object.values(metaCache).filter((m) => m && m.infoChecked).length,
    cachedMusicCount: Object.values(musicCache).filter((m) => m && m.status === 'ok' && isLocalCachedFilePresent(m.url)).length,
  });
});

app.get(['/', '/index.html'], (_req: Request, res: Response) => {
  res.sendFile(path.join(LAUNCHER_DIR, 'index.html'));
});
app.get('/styles.css', (_req: Request, res: Response) => {
  res.sendFile(path.join(LAUNCHER_DIR, 'styles.css'));
});
app.get('/icon.svg', (_req: Request, res: Response) => {
  res.sendFile(path.join(LAUNCHER_DIR, 'icon.svg'));
});
app.get('/library.js', (_req: Request, res: Response) => {
  res.type('application/javascript').send('window.LIBRARY = ' + JSON.stringify(buildPublicLibrary()) + ';\n');
});

app.get('/api/library', (_req: Request, res: Response) => {
  res.json(buildPublicLibrary());
});

app.get('/api/launch-status', (_req: Request, res: Response) => {
  if (simulatedRun && Date.now() >= simulatedRun.until) {
    simulatedRun = null;
  }
  const elapsed = simulatedRun ? (30000 - (simulatedRun.until - Date.now())) : 0;
  const phase = simulatedRun ? (elapsed < 1200 ? 'Waiting for game window…' : 'Game active') : '';
  res.json({
    ok: true,
    running: Boolean(simulatedRun),
    bridgeMode: simulatedRun?.bridgeMode || 'off',
    title: simulatedRun?.title || '',
    launchPhase: phase,
    guideToggleSeq: previewGuideToggleSeq,
    guideOpen: previewGuideOpen,
    nativeGuideLayer: false,
    osdBanner: null,
    mouseModeActive: previewMouseModeActive,
    mouseModeSeq: previewMouseModeSeq,
    canExitFocused: Boolean(simulatedRun),
    focusedTitle: simulatedRun?.title || '',
  });
});

app.get('/api/steam/config-status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    steamFound: true,
    needsSilentConfig: previewSteamNeedsSilentConfig,
    bigPictureStartup: previewSteamNeedsSilentConfig,
    startMinimized: !previewSteamNeedsSilentConfig,
    steamcmdAvailable: true,
    filesChecked: 2,
  });
});

app.post('/api/steam/apply-silent-config', (req: Request, res: Response) => {
  if (!req.body?.confirmed) {
    res.status(400).json({ ok: false, error: 'Explicit user confirmation required' });
    return;
  }
  previewSteamNeedsSilentConfig = false;
  res.json({
    ok: true,
    patchedFiles: 2,
    message: 'Backed up local Steam configs (.bak) and enabled silent minimized startup',
  });
});

app.post('/api/system/mouse-mode', (req: Request, res: Response) => {
  const reqVal = typeof req.body?.active === 'boolean'
    ? req.body.active
    : (typeof req.body?.enabled === 'boolean' ? req.body.enabled : !previewMouseModeActive);
  previewMouseModeActive = reqVal;
  previewMouseModeSeq += 1;
  res.json({
    ok: true,
    enabled: previewMouseModeActive,
    active: previewMouseModeActive,
    seq: previewMouseModeSeq,
    mouseModeActive: previewMouseModeActive,
    mouseModeSeq: previewMouseModeSeq,
    message: previewMouseModeActive ? 'Virtual Mouse: ON' : 'Virtual Mouse: OFF',
  });
});

app.get('/api/steamcmd/status', (_req: Request, res: Response) => {
  res.json({ ok: true, ...previewSteamCmdState });
});

app.post('/api/steamcmd/install', (_req: Request, res: Response) => {
  previewSteamCmdState.installing = false;
  previewSteamCmdState.installed = true;
  previewSteamCmdState.status = 'Installed';
  res.json({
    ok: true,
    ...previewSteamCmdState,
    message: 'SteamCMD installed to ~/.local/share/buildslate-de/steamcmd — complete one-time Steam sign-in below.',
  });
});

app.post('/api/steamcmd/login', (req: Request, res: Response) => {
  const username = String(req.body?.username || '').trim();
  if (!username) {
    res.status(400).json({ ok: false, ...previewSteamCmdState, error: 'Enter your Steam username' });
    return;
  }
  previewSteamCmdState.installed = true;
  previewSteamCmdState.loggedIn = true;
  previewSteamCmdState.username = username;
  previewSteamCmdState.status = 'Ready';
  res.json({
    ok: true,
    ...previewSteamCmdState,
    message: `Signed into SteamCMD as ${username} (token cached; password not stored).`,
  });
});

app.get('/api/system/vpn-scan-downloads', (_req: Request, res: Response) => {
  res.json({ ok: true, files: previewVpnDetectedConfs });
});

app.post('/api/system/surfshark-import', (req: Request, res: Response) => {
  const confPath = String(req.body?.path || '').trim();
  if (!confPath || !confPath.toLowerCase().endsWith('.conf')) {
    res.status(400).json({ ok: false, error: 'Please select a valid WireGuard .conf file' });
    return;
  }
  previewQuickState.surfsharkAvailable = true;
  previewQuickState.surfsharkEnabled = true;
  res.json({
    ok: true,
    surfsharkAvailable: true,
    surfsharkEnabled: true,
    message: `Imported ${path.basename(confPath)} and connected VPN`,
  });
});

app.get('/api/config', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    ui: uiConfig,
    config: {
      steam_autostart: true,
      ui: uiConfig,
      media_overrides: mediaOverrides,
      title_overrides: titleOverrides,
      description_overrides: descriptionOverrides,
      type_overrides: typeOverrides,
      input_bridge_overrides: inputBridgeOverrides,
    },
  });
});

app.post('/api/config', (req: Request, res: Response) => {
  if (!req.body || typeof req.body.ui !== 'object') {
    res.status(400).json({ error: 'ui must be an object' });
    return;
  }
  uiConfig = req.body.ui;
  scheduleStoreSave();
  res.json({ ok: true });
});

app.get('/api/config/export', (_req: Request, res: Response) => {
  res.setHeader('Content-Disposition', 'attachment; filename="buildslate-de-config.json"');
  res.json({
    steam_autostart: true,
    ui: uiConfig,
    media_overrides: mediaOverrides,
    title_overrides: titleOverrides,
    description_overrides: descriptionOverrides,
    type_overrides: typeOverrides,
    input_bridge_overrides: inputBridgeOverrides,
  });
});

app.post('/api/config/import', (req: Request, res: Response) => {
  const cfg = req.body && req.body.config;
  if (!cfg || typeof cfg !== 'object') {
    res.status(400).json({ error: 'Invalid config.json object' });
    return;
  }
  if (cfg.ui && typeof cfg.ui === 'object') uiConfig = cfg.ui;
  if (cfg.description_overrides && typeof cfg.description_overrides === 'object') {
    Object.assign(descriptionOverrides, cfg.description_overrides);
  }
  if (cfg.input_bridge_overrides && typeof cfg.input_bridge_overrides === 'object') {
    Object.assign(inputBridgeOverrides, cfg.input_bridge_overrides);
  }
  saveStoreSync();
  res.json({ ok: true, library: buildPublicLibrary() });
});

app.get('/api/places', (_req: Request, res: Response) => {
  res.json({ places: PLACES });
});

const PREVIEW_SCANNER_APPS = [
  { id: 'native-firefox', title: 'Firefox Web Browser', type: 'app', source: 'Desktop App', _kind: 'custom', _path: '/usr/bin/firefox' },
  { id: 'native-vlc', title: 'VLC Media Player', type: 'app', source: 'Desktop App', _kind: 'custom', _path: '/usr/bin/vlc' },
  { id: 'flatpak-retroarch', title: 'RetroArch', type: 'game', source: 'Flatpak', _kind: 'custom', _argv: ['flatpak', 'run', 'org.libretro.RetroArch'] },
  { id: 'flatpak-heroic', title: 'Heroic Games Launcher', type: 'app', source: 'Flatpak', _kind: 'custom', _argv: ['flatpak', 'run', 'com.heroicgameslauncher.hgl'] },
  { id: 'snap-discord', title: 'Discord', type: 'app', source: 'Snap', _kind: 'custom', _argv: ['discord'] },
  { id: 'flatpak-moonlight', title: 'Moonlight Game Streaming', type: 'app', source: 'Flatpak', _kind: 'custom', _argv: ['flatpak', 'run', 'com.moonlight_stream.Moonlight'] },
];

const previewUninstalledScannerIds = new Set<string>();

app.get('/api/system/scanner', (_req: Request, res: Response) => {
  const existingTitles = new Set(baseGames.map((g) => (titleOverrides[g.id] || g.title).trim().toLowerCase()));
  const existingPaths = new Set(baseGames.map((g) => g.path).filter(Boolean));
  const existingArgvs = new Set(baseGames.map((g) => (Array.isArray(g._argv) ? g._argv.join(' ') : '')).filter(Boolean));
  const apps = PREVIEW_SCANNER_APPS
    .filter((a) => !previewUninstalledScannerIds.has(a.id))
    .map((a) => ({
      ...a,
      alreadyAdded: Boolean(
        (a._path && existingPaths.has(a._path))
        || (a._argv && existingArgvs.has(a._argv.join(' ')))
        || existingTitles.has(a.title.toLowerCase()),
      ),
    }));
  res.json({ ok: true, apps });
});

app.post('/api/system/install-app', async (req: Request, res: Response) => {
  const appInfo = req.body && req.body.app;
  if (!appInfo || !appInfo.title) {
    res.status(400).json({ error: 'Invalid app info' });
    return;
  }
  const cleanTitle = String(appInfo.title).trim();
  const argv = Array.isArray(appInfo._argv) ? appInfo._argv.map(String) : undefined;
  const appPath = String(appInfo._path || '');
  const dup = baseGames.find((g) => (
    (appPath && g.path === appPath)
    || (argv && Array.isArray(g._argv) && g._argv.join(' ') === argv.join(' '))
    || ((titleOverrides[g.id] || g.title).trim().toLowerCase() === cleanTitle.toLowerCase())
  ));
  if (dup) {
    res.json({ ok: true, id: dup.id, title: dup.title, duplicate: true });
    return;
  }
  const effType: 'game' | 'app' = appInfo.type === 'game' ? 'game' : 'app';
  const id = 'custom-' + cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) + '-' + Date.now().toString().slice(-4);
  const newGame: GameItem = {
    id,
    title: cleanTitle,
    type: effType,
    source: String(appInfo.source || 'Added'),
    color: effType === 'game' ? '#0f766e' : '#0284c7',
    path: appPath || (argv ? argv.join(' ') : ''),
    _argv: argv,
    added: true,
    installed: true,
  };
  addedGames.push(newGame);
  baseGames.push(newGame);

  if (appInfo.grid || appInfo.hero || appInfo.logo) {
    if (!mediaOverrides[id]) mediaOverrides[id] = {};
    (['grid', 'hero', 'logo'] as const).forEach((k) => {
      const val = appInfo[k];
      if (!val) return;
      const raw = String(val);
      if (raw.startsWith('data:')) {
        const saved = saveDataUrlAsset(id, k, raw);
        if (saved) mediaOverrides[id][k] = saved;
      } else {
        mediaOverrides[id][k] = raw;
      }
    });
  }
  if (appInfo.sgdbId) {
    metaCache[id] = {
      ...(metaCache[id] || {}),
      sgdbId: Number(appInfo.sgdbId) || undefined,
      source: 'Prepared',
    };
  }
  if (appInfo.musicDisabled) {
    musicCache[id] = { status: 'disabled', title: '', source: '', url: '', candidates: [] };
    const muted = Array.isArray((uiConfig as any).mutedThemeIds) ? (uiConfig as any).mutedThemeIds : [];
    if (!muted.includes(id)) muted.push(id);
    (uiConfig as any).mutedThemeIds = muted;
  } else if (appInfo.music) {
    const musicUrl = String(appInfo.music);
    const musicTitle = String(appInfo.musicTitle || cleanTitle + ' Theme');
    const musicSource = String(appInfo.musicSource || 'User Picked');
    musicCache[id] = {
      status: 'ok',
      url: musicUrl,
      title: musicTitle,
      source: musicSource,
      candidates: [{ title: musicTitle, url: musicUrl, source: musicSource }],
    };
  }
  if (Array.isArray(appInfo.tabAssignments)) {
    const curAssignments = (uiConfig as any).tabAssignments && typeof (uiConfig as any).tabAssignments === 'object'
      ? (uiConfig as any).tabAssignments
      : {};
    curAssignments[id] = appInfo.tabAssignments.map(String).filter(Boolean);
    (uiConfig as any).tabAssignments = curAssignments;
  }
  if (Array.isArray(appInfo.customTabIds) && Array.isArray((uiConfig as any).customTabs)) {
    const wantedCt = new Set(appInfo.customTabIds.map(String));
    for (const ct of (uiConfig as any).customTabs) {
      if (ct && wantedCt.has(String(ct.id))) {
        const list = Array.isArray(ct.itemIds) ? ct.itemIds : [];
        if (!list.includes(id)) list.push(id);
        ct.itemIds = list;
      }
    }
  }

  try {
    await Promise.race([
      ensureItemSgdbArtwork(newGame),
      new Promise((resolve) => setTimeout(resolve, 3500)),
    ]);
  } catch {}
  saveStoreSync();
  res.json({ ok: true, id, title: cleanTitle, type: effType, source: newGame.source });
});

/* ---------- Storefronts (Steam / GOG / Epic) & Hidden Games Endpoints ---------- */
const PREVIEW_STEAM_OWNED: SteamOwnedGameEntry[] = [
  { appid: 1145360, title: 'Hades', playtimeMinutes: 2898 },
  { appid: 504230, title: 'Celeste', playtimeMinutes: 875 },
  { appid: 367520, title: 'Hollow Knight', playtimeMinutes: 2012 },
  { appid: 1091500, title: 'Cyberpunk 2077', playtimeMinutes: 0 },
  { appid: 413150, title: 'Stardew Valley', playtimeMinutes: 640 },
];

const PREVIEW_GOG_CATALOG: StorefrontCatalogItem[] = [
  {
    id: 'gog-1423049311',
    title: 'Cyberpunk 2077 (GOG)',
    type: 'game',
    source: 'GOG',
    color: '#6d28d9',
    installed: false,
    storeApp: '1423049311',
    grid: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/library_600x900_2x.jpg',
    gridFallback: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/library_600x900.jpg',
    hero: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/library_hero.jpg',
  },
  {
    id: 'gog-1454315831',
    title: 'Disco Elysium — The Final Cut',
    type: 'game',
    source: 'GOG',
    color: '#7c3aed',
    installed: false,
    storeApp: '1454315831',
    grid: 'https://cdn.cloudflare.steamstatic.com/steam/apps/632470/library_600x900_2x.jpg',
    gridFallback: 'https://cdn.cloudflare.steamstatic.com/steam/apps/632470/library_600x900.jpg',
    hero: 'https://cdn.cloudflare.steamstatic.com/steam/apps/632470/library_hero.jpg',
  },
];

const PREVIEW_EPIC_CATALOG: StorefrontCatalogItem[] = [
  { id: 'epic-alanwake2', title: 'Alan Wake 2', type: 'game', source: 'Epic', color: '#334155', installed: false, storeApp: 'alanwake2' },
  { id: 'epic-rocketleague', title: 'Rocket League', type: 'game', source: 'Epic', color: '#1d4ed8', installed: false, storeApp: 'Sugar' },
];

const PREVIEW_AMAZON_CATALOG: StorefrontCatalogItem[] = [
  { id: 'amazon-fallout76', title: 'Fallout 76 (Amazon)', type: 'game', source: 'Amazon Games', color: '#c2410c', installed: false, storeApp: 'amzn1.adg.product.fallout76' },
  { id: 'amazon-chivalry2', title: 'Chivalry 2', type: 'game', source: 'Amazon Games', color: '#9a3412', installed: false, storeApp: 'amzn1.adg.product.chivalry2' },
];

const PREVIEW_EXTRA_HUB_ITEMS: StorefrontCatalogItem[] = [
  { id: 'luna-hub', title: 'Amazon Luna Cloud Hub', type: 'app', source: 'Amazon Luna', color: '#7e22ce', installed: true, runner: 'webapp', launchUrl: 'https://luna.amazon.com' },
  { id: 'luna-fortnite', title: 'Fortnite (Amazon Luna)', type: 'game', source: 'Amazon Luna', color: '#6b21a8', installed: true, runner: 'webapp', launchUrl: 'https://luna.amazon.com/game/fortnite/B09G9S3K1C' },
  { id: 'psremote-hub', title: 'Chiaki-ng (PS Remote Play Hub)', type: 'app', source: 'PS Remote Play', color: '#1d4ed8', installed: true, runner: 'psremote' },
  { id: 'steamlink-hub', title: 'Steam Link', type: 'app', source: 'Steam Link', color: '#0369a1', installed: true, runner: 'steamlink' },
  { id: 'xboxgp-greenlight', title: 'Xbox Game Pass (Greenlight)', type: 'app', source: 'Xbox Game Pass', color: '#15803d', installed: true, runner: 'xboxgp-greenlight' },
];

function mergedStorefrontCatalog(): StorefrontCatalogItem[] {
  const map = new Map<string, StorefrontCatalogItem>();
  for (const h of PREVIEW_EXTRA_HUB_ITEMS) map.set(h.id, h);
  for (const sc of (storefrontsState.luna.shortcuts || [])) {
    map.set(sc.id, { id: sc.id, title: sc.title, type: 'game', source: 'Amazon Luna', color: '#7e22ce', installed: true, runner: 'webapp', launchUrl: sc.url });
  }
  for (const sc of (storefrontsState.xboxgp.shortcuts || [])) {
    map.set(sc.id, { id: sc.id, title: sc.title, type: 'game', source: 'Xbox Game Pass', color: '#15803d', installed: true, runner: 'webapp', launchUrl: sc.url });
  }
  for (const con of (storefrontsState.psremote.consoles || [])) {
    const cid = 'psremote-console-' + con.host.replace(/[^a-zA-Z0-9]+/g, '-');
    map.set(cid, {
      id: cid,
      title: `${con.nickname || 'PlayStation'} (${con.consoleType || 'PS5'})`,
      type: 'app',
      source: 'PS Remote Play',
      color: '#1d4ed8',
      installed: true,
      runner: 'psremote',
      storeApp: con.host,
    });
  }
  for (const c of storefrontsState.catalog) map.set(c.id, c);
  return Array.from(map.values());
}

function findItemOrCatalog(id: string): GameItem | StorefrontCatalogItem | undefined {
  const sid = String(id || '').trim();
  if (!sid) return undefined;
  return baseGames.find((g) => g.id === sid) || mergedStorefrontCatalog().find((c) => c.id === sid);
}

function getStorefrontSummary() {
  const fullCatRaw = mergedStorefrontCatalog();
  const fullCat = fullCatRaw.map((c) => decoratePublicItem(c));
  const countSource = (src: StorefrontCatalogItem['source']) => ({
    total: baseGames.filter((g) => g.source === src).length + fullCatRaw.filter((c) => c.source === src && !baseGames.some((b) => b.id === c.id)).length,
    uninstalled: fullCatRaw.filter((c) => c.source === src && !c.installed).length,
  });
  const st = countSource('Steam');
  const go = countSource('GOG');
  const ep = countSource('Epic');
  const am = countSource('Amazon Games');
  const lu = countSource('Amazon Luna');
  const ps = countSource('PS Remote Play');
  const sl = countSource('Steam Link');
  const xb = countSource('Xbox Game Pass');
  const counts = {
    steam: st.total,
    steamUninstalled: st.uninstalled,
    gog: go.total,
    gogUninstalled: go.uninstalled,
    epic: ep.total,
    epicUninstalled: ep.uninstalled,
    amazon: am.total,
    amazonUninstalled: am.uninstalled,
    luna: lu.total,
    lunaUninstalled: lu.uninstalled,
    psremote: ps.total,
    psremoteUninstalled: ps.uninstalled,
    steamlink: sl.total,
    steamlinkUninstalled: sl.uninstalled,
    xboxgp: xb.total,
    xboxgpUninstalled: xb.uninstalled,
  };
  return {
    ok: true,
    steam: {
      steamId: storefrontsState.steam.steamId,
      apiKeySet: Boolean(storefrontsState.steam.apiKey),
      connected: storefrontsState.steam.connected,
      autoDetected: storefrontsState.steam.autoDetected,
      username: storefrontsState.steam.username,
    },
    gog: { ...storefrontsState.gog, heroicAvailable: false, heroicDetected: false, gogdlAvailable: false },
    epic: { ...storefrontsState.epic, heroicAvailable: false, heroicDetected: false, legendaryAvailable: false },
    amazon: { ...storefrontsState.amazon, heroicAvailable: false, heroicDetected: false, nileAvailable: true },
    heroicDetected: false,
    luna: { ...storefrontsState.luna },
    psremote: {
      ...storefrontsState.psremote,
      installed: Boolean(storefrontsState.psremote.clientDetected ?? storefrontsState.psremote.clientAvailable),
      clientAvailable: Boolean(storefrontsState.psremote.clientDetected ?? storefrontsState.psremote.clientAvailable),
      clientDetected: Boolean(storefrontsState.psremote.clientDetected ?? storefrontsState.psremote.clientAvailable),
    },
    steamlink: {
      ...storefrontsState.steamlink,
      installed: Boolean(storefrontsState.steamlink.clientDetected ?? storefrontsState.steamlink.clientAvailable),
      clientAvailable: Boolean(storefrontsState.steamlink.clientDetected ?? storefrontsState.steamlink.clientAvailable),
      clientDetected: Boolean(storefrontsState.steamlink.clientDetected ?? storefrontsState.steamlink.clientAvailable),
    },
    xboxgp: {
      ...storefrontsState.xboxgp,
      installed: Boolean(storefrontsState.xboxgp.greenlightDetected ?? storefrontsState.xboxgp.greenlightAvailable),
      greenlightAvailable: Boolean(storefrontsState.xboxgp.greenlightDetected ?? storefrontsState.xboxgp.greenlightAvailable),
      greenlightDetected: Boolean(storefrontsState.xboxgp.greenlightDetected ?? storefrontsState.xboxgp.greenlightAvailable),
    },
    counts,
    catalog: fullCat,
  };
}

let previewOAuthState: {
  active: boolean;
  store: string;
  status: string;
  oauthStatus: string;
  message: string;
  error: string;
  user: string;
  count: number;
  authUrl: string;
} = {
  active: false,
  store: '',
  status: 'idle',
  oauthStatus: 'idle',
  message: '',
  error: '',
  user: '',
  count: 0,
  authUrl: '',
};

app.get('/api/gamepad-state', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    connected: false,
    name: '',
    driver: '',
    vendor: '',
    product: '',
    protocol: 'standard',
    hasSeparatePaddles: false,
    paddleSource: 'none',
    evdevKeycodes: [],
    index: 0,
    axes: [0, 0, 0, 0],
    buttons: new Array(32).fill(0),
    timestamp: Date.now(),
  });
});

app.get('/api/gamepad/diagnostics', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    xoneLoaded: false,
    xpadLoaded: false,
    devices: [],
  });
});

app.get('/api/storefronts/status', (_req: Request, res: Response) => {
  res.json(getStorefrontSummary());
});

app.get('/api/storefronts/oauth/status', (_req: Request, res: Response) => {
  if (previewOAuthState.status === 'done') {
    const stNow = getStorefrontSummary();
    res.json({ ...previewOAuthState, ...stNow, status: stNow, oauthStatus: 'done' });
    return;
  }
  res.json({ ok: true, ...previewOAuthState });
});

app.post('/api/storefronts/oauth/start', (req: Request, res: Response) => {
  const body = req.body || {};
  const stKey = String(body.store || body.provider || '').trim().toLowerCase();
  if (!['gog', 'epic', 'amazon'].includes(stKey)) {
    res.status(400).json({ ok: false, error: 'Direct sign-in supports GOG, Epic, and Amazon Games' });
    return;
  }
  const authUrl = stKey === 'gog'
    ? 'https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https%3A%2F%2Fembed.gog.com%2Fon_login_success%3Forigin%3Dclient&response_type=code&layout=client2'
    : (stKey === 'epic'
      ? 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fwww.epicgames.com%2Fid%2Fapi%2Fredirect%3FclientId%3D34a02cf8f4414e29b15921876da36f9a%26responseType%3Dcode'
      : 'https://www.amazon.com/ap/signin?openid.pape.max_auth_age=0&openid.return_to=https%3A%2F%2Fwww.amazon.com%2F&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=amzn_sonic_games_launcher&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0');

  previewOAuthState = {
    active: true,
    store: stKey,
    status: 'waiting',
    oauthStatus: 'waiting',
    message: 'Sign in using the browser window that opens, or paste the redirect URL / code below to sync your games.',
    error: '',
    user: '',
    count: 0,
    authUrl,
  };

  if (stKey === 'amazon') {
    setTimeout(() => {
      if (!previewOAuthState.active || previewOAuthState.store !== 'amazon') return;
      storefrontsState.amazon = { connected: true, username: 'Amazon Games Account' };
      for (const g of PREVIEW_AMAZON_CATALOG) {
        if (!storefrontsState.catalog.some((c) => c.id === g.id)) {
          storefrontsState.catalog.push({ ...g });
        }
      }
      saveStoreSync();
      previewOAuthState = {
        ...previewOAuthState,
        active: false,
        status: 'done',
        oauthStatus: 'done',
        user: storefrontsState.amazon.username,
        count: PREVIEW_AMAZON_CATALOG.length,
        message: `Signed into Amazon Games (${PREVIEW_AMAZON_CATALOG.length} games synced)`,
      };
    }, 800);
  }

  res.json({ ok: true, ...previewOAuthState });
});

app.post('/api/storefronts/oauth/complete', (req: Request, res: Response) => {
  const body = req.body || {};
  const stKey = String(body.store || body.provider || '').trim().toLowerCase();
  const rawCode = String(body.code || body.url || '').trim();
  if (!['gog', 'epic', 'amazon'].includes(stKey)) {
    res.status(400).json({ ok: false, error: 'Unsupported storefront' });
    return;
  }

  let synced = 0;
  let user = '';
  if (stKey === 'gog') {
    const code = parseStorefrontOAuthCode('gog', rawCode);
    if (!code) {
      res.status(400).json({ ok: false, error: 'Paste the full GOG redirect URL (embed.gog.com/on_login_success?code=...) or authorization code' });
      return;
    }
    user = 'GOG Account';
    storefrontsState.gog = { connected: true, username: user, email: '' };
    const existingGog = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextGog = PREVIEW_GOG_CATALOG.map((item) => ({ ...item, installed: existingGog.has(item.title.toLowerCase()) }));
    storefrontsState.catalog = [...storefrontsState.catalog.filter((c) => c.source !== 'GOG'), ...nextGog];
    synced = nextGog.length;
  } else if (stKey === 'epic') {
    const code = parseStorefrontOAuthCode('epic', rawCode);
    if (!code) {
      res.status(400).json({ ok: false, error: 'Paste the Epic redirect JSON/URL containing authorizationCode' });
      return;
    }
    user = 'Epic Account';
    storefrontsState.epic = { connected: true, username: user, accountId: code.slice(0, 16) };
    const existingEpic = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextEpic = PREVIEW_EPIC_CATALOG.map((item) => ({ ...item, installed: existingEpic.has(item.title.toLowerCase()) }));
    storefrontsState.catalog = [...storefrontsState.catalog.filter((c) => c.source !== 'Epic'), ...nextEpic];
    synced = nextEpic.length;
  } else {
    user = 'Amazon Games Account';
    storefrontsState.amazon = { connected: true, username: user };
    const existingAm = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextAm = PREVIEW_AMAZON_CATALOG.map((item) => ({ ...item, installed: existingAm.has(item.title.toLowerCase()) }));
    storefrontsState.catalog = [...storefrontsState.catalog.filter((c) => c.source !== 'Amazon Games'), ...nextAm];
    synced = nextAm.length;
  }

  saveStoreSync();
  const msg = `Signed into ${stKey === 'gog' ? 'GOG' : (stKey === 'epic' ? 'Epic Games' : 'Amazon Games')} (${synced} games synced)`;
  previewOAuthState = {
    active: false,
    store: stKey,
    status: 'done',
    oauthStatus: 'done',
    message: msg,
    error: '',
    user,
    count: synced,
    authUrl: '',
  };
  const stNow = getStorefrontSummary();
  res.json({
    ...stNow,
    oauthStatus: 'done',
    user,
    synced,
    message: msg,
    status: stNow,
  });
});

app.post('/api/storefronts/oauth/cancel', (_req: Request, res: Response) => {
  previewOAuthState = {
    ...previewOAuthState,
    active: false,
    status: 'cancelled',
    oauthStatus: 'cancelled',
    message: 'Sign-in cancelled',
  };
  res.json({ ok: true, oauthStatus: 'cancelled' });
});

app.post('/api/storefronts/link', async (req: Request, res: Response) => {
  const body = req.body || {};
  const store = String(body.store || body.provider || '').trim().toLowerCase();
  const action = String(body.action || 'link').trim().toLowerCase();

  if (!['steam', 'gog', 'epic', 'amazon', 'luna', 'psremote', 'steamlink', 'xboxgp'].includes(store)) {
    res.status(400).json({ error: 'Unknown storefront provider' });
    return;
  }

  if (store === 'steam') {
    if (action === 'unlink') {
      storefrontsState.steam = { steamId: '', apiKey: '', connected: false, autoDetected: false, username: '' };
      storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.source !== 'Steam');
      saveStoreSync();
      res.json({ ok: true, status: getStorefrontSummary(), message: 'Unlinked Steam account' });
      return;
    }
    const rawId = String(body.steamId || '').trim();
    const rawKey = typeof body.apiKey === 'string'
      ? body.apiKey.trim()
      : (typeof body.steamApiKey === 'string' ? body.steamApiKey.trim() : undefined);
    if (action === 'autodetect' || !rawId) {
      storefrontsState.steam.steamId = storefrontsState.steam.steamId || '76561198000000000';
      storefrontsState.steam.connected = true;
      storefrontsState.steam.autoDetected = true;
      storefrontsState.steam.username = storefrontsState.steam.username || 'Steam Deck Player (Preview)';
    } else {
      if (!/^\d{17}$/.test(rawId)) {
        res.status(400).json({ error: 'SteamID64 must be a 17-digit number (e.g. 76561198...)' });
        return;
      }
      storefrontsState.steam.steamId = rawId;
      storefrontsState.steam.connected = true;
      storefrontsState.steam.autoDetected = false;
      storefrontsState.steam.username = `Steam (${rawId.slice(-4)})`;
    }
    if (rawKey !== undefined) {
      storefrontsState.steam.apiKey = rawKey;
    }
    saveStoreSync();
    res.json({ ok: true, status: getStorefrontSummary(), message: action === 'autodetect' ? 'Auto-detected Steam account' : 'Linked Steam account' });
    return;
  }

  if (store === 'gog') {
    if (action === 'unlink') {
      storefrontsState.gog = { connected: false, username: '', email: '' };
      storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.source !== 'GOG');
    } else if (action === 'heroic-login' || action === 'login-web') {
      res.json({
        ok: true,
        opened: true,
        status: getStorefrontSummary(),
        message: 'Opened GOG sign-in — sign in and enter your GOG username or sync Heroic credentials',
      });
      return;
    } else {
      const uname = String(body.username || body.email || '').trim();
      if (!uname) {
        res.status(400).json({ ok: false, error: 'Sign into GOG first or enter your GOG username — no local GOG credentials found.' });
        return;
      }
      storefrontsState.gog = { connected: true, username: uname, email: String(body.email || '').trim() };
    }
    saveStoreSync();
    res.json({
      ok: true,
      status: getStorefrontSummary(),
      message: action === 'unlink' ? 'Unlinked GOG account' : 'Linked GOG account',
    });
    return;
  }

  if (store === 'epic') {
    if (action === 'unlink') {
      storefrontsState.epic = { connected: false, username: '', accountId: '' };
      storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.source !== 'Epic');
    } else if (action === 'heroic-login' || action === 'login-web') {
      res.json({
        ok: true,
        opened: true,
        status: getStorefrontSummary(),
        message: 'Opened Epic Games sign-in — sign in and enter your Epic display name or sync Heroic credentials',
      });
      return;
    } else {
      const uname = String(body.username || '').trim();
      if (!uname) {
        res.status(400).json({ ok: false, error: 'Sign into Epic Games first or enter your Epic display name — no local Epic credentials found.' });
        return;
      }
      storefrontsState.epic = { connected: true, username: uname, accountId: String(body.accountId || '').trim() };
    }
    saveStoreSync();
    res.json({
      ok: true,
      status: getStorefrontSummary(),
      message: action === 'unlink' ? 'Unlinked Epic Games account' : 'Linked Epic Games account',
    });
    return;
  }

  if (store === 'amazon') {
    if (action === 'unlink') {
      storefrontsState.amazon = { connected: false, username: '' };
      storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.source !== 'Amazon Games');
    } else {
      storefrontsState.amazon = { connected: true, username: String(body.username || 'Amazon Games (Heroic)').trim() || 'Amazon Games' };
    }
    saveStoreSync();
    res.json({ ok: true, status: getStorefrontSummary(), message: action === 'unlink' ? 'Unlinked Amazon Games' : 'Connected Amazon Games' });
    return;
  }

  const labelMap: Record<string, string> = {
    luna: 'Amazon Luna',
    psremote: 'PS Remote Play',
    steamlink: 'Steam Link',
    xboxgp: 'Xbox Game Pass',
  };
  const slot = (storefrontsState as any)[store];
  if (slot) {
    slot.connected = action !== 'unlink';
    if (body.username) slot.username = String(body.username).trim();
  }
  saveStoreSync();
  res.json({
    ok: true,
    status: getStorefrontSummary(),
    message: action === 'unlink' ? `Disconnected ${labelMap[store]}` : `Connected ${labelMap[store]}`,
  });
});

app.post('/api/storefronts/sync', async (req: Request, res: Response) => {
  const body = req.body || {};
  const store = String(body.store || body.provider || 'all').toLowerCase();
  if (typeof body.steamId === 'string' && /^\d{17}$/.test(body.steamId.trim())) {
    storefrontsState.steam.steamId = body.steamId.trim();
    storefrontsState.steam.connected = true;
    storefrontsState.steam.username = storefrontsState.steam.username || `Steam (${storefrontsState.steam.steamId.slice(-4)})`;
  }
  const reqKey = typeof body.apiKey === 'string'
    ? body.apiKey.trim()
    : (typeof body.steamApiKey === 'string' ? body.steamApiKey.trim() : '');
  if (reqKey) {
    storefrontsState.steam.apiKey = reqKey;
  }
  const addedUninstalled: number[] = [0];

  if (store === 'all' || store === 'steam') {
    let owned: SteamOwnedGameEntry[] = [];
    const sid = storefrontsState.steam.steamId;
    const apiKey = storefrontsState.steam.apiKey;
    if (sid && /^\d{17}$/.test(sid) && apiKey) {
      try {
        const j = await fetchJson(
          `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(sid)}&include_appinfo=1&include_played_free_games=1&format=json`,
          {},
          7000,
        );
        const rawGames = Array.isArray(j?.response?.games) ? j.response.games : [];
        owned = rawGames
          .filter((g: any) => g && g.appid && g.name)
          .map((g: any) => ({
            appid: Number(g.appid),
            title: String(g.name),
            playtimeMinutes: Number(g.playtime_forever || 0) || 0,
          }));
      } catch {}
    }
    if (!owned.length && sid && /^\d{17}$/.test(sid) && sid !== '76561198000000000') {
      try {
        const xmlText = await fetchText(`https://steamcommunity.com/profiles/${sid}/games?tab=all&xml=1`, 7000);
        owned = parseSteamOwnedGamesXml(xmlText);
      } catch {}
      if (!owned.length) {
        try {
          const htmlText = await fetchText(`https://steamcommunity.com/profiles/${sid}/games/?tab=all`, 7000);
          const m = htmlText.match(/var\s+rgGames\s*=\s*(\[\{.*?\}\])\s*;/s);
          if (m?.[1]) {
            const arr = JSON.parse(m[1]);
            if (Array.isArray(arr)) {
              owned = arr
                .filter((g: any) => g && g.appid && g.name)
                .map((g: any) => ({
                  appid: Number(g.appid),
                  title: String(g.name),
                  playtimeMinutes: Math.round((Number(g.hours_forever || 0) || 0) * 60),
                }));
            }
          }
        } catch {}
      }
    }
    if (!owned.length && storefrontsState.steam.connected) {
      owned = PREVIEW_STEAM_OWNED;
    }
    if (owned.length) {
      const ownedAsGames: Array<GameItem & { installed: boolean }> = owned.map((g) => ({
        id: `steam-${g.appid}`,
        title: g.title,
        type: 'game',
        source: 'Steam',
        color: '#1d4ed8',
        appid: g.appid,
        playtimeMinutes: g.playtimeMinutes || 0,
        installed: false,
      }));
      const merged = mergeStorefrontCatalog(
        baseGames.map((g) => ({ ...g, installed: g.installed !== false })),
        ownedAsGames,
      );
      const nextSteam = merged
        .filter((m) => m.source === 'Steam' && !m.installed)
        .map((m): StorefrontCatalogItem => ({
          id: m.id,
          title: m.title,
          type: 'game',
          source: 'Steam',
          color: '#1d4ed8',
          appid: m.appid,
          installed: false,
          playtimeMinutes: m.playtimeMinutes || 0,
        }));
      storefrontsState.catalog = [
        ...storefrontsState.catalog.filter((c) => c.source !== 'Steam'),
        ...nextSteam,
      ];
      addedUninstalled[0] += nextSteam.length;
    }
  }

  if ((store === 'all' || store === 'gog') && storefrontsState.gog.connected) {
    const existingGog = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextGog = PREVIEW_GOG_CATALOG.map((item) => ({
      ...item,
      installed: existingGog.has(item.title.toLowerCase()),
    }));
    storefrontsState.catalog = [
      ...storefrontsState.catalog.filter((c) => c.source !== 'GOG'),
      ...nextGog,
    ];
    addedUninstalled[0] += nextGog.filter((x) => !x.installed).length;
  }

  if ((store === 'all' || store === 'epic') && storefrontsState.epic.connected) {
    const existingEpic = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextEpic = PREVIEW_EPIC_CATALOG.map((item) => ({
      ...item,
      installed: existingEpic.has(item.title.toLowerCase()),
    }));
    storefrontsState.catalog = [
      ...storefrontsState.catalog.filter((c) => c.source !== 'Epic'),
      ...nextEpic,
    ];
    addedUninstalled[0] += nextEpic.filter((x) => !x.installed).length;
  }

  if ((store === 'all' || store === 'amazon') && storefrontsState.amazon.connected) {
    const existingAm = new Set(baseGames.map((g) => g.title.toLowerCase()));
    const nextAm = PREVIEW_AMAZON_CATALOG.map((item) => ({
      ...item,
      installed: existingAm.has(item.title.toLowerCase()),
    }));
    storefrontsState.catalog = [
      ...storefrontsState.catalog.filter((c) => c.source !== 'Amazon Games'),
      ...nextAm,
    ];
    addedUninstalled[0] += nextAm.filter((x) => !x.installed).length;
  }

  saveStoreSync();
  res.json({
    ok: true,
    synced: addedUninstalled[0],
    status: getStorefrontSummary(),
    library: buildPublicLibrary(),
  });
});

interface SfInstallEntry {
  id: string;
  title: string;
  source: string;
  appid?: number | string;
  grid?: string;
  libraryLabel?: string;
  status: 'queued' | 'installing' | 'installed' | 'error';
  progress: number;
  bytesDownloaded?: number;
  bytesToDownload?: number;
  bytesPerSec?: number;
  statusText: string;
}

const sfInstallQueueState: {
  active: SfInstallEntry | null;
  queue: SfInstallEntry[];
  recent: SfInstallEntry[];
  lastInstalledId: string;
} = {
  active: null,
  queue: [],
  recent: [],
  lastInstalledId: '',
};

let sfInstallTickTimer: ReturnType<typeof setInterval> | null = null;

function advanceSfInstallTick() {
  if (!sfInstallQueueState.active) {
    if (sfInstallQueueState.queue.length) {
      const next = sfInstallQueueState.queue.shift()!;
      next.status = 'installing';
      next.progress = 8;
      next.bytesToDownload = next.bytesToDownload || 4_800_000_000;
      next.bytesDownloaded = Math.round((next.bytesToDownload * next.progress) / 100);
      next.bytesPerSec = 58_400_000;
      next.statusText = 'Downloading…';
      sfInstallQueueState.active = next;
    } else if (sfInstallTickTimer) {
      clearInterval(sfInstallTickTimer);
      sfInstallTickTimer = null;
      return;
    }
  }
  const cur = sfInstallQueueState.active;
  if (!cur) return;
  cur.bytesToDownload = cur.bytesToDownload || 4_800_000_000;
  cur.progress = Math.min(100, cur.progress + 18);
  cur.bytesDownloaded = Math.round((cur.bytesToDownload * cur.progress) / 100);
  cur.bytesPerSec = cur.progress >= 100 ? 0 : Math.round(48_000_000 + Math.random() * 24_000_000);
  if (cur.progress >= 100) {
    cur.status = 'installed';
    cur.statusText = 'Installed — ready on Home';
    sfInstallQueueState.lastInstalledId = cur.id;
    sfInstallQueueState.recent = [cur, ...sfInstallQueueState.recent.filter((r) => r.id !== cur.id)].slice(0, 8);
    const catItem = storefrontsState.catalog.find((c) => c.id === cur.id);
    if (catItem) catItem.installed = true;
    const baseItem = baseGames.find((g) => g.id === cur.id);
    if (baseItem) baseItem.installed = true;
    if (cur.id === 'psremote-hub') (storefrontsState.psremote as any).clientDetected = true;
    if (cur.id === 'steamlink-hub') (storefrontsState.steamlink as any).clientDetected = true;
    if (cur.id === 'xboxgp-greenlight') (storefrontsState.xboxgp as any).greenlightDetected = true;
    saveStoreSync();
    sfInstallQueueState.active = null;
    if (sfInstallQueueState.queue.length) {
      const next = sfInstallQueueState.queue.shift()!;
      next.status = 'installing';
      next.progress = 6;
      next.bytesToDownload = next.bytesToDownload || 4_800_000_000;
      next.bytesDownloaded = Math.round((next.bytesToDownload * next.progress) / 100);
      next.bytesPerSec = 52_000_000;
      next.statusText = 'Downloading…';
      sfInstallQueueState.active = next;
    } else if (sfInstallTickTimer) {
      clearInterval(sfInstallTickTimer);
      sfInstallTickTimer = null;
    }
  } else {
    cur.statusText = `Downloading… ${Math.round(cur.progress)}%`;
  }
}

function getSfInstallSnapshot() {
  let activeCopy = sfInstallQueueState.active ? { ...sfInstallQueueState.active } : null;
  if (activeCopy) {
    const tot = Math.max(0, Number(activeCopy.bytesToDownload || 0));
    const dl = Math.max(0, Number(activeCopy.bytesDownloaded || 0));
    const clampedDl = tot > 0 ? Math.min(dl, tot) : dl;
    activeCopy.bytesDownloaded = clampedDl;
    activeCopy.bytesToDownload = tot;
    if (tot > 0) {
      activeCopy.progress = Math.max(0, Math.min(100, Math.round((clampedDl / tot) * 1000) / 10));
    }
  }
  return {
    ok: true,
    active: activeCopy,
    queue: sfInstallQueueState.queue.map((q) => ({ ...q })),
    queueCount: sfInstallQueueState.queue.length,
    recent: sfInstallQueueState.recent.map((r) => ({ ...r })),
    lastInstalledId: sfInstallQueueState.lastInstalledId,
  };
}

app.get('/api/storefronts/install-status', (_req: Request, res: Response) => {
  res.json(getSfInstallSnapshot());
});

app.get('/api/storefronts/steam-libraries', (_req: Request, res: Response) => {
  const GB = 1024 * 1024 * 1024;
  res.json({
    ok: true,
    libraries: [
      {
        index: 0,
        path: '/home/deck/.local/share/Steam',
        label: 'Internal NVMe SSD (Home)',
        totalBytes: 1000 * GB,
        usedBytes: 612 * GB,
        freeBytes: 388 * GB,
        appsCount: 14,
        isDefault: true,
        isSteamLibrary: true,
        exists: true,
      },
      {
        index: 1,
        path: '/run/media/deck/Samsung_T7_USB/SteamLibrary',
        label: 'Samsung_T7_USB',
        totalBytes: 2000 * GB,
        usedBytes: 840 * GB,
        freeBytes: 1160 * GB,
        appsCount: 27,
        isDefault: false,
        isSteamLibrary: true,
        exists: true,
      },
      {
        index: 2,
        path: '/mnt/nas-games/SteamLibrary',
        label: 'nas-games (New Steam Library)',
        totalBytes: 4000 * GB,
        usedBytes: 1420 * GB,
        freeBytes: 2580 * GB,
        appsCount: 0,
        isDefault: false,
        isSteamLibrary: false,
        exists: false,
      },
    ],
  });
});

app.post('/api/storefronts/install-cancel', (req: Request, res: Response) => {
  const sid = String((req.body || {}).id || '');
  if (sfInstallQueueState.active && (!sid || sfInstallQueueState.active.id === sid)) {
    sfInstallQueueState.active = sfInstallQueueState.queue.shift() || null;
    if (sfInstallQueueState.active) {
      sfInstallQueueState.active.status = 'installing';
      sfInstallQueueState.active.statusText = 'Downloading…';
    }
  } else if (sid) {
    sfInstallQueueState.queue = sfInstallQueueState.queue.filter((q) => q.id !== sid);
  }
  res.json(getSfInstallSnapshot());
});

app.post('/api/storefronts/queue-reorder', (req: Request, res: Response) => {
  const { id, direction } = req.body || {};
  const qid = String(id || '').trim();
  const dir = String(direction || '').trim().toLowerCase();
  const idx = sfInstallQueueState.queue.findIndex((q) => q.id === qid);
  if (idx >= 0) {
    if (dir === 'remove') {
      sfInstallQueueState.queue.splice(idx, 1);
    } else if (dir === 'top' && idx > 0) {
      const [moved] = sfInstallQueueState.queue.splice(idx, 1);
      sfInstallQueueState.queue.unshift(moved);
    } else if (dir === 'up' && idx > 0) {
      const tmp = sfInstallQueueState.queue[idx - 1];
      sfInstallQueueState.queue[idx - 1] = sfInstallQueueState.queue[idx];
      sfInstallQueueState.queue[idx] = tmp;
    } else if (dir === 'down' && idx < sfInstallQueueState.queue.length - 1) {
      const tmp = sfInstallQueueState.queue[idx + 1];
      sfInstallQueueState.queue[idx + 1] = sfInstallQueueState.queue[idx];
      sfInstallQueueState.queue[idx] = tmp;
    }
  }
  res.json(getSfInstallSnapshot());
});

app.post('/api/storefronts/psremote/discover', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    found: 1,
    consoles: [
      { host: '192.168.1.45', nickname: 'Living Room PS5', consoleType: 'PS5', status: 'Ready' },
    ],
  });
});

app.post('/api/storefronts/psremote/pair', (req: Request, res: Response) => {
  const body = req.body || {};
  const host = String(body.host || '').trim().slice(0, 80);
  const nickname = String(body.nickname || body.name || 'PlayStation').trim().slice(0, 60);
  const consoleType = String(body.consoleType || 'PS5').toUpperCase() === 'PS4' ? 'PS4' : 'PS5';
  if (!host) {
    res.status(400).json({ ok: false, error: 'Enter your PlayStation local IP address' });
    return;
  }
  const existing = (storefrontsState.psremote.consoles || []).filter((c) => c.host !== host);
  existing.push({ host, nickname, consoleType, registered: true });
  storefrontsState.psremote.consoles = existing;
  storefrontsState.psremote.connected = true;
  storefrontsState.psremote.username = `${nickname} (${host})`;
  const psId = `psremote-${host.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.id !== psId);
  storefrontsState.catalog.push({
    id: psId,
    title: `${nickname} (${consoleType})`,
    type: 'app',
    source: 'PS Remote Play',
    color: '#1d4ed8',
    installed: true,
    runner: 'chiaki',
    storeApp: host,
    metaInfo: `Chiaki-ng · ${host}`,
    description: `Stream your paired ${consoleType} console at ${host} via Chiaki-ng.`,
  });
  saveStoreSync();
  const st = getStorefrontSummary();
  res.json({ ...st, ok: true, cliRegistered: true, message: `Paired ${nickname} (${host}) with Chiaki-ng`, status: st });
});

app.post('/api/storefronts/amazon/auth', (_req: Request, res: Response) => {
  storefrontsState.amazon.connected = true;
  storefrontsState.amazon.username = 'Amazon Games (Nile)';
  for (const g of PREVIEW_AMAZON_CATALOG) {
    if (!storefrontsState.catalog.some((c) => c.id === g.id)) {
      storefrontsState.catalog.push({ ...g });
    }
  }
  saveStoreSync();
  const st = getStorefrontSummary();
  res.json({ ...st, ok: true, method: 'nile', message: 'Signed into Amazon Games via Nile CLI', status: st });
});

app.post('/api/storefronts/cloud-shortcut', (req: Request, res: Response) => {
  const body = req.body || {};
  const storeKey = String(body.store || '').trim().toLowerCase();
  const action = String(body.action || 'add').trim().toLowerCase();
  if (storeKey !== 'luna' && storeKey !== 'xboxgp') {
    res.status(400).json({ ok: false, error: 'Cloud shortcuts are supported for Luna and Xbox Game Pass' });
    return;
  }
  const target = storeKey === 'luna' ? storefrontsState.luna : storefrontsState.xboxgp;
  if (!Array.isArray(target.shortcuts)) target.shortcuts = [];
  if (action === 'remove') {
    const remId = String(body.id || '');
    const remUrl = String(body.url || '');
    target.shortcuts = target.shortcuts.filter((x) => x.id !== remId && x.url !== remUrl);
    storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.id !== remId && c.launchUrl !== remUrl);
    saveStoreSync();
    const st = getStorefrontSummary();
    res.json({ ...st, ok: true, message: 'Removed cloud shortcut', status: st });
    return;
  }
  const title = String(body.title || '').trim().slice(0, 80);
  const url = String(body.url || '').trim().slice(0, 400);
  if (!title || !/^https?:\/\//i.test(url)) {
    res.status(400).json({ ok: false, error: 'Enter a title and valid https:// URL' });
    return;
  }
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || String(Date.now());
  const id = `${storeKey}-${slug}`;
  target.shortcuts = target.shortcuts.filter((x) => x.id !== id);
  target.shortcuts.push({ id, title, url });
  target.connected = true;
  const sourceLabel = storeKey === 'luna' ? 'Amazon Luna' : 'Xbox Game Pass';
  storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.id !== id);
  storefrontsState.catalog.push({
    id,
    title,
    type: 'game',
    source: sourceLabel,
    color: storeKey === 'luna' ? '#7e22ce' : '#15803d',
    installed: true,
    runner: 'webapp',
    launchUrl: url,
    metaInfo: `${sourceLabel} Cloud`,
    description: `Launch ${title} directly in a controller-ready ${sourceLabel} session.`,
  });
  saveStoreSync();
  const st = getStorefrontSummary();
  res.json({ ...st, ok: true, id, message: `Added ${title} shortcut`, status: st });
});

app.post('/api/storefronts/install', async (req: Request, res: Response) => {
  const body = req.body || {};
  const sid = String(body.id || '');
  const fullCat = mergedStorefrontCatalog();
  const catItem = fullCat.find((c) => c.id === sid);
  const runner = String(body.runner || catItem?.runner || '');
  const launchUrl = String(body.launchUrl || catItem?.launchUrl || '');
  if (runner === 'webapp' || (launchUrl && (sid.startsWith('luna-') || sid.startsWith('xboxgp-cloud')))) {
    res.json({
      ...getSfInstallSnapshot(),
      ok: true,
      launchInstead: true,
      launchUrl: launchUrl || (sid.startsWith('luna') ? 'https://luna.amazon.com' : 'https://www.xbox.com/play'),
      message: 'Cloud service is ready to stream — launching directly',
    });
    return;
  }
  const title = String(catItem?.title || body.title || sid || 'Game');
  const source = (catItem?.source || body.source || 'Steam') as StorefrontCatalogItem['source'];
  const grid = catItem?.grid || body.grid || '';

  const bodyAppId = Number(body.appid || catItem?.appid || 0);
  const alreadyInstalledInLib = source === 'Steam' && (
    Boolean(catItem?.installed)
    || baseGames.some((g) => g.id === sid || (bodyAppId > 0 && Number(g.appid) === bodyAppId))
  );
  if (alreadyInstalledInLib) {
    res.json({
      ...getSfInstallSnapshot(),
      ok: true,
      alreadyInstalled: true,
      installed: true,
      id: catItem?.id || sid,
      message: `${title} is already installed — added to Installed`,
    });
    return;
  }

  if (catItem) {
    catItem.installed = true;
    if (!baseGames.some((g) => g.id === catItem.id)) {
      const newItem: GameItem = {
        id: catItem.id,
        title: catItem.title,
        type: catItem.type || 'game',
        source: catItem.source,
        color: catItem.color || '#1d4ed8',
        appid: catItem.appid,
        storeApp: catItem.storeApp,
        playtimeMinutes: catItem.playtimeMinutes || 0,
        playtimeSource: catItem.source,
        grid: catItem.grid,
        hero: catItem.hero,
        logo: catItem.logo,
        installed: true,
        added: true,
      };
      baseGames.push(newItem);
      addedGames.push(newItem);
      ensureItemSgdbArtwork(newItem).catch(() => {});
    }
    saveStoreSync();
  }

  const libraryLabel = String(body.libraryLabel || '').trim();
  const libraryPath = String(body.libraryPath || '').trim();
  const destSuffix = libraryLabel ? ` to ${libraryLabel}` : '';
  const entry: SfInstallEntry = {
    id: sid || `sf-${Date.now()}`,
    title,
    source: source as 'Steam' | 'GOG' | 'Epic',
    appid: catItem?.appid || body.appid,
    grid,
    libraryLabel,
    status: sfInstallQueueState.active ? 'queued' : 'installing',
    progress: 0,
    bytesDownloaded: 0,
    bytesToDownload: 4_800_000_000,
    bytesPerSec: sfInstallQueueState.active ? 0 : 62_500_000,
    statusText: sfInstallQueueState.active ? 'Queued' : `Preparing${destSuffix}…`,
  };
  if (sfInstallQueueState.active && sfInstallQueueState.active.id !== entry.id) {
    if (!sfInstallQueueState.queue.some((q) => q.id === entry.id)) {
      sfInstallQueueState.queue.push(entry);
    }
  } else {
    sfInstallQueueState.active = entry;
  }
  if (!sfInstallTickTimer) {
    sfInstallTickTimer = setInterval(advanceSfInstallTick, 1800);
  }
  res.json({
    ...getSfInstallSnapshot(),
    ok: true,
    id: entry.id,
    libraryPath,
    message: `Installing ${title}${destSuffix} via ${source}`,
  });
});

app.post('/api/storefronts/uninstall', (req: Request, res: Response) => {
  const { id, title, runner, launchUrl, deleteSavesAndProton } = req.body || {};
  const sid = String(id || '').trim();
  const reqTitle = String(title || '').trim();
  const runKey = String(runner || '').trim().toLowerCase();
  const wipeSaves = Boolean(deleteSavesAndProton);
  if (sid === 'psremote-hub' || runKey === 'psremote') {
    (storefrontsState.psremote as any).clientDetected = false;
    const catItem = storefrontsState.catalog.find((c) => c.id === 'psremote-hub');
    if (catItem) catItem.installed = false;
    saveStoreSync();
    res.json({ ok: true, id: sid, uninstalled: true, keptSaves: !wipeSaves, message: 'Uninstalled Chiaki-ng' });
    return;
  }
  if (sid === 'steamlink-hub' || runKey === 'steamlink') {
    (storefrontsState.steamlink as any).clientDetected = false;
    const catItem = storefrontsState.catalog.find((c) => c.id === 'steamlink-hub');
    if (catItem) catItem.installed = false;
    saveStoreSync();
    res.json({ ok: true, id: sid, uninstalled: true, keptSaves: !wipeSaves, message: 'Uninstalled Steam Link' });
    return;
  }
  if (sid === 'xboxgp-greenlight' || runKey === 'xboxgp-greenlight') {
    (storefrontsState.xboxgp as any).greenlightDetected = false;
    const catItem = storefrontsState.catalog.find((c) => c.id === 'xboxgp-greenlight');
    if (catItem) catItem.installed = false;
    saveStoreSync();
    res.json({ ok: true, id: sid, uninstalled: true, keptSaves: !wipeSaves, message: 'Uninstalled Greenlight' });
    return;
  }
  if (runKey === 'webapp' || Boolean(launchUrl)) {
    storefrontsState.luna.shortcuts = (storefrontsState.luna.shortcuts || []).filter((s) => s.id !== sid && s.url !== launchUrl);
    storefrontsState.xboxgp.shortcuts = (storefrontsState.xboxgp.shortcuts || []).filter((s) => s.id !== sid && s.url !== launchUrl);
    storefrontsState.catalog = storefrontsState.catalog.filter((c) => c.id !== sid);
    baseGames = baseGames.filter((g) => g.id !== sid);
    addedGames = addedGames.filter((g) => g.id !== sid);
    saveStoreSync();
    res.json({ ok: true, id: sid, removed: true, message: `Removed ${reqTitle || sid} from BuildSlateDE` });
    return;
  }
  const scannerHit = PREVIEW_SCANNER_APPS.find((a) => a.id === sid || (reqTitle && a.title.toLowerCase() === reqTitle.toLowerCase()));
  if (scannerHit) {
    previewUninstalledScannerIds.add(scannerHit.id);
    baseGames = baseGames.filter((g) => g.id !== sid && g.title.toLowerCase() !== scannerHit.title.toLowerCase());
    addedGames = addedGames.filter((g) => g.id !== sid && g.title.toLowerCase() !== scannerHit.title.toLowerCase());
    saveStoreSync();
    const note = wipeSaves ? ' (removed app & user data)' : ' (kept user data)';
    res.json({ ok: true, id: scannerHit.id, uninstalled: true, keptSaves: !wipeSaves, message: `Uninstalled ${scannerHit.title}${note}` });
    return;
  }
  const baseIdx = baseGames.findIndex((g) => g.id === sid);
  if (baseIdx < 0) {
    const catHit = storefrontsState.catalog.find((c) => c.id === sid);
    if (catHit) {
      catHit.installed = false;
      saveStoreSync();
      const note = wipeSaves ? ' (game files + saves & Proton data removed)' : ' (saves & Proton data kept)';
      res.json({ ok: true, id: sid, keptSaves: !wipeSaves, freedBytes: 1_450_000_000, message: `Uninstalled ${catHit.title} — freed 1.4 GB${note}` });
      return;
    }
    if (reqTitle) {
      res.json({ ok: true, id: sid || reqTitle, uninstalled: true, keptSaves: !wipeSaves, message: `Uninstalled ${reqTitle}` });
      return;
    }
    res.status(404).json({ error: 'Item not found in library' });
    return;
  }
  const target = baseGames[baseIdx];
  const catItem = storefrontsState.catalog.find((c) => c.id === sid);
  if (catItem) {
    catItem.installed = false;
  } else if (['Steam', 'GOG', 'Epic', 'Amazon Games'].includes(target.source)) {
    storefrontsState.catalog.push({
      id: target.id,
      title: titleOverrides[target.id] || target.title,
      type: 'game',
      source: target.source as 'Steam' | 'GOG' | 'Epic' | 'Amazon Games',
      color: target.color || '#334155',
      appid: target.appid,
      installed: false,
      storeApp: target.storeApp,
      playtimeMinutes: target.playtimeMinutes || 0,
    });
  }
  baseGames.splice(baseIdx, 1);
  addedGames = addedGames.filter((g) => g.id !== sid);
  saveStoreSync();
  const saveNote = wipeSaves ? ' (deleted saves & Proton data)' : ' (saves & Proton data kept)';
  res.json({
    ok: true,
    id: sid,
    headless: true,
    keptSaves: !wipeSaves,
    freedBytes: 4_820_000_000,
    message: `Uninstalled ${target.title} — freed 4.5 GB${saveNote}`,
  });
});

app.get('/api/hidden', (_req: Request, res: Response) => {
  const items = Array.from(hiddenIds).map((id) => hiddenMeta[id] || { id, title: id, source: 'Library' });
  res.json({ ok: true, items });
});

app.post('/api/hide-game', (req: Request, res: Response) => {
  const { id } = req.body || {};
  const sid = String(id || '');
  if (!sid) {
    res.status(400).json({ error: 'Invalid id' });
    return;
  }
  const found = baseGames.find((g) => g.id === sid) || storefrontsState.catalog.find((c) => c.id === sid);
  hiddenIds.add(sid);
  hiddenMeta[sid] = {
    id: sid,
    title: titleOverrides[sid] || found?.title || sid,
    source: found?.source || 'Library',
  };
  saveStoreSync();
  res.json({ ok: true, id: sid });
});

app.post('/api/unhide-all', (req: Request, res: Response) => {
  const { id } = req.body || {};
  if (id) {
    const sid = String(id);
    hiddenIds.delete(sid);
    delete hiddenMeta[sid];
  } else {
    hiddenIds.clear();
    for (const k of Object.keys(hiddenMeta)) delete hiddenMeta[k];
  }
  saveStoreSync();
  res.json({ ok: true, remaining: hiddenIds.size });
});

app.get('/api/fonts', (_req: Request, res: Response) => {
  res.json({
    fonts: [
      { name: 'Noto Sans Display', family: 'Noto Sans Display', path: '/usr/share/fonts/noto/NotoSansDisplay.ttf', ext: 'ttf' },
      { name: 'Fira Code', family: 'Fira Code', path: '/usr/share/fonts/fira/FiraCode.otf', ext: 'otf' },
    ],
  });
});

app.get('/api/browse', (req: Request, res: Response) => {
  const reqPath = String(req.query.path || '/home/deck');
  const mode = String(req.query.mode || 'exec');
  const entries = VIRTUAL_FS[reqPath];
  if (!entries) {
    res.status(400).json({ error: 'Folder not found in preview sandbox' });
    return;
  }
  const filtered = entries.filter((e) => matchesMode(e, mode));
  const parent = reqPath === '/' ? '' : (path.posix.dirname(reqPath) || '/');
  res.json({
    path: reqPath,
    parent,
    mode,
    breadcrumbs: buildBreadcrumbs(reqPath),
    places: PLACES,
    entries: filtered,
  });
});

app.get('/api/local-file', (req: Request, res: Response) => {
  const p = String(req.query.path || '');
  const mapped = VIRTUAL_PREVIEW_MAP[p];
  if (mapped) {
    const target = path.join(DEMO_ART_DIR, mapped);
    if (fs.existsSync(target)) {
      res.sendFile(target);
      return;
    }
  }
  res.status(404).send('Not found');
});

app.post('/api/upload-splash', express.raw({ type: '*/*', limit: '45mb' }), (req: Request, res: Response) => {
  const kind = String(req.query.kind || 'video') === 'audio' ? 'audio' : 'video';
  const origName = String(req.query.filename || (kind === 'audio' ? 'splash.mp3' : 'splash.webm'));
  const rawExt = path.extname(origName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const allowedVideo = new Set(['.webm', '.mp4', '.mkv', '.mov', '.gif']);
  const allowedAudio = new Set(['.mp3', '.wav', '.ogg', '.opus', '.m4a', '.flac']);
  const ext = (kind === 'audio' ? allowedAudio.has(rawExt) : allowedVideo.has(rawExt))
    ? rawExt
    : (kind === 'audio' ? '.mp3' : '.webm');

  const body = req.body;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    res.status(400).json({ error: 'Empty splash file upload' });
    return;
  }
  fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
  const filename = `splash-${kind}-${hash}${ext}`;
  const target = path.join(MEDIA_CACHE_DIR, filename);
  fs.writeFileSync(target, body);
  res.json({ ok: true, url: `/api/cached-media/${filename}`, name: origName });
});

app.get('/api/download-linux-bundle', (_req: Request, res: Response) => {
  const candidates = fs.readdirSync(ROOT)
    .filter((f) => /^buildslate-de-v\d+\.\d+\.\d+-linux\.tar\.gz$/.test(f))
    .sort((a, b) => {
      const pa = a.match(/v(\d+)\.(\d+)\.(\d+)/);
      const pb = b.match(/v(\d+)\.(\d+)\.(\d+)/);
      if (!pa || !pb) return b.localeCompare(a);
      for (let i = 1; i <= 3; i++) {
        const diff = Number(pb[i]) - Number(pa[i]);
        if (diff !== 0) return diff;
      }
      return 0;
    })
    .map((f) => path.join(ROOT, f));
  const preferred = path.join(ROOT, `buildslate-de-v${APP_VERSION}-linux.tar.gz`);
  const bundlePath = (fs.existsSync(preferred) ? preferred : candidates[0]) || preferred;
  if (!fs.existsSync(bundlePath)) {
    res.status(404).json({ error: 'Linux release archive not found yet' });
    return;
  }
  res.download(bundlePath, path.basename(bundlePath));
});

app.get('/api/sgdb/search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '');
  const itemType = req.query.type === 'app' ? 'app' : 'game';
  const results = await sgdbSearch(q, itemType);
  res.json({ ok: true, results });
});

app.get('/api/sgdb/assets', async (req: Request, res: Response) => {
  const gid = Number(req.query.gameId || 0);
  const kind = String(req.query.kind || 'grid');
  const types = String(req.query.types || 'all');
  const dims = String(req.query.dimensions || '');
  if (!Number.isFinite(gid) || gid <= 0) {
    res.status(400).json({ error: 'Invalid SteamGridDB gameId' });
    return;
  }
  const assets = await sgdbAssets(gid, kind, types, dims);
  res.json({ ok: true, assets });
});

app.post('/api/sgdb/prefetch', async (_req: Request, res: Response) => {
  const updated = await warmLibraryArtwork();
  res.json({ ok: true, updated, library: buildPublicLibrary() });
});

app.post('/api/sgdb/apply', async (req: Request, res: Response) => {
  const { id, kind, url } = req.body || {};
  const kindStr = String(kind || '');
  if (!id || !['grid', 'hero', 'logo'].includes(kindStr) || !url) {
    res.status(400).json({ error: 'Invalid SteamGridDB apply payload' });
    return;
  }
  if (!mediaOverrides[id]) mediaOverrides[id] = {};
  const cachedUrl = await cacheRemoteAsset(String(url), kindStr as 'grid' | 'hero' | 'logo');
  mediaOverrides[id][kindStr] = cachedUrl || String(url);
  if (!metaCache[id]) metaCache[id] = {};
  metaCache[id].sgdbChecked = true;
  saveStoreSync();
  res.json({ ok: true, url: mediaOverrides[id][kindStr] });
});

app.post('/api/sgdb/refetch', async (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '');
  const item = findItemOrCatalog(id);
  if (!item) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const title = titleOverrides[id] || item.title;
  const effType = typeOverrides[id] || item.type;
  const matches = await sgdbSearch(title, effType);
  if (!matches.length) {
    res.status(404).json({ error: 'No SteamGridDB match found' });
    return;
  }
  const gid = matches[0].id;
  if (!mediaOverrides[id]) mediaOverrides[id] = {};
  const applied: string[] = [];
  await Promise.all((['grid', 'hero', 'logo'] as const).map(async (kind) => {
    const assets = await sgdbAssets(gid, kind, 'all');
    const chosen = pickPreferredSgdbAsset(assets, kind);
    if (chosen?.url) {
      const cachedUrl = await cacheRemoteAsset(chosen.url, kind);
      mediaOverrides[id][kind] = cachedUrl || chosen.url;
      applied.push(kind);
    }
  }));
  metaCache[id] = { ...(metaCache[id] || {}), sgdbId: gid, sgdbChecked: true };
  saveStoreSync();
  res.json({ ok: true, applied });
});

app.get('/api/theme/auto', async (req: Request, res: Response) => {
  const id = String(req.query.id || '');
  const item = findItemOrCatalog(id);
  if (!item) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const theme = await resolveThemeMusic(item);
  res.json({ ok: true, theme });
});

app.get('/api/theme/search', async (req: Request, res: Response) => {
  const id = String(req.query.id || '');
  const q = String(req.query.q || '').trim();
  const sourceFilter = String(req.query.source || 'all').toLowerCase();
  const item = findItemOrCatalog(id);
  const target = item || { id: 'search', title: q };
  const resTheme = await resolveThemeMusic(target, q || target.title, sourceFilter);
  res.json({ ok: true, candidates: resTheme.candidates || [] });
});

app.get('/api/theme/proxy', async (req: Request, res: Response) => {
  const rawUrl = String(req.query.url || '');
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).send('Bad url');
    return;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    res.status(400).send('Bad scheme');
    return;
  }
  try {
    const headers: Record<string, string> = { 'User-Agent': 'CouchLauncher/0.1.3' };
    if (req.headers.range) headers.Range = String(req.headers.range);
    const upstream = await fetch(rawUrl, { headers });
    res.status(upstream.status);
    for (const hk of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const hv = upstream.headers.get(hk);
      if (hv) res.setHeader(hk, hv);
    }
    res.setHeader('Cache-Control', 'no-store');
    if (!upstream.body) {
      res.end();
      return;
    }
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) res.write(Buffer.from(value));
    }
    res.end();
  } catch (e: any) {
    if (!res.headersSent) res.status(502).json({ error: String(e?.message || 'Proxy error') });
  }
});

app.get('/api/theme/detect-silence', (req: Request, res: Response) => {
  const id = String(req.query.id || '').trim();
  const cur = musicCache[id];
  res.json({
    ok: true,
    id,
    trimStartSec: typeof cur?.trimStartSec === 'number' ? cur.trimStartSec : 0,
    detected: false,
  });
});

app.post('/api/theme/trim', (req: Request, res: Response) => {
  const { id, trimStartSec, autoTrim } = req.body || {};
  const sid = String(id || '').trim();
  if (!sid || !findItemOrCatalog(sid)) {
    res.status(404).json({ ok: false, error: 'Item not found' });
    return;
  }
  const cleanTrim = Math.round(Math.max(0, Math.min(25, Number(trimStartSec) || 0)) * 100) / 100;
  const cleanAuto = autoTrim !== false;
  const prev = musicCache[sid] || { status: 'ok' as const, title: '', source: '', url: '', candidates: [] };
  musicCache[sid] = { ...prev, trimStartSec: cleanTrim, autoTrim: cleanAuto };
  saveStoreSync();
  res.json({ ok: true, id: sid, trimStartSec: cleanTrim, autoTrim: cleanAuto });
});

app.post('/api/theme/select', async (req: Request, res: Response) => {
  const { id, url, title, source, mode, trimStartSec, autoTrim } = req.body || {};
  if (!id || !findItemOrCatalog(String(id))) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  if (!mediaOverrides[id]) mediaOverrides[id] = {};
  const prev = musicCache[id];
  const existing = prev?.candidates || [];
  let finalUrl = '';
  if (mode === 'reset') {
    delete musicCache[id];
    delete mediaOverrides[id].music;
  } else if (!url) {
    musicCache[id] = { status: 'disabled', title: '', source: '', url: '', candidates: existing };
    delete mediaOverrides[id].music;
  } else {
    const rawStr = String(url);
    const cachedUrl = await cacheRemoteAsset(rawStr, 'music');
    finalUrl = cachedUrl || rawStr;
    musicCache[id] = {
      status: 'ok',
      title: String(title || 'Custom Track'),
      source: String(source || 'Custom'),
      url: finalUrl,
      trimStartSec: typeof trimStartSec === 'number' ? Math.max(0, Math.min(25, trimStartSec)) : 0,
      autoTrim: typeof autoTrim === 'boolean' ? autoTrim : (prev?.autoTrim ?? true),
      candidates: existing,
    };
    mediaOverrides[id].music = finalUrl;
  }
  saveStoreSync();
  res.json({ ok: true, url: finalUrl });
});

app.post('/api/playtime/record', (req: Request, res: Response) => {
  const { id, minutes, mode } = req.body || {};
  if (!id || !findItemOrCatalog(String(id))) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (mode === 'set') customPlaytime[id] = m;
  else customPlaytime[id] = (customPlaytime[id] || 0) + m;
  scheduleStoreSave();
  res.json({ ok: true });
});

const sgdbPrefetchInFlight = new Map<string, Promise<boolean>>();

async function ensureItemSgdbArtwork(item: GameItem, force = false): Promise<boolean> {
  const id = item.id;
  const existing = sgdbPrefetchInFlight.get(id);
  if (existing) return existing;

  const task = (async () => {
    const info: Record<string, unknown> = { ...(metaCache[id] || {}) };
    if (!mediaOverrides[id]) mediaOverrides[id] = {};
    const ov = mediaOverrides[id];
    const sgdbChecked = Boolean(info.sgdbChecked) && !force;
    let changed = false;

    const currentUrlFor = (kind: 'grid' | 'hero' | 'logo'): string => {
      const ovVal = ov[kind];
      if (ovVal) return ovVal;
      const baseVal = item[kind];
      return isPlaceholderArt(baseVal) ? '' : String(baseVal || '');
    };

    const resolveSlotState = async (kind: 'grid' | 'hero' | 'logo'): Promise<'done' | 'need_sgdb'> => {
      const cur = currentUrlFor(kind);
      if (shouldSkipRemoteArtFetch({ curUrl: cur, isLocalFilePresent: isLocalCachedFilePresent(cur), sgdbChecked })) {
        return 'done';
      }
      if (cur && /^https?:\/\//i.test(cur)) {
        const cachedUrl = await cacheRemoteAsset(cur, kind);
        if (cachedUrl && cachedUrl !== ov[kind]) {
          ov[kind] = cachedUrl;
          changed = true;
        }
        return 'done';
      }
      return 'need_sgdb';
    };

    const [gridState, heroState, logoState] = await Promise.all([
      resolveSlotState('grid'),
      resolveSlotState('hero'),
      resolveSlotState('logo'),
    ]);

    const needGrid = gridState === 'need_sgdb';
    const needHero = heroState === 'need_sgdb';
    const needLogo = logoState === 'need_sgdb';

    if (!needGrid && !needHero && !needLogo) {
      if (changed) {
        info.sgdbChecked = true;
        metaCache[id] = info;
        scheduleStoreSave();
      }
      return changed;
    }

    const title = titleOverrides[id] || item.title;
    const appid = item.appid || (typeof info.appid === 'number' ? info.appid : 0);
    let sgdbId = typeof info.sgdbId === 'number' ? info.sgdbId : 0;

    if (!sgdbId && appid) {
      try {
        const g = await fetchJson(`${SGDB_BASE}/games/steam/${appid}`, { Authorization: `Bearer ${getSgdbKey()}` }, 5000);
        if (g?.success && g.data?.id) sgdbId = Number(g.data.id);
      } catch {}
    }
    if (!sgdbId && title) {
      const effType = typeOverrides[id] || item.type;
      const matches = await sgdbSearch(title, effType);
      if (matches.length) sgdbId = matches[0].id;
    }

    info.sgdbChecked = true;
    if (!sgdbId) {
      metaCache[id] = info;
      scheduleStoreSave();
      return changed;
    }

    info.sgdbId = sgdbId;

    await Promise.all([
      (async () => {
        if (!needGrid) return;
        const assets = await sgdbAssets(sgdbId, 'grid', 'all');
        const chosen = pickPreferredSgdbAsset(assets, 'grid');
        if (chosen?.url) {
          ov.grid = (await cacheRemoteAsset(chosen.url, 'grid')) || chosen.url;
          changed = true;
        }
      })(),
      (async () => {
        if (!needHero) return;
        const assets = await sgdbAssets(sgdbId, 'hero', 'all');
        const chosen = pickPreferredSgdbAsset(assets, 'hero');
        if (chosen?.url) {
          ov.hero = (await cacheRemoteAsset(chosen.url, 'hero')) || chosen.url;
          changed = true;
        }
      })(),
      (async () => {
        if (!needLogo) return;
        const assets = await sgdbAssets(sgdbId, 'logo', 'all');
        const chosen = pickPreferredSgdbAsset(assets, 'logo');
        if (chosen?.url) {
          ov.logo = (await cacheRemoteAsset(chosen.url, 'logo')) || chosen.url;
          changed = true;
        }
      })(),
    ]);

    metaCache[id] = info;
    if (changed) saveStoreSync();
    else scheduleStoreSave();
    return changed;
  })().finally(() => {
    sgdbPrefetchInFlight.delete(id);
  });

  sgdbPrefetchInFlight.set(id, task);
  return task;
}

let warmArtworkPromise: Promise<number> | null = null;
function warmLibraryArtwork(): Promise<number> {
  if (warmArtworkPromise) return warmArtworkPromise;
  warmArtworkPromise = (async () => {
    const results = await Promise.allSettled(baseGames.map((g) => ensureItemSgdbArtwork(g)));
    saveStoreSync();
    return results.filter((r) => r.status === 'fulfilled' && r.value).length;
  })().finally(() => {
    warmArtworkPromise = null;
  });
  return warmArtworkPromise;
}

let warmMusicPromise: Promise<number> | null = null;
function warmLibraryMusic(): Promise<number> {
  if (warmMusicPromise) return warmMusicPromise;
  warmMusicPromise = (async () => {
    const audioCfg = (uiConfig as any)?.audio;
    if (audioCfg && audioCfg.autoThemeMusic === false) return 0;
    const mutedIds = new Set<string>(Array.isArray((uiConfig as any)?.mutedThemeIds) ? (uiConfig as any).mutedThemeIds : []);
    let warmed = 0;
    for (const g of baseGames) {
      const effType = typeOverrides[g.id] || g.type;
      if (effType !== 'game') continue;
      if (mutedIds.has(g.id)) continue;
      const cached = musicCache[g.id];
      if (shouldSkipRemoteMusicFetch(cached, isLocalCachedFilePresent(cached?.url))) continue;
      try {
        const res = await resolveThemeMusic(g);
        if (res.status === 'ok') warmed++;
      } catch {}
    }
    return warmed;
  })().finally(() => {
    warmMusicPromise = null;
  });
  return warmMusicPromise;
}

app.get('/api/game-info', async (req: Request, res: Response) => {
  const id = String(req.query.id || '');
  const forceRefresh = req.query.refresh === '1';
  const item = findItemOrCatalog(id);
  if (!item) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const info: Record<string, unknown> = { ...(metaCache[id] || {}) };
  let appid = item.appid || (typeof info.appid === 'number' ? info.appid : 0);
  const title = titleOverrides[id] || item.title;
  const skipSteamFetch = shouldSkipRemoteInfoFetch(Boolean(info.infoChecked), forceRefresh);
  let infoDirty = false;

  if (!skipSteamFetch) {
    if (!appid && title && !info.description) {
      try {
        const sr = await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=us`, {}, 6000);
        if (sr?.items?.[0]?.id) {
          appid = Number(sr.items[0].id);
          info.appid = appid;
          infoDirty = true;
        }
      } catch {}
    }

    if (appid && (!info.description || forceRefresh)) {
      try {
        const det = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english`, {}, 7000);
        const d = det?.[String(appid)]?.success ? det[String(appid)].data : null;
        if (d) {
          info.appid = appid;
          info.description = stripHtml(d.short_description);
          info.genres = Array.isArray(d.genres) ? d.genres.map((g: any) => g.description).filter(Boolean).slice(0, 4) : [];
          info.releaseDate = d.release_date?.date || '';
          info.developers = Array.isArray(d.developers) ? d.developers : [];
          info.publishers = Array.isArray(d.publishers) ? d.publishers : [];
          infoDirty = true;
        }
      } catch {}
    }

    if (appid && (!info.playingNow || forceRefresh)) {
      try {
        const pl = await fetchJson(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appid}`, {}, 4000);
        if (typeof pl?.response?.player_count === 'number' && pl.response.player_count > 0) {
          info.playingNow = pl.response.player_count;
          infoDirty = true;
        }
      } catch {}
    }

    info.infoChecked = true;
    infoDirty = true;
  }

  metaCache[id] = { ...(metaCache[id] || {}), ...info };
  await ensureItemSgdbArtwork(item);
  const mergedInfo = { ...info, ...(metaCache[id] || {}) };
  metaCache[id] = mergedInfo;
  if (infoDirty) scheduleStoreSave();

  const updated = buildPublicLibrary().games.find((g) => g.id === id) || decoratePublicItem(item);
  res.json({ ok: true, info: mergedInfo, item: updated });
});

app.post('/api/set-item-media', (req: Request, res: Response) => {
  const { id, kind, path: mediaPath } = req.body || {};
  if (!id || !kind) {
    res.status(400).json({ error: 'Invalid item or kind' });
    return;
  }
  const sid = String(id);
  const skind = String(kind);
  if (!mediaOverrides[sid]) mediaOverrides[sid] = {};
  let storedPath: string | null = null;
  if (mediaPath) {
    const raw = String(mediaPath);
    if (raw.startsWith('data:')) {
      storedPath = saveDataUrlAsset(sid, skind, raw);
      if (!storedPath) {
        res.status(400).json({ error: 'Invalid or oversized custom artwork image' });
        return;
      }
      mediaOverrides[sid][skind] = storedPath;
    } else {
      storedPath = raw;
      mediaOverrides[sid][skind] = raw;
    }
  } else {
    delete mediaOverrides[sid][skind];
    if (metaCache[sid]) delete metaCache[sid].sgdbChecked;
    if (skind === 'music') delete musicCache[sid];
  }
  saveStoreSync();
  res.json({ ok: true, path: storedPath });
});

app.post('/api/set-item-meta', (req: Request, res: Response) => {
  const { id, title, description, type, inputBridge } = req.body || {};
  if (!id) {
    res.status(400).json({ error: 'Invalid id' });
    return;
  }
  if ('title' in (req.body || {})) {
    if (title) titleOverrides[id] = String(title).trim();
    else delete titleOverrides[id];
    if (metaCache[id]) {
      delete metaCache[id].sgdbChecked;
      delete metaCache[id].infoChecked;
    }
  }
  if ('description' in (req.body || {})) {
    const cleanDesc = String(description || '').trim().slice(0, 2000);
    if (cleanDesc) {
      descriptionOverrides[id] = cleanDesc;
      if (!metaCache[id]) metaCache[id] = {};
      metaCache[id].description = cleanDesc;
    } else {
      delete descriptionOverrides[id];
      if (metaCache[id]) delete metaCache[id].description;
    }
  }
  if ('type' in (req.body || {})) {
    if (type === 'game' || type === 'app') typeOverrides[id] = type;
    else delete typeOverrides[id];
  }
  if ('inputBridge' in (req.body || {})) {
    if (['auto', 'hybrid', 'keys', 'off'].includes(String(inputBridge))) {
      inputBridgeOverrides[id] = String(inputBridge);
    } else {
      delete inputBridgeOverrides[id];
    }
  }
  saveStoreSync();
  res.json({ ok: true });
});

app.get('/api/system/volume', (_req: Request, res: Response) => {
  res.json({ ok: true, volume: previewQuickState.volume, muted: previewQuickState.muted, launcherVolume: 0.35, sfxVolume: 0.55 });
});

app.post('/api/system/volume', (req: Request, res: Response) => {
  const { volume, launcherVolume, sfxVolume } = req.body || {};
  if (typeof volume === 'number') previewQuickState.volume = Math.max(0, Math.min(1, volume));
  res.json({ ok: true, volume: previewQuickState.volume, muted: previewQuickState.muted, launcherVolume, sfxVolume });
});

app.get('/api/system/app-audio', (_req: Request, res: Response) => {
  res.json({ ok: true, streams: previewAppAudioStreams.map((s) => ({ ...s })) });
});

app.post('/api/system/app-audio', (req: Request, res: Response) => {
  const { id, volume, muted } = req.body || {};
  const hit = previewAppAudioStreams.find((s) => s.id === String(id));
  if (!hit) {
    res.status(404).json({ ok: false, error: 'Audio stream not found', streams: previewAppAudioStreams });
    return;
  }
  if (typeof volume === 'number' && Number.isFinite(volume)) {
    const clean = Math.max(0, Math.min(1.5, volume > 1.5 ? volume / 100 : volume));
    hit.volume = clean;
    if (clean > 0 && typeof muted !== 'boolean') {
      hit.muted = false;
    }
  }
  if (typeof muted === 'boolean') {
    hit.muted = muted;
  }
  res.json({ ok: true, message: 'Updated app audio', streams: previewAppAudioStreams.map((s) => ({ ...s })) });
});

function buildPreviewPerformancePayload() {
  const perfCfg = ((uiConfig as any)?.performanceHud && typeof (uiConfig as any).performanceHud === 'object')
    ? (uiConfig as any).performanceHud
    : { enabled: false, mangohud: true, position: 'top-right', level: 'compact' };
  const totalMemGb = Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10;
  const usedMemGb = Math.round(((os.totalmem() - os.freemem()) / (1024 ** 3)) * 10) / 10;
  const load = os.loadavg()[0] || 0.35;
  const cpus = Math.max(1, os.cpus().length);
  const cpuPct = Math.max(4, Math.min(99, Math.round((load / cpus) * 100 + (simulatedRun ? 28 : 8))));
  const gpuPct = simulatedRun ? Math.min(96, 54 + Math.round(Math.sin(Date.now() / 1600) * 12)) : 12;
  const fps = simulatedRun ? Math.round(60 + Math.sin(Date.now() / 1400) * 3) : 60;
  const frameTimeMs = Math.round((1000 / Math.max(1, fps)) * 10) / 10;
  const rawLevel = String(perfCfg.level || 'compact');
  const normalizedLevel = rawLevel === 'minimal' ? 'fps' : rawLevel;
  return {
    ok: true,
    fps,
    frameTimeMs,
    cpuPct,
    cpuTempC: simulatedRun ? 64 : 44,
    gpuPct,
    gpuTempC: simulatedRun ? 67 : 41,
    ramUsedGb: usedMemGb,
    ramTotalGb: totalMemGb,
    ramPct: totalMemGb > 0 ? Math.round((usedMemGb / totalMemGb) * 100) : 0,
    mangohudInstalled: true,
    mangohudAvailable: true,
    mangohudEnabled: perfCfg.mangohud !== false,
    hudEnabled: Boolean(perfCfg.enabled),
    position: perfCfg.position || 'top-right',
    level: normalizedLevel,
    activeTitle: simulatedRun?.title || '',
    nativeOverlayActive: false,
    nativeOverlayBackend: 'preview',
    guideLayerActive: false,
  };
}

app.get('/api/system/performance', (_req: Request, res: Response) => {
  res.json(buildPreviewPerformancePayload());
});

app.post('/api/system/performance-config', (req: Request, res: Response) => {
  const body = req.body || {};
  const cur = ((uiConfig as any)?.performanceHud && typeof (uiConfig as any).performanceHud === 'object')
    ? { ...(uiConfig as any).performanceHud }
    : { enabled: false, mangohud: true, position: 'top-right', level: 'compact' };
  if ('enabled' in body) cur.enabled = Boolean(body.enabled);
  if ('hudEnabled' in body) cur.enabled = Boolean(body.hudEnabled);
  if ('mangohud' in body) cur.mangohud = Boolean(body.mangohud);
  if ('mangohudEnabled' in body) cur.mangohud = Boolean(body.mangohudEnabled);
  if (['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].includes(body.position)) {
    cur.position = body.position;
  }
  if (['fps', 'minimal', 'compact', 'detailed'].includes(body.level)) {
    cur.level = body.level === 'minimal' ? 'fps' : body.level;
  }
  (uiConfig as any).performanceHud = cur;
  scheduleStoreSave();
  res.json(buildPreviewPerformancePayload());
});

app.get('/api/system/proton-tools', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    tools: [
      { id: 'auto', name: 'Steam Default (Auto)', label: 'Steam Default (Auto)', source: 'Default' },
      { id: 'proton_experimental', name: 'Proton Experimental', label: 'Proton Experimental', source: 'Steam' },
      { id: 'proton_9', name: 'Proton 9.0', label: 'Proton 9.0', source: 'Steam' },
      { id: 'proton_8', name: 'Proton 8.0', label: 'Proton 8.0', source: 'Steam' },
      { id: 'GE-Proton9-20', name: 'GE-Proton9-20', label: 'GE-Proton9-20', source: 'Custom' },
      { id: 'Proton-Hotfix', name: 'Proton Hotfix', label: 'Proton Hotfix', source: 'Steam' },
    ],
    overrides: protonToolOverrides,
  });
});

app.post('/api/item/proton', (req: Request, res: Response) => {
  const { id, tool } = req.body || {};
  const sid = String(id || '').trim();
  const cleanTool = String(tool || 'auto').trim() || 'auto';
  if (!sid) {
    res.status(400).json({ ok: false, error: 'Missing item id' });
    return;
  }
  if (cleanTool === 'auto') delete protonToolOverrides[sid];
  else protonToolOverrides[sid] = cleanTool;
  saveStoreSync();
  res.json({ ok: true, id: sid, tool: cleanTool, steamUpdated: true });
});

app.post('/api/system/power', (req: Request, res: Response) => {
  const action = normalizeDesktopPowerAction((req.body || {}).action);
  const targetSession = String((req.body || {}).session || 'plasma').trim();
  const confirmed = Boolean((req.body || {}).confirmed === true);
  const labels: Record<string, string> = {
    lock: 'Session locked',
    suspend: 'Suspending PC to sleep (preview)',
    logout: 'Logging out to display manager (preview)',
    switch_session: `Switching desktop session to ${targetSession} (preview)`,
    restart_shell: 'Restarting BuildSlateDE shell (preview)',
    minimize: 'Showing desktop overview (preview)',
    exit_launcher: 'Exiting BuildSlateDE session (preview)',
    shutdown: 'Shutting down PC (preview)',
    reboot: 'Rebooting PC (preview)',
    hibernate: 'Hibernating PC (preview)',
  };
  if (!action || !labels[action]) {
    res.status(400).json({ ok: false, error: 'Unknown power action' });
    return;
  }
  if (powerActionRequiresConfirmation(action) && !confirmed) {
    res.status(400).json({ ok: false, requiresConfirm: true, error: `Confirmation required for ${action}` });
    return;
  }
  res.json({ ok: true, action, message: labels[action] });
});

/* ---------- Native Linux Desktop Environment (BuildSlateDE) APIs ---------- */
const previewDesktopState = {
  isDesktopSession: true,
  sessionType: 'wayland' as 'wayland' | 'x11',
  compositor: 'labwc',
  preferredCompositor: 'auto',
  shellBackend: 'webkitgtk',
  preferredShell: 'auto',
  deInstalled: true,
  autologinEnabled: false,
  lockPin: '',
  autoSleepMinutes: 30,
  hostname: os.hostname() || 'couch-linux',
  username: 'deck',
  distro: 'Fedora Linux 42 (BuildSlateDE)',
  kernel: `${os.type()} ${os.release()}`,
  cpu: (() => {
    const m = String(os.cpus()[0]?.model || '').trim();
    return (!m || m.toLowerCase() === 'unknown') ? 'AMD Ryzen 7 7840U (16 Threads)' : m;
  })(),
  gpu: 'AMD Radeon 780M (RADV PHOENIX)',
  ramTotalGb: Math.max(8, Math.round(os.totalmem() / (1024 ** 3))),
  battery: { present: true, percent: 84, charging: true },
  availableSessions: [
    { id: 'couch-de', name: 'BuildSlateDE (Wayland)', protocol: 'wayland', active: true },
    { id: 'couch-de-x11', name: 'BuildSlateDE (X11 Fallback)', protocol: 'x11', active: false },
    { id: 'plasma', name: 'KDE Plasma (Wayland)', protocol: 'wayland', active: false },
    { id: 'gnome', name: 'GNOME Desktop', protocol: 'wayland', active: false },
  ],
  availableCompositors: ['labwc', 'gamescope', 'cage', 'openbox'],
  displays: [
    {
      output: 'HDMI-A-1',
      name: 'Living Room OLED TV (HDMI-A-1)',
      primary: true,
      enabled: true,
      resolution: '3840x2160',
      refreshHz: 120,
      scale: 1.5,
      vrr: true,
      hdr: true,
      modes: ['3840x2160', '2560x1440', '1920x1080', '1280x720'],
      rates: [60, 120, 144],
    },
    {
      output: 'DP-1',
      name: 'Desk Monitor (DP-1)',
      primary: false,
      enabled: true,
      resolution: '2560x1440',
      refreshHz: 144,
      scale: 1.0,
      vrr: true,
      hdr: false,
      modes: ['2560x1440', '1920x1080'],
      rates: [60, 120, 144, 165],
    },
  ],
  nightLightTemp: 4500,
  network: {
    wifiEnabled: true,
    ethernetConnected: true,
    ethernetName: 'enp4s0 · 1 Gbps',
    activeSsid: 'LivingRoom_5G',
    ipAddress: '192.168.1.42',
    networks: [
      { ssid: 'LivingRoom_5G', signal: 94, security: 'WPA3', connected: true, saved: true },
      { ssid: 'Home_Mesh_6E', signal: 78, security: 'WPA2/WPA3', connected: false, saved: true },
      { ssid: 'Studio_Guest', signal: 56, security: 'WPA2', connected: false, saved: false },
      { ssid: 'Neighbor_5G', signal: 34, security: 'WPA2', connected: false, saved: false },
    ],
  },
  bluetooth: {
    powered: true,
    scanning: false,
    devices: [
      { mac: 'A4:5E:60:C1:88:12', name: 'DualSense Wireless Controller', kind: 'gamepad', paired: true, connected: true, battery: 82 },
      { mac: 'E4:17:D8:44:9A:01', name: '8BitDo Ultimate 2.4G / BT', kind: 'gamepad', paired: true, connected: false, battery: 95 },
      { mac: '94:DB:56:20:3C:F4', name: 'Sony WH-1000XM5', kind: 'audio', paired: true, connected: false, battery: 70 },
      { mac: 'DC:A6:32:77:11:B8', name: 'Keychron K3 Pro Keyboard', kind: 'keyboard', paired: false, connected: false, battery: null as number | null },
    ],
  },
  audioDevices: {
    defaultSink: 'hdmi-tv',
    defaultSource: 'usb-mic',
    sinks: [
      { id: 'hdmi-tv', name: 'Living Room TV (HDMI / DisplayPort)', volume: 75, muted: false },
      { id: 'bt-sony', name: 'Sony WH-1000XM5 (LDAC Bluetooth)', volume: 64, muted: false },
      { id: 'analog-out', name: 'Built-in Line Out / Headphones', volume: 50, muted: false },
    ],
    sources: [
      { id: 'usb-mic', name: 'DualSense / USB Desk Microphone', volume: 80, muted: false },
      { id: 'internal-mic', name: 'Built-in Digital Microphone', volume: 65, muted: false },
    ],
  },
  storage: [
    { id: 'nvme0n1p2', label: 'Linux Root (NVMe)', device: '/dev/nvme0n1p2', mountpoint: '/', fs: 'btrfs', totalGb: 1000, usedGb: 412, removable: false, mounted: true },
    { id: 'nvme1n1p1', label: 'Games SSD', device: '/dev/nvme1n1p1', mountpoint: '/mnt/nas-games', fs: 'ext4', totalGb: 2000, usedGb: 1184, removable: false, mounted: true },
    { id: 'sda1', label: 'Samsung_T7_USB', device: '/dev/sda1', mountpoint: '/run/media/deck/Samsung_T7_USB', fs: 'exfat', totalGb: 1000, usedGb: 158, removable: true, mounted: true },
  ],
  powerProfile: 'balanced' as 'power-saver' | 'balanced' | 'performance',
  notifications: [
    {
      id: 'notif-boot-1',
      app: 'BuildSlateDE',
      title: 'Native Wayland Session Active',
      body: 'Running on labwc with PipeWire audio, XDG Desktop Portal, and hardware acceleration.',
      urgency: 'normal',
      timestamp: Date.now() - 180000,
      read: false,
    },
    {
      id: 'notif-pad-2',
      app: 'Bluetooth',
      title: 'DualSense Wireless Controller Connected',
      body: 'Battery 82% · Gamepad navigation & Quick Guide Bar active.',
      urgency: 'normal',
      timestamp: Date.now() - 90000,
      read: false,
    },
  ] as DesktopNotification[],
  windows: [
    { id: 'win-steam', title: 'Steam (Background Client)', appId: 'steam', pid: 4120, workspace: 1, focused: false, minimized: true, tile: 'none' },
    { id: 'win-firefox', title: 'Firefox — YouTube TV', appId: 'firefox', pid: 4388, workspace: 1, focused: true, minimized: false, tile: 'none' },
    { id: 'win-terminal', title: 'Konsole — zsh', appId: 'org.kde.konsole', pid: 4512, workspace: 1, focused: false, minimized: false, tile: 'none' },
  ] as DesktopWindowItem[],
};

function addPreviewNotification(appName: string, title: string, body: string, urgency: 'low' | 'normal' | 'critical' = 'normal') {
  const res = pushDesktopNotification(
    previewDesktopState.notifications,
    { app: appName, title, body, urgency },
    Boolean(previewQuickState.dndEnabled),
  );
  previewDesktopState.notifications = res.list;
  return res.created;
}

let previewUpdateState: {
  ok: boolean;
  running: boolean;
  stage: 'idle' | 'downloading' | 'extracting' | 'installing' | 'restarting' | 'error';
  stageLabel: string;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
  error: string;
  latestVersion: string;
  assetUrl: string;
  shouldReloadShell: boolean;
} = {
  ok: true,
  running: false,
  stage: 'idle',
  stageLabel: 'Idle',
  progressPct: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  message: '',
  error: '',
  latestVersion: `v${APP_VERSION}`,
  assetUrl: '',
  shouldReloadShell: false,
};

async function checkLatestReleaseInfo() {
  const currentTag = `v${APP_VERSION}`;
  const fallbackAsset = 'https://github.com/LocalEClown/BuildSlateOS-rebuild/archive/refs/heads/main.tar.gz';
  let latest = currentTag;
  let name = `BuildSlateDE ${currentTag} (LocalEClown/BuildSlateOS-rebuild)`;
  let body = 'Unified version syncing across Settings, Control Center, library API, and native Linux launcher.';
  let url = 'https://github.com/LocalEClown/BuildSlateOS-rebuild';
  let assetUrl = fallbackAsset;
  try {
    const data = await fetchJson('https://api.github.com/repos/LocalEClown/BuildSlateOS-rebuild/releases/latest', {}, 2500);
    if (data?.tag_name) latest = data.tag_name;
    if (data?.name) name = data.name;
    if (data?.body) body = data.body;
    if (data?.html_url) url = data.html_url;
    assetUrl = pickUpdateReleaseAsset(data?.assets, fallbackAsset);
  } catch {
    // Graceful fallback if GitHub API is unreachable
  }
  if (!latest || compareSemverTags(latest, currentTag) < 0) {
    latest = currentTag;
    name = `BuildSlateDE ${currentTag} (LocalEClown/BuildSlateOS-rebuild)`;
  }
  return {
    ok: true,
    currentVersion: currentTag,
    latestVersion: latest,
    updateAvailable: compareSemverTags(latest, currentTag) > 0,
    releaseName: name,
    releaseNotes: body,
    htmlUrl: url,
    assetUrl,
  };
}

app.get('/api/desktop/update/check', async (_req: Request, res: Response) => {
  res.json(await checkLatestReleaseInfo());
});

app.get('/api/desktop/update/status', (_req: Request, res: Response) => {
  res.json(previewUpdateState);
});

app.post('/api/desktop/update/apply', async (req: Request, res: Response) => {
  if (previewUpdateState.running) {
    return res.json(previewUpdateState);
  }
  const latestInfo = await checkLatestReleaseInfo();
  const reqUrl = String(req.body?.assetUrl || '').trim();
  const allowedHost = reqUrl.startsWith('https://github.com/')
    || reqUrl.startsWith('https://objects.githubusercontent.com/')
    || reqUrl.startsWith('https://release-assets.githubusercontent.com/')
    || reqUrl.startsWith('https://codeload.github.com/');
  const assetUrl = allowedHost ? reqUrl : latestInfo.assetUrl;
  const targetVersion = String(req.body?.latestVersion || latestInfo.latestVersion || `v${APP_VERSION}`);

  previewUpdateState = {
    ok: true,
    running: true,
    stage: 'downloading',
    stageLabel: 'Downloading',
    progressPct: 10,
    downloadedBytes: 0,
    totalBytes: 0,
    message: `Downloading BuildSlateDE ${targetVersion} from LocalEClown/BuildSlateOS-rebuild…`,
    error: '',
    latestVersion: targetVersion,
    assetUrl,
    shouldReloadShell: false,
  };

  (async () => {
    const stageDir = path.join(DATA_DIR, 'update-staging');
    const extractDir = path.join(stageDir, 'extracted');
    try {
      fs.mkdirSync(stageDir, { recursive: true });
      fs.rmSync(extractDir, { recursive: true, force: true });
      fs.mkdirSync(extractDir, { recursive: true });

      const archiveFile = path.join(stageDir, `buildslate-de-${targetVersion.replace(/[^A-Za-z0-9._-]/g, '_')}.tar.gz`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const resp = await fetch(assetUrl, {
          headers: { 'User-Agent': `BuildSlateDE/${APP_VERSION}` },
          signal: controller.signal,
        });
        if (!resp.ok) {
          throw new Error(`Download failed (${resp.status})`);
        }
        const totalBytes = Number(resp.headers.get('content-length') || 0);
        const chunks: Buffer[] = [];
        let downloaded = 0;
        let lastPct = 10;
        if (resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              const b = Buffer.from(value);
              chunks.push(b);
              downloaded += b.length;
              const pct = totalBytes > 0
                ? Math.max(10, Math.min(58, 10 + Math.round((downloaded / totalBytes) * 48)))
                : Math.min(56, 12 + Math.floor(downloaded / (384 * 1024)));
              if (pct >= lastPct + 3 || (totalBytes > 0 && downloaded >= totalBytes)) {
                lastPct = pct;
                previewUpdateState = {
                  ...previewUpdateState,
                  stage: 'downloading',
                  stageLabel: 'Downloading',
                  progressPct: pct,
                  downloadedBytes: downloaded,
                  totalBytes,
                  message: totalBytes > 0
                    ? `Downloading ${targetVersion}… ${pct}% (${(downloaded / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} MB)`
                    : `Downloading ${targetVersion}… (${(downloaded / 1048576).toFixed(1)} MB)`,
                };
              }
            }
          }
          fs.writeFileSync(archiveFile, Buffer.concat(chunks));
        } else {
          const buf = Buffer.from(await resp.arrayBuffer());
          fs.writeFileSync(archiveFile, buf);
        }
      } finally {
        clearTimeout(timer);
      }

      previewUpdateState = {
        ...previewUpdateState,
        stage: 'extracting',
        stageLabel: 'Extracting',
        progressPct: 66,
        message: `Extracting BuildSlateDE ${targetVersion} update package…`,
      };
      await execFileAsync('tar', ['-xzf', archiveFile, '-C', extractDir], { timeout: 30000 });

      const extractedRuntime = fs.existsSync(path.join(extractDir, 'buildslate-de', 'launcher.py'))
        ? path.join(extractDir, 'buildslate-de')
        : null;
      if (!extractedRuntime) {
        throw new Error('Downloaded update archive did not contain buildslate-de runtime files.');
      }

      previewUpdateState = {
        ...previewUpdateState,
        stage: 'installing',
        stageLabel: 'Installing',
        progressPct: 86,
        message: `Installing BuildSlateDE ${targetVersion} update package…`,
      };

      const isStandaloneDeploy = !fs.existsSync(path.join(ROOT, '.git'));
      if (isStandaloneDeploy && fs.existsSync(LAUNCHER_DIR)) {
        fs.cpSync(extractedRuntime, LAUNCHER_DIR, { recursive: true, force: true });
      }
      await new Promise((r) => setTimeout(r, 300));

      addPreviewNotification(
        'System Update',
        `BuildSlateDE ${targetVersion} Installed`,
        'Reloading shell session to apply the update.',
      );
      previewUpdateState = {
        ok: true,
        running: false,
        stage: 'restarting',
        stageLabel: 'Complete',
        progressPct: 100,
        downloadedBytes: previewUpdateState.downloadedBytes,
        totalBytes: previewUpdateState.totalBytes,
        message: `Updated to ${targetVersion}! Reloading shell session…`,
        error: '',
        latestVersion: targetVersion,
        assetUrl,
        shouldReloadShell: true,
      };
    } catch (err: any) {
      previewUpdateState = {
        ok: false,
        running: false,
        stage: 'error',
        stageLabel: 'Error',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: `Update failed: ${err?.message || 'Download error'}`,
        error: err?.message || 'Download error',
        latestVersion: targetVersion,
        assetUrl,
        shouldReloadShell: false,
      };
    } finally {
      try {
        fs.rmSync(extractDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  })();

  res.json(previewUpdateState);
});

app.get('/api/desktop/session', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    version: APP_VERSION,
    isDesktopSession: previewDesktopState.isDesktopSession,
    sessionType: previewDesktopState.sessionType,
    compositor: previewDesktopState.compositor,
    preferredCompositor: previewDesktopState.preferredCompositor,
    shellBackend: previewDesktopState.shellBackend,
    preferredShell: previewDesktopState.preferredShell,
    deInstalled: previewDesktopState.deInstalled,
    autologinEnabled: previewDesktopState.autologinEnabled,
    hasLockPin: Boolean(previewDesktopState.lockPin),
    autoSleepMinutes: previewDesktopState.autoSleepMinutes,
    hostname: previewDesktopState.hostname,
    username: previewDesktopState.username,
    distro: previewDesktopState.distro,
    kernel: previewDesktopState.kernel,
    uptimeSec: Math.round(os.uptime()),
    cpu: previewDesktopState.cpu,
    gpu: previewDesktopState.gpu,
    ramTotalGb: previewDesktopState.ramTotalGb,
    battery: previewDesktopState.battery,
    availableSessions: previewDesktopState.availableSessions,
    availableCompositors: previewDesktopState.availableCompositors,
    unreadNotifications: previewDesktopState.notifications.filter((n) => !n.read).length,
    openWindowCount: previewDesktopState.windows.length,
    activeSsid: previewDesktopState.network.wifiEnabled ? previewDesktopState.network.activeSsid : '',
    wifiEnabled: previewDesktopState.network.wifiEnabled,
    bluetoothPowered: previewDesktopState.bluetooth.powered,
    bluetoothConnectedCount: previewDesktopState.bluetooth.devices.filter((d) => d.connected).length,
    powerProfile: previewDesktopState.powerProfile,
  });
});

app.post('/api/desktop/session-config', (req: Request, res: Response) => {
  const body = req.body || {};
  if (body.preferredCompositor !== undefined) {
    previewDesktopState.preferredCompositor = normalizeCompositorChoice(body.preferredCompositor);
    previewDesktopState.compositor = previewDesktopState.preferredCompositor === 'auto' ? 'labwc' : previewDesktopState.preferredCompositor;
  }
  if (body.preferredShell !== undefined) {
    previewDesktopState.preferredShell = normalizeShellBackendChoice(body.preferredShell);
    previewDesktopState.shellBackend = previewDesktopState.preferredShell === 'auto' ? 'webkitgtk' : previewDesktopState.preferredShell;
  }
  if (typeof body.autologinEnabled === 'boolean') {
    previewDesktopState.autologinEnabled = body.autologinEnabled;
  }
  if (typeof body.autoSleepMinutes === 'number' && Number.isFinite(body.autoSleepMinutes)) {
    previewDesktopState.autoSleepMinutes = Math.max(0, Math.min(240, Math.round(body.autoSleepMinutes)));
  }
  if (typeof body.lockPin === 'string') {
    previewDesktopState.lockPin = body.lockPin.replace(/[^0-9A-Za-z]/g, '').slice(0, 12);
  }
  addPreviewNotification('BuildSlateDE', 'Session Preferences Saved', `Compositor: ${previewDesktopState.preferredCompositor} · Shell: ${previewDesktopState.preferredShell}`);
  res.json({
    ok: true,
    preferredCompositor: previewDesktopState.preferredCompositor,
    compositor: previewDesktopState.compositor,
    preferredShell: previewDesktopState.preferredShell,
    shellBackend: previewDesktopState.shellBackend,
    autologinEnabled: previewDesktopState.autologinEnabled,
    autoSleepMinutes: previewDesktopState.autoSleepMinutes,
    hasLockPin: Boolean(previewDesktopState.lockPin),
  });
});

app.post('/api/desktop/unlock', (req: Request, res: Response) => {
  const pin = String((req.body || {}).pin || '').trim();
  if (previewDesktopState.lockPin && pin !== previewDesktopState.lockPin) {
    res.status(401).json({ ok: false, error: 'Incorrect PIN' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/desktop/displays', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    displays: previewDesktopState.displays,
    brightness: previewQuickState.brightness,
    nightLightEnabled: previewQuickState.nightLightEnabled,
    nightLightTemp: previewDesktopState.nightLightTemp,
  });
});

app.post('/api/desktop/displays', (req: Request, res: Response) => {
  const body = req.body || {};
  if (typeof body.brightness === 'number' && Number.isFinite(body.brightness)) {
    previewQuickState.brightness = Math.max(10, Math.min(100, Math.round(body.brightness)));
  }
  if (typeof body.nightLightEnabled === 'boolean') {
    previewQuickState.nightLightEnabled = body.nightLightEnabled;
  }
  if (typeof body.nightLightTemp === 'number' && Number.isFinite(body.nightLightTemp)) {
    previewDesktopState.nightLightTemp = Math.max(2500, Math.min(6500, Math.round(body.nightLightTemp)));
  }
  const outName = String(body.output || '').trim();
  if (outName) {
    if (!isValidDisplayOutputName(outName)) {
      res.status(400).json({ ok: false, error: 'Invalid display output name' });
      return;
    }
    const disp = previewDesktopState.displays.find((d) => d.output === outName);
    if (!disp) {
      res.status(404).json({ ok: false, error: 'Display output not found' });
      return;
    }
    if (body.resolution !== undefined) {
      const rStr = String(body.resolution).trim();
      if (!isValidResolutionString(rStr)) {
        res.status(400).json({ ok: false, error: 'Invalid resolution format' });
        return;
      }
      disp.resolution = rStr;
    }
    if (typeof body.refreshHz === 'number' && Number.isFinite(body.refreshHz)) {
      disp.refreshHz = Math.max(24, Math.min(360, Math.round(body.refreshHz)));
    }
    if (typeof body.scale === 'number' && Number.isFinite(body.scale)) {
      disp.scale = Math.max(0.5, Math.min(3.0, Number(body.scale)));
    }
    if (typeof body.vrr === 'boolean') disp.vrr = body.vrr;
    if (typeof body.hdr === 'boolean') disp.hdr = body.hdr;
    addPreviewNotification('Display', `${disp.output} Updated`, `${disp.resolution} @ ${disp.refreshHz}Hz · ${Math.round(disp.scale * 100)}% scale`);
  }
  res.json({
    ok: true,
    displays: previewDesktopState.displays,
    brightness: previewQuickState.brightness,
    nightLightEnabled: previewQuickState.nightLightEnabled,
    nightLightTemp: previewDesktopState.nightLightTemp,
  });
});

app.get('/api/desktop/network', (_req: Request, res: Response) => {
  res.json({ ok: true, ...previewDesktopState.network, vpnEnabled: previewQuickState.surfsharkEnabled });
});

app.post('/api/desktop/network/wifi-toggle', (req: Request, res: Response) => {
  const next = typeof (req.body || {}).enabled === 'boolean'
    ? Boolean(req.body.enabled)
    : !previewDesktopState.network.wifiEnabled;
  previewDesktopState.network.wifiEnabled = next;
  previewQuickState.wifiEnabled = next;
  if (!next) {
    previewDesktopState.network.activeSsid = '';
    previewDesktopState.network.networks.forEach((n) => { n.connected = false; });
  }
  res.json({ ok: true, ...previewDesktopState.network });
});

app.post('/api/desktop/network/wifi-connect', (req: Request, res: Response) => {
  const ssid = sanitizeWifiSsid((req.body || {}).ssid);
  if (!ssid) {
    res.status(400).json({ ok: false, error: 'Missing Wi-Fi network name' });
    return;
  }
  previewDesktopState.network.wifiEnabled = true;
  previewQuickState.wifiEnabled = true;
  previewDesktopState.network.activeSsid = ssid;
  let found = false;
  previewDesktopState.network.networks.forEach((n) => {
    const match = n.ssid === ssid;
    n.connected = match;
    if (match) {
      n.saved = true;
      found = true;
    }
  });
  if (!found) {
    previewDesktopState.network.networks.unshift({ ssid, signal: 88, security: 'WPA2', connected: true, saved: true });
  }
  addPreviewNotification('Network', 'Wi-Fi Connected', `Connected to ${ssid}`);
  res.json({ ok: true, message: `Connected to ${ssid}`, ...previewDesktopState.network });
});

app.post('/api/desktop/network/wifi-disconnect', (_req: Request, res: Response) => {
  previewDesktopState.network.activeSsid = '';
  previewDesktopState.network.networks.forEach((n) => { n.connected = false; });
  res.json({ ok: true, message: 'Disconnected from Wi-Fi', ...previewDesktopState.network });
});

app.get('/api/desktop/bluetooth', (_req: Request, res: Response) => {
  res.json({ ok: true, ...previewDesktopState.bluetooth });
});

app.post('/api/desktop/bluetooth/action', (req: Request, res: Response) => {
  const { action, mac } = req.body || {};
  const act = String(action || '').trim().toLowerCase();
  if (act === 'power') {
    const next = typeof (req.body || {}).enabled === 'boolean'
      ? Boolean(req.body.enabled)
      : !previewDesktopState.bluetooth.powered;
    previewDesktopState.bluetooth.powered = next;
    previewQuickState.bluetoothEnabled = next;
    if (!next) previewDesktopState.bluetooth.devices.forEach((d) => { d.connected = false; });
    res.json({ ok: true, message: next ? 'Bluetooth On' : 'Bluetooth Off', ...previewDesktopState.bluetooth });
    return;
  }
  if (act === 'scan') {
    previewDesktopState.bluetooth.powered = true;
    previewDesktopState.bluetooth.scanning = true;
    setTimeout(() => { previewDesktopState.bluetooth.scanning = false; }, 2200);
    res.json({ ok: true, message: 'Scanning for Bluetooth devices…', ...previewDesktopState.bluetooth });
    return;
  }
  const cleanMac = String(mac || '').trim();
  if (!isValidBluetoothMac(cleanMac)) {
    res.status(400).json({ ok: false, error: 'Invalid Bluetooth address' });
    return;
  }
  const dev = previewDesktopState.bluetooth.devices.find((d) => d.mac.toLowerCase() === cleanMac.toLowerCase());
  if (!dev) {
    res.status(404).json({ ok: false, error: 'Bluetooth device not found' });
    return;
  }
  if (act === 'connect' || act === 'pair') {
    previewDesktopState.bluetooth.powered = true;
    dev.paired = true;
    dev.connected = true;
    addPreviewNotification('Bluetooth', `${dev.name} Connected`, 'Ready for use in BuildSlateDE.');
    res.json({ ok: true, message: `Connected ${dev.name}`, ...previewDesktopState.bluetooth });
    return;
  }
  if (act === 'disconnect') {
    dev.connected = false;
    res.json({ ok: true, message: `Disconnected ${dev.name}`, ...previewDesktopState.bluetooth });
    return;
  }
  if (act === 'forget') {
    dev.connected = false;
    dev.paired = false;
    res.json({ ok: true, message: `Removed ${dev.name}`, ...previewDesktopState.bluetooth });
    return;
  }
  res.status(400).json({ ok: false, error: 'Unknown Bluetooth action' });
});

app.get('/api/desktop/audio-devices', (_req: Request, res: Response) => {
  res.json({ ok: true, ...previewDesktopState.audioDevices });
});

app.post('/api/desktop/audio-devices', (req: Request, res: Response) => {
  const { defaultSink, defaultSource, sinkVolume } = req.body || {};
  if (defaultSink && previewDesktopState.audioDevices.sinks.some((s) => s.id === String(defaultSink))) {
    previewDesktopState.audioDevices.defaultSink = String(defaultSink);
    const s = previewDesktopState.audioDevices.sinks.find((x) => x.id === String(defaultSink));
    if (s) {
      previewQuickState.volume = Math.max(0, Math.min(1, s.volume / 100));
      addPreviewNotification('Audio', 'Output Switched', s.name);
    }
  }
  if (defaultSource && previewDesktopState.audioDevices.sources.some((s) => s.id === String(defaultSource))) {
    previewDesktopState.audioDevices.defaultSource = String(defaultSource);
  }
  if (typeof sinkVolume === 'number' && Number.isFinite(sinkVolume)) {
    const pct = Math.max(0, Math.min(100, Math.round(sinkVolume)));
    const cur = previewDesktopState.audioDevices.sinks.find((x) => x.id === previewDesktopState.audioDevices.defaultSink);
    if (cur) cur.volume = pct;
    previewQuickState.volume = pct / 100;
  }
  res.json({ ok: true, ...previewDesktopState.audioDevices });
});

app.get('/api/desktop/storage', (_req: Request, res: Response) => {
  res.json({ ok: true, drives: previewDesktopState.storage });
});

app.post('/api/desktop/storage/action', (req: Request, res: Response) => {
  const { id, action } = req.body || {};
  const drive = previewDesktopState.storage.find((d) => d.id === String(id || ''));
  if (!drive) {
    res.status(404).json({ ok: false, error: 'Storage volume not found' });
    return;
  }
  const act = String(action || '').toLowerCase();
  if (act === 'eject' && drive.removable) {
    drive.mounted = false;
    addPreviewNotification('Storage', `${drive.label} Safely Ejected`, 'You can now unplug this drive.');
    res.json({ ok: true, message: `Safely ejected ${drive.label}`, drives: previewDesktopState.storage });
    return;
  }
  if (act === 'mount' && drive.removable) {
    drive.mounted = true;
    addPreviewNotification('Storage', `${drive.label} Mounted`, `Available at ${drive.mountpoint}`);
    res.json({ ok: true, message: `Mounted ${drive.label}`, drives: previewDesktopState.storage });
    return;
  }
  res.status(400).json({ ok: false, error: 'Unsupported storage action' });
});

app.get('/api/desktop/power-profile', (_req: Request, res: Response) => {
  res.json({ ok: true, profile: previewDesktopState.powerProfile });
});

app.post('/api/desktop/power-profile', (req: Request, res: Response) => {
  previewDesktopState.powerProfile = normalizePowerProfile((req.body || {}).profile);
  addPreviewNotification('Power', 'Power Profile Updated', `Active mode: ${previewDesktopState.powerProfile}`);
  res.json({ ok: true, profile: previewDesktopState.powerProfile });
});

app.get('/api/desktop/notifications', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    notifications: previewDesktopState.notifications,
    unread: previewDesktopState.notifications.filter((n) => !n.read).length,
    dndEnabled: Boolean(previewQuickState.dndEnabled),
  });
});

app.post('/api/desktop/notifications/mark-read', (_req: Request, res: Response) => {
  previewDesktopState.notifications.forEach((n) => { n.read = true; });
  res.json({ ok: true, unread: 0, notifications: previewDesktopState.notifications });
});

app.post('/api/desktop/notifications/dismiss', (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '');
  previewDesktopState.notifications = previewDesktopState.notifications.filter((n) => n.id !== id);
  res.json({ ok: true, notifications: previewDesktopState.notifications, unread: previewDesktopState.notifications.filter((n) => !n.read).length });
});

app.post('/api/desktop/notifications/clear', (_req: Request, res: Response) => {
  previewDesktopState.notifications = [];
  res.json({ ok: true, notifications: [], unread: 0 });
});

app.post('/api/desktop/notifications/test', (req: Request, res: Response) => {
  const title = String((req.body || {}).title || 'Desktop Notification Ready').slice(0, 100);
  const body = String((req.body || {}).body || 'Notifications from Linux apps, Steam, and hardware events appear here.').slice(0, 240);
  const created = addPreviewNotification('BuildSlateDE', title, body, 'normal');
  res.json({ ok: true, notification: created, notifications: previewDesktopState.notifications, unread: previewDesktopState.notifications.filter((n) => !n.read).length });
});

app.get('/api/desktop/windows', (_req: Request, res: Response) => {
  const list = previewDesktopState.windows.slice();
  if (simulatedRun && Date.now() < simulatedRun.until && !list.some((w) => w.id === simulatedRun!.id)) {
    list.unshift({
      id: simulatedRun.id,
      title: simulatedRun.title,
      appId: simulatedRun.id,
      pid: 1000,
      workspace: 1,
      focused: true,
      minimized: false,
      tile: 'fullscreen',
    });
  }
  res.json({ ok: true, windows: list });
});

app.post('/api/desktop/windows/action', (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '');
  const action = String((req.body || {}).action || '').toLowerCase() as 'focus' | 'tile_left' | 'tile_right' | 'maximize' | 'fullscreen' | 'minimize' | 'close';
  if (!id || !['focus', 'tile_left', 'tile_right', 'maximize', 'fullscreen', 'minimize', 'close'].includes(action)) {
    res.status(400).json({ ok: false, error: 'Invalid window action' });
    return;
  }
  if (simulatedRun && simulatedRun.id === id && action === 'close') {
    simulatedRun = null;
  }
  previewDesktopState.windows = applyDesktopWindowAction(previewDesktopState.windows, id, action);
  res.json({ ok: true, windows: previewDesktopState.windows });
});

app.get('/api/system/quick-status', (_req: Request, res: Response) => {
  const perfCfg = ((uiConfig as any)?.performanceHud && typeof (uiConfig as any).performanceHud === 'object')
    ? (uiConfig as any).performanceHud
    : {};
  res.json({ ok: true, ...previewQuickState, fpsHudEnabled: Boolean(perfCfg.enabled) });
});

app.post('/api/system/quick-action', (req: Request, res: Response) => {
  const { action, enabled, command, cmd, label, tool } = req.body || {};
  let act = String(action || '').toLowerCase();
  const aliasMap: Record<string, string> = {
    toggle_mute: 'mute',
    toggle_wifi: 'wifi',
    toggle_bluetooth: 'bluetooth',
    toggle_surfshark: 'surfshark',
    toggle_mic_mute: 'mic_mute',
    toggle_game_mode: 'game_mode',
    toggle_night_light: 'night_light',
    toggle_stay_awake: 'stay_awake',
    toggle_airplane: 'airplane_mode',
    toggle_dnd: 'dnd',
    toggle_touchpad: 'touchpad',
  };
  act = aliasMap[act] || act;
  if (act === 'launch_tool') {
    const cleanTool = String(tool || '').toLowerCase().replace(/_/g, '-');
    const toolMap: Record<string, string> = {
      terminal: 'console',
      'pc-settings': 'pc-settings',
      sysmon: 'sysmon',
      calculator: 'calculator',
      dolphin: 'dolphin',
    };
    act = toolMap[cleanTool] || cleanTool;
  } else if (act === 'run_custom') {
    act = 'custom';
  }
  let message = 'Updated quick control';
  if (act === 'mute') {
    previewQuickState.muted = typeof enabled === 'boolean' ? enabled : !previewQuickState.muted;
    message = previewQuickState.muted ? 'Audio muted' : 'Audio unmuted';
  } else if (act === 'mic_mute') {
    previewQuickState.micMuted = typeof enabled === 'boolean' ? enabled : !previewQuickState.micMuted;
    message = previewQuickState.micMuted ? 'Microphone muted' : 'Microphone live';
  } else if (act === 'wifi') {
    previewQuickState.wifiEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.wifiEnabled;
    message = previewQuickState.wifiEnabled ? 'Wi-Fi enabled' : 'Wi-Fi disabled';
  } else if (act === 'bluetooth') {
    previewQuickState.bluetoothEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.bluetoothEnabled;
    message = previewQuickState.bluetoothEnabled ? 'Bluetooth enabled' : 'Bluetooth disabled';
  } else if (act === 'surfshark') {
    if (!previewQuickState.surfsharkAvailable) {
      res.json({
        ok: true,
        ...previewQuickState,
        needsWireguardImport: true,
        detectedConfs: previewVpnDetectedConfs,
        message: 'No NetworkManager VPN configured yet — opening guided VPN setup',
      });
      return;
    }
    previewQuickState.surfsharkEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.surfsharkEnabled;
    message = previewQuickState.surfsharkEnabled ? 'VPN connected silently via NetworkManager' : 'VPN disconnected silently';
  } else if (act === 'game_mode') {
    previewQuickState.gameModeEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.gameModeEnabled;
    message = previewQuickState.gameModeEnabled ? 'Game Mode enabled' : 'Game Mode disabled';
  } else if (act === 'night_light') {
    previewQuickState.nightLightEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.nightLightEnabled;
    message = previewQuickState.nightLightEnabled ? 'Night Light enabled' : 'Night Light disabled';
  } else if (act === 'stay_awake') {
    previewQuickState.stayAwakeEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.stayAwakeEnabled;
    message = previewQuickState.stayAwakeEnabled ? 'Stay Awake enabled' : 'Stay Awake disabled';
  } else if (act === 'airplane_mode') {
    previewQuickState.airplaneModeEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.airplaneModeEnabled;
    if (previewQuickState.airplaneModeEnabled) {
      previewQuickState.wifiEnabled = false;
      previewQuickState.bluetoothEnabled = false;
    }
    message = previewQuickState.airplaneModeEnabled ? 'Airplane Mode enabled' : 'Airplane Mode disabled';
  } else if (act === 'dnd') {
    previewQuickState.dndEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.dndEnabled;
    message = previewQuickState.dndEnabled ? 'Do Not Disturb enabled' : 'Do Not Disturb disabled';
  } else if (act === 'touchpad') {
    previewQuickState.touchpadEnabled = typeof enabled === 'boolean' ? enabled : !previewQuickState.touchpadEnabled;
    message = previewQuickState.touchpadEnabled ? 'Touchpad enabled' : 'Touchpad disabled';
  } else if (act === 'brightness_up') {
    previewQuickState.brightness = Math.min(100, previewQuickState.brightness + 10);
    message = `Brightness ${previewQuickState.brightness}%`;
  } else if (act === 'brightness_down') {
    previewQuickState.brightness = Math.max(10, previewQuickState.brightness - 10);
    message = `Brightness ${previewQuickState.brightness}%`;
  } else if (['sysmon', 'console', 'calculator', 'dolphin', 'pc-settings', 'custom'].includes(act)) {
    const names: Record<string, string> = {
      sysmon: 'System Monitor',
      console: 'Terminal Console',
      calculator: 'Calculator',
      dolphin: 'Dolphin File Manager',
      'pc-settings': 'PC Settings',
      custom: String(label || command || cmd || 'Custom Command'),
    };
    message = `Launched ${names[act] || act} (preview)`;
  } else {
    res.status(400).json({ ok: false, error: 'Unknown quick action', ...previewQuickState });
    return;
  }
  res.json({ ok: true, message, ...previewQuickState });
});

app.post('/api/system/guide-layer', (req: Request, res: Response) => {
  const { open, resumeGame = true } = req.body || {};
  previewGuideOpen = Boolean(open);
  res.json({
    ok: true,
    open: previewGuideOpen,
    keepAbove: previewGuideOpen,
    nativeGuideLayer: false,
    focusedGame: Boolean(!previewGuideOpen && resumeGame && simulatedRun),
  });
});

app.post('/api/system/guide-toggle', (req: Request, res: Response) => {
  const body = req.body || {};
  const nextOpen = typeof body.open === 'boolean' ? body.open : !previewGuideOpen;
  previewGuideOpen = Boolean(nextOpen);
  previewGuideToggleSeq += 1;
  res.json({
    ok: true,
    open: previewGuideOpen,
    guideToggleSeq: previewGuideToggleSeq,
    nativeGuideLayer: false,
  });
});

app.get('/api/system/tasks', (_req: Request, res: Response) => {
  if (simulatedRun && Date.now() >= simulatedRun.until) {
    simulatedRun = null;
  }
  const tasks = simulatedRun ? [{ ...simulatedRun, pid: 1000 }] : [];
  res.json({ ok: true, tasks });
});

app.post('/api/system/focus', (req: Request, res: Response) => {
  const { id, title, pid } = req.body || {};
  if (simulatedRun && Date.now() >= simulatedRun.until) {
    simulatedRun = null;
  }
  if (!simulatedRun) {
    res.json({ ok: false, error: 'Window not found' });
    return;
  }
  const matchId = id && simulatedRun.id === String(id);
  const matchTitle = title && simulatedRun.title.toLowerCase().includes(String(title).trim().toLowerCase());
  const matchPid = pid !== undefined && Number(pid) === 1000;
  if (matchId || matchTitle || matchPid || (!id && !title && pid === undefined)) {
    simulatedRun.until = Date.now() + 30000;
    res.json({ ok: true, task: { ...simulatedRun, pid: 1000 } });
    return;
  }
  res.json({ ok: false, error: 'Window not found' });
});

app.post('/api/system/terminate', (req: Request, res: Response) => {
  const { id, title, pid } = req.body || {};
  if (simulatedRun && Date.now() >= simulatedRun.until) {
    simulatedRun = null;
  }
  let stopped = 0;
  if (simulatedRun) {
    const matchId = id && simulatedRun.id === String(id);
    const matchTitle = title && simulatedRun.title.toLowerCase().includes(String(title).trim().toLowerCase());
    const matchPid = pid !== undefined && Number(pid) === 1000;
    if (matchId || matchTitle || matchPid || (!id && !title && pid === undefined)) {
      simulatedRun = null;
      stopped = 1;
    }
  }
  res.json({ ok: true, stopped });
});

app.post('/api/add-game', async (req: Request, res: Response) => {
  const { path: filePath, title } = req.body || {};
  if (!filePath || typeof filePath !== 'string') {
    res.status(400).json({ error: 'Invalid path' });
    return;
  }
  const cleanTitle = String(title || path.posix.basename(filePath).replace(/\.(exe|sh|appimage|desktop)$/i, '').replace(/[_.]+/g, ' ')).trim() || 'Added Game';
  const id = 'custom-' + cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) + '-' + (baseGames.length + 1);
  const newItem: GameItem = {
    id,
    title: cleanTitle,
    type: 'game',
    source: 'Added',
    color: '#0f766e',
    playtimeMinutes: 0,
    playtimeSource: 'Tracked',
    added: true,
    path: filePath,
  };
  baseGames.push(newItem);
  addedGames.push(newItem);
  removedGameIds.delete(id);
  try {
    await Promise.race([
      ensureItemSgdbArtwork(newItem),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  } catch {}
  resolveThemeMusic(newItem).catch(() => {});
  saveStoreSync();
  res.json({ ok: true, id });
});

app.post('/api/remove-game', (req: Request, res: Response) => {
  const { id } = req.body || {};
  if (!id) {
    res.status(400).json({ error: 'Invalid id' });
    return;
  }
  const sid = String(id);
  baseGames = baseGames.filter((g) => g.id !== sid);
  addedGames = addedGames.filter((g) => g.id !== sid);
  if (INITIAL_BASE_GAMES.some((g) => g.id === sid)) {
    removedGameIds.add(sid);
  }
  delete mediaOverrides[sid];
  delete titleOverrides[sid];
  delete typeOverrides[sid];
  delete inputBridgeOverrides[sid];
  delete customPlaytime[sid];
  delete metaCache[sid];
  delete musicCache[sid];
  saveStoreSync();
  res.json({ ok: true });
});

app.post('/api/launch', (req: Request, res: Response) => {
  const { id, bridgeMode } = req.body || {};
  const reqId = String(id || '').trim();
  let it: { id: string; title: string; type: 'game' | 'app'; source: string } | undefined = baseGames.find((g) => g.id === reqId);
  if (!it && reqId) {
    const sfHit = mergedStorefrontCatalog().find((c) => c.id === reqId);
    if (sfHit) {
      it = {
        id: sfHit.id,
        title: sfHit.title,
        type: sfHit.type === 'app' ? 'app' : 'game',
        source: sfHit.source,
      };
    }
  }
  if (!it) {
    res.status(404).json({ error: 'Not in library' });
    return;
  }
  const effType = typeOverrides[it.id] || it.type;
  const effBridge = ['hybrid', 'keys', 'off'].includes(String(bridgeMode))
    ? String(bridgeMode)
    : (effType === 'app' ? 'hybrid' : 'off');
  if (simulatedRun && Date.now() < simulatedRun.until && simulatedRun.id === it.id) {
    simulatedRun.until = Date.now() + 30000;
    res.json({ ok: true, error: null, focusedExisting: true, bridgeMode: effBridge });
    return;
  }
  simulatedRun = {
    id: it.id,
    title: titleOverrides[it.id] || it.title,
    type: effType,
    bridgeMode: effBridge,
    until: Date.now() + 30000,
  };
  if (!Array.isArray((uiConfig as any).recentLaunchedIds)) {
    (uiConfig as any).recentLaunchedIds = [];
  }
  const currentRecent = (uiConfig as any).recentLaunchedIds.filter((x: string) => x !== it.id);
  currentRecent.unshift(it.id);
  (uiConfig as any).recentLaunchedIds = currentRecent.slice(0, 50);
  if (effType === 'game' && it.source !== 'Steam') {
    customPlaytime[it.id] = (customPlaytime[it.id] || 0) + 1;
  }
  scheduleStoreSave();
  res.json({ ok: true, error: null, focusedExisting: false, bridgeMode: effBridge });
});

app.post('/api/resume-launcher', (_req: Request, res: Response) => {
  simulatedRun = null;
  res.json({ ok: true });
});

app.post('/api/exit-running', (req: Request, res: Response) => {
  const mode = String((req.body || {}).mode || 'apps') === 'all' ? 'all' : 'apps';
  let stopped = 0;
  if (simulatedRun && (mode === 'all' || simulatedRun.type === 'app')) {
    simulatedRun = null;
    stopped = 1;
  }
  res.json({ ok: true, stopped, mode });
});

app.get('/api/fix-match/search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  const itemType = req.query.type === 'app' ? 'app' : 'game';
  if (!q) {
    res.json({ ok: true, matches: [] });
    return;
  }
  const [steamRes, sgdbRes] = await Promise.all([
    fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=us`, {}, 6000).catch(() => null),
    sgdbSearch(q, itemType).catch(() => []),
  ]);
  const steamItems: any[] = Array.isArray(steamRes?.items) ? steamRes.items : [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const matches: Array<{
    title: string;
    steamAppId: number | null;
    sgdbId: number | null;
    releaseDate: string;
    source: string;
  }> = [];
  const usedSgdb = new Set<number>();

  // Priority 1: SteamGridDB results first as requested
  for (const sg of sgdbRes.slice(0, 16)) {
    usedSgdb.add(sg.id);
    const n = norm(sg.name);
    const stMatch = steamItems.find((s) => norm(s.name) === n) || null;
    const rel = sg.release_date ? String(new Date(Number(sg.release_date) * 1000).getUTCFullYear()) : '';
    matches.push({
      title: sg.name,
      steamAppId: stMatch ? Number(stMatch.id || 0) || null : null,
      sgdbId: sg.id,
      releaseDate: rel,
      source: stMatch ? 'SteamGridDB + Steam' : 'SteamGridDB',
    });
  }

  // Priority 2: Remaining Steam Store items
  for (const st of steamItems.slice(0, 12)) {
    const title = String(st.name || '').trim();
    const steamAppId = Number(st.id || 0) || null;
    if (!title) continue;
    const n = norm(title);
    if (matches.some((m) => norm(m.title) === n)) continue;
    matches.push({
      title,
      steamAppId,
      sgdbId: null,
      releaseDate: '',
      source: 'Steam Store',
    });
  }

  res.json({ ok: true, matches: matches.slice(0, 24) });
});

app.post('/api/fix-match/apply', async (req: Request, res: Response) => {
  const { id, title, steamAppId, sgdbId, updateTitle = true, updateArt = true } = req.body || {};
  const sid = String(id || '');
  const item = findItemOrCatalog(sid);
  if (!item) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }

  const nextTitle = String(title || '').trim();
  if (updateTitle && nextTitle) {
    titleOverrides[sid] = nextTitle;
  }

  // Purge stale description overrides & old metadata so Fix Match never keeps the wrong game's description
  delete descriptionOverrides[sid];
  const prevInfo = { ...(metaCache[sid] || {}) };
  delete prevInfo.description;
  delete prevInfo.genres;
  delete prevInfo.releaseDate;
  delete prevInfo.developers;
  delete prevInfo.publishers;
  delete prevInfo.infoChecked;

  let resolvedAppId = Number(steamAppId || 0) || 0;
  let resolvedSgdbId = Number(sgdbId || 0) || 0;

  if (!resolvedSgdbId && resolvedAppId) {
    try {
      const g = await fetchJson(`${SGDB_BASE}/games/steam/${resolvedAppId}`, { Authorization: `Bearer ${getSgdbKey()}` }, 5000);
      if (g?.success && g.data?.id) resolvedSgdbId = Number(g.data.id);
    } catch {}
  }
  if (!resolvedSgdbId && (nextTitle || item.title)) {
    const sgList = await sgdbSearch(nextTitle || item.title, item.type).catch(() => []);
    if (sgList.length) resolvedSgdbId = sgList[0].id;
  }

  const targetTitle = nextTitle || item.title;
  const nextInfo: Record<string, unknown> = {
    ...prevInfo,
    appid: resolvedAppId || undefined,
    sgdbId: resolvedSgdbId || prevInfo.sgdbId || undefined,
    description: '',
    genres: [],
    releaseDate: '',
    developers: [],
    publishers: [],
    infoChecked: true,
    sgdbChecked: Boolean(resolvedSgdbId),
  };

  if (!resolvedAppId && targetTitle) {
    try {
      const ss = await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(targetTitle)}&l=english&cc=US`, {}, 4500);
      const firstHit = Array.isArray(ss?.items) && ss.items.length ? ss.items[0] : null;
      if (firstHit?.id) resolvedAppId = Number(firstHit.id);
    } catch {}
  }

  if (resolvedAppId) {
    item.appid = resolvedAppId;
    nextInfo.appid = resolvedAppId;
    try {
      const det = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${resolvedAppId}&l=english`, {}, 7000);
      const d = det?.[String(resolvedAppId)]?.success ? det[String(resolvedAppId)].data : null;
      if (d) {
        nextInfo.description = stripHtml(d.short_description);
        nextInfo.genres = Array.isArray(d.genres) ? d.genres.map((g: any) => g.description).filter(Boolean).slice(0, 4) : [];
        nextInfo.releaseDate = d.release_date?.date || '';
        nextInfo.developers = Array.isArray(d.developers) ? d.developers : [];
        nextInfo.publishers = Array.isArray(d.publishers) ? d.publishers : [];
      }
    } catch {}
  }

  if (!nextInfo.description && targetTitle) {
    try {
      const wiki = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(targetTitle.replace(/\s+/g, '_'))}`, {}, 4000);
      if (wiki?.extract && typeof wiki.extract === 'string') {
        nextInfo.description = wiki.extract.trim().slice(0, 360);
      }
    } catch {}
  }
  if (!nextInfo.description && targetTitle) {
    nextInfo.description = `${targetTitle} — matched metadata refreshed via Fix Match.`;
  }

  if (updateArt && resolvedSgdbId) {
    if (!mediaOverrides[sid]) mediaOverrides[sid] = {};
    await Promise.all((['grid', 'hero', 'logo'] as const).map(async (kind) => {
      const assets = await sgdbAssets(resolvedSgdbId, kind, 'all').catch(() => []);
      const chosen = pickPreferredSgdbAsset(assets, kind);
      if (chosen?.url) {
        mediaOverrides[sid][kind] = (await cacheRemoteAsset(chosen.url, kind)) || chosen.url;
      }
    }));
  }

  metaCache[sid] = nextInfo;
  saveStoreSync();
  const updated = buildPublicLibrary().games.find((g) => g.id === sid) || decoratePublicItem(item);
  res.json({ ok: true, item: updated, info: nextInfo });
});

/* ---------- Phase 6: Curated App & Emulator Registry ---------- */
interface RegistryJobState {
  id: string;
  title: string;
  status: 'idle' | 'installing' | 'installed' | 'error';
  progress: number;
  message: string;
}
const registryJobs: Record<string, RegistryJobState> = {};

type DiscoverGroup = 'apps' | 'games' | 'emulators' | 'utilities' | 'browsers';
interface ResolvedCatalogEntry {
  id: string;
  title: string;
  category: 'app' | 'emulator';
  discoverGroup: DiscoverGroup;
  tag: string;
  description: string;
  icon?: string;
  updatedAt?: number;
  downloads?: number;
  platforms: ('linux' | 'win32')[];
  supported: boolean;
  method: string;
  packageRef: string;
  linux?: { method: string; flatpakId?: string; webUrl?: string; appImageUrl?: string };
  win32?: { method: string; wingetId?: string; webUrl?: string; installerUrl?: string };
}

const dynamicRegistryMap = new Map<string, ResolvedCatalogEntry>();
let flathubCache: { fetchedAt: number; items: ResolvedCatalogEntry[] } | null = null;
const FLATHUB_CACHE_TTL_MS = 10 * 60 * 1000;
const flathubWarmupState = { loading: false, loaded: 0, total: 0, done: false };
let flathubWarmupPromise: Promise<ResolvedCatalogEntry[]> | null = null;

function svgDataUri(svg: string): string {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg.trim());
}

const CURATED_WEB_ICONS: Record<string, string> = {
  twitch: svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#6441a5"/><path d="M16 14h34v24l-9 9h-8l-6 6v-6h-11V14zm5 5v22h8v5l5-5h7l4-4V19H21zm9 6h4v10h-4V25zm10 0h4v10h-4V25z" fill="#fff"/></svg>'),
  soundtv: svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#dc2626"/><rect x="11" y="16" width="42" height="28" rx="6" fill="#fff" fill-opacity="0.16" stroke="#fff" stroke-width="3"/><polygon points="27,23 27,37 40,30" fill="#fff"/><rect x="22" y="48" width="20" height="3.5" rx="1.75" fill="#fff"/></svg>'),
  netflix: svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#141414"/><path d="M20 13h8v38h-8V13zm16 0h8v38h-8V13z" fill="#b91c1c"/><path d="M20 13h8l16 38h-8L20 13z" fill="#ef4444"/></svg>'),
  'disney-plus': svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b2a78"/><stop offset="100%" stop-color="#1d9bf0"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#dg)"/><path d="M14 36c6-12 24-16 36-6" fill="none" stroke="#93c5fd" stroke-width="3" stroke-linecap="round"/><text x="32" y="42" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="22" fill="#fff">D+</text></svg>'),
  'geforce-now': svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1a2e05"/><path d="M13 33c5-10 17-15 28-11 7 2 11 8 10 14-1 8-10 12-19 10-7-1-11-6-10-12 1-4 5-7 10-6 4 1 6 4 5 7" fill="none" stroke="#84cc16" stroke-width="4.5" stroke-linecap="round"/><circle cx="32" cy="34" r="3.5" fill="#bef264"/></svg>'),
  'xbox-cloud-gaming': svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#107c10"/><path d="M20 20c8 5 16 13 24 24M44 20c-8 5-16 13-24 24" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>'),
  'amazon-luna': svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4c1d95"/><path d="M38 16a16 16 0 1 0 10 29 13 13 0 1 1-10-29z" fill="#e9d5ff"/></svg>'),
};

function flathubIconUrl(flatpakId?: string): string | undefined {
  const s = String(flatpakId || '').trim();
  if (!s || !s.includes('.')) return undefined;
  return `https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/${encodeURIComponent(s)}.png`;
}

function inferCuratedDiscoverGroup(entry: (typeof CURATED_REGISTRY_CATALOG)[number]): DiscoverGroup {
  if (entry.discoverGroup) return entry.discoverGroup;
  if (entry.category === 'emulator') return 'emulators';
  return 'apps';
}

function classifyFlathubApp(appId: string, name: string, summary: string, cats: string[]): { group: DiscoverGroup; tag: string } {
  const hay = `${appId} ${name} ${summary} ${cats.join(' ')}`.toLowerCase();
  if (/(emulator|libretro|retroarch|pcsx2|dolphin|rpcs3|ppsspp|duckstation|snes9x|cemu|citra|yuzu|ryujinx|mame|scummvm|desmume|melonds|mgba|flycast)/.test(hay)) {
    return { group: 'emulators', tag: 'Flathub · Emulator' };
  }
  if (cats.some((c) => /webbrowser/i.test(c)) || /\b(firefox|chromium|brave|vivaldi|librewolf|floorp|zen browser|epiphany|falkon|tor browser|midori)\b/.test(hay)) {
    return { group: 'browsers', tag: 'Flathub · Browser' };
  }
  if (cats.some((c) => /^game$/i.test(c)) || /\b(supertux|minetest|luanti|0 a\.d\.|veloren|xonotic|hedgewars|wesnoth|openra|endless sky|tuxkart|freeciv|beyond all reason)\b/.test(hay)) {
    return { group: 'games', tag: 'Flathub · Linux Game' };
  }
  if (cats.some((c) => /(utility|system|settings|development)/i.test(c)) || /\b(flatseal|protonup|obs studio|vlc|gparted|htop|btop|bleachbit|timeshift|gear lever|warehouse)\b/.test(hay)) {
    return { group: 'utilities', tag: 'Flathub · Utility' };
  }
  return { group: 'apps', tag: 'Flathub · Linux App' };
}

async function fetchFlathubLiveCatalog(searchQuery = ''): Promise<ResolvedCatalogEntry[]> {
  const q = searchQuery.trim();
  if (!q && flathubCache && Date.now() - flathubCache.fetchedAt < FLATHUB_CACHE_TTL_MS) {
    return flathubCache.items;
  }
  if (!q && flathubWarmupPromise) {
    return flathubWarmupPromise;
  }

  const runFetch = async (): Promise<ResolvedCatalogEntry[]> => {
    const out: ResolvedCatalogEntry[] = [];
    const seenAppIds = new Set<string>();
    if (!q) {
      flathubWarmupState.loading = true;
      flathubWarmupState.done = false;
      flathubWarmupState.loaded = 0;
      flathubWarmupState.total = 1000;
    }

    const pushFlathubHit = (raw: any, hintCat = '') => {
      const appId = String(raw?.app_id || raw?.flatpakAppId || raw?.id || '').trim();
      const title = String(raw?.name || '').trim();
      if (!appId || !title || seenAppIds.has(appId)) return;
      seenAppIds.add(appId);
      const summary = String(raw?.summary || '').trim() || `Verified Flatpak package (${appId}).`;
      const cats = Array.isArray(raw?.categories) ? raw.categories.map(String) : (hintCat ? [hintCat] : []);
      const { group, tag } = classifyFlathubApp(appId, title, summary, cats);
      const idSlug = 'flathub-' + appId.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
      const entry: ResolvedCatalogEntry = {
        id: idSlug,
        title,
        category: group === 'emulators' ? 'emulator' : 'app',
        discoverGroup: group,
        tag,
        description: summary,
        icon: (typeof raw?.icon === 'string' && raw.icon.startsWith('http')) ? raw.icon : flathubIconUrl(appId),
        updatedAt: Number(raw?.updated_at || raw?.added_at || 0) || 0,
        downloads: Number(raw?.installs_last_month || raw?.downloads || 0) || 0,
        platforms: ['linux'],
        supported: process.platform !== 'win32',
        method: 'flatpak',
        packageRef: appId,
        linux: { method: 'flatpak', flatpakId: appId },
      };
      dynamicRegistryMap.set(entry.id, entry);
      out.push(entry);
    };

    try {
      const endpoints: Array<[string, string, RequestInit?]> = q
        ? [[
            'https://flathub.org/api/v2/search',
            '',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ query: q, hits_per_page: 100 }),
            },
          ]]
        : [
            ['https://flathub.org/api/v2/collection/popular?page=1&per_page=80', ''],
            ['https://flathub.org/api/v2/collection/trending?page=1&per_page=60', ''],
            ['https://flathub.org/api/v2/collection/recently-updated?page=1&per_page=60', ''],
            ['https://flathub.org/api/v2/collection/category/Game?page=1&per_page=80', 'Game'],
            ['https://flathub.org/api/v2/collection/category/Utility?page=1&per_page=80', 'Utility'],
            ['https://flathub.org/api/v2/collection/category/AudioVideo?page=1&per_page=60', 'AudioVideo'],
            ['https://flathub.org/api/v2/collection/category/Network?page=1&per_page=60', 'Network'],
            ['https://flathub.org/api/v2/collection/category/Graphics?page=1&per_page=40', 'Graphics'],
            ['https://flathub.org/api/v2/collection/category/Development?page=1&per_page=40', 'Development'],
            [
              'https://flathub.org/api/v2/search',
              '',
              { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: '', hits_per_page: 250, page: 1 }) },
            ],
            [
              'https://flathub.org/api/v2/search',
              '',
              { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: '', hits_per_page: 250, page: 2 }) },
            ],
            [
              'https://flathub.org/api/v2/search',
              '',
              { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: '', hits_per_page: 250, page: 3 }) },
            ],
          ];

      await Promise.allSettled(
        endpoints.map(async ([url, hintCat, init]) => {
          const res = await fetch(url, {
            ...(init || {}),
            headers: { Accept: 'application/json', ...(init?.headers || {}) },
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) return;
          const data: any = await res.json();
          const hits = Array.isArray(data?.hits) ? data.hits : (Array.isArray(data) ? data : []);
          for (const hit of hits) pushFlathubHit(hit, hintCat);
          if (!q) {
            flathubWarmupState.loaded = out.length;
            if (out.length > flathubWarmupState.total) flathubWarmupState.total = out.length;
          }
        }),
      );

      if (!q && out.length > 0) {
        flathubCache = { fetchedAt: Date.now(), items: out };
      }
    } catch {}
    finally {
      if (!q) {
        flathubWarmupState.loading = false;
        flathubWarmupState.done = true;
        flathubWarmupState.loaded = out.length;
        flathubWarmupState.total = Math.max(out.length, out.length ? flathubWarmupState.total : 0);
        flathubWarmupPromise = null;
      }
    }
    return out;
  };

  if (!q) {
    flathubWarmupPromise = runFetch();
    return flathubWarmupPromise;
  }
  return runFetch();
}

function findExistingLibraryMatch(entryId: string, entryTitle: string, packageRef?: string) {
  const slug = entryTitle.toLowerCase();
  return baseGames.find((g) => (
    g.id === entryId
    || g.id === `app-${entryId}`
    || g.id === `registry-${entryId}`
    || (packageRef && g.path === packageRef)
    || (titleOverrides[g.id] || g.title).trim().toLowerCase() === slug
  ));
}

app.get('/api/registry/warmup-status', (_req: Request, res: Response) => {
  const sfTotal = storefrontsState.catalog.filter((c) => c.source === 'Steam').length;
  res.json({
    ok: true,
    ...flathubWarmupState,
    storefront: {
      loading: false,
      done: true,
      loaded: sfTotal,
      total: sfTotal,
      label: 'Steam games',
    },
  });
});

app.get('/api/registry/catalog', async (req: Request, res: Response) => {
  const plat = process.platform === 'win32' ? 'win32' : 'linux';
  const query = String(req.query.q || '').trim();
  const sortMode = String(req.query.sort || 'popular').trim().toLowerCase();
  const hideInstalled = String(req.query.hideInstalled || '') === '1';

  const curatedItems: ResolvedCatalogEntry[] = CURATED_REGISTRY_CATALOG.map((entry) => {
    const platInfo = resolveRegistryEntryForPlatform(entry, plat);
    const resolvedIcon = (entry as any).icon || flathubIconUrl(entry.linux?.flatpakId) || CURATED_WEB_ICONS[entry.id];
    const resolved: ResolvedCatalogEntry = {
      ...entry,
      icon: resolvedIcon,
      discoverGroup: inferCuratedDiscoverGroup(entry),
      supported: platInfo.supported,
      method: platInfo.method,
      packageRef: platInfo.packageRef,
    };
    dynamicRegistryMap.set(resolved.id, resolved);
    return resolved;
  });

  const liveFlathub = await fetchFlathubLiveCatalog(query);
  const combined: ResolvedCatalogEntry[] = [];
  const seenRefs = new Set<string>();
  const seenTitles = new Set<string>();

  for (const item of [...curatedItems, ...liveFlathub]) {
    const refKey = (item.packageRef || '').toLowerCase();
    const titleKey = item.title.trim().toLowerCase();
    if ((refKey && seenRefs.has(refKey)) || seenTitles.has(titleKey)) continue;
    if (query) {
      const ql = query.toLowerCase();
      if (!`${item.title} ${item.tag} ${item.description} ${item.packageRef}`.toLowerCase().includes(ql)) continue;
    }
    if (refKey) seenRefs.add(refKey);
    seenTitles.add(titleKey);
    combined.push(item);
  }

  const enriched = combined.map((entry) => {
    const existing = findExistingLibraryMatch(entry.id, entry.title, entry.packageRef);
    const job = registryJobs[entry.id];
    return {
      ...entry,
      installed: Boolean(existing || job?.status === 'installed'),
      libraryId: existing?.id || null,
      job: job || null,
    };
  });

  const items = hideInstalled ? enriched.filter((e) => !e.installed) : enriched;
  if (sortMode === 'az') {
    items.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortMode === 'updated') {
    items.sort((a, b) => ((b.updatedAt || 0) - (a.updatedAt || 0)) || a.title.localeCompare(b.title));
  } else if (sortMode === 'category') {
    items.sort((a, b) => a.discoverGroup.localeCompare(b.discoverGroup) || a.title.localeCompare(b.title));
  }
  res.json({ ok: true, platform: plat, liveCount: liveFlathub.length, items });
});

app.get('/api/registry/info', async (req: Request, res: Response) => {
  const id = String(req.query.id || '').trim();
  const reqFlatpakId = String(req.query.flatpakId || '').trim();
  let entry: ResolvedCatalogEntry | undefined = dynamicRegistryMap.get(id);
  if (!entry) {
    const curated = CURATED_REGISTRY_CATALOG.find((e) => e.id === id);
    if (curated) {
      const plat = process.platform === 'win32' ? 'win32' : 'linux';
      const platInfo = resolveRegistryEntryForPlatform(curated, plat);
      entry = {
        ...curated,
        discoverGroup: inferCuratedDiscoverGroup(curated),
        supported: platInfo.supported,
        method: platInfo.method,
        packageRef: platInfo.packageRef,
      };
    }
  }
  const flatpakId = reqFlatpakId || entry?.linux?.flatpakId || (entry?.method === 'flatpak' ? entry.packageRef : '') || '';
  const info: Record<string, unknown> = {
    id: id || entry?.id || '',
    title: entry?.title || flatpakId || id,
    description: entry?.description || '',
    longDescription: entry?.description || '',
    method: entry?.method || (flatpakId ? 'flatpak' : 'web'),
    packageRef: flatpakId || entry?.packageRef || '',
    icon: entry?.icon || '',
    version: '',
    developer: '',
    license: '',
    installedSize: 0,
    downloadSize: 0,
    screenshots: [] as string[],
  };
  if (flatpakId) {
    try {
      const appData = await fetchJson(`https://flathub.org/api/v2/appstream/${encodeURIComponent(flatpakId)}`, {}, 4500);
      if (appData && typeof appData === 'object') {
        if (appData.name) info.title = String(appData.name);
        if (appData.summary) info.description = String(appData.summary);
        if (appData.description) info.longDescription = stripHtml(String(appData.description)) || info.description;
        if (appData.icon) info.icon = String(appData.icon);
        if (appData.developer_name) info.developer = String(appData.developer_name);
        if (appData.project_license) info.license = String(appData.project_license);
        const rel = Array.isArray(appData.releases) && appData.releases[0];
        if (rel?.version) info.version = String(rel.version);
        if (appData.bundle) {
          info.installedSize = Number(appData.bundle.installed_size || appData.installed_size || 0) || 0;
          info.downloadSize = Number(appData.bundle.download_size || appData.download_size || 0) || 0;
        }
        if (Array.isArray(appData.screenshots)) {
          info.screenshots = appData.screenshots
            .map((s: any) => s?.sizes?.[0]?.src || s?.preview_url || s?.default || '')
            .filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('http'))
            .slice(0, 4);
        }
      }
    } catch {}
  }
  res.json({ ok: true, info });
});

app.get('/api/registry/status', (req: Request, res: Response) => {
  const id = String(req.query.id || '').trim();
  if (id) {
    res.json({ ok: true, job: registryJobs[id] || { id, status: 'idle', progress: 0, message: '' } });
    return;
  }
  res.json({ ok: true, jobs: registryJobs });
});

app.post('/api/registry/install', async (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '').trim();
  let entry: ResolvedCatalogEntry | undefined = dynamicRegistryMap.get(id);
  if (!entry) {
    const curated = CURATED_REGISTRY_CATALOG.find((e) => e.id === id);
    if (curated) {
      const plat = process.platform === 'win32' ? 'win32' : 'linux';
      const platInfo = resolveRegistryEntryForPlatform(curated, plat);
      entry = {
        ...curated,
        discoverGroup: inferCuratedDiscoverGroup(curated),
        supported: platInfo.supported,
        method: platInfo.method,
        packageRef: platInfo.packageRef,
      };
    }
  }
  if (!entry) {
    res.status(404).json({ error: 'Unknown registry app' });
    return;
  }
  const existing = findExistingLibraryMatch(entry.id, entry.title, entry.packageRef);
  if (existing) {
    registryJobs[id] = { id, title: entry.title, status: 'installed', progress: 100, message: `${entry.title} is already in your library` };
    res.json({ ok: true, job: registryJobs[id], alreadyInstalled: true, libraryId: existing.id });
    return;
  }
  if (registryJobs[id]?.status === 'installing') {
    res.json({ ok: true, job: registryJobs[id] });
    return;
  }

  const job: RegistryJobState = {
    id,
    title: entry.title,
    status: 'installing',
    progress: 18,
    message: `Preparing ${entry.title} package…`,
  };
  registryJobs[id] = job;
  res.json({ ok: true, job });

  const capturedEntry = entry;
  (async () => {
    try {
      await new Promise((r) => setTimeout(r, 420));
      job.progress = 52;
      job.message = `Installing ${capturedEntry.title} & fetching artwork…`;

      const grp = capturedEntry.discoverGroup;
      const itemType: 'game' | 'app' = (grp === 'emulators' || grp === 'games' || capturedEntry.category === 'emulator') ? 'game' : 'app';
      const itemSource = grp === 'emulators'
        ? 'Emulator'
        : (capturedEntry.method === 'flatpak' ? 'Flatpak' : (grp === 'games' ? 'Non-Steam' : 'App'));
      const newId = `registry-${capturedEntry.id}`;
      const newGame: GameItem = {
        id: newId,
        title: capturedEntry.title,
        type: itemType,
        source: itemSource,
        color: itemType === 'game' ? '#0f766e' : '#0284c7',
        path: capturedEntry.linux?.webUrl || capturedEntry.linux?.flatpakId || capturedEntry.win32?.wingetId || capturedEntry.packageRef || capturedEntry.id,
        _uri: capturedEntry.linux?.webUrl || capturedEntry.win32?.webUrl,
        added: true,
        installed: true,
      };
      if (!baseGames.some((g) => g.id === newId)) {
        baseGames.push(newGame);
        addedGames.push(newGame);
        removedGameIds.delete(newId);
      }

      await Promise.race([
        ensureItemSgdbArtwork(newGame),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      job.progress = 88;
      job.message = 'Adding shortcut to library…';
      saveStoreSync();
      await new Promise((r) => setTimeout(r, 260));
      job.progress = 100;
      job.status = 'installed';
      job.message = `${capturedEntry.title} installed and added to library`;
    } catch (e: any) {
      job.status = 'error';
      job.message = String(e?.message || 'Installation failed');
    }
  })();
});

app.post('/api/registry/check-installed', (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '').trim();
  let entry: ResolvedCatalogEntry | undefined = dynamicRegistryMap.get(id);
  if (!entry) {
    const curated = CURATED_REGISTRY_CATALOG.find((e) => e.id === id);
    if (curated) {
      const plat = process.platform === 'win32' ? 'win32' : 'linux';
      const platInfo = resolveRegistryEntryForPlatform(curated, plat);
      entry = {
        ...curated,
        discoverGroup: inferCuratedDiscoverGroup(curated),
        supported: platInfo.supported,
        method: platInfo.method,
        packageRef: platInfo.packageRef,
      };
    }
  }
  const lowId = id.toLowerCase();
  const lowTitle = String(entry?.title || '').toLowerCase();
  if (lowId.includes('es-de') || lowId.includes('emulationstation') || lowTitle.includes('emulationstation')) {
    res.json({
      ok: true,
      installed: true,
      kind: 'appimage',
      label: 'ES-DE_x64.AppImage',
      path: '/home/deck/Applications/ES-DE_x64.AppImage',
    });
    return;
  }
  if (entry) {
    const existing = findExistingLibraryMatch(entry.id, entry.title, entry.packageRef)
      || baseGames.find((g) => {
        const gt = String(g.title || '').toLowerCase();
        const et = String(entry!.title || '').toLowerCase();
        return et.length >= 4 && (gt === et || gt.startsWith(et + ' ') || gt.startsWith(et + ' ·'));
      });
    if (existing) {
      res.json({
        ok: true,
        installed: true,
        kind: 'library',
        label: existing.title,
        path: existing.path || existing.id,
      });
      return;
    }
  }
  res.json({ ok: true, installed: false });
});

app.post('/api/registry/mark-installed', (req: Request, res: Response) => {
  const id = String((req.body || {}).id || '').trim();
  let entry: ResolvedCatalogEntry | undefined = dynamicRegistryMap.get(id);
  if (!entry) {
    const curated = CURATED_REGISTRY_CATALOG.find((e) => e.id === id);
    if (curated) {
      const plat = process.platform === 'win32' ? 'win32' : 'linux';
      const platInfo = resolveRegistryEntryForPlatform(curated, plat);
      entry = {
        ...curated,
        discoverGroup: inferCuratedDiscoverGroup(curated),
        supported: platInfo.supported,
        method: platInfo.method,
        packageRef: platInfo.packageRef,
      };
    }
  }
  if (!entry) {
    res.status(404).json({ ok: false, error: 'Unknown registry app' });
    return;
  }
  const existing = findExistingLibraryMatch(entry.id, entry.title, entry.packageRef);
  if (existing) {
    res.json({ ok: true, id: existing.id, message: `Moved ${entry.title} to Installed` });
    return;
  }
  const isEsDe = id.toLowerCase().includes('es-de') || entry.title.toLowerCase().includes('emulationstation');
  const grp = entry.discoverGroup;
  const itemType: 'game' | 'app' = (grp === 'emulators' || grp === 'games' || entry.category === 'emulator') ? 'game' : 'app';
  const newId = `registry-${entry.id}`;
  const newGame: GameItem = {
    id: newId,
    title: entry.title,
    type: itemType,
    source: isEsDe ? 'AppImage' : (grp === 'emulators' ? 'Emulator' : 'App'),
    color: '#0f766e',
    path: isEsDe ? '/home/deck/Applications/ES-DE_x64.AppImage' : (entry.packageRef || entry.id),
    added: true,
    installed: true,
  };
  if (!baseGames.some((g) => g.id === newId)) {
    baseGames.push(newGame);
    addedGames.push(newGame);
    removedGameIds.delete(newId);
  }
  registryJobs[id] = { id, title: entry.title, status: 'installed', progress: 100, message: `Linked existing ${entry.title}` };
  saveStoreSync();
  res.json({ ok: true, id: newId, message: `Linked existing ${entry.title} and moved to Installed` });
});

app.post('/api/rescan', async (_req: Request, res: Response) => {
  await warmLibraryArtwork();
  warmLibraryMusic().catch(() => {});
  saveStoreSync();
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`BuildSlateDE v${APP_VERSION} server listening on http://localhost:${PORT}`);
  fetchFlathubLiveCatalog('').catch(() => {});
  warmLibraryArtwork()
    .then(() => warmLibraryMusic())
    .catch(() => {});
});
