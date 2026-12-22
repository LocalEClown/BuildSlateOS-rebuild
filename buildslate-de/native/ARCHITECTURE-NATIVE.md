# BuildSlateOS Native (`v0.8.0`) — Architecture & Decisions

This document is the source of truth for the native Qt6/QML + D-Bus + Wayland layer-shell edition of BuildSlateOS inside `native/`.
The legacy web shell in `buildslate-de/` stays **frozen at `v0.7.41`** as an untouched fallback until Phase N5 is proven daily-ready.

---

## 1. Native Header Rules (Apply to Every Step)

1. Read this file first before modifying `native/`.
2. One small, testable goal per step.
3. Plan first and wait for approval on multi-part changes.
4. **Strict 1:1 visual parity with `v0.7.41`**: port exact colors, spacing, typography, icons, animations, and controller feel — do **not** redesign the UI.
5. **Never fake system features**: report real system errors; mark unverified items `UNSURE:` and unfinished items `PLACEHOLDER:`.
6. **Small modular files**: no giant monoliths (`launcher.py`/`app.js` style).
7. **Explicit controller focus maps**: every screen, drawer, modal, and popup defines deliberate `left / right / up / down / confirm / back` handlers.
8. **Signals over polling**: use D-Bus signals and `buildslate-input` Unix socket events instead of idle timers.
9. **Zero terminal workflow**: install, self-check, update, backup, and rollback must be graphical and controller-operable.
10. End every phase with a numbered ProDesk couch test checklist and update the changelog below.

---

## 2. Confirmed Architecture Decisions (Phase 1)

| Topic | Decision | Notes |
| --- | --- | --- |
| **UI & Overlay Stack** | Python 3 + **PySide6 (Qt6/QML)** + tiny C++ **`LayerShellQt`** helper | C++ is used strictly for Wayland `Overlay` layer windows (Guide bar, OSK, performance bar, toast notifications). |
| **On-Screen Keyboard** | **`/dev/uinput` virtual keyboard via `buildslate-input`** | Reuses existing `70-buildslate-input.rules` udev rules from Step 3A. |
| **Compositor** | **Keep `kwin_wayland`** (do not write a compositor, not a Plasma shell package) | Avoids `plasmashell` internal coupling and preserves full controller focus control. |
| **IPC** | **Session D-Bus** for services + **Unix socket** for `buildslate-input` | No localhost HTTP server, no port `8777`, no SSE bridge, no session token. |
| **Packaging & Rollback** | **Tarball (`.tar.gz` + `.sha256`)** + **`.prev` folder-swap rollback** | 15-second post-update startup watchdog + zero-terminal `pkexec` installer. |
| **Location** | **`native/`** inside this repository | `buildslate-de/` remains frozen at `v0.7.41`. |
| **Visual Parity** | **Strict 1:1 port of `v0.7.41`** | Verify side by side against `v0.7.41` screenshots in N1, N2, and N3. |

---

## 3. Hard-Won KWin Wayland Overlay Rules

- Always use `LayerShellQt::Window::LayerOverlay` and `exclusiveZone = -1`.
- Use `KeyboardInteractivityOnDemand` **only while the overlay is open**.
- Use `KeyboardInteractivityNone` **and an empty input region (click-through mask)** when closed.
- **Never** use `KeyboardInteractivityExclusive`, which breaks direct scanout and causes black flashes on KWin.
- XDG portal config (`buildslate-native-portals.conf`) **must prefer `kde;gtk`**, fixing the legacy `wlr;gtk` bug from `buildslate-de`.

---

## 4. Exact `v0.7.41` Design Tokens (Source: `buildslate-de/styles.css` & `js/state.js`)

Single QML source of truth: `native/ui/tokens/Theme.qml` (unit-tested against `buildslate-de/styles.css`).

### Themes
| Token | Dark (default) | Midnight | Black | Light |
| --- | --- | --- | --- | --- |
| `base` | `#0c0e14` | `#070d22` | `#000000` | `#eff1f5` |
| `panelSolid` | `#131722` | `#0d1638` | `#0c0c0e` | `#f8f9fc` |
| `panel` | `rgba(18, 22, 32, 0.94)` | `rgba(11, 18, 44, 0.95)` | `rgba(12, 12, 14, 0.96)` | `rgba(248, 249, 252, 0.96)` |
| `fg` | `#f2f4f8` | `#eef2ff` | `#ffffff` | `#14171f` |
| `fg2` | `rgba(242, 244, 248, 0.58)` | `rgba(220, 230, 255, 0.60)` | `rgba(255, 255, 255, 0.52)` | `rgba(20, 23, 31, 0.60)` |
| `glass` | `rgba(255, 255, 255, 0.08)` | `rgba(120, 150, 255, 0.10)` | `rgba(255, 255, 255, 0.07)` | `rgba(255, 255, 255, 0.66)` |
| `glassBorder` | `rgba(255, 255, 255, 0.14)` | `rgba(150, 175, 255, 0.20)` | `rgba(255, 255, 255, 0.12)` | `rgba(20, 23, 31, 0.14)` |
| `hintBg` | `rgba(255, 255, 255, 0.12)` | `rgba(150, 175, 255, 0.15)` | `rgba(255, 255, 255, 0.10)` | `rgba(0, 0, 0, 0.08)` |

### Shared Accents & Metrics
- `accent`: `#6ee7ff`
- `accent2`: `#a855f7`
- `focusBorderColor`: `#6ee7ff`
- `marginTop`: `92`, `marginLeft`: `64`, `rowSpacing`: `34`, `cardGap`: `20`
- `cardRadius`: `14`, `cardHeight`: `248`, `focusScale`: `1.09`
- `focusBorderWidth`: `3`, `focusGlow`: `28`, `unfocusedDim`: `0.62`, `glassBlur`: `0`
- `fontWeight`: `600`, HUD font sizes: `topbar: 15`, `clock: 19`, `heroInfo: 54`, `dock: 13`
- `guideWidthMin`: `240`, `guideWidthMax`: `760`, `guideWidthStep`: `20`, `guideWidthDefault`: `380`
- `guideSlideDurationMs`: `250`

---

## 5. Open `UNSURE:` Items to Resolve on ProDesk (via N0-B Self-Check)

- `UNSURE:` Exact `LayerShellQt` behavior over fullscreen Vulkan/XWayland games and projector refresh rate (Phase 0 proof from 26 Nov is not in this repo).
- `UNSURE:` Which Plasma 6 background daemons (`org_kde_powerdevil`, `kded6`, `kglobalacceld`, `kscreen-doctor`) start cleanly without `plasmashell`.
- `UNSURE:` Whether `python3-dasbus` or `python3-dbus-next` is preferred/installed on the ProDesk.
- `UNSURE:` KWin 6 inbound command path (`close`/`activate`) — prototype before Phase N4c.

---

## 6. Target Roadmap

- **N0-B** *(current)*: Skeleton, `ARCHITECTURE-NATIVE.md`, `Theme.qml`, PySide6 hello-world shell + read-only self-check, tiny C++ `LayerShellQt` test overlay, graphical tarball installer + `.prev` rollback + 15s watchdog, CI workflow.
- **N1**: Native Guide bar (`Controls`, `Performance`, `Processes`, `Alerts`), `org.freedesktop.Notifications` toast owner, swappable adapter, `systemd --user` unit.
- **N2**: Native Home Shell (dock, single card row, bumper tabs, hidden-until-Up filters, card menu, focus-stack engine, direct `buildslate-input`, red running dots, splash).
- **N3**: Unified Settings screen reusing exact `v0.7.41` styling.
- **N4a / N4b / N4c**: `buildslate-core`, `buildslate-system`, `buildslate-windows` + permanent KWin 6 script.
- **N5**: Session cutover (`buildslate-session.target`, SDDM native entry, legacy web fallback, Safe Mode plain Plasma).
- **N6**: Polish (Live Edit, themes, splash animations, per-game music, Couchcast alerts, performance tuning).

---

## 7. Changelog

- **v0.8.1 (Phase N0-B)**: Integrated native N0-B skeleton, shared `v0.7.41` QML tokens (`Theme.qml`), PySide6 hello-world shell & self-check, LayerShellQt overlay host, and UI in-place updater integration (`buildslate-de/native`).
- **v0.8.2 (Phase N0-B)**: Out-of-the-box native launch! GitHub Actions compiles `buildslate-overlay-host` on Fedora and bundles it in the main release tarball; `install-de.sh` / `update-de.sh` auto-install missing `python3-pyside6` and `layer-shell-qt`; main launcher & `buildslate-de-inner` open the native Qt6/QML shell by default (with safe legacy fallback); added **Check for Updates** and **Switch Back to Old Version (v0.7.41)** buttons right on the native Overview screen.
- **v0.8.3 (Updater Fix)**: Fixed updater freezing at 60% ("Verifying SHA-256 checksum") when the backend returned `ok: false` for `needs_checksum_confirm` or `error` states, prevented mixing a stale branch `assetUrl` with a fresh release `checksumUrl`, added a transient retry for checksum downloads, and added a consecutive poll-error timeout.
- **v0.8.4 (Cancel Update)**: Turned the System Update button into a working **Cancel Update** button while checking/downloading/verifying/extracting (across Settings, Control Center, and the Quick Guide), backed by `POST /api/desktop/update/cancel` and run-ID guards so a stuck background thread cannot overwrite the UI or install after cancelling.
- **v0.8.5 (Root Tarball & SHA-256 + Resilient Release Workflow)**: Committed `buildslate-de-v0.8.5-linux.tar.gz` + `.sha256` in the repo root (matching `v0.7.19`–`v0.7.41`) so older ProDesk builds always find a valid SHA-256 checksum on `main` and never stall at 60%, and updated `release.yml` so the Release + `.sha256` still publishes even if the Fedora overlay build fails.
- **v0.8.6 (LayerShellQt Overlay Fix & Crash Diagnostics)**: Fixed `buildslate-overlay-host` missing explicit `setDesiredSize(380, 92)`, `resize()`, `primaryScreen()`, and Wayland/null-surface checks (and pinned min/max size in `TestOverlay.qml`); updated `main.py` to force `QT_QPA_PLATFORM=wayland`, pass explicit `--qml`, and report early overlay exits/errors right in the Self-Check status bar.
- **v0.8.7 (Real Native Home Shell + Quick Guide Bar)**: Replaced the test-only landing screen with the real Qt6/QML Home Shell (`TopBar.qml`, `GameCard.qml`, `DockBar.qml`, `GuideBar.qml`) connected directly to the live `v0.7.41` `launcher.py` loopback backend (`library_client.py`, `ArtImageProvider`, SSE controller input) so real games, apps, cover art, dock pins, quick toggles, updates, and `Switch Back to Old Version (v0.7.41)` work immediately.
