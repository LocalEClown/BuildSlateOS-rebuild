#!/usr/bin/env bash
# Build buildslate-os-native-v<ver>-linux.tar.gz + .sha256 from repo root
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NATIVE_DIR="$(cd "$HERE/.." && pwd)"
REPO_ROOT="$(cd "$NATIVE_DIR/.." && pwd)"

APP_VER="$(sed -nE 's/^VERSION[[:space:]]*=[[:space:]]*["'\'']([^"'\'']+)["'\''].*/\1/p' "$NATIVE_DIR/version.py" | head -n 1)"
APP_VER="${APP_VER:-0.8.0-n0}"

chmod +x \
  "$NATIVE_DIR/ui/shell/main.py" \
  "$NATIVE_DIR/packaging/install-native.sh" \
  "$NATIVE_DIR/packaging/install-gui.py" \
  "$NATIVE_DIR/packaging/Install Native BuildSlateOS" \
  "$NATIVE_DIR/packaging/build-tarball.sh"

TAR_NAME="buildslate-os-native-v${APP_VER}-linux.tar.gz"
tar -C "$REPO_ROOT" \
  --exclude='__pycache__' \
  --exclude='*.pyc' \
  --exclude='native/overlay-host/build' \
  -czf "$REPO_ROOT/$TAR_NAME" native

(cd "$REPO_ROOT" && sha256sum "$TAR_NAME" > "${TAR_NAME}.sha256")
echo "Built $TAR_NAME"
cat "$REPO_ROOT/${TAR_NAME}.sha256"
