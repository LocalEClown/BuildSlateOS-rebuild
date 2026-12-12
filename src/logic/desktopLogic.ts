export type CompositorChoice = 'auto' | 'labwc' | 'kwin_wayland' | 'gamescope' | 'cage' | 'openbox';
export type ShellBackendChoice = 'auto' | 'webkitgtk' | 'qtwebengine' | 'chromium' | 'firefox';
export type PowerProfileId = 'power-saver' | 'balanced' | 'performance';

export type DesktopPowerAction =
  | 'lock'
  | 'suspend'
  | 'logout'
  | 'switch_session'
  | 'restart_shell'
  | 'minimize'
  | 'exit_launcher'
  | 'hibernate'
  | 'reboot'
  | 'shutdown';

export interface DisplayModeConfig {
  output: string;
  resolution: string;
  refreshHz: number;
  scale: number;
  vrr: boolean;
  hdr: boolean;
  nightLightTemp: number;
  brightness: number;
}

export interface DesktopNotification {
  id: string;
  app: string;
  title: string;
  body: string;
  urgency: 'low' | 'normal' | 'critical';
  timestamp: number;
  read: boolean;
}

export interface DesktopWindowItem {
  id: string;
  title: string;
  appId: string;
  pid: number;
  workspace: number;
  focused: boolean;
  minimized: boolean;
  tile: 'none' | 'left' | 'right' | 'maximized' | 'fullscreen';
}

const VALID_COMPOSITORS: ReadonlyArray<CompositorChoice> = ['auto', 'labwc', 'kwin_wayland', 'gamescope', 'cage', 'openbox'];
const VALID_SHELLS: ReadonlyArray<ShellBackendChoice> = ['auto', 'webkitgtk', 'qtwebengine', 'chromium', 'firefox'];
const VALID_PROFILES: ReadonlyArray<PowerProfileId> = ['power-saver', 'balanced', 'performance'];

export function normalizeCompositorChoice(val: unknown): CompositorChoice {
  const s = String(val || 'auto').trim().toLowerCase() as CompositorChoice;
  return VALID_COMPOSITORS.includes(s) ? s : 'auto';
}

export function normalizeShellBackendChoice(val: unknown): ShellBackendChoice {
  const s = String(val || 'auto').trim().toLowerCase() as ShellBackendChoice;
  return VALID_SHELLS.includes(s) ? s : 'auto';
}

export function normalizePowerProfile(val: unknown): PowerProfileId {
  const s = String(val || 'balanced').trim().toLowerCase() as PowerProfileId;
  return VALID_PROFILES.includes(s) ? s : 'balanced';
}

export function resolveActiveCompositor(
  preferred: CompositorChoice,
  availableBinaries: ReadonlyArray<string>,
  sessionType: 'wayland' | 'x11' = 'wayland',
): { compositor: 'labwc' | 'kwin_wayland' | 'gamescope' | 'cage' | 'openbox' | null; protocol: 'wayland' | 'x11' } {
  const avail = new Set(availableBinaries.map((b) => String(b || '').trim().toLowerCase()));
  if (sessionType === 'x11') {
    return avail.has('openbox') ? { compositor: 'openbox', protocol: 'x11' } : { compositor: null, protocol: 'x11' };
  }
  if (preferred !== 'auto') {
    if (preferred === 'openbox' && avail.has('openbox')) {
      return { compositor: 'openbox', protocol: 'x11' };
    }
    if (avail.has(preferred)) {
      return { compositor: preferred, protocol: preferred === 'openbox' ? 'x11' : 'wayland' };
    }
  }
  const order: Array<'labwc' | 'kwin_wayland' | 'gamescope' | 'cage' | 'openbox'> = ['labwc', 'kwin_wayland', 'gamescope', 'cage', 'openbox'];
  for (const cand of order) {
    if (avail.has(cand)) {
      return { compositor: cand, protocol: cand === 'openbox' ? 'x11' : 'wayland' };
    }
  }
  return { compositor: null, protocol: 'wayland' };
}

export function buildWaylandSessionDesktopEntry(execPath = '/usr/local/bin/buildslate-de-session'): string {
  const safeExec = execPath.replace(/[\r\n]/g, '').trim() || '/usr/local/bin/buildslate-de-session';
  return [
    '[Desktop Entry]',
    'Name=BuildSlateDE (v0.7.16 — Wayland)',
    'Comment=Native 10-foot Linux gaming & living-room desktop environment',
    `Exec=${safeExec} --wayland`,
    `TryExec=${safeExec}`,
    'Type=Application',
    'DesktopNames=BuildSlateDE;wlroots',
    'Keywords=buildslate;gaming;wayland;desktop;',
    '',
  ].join('\n');
}

export function buildX11SessionDesktopEntry(execPath = '/usr/local/bin/buildslate-de-session'): string {
  const safeExec = execPath.replace(/[\r\n]/g, '').trim() || '/usr/local/bin/buildslate-de-session';
  return [
    '[Desktop Entry]',
    'Name=BuildSlateDE (v0.7.16 — X11 Fallback)',
    'Comment=Native 10-foot Linux desktop environment over X11/Openbox',
    `Exec=${safeExec} --x11`,
    `TryExec=${safeExec}`,
    'Type=Application',
    'DesktopNames=BuildSlateDE',
    '',
  ].join('\n');
}

export function isValidDisplayOutputName(output: string): boolean {
  return /^[A-Za-z0-9._-]{1,32}$/.test(String(output || '').trim());
}

export function isValidResolutionString(res: string): boolean {
  const m = String(res || '').trim().match(/^(\d{3,4})x(\d{3,4})$/);
  if (!m) return false;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w >= 640 && w <= 7680 && h >= 480 && h <= 4320;
}

export function buildWlrRandrArgs(cfg: Pick<DisplayModeConfig, 'output' | 'resolution' | 'refreshHz' | 'scale' | 'vrr'>): string[] | null {
  const output = String(cfg.output || '').trim();
  const resolution = String(cfg.resolution || '').trim();
  if (!isValidDisplayOutputName(output) || !isValidResolutionString(resolution)) {
    return null;
  }
  const hz = Math.max(24, Math.min(360, Math.round(Number(cfg.refreshHz) || 60)));
  const scale = Math.max(0.5, Math.min(3.0, Number(cfg.scale) || 1.0));
  const args = [
    '--output',
    output,
    '--mode',
    `${resolution}@${hz}Hz`,
    '--scale',
    scale.toFixed(2).replace(/\.00$/, ''),
    '--adaptive-sync',
    cfg.vrr ? 'enabled' : 'disabled',
  ];
  return args;
}

export function isValidBluetoothMac(mac: string): boolean {
  return /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(String(mac || '').trim());
}

export function sanitizeWifiSsid(ssid: string): string {
  const clean = String(ssid || '').replace(/[\r\n\0]/g, '').trim();
  return clean.slice(0, 64);
}

export function normalizeDesktopPowerAction(raw: unknown): DesktopPowerAction | null {
  const key = String(raw || '').trim().toLowerCase();
  const map: Record<string, DesktopPowerAction> = {
    lock: 'lock',
    lock_screen: 'lock',
    suspend: 'suspend',
    sleep: 'suspend',
    logout: 'logout',
    log_out: 'logout',
    switch_session: 'switch_session',
    switch_desktop: 'switch_session',
    restart: 'restart_shell',
    restart_launcher: 'restart_shell',
    restart_shell: 'restart_shell',
    minimize: 'minimize',
    minimize_launcher: 'minimize',
    exit: 'exit_launcher',
    exit_launcher: 'exit_launcher',
    quit: 'exit_launcher',
    hibernate: 'hibernate',
    reboot: 'reboot',
    shutdown: 'shutdown',
  };
  return map[key] || null;
}

export function powerActionRequiresConfirmation(action: DesktopPowerAction): boolean {
  return action === 'logout' || action === 'switch_session' || action === 'hibernate' || action === 'reboot' || action === 'shutdown';
}

export function pushDesktopNotification(
  list: ReadonlyArray<DesktopNotification>,
  input: Omit<DesktopNotification, 'id' | 'timestamp' | 'read'> & { id?: string; timestamp?: number },
  dndEnabled = false,
  maxItems = 30,
): { list: DesktopNotification[]; shouldPopToast: boolean; created: DesktopNotification } {
  const created: DesktopNotification = {
    id: input.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    app: String(input.app || 'BuildSlateDE (v0.7.16)').slice(0, 48),
    title: String(input.title || 'Notification').slice(0, 120),
    body: String(input.body || '').slice(0, 320),
    urgency: input.urgency === 'critical' || input.urgency === 'low' ? input.urgency : 'normal',
    timestamp: typeof input.timestamp === 'number' ? input.timestamp : Date.now(),
    read: false,
  };
  const next = [created, ...list.filter((n) => n.id !== created.id)].slice(0, Math.max(1, maxItems));
  const shouldPopToast = !dndEnabled || created.urgency === 'critical';
  return { list: next, shouldPopToast, created };
}

export function applyDesktopWindowAction(
  windows: ReadonlyArray<DesktopWindowItem>,
  id: string,
  action: 'focus' | 'tile_left' | 'tile_right' | 'maximize' | 'fullscreen' | 'minimize' | 'close',
): DesktopWindowItem[] {
  if (action === 'close') {
    return windows.filter((w) => w.id !== id);
  }
  return windows.map((w) => {
    if (w.id !== id) {
      return action === 'minimize' ? w : { ...w, focused: false };
    }
    if (action === 'focus') {
      return { ...w, focused: true, minimized: false };
    }
    if (action === 'minimize') {
      return { ...w, focused: false, minimized: true };
    }
    if (action === 'tile_left') {
      return { ...w, focused: true, minimized: false, tile: 'left' };
    }
    if (action === 'tile_right') {
      return { ...w, focused: true, minimized: false, tile: 'right' };
    }
    if (action === 'maximize') {
      return { ...w, focused: true, minimized: false, tile: w.tile === 'maximized' ? 'none' : 'maximized' };
    }
    if (action === 'fullscreen') {
      return { ...w, focused: true, minimized: false, tile: w.tile === 'fullscreen' ? 'none' : 'fullscreen' };
    }
    return w;
  });
}

export function verifyLockPin(savedPin: string, candidatePin: string): boolean {
  const expected = String(savedPin || '').trim();
  if (!expected) return true;
  return expected === String(candidatePin || '').trim();
}

export function buildCompositorFailoverChain(
  preferred: CompositorChoice,
  available: ReadonlyArray<string>,
  mode: 'wayland' | 'x11' = 'wayland',
): string[] {
  const availSet = new Set(available.map((x) => String(x || '').trim().toLowerCase()));
  if (mode === 'x11') {
    const x11Order = ['openbox', 'kwin_x11', 'xfwm4'];
    const found = x11Order.filter((c) => availSet.has(c));
    return found.length ? found : ['direct-x11'];
  }
  const chain: string[] = [];
  if (preferred !== 'auto' && availSet.has(preferred)) {
    chain.push(preferred);
  }
  for (const c of ['kwin_wayland', 'labwc', 'cage', 'gamescope']) {
    if (availSet.has(c) && !chain.includes(c)) {
      chain.push(c);
    }
  }
  return chain;
}

export function shouldFailoverSessionProcess(
  exitCode: number,
  elapsedSeconds: number,
  thresholdSeconds = 6,
  sessionMode = true,
): boolean {
  if (exitCode === 42 || exitCode === 43) return true;
  if (exitCode !== 0 && elapsedSeconds < thresholdSeconds) return true;
  if (sessionMode && elapsedSeconds < 3) return true;
  return false;
}

export function computeEffectiveUiScale(
  viewportWidth: number,
  viewportHeight: number,
  userScaleMode: 'auto' | number | string = 'auto',
): number {
  const modeStr = String(userScaleMode ?? 'auto').trim().toLowerCase();
  if (modeStr !== 'auto' && modeStr !== '') {
    const parsed = Number(modeStr);
    if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 1.5) {
      return Math.round(parsed * 100) / 100;
    }
  }
  const w = Math.max(320, Number(viewportWidth) || 1920);
  const h = Math.max(240, Number(viewportHeight) || 1080);
  const ratio = Math.min(w / 1920, h / 1080);
  const raw = 0.45 + 0.4 * ratio;
  const clamped = Math.max(0.55, Math.min(0.95, raw));
  return Math.round(clamped * 100) / 100;
}

export function buildShellRendererOrder(
  preferredShell: ShellBackendChoice,
  available: ReadonlyArray<string>,
): Array<'chromium' | 'qtwebengine' | 'webkitgtk' | 'firefox'> {
  const availSet = new Set(available.map((x) => String(x || '').trim().toLowerCase()));
  const all: Array<'chromium' | 'qtwebengine' | 'webkitgtk' | 'firefox'> = ['chromium', 'qtwebengine', 'webkitgtk', 'firefox'];
  const out: Array<'chromium' | 'qtwebengine' | 'webkitgtk' | 'firefox'> = [];
  if (preferredShell !== 'auto' && availSet.has(preferredShell)) {
    out.push(preferredShell);
  }
  for (const cand of all) {
    if (availSet.has(cand) && !out.includes(cand)) {
      out.push(cand);
    }
  }
  return out;
}

export interface ParsedKscreenDisplay {
  output: string;
  name: string;
  primary: boolean;
  enabled: boolean;
  resolution: string;
  refreshHz: number;
  scale: number;
  vrr: boolean;
  hdr: boolean;
  modes: string[];
  rates: number[];
}

export function parseKscreenDoctorJson(raw: unknown): ParsedKscreenDisplay[] {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  const outputs = (obj && typeof obj === 'object' && Array.isArray((obj as { outputs?: unknown[] }).outputs))
    ? (obj as { outputs: Record<string, unknown>[] }).outputs
    : [];
  const displays: ParsedKscreenDisplay[] = [];
  for (const o of outputs) {
    if (!o || o.connected === false) continue;
    const name = String(o.name || '').trim();
    if (!name) continue;
    const curModeId = String(o.currentModeId || '');
    const modesRaw = Array.isArray(o.modes) ? (o.modes as Record<string, unknown>[]) : [];
    const modes: string[] = [];
    const rates: number[] = [];
    let resolution = '1920x1080';
    let refreshHz = 60;
    for (const m of modesRaw) {
      const sz = (m && typeof m.size === 'object' && m.size) ? (m.size as { width?: unknown; height?: unknown }) : null;
      const w = Number(sz?.width || 0);
      const h = Number(sz?.height || 0);
      const hz = Math.max(24, Math.round(Number(m.refreshRate || 60)));
      if (w >= 640 && h >= 480) {
        const resStr = `${w}x${h}`;
        if (!modes.includes(resStr)) modes.push(resStr);
        if (!rates.includes(hz)) rates.push(hz);
        if (String(m.id || '') === curModeId) {
          resolution = resStr;
          refreshHz = hz;
        }
      }
    }
    const scaleRaw = Number(o.scale || 1.0);
    const scale = Number.isFinite(scaleRaw) && scaleRaw >= 0.5 && scaleRaw <= 3.0 ? Math.round(scaleRaw * 100) / 100 : 1.0;
    const vrrPolicy = Number(o.vrrPolicy ?? 0);
    displays.push({
      output: name,
      name,
      primary: Number(o.priority || 0) === 1 || displays.length === 0,
      enabled: o.enabled !== false,
      resolution,
      refreshHz,
      scale,
      vrr: vrrPolicy === 1 || vrrPolicy === 2,
      hdr: Boolean(o.hdr),
      modes: modes.length ? modes : [resolution],
      rates: rates.length ? rates.sort((a, b) => a - b) : [refreshHz],
    });
  }
  return displays;
}

export function buildKscreenDoctorArgs(cfg: Pick<DisplayModeConfig, 'output' | 'resolution' | 'refreshHz' | 'scale' | 'vrr' | 'hdr'>): string[] | null {
  const output = String(cfg.output || '').trim();
  const resolution = String(cfg.resolution || '').trim();
  if (!isValidDisplayOutputName(output) || !isValidResolutionString(resolution)) {
    return null;
  }
  const hz = Math.max(24, Math.min(360, Math.round(Number(cfg.refreshHz) || 60)));
  const scale = Math.max(0.5, Math.min(3.0, Number(cfg.scale) || 1.0));
  const scaleStr = scale.toFixed(2).replace(/\.00$/, '');
  return [
    `output.${output}.mode.${resolution}@${hz}`,
    `output.${output}.scale.${scaleStr}`,
    `output.${output}.vrrpolicy.${cfg.vrr ? 'automatic' : 'never'}`,
    `output.${output}.hdr.${cfg.hdr ? 'enable' : 'disable'}`,
  ];
}

export function isLauncherShellWindow(
  caption: string,
  resClass = '',
  resName = '',
  pid = 0,
  launcherPids: ReadonlyArray<number> = [],
): boolean {
  if (pid > 0 && launcherPids.includes(pid)) return true;
  const blob = `${caption} ${resClass} ${resName}`.toLowerCase();
  return (
    blob.includes('buildslatede')
    || blob.includes('buildslate de')
    || blob.includes('buildslate-de-shell')
    || blob.includes('org.buildslatede.shell')
    || blob.includes('couch de')
    || blob.includes('couch launcher')
    || blob.includes('couch-de-shell')
    || blob.includes('org.couchde.shell')
  );
}

export function shouldMinimizeShellOnAppLaunch(isDesktopSession: boolean): boolean {
  return !isDesktopSession;
}

export function compareSemverTags(a: string, b: string): number {
  const parse = (s: string) => {
    const m = String(s || '').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!m) return [0, 0, 0];
    return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export type ControlCenterPane = 'nav' | 'nav-foot' | 'cards';
export type ControlCenterNavAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'prevTab' | 'nextTab';

export interface ControlCenterNavState {
  pane: ControlCenterPane;
  catIdx: number;
  cardIdx: number;
  footIdx: number;
  multiIdx: number;
  editing: boolean;
}

export interface ControlCenterNavMeta {
  catCount: number;
  cardCount: number;
  cardKind?: 'options' | 'multi' | 'action' | 'input' | 'readonly';
  multiCount?: number;
}

export interface ControlCenterNavStepResult {
  state: ControlCenterNavState;
  effect: 'none' | 'close' | 'tab' | 'foot_refresh' | 'foot_close' | 'step_option' | 'run_action' | 'select_multi' | 'focus_input';
  delta?: number;
}

export function stepControlCenterNav(
  prev: ControlCenterNavState,
  action: ControlCenterNavAction,
  meta: ControlCenterNavMeta,
): ControlCenterNavStepResult {
  const catCount = Math.max(1, meta.catCount);
  const cardCount = Math.max(0, meta.cardCount);
  const multiCount = Math.max(0, meta.multiCount || 0);
  const next: ControlCenterNavState = { ...prev };

  if (action === 'back') {
    if (next.editing) {
      next.editing = false;
      return { state: next, effect: 'none' };
    }
    return { state: next, effect: 'close' };
  }
  if (action === 'prevTab' || action === 'nextTab') {
    const delta = action === 'nextTab' ? 1 : -1;
    next.editing = false;
    next.catIdx = (next.catIdx + delta + catCount) % catCount;
    next.cardIdx = 0;
    next.multiIdx = 0;
    return { state: next, effect: 'tab', delta };
  }

  if (next.pane === 'nav') {
    if (action === 'up') {
      if (next.catIdx > 0) {
        next.catIdx -= 1;
        next.cardIdx = 0;
        next.multiIdx = 0;
        return { state: next, effect: 'tab', delta: -1 };
      }
      next.pane = 'nav-foot';
      next.footIdx = 1;
      return { state: next, effect: 'none' };
    }
    if (action === 'down') {
      if (next.catIdx < catCount - 1) {
        next.catIdx += 1;
        next.cardIdx = 0;
        next.multiIdx = 0;
        return { state: next, effect: 'tab', delta: 1 };
      }
      next.pane = 'nav-foot';
      next.footIdx = 0;
      return { state: next, effect: 'none' };
    }
    if (action === 'right' || action === 'confirm') {
      next.pane = 'cards';
      next.editing = false;
      return { state: next, effect: 'none' };
    }
    return { state: next, effect: 'none' };
  }

  if (next.pane === 'nav-foot') {
    if (action === 'up') {
      if (next.footIdx > 0) {
        next.footIdx = 0;
        return { state: next, effect: 'none' };
      }
      next.pane = 'nav';
      next.catIdx = catCount - 1;
      next.cardIdx = 0;
      next.multiIdx = 0;
      return { state: next, effect: 'tab', delta: -1 };
    }
    if (action === 'down') {
      if (next.footIdx < 1) {
        next.footIdx = 1;
        return { state: next, effect: 'none' };
      }
      next.pane = 'nav';
      next.catIdx = 0;
      next.cardIdx = 0;
      next.multiIdx = 0;
      return { state: next, effect: 'tab', delta: 1 };
    }
    if (action === 'left') {
      next.footIdx = 0;
      return { state: next, effect: 'none' };
    }
    if (action === 'right') {
      if (next.footIdx === 0) {
        next.footIdx = 1;
      } else {
        next.pane = 'cards';
        next.editing = false;
      }
      return { state: next, effect: 'none' };
    }
    if (action === 'confirm') {
      return { state: next, effect: next.footIdx === 0 ? 'foot_refresh' : 'foot_close' };
    }
    return { state: next, effect: 'none' };
  }

  // pane === 'cards'
  if (next.editing) {
    if (action === 'up' || action === 'down') {
      next.editing = false;
      if (cardCount > 0) {
        next.cardIdx = action === 'up' ? (next.cardIdx - 1 + cardCount) % cardCount : (next.cardIdx + 1) % cardCount;
      }
      next.multiIdx = 0;
      return { state: next, effect: 'none' };
    }
    if (action === 'left' || action === 'right') {
      const delta = action === 'right' ? 1 : -1;
      if (meta.cardKind === 'multi' && multiCount > 0) {
        next.multiIdx = Math.max(0, Math.min(multiCount - 1, next.multiIdx + delta));
        return { state: next, effect: 'none' };
      }
      if (meta.cardKind === 'options') {
        return { state: next, effect: 'step_option', delta };
      }
      return { state: next, effect: 'none' };
    }
    if (action === 'confirm') {
      if (meta.cardKind === 'multi' && multiCount > 0) {
        return { state: next, effect: 'select_multi' };
      }
      next.editing = false;
      return { state: next, effect: 'none' };
    }
    return { state: next, effect: 'none' };
  }

  if (action === 'up') {
    if (cardCount > 0) next.cardIdx = (next.cardIdx - 1 + cardCount) % cardCount;
    next.multiIdx = 0;
    return { state: next, effect: 'none' };
  }
  if (action === 'down') {
    if (cardCount > 0) next.cardIdx = (next.cardIdx + 1) % cardCount;
    next.multiIdx = 0;
    return { state: next, effect: 'none' };
  }
  if (action === 'left') {
    next.pane = 'nav';
    next.editing = false;
    return { state: next, effect: 'none' };
  }
  if (action === 'confirm' && cardCount > 0) {
    if (meta.cardKind === 'options' || (meta.cardKind === 'multi' && multiCount > 0)) {
      next.editing = true;
      return { state: next, effect: 'none' };
    }
    if (meta.cardKind === 'input') {
      return { state: next, effect: 'focus_input' };
    }
    if (meta.cardKind === 'action') {
      return { state: next, effect: 'run_action' };
    }
  }
  return { state: next, effect: 'none' };
}

export function pickUpdateReleaseAsset(
  assets: ReadonlyArray<{ name?: unknown; browser_download_url?: unknown }> | null | undefined,
  fallbackUrl: string,
): string {
  const list = Array.isArray(assets) ? assets : [];
  for (const a of list) {
    const name = String(a?.name || '').toLowerCase();
    const url = String(a?.browser_download_url || '').trim();
    if (url && name.endsWith('.tar.gz') && (name.includes('linux') || name.includes('buildslate'))) {
      return url;
    }
  }
  for (const a of list) {
    const name = String(a?.name || '').toLowerCase();
    const url = String(a?.browser_download_url || '').trim();
    if (url && name.endsWith('.tar.gz')) return url;
  }
  return fallbackUrl;
}

export interface UpdateReleaseInfo {
  currentVersion?: string;
  latestVersion?: string;
  updateAvailable?: boolean;
}

export interface UpdateRuntimeStatus {
  ok?: boolean;
  running?: boolean;
  stage?: string;
  message?: string;
  error?: string;
  latestVersion?: string;
  progressPct?: number;
}

export interface UpdateCardUiState {
  mode: 'check' | 'install' | 'busy';
  label: string;
  desc: string;
  actionLabel: string;
  actionVariant: 'default' | 'ready' | 'busy';
  disabled: boolean;
  progressPct: number | null;
  progressLabel: string;
}

export function deriveUpdateCardState(
  updateInfo: UpdateReleaseInfo | null | undefined,
  updateStatus: UpdateRuntimeStatus | null | undefined,
  currentVersion: string,
): UpdateCardUiState {
  const ver = String(currentVersion || '0.7.16').replace(/^v/i, '');
  const curTag = `v${ver}`;
  const upd = updateInfo || null;
  const ust = updateStatus || null;
  const stage = String(ust?.stage || 'idle');
  const stageFallbackPct: Record<string, number> = {
    checking: 15,
    starting: 8,
    downloading: 35,
    extracting: 68,
    installing: 86,
    restarting: 100,
    done: 100,
  };
  const isBusy = Boolean(ust?.running || stage === 'checking' || stage === 'restarting' || stage === 'done');

  if (isBusy) {
    const rawPct = typeof ust?.progressPct === 'number' && Number.isFinite(ust.progressPct)
      ? ust.progressPct
      : (stageFallbackPct[stage] ?? 20);
    const pct = Math.max(2, Math.min(100, Math.round(rawPct)));
    const targetVer = String(ust?.latestVersion || upd?.latestVersion || curTag);
    const stageWords: Record<string, string> = {
      checking: 'Checking for updates…',
      starting: `Starting update ${targetVer}…`,
      downloading: `Downloading ${targetVer}…`,
      extracting: `Extracting ${targetVer}…`,
      installing: `Installing ${targetVer}…`,
      restarting: `Installed ${targetVer} · Restarting…`,
      done: `Installed ${targetVer} · Complete`,
    };
    const actionLabel = stage === 'checking'
      ? 'Checking…'
      : (stage === 'restarting' || stage === 'done')
        ? 'Restarting…'
        : `Updating… ${pct}%`;
    return {
      mode: 'busy',
      label: stage === 'checking' ? 'Checking for Updates' : `Updating BuildSlateDE (${targetVer})`,
      desc: String(ust?.message || stageWords[stage] || 'Updating BuildSlateDE…'),
      actionLabel,
      actionVariant: 'busy',
      disabled: true,
      progressPct: pct,
      progressLabel: `${stageWords[stage] || 'Updating…'} (${pct}%)`,
    };
  }

  if (upd && upd.updateAvailable) {
    const latestTag = String(upd.latestVersion || curTag);
    const errMsg = stage === 'error' && (ust?.error || ust?.message);
    return {
      mode: 'install',
      label: `Update Available (${latestTag})`,
      desc: errMsg
        ? `${errMsg} — press Install and Update to retry.`
        : `New release ${latestTag} found (Installed: ${upd.currentVersion || curTag}). Press Install and Update to apply and relogin.`,
      actionLabel: 'Install and Update',
      actionVariant: 'ready',
      disabled: false,
      progressPct: null,
      progressLabel: '',
    };
  }

  let desc = `Installed: ${curTag} · Repository: LocalEClown/BuildSlateOS-rebuild`;
  if (stage === 'error' && (ust?.error || ust?.message)) {
    desc = String(ust.error || ust.message);
  } else if (ust?.message) {
    desc = String(ust.message);
  } else if (upd) {
    desc = `Up to date: ${upd.latestVersion || curTag} (Installed: ${upd.currentVersion || curTag})`;
  }

  return {
    mode: 'check',
    label: 'System Update',
    desc,
    actionLabel: 'Check Updates',
    actionVariant: 'default',
    disabled: false,
    progressPct: null,
    progressLabel: '',
  };
}

export interface UpdateTargetPlanInput {
  appDir: string;
  appDirWritable: boolean;
  systemInstallDirExists: boolean;
  systemSessionExists: boolean;
  isRoot: boolean;
}

export interface UpdateTargetPlan {
  copyToAppDir: boolean;
  runSystemInstaller: boolean;
  systemInstallRequired: boolean;
  needsElevation: boolean;
}

export function resolveUpdateTargetPlan(input: UpdateTargetPlanInput): UpdateTargetPlan {
  const normAppDir = String(input.appDir || '').replace(/\/+$/, '');
  const isOptDir = normAppDir === '/opt/buildslate-de';
  const copyToAppDir = Boolean(input.appDirWritable);
  const hasSystemInstall = Boolean(input.systemInstallDirExists || input.systemSessionExists || isOptDir);
  const systemInstallRequired = !copyToAppDir || isOptDir;
  const runSystemInstaller = systemInstallRequired || hasSystemInstall;
  const needsElevation = !input.isRoot && runSystemInstaller && (!copyToAppDir || hasSystemInstall);
  return {
    copyToAppDir,
    runSystemInstaller,
    systemInstallRequired,
    needsElevation,
  };
}

export interface InputPollScheduleInput {
  connectedPads: number;
  hasPadActivity: boolean;
  withinPadCooldown: boolean;
  windowFocused: boolean;
  kbDownCount: number;
  heldCount: number;
  mouseModeActive: boolean;
  holdScrubbing: boolean;
  oskListenActive: boolean;
  hasActiveHolds: boolean;
  launchedSessionActive: boolean;
}

export type InputPollMode = 'none' | 'idle-pad-timer' | 'raf';

export function decideInputPollSchedule(input: InputPollScheduleInput): InputPollMode {
  const pads = Math.max(0, Number(input.connectedPads) || 0);
  const activeSignals =
    Boolean(input.mouseModeActive)
    || Boolean(input.holdScrubbing)
    || Boolean(input.oskListenActive)
    || Boolean(input.hasActiveHolds)
    || (input.windowFocused && (input.kbDownCount > 0 || input.heldCount > 0));

  if (activeSignals) {
    return 'raf';
  }
  if (pads > 0) {
    if (input.hasPadActivity || input.withinPadCooldown) {
      return 'raf';
    }
    if (input.windowFocused || input.launchedSessionActive) {
      return 'idle-pad-timer';
    }
    return 'idle-pad-timer';
  }
  return 'none';
}

export function sanitizeGlassBlurPx(
  rawBlur: unknown,
  customized: boolean,
  modalOpen: boolean,
): number {
  if (modalOpen) return 0;
  const n = Number(rawBlur);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (!customized && n === 22) return 0;
  return Math.max(0, Math.min(12, Math.round(n)));
}

export function buildBackgroundFilterValue(bg: {
  blur?: unknown;
  brightness?: unknown;
  contrast?: unknown;
} | null | undefined): string {
  const blur = Math.max(0, Math.min(40, Number(bg?.blur ?? 0) || 0));
  const bright = Math.max(20, Math.min(200, Number(bg?.brightness ?? 100) || 100));
  const contrast = Math.max(20, Math.min(200, Number(bg?.contrast ?? 100) || 100));
  if (blur === 0 && bright === 100 && contrast === 100) {
    return 'none';
  }
  return `blur(${blur}px) brightness(${bright}%) contrast(${contrast}%)`;
}

export const GUIDE_OVERLAY_Z_INDEX = 10045;

export interface GuideButtonSlotsInput {
  customized?: boolean;
  configuredGuide?: number;
  hasBtnMode?: boolean;
  conflictingPrimarySlots?: ReadonlyArray<number>;
}

export function resolveGuideButtonSlotSet(input: GuideButtonSlotsInput = {}): number[] {
  const configured = Number.isInteger(input.configuredGuide) ? Number(input.configuredGuide) : 16;
  const slots = new Set<number>();
  if (configured >= 0 && configured < 32) {
    slots.add(configured);
  }
  // Standard W3C/Linux BTN_MODE always maps to slot 16
  slots.add(16);
  // On uncustomized legacy DInput pads lacking BTN_MODE (0x13c), also watch slot 12
  // unless slot 12 is already claimed by a conflicting primary navigation action.
  const conflicts = new Set(input.conflictingPrimarySlots || []);
  if (!input.customized && !input.hasBtnMode && !conflicts.has(12)) {
    slots.add(12);
  }
  return Array.from(slots).sort((a, b) => a - b);
}

export function shouldTriggerGuideOnEvdev(input: {
  code: number;
  value: number;
  mappedSlot: number | null;
  guideSlots: ReadonlyArray<number>;
}): boolean {
  if (input.value !== 1) return false;
  // Kernel BTN_MODE (0x13c) and Consumer Control KEY_HOMEPAGE (0xac = 172) are always Guide/Home
  if (input.code === 0x13c || input.code === 0xac) return true;
  return input.mappedSlot !== null && input.guideSlots.includes(input.mappedSlot);
}

export interface KwinLayerScriptInput {
  launcherPids: ReadonlyArray<number>;
  keepAbove: boolean;
  focus: boolean;
  minimize: boolean;
}

export function buildKwinGuideLayerScript(input: KwinLayerScriptInput): string {
  const lpidsJson = JSON.stringify(Array.from(input.launcherPids || []));
  const ka = input.keepAbove ? 'true' : 'false';
  const foc = input.focus ? 'true' : 'false';
  const minz = input.minimize ? 'true' : 'false';
  return (
    `var lpids = ${lpidsJson};\n`
    + `var ka = ${ka};\n`
    + `var foc = ${foc};\n`
    + `var minz = ${minz};\n`
    + `var wins = workspace.windowList ? workspace.windowList() : workspace.clientList();\n`
    + `var isLauncher = function(w) {\n`
    + `  var cap = String(w.caption || '').toLowerCase();\n`
    + `  var rcls = String(w.resourceClass || '').toLowerCase();\n`
    + `  var rnam = String(w.resourceName || '').toLowerCase();\n`
    + `  var blob = cap + ' ' + rcls + ' ' + rnam;\n`
    + `  if (lpids.indexOf(Number(w.pid || 0)) !== -1) return true;\n`
    + `  return blob.indexOf('buildslatede') !== -1 || blob.indexOf('buildslate-de-shell') !== -1 || blob.indexOf('org.buildslatede') !== -1 || blob.indexOf('couch launcher') !== -1;\n`
    + `};\n`
    + `for (var i = 0; i < wins.length; i++) {\n`
    + `  var w = wins[i];\n`
    + `  if (isLauncher(w)) {\n`
    + `    if (minz) {\n`
    + `      try { w.keepAbove = false; } catch (e) {}\n`
    + `      try { w.fullScreen = false; } catch (e) {}\n`
    + `      try { w.minimized = true; } catch (e) {}\n`
    + `    } else {\n`
    + `      try { w.minimized = false; } catch (e) {}\n`
    + `      if (foc) {\n`
    + `        try { w.fullScreen = true; } catch (e) {}\n`
    + `        try { w.demandsAttention = false; } catch (e) {}\n`
    + `      }\n`
    + `      try { if (ka) { w.keepAbove = false; } w.keepAbove = ka; } catch (e) {}\n`
    + `      if (foc) {\n`
    + `        try { workspace.activeWindow = w; } catch (e) {}\n`
    + `      }\n`
    + `    }\n`
    + `  } else if (ka && foc && !minz) {\n`
    + `    try { if (w.keepAbove) w.keepAbove = false; } catch (e) {}\n`
    + `  }\n`
    + `}\n`
  );
}

export type GuideLayerBackend = 'shell_signal' | 'kwin' | 'kdotool' | 'wlrctl' | 'hyprctl' | 'swaymsg' | 'wmctrl' | 'xdotool';

export interface GuideLayerPlanInput {
  isWayland: boolean;
  compositor?: string;
  hasShellProc?: boolean;
  hasKdotool?: boolean;
  hasQdbus?: boolean;
  hasWlrctl?: boolean;
  hasHyprctl?: boolean;
  hasSwaymsg?: boolean;
  hasWmctrl?: boolean;
  hasXdotool?: boolean;
}

export function planGuideLayerBackends(input: GuideLayerPlanInput): GuideLayerBackend[] {
  const order: GuideLayerBackend[] = [];
  const comp = String(input.compositor || '').toLowerCase();
  // Always signal our native shell host directly (works on labwc, cage, kwin, sway, hyprland, X11)
  if (input.hasShellProc) order.push('shell_signal');

  if (input.isWayland) {
    if (comp.includes('hypr') || input.hasHyprctl) order.push('hyprctl');
    if (comp.includes('sway') || input.hasSwaymsg) order.push('swaymsg');
    if (input.hasWlrctl) order.push('wlrctl');
    if (input.hasKdotool) order.push('kdotool');
    if (input.hasQdbus) order.push('kwin');
    // XWayland fallback runs AFTER native Wayland tools (never short-circuiting them)
    if (input.hasWmctrl) order.push('wmctrl');
    if (input.hasXdotool) order.push('xdotool');
  } else {
    if (input.hasWmctrl) order.push('wmctrl');
    if (input.hasXdotool) order.push('xdotool');
    if (input.hasKdotool) order.push('kdotool');
    if (input.hasQdbus) order.push('kwin');
  }
  return Array.from(new Set(order));
}

export function buildKwinScriptObjectPaths(scriptId: string | number): string[] {
  const clean = String(scriptId ?? '').trim().replace(/^\/+/, '');
  if (!/^\d+$/.test(clean)) return [];
  // KDE Plasma 6 / KWin 6 moved script objects to /Scripting/Script<id>; Plasma 5 used /<id>
  return [`/Scripting/Script${clean}`, `/${clean}`];
}

export function sortEvdevEventPaths(paths: ReadonlyArray<string>, limit = 128): string[] {
  const list = Array.from(paths || []).filter((p) => typeof p === 'string' && p.length > 0);
  list.sort((a, b) => {
    const ma = a.match(/(\d+)$/);
    const mb = b.match(/(\d+)$/);
    if (ma && mb) {
      const na = parseInt(ma[1], 10);
      const nb = parseInt(mb[1], 10);
      if (na !== nb) return na - nb;
    }
    return a.localeCompare(b);
  });
  return list.slice(0, Math.max(1, limit));
}

export function evaluateGlobalGuideKeyShortcut(
  heldKeys: ReadonlySet<number>,
  code: number,
  value: number,
): boolean {
  if (value !== 1) return false;
  // Consumer Control Home/Guide keys always open Guide
  if (code === 172 /* KEY_HOMEPAGE */ || code === 362 /* KEY_GUIDE */) {
    return true;
  }
  const hasSuper = heldKeys.has(125 /* KEY_LEFTMETA */) || heldKeys.has(126 /* KEY_RIGHTMETA */);
  const hasAlt = heldKeys.has(56 /* KEY_LEFTALT */) || heldKeys.has(100 /* KEY_RIGHTALT */);
  // Super + G (KEY_G = 34)
  if (code === 34 && hasSuper) return true;
  // Alt + Home (KEY_HOME = 102)
  if (code === 102 && hasAlt) return true;
  return false;
}

export type NativeOverlayBackend =
  | 'gtk4-layer-shell'
  | 'gtk3-layer-shell'
  | 'gtk3-x11'
  | 'gtk4-window'
  | 'qt6-overlay'
  | 'none';

export interface NativeOverlayCapabilities {
  isWayland: boolean;
  hasGtk4: boolean;
  hasGtk4LayerShell: boolean;
  hasGtk3: boolean;
  hasGtk3LayerShell: boolean;
  hasQt6: boolean;
}

export function selectNativeOverlayBackend(caps: NativeOverlayCapabilities): NativeOverlayBackend {
  if (caps.isWayland) {
    if (caps.hasGtk4 && caps.hasGtk4LayerShell) return 'gtk4-layer-shell';
    if (caps.hasGtk3 && caps.hasGtk3LayerShell) return 'gtk3-layer-shell';
    if (caps.hasQt6) return 'qt6-overlay';
    if (caps.hasGtk4) return 'gtk4-window';
    if (caps.hasGtk3) return 'gtk3-x11';
    return 'none';
  }
  // X11: GTK3 supports native RGBA visual + input_shape_combine_region click-through + keep_above
  if (caps.hasGtk3) return 'gtk3-x11';
  if (caps.hasQt6) return 'qt6-overlay';
  if (caps.hasGtk4) return 'gtk4-window';
  return 'none';
}

export function formatNativePerfOverlayChips(telemetry: {
  fps?: number | null;
  frametimeMs?: number | null;
  cpuPct?: number | null;
  gpuPct?: number | null;
  gpuTempC?: number | null;
  cpuTempC?: number | null;
  ramUsedGb?: number | null;
  ramTotalGb?: number | null;
  hudLevel?: string;
}): Array<{ label: string; value: string; accent?: boolean }> {
  const lvl = String(telemetry.hudLevel || 'compact').toLowerCase();
  const fpsVal = typeof telemetry.fps === 'number' && Number.isFinite(telemetry.fps) && telemetry.fps > 0
    ? Math.round(telemetry.fps)
    : null;
  const ftVal = typeof telemetry.frametimeMs === 'number' && Number.isFinite(telemetry.frametimeMs) && telemetry.frametimeMs > 0
    ? telemetry.frametimeMs.toFixed(1)
    : (fpsVal ? (1000 / fpsVal).toFixed(1) : null);
  const cpu = `${Math.round(Number(telemetry.cpuPct || 0))}%`;
  const gpu = `${Math.round(Number(telemetry.gpuPct || 0))}%`;
  const tempRaw = Number(telemetry.gpuTempC || telemetry.cpuTempC || 0);
  const temp = tempRaw > 0 ? `${Math.round(tempRaw)}°C` : null;
  const ramUsed = Number(telemetry.ramUsedGb || 0);
  const ramTotal = Number(telemetry.ramTotalGb || 0);
  const ram = ramTotal > 0 ? `${ramUsed.toFixed(1)}/${ramTotal.toFixed(0)}G` : `${ramUsed.toFixed(1)}G`;

  const chips: Array<{ label: string; value: string; accent?: boolean }> = [];
  if (lvl === 'fps' || lvl === 'minimal') {
    if (fpsVal !== null) {
      chips.push({ label: 'FPS', value: String(fpsVal), accent: true });
    } else {
      chips.push({ label: 'GPU', value: gpu, accent: true });
      chips.push({ label: 'CPU', value: cpu });
    }
    return chips;
  }
  if (fpsVal !== null) chips.push({ label: 'FPS', value: String(fpsVal), accent: true });
  if (lvl === 'detailed' && ftVal !== null) chips.push({ label: 'FT', value: `${ftVal}ms` });
  chips.push({ label: 'GPU', value: gpu, accent: fpsVal === null });
  chips.push({ label: 'CPU', value: cpu });
  if (temp) chips.push({ label: 'TEMP', value: temp });
  if (lvl === 'detailed') chips.push({ label: 'RAM', value: ram });
  return chips;
}


