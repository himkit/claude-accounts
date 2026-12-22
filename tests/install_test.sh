#!/usr/bin/env bash
# Tests for scripts/install-release.sh and `claude-switch uninstall` in a fake HOME,
# with fake gh, pkill, launchctl and osascript.
# Needs a build: scripts/build.sh (ARCHS=arm64 is enough).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/build/Claude Accounts.app"
[ -d "$APP" ] || { echo "Build first: scripts/build.sh"; exit 1; }
T="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/rel"
pass=0; fail=0
check() { if eval "$2"; then pass=$((pass+1)); echo "  ok   $1"; else fail=$((fail+1)); echo "  FAIL $1"; fi; }
# Fakes log every call. The uninstall test checks that the engine calls none of them in test mode.
for c in pkill launchctl osascript open; do printf '#!/bin/sh\necho "%s $*" >> "%s"\nexit 0\n' "$c" "$T/called" > "$T/bin/$c"; done
cat > "$T/bin/gh" <<GH
#!/bin/sh
for a; do case "\$prev" in --dir) d="\$a";; esac; prev="\$a"; done
cp "$T/rel/"* "\$d/"
GH
# No app runs, unless a test puts process paths in $T/ps. The real ps and pgrep would see the app of this Mac.
printf '#!/bin/sh\ncat "%s" 2>/dev/null\nexit 0\n' "$T/ps" > "$T/bin/ps"
printf '#!/bin/sh\nexit 1\n' > "$T/bin/pgrep"
# Real mv and ditto, that fail when the test asks for it.
printf '#!/bin/sh\ncase "$1:$2" in */new.app:"${FAKE_MV_FAIL:-none}") echo "mv: Operation not permitted" >&2; exit 1;; esac\nexec /bin/mv "$@"\n' > "$T/bin/mv"
printf '#!/bin/sh\n[ -z "$FAKE_DITTO_FAIL" ] || { echo "ditto: No space left on device" >&2; exit 1; }\nexec /usr/bin/ditto "$@"\n' > "$T/bin/ditto"
chmod +x "$T/bin/"*
run() { HOME="$T/home" PATH="$T/bin:/usr/bin:/bin:/usr/sbin:/sbin" "$ROOT/scripts/install-release.sh" ${OPEN---no-open} "$@" >"$T/out" 2>&1; }
H="$T/home"

echo "local build"
run --app "$APP"
check "app installed" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ]'
check "CLI linked" '[ -L "$H/.local/bin/claude-switch" ]'
check "login item written" 'plutil -lint "$H/Library/LaunchAgents/local.claude-accounts.plist" >/dev/null'
check "not an app is refused" '! run --app /nonexistent'

echo "quarantined app (browser download, unzipped by Finder)"
rm -rf "$H"; mkdir -p "$T/q"; cp -R "$APP" "$T/q/"
find "$T/q/Claude Accounts.app" -print0 | xargs -0 xattr -w com.apple.quarantine "0081;00000000;Safari;"
run --app "$T/q/Claude Accounts.app"
check "quarantine flag removed from every file" '! find "$H/Applications/Claude Accounts.app" -print0 | xargs -0 xattr | grep -q quarantine'

echo "download with curl, no gh"
# A file:// folder that acts as the GitHub API, with two releases.
API="$T/api/repos/himkit/claude-accounts/releases"; mkdir -p "$API/tags"
release() { # <tag>: zip + sha256 in $T/dl/<tag>, and its API entry
  local d="$T/dl/$1"; mkdir -p "$d"
  ditto -c -k --keepParent "$APP" "$d/Claude-Accounts-$1.zip"
  (cd "$d" && shasum -a 256 "Claude-Accounts-$1.zip" > "Claude-Accounts-$1.zip.sha256")
  echo "{\"tag_name\":\"$1\",\"assets\":[
    {\"name\":\"Claude-Accounts-$1.zip\",\"browser_download_url\":\"file://$d/Claude-Accounts-$1.zip\"},
    {\"name\":\"Claude-Accounts-$1.zip.sha256\",\"browser_download_url\":\"file://$d/Claude-Accounts-$1.zip.sha256\"}]}" \
    > "$API/tags/$1"; }
release v9.9.9; release v1.0.0; cp "$API/tags/v9.9.9" "$API/latest"
export CLAUDE_ACCOUNTS_API="file://$T/api" CLAUDE_ACCOUNTS_WEB="file://$T/no-web"
rm -rf "$H"; mv "$T/bin/gh" "$T/gh.off"
run
check "good download installs" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ]'
check "...from the latest release" 'grep -q "Downloading the latest release" "$T/out" && ! grep -q "Trying gh" "$T/out"'

rm -rf "$H"; mv "$T/dl/v9.9.9" "$T/dl/v9.9.9.off"
run --tag v1.0.0
check "--tag installs that release" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ]'
mv "$T/dl/v9.9.9.off" "$T/dl/v9.9.9"

rm -rf "$H"; printf x >> "$T/dl/v9.9.9/Claude-Accounts-v9.9.9.zip"
run; code=$?
check "damaged download stops" '[ $code != 0 ] && grep -q "Checksum does not match" "$T/out"'
check "damaged download installs nothing" '[ ! -e "$H/Applications/Claude Accounts.app" ]'

rm -rf "$H"; echo '{"tag_name":"v9.9.9","assets":[]}' > "$API/latest"
run; code=$?
check "release with no zip stops (no gh)" '[ $code != 0 ] && grep -q "no app zip" "$T/out" && [ ! -e "$H/Applications/Claude Accounts.app" ]'

echo "download with the github.com fallback (API fails, no gh)"
export CLAUDE_ACCOUNTS_API="file://$T/no-api" CLAUDE_ACCOUNTS_WEB="file://$T/web"
mkdir -p "$T/web/himkit/claude-accounts/releases/download"
mv "$T/dl/v9.9.9" "$T/dl/v9.9.9.bad"; release v9.9.9
cp -R "$T/dl/v9.9.9" "$T/web/himkit/claude-accounts/releases/download/v9.9.9"
rm -rf "$H"
run --tag v9.9.9
check "API fails: github.com link installs" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ] && grep -q "Trying the github.com links" "$T/out"'
rm -rf "$H"
run --tag "v1;x"; code=$?
check "bad tag is refused" '[ $code != 0 ] && [ ! -e "$H/Applications/Claude Accounts.app" ]'

echo "download with the gh fallback"
mv "$T/gh.off" "$T/bin/gh"; export CLAUDE_ACCOUNTS_WEB="file://$T/no-web"
rm -rf "$H"
ditto -c -k --keepParent "$APP" "$T/rel/Claude-Accounts-v9.9.9.zip"
(cd "$T/rel" && shasum -a 256 Claude-Accounts-v9.9.9.zip > Claude-Accounts-v9.9.9.zip.sha256)
run
check "curl fails, gh installs" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ] && grep -q "Trying gh" "$T/out"'
unset CLAUDE_ACCOUNTS_API CLAUDE_ACCOUNTS_WEB

echo "update of a copy in another folder (CLAUDE_ACCOUNTS_DEST from the engine)"
NAME="Claude Accounts.app"; EXE="Contents/MacOS/ClaudeAccounts"; HOMECOPY="$H/Applications/$NAME"
SYS="$(mkdir -p "$T/cask" && cd "$T/cask" && pwd -P)"; COPY="$SYS/$NAME"
fresh() { chmod -R u+w "$SYS"; rm -rf "$H" "$SYS" "$T/called" "$T/ps"; mkdir -p "$SYS"; cp -R "$APP" "$SYS/"; touch "$COPY/Contents/old"; }
updated() { [ -x "$COPY/$EXE" ] && [ ! -e "$COPY/Contents/old" ]; }
kept() { [ -x "$COPY/$EXE" ] && [ -e "$COPY/Contents/old" ]; }
only_app() { [ "$(ls -A "$1")" = "$NAME" ]; }  # no staging folder left
agent_app() { plutil -extract ProgramArguments.0 raw "$H/Library/LaunchAgents/local.claude-accounts.plist"; }
fresh; mkdir -p "$T/brew/bin"; ln -s "$COPY/Contents/Resources/claude-switch" "$T/brew/bin/claude-switch"
(umask 077; CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"); code=$?
check "that copy is replaced" '[ $code = 0 ] && updated'
check "no second copy in ~/Applications" '[ ! -e "$HOMECOPY" ]'
check "no other files left beside it" 'only_app "$SYS"'
check "~/.local/bin link points to it" '[ "$(readlink "$H/.local/bin/claude-switch")" = "$COPY/Contents/Resources/claude-switch" ]'
check "login item points to it" '[ "$(agent_app)" = "$COPY/$EXE" ]'
check "Homebrew link still works" 'HOME="$H" CLAUDE_SWITCH_TEST=1 "$T/brew/bin/claude-switch" help | grep -q claude-switch'
check "other users can open it (the engine has umask 077)" '[ "$(stat -f %Lp "$COPY")" = 755 ]'
check "the app was stopped" 'grep -q "^pkill -x ClaudeAccounts" "$T/called"'

fresh; mkdir -p "$H/Applications"; ln -s "$COPY" "$HOMECOPY"; run --app "$APP"
check "a link in ~/Applications: the app behind it is replaced" 'updated && [ -L "$HOMECOPY" ]'

echo "update that fails keeps the old app"
fresh; FAKE_DITTO_FAIL=1 CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"; code=$?
check "copy fails: old app is there" '[ $code != 0 ] && kept && only_app "$SYS"'
check "copy fails: the app is not stopped" '! grep -qs pkill "$T/called"'
fresh; FAKE_MV_FAIL="$COPY" CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"; code=$?
check "replace fails: old app is put back" 'kept && only_app "$SYS"'
check "...and the new one goes to ~/Applications" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && grep -qF "Cannot replace $COPY" "$T/out"'
fresh; mkdir -p "$H/Applications"; cp -R "$COPY" "$H/Applications/"
FAKE_MV_FAIL="$HOMECOPY" run --app "$APP"; code=$?
check "replace in ~/Applications fails: old app is put back" '[ $code != 0 ] && [ -e "$HOMECOPY/Contents/old" ] && only_app "$H/Applications"'
fresh; mkdir -p "$H/Applications"; cp -R "$COPY" "$H/Applications/"; echo "$HOMECOPY/$EXE" > "$T/ps"
# The fake open notes if the app is there when it is called.
printf '#!/bin/sh\n[ -e "$1/Contents/old" ] && echo "open old app" >> "%s"\n' "$T/called" > "$T/bin/open"
OPEN="" FAKE_MV_FAIL="$HOMECOPY" run --app "$APP"
check "...and opens again" 'grep -qs "open old app" "$T/called"'

echo "destination that cannot be used falls back to ~/Applications"
fresh; chmod 555 "$SYS"; CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"; code=$?; chmod 755 "$SYS"
check "folder not writable: installs in ~/Applications" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && kept'
check "...and says so" 'grep -qF "Cannot replace $COPY" "$T/out"'
fresh; chmod 555 "$COPY"; CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"; code=$?; chmod 755 "$COPY"
check "app not writable: installs in ~/Applications" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && kept'
fresh; rm -rf "$COPY"; mkdir -p "$SYS/repo/engine"; touch "$SYS/repo/engine/f"
CLAUDE_ACCOUNTS_DEST="$SYS/repo" run --app "$APP"; code=$?
check "a normal folder is not touched" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && [ -f "$SYS/repo/engine/f" ] && [ ! -e "$SYS/repo/Contents" ]'
fresh; plutil -replace CFBundleIdentifier -string com.example.other "$COPY/Contents/Info.plist"
CLAUDE_ACCOUNTS_DEST="$COPY" run --app "$APP"; code=$?
check "another app is not touched" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && kept'

echo "update from an engine that gives no destination (v1.5.0 and older)"
old_engine() { # the engine downloads the script to <data>/update and runs it there
  local u="$H/Library/Application Support/Claude Account Switcher/update"; mkdir -p "$u"
  cp "$ROOT/scripts/install-release.sh" "$u/"
  HOME="$H" PATH="$T/bin:/usr/bin:/bin:/usr/sbin:/sbin" /bin/bash "$u/install-release.sh" --no-open --app "$APP" >"$T/out" 2>&1; }
fresh; printf '/sbin/launchd\n%s\n' "$COPY/$EXE" > "$T/ps"; old_engine; code=$?
check "the running copy is replaced" '[ $code = 0 ] && updated && [ ! -e "$HOMECOPY" ]'
fresh; old_engine; code=$?
check "no app runs: installs in ~/Applications" '[ $code = 0 ] && [ -x "$HOMECOPY/$EXE" ] && kept'
fresh; echo "$COPY/$EXE" > "$T/ps"; run --app "$APP"
check "a fresh install ignores the running copy" '[ -x "$HOMECOPY/$EXE" ] && kept'
rm -f "$T/ps"

echo "uninstall"
rm -rf "$H" "$T/called"
run --app "$APP"
# Use this checkout's engine, also when the build is older.
cp "$ROOT/engine/claude-switch" "$H/Applications/Claude Accounts.app/Contents/Resources/claude-switch"
DATA="$H/Library/Application Support/Claude Account Switcher"
ACC=aaaa1111-0000-0000-0000-000000000000
mkdir -p "$DATA/profiles/$ACC" "$H/Backups/claude-sessions/2026-01-01"
echo '{}' > "$DATA/profiles/$ACC/meta.json"
echo '{}' > "$H/Backups/claude-sessions/2026-01-01/local_a1.json"
rm -f "$T/called"
uninstall() { # [command prefix...]: run the installed CLI link in test mode
  "$@" env HOME="$H" CLAUDE_SWITCH_TEST=1 CLAUDE_INFO_PLIST="$T/none.plist" PATH="$T/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
    CLAUDE_SWITCH_APPLICATIONS="$T/sysapps" "${ENGINE:-$H/.local/bin/claude-switch}" uninstall >"$T/out" 2>&1; }
# A second copy in /Applications (test seam: $T/sysapps), for example from a drag-install.
mkdir -p "$T/sysapps"; cp -R "$APP" "$T/sysapps/"
hold_lock() { /usr/bin/python3 -c "import fcntl,subprocess,sys;f=open(sys.argv[1],'w');fcntl.flock(f,fcntl.LOCK_EX);sys.exit(subprocess.call(sys.argv[2:]))" "$DATA/lock" "$@"; }
uninstall hold_lock; code=$?
check "refused while a switch runs" '[ $code != 0 ] && grep -q "Another switch is running" "$T/out"'
check "refused uninstall keeps the app" '[ -x "$H/Applications/Claude Accounts.app/Contents/MacOS/ClaudeAccounts" ] && [ -L "$H/.local/bin/claude-switch" ]'
uninstall; code=$?
check "uninstall succeeds" '[ $code = 0 ]'
check "no app" '[ ! -e "$H/Applications/Claude Accounts.app" ]'
check "app is in the Trash" '[ -d "$H/.Trash/Claude Accounts.app" ]'
check "the copy in /Applications is removed too" '[ ! -e "$T/sysapps/Claude Accounts.app" ] && [ "$(ls "$H/.Trash" | grep -c "Claude Accounts")" = 2 ]'
check "the result lists both app copies" 'grep -qF "$H/Applications/Claude Accounts.app" "$T/out" && grep -qF "$T/sysapps/Claude Accounts.app" "$T/out"'
check "no LaunchAgent" '[ ! -e "$H/Library/LaunchAgents/local.claude-accounts.plist" ]'
check "no CLI links" '[ ! -L "$H/.local/bin/claude-switch" ]'
check "data folder remains" '[ -f "$DATA/profiles/$ACC/meta.json" ]'
check "backups remain" '[ -f "$H/Backups/claude-sessions/2026-01-01/local_a1.json" ]'
check "prints where data and backups are" 'grep -qF "\"data\": \"$DATA\"" "$T/out" && grep -qF "\"backups\": \"$H/Backups/claude-sessions\"" "$T/out"'
check "stops login item and app through the test stub" 'grep -qE "\"stubbed\": \[\"launchctl bootout gui/[0-9]+/local.claude-accounts\", \"pkill -x ClaudeAccounts\"\]" "$T/out"'
check "no real launchctl, pkill or osascript call" '[ ! -e "$T/called" ]'

echo "uninstall of an app that runs from another folder"
rm -rf "$H" "$T/sysapps"; mkdir -p "$T/sysapps" "$T/elsewhere"
run --app "$APP"
cp -R "$APP" "$T/elsewhere/"
cp "$ROOT/engine/claude-switch" "$T/elsewhere/Claude Accounts.app/Contents/Resources/claude-switch"
ENGINE="$T/elsewhere/Claude Accounts.app/Contents/Resources/claude-switch" uninstall; code=$?
check "uninstall succeeds" '[ $code = 0 ] && grep -q "\"ok\": true" "$T/out"'
check "the running app's own bundle is removed" '[ ! -e "$T/elsewhere/Claude Accounts.app" ]'
check "...and the copy in ~/Applications" '[ ! -e "$H/Applications/Claude Accounts.app" ]'
check "...and both are listed" 'grep -qF "$T/elsewhere/Claude Accounts.app" "$T/out" && grep -qF "$H/Applications/Claude Accounts.app" "$T/out"'

echo "uninstall when an app copy cannot be removed"
rm -rf "$H"; mkdir -p "$T/sysapps"
run --app "$APP"
cp "$ROOT/engine/claude-switch" "$H/Applications/Claude Accounts.app/Contents/Resources/claude-switch"
cp -R "$APP" "$T/sysapps/"; chmod 555 "$T/sysapps"
uninstall; code=$?
chmod 755 "$T/sysapps"
check "not reported as success" '[ $code != 0 ] && ! grep -q "\"ok\": true" "$T/out"'
check "says which copy remains" 'grep -qF "$T/sysapps/Claude Accounts.app" "$T/out" && grep -qi "still" "$T/out"'
check "says what it removed" 'grep -qF "$H/Applications/Claude Accounts.app" "$T/out"'
check "the other parts are removed" '[ ! -e "$H/Applications/Claude Accounts.app" ] && [ ! -L "$H/.local/bin/claude-switch" ] && [ ! -e "$H/Library/LaunchAgents/local.claude-accounts.plist" ]'

echo; echo "$pass passed, $fail failed"; [ "$fail" = 0 ]
