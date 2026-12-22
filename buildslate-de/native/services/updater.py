"""Honest GitHub update checker & updater launcher for BuildSlateOS Native.

Reuses the existing buildslate-de/update-de.sh script so SHA-256 verification,
.prev backups, and dependency checks stay in one single place.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

DEFAULT_REPO = "LocalEClown/BuildSlateOS-rebuild"


@dataclass(frozen=True)
class UpdateCheckResult:
    ok: bool
    update_available: bool
    current_version: str
    latest_version: str
    message: str


def parse_semver(raw: str) -> Tuple[int, int, int]:
    m = re.search(r"(\d+)\.(\d+)\.(\d+)", str(raw or ""))
    if not m:
        return (0, 0, 0)
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def _fetch_latest_github_version(repo: str, current_version: str, timeout: float = 8.0) -> Tuple[str, str]:
    headers = {"User-Agent": f"BuildSlateOS-Native/{current_version}"}
    best_sv = (0, 0, 0)
    best_tag = ""
    last_err = ""

    # 1. Check GitHub Releases
    try:
        req = urllib.request.Request(
            f"https://api.github.com/repos/{repo}/releases?per_page=10",
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            releases = json.loads(resp.read().decode("utf-8", errors="replace"))
        if isinstance(releases, list):
            for rel in releases:
                if not isinstance(rel, dict) or rel.get("draft"):
                    continue
                tag = str(rel.get("tag_name") or "").strip()
                sv = parse_semver(tag)
                if sv > best_sv:
                    best_sv = sv
                    best_tag = f"{sv[0]}.{sv[1]}.{sv[2]}"
    except Exception as exc:
        last_err = str(exc)

    # 2. Fallback to default branch launcher.py VERSION
    if best_sv <= parse_semver(current_version):
        try:
            req = urllib.request.Request(
                f"https://raw.githubusercontent.com/{repo}/main/buildslate-de/launcher.py",
                headers=headers,
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                head = resp.read(6144).decode("utf-8", errors="replace")
            m = re.search(r'^VERSION\s*=\s*["\']([^"\']+)["\']', head, re.M)
            if m:
                sv = parse_semver(m.group(1))
                if sv > best_sv:
                    best_sv = sv
                    best_tag = f"{sv[0]}.{sv[1]}.{sv[2]}"
                    last_err = ""
        except Exception as exc:
            if not last_err:
                last_err = str(exc)

    return best_tag, last_err


def check_for_updates(
    current_version: str,
    repo: str = DEFAULT_REPO,
    fetch_fn=None,
) -> UpdateCheckResult:
    """Check GitHub for a newer BuildSlateOS release without faking results."""
    fetcher = _fetch_latest_github_version if fetch_fn is None else fetch_fn
    latest, err = fetcher(repo, current_version)
    cur_sv = parse_semver(current_version)
    lat_sv = parse_semver(latest)

    if not latest:
        detail = f" ({err})" if err else ""
        return UpdateCheckResult(
            ok=False,
            update_available=False,
            current_version=current_version,
            latest_version="",
            message=f"Could not check GitHub for updates{detail}.",
        )

    if lat_sv > cur_sv:
        return UpdateCheckResult(
            ok=True,
            update_available=True,
            current_version=current_version,
            latest_version=latest,
            message=f"Update available: v{latest} (installed: v{current_version}). Press Confirm to install.",
        )

    return UpdateCheckResult(
        ok=True,
        update_available=False,
        current_version=current_version,
        latest_version=latest,
        message=f"You are up to date (v{current_version}).",
    )


def find_updater_script(app_root: Optional[Path] = None) -> Optional[Path]:
    candidates = []
    if app_root is not None:
        candidates.append(app_root / "update-de.sh")
    env_home = os.environ.get("BUILDSLATE_DE_HOME", "").strip()
    if env_home:
        candidates.append(Path(env_home) / "update-de.sh")
    candidates.extend([
        Path("/opt/buildslate-de/update-de.sh"),
        Path.home() / ".local" / "share" / "buildslate-de" / "update-de.sh",
    ])
    for cand in candidates:
        if cand.is_file():
            return cand
    return None
