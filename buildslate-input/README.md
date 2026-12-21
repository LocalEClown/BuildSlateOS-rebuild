# `buildslate-input` — BuildSlateOS Controller Input Service

`buildslate-input` is a small, standalone Linux background service (`systemd --user`) that acts as the single controller reader for BuildSlateOS.

## What It Does
- **Instant hotplug via `udev` netlink events** (`udev_monitor.py`) — no 1.5-second polling; unplugging one controller closes only that device.
- **Standardized SDL GameControllerDB mappings** (`sdl_db.py`) — Xbox, PlayStation, 8BitDo (XInput & DInput), Switch Pro, and generic pads emit the same semantic actions, saved per `vendor:product` ID in `~/.config/buildslate-de/input-mappings/`.
- **All Guide-button paths** (`evdev_reader.py`) — reads both `BTN_MODE` on the main gamepad and separate Bluetooth/USB HID **Consumer Control** sibling devices (`KEY_HOMEPAGE`) with hardware deduplication.
- **Tap, long-press, and chord events** (`actions.py`) — exposed to other programs over an owner-only Unix domain socket (`$XDG_RUNTIME_DIR/buildslate-de/input.sock`). See [`PROTOCOL.md`](PROTOCOL.md).
- **Back-paddle & Select-modifier virtual mouse** (`uinput_mouse.py`) — `/dev/uinput` movement, left/right click, click-and-drag, and scroll; cancels the Select-hold-to-close timer immediately when Select acts as the mouse modifier.
- **Fail-safe input ownership** (`ownership.py`) — coordinates `launcher`, `guide_bar`, and `game` ownership with temporary `EVIOCGRAB` only when needed, plus 5 fail-safes (kernel auto-ungrab on crash, client disconnect auto-release, 15s renewable lease, 5s `systemd` watchdog auto-restart, and emergency `LB+RB+Select+Start` ungrab chord).
- **Zero-terminal graphical installer & self-check** (`install-gui.py`, `Install Input Service`, `diagnostics.py`) — installs `/etc/udev/rules.d/70-buildslate-input.rules`, enables `buildslate-input.service`, and checks for missing permissions or Steam Input stealing the Guide button.

## Installing or Uninstalling Without the Terminal
- From BuildSlateDE: open **Settings -> Controls -> Controller Input Service Self-Check** and select **Install / Repair Input Service**.
- Standalone: double-click **`Install Input Service`** in this folder.
