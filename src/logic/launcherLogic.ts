export interface RowConfig {
  id: string;
  title: string;
  filter: string;
  layout: 'carousel' | 'grid';
  aspect: 'inherit' | '2:3' | '16:9' | '1:1';
  cardScale: number;
  visibleCards: number;
  hideTitle: boolean;
  itemIds: string[];
  builtin: boolean;
}

export interface HudItemConfig {
  x: number;
  y: number;
  anchor: string;
  fontSize: number;
  visible: boolean;
}

export interface LibraryItem {
  id: string;
  title: string;
  type: 'game' | 'app';
  source: string;
  color?: string;
}

export interface UiConfig {
  version: number;
  theme: 'dark' | 'midnight' | 'black' | 'light';
  accentColor: string;
  splashStyle: 'shuffle' | 'bloom' | 'lines' | 'orbit';
  editLock: boolean;
  autoHideEmptyRows: boolean;
  favs: string[];
  topTabsHidden?: string[];
  topTabsOrder?: string[];
  tabAssignments?: Record<string, string[]>;
  cardOrder: Record<string, string[]>;
  layout: {
    marginTop: number;
    marginLeft: number;
    rowSpacing: number;
    cardGap: number;
    cardRadius: number;
    cardBaseHeight: number;
    scrollAlign: 'center' | 'left';
  };
  cards: {
    aspectRatio: '2:3' | '16:9' | '1:1';
    titlePlacement: 'auto' | 'below' | 'overlay' | 'focus' | 'hidden';
    focusScale: number;
    focusBorderThickness: number;
    focusBorderColor: string;
    focusGlow: number;
    unfocusedDim: number;
  };
  rows: RowConfig[];
  hud: Record<string, HudItemConfig>;
}

export function reorderRowsList(rows: RowConfig[], sourceId: string, targetId: string): RowConfig[] {
  const copy = rows.slice();
  const sIdx = copy.findIndex((r) => r.id === sourceId);
  const tIdx = copy.findIndex((r) => r.id === targetId);
  if (sIdx < 0 || tIdx < 0 || sIdx === tIdx) return copy;
  const [moved] = copy.splice(sIdx, 1);
  copy.splice(tIdx, 0, moved);
  return copy;
}

export interface CustomTopTabConfig {
  id: string;
  label: string;
  itemIds: string[];
}

export interface BuiltinTopTabDef {
  id: string;
  label: string;
  custom?: boolean;
  itemIds?: string[];
}

export const BUILTIN_TOP_TABS: BuiltinTopTabDef[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'games', label: 'Games' },
  { id: 'apps', label: 'Apps' },
  { id: 'streaming', label: 'Streaming' },
  { id: 'non_steam', label: 'Non-Steam' },
  { id: 'emulators', label: 'Emulators' },
  { id: 'steam', label: 'Steam' },
  { id: 'gog', label: 'GOG' },
  { id: 'epic', label: 'Epic' },
  { id: 'favorites', label: 'Favorites' },
];

export type TopTabFilter = 'all' | 'recent' | 'games' | 'apps' | 'streaming' | 'non_steam' | 'emulators' | 'steam' | 'gog' | 'epic' | 'favorites' | (string & {});

export const ASSIGNABLE_BUILTIN_TABS = ['games', 'apps', 'streaming', 'non_steam', 'emulators', 'steam', 'gog', 'epic'] as const;

export function isEmulatorItem(item: LibraryItem): boolean {
  if (!item) return false;
  if (item.source === 'Emulator') return true;
  return /\b(retroarch|pcsx2|dolphin|rpcs3|ppsspp|yuzu|ryujinx|cemu|citra|duckstation|xemu|mame|es-de|snes9x|scummvm)\b/i.test(item.title || '');
}

export function isStreamingItem(item: LibraryItem & { path?: string; _uri?: string }): boolean {
  if (!item || item.id === '__add' || item.id === 'empty') return false;
  if (item.source === 'Streaming') return true;
  const hay = `${item.title || ''} ${item.path || ''} ${item._uri || ''} ${item.id || ''}`;
  return /\b(netflix|plex|youtube|vacuumtube|soundtv|twitch|hulu|disney\+?|prime\s*video|spotify|kodi|jellyfin|stremio|crunchyroll|moonlight|xbox\s*cloud|geforce\s*now|amazon\s*luna|apple\s*tv|peacock|paramount|tubi|pluto\s*tv)\b/i.test(hay);
}

export function getDefaultItemTabs(item: LibraryItem): string[] {
  if (!item || item.id === '__add' || item.id === 'empty') return [];
  const tabs: string[] = [];
  const stream = isStreamingItem(item);
  if (item.type === 'game') tabs.push('games');
  if (item.type === 'app' && !stream) tabs.push('apps');
  if (stream) tabs.push('streaming');
  const emu = isEmulatorItem(item);
  if (emu) tabs.push('emulators');
  if (!['Steam', 'GOG', 'Epic'].includes(item.source) && !emu) tabs.push('non_steam');
  if (item.source === 'Steam') tabs.push('steam');
  if (item.source === 'GOG') tabs.push('gog');
  if (item.source === 'Epic') tabs.push('epic');
  return tabs;
}

export function getItemTabAssignments(
  item: LibraryItem,
  tabAssignments?: Record<string, string[]>,
  customTabs?: CustomTopTabConfig[],
): string[] {
  if (!item || item.id === '__add' || item.id === 'empty') return [];
  const explicit = tabAssignments && Array.isArray(tabAssignments[item.id]) ? tabAssignments[item.id] : null;
  const builtin = explicit ? explicit.filter((id) => (ASSIGNABLE_BUILTIN_TABS as ReadonlyArray<string>).includes(id)) : getDefaultItemTabs(item);
  const custom = Array.isArray(customTabs)
    ? customTabs.filter((ct) => ct && Array.isArray(ct.itemIds) && ct.itemIds.includes(item.id)).map((ct) => ct.id)
    : [];
  return Array.from(new Set([...builtin, ...custom]));
}

export function getOrderedTopTabs(
  customTabs: CustomTopTabConfig[] = [],
  topTabsOrder: string[] = [],
  topTabsHidden: string[] = [],
): { orderedAll: BuiltinTopTabDef[]; visible: BuiltinTopTabDef[]; hidden: BuiltinTopTabDef[] } {
  const custom = Array.isArray(customTabs)
    ? customTabs.filter((t) => t && t.id && t.label).map((t) => ({
        id: String(t.id),
        label: String(t.label),
        custom: true,
        itemIds: Array.isArray(t.itemIds) ? t.itemIds : [],
      }))
    : [];
  const all = [...BUILTIN_TOP_TABS, ...custom];
  const byId = new Map(all.map((t) => [t.id, t]));
  const hiddenSet = new Set(Array.isArray(topTabsHidden) ? topTabsHidden : []);
  const orderedAll: BuiltinTopTabDef[] = [];
  const seen = new Set<string>();
  (Array.isArray(topTabsOrder) ? topTabsOrder : []).forEach((id) => {
    const t = byId.get(id);
    if (t && !seen.has(id)) {
      orderedAll.push(t);
      seen.add(id);
    }
  });
  all.forEach((t) => {
    if (!seen.has(t.id)) {
      orderedAll.push(t);
      seen.add(t.id);
    }
  });
  const visible = orderedAll.filter((t) => !hiddenSet.has(t.id));
  const hidden = orderedAll.filter((t) => hiddenSet.has(t.id));
  return { orderedAll, visible: visible.length ? visible : [orderedAll[0]], hidden };
}

export function shiftTopTabOrder(
  orderedVisibleIds: string[],
  hiddenIds: string[],
  tabId: string,
  delta: -1 | 1,
): { moved: boolean; topTabsOrder: string[] } {
  const idx = orderedVisibleIds.indexOf(tabId);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= orderedVisibleIds.length) {
    return { moved: false, topTabsOrder: [...orderedVisibleIds, ...hiddenIds] };
  }
  const nextVisible = orderedVisibleIds.slice();
  [nextVisible[idx], nextVisible[targetIdx]] = [nextVisible[targetIdx], nextVisible[idx]];
  return { moved: true, topTabsOrder: [...nextVisible, ...hiddenIds] };
}

export function resolveRowItems(
  row: RowConfig,
  allItems: LibraryItem[],
  topTab: TopTabFilter,
  favs: string[],
  cardOrder: Record<string, string[]>,
  pinnedCardIds: string[] = [],
  options?: { hideFavoritesInRecent?: boolean; customTabs?: CustomTopTabConfig[]; tabAssignments?: Record<string, string[]> },
): LibraryItem[] {
  const customTab = Array.isArray(options?.customTabs)
    ? options!.customTabs.find((ct) => ct.id === topTab)
    : undefined;
  const tabAssignments = options?.tabAssignments;
  const matchesTop = (it: LibraryItem) => {
    if (customTab) return customTab.itemIds.includes(it.id);
    if (topTab === 'recent' && options?.hideFavoritesInRecent && favs.includes(it.id)) return false;
    if (topTab === 'favorites') return favs.includes(it.id);
    if ((ASSIGNABLE_BUILTIN_TABS as ReadonlyArray<string>).includes(topTab)) {
      const explicit = tabAssignments && Array.isArray(tabAssignments[it.id]) ? tabAssignments[it.id] : null;
      if (explicit) return explicit.includes(topTab);
    }
    if (topTab === 'games') return it.type === 'game';
    if (topTab === 'apps') return it.type === 'app' && !isStreamingItem(it);
    if (topTab === 'streaming') return isStreamingItem(it);
    if (topTab === 'non_steam') {
      return it.id !== '__add' && !['Steam', 'GOG', 'Epic', 'Emulator'].includes(it.source) && !isEmulatorItem(it);
    }
    if (topTab === 'emulators') return isEmulatorItem(it);
    if (topTab === 'steam') return it.source === 'Steam';
    if (topTab === 'gog') return it.source === 'GOG';
    if (topTab === 'epic') return it.source === 'Epic';
    return true;
  };

  const matchesRow = (it: LibraryItem) => {
    if (row.filter === 'all_with_add') return true;
    if (row.filter === 'all') return it.id !== '__add';
    if (row.filter === 'games') return it.type === 'game';
    if (row.filter === 'apps') return it.type === 'app' && it.id !== '__add';
    if (row.filter === 'steam') return it.source === 'Steam';
    if (row.filter === 'gog_nonsteam') return it.source === 'GOG' || it.source === 'Non-Steam';
    if (row.filter === 'emulator') return it.source === 'Emulator';
    if (row.filter === 'added') return it.source === 'Added' || it.id === '__add';
    if (row.filter === 'favorites') return favs.includes(it.id);
    return false;
  };

  const byId = new Map(allItems.map((it) => [it.id, it]));
  const list: LibraryItem[] = [];
  const pinnedIds = Array.isArray(pinnedCardIds) ? pinnedCardIds : [];

  if (row.id === 'row-main' || row.builtin) {
    for (const id of pinnedIds) {
      const it = byId.get(id);
      if (it && matchesTop(it)) {
        list.push(it);
      }
    }
  }

  if (row.filter === 'manual') {
    for (const id of row.itemIds) {
      const it = byId.get(id);
      if (it && !list.some((x) => x.id === it.id) && matchesTop(it)) list.push(it);
    }
  } else {
    for (const it of allItems) {
      if (pinnedIds.includes(it.id)) continue;
      if (matchesTop(it) && matchesRow(it)) list.push(it);
    }
    for (const id of row.itemIds) {
      const it = byId.get(id);
      if (it && !pinnedIds.includes(it.id) && !list.some((x) => x.id === it.id) && matchesTop(it)) {
        list.push(it);
      }
    }
  }

  const order = cardOrder[row.id];
  if (Array.isArray(order) && order.length > 0) {
    const rank = new Map(order.map((id, idx) => [id, idx]));
    list.sort((a, b) => {
      const aPinned = pinnedIds.includes(a.id);
      const bPinned = pinnedIds.includes(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;

      const ra = rank.get(a.id) ?? 99999;
      const rb = rank.get(b.id) ?? 99999;
      return ra - rb;
    });
  }
  const addIdx = list.findIndex((x) => x.id === '__add');
  let addItem: LibraryItem | undefined;
  if (addIdx >= 0) {
    addItem = list.splice(addIdx, 1)[0];
  }
  if (addItem) {
    list.push(addItem);
  }

  return list;
}

export function shiftGrabbedCardInRow(
  row: RowConfig,
  allItems: LibraryItem[],
  topTab: TopTabFilter,
  favs: string[],
  cardOrder: Record<string, string[]>,
  pinnedCardIds: string[],
  itemId: string,
  delta: -1 | 1,
): {
  moved: boolean;
  newIdx: number;
  cardOrder: Record<string, string[]>;
  pinnedCardIds: string[];
} {
  const nextCardOrder: Record<string, string[]> = { ...cardOrder };
  let nextPinned = Array.isArray(pinnedCardIds) ? pinnedCardIds.slice() : [];

  const resolved = resolveRowItems(row, allItems, topTab, favs, nextCardOrder, nextPinned);
  const ids = resolved.map((x) => x.id);
  const idx = ids.indexOf(itemId);

  if (idx < 0 || itemId === '__add' || itemId === 'empty') {
    return { moved: false, newIdx: idx, cardOrder: nextCardOrder, pinnedCardIds: nextPinned };
  }

  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= ids.length) {
    return { moved: false, newIdx: idx, cardOrder: nextCardOrder, pinnedCardIds: nextPinned };
  }

  const neighborId = ids[targetIdx];
  if (neighborId === '__add' || neighborId === 'empty') {
    return { moved: false, newIdx: idx, cardOrder: nextCardOrder, pinnedCardIds: nextPinned };
  }

  const order = ids.slice();
  [order[idx], order[targetIdx]] = [order[targetIdx], order[idx]];
  nextCardOrder[row.id] = order;

  if (row.id === 'row-main' || row.builtin) {
    const itemPinIdx = nextPinned.indexOf(itemId);
    const neighborPinIdx = nextPinned.indexOf(neighborId);

    if (itemPinIdx >= 0 && neighborPinIdx >= 0) {
      [nextPinned[itemPinIdx], nextPinned[neighborPinIdx]] = [nextPinned[neighborPinIdx], nextPinned[itemPinIdx]];
    } else if (itemPinIdx < 0 && neighborPinIdx >= 0) {
      nextPinned.splice(delta < 0 ? neighborPinIdx : neighborPinIdx + 1, 0, itemId);
    } else if (itemPinIdx >= 0 && neighborPinIdx < 0) {
      nextPinned.splice(itemPinIdx, 1);
    }
  }

  return { moved: true, newIdx: targetIdx, cardOrder: nextCardOrder, pinnedCardIds: nextPinned };
}

export function canGrabShelfItem(itemId: string | null | undefined, favIds: ReadonlyArray<string>): boolean {
  if (!itemId || itemId === '__add' || itemId === 'empty') return false;
  return Array.isArray(favIds) && favIds.includes(itemId);
}

export function shiftDockPinnedItem(
  dockPinnedIds: ReadonlyArray<string>,
  itemId: string,
  delta: -1 | 1,
): { moved: boolean; newIdx: number; dockPinnedIds: string[] } {
  const next = Array.isArray(dockPinnedIds) ? dockPinnedIds.slice() : [];
  const idx = next.indexOf(itemId);
  if (idx < 0) return { moved: false, newIdx: -1, dockPinnedIds: next };
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= next.length) {
    return { moved: false, newIdx: idx, dockPinnedIds: next };
  }
  [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
  return { moved: true, newIdx: targetIdx, dockPinnedIds: next };
}

export function buildBreadcrumbs(absPath: string): Array<{ name: string; path: string }> {
  if (!absPath) return [];
  const clean = absPath.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const crumbs: Array<{ name: string; path: string }> = [{ name: '/', path: '/' }];
  if (clean === '/') return crumbs;
  let acc = '';
  for (const seg of clean.slice(1).split('/')) {
    acc += '/' + seg;
    crumbs.push({ name: seg, path: acc });
  }
  return crumbs;
}

export class UndoStack<T> {
  private past: string[] = [];
  private future: string[] = [];
  private maxDepth: number;

  constructor(maxDepth = 40) {
    this.maxDepth = maxDepth;
  }

  push(state: T): void {
    const s = JSON.stringify(state);
    if (this.past.length && this.past[this.past.length - 1] === s) return;
    this.past.push(s);
    if (this.past.length > this.maxDepth) this.past.shift();
    this.future = [];
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(current: T): T | null {
    if (!this.past.length) return null;
    this.future.push(JSON.stringify(current));
    return JSON.parse(this.past.pop()!) as T;
  }

  redo(current: T): T | null {
    if (!this.future.length) return null;
    this.past.push(JSON.stringify(current));
    return JSON.parse(this.future.pop()!) as T;
  }
}

export function stepTopBarIndex(current: number, delta: -1 | 1, tabCount: number): number {
  const total = tabCount + 1; // Filter tabs + Settings (Edit button moved to bottom Dock)
  return Math.max(0, Math.min(total - 1, current + delta));
}

export function buildDockItems(
  favIds: string[],
  showDockEdit: boolean,
  editLocked: boolean,
  showStorefrontDock = false,
  showRegistry = false,
): Array<string> {
  const items = [...favIds];
  if (showStorefrontDock) {
    items.push('__store_steam', '__store_gog', '__store_epic', '__scanner');
  }
  if (showRegistry) items.push('__registry');
  if (showDockEdit && !editLocked) items.push('__edit');
  items.push('__settings');
  return items;
}

export function resolveSelectionAction(
  item: { id: string; type: 'game' | 'app' },
  options?: { isHold?: boolean; holdAppToOpenCard?: boolean }
): 'add' | 'empty' | 'details' | 'launch' {
  if (item.id === '__add') return 'add';
  if (item.id === 'empty') return 'empty';
  if (item.type === 'app' && options?.holdAppToOpenCard) {
    return options?.isHold ? 'details' : 'launch';
  }
  return 'details';
}

export function computeFilterSlideDirection(fromIdx: number, toIdx: number, explicitDir?: -1 | 0 | 1): -1 | 0 | 1 {
  if (explicitDir === -1 || explicitDir === 1) return explicitDir;
  if (toIdx === fromIdx) return 0;
  return toIdx > fromIdx ? 1 : -1;
}

export function formatPlaytimeHours(minutes: number): string {
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  if (m === 0) return '';
  if (m < 60) return '<1h played';
  return `${Math.round(m / 60)}h played`;
}

export function formatPlaytimeExact(minutes: number): string {
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  if (m === 0) return '0m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  if (rem === 0) return `${h}h 0m`;
  return `${h}h ${rem}m`;
}

export interface SgdbAssetCandidate {
  id?: number;
  url: string;
  width?: number;
  height?: number;
  type?: string;
  isAnimated?: boolean;
  score?: number;
}

export function isSgdbAssetAnimated(asset: Pick<SgdbAssetCandidate, 'type' | 'isAnimated' | 'url'>): boolean {
  if (asset.isAnimated) return true;
  if (asset.type === 'animated') return true;
  return /\.(webm|webp|gif|apng)(\?|$)/i.test(asset.url || '') && asset.type !== 'static';
}

export function isPlaceholderArt(url?: string | null): boolean {
  if (!url) return true;
  return String(url).startsWith('/demo-art/');
}

export interface SgdbSearchCandidate {
  id: number;
  name: string;
  types?: string[];
  verified?: boolean;
  release_date?: number | null;
}

export function rankSgdbMatches<T extends SgdbSearchCandidate>(
  results: T[],
  queryTitle: string,
  itemType: 'game' | 'app' = 'game',
): T[] {
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/[™®©:·\-_.!?'"()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const stripBenignTag = (s: string) =>
    String(s || '')
      .replace(/\s*\((website|program|app|application|web|software|tool)\)\s*$/i, '')
      .trim();

  const qNorm = norm(cleanSgdbSearchTitle(queryTitle) || queryTitle);
  const qWords = new Set(qNorm.split(' ').filter(Boolean));

  return results
    .map((g, idx) => {
      const rawName = String(g.name || '');
      const baseName = stripBenignTag(rawName);
      const nameNorm = norm(rawName);
      const baseNorm = norm(baseName);

      let score = 0;
      if (nameNorm === qNorm) score += 1000;
      else if (baseNorm === qNorm) score += 920;
      else if (baseNorm.startsWith(qNorm + ' ')) score += 320;
      else if (baseNorm.includes(qNorm)) score += 140;

      if (itemType === 'app' && /\((website|program|app|application|software|tool)\)/i.test(rawName)) {
        score += 45;
      }

      const words = baseNorm.split(' ').filter(Boolean);
      const extraWords = words.filter((w) => !qWords.has(w));
      score -= extraWords.length * 25;

      if (/\bvr\b/i.test(rawName) && !qWords.has('vr')) score -= 450;
      if (/\b(soundtrack|ost|demo|beta|playtest|dedicated server|music)\b/i.test(rawName)) {
        const hasFlagInQuery = ['soundtrack', 'ost', 'demo', 'beta', 'playtest', 'server', 'music'].some((w) => qWords.has(w));
        if (!hasFlagInQuery) score -= 260;
      }
      if (g.verified) score += 25;
      score -= idx * 0.1;

      return { g, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.g);
}

export function cleanSgdbSearchTitle(raw: string): string {
  let s = String(raw || '').trim();
  const paren = s.match(/^[A-Za-z0-9._-]+\s*\(([^()]+)\)\s*$/);
  if (paren && paren[1]) s = paren[1].trim();
  if (s.includes('·')) {
    const parts = s.split('·').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) s = parts[parts.length - 1];
  }
  s = s.replace(/\b(linux|windows|offline|repack|portable|edition)\b/gi, '').replace(/\s+/g, ' ').trim();
  return s || String(raw || '').trim();
}

export function pickPreferredSgdbAsset<T extends SgdbAssetCandidate>(assets: T[], kind: 'grid' | 'hero' | 'logo'): T | null {
  if (!assets.length) return null;
  if (kind === 'hero') {
    const animated = assets.find((a) => isSgdbAssetAnimated(a));
    if (animated) return animated;
  }
  if (kind === 'grid') {
    const portraitAnim = assets.find((a) => isSgdbAssetAnimated(a) && a.width && a.height && a.height > a.width);
    if (portraitAnim) return portraitAnim;
    const portrait = assets.find((a) => a.width && a.height && a.height > a.width);
    if (portrait) return portrait;
    const animated = assets.find((a) => isSgdbAssetAnimated(a));
    if (animated) return animated;
  }
  if (kind === 'logo') {
    const crisp = assets.find((a) => !/\.(webm|mp4)(\?|$)/i.test(a.url || ''));
    if (crisp) return crisp;
  }
  return assets[0];
}

export function filterSgdbAssets<T extends SgdbAssetCandidate>(
  assets: T[],
  animFilter: 'all' | 'animated' | 'static',
  sizeFilter: string,
): T[] {
  return assets.filter((a) => {
    const anim = isSgdbAssetAnimated(a);
    if (animFilter === 'animated' && !anim) return false;
    if (animFilter === 'static' && anim) return false;
    if (sizeFilter && sizeFilter !== 'all') {
      const dims = `${a.width || 0}x${a.height || 0}`;
      if (sizeFilter === 'square') {
        return Boolean(a.width && a.height && Math.abs(a.width - a.height) <= 16);
      }
      if (sizeFilter === 'wide') {
        return Boolean(a.width && a.height && a.width > a.height * 1.4);
      }
      if (dims !== sizeFilter) return false;
    }
    return true;
  });
}

export type CardOpenAnim = 'zoom' | 'slide' | 'flip' | 'side' | 'unfold' | 'glow' | 'fade' | 'pop' | 'none';

export function normalizeCardOpenAnim(val: unknown): CardOpenAnim {
  if (
    val === 'slide' ||
    val === 'flip' ||
    val === 'side' ||
    val === 'unfold' ||
    val === 'glow' ||
    val === 'fade' ||
    val === 'pop' ||
    val === 'none'
  ) {
    return val;
  }
  return 'zoom';
}

export interface SpatialRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export function findSpatialTargetIndex(
  rects: SpatialRect[],
  currentIndex: number,
  direction: 'up' | 'down' | 'left' | 'right',
  scrollGroups?: Array<string | null | undefined>,
): number {
  if (!rects.length) return -1;
  const cur = rects[currentIndex];
  if (!cur) return 0;

  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;
  const curGroup = scrollGroups && scrollGroups[currentIndex] ? String(scrollGroups[currentIndex]) : '';

  const intervalDist = (a0: number, a1: number, b0: number, b1: number) => {
    if (a1 < b0) return b0 - a1;
    if (b1 < a0) return a0 - b1;
    return 0;
  };

  let bestIdx = -1;
  let bestScore = Infinity;

  if (direction === 'left' || direction === 'right') {
    const dirSign = direction === 'right' ? 1 : -1;
    let bestSameBandIdx = -1;
    let bestSameBandScore = Infinity;

    for (let i = 0; i < rects.length; i++) {
      if (i === currentIndex) continue;
      const r = rects[i];
      if (r.width <= 0 && r.height <= 0) continue;
      const rx = r.left + r.width / 2;
      const ry = r.top + r.height / 2;
      if ((rx - cx) * dirSign <= 6) continue;

      const vertGap = intervalDist(cur.top, cur.bottom, r.top, r.bottom);
      const edgeGap = direction === 'right' ? Math.max(0, r.left - cur.right) : Math.max(0, cur.left - r.right);
      const score = edgeGap + Math.abs(rx - cx) * 0.15 + Math.abs(ry - cy) * 0.5 + vertGap * 8;

      if (vertGap <= 10) {
        if (score < bestSameBandScore) {
          bestSameBandScore = score;
          bestSameBandIdx = i;
        }
      } else if (vertGap <= Math.max(32, cur.height * 0.85)) {
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    if (bestSameBandIdx >= 0) return bestSameBandIdx;
    return bestIdx >= 0 ? bestIdx : currentIndex;
  }

  let bestInGroupIdx = -1;
  let bestInGroupScore = Infinity;

  for (let i = 0; i < rects.length; i++) {
    if (i === currentIndex) continue;
    const r = rects[i];
    if (r.width <= 0 && r.height <= 0) continue;
    const rx = r.left + r.width / 2;
    const ry = r.top + r.height / 2;
    const minDeltaY = Math.max(6, Math.min(cur.height, r.height) * 0.3);
    const sameGroup = Boolean(curGroup && scrollGroups && scrollGroups[i] === curGroup);

    if (direction === 'down') {
      if (ry - cy <= minDeltaY) continue;
      const edgeGap = Math.max(0, r.top - cur.bottom);
      const horizOverlapDist = intervalDist(cur.left, cur.right, r.left, r.right);
      const score = edgeGap * 2.5 + (ry - cy) * 0.5 + horizOverlapDist * 1.5 + Math.abs(rx - cx) * 0.35;
      if (sameGroup && score < bestInGroupScore) {
        bestInGroupScore = score;
        bestInGroupIdx = i;
      }
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    } else if (direction === 'up') {
      if (cy - ry <= minDeltaY) continue;
      const edgeGap = Math.max(0, cur.top - r.bottom);
      const horizOverlapDist = intervalDist(cur.left, cur.right, r.left, r.right);
      const score = edgeGap * 2.5 + (cy - ry) * 0.5 + horizOverlapDist * 1.5 + Math.abs(rx - cx) * 0.35;
      if (sameGroup && score < bestInGroupScore) {
        bestInGroupScore = score;
        bestInGroupIdx = i;
      }
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  if (bestInGroupIdx >= 0) return bestInGroupIdx;
  return bestIdx >= 0 ? bestIdx : currentIndex;
}

export const TAP_TO_HOLD_REPEAT_INITIAL_MS = 340;
export const TAP_TO_HOLD_REPEAT_INTERVAL_MS = 100;

export function shouldBlockSettingsHorizontal(options: {
  inSettings: boolean;
  verticalActive: boolean;
  now: number;
  verticalLockUntil: number;
  lx?: number;
  ly?: number;
}): boolean {
  if (!options.inSettings) return false;
  if (options.verticalActive) return true;
  if (options.now < options.verticalLockUntil) return true;
  const ax = Math.abs(Number(options.lx) || 0);
  const ay = Math.abs(Number(options.ly) || 0);
  if (ay > 0.34 && ay >= ax * 1.1) return true;
  return false;
}

export interface FixMatchCandidate {
  title: string;
  steamAppId?: number | null;
  sgdbId?: number | null;
  releaseDate?: string;
  source: string;
  verified?: boolean;
  grid?: string;
  hero?: string;
}

export function rankFixMatchResults<T extends FixMatchCandidate>(
  matches: T[],
  query: string,
  itemType: 'game' | 'app' = 'game',
): T[] {
  const cleanQ = String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const qTokens = cleanQ.split(' ').filter(Boolean);
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const scoreOf = (m: T): number => {
    const t = norm(m.title);
    let score = 0;
    if (t === cleanQ) score += 1000;
    else if (cleanQ && t.startsWith(cleanQ)) score += 620;
    else if (cleanQ && t.includes(cleanQ)) score += 420;
    if (qTokens.length) {
      let matched = 0;
      for (const tok of qTokens) {
        if (t.includes(tok)) matched++;
      }
      score += (matched / qTokens.length) * 260;
    }
    if (m.source === 'Steam + SGDB') score += 180;
    else if (m.source === 'SteamGridDB') score += 110;
    else if (m.source === 'Steam Store') score += 95;
    if (m.verified) score += 45;
    if (m.steamAppId && itemType === 'game') score += 35;
    if (itemType === 'app' && /\bvr\b/.test(t) && !/\bvr\b/.test(cleanQ)) score -= 220;
    if (/\b(soundtrack|ost|artbook|demo|dlc|season pass)\b/.test(t) && !/\b(soundtrack|ost|artbook|demo|dlc|season pass)\b/.test(cleanQ)) {
      score -= 140;
    }
    score -= Math.min(40, Math.abs(t.length - cleanQ.length) * 0.5);
    return score;
  };

  return matches.slice().sort((a, b) => scoreOf(b) - scoreOf(a));
}

export function toggleIdInList(list: string[], id: string): { next: string[]; added: boolean } {
  const arr = Array.isArray(list) ? list.slice() : [];
  const idx = arr.indexOf(id);
  if (idx >= 0) {
    arr.splice(idx, 1);
    return { next: arr, added: false };
  }
  arr.push(id);
  return { next: arr, added: true };
}

export function stepBoundedOptionIndex(currentIndex: number, delta: -1 | 1, count: number): number {
  if (count <= 0) return 0;
  const clamped = Math.max(0, Math.min(count - 1, Math.trunc(currentIndex)));
  return Math.max(0, Math.min(count - 1, clamped + delta));
}

export function getBoundedArrowState(currentIndex: number, count: number): { canLeft: boolean; canRight: boolean } {
  if (count <= 1) return { canLeft: false, canRight: false };
  const clamped = Math.max(0, Math.min(count - 1, Math.trunc(currentIndex)));
  return {
    canLeft: clamped > 0,
    canRight: clamped < count - 1,
  };
}

export function isLocalCachedMediaUrl(url?: string | null): boolean {
  return Boolean(url && String(url).startsWith('/api/cached-media/'));
}

export function shouldSkipRemoteArtFetch(options: {
  curUrl?: string | null;
  isLocalFilePresent: boolean;
  sgdbChecked?: boolean;
}): boolean {
  const { curUrl, isLocalFilePresent, sgdbChecked } = options;
  if (isLocalCachedMediaUrl(curUrl) && isLocalFilePresent) return true;
  if (curUrl && !isPlaceholderArt(curUrl) && !/^https?:\/\//i.test(curUrl) && !curUrl.startsWith('/api/')) {
    return true;
  }
  if (sgdbChecked && isPlaceholderArt(curUrl)) return true;
  return false;
}

export function shouldSkipRemoteInfoFetch(infoChecked?: boolean, forceRefresh?: boolean): boolean {
  return Boolean(infoChecked && !forceRefresh);
}

export function shouldSkipRemoteMusicFetch(
  cached?: { status?: string; url?: string } | null,
  hasLocalAudio?: boolean,
): boolean {
  if (!cached) return false;
  if (cached.status === 'disabled' || cached.status === 'none') return true;
  if (cached.status === 'ok' && cached.url && isLocalCachedMediaUrl(cached.url) && hasLocalAudio) {
    return true;
  }
  return false;
}

export function inferCacheExtension(
  contentType?: string | null,
  rawUrl?: string | null,
  kind: 'grid' | 'hero' | 'logo' | 'music' = 'grid',
): string {
  const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
  const ctMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'video/webm': 'webm',
    'video/mp4': 'mp4',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/webm': 'webm',
  };
  if (ct && ctMap[ct]) return ctMap[ct];
  const cleanUrl = String(rawUrl || '').split('?')[0].split('#')[0];
  const m = cleanUrl.match(/\.([a-z0-9]{2,5})$/i);
  if (m && m[1]) {
    const ext = m[1].toLowerCase();
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'webm', 'mp4', 'mp3', 'ogg', 'm4a', 'aac'].includes(ext)) {
      return ext === 'jpeg' ? 'jpg' : ext;
    }
  }
  return kind === 'music' ? 'mp3' : 'png';
}

export function computeDockThumbSize(srcW: number, srcH: number, maxSide = 160): { width: number; height: number } {
  const w = Math.max(1, Number(srcW) || maxSide);
  const h = Math.max(1, Number(srcH) || maxSide);
  const cap = Math.max(16, Number(maxSide) || 160);
  const scale = Math.min(1, cap / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export interface SplashAudioGateOptions {
  splashActive: boolean;
  splashFinishedAt?: number;
  now?: number;
  minPostSplashDelayMs?: number;
}

export function canPlayCardMusic(options: SplashAudioGateOptions): boolean {
  if (options.splashActive) return false;
  if (!options.splashFinishedAt) return true;
  const now = options.now ?? Date.now();
  const minDelay = options.minPostSplashDelayMs ?? 3000;
  return now >= options.splashFinishedAt + minDelay;
}

export function computePostSplashMusicDelay(options: SplashAudioGateOptions): number {
  if (options.splashActive) return Infinity;
  if (!options.splashFinishedAt) return 0;
  const now = options.now ?? Date.now();
  const minDelay = options.minPostSplashDelayMs ?? 3000;
  return Math.max(0, (options.splashFinishedAt + minDelay) - now);
}

export interface SplashSoundPreset {
  id: string;
  label: string;
  desc: string;
  note1Freq: number;
  note2Freq: number;
}

export const SPLASH_SOUND_PRESETS: SplashSoundPreset[] = [
  { id: 'ps1', label: 'PS1 Dream (Fifth Swell)', desc: 'Iconic warm ambient fifth swell into bright crystal resolution bell', note1Freq: 185.0, note2Freq: 370.0 },
  { id: 'ps2', label: 'PS2 Cosmos (Tower Chime)', desc: 'Deep oceanic rumble resonance followed by soaring celestial chime', note1Freq: 110.0, note2Freq: 440.0 },
  { id: 'ps3', label: 'PS3 Orchestra (String Fifth)', desc: 'Lush symphonic string cello swell resolving into harmonic chimes', note1Freq: 130.81, note2Freq: 523.25 },
  { id: 'psp', label: 'PSP Harmony (Airy Ping)', desc: 'Crisp, airy handheld acoustic ping resolving to pristine octave chime', note1Freq: 329.63, note2Freq: 659.25 },
  { id: 'gba', label: 'Game Boy Advance (Ping!)', desc: 'Bright handheld C5–G5–C6 cascade with crisp classic ding', note1Freq: 523.25, note2Freq: 1046.5 },
  { id: 'gamecube', label: 'GameCube (Marimba Roll)', desc: 'Playful bouncy marimba triad resolving into a punchy low accent hit', note1Freq: 392.0, note2Freq: 261.63 },
  { id: 'dreamcast', label: 'Dreamcast (Swirl Triad)', desc: 'Dreamy shimmering waterbell chord sweeping into radiant major resolve', note1Freq: 293.66, note2Freq: 587.33 },
  { id: 'xbox', label: 'Original Xbox (Synth Surge)', desc: 'Futuristic filtered sci-fi turbine surge with crisp digital chime', note1Freq: 146.83, note2Freq: 440.0 },
  { id: 'saturn', label: 'SEGA Saturn (FM Crystal)', desc: 'Rich 90s FM electric-piano cascade with glittering bell tail', note1Freq: 246.94, note2Freq: 739.99 },
  { id: 'switch', label: 'Switch Click (Snap Triad)', desc: 'Crisp mechanical Joy-Con snap followed by warm studio confirmation chord', note1Freq: 440.0, note2Freq: 880.0 },
  { id: 'random', label: 'Randomize at Launch', desc: 'Shuffles across your enabled boot jingles every time the launcher starts', note1Freq: 370.0, note2Freq: 554.37 },
  { id: 'custom', label: 'Custom File', desc: 'Import your own custom startup audio file', note1Freq: 0, note2Freq: 0 },
];

export function getSplashSoundPreset(id?: string): SplashSoundPreset {
  return SPLASH_SOUND_PRESETS.find((p) => p.id === id) || SPLASH_SOUND_PRESETS[0];
}

export function computeFadeDurationMs(isFadeOut: boolean, userFadeInSeconds?: number): number {
  if (isFadeOut) return 170;
  const s = typeof userFadeInSeconds === 'number' && userFadeInSeconds > 0 ? userFadeInSeconds : 0.5;
  return Math.max(100, Math.round(s * 1000));
}

export interface SplashGreeting {
  text: string;
  tone: 'normal' | 'formal' | 'funny' | 'weird';
}

export const SPLASH_GREETINGS: SplashGreeting[] = [
  // Normal
  { text: 'Welcome Back', tone: 'normal' },
  { text: 'Ready to Play', tone: 'normal' },
  { text: 'Player One Ready', tone: 'normal' },
  { text: 'Pick Up & Play', tone: 'normal' },
  { text: 'Press Start', tone: 'normal' },
  { text: 'Let’s Play Something', tone: 'normal' },
  { text: 'Cozy Mode Engaged', tone: 'normal' },
  // Formal
  { text: 'At Your Service', tone: 'formal' },
  { text: 'Welcome, Esteemed Player', tone: 'formal' },
  { text: 'System Initialized', tone: 'formal' },
  { text: 'Your Library Awaits', tone: 'formal' },
  { text: 'A Splendid Time to Play', tone: 'formal' },
  { text: 'Good Day, Commander', tone: 'formal' },
  { text: 'Greetings, Traveler', tone: 'formal' },
  // Funny
  { text: 'Just One More Turn…', tone: 'funny' },
  { text: 'Hydrate Before You Respawn', tone: 'funny' },
  { text: 'The Backlog Grows Stronger', tone: 'funny' },
  { text: 'Zero Chores Detected', tone: 'funny' },
  { text: 'Sleep Is Optional Tonight', tone: 'funny' },
  { text: 'Saving Progress Soon™', tone: 'funny' },
  { text: 'Definitely Working Hard', tone: 'funny' },
  // Weird
  { text: 'The Couch Remembers You', tone: 'weird' },
  { text: 'Pixels Are Waking Up', tone: 'weird' },
  { text: 'Time Is a Flat Cartridge', tone: 'weird' },
  { text: 'A Wild Controller Appeared', tone: 'weird' },
  { text: 'Feeding Hamsters in the GPU', tone: 'weird' },
  { text: 'Tuning Reality to 60Hz', tone: 'weird' },
  { text: 'Summoning Frame Rates…', tone: 'weird' },
];

export function pickSplashGreeting(lastText?: string, randomFn: () => number = Math.random): SplashGreeting {
  const pool = lastText && SPLASH_GREETINGS.length > 1
    ? SPLASH_GREETINGS.filter((g) => g.text !== lastText)
    : SPLASH_GREETINGS;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * pool.length);
  return pool[idx] || SPLASH_GREETINGS[0];
}

export interface DirectionState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
}

export function resolveAnalogDirectionWithHysteresis(
  x: number,
  y: number,
  prev: Partial<DirectionState> = {},
  pressThreshold = 0.58,
  releaseThreshold = 0.36,
): DirectionState {
  const lx = Number.isFinite(x) ? x : 0;
  const ly = Number.isFinite(y) ? y : 0;
  return {
    left: prev.left ? lx < -releaseThreshold : lx < -pressThreshold,
    right: prev.right ? lx > releaseThreshold : lx > pressThreshold,
    up: prev.up ? ly < -releaseThreshold : ly < -pressThreshold,
    down: prev.down ? ly > releaseThreshold : ly > pressThreshold,
  };
}

export function decodeHatSwitch(
  axisVal: number | undefined | null,
  restVal?: number | undefined | null,
): DirectionState {
  if (typeof axisVal !== 'number' || !Number.isFinite(axisVal) || axisVal > 1.05 || axisVal < -1.05 || Math.abs(axisVal) < 0.02) {
    return { left: false, right: false, up: false, down: false };
  }
  // Some Linux HID/DInput drivers leave an idle hat switch parked at +1.0 or -1.0 instead of +3.2857.
  // When baseline rest for the hat axis is >= 0.92 in magnitude, treat staying at that rest point as idle.
  if (typeof restVal === 'number' && Number.isFinite(restVal) && Math.abs(restVal) >= 0.92 && Math.abs(restVal) <= 1.05 && Math.abs(axisVal - restVal) <= 0.14) {
    return { left: false, right: false, up: false, down: false };
  }
  const near = (target: number) => Math.abs(axisVal - target) <= 0.16;
  return {
    up: near(-1.0) || near(-0.714) || near(1.0),
    right: near(-0.714) || near(-0.428) || near(-0.142),
    down: near(-0.142) || near(0.142) || near(0.428),
    left: near(0.428) || near(0.714) || near(1.0),
  };
}

export const MAX_VISIBLE_CARDS_OPTIONS = [0, 5, 10, 15, 20, 25, 30] as const;

export function applyMaxVisibleCards<T extends { id: string }>(items: T[], maxVisibleCards?: number): T[] {
  const cap = typeof maxVisibleCards === 'number' && maxVisibleCards > 0 ? Math.floor(maxVisibleCards) : 0;
  if (!cap || items.length <= cap) return items.slice();
  const hasAdd = items.some((it) => it.id === '__add');
  const regular = items.filter((it) => it.id !== '__add');
  if (!hasAdd) return regular.slice(0, cap);
  const keepCount = Math.max(1, cap - 1);
  const addItem = items.find((it) => it.id === '__add')!;
  return [...regular.slice(0, keepCount), addItem];
}

export type GamepadBindingSpec = number | string;

export interface GamepadButtonMap {
  confirm: GamepadBindingSpec;
  back: GamepadBindingSpec;
  dockShortcut: GamepadBindingSpec;
  grabAction: GamepadBindingSpec;
  prevTab: GamepadBindingSpec;
  nextTab: GamepadBindingSpec;
  lt: GamepadBindingSpec;
  rt: GamepadBindingSpec;
  select: GamepadBindingSpec;
  settings: GamepadBindingSpec;
  guide: GamepadBindingSpec;
  dpadUp: GamepadBindingSpec;
  dpadDown: GamepadBindingSpec;
  dpadLeft: GamepadBindingSpec;
  dpadRight: GamepadBindingSpec;
  backPaddleLeft: GamepadBindingSpec;
  backPaddleRight: GamepadBindingSpec;
}

export const DEFAULT_GAMEPAD_MAP: GamepadButtonMap = {
  confirm: 0,
  back: 1,
  dockShortcut: 2,
  grabAction: 3,
  prevTab: 4,
  nextTab: 5,
  lt: 6,
  rt: 7,
  select: 8,
  settings: 9,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
  guide: 16,
  backPaddleLeft: 17,
  backPaddleRight: 18,
};

export const DINPUT_GENERIC_GAMEPAD_MAP: GamepadButtonMap = {
  confirm: 1,
  back: 2,
  dockShortcut: 0,
  grabAction: 3,
  prevTab: 4,
  nextTab: 5,
  lt: 6,
  rt: 7,
  select: 8,
  settings: 9,
  dpadUp: 'hat:9:up',
  dpadDown: 'hat:9:down',
  dpadLeft: 'hat:9:left',
  dpadRight: 'hat:9:right',
  guide: 12,
  backPaddleLeft: 17,
  backPaddleRight: 18,
};

export function isValidGamepadBinding(val: unknown): val is GamepadBindingSpec {
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 31) {
    return true;
  }
  if (typeof val === 'string') {
    return (
      /^axis:\d+:(?:\+1|-1)$/.test(val)
      || /^trig:\d+:(?:\+1|-1)$/.test(val)
      || /^hat:\d+:(?:up|down|left|right)$/.test(val)
    );
  }
  return false;
}

export function computeTriggerNormalizedValue(axisVal: number, restBase = 0, direction: 1 | -1 = 1): number {
  const v = typeof axisVal === 'number' && Number.isFinite(axisVal) ? axisVal : 0;
  const base = typeof restBase === 'number' && Number.isFinite(restBase) ? restBase : 0;
  if (base <= -0.65 && direction > 0) {
    return Math.max(0, Math.min(1, (v + 1) / 2));
  }
  if (base >= 0.65 && direction < 0) {
    return Math.max(0, Math.min(1, (1 - v) / 2));
  }
  return Math.max(0, Math.min(1, direction > 0 ? v : -v));
}

export function isGamepadBindingPressed(
  buttons: ReadonlyArray<{ pressed?: boolean; value?: number } | undefined>,
  axes: ReadonlyArray<number | undefined>,
  spec: unknown,
  restAxes?: ReadonlyArray<number | undefined>,
): boolean {
  if (typeof spec === 'number') {
    const b = buttons[spec];
    return Boolean(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.28)));
  }
  if (typeof spec === 'string') {
    const am = spec.match(/^(?:axis|trig):(\d+):(\+1|-1)$/);
    if (am) {
      const ax = Number(am[1]);
      const sign: 1 | -1 = am[2] === '+1' ? 1 : -1;
      const val = axes[ax];
      if (typeof val !== 'number' || !Number.isFinite(val)) return false;
      const baseRaw = restAxes && restAxes[ax];
      const base = typeof baseRaw === 'number' && Number.isFinite(baseRaw) ? baseRaw : 0;
      if (sign > 0 && base <= -0.65) {
        return val > -0.25;
      }
      if (sign < 0 && base >= 0.65) {
        return val < 0.25;
      }
      return sign > 0 ? val > 0.55 : val < -0.55;
    }
    const hm = spec.match(/^hat:(\d+):(up|down|left|right)$/);
    if (hm) {
      const ax = Number(hm[1]);
      const dir = hm[2] as 'up' | 'down' | 'left' | 'right';
      const restVal = restAxes ? restAxes[ax] : undefined;
      return decodeHatSwitch(axes[ax], restVal)[dir];
    }
  }
  return false;
}

export interface GamepadSignalSnapshot {
  buttons: number[];
  hats: string[];
  axes: number[];
}

export function detectGamepadSignalTransition(
  prev: GamepadSignalSnapshot,
  cur: GamepadSignalSnapshot,
  baseline?: GamepadSignalSnapshot,
): GamepadBindingSpec | null {
  const baseBtns = new Set(baseline ? baseline.buttons : prev.buttons);
  for (const btnIdx of cur.buttons) {
    if (!baseBtns.has(btnIdx) && !prev.buttons.includes(btnIdx)) {
      return btnIdx;
    }
  }

  const baseHats = new Set(baseline ? baseline.hats : prev.hats);
  for (const hatSpec of cur.hats) {
    if (!baseHats.has(hatSpec) && !prev.hats.includes(hatSpec)) {
      return hatSpec;
    }
  }

  const priorityAxes: number[] = [];
  for (const idx of [6, 7, 4, 5, 2, 3]) {
    if (idx < cur.axes.length) priorityAxes.push(idx);
  }
  for (let i = 8; i < cur.axes.length; i++) {
    if (i !== 9) priorityAxes.push(i);
  }

  const baseAxes = baseline ? baseline.axes : prev.axes;
  for (const idx of priorityAxes) {
    const curVal = cur.axes[idx] ?? 0;
    const prevVal = prev.axes[idx] ?? 0;
    const baseVal = idx < baseAxes.length ? (baseAxes[idx] ?? 0) : prevVal;

    if (baseVal <= -0.65) {
      if (curVal - baseVal >= 0.55) return `axis:${idx}:+1`;
      continue;
    }
    if (baseVal >= 0.65) {
      if (baseVal - curVal >= 0.55) return `axis:${idx}:-1`;
      continue;
    }

    const thr = idx === 6 || idx === 7 || idx === 4 || idx === 5 ? 0.54 : 0.62;
    if (curVal >= thr && prevVal < thr && baseVal < thr) return `axis:${idx}:+1`;
    if (curVal <= -thr && prevVal > -thr && baseVal > -thr) return `axis:${idx}:-1`;
  }

  return null;
}

export function normalizeGamepadMap(raw?: Partial<GamepadButtonMap> & { backPaddle?: GamepadBindingSpec }): GamepadButtonMap {
  const out: GamepadButtonMap = { ...DEFAULT_GAMEPAD_MAP };
  if (!raw || typeof raw !== 'object') return out;
  (Object.keys(DEFAULT_GAMEPAD_MAP) as Array<keyof GamepadButtonMap>).forEach((k) => {
    const v = raw[k];
    if (isValidGamepadBinding(v)) {
      out[k] = v;
    }
  });
  if (raw.backPaddleLeft === undefined && isValidGamepadBinding(raw.backPaddle)) {
    out.backPaddleLeft = raw.backPaddle;
  }
  return out;
}

export function decodeAxisPairDpad(axisX?: number | null, axisY?: number | null, threshold = 0.5): DirectionState {
  const ax = typeof axisX === 'number' && Number.isFinite(axisX) ? axisX : 0;
  const ay = typeof axisY === 'number' && Number.isFinite(axisY) ? axisY : 0;
  return {
    left: ax < -threshold,
    right: ax > threshold,
    up: ay < -threshold,
    down: ay > threshold,
  };
}

export function mapEvdevKeycodeToSlot(code: number, presentCodes?: ReadonlyArray<number>): number | null {
  if (code === 0x130) return 0; // BTN_SOUTH (A)
  if (code === 0x131) return 1; // BTN_EAST (B)
  if (code === 0x134) return 2; // BTN_WEST (X)
  if (code === 0x133) return 3; // BTN_NORTH (Y)
  if (code === 0x136) return 4; // BTN_TL (LB)
  if (code === 0x137) return 5; // BTN_TR (RB)
  if (code === 0x138) return 6; // BTN_TL2 (LT)
  if (code === 0x139) return 7; // BTN_TR2 (RT)
  if (code === 0x13a) return 8; // BTN_SELECT
  if (code === 0x13b) return 9; // BTN_START
  if (code === 0x13d) return 10; // BTN_THUMBL (L3)
  if (code === 0x13e) return 11; // BTN_THUMBR (R3)
  if (code === 0x220) return 12; // BTN_DPAD_UP
  if (code === 0x221) return 13; // BTN_DPAD_DOWN
  if (code === 0x222) return 14; // BTN_DPAD_LEFT
  if (code === 0x223) return 15; // BTN_DPAD_RIGHT
  if (code === 0x13c) return 16; // BTN_MODE (Guide)

  // Separate Back Paddles / Grips (Linux kernel >=6.x + xone + hid-steam + hid-playstation + DInput)
  if (code === 0x224 || code === 0x13f) return 17; // BTN_GRIPL -> L4
  if (code === 0x225) return 18; // BTN_GRIPR -> R4
  if (code === 0x226) return 19; // BTN_GRIPL2 -> L5
  if (code === 0x227) return 20; // BTN_GRIPR2 -> R5

  const hasHappy1to4 = Boolean(presentCodes && presentCodes.some((c) => c >= 0x2c0 && c <= 0x2c3));
  // Xbox One/Elite GIP (xone driver) maps paddles P1..P4 to BTN_TRIGGER_HAPPY5..8 (0x2c4..0x2c7)
  if (code >= 0x2c4 && code <= 0x2c7) {
    return hasHappy1to4 ? 21 + (code - 0x2c4) : 17 + (code - 0x2c4);
  }
  if (code >= 0x2c0 && code <= 0x2c3) {
    return 17 + (code - 0x2c0);
  }
  if (code >= 0x2c8 && code <= 0x2cf) {
    return 23 + (code - 0x2c8);
  }
  if (code === 0x132) return 21; // BTN_C
  if (code === 0x135) return 22; // BTN_Z

  // Legacy DirectInput joystick buttons BTN_TRIGGER..BTN_DEAD (0x120..0x12f)
  if (code >= 0x120 && code <= 0x12f) {
    return code - 0x120;
  }
  return null;
}

export interface ControllerProtocolAssessment {
  protocol: 'xone-gip' | 'dinput' | 'xinput-360' | 'playstation' | 'nintendo' | 'steam' | 'standard';
  protocolLabel: string;
  hasSeparatePaddles: boolean;
  paddleSource: 'xone-gip' | 'dinput-evdev' | 'hid-playstation' | 'hid-steam' | 'web-gamepad-ext' | 'none';
  xinputPaddleExplanation: string;
}

export function classifyControllerProtocol(info: {
  name?: string;
  mapping?: string;
  driver?: string;
  vendor?: string;
  product?: string;
  evdevKeycodes?: ReadonlyArray<number>;
  buttonsCount?: number;
}): ControllerProtocolAssessment {
  const name = String(info.name || '').toLowerCase();
  const driver = String(info.driver || '').toLowerCase();
  const vendor = String(info.vendor || '').toLowerCase().replace(/^0x/, '');
  const codes = info.evdevKeycodes || [];
  const btnCount = Number(info.buttonsCount || 0);

  const hasExtendedPaddleCode = codes.some(
    (c) => c === 0x13f || (c >= 0x224 && c <= 0x227) || (c >= 0x2c0 && c <= 0x2cf) || c === 0x132 || c === 0x135,
  );
  const hasExtendedWebBtn = btnCount >= 18;

  if (driver.includes('xone') || driver.includes('xpadneo')) {
    return {
      protocol: 'xone-gip',
      protocolLabel: `Xbox GIP (${driver})`,
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn || driver.includes('xone'),
      paddleSource: hasExtendedPaddleCode || driver.includes('xone') ? 'xone-gip' : 'none',
      xinputPaddleExplanation: hasExtendedPaddleCode
        ? 'Separate back paddles active via Xbox GIP evdev keycodes (BTN_TRIGGER_HAPPY5-8).'
        : 'Xbox GIP driver loaded. Elite / GIP back paddles expose separate evdev events automatically when unmapped in onboard profile.',
    };
  }

  if (driver.includes('playstation') || vendor === '054c' || name.includes('dualsense') || name.includes('dualshock')) {
    return {
      protocol: 'playstation',
      protocolLabel: 'PlayStation HID (DualSense / DualShock)',
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn,
      paddleSource: hasExtendedPaddleCode ? 'hid-playstation' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
      xinputPaddleExplanation: hasExtendedPaddleCode
        ? 'DualSense Edge function & rear paddles detected natively over Linux hid-playstation evdev.'
        : 'PlayStation HID controller active; rear paddles appear automatically on DualSense Edge hardware.',
    };
  }

  if (driver.includes('steam') || name.includes('steam') || vendor === '28de') {
    return {
      protocol: 'steam',
      protocolLabel: 'Steam / Deck Input',
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn,
      paddleSource: hasExtendedPaddleCode ? 'hid-steam' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
      xinputPaddleExplanation: 'Steam Controller / Steam Deck L4/R4/L5/R5 grip buttons exposed via Linux evdev.',
    };
  }

  if (driver.includes('nintendo') || vendor === '057e' || name.includes('switch') || name.includes('pro controller')) {
    return {
      protocol: 'nintendo',
      protocolLabel: 'Nintendo Switch HID',
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn,
      paddleSource: hasExtendedPaddleCode ? 'dinput-evdev' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
      xinputPaddleExplanation: 'Switch / 8BitDo Switch mode uses hid-nintendo evdev mapping.',
    };
  }

  const looksXbox360Xpad =
    driver === 'xpad'
    || name.includes('xbox 360')
    || name.includes('x-box 360')
    || (info.mapping === 'standard' && (vendor === '045e' || name.includes('xinput') || name.includes('xbox')));

  if (looksXbox360Xpad) {
    return {
      protocol: 'xinput-360',
      protocolLabel: driver ? `Xbox 360 XInput (${driver})` : 'Xbox 360 XInput',
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn,
      paddleSource: hasExtendedPaddleCode ? 'dinput-evdev' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
      xinputPaddleExplanation: hasExtendedPaddleCode
        ? 'Separate grip keycodes detected alongside XInput.'
        : 'Standard Xbox 360 XInput packets only contain 14 buttons and 0 back-paddle bits. Most third-party controllers cannot send separate L4/R4 signals in 360 XInput unless switched to Xbox One GIP (xone driver), a vendor companion HID mode, or DirectInput.',
    };
  }

  if (!info.mapping || info.mapping !== 'standard' || name.includes('dinput') || name.includes('directinput') || codes.some((c) => c >= 0x120 && c <= 0x12f)) {
    return {
      protocol: 'dinput',
      protocolLabel: driver ? `DirectInput / HID (${driver})` : 'DirectInput / Linux HID',
      hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn || btnCount >= 14,
      paddleSource: hasExtendedPaddleCode ? 'dinput-evdev' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
      xinputPaddleExplanation: 'DirectInput exposes all extended evdev buttons (B0-B31 & BTN_TRIGGER_HAPPY) directly through BuildSlateDE Linux evdev.',
    };
  }

  return {
    protocol: 'standard',
    protocolLabel: 'Standard W3C Gamepad',
    hasSeparatePaddles: hasExtendedPaddleCode || hasExtendedWebBtn,
    paddleSource: hasExtendedPaddleCode ? 'dinput-evdev' : (hasExtendedWebBtn ? 'web-gamepad-ext' : 'none'),
    xinputPaddleExplanation: 'Standard W3C browser gamepad active. Use DInput or Xbox GIP (xone) for separate L4/R4 back-paddle events.',
  };
}

export interface CalibrationStepSpec {
  key: keyof GamepadButtonMap;
  prompt: string;
  optional?: boolean;
}

export const WIZARD_CALIBRATION_STEPS: ReadonlyArray<CalibrationStepSpec> = [
  { key: 'confirm', prompt: 'Press A / Bottom Face Button (Confirm)' },
  { key: 'back', prompt: 'Press B / Right Face Button (Back)' },
  { key: 'dockShortcut', prompt: 'Press X / Left Face Button (Pin / Space)' },
  { key: 'grabAction', prompt: 'Press Y / Top Face Button (Grab / Move)' },
  { key: 'prevTab', prompt: 'Press LB / Left Bumper' },
  { key: 'nextTab', prompt: 'Press RB / Right Bumper' },
  { key: 'lt', prompt: 'Pull LT / Left Trigger fully' },
  { key: 'rt', prompt: 'Pull RT / Right Trigger fully' },
  { key: 'select', prompt: 'Press Select / View / Share' },
  { key: 'settings', prompt: 'Press Start / Menu' },
  { key: 'dpadUp', prompt: 'Press D-Pad UP' },
  { key: 'dpadDown', prompt: 'Press D-Pad DOWN' },
  { key: 'dpadLeft', prompt: 'Press D-Pad LEFT' },
  { key: 'dpadRight', prompt: 'Press D-Pad RIGHT' },
  { key: 'guide', prompt: 'Press Guide / Home button (or Skip)', optional: true },
  { key: 'backPaddleLeft', prompt: 'Press Left Back Paddle L4 (or Skip)', optional: true },
  { key: 'backPaddleRight', prompt: 'Press Right Back Paddle R4 (or Skip)', optional: true },
];

export interface CalibrationWizardState {
  active: boolean;
  stepIdx: number;
  collected: Partial<GamepadButtonMap>;
  completed: boolean;
}

export function createCalibrationWizardState(): CalibrationWizardState {
  return {
    active: true,
    stepIdx: 0,
    collected: {},
    completed: false,
  };
}

export function advanceCalibrationWizard(
  state: CalibrationWizardState,
  action: { type: 'record'; spec: GamepadBindingSpec } | { type: 'skip' } | { type: 'back' },
): CalibrationWizardState {
  if (!state.active || state.completed) return state;
  const total = WIZARD_CALIBRATION_STEPS.length;
  if (action.type === 'back') {
    const prevIdx = Math.max(0, state.stepIdx - 1);
    return { ...state, stepIdx: prevIdx };
  }
  const curStep = WIZARD_CALIBRATION_STEPS[state.stepIdx];
  const nextCollected = { ...state.collected };
  if (action.type === 'record' && curStep && isValidGamepadBinding(action.spec)) {
    nextCollected[curStep.key] = action.spec;
  }
  const nextIdx = state.stepIdx + 1;
  if (nextIdx >= total) {
    return {
      active: false,
      stepIdx: total,
      collected: nextCollected,
      completed: true,
    };
  }
  return {
    active: true,
    stepIdx: nextIdx,
    collected: nextCollected,
    completed: false,
  };
}

export function resolveEffectiveGamepadMap(
  pad: { mapping?: string; buttonsCount?: number; axesCount?: number } | null | undefined,
  savedMap?: Partial<GamepadButtonMap>,
  customized = false,
  restAxes?: ReadonlyArray<number | undefined>,
): GamepadButtonMap {
  const base = normalizeGamepadMap(savedMap);
  if (customized || !pad) return base;
  const isRaw = !pad.mapping || pad.mapping !== 'standard';
  const btnCount = Number(pad.buttonsCount || 0);
  const axisCount = Number(pad.axesCount || 0);
  const r2 = restAxes && typeof restAxes[2] === 'number' ? restAxes[2] : 0;
  const r5 = restAxes && typeof restAxes[5] === 'number' ? restAxes[5] : 0;
  // Linux kernel xpad / raw Xbox evdev signature (10-12 buttons, >=8 axes or -1-resting triggers)
  if (isRaw && btnCount >= 10 && btnCount <= 12 && (axisCount >= 8 || (axisCount >= 6 && (r2 <= -0.65 || r5 <= -0.65)))) {
    return {
      ...base,
      select: 6,
      settings: 7,
      guide: 8,
      lt: 'axis:2:+1',
      rt: 'axis:5:+1',
    };
  }
  return base;
}

export type InputBridgeMode = 'auto' | 'off' | 'keys' | 'hybrid';

export function normalizeInputBridgeMode(val: unknown): InputBridgeMode {
  if (val === 'off' || val === 'keys' || val === 'hybrid' || val === 'auto') {
    return val;
  }
  return 'auto';
}

export function resolveEffectiveInputBridge(
  itemType: 'game' | 'app',
  overrideMode?: unknown,
  globalEnabled = true,
): 'off' | 'keys' | 'hybrid' {
  if (!globalEnabled) return 'off';
  const mode = normalizeInputBridgeMode(overrideMode);
  if (mode === 'off' || mode === 'keys' || mode === 'hybrid') return mode;
  return itemType === 'app' ? 'hybrid' : 'off';
}

export function computeSplashHoldMs(options?: {
  hasCustomVideo?: boolean;
  isGif?: boolean;
  videoDurationSec?: number;
}): number {
  const opts = options || {};
  if (opts.hasCustomVideo) {
    if (opts.isGif) return 3750;
    const dur = Number(opts.videoDurationSec);
    if (Number.isFinite(dur) && dur > 0) {
      return Math.min(9500, Math.max(3000, Math.round(dur * 1000) + 650));
    }
    return 5200;
  }
  return 3050;
}

export function stepScrollRepeatDeadline(now: number, scheduledAt: number, intervalMs = 92): number {
  let next = scheduledAt + intervalMs;
  if (next < now - intervalMs) {
    next = now + intervalMs;
  }
  return Math.max(now + 8, next);
}

export type BackPaddleMode = 'hold' | 'toggle' | 'modifier';

export function normalizeBackPaddleMode(val: unknown): BackPaddleMode {
  if (val === 'toggle' || val === 'modifier' || val === 'hold') return val;
  return 'hold';
}

export function stepBackPaddleState(options: {
  mode: BackPaddleMode;
  paddlePressed: boolean;
  prevPaddlePressed: boolean;
  selectPressed: boolean;
  rightStickActive: boolean;
  prevActive: boolean;
}): boolean {
  const { mode, paddlePressed, prevPaddlePressed, selectPressed, rightStickActive, prevActive } = options;
  if (mode === 'hold') {
    return Boolean(paddlePressed);
  }
  if (mode === 'toggle') {
    if (paddlePressed && !prevPaddlePressed) {
      return !prevActive;
    }
    return Boolean(prevActive);
  }
  // modifier mode: Select held + Right Stick movement (or keep active while Select stays held)
  if (!selectPressed) return false;
  return Boolean(prevActive || rightStickActive);
}

export function computeAnalogCursorDelta(
  rx: number,
  ry: number,
  speed = 1.0,
  deadzone = 0.2,
): { dx: number; dy: number } {
  const cleanSpeed = Number.isFinite(speed) ? Math.max(0.3, Math.min(3.0, speed)) : 1.0;
  const cleanDz = Number.isFinite(deadzone) ? Math.max(0.05, Math.min(0.6, deadzone)) : 0.2;
  const ax = Number.isFinite(rx) ? rx : 0;
  const ay = Number.isFinite(ry) ? ry : 0;
  const scaleAxis = (v: number): number => {
    const abs = Math.abs(v);
    if (abs <= cleanDz) return 0;
    const norm = Math.min(1, (abs - cleanDz) / (1 - cleanDz));
    return Math.sign(v) * Math.pow(norm, 1.35) * 18 * cleanSpeed;
  };
  return { dx: scaleAxis(ax), dy: scaleAxis(ay) };
}

export function clampCursorPos(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const maxW = Math.max(1, Number.isFinite(width) ? width : 1920);
  const maxH = Math.max(1, Number.isFinite(height) ? height : 1080);
  const nx = Number.isFinite(x) ? x : maxW / 2;
  const ny = Number.isFinite(y) ? y : maxH / 2;
  return {
    x: Math.max(2, Math.min(maxW - 2, nx)),
    y: Math.max(2, Math.min(maxH - 2, ny)),
  };
}

export interface SteamOwnedGameEntry {
  appid: number;
  title: string;
  playtimeMinutes: number;
}

export function parseSteamOwnedGamesXml(xmlText: string): SteamOwnedGameEntry[] {
  const out: SteamOwnedGameEntry[] = [];
  if (!xmlText || typeof xmlText !== 'string') return out;
  const seen = new Set<number>();
  const gameBlocks = xmlText.match(/<game>[\s\S]*?<\/game>/gi) || [];
  const decodeXml = (s: string) =>
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();

  for (const block of gameBlocks) {
    const appMatch = block.match(/<appID>(\d+)<\/appID>/i);
    const nameMatch = block.match(/<name>([\s\S]*?)<\/name>/i);
    if (!appMatch || !nameMatch) continue;
    const appid = Number(appMatch[1]);
    const title = decodeXml(nameMatch[1]);
    if (!Number.isInteger(appid) || appid <= 0 || !title || seen.has(appid)) continue;
    seen.add(appid);
    const hoursMatch = block.match(/<hoursOnRecord>([\d.,]+)<\/hoursOnRecord>/i);
    const hours = hoursMatch ? Number(hoursMatch[1].replace(/,/g, '')) : 0;
    const playtimeMinutes = Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : 0;
    out.push({ appid, title, playtimeMinutes });
  }
  return out;
}

export function mergeStorefrontCatalog<T extends LibraryItem & { installed?: boolean; appid?: number }>(
  installed: T[],
  catalog: T[],
): Array<T & { installed: boolean }> {
  const out: Array<T & { installed: boolean }> = [];
  const seenIds = new Set<string>();
  const seenSteamAppIds = new Set<number>();
  const seenTitleSource = new Set<string>();

  for (const item of installed) {
    const entry = { ...item, installed: item.installed !== false };
    out.push(entry);
    seenIds.add(item.id);
    if (typeof item.appid === 'number' && item.appid > 0) seenSteamAppIds.add(item.appid);
    seenTitleSource.add(`${item.source.toLowerCase()}::${item.title.toLowerCase()}`);
  }

  for (const cat of catalog) {
    if (seenIds.has(cat.id)) continue;
    if (typeof cat.appid === 'number' && cat.appid > 0 && seenSteamAppIds.has(cat.appid)) continue;
    const key = `${cat.source.toLowerCase()}::${cat.title.toLowerCase()}`;
    if (seenTitleSource.has(key)) continue;
    seenIds.add(cat.id);
    if (typeof cat.appid === 'number' && cat.appid > 0) seenSteamAppIds.add(cat.appid);
    seenTitleSource.add(key);
    out.push({ ...cat, installed: Boolean(cat.installed) });
  }

  return out;
}

export const CONSOLE_JINGLE_IDS = [
  'ps1',
  'ps2',
  'ps3',
  'psp',
  'gba',
  'gamecube',
  'dreamcast',
  'xbox',
  'saturn',
  'switch',
] as const;

export type ConsoleJingleId = (typeof CONSOLE_JINGLE_IDS)[number];

export function pickSplashJingleId(
  preset: unknown,
  enabledIds?: unknown,
  randomFn: () => number = Math.random,
): ConsoleJingleId | 'custom' | 'none' {
  const raw = String(preset || 'ps1').trim();
  if (raw === 'custom') return 'custom';
  if (raw === 'none') return 'none';
  if (raw === 'random') {
    const validEnabled = Array.isArray(enabledIds)
      ? enabledIds.filter((id): id is ConsoleJingleId =>
          CONSOLE_JINGLE_IDS.includes(id as ConsoleJingleId),
        )
      : [];
    const pool: readonly ConsoleJingleId[] = validEnabled.length ? validEnabled : CONSOLE_JINGLE_IDS;
    const r = Math.max(0, Math.min(0.999999, Number(randomFn()) || 0));
    return pool[Math.floor(r * pool.length)];
  }
  if (CONSOLE_JINGLE_IDS.includes(raw as ConsoleJingleId)) {
    return raw as ConsoleJingleId;
  }
  return 'ps1';
}

export function parseZopharSearchHtml(html: string): Array<{ path: string; title: string }> {
  const out: Array<{ path: string; title: string }> = [];
  if (!html || typeof html !== 'string') return out;
  const seen = new Set<string>();
  const rx = /href=["'](\/music\/[a-z0-9_-]+\/[a-z0-9._-]+)["'][^>]*>([^<]+)</gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(html)) !== null) {
    const p = m[1].trim();
    if (seen.has(p) || p.includes('/search')) continue;
    seen.add(p);
    const title = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (title) out.push({ path: p, title });
  }
  return out;
}

export function parseZopharAlbumTracksHtml(html: string): Array<{ url: string; title: string }> {
  const out: Array<{ url: string; title: string }> = [];
  if (!html || typeof html !== 'string') return out;
  const seen = new Set<string>();
  const rx = /href=["'](https?:\/\/[^"']+\.(?:mp3|ogg|flac|m4a)(?:\?[^"']*)?)["'][^>]*>([^<]*)</gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(html)) !== null) {
    const url = m[1].trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const rawName = m[2].replace(/\s+/g, ' ').trim();
    const fallbackName = decodeURIComponent(url.split('/').pop()?.split('?')[0] || 'Track')
      .replace(/\.(mp3|ogg|flac|m4a)$/i, '');
    const title = !rawName || /^(download|mp3|play)$/i.test(rawName) ? fallbackName : rawName;
    out.push({ url, title });
  }
  return out;
}

export interface CuratedRegistryEntry {
  id: string;
  title: string;
  category: 'app' | 'emulator';
  discoverGroup?: 'apps' | 'games' | 'emulators' | 'utilities' | 'browsers';
  icon?: string;
  tag: string;
  description: string;
  platforms: ('linux' | 'win32')[];
  linux?: {
    method: 'flatpak' | 'appimage' | 'bin' | 'web';
    flatpakId?: string;
    binaryNames?: string[];
    appImageUrl?: string;
    webUrl?: string;
  };
  win32?: {
    method: 'winget' | 'installer' | 'web';
    wingetId?: string;
    installerUrl?: string;
    webUrl?: string;
  };
}

export const CURATED_REGISTRY_CATALOG: CuratedRegistryEntry[] = [
  {
    id: 'vacuumtube',
    title: 'Vacuum Tube',
    category: 'app',
    tag: 'Media · Leanback YouTube',
    description: 'Controller-friendly YouTube Leanback TV wrapper built for Linux couch setups.',
    platforms: ['linux'],
    linux: {
      method: 'appimage',
      flatpakId: 'rocks.shy.VacuumTube',
      binaryNames: ['vacuumtube', 'VacuumTube'],
      appImageUrl: 'https://github.com/shy1132/VacuumTube/releases/latest',
      webUrl: 'https://www.youtube.com/tv',
    },
  },
  {
    id: 'snes9x',
    title: 'SNES9x',
    category: 'emulator',
    tag: 'Emulator · Super Nintendo',
    description: 'Fast, accurate Super Nintendo / Super Famicom emulator with full gamepad support.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'flatpak',
      flatpakId: 'com.snes9x.Snes9x',
      binaryNames: ['snes9x-gtk', 'snes9x'],
    },
    win32: {
      method: 'winget',
      wingetId: 'snes9x.snes9x',
    },
  },
  {
    id: 'dolphin',
    title: 'Dolphin Emulator',
    category: 'emulator',
    tag: 'Emulator · GameCube & Wii',
    description: 'HD GameCube & Wii emulator with per-game controller profiles and widescreen hacks.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'flatpak',
      flatpakId: 'org.DolphinEmu.dolphin-emu',
      binaryNames: ['dolphin-emu'],
    },
    win32: {
      method: 'winget',
      wingetId: 'DolphinEmu.Dolphin',
    },
  },
  {
    id: 'es-de',
    title: 'ES-DE',
    category: 'emulator',
    tag: 'Frontend · EmulationStation Desktop',
    description: 'Unified retro emulation frontend for browsing ROM collections across all consoles.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'appimage',
      flatpakId: 'org.es_de.frontend',
      binaryNames: ['es-de', 'ES-DE.AppImage'],
      appImageUrl: 'https://es-de.org/#Download',
    },
    win32: {
      method: 'installer',
      installerUrl: 'https://es-de.org/#Download',
    },
  },
  {
    id: 'discord',
    title: 'Discord',
    category: 'app',
    tag: 'Social · Voice & Chat',
    description: 'Voice channels, party chat, and screen sharing ready for couch co-op sessions.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'flatpak',
      flatpakId: 'com.discordapp.Discord',
      binaryNames: ['discord', 'Discord'],
    },
    win32: {
      method: 'winget',
      wingetId: 'Discord.Discord',
    },
  },
  {
    id: 'plex',
    title: 'Plex HTPC',
    category: 'app',
    tag: 'Media · 10-Foot Home Theater',
    description: '10-foot TV interface for your movies, shows, and music library with full D-pad nav.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'flatpak',
      flatpakId: 'tv.plex.PlexHTPC',
      binaryNames: ['PlexHTPC', 'plex-htpc'],
    },
    win32: {
      method: 'winget',
      wingetId: 'Plex.PlexHTPC',
    },
  },
  {
    id: 'twitch',
    title: 'Twitch',
    category: 'app',
    tag: 'Streaming · Live Video',
    description: 'Watch live streams, esports tournaments, and VODs in fullscreen couch mode.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'web',
      binaryNames: ['streamlink-twitch-gui'],
      webUrl: 'https://www.twitch.tv',
    },
    win32: {
      method: 'web',
      webUrl: 'https://www.twitch.tv',
    },
  },
  {
    id: 'soundtv',
    title: 'SoundTV',
    category: 'app',
    tag: 'Media · Ad-Free TV Video',
    description: 'Lightweight big-screen video & music streaming client built for controller navigation.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'web',
      binaryNames: ['soundtv'],
      webUrl: 'https://www.youtube.com/tv',
    },
    win32: {
      method: 'web',
      webUrl: 'https://www.youtube.com/tv',
    },
  },
  {
    id: 'xbox-cloud-gaming',
    title: 'Xbox Cloud Gaming',
    category: 'app',
    tag: 'Cloud Gaming · Game Pass',
    description: 'Stream hundreds of console and PC titles directly to your screen with a controller.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'web',
      binaryNames: ['xbox-cloud-gaming'],
      webUrl: 'https://www.xbox.com/en-US/play',
    },
    win32: {
      method: 'web',
      webUrl: 'https://www.xbox.com/en-US/play',
    },
  },
  {
    id: 'amazon-luna',
    title: 'Amazon Luna',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Cloud Gaming · Luna Cloud',
    description: 'Cloud gaming service with Prime channels, Ubisoft+, and Jackbox Party Games.',
    platforms: ['linux', 'win32'],
    linux: {
      method: 'web',
      binaryNames: ['amazon-luna'],
      webUrl: 'https://luna.amazon.com',
    },
    win32: {
      method: 'web',
      webUrl: 'https://luna.amazon.com',
    },
  },
  {
    id: 'retroarch',
    title: 'RetroArch',
    category: 'emulator',
    discoverGroup: 'emulators',
    tag: 'Emulator · Multi-System Cores',
    description: 'Libretro frontend for NES, SNES, GBA, PS1, N64, and arcade cores with shaders.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.libretro.RetroArch', binaryNames: ['retroarch'] },
    win32: { method: 'winget', wingetId: 'Libretro.RetroArch' },
  },
  {
    id: 'pcsx2',
    title: 'PCSX2',
    category: 'emulator',
    discoverGroup: 'emulators',
    tag: 'Emulator · PlayStation 2',
    description: 'PlayStation 2 emulator featuring Big Picture mode, widescreen patches, and upscaling.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'net.pcsx2.PCSX2', binaryNames: ['pcsx2-qt'] },
    win32: { method: 'installer', installerUrl: 'https://pcsx2.net/downloads/' },
  },
  {
    id: 'duckstation',
    title: 'DuckStation',
    category: 'emulator',
    discoverGroup: 'emulators',
    tag: 'Emulator · PlayStation 1',
    description: 'PlayStation 1 emulator with PGXP perspective correction and crisp 4K rendering.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.duckstation.DuckStation', binaryNames: ['duckstation-qt'] },
    win32: { method: 'installer', installerUrl: 'https://www.duckstation.org/' },
  },
  {
    id: 'ppsspp',
    title: 'PPSSPP',
    category: 'emulator',
    discoverGroup: 'emulators',
    tag: 'Emulator · PlayStation Portable',
    description: 'High-definition PSP emulator with couch controller navigation and save states.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.ppsspp.PPSSPP', binaryNames: ['PPSSPPSDL'] },
    win32: { method: 'winget', wingetId: 'PPSSPPTeam.PPSSPP' },
  },
  {
    id: 'rpcs3',
    title: 'RPCS3',
    category: 'emulator',
    discoverGroup: 'emulators',
    tag: 'Emulator · PlayStation 3',
    description: 'Open-source PlayStation 3 emulator and debugger with Vulkan acceleration.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'net.rpcs3.RPCS3', binaryNames: ['rpcs3'] },
    win32: { method: 'installer', installerUrl: 'https://rpcs3.net/download' },
  },
  {
    id: 'supertuxkart',
    title: 'SuperTuxKart',
    category: 'app',
    discoverGroup: 'games',
    tag: 'Game · Couch Arcade Racing',
    description: '3D open-source arcade kart racer with split-screen local multiplayer and gamepad support.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'net.supertuxkart.SuperTuxKart', binaryNames: ['supertuxkart'] },
    win32: { method: 'winget', wingetId: 'SuperTuxKart.SuperTuxKart' },
  },
  {
    id: 'zeroad',
    title: '0 A.D.',
    category: 'app',
    discoverGroup: 'games',
    tag: 'Game · Historical RTS',
    description: 'Free, open-source historical real-time strategy game of ancient warfare.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'com.play0ad.zeroad', binaryNames: ['0ad'] },
    win32: { method: 'winget', wingetId: 'WildfireGames.0AD' },
  },
  {
    id: 'minetest',
    title: 'Luanti (Minetest)',
    category: 'app',
    discoverGroup: 'games',
    tag: 'Game · Open Voxel Sandbox',
    description: 'Open-source voxel creation engine and sandbox survival game.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'net.minetest.Minetest', binaryNames: ['minetest', 'luanti'] },
    win32: { method: 'winget', wingetId: 'Minetest.Minetest' },
  },
  {
    id: 'firefox',
    title: 'Firefox',
    category: 'app',
    discoverGroup: 'browsers',
    tag: 'Browser · Open Web',
    description: 'Fast, privacy-first web browser ready for desktop sessions and streaming sites.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.mozilla.firefox', binaryNames: ['firefox'] },
    win32: { method: 'winget', wingetId: 'Mozilla.Firefox' },
  },
  {
    id: 'brave',
    title: 'Brave Browser',
    category: 'app',
    discoverGroup: 'browsers',
    tag: 'Browser · Built-in Adblock',
    description: 'Chromium-based browser with native ad & tracker blocking out of the box.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'com.brave.Browser', binaryNames: ['brave-browser', 'brave'] },
    win32: { method: 'winget', wingetId: 'Brave.Brave' },
  },
  {
    id: 'chromium',
    title: 'Chromium',
    category: 'app',
    discoverGroup: 'browsers',
    tag: 'Browser · Lightweight Web',
    description: 'Open-source Chromium web browser for web apps and media portals.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.chromium.Chromium', binaryNames: ['chromium'] },
    win32: { method: 'installer', installerUrl: 'https://www.chromium.org/' },
  },
  {
    id: 'flatseal',
    title: 'Flatseal',
    category: 'app',
    discoverGroup: 'utilities',
    tag: 'Utility · Flatpak Permissions',
    description: 'Review and modify filesystem and gamepad permissions for Flatpak applications.',
    platforms: ['linux'],
    linux: { method: 'flatpak', flatpakId: 'com.github.tchx84.Flatseal', binaryNames: ['flatseal'] },
  },
  {
    id: 'protonup-qt',
    title: 'ProtonUp-Qt',
    category: 'app',
    discoverGroup: 'utilities',
    tag: 'Utility · Proton & Wine Manager',
    description: 'Install and manage Proton-GE, Wine-GE, and compatibility tools for Steam & Lutris.',
    platforms: ['linux'],
    linux: { method: 'flatpak', flatpakId: 'net.davidotek.pupgui2', binaryNames: ['pupgui2'] },
  },
  {
    id: 'obs-studio',
    title: 'OBS Studio',
    category: 'app',
    discoverGroup: 'utilities',
    tag: 'Utility · Capture & Streaming',
    description: 'High-performance video recording, replay buffer, and live streaming studio.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'com.obsproject.Studio', binaryNames: ['obs'] },
    win32: { method: 'winget', wingetId: 'OBSProject.OBSStudio' },
  },
  {
    id: 'vlc',
    title: 'VLC Media Player',
    category: 'app',
    discoverGroup: 'utilities',
    tag: 'Utility · Media Player',
    description: 'Play local movies, Blu-ray rips, and network streams in any codec.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'org.videolan.VLC', binaryNames: ['vlc'] },
    win32: { method: 'winget', wingetId: 'VideoLAN.VLC' },
  },
  {
    id: 'netflix',
    title: 'Netflix',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Streaming · Movies & Series',
    description: 'Big-screen streaming client for Netflix movies, series, and profiles.',
    platforms: ['linux', 'win32'],
    linux: { method: 'web', binaryNames: ['netflix'], webUrl: 'https://www.netflix.com' },
    win32: { method: 'web', webUrl: 'https://www.netflix.com' },
  },
  {
    id: 'disney-plus',
    title: 'Disney+',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Streaming · Movies & Shows',
    description: 'Stream Disney, Pixar, Marvel, Star Wars, and National Geographic in fullscreen.',
    platforms: ['linux', 'win32'],
    linux: { method: 'web', binaryNames: ['disneyplus'], webUrl: 'https://www.disneyplus.com' },
    win32: { method: 'web', webUrl: 'https://www.disneyplus.com' },
  },
  {
    id: 'spotify',
    title: 'Spotify',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Streaming · Music & Podcasts',
    description: 'Official Spotify desktop streaming client for living room audio.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'com.spotify.Client', binaryNames: ['spotify'] },
    win32: { method: 'winget', wingetId: 'Spotify.Spotify' },
  },
  {
    id: 'jellyfin',
    title: 'Jellyfin Media Player',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Streaming · Self-Hosted Media',
    description: '10-foot Jellyfin HTPC client for movies, TV shows, and live TV with controller navigation.',
    platforms: ['linux', 'win32'],
    linux: { method: 'flatpak', flatpakId: 'com.github.iwalton3.jellyfin-media-player', binaryNames: ['jellyfinmediaplayer'] },
    win32: { method: 'installer', installerUrl: 'https://jellyfin.org/downloads/clients/' },
  },
  {
    id: 'geforce-now',
    title: 'GeForce NOW',
    category: 'app',
    discoverGroup: 'apps',
    tag: 'Cloud Gaming · NVIDIA Stream',
    description: 'Stream your PC game library from the cloud with gamepad support.',
    platforms: ['linux', 'win32'],
    linux: { method: 'web', binaryNames: ['geforcenow'], webUrl: 'https://play.geforcenow.com' },
    win32: { method: 'web', webUrl: 'https://play.geforcenow.com' },
  },
];

export function resolveRegistryEntryForPlatform(
  entry: CuratedRegistryEntry,
  platform: string = process.platform,
): { supported: boolean; method: string; packageRef: string } {
  const plat = platform === 'win32' ? 'win32' : 'linux';
  if (plat === 'linux' && entry.linux) {
    const l = entry.linux;
    return {
      supported: entry.platforms.includes('linux'),
      method: l.method,
      packageRef: l.flatpakId || l.appImageUrl || l.webUrl || entry.id,
    };
  }
  if (plat === 'win32' && entry.win32) {
    const w = entry.win32;
    return {
      supported: entry.platforms.includes('win32'),
      method: w.method,
      packageRef: w.wingetId || w.installerUrl || w.webUrl || entry.id,
    };
  }
  return { supported: false, method: 'unsupported', packageRef: '' };
}

export interface PrepareCardDraft {
  title?: string;
  tabs?: string[];
  grid?: string;
  hero?: string;
  logo?: string;
  musicChoice?: 'off' | 'track' | '';
  music?: string;
}

export function validatePrepareCardDraft(draft: PrepareCardDraft): {
  valid: boolean;
  missing: ('title' | 'tabs' | 'art' | 'music')[];
  gates: { title: boolean; tabs: boolean; art: boolean; music: boolean };
} {
  const hasTitle = Boolean(String(draft?.title || '').trim().length > 0);
  const hasTabs = Array.isArray(draft?.tabs) && draft.tabs.length > 0;
  const hasArt = Boolean(String(draft?.grid || '').trim() || String(draft?.logo || '').trim());
  const hasMusic = draft?.musicChoice === 'off' || (draft?.musicChoice === 'track' && Boolean(String(draft?.music || '').trim()));
  const missing: ('title' | 'tabs' | 'art' | 'music')[] = [];
  if (!hasTitle) missing.push('title');
  if (!hasTabs) missing.push('tabs');
  if (!hasArt) missing.push('art');
  if (!hasMusic) missing.push('music');
  return {
    valid: missing.length === 0,
    missing,
    gates: { title: hasTitle, tabs: hasTabs, art: hasArt, music: hasMusic },
  };
}

export function moveTopTabToTarget(
  orderedVisibleIds: string[],
  hiddenIds: string[],
  tabId: string,
  targetId: string,
): { moved: boolean; newIdx: number; topTabsOrder: string[] } {
  const srcIdx = orderedVisibleIds.indexOf(tabId);
  const dstIdx = orderedVisibleIds.indexOf(targetId);
  if (srcIdx < 0 || dstIdx < 0 || srcIdx === dstIdx) {
    return { moved: false, newIdx: srcIdx, topTabsOrder: [...orderedVisibleIds, ...hiddenIds] };
  }
  const nextVisible = orderedVisibleIds.slice();
  const [item] = nextVisible.splice(srcIdx, 1);
  nextVisible.splice(dstIdx, 0, item);
  return { moved: true, newIdx: dstIdx, topTabsOrder: [...nextVisible, ...hiddenIds] };
}

const PROCESS_TOKEN_STOPWORDS = new Set([
  'audio', 'video', 'media', 'player', 'app', 'apps', 'game', 'games',
  'launcher', 'system', 'service', 'daemon', 'native', 'custom', 'added',
  'desktop', 'flatpak', 'snap', 'browser', 'client', 'streaming', 'tv',
  'pro', 'hd', 'plus', 'home', 'bin', 'usr', 'share', 'var', 'lib', 'opt',
  'run', 'start', 'exec', 'linux', 'edition', 'portable', 'the', 'and',
]);

const SHORT_APP_ALLOWLIST = new Set(['obs', 'vlc', 'mpv', 'kodi', 'plex', 'gog', 'lutris']);

export function sanitizeProcessTokens(input: {
  title?: string;
  id?: string;
  path?: string;
  flatpakId?: string;
}): string[] {
  const rawTokens: string[] = [];
  const push = (val?: string) => {
    const clean = String(val || '').trim().toLowerCase();
    if (!clean) return;
    rawTokens.push(clean);
  };
  if (input.flatpakId) {
    const fid = String(input.flatpakId).trim().toLowerCase();
    push(fid);
    const tail = fid.split('.').pop();
    if (tail) push(tail);
  }
  if (input.path) {
    const p = String(input.path).trim();
    const fpMatch = p.match(/flatpak\s+run\s+(?:--[^\s]+\s+)*([a-z0-9._-]+\.[a-z0-9._-]+)/i);
    if (fpMatch && fpMatch[1]) {
      push(fpMatch[1]);
      const tail = fpMatch[1].split('.').pop();
      if (tail) push(tail);
    }
    const base = p.split('/').pop()?.replace(/\.(desktop|sh|exe|appimage|bin)$/i, '') || '';
    if (base) push(base);
  }
  if (input.title) {
    const normTitle = String(input.title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const compact = normTitle.replace(/\s+/g, '');
    if (compact.length >= 4 && !PROCESS_TOKEN_STOPWORDS.has(compact)) push(compact);
    if (normTitle.includes(' ') && normTitle.length >= 5) push(normTitle);
    for (const part of normTitle.split(' ')) {
      if (!part) continue;
      if (PROCESS_TOKEN_STOPWORDS.has(part)) continue;
      if (part.length >= 4 || SHORT_APP_ALLOWLIST.has(part)) push(part);
    }
  }
  if (input.id) {
    const stripped = String(input.id).toLowerCase().replace(/^(flatpak|desktop|snap|added|steam|gog|epic|registry)[-_]/, '');
    if (stripped.length >= 4 && !PROCESS_TOKEN_STOPWORDS.has(stripped)) push(stripped);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of rawTokens) {
    if (!tok || seen.has(tok) || PROCESS_TOKEN_STOPWORDS.has(tok)) continue;
    if (tok.length < 4 && !SHORT_APP_ALLOWLIST.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

export function resolveFlathubIconUrl(entry: {
  icon?: string | null;
  flatpakId?: string | null;
  linux?: { flatpakId?: string | null } | null;
}): string {
  const direct = String(entry?.icon || '').trim();
  if (direct) return direct;
  const fid = String(entry?.flatpakId || entry?.linux?.flatpakId || '').trim();
  if (fid && fid.includes('.')) {
    return `https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/${fid}.png`;
  }
  return '';
}

export function resolveRecentLaunchFocusIndex(
  items: ReadonlyArray<{ id: string }>,
  launchedId: string,
  fallbackIdx = 0,
): number {
  if (!Array.isArray(items) || !items.length) return 0;
  const idx = items.findIndex((x) => x && x.id === launchedId);
  if (idx >= 0) return idx;
  return Math.max(0, Math.min(items.length - 1, fallbackIdx));
}

export interface AxisBaselineTrackerState {
  base: number[];
  prev: number[];
  confirmedCentered: boolean[];
  sawPositive: boolean[];
  sawMovement: boolean[];
  centerSince: number[];
  negRestSince: number[];
}

export function updateAxisBaselineTracker(
  prevState: AxisBaselineTrackerState | null | undefined,
  rawAxes: ReadonlyArray<number>,
  opts: {
    nowMs: number;
    mapping?: string;
    protocol?: string;
    isHidGeneric?: boolean;
    buttonCount?: number;
  },
): AxisBaselineTrackerState {
  const axes = Array.from(rawAxes || [], (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
  const now = typeof opts.nowMs === 'number' && Number.isFinite(opts.nowMs) ? opts.nowMs : 0;
  const isStandard = opts.mapping === 'standard';
  const isDinput = opts.protocol === 'dinput' || Boolean(opts.isHidGeneric);
  const isLinuxRawXpadShape = opts.buttonCount === 11 && axes.length >= 6;

  if (!prevState || prevState.base.length !== axes.length) {
    return {
      base: axes.slice(),
      prev: axes.slice(),
      confirmedCentered: axes.map((v, i) => (isStandard && i < 4) || (isDinput && i < 4 && Math.abs(v) < 0.25)),
      sawPositive: axes.map((v) => v >= 0.25),
      sawMovement: axes.map((v) => Math.abs(v) >= 0.35),
      centerSince: axes.map((v) => (Math.abs(v) < 0.18 ? now : 0)),
      negRestSince: axes.map((v) => (v <= -0.94 ? now : 0)),
    };
  }

  const base = prevState.base.slice();
  const prev = prevState.prev.slice();
  const confirmedCentered = prevState.confirmedCentered.slice();
  const sawPositive = prevState.sawPositive.slice();
  const sawMovement = prevState.sawMovement.slice();
  const centerSince = prevState.centerSince.slice();
  const negRestSince = prevState.negRestSince.slice();

  for (let i = 0; i < axes.length; i++) {
    const v = axes[i];
    const pv = prev[i] ?? 0;

    if (i === 8 || i === 9) {
      if (Math.abs(v) <= 0.02 || Math.abs(v) > 1.05) base[i] = v;
      prev[i] = v;
      continue;
    }

    // Standard W3C axes 0..3 are always center-resting sticks (LX, LY, RX, RY)
    if (isStandard && i < 4) {
      base[i] = 0;
      confirmedCentered[i] = true;
      prev[i] = v;
      continue;
    }

    if (v >= 0.25) sawPositive[i] = true;
    if (Math.abs(v) >= 0.35) sawMovement[i] = true;

    // Track sustained center rest: any axis that moved and then rests near 0 for >= 120ms is a centered stick
    if (Math.abs(v) < 0.18) {
      if (!centerSince[i]) centerSince[i] = now;
      if (now - centerSince[i] >= 120) {
        if (Math.abs(base[i]) > 0.65) {
          base[i] = 0;
          confirmedCentered[i] = true;
        } else if (sawMovement[i] || sawPositive[i]) {
          confirmedCentered[i] = true;
        }
      }
      negRestSince[i] = 0;
    } else {
      centerSince[i] = 0;
      // Only promote an uninitialized Linux trigger axis (2 or 5) from 0 -> -1 if:
      // - it is NOT standard and NOT DInput, AND
      // - it has not already been confirmed center-resting, AND
      // - EITHER the paired trigger axis (2 <-> 5) is also resting at <= -0.94 OR the pad has the 11-button raw xpad shape
      const pairIdx = i === 2 ? 5 : 2;
      const pairAtNegRest = (axes[pairIdx] ?? 0) <= -0.94 || (base[pairIdx] ?? 0) <= -0.94;
      const isTriggerCandidate = !isStandard && !isDinput && (i === 2 || i === 5) && (pairAtNegRest || isLinuxRawXpadShape);
      if (isTriggerCandidate && !confirmedCentered[i] && v <= -0.94 && Math.abs(v - pv) <= 0.015) {
        if (!negRestSince[i]) negRestSince[i] = now;
        if (base[i] > -0.65 && !sawPositive[i] && now - negRestSince[i] >= 450) {
          base[i] = v;
        }
      } else {
        negRestSince[i] = 0;
      }
    }

    prev[i] = v;
  }

  return { base, prev, confirmedCentered, sawPositive, sawMovement, centerSince, negRestSince };
}

export function resolveRightStickAxes(
  rawAxes: ReadonlyArray<number>,
  baseline: ReadonlyArray<number>,
  opts: { mapping?: string; evdevOnly?: boolean; protocol?: string } = {},
): { rx: number; ry: number } {
  const axes = rawAxes || [];
  const base = baseline || [];
  const a = (idx: number) => (typeof axes[idx] === 'number' && Number.isFinite(axes[idx]) ? axes[idx] : 0);
  const b = (idx: number) => (typeof base[idx] === 'number' && Number.isFinite(base[idx]) ? base[idx] : 0);

  if (opts.mapping === 'standard' || opts.evdevOnly || axes.length <= 4) {
    return { rx: a(2), ry: a(3) };
  }
  const b2Neg = b(2) <= -0.65;
  const b3Neg = b(3) <= -0.65;
  const b4Center = Math.abs(b(4)) < 0.65;
  const b5Center = Math.abs(b(5)) < 0.65;

  // Raw Linux xpad/xone: [LX(0), LY(1), LT(2=-1), RX(3=0), RY(4=0), RT(5=-1), ...]
  if (axes.length >= 6 && opts.protocol !== 'dinput' && b2Neg && !b3Neg && b4Center) {
    return { rx: a(3), ry: a(4) };
  }
  // Raw 6-axis DInput with middle triggers: [LX(0), LY(1), RX(2=0), LT(3=-1), RT(4=-1), RY(5=0), ...]
  if (axes.length >= 6 && !b2Neg && b3Neg && b5Center) {
    return { rx: a(2), ry: a(5) };
  }
  // Raw 6-axis where axes[2] & axes[3] are both triggers and [4, 5] are centered sticks
  if (axes.length >= 6 && b2Neg && b3Neg && b4Center && b5Center) {
    return { rx: a(4), ry: a(5) };
  }
  // Standard / DInput [LX(0), LY(1), RX(2=0), RY(3=0), ...]
  return { rx: a(2), ry: a(3) };
}

export function resolveLinuxAbsAxisRoles(presentCodes: ReadonlyArray<number>): Record<number, 'lx' | 'ly' | 'rx' | 'ry' | 'lt' | 'rt' | 'hatx' | 'haty'> {
  const present = new Set(presentCodes || []);
  const hasRxRy = present.has(0x03) && present.has(0x04);
  const hasGasBrake = present.has(0x09) || present.has(0x0a);
  const hasZAndRz = present.has(0x02) && present.has(0x05);
  // DInput HID controllers expose Right Stick on ABS_Z (0x02) & ABS_RZ (0x05)
  // either without ABS_RX/ABS_RY, or with analog triggers on ABS_BRAKE (0x0a) & ABS_GAS (0x09)
  const useDinputRightStick = hasZAndRz && (!hasRxRy || hasGasBrake);

  const roles: Record<number, 'lx' | 'ly' | 'rx' | 'ry' | 'lt' | 'rt' | 'hatx' | 'haty'> = {
    0x00: 'lx',
    0x01: 'ly',
    0x10: 'hatx',
    0x11: 'haty',
  };
  if (useDinputRightStick) {
    roles[0x02] = 'rx';
    roles[0x05] = 'ry';
    roles[0x0a] = 'lt';
    roles[0x09] = 'rt';
    if (present.has(0x03) && !present.has(0x0a)) roles[0x03] = 'lt';
    if (present.has(0x04) && !present.has(0x09)) roles[0x04] = 'rt';
  } else {
    roles[0x03] = 'rx';
    roles[0x04] = 'ry';
    roles[0x02] = 'lt';
    roles[0x05] = 'rt';
    roles[0x0a] = 'lt';
    roles[0x09] = 'rt';
  }
  return roles;
}

