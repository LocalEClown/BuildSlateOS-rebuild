# Phase N0-B — ProDesk Couch Test Checklist

Complete these numbered checks on the HP ProDesk after installing `buildslate-os-native-v0.8.0-n0-linux.tar.gz`.

1. **Zero-terminal install**: Double-click `Install Native BuildSlateOS` and confirm it installs into `/opt/buildslate-native` without opening a terminal or modifying `/opt/buildslate-de` (`v0.7.41`).
2. **Legacy safety check**: Log out and confirm **BuildSlateDE (Wayland)** (`v0.7.41`) and **KDE Plasma** still appear on SDDM and work normally.
3. **Open Native N0-B Shell**: Launch **BuildSlateOS Native (N0-B Self-Check)** from the app menu (or desktop entry) inside a KDE Plasma Wayland session.
4. **Controller navigation check**: Use D-pad Left/Right/Up/Down, A/Confirm, and B/Back to move between the **Overview** and **Self-Check** tabs and trigger **Launch Test Overlay** (no mouse required).
5. **Read-only Self-Check statuses**: Record the exact `PASS` / `WARN` / `FAIL` / `UNSURE` result for:
   - `kwin_wayland`
   - `PySide6`
   - `LayerShellQt` & `buildslate-overlay-host`
   - `buildslate-input` service & socket
   - `/dev/uinput`
   - Python D-Bus binding (`dasbus` vs `dbus_next`)
   - `xdg-desktop-portal-kde`
   - `org_kde_powerdevil`, `kded6`, `kglobalacceld`, `kscreen-doctor`
6. **Layer-shell overlay proof over a fullscreen game**:
   - Launch a fullscreen game (e.g., Steam or an emulator).
   - Trigger the test overlay from the N0-B shell (`buildslate-overlay-host --test-overlay`).
   - Confirm the overlay floats **above** the fullscreen game on the projector with **no black flash**.
   - Confirm clicks/input pass straight through to the game when closed (`KeyboardInteractivityNone` + empty input region).
7. **Rollback check (if updating)**: Run the installer twice, then click **Roll Back** in the graphical installer and verify `/opt/buildslate-native` swaps cleanly with `/opt/buildslate-native.prev` while `~/.config/buildslate-de/` stays untouched.
8. **Report back**: Share the JSON output or a photo of the **Self-Check** screen so any `FAIL` or `UNSURE` item is resolved before starting **Phase N1 (Native Guide Bar)**.
