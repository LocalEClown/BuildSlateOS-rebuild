# BuildSlateOS (BuildSlateDE) — Architecture & Source of Truth

> **Read this file first in every chat.** Trust only the files in this repository — ignore assumptions from earlier chats.
>
> - **Current version in files**: `v0.7.39`
> - **GitHub repository**: `LocalEClown/BuildSlateOS-rebuild`
> - **Target machine**: HP ProDesk mini PC (Intel i5, 12 GB RAM, Intel integrated graphics) connected to a projector
> - **Operating system**: Fedora KDE (Wayland, KWin)
> - **Primary input**: Gaming controller from the couch (no terminal workflow for the user)

---

## 1. How BuildSlateOS Starts and What Runs

When you choose **BuildSlateDE (Wayland)** at the SDDM login screen on Fedora KDE, the pieces start in this order:

```
SDDM Login Screen
  │  reads /usr/share/wayland-sessions/buildslate-de.desktop
  ▼
buildslate-de-session  (/usr/local/bin/buildslate-de-session --wayland)
  │  sets desktop env vars, reads ~/.config/buildslate-de/de-session.conf,
  │  ensures a D-Bus user session, and picks a compositor:
  │  preferred -> kwin_wayland -> labwc -> cage -> gamescope
  ▼
kwin_wayland  (with --xwayland --exit-with-session=/usr/local/bin/buildslate-de-inner)
  │  starts the Wayland display compositor; once live, runs:
  ▼
buildslate-de-inner  (/usr/local/bin/buildslate-de-inner)
  │  waits up to 3 seconds for the Wayland socket (wayland-0 / wayland-1),
  │  exports display variables to systemd --user and D-Bus,
  │  starts background desktop helpers, then launches:
  ▼
launcher.py --session  (Local HTTP server + API on http://127.0.0.1:8777)
  ├── Scans games/apps (Steam, Flatpak, Heroic, GOG, Epic, Amazon, ES-DE)
  ├── Runs background controller watcher (/dev/input/event* and /dev/input/js*)
  ├── Spawns buildslate-de-shell.py   (Full-screen borderless shell window)
  └── Spawns buildslate-de-overlay.py (Always-on-top Performance HUD / Guide overlay)
```

### Plain-Language Role of Each Piece

1. **SDDM Session Files**
   - Wayland entry: `/usr/share/wayland-sessions/buildslate-de.desktop` (runs `/usr/local/bin/buildslate-de-session --wayland`).
   - X11 fallback entry: `/usr/share/xsessions/buildslate-de-x11.desktop` (runs `/usr/local/bin/buildslate-de-session --x11`; only installed by `install-de.sh` if Xorg is present on the PC).
2. **`buildslate-de-session`** (installed from `buildslate-de/session/buildslate-de-session` to `/usr/local/bin/buildslate-de-session`)
   - Sets session environment variables (`XDG_CURRENT_DESKTOP=BuildSlateDE`, `XDG_SESSION_DESKTOP=buildslate-de`, `BUILDSLATE_DE_SESSION=1`, and `WEBKIT_DISABLE_DMABUF_RENDERER=1` unless opted out).
   - Reads `~/.config/buildslate-de/de-session.conf` for preferred compositor (`compositor=`), shell (`shell=`), and Gamescope resolution/Hz/HDR.
   - Locates `APP_DIR` by checking `BUILDSLATE_DE_HOME`, `COUCH_DE_HOME`, `/opt/buildslate-de`, `/opt/couch-de`, `~/.local/share/buildslate-de`, or the script's parent folder.
   - Starts `kwin_wayland` (default first choice in `auto` mode) with `--xwayland --exit-with-session=/usr/local/bin/buildslate-de-inner`. If a compositor exits prematurely (under 10 seconds with error, or under 5 seconds), it automatically fails over to the next installed compositor (`labwc`, `cage`, `gamescope`).
   - In X11 mode (`--x11`), starts `openbox` (or `kwin_x11` / `xfwm4`) and then runs `buildslate-de-inner`.
3. **`kwin_wayland`**
   - Fedora KDE's Wayland compositor. Displays all windows (the BuildSlateDE shell, launched games, apps, and XWayland apps). Because it is launched with `--exit-with-session`, KWin exits when `buildslate-de-inner` exits.
4. **`buildslate-de-inner`** (installed from `buildslate-de/session/buildslate-de-inner` to `/usr/local/bin/buildslate-de-inner`)
   - Runs *inside* the live Wayland/X11 session.
   - Waits up to 3 seconds for `$XDG_RUNTIME_DIR/wayland-*`, then exports `DISPLAY`, `WAYLAND_DISPLAY`, `XDG_CURRENT_DESKTOP`, etc. into `dbus-update-activation-environment` and `systemctl --user import-environment`.
   - Starts background helpers (only if installed and not already running):
     - **Audio services**: `pipewire.socket`, `pipewire-pulse.socket`, `wireplumber.service` (via `systemctl --user start --no-block`).
     - **Desktop portals**: restarts `xdg-desktop-portal.service` (non-blocking).
     - **Polkit authentication agent**: first found among `polkit-kde-authentication-agent-1`, `lxqt-policykit-agent`, `polkit-gnome-authentication-agent-1`, `polkit-mate-authentication-agent-1` (shows graphical password prompts for admin tasks).
     - **`udiskie --smart-tray --automount`**: automatic USB drive mounting.
     - **`ydotoold`**: input injection helper daemon (fallback for virtual mouse/keys when `/dev/uinput` is not used directly).
   - Runs `python3 "$APP_DIR/launcher.py" --session` and appends stdout/stderr to `~/.config/buildslate-de/session.log`.
   - **Post-update startup watchdog**: If `~/.local/state/buildslate-de/pending-update` exists (written after an update) and `${APP_DIR}.prev/launcher.py` exists, `buildslate-de-inner` watches `launcher.py` for 15 seconds (polling `http://127.0.0.1:8777..8780/api/desktop/boot-health`). If `launcher.py` exits early or does not report healthy within 15 seconds, it clears the marker and opens `buildslate-de-recovery.py` with a controller-friendly **"Start Previous Version"** prompt (`UNSURE:` on live ProDesk until tested).
5. **`launcher.py` on port `8777`** (`buildslate-de/launcher.py`, installed to `/opt/buildslate-de/launcher.py`)
   - Starts a local `ThreadingHTTPServer` on `127.0.0.1:8777` (scans ports `8777`–`8791` if `8777` is busy).
   - Generates a fresh random per-session secret token (`secrets.token_urlsafe(32)`) on startup, writes it owner-only (`0600`) to `$XDG_RUNTIME_DIR/buildslate-de/session.token` (cleaned up on exit), and passes it **only** to `buildslate-de-shell.py` and `buildslate-de-overlay.py` (never exported into `launcher.py`'s global environment so launched games/apps never inherit it).
   - Serves the web UI (`index.html`, `styles.css`, `js/*.js`) and exposes all `/api/*` endpoints behind per-session token verification (`X-BuildSlate-Token`, returning HTTP `401` `"Missing session token"` if absent or invalid).
   - Runs a background controller thread (`_start_select_exit_watcher`) that reads Linux `/dev/input/event*` and `/dev/input/js*` devices for Guide button toggling, Hold-Select exit, Back-Paddle Mouse Mode, and per-app virtual input bridge.
   - Optionally starts Steam silently in the background (`steam_autostart`, default on) and warms up Flathub/storefront caches.
6. **`buildslate-de-shell.py`** (`buildslate-de/session/buildslate-de-shell.py`)
   - Borderless fullscreen native shell window launched via a single-use `/auth/launch?nonce=...` URL (sets an `HttpOnly; SameSite=Strict` session cookie for media/script tags) while injecting the per-session token at document-start into `js/session-auth.js` and popping `BUILDSLATE_DE_API_TOKEN` from its own environment.
   - Probes and prefers: **GTK4 + WebKit 6.0** → **GTK3 + WebKit2 4.1/4.0** → **PyQt6 WebEngine**.
   - If native shell hosts fail or are unavailable, `launcher.py` falls back to **Chromium `--kiosk`** (`--class=buildslate-de-shell`) or **Firefox `--kiosk`** using the single-use `/auth/launch?nonce=...` URL.
   - Listens for `SIGUSR1` (raise/fullscreen) and `SIGUSR2` (minimize/hide) from `launcher.py`.
7. **`buildslate-de-overlay.py`** (`buildslate-de/session/buildslate-de-overlay.py`)
   - Separate always-on-top overlay process spawned by `launcher.py` (receiving the per-session token privately, popping it from its environment, sending `X-BuildSlate-Token` on HUD polling, and authenticating its Guide WebView via a minted single-use nonce + document-start token injection).
   - **Important**: Wayland layer-shell overlay mode works **only if `gtk4-layer-shell` or `gtk-layer-shell` is installed** (`UNSURE:` — not yet confirmed on the HP ProDesk). Without layer-shell, it falls back to a standard Qt6/GTK window (HUD/OSD only, no transparent Guide layer) or `none`.

---

## 2. Exact Storage Paths (Settings, Library Data, Logs, Tokens, System Files)

### System-Wide Installed Files (created by `install-de.sh` as root)

| Path | Purpose |
| --- | --- |
| `/opt/buildslate-de/` | Installed BuildSlateDE runtime (`launcher.py`, `install-de.sh`, `install.py`, `index.html`, `styles.css`, `icon.svg`, `SETUP.txt`, `js/*.js`, `session/*`) |
| `/opt/buildslate-de.prev/` | Previous system-install backup saved automatically before an update/reinstall (swapped back by `install-de.sh --rollback` or the in-app Roll Back button) |
| `/usr/local/bin/buildslate-de-session` | Session entrypoint script launched by SDDM (placed here for Fedora SELinux `bin_t` compatibility) |
| `/usr/local/bin/buildslate-de-inner` | Inner session script launched inside the compositor (includes 15-second post-update startup watchdog) |
| `/usr/local/bin/buildslate-de-recovery.py` | Standalone controller-friendly recovery prompt shown if an update fails to start within 15 seconds |
| `/usr/share/wayland-sessions/buildslate-de.desktop` | SDDM/GDM Wayland login menu entry |
| `/usr/share/xsessions/buildslate-de-x11.desktop` | SDDM/GDM X11 fallback login entry (only created if Xorg is installed) |
| `/usr/share/xdg-desktop-portal/buildslate-de-portals.conf` | XDG desktop portal backend preferences for `BuildSlateDE` |
| `/etc/sddm.conf.d/50-buildslate-de.conf` | Optional SDDM auto-login config (only created if `install-de.sh --autologin=<user>` was run) |
| `/opt/buildslate-input/` | Standalone `buildslate-input` controller input service modules, SDL GameControllerDB subset, graphical installer (`install-gui.py`), and `PROTOCOL.md` |
| `/usr/local/bin/buildslate-input` | Executable entrypoint for the `buildslate-input` systemd user service |
| `/etc/udev/rules.d/70-buildslate-input.rules` | Fedora `uaccess` + `input` group udev rules for `/dev/uinput` and controller/Guide-companion `event*` nodes |
| `/etc/modules-load.d/uinput.conf` | Ensures the Linux `uinput` kernel module loads automatically at boot |

### User App-Mode Install, Watchdog State & Local Tools

| Path | Purpose |
| --- | --- |
| `~/.config/systemd/user/buildslate-input.service` | `systemd --user` service for `buildslate-input` (`Type=notify`, `Restart=always`, `WatchdogSec=5`, auto-started at login) |
| `$XDG_RUNTIME_DIR/buildslate-de/input.sock` | Owner-only (`0600`) Unix domain socket exposing `buildslate-input` NDJSON controller events & ownership commands (see `/buildslate-input/PROTOCOL.md`) |
| `~/.local/share/buildslate-de/` | User-mode install copy created by `Install Launcher` / `launcher.py --install` |
| `~/.local/share/buildslate-de.prev/` | Previous app-mode install backup saved automatically before an update/reinstall (excludes/preserves `steamcmd/`) |
| `~/.local/share/buildslate-de/session/buildslate-de-app-runner` | App-mode safe launcher wrapper with 15-second post-update watchdog and recovery prompt |
| `~/.local/share/buildslate-de/steamcmd/` | Optional downloaded SteamCMD tool and its `config/config.vdf` (never overwritten or moved by updates/rollbacks) |
| `~/.local/state/buildslate-de/pending-update` | Temporary marker written after an update so the 15-second startup watchdog only arms after an update (cleared automatically once the UI boots cleanly; never touches `~/.config/`) |
| `$XDG_RUNTIME_DIR/buildslate-de/session.token` | Per-session random API token + active port (`0700` dir, `0600` file, removed on exit; falls back to `~/.local/state/buildslate-de/session.token` if `$XDG_RUNTIME_DIR` is unavailable). Read only by local session helpers (`buildslate-de-inner`, `buildslate-de-app-runner`, `buildslate-de-overlay.py`, `labwc` Guide bindings). |
| `~/.local/share/applications/buildslate-de.desktop` | Application menu shortcut (app mode; launches `buildslate-de-app-runner`) |
| `~/Desktop/Launcher.desktop` | Desktop shortcut (app mode, if Desktop folder exists) |

### Unified User Settings, Data, Tokens, Backups, Media & Logs (`~/.config/buildslate-de/`)

> **Unified in `v0.7.18` (Step 1)**: Both `launcher.py` (`CONFIG_DIR`) and the session scripts (`CONFIG_ROOT`) now read and write the exact same folder: `~/.config/buildslate-de/` (respecting `$XDG_CONFIG_HOME` if set). On first startup after upgrading from `v0.7.17` or earlier, files are copied (never moved) from `~/.config/custom-launcher/` into `~/.config/buildslate-de/`, and `~/.config/custom-launcher/` is kept untouched as a backup.

| Path | Purpose |
| --- | --- |
| `~/.config/buildslate-de/config.json` | Main settings & library overrides: UI layout/theme, hidden items, custom games & apps, artwork/title/description/type/input-bridge overrides, custom playtime, `music_cache`, `meta_cache`, optional user-entered `steamgriddb_api_key`, storefront sync metadata, `desktop_env.lockPin` (plaintext), `desktop_env.autoSleepMinutes`, and base64 custom splash video/sound. Saved atomically with owner-only `600` permissions, automatic rotating backups, and auto-recovery if corrupted. |
| `~/.config/buildslate-de/backups/` | Automatic rotating backups of `config.json` (`auto-*.json`, newest 5 kept before changes), manual checkpoints (`manual-*.json`, up to 10 via **Save Settings Backup Now**), and `pre-restore-*.json` safety copies saved before any restore (all stored owner-only `600`) |
| `~/.config/buildslate-de/.migrated-from-custom-launcher.json` | One-time copy-migration receipt (prevents re-copying and tracks whether the one-time notice was shown) |
| `~/.config/buildslate-de/de-session.conf` | Compositor, shell renderer, and Gamescope preferences **shared** by both `launcher.py` and `buildslate-de-session` (changes now apply on next login) |
| `~/.config/buildslate-de/input.json` | Settings for standalone `buildslate-input` (mouse mode, cursor speed, deadzone, hold times, chords, grab policy; owner-only `600`) |
| `~/.config/buildslate-de/input-mappings/<vid>_<pid>.json` | Saved per-controller SDL/evdev button & axis mappings keyed by Vendor and Product ID (owner-only `600`) |
| `~/.config/buildslate-de/launcher.log` | Backend log file written by `launcher.py` |
| `~/.config/buildslate-de/session.log` | Session startup + `launcher.py` stdout/stderr log (rotated to `session.log.old` when over 256 KB) |
| `~/.config/buildslate-de/labwc/rc.xml` | Auto-generated `labwc` compositor keybind config (only used if running `labwc`; Guide bindings authenticate with `session.token`) |
| `~/.config/buildslate-de/next-session` | Written by `launcher.py` on Switch Desktop (`plasma`, etc.); not currently read by SDDM |
| `~/.config/buildslate-de/gog_auth.json` | GOG OAuth token file (written atomically with owner-only `600` permissions) |
| `~/.config/buildslate-de/gog_library.json` | Cached GOG game library |
| `~/.config/buildslate-de/epic_auth.json` | Epic Games OAuth token file (written atomically with owner-only `600` permissions) |
| `~/.config/buildslate-de/epic_library.json` | Cached Epic Games library |
| `~/.config/buildslate-de/media/` | Saved local artwork, grids, heroes, logos, and videos |
| `~/.config/buildslate-de/fonts/` | Custom uploaded fonts |
| `~/.config/buildslate-de/sounds/` | Custom UI sound effects and theme audio |
| `~/.config/buildslate-de/browser-profile/` | Chromium/Firefox user data directory when used as the fallback shell host |
| `~/.config/buildslate-de/webapp-profile/` | Chromium profile for built-in web apps (YouTube TV, Twitch, etc.) |
| `~/.config/buildslate-de/cloud-profile-<slug>/` | Chromium profiles for cloud gaming services (e.g., Amazon Luna, Xbox Cloud) |
| `~/.config/buildslate-de/cloud-gamepad-ext/` | Generated Chromium extension (`manifest.json`) for cloud-streaming gamepad support |
| `~/.config/buildslate-de/oauth-profile-<store>/` | Chromium profile used during GOG/Epic/Amazon sign-in flows |

### Legacy Settings Backup Folder (Read-Only / Untouched After Migration)

| Path | Purpose |
| --- | --- |
| `~/.config/custom-launcher/` | Kept untouched as a backup after one-time copy migration into `~/.config/buildslate-de/` (also guarantees clean rollback to `v0.7.17` or earlier) |

### Browser `localStorage` Cache (Inside Shell WebView / Browser Profile)

- `buildslate-de-ui-v013` (plus legacy fallback reads of `buildslate-de-ui-v012` and `buildslate-de-ui-v011`): cached copy of UI settings in `buildslate-de/js/app.js`.
- `couch_last_greeting`: last splash greeting shown.
- Item/theme caches (`ITEM_CACHE_KEY` in `app.js`, `THEME_CACHE_KEY` in `audio.js`).

### External Third-Party Paths Read by `launcher.py` (Read-Only / Sync)

- Steam libraries & `shortcuts.vdf` (e.g., `~/.local/share/Steam`, `~/.steam/steam`, Flatpak Steam)
- Heroic Games Launcher (`~/.config/heroic/...` and `~/.var/app/com.heroicgameslauncher.hgl/config/heroic/...`)
- Legendary (`~/.config/legendary/user.json`, `installed.json`) and Nile (Amazon Games)

---

## 3. What Is Real Today vs. `PLACEHOLDER:`

### Real Today (Verified in Current Files)

- **SDDM Wayland/X11 session & compositor launch**: Real (`buildslate-de-session` + `kwin_wayland` / `labwc` / `cage` / `gamescope` / X11 fallback).
- **Local HTTP API & Web Shell**: Real (`launcher.py` on `127.0.0.1:8777`, hosted by `buildslate-de-shell.py` or Chromium/Firefox kiosk).
- **Game & App Library Scanning & Launching**: Real for Steam, non-Steam shortcuts, Flatpak apps, ES-DE/emulators, Wine/umu-launcher `.exe`, GOG/Epic/Amazon via Heroic/Legendary/Nile, and web/cloud apps.
- **Audio Output Switching, Master Volume & Per-App Streams**: Real via PipeWire/PulseAudio (`pactl` / `wpctl`) — *except* per-device volume readout (see `PLACEHOLDER:` below).
- **Wi-Fi & Ethernet**: Real via `nmcli` and `hostname -I` (errors on toggle/disconnect are currently discarded).
- **Bluetooth**: Real via `bluetoothctl` (power, list, info, connect/disconnect).
- **Storage Drives**: Real listing via `lsblk` + `os.statvfs`, eject/unmount via `udisksctl` (`UNSURE:` error reporting quality in UI).
- **CPU, RAM & Temperature Telemetry**: Real from `/proc/stat`, `/proc/meminfo`, `/sys/class/hwmon`, and `/sys/class/drm`.
- **Standalone Controller Input Service (`buildslate-input`)**: Real — pure-Python `systemd --user` daemon reading Linux `evdev` + Bluetooth HID Consumer-Control Guide devices with instant `udev` netlink hotplug, SDL GameControllerDB + per-VID:PID saved mappings, owner-only Unix socket NDJSON protocol (`PROTOCOL.md`), `/dev/uinput` mouse/scroll mode (hold/toggle/modifier with drag & Select-modifier cancellation), fail-safe `EVIOCGRAB` ownership (`launcher`/`guide_bar`/`game` with disconnect auto-release, 15s lease, 5s systemd watchdog, and `LB+RB+Select+Start` emergency ungrab), graphical Polkit installer, and one-click Settings Self-Check. `launcher.py` yields controller reading to `buildslate-input` when connected and falls back safely to its built-in reader if `buildslate-input` is stopped or uninstalled. (`UNSURE:` live HP ProDesk verification pending for specific Bluetooth Consumer-Control keycodes on 8BitDo DInput mode and Steam `localconfig.vdf` behavior while Steam is running.)
- **Wayland Layer-Shell Overlay (`buildslate-de-overlay.py`)**: Works **only if `gtk4-layer-shell` or `gtk-layer-shell` is installed** (`UNSURE:` — not yet confirmed on the HP ProDesk). Without layer-shell, it falls back to a regular Qt6/GTK window (HUD/OSD only, no transparent Guide layer) or `none`.
- **In-App GitHub Release Checker, SHA-256 Verified Updater & Rollback**: Real — checks `LocalEClown/BuildSlateOS-rebuild` releases, downloads `.tar.gz`, verifies the release's `.sha256` checksum before running the installer as root (mismatch aborts and deletes the downloaded archive; missing checksum warns with the archive SHA-256 fingerprint and refuses by default unless explicitly confirmed), backs up the previous installed version to `.prev` (`/opt/buildslate-de.prev` for system DE installs, `~/.local/share/buildslate-de.prev` for app-mode installs), and provides an in-app controller-confirmed **Roll Back to Previous Version** button plus a 15-second post-update startup watchdog (`buildslate-de-recovery.py`). Settings in `~/.config/` are never touched. (`UNSURE:` Polkit elevation, watchdog trigger, and full live swap are not yet tested on the real ProDesk.)
- **Local API Token Auth & Secret File Permissions**: Real — every session generates a random token passed only to trusted shell/overlay/helper processes; unauthenticated `/api/*` calls receive HTTP `401` `"Missing session token"`; `gog_auth.json`, `epic_auth.json`, `config.json`, `backups/*.json`, `~/.config/legendary/user.json`, runtime `session.token`, and any legacy `gog_auth.json`/`epic_auth.json` are hardened to owner-only `0600` on startup and on every write; and SteamGridDB uses only an optional user-supplied key in Settings (working gracefully without one).

### `PLACEHOLDER:` Today (Not Real or Only Partially Fake)

| Feature | Current Reality (`PLACEHOLDER:`) |
| --- | --- |
| **Lock Screen** | `PLACEHOLDER:` — Only draws a web overlay inside the shell and checks a plaintext PIN in `config.json` via `/api/desktop/unlock`. `_perform_power_action("lock")` simply returns `(True, "Session locked")` and does **not** lock the Linux/KDE session. |
| **SDDM Auto-Login Toggle** | `PLACEHOLDER:` — `launcher.py` checks if `/etc/sddm.conf.d/50-buildslate-de.conf` exists and displays that state, and the UI posts `{ autologinEnabled }` to `/api/desktop/session-config`, but the backend completely ignores that field and never creates or removes the SDDM file. |
| **Auto-Sleep Timer** | `PLACEHOLDER:` — Saves `desktop_env.autoSleepMinutes` into `config.json`, but nothing monitors system idle time or triggers suspend. |
| **Fallback Display List** | `PLACEHOLDER:` — `_desktop_list_displays()` only queries `wlr-randr` and `xrandr` (never `kscreen-doctor`). When neither returns outputs (common on KWin Wayland), it fabricates a fake `"Primary Display"` (`Display-1`, `1920x1080`, `60/120/144 Hz`). Applying changes also only runs `wlr-randr` or `xrandr`. |
| **FPS Reading (and Intel GPU %)** | `PLACEHOLDER:` — `_system_performance()` always returns `"fps": None` and `"frametimeMs": None` (no live FPS source). For Intel integrated graphics (`i915`/`xe`), GPU % is an **estimate** computed from `gt_cur_freq_mhz / gt_max_freq_mhz`, not a true GPU load counter. |
| **Alerts / Notifications List** | `PLACEHOLDER:` — Stored only in an in-memory Python list (`_DE_NOTIFICATIONS`) seeded with one boot item (`"BuildSlateDE 0.7.19 Ready"`) plus internal calls. Does **not** register on D-Bus as `org.freedesktop.Notifications`, so real Linux/app notifications never appear there. |
| **Audio Device Volume (`75`)** | `PLACEHOLDER:` — `_desktop_audio_devices()` lists real PipeWire sinks/sources via `pactl -f json`, but hardcodes `"volume": 75` for every sink and source instead of reading their real volume levels. |
| **Brightness Slider (on Desktop/Projector)** | `PLACEHOLDER:` (on non-backlight setups) — Keeps an in-memory default of `85` (`_QUICK_TOGGLE_FLAGS["brightness"]`) and calls `brightnessctl` if installed, without checking whether a real backlight or DDC/CI display exists on the ProDesk + projector. |

---

## 4. Known Problems (Verified from Current Files)

### Tracked Priority Problems

1. **~~Two Different Config Folders for `de-session.conf` (Split-Brain Bug)~~ — FIXED in `v0.7.18` (Step 1)**
   - Both `launcher.py` and `buildslate-de-session` now use `~/.config/buildslate-de/de-session.conf`. Changing **Wayland / X11 Compositor** or **Desktop Shell Renderer** now applies on next login.
2. **`WEBKIT_DISABLE_DMABUF_RENDERER` Conflict**
   - `buildslate-de-session` and `buildslate-de-inner` export `WEBKIT_DISABLE_DMABUF_RENDERER=1` by default to avoid crashes/blank screens.
   - However, `buildslate-de-shell.py` (`main()`) immediately deletes `WEBKIT_DISABLE_DMABUF_RENDERER` from `os.environ` unless `--disable-dmabuf` or `COUCH_DE_WEBKIT_NO_DMABUF=1` is passed.
   - In addition, if WebKit crashes early and `buildslate-de-shell.py` exits with code `43` (requesting a `--disable-dmabuf` retry), `launcher.py` does not retry with `--disable-dmabuf` — it simply fails over to the next browser candidate.
3. **XDG Portal Config Uses `wlr` Instead of `kde`**
   - `buildslate-de/session/buildslate-de-portals.conf` sets `default=gtk;wlr` and `Screenshot`/`ScreenCast=wlr;gtk`.
   - On Fedora KDE running `kwin_wayland`, `kde` should be preferred so screenshots, screen capture, and file pickers integrate properly with KWin.
4. **Power Actions Kill `launcher.py` Before the Session Actually Ends**
   - In `_perform_power_action()`: `logout` and `switch_session` immediately kill the shell browser, fire `loginctl terminate-session` in the background without checking if it succeeded, shut down the local HTTP server, and call `os._exit(0)`.
   - `reboot`, `shutdown`, `suspend`, and `hibernate` launch `systemctl`/`loginctl` detached and immediately return `ok: True` to the UI without waiting for systemd-logind or checking for inhibitor locks/errors.
5. **~~Select-Hold Timer Fires During Modifier Mouse Mode~~ — FIXED in `v0.7.20` (Step 3A)**
   - Both standalone `buildslate-input` (`actions.py` + `uinput_mouse.py`) and `launcher.py`'s fallback watcher now cancel the Select-hold-to-close timer immediately when Select acts as the mouse modifier.
6. **~~Force Quit Sends `SIGKILL` After Only `0.35` Seconds~~ — FIXED in `v0.7.39` (Step 4A-1)**
   - Non-Steam apps now run inside transient `buildslate-app-<slug>-<short>.scope` systemd user scopes (with safe direct `Popen` fallback). Guide bar (**Tasks**), Card Menu, and Hold-Select all share `close_or_kill_item()`: gentle **Close** waits up to **5.0 seconds** before timing out (never auto-killing), and **Force Quit** immediately kills the scope / Flatpak / matched Steam game PIDs (never Steam client).
7. **~~Missing udev Rule for `/dev/uinput`~~ — FIXED in `v0.7.20` (Step 3A)**
   - `buildslate-input/udev/70-buildslate-input.rules` (installed via graphical Polkit wizard or `install-de.sh`) grants `TAG+="uaccess"` and `GROUP="input", MODE="0660"` for `/dev/uinput` and controller/Guide-companion `event*` nodes, and `/etc/modules-load.d/uinput.conf` ensures `uinput` loads at boot.

### Other Noticed Problems (Recorded for Later Steps — Do Not Fix Out of Scope)

- **~~Hardcoded SteamGridDB API key~~ — FIXED in `v0.7.19` (Step 2)**: Removed `SGDB_DEFAULT_KEY` from `buildslate-de/launcher.py`; added optional personal key entry in Settings → Libraries.
- **~~Unauthenticated local HTTP API~~ — FIXED in `v0.7.19` (Step 2)**: Added random per-session token auth (`X-BuildSlate-Token` + single-use `/auth/launch` cookie handoff) across shell, overlay, guide bar, and startup watchdogs.
- **~~No updater SHA-256 verification yet~~ — FIXED in `v0.7.19` (Step 2)**: Updater verifies `.sha256` before root installation (aborting on mismatch, refusing by default with confirmation prompt when missing), and GitHub Actions + release packaging generate `.sha256` files.
- **Large custom splash media stored as base64 in `config.json`**: `splashVideoData` and `splashSoundData` live inside UI config JSON instead of separate files on disk.
- **Idle CPU/GPU overhead**: `launcher.py` runs a 450 ms KWin focus polling check (`last_focus_chk >= 0.45`) and scans `/dev/input` repeatedly; the web UI polls gamepads continuously even when idle or hidden behind a game.
- **Root `install.sh` legacy path**: `/install.sh` at the repo root still checks for `couch-launcher/install-de.sh` and `couch-launcher/launcher.py` instead of `buildslate-de/`.
- **Discarded system command errors**: Several `subprocess.run` calls (`nmcli`, `systemctl`, `loginctl`, `udisksctl`, `wlr-randr`, `brightnessctl`) ignore non-zero return codes instead of showing clear error messages in the app.

---

## 5. Rules for Every Future Chat

1. **Read `ARCHITECTURE.md` first** and trust only the files in the repository.
2. **Preview files are off-limits**: `server.ts` and `src/` are AI Studio preview-only. Do **not** edit them unless explicitly asked.
3. **Work in small steps**: Do only the requested step/goal. If you notice other problems, list them at the end of your reply without fixing them.
4. **Plan first, wait for OK**: Before writing code, give a plain-language plan covering which files will change or be created, what could break, and how to undo it. Wait for approval.
5. **Never fake system features**: Mark unverified facts `UNSURE:` and non-real features `PLACEHOLDER:`. If a real system action fails, show a clear error message in the app instead of pretending it worked.
6. **Keep the current version working**: Every new behavior needs a safe fallback so the ProDesk is never left unusable.
7. **Zero terminal required for the user**: Everything the user needs to run, configure, check, install, or undo must have a graphical or in-app way to do it (controller-friendly from the couch).
8. **Version bump & release tarball on code steps**: Starting with Step 0B onward (every step that changes code), bump the version number consistently and rebuild the Linux release tarball (`buildslate-de-v<version>-linux.tar.gz`) after completing the step.
9. **Test checklist & doc update on every change**: Finish every change with a numbered test checklist the user can run from the couch on the real ProDesk (stating exactly what they should see at each step), and update `ARCHITECTURE.md` (including the Changelog below).

---

## 6. Changelog

### `v0.7.39` — Step 4A-1: Transient App Scopes, Unified Close / Force Quit, Honest Crash Banner & Red Running Dots
- **Transient systemd scopes for non-Steam apps**:
  - `buildslate-de/launcher.py` (`build_scope_unit_name`, `wrap_argv_with_systemd_scope`) launches non-Steam apps inside `systemd-run --user --scope --unit=buildslate-app-<slug>-<short>` with safe fallback to direct `Popen(..., start_new_session=True)` when `systemd-run` is unavailable or fails immediately.
  - Steam client is never wrapped in a killable `buildslate-app-*` scope. `_is_steam_client_pid()` and `_scope_kill_unit()` prevent killing Steam client or any non-`buildslate-app-` scope.
- **Unified `close_or_kill_item()` (`POST /api/close-item`)**:
  - Separates gentle **Close** (`force=False`: marks `close_requested=True`, sends window close + `SIGTERM`, waits up to **5.0s**, never auto-kills) from **Force Quit** (`force=True`: immediately kills scope with `systemctl --user kill --kill-who=all --signal=SIGKILL`, `flatpak kill <appId>`, or matched `SteamAppId` game PIDs only).
  - Wired across all three callers: **Guide bar → Tasks** (`Close` / `Force Quit`), **Card Menu** (`#gd-close-app`, `#gd-force-close`, `#gd-power-btn`), and **Hold-Select** (`exit_focused_launched_target`). `/api/system/terminate`, `/api/exit-running`, and `/api/desktop/windows/action` (`close`) delegate to the same helper.
- **Hold-Select 5-second timeout prompt**:
  - If hold-Select cannot close an app within 5 seconds, `launcher.py` brings the launcher home screen forward, resets input owner to `"launcher"`, stores `_CLOSE_TIMEOUT_PROMPT`, and emits SSE `"close_timeout"`. The centered controller-operable `#close-timeout-modal` focuses **Wait (B)** by default alongside **Force Quit**.
- **Honest crash detection & home-screen banner**:
  - `should_emit_crash_banner()` only emits `"Oops, it seems like this app closed unexpectedly."` (`#app-crash-banner`, dismissible via `POST /api/system/crashes/ack`) when `exit_status_known=True`, `close_requested=False`, the app is not Steam, and return code is non-zero / fatal signal.
  - **What we can and cannot detect**:
    - *Can detect*: Attached non-Steam apps/games (and `flatpak run` when it stays attached) exiting with a verified non-zero code or fatal signal while `close_requested=False`.
    - *Cannot detect (no crash banner shown)*: Steam games (launched detached via `steam -applaunch`), `flatpak ps` disappearances or detached wrappers (`gtk-launch`/`xdg-open` returning `0`), and a second web app launched into an existing shared Chromium profile.
- **Red running dots**:
  - Added `10px` red circles (`.running-dot`, `#ef4444` with subtle dark ring) in the top-left corner of `.tile-frame` home cards and `.dk` pinned dock icons driven live by `runningItemIds` in `/api/launch-status`, `/api/system/tasks`, and SSE state frames (shifting `.tile.is-running .badge` slightly right so text never overlaps).
- **Shared Chromium profile warning**:
  - Standard web apps share `~/.config/buildslate-de/webapp-profile` (and cloud apps use `cloud-profile-<slug>`). Closing one of two open web apps sharing a profile shows a plain warning that closing/force-quitting it may close both web apps. The profile is intentionally not split or moved.
- **Preserved Step 3B & unchanged focus code**:
  - `_INPUT_SERVICE_BRIDGE.sync_game_state`, `owner` transitions, stale-owner self-heal, `_prune_dead_active_runs`, and `/api/resume-launcher` Home reset (`reset_home_owner`) remain intact. Existing window focus/switching helpers (`_kwin_run_script`, `_kwin_list_clients`, `_focus_window_by_query`) were left untouched.
- **Deferred Step 4A-2 Notes (`UNSURE:`)**:
  - Replacing `supportInformation`/`wmctrl`/`xdotool` with a permanent KWin 6 script and adding a 5-second freeze pop-up are deferred to Step 4A-2.
  - `UNSURE:` KWin 6 scripts support outbound `callDBus(...)`, but direct Python→KWin inbound method calls are not yet verified on Fedora KDE 6 (candidates to prototype in 4A-2: polling queue via `callDBus` into a small D-Bus service owned by `launcher.py`, one-shot `loadScript` for close/activate commands, or checking Plasma 6 QML D-Bus signals).
- **Release package**: Bumped version to `0.7.39` and built `buildslate-de-v0.7.39-linux.tar.gz` + `.sha256` (kept `v0.7.38` intact for rollback).

### `v0.7.21` — Step 3B: Connect `launcher.py` & Web UI to `buildslate-input` via Event-Driven SSE Stream
- **Event-Driven Input Streaming & Seamless Legacy Fallback**:
  - `buildslate-de/launcher.py` connects to `buildslate-input` over `$XDG_RUNTIME_DIR/buildslate-de/input.sock` and pushes live events to the Web UI via authenticated Server-Sent Events (`GET /api/input/stream?role=launcher|guide`, zero idle traffic except a ~15s heartbeat; `GET /api/input/state` and `/api/gamepad-live` alias preserved).
  - While `buildslate-input` is active, `launcher.py` closes all direct `/dev/input/js*` and gamepad `/dev/input/event*` handles (keeping only a real-keyboard-only watcher for `Super+G` / `Alt+Home` that skips every devnode opened by `buildslate-input` and rejects Bluetooth consumer-control sibling nodes), and `buildslate-de/js/app.js` stops calling `navigator.getGamepads()` and `/api/gamepad-state`, sleeping completely at 0 CPU while idle.
  - On stream close or error (0ms delay), or after ~26s of missed heartbeats as a backup detector, BuildSlateDE switches immediately to the legacy fallback reader without a restart, shows a single non-focus-stealing toast per state change, updates Settings → Controls & Controller Tester inline notices (`Input service: Running` / `Input service: Not running (using fallback)`), and logs timestamped transitions to `launcher.log` and Alerts. Reconnects automatically when the service returns.
- **Global Guide Ownership, Game Lifecycle & Preserved Hold Timings**:
  - `launcher.py` handles the Guide button directly when another app/game is in front (opening the native Guide layer or raising the shell and claiming `"guide_bar"`), routing SSE `action` events strictly to `?role=guide` while the Guide bar is open over a game and returning ownership to `"game"` when it closes.
  - Game launches mark `game_running=true` + `owner="game"`; normal exits, force quits, and dead-PID crashes (pruned every 0.75s) reset `game_running=false` + `owner="launcher"`, and focusing/showing the Home screen always resets ownership to `"launcher"`.
  - `UNSURE:` Steam-launched games that fork detached child processes via the `steam` client may exit or crash without `launcher.py` seeing their true child PID — Steam process lifecycle tracking remains **UNSURE until Step 4A** (the dedicated Steam/game session tracker).
  - Preserved exact hold/repeat timings through the SSE stream via edge `button` (`pressed: true/false`) events: hold-A (`edit`), hold-Y (`move`), hold-B (`1500ms` menu / `2000ms` Tester), Settings tab reorder (`420ms`), OSK hold-repeat (`340ms` / `75ms`), and directional repeat (`320ms` / `92ms`), while removing duplicate Guide debouncing, duplicate mouse-mode state machines, and duplicate Select-hold exit countdowns.
- **Settings Sync, Non-Destructive Map Migration, `/dev/uinput` Cursor Fallback & Stop/Start Toggle**:
  - Syncs back-paddle mode, cursor speed, D-Pad toggle, hold times, and custom maps to `buildslate-input` at startup and on every change.
  - **Custom map storage**: per-controller maps save to `~/.config/buildslate-de/input-mappings/<vid>_<pid>.json` (`0600`), service settings to `~/.config/buildslate-de/input.json`, and legacy/fallback settings stay in `~/.config/buildslate-de/config.json`. On first connect, any customized `ui.gamepad.map` is copied non-destructively into the connected controller's `<vid>_<pid>.json` without deleting the original in `config.json`, notifying the user via toast, log, and Alerts.
  - If `/dev/uinput` permission is missing, `buildslate-input` reports `uinput_available: false`; BuildSlateDE displays a clear one-shot notice and keeps the in-launcher virtual cursor (`#virtual-cursor`) working using `buildslate-input`'s stick/click events.
  - Wired **Controller Tester** (`buildslate-de/js/controllertester.js`) to receive raw button/stick `tester_frame` events from `buildslate-input` at ≤60 Hz **only while open** (`POST /api/input/tester`), saving rebinds/Auto-Map/Reset via `POST /api/input/mapping`.
  - Added **Stop Input Service (Temporary) / Start Input Service** in the Self-Check modal (`systemctl --user stop` only — never `disable`), surfacing verbatim `systemctl` errors on failure.
- **Release package**: Bumped version to `0.7.21` and built `buildslate-de-v0.7.21-linux.tar.gz` + `.sha256` (keeping `v0.7.20` intact for rollback).

### `v0.7.20` — Step 3A: Standalone Controller Input Service (`buildslate-input`), Graphical udev Installer & Settings Self-Check
- **New standalone `buildslate-input` daemon (`/buildslate-input/`)**:
  - Modular pure-Python 3 package (`udev_monitor.py`, `sdl_db.py`, `evdev_reader.py`, `actions.py`, `uinput_mouse.py`, `ownership.py`, `ipc_server.py`, `diagnostics.py`, `daemon.py`) installed as a `systemd --user` service (`Restart=always`, `RestartSec=1`, `WatchdogSec=5`).
  - Instant controller plug/unplug detection via Linux `AF_NETLINK` (`NETLINK_KOBJECT_UEVENT`) with zero 1.5s polling; disconnecting one controller closes only that device.
  - Built-in + system/Steam/user SDL GameControllerDB loader normalizing Xbox, PlayStation, 8BitDo (XInput & DInput), Switch Pro, and generic controllers into uniform action names, saving mappings per VID:PID in `~/.config/buildslate-de/input-mappings/<vid>_<pid>.json`.
  - Detects the Guide button across both primary gamepads (`BTN_MODE`) and separate Bluetooth/USB HID **Consumer Control** sibling devices (`KEY_HOMEPAGE`) with deduplication.
  - Emits `button`, `tap`, `long_press`, `chord`, `axis` (opt-in), `mouse_mode`, `owner_changed`, `device_added`, `device_removed`, and `emergency_ungrab` NDJSON messages over owner-only (`0600`) `$XDG_RUNTIME_DIR/buildslate-de/input.sock` (fully documented in `/buildslate-input/PROTOCOL.md`).
  - `/dev/uinput` virtual mouse mode supporting **Hold**, **Toggle**, and **Select+Stick Modifier** styles with smooth movement, left/right/middle click, proper hold-to-drag, and vertical/horizontal scroll; cancels the Select-hold-to-close timer immediately whenever Select acts as the mouse modifier.
  - Fail-safe input ownership (`launcher` / `guide_bar` / `game`): grabs controller devices (`EVIOCGRAB`) only when needed (Guide bar or active mouse mode over a running game, never keyboards/mice), backed by 5 fail-safes (kernel auto-ungrab on crash, client disconnect auto-release, 15s renewable lease, 5s systemd watchdog auto-restart, and emergency `LB+RB+Select+Start` ungrab chord).
- **Graphical zero-terminal installer & BuildSlateDE Settings Self-Check**:
  - Added `/buildslate-input/udev/70-buildslate-input.rules`, `/buildslate-input/install-input-system.sh`, `/buildslate-input/install-gui.py`, and double-clickable `/buildslate-input/Install Input Service` (Polkit elevation, zero terminal).
  - Added Unix-socket bridge in `buildslate-de/launcher.py` (yielding controller reads to `buildslate-input` when connected and seamlessly falling back to the built-in reader if stopped), plus authenticated `/api/input/self-check`, `/api/input/install-service`, `/api/input/service-action`, and `/api/input/owner` endpoints.
  - Added controller-navigable **Controller Input Service — Self-Check** modal in **Settings → Controls** and **Control Center → Session & Install** showing plain-language checks for service health, `/dev/uinput` & controller permissions, detected SDL mappings, and Steam Input Guide-button stealing, with one-click graphical install/repair/restart/uninstall buttons.
- **Release package**: Bumped version to `0.7.20`, bundled `buildslate-input/` into `buildslate-de-v0.7.20-linux.tar.gz` + `.sha256`, and updated `.github/workflows/release.yml` and `buildslate-de/install-de.sh`.

### `v0.7.19` — Step 2: Local API Lockdown, Owner-Only Secret Permissions, Personal SteamGridDB Key & SHA-256 Verified Updater
- **Per-session secret API token & clear `Missing session token` errors**:
  - `buildslate-de/launcher.py` generates a fresh random token (`secrets.token_urlsafe(32)`) on every start, writes it owner-only (`0600`) to `$XDG_RUNTIME_DIR/buildslate-de/session.token` (removed on exit), and passes it **only** to `buildslate-de-shell.py` and `buildslate-de-overlay.py` (never exported into `launcher.py`'s global environment so launched games and apps never inherit it).
  - Every `/api/*` request requires `X-BuildSlate-Token` (verified with constant-time `hmac.compare_digest`), rejecting unauthenticated calls with HTTP `401 {"ok": false, "code": "MISSING_SESSION_TOKEN", "error": "Missing session token"}`. Browser-tag endpoints (`/library.js`, `/art/*`, `/api/local-file`, `/api/theme/proxy`, `/api/config/export`) accept either the header token or the `HttpOnly; SameSite=Strict` cookie minted via a single-use `/auth/launch?nonce=...` redirect.
  - Added `buildslate-de/js/session-auth.js` (loaded first in `index.html`) to attach `X-BuildSlate-Token` automatically to every same-origin `/api/*` fetch and surface `401` failures cleanly as `"Missing session token"` instead of `"Network request failed"` across `desktop.js`, `gamedetails.js`, `filebrowser.js`, and `app.js`.
  - Updated `buildslate-de-shell.py`, `buildslate-de-overlay.py`, `buildslate-de-inner`, `buildslate-de-app-runner`, and `labwc` Guide keybinds in `buildslate-de-session` to pass the session token (while watchdogs stay backwards-compatible if rolling back to `v0.7.18`).
- **Owner-only (`0600`) secret & token file permissions**:
  - Startup and write-time hardening locks `~/.config/buildslate-de/gog_auth.json`, `~/.config/buildslate-de/epic_auth.json`, `~/.config/buildslate-de/config.json`, `~/.config/buildslate-de/backups/*.json`, `~/.config/legendary/user.json`, `$XDG_RUNTIME_DIR/buildslate-de/session.token`, and any legacy `~/.config/custom-launcher/{gog_auth.json,epic_auth.json}` files to `chmod 600` (owner read/write only).
  - Records which files had their permissions tightened and reports the status in **Settings → Desktop & System → Session Token & Secret Files** and **Control Center → Session & Install** (`GET /api/config/security-status`).
- **Removed hardcoded SteamGridDB key & added optional Settings entry**:
  - Removed `SGDB_DEFAULT_KEY` from `buildslate-de/launcher.py`. All SteamGridDB lookup/artwork paths skip gracefully when no key is configured.
  - Added `GET/POST /api/sgdb/key` (never returning the raw key in API responses—only masked `••••1234`), a controller + On-Screen Keyboard modal (`#sgdb-key-modal`), and **Settings → Libraries → SteamGridDB API Key** (with Save Key and Clear Key).
- **SHA-256 verified in-app updater & release checksums**:
  - `_desktop_check_update()` looks for a matching `.sha256` release asset and `_desktop_apply_update()` verifies the downloaded archive's SHA-256 before extraction or root installation.
  - Checksum mismatch hard-aborts immediately and deletes the downloaded archive. Missing checksum (older releases) refuses by default, stops before root elevation, displays the archive's SHA-256 fingerprint, and asks the user to explicitly confirm (`Cancel (Recommended)` focused by default).
  - Updated `.github/workflows/release.yml` to generate and publish `buildslate-de-linux.tar.gz.sha256` alongside every release tarball.
- **Release package**: Bumped version to `0.7.19` and rebuilt `buildslate-de-v0.7.19-linux.tar.gz` + `buildslate-de-v0.7.19-linux.tar.gz.sha256`.

### `v0.7.18` — Step 1: Unified Settings Folder, Rotating Backups, Corruption Recovery & Restore Button
- **One settings folder (`~/.config/buildslate-de/`)**:
  - Switched `CONFIG_DIR` in `buildslate-de/launcher.py` from `~/.config/custom-launcher/` to `~/.config/buildslate-de/` so `launcher.py`, `buildslate-de-session`, and `buildslate-de-inner` all share one folder for `config.json`, `de-session.conf`, logs, media, profiles, and tokens.
  - Added one-time copy-only migration (`_migrate_legacy_config_dir()`): copies files from `~/.config/custom-launcher/` into `~/.config/buildslate-de/` without overwriting existing files or copying heavy browser cache dirs, rewrites copied legacy paths inside `config.json`, keeps `~/.config/custom-launcher/` completely untouched as a backup, and shows a one-time in-app notice.
- **Fixed `de-session.conf` split-brain bug**:
  - `launcher.py` now writes `~/.config/buildslate-de/de-session.conf` atomically—the exact file read by `buildslate-de-session` at login.
  - Settings that now apply on next login: **Wayland / X11 Compositor** (`compositor=`), **Desktop Shell Renderer** (`shell=`), and any saved Gamescope keys (`gamescope_width`, `gamescope_height`, `gamescope_hz`, `gamescope_hdr`). (**SDDM Auto-Login** and **Auto-Sleep Timer** remain `PLACEHOLDER:` for later steps.)
- **Rotating backups, corruption auto-recovery, owner-only tokens & Settings Restore UI**:
  - Before `config.json` is overwritten with changed content, keeps the newest **5 automatic backups** (`~/.config/buildslate-de/backups/auto-*.json`), plus up to **10 manual checkpoints** (`manual-*.json`) and **5 pre-restore safety copies** (`pre-restore-*.json`).
  - If `config.json` is ever corrupted on disk, moves it aside (`config.json.corrupt-<timestamp>`), auto-restores the newest valid backup, and displays a clear one-time recovery notice.
  - Hardened `gog_auth.json` and `epic_auth.json` (and managed `legendary/user.json`) to owner-only `0600` permissions via atomic private file writes.
  - Added `/api/config/backups`, `/api/config/backups/create`, `/api/config/backups/restore`, and `/api/config/notices/ack`, plus controller-navigable **Settings Folder & Backups**, **Save Settings Backup Now**, **Choose Settings Backup**, and **Restore Settings Backup** cards in **Settings → Desktop & System** (Settings 1 & 2) and **Control Center → Session & Install**.
- **Release package**: Bumped version to `0.7.18` and rebuilt `buildslate-de-v0.7.18-linux.tar.gz`.

### `v0.7.17` — Step 0B: Safe Updates, Previous-Version Backup, Rollback & 15s Startup Recovery
- **Previous-version backup for both install types**:
  - **System DE install**: `buildslate-de/install-de.sh` snapshots `/opt/buildslate-de` to `/opt/buildslate-de.prev` (using an atomic staging directory) before overwriting, copies `install-de.sh`, `install.py`, and `session/buildslate-de-recovery.py` into `/opt/buildslate-de/`, installs `/usr/local/bin/buildslate-de-recovery.py`, and adds `install-de.sh --rollback` to swap `/opt/buildslate-de` ↔ `/opt/buildslate-de.prev` and re-sync `/usr/local/bin/` and `.desktop` files with SELinux `restorecon`.
  - **App-mode install**: `launcher.py` (`--install` and `_desktop_apply_update`) backs up `~/.local/share/buildslate-de` to `~/.local/share/buildslate-de.prev` before overwriting while leaving `~/.local/share/buildslate-de/steamcmd/` untouched, and points the `.desktop` launcher at `session/buildslate-de-app-runner`.
  - **Settings untouched**: Neither updates, rollbacks, nor the watchdog touch `~/.config/custom-launcher/` or `~/.config/buildslate-de/`. The temporary post-update marker lives in `~/.local/state/buildslate-de/pending-update`.
- **In-app Version Info & Roll Back Button**:
  - Added `/api/desktop/boot-health`, `/api/desktop/boot-ok`, `/api/desktop/rollback/status`, and `/api/desktop/rollback` in `buildslate-de/launcher.py` (with `pkexec` graphical Polkit elevation for system installs).
  - Added **Installed & Previous Version** readout and controller-confirmed **Roll Back to Previous Version** button in **Settings → Desktop & System** (both SteamOS Settings 2 and Classic Settings 1) and **Control Center → Session & Install** (`buildslate-de/js/desktop.js`, `buildslate-de/js/app.js`).
- **15-Second Post-Update Watchdog & Standalone Recovery Prompt**:
  - Added `buildslate-de/session/buildslate-de-recovery.py` (controller + keyboard + mouse standalone prompt across GTK4/GTK3/PyQt6/`kdialog`/`zenity`, independent of `launcher.py`).
  - Added 15-second startup health monitoring to both `buildslate-de/session/buildslate-de-inner` (system DE session) and `buildslate-de/session/buildslate-de-app-runner` (app mode). If an updated version crashes or fails to load within 15 seconds, it offers **"Start Previous Version"** and launches `.prev` in recovery mode so the user can make the rollback permanent from Settings.
- **Release package**: Bumped version to `0.7.17` and rebuilt `buildslate-de-v0.7.17-linux.tar.gz`.
- **Important note**: On your first upgrade from `v0.7.16` to `v0.7.17`, `install-de.sh` / `launcher.py` saves `v0.7.16` into `.prev`. Note that `v0.7.16` itself predates the Roll Back button, so if you roll back to `v0.7.16`, you can return to `v0.7.17` by re-running the `v0.7.17` installer or in-app update. From `v0.7.17` onward, rolling back between any two `v0.7.17+` versions is fully reversible in-app.


