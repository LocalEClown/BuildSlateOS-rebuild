# BuildSlateOS (BuildSlateDE) — Architecture & Source of Truth

> **Read this file first in every chat.** Trust only the files in this repository — ignore assumptions from earlier chats.
>
> - **Current version in files**: `v0.7.16`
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
5. **`launcher.py` on port `8777`** (`buildslate-de/launcher.py`, installed to `/opt/buildslate-de/launcher.py`)
   - Starts a local `ThreadingHTTPServer` on `127.0.0.1:8777` (scans ports `8777`–`8791` if `8777` is busy).
   - Serves the web UI (`index.html`, `styles.css`, `js/*.js`) and exposes all `/api/*` endpoints for library management, settings, launching/closing apps, system controls, performance stats, and updates.
   - Runs a background controller thread (`_start_select_exit_watcher`) that reads Linux `/dev/input/event*` and `/dev/input/js*` devices for Guide button toggling, Hold-Select exit, Back-Paddle Mouse Mode, and per-app virtual input bridge.
   - Optionally starts Steam silently in the background (`steam_autostart`, default on) and warms up Flathub/storefront caches.
6. **`buildslate-de-shell.py`** (`buildslate-de/session/buildslate-de-shell.py`)
   - Borderless fullscreen native shell window that loads `http://127.0.0.1:8777/`.
   - Probes and prefers: **GTK4 + WebKit 6.0** → **GTK3 + WebKit2 4.1/4.0** → **PyQt6 WebEngine**.
   - If native shell hosts fail or are unavailable, `launcher.py` falls back to **Chromium `--kiosk`** (`--class=buildslate-de-shell`) or **Firefox `--kiosk`**.
   - Listens for `SIGUSR1` (raise/fullscreen) and `SIGUSR2` (minimize/hide) from `launcher.py`.
7. **`buildslate-de-overlay.py`** (`buildslate-de/session/buildslate-de-overlay.py`)
   - Separate always-on-top overlay process spawned by `launcher.py` to draw the click-through Performance HUD, short OSD banners, and (when layer-shell + WebKit are available) a transparent Wayland Quick Guide overlay (`http://127.0.0.1:8777/?overlay=guide`).
   - **Important**: Wayland layer-shell overlay mode works **only if `gtk4-layer-shell` or `gtk-layer-shell` is installed** (`UNSURE:` — not yet confirmed on the HP ProDesk). Without layer-shell, it falls back to a standard Qt6/GTK window (HUD/OSD only, no transparent Guide layer) or `none`.

---

## 2. Exact Storage Paths (Settings, Library Data, Logs, Tokens, System Files)

### System-Wide Installed Files (created by `install-de.sh` as root)

| Path | Purpose |
| --- | --- |
| `/opt/buildslate-de/` | Installed BuildSlateDE runtime (`launcher.py`, `index.html`, `styles.css`, `icon.svg`, `SETUP.txt`, `js/*.js`, `session/*`) |
| `/usr/local/bin/buildslate-de-session` | Session entrypoint script launched by SDDM (placed here for Fedora SELinux `bin_t` compatibility) |
| `/usr/local/bin/buildslate-de-inner` | Inner session script launched inside the compositor |
| `/usr/share/wayland-sessions/buildslate-de.desktop` | SDDM/GDM Wayland login menu entry |
| `/usr/share/xsessions/buildslate-de-x11.desktop` | SDDM/GDM X11 fallback login entry (only created if Xorg is installed) |
| `/usr/share/xdg-desktop-portal/buildslate-de-portals.conf` | XDG desktop portal backend preferences for `BuildSlateDE` |
| `/etc/sddm.conf.d/50-buildslate-de.conf` | Optional SDDM auto-login config (only created if `install-de.sh --autologin=<user>` was run) |

### User App-Mode Install & Local Tools

| Path | Purpose |
| --- | --- |
| `~/.local/share/buildslate-de/` | User-mode install copy created by `Install Launcher` / `launcher.py --install` |
| `~/.local/share/buildslate-de/steamcmd/` | Optional downloaded SteamCMD tool and its `config/config.vdf` |
| `~/.local/share/applications/buildslate-de.desktop` | Application menu shortcut (app mode) |
| `~/Desktop/Launcher.desktop` | Desktop shortcut (app mode, if Desktop folder exists) |

### Backend Config, Data, Tokens, Media & Logs (`CONFIG_DIR` in `launcher.py`)

> **Note**: Today, `launcher.py` uses `~/.config/custom-launcher/` (respecting `$XDG_CONFIG_HOME` if set), while the session scripts use `~/.config/buildslate-de/`. See **Known Problem #1**.

| Path | Purpose |
| --- | --- |
| `~/.config/custom-launcher/config.json` | Main settings & library overrides: UI layout/theme, hidden items, custom games & apps, artwork/title/description/type/input-bridge overrides, custom playtime, `music_cache`, `meta_cache`, `steamgriddb_api_key`, storefront sync metadata, `desktop_env.lockPin` (plaintext), `desktop_env.autoSleepMinutes`, and base64 custom splash video/sound |
| `~/.config/custom-launcher/launcher.log` | Backend log file written by `launcher.py` |
| `~/.config/custom-launcher/de-session.conf` | Compositor/shell preferences written by `launcher.py` (**currently ignored at login** — see Known Problem #1) |
| `~/.config/custom-launcher/next-session` | Written by `launcher.py` on Switch Desktop (`plasma`, etc.); not currently read by SDDM |
| `~/.config/custom-launcher/gog_auth.json` | GOG OAuth token file (currently created with default umask permissions, not restricted to `600`) |
| `~/.config/custom-launcher/gog_library.json` | Cached GOG game library |
| `~/.config/custom-launcher/epic_auth.json` | Epic Games OAuth token file (currently created with default umask permissions, not restricted to `600`) |
| `~/.config/custom-launcher/epic_library.json` | Cached Epic Games library |
| `~/.config/custom-launcher/media/` | Saved local artwork, grids, heroes, logos, and videos |
| `~/.config/custom-launcher/fonts/` | Custom uploaded fonts |
| `~/.config/custom-launcher/sounds/` | Custom UI sound effects and theme audio |
| `~/.config/custom-launcher/browser-profile/` | Chromium/Firefox user data directory when used as the fallback shell host |
| `~/.config/custom-launcher/webapp-profile/` | Chromium profile for built-in web apps (YouTube TV, Twitch, etc.) |
| `~/.config/custom-launcher/cloud-profile-<slug>/` | Chromium profiles for cloud gaming services (e.g., Amazon Luna, Xbox Cloud) |
| `~/.config/custom-launcher/cloud-gamepad-ext/` | Generated Chromium extension (`manifest.json`) for cloud-streaming gamepad support |
| `~/.config/custom-launcher/oauth-profile-<store>/` | Chromium profile used during GOG/Epic/Amazon sign-in flows |

### Session Scripts Config & Logs (`CONFIG_ROOT` in `buildslate-de-session` / `buildslate-de-inner`)

| Path | Purpose |
| --- | --- |
| `~/.config/buildslate-de/de-session.conf` | Compositor/shell/gamescope config actually read by `buildslate-de-session` at login (**currently never written by `launcher.py`**) |
| `~/.config/buildslate-de/session.log` | Session startup + `launcher.py` stdout/stderr log (rotated to `session.log.old` when over 256 KB) |
| `~/.config/buildslate-de/labwc/rc.xml` | Auto-generated `labwc` compositor keybind config (only used if running `labwc`) |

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
- **Controller Reading & Virtual Input Bridge**: Real Linux `/dev/input/event*` and `/dev/input/js*` reading in `launcher.py`, plus `/dev/uinput` / `ydotool` injection when permissions allow (`UNSURE:` whether `/dev/uinput` is currently writable on the HP ProDesk without a udev rule).
- **Wayland Layer-Shell Overlay (`buildslate-de-overlay.py`)**: Works **only if `gtk4-layer-shell` or `gtk-layer-shell` is installed** (`UNSURE:` — not yet confirmed on the HP ProDesk). Without layer-shell, it falls back to a regular Qt6/GTK window (HUD/OSD only, no transparent Guide layer) or `none`.
- **In-App GitHub Release Checker & Updater**: Real — checks `LocalEClown/BuildSlateOS-rebuild` releases, downloads `.tar.gz`, extracts, and installs (uses `sudo -n`, `pkexec`, or `kdialog`/`zenity` askpass for `/opt/buildslate-de`), though it has no rollback or SHA-256 verification yet.

### `PLACEHOLDER:` Today (Not Real or Only Partially Fake)

| Feature | Current Reality (`PLACEHOLDER:`) |
| --- | --- |
| **Lock Screen** | `PLACEHOLDER:` — Only draws a web overlay inside the shell and checks a plaintext PIN in `config.json` via `/api/desktop/unlock`. `_perform_power_action("lock")` simply returns `(True, "Session locked")` and does **not** lock the Linux/KDE session. |
| **SDDM Auto-Login Toggle** | `PLACEHOLDER:` — `launcher.py` checks if `/etc/sddm.conf.d/50-buildslate-de.conf` exists and displays that state, and the UI posts `{ autologinEnabled }` to `/api/desktop/session-config`, but the backend completely ignores that field and never creates or removes the SDDM file. |
| **Auto-Sleep Timer** | `PLACEHOLDER:` — Saves `desktop_env.autoSleepMinutes` into `config.json`, but nothing monitors system idle time or triggers suspend. |
| **Fallback Display List** | `PLACEHOLDER:` — `_desktop_list_displays()` only queries `wlr-randr` and `xrandr` (never `kscreen-doctor`). When neither returns outputs (common on KWin Wayland), it fabricates a fake `"Primary Display"` (`Display-1`, `1920x1080`, `60/120/144 Hz`). Applying changes also only runs `wlr-randr` or `xrandr`. |
| **FPS Reading (and Intel GPU %)** | `PLACEHOLDER:` — `_system_performance()` always returns `"fps": None` and `"frametimeMs": None` (no live FPS source). For Intel integrated graphics (`i915`/`xe`), GPU % is an **estimate** computed from `gt_cur_freq_mhz / gt_max_freq_mhz`, not a true GPU load counter. |
| **Alerts / Notifications List** | `PLACEHOLDER:` — Stored only in an in-memory Python list (`_DE_NOTIFICATIONS`) seeded with one boot item (`"BuildSlateDE 0.7.16 Ready"`) plus internal calls. Does **not** register on D-Bus as `org.freedesktop.Notifications`, so real Linux/app notifications never appear there. |
| **Audio Device Volume (`75`)** | `PLACEHOLDER:` — `_desktop_audio_devices()` lists real PipeWire sinks/sources via `pactl -f json`, but hardcodes `"volume": 75` for every sink and source instead of reading their real volume levels. |
| **Brightness Slider (on Desktop/Projector)** | `PLACEHOLDER:` (on non-backlight setups) — Keeps an in-memory default of `85` (`_QUICK_TOGGLE_FLAGS["brightness"]`) and calls `brightnessctl` if installed, without checking whether a real backlight or DDC/CI display exists on the ProDesk + projector. |

---

## 4. Known Problems (Verified from Current Files)

### Tracked Priority Problems

1. **Two Different Config Folders for `de-session.conf` (Split-Brain Bug)**
   - `launcher.py` reads and writes `~/.config/custom-launcher/de-session.conf`.
   - `buildslate-de-session` reads `~/.config/buildslate-de/de-session.conf`.
   - Result: Changing preferred compositor or shell in Settings never takes effect on next login.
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
5. **Select-Hold Timer Fires During Modifier Mouse Mode**
   - In `launcher.py`'s controller loop (`_start_select_exit_watcher`), when Back-Paddle Mouse Mode is set to `modifier` (hold Select + move Right Stick), holding Select still stays in the `held` map and triggers the 2.5-second Hold-Select close-app action while you are actively using the mouse cursor.
6. **Force Quit Sends `SIGKILL` After Only `0.35` Seconds**
   - `/api/close-item` sends `SIGTERM` to matched PIDs, sleeps `0.35` seconds, and immediately sends `SIGKILL`. There is no separate gentle Close (waiting up to ~5 seconds for clean save/exit) vs. immediate Force Quit.
7. **Missing udev Rule for `/dev/uinput`**
   - `install-de.sh` does not install a udev rule granting the logged-in user write permission to `/dev/uinput` (or controller devices). As a result, `launcher.py`'s uinput virtual mouse/keyboard bridge can fail when `/dev/uinput` is root-only.

### Other Noticed Problems (Recorded for Later Steps — Do Not Fix Out of Scope)

- **Hardcoded SteamGridDB API key**: `SGDB_DEFAULT_KEY` is hardcoded in `buildslate-de/launcher.py` (line 128).
- **Unauthenticated local HTTP API**: `127.0.0.1:8777` accepts requests from any local program without a per-session secret token.
- **No updater rollback or SHA-256 verification**: `install-de.sh` and `_desktop_apply_update()` overwrite `/opt/buildslate-de` directly without saving `/opt/buildslate-de.prev` or checking a release SHA-256 checksum.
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

*(Empty for now — entries will be added starting with Step 0B.)*
