#!/usr/bin/env bash
# BuildSlateDE v0.7.41 — In-Place Native Linux Desktop Environment Updater
# Updates an existing BuildSlateDE System (/opt/buildslate-de) and/or App-Mode
# (~/.local/share/buildslate-de) installation in place WITHOUT uninstalling,
# WITHOUT touching ~/.config/buildslate-de/ settings, and WITH automatic
# previous-version backups (.prev) for safe rollback.
#
# Modes:
#   ./update-de.sh                -> Updates from this extracted folder (or checks GitHub if run from /opt/buildslate-de)
#   ./update-de.sh --online       -> Downloads latest release/tag/branch from configured GitHub repo and updates in place
#   ./update-de.sh --check        -> Checks GitHub for a newer version without installing
#   ./update-de.sh --repo=o/r     -> Overrides the GitHub repository (owner/repo) for --online / --check
#   ./update-de.sh --with-deps    -> Also refreshes system packages via dnf/pacman/apt/zypper
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_ROOT="/opt/buildslate-de"
DEFAULT_REPO="LocalEClown/BuildSlateOS-rebuild"

ONLINE=0
CHECK_ONLY=0
WITH_DEPS=0
ALLOW_UNVERIFIED=0
REPO_OVERRIDE=""

for arg in "$@"; do
  case "$arg" in
    --online|--github) ONLINE=1 ;;
    --check) ONLINE=1; CHECK_ONLY=1 ;;
    --with-deps) WITH_DEPS=1 ;;
    --allow-unverified) ALLOW_UNVERIFIED=1 ;;
    --repo=*) REPO_OVERRIDE="${arg#*=}" ;;
    --help|-h)
      cat <<'USAGE'
BuildSlateDE In-Place Updater
Usage: ./update-de.sh [options]

Options:
  (no args)          Update existing BuildSlateDE in place from this folder
                     (automatically switches to --online if run from /opt/buildslate-de)
  --online           Check configured GitHub repo, download latest build, and update in place
  --check            Check configured GitHub repo for updates without installing
  --repo=owner/repo  Override GitHub repository for --online / --check
  --with-deps        Also refresh OS packages (dnf/pacman/apt/zypper)
  --allow-unverified Allow installing a GitHub archive without a .sha256 checksum
  --help, -h         Show this help
USAGE
      exit 0
      ;;
  esac
done

read_launcher_version() {
  local lp="$1"
  if [[ -f "$lp" ]]; then
    sed -nE 's/^VERSION[[:space:]]*=[[:space:]]*["'\'']([^"'\'']+)["'\''].*/\1/p' "$lp" | head -n 1
  fi
}

resolve_desktop_user() {
  local uname="" uhome=""
  if [[ -n "${PKEXEC_UID:-}" && "${PKEXEC_UID}" != "0" ]]; then
    uname="$(getent passwd "$PKEXEC_UID" 2>/dev/null | cut -d: -f1 || true)"
    uhome="$(getent passwd "$PKEXEC_UID" 2>/dev/null | cut -d: -f6 || true)"
  elif [[ -n "${SUDO_USER:-}" && "${SUDO_USER}" != "root" ]]; then
    uname="$SUDO_USER"
    uhome="$(getent passwd "$SUDO_USER" 2>/dev/null | cut -d: -f6 || true)"
  else
    uname="${USER:-$(id -un)}"
    uhome="${HOME:-$(getent passwd "$uname" 2>/dev/null | cut -d: -f6 || true)}"
  fi
  printf '%s|%s\n' "$uname" "$uhome"
}

HERE_REAL="$(readlink -f "$HERE" 2>/dev/null || echo "$HERE")"
ROOT_REAL="$(readlink -f "$INSTALL_ROOT" 2>/dev/null || echo "$INSTALL_ROOT")"

# If run directly from the installed /opt/buildslate-de folder, switch to --online GitHub mode
if [[ "$HERE_REAL" == "$ROOT_REAL" && "$ONLINE" -eq 0 ]]; then
  ONLINE=1
fi

USER_PAIR="$(resolve_desktop_user)"
TARGET_USER="${USER_PAIR%%|*}"
TARGET_HOME="${USER_PAIR#*|}"

if [[ "$ONLINE" -eq 1 ]]; then
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: python3 is required for online GitHub updates." >&2
    exit 1
  fi

  CUR_VER="$(read_launcher_version "$INSTALL_ROOT/launcher.py" || true)"
  if [[ -z "$CUR_VER" && -f "$TARGET_HOME/.local/share/buildslate-de/launcher.py" ]]; then
    CUR_VER="$(read_launcher_version "$TARGET_HOME/.local/share/buildslate-de/launcher.py" || true)"
  fi
  if [[ -z "$CUR_VER" ]]; then
    CUR_VER="$(read_launcher_version "$HERE/launcher.py" || echo 0.0.0)"
  fi

  TMP_WORK="$(mktemp -d -t buildslate-de-updater-XXXXXX)"
  cleanup_tmp() { rm -rf "$TMP_WORK"; }
  trap cleanup_tmp EXIT

  echo "============================================================"
  echo "  BuildSlateDE Online Updater (Current: v${CUR_VER})"
  echo "============================================================"

  RESULT_ENV="$TMP_WORK/result.env"
  python3 - "$CUR_VER" "$DEFAULT_REPO" "$REPO_OVERRIDE" "$TARGET_HOME" "$TMP_WORK" "$CHECK_ONLY" "$ALLOW_UNVERIFIED" "$RESULT_ENV" <<'PYEOF'
import hashlib, hmac, json, os, re, sys, tarfile, urllib.error, urllib.parse, urllib.request

cur_ver, default_repo, repo_override, target_home, tmp_work, check_only_s, allow_unv_s, out_env = sys.argv[1:9]
check_only = (check_only_s == "1")
allow_unverified = (allow_unv_s == "1")

OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
ALLOWED_HOSTS = {
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "codeload.github.com",
    "raw.githubusercontent.com",
    "api.github.com",
}

def norm_repo(raw):
    s = str(raw or "").strip()
    if not s:
        return ""
    if any(ch.isspace() or ord(ch) < 33 or ord(ch) > 126 for ch in s):
        raise ValueError("Repository contains invalid characters.")
    if "://" in s or s.lower().startswith("github.com/") or s.lower().startswith("www.github.com/"):
        p = urllib.parse.urlparse(s if "://" in s else ("https://" + s))
        if (p.hostname or "").lower() not in ("github.com", "www.github.com"):
            raise ValueError("Only github.com repositories are supported.")
        parts = [x for x in (p.path or "").split("/") if x]
    else:
        parts = [x for x in s.strip("/").split("/") if x]
    if len(parts) < 2:
        raise ValueError("Use 'owner/repo' or 'https://github.com/owner/repo'.")
    o, r = parts[0].strip(), parts[1].strip()
    if r.lower().endswith(".git"):
        r = r[:-4]
    if not o or not r or r in (".", "..") or ".." in r:
        raise ValueError("Invalid repository name.")
    if not OWNER_RE.match(o) or not REPO_RE.match(r):
        raise ValueError("Invalid owner/repository characters.")
    return "%s/%s" % (o, r)

def parse_semver(tag):
    raw = str(tag or "").strip()
    m = re.match(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?", raw, re.I)
    if not m:
        m = re.search(r"(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?", raw, re.I)
    if not m:
        return (0, 0, 0)
    return tuple(int(m.group(i) or 0) for i in (1, 2, 3))

def resolve_repo():
    if repo_override:
        return norm_repo(repo_override)
    env_r = (os.environ.get("BUILDSLATE_UPDATE_REPO") or "").strip()
    if env_r:
        try:
            return norm_repo(env_r)
        except ValueError:
            pass
    cfg_path = os.path.join(target_home, ".config", "buildslate-de", "config.json")
    if os.path.isfile(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8", errors="ignore") as f:
                cfg = json.load(f)
            r = ((cfg.get("desktop_env") or {}).get("updateRepo") or "").strip()
            if r:
                return norm_repo(r)
        except Exception:
            pass
    return default_repo

def get_json(url, timeout=10.0):
    req = urllib.request.Request(url, headers={"User-Agent": "BuildSlateDE-Updater/" + cur_ver, "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace")), 200, ""
    except urllib.error.HTTPError as e:
        return None, int(getattr(e, "code", 0) or 0), str(e)
    except Exception as e:
        return None, 0, str(e)

def is_allowed_url(u, repo):
    p = urllib.parse.urlparse(str(u or "").strip())
    if p.scheme.lower() != "https":
        return False
    h = (p.hostname or "").lower()
    if h not in ALLOWED_HOSTS:
        return False
    pl = (p.path or "").lower()
    rl = repo.lower()
    if h in ("github.com", "codeload.github.com", "raw.githubusercontent.com") and not pl.startswith("/" + rl + "/"):
        return False
    if h == "api.github.com" and not pl.startswith("/repos/" + rl + "/"):
        return False
    return True

def parse_sha256(txt, fname=""):
    base = os.path.basename(fname).lower()
    cands = []
    for line in str(txt or "").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = re.match(r"^([0-9a-fA-F]{64})(?:\s+\*?(.+))?$", s)
        if m:
            cands.append((m.group(1).lower(), os.path.basename((m.group(2) or "").strip()).lower()))
    for d, fn in cands:
        if base and fn == base:
            return d
    if len(cands) == 1:
        return cands[0][0]
    for d, fn in cands:
        if fn.endswith(".tar.gz"):
            return d
    return ""

try:
    repo = resolve_repo()
except ValueError as e:
    print("Error:", e, file=sys.stderr)
    sys.exit(2)

print(f"Checking GitHub repository: {repo} ...")
cur_sv = parse_semver(cur_ver)
best = None
reachable = False
last_err = ""

rels, rcode, rerr = get_json(f"https://api.github.com/repos/{repo}/releases?per_page=15")
if rcode == 200 and isinstance(rels, list):
    reachable = True
    for rel in rels:
        if not isinstance(rel, dict) or rel.get("draft"):
            continue
        traw = str(rel.get("tag_name") or "").strip()
        nraw = str(rel.get("name") or "").strip()
        sv = parse_semver(traw) or parse_semver(nraw)
        assets = rel.get("assets") if isinstance(rel.get("assets"), list) else []
        a_url = ""
        for a in assets:
            nm = str(a.get("name") or "").lower()
            dl = str(a.get("browser_download_url") or "").strip()
            if dl and nm.endswith(".tar.gz") and ("linux" in nm or "buildslate" in nm):
                a_url = dl
                break
        if not a_url:
            for a in assets:
                nm = str(a.get("name") or "").lower()
                dl = str(a.get("browser_download_url") or "").strip()
                if dl and nm.endswith(".tar.gz"):
                    a_url = dl
                    break
        if not a_url and traw:
            a_url = f"https://github.com/{repo}/archive/refs/tags/{urllib.parse.quote(traw, safe='')}.tar.gz"
        c_url = ""
        tbase = os.path.basename(urllib.parse.urlparse(a_url).path).lower() if a_url else ""
        for a in assets:
            nm = str(a.get("name") or "").lower()
            dl = str(a.get("browser_download_url") or "").strip()
            if dl and (nm in (tbase + ".sha256", tbase + ".sha256sum") or nm.endswith(".sha256") or nm.endswith(".sha256sum")):
                c_url = dl
                if nm in (tbase + ".sha256", tbase + ".sha256sum"):
                    break
        cand = {"sv": sv, "tag": f"v{sv[0]}.{sv[1]}.{sv[2]}" if sv > (0, 0, 0) else (traw or "latest"), "asset": a_url, "sha": c_url, "src": "release", "pre": bool(rel.get("prerelease"))}
        if best is None or cand["sv"] > best["sv"] or (cand["sv"] == best["sv"] and best["pre"] and not cand["pre"]):
            best = cand
else:
    last_err = rerr

if best is None or best["sv"] <= cur_sv:
    tags, tcode, terr = get_json(f"https://api.github.com/repos/{repo}/tags?per_page=20")
    if tcode == 200 and isinstance(tags, list):
        reachable = True
        for t in tags:
            tn = str((t or {}).get("name") or "").strip()
            sv = parse_semver(tn)
            if sv > (0, 0, 0) and (best is None or sv > best["sv"]):
                best = {"sv": sv, "tag": f"v{sv[0]}.{sv[1]}.{sv[2]}", "asset": f"https://github.com/{repo}/archive/refs/tags/{urllib.parse.quote(tn, safe='')}.tar.gz", "sha": "", "src": "tag", "pre": False}
    elif not reachable and terr:
        last_err = terr

if best is None or best["sv"] <= cur_sv:
    meta, mcode, merr = get_json(f"https://api.github.com/repos/{repo}", timeout=8.0)
    branch = "main"
    if mcode == 200 and isinstance(meta, dict):
        reachable = True
        branch = str(meta.get("default_branch") or "main").strip() or "main"
    elif not reachable and merr:
        last_err = merr
    branch = re.sub(r"[^A-Za-z0-9._/-]", "", branch).strip("/") or "main"
    try:
        req = urllib.request.Request(f"https://raw.githubusercontent.com/{repo}/{branch}/buildslate-de/launcher.py", headers={"User-Agent": "BuildSlateDE-Updater/" + cur_ver})
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            head = resp.read(6144).decode("utf-8", errors="replace")
        reachable = True
        m = re.search(r'^VERSION\s*=\s*["\']([^"\']+)["\']', head, re.M)
        if m:
            sv = parse_semver(m.group(1))
            if sv > (0, 0, 0) and (best is None or sv > best["sv"]):
                tag = f"v{sv[0]}.{sv[1]}.{sv[2]}"
                a_url = f"https://github.com/{repo}/archive/refs/heads/{branch}.tar.gz"
                c_url = ""
                tar_nm = f"buildslate-de-{tag}-linux.tar.gz"
                sha_probe = f"https://raw.githubusercontent.com/{repo}/{branch}/{tar_nm}.sha256"
                try:
                    sreq = urllib.request.Request(sha_probe, headers={"User-Agent": "BuildSlateDE-Updater/" + cur_ver})
                    with urllib.request.urlopen(sreq, timeout=5.0) as sresp:
                        if parse_sha256(sresp.read(4096).decode("utf-8", errors="replace"), tar_nm):
                            a_url = f"https://github.com/{repo}/raw/{branch}/{tar_nm}"
                            c_url = sha_probe
                except Exception:
                    pass
                best = {"sv": sv, "tag": tag, "asset": a_url, "sha": c_url, "src": f"branch:{branch}", "pre": False}
    except Exception:
        pass

if not reachable:
    print(f"Error: Could not reach GitHub repo '{repo}' ({last_err or 'network error'}).", file=sys.stderr)
    sys.exit(1)

if best is None or best["sv"] <= cur_sv:
    print(f"BuildSlateDE is already up to date (Installed: v{cur_ver}, Latest on {repo}: {best['tag'] if best else 'v' + cur_ver}).")
    with open(out_env, "w", encoding="utf-8") as f:
        f.write("up_to_date\n\n")
    sys.exit(0)

print(f"Update found on {repo}: {best['tag']} (source: {best['src']}, installed: v{cur_ver})")
if check_only:
    with open(out_env, "w", encoding="utf-8") as f:
        f.write("update_available\n\n")
    sys.exit(0)

if not is_allowed_url(best["asset"], repo):
    print("Error: Refused download URL outside allowed GitHub hosts.", file=sys.stderr)
    sys.exit(1)

archive_path = os.path.join(tmp_work, "update.tar.gz")
print(f"Downloading {best['asset']} ...")
req = urllib.request.Request(best["asset"], headers={"User-Agent": "BuildSlateDE-Updater/" + cur_ver})
with urllib.request.urlopen(req, timeout=90) as resp, open(archive_path, "wb") as out_f:
    while True:
        chunk = resp.read(65536)
        if not chunk:
            break
        out_f.write(chunk)

h = hashlib.sha256()
with open(archive_path, "rb") as f:
    for chunk in iter(lambda: f.read(65536), b""):
        h.update(chunk)
actual_sha = h.hexdigest().lower()

if best["sha"] and is_allowed_url(best["sha"], repo):
    print("Verifying SHA-256 checksum...")
    sreq = urllib.request.Request(best["sha"], headers={"User-Agent": "BuildSlateDE-Updater/" + cur_ver})
    with urllib.request.urlopen(sreq, timeout=15) as sresp:
        expected_sha = parse_sha256(sresp.read(65536).decode("utf-8", errors="replace"), os.path.basename(urllib.parse.urlparse(best["asset"]).path))
    if not expected_sha or not hmac.compare_digest(actual_sha, expected_sha):
        print(f"Error: SHA-256 mismatch! Expected {expected_sha or 'none'}, got {actual_sha}. Aborting.", file=sys.stderr)
        sys.exit(1)
    print(f"SHA-256 verified OK ({actual_sha[:16]}...).")
else:
    print(f"Warning: No .sha256 checksum file found for {best['tag']} (archive SHA-256: {actual_sha}).")
    if not allow_unverified:
        if sys.stdin.isatty():
            ans = input("Continue installing without checksum? [y/N]: ").strip().lower()
            if ans not in ("y", "yes"):
                print("Update cancelled.")
                sys.exit(1)
        else:
            print("Aborting in non-interactive mode (pass --allow-unverified to install without checksum).", file=sys.stderr)
            sys.exit(1)

extract_dir = os.path.join(tmp_work, "extracted")
os.makedirs(extract_dir, exist_ok=True)
with tarfile.open(archive_path, "r:gz") as tf:
    base_abs = os.path.abspath(extract_dir)
    for m in tf.getmembers():
        m_abs = os.path.abspath(os.path.join(base_abs, m.name))
        if not (m_abs == base_abs or m_abs.startswith(base_abs + os.sep)):
            raise ValueError(f"Unsafe path in archive: {m.name}")
    tf.extractall(extract_dir)

src_de = ""
for dp, _dns, fns in os.walk(extract_dir):
    if "launcher.py" in fns and ("install-de.sh" in fns or os.path.basename(dp) == "buildslate-de"):
        src_de = dp
        break
if not src_de:
    print("Error: Downloaded archive did not contain buildslate-de files.", file=sys.stderr)
    sys.exit(1)

if "\n" in src_de or "\r" in src_de:
    raise ValueError("Unsafe newline character in extracted path.")

with open(out_env, "w", encoding="utf-8") as f:
    f.write("ready\n")
    f.write(src_de + "\n")
PYEOF

  STATUS=""
  SRC_DE=""
  if [[ -f "$RESULT_ENV" ]]; then
    {
      IFS= read -r STATUS || true
      IFS= read -r SRC_DE || true
    } < "$RESULT_ENV"
  fi
  if [[ "$STATUS" != "ready" || -z "$SRC_DE" ]]; then
    exit 0
  fi

  EXTRA=()
  [[ "$WITH_DEPS" -eq 1 ]] && EXTRA+=(--with-deps)
  if [[ -f "$SRC_DE/update-de.sh" ]]; then
    chmod +x "$SRC_DE/update-de.sh" 2>/dev/null || true
    exec bash "$SRC_DE/update-de.sh" "${EXTRA[@]}"
  else
    chmod +x "$SRC_DE/install-de.sh" 2>/dev/null || true
    if [[ "$WITH_DEPS" -eq 1 ]]; then
      exec bash "$SRC_DE/install-de.sh"
    else
      exec bash "$SRC_DE/install-de.sh" --skip-deps
    fi
  fi
fi

# ---------- Local Folder In-Place Update ----------
if [[ ! -f "$HERE/launcher.py" || ! -f "$HERE/install-de.sh" ]]; then
  echo "Error: update-de.sh must be inside the extracted buildslate-de folder (next to install-de.sh)." >&2
  exit 1
fi

NEW_VER="$(read_launcher_version "$HERE/launcher.py" || echo 0.7.41)"
HAS_SYS=0
if [[ -f "$INSTALL_ROOT/launcher.py" || -f /usr/share/wayland-sessions/buildslate-de.desktop || -f /usr/local/bin/buildslate-de-session ]]; then
  HAS_SYS=1
fi

USER_APP_DIR="$TARGET_HOME/.local/share/buildslate-de"
HAS_APP=0
if [[ -n "$TARGET_HOME" && -f "$USER_APP_DIR/launcher.py" ]]; then
  HAS_APP=1
fi

echo "============================================================"
echo "  BuildSlateDE In-Place Updater (Package: v${NEW_VER})"
echo "============================================================"
echo "  Settings in ~/.config/buildslate-de/ are NEVER touched."
echo ""

UPDATED_ANY=0

if [[ "$HAS_SYS" -eq 1 ]]; then
  OLD_SYS_VER="$(read_launcher_version "$INSTALL_ROOT/launcher.py" || echo unknown)"
  echo "[System DE] Updating /opt/buildslate-de in place: v${OLD_SYS_VER} -> v${NEW_VER}"
  echo "            (Previous version is backed up to /opt/buildslate-de.prev for rollback)"
  chmod +x "$HERE/install-de.sh" 2>/dev/null || true
  if [[ "$WITH_DEPS" -eq 1 ]]; then
    bash "$HERE/install-de.sh"
  else
    bash "$HERE/install-de.sh" --skip-deps
    # Ensure Wayland layer-shell & Native Qt6/PySide6 packages are present
    SUDO_CMD=""
    if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
      if command -v sudo >/dev/null 2>&1; then SUDO_CMD="sudo"
      elif command -v pkexec >/dev/null 2>&1; then SUDO_CMD="pkexec"
      fi
    fi
    NEED_NATIVE_QT=0
    if ! python3 -c "import PySide6" >/dev/null 2>&1; then
      NEED_NATIVE_QT=1
    fi
    HAVE_LSQT=0
    for lib in \
      /usr/lib64/libLayerShellQtInterface.so \
      /usr/lib64/libLayerShellQtInterface.so.6 \
      /usr/lib/libLayerShellQtInterface.so \
      /usr/lib/x86_64-linux-gnu/libLayerShellQtInterface.so \
      /usr/lib/aarch64-linux-gnu/libLayerShellQtInterface.so; do
      [[ -f "$lib" ]] && HAVE_LSQT=1 && break
    done
    [[ "$HAVE_LSQT" -eq 0 ]] && NEED_NATIVE_QT=1
    if [[ "$NEED_NATIVE_QT" -eq 1 ]]; then
      echo ""
      echo "[Native] Installing missing Qt6/PySide6/LayerShellQt packages..."
      if command -v dnf >/dev/null 2>&1; then
        $SUDO_CMD dnf install -y --skip-unavailable python3-pyside6 qt6-qtdeclarative qt6-qtsvg qt6-qtwayland layer-shell-qt xdg-desktop-portal-kde python3-dasbus 2>/dev/null || true
      elif command -v pacman >/dev/null 2>&1; then
        $SUDO_CMD pacman -Sy --noconfirm --needed pyside6 qt6-declarative layer-shell-qt xdg-desktop-portal-kde python-dasbus 2>/dev/null || true
      elif command -v apt-get >/dev/null 2>&1; then
        $SUDO_CMD apt-get install -y python3-pyside6.qtcore python3-pyside6.qtgui python3-pyside6.qtqml python3-pyside6.qtquick liblayershellqtinterface-dev xdg-desktop-portal-kde 2>/dev/null || true
      elif command -v zypper >/dev/null 2>&1; then
        $SUDO_CMD zypper --non-interactive install python3-pyside6 qt6-declarative-imports layer-shell-qt6 xdg-desktop-portal-kde6 2>/dev/null || true
      fi
    fi

    if [[ -n "${WAYLAND_DISPLAY:-}" || -d /usr/share/wayland-sessions ]]; then
      HAVE_LS=0
      for tl in \
        /usr/lib64/girepository-1.0/Gtk4LayerShell-1.0.typelib \
        /usr/lib/girepository-1.0/Gtk4LayerShell-1.0.typelib \
        /usr/lib/x86_64-linux-gnu/girepository-1.0/Gtk4LayerShell-1.0.typelib \
        /usr/lib/aarch64-linux-gnu/girepository-1.0/Gtk4LayerShell-1.0.typelib \
        /usr/lib64/girepository-1.0/GtkLayerShell-0.1.typelib \
        /usr/lib/girepository-1.0/GtkLayerShell-0.1.typelib \
        /usr/lib/x86_64-linux-gnu/girepository-1.0/GtkLayerShell-0.1.typelib \
        /usr/lib/aarch64-linux-gnu/girepository-1.0/GtkLayerShell-0.1.typelib; do
        [[ -f "$tl" ]] && HAVE_LS=1 && break
      done
      if [[ "$HAVE_LS" -eq 0 ]]; then
        echo ""
        echo "[Overlay] Installing Wayland layer-shell support (for transparent Guide & above-fullscreen HUD)..."
        if command -v dnf >/dev/null 2>&1; then
          $SUDO_CMD dnf install -y --skip-unavailable gtk4-layer-shell gtk-layer-shell webkitgtk6.0 2>/dev/null || true
        elif command -v pacman >/dev/null 2>&1; then
          $SUDO_CMD pacman -Sy --noconfirm --needed gtk4-layer-shell gtk-layer-shell webkitgtk-6.0 2>/dev/null || true
        elif command -v apt-get >/dev/null 2>&1; then
          $SUDO_CMD apt-get install -y gir1.2-gtk4layershell-1.0 gir1.2-gtklayershell-0.1 2>/dev/null || true
        elif command -v zypper >/dev/null 2>&1; then
          $SUDO_CMD zypper --non-interactive install typelib-1_0-Gtk4LayerShell-1_0 typelib-1_0-GtkLayerShell-0_1 2>/dev/null || true
        fi
      fi
    fi
  fi
  UPDATED_ANY=1
fi

if [[ "$HAS_APP" -eq 1 && "$HERE_REAL" != "$(readlink -f "$USER_APP_DIR" 2>/dev/null || echo "$USER_APP_DIR")" ]]; then
  OLD_APP_VER="$(read_launcher_version "$USER_APP_DIR/launcher.py" || echo unknown)"
  PREV_APP_DIR="${USER_APP_DIR}.prev"
  echo ""
  echo "[App Mode]  Updating $USER_APP_DIR in place: v${OLD_APP_VER} -> v${NEW_VER}"
  echo "            (Backing up previous version to $PREV_APP_DIR; steamcmd/ preserved)"
  mkdir -p "$PREV_APP_DIR/js" "$PREV_APP_DIR/session" "$USER_APP_DIR/js" "$USER_APP_DIR/session"
  for f in launcher.py index.html styles.css icon.svg SETUP.txt install-de.sh update-de.sh install.py "Install Launcher" "Install Desktop Environment" "Update Desktop Environment"; do
    [[ -f "$USER_APP_DIR/$f" ]] && cp -a "$USER_APP_DIR/$f" "$PREV_APP_DIR/$f"
  done
  [[ -d "$USER_APP_DIR/js" ]] && cp -a "$USER_APP_DIR/js/." "$PREV_APP_DIR/js/" 2>/dev/null || true
  [[ -d "$USER_APP_DIR/session" ]] && cp -a "$USER_APP_DIR/session/." "$PREV_APP_DIR/session/" 2>/dev/null || true
  if [[ -d "$USER_APP_DIR/native" ]]; then
    rm -rf "$PREV_APP_DIR/native"
    cp -a "$USER_APP_DIR/native" "$PREV_APP_DIR/native" 2>/dev/null || true
  fi

  for f in launcher.py index.html styles.css icon.svg SETUP.txt install-de.sh update-de.sh install.py "Install Launcher" "Install Desktop Environment" "Update Desktop Environment"; do
    [[ -f "$HERE/$f" ]] && cp -a "$HERE/$f" "$USER_APP_DIR/$f"
  done
  cp -a "$HERE/js/." "$USER_APP_DIR/js/" 2>/dev/null || true
  cp -a "$HERE/session/." "$USER_APP_DIR/session/" 2>/dev/null || true
  if [[ -d "$HERE/native" ]]; then
    rm -rf "$USER_APP_DIR/native"
    cp -a "$HERE/native" "$USER_APP_DIR/native" 2>/dev/null || true
  fi
  for ex in launcher.py install-de.sh update-de.sh install.py "Install Launcher" "Install Desktop Environment" "Update Desktop Environment" \
    session/buildslate-de-session session/buildslate-de-inner session/buildslate-de-shell.py session/buildslate-de-overlay.py session/buildslate-de-recovery.py session/buildslate-de-app-runner \
    native/ui/shell/main.py native/bin/buildslate-overlay-host native/packaging/install-native.sh native/packaging/install-gui.py; do
    [[ -f "$USER_APP_DIR/$ex" ]] && chmod 755 "$USER_APP_DIR/$ex"
  done
  if [[ -n "$TARGET_HOME" ]]; then
    mkdir -p "$TARGET_HOME/.local/state/buildslate-de" 2>/dev/null || true
    printf 'native\n' > "$TARGET_HOME/.local/state/buildslate-de/ui-mode" 2>/dev/null || true
  fi
  if [[ "${EUID:-$(id -u)}" -eq 0 && -n "$TARGET_USER" && "$TARGET_USER" != "root" ]]; then
    chown -R "$TARGET_USER:$TARGET_USER" "$USER_APP_DIR" "$PREV_APP_DIR" "$TARGET_HOME/.local/state/buildslate-de" 2>/dev/null || true
  fi
  UPDATED_ANY=1
fi

if [[ "$UPDATED_ANY" -eq 0 ]]; then
  echo "No existing BuildSlateDE installation was found yet."
  echo "Running first-time Desktop Environment installation (install-de.sh)..."
  chmod +x "$HERE/install-de.sh" 2>/dev/null || true
  exec bash "$HERE/install-de.sh"
fi

# Restart buildslate-input user service ONLY if it is already running (never alters enable/disable state)
if command -v systemctl >/dev/null 2>&1; then
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    systemctl --user daemon-reload 2>/dev/null || true
    if systemctl --user is-active --quiet buildslate-input.service 2>/dev/null; then
      echo ""
      echo "Restarting buildslate-input controller service to load updated version..."
      systemctl --user restart buildslate-input.service 2>/dev/null || true
    fi
  elif [[ -n "$TARGET_USER" && "$TARGET_USER" != "root" ]]; then
    T_UID="$(id -u "$TARGET_USER" 2>/dev/null || true)"
    if [[ -n "$T_UID" && -d "/run/user/$T_UID" ]]; then
      T_BUS="unix:path=/run/user/$T_UID/bus"
      sudo -u "$TARGET_USER" XDG_RUNTIME_DIR="/run/user/$T_UID" DBUS_SESSION_BUS_ADDRESS="$T_BUS" \
        systemctl --user daemon-reload 2>/dev/null || true
      if sudo -u "$TARGET_USER" XDG_RUNTIME_DIR="/run/user/$T_UID" DBUS_SESSION_BUS_ADDRESS="$T_BUS" \
        systemctl --user is-active --quiet buildslate-input.service 2>/dev/null; then
        echo ""
        echo "Restarting buildslate-input controller service for $TARGET_USER..."
        sudo -u "$TARGET_USER" XDG_RUNTIME_DIR="/run/user/$T_UID" DBUS_SESSION_BUS_ADDRESS="$T_BUS" \
          systemctl --user restart buildslate-input.service 2>/dev/null || true
      fi
    fi
  fi
fi

echo ""
echo "============================================================"
echo "  BuildSlateDE updated cleanly to v${NEW_VER}!"
echo "============================================================"
echo "  No uninstall needed. Your settings, games, and controller"
echo "  mappings in ~/.config/buildslate-de/ were preserved."
echo "  If you are currently inside BuildSlateDE, log out and back"
echo "  in (or restart BuildSlateDE) to load v${NEW_VER}."
