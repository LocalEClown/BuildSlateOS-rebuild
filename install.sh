#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${1:-}" == "--de" || "${1:-}" == "--desktop-environment" ]]; then
  shift
  if [[ -f "$HERE/buildslate-de/install-de.sh" ]]; then
    exec bash "$HERE/buildslate-de/install-de.sh" "$@"
  elif [[ -f "$HERE/couch-launcher/install-de.sh" ]]; then
    exec bash "$HERE/couch-launcher/install-de.sh" "$@"
  elif [[ -f "$HERE/install-de.sh" ]]; then
    exec bash "$HERE/install-de.sh" "$@"
  else
    echo "Error: Could not find install-de.sh" >&2
    exit 1
  fi
fi

if [[ -f "$HERE/buildslate-de/launcher.py" ]]; then
  exec python3 "$HERE/buildslate-de/launcher.py" --install "$@"
elif [[ -f "$HERE/couch-launcher/launcher.py" ]]; then
  exec python3 "$HERE/couch-launcher/launcher.py" --install "$@"
elif [[ -f "$HERE/launcher.py" ]]; then
  exec python3 "$HERE/launcher.py" --install "$@"
else
  echo "Error: Could not find buildslate-de/launcher.py next to install.sh" >&2
  exit 1
fi
