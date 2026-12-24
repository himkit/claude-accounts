#!/usr/bin/env python3
"""Cross-platform tests for engine/claude-switch.

Runs on macOS, Linux and Windows with plain Python 3 (no third-party modules needed; the AES
decryption checks are skipped and reported when `cryptography` is not installed).

Usage: python3 tests/engine_platform_test.py
"""
import hashlib, importlib.machinery, importlib.util, json, os, shutil, signal, sqlite3, stat, subprocess, sys, tempfile, time

sys.dont_write_bytecode = True  # importing the engine as a module must not leave __pycache__ in the repo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.join(ROOT, "engine", "claude-switch")

PASS = 0
FAIL = 0


def check(name, ok, detail=""):
    global PASS, FAIL
    if ok:
        PASS += 1
        print(f"  ok   {name}")
    else:
        FAIL += 1
        print(f"  FAIL {name}" + (f" ({detail})" if detail else ""))


def heading(name):
    print(name)


def cleanup(path):
    for dp, dns, fns in os.walk(path):
        for name in dns + fns:
            try:
                os.chmod(os.path.join(dp, name), 0o700)
            except OSError:
                pass
    try:
        os.chmod(path, 0o700)
    except OSError:
        pass
    shutil.rmtree(path, ignore_errors=True)


def make_env(tmp, **extra):
    home = os.path.join(tmp, "userhome")
    os.makedirs(home, exist_ok=True)
    env = dict(os.environ)
    env.update({
        "HOME": home,
        "CLAUDE_APP_DIR": os.path.join(tmp, "app"),
        "CLAUDE_SWITCH_HOME": os.path.join(tmp, "sw"),
        "CLAUDE_SWITCH_BACKUPS": os.path.join(tmp, "backups"),
        "CLAUDE_SWITCH_TEST": "1",
        "CLAUDE_INFO_PLIST": os.path.join(tmp, "Info.plist"),
        "CLAUDE_SWITCH_CLAUDE_BIN": os.path.join(tmp, "no-claude"),
    })
    if os.name == "nt":
        env["USERPROFILE"] = home
        if os.environ.get("SYSTEMROOT"):
            env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]
        env.setdefault("APPDATA", os.path.join(home, "AppData", "Roaming"))
        env.setdefault("LOCALAPPDATA", os.path.join(home, "AppData", "Local"))
    for k in ("CLAUDE_SWITCH_CRASH_AFTER", "CLAUDE_SWITCH_QUIT_FAIL", "CLAUDE_SWITCH_TEST_COPY_MOVE",
              "CLAUDE_SWITCH_GH", "CLAUDE_ACCOUNTS_API", "CLAUDE_ACCOUNTS_WEB"):
        env.pop(k, None)
    for k, v in extra.items():
        if v is None:
            env.pop(k, None)
        else:
            env[k] = v
    return env


def run_cli(env, *args, input=None, timeout=120):
    return subprocess.run([sys.executable, ENGINE, *args], env=env, input=input,
                          capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=timeout)


def run_json(env, *args, input=None, timeout=120):
    r = run_cli(env, *args, input=input, timeout=timeout)
    if r.returncode != 0:
        raise AssertionError(f"engine {' '.join(args)} failed ({r.returncode}): {r.stderr.strip()}")
    return json.loads(r.stdout)


def load_engine(env, name="engine_platform_mod"):
    """Import engine/claude-switch as a module with `env` visible at import time."""
    old_env = os.environ.copy()
    old_umask = None
    if os.name != "nt":
        old_umask = os.umask(0)
        os.umask(old_umask)
    try:
        os.environ.clear()
        os.environ.update(env)
        if os.name != "nt":
            os.umask(0o077)
        loader = importlib.machinery.SourceFileLoader(name, ENGINE)
        spec = importlib.util.spec_from_loader(name, loader)
        mod = importlib.util.module_from_spec(spec)
        loader.exec_module(mod)
        return mod
    finally:
        os.environ.clear()
        os.environ.update(old_env)
        if old_umask is not None:
            os.umask(old_umask)


def login_as(app, account, cookie="cookie", extra_cfg=None):
    os.makedirs(app, exist_ok=True)
    db = os.path.join(app, "Cookies")
    if os.path.exists(db):
        os.remove(db)
    con = sqlite3.connect(db)
    con.execute("create table cookies(host_key,name,value)")
    con.execute("insert into cookies values('.claude.ai','sessionKey',?)", (cookie,))
    con.commit()
    con.close()
    ls = os.path.join(app, "Local Storage")
    if os.path.exists(ls):
        shutil.rmtree(ls)
    os.makedirs(ls)
    with open(os.path.join(ls, "data"), "w", encoding="utf-8") as f:
        f.write(f"ls-{account}")
    data = {"locale": "en", "lastKnownAccountUuid": account, "oauth:tokenCacheV2": f"tok-{account}"}
    if extra_cfg:
        data.update(extra_cfg)
    with open(os.path.join(app, "config.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


def config_of(app):
    with open(os.path.join(app, "config.json"), encoding="utf-8") as f:
        return json.load(f)


def cookie_value(app):
    con = sqlite3.connect(os.path.join(app, "Cookies"))
    try:
        row = con.execute("select value from cookies where name='sessionKey'").fetchone()
        return row[0] if row else None
    finally:
        con.close()


# ---------- 1. full switch, UTF-8 config, status paths, report ----------

def test_switch_unicode():
    heading("switch, UTF-8 config.json round-trip, status paths, report")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        A = "aaaaaaaa-1111-4111-8111-111111111111"
        B = "bbbbbbbb-2222-4222-8222-222222222222"
        os.makedirs(os.path.join(app, "claude-code-sessions", A, "org1"))
        os.makedirs(os.path.join(app, "claude-code-sessions", B, "org2"))
        os.makedirs(env["HOME"], exist_ok=True)
        with open(os.path.join(app, "claude-code-sessions", A, "org1", "local_a1.json"), "w",
                  encoding="utf-8") as f:
            f.write('{"sessionId":"local_a1"}')
        with open(os.path.join(app, "claude-code-sessions", B, "org2", "local_b1.json"), "w",
                  encoding="utf-8") as f:
            f.write('{"sessionId":"local_b1"}')

        unicode_cfg = {"displayLocale": "English (UK) — Café ✓ 日本語", "customNote": "Ünïcödé"}
        login_as(app, B, "cookieB", unicode_cfg)
        out = run_json(env, "add")
        check("add saves the login", out.get("ok") is True)
        check("add signs out but keeps UTF-8 config keys",
              config_of(app).get("displayLocale") == unicode_cfg["displayLocale"]
              and config_of(app).get("customNote") == unicode_cfg["customNote"]
              and not config_of(app).get("oauth:tokenCacheV2"))

        login_as(app, A, "cookieA", unicode_cfg)
        out = run_json(env, "switch", B[:8])
        check("switch to B succeeds", out.get("ok") is True, str(out))
        check("B cookie loaded", cookie_value(app) == "cookieB")
        check("B token loaded", config_of(app).get("oauth:tokenCacheV2") == f"tok-{B}")
        check("UTF-8 config keys kept through load_login",
              config_of(app).get("displayLocale") == unicode_cfg["displayLocale"]
              and config_of(app).get("customNote") == unicode_cfg["customNote"])
        with open(os.path.join(app, "Local Storage", "data"), encoding="utf-8") as f:
            check("B local storage loaded", f.read() == f"ls-{B}")

        st = run_json(env, "status")
        paths = st.get("paths") or {}
        same = lambda a, b: os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))
        check("status reports paths",
              same(paths.get("app", ""), env["CLAUDE_APP_DIR"])
              and same(paths.get("base", ""), env["CLAUDE_SWITCH_HOME"])
              and same(paths.get("backups", ""), env["CLAUDE_SWITCH_BACKUPS"]), str(paths))

        r = run_cli(env, "report", "--app-version", "9.9.9")
        rep = r.stdout
        check("report takes --app-version", r.returncode == 0 and "App version: 9.9.9" in rep)
        check("report prints the real platform", "Platform:" in rep and "macOS:" not in rep)
    finally:
        cleanup(tmp)


# ---------- 2. a config.json that does not parse must not be overwritten ----------

def test_bad_config_keeps_login():
    heading("load_login refuses an unreadable config.json before deleting anything")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        os.makedirs(app, exist_ok=True)
        login_as(app, "aaaaaaaa-1111-4111-8111-111111111111", "cookieA")
        bad = b'{"locale": "fr", "broken": '
        cfg = os.path.join(app, "config.json")
        with open(cfg, "wb") as f:
            f.write(bad)
        mod = load_engine(env, "engine_bad_config")
        raised = None
        try:
            mod.load_login(None)
        except Exception as e:
            raised = f"{type(e).__name__}: {e}"
        check("load_login raises on an unreadable config", raised is not None and "Nothing was changed" in raised,
              str(raised))
        check("...config.json is unchanged", open(cfg, "rb").read() == bad)
        check("...Cookies is still there", os.path.exists(os.path.join(app, "Cookies")))
        check("...Local Storage is still there", os.path.isdir(os.path.join(app, "Local Storage")))
    finally:
        cleanup(tmp)


# ---------- 3. lock and Busy with a real second process ----------

def test_lock_busy():
    heading("lock / Busy with a real second process")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    child = None
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        acc = "aaaaaaaa-1111-4111-8111-111111111111"
        os.makedirs(os.path.join(app, "claude-code-sessions", acc, "org1"))
        with open(os.path.join(app, "claude-code-sessions", acc, "org1", "local_a1.json"), "w",
                  encoding="utf-8") as f:
            f.write('{"sessionId":"local_a1"}')
        login_as(app, acc, "cookieA")
        script = os.path.join(tmp, "hold_lock.py")
        with open(script, "w", encoding="utf-8") as f:
            release = os.path.join(tmp, "release_lock")
            f.write(
                "import importlib.machinery, importlib.util, os, sys, time\n"
                "sys.dont_write_bytecode = True\n"
                f"loader = importlib.machinery.SourceFileLoader('engine_hold', {ENGINE!r})\n"
                "spec = importlib.util.spec_from_loader('engine_hold', loader)\n"
                "m = importlib.util.module_from_spec(spec); loader.exec_module(m)\n"
                "with m.lock():\n"
                "    print('LOCKED', flush=True)\n"
                f"    deadline = time.time() + 60\n"
                f"    while not os.path.exists({release!r}) and time.time() < deadline:\n"
                "        time.sleep(0.1)\n"
            )
        child = subprocess.Popen([sys.executable, script], env=env, stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
        line = child.stdout.readline().strip()
        check("second process holds the lock", line == "LOCKED", repr(line))

        r = run_cli(env, "add")
        check("engine reports Busy to a second process",
              r.returncode == 1 and "Another switch is running" in r.stderr, r.stderr.strip())
        journal = os.path.join(env["CLAUDE_SWITCH_HOME"], "journal.json")
        os.makedirs(env["CLAUDE_SWITCH_HOME"], exist_ok=True)
        with open(journal, "w", encoding="utf-8") as f:
            json.dump({"op": "switch", "step": "started"}, f)
        st = run_json(env, "status")
        check("status: switchRunning true", st.get("switchRunning") is True)
        check("status: no pending recovery while the lock is held", st.get("pendingRecovery") is False)
        rec = run_json(env, "recover")
        check("recover waits instead of failing", rec.get("ok") is True and rec.get("running") is True, str(rec))
        check("journal is kept for the running switch", os.path.exists(journal))

        with open(release, "w", encoding="utf-8") as f:
            f.write("release")
        child.wait(timeout=30)
        child = None
        st = run_json(env, "status")
        check("after the lock is free: pending recovery", st.get("pendingRecovery") is True)
        rec = run_json(env, "recover")
        check("recover finishes after the lock is free",
              rec.get("ok") is True and rec.get("recovered") is True)
        check("journal removed after recover", not os.path.exists(journal))
    finally:
        if child is not None:
            child.kill()
            child.wait()
        cleanup(tmp)


# ---------- 4. backup, restore, restore-removed without rsync ----------

def test_backup_restore():
    heading("backup / restore / restore-removed in Python (no rsync)")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        sess = os.path.join(app, "claude-code-sessions")
        A = "aaaaaaaa-1111-4111-8111-111111111111"
        B = "bbbbbbbb-2222-4222-8222-222222222222"
        org_a = os.path.join(sess, A, "org1")
        os.makedirs(org_a)
        os.makedirs(os.path.join(sess, B, "org2"))
        f1, f2 = os.path.join(org_a, "local_f1.json"), os.path.join(org_a, "local_f2.json")
        with open(f1, "w", encoding="utf-8") as f:
            f.write('{"v":"one"}')
        with open(f2, "w", encoding="utf-8") as f:
            f.write('{"v":"two"}')
        mtime = 1_700_000_000
        os.utime(f1, (mtime, mtime))
        os.utime(f2, (mtime, mtime))
        out = run_json(env, "backup")
        bk = out["path"]
        bk_f1 = os.path.join(bk, A, "org1", "local_f1.json")
        check("backup copies the sessions", os.path.isfile(bk_f1))
        check("backup keeps mtimes (needed by sync)", int(os.path.getmtime(bk_f1)) == mtime)

        with open(os.path.join(org_a, "local_new.json"), "w", encoding="utf-8") as f:
            f.write('{"v":"new"}')
        os.remove(f2)
        with open(f1, "w", encoding="utf-8") as f:
            f.write('{"v":"changed"}')
        name = os.path.basename(bk)
        out = run_json(env, "restore", name)
        check("restore succeeds", out.get("ok") is True, str(out))
        check("restore mirrors with delete", not os.path.exists(os.path.join(org_a, "local_new.json")))
        check("restore brings back a deleted file", os.path.isfile(f2))
        with open(f1, encoding="utf-8") as f:
            check("restore restores content", json.load(f)["v"] == "one")
        check("restore keeps mtime", int(os.path.getmtime(f1)) == mtime)
        undo = os.path.join(env["CLAUDE_SWITCH_BACKUPS"], out["undo"])
        check("pre-restore undo backup holds the changed file",
              os.path.isfile(os.path.join(undo, A, "org1", "local_new.json")))

        # restore-removed: skip files newer in Claude, update older, copy missing
        C = "cccccccc-3333-4333-8333-333333333333"
        rm_name = "removed-20260101-000000-cccccccc"
        rm_src = os.path.join(env["CLAUDE_SWITCH_BACKUPS"], rm_name, C, "org")
        cur_dst = os.path.join(sess, C, "org")
        os.makedirs(rm_src)
        os.makedirs(cur_dst)
        old, mid = 1_600_000_000, 1_700_000_000
        for n, v in (("local_c1.json", "backup-1"), ("local_c2.json", "backup-2"), ("local_c3.json", "backup-3")):
            p = os.path.join(rm_src, n)
            with open(p, "w", encoding="utf-8") as f:
                f.write('{"v":"%s"}' % v)
            os.utime(p, (mid, mid))
        newer = os.path.join(cur_dst, "local_c1.json")
        older = os.path.join(cur_dst, "local_c2.json")
        with open(newer, "w", encoding="utf-8") as f:
            f.write('{"v":"new"}')
        os.utime(newer, (1_800_000_000, 1_800_000_000))
        with open(older, "w", encoding="utf-8") as f:
            f.write('{"v":"old"}')
        os.utime(older, (old, old))
        out = run_json(env, "restore", rm_name)
        check("restore-removed succeeds", out.get("ok") is True, str(out))
        with open(newer, encoding="utf-8") as f:
            check("restore-removed keeps a newer file", json.load(f)["v"] == "new")
        with open(older, encoding="utf-8") as f:
            check("restore-removed updates an older file", json.load(f)["v"] == "backup-2")
        check("restore-removed copies a missing file",
              os.path.isfile(os.path.join(cur_dst, "local_c3.json")))
    finally:
        cleanup(tmp)


# ---------- 5. recover() rollback failure keeps the journal ----------

def _lock_file_windows(path):
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                                     ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel32.CreateFileW.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    handle = kernel32.CreateFileW(path, 0x80000000, 0x1, None, 3, 0, None)
    if not handle or handle == ctypes.c_void_p(-1).value:
        raise OSError(ctypes.get_last_error(), "CreateFileW failed")
    return kernel32, handle


def test_recover_failure():
    heading("recover() rollback failure returns ok:false and keeps the journal")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    locked = None
    env = None
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        A = "aaaaaaaa-1111-4111-8111-111111111111"
        B = "bbbbbbbb-2222-4222-8222-222222222222"
        os.makedirs(app, exist_ok=True)
        os.makedirs(env["HOME"], exist_ok=True)
        login_as(app, B, "cookieB")
        # last-state is the login recover would roll back to
        last = os.path.join(env["CLAUDE_SWITCH_HOME"], "last-state")
        os.makedirs(last, exist_ok=True)
        login_as(last, A, "cookieA")
        with open(os.path.join(last, "config-keys.json"), "w", encoding="utf-8") as f:
            json.dump({"lastKnownAccountUuid": A, "oauth:tokenCacheV2": f"tok-{A}"}, f)
        os.remove(os.path.join(last, "config.json"))
        with open(os.path.join(env["CLAUDE_SWITCH_HOME"], "journal.json"), "w", encoding="utf-8") as f:
            json.dump({"op": "switch", "step": "saved", "target": A, "source": B}, f)
        journal = os.path.join(env["CLAUDE_SWITCH_HOME"], "journal.json")

        skip_reason = None
        if os.name == "nt":
            try:
                locked = _lock_file_windows(os.path.join(app, "Cookies"))
            except OSError as e:
                skip_reason = f"could not lock file: {e}"
        else:
            if hasattr(os, "geteuid") and os.geteuid() == 0:
                skip_reason = "running as root can delete inside a read-only folder"
            else:
                os.chmod(app, stat.S_IRUSR | stat.S_IXUSR)

        if skip_reason:
            print(f"  skip recover failure case: {skip_reason}")
        else:
            r = run_cli(env, "recover")
            out = None
            try:
                out = json.loads(r.stdout)
            except ValueError:
                pass
            check("recover returns JSON, not a traceback",
                  r.returncode == 0 and isinstance(out, dict), (r.stdout + r.stderr)[:200])
            check("recover reports ok:false", isinstance(out, dict) and out.get("ok") is False, str(out))
            msg = (out or {}).get("message", "")
            check("recover message says to close Claude and run recover again",
                  "Close Claude" in msg and "recover again" in msg, msg)
            check("journal is kept after failed rollback", os.path.exists(journal))
            check("Cookies is still there after failed rollback",
                  os.path.exists(os.path.join(app, "Cookies")))

            if os.name == "nt":
                kernel32, handle = locked
                kernel32.CloseHandle(handle)
                locked = None
            else:
                os.chmod(app, 0o755)
            out = run_json(env, "recover")
            check("recover succeeds once the file can be removed",
                  out.get("ok") is True and out.get("action") == "rolled back", str(out))
            check("journal removed after success", not os.path.exists(journal))
            check("rollback restored the last-state login", cookie_value(app) == "cookieA")
    finally:
        if locked is not None:
            try:
                locked[0].CloseHandle(locked[1])
            except Exception:
                pass
        if env:
            try:
                os.chmod(env["CLAUDE_APP_DIR"], 0o755)
            except Exception:
                pass
        cleanup(tmp)


# ---------- 6. cookie decryption per platform ----------

def _cookie_db(path, version, rows):
    if os.path.exists(path):
        os.remove(path)
    con = sqlite3.connect(path)
    con.execute("create table meta(key, value)")
    con.execute("insert into meta values('version', ?)", (str(version),))
    con.execute("create table cookies(host_key, name, encrypted_value)")
    for host, name, blob in rows:
        con.execute("insert into cookies values(?, ?, ?)", (host, name, blob))
    con.commit()
    con.close()


def test_decryption():
    heading("cookie decryption (Linux peanuts, Windows AES-GCM, macOS openssl)")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        mod = load_engine(env, "engine_decrypt")
        try:
            from cryptography.hazmat.primitives import padding as sym_padding
            from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
            crypto_ok = True
        except Exception:
            crypto_ok = False

        if not crypto_ok:
            print("  skip AES decryption cases: cryptography is not installed")

        if crypto_ok:
            # Linux: PBKDF2(SHA1, "peanuts", "saltysalt", 1), AES-128-CBC, IV 16 spaces
            key = hashlib.pbkdf2_hmac("sha1", b"peanuts", b"saltysalt", 1, 16)
            padder = sym_padding.PKCS7(128).padder()
            plain = hashlib.sha256(b".claude.ai").digest() + b"sk-ant-LINUX"
            padded = padder.update(plain) + padder.finalize()
            enc = Cipher(algorithms.AES(key), modes.CBC(b" " * 16)).encryptor()
            ct = enc.update(padded) + enc.finalize()
            db = os.path.join(tmp, "linux-cookies.db")
            _cookie_db(db, 24, [(".claude.ai", "sessionKey", b"v10" + ct)])
            out = mod.decrypt_cookies_linux(db)
            check("Linux peanuts path decrypts a synthetic v10 cookie",
                  out.get("sessionKey") == "sk-ant-LINUX", str(out))

            # Windows: AES-256-GCM, v10 blob: 3-byte prefix + 12-byte IV + 16-byte tag
            wkey = bytes(range(32))
            nonce = bytes(range(12))
            wplain = hashlib.sha256(b".claude.ai").digest() + b"sk-ant-WINDOWS"
            ct_tag = AESGCM(wkey).encrypt(nonce, wplain, None)
            db = os.path.join(tmp, "windows-cookies.db")
            _cookie_db(db, 24, [(".claude.ai", "sessionKey", b"v10" + nonce + ct_tag)])
            out = mod.decrypt_cookies_windows(db, wkey)
            check("Windows AES-256-GCM path decrypts a synthetic v10 cookie",
                  out.get("sessionKey") == "sk-ant-WINDOWS", str(out))

            # app-bound (v20) values and Local State app_bound_encrypted_key are distinct
            _cookie_db(db, 24, [(".claude.ai", "sessionKey", b"v20" + b"\0" * 40)])
            ab_err = None
            try:
                mod.decrypt_cookies_windows(db, wkey)
            except ValueError as e:
                ab_err = str(e)
            check("Windows app-bound v20 cookie gives decrypt-app-bound", ab_err == "decrypt-app-bound", str(ab_err))
            ls = os.path.join(tmp, "Local State")
            with open(ls, "w", encoding="utf-8") as f:
                json.dump({"os_crypt": {"app_bound_encrypted_key": "RFBBUEkAAAA="}}, f)
            ab_err = None
            try:
                mod.windows_local_state_key(ls)
            except ValueError as e:
                ab_err = str(e)
            check("Windows Local State app-bound key gives decrypt-app-bound",
                  ab_err == "decrypt-app-bound", str(ab_err))

        # macOS: /usr/bin/openssl path (only where openssl exists)
        if os.path.exists("/usr/bin/openssl"):
            key = hashlib.pbkdf2_hmac("sha1", b"test-pw", b"saltysalt", 1003, 16)
            plain = hashlib.sha256(b".claude.ai").digest() + b"sk-ant-MAC"
            r = subprocess.run(["/usr/bin/openssl", "enc", "-aes-128-cbc", "-nosalt", "-K", key.hex(),
                                "-iv", "20" * 16], input=plain, capture_output=True, check=True)
            db = os.path.join(tmp, "mac-cookies.db")
            _cookie_db(db, 24, [(".claude.ai", "sessionKey", b"v10" + r.stdout)])
            out = mod.decrypt_cookies_macos(db, "test-pw")
            check("macOS openssl path decrypts a synthetic v10 cookie",
                  out.get("sessionKey") == "sk-ant-MAC", str(out))
        else:
            print("  skip macOS openssl case: /usr/bin/openssl is not present")

        # Off macOS usage-cookies takes no stdin password (errors per account, never FAIL)
        if not mod.IS_MAC:
            app = env["CLAUDE_APP_DIR"]
            acc = "aaaaaaaa-1111-4111-8111-111111111111"
            os.makedirs(app, exist_ok=True)
            with open(os.path.join(app, "config.json"), "w", encoding="utf-8") as f:
                json.dump({"lastKnownAccountUuid": acc, "oauth:tokenCacheV2": f"tok-{acc}"}, f)
            _cookie_db(os.path.join(app, "Cookies"), 24,
                       [(".claude.ai", "sessionKey", b"v10" + b"not-a-cookie")])
            r = run_cli(env, "usage-cookies", input="")
            ok = r.returncode == 0
            try:
                out = json.loads(r.stdout) if ok else {}
                ok = ok and acc in (out.get("accounts") or {})
            except ValueError:
                ok = False
            check("usage-cookies does not require a stdin password off macOS",
                  ok, (r.stdout + r.stderr)[:200])
    finally:
        cleanup(tmp)


def test_ghost_profiles():
    heading("ghost profiles: <acc>.tmp / <acc>.old are never accounts")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        A = "aaaaaaaa-1111-4111-8111-111111111111"
        B = "bbbbbbbb-2222-4222-8222-222222222222"
        C = "cccccccc-3333-4333-8333-333333333333"
        S = os.path.join(app, "claude-code-sessions")
        os.makedirs(os.path.join(S, A, "org1"))
        os.makedirs(os.path.join(S, B, "org2"))
        os.makedirs(env["HOME"], exist_ok=True)
        login_as(app, B, "cookieB")
        run_json(env, "add")
        login_as(app, A, "cookieA")
        profiles = os.path.join(env["CLAUDE_SWITCH_HOME"], "profiles")
        for suffix in (".tmp", ".old"):
            ghost = os.path.join(profiles, B + suffix)
            os.makedirs(ghost, exist_ok=True)
            with open(os.path.join(ghost, "meta.json"), "w", encoding="utf-8") as f:
                f.write('{"savedAt": 1, "mode": "switch"}')

        st = run_json(env, "status")
        ids = [a["id"] for a in st["accounts"]]
        check("status lists the real account once, no .tmp/.old",
              ids.count(B) == 1 and (B + ".tmp") not in ids and (B + ".old") not in ids, str(ids))
        r = run_cli(env, "list")
        check("list shows one row for the account, no ghost names",
              r.returncode == 0 and r.stdout.count(B[:8]) == 1
              and ".tmp" not in r.stdout and ".old" not in r.stdout, r.stdout)
        sw = run_json(env, "switch", B[:8])
        check("switch by short id resolves the one account",
              sw.get("ok") is True and cookie_value(app) == "cookieB", str(sw))
        sw = run_json(env, "switch", B)  # full id too
        check("switch by full id resolves the one account", sw.get("account") == B, str(sw))

        # restore-removed must not restore a <acc>.tmp staging folder from a backup
        bk_name = "removed-20260101-000000-cccccccc"
        bk = os.path.join(env["CLAUDE_SWITCH_BACKUPS"], bk_name)
        for name in (C, C + ".tmp"):
            org = os.path.join(bk, name, "org")
            os.makedirs(org, exist_ok=True)
            with open(os.path.join(org, "local_c1.json"), "w", encoding="utf-8") as f:
                f.write('{"sessionId":"local_c1"}')
        run_json(env, "restore", bk_name)
        check("restore-removed ignores <acc>.tmp in the backup",
              os.path.isdir(os.path.join(S, C)) and not os.path.exists(os.path.join(S, C + ".tmp")))

        # a Fail while building the tmp profile removes tmp and keeps the old profile
        mod = load_engine(env, "engine_ghost_mod")
        D = "dddddddd-4444-4444-8444-444444444444"
        dest = os.path.join(profiles, D)
        os.makedirs(dest, exist_ok=True)
        with open(os.path.join(dest, "meta.json"), "w", encoding="utf-8") as f:
            f.write('{"savedAt": 1, "mode": "switch"}')
        def boom(*_a, **_k):
            raise mod.Fail("boom")
        mod.copy_file = boom
        raised = None
        try:
            mod.save_login(dest, "switch")
        except mod.Fail as e:
            raised = str(e)
        check("save_login cleans <acc>.tmp when a copy raises Fail",
              raised == "boom" and not os.path.exists(dest + ".tmp") and os.path.isdir(dest), str(raised))
        with open(os.path.join(dest, "meta.json"), encoding="utf-8") as f:
            check("the old profile stays intact", json.load(f).get("savedAt") == 1)
    finally:
        cleanup(tmp)


def test_linux_process_matcher():
    heading("Linux process matcher: exe realpath, never comm alone, never the Code CLI")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        mod = load_engine(env, "engine_matcher")
        cfg = os.path.join(tmp, "fake", "claude-desktop")
        check("comm 'claude' with a different exe is not matched",
              mod.is_desktop_process("/usr/bin/claude", "claude", cfg) is False)
        check("comm 'claude-desktop' with a different exe is not matched",
              mod.is_desktop_process("/usr/bin/claude", "claude-desktop", cfg) is False)
        check("node_modules claude-code exe is skipped",
              mod.is_desktop_process("/home/u/app/node_modules/@anthropic-ai/claude-code/claude-desktop",
                                     "claude-desktop", cfg) is False)
        check("~/.local/bin/claude CLI link is skipped",
              mod.is_desktop_process(os.path.join(mod.HOME, ".local", "bin", "claude"), "claude", cfg) is False)
        check("desktop basename matches the configured desktop",
              mod.is_desktop_process("/usr/lib/claude-desktop/claude-desktop", "claude-desktop", cfg) is True)
        check("bare 'claude' outside a desktop install is not matched",
              mod.is_desktop_process("/usr/local/bin/claude", "claude",
                                     os.path.join(tmp, "fake", "claude")) is False)
        if os.name != "nt":  # POSIX /opt paths cannot be expressed as Windows realpaths
            check("bare 'claude' inside /opt/claude* is matched",
                  mod.is_desktop_process("/opt/claude-desktop/claude", "claude",
                                         "/opt/claude-desktop/claude") is True)
        fake = os.path.join(tmp, "bin", "claude")
        os.makedirs(os.path.dirname(fake), exist_ok=True)
        with open(fake, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\n")
        os.chmod(fake, 0o755)
        check("candidate named 'claude' outside a desktop install is rejected",
              mod._linux_desktop_candidate(fake, "claude") is False)
        check("candidate named 'claude-desktop' is accepted",
              mod._linux_desktop_candidate(fake, "claude-desktop") is True)
        default = mod._linux_default_claude_bin()
        check("Linux default is never the Code CLI path",
              not (os.path.basename(default) == "claude"
                   and not mod._linux_desktop_install_path(default)), default)
    finally:
        cleanup(tmp)


def test_windows_process_kind():
    heading("Windows: claude.exe is the desktop app or the CLI by its folder, never by its name")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        kind = load_engine(make_env(tmp), "engine_win_kind").windows_process_kind
        app = "C:\\Users\\u\\AppData\\Roaming\\Claude"
        desktop = "C:\\Users\\u\\AppData\\Local\\AnthropicClaude\\claude.exe"
        for want, exe in [
            ("desktop", desktop),
            ("desktop", "c:\\users\\U\\appdata\\local\\anthropicclaude\\app-1.2.3\\Claude.exe"),
            ("desktop", "C:\\Program Files\\WindowsApps\\Claude_1.2.3.0_x64__abc\\app\\Claude.exe"),
            ("cli", "C:\\Users\\u\\.local\\bin\\claude.exe"),
            ("cli", "C:\\Users\\u\\.local\\share\\claude\\versions\\2.1.0\\claude.exe"),
            ("cli", "C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"),
            ("cli", "C:\\Users\\u\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_x\\claude.exe"),
            ("cli", app + "\\claude-code\\2.1.0\\claude.exe"),
            ("unknown", "D:\\tools\\claude.exe"),
            ("unknown", ""),
        ]:
            check(f"{want}: {exe or '(no path)'}", kind(exe, desktop, app) == want, kind(exe, desktop, app))
        check("a configured desktop folder wins", kind("D:\\Claude\\claude.exe", "D:\\Claude\\claude.exe", app) == "desktop")
    finally:
        cleanup(tmp)


def test_windows_quit_keeps_cli():
    heading("Windows: quitting the desktop app keeps the CLI running")
    if os.name != "nt":
        print("  skip: needs Windows processes")
        return
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    procs = []
    try:
        ping = os.path.join(os.environ["SYSTEMROOT"], "System32", "PING.EXE")

        def start(*folder):
            exe = os.path.join(tmp, *folder, "claude.exe")
            os.makedirs(os.path.dirname(exe), exist_ok=True)
            shutil.copyfile(ping, exe)
            p = subprocess.Popen([exe, "-n", "120", "127.0.0.1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            procs.append(p)
            return p

        env = make_env(tmp, CLAUDE_SWITCH_TEST=None,
                       CLAUDE_SWITCH_CLAUDE_BIN=os.path.join(tmp, "AnthropicClaude", "claude.exe"))
        mod = load_engine(env, "engine_win_quit")
        mod.QUIT_WAIT = 1  # the stand-in has no window, so only the forced second step ends it
        cli = start(".local", "bin")
        time.sleep(1)
        check("the stand-ins run", cli.poll() is None, str(cli.poll()))
        check("only the CLI runs: the desktop app is not running", mod.claude_running() is False)
        desktop = start("AnthropicClaude")
        time.sleep(1)
        check("the desktop app is running", mod.claude_running() is True)
        mod.quit_claude()
        check("quit ends the desktop app", desktop.poll() is not None)
        check("...and the CLI still runs", cli.poll() is None)
        other, desktop = start("tools"), start("AnthropicClaude")
        time.sleep(1)
        try:
            mod.quit_claude()
            err = ""
        except mod.Fail as e:
            err = str(e)
        check("an unknown claude.exe stops the quit and is named", "tools" in err, err)
        check("...and nothing was quit", all(p.poll() is None for p in (cli, desktop, other)))
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
            p.wait()
        cleanup(tmp)


def test_cli_logins_off():
    heading("claude CLI logins turned off: clear message, and nothing else breaks")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        app = env["CLAUDE_APP_DIR"]
        a, b = "AAAAAAAA-1111-0000-0000-000000000000", "BBBBBBBB-2222-0000-0000-000000000000"
        config = os.path.join(env["HOME"], ".claude.json")
        with open(config, "w", encoding="utf-8") as f:
            json.dump({"oauthAccount": {"accountUuid": a}, "projects": {}}, f)
        before = open(config, "rb").read()
        login_as(app, a)
        os.makedirs(os.path.join(app, "claude-code-sessions", a, "org"))
        mod = load_engine(env, "engine_no_cli")
        check("supported on every platform", mod.CLI_SUPPORTED is True)
        check("store per platform", mod.CLI_STORE == {"darwin": "keychain", "win32": "dpapi"}.get(sys.platform, "file"))
        mod.CLI_SUPPORTED = False
        st = mod.status()
        check("status has empty CLI fields", st["cliCurrent"] == "" and st["cliRunning"] is False
              and st["cliSupported"] is False and st["cliStore"] == ""
              and not any(x["cli"]["current"] or x["cli"]["saved"] for x in st["accounts"]))
        mod.tick()
        for args in (["cli", "switch", a], ["cli", "add"], ["cli", "save"], ["cli", "sessions"], ["cli", "quit-sessions"]):
            try:
                mod.main(["claude-switch", *args])
                err = ""
            except mod.Fail as e:
                err = str(e)
            check(f"{' '.join(args[:2])} says it is turned off", "turned off" in err, err)
        mod.add()
        login_as(app, b)
        mod.add()
        out = mod.switch(a, cli=True)
        check("switch --cli: the desktop switches, the CLI is kept with a message",
              out.get("cli") == "kept" and "turned off" in out.get("cliMessage", "")
              and config_of(app)["lastKnownAccountUuid"] == a, str(out))
        s = mod.settings(); s["cliOnSwitch"] = True; mod.save_settings(s)
        check("the cliOnSwitch setting is ignored", "cli" not in mod.switch(b))
        check("remove works", mod.remove(a).get("ok") is True)
        check("~/.claude.json was never written", open(config, "rb").read() == before)
    finally:
        cleanup(tmp)


def test_cli_logins_file_store():
    """The scenarios of tests/cli_login_test.sh (macOS, Keychain) on the Linux and Windows stores: the
    tokens of the CLI in use in ~/.claude/.credentials.json, saved logins in the data folder (Linux: mode
    600 in a folder 700; Windows: DPAPI)."""
    if sys.platform == "darwin":
        heading("claude CLI logins, file store: skipped on macOS (tests/cli_login_test.sh covers the Keychain)")
        return
    heading("claude CLI logins on " + ("Windows (DPAPI)" if os.name == "nt" else "Linux (files 600)"))
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        home, sw, app = env["HOME"], env["CLAUDE_SWITCH_HOME"], env["CLAUDE_APP_DIR"]
        creds = os.path.join(home, ".claude", ".credentials.json")
        config = os.path.join(home, ".claude.json")
        saved_dir = os.path.join(sw, "cli-logins")
        ext = ".dpapi" if os.name == "nt" else ".json"
        A, B, C, D = "AAAAAAAA-1", "BBBBBBBB-2", "CCCCCCCC-3", "DDDDDDDD-4"
        for acc in (A, B):
            os.makedirs(os.path.join(app, "claude-code-sessions", acc, "org"), exist_ok=True)

        def E(*args):
            return run_cli(env, *args)

        def J(*args):
            return run_json(env, *args)

        def live_login(acc, rt):  # what `claude /login` leaves behind
            os.makedirs(os.path.dirname(creds), exist_ok=True)
            with open(creds, "w", encoding="utf-8") as f:
                json.dump({"claudeAiOauth": {"refreshToken": rt, "accessToken": "at-" + rt},
                           "mcpOAuth": {"srv": "keep-me"}}, f)
            c = json.load(open(config, encoding="utf-8")) if os.path.exists(config) else {"numStartups": 7}
            c["oauthAccount"] = {"accountUuid": acc, "emailAddress": acc + "@example.com"}
            with open(config, "w", encoding="utf-8") as f:
                json.dump(c, f)

        def live():
            return json.load(open(creds, encoding="utf-8")) if os.path.exists(creds) else {}

        def live_rt():
            return (live().get("claudeAiOauth") or {}).get("refreshToken", "")

        mod = load_engine(env, "engine_cli_store")

        def saved(acc):
            mod_env = dict(os.environ)
            try:
                os.environ.update(env)
                raw = mod.saved_get(acc)
            finally:
                os.environ.clear(); os.environ.update(mod_env)
            return json.loads(raw) if raw else None

        def saved_rt(acc):
            b = saved(acc)
            return b["claudeAiOauth"]["refreshToken"] if b else ""

        def file_acct():
            return (json.load(open(config, encoding="utf-8")).get("oauthAccount") or {}).get("accountUuid", "")

        def acct(prefix):
            return next(x for x in J("status")["accounts"] if x["id"].startswith(prefix))

        def unreadable_by_others(path):
            return os.name == "nt" or stat.S_IMODE(os.stat(path).st_mode) & 0o077 == 0

        def tokens_in_data_folder(token):
            for dp, _, fns in os.walk(sw):
                for n in fns:
                    p = os.path.join(dp, n)
                    if os.name != "nt" and p.startswith(saved_dir + os.sep):
                        continue  # Linux keeps the saved tokens here, mode 600
                    if token.encode() in open(p, "rb").read():
                        return p
            return None

        # save the CLI login in use
        live_login(A, "rt-a1")
        out = J("cli", "save")
        check("cli save names the account", out.get("account") == A, str(out))
        check("the tokens are saved", saved_rt(A) == "rt-a1")
        check("the saved login has the oauthAccount", saved(A)["oauthAccount"]["emailAddress"] == A + "@example.com")
        check("the saved login is a file of its own", os.path.exists(os.path.join(saved_dir, A + ext)))
        check("saved login and folder: no access for others",
              unreadable_by_others(os.path.join(saved_dir, A + ext))
              and (os.name == "nt" or stat.S_IMODE(os.stat(saved_dir).st_mode) == 0o700))
        check("no token anywhere else in the data folder", tokens_in_data_folder("rt-a1") is None,
              str(tokens_in_data_folder("rt-a1")))
        if os.name == "nt":
            check("Windows: the saved file is encrypted",
                  b"rt-a1" not in open(os.path.join(saved_dir, A + ext), "rb").read())
        st = J("status")
        check("status: CLI login saved, the CLI uses A",
              acct("AAAA")["cli"]["saved"] and acct("AAAA")["cli"]["current"] and st["cliCurrent"] == A)
        check("status: cliSupported and cliStore", st["cliSupported"] is True
              and st["cliStore"] == ("dpapi" if os.name == "nt" else "file"))

        # auto-save
        live_login(A, "rt-a2")
        E("tick")
        check("tick saves the renewed token", saved_rt(A) == "rt-a2")
        E("set", "autoSaveLogins", "off"); live_login(A, "rt-a3"); E("tick")
        check("no auto-save when it is off", saved_rt(A) == "rt-a2")
        E("set", "autoSaveLogins", "on")

        # add a CLI login
        out = J("cli", "add")
        check("add saves the login in use first", saved_rt(A) == "rt-a3")
        check("add removes the tokens from the live file", live_rt() == "" and "claudeAiOauth" not in live())
        check("...but keeps the other keys (MCP logins)", live().get("mcpOAuth") == {"srv": "keep-me"})
        check("...and the live file stays mode 600", unreadable_by_others(creds))
        check("add removes oauthAccount from ~/.claude.json", file_acct() == "")
        check("...and keeps the other keys", json.load(open(config, encoding="utf-8")).get("numStartups") == 7)
        check("add warns not to use /logout", "/logout" in out.get("message", "") and "Mac" not in out["message"])
        live_login(B, "rt-b1")
        E("tick")
        check("tick saves the new account", saved_rt(B) == "rt-b1")

        # switch the CLI
        live_login(B, "rt-b2")
        out = J("cli", "switch", "AAAAAAAA")
        check("switch saves the login in use first", saved_rt(B) == "rt-b2")
        check("switch writes the tokens of A", live_rt() == "rt-a3")
        check("...and keeps the MCP logins", live().get("mcpOAuth") == {"srv": "keep-me"})
        check("...and the live file is mode 600", unreadable_by_others(creds))
        check("switch sets the account in ~/.claude.json", file_acct() == A)
        if os.name != "nt":
            os.chmod(config, 0o640)
            E("cli", "switch", "BBBBBBBB"); E("cli", "switch", "AAAAAAAA")
            check("~/.claude.json keeps its own mode", stat.S_IMODE(os.stat(config).st_mode) == 0o640)
        check("switch result", out.get("ok") is True and out.get("account") == A, str(out))
        check("no journal left", not os.path.exists(os.path.join(sw, "journal.json")))
        check("switch to the account in use changes nothing", J("cli", "switch", "AAAAAAAA").get("unchanged") is True)

        # refusals
        r = E("cli", "switch", "DDDD")
        check("unknown account", r.returncode == 1 and "Unknown" in r.stderr, r.stderr)
        os.makedirs(os.path.join(app, "claude-code-sessions", C, "org"), exist_ok=True)
        r = E("cli", "switch", "CCCCCCCC")
        check("no saved CLI login", r.returncode == 1 and "No CLI login" in r.stderr, r.stderr)
        open(os.path.join(home, ".cli-running"), "w").close()
        r = E("cli", "switch", "BBBBBBBB")
        check("claude runs: refused", r.returncode == 1 and "claude runs" in r.stderr, r.stderr)
        check("...nothing changed", live_rt() == "rt-a3" and file_acct() == A)
        check("claude runs: add refused too", E("cli", "add").returncode == 1)
        check("--force switches anyway", E("cli", "switch", "BBBBBBBB", "--force").returncode == 0 and file_acct() == B)
        os.remove(os.path.join(home, ".cli-running"))
        check("status: cliRunning off", J("status")["cliRunning"] is False)

        # crash between the two writes
        crash_env = dict(env, CLAUDE_SWITCH_CRASH_AFTER="cli-keychain")
        run_cli(crash_env, "cli", "switch", "AAAAAAAA")
        check("crashed: tokens of A, file still says B", live_rt() == "rt-a3" and file_acct() == B)
        check("journal kept", os.path.exists(os.path.join(sw, "journal.json")))
        E("tick")
        check("tick does not save the mixed login", saved_rt(B) == "rt-b2")
        check("status shows the pending recovery", J("status")["pendingRecovery"] is True)
        out = J("recover")
        check("recover finishes the switch", file_acct() == A and live_rt() == "rt-a3" and out.get("action") == "finished", str(out))
        check("journal gone", not os.path.exists(os.path.join(sw, "journal.json")))
        run_cli(dict(env, CLAUDE_SWITCH_CRASH_AFTER="cli-started"), "cli", "switch", "BBBBBBBB")
        J("recover")
        check("crash before any change: recover changes nothing", file_acct() == A and live_rt() == "rt-a3")

        # stopped after every step, then recover: one whole login, never a mix, and no token lost
        for step, want in (("cli-saved", A), ("cli-writing", A), ("cli-keychain", B), ("cli-config", B)):
            run_cli(dict(env, CLAUDE_SWITCH_CRASH_AFTER=step), "cli", "switch", "BBBBBBBB")
            pending = os.path.exists(os.path.join(sw, "journal.json"))
            J("recover")
            check(f"stopped after {step}: recover leaves the whole login of {want[0]}",
                  pending and file_acct() == want and live_rt() == ("rt-a3" if want == A else "rt-b2")
                  and saved_rt(A) == "rt-a3" and saved_rt(B) == "rt-b2" and not os.path.exists(os.path.join(sw, "journal.json")))
            if want == B:
                E("cli", "switch", "AAAAAAAA")

        # no token in anything the engine prints
        for args in (("status",), ("report",), ("list",), ("cli", "sessions")):
            r = E(*args)
            check(f"no token in the output of {' '.join(args)}", r.returncode == 0 and "rt-" not in r.stdout + r.stderr)

        # files that cannot be read
        good_cfg, good_creds = open(config, "rb").read(), open(creds, "rb").read()
        for bad_name, bad in (("cut", good_cfg[:40]), ("empty", b""), ("list", b'["a list"]')):
            with open(config, "wb") as f:
                f.write(bad)
            unchanged = lambda: (open(config, "rb").read() == bad and open(creds, "rb").read() == good_creds
                                 and not os.path.exists(os.path.join(sw, "journal.json")))
            r = E("cli", "switch", "BBBBBBBB")
            check(f"{bad_name} ~/.claude.json: switch refused, nothing changed",
                  r.returncode == 1 and "Cannot read ~/.claude.json" in r.stderr and unchanged(), r.stderr)
            check(f"{bad_name} ~/.claude.json: add refused, nothing changed", E("cli", "add").returncode == 1 and unchanged())
            check(f"{bad_name} ~/.claude.json: status and tick still work",
                  E("status").returncode == 0 and E("tick").returncode == 0 and unchanged())
        with open(config, "wb") as f:
            f.write(good_cfg)
        with open(creds, "w", encoding="utf-8") as f:
            f.write("{not json")
        r = E("cli", "switch", "BBBBBBBB")
        check("live file that is not JSON: switch refused, nothing changed",
              r.returncode == 1 and "not JSON" in r.stderr and open(creds, encoding="utf-8").read() == "{not json"
              and not os.path.exists(os.path.join(sw, "journal.json")), r.stderr)
        check("...status and tick still work", E("status").returncode == 0 and E("tick").returncode == 0)
        with open(creds, "wb") as f:
            f.write(good_creds)
        for bad_name, bad in (("a login under another name", {"claudeAiOauthV2": {"refreshToken": "rt-x"}, "mcpOAuth": {}}),
                              ("a list", ["rt-x"])):
            with open(creds, "w", encoding="utf-8") as f:
                json.dump(bad, f)
            r = E("cli", "switch", "BBBBBBBB")
            add = E("cli", "add")
            check(f"tokens in an unknown format ({bad_name}): switch and add refused, nothing changed",
                  r.returncode == 1 and add.returncode == 1 and "Nothing was changed" in r.stderr
                  and json.load(open(creds, encoding="utf-8")) == bad and file_acct() == A
                  and not os.path.exists(os.path.join(sw, "journal.json")), r.stderr + add.stderr)
            check("...status and tick still work", E("status").returncode == 0 and E("tick").returncode == 0)
        with open(creds, "w", encoding="utf-8") as f:
            json.dump({"mcpOAuth": {"srv": "keep-me"}}, f)
        check("only MCP logins in the file: there is no login to lose, so a switch works",
              E("cli", "switch", "BBBBBBBB").returncode == 0 and live_rt() == "rt-b2" and live().get("mcpOAuth") == {"srv": "keep-me"})
        with open(creds, "wb") as f:
            f.write(good_creds)
        live_login(A, "rt-a3")
        os.remove(creds)
        check("no live file at all: switch makes one, mode 600",
              E("cli", "switch", "BBBBBBBB").returncode == 0 and live_rt() == "rt-b2" and unreadable_by_others(creds))
        E("cli", "switch", "AAAAAAAA")

        # desktop app and CLI together
        login_as(app, A, "cookieA"); E("add"); login_as(app, B, "cookieB"); E("add"); login_as(app, A, "cookieA")
        out = J("switch", "BBBBBBBB")
        check("setting off: the CLI stays", file_acct() == A and "cli" not in out, str(out))
        check("--cli: already there", J("switch", "AAAAAAAA", "--cli").get("cli") == "same")
        E("set", "cliOnSwitch", "on")
        out = J("switch", "BBBBBBBB")
        check("setting on: the CLI follows", file_acct() == B and out.get("cli") == "switched", str(out))
        J("switch", "AAAAAAAA", "--no-cli")
        check("--no-cli: the desktop switches, the CLI stays", config_of(app)["lastKnownAccountUuid"] == A and file_acct() == B)

        # an account known only to the CLI
        live_login(D, "rt-d1"); J("cli", "save")
        check("it shows in status", acct("DDDD")["cli"]["saved"] is True)
        check("list has a CLI column", "CLI" in E("list").stdout)

        if os.name != "nt":  # Windows needs a special right to make a symlink
            real = os.path.join(home, "dotfiles-credentials.json")
            os.rename(creds, real)
            os.symlink(real, creds)
            J("cli", "switch", "AAAAAAAA")
            check("a symlinked credentials file stays a symlink, and its target is written",
                  os.path.islink(creds) and "rt-a" in open(real, encoding="utf-8").read())
            os.remove(creds)
            os.rename(real, creds)
            J("cli", "switch", "DDDDDDDD")  # as before this block

        # sessions (test mode)
        check("cli sessions: none", J("cli", "sessions")["sessions"] == [])
        with open(os.path.join(home, ".cli-running"), "w") as f:
            json.dump([{"pid": 0, "cwd": "~/a", "app": "GNOME Terminal"}, {"pid": 0, "cwd": "~/b", "app": "Code", "stuck": True}], f)
        if os.name == "nt":
            r = E("cli", "quit-sessions", "--json")
            check("Windows never ends a claude session", r.returncode == 1 and '"unsupported"' in r.stderr
                  and len(J("cli", "sessions")["sessions"]) == 2, r.stderr)
        else:
            out = J("cli", "quit-sessions")
            check("a session that does not quit is reported", not out["ok"] and len(out["quit"]) == 1
                  and out["stillRunning"][0]["cwd"] == "~/b", str(out))
        os.remove(os.path.join(home, ".cli-running"))

        # forget and remove
        J("cli", "forget", "DDDDDDDD")
        check("cli forget deletes the saved file", not os.path.exists(os.path.join(saved_dir, D + ext)))
        check("...and status shows it", acct("DDDD")["cli"]["saved"] is False)
        E("cli", "switch", "BBBBBBBB"); login_as(app, A, "cookieA")
        r = E("remove", "BBBBBBBB")
        check("remove refuses the account the CLI uses", r.returncode == 1 and "claude CLI uses" in r.stderr, r.stderr)
        E("cli", "switch", "AAAAAAAA")
        E("remove", "BBBBBBBB")
        check("remove deletes the CLI login too", not os.path.exists(os.path.join(saved_dir, B + ext)))
        check("an odd account ID never leaves the folder",
              os.path.dirname(mod._saved_path("../../etc/x")) == mod.CLI_SAVED_DIR)
    finally:
        cleanup(tmp)


def test_cli_session_matcher():
    heading("claude sessions on Linux and Windows: the CLI in terminals, never the desktop app or its copies")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        mod = load_engine(make_env(tmp), "engine_cli_sessions")
        home, app = "/home/u", "/home/u/.config/Claude"
        procs = {
            10: {"ppid": 1, "exe": "/usr/lib/gnome-terminal/gnome-terminal-server", "args": "", "cwd": "", "name": "gnome-terminal-"},
            11: {"ppid": 10, "exe": "/usr/bin/zsh", "args": "-zsh", "cwd": home, "name": "zsh"},
            12: {"ppid": 11, "exe": "/home/u/.local/share/claude/versions/2.1.357", "args": "claude --resume",
                 "cwd": home + "/code/api", "name": "claude"},
            13: {"ppid": 12, "exe": "/home/u/.local/share/claude/versions/2.1.357", "args": "claude", "cwd": home, "name": "claude"},
            14: {"ppid": 12, "exe": "/usr/bin/node", "args": "node /home/u/mcp/server.js", "cwd": home, "name": "node"},
            20: {"ppid": 1, "exe": "/usr/share/code/code", "args": "", "cwd": "", "name": "code"},
            21: {"ppid": 20, "exe": "/usr/bin/bash", "args": "bash", "cwd": "/srv/web", "name": "bash"},
            22: {"ppid": 21, "exe": "/usr/bin/node", "args": "node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js -c",
                 "cwd": "/srv/web", "name": "node"},
            30: {"ppid": 1, "exe": "/usr/lib/claude-desktop/claude-desktop", "args": "", "cwd": "", "name": "claude-desktop"},
            31: {"ppid": 30, "exe": "/usr/lib/claude-desktop/resources/disclaimer",
                 "args": "disclaimer -- /home/u/.config/Claude/claude-code/2.1.353/x/claude", "cwd": "", "name": "disclaimer"},
            32: {"ppid": 31, "exe": app + "/claude-code/2.1.353/x/claude", "args": "claude --args-from-env", "cwd": home, "name": "claude"},
            40: {"ppid": 1, "exe": "/usr/bin/vim", "args": "vim claude", "cwd": home, "name": "vim"},
        }
        if os.name != "nt":  # POSIX /opt paths cannot be expressed as Windows realpaths
            procs[41] = {"ppid": 1, "exe": "/opt/claude-desktop/claude", "args": "", "cwd": "", "name": "claude"}
            others = {
                50: {"ppid": 1, "exe": "/opt/claude-code/bin/claude", "args": "claude", "cwd": home, "name": "claude"},
                51: {"ppid": 1, "exe": "/usr/bin/node", "args": "claude", "cwd": home, "name": "claude"},
                52: {"ppid": 1, "exe": "/usr/bin/node", "args": "node /usr/bin/claude", "cwd": home, "name": "node"},
                53: {"ppid": 1, "exe": home + "/src/claude-code/target/debug/server", "args": "server", "cwd": home, "name": "server"},
                54: {"ppid": 1, "exe": "/usr/bin/node", "args": "node build.js claude", "cwd": home, "name": "node"},
                56: {"ppid": 1, "exe": "/usr/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe", "args": "claude", "cwd": home, "name": "claude.exe"},
                55: {"ppid": 1, "exe": "/usr/bin/node", "args": "node --max-old-space-size=4096 --no-warnings /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js -c",
                     "cwd": home, "name": "node"},
            }
            out = mod.cli_sessions_from(others, app, home, windows=False, own=None)
            check("Linux: /opt/claude-code and npm installs count, a program in a claude-code folder does not",
                  [x["pid"] for x in out] == [50, 51, 52, 55, 56], str(out))
        out = mod.cli_sessions_from(procs, app, home, windows=False, own=None)
        check("Linux: two sessions, the child claude and the desktop copies left out",
              [s["pid"] for s in out] == [12, 22], str(out))
        check("Linux: folder and app", out[0] == {"pid": 12, "cwd": "~/code/api", "app": "GNOME Terminal"}
              and out[1] == {"pid": 22, "cwd": "/srv/web", "app": "Visual Studio Code"}, str(out))
        check("Linux: the engine's own process never counts",
              [s["pid"] for s in mod.cli_sessions_from(procs, app, home, own=12)] == [13, 22])
        whome, wapp = "C:\\Users\\u", "C:\\Users\\u\\AppData\\Roaming\\Claude"
        wprocs = {
            100: {"ppid": 4, "exe": "", "args": "", "cwd": "", "name": "WindowsTerminal.exe"},
            101: {"ppid": 100, "exe": "", "args": "", "cwd": "", "name": "pwsh.exe"},
            102: {"ppid": 101, "exe": "C:\\Users\\u\\.local\\bin\\claude.exe", "args": "claude", "cwd": "", "name": "claude.exe"},
            110: {"ppid": 4, "exe": "", "args": "", "cwd": "", "name": "Code.exe"},
            111: {"ppid": 110, "exe": "", "args": "", "cwd": "", "name": "cmd.exe"},
            112: {"ppid": 111, "exe": "C:\\Program Files\\nodejs\\node.exe",
                  "args": '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js',
                  "cwd": "", "name": "node.exe"},
            120: {"ppid": 4, "exe": "C:\\Users\\u\\AppData\\Local\\AnthropicClaude\\app-1.0\\claude.exe", "args": "", "cwd": "", "name": "claude.exe"},
            121: {"ppid": 120, "exe": wapp + "\\claude-code\\2.1.0\\claude.exe", "args": "", "cwd": "", "name": "claude.exe"},
            130: {"ppid": 4, "exe": "C:\\Program Files\\nodejs\\node.exe", "args": "node C:\\mcp\\server.js", "cwd": "", "name": "node.exe"},
            140: {"ppid": 4, "exe": "D:\\tools\\claude.exe", "args": "claude", "cwd": "", "name": "claude.exe"},
        }
        mod.CLAUDE_BIN = "C:\\Users\\u\\AppData\\Local\\AnthropicClaude\\claude.exe"
        out = mod.cli_sessions_from(wprocs, wapp, whome, windows=True)
        check("Windows: native and npm claude, never the desktop app or its copies",
              out[:2] == [{"pid": 102, "cwd": "", "app": "Windows Terminal"}, {"pid": 112, "cwd": "", "app": "Visual Studio Code"}], str(out))
        check("Windows: a claude.exe in an unknown folder counts as a session", [x["pid"] for x in out] == [102, 112, 140], str(out))
        if os.name != "nt":  # only quit-sessions uses it, and Windows has no quit-sessions
            anc = mod._ancestor_pids()
            check("ancestors: this process and its parent", os.getpid() in anc and os.getppid() in anc, str(anc))
        if sys.platform.startswith("linux"):
            real = mod._linux_procs()
            check("Linux: /proc is read, with this process in it", os.getpid() in real and real[os.getpid()]["exe"])
            check("Linux: a real scan runs", isinstance(mod.cli_sessions_from(real, mod.APP, os.path.expanduser("~"), own=os.getpid()), list))
        if os.name == "nt":
            real = mod._windows_procs()
            check("Windows: the snapshot has this process with its path", os.getpid() in real and real[os.getpid()]["name"])
    finally:
        cleanup(tmp)


def test_open_claude_detached():
    heading("open_claude detaches stdio (a launcher that prints and sleeps must not block the engine)")
    if os.name == "nt":
        print("  skip: os.startfile has no fake launcher seam on Windows")
        return
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    pid = None
    try:
        env = make_env(tmp, CLAUDE_SWITCH_TEST=None)
        opener = "open" if sys.platform == "darwin" else "xdg-open"
        bindir = os.path.join(tmp, "fakebin")
        os.makedirs(bindir, exist_ok=True)
        log_path = os.path.join(tmp, "opener.log")
        pid_path = os.path.join(tmp, "opener.pid")
        script = os.path.join(bindir, opener)
        with open(script, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\n"
                    'echo "$@" > "$FAKE_OPEN_LOG"\n'
                    'echo "$$" > "$FAKE_OPEN_PID"\n'
                    "echo NOISE_ON_STDOUT\n"
                    "exec sleep 5\n")
        os.chmod(script, 0o755)
        env["PATH"] = bindir + os.pathsep + env.get("PATH", "")
        env["FAKE_OPEN_LOG"] = log_path
        env["FAKE_OPEN_PID"] = pid_path
        start = time.time()
        try:
            r = run_cli(env, "open-session", "sess-1", timeout=15)
            elapsed = time.time() - start
            ok = r.returncode == 0 and elapsed < 4.0 and "NOISE_ON_STDOUT" not in r.stdout
            try:
                parsed = json.loads(r.stdout)
            except ValueError:
                parsed = None
            check("open-session returns promptly with JSON only",
                  ok and parsed == {"ok": True}, f"rc={r.returncode} {elapsed:.1f}s {r.stdout[:120]!r}")
        except subprocess.TimeoutExpired:
            check("open-session returns promptly with JSON only", False, "timed out")
        deadline = time.time() + 2
        while not os.path.exists(log_path) and time.time() < deadline:
            time.sleep(0.05)
        log_text = open(log_path, encoding="utf-8").read() if os.path.exists(log_path) else ""
        check("the fake opener was started with the claude:// URL",
              "claude://claude.ai/epitaxy/sess-1" in log_text, log_text.strip())
        r = run_cli(make_env(tmp), "open-claude")
        check("open-claude answers with JSON (test mode opens nothing)",
              r.returncode == 0 and json.loads(r.stdout) == {"ok": True}, r.stderr.strip())
        if os.path.exists(pid_path):
            try:
                pid = int(open(pid_path, encoding="utf-8").read().strip())
            except ValueError:
                pid = None
    finally:
        if pid:
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass
        cleanup(tmp)


def test_end_journal():
    heading("end_journal retries, removes a read-only journal, and ignores a missing one")
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp)
        mod = load_engine(env, "engine_journal")
        os.makedirs(env["CLAUDE_SWITCH_HOME"], exist_ok=True)
        j = os.path.join(env["CLAUDE_SWITCH_HOME"], "journal.json")
        check("missing journal is not an error", mod.end_journal() is None and not os.path.exists(j))
        with open(j, "w", encoding="utf-8") as f:
            json.dump({"op": "switch", "step": "started"}, f)
        os.chmod(j, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
        mod.end_journal()
        check("journal is removed (read-only file too)", not os.path.exists(j))
        mod.end_journal()
        check("calling end_journal again is not an error", not os.path.exists(j))
    finally:
        cleanup(tmp)


def test_uninstall_and_update_off_mac():
    heading("uninstall links and update-install off macOS")
    if sys.platform == "darwin":
        print("  skip: macOS uninstall is covered by tests/install_test.sh")
        return
    tmp = tempfile.mkdtemp(prefix="engine-platform-")
    try:
        env = make_env(tmp, LOCALAPPDATA=None)
        home = env["HOME"]
        bindir = os.path.join(home, "bin") if os.name == "nt" else os.path.join(home, ".local", "bin")
        os.makedirs(bindir, exist_ok=True)
        if os.name == "nt":
            own = os.path.join(bindir, "claude-switch.cmd")
            user = os.path.join(bindir, "claude-accounts.cmd")
            with open(own, "w", encoding="utf-8") as f:
                f.write("@echo off\r\nrem claude-switch shim\r\n")
            with open(user, "w", encoding="utf-8") as f:
                f.write("@echo off\r\necho a script the user wrote\r\n")
        else:
            own = os.path.join(bindir, "claude-switch")
            user = os.path.join(bindir, "claude-accounts")
            os.symlink("/opt/Claude Accounts.app/Contents/Resources/claude-switch", own)
            with open(user, "w", encoding="utf-8") as f:
                f.write("#!/bin/sh\necho a script the user wrote\n")
        data_file = os.path.join(env["CLAUDE_SWITCH_HOME"], "profiles", "x", "meta.json")
        bk_file = os.path.join(env["CLAUDE_SWITCH_BACKUPS"], "2026-01-01", "local_a.json")
        os.makedirs(os.path.dirname(data_file), exist_ok=True)
        os.makedirs(os.path.dirname(bk_file), exist_ok=True)
        with open(data_file, "w", encoding="utf-8") as f:
            f.write("{}")
        with open(bk_file, "w", encoding="utf-8") as f:
            f.write("{}")
        out = run_json(env, "uninstall")
        check("uninstall succeeds", out.get("ok") is True, str(out))
        check("...removes our own link", not os.path.lexists(own), str(out.get("removed")))
        check("...keeps a user's own file", os.path.exists(user))
        check("...keeps data and backups", os.path.exists(data_file) and os.path.exists(bk_file))
        check("...names the app uninstaller",
              "system uninstaller" in (out.get("app") or ""), str(out.get("app")))
        r = run_cli(env, "update-install", "v1.2.0")
        check("update-install off macOS points to the app itself",
              r.returncode == 1 and "updates come from the app itself" in r.stderr, r.stderr.strip())
    finally:
        cleanup(tmp)


def test_concurrent_json_writes():
    heading("two engine processes write the same JSON file")
    tmp = tempfile.mkdtemp()
    try:
        env = make_env(tmp)
        mod = load_engine(env, "engine_json_write")
        folder = os.path.join(tmp, "json")
        os.makedirs(folder)
        path = os.path.join(folder, "cache.json")
        real = mod.replace_path

        def replace_after_other_writer(src, dst, what="Replace file"):
            mod.replace_path = real
            mod.write_json(path, {"writer": "other"})  # finishes between our write and our rename
            real(src, dst, what=what)

        mod.replace_path = replace_after_other_writer
        error = ""
        try:
            mod.write_json(path, {"writer": "first"})
        except mod.Fail as e:
            error = str(e)
        finally:
            mod.replace_path = real
        check("an overlapping write does not break the first one", not error, error)
        check("...the last rename wins", mod.read_json(path) == {"writer": "first"})
        check("...and no temporary file stays", os.listdir(folder) == ["cache.json"], str(os.listdir(folder)))

        def replace_fails(src, dst, what="Replace file"):
            raise mod.Fail(what)

        mod.replace_path = replace_fails
        try:
            mod.write_json(path, {"writer": "failed"})
            failed = False
        except mod.Fail:
            failed = True
        check("a failed write is reported", failed)
        check("...and leaves only the old file",
              os.listdir(folder) == ["cache.json"] and mod.read_json(path) == {"writer": "first"})
        try:
            hits, error = mod.limit_hits(), ""
        except mod.Fail as e:
            hits, error = None, str(e)
        check("a scan cache that cannot be written does not stop status", hits == {}, error)
    finally:
        cleanup(tmp)


def main():
    test_switch_unicode()
    test_bad_config_keeps_login()
    test_lock_busy()
    test_backup_restore()
    test_recover_failure()
    test_ghost_profiles()
    test_linux_process_matcher()
    test_windows_process_kind()
    test_windows_quit_keeps_cli()
    test_cli_logins_off()
    test_cli_logins_file_store()
    test_cli_session_matcher()
    test_open_claude_detached()
    test_end_journal()
    test_concurrent_json_writes()
    test_decryption()
    test_uninstall_and_update_off_mac()
    print()
    print(f"{PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
