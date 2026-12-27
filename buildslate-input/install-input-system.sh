#!/usr/bin/env bash
# BuildSlateOS Controller Input Service — Privileged System Helper (run via pkexec)
# Installs or removes /etc/udev/rules.d/70-buildslate-input.rules, /etc/modules-load.d/uinput.conf,
# /opt/buildslate-input/, and /usr/local/bin/buildslate-input.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/buildslate-input"
BIN_PATH="/usr/local/bin/buildslate-input"
UDEV_RULE="/etc/udev/rules.d/70-buildslate-input.rules"
MODLOAD_CONF="/etc/modules-load.d/uinput.conf"

ACTION="install"
for arg in "$@"; do
  case "$arg" in
    --uninstall) ACTION="uninstall" ;;
    --install) ACTION="install" ;;
    --help|-h)
      echo "Usage: $0 [--install | --uninstall]"
      exit 0
      ;;
  esac
done

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  if command -v pkexec >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    exec pkexec "$0" "$@"
  elif command -v sudo >/dev/null 2>&1; then
    exec sudo "$0" "$@"
  else
    echo "Root privileges are required to install udev rules." >&2
    exit 1
  fi
fi

if [[ "$ACTION" == "uninstall" ]]; then
  rm -f "$UDEV_RULE" "$MODLOAD_CONF" "$BIN_PATH"
  rm -rf "$INSTALL_DIR"
  if command -v udevadm >/dev/null 2>&1; then
    udevadm control --reload-rules 2>/dev/null || true
    udevadm trigger --subsystem-match=misc --sysname-match=uinput 2>/dev/null || true
    udevadm trigger --subsystem-match=input 2>/dev/null || true
  fi
  echo "buildslate-input system files and udev rules removed cleanly."
  exit 0
fi

umask 022

mkdir -p "$INSTALL_DIR/buildslate_input/data" "$INSTALL_DIR/systemd" "$INSTALL_DIR/udev" /usr/local/bin /etc/udev/rules.d /etc/modules-load.d

HERE_REAL="$(readlink -f "$HERE" 2>/dev/null || echo "$HERE")"
DEST_REAL="$(readlink -f "$INSTALL_DIR" 2>/dev/null || echo "$INSTALL_DIR")"

if [[ "$HERE_REAL" != "$DEST_REAL" ]]; then
  for pyf in "$HERE"/buildslate_input/*.py; do
    [[ -f "$pyf" ]] && install -m 644 "$pyf" "$INSTALL_DIR/buildslate_input/$(basename "$pyf")"
  done
  if [[ -f "$HERE/buildslate_input/data/gamecontrollerdb.txt" ]]; then
    install -m 644 "$HERE/buildslate_input/data/gamecontrollerdb.txt" "$INSTALL_DIR/buildslate_input/data/gamecontrollerdb.txt"
  fi
  for extra in buildslate-input install-gui.py install-input-system.sh PROTOCOL.md README.md; do
    [[ -f "$HERE/$extra" ]] && install -m 644 "$HERE/$extra" "$INSTALL_DIR/$extra"
  done
  [[ -f "$HERE/systemd/buildslate-input.service" ]] && install -m 644 "$HERE/systemd/buildslate-input.service" "$INSTALL_DIR/systemd/buildslate-input.service"
  [[ -f "$HERE/udev/70-buildslate-input.rules" ]] && install -m 644 "$HERE/udev/70-buildslate-input.rules" "$INSTALL_DIR/udev/70-buildslate-input.rules"
fi

chmod 755 "$INSTALL_DIR/buildslate-input" "$INSTALL_DIR/install-gui.py" "$INSTALL_DIR/install-input-system.sh"
chmod -R a+rX "$INSTALL_DIR"

# Place executable entrypoint in /usr/local/bin for SELinux bin_t compatibility on Fedora
install -m 755 "$INSTALL_DIR/buildslate-input" "$BIN_PATH"

# Ensure uinput kernel module loads at boot and right now
printf 'uinput\n' > "$MODLOAD_CONF"
chmod 644 "$MODLOAD_CONF"
if command -v modprobe >/dev/null 2>&1; then
  modprobe uinput 2>/dev/null || true
fi

# Install udev rule and trigger immediate permission update without requiring reboot
install -m 644 "$INSTALL_DIR/udev/70-buildslate-input.rules" "$UDEV_RULE"
if command -v udevadm >/dev/null 2>&1; then
  udevadm control --reload-rules 2>/dev/null || true
  udevadm trigger --action=add --subsystem-match=misc --sysname-match=uinput 2>/dev/null || true
  udevadm trigger --action=change --subsystem-match=misc --sysname-match=uinput 2>/dev/null || true
  udevadm trigger --action=add --subsystem-match=input 2>/dev/null || true
  udevadm trigger --action=change --subsystem-match=input 2>/dev/null || true
  udevadm settle --timeout=3 2>/dev/null || true
fi

# Guarantee immediate /dev/uinput rw ACL for the invoking seat user even if logind uaccess lags
TARGET_USER=""
if [[ -n "${PKEXEC_UID:-}" && "${PKEXEC_UID:-0}" -ne 0 ]]; then
  TARGET_USER="$(getent passwd "$PKEXEC_UID" 2>/dev/null | cut -d: -f1 || true)"
elif [[ -n "${SUDO_USER:-}" && "${SUDO_USER:-}" != "root" ]]; then
  TARGET_USER="$SUDO_USER"
fi
if [[ -n "$TARGET_USER" && -e /dev/uinput ]] && command -v setfacl >/dev/null 2>&1; then
  setfacl -m "u:${TARGET_USER}:rw" /dev/uinput 2>/dev/null || true
fi
if [[ -n "$TARGET_USER" ]] && command -v setfacl >/dev/null 2>&1 && command -v udevadm >/dev/null 2>&1; then
  for evn in /dev/input/event*; do
    [[ -e "$evn" ]] || continue
    if udevadm info --query=property --name="$evn" 2>/dev/null | grep -q '^ID_INPUT_KEYBOARD=1$'; then
      setfacl -m "u:${TARGET_USER}:r" "$evn" 2>/dev/null || true
    fi
  done
fi

# Apply Fedora SELinux file contexts if available
if command -v restorecon >/dev/null 2>&1; then
  restorecon -RF "$INSTALL_DIR" "$BIN_PATH" "$UDEV_RULE" "$MODLOAD_CONF" 2>/dev/null || true
fi

echo "Installed /opt/buildslate-input, /usr/local/bin/buildslate-input, and $UDEV_RULE."
