#!/usr/bin/env bash
# BuildSlateDE v0.7.41 — Native Linux Desktop Environment Installer
# Installs BuildSlateDE as a real login-screen Wayland & X11 Desktop Environment
# (SDDM / GDM / LightDM / Greetd) alongside your existing desktop (KDE/GNOME).
# Hardened for Fedora SELinux, umask safety, GTK4/WebKit6, Wayland-only systems,
# and safe previous-version backups (/opt/buildslate-de.prev) with --rollback.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_ROOT="/opt/buildslate-de"
PREV_ROOT="/opt/buildslate-de.prev"
SESSION_BIN="/usr/local/bin/buildslate-de-session"
INNER_BIN="/usr/local/bin/buildslate-de-inner"
RECOVERY_BIN="/usr/local/bin/buildslate-de-recovery.py"
WAYLAND_DESKTOP="/usr/share/wayland-sessions/buildslate-de.desktop"
X11_DESKTOP="/usr/share/xsessions/buildslate-de-x11.desktop"
PORTAL_CONF="/usr/share/xdg-desktop-portal/buildslate-de-portals.conf"
SDDM_AUTOLOGIN_CONF="/etc/sddm.conf.d/50-buildslate-de.conf"

UNINSTALL=0
ROLLBACK=0
SKIP_DEPS=0
AUTOLOGIN_USER=""

for arg in "$@"; do
  case "$arg" in
    --uninstall) UNINSTALL=1 ;;
    --rollback) ROLLBACK=1 ;;
    --skip-deps) SKIP_DEPS=1 ;;
    --autologin=*) AUTOLOGIN_USER="${arg#*=}" ;;
    --help|-h)
      echo "Usage: sudo ./install-de.sh [--skip-deps] [--autologin=<username>] [--rollback] [--uninstall]"
      exit 0
      ;;
  esac
done

# Elevate via pkexec or sudo when run by normal user
if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  if command -v pkexec >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    exec pkexec "$0" "$@"
  elif command -v sudo >/dev/null 2>&1; then
    exec sudo "$0" "$@"
  else
    echo "Please run this installer as root (e.g. sudo ./install-de.sh)." >&2
    exit 1
  fi
fi

# Resolve the real desktop user (never touches ~/.config; only used for ~/.local/state pending-update marker)
resolve_target_user_home() {
  local uname="" uhome=""
  if [[ -n "${PKEXEC_UID:-}" && "${PKEXEC_UID}" != "0" ]]; then
    uname="$(getent passwd "$PKEXEC_UID" 2>/dev/null | cut -d: -f1 || true)"
    uhome="$(getent passwd "$PKEXEC_UID" 2>/dev/null | cut -d: -f6 || true)"
  elif [[ -n "${SUDO_USER:-}" && "${SUDO_USER}" != "root" ]]; then
    uname="$SUDO_USER"
    uhome="$(getent passwd "$SUDO_USER" 2>/dev/null | cut -d: -f6 || true)"
  elif [[ -n "${USER:-}" && "${USER}" != "root" ]]; then
    uname="$USER"
    uhome="${HOME:-}"
  fi
  if [[ -n "$uname" && -n "$uhome" && -d "$uhome" ]]; then
    printf '%s|%s\n' "$uname" "$uhome"
  fi
}

write_pending_update_marker() {
  local new_ver="$1" prev_ver="$2"
  local pair uname uhome state_dir marker
  pair="$(resolve_target_user_home || true)"
  [[ -z "$pair" ]] && return 0
  uname="${pair%%|*}"
  uhome="${pair#*|}"
  state_dir="$uhome/.local/state/buildslate-de"
  marker="$state_dir/pending-update"
  mkdir -p "$state_dir" 2>/dev/null || return 0
  cat > "$marker" <<EOF
install_dir=$INSTALL_ROOT
prev_dir=$PREV_ROOT
new_version=$new_ver
prev_version=$prev_ver
timestamp=$(date +%s 2>/dev/null || echo 0)
EOF
  chown -R "$uname:$uname" "$state_dir" 2>/dev/null || true
}

clear_pending_update_marker() {
  local pair uhome marker
  pair="$(resolve_target_user_home || true)"
  [[ -z "$pair" ]] && return 0
  uhome="${pair#*|}"
  marker="$uhome/.local/state/buildslate-de/pending-update"
  rm -f "$marker" 2>/dev/null || true
}

read_launcher_version() {
  local lp="$1"
  if [[ -f "$lp" ]]; then
    sed -nE 's/^VERSION[[:space:]]*=[[:space:]]*["'\'']([^"'\'']+)["'\''].*/\1/p' "$lp" | head -n 1
  fi
}

sync_system_session_files() {
  mkdir -p /usr/local/bin /usr/share/wayland-sessions /usr/share/xsessions /usr/share/xdg-desktop-portal
  rm -f "$SESSION_BIN" "$INNER_BIN"
  install -m 755 "$INSTALL_ROOT/session/buildslate-de-session" "$SESSION_BIN"
  install -m 755 "$INSTALL_ROOT/session/buildslate-de-inner" "$INNER_BIN"
  if [[ -f "$INSTALL_ROOT/session/buildslate-de-recovery.py" ]]; then
    rm -f "$RECOVERY_BIN"
    install -m 755 "$INSTALL_ROOT/session/buildslate-de-recovery.py" "$RECOVERY_BIN"
  fi
  install -m 644 "$INSTALL_ROOT/session/buildslate-de.desktop" "$WAYLAND_DESKTOP"
  install -m 644 "$INSTALL_ROOT/session/buildslate-de-portals.conf" "$PORTAL_CONF"

  local has_xorg=0
  if command -v Xorg >/dev/null 2>&1 || [[ -x /usr/libexec/Xorg ]] || [[ -x /usr/bin/Xorg ]]; then
    has_xorg=1
    install -m 644 "$INSTALL_ROOT/session/buildslate-de-x11.desktop" "$X11_DESKTOP"
  else
    rm -f "$X11_DESKTOP"
  fi

  if command -v restorecon >/dev/null 2>&1; then
    restorecon -RF \
      "$INSTALL_ROOT" \
      "$SESSION_BIN" \
      "$INNER_BIN" \
      "$WAYLAND_DESKTOP" \
      "$PORTAL_CONF" 2>/dev/null || true
    [[ -f "$RECOVERY_BIN" ]] && restorecon -F "$RECOVERY_BIN" 2>/dev/null || true
    [[ -d "$PREV_ROOT" ]] && restorecon -RF "$PREV_ROOT" 2>/dev/null || true
    if [[ "$has_xorg" -eq 1 ]]; then
      restorecon -F "$X11_DESKTOP" 2>/dev/null || true
    fi
  fi
}

if [[ "$UNINSTALL" -eq 1 ]]; then
  echo "Removing BuildSlateDE native Linux desktop session..."
  rm -rf "$INSTALL_ROOT" "$PREV_ROOT"
  rm -f "$SESSION_BIN" "$INNER_BIN" "$RECOVERY_BIN" "$WAYLAND_DESKTOP" "$X11_DESKTOP" "$PORTAL_CONF" "$SDDM_AUTOLOGIN_CONF"
  if [[ -x /opt/buildslate-input/install-input-system.sh ]]; then
    bash /opt/buildslate-input/install-input-system.sh --uninstall || true
  fi
  clear_pending_update_marker
  echo "BuildSlateDE removed cleanly. Your settings in ~/.config and previous desktop environments (KDE/GNOME) remain intact."
  exit 0
fi

if [[ "$ROLLBACK" -eq 1 ]]; then
  if [[ ! -f "$PREV_ROOT/launcher.py" ]]; then
    echo "Error: No previous version found in $PREV_ROOT to roll back to." >&2
    exit 1
  fi
  echo "Rolling back BuildSlateDE from $INSTALL_ROOT to $PREV_ROOT (settings in ~/.config are not touched)..."
  SWAP_TMP="/opt/buildslate-de.swap.$$"
  rm -rf "$SWAP_TMP"
  if [[ -d "$INSTALL_ROOT" ]]; then
    mv "$INSTALL_ROOT" "$SWAP_TMP"
    if ! mv "$PREV_ROOT" "$INSTALL_ROOT"; then
      mv "$SWAP_TMP" "$INSTALL_ROOT" 2>/dev/null || true
      echo "Error: Failed to swap $PREV_ROOT into $INSTALL_ROOT." >&2
      exit 1
    fi
    mv "$SWAP_TMP" "$PREV_ROOT" 2>/dev/null || true
  else
    mv "$PREV_ROOT" "$INSTALL_ROOT"
  fi

  chmod -R a+rX "$INSTALL_ROOT"
  for ex in \
    "$INSTALL_ROOT/launcher.py" \
    "$INSTALL_ROOT/install-de.sh" \
    "$INSTALL_ROOT/update-de.sh" \
    "$INSTALL_ROOT/Install Desktop Environment" \
    "$INSTALL_ROOT/Update Desktop Environment" \
    "$INSTALL_ROOT/session/buildslate-de-session" \
    "$INSTALL_ROOT/session/buildslate-de-inner" \
    "$INSTALL_ROOT/session/buildslate-de-shell.py" \
    "$INSTALL_ROOT/session/buildslate-de-overlay.py" \
    "$INSTALL_ROOT/session/buildslate-de-recovery.py"; do
    [[ -f "$ex" ]] && chmod 755 "$ex"
  done

  sync_system_session_files
  clear_pending_update_marker
  RESTORED_VER="$(read_launcher_version "$INSTALL_ROOT/launcher.py" || echo unknown)"
  echo "Rollback complete! Active BuildSlateDE version in $INSTALL_ROOT is now v${RESTORED_VER}."
  exit 0
fi

install_packages() {
  echo "[1/4] Installing native Wayland compositor & desktop dependencies..."
  if command -v dnf >/dev/null 2>&1; then
    dnf install -y --skip-unavailable \
      python3-pyside6 qt6-qtdeclarative qt6-qtsvg layer-shell-qt xdg-desktop-portal-kde python3-dasbus \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber pipewire-pulseaudio NetworkManager bluez \
      power-profiles-daemon python3-gobject gtk4 gtk4-layer-shell webkitgtk6.0 gtk3 gtk-layer-shell webkit2gtk4.1 \
      mangohud openbox xsetroot xorg-x11-server-Xorg xorg-x11-xinit || true
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --needed --noconfirm \
      pyside6 qt6-declarative layer-shell-qt xdg-desktop-portal-kde python-dasbus \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber pipewire-pulse networkmanager bluez bluez-utils \
      power-profiles-daemon python-gobject gtk4-layer-shell gtk-layer-shell webkitgtk-6.0 webkit2gtk-4.1 mangohud openbox xorg-xsetroot || true
  elif command -v apt-get >/dev/null 2>&1; then
    apt-get update -y || true
    apt-get install -y \
      python3-pyside6.qtcore python3-pyside6.qtgui python3-pyside6.qtqml python3-pyside6.qtquick \
      liblayershellqtinterface-dev xdg-desktop-portal-kde python3-dasbus \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber network-manager bluez power-profiles-daemon \
      python3-gi gir1.2-webkit-6.0 gir1.2-webkit2-4.1 gir1.2-gtk4layershell-1.0 gir1.2-gtklayershell-0.1 mangohud openbox x11-xserver-utils || true
  elif command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install --no-recommends \
      python3-pyside6 qt6-declarative-imports layer-shell-qt6 xdg-desktop-portal-kde6 python3-dasbus \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber NetworkManager bluez power-profiles-daemon \
      python3-gobject typelib-1_0-WebKit-6_0 typelib-1_0-WebKit2-4_1 typelib-1_0-Gtk4LayerShell-1_0 typelib-1_0-GtkLayerShell-0_1 mangohud openbox xsetroot || true
  else
    echo "Notice: Unrecognized package manager; skipping automatic package install."
    echo "Please ensure 'python3-pyside6', 'layer-shell-qt', 'kwin_wayland', 'pipewire', and 'xdg-desktop-portal-kde' are installed."
  fi
}

ensure_native_qt_packages() {
  local need_pyside=0 need_lsqt=0
  if ! python3 -c "import PySide6" >/dev/null 2>&1; then
    need_pyside=1
  fi
  local have_lsqt=0
  for lib in \
    /usr/lib64/libLayerShellQtInterface.so \
    /usr/lib64/libLayerShellQtInterface.so.6 \
    /usr/lib/libLayerShellQtInterface.so \
    /usr/lib/x86_64-linux-gnu/libLayerShellQtInterface.so \
    /usr/lib/aarch64-linux-gnu/libLayerShellQtInterface.so; do
    [[ -f "$lib" ]] && have_lsqt=1 && break
  done
  [[ "$have_lsqt" -eq 0 ]] && need_lsqt=1

  if [[ "$need_pyside" -eq 1 || "$need_lsqt" -eq 1 ]]; then
    echo "[Native] Installing missing Qt6/PySide6/LayerShellQt packages (pyside_missing=$need_pyside, layershellqt_missing=$need_lsqt)..."
    if command -v dnf >/dev/null 2>&1; then
      dnf install -y --skip-unavailable python3-pyside6 qt6-qtdeclarative qt6-qtsvg qt6-qtwayland layer-shell-qt xdg-desktop-portal-kde python3-dasbus || true
    elif command -v pacman >/dev/null 2>&1; then
      pacman -Sy --needed --noconfirm pyside6 qt6-declarative layer-shell-qt xdg-desktop-portal-kde python-dasbus || true
    elif command -v apt-get >/dev/null 2>&1; then
      apt-get install -y python3-pyside6.qtcore python3-pyside6.qtgui python3-pyside6.qtqml python3-pyside6.qtquick liblayershellqtinterface-dev xdg-desktop-portal-kde || true
    elif command -v zypper >/dev/null 2>&1; then
      zypper --non-interactive install --no-recommends python3-pyside6 qt6-declarative-imports layer-shell-qt6 xdg-desktop-portal-kde6 || true
    fi
  fi
}

ensure_wayland_overlay_packages() {
  ensure_native_qt_packages
  if [[ -z "${WAYLAND_DISPLAY:-}" && ! -d /usr/share/wayland-sessions ]]; then
    return 0
  fi
  local have_ls=0
  for tl in \
    /usr/lib64/girepository-1.0/Gtk4LayerShell-1.0.typelib \
    /usr/lib/girepository-1.0/Gtk4LayerShell-1.0.typelib \
    /usr/lib/x86_64-linux-gnu/girepository-1.0/Gtk4LayerShell-1.0.typelib \
    /usr/lib/aarch64-linux-gnu/girepository-1.0/Gtk4LayerShell-1.0.typelib \
    /usr/lib64/girepository-1.0/GtkLayerShell-0.1.typelib \
    /usr/lib/girepository-1.0/GtkLayerShell-0.1.typelib \
    /usr/lib/x86_64-linux-gnu/girepository-1.0/GtkLayerShell-0.1.typelib \
    /usr/lib/aarch64-linux-gnu/girepository-1.0/GtkLayerShell-0.1.typelib; do
    [[ -f "$tl" ]] && have_ls=1 && break
  done
  if [[ "$have_ls" -eq 0 ]]; then
    echo "[Overlay] Installing Wayland layer-shell support for transparent Guide & above-fullscreen HUD..."
    if command -v dnf >/dev/null 2>&1; then
      dnf install -y --skip-unavailable gtk4-layer-shell gtk-layer-shell webkitgtk6.0 python3-cairo || true
    elif command -v pacman >/dev/null 2>&1; then
      pacman -Sy --needed --noconfirm gtk4-layer-shell gtk-layer-shell webkitgtk-6.0 python-cairo || true
    elif command -v apt-get >/dev/null 2>&1; then
      apt-get install -y gir1.2-gtk4layershell-1.0 gir1.2-gtklayershell-0.1 python3-cairo || true
    elif command -v zypper >/dev/null 2>&1; then
      zypper --non-interactive install --no-recommends typelib-1_0-Gtk4LayerShell-1_0 typelib-1_0-GtkLayerShell-0_1 python3-cairo || true
    fi
  fi
}

if [[ "$SKIP_DEPS" -eq 0 ]]; then
  install_packages
else
  ensure_wayland_overlay_packages
fi

umask 022

# Keep the previous installed version in /opt/buildslate-de.prev before replacing it
CREATED_PREV=0
PREV_VER=""
HERE_REAL="$(readlink -f "$HERE" 2>/dev/null || echo "$HERE")"
ROOT_REAL="$(readlink -f "$INSTALL_ROOT" 2>/dev/null || echo "$INSTALL_ROOT")"
if [[ -f "$INSTALL_ROOT/launcher.py" && "$HERE_REAL" != "$ROOT_REAL" ]]; then
  PREV_VER="$(read_launcher_version "$INSTALL_ROOT/launcher.py" || echo unknown)"
  echo "[2/4] Saving previous BuildSlateDE (v${PREV_VER}) into $PREV_ROOT before updating..."
  PREV_TMP="${PREV_ROOT}.tmp.$$"
  rm -rf "$PREV_TMP"
  cp -a "$INSTALL_ROOT" "$PREV_TMP"
  chmod -R a+rX "$PREV_TMP"
  rm -rf "$PREV_ROOT"
  mv "$PREV_TMP" "$PREV_ROOT"
  CREATED_PREV=1
else
  echo "[2/4] Copying BuildSlateDE runtime into $INSTALL_ROOT (SELinux & umask safe)..."
fi

mkdir -p "$INSTALL_ROOT/js" "$INSTALL_ROOT/session"
for f in launcher.py index.html styles.css icon.svg SETUP.txt install-de.sh update-de.sh install.py "Install Launcher" "Install Desktop Environment" "Update Desktop Environment"; do
  if [[ -f "$HERE/$f" ]]; then
    install -m 644 "$HERE/$f" "$INSTALL_ROOT/$f"
  fi
done
for jf in "$HERE"/js/*.js; do
  if [[ -f "$jf" ]]; then
    install -m 644 "$jf" "$INSTALL_ROOT/js/$(basename "$jf")"
  fi
done
for sf in "$HERE"/session/*; do
  if [[ -f "$sf" ]]; then
    install -m 644 "$sf" "$INSTALL_ROOT/session/$(basename "$sf")"
  fi
done
if [[ -d "$HERE/native" ]]; then
  rm -rf "$INSTALL_ROOT/native"
  cp -a "$HERE/native" "$INSTALL_ROOT/native"
  chmod -R a+rX "$INSTALL_ROOT/native"
  [[ -f "$INSTALL_ROOT/native/ui/shell/main.py" ]] && chmod 755 "$INSTALL_ROOT/native/ui/shell/main.py"
  [[ -f "$INSTALL_ROOT/native/packaging/install-native.sh" ]] && chmod 755 "$INSTALL_ROOT/native/packaging/install-native.sh"
  [[ -f "$INSTALL_ROOT/native/bin/buildslate-overlay-host" ]] && chmod 755 "$INSTALL_ROOT/native/bin/buildslate-overlay-host"

  mkdir -p /usr/local/bin /usr/share/applications
  cat > /usr/local/bin/buildslate-native-shell <<EOF
#!/usr/bin/env bash
exec python3 "$INSTALL_ROOT/native/ui/shell/main.py" "\$@"
EOF
  chmod 755 /usr/local/bin/buildslate-native-shell

  if [[ -x "$INSTALL_ROOT/native/bin/buildslate-overlay-host" ]]; then
    ln -sf "$INSTALL_ROOT/native/bin/buildslate-overlay-host" /usr/local/bin/buildslate-overlay-host
    command -v restorecon >/dev/null 2>&1 && restorecon -F /usr/local/bin/buildslate-overlay-host 2>/dev/null || true
  fi
  install -m 644 "$INSTALL_ROOT/native/packaging/buildslate-native-n0.desktop" /usr/share/applications/buildslate-native-n0.desktop

  # Reset ui-mode to native on install/update so the new native shell opens out of the box
  pair="$(resolve_target_user_home || true)"
  if [[ -n "$pair" ]]; then
    u_name="${pair%%|*}"
    u_home="${pair#*|}"
    u_state="$u_home/.local/state/buildslate-de"
    mkdir -p "$u_state" 2>/dev/null || true
    printf 'native\n' > "$u_state/ui-mode" 2>/dev/null || true
    chown -R "$u_name:$u_name" "$u_state" 2>/dev/null || true
  fi
fi
chmod -R a+rX "$INSTALL_ROOT"
for ex in \
  "$INSTALL_ROOT/launcher.py" \
  "$INSTALL_ROOT/install-de.sh" \
  "$INSTALL_ROOT/update-de.sh" \
  "$INSTALL_ROOT/install.py" \
  "$INSTALL_ROOT/Install Launcher" \
  "$INSTALL_ROOT/Install Desktop Environment" \
  "$INSTALL_ROOT/Update Desktop Environment" \
  "$INSTALL_ROOT/session/buildslate-de-session" \
  "$INSTALL_ROOT/session/buildslate-de-inner" \
  "$INSTALL_ROOT/session/buildslate-de-shell.py" \
  "$INSTALL_ROOT/session/buildslate-de-overlay.py" \
  "$INSTALL_ROOT/session/buildslate-de-recovery.py" \
  "$INSTALL_ROOT/session/buildslate-de-app-runner" \
  "$INSTALL_ROOT/native/ui/shell/main.py" \
  "$INSTALL_ROOT/native/bin/buildslate-overlay-host"; do
  [[ -f "$ex" ]] && chmod 755 "$ex"
done

echo "[3/4] Registering Wayland, X11, and XDG Portal desktop sessions..."
sync_system_session_files

# Install standalone buildslate-input service & /dev/uinput udev rule when bundled alongside buildslate-de
INPUT_SRC=""
for cand in "$HERE/../buildslate-input" "$HERE/buildslate-input"; do
  if [[ -f "$cand/install-input-system.sh" ]]; then
    INPUT_SRC="$cand"
    break
  fi
done
if [[ -n "$INPUT_SRC" ]]; then
  echo "Installing buildslate-input controller service and /dev/uinput udev rules..."
  bash "$INPUT_SRC/install-input-system.sh" --install || true
  pair="$(resolve_target_user_home || true)"
  if [[ -n "$pair" ]]; then
    t_user="${pair%%|*}"
    t_home="${pair#*|}"
    t_unit_dir="$t_home/.config/systemd/user"
    mkdir -p "$t_unit_dir" 2>/dev/null || true
    if [[ -f /opt/buildslate-input/systemd/buildslate-input.service ]]; then
      install -m 644 /opt/buildslate-input/systemd/buildslate-input.service "$t_unit_dir/buildslate-input.service" || true
      chown -R "$t_user:$t_user" "$t_home/.config/systemd" 2>/dev/null || true
    fi
    t_uid="$(id -u "$t_user" 2>/dev/null || true)"
    if [[ -n "$t_uid" && -d "/run/user/$t_uid" ]]; then
      t_bus="unix:path=/run/user/$t_uid/bus"
      sudo -u "$t_user" XDG_RUNTIME_DIR="/run/user/$t_uid" DBUS_SESSION_BUS_ADDRESS="$t_bus" \
        systemctl --user daemon-reload 2>/dev/null || true
      if sudo -u "$t_user" XDG_RUNTIME_DIR="/run/user/$t_uid" DBUS_SESSION_BUS_ADDRESS="$t_bus" \
        systemctl --user is-active --quiet buildslate-input.service 2>/dev/null; then
        echo "Restarting running buildslate-input service for $t_user..."
        sudo -u "$t_user" XDG_RUNTIME_DIR="/run/user/$t_uid" DBUS_SESSION_BUS_ADDRESS="$t_bus" \
          systemctl --user restart buildslate-input.service 2>/dev/null || true
      else
        sudo -u "$t_user" XDG_RUNTIME_DIR="/run/user/$t_uid" DBUS_SESSION_BUS_ADDRESS="$t_bus" \
          systemctl --user enable --now buildslate-input.service 2>/dev/null || true
      fi
    fi
  fi
fi

NEW_VER="$(read_launcher_version "$INSTALL_ROOT/launcher.py" || echo 0.7.41)"
if [[ "$CREATED_PREV" -eq 1 ]]; then
  write_pending_update_marker "$NEW_VER" "$PREV_VER"
fi

if [[ -n "$AUTOLOGIN_USER" ]] && [[ -d /etc/sddm.conf.d || -f /etc/sddm.conf ]]; then
  echo "[4/4] Configuring SDDM auto-login into BuildSlateDE for user '$AUTOLOGIN_USER'..."
  mkdir -p /etc/sddm.conf.d
  cat > "$SDDM_AUTOLOGIN_CONF" <<EOF
[Autologin]
User=$AUTOLOGIN_USER
Session=buildslate-de.desktop
Relogin=false
EOF
  chmod 644 "$SDDM_AUTOLOGIN_CONF"
else
  echo "[4/4] Desktop session registration complete."
fi

echo ""
"$SESSION_BIN" --check || true
echo ""
echo "BuildSlateDE v0.7.41 is now installed as a Native Linux Desktop Environment!"
if [[ "$CREATED_PREV" -eq 1 ]]; then
  echo "Previous version (v${PREV_VER}) was saved in $PREV_ROOT (settings in ~/.config were not touched)."
fi
echo "Log out and choose 'BuildSlateDE (Wayland)' on your SDDM/GDM/LightDM login screen."
echo "You can switch back to KDE Plasma or GNOME anytime from Power & Session -> Switch Desktop."
