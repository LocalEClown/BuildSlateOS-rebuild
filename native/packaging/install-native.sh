#!/usr/bin/env bash
# BuildSlateOS Native (v0.8.0-n0) Installer, Updater, Rollback & Uninstaller
# Installs into /opt/buildslate-native alongside legacy /opt/buildslate-de (v0.7.41),
# which is NEVER modified or removed.
# Supports .prev folder-swap rollback and writes a pending-update marker for the
# 15-second startup watchdog.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NATIVE_SRC="$(cd "$HERE/.." && pwd)"
INSTALL_ROOT="/opt/buildslate-native"
PREV_ROOT="/opt/buildslate-native.prev"
SHELL_BIN="/usr/local/bin/buildslate-native-shell"
OVERLAY_BIN="/usr/local/bin/buildslate-overlay-host"
DESKTOP_ENTRY="/usr/share/applications/buildslate-native-n0.desktop"
PORTAL_CONF="/usr/share/xdg-desktop-portal/buildslate-native-portals.conf"

UNINSTALL=0
ROLLBACK=0
SKIP_DEPS=0

for arg in "$@"; do
  case "$arg" in
    --uninstall) UNINSTALL=1 ;;
    --rollback) ROLLBACK=1 ;;
    --skip-deps) SKIP_DEPS=1 ;;
    --help|-h)
      echo "Usage: sudo ./install-native.sh [--skip-deps] [--rollback] [--uninstall]"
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
    echo "Please run this installer as root (e.g. sudo ./install-native.sh)." >&2
    exit 1
  fi
fi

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

read_native_version() {
  local vp="$1"
  if [[ -f "$vp" ]]; then
    sed -nE 's/^VERSION[[:space:]]*=[[:space:]]*["'\'']([^"'\'']+)["'\''].*/\1/p' "$vp" | head -n 1
  fi
}

write_pending_update_marker() {
  local new_ver="$1" prev_ver="$2"
  local pair uname uhome state_dir marker
  pair="$(resolve_target_user_home || true)"
  [[ -z "$pair" ]] && return 0
  uname="${pair%%|*}"
  uhome="${pair#*|}"
  state_dir="$uhome/.local/state/buildslate-native"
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
  marker="$uhome/.local/state/buildslate-native/pending-update"
  rm -f "$marker" 2>/dev/null || true
}

sync_symlinks_and_desktop() {
  mkdir -p /usr/local/bin /usr/share/applications /usr/share/xdg-desktop-portal
  cat > "$SHELL_BIN" <<EOF
#!/usr/bin/env bash
exec python3 "$INSTALL_ROOT/ui/shell/main.py" "\$@"
EOF
  chmod 755 "$SHELL_BIN"

  if [[ -x "$INSTALL_ROOT/bin/buildslate-overlay-host" ]]; then
    ln -sf "$INSTALL_ROOT/bin/buildslate-overlay-host" "$OVERLAY_BIN"
  elif [[ -x "$INSTALL_ROOT/overlay-host/build/buildslate-overlay-host" ]]; then
    ln -sf "$INSTALL_ROOT/overlay-host/build/buildslate-overlay-host" "$OVERLAY_BIN"
  fi

  install -m 644 "$INSTALL_ROOT/packaging/buildslate-native-n0.desktop" "$DESKTOP_ENTRY"
  install -m 644 "$INSTALL_ROOT/packaging/buildslate-native-portals.conf" "$PORTAL_CONF"

  if command -v restorecon >/dev/null 2>&1; then
    restorecon -RF "$INSTALL_ROOT" "$SHELL_BIN" "$DESKTOP_ENTRY" "$PORTAL_CONF" 2>/dev/null || true
    [[ -e "$OVERLAY_BIN" ]] && restorecon -F "$OVERLAY_BIN" 2>/dev/null || true
    [[ -d "$PREV_ROOT" ]] && restorecon -RF "$PREV_ROOT" 2>/dev/null || true
  fi
}

if [[ "$UNINSTALL" -eq 1 ]]; then
  echo "Removing BuildSlateOS Native from $INSTALL_ROOT..."
  rm -rf "$INSTALL_ROOT" "$PREV_ROOT"
  rm -f "$SHELL_BIN" "$OVERLAY_BIN" "$DESKTOP_ENTRY" "$PORTAL_CONF"
  clear_pending_update_marker
  echo "BuildSlateOS Native removed. Legacy BuildSlateDE (/opt/buildslate-de) and ~/.config/buildslate-de/ remain untouched."
  exit 0
fi

if [[ "$ROLLBACK" -eq 1 ]]; then
  if [[ ! -f "$PREV_ROOT/version.py" ]]; then
    echo "Error: No previous version found in $PREV_ROOT to roll back to." >&2
    exit 1
  fi
  echo "Rolling back BuildSlateOS Native to $PREV_ROOT..."
  SWAP_TMP="${INSTALL_ROOT}.swap.$$"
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
  sync_symlinks_and_desktop
  clear_pending_update_marker
  RESTORED_VER="$(read_native_version "$INSTALL_ROOT/version.py" || echo unknown)"
  echo "Rollback complete! Active BuildSlateOS Native version is now v${RESTORED_VER}."
  exit 0
fi

if [[ "$SKIP_DEPS" -eq 0 ]] && command -v dnf >/dev/null 2>&1; then
  echo "[1/3] Installing Qt6/PySide6/LayerShellQt runtime dependencies (Fedora)..."
  dnf install -y --skip-unavailable \
    python3-pyside6 qt6-qtdeclarative layer-shell-qt \
    xdg-desktop-portal-kde python3-dasbus || true
fi

umask 022

CREATED_PREV=0
PREV_VER=""
SRC_REAL="$(readlink -f "$NATIVE_SRC" 2>/dev/null || echo "$NATIVE_SRC")"
ROOT_REAL="$(readlink -f "$INSTALL_ROOT" 2>/dev/null || echo "$INSTALL_ROOT")"
if [[ -f "$INSTALL_ROOT/version.py" && "$SRC_REAL" != "$ROOT_REAL" ]]; then
  PREV_VER="$(read_native_version "$INSTALL_ROOT/version.py" || echo unknown)"
  echo "[2/3] Saving previous BuildSlateOS Native (v${PREV_VER}) into $PREV_ROOT..."
  PREV_TMP="${PREV_ROOT}.tmp.$$"
  rm -rf "$PREV_TMP"
  cp -a "$INSTALL_ROOT" "$PREV_TMP"
  chmod -R a+rX "$PREV_TMP"
  rm -rf "$PREV_ROOT"
  mv "$PREV_TMP" "$PREV_ROOT"
  CREATED_PREV=1
else
  echo "[2/3] Installing BuildSlateOS Native into $INSTALL_ROOT..."
fi

STAGE_TMP="${INSTALL_ROOT}.new.$$"
rm -rf "$STAGE_TMP"
mkdir -p "$STAGE_TMP"
cp -a "$NATIVE_SRC"/. "$STAGE_TMP/"
find "$STAGE_TMP" -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null || true
chmod -R a+rX "$STAGE_TMP"
[[ -f "$STAGE_TMP/ui/shell/main.py" ]] && chmod 755 "$STAGE_TMP/ui/shell/main.py"
[[ -f "$STAGE_TMP/packaging/install-native.sh" ]] && chmod 755 "$STAGE_TMP/packaging/install-native.sh"
[[ -f "$STAGE_TMP/packaging/install-gui.py" ]] && chmod 755 "$STAGE_TMP/packaging/install-gui.py"
[[ -f "$STAGE_TMP/packaging/Install Native BuildSlateOS" ]] && chmod 755 "$STAGE_TMP/packaging/Install Native BuildSlateOS"
[[ -f "$STAGE_TMP/bin/buildslate-overlay-host" ]] && chmod 755 "$STAGE_TMP/bin/buildslate-overlay-host"

rm -rf "$INSTALL_ROOT"
mv "$STAGE_TMP" "$INSTALL_ROOT"

echo "[3/3] Registering launcher and KDE-preferred portal config..."
sync_symlinks_and_desktop

NEW_VER="$(read_native_version "$INSTALL_ROOT/version.py" || echo 0.8.0-n0)"
if [[ "$CREATED_PREV" -eq 1 ]]; then
  write_pending_update_marker "$NEW_VER" "$PREV_VER"
fi

echo ""
echo "BuildSlateOS Native v${NEW_VER} installed into $INSTALL_ROOT!"
echo "Legacy BuildSlateDE (/opt/buildslate-de) and ~/.config/buildslate-de/ were NOT modified."
echo "Open 'BuildSlateOS Native (N0-B Self-Check)' from your app menu to run the ProDesk checks."
