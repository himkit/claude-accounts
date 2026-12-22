#!/usr/bin/env bash
# Install Claude Accounts for one user.
#
# From the latest GitHub Release (no sign-in, no gh needed):
#   curl -fsSL https://github.com/himkit/claude-accounts/releases/latest/download/install-release.sh | bash
# A given release:       ... | bash -s -- --tag v1.0.0
# A local build:         scripts/install-release.sh --app "build/Claude Accounts.app"
#
# It gets the release from the public GitHub API with curl (gh only as a fallback), checks
# the sha256 of the download, installs the app to ~/Applications, removes the quarantine
# flag (the app is not notarized), links the CLI into ~/.local/bin, adds the login item,
# and opens the app.
#
# CLAUDE_ACCOUNTS_DEST=<path of an app copy> replaces that copy instead (the in-app update
# sets it). It is a variable and not an option because an older script must be able to
# ignore it: an unknown option stops the script. If that copy cannot be replaced, the app
# goes to ~/Applications.
set -euo pipefail
umask 022  # the engine runs this with umask 077; other users must be able to open the app
REPO="${CLAUDE_ACCOUNTS_REPO:-himkit/claude-accounts}"
# Test seam: tests point CLAUDE_ACCOUNTS_API to a file:// folder.
API="${CLAUDE_ACCOUNTS_API:-https://api.github.com}"; API="${API%/}"
WEB="${CLAUDE_ACCOUNTS_WEB:-https://github.com}"; WEB="${WEB%/}"
PROTO="=https"; case "$API$WEB" in *file://*) PROTO="=https,file" ;; esac
HOME_DEST="$HOME/Applications/Claude Accounts.app"
TAG="" APP_SRC="" NO_OPEN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --tag) TAG="$2"; shift 2 ;;
    --app) APP_SRC="$2"; shift 2 ;;
    --no-open) NO_OPEN=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

WORK="$(mktemp -d)"; STAGE="" DEST=""
# Remove the staging folder of place(). If the old app is still in it, put that back first.
drop_stage() {
  [ -n "$STAGE" ] || return 0
  if [ -d "$STAGE/old.app" ] && [ ! -e "$DEST" ] && ! mv "$STAGE/old.app" "$DEST"; then
    echo "The old app is in $STAGE/old.app" >&2
  else
    rm -rf "$STAGE" || true
  fi
  STAGE=""
}
trap 'rm -rf "$WORK"; drop_stage' EXIT

# The engine is Python and macOS has no python3 without the Xcode Command Line Tools.
if ! /usr/bin/python3 -c 'import json, re, sys' >/dev/null 2>&1; then
  echo "Claude Accounts needs the Xcode Command Line Tools. Run: xcode-select --install" >&2
  exit 1
fi

fetch() { /usr/bin/curl -fsSL --proto "$PROTO" --proto-redir =https --retry 2 --max-time 300 "$@"; }

# Prints the download URL of the first asset whose name matches the regex.
asset_url() { # <release.json> <name regex>
  /usr/bin/python3 -c 'import json, re, sys
for a in json.load(open(sys.argv[1])).get("assets", []):
    if re.fullmatch(sys.argv[2], a.get("name", "")):
        print(a["browser_download_url"]); break' "$1" "$2"
}

download_curl() {
  local rel="releases/latest" zip sha
  [ -z "$TAG" ] || rel="releases/tags/$TAG"
  fetch -H "Accept: application/vnd.github+json" -o "$WORK/release.json" "$API/repos/$REPO/$rel" || return 1
  zip="$(asset_url "$WORK/release.json" 'Claude-Accounts-.*\.zip')" || return 1
  sha="$(asset_url "$WORK/release.json" 'Claude-Accounts-.*\.zip\.sha256')" || return 1
  [ -n "$zip" ] && [ -n "$sha" ] || { echo "The release has no app zip." >&2; return 1; }
  fetch -o "$WORK/${zip##*/}" "$zip" && fetch -o "$WORK/${sha##*/}" "$sha"
}

# Fallback when the API fails (for example its rate limit of 60 requests each hour per IP
# address with no sign-in): the normal github.com release links. The latest tag comes from
# the redirect of /releases/latest.
download_web() {
  local tag="$TAG" url base
  if [ -z "$tag" ]; then
    url="$(/usr/bin/curl -fsSLI --proto =https --max-time 60 -o /dev/null -w '%{url_effective}' "$WEB/$REPO/releases/latest")" || return 1
    tag="${url##*/tag/}"
  fi
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9._]+)?$ ]] || { echo "Not a release tag: $tag" >&2; return 1; }
  base="$WEB/$REPO/releases/download/$tag"
  rm -f "$WORK"/Claude-Accounts-*
  fetch -o "$WORK/Claude-Accounts-$tag.zip" "$base/Claude-Accounts-$tag.zip" &&
    fetch -o "$WORK/Claude-Accounts-$tag.zip.sha256" "$base/Claude-Accounts-$tag.zip.sha256"
}

if [ -z "$APP_SRC" ]; then
  echo "Downloading ${TAG:-the latest release} of ${REPO}..."
  if ! download_curl && ! { echo "The GitHub API failed. Trying the github.com links..." >&2; download_web; }; then
    command -v gh >/dev/null || { echo "Cannot download the release. Check the network and try again." >&2; exit 1; }
    echo "curl failed. Trying gh..." >&2
    rm -f "$WORK"/Claude-Accounts-*
    gh release download ${TAG:+"$TAG"} --repo "$REPO" --pattern 'Claude-Accounts-*.zip*' --dir "$WORK"
  fi
  for ZIP in "$WORK"/Claude-Accounts-*.zip; do break; done
  (cd "$WORK" && shasum -a 256 -c "$(basename "$ZIP").sha256") || { echo "Checksum does not match. Stopped." >&2; exit 1; }
  ditto -x -k "$ZIP" "$WORK/unzipped"
  APP_SRC="$WORK/unzipped/Claude Accounts.app"
fi
[ -x "$APP_SRC/Contents/MacOS/ClaudeAccounts" ] || { echo "Not an app bundle: $APP_SRC" >&2; exit 1; }

# The executable path of the app that runs now for this user, or nothing.
running_app() { ps -xo comm= 2>/dev/null | grep -m1 '\.app/Contents/MacOS/ClaudeAccounts$' || true; }

# Can this app copy be replaced? Only our own app, or a new .app path, in a writable folder.
replaceable() { # <path>
  case "$1" in /*.app) ;; *) return 1 ;; esac
  [ -w "$(dirname "$1")" ] || return 1
  [ -e "$1" ] || return 0
  [ -w "$1" ] && [ -w "$1/Contents" ] &&
    [ "$(/usr/bin/defaults read "$1/Contents/Info" CFBundleIdentifier 2>/dev/null)" = local.claude-accounts ]
}

stop_app() {
  pkill -x ClaudeAccounts 2>/dev/null || true
  # Wait for it to end, or `open` below would only bring the old process to the front.
  for _ in $(seq 50); do pgrep -U "$(id -u)" -x ClaudeAccounts >/dev/null || return 0; sleep 0.1; done
}

# Put the new app at $DEST. The old app stays until a full copy is ready on the same disk,
# and comes back if the new one cannot take its place.
place() {
  STAGE="$(mktemp -d "$(dirname "$DEST")/.claude-accounts.XXXXXX")" || { STAGE=""; return 1; }
  ditto "$APP_SRC" "$STAGE/new.app" || return 1
  # Not notarized: remove the quarantine flag from every file (this xattr has no -r).
  find "$STAGE/new.app" -print0 | xargs -0 xattr -d com.apple.quarantine 2>/dev/null || true
  stop_app
  if [ -e "$DEST" ]; then mv "$DEST" "$STAGE/old.app" || return 1; fi
  mv "$STAGE/new.app" "$DEST" || return 1  # drop_stage puts the old app back
  rm -rf "$STAGE" || echo "Could not remove the old app. Delete this folder: $STAGE" >&2
  STAGE=""
}

# The path without links, so that the app is replaced and not a link to it.
real() { if [ -d "$1" ]; then (cd "$1" && pwd -P); else echo "$1"; fi; }

mkdir -p "$HOME/Applications" "$HOME/.local/bin" "$HOME/Library/LaunchAgents"
RUNNING="$(running_app)"; RUNNING="${RUNNING%/Contents/MacOS/ClaudeAccounts}"
DEST="${CLAUDE_ACCOUNTS_DEST:-}"
if [ -z "$DEST" ]; then
  # The engine of v1.5.0 and older gives no destination. It runs this script from its
  # `update` folder, and the app that asked for the update still runs: replace that copy.
  case "$0" in */update/install-release.sh) DEST="$RUNNING" ;; esac
fi
HOME_DEST="$(real "$HOME_DEST")"
DEST="$(real "${DEST:-$HOME_DEST}")"
PLACED=""
if [ "$DEST" != "$HOME_DEST" ]; then
  if replaceable "$DEST" && place; then
    PLACED=1
  else
    echo "Cannot replace $DEST. Installing in $HOME_DEST instead." >&2
    drop_stage
    DEST="$HOME_DEST"
  fi
fi
if [ -z "$PLACED" ] && ! place; then
  echo "Cannot install in $DEST. The old app is not changed." >&2
  drop_stage
  if [ -n "$RUNNING" ] && [ -z "$NO_OPEN" ]; then open "$RUNNING" || true; fi  # it may be stopped
  exit 1
fi
if find "$DEST" -print0 | xargs -0 xattr 2>/dev/null | grep -q com.apple.quarantine; then
  echo "Could not remove the quarantine flag. The first time, right-click the app -> Open." >&2
fi

RES="$DEST/Contents/Resources/claude-switch"
ln -sf "$RES" "$HOME/.local/bin/claude-switch"

/usr/bin/python3 - "$HOME/Library/LaunchAgents/local.claude-accounts.plist" "$DEST/Contents/MacOS/ClaudeAccounts" <<'EOF'
import plistlib, sys
plistlib.dump({"Label": "local.claude-accounts", "ProgramArguments": [sys.argv[2]], "RunAtLoad": True,
               "ProcessType": "Interactive", "LimitLoadToSessionType": "Aqua"}, open(sys.argv[1], "wb"))
EOF

VERSION="$(/usr/bin/defaults read "$DEST/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo '?')"
[ -n "$NO_OPEN" ] || open "$DEST"
echo "Installed Claude Accounts $VERSION in $DEST"
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "Add ~/.local/bin to PATH to use claude-switch in Terminal." ;; esac
