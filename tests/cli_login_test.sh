#!/usr/bin/env bash
# Tests for the claude CLI login commands of engine/claude-switch. A fake app folder, a fake HOME and a
# fake `security` tool (tests/Fixtures/fake-security); never touches the real Keychain or ~/.claude.json.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE="$ROOT/engine/claude-switch"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export CLAUDE_APP_DIR="$T/app" CLAUDE_SWITCH_HOME="$T/home" CLAUDE_SWITCH_BACKUPS="$T/backups" CLAUDE_SWITCH_TEST=1 \
       HOME="$T/userhome" CLAUDE_INFO_PLIST="$T/Info.plist" USER=tester \
       CLAUDE_SWITCH_SECURITY="$ROOT/tests/Fixtures/fake-security" FAKE_KEYCHAIN="$T/keychain.json"
/usr/bin/python3 -c "import plistlib;plistlib.dump({'CFBundleShortVersionString':'4.23118.0'},open('$T/Info.plist','wb'))"
A="$T/app"; mkdir -p "$A/claude-code-sessions/AAAAAAAA-1/org1" "$A/claude-code-sessions/BBBBBBBB-2/org2" "$HOME"
pass=0; fail=0
check() { if eval "$2"; then pass=$((pass+1)); echo "  ok   $1"; else fail=$((fail+1)); echo "  FAIL $1"; fi; }
E() { "$ENGINE" "$@" 2>"$T/err"; }
py() { /usr/bin/python3 -c "$1"; }

LIVE="Claude Code-credentials"; SAVED="Claude Accounts CLI"
# kc <service> <account> -> the stored value, or nothing
kc() { py "import json,sys;d=json.load(open('$FAKE_KEYCHAIN')) if __import__('os').path.exists('$FAKE_KEYCHAIN') else {};print(d.get('$1\x1f$2',''))"; }
# live_login <account> <refresh token>: what `claude /login` leaves behind
live_login() {
  py "import json,os;p='$FAKE_KEYCHAIN';d=json.load(open(p)) if os.path.exists(p) else {};d['$LIVE\x1ftester']=json.dumps({'claudeAiOauth':{'refreshToken':'$2','accessToken':'at-$2'},'mcpOAuth':{'srv':'keep-me'}});json.dump(d,open(p,'w'))"
  py "import json,os;p='$HOME/.claude.json';c=json.load(open(p)) if os.path.exists(p) else {'numStartups':7};c['oauthAccount']={'accountUuid':'$1','emailAddress':'$1@example.com'};json.dump(c,open(p,'w'))"
}
# claude renews its token in place: the same account, a new refresh token
rotate() { py "import json;p='$FAKE_KEYCHAIN';d=json.load(open(p));k='$LIVE\x1ftester';v=json.loads(d[k]);v['claudeAiOauth']={'refreshToken':'$1','accessToken':'at-$1'};d[k]=json.dumps(v);json.dump(d,open(p,'w'))"; }
live_rt() { kc "$LIVE" tester | py "import json,sys;t=sys.stdin.read().strip();print(json.loads(t).get('claudeAiOauth',{}).get('refreshToken','') if t else '')"; }
saved_rt() { kc "$SAVED" "$1" | py "import json,sys;t=sys.stdin.read().strip();print(json.loads(t)['claudeAiOauth']['refreshToken'] if t else '')"; }
file_acct() { py "import json;print((json.load(open('$HOME/.claude.json')).get('oauthAccount') or {}).get('accountUuid',''))"; }
st() { E status | py "import json,sys;d=json.load(sys.stdin);$1"; }
acct() { st "a=[x for x in d['accounts'] if x['id'].startswith('$1')][0];print($2)"; }
# desktop login, as in engine_test.sh
login_as() {
  rm -f "$A/Cookies"; sqlite3 "$A/Cookies" "create table cookies(host_key,name,value); insert into cookies values('.claude.ai','sessionKey','$2');"
  echo "{\"lastKnownAccountUuid\":\"$1\",\"oauth:tokenCacheV2\":\"tok-$1\"}" > "$A/config.json"
}

echo "save the CLI login in use"
live_login AAAAAAAA-1 rt-a1
out="$(E cli save)"
check "cli save names the account" 'echo "$out" | grep -q AAAAAAAA-1'
check "the tokens are in the Keychain item of the app" '[ "$(saved_rt AAAAAAAA-1)" = rt-a1 ]'
check "the saved login has the oauthAccount" 'kc "$SAVED" AAAAAAAA-1 | grep -q "AAAAAAAA-1@example.com"'
check "no token in the data folder" '! grep -rq rt-a1 "$CLAUDE_SWITCH_HOME"'
check "status: CLI login saved" '[ "$(acct AAAA "a[\"cli\"][\"saved\"]")" = True ]'
check "status: the CLI uses A" '[ "$(acct AAAA "a[\"cli\"][\"current\"]")" = True ] && [ "$(st "print(d[\"cliCurrent\"])")" = AAAAAAAA-1 ]'
check "status reads no Keychain item" ': > "$FAKE_KEYCHAIN.argv"; E status >/dev/null; [ ! -s "$FAKE_KEYCHAIN.argv" ]'

echo "auto-save"
live_login AAAAAAAA-1 rt-a2   # claude renewed its token
E tick >/dev/null
check "tick saves the renewed token" '[ "$(saved_rt AAAAAAAA-1)" = rt-a2 ]'
E set autoSaveLogins off >/dev/null; live_login AAAAAAAA-1 rt-a3; E tick >/dev/null
check "no auto-save when it is off" '[ "$(saved_rt AAAAAAAA-1)" = rt-a2 ]'
E set autoSaveLogins on >/dev/null

echo "add a CLI login"
out="$(E cli add)"
check "add saves the login in use first" '[ "$(saved_rt AAAAAAAA-1)" = rt-a3 ]'
check "add removes the tokens from the live item" '[ -z "$(live_rt)" ]'
check "...but keeps the other keys (MCP logins)" 'kc "$LIVE" tester | grep -q keep-me'
check "add removes oauthAccount from ~/.claude.json" '[ -z "$(file_acct)" ]'
check "...and keeps the other keys" 'grep -q numStartups "$HOME/.claude.json"'
check "add warns not to use /logout" 'echo "$out" | grep -q "/logout"'
live_login BBBBBBBB-2 rt-b1   # the user types /login with B
E tick >/dev/null
check "tick saves the new account" '[ "$(saved_rt BBBBBBBB-2)" = rt-b1 ]'

echo "switch the CLI"
live_login BBBBBBBB-2 rt-b2   # renewed before the switch: the saved copy rt-b1 is dead now
out="$(E cli switch AAAAAAAA)"
check "switch saves the login in use first" '[ "$(saved_rt BBBBBBBB-2)" = rt-b2 ]'
check "switch writes the tokens of A" '[ "$(live_rt)" = rt-a3 ]'
check "...and keeps the MCP logins" 'kc "$LIVE" tester | grep -q keep-me'
check "switch sets the account in ~/.claude.json" '[ "$(file_acct)" = AAAAAAAA-1 ]'
check "...and keeps the other keys" 'grep -q numStartups "$HOME/.claude.json"'
check "switch result" 'echo "$out" | grep -q "\"ok\": true"'
check "no journal left" '[ ! -e "$CLAUDE_SWITCH_HOME/journal.json" ]'
check "no token on a command line" '! grep -q "rt-" "$FAKE_KEYCHAIN.argv" && ! grep -q "$(printf rt-a3 | xxd -p)" "$FAKE_KEYCHAIN.argv"'
check "switch to the account in use changes nothing" 'E cli switch AAAAAAAA | grep -q unchanged'

echo "refusals"
check "unknown account" '! E cli switch DDDD >/dev/null && grep -q Unknown "$T/err"'
mkdir -p "$A/claude-code-sessions/CCCCCCCC-3/org3"
check "no saved CLI login" '! E cli switch CCCCCCCC >/dev/null && grep -q "No CLI login" "$T/err"'
touch "$HOME/.cli-running"
check "claude runs: refused" '! E cli switch BBBBBBBB >/dev/null && grep -q "claude runs" "$T/err"'
check "...nothing changed" '[ "$(live_rt)" = rt-a3 ] && [ "$(file_acct)" = AAAAAAAA-1 ]'
check "claude runs: add refused too" '! E cli add >/dev/null'
check "--force switches anyway" 'E cli switch BBBBBBBB --force >/dev/null && [ "$(file_acct)" = BBBBBBBB-2 ]'
rm -f "$HOME/.cli-running"
check "status: cliRunning off" '[ "$(st "print(d[\"cliRunning\"])")" = False ]'

echo "crash between the two writes"
CLAUDE_SWITCH_CRASH_AFTER=cli-keychain "$ENGINE" cli switch AAAAAAAA >/dev/null 2>&1
check "crashed: tokens of A, file still says B" '[ "$(live_rt)" = rt-a3 ] && [ "$(file_acct)" = BBBBBBBB-2 ]'
check "journal kept" '[ -e "$CLAUDE_SWITCH_HOME/journal.json" ]'
E tick >/dev/null
check "tick does not save the mixed login" '[ "$(saved_rt BBBBBBBB-2)" = rt-b2 ]'
check "status shows the pending recovery" '[ "$(st "print(d[\"pendingRecovery\"])")" = True ]'
out="$(E recover)"
check "recover finishes the switch" '[ "$(file_acct)" = AAAAAAAA-1 ] && [ "$(live_rt)" = rt-a3 ]'
check "recover says finished" 'echo "$out" | grep -q finished'
check "journal gone" '[ ! -e "$CLAUDE_SWITCH_HOME/journal.json" ]'
CLAUDE_SWITCH_CRASH_AFTER=cli-started "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
E recover >/dev/null
check "crash before any change: recover changes nothing" '[ "$(file_acct)" = AAAAAAAA-1 ] && [ "$(live_rt)" = rt-a3 ]'

echo "claude renews its token between the crash and recover"
CLAUDE_SWITCH_CRASH_AFTER=cli-saved "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
rotate rt-a4
out="$(E recover)"
check "stopped before the token write: the renewed token of A stays, the CLI is unchanged" '[ "$(live_rt)" = rt-a4 ] && [ "$(file_acct)" = AAAAAAAA-1 ] && echo "$out" | grep -q "nothing to undo"'
E cli save >/dev/null
check "...and it is saved as A" '[ "$(saved_rt AAAAAAAA-1)" = rt-a4 ] && [ "$(saved_rt BBBBBBBB-2)" = rt-b2 ]'
CLAUDE_SWITCH_CRASH_AFTER=cli-keychain "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
rotate rt-b3
out="$(E recover)"
unclear='[ "$(file_acct)" = "" ] && [ "$(saved_rt AAAAAAAA-1)" = rt-a4 ] && [ "$(saved_rt BBBBBBBB-2)" = rt-b2 ] && echo "$out" | grep -q "cannot tell whose"'
check "stopped after the token write, then the token changed: kept, and saved for nobody" '[ "$(live_rt)" = rt-b3 ] && '"$unclear"
E tick >/dev/null
check "...also not by the next tick" "$unclear"
live_login AAAAAAAA-1 rt-a4
CLAUDE_SWITCH_CRASH_AFTER=cli-writing "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
E recover | grep -q "rolled back"; rc=$?
check "stopped just before the token write: back to A" '[ $rc = 0 ] && [ "$(live_rt)" = rt-a4 ] && [ "$(file_acct)" = AAAAAAAA-1 ]'
CLAUDE_SWITCH_CRASH_AFTER=cli-keychain "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
live_login AAAAAAAA-1 rt-a5
out="$(E recover)"
check "a new sign-in to A after the crash is never saved as B" '[ "$(live_rt)" = rt-a5 ] && '"$unclear"
live_login BBBBBBBB-2 rt-b2; E cli save >/dev/null
CLAUDE_SWITCH_CRASH_AFTER=cli-keychain "$ENGINE" cli switch AAAAAAAA >/dev/null 2>&1
live_login DDDDDDDD-4 rt-d0
E recover >/dev/null
check "the user signed in to another account meanwhile: that login stays" '[ "$(live_rt)" = rt-d0 ] && [ "$(file_acct)" = DDDDDDDD-4 ]'
live_login AAAAAAAA-1 rt-a3; E cli save >/dev/null; live_login BBBBBBBB-2 rt-b2; E cli save >/dev/null; live_login AAAAAAAA-1 rt-a3

echo "~/.claude.json that cannot be read"
cp "$HOME/.claude.json" "$T/good.json"; cp "$FAKE_KEYCHAIN" "$T/good-kc.json"
# unchanged <bad file>: the file and the Keychain are byte for byte as before, and no journal is left
unchanged() { cmp -s "$1" "$HOME/.claude.json" && cmp -s "$T/good-kc.json" "$FAKE_KEYCHAIN" && [ ! -e "$CLAUDE_SWITCH_HOME/journal.json" ]; }
head -c 40 "$T/good.json" > "$T/cut.json"; : > "$T/empty.json"; echo '["a list"]' > "$T/list.json"
for bad in cut empty list; do
  cp "$T/$bad.json" "$HOME/.claude.json"
  check "$bad file: switch refused, nothing changed" '! E cli switch BBBBBBBB >/dev/null && grep -q "Cannot read ~/.claude.json" "$T/err" && unchanged "$T/$bad.json"'
  check "$bad file: --force refused too" '! E cli switch BBBBBBBB --force >/dev/null && unchanged "$T/$bad.json"'
  check "$bad file: add refused, nothing changed" '! E cli add >/dev/null && grep -q "Cannot read ~/.claude.json" "$T/err" && unchanged "$T/$bad.json"'
  check "$bad file: status and tick still work" 'E status >/dev/null && E tick >/dev/null && unchanged "$T/$bad.json"'
done
cp "$T/good.json" "$HOME/.claude.json"
CLAUDE_SWITCH_CRASH_AFTER=cli-keychain "$ENGINE" cli switch BBBBBBBB >/dev/null 2>&1
cp "$T/cut.json" "$HOME/.claude.json"
check "recover keeps a cut file and the journal" 'E recover | grep -q "\"ok\": false.*Cannot read ~/.claude.json" && cmp -s "$T/cut.json" "$HOME/.claude.json" && [ -e "$CLAUDE_SWITCH_HOME/journal.json" ]'
cp "$T/good.json" "$HOME/.claude.json"
check "...and finishes when the file is good again" 'E recover | grep -q finished && [ "$(file_acct)" = BBBBBBBB-2 ] && grep -q numStartups "$HOME/.claude.json"'
rm "$HOME/.claude.json"
check "no file at all: switch makes one" 'E cli switch AAAAAAAA >/dev/null && [ "$(file_acct)" = AAAAAAAA-1 ]'
cp "$T/good.json" "$HOME/.claude.json"

echo "switch the desktop app and the CLI together"
login_as AAAAAAAA-1 cookieA; E add >/dev/null; login_as BBBBBBBB-2 cookieB; E add >/dev/null; login_as AAAAAAAA-1 cookieA
out="$(E switch BBBBBBBB)"
check "setting off: the CLI stays" '[ "$(file_acct)" = AAAAAAAA-1 ] && ! echo "$out" | grep -q "\"cli\""'
out="$(E switch AAAAAAAA --cli)"
check "--cli: the CLI does not move when it is already there" 'echo "$out" | grep -q "\"cli\": \"same\""'
E set cliOnSwitch on >/dev/null
check "setting in status" '[ "$(st "print(d[\"settings\"][\"cliOnSwitch\"])")" = True ]'
out="$(E switch BBBBBBBB)"
check "setting on: the CLI follows" '[ "$(file_acct)" = BBBBBBBB-2 ] && echo "$out" | grep -q "\"cli\": \"switched\""'
out="$(E switch AAAAAAAA --no-cli)"
check "--no-cli: the desktop switches, the CLI stays" 'grep -q "\"lastKnownAccountUuid\": \"AAAAAAAA-1\"" "$A/config.json" && [ "$(file_acct)" = BBBBBBBB-2 ]'
touch "$HOME/.cli-running"
E switch BBBBBBBB --no-cli >/dev/null
out="$(E switch AAAAAAAA)"
check "claude runs: the desktop switches, the CLI stays, with a message" 'grep -q "\"lastKnownAccountUuid\": \"AAAAAAAA-1\"" "$A/config.json" && [ "$(file_acct)" = BBBBBBBB-2 ] && echo "$out" | grep -q "\"cli\": \"kept\"" && echo "$out" | grep -q "claude runs"'
rm -f "$HOME/.cli-running"
login_as CCCCCCCC-3 cookieC; E add >/dev/null; login_as AAAAAAAA-1 cookieA
out="$(E switch CCCCCCCC --cli)"
check "no CLI login for the target: the CLI stays, with a message" 'echo "$out" | grep -q "\"cli\": \"kept\"" && echo "$out" | grep -q "No CLI login"'

E switch AAAAAAAA >/dev/null
out="$(E switch CCCCCCCC)"
check "setting on, no CLI login for the target: no message" '! echo "$out" | grep -q "\"cli\""'

echo "an account known only to the CLI"
live_login DDDDDDDD-4 rt-d1; E cli save >/dev/null
check "it shows in status" '[ "$(acct DDDD "a[\"cli\"][\"saved\"]")" = True ]'
check "list has a CLI column" 'E list | grep -q CLI'

echo "claude sessions in terminals"
check "cli sessions: none" '[ "$(E cli sessions | py "import json,sys;print(len(json.load(sys.stdin)[\"sessions\"]))")" = 0 ]'
echo '[{"pid":0,"cwd":"~/a","app":"Terminal"},{"pid":0,"cwd":"~/b","app":"iTerm2"}]' > "$HOME/.cli-running"
check "cli sessions lists folder and app" 'E cli sessions | grep -q "\"cwd\": \"~/b\", \"app\": \"iTerm2\""'
out="$(E cli quit-sessions)"
check "quit-sessions quits all of them" 'echo "$out" | py "import json,sys;d=json.load(sys.stdin);assert d[\"ok\"] and len(d[\"quit\"])==2 and not d[\"stillRunning\"]"'
check "...then the CLI is not refused" '[ ! -e "$HOME/.cli-running" ] && E cli switch DDDDDDDD >/dev/null'
echo '[{"pid":0,"cwd":"~/a","app":"Terminal"},{"pid":0,"cwd":"~/b","app":"VS Code","stuck":true}]' > "$HOME/.cli-running"
out="$(E cli quit-sessions)"
check "a session that does not quit is reported" 'echo "$out" | py "import json,sys;d=json.load(sys.stdin);assert not d[\"ok\"] and len(d[\"quit\"])==1 and d[\"stillRunning\"][0][\"cwd\"]==\"~/b\""'
check "...and the CLI still refuses to switch" '! E cli switch BBBBBBBB >/dev/null && grep -q "claude runs" "$T/err"'
echo '[{"pid":11,"cwd":"~/a","app":"Terminal"},{"pid":12,"cwd":"~/new","app":"iTerm2"}]' > "$HOME/.cli-running"
out="$(E cli quit-sessions 11)"
check "quit-sessions <pid> quits only that one" 'echo "$out" | py "import json,sys;d=json.load(sys.stdin);assert d[\"ok\"] and [x[\"pid\"] for x in d[\"quit\"]]==[11]"'
check "...a session opened later keeps running" 'E cli sessions | grep -q "~/new" && ! E cli sessions | grep -q "~/a"'
check "...so the CLI still refuses to switch" '! E cli switch BBBBBBBB >/dev/null && grep -q "claude runs" "$T/err"'
check "a wrong process ID is refused" '! E cli quit-sessions all >/dev/null && grep -q "Usage:" "$T/err"'
check "quit-sessions is logged" 'grep -q "cli quit-sessions: 1 quit, 1 still running" "$CLAUDE_SWITCH_HOME/switch.log"'
rm -f "$HOME/.cli-running"

echo "forget and remove"
E cli forget DDDDDDDD >/dev/null
check "cli forget deletes the saved tokens" '[ -z "$(kc "$SAVED" DDDDDDDD-4)" ]'
check "...and status shows it" '[ "$(acct DDDD "a[\"cli\"][\"saved\"]")" = False ]'
E cli switch BBBBBBBB >/dev/null; login_as AAAAAAAA-1 cookieA
check "remove refuses the account the CLI uses" '! E remove BBBBBBBB >/dev/null && grep -q "claude CLI uses" "$T/err"'
E cli switch AAAAAAAA >/dev/null
E remove BBBBBBBB >/dev/null
check "remove deletes the CLI login too" '[ -z "$(kc "$SAVED" BBBBBBBB-2)" ]'

echo; echo "$pass passed, $fail failed"; [ "$fail" = 0 ]
