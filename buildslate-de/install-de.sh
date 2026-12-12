#!/usr/bin/env bash
# BuildSlateDE v0.7.16 — Native Linux Desktop Environment Installer
# Installs BuildSlateDE as a real login-screen Wayland & X11 Desktop Environment
# (SDDM / GDM / LightDM / Greetd) alongside your existing desktop (KDE/GNOME).
# Hardened for Fedora SELinux, umask safety, GTK4/WebKit6, and Wayland-only systems.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_ROOT="/opt/buildslate-de"
SESSION_BIN="/usr/local/bin/buildslate-de-session"
INNER_BIN="/usr/local/bin/buildslate-de-inner"
WAYLAND_DESKTOP="/usr/share/wayland-sessions/buildslate-de.desktop"
X11_DESKTOP="/usr/share/xsessions/buildslate-de-x11.desktop"
PORTAL_CONF="/usr/share/xdg-desktop-portal/buildslate-de-portals.conf"
SDDM_AUTOLOGIN_CONF="/etc/sddm.conf.d/50-buildslate-de.conf"

UNINSTALL=0
SKIP_DEPS=0
AUTOLOGIN_USER=""

for arg in "$@"; do
  case "$arg" in
    --uninstall) UNINSTALL=1 ;;
    --skip-deps) SKIP_DEPS=1 ;;
    --autologin=*) AUTOLOGIN_USER="${arg#*=}" ;;
    --help|-h)
      echo "Usage: sudo ./install-de.sh [--skip-deps] [--autologin=<username>] [--uninstall]"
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

if [[ "$UNINSTALL" -eq 1 ]]; then
  echo "Removing BuildSlateDE native Linux desktop session..."
  rm -rf "$INSTALL_ROOT"
  rm -f "$SESSION_BIN" "$INNER_BIN" "$WAYLAND_DESKTOP" "$X11_DESKTOP" "$PORTAL_CONF" "$SDDM_AUTOLOGIN_CONF"
  echo "BuildSlateDE removed cleanly. Your previous desktop environments (KDE/GNOME) remain intact."
  exit 0
fi

install_packages() {
  echo "[1/4] Installing native Wayland compositor & desktop dependencies..."
  if command -v dnf >/dev/null 2>&1; then
    dnf install -y --skip-unavailable \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber pipewire-pulseaudio NetworkManager bluez \
      power-profiles-daemon python3-gobject gtk4 gtk4-layer-shell webkitgtk6.0 gtk3 gtk-layer-shell webkit2gtk4.1 \
      mangohud openbox xsetroot xorg-x11-server-Xorg xorg-x11-xinit || true
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --needed --noconfirm \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber pipewire-pulse networkmanager bluez bluez-utils \
      power-profiles-daemon python-gobject gtk4-layer-shell gtk-layer-shell webkitgtk-6.0 webkit2gtk-4.1 mangohud openbox xorg-xsetroot || true
  elif command -v apt-get >/dev/null 2>&1; then
    apt-get update -y || true
    apt-get install -y \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber network-manager bluez power-profiles-daemon \
      python3-gi gir1.2-webkit-6.0 gir1.2-webkit2-4.1 gir1.2-gtk4layershell-1.0 gir1.2-gtklayershell-0.1 mangohud openbox x11-xserver-utils || true
  elif command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install --no-recommends \
      labwc wlr-randr wlrctl brightnessctl udiskie ydotool \
      xdg-desktop-portal xdg-desktop-portal-gtk xdg-desktop-portal-wlr \
      pipewire wireplumber NetworkManager bluez power-profiles-daemon \
      python3-gobject typelib-1_0-WebKit-6_0 typelib-1_0-WebKit2-4_1 typelib-1_0-Gtk4LayerShell-1_0 typelib-1_0-GtkLayerShell-0_1 mangohud openbox xsetroot || true
  else
    echo "Notice: Unrecognized package manager; skipping automatic package install."
    echo "Please ensure 'labwc' (or 'kwin_wayland'/'gamescope'/'openbox'), 'wlr-randr', 'pipewire', and 'xdg-desktop-portal-gtk' are installed."
  fi
}

if [[ "$SKIP_DEPS" -eq 0 ]]; then
  install_packages
fi

echo "[2/4] Copying BuildSlateDE runtime into $INSTALL_ROOT (SELinux & umask safe)..."
umask 022
mkdir -p "$INSTALL_ROOT/js" "$INSTALL_ROOT/session"
for f in launcher.py index.html styles.css icon.svg SETUP.txt; do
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
chmod -R a+rX "$INSTALL_ROOT"
chmod 755 \
  "$INSTALL_ROOT/launcher.py" \
  "$INSTALL_ROOT/session/buildslate-de-session" \
  "$INSTALL_ROOT/session/buildslate-de-inner" \
  "$INSTALL_ROOT/session/buildslate-de-shell.py" \
  "$INSTALL_ROOT/session/buildslate-de-overlay.py"

echo "[3/4] Registering Wayland, X11, and XDG Portal desktop sessions..."
# Install executables directly into /usr/local/bin so Fedora SELinux labels both as bin_t
mkdir -p /usr/local/bin /usr/share/wayland-sessions /usr/share/xsessions /usr/share/xdg-desktop-portal
rm -f "$SESSION_BIN" "$INNER_BIN"
install -m 755 "$INSTALL_ROOT/session/buildslate-de-session" "$SESSION_BIN"
install -m 755 "$INSTALL_ROOT/session/buildslate-de-inner" "$INNER_BIN"
install -m 644 "$INSTALL_ROOT/session/buildslate-de.desktop" "$WAYLAND_DESKTOP"
install -m 644 "$INSTALL_ROOT/session/buildslate-de-portals.conf" "$PORTAL_CONF"

# Only register the X11 session entry if Xorg is actually installed on this system
HAS_XORG=0
if command -v Xorg >/dev/null 2>&1 || [[ -x /usr/libexec/Xorg ]] || [[ -x /usr/bin/Xorg ]]; then
  HAS_XORG=1
  install -m 644 "$INSTALL_ROOT/session/buildslate-de-x11.desktop" "$X11_DESKTOP"
else
  rm -f "$X11_DESKTOP"
  echo "Notice: Xorg is not installed on this system; registered Wayland session only."
fi

# Restore proper SELinux file contexts on Fedora / RHEL / openSUSE so SDDM/GDM can execute the session cleanly
if command -v restorecon >/dev/null 2>&1; then
  restorecon -RF \
    "$INSTALL_ROOT" \
    "$SESSION_BIN" \
    "$INNER_BIN" \
    "$WAYLAND_DESKTOP" \
    "$PORTAL_CONF" 2>/dev/null || true
  if [[ "$HAS_XORG" -eq 1 ]]; then
    restorecon -F "$X11_DESKTOP" 2>/dev/null || true
  fi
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
echo "BuildSlateDE v0.7.16 is now installed as a Native Linux Desktop Environment!"
echo "Log out and choose 'BuildSlateDE (Wayland)' on your SDDM/GDM/LightDM login screen."
echo "You can switch back to KDE Plasma or GNOME anytime from Power & Session -> Switch Desktop."
