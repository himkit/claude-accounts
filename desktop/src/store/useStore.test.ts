import { afterEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { createAppStore, type AppStoreDeps } from "./useStore";
import type { AppStore, Platform } from "./contract";
import type { Account, EngineResult, LiveAccountUsage, Status } from "~/core/types";
import { createPrefs, memoryStorage } from "~/core/prefs";
import { createNotifier } from "~/core/notifier";
import type { ShortcutHandlers } from "~/core/shortcuts";
import type { Engine } from "~/core/engine";

const A = "aaaa1111-0000-4000-8000-000000000001";
const B = "bbbb2222-0000-4000-8000-000000000002";
const C = "cccc3333-0000-4000-8000-000000000003";

function acct(id: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    name: "",
    sessions: 0,
    lastUsed: 0,
    savedLogin: false,
    savedAt: 0,
    savedMode: "",
    current: false,
    hidden: false,
    owned: false,
    switchedAt: null,
    details: null,
    limit: null,
    ...overrides,
  };
}

function makeStatus(overrides: Partial<Status> = {}): Status {
  return {
    current: A,
    signedIn: true,
    claudeRunning: true,
    claudeVersion: "1.0.1307",
    versionTested: true,
    layoutProblems: [],
    pendingRecovery: false,
    settings: {
      syncOnSwitch: false,
      syncConfirmed: true,
      autoSaveLogins: true,
      dailyBackup: true,
      backupKeep: 7,
      showNameInMenuBar: true,
      hidden: [],
      order: [],
      pinned: [],
      liveUsage: true,
    },
    accounts: [
      acct(A, { name: "alex@example.com", current: true, savedLogin: true, owned: true, sessions: 5, switchedAt: 100 }),
      acct(B, { name: "sam@example.com", savedLogin: true, owned: true, sessions: 10, switchedAt: 50 }),
      acct(C, { name: "test@example.com", hidden: true }),
    ],
    paused: [],
    ...overrides,
  };
}

interface HarnessOpts {
  status?: Status;
  now?: () => number;
  appVersion?: string;
  platform?: Platform;
  prefs?: ReturnType<typeof createPrefs>;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness(opts: HarnessOpts = {}) {
  const prefs = opts.prefs ?? createPrefs(memoryStorage());
  const sent: { title: string; body?: string }[] = [];
  const notifier = createNotifier({
    prefs,
    send: (o) => {
      sent.push(o);
    },
    isPermissionGranted: async () => true,
    requestPermission: async () => "granted",
  });
  let status = opts.status ?? makeStatus();
  let live: Record<string, LiveAccountUsage> = {};
  const responses = new Map<string, EngineResult | (() => EngineResult | Promise<EngineResult>)>();
  const calls: string[][] = [];
  const liveUsageFetch = vi.fn(async (): Promise<Record<string, LiveAccountUsage>> => live);
  const openPath = vi.fn(async (_path: string): Promise<void> => undefined);
  const setKeepRunning = vi.fn(async (_value: boolean): Promise<void> => undefined);
  const platform = vi.fn(async (): Promise<Platform> => opts.platform ?? "macos");
  const appVersion = vi.fn(async (): Promise<string> => opts.appVersion ?? "1.3.0");
  const run = vi.fn(async (args: string[], _input?: string): Promise<EngineResult> => {
    calls.push(args);
    const key = args.join(" ");
    const resp = responses.get(key) ?? responses.get(args[0]);
    if (resp !== undefined) return typeof resp === "function" ? await resp() : resp;
    if (args[0] === "status") return { ok: true, output: JSON.stringify(status) };
    return { ok: true, output: "{}" };
  });
  const enginePath = vi.fn(async (): Promise<string> => "/engine/claude-switch");
  const engine: Engine = { run, liveUsageFetch, platform, appVersion, enginePath, openPath, setKeepRunning };
  const openUrl = vi.fn(async (_url: string): Promise<void> => undefined);
  const copyText = vi.fn(async (_text: string): Promise<void> => undefined);
  const closeWindow = vi.fn(async (): Promise<void> => undefined);
  const exitApp = vi.fn(async (): Promise<void> => undefined);
  const enableAutostart = vi.fn(async (): Promise<void> => undefined);
  const disableAutostart = vi.fn(async (): Promise<void> => undefined);
  const showWindow = vi.fn(async (): Promise<void> => undefined);
  const shortcuts = {
    apply: vi.fn(async (_handlers: ShortcutHandlers): Promise<void> => undefined),
    dispose: vi.fn(async (): Promise<void> => undefined),
  };
  const deps: AppStoreDeps = {
    engine,
    prefs,
    notifier,
    shortcuts,
    openUrl,
    copyText,
    closeWindow,
    exitApp,
    showWindow,
    autostart: { enable: enableAutostart, disable: disableAutostart, isEnabled: async () => false },
    now: opts.now,
    appVersion: opts.appVersion ?? "1.3.0",
    platform: opts.platform ?? "macos",
  };
  const store = create<AppStore>()(createAppStore(deps));
  return {
    store,
    prefs,
    notifier,
    sent,
    responses,
    calls,
    run,
    liveUsageFetch,
    openPath,
    setKeepRunning,
    openUrl,
    copyText,
    closeWindow,
    exitApp,
    enableAutostart,
    disableAutostart,
    showWindow,
    shortcuts,
    get status() {
      return status;
    },
    set status(v: Status) {
      status = v;
    },
    setLive(v: Record<string, LiveAccountUsage>) {
      live = v;
    },
  };
}

function parseCalls(calls: string[][], first: string): string[][] {
  return calls.filter((c) => c[0] === first);
}

const s = (h: ReturnType<typeof harness>) => h.store.getState();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("perform, busy and banners", () => {
  it("sets busy, clears banner, runs, refreshes and returns parsed JSON", async () => {
    const h = harness();
    h.store.setState({ banner: { kind: "info", text: "old" } });
    const gate = deferred<EngineResult>();
    h.responses.set(`switch ${B}`, () => gate.promise);
    const p = s(h).perform("Switching to Sam…", ["switch", B]);
    expect(s(h).busy).toBe("Switching to Sam…");
    expect(s(h).banner).toBeNull();
    gate.resolve({ ok: true, output: '{"shared": 4, "warning": "careful"}' });
    const out = await p;
    expect(out).toEqual({ shared: 4, warning: "careful" });
    expect(s(h).busy).toBeNull();
    expect(parseCalls(h.calls, "status").length).toBe(1);
    expect(s(h).status?.current).toBe(A);
  });

  it("dismissBanner closes the banner", () => {
    const h = harness();
    h.store.setState({ banner: { kind: "error", text: "old" } });
    s(h).dismissBanner();
    expect(s(h).banner).toBeNull();
  });

  it("sets an error banner on failure and returns null", async () => {
    const h = harness();
    h.responses.set("add", { ok: false, output: "Claude did not quit." });
    const out = await s(h).perform("Saving your login…", ["add"]);
    expect(out).toBeNull();
    expect(s(h).busy).toBeNull();
    expect(s(h).banner).toEqual({ kind: "error", text: "Claude did not quit." });
  });

  it("returns {} for non-JSON success output", async () => {
    const h = harness();
    h.responses.set("tick", { ok: true, output: "hello" });
    const out = await s(h).perform("Testing…", ["tick"]);
    expect(out).toEqual({});
  });

  it("run wraps engine rejections into an error result", async () => {
    const h = harness();
    h.run.mockRejectedValueOnce(new Error("ipc broke"));
    const r = await s(h).run(["status"]);
    expect(r).toEqual({ ok: false, output: "ipc broke" });
  });
});

describe("refresh and recover", () => {
  it("loads status and derived fields", async () => {
    const h = harness();
    await s(h).refresh();
    expect(s(h).status?.current).toBe(A);
    expect(s(h).current?.id).toBe(A);
    expect(s(h).visibleAccounts.map((a) => a.id)).toEqual([A, B]);
    expect(s(h).hiddenCount).toBe(1);
    expect(s(h).accounts.map((a) => a.id)).toEqual([A, B, C]);
  });

  it("sets an error banner when status fails or cannot be parsed", async () => {
    const h = harness();
    h.responses.set("status", { ok: false, output: "engine missing" });
    await s(h).refresh();
    expect(s(h).banner).toEqual({ kind: "error", text: "engine missing" });

    h.responses.set("status", { ok: true, output: "not json" });
    await s(h).refresh();
    expect(s(h).banner?.kind).toBe("error");
    expect(s(h).banner?.text).toContain("Cannot read the engine output");
  });

  it("calls recover on pendingRecovery and shows the warning banner", async () => {
    const h = harness({ status: makeStatus({ pendingRecovery: true }) });
    const rec = deferred<EngineResult>();
    h.responses.set("recover", () => rec.promise);
    let resolveStatus: (() => void) | null = null;
    h.responses.set("status", () => {
      // First status read is pendingRecovery; after recover the status is clean.
      if (!resolveStatus) return { ok: true, output: JSON.stringify(makeStatus({ pendingRecovery: true })) };
      return { ok: true, output: JSON.stringify(makeStatus()) };
    });
    const p = s(h).refresh();
    for (let i = 0; i < 20 && s(h).busy !== "Repairing an unfinished switch…"; i++) await Promise.resolve();
    expect(s(h).busy).toBe("Repairing an unfinished switch…");
    resolveStatus = () => undefined;
    rec.resolve({ ok: true, output: JSON.stringify({ recovered: true, action: "rolled back", step: "saved" }) });
    await p;
    expect(s(h).busy).toBeNull();
    expect(s(h).banner?.kind).toBe("warning");
    expect(s(h).banner?.text).toContain("previous desktop login is back");
    expect(parseCalls(h.calls, "recover").length).toBe(1);
    expect(parseCalls(h.calls, "status").length).toBe(2);
  });

  it("recover shows an error banner when the engine fails", async () => {
    const h = harness({ status: makeStatus({ pendingRecovery: true }) });
    h.responses.set("recover", { ok: false, output: "cannot recover" });
    await s(h).refresh();
    expect(s(h).banner).toEqual({ kind: "error", text: "cannot recover" });
  });

  it("shows the error banner when recover returns ok=false with exit 0", async () => {
    const h = harness({ status: makeStatus({ pendingRecovery: true }) });
    h.responses.set("recover", {
      ok: true,
      output: JSON.stringify({
        ok: false,
        message: "Recovery did not finish. Close Claude and run recover again.",
      }),
    });
    await s(h).refresh();
    expect(s(h).banner).toEqual({
      kind: "error",
      text: "Recovery did not finish. Close Claude and run recover again.",
    });
    expect(s(h).busy).toBeNull();
    expect(parseCalls(h.calls, "recover").length).toBe(1);
  });

  it("does not retry a failed recover within 60 s, then retries after 60 s", async () => {
    let t = 1000;
    const h = harness({ status: makeStatus({ pendingRecovery: true }), now: () => t });
    h.responses.set("recover", {
      ok: true,
      output: JSON.stringify({ ok: false, message: "Recovery did not finish." }),
    });
    await s(h).refresh();
    expect(parseCalls(h.calls, "recover").length).toBe(1);
    expect(s(h).banner).toEqual({ kind: "error", text: "Recovery did not finish." });

    t = 1059;
    await s(h).refresh();
    expect(parseCalls(h.calls, "recover").length).toBe(1);
    expect(s(h).banner).toEqual({ kind: "error", text: "Recovery did not finish." });

    t = 1061;
    await s(h).refresh();
    expect(parseCalls(h.calls, "recover").length).toBe(2);
  });
});

describe("switch flow", () => {
  const doneItems = (h: ReturnType<typeof harness>) => {
    const f = s(h).flow;
    return f?.kind === "done" ? f.items : null;
  };

  it("choose, choose the one in use to take it back, cancel", async () => {
    const h = harness();
    await s(h).refresh();
    await s(h).choose("desktop", B);
    expect(s(h).choice).toEqual({ desktop: B });
    await s(h).choose("desktop", A);
    expect(s(h).choice).toEqual({});
    await s(h).choose("desktop", B);
    s(h).cancelChoice();
    expect(s(h).choice).toEqual({});
    expect(h.calls.every((c) => c[0] === "status")).toBe(true);
  });

  it("switches, verifies, shows the result, records the switch, and can switch back", async () => {
    const h = harness();
    await h.notifier.start();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, () => {
      const st = makeStatus();
      h.status = { ...st, current: B, accounts: st.accounts.map((a) => ({ ...a, current: a.id === B })) };
      return { ok: true, output: JSON.stringify({ shared: 12, warning: "Not tested yet." }) };
    });
    const verify = deferred<EngineResult>();
    h.responses.set(`verify ${B}`, () => verify.promise);
    await s(h).choose("desktop", B);
    const p = s(h).startSwitch();
    for (let i = 0; i < 30 && (s(h).flow?.kind !== "run" || (s(h).flow as { at: number }).at !== 1); i++) await Promise.resolve();
    expect(s(h).flow).toEqual({ kind: "run", steps: ["desktop", "verify"], at: 1, choice: { desktop: B } });
    expect(s(h).busy).not.toBeNull();
    verify.resolve({ ok: true, output: JSON.stringify({ ok: true }) });
    await p;
    expect(s(h).busy).toBeNull();
    expect(s(h).choice).toEqual({});
    expect(s(h).flow).toEqual({
      kind: "done",
      items: [{ place: "desktop", id: B, state: "done", message: null }],
      notes: ["12 sessions shared.", "Not tested yet."],
      quit: [],
      before: { desktop: A },
    });
    expect(s(h).successfulSwitches).toBe(1);
    expect(h.sent).toContainEqual({ title: "Switched account", body: "The desktop app now uses sam@example.com." });
    s(h).closeResult();
    expect(s(h).flow).toBeNull();
    await s(h).startSwitch({ desktop: A });
    expect(h.calls).toContainEqual(["switch", A]);
  });

  it("a login that does not work any more is a sign-in problem, and does not count as a switch", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: false, message: "Login expired" }) });
    await s(h).startSwitch({ desktop: B });
    expect(doneItems(h)).toEqual([{ place: "desktop", id: B, state: "signin", message: "Login expired" }]);
    expect(s(h).successfulSwitches).toBe(0);
  });

  it("stops when the switch itself fails", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, { ok: false, output: "Claude did not quit." });
    await s(h).startSwitch({ desktop: B });
    expect(doneItems(h)).toEqual([{ place: "desktop", id: B, state: "failed", message: "Claude did not quit." }]);
    expect(parseCalls(h.calls, "verify").length).toBe(0);
    expect(s(h).busy).toBeNull();
  });

  it("switchToNext shows the hidden window before choosing", async () => {
    const h = harness();
    await s(h).refresh();
    const order: string[] = [];
    const origChoose = s(h).choose;
    h.store.setState({
      choose: async (place, id) => {
        order.push("choose");
        await origChoose(place, id);
      },
    });
    h.showWindow.mockImplementation(async () => {
      order.push("showWindow");
    });
    await s(h).switchToNext();
    expect(order).toEqual(["showWindow", "choose"]);
    expect(s(h).choice).toEqual({ desktop: B });
  });

  it("switchToNext chooses the next account or notifies when none fits", async () => {
    const h = harness();
    await h.notifier.start();
    await s(h).switchToNext();
    expect(s(h).choice).toEqual({ desktop: B });

    const h2 = harness({ status: makeStatus({ accounts: [acct(A, { current: true }), acct(C)] }) });
    await h2.notifier.start();
    await s(h2).switchToNext();
    expect(s(h2).choice).toEqual({});
    expect(h2.sent).toContainEqual({
      title: "No other account",
      body: "Save the desktop login of another account first. Then the shortcut can switch the desktop app to it.",
    });
  });
});

describe("sign in", () => {
  const out = (o: object): EngineResult => ({ ok: true, output: JSON.stringify(o) });
  const signedOut = () => {
    const st = makeStatus();
    return { ...st, current: "", signedIn: false, accounts: st.accounts.map((a) => ({ ...a, current: false })) };
  };

  it("a known account: saves the login in use, waits, saves the new login", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    await h.notifier.start();
    const answers = [
      out({ ok: true, saved: false, waiting: true }),
      out({ ok: true, saved: false, match: false, message: "The desktop app is signed in to another account." }),
      out({ ok: true, saved: true, match: true, account: B }),
    ];
    h.responses.set(`save-login ${B}`, () => answers.shift()!);
    await s(h).openSignIn("desktop", B);
    expect(s(h).signIn).toEqual({ place: "desktop", id: B, before: A, phase: "ready", savedId: null, message: null, quit: [] });
    expect(parseCalls(h.calls, "add").length).toBe(0);
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(3000);
    expect(parseCalls(h.calls, "add").length).toBe(1);
    expect(s(h).signIn?.phase).toBe("waiting");
    s(h).closeSignIn(); // not while it waits
    expect(s(h).signIn?.phase).toBe("waiting");
    await vi.advanceTimersByTimeAsync(3000);
    expect(s(h).signIn?.message).toBe("The desktop app is signed in to another account.");
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(s(h).signIn).toMatchObject({ phase: "saved", savedId: B, message: null });
    expect(h.sent).toContainEqual({ title: "Login saved", body: "The desktop login of sam@example.com is saved." });
    s(h).closeSignIn();
    expect(s(h).signIn).toBeNull();
  });

  it("a new account: waits until Claude is signed in, then saves that account", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    h.responses.set("add", () => { h.status = signedOut(); return out({ ok: true }); });
    h.responses.set(`save-login ${C}`, out({ ok: true, saved: true, account: C }));
    await s(h).openSignIn("desktop");
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(6000);
    expect(parseCalls(h.calls, "save-login").length).toBe(0);
    h.status = { ...signedOut(), current: C, signedIn: true };
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(s(h).signIn).toMatchObject({ phase: "saved", savedId: C });
  });

  it("stays on the first step when the sign-out fails", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set("add", { ok: false, output: "Claude did not quit." });
    await s(h).openSignIn("desktop");
    await s(h).startSignIn();
    expect(s(h).signIn).toMatchObject({ phase: "ready", message: "Claude did not quit." });
    expect(s(h).busy).toBeNull();
  });

  it("go back stops the waiting and switches to the account from before", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    h.responses.set("add", () => { h.status = signedOut(); return out({ ok: true }); });
    await s(h).openSignIn("desktop", B);
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(100);
    await s(h).stopSignIn();
    expect(s(h).signIn).toBeNull();
    expect(h.calls).toContainEqual(["switch", A]);
    await vi.advanceTimersByTimeAsync(9000);
    await p;
    expect(parseCalls(h.calls, "save-login").length).toBe(0);
  });

  it("gives up after 15 minutes, and can wait again without a second sign-out", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    h.responses.set(`save-login ${B}`, out({ ok: true, saved: false, waiting: true }));
    await s(h).openSignIn("desktop", B);
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await p;
    expect(s(h).signIn).toMatchObject({ phase: "failed", message: "No sign-in in 15 minutes." });
    h.responses.set(`save-login ${B}`, out({ ok: true, saved: true, account: B }));
    const again = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(3000);
    await again;
    expect(s(h).signIn?.phase).toBe("saved");
    expect(parseCalls(h.calls, "add").length).toBe(1);
  });
});

describe("tick cadence", () => {
  it("tick runs engine tick, refreshes, reads live usage and checks for updates", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const h = harness({ appVersion: "1.3.0" });
    h.responses.set("update-check 1.3.0", {
      ok: true,
      output: JSON.stringify({ available: true, latest: "v1.4.0", url: "https://example.test/rel", error: null }),
    });
    await s(h).tick();
    expect(h.calls[0]).toEqual(["tick"]);
    expect(parseCalls(h.calls, "status").length).toBe(1);
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);
    expect(parseCalls(h.calls, "update-check")[0]).toEqual(["update-check", "1.3.0"]);
    expect(s(h).update).toEqual({ available: true, latest: "v1.4.0", url: "https://example.test/rel", error: null });
  });

  it("checks for updates at most once every 24 hours", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const h = harness();
    h.responses.set("update-check 1.3.0", { ok: true, output: JSON.stringify({ available: false }) });
    await s(h).tick();
    expect(parseCalls(h.calls, "update-check").length).toBe(1);
    await s(h).tick();
    expect(parseCalls(h.calls, "update-check").length).toBe(1);
    vi.advanceTimersByTime(23 * 3600 * 1000);
    await s(h).tick();
    expect(parseCalls(h.calls, "update-check").length).toBe(1);
    vi.advanceTimersByTime(2 * 3600 * 1000);
    await s(h).tick();
    expect(parseCalls(h.calls, "update-check").length).toBe(2);
  });

  it("live usage is read on tick every 10 minutes, not more often", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const h = harness();
    h.responses.set("update-check 1.3.0", { ok: true, output: JSON.stringify({ available: false }) });
    await s(h).tick();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);
    await s(h).tick();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(600 * 1000);
    await s(h).tick();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(2);
  });
});

describe("live usage gating", () => {
  it("clears the cache when the setting is off", async () => {
    const prefs = createPrefs(memoryStorage());
    prefs.setLiveCache({
      [A]: { limits: [{ kind: "session", percent: 10, resetsAt: null, label: null }], readAt: 1, error: null },
    });
    const h = harness({ status: makeStatus({ settings: { ...makeStatus().settings, liveUsage: false } }), prefs });
    await s(h).refresh();
    expect(s(h).liveCache[A]).toBeDefined();
    await s(h).refreshLiveUsage({ force: true });
    expect(s(h).liveCache).toEqual({});
    expect(prefs.getLiveCache()).toEqual({});
    expect(h.liveUsageFetch).not.toHaveBeenCalled();
  });

  it("merges fetched usage and persists it (no cookie fields)", async () => {
    const t = 1000;
    const h2 = harness({ now: () => t });
    await s(h2).refresh();
    h2.setLive({
      [A]: { ok: true, limits: [{ kind: "session", percent: 42, resetsAt: 5000, label: null }], error: null },
      [B]: { ok: false, limits: [], error: "http-403" },
    });
    await s(h2).refreshLiveUsage();
    expect(h2.liveUsageFetch).toHaveBeenCalledTimes(1);
    expect(s(h2).liveCache[A]).toEqual({
      limits: [{ kind: "session", percent: 42, resetsAt: 5000, label: null }],
      readAt: 1000,
      error: null,
    });
    expect(s(h2).liveCache[B]?.error).toBe("http-403");
    expect(h2.prefs.getLiveCache()).toEqual(s(h2).liveCache);
    expect(JSON.stringify(h2.prefs.getLiveCache())).not.toContain("cookie");
  });

  it("keeps the old value when a later read fails and drops accounts no longer asked", async () => {
    let t = 1000;
    const h = harness({ now: () => t });
    await s(h).refresh();
    h.setLive({
      [A]: {
        ok: true,
        limits: [{ kind: "session", percent: 42, resetsAt: null, label: null }],
        error: null,
      },
      [B]: { ok: true, limits: [{ kind: "session", percent: 5, resetsAt: null, label: null }], error: null },
    });
    await s(h).refreshLiveUsage();
    t = 2000;
    h.setLive({ [A]: { ok: false, limits: [], error: "network" } });
    await s(h).refreshLiveUsage({ force: true });
    expect(s(h).liveCache[A]).toEqual({
      limits: [{ kind: "session", percent: 42, resetsAt: null, label: null }],
      readAt: 1000,
      error: "network",
    });
    expect(s(h).liveCache[B]).toBeUndefined();
  });

  it("respects the schedule: panel open after 2 min, timer after 10 min, force reads now", async () => {
    let t = 1000;
    const h = harness({ now: () => t });
    await s(h).refresh();
    await s(h).refreshLiveUsage();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);

    t = 1000 + 119;
    await s(h).refreshLiveUsage({ panelOpened: true });
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);

    t = 1000 + 120;
    await s(h).refreshLiveUsage({ panelOpened: true });
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(2);

    t += 599;
    await s(h).refreshLiveUsage();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(2);

    t += 1;
    await s(h).refreshLiveUsage();
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(3);

    await s(h).refreshLiveUsage({ force: true });
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(4);
  });

  it("has a running guard: concurrent calls fetch once", async () => {
    const t = 1000;
    const h = harness({ now: () => t });
    await s(h).refresh();
    const gate = deferred<Record<string, LiveAccountUsage>>();
    h.liveUsageFetch.mockImplementationOnce(() => gate.promise);
    const p1 = s(h).refreshLiveUsage({ force: true });
    const p2 = s(h).refreshLiveUsage({ force: true });
    gate.resolve({});
    await Promise.all([p1, p2]);
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);
  });

  it("sets a problem and keeps the cache when live_usage_fetch returns {}", async () => {
    const prefs = createPrefs(memoryStorage());
    const old = {
      [A]: { limits: [{ kind: "session" as const, percent: 42, resetsAt: null, label: null }], readAt: 500, error: null },
    };
    prefs.setLiveCache(old);
    const h = harness({ prefs });
    await s(h).refresh();
    h.setLive({});
    await s(h).refreshLiveUsage({ force: true });
    expect(s(h).liveUsageProblem).toBe("Live usage could not be read. Try again later.");
    expect(s(h).liveCache).toEqual(old);
    expect(prefs.getLiveCache()).toEqual(old);
  });

  it("records a problem when the fetch throws and clears it on the next good read", async () => {
    const h = harness();
    await s(h).refresh();
    h.liveUsageFetch.mockRejectedValueOnce(new Error("keychain locked"));
    await s(h).refreshLiveUsage({ force: true });
    expect(s(h).liveUsageProblem).toBe("keychain locked");
    h.setLive({
      [A]: { ok: true, limits: [{ kind: "session", percent: 10, resetsAt: null, label: null }], error: null },
    });
    await s(h).refreshLiveUsage({ force: true });
    expect(s(h).liveUsageProblem).toBeNull();
  });

  it("sends the 90% warning once per key when live usage is read", async () => {
    const h = harness({ now: () => 1000 });
    await s(h).refresh();
    await h.notifier.start();
    h.setLive({
      [A]: {
        ok: true,
        limits: [
          { kind: "session", percent: 95, resetsAt: 9000, label: null },
          { kind: "weekly_all", percent: 20, resetsAt: null, label: null },
        ],
        error: null,
      },
      [B]: {
        ok: true,
        limits: [
          { kind: "session", percent: 10, resetsAt: null, label: null },
          { kind: "weekly_all", percent: 10, resetsAt: null, label: null },
        ],
        error: null,
      },
    });
    await s(h).refreshLiveUsage({ force: true });
    expect(h.sent.filter((n) => n.title.startsWith("5-hour limit"))).toHaveLength(1);
    expect(h.prefs.getUsageWarningsSent()).toEqual([`${A}|9000`]);
    await s(h).refreshLiveUsage({ force: true });
    expect(h.sent.filter((n) => n.title.startsWith("5-hour limit"))).toHaveLength(1);
  });

  it("set('liveUsage', ...) saves and forces a live usage read", async () => {
    const h = harness();
    await s(h).set("liveUsage", true);
    expect(parseCalls(h.calls, "set")[0]).toEqual(["set", "liveUsage", "true"]);
    expect(h.liveUsageFetch).toHaveBeenCalledTimes(1);
  });
});

describe("sync", () => {
  it("refuses when no account is marked as mine", async () => {
    const h = harness({ status: makeStatus({ accounts: [acct(A, { current: true })] }) });
    await s(h).refresh();
    await s(h).syncNow();
    expect(s(h).banner).toEqual({
      kind: "info",
      text: "Mark your own accounts first: open the menu of an account, then Mark as mine.",
    });
    expect(parseCalls(h.calls, "sync").length).toBe(0);
  });

  it("shows the nothing-to-sync banner when the dry run has 0 changes", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set("sync --dry-run", {
      ok: true,
      output: JSON.stringify({ changes: 0, accounts: {}, skipped: [], dryRun: true }),
    });
    await s(h).syncNow();
    expect(s(h).banner).toEqual({ kind: "info", text: "All your accounts already have every session." });
    expect(s(h).syncPreview).toBeNull();
  });

  it("sets syncPreview on the dry run and confirmSync syncs", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set("sync --dry-run", {
      ok: true,
      output: JSON.stringify({ changes: 23, accounts: { [A]: 9, [B]: 14 }, skipped: [C], dryRun: true }),
    });
    await s(h).syncNow();
    expect(s(h).syncPreview?.changes).toBe(23);
    const prompt = s(h).syncPrompt();
    expect(prompt?.title).toBe("Sync 23 sessions between your accounts?");
    expect(prompt?.text).toContain("alex@example.com: 9 sessions");

    h.responses.set("sync", { ok: true, output: JSON.stringify({ changes: 23 }) });
    await s(h).confirmSync();
    expect(s(h).syncPreview).toBeNull();
    expect(s(h).banner).toEqual({ kind: "success", text: "23 sessions synced." });
  });

  it("cancelSync clears the preview and dry-run errors show an error banner", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set("sync --dry-run", { ok: true, output: JSON.stringify({ changes: 2, accounts: { [A]: 2 }, skipped: [], dryRun: true }) });
    await s(h).syncNow();
    expect(s(h).syncPreview).not.toBeNull();
    s(h).cancelSync();
    expect(s(h).syncPreview).toBeNull();

    h.responses.set("sync --dry-run", { ok: false, output: "locked" });
    await s(h).syncNow();
    expect(s(h).banner).toEqual({ kind: "error", text: "locked" });

    h.responses.set("sync --dry-run", { ok: true, output: "bad" });
    await s(h).syncNow();
    expect(s(h).banner).toEqual({ kind: "error", text: "bad" });
  });
});

describe("accounts, backups and settings actions", () => {
  it("setOwned, setHidden, setPinned, forget, open send the right commands", async () => {
    const h = harness();
    await s(h).refresh();
    const b = s(h).account(B)!;
    await s(h).setOwned(b, true);
    await s(h).setOwned(b, false);
    await s(h).setHidden(b, true);
    await s(h).setHidden(b, false);
    await s(h).setPinned(b, true);
    await s(h).setPinned(b, false);
    await s(h).forget(b);
    await s(h).open({
      id: "local_p1",
      title: "T",
      account: B,
      cwd: "/x",
      message: "m",
      resets: "",
      resetsAt: null,
      stoppedAt: "t",
    });
    const cmds = h.calls.filter((c) => c[0] !== "status");
    expect(cmds).toEqual([
      ["mine", B],
      ["not-mine", B],
      ["hide", B],
      ["unhide", B],
      ["pin", B],
      ["unpin", B],
      ["forget", B],
      ["open-session", "local_p1"],
    ]);
  });

  it("rename trims the name and sends label", async () => {
    const h = harness();
    await s(h).refresh();
    await s(h).rename(s(h).account(B)!, "  Work  ");
    expect(parseCalls(h.calls, "label")[0]).toEqual(["label", B, "Work"]);
  });

  it("remove refuses the current account and removes another with the backup banner", async () => {
    const h = harness();
    await s(h).refresh();
    await s(h).remove(s(h).account(A)!);
    expect(s(h).banner?.kind).toBe("info");
    expect(s(h).banner?.text).toContain("The desktop app uses this account");
    expect(parseCalls(h.calls, "remove").length).toBe(0);

    h.responses.set(`remove ${B}`, { ok: true, output: JSON.stringify({ backup: "removed-bbbb2222" }) });
    h.responses.set("backups", {
      ok: true,
      output: JSON.stringify({ backups: [{ name: "removed-bbbb2222", kind: "removed", sessions: 3, modified: 1 }] }),
    });
    await s(h).remove(s(h).account(B)!);
    expect(s(h).banner).toEqual({
      kind: "success",
      text: "Removed sam@example.com. Its sessions are in the backup removed-bbbb2222.",
    });
    expect(s(h).backups.map((x) => x.name)).toEqual(["removed-bbbb2222"]);
  });

  it("remove refuses before the first refresh with the no-status message", async () => {
    const h = harness();
    await s(h).remove(acct(B));
    expect(s(h).banner).toEqual({
      kind: "info",
      text: "The app has not read the accounts yet. Try again in a moment.",
    });
  });

  it("loadBackups parses the wrapper and tolerates errors", async () => {
    const h = harness();
    h.responses.set("backups", {
      ok: true,
      output: JSON.stringify({ backups: [{ name: "2026-11-08", kind: "daily", time: "2026-11-08", sessions: 10, modified: 1 }] }),
    });
    await s(h).loadBackups();
    expect(s(h).backups.length).toBe(1);
    expect(s(h).backupTitle(s(h).backups[0])).toBe("2026-11-08");
    h.responses.set("backups", { ok: false, output: "fail" });
    await s(h).loadBackups();
    expect(s(h).backups.length).toBe(1);
  });

  it("restore shows the undo text and reloads backups", async () => {
    const h = harness();
    const b = { name: "2026-11-08", kind: "daily", time: "2026-11-08", account: null, sessions: 10, modified: 1 };
    h.responses.set("restore 2026-11-08", { ok: true, output: JSON.stringify({ undo: "pre-restore-x" }) });
    await s(h).restore(b);
    expect(s(h).banner).toEqual({
      kind: "success",
      text: 'Restored 2026-11-08. To undo, restore "Before restore" (pre-restore-x).',
    });
    expect(parseCalls(h.calls, "backups").length).toBe(1);

    const removed = { ...b, name: "removed-bbbb", kind: "removed", time: "2026-11-08 12:34", account: "bbbb2222" };
    h.responses.set("restore removed-bbbb", { ok: true, output: JSON.stringify({ undo: "u2" }) });
    await s(h).restore(removed);
    expect(s(h).banner).toEqual({
      kind: "success",
      text: 'The sessions of the removed account are back. To undo, restore "Before restore" (u2).',
    });
  });

  it("backup replaces the home prefix with ~", async () => {
    const h = harness();
    h.responses.set("backup", { ok: true, output: JSON.stringify({ path: "/Users/alice/Backups/claude-sessions/2026-12-16" }) });
    await s(h).backup();
    expect(s(h).banner).toEqual({
      kind: "success",
      text: "Backup saved to ~/Backups/claude-sessions/2026-12-16.",
    });
  });

  it("reorder saves orderAfterMove and skips a no-op move", async () => {
    const h = harness({
      status: makeStatus({
        settings: { ...makeStatus().settings, order: [A, B, C] },
      }),
    });
    await s(h).refresh();
    await s(h).reorder([B], 1);
    expect(parseCalls(h.calls, "order").length).toBe(0);
    await s(h).reorder([A], 2);
    expect(parseCalls(h.calls, "order")[0]).toEqual(["order", B, A, C]);
  });

  it("setNumber sends the numeric value as text", async () => {
    const h = harness();
    await s(h).setNumber("backupKeep", 5);
    expect(parseCalls(h.calls, "set")[0]).toEqual(["set", "backupKeep", "5"]);
  });

  it("derived getters stay live after updates and showHidden changes", async () => {
    const h = harness();
    await s(h).refresh();
    expect(s(h).visibleAccounts.map((a) => a.id)).toEqual([A, B]);
    s(h).setShowHidden(true);
    expect(s(h).visibleAccounts.map((a) => a.id)).toEqual([A, B, C]);
    expect(s(h).isPinned(s(h).account(B)!)).toBe(false);
  });
});

describe("update, uninstall, debug report and log", () => {
  it("checkForUpdate stores the decoded info and tolerates bad output", async () => {
    const h = harness({ appVersion: "1.3.0" });
    h.responses.set("update-check 1.3.0", {
      ok: true,
      output: JSON.stringify({ available: true, latest: "v1.4.0", url: "https://example.test", error: null }),
    });
    await s(h).checkForUpdate();
    expect(s(h).update).toEqual({ available: true, latest: "v1.4.0", url: "https://example.test", error: null });

    h.responses.set("update-check 1.3.0", { ok: true, output: "nonsense" });
    await s(h).checkForUpdate();
    expect(s(h).update).toBeNull();
  });

  it("installUpdate opens the release URL", async () => {
    const h = harness();
    h.responses.set("update-check 1.3.0", {
      ok: true,
      output: JSON.stringify({ available: true, latest: "v1.4.0", url: "https://example.test/tag", error: null }),
    });
    await s(h).checkForUpdate();
    await s(h).installUpdate();
    expect(h.openUrl).toHaveBeenCalledWith("https://example.test/tag");

    const h2 = harness();
    await s(h2).installUpdate();
    expect(h2.openUrl).not.toHaveBeenCalled();
  });

  it("uninstall closes/exits on success and shows the error on failure", async () => {
    const h = harness();
    await s(h).uninstall();
    expect(h.closeWindow).toHaveBeenCalledTimes(1);
    expect(h.exitApp).toHaveBeenCalledTimes(1);

    const h2 = harness();
    h2.responses.set("uninstall", { ok: false, output: "not finished" });
    await s(h2).uninstall();
    expect(s(h2).banner).toEqual({ kind: "error", text: "not finished" });
    expect(h2.closeWindow).not.toHaveBeenCalled();
  });

  it("copyDebugReport sends shortcuts, warning, live states and version, then copies", async () => {
    const prefs = createPrefs(memoryStorage());
    prefs.setLiveCache({
      [B]: { limits: [], readAt: 0, error: "http-403" },
      [A]: { limits: [{ kind: "session", percent: 5, resetsAt: null, label: null }], readAt: 1, error: null },
    });
    const h = harness({ prefs, appVersion: "1.3.0" });
    s(h).setUsageWarning(false);
    s(h).setShortcut("nextAccount", false);
    h.responses.set("report", { ok: true, output: "THE REPORT" });
    const msg = await s(h).copyDebugReport();
    expect(msg).toBe("Report copied. It has no emails and no account IDs.");
    expect(h.copyText).toHaveBeenCalledWith("THE REPORT");
    const reportCall = parseCalls(h.calls, "report")[0];
    expect(reportCall).toContain("--app-setting");
    expect(reportCall.join(" ")).toContain("shortcutOpenPanel=on");
    expect(reportCall.join(" ")).toContain("shortcutNextAccount=off");
    expect(reportCall.join(" ")).toContain("usageWarning=off");
    expect(reportCall.join(" ")).toContain(`--live-usage ${A}=ok`);
    expect(reportCall.join(" ")).toContain(`--live-usage ${B}=http-403`);
    expect(reportCall.join(" ")).toContain("--app-version 1.3.0");
  });

  it("copyDebugReport reports engine errors and empty output", async () => {
    const h = harness();
    h.responses.set("report", { ok: false, output: "report failed" });
    expect(await s(h).copyDebugReport()).toBe("Cannot make the report: report failed");
    h.responses.set("report", { ok: true, output: "" });
    expect(await s(h).copyDebugReport()).toBe("Cannot make the report: ");
  });

  it("openLog opens status.paths.base/switch.log, else the platform fallback", async () => {
    const h = harness();
    h.status = makeStatus({ paths: { app: "/app", base: "/data/base", backups: "/data/backups" } });
    await s(h).refresh();
    await s(h).openLog();
    expect(h.openPath).toHaveBeenCalledWith("/data/base/switch.log");

    const h2 = harness({ platform: "linux" });
    await s(h2).refresh();
    await s(h2).openLog();
    expect(h2.openPath).toHaveBeenCalledWith("~/.local/share/claude-account-switcher/switch.log");
    const h3 = harness({ platform: "windows" });
    await s(h3).refresh();
    await s(h3).openLog();
    expect(h3.openPath).toHaveBeenCalledWith("%APPDATA%\\Claude Account Switcher\\switch.log");
  });
});

describe("window, repair and folder actions", () => {
  it("windowFocused reads the status one time, also when the focus event comes twice", async () => {
    const h = harness();
    await Promise.all([s(h).windowFocused(), s(h).windowFocused()]);
    expect(parseCalls(h.calls, "status").length).toBe(1);
    await s(h).windowFocused();
    expect(parseCalls(h.calls, "status").length).toBe(2);
  });

  it("windowFocused does nothing while a task runs", async () => {
    const h = harness();
    h.store.setState({ busy: "Switching…" });
    await s(h).windowFocused();
    expect(h.calls).toEqual([]);
  });

  it("recover runs again at once, also within 60 s of a failed automatic try", async () => {
    const h = harness({ status: makeStatus({ pendingRecovery: true }), now: () => 1000 });
    h.responses.set("recover", { ok: false, output: "cannot recover" });
    await s(h).refresh();
    await s(h).recover();
    expect(parseCalls(h.calls, "recover").length).toBe(2);
    expect(s(h).banner).toEqual({ kind: "error", text: "cannot recover" });
  });

  it("openFolder opens the engine's folders, and shows why it cannot", async () => {
    const h = harness({ status: makeStatus({ paths: { app: "/app", base: "/data/base", backups: "/data/backups" } }) });
    await s(h).openFolder("backups");
    expect(h.openPath).not.toHaveBeenCalled(); // no status yet
    await s(h).refresh();
    await s(h).openFolder("base");
    await s(h).openFolder("backups");
    expect(h.openPath.mock.calls).toEqual([["/data/base"], ["/data/backups"]]);
    h.openPath.mockRejectedValueOnce(new Error("no such folder"));
    await s(h).openFolder("backups");
    expect(s(h).banner).toEqual({ kind: "error", text: "Cannot open /data/backups: no such folder" });
  });

  it("openClaude asks the engine, and shows its error", async () => {
    const h = harness();
    await s(h).openClaude();
    expect(h.calls).toEqual([["open-claude"]]);
    expect(s(h).banner).toBeNull();
    h.responses.set("open-claude", { ok: false, output: "no app" });
    await s(h).openClaude();
    expect(s(h).banner).toEqual({ kind: "error", text: "no app" });
  });

  it("copyAccountId copies the full ID and says so", async () => {
    const h = harness();
    await s(h).refresh();
    const a = s(h).accounts[0];
    await s(h).copyAccountId(a);
    expect(h.copyText).toHaveBeenCalledWith(a.id);
    expect(s(h).banner?.kind).toBe("success");
    h.copyText.mockRejectedValueOnce(new Error("no clipboard"));
    await s(h).copyAccountId(a);
    expect(s(h).banner).toEqual({ kind: "error", text: "Cannot copy the account ID: no clipboard" });
  });
});

describe("prefs-backed settings and host actions", () => {
  it("setUsageWarning persists and updates state", () => {
    const h = harness();
    s(h).setUsageWarning(false);
    expect(s(h).usageWarningOn).toBe(false);
    expect(h.prefs.getUsageWarning()).toBe(false);
  });

  it("setShortcut persists and reapplies shortcuts", async () => {
    const h = harness();
    s(h).setShortcut("openPanel", false);
    expect(s(h).shortcuts).toEqual({ openPanel: false, nextAccount: true });
    expect(h.prefs.getShortcuts()).toEqual({ openPanel: false, nextAccount: true });
    await Promise.resolve();
    expect(h.shortcuts.apply).toHaveBeenCalled();
    const handlers = h.shortcuts.apply.mock.calls[0][0] as { openPanel: () => void; nextAccount: () => void };
    handlers.nextAccount();
    await Promise.resolve();
  });

  it("keepRunning defaults to false on Linux without a stored pref", () => {
    const h = harness({ platform: "linux" });
    expect(s(h).keepRunning).toBe(false);
  });

  it("keepRunning defaults to true on Windows without a stored pref", () => {
    const h = harness({ platform: "windows" });
    expect(s(h).keepRunning).toBe(true);
  });

  it("keepRunning stored pref wins over the platform default", () => {
    const onLinux = createPrefs(memoryStorage());
    onLinux.setKeepRunning(true);
    expect(s(harness({ platform: "linux", prefs: onLinux })).keepRunning).toBe(true);
    const onMac = createPrefs(memoryStorage());
    onMac.setKeepRunning(false);
    expect(s(harness({ platform: "macos", prefs: onMac })).keepRunning).toBe(false);
  });

  it("setKeepRunning persists, calls the host and reports failures", async () => {
    const h = harness();
    await s(h).setKeepRunning(false);
    expect(s(h).keepRunning).toBe(false);
    expect(h.prefs.getKeepRunning()).toBe(false);
    expect(h.setKeepRunning).toHaveBeenCalledWith(false);
    h.setKeepRunning.mockRejectedValueOnce(new Error("no tray"));
    await s(h).setKeepRunning(true);
    expect(s(h).banner).toEqual({ kind: "error", text: "no tray" });
  });

  it("setLaunchAtLogin toggles autostart and reports failures", async () => {
    const h = harness();
    await s(h).setLaunchAtLogin(true);
    expect(h.enableAutostart).toHaveBeenCalledTimes(1);
    expect(s(h).launchAtLogin).toBe(true);
    await s(h).setLaunchAtLogin(false);
    expect(h.disableAutostart).toHaveBeenCalledTimes(1);
    expect(s(h).launchAtLogin).toBe(false);
    h.enableAutostart.mockRejectedValueOnce(new Error("denied"));
    await s(h).setLaunchAtLogin(true);
    expect(s(h).banner).toEqual({ kind: "error", text: "denied" });
  });

  it("answerStarRequest marks answered and optionally opens GitHub", async () => {
    const h = harness();
    const first = s(h).showStarRequest;
    expect(first).toBe(false); // 0 successful switches
    s(h).answerStarRequest(true);
    expect(s(h).showStarRequest).toBe(false);
    expect(h.prefs.getStarRequestAnswered()).toBe(true);
    await Promise.resolve();
    expect(h.openUrl).toHaveBeenCalledWith("https://github.com/himkit/claude-accounts");
  });

  it("closeWhatsNew remembers the version and optionally opens the release page", async () => {
    const prefs = createPrefs(memoryStorage());
    prefs.setLastSeenVersion("1.2.0");
    const h = harness({ prefs, appVersion: "1.3.0" });
    expect(s(h).whatsNewVersion).toBe("1.3.0");
    s(h).closeWhatsNew(true);
    expect(s(h).whatsNewVersion).toBeNull();
    expect(prefs.getLastSeenVersion()).toBe("1.3.0");
    await Promise.resolve();
    expect(h.openUrl).toHaveBeenCalledWith("https://github.com/himkit/claude-accounts/releases/tag/v1.3.0");
  });

  it("finishWelcome persists and updates state", () => {
    const h = harness();
    expect(s(h).welcomeDone).toBe(false);
    s(h).finishWelcome();
    expect(s(h).welcomeDone).toBe(true);
    expect(h.prefs.getWelcomeDone()).toBe(true);
  });

  it("successful switches grow and the star request appears at 10", async () => {
    const prefs = createPrefs(memoryStorage());
    prefs.setSuccessfulSwitches(9);
    const h = harness({ prefs });
    await s(h).refresh();
    expect(s(h).successfulSwitches).toBe(9);
    expect(s(h).showStarRequest).toBe(false);
    h.responses.set(`switch ${B}`, { ok: true, output: JSON.stringify({ shared: 0 }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    await s(h).startSwitch({ desktop: B });
    expect(s(h).successfulSwitches).toBe(10);
    expect(s(h).showStarRequest).toBe(true);
  });

  it("notificationsAllowed reflects the notifier", async () => {
    const h = harness();
    expect(s(h).notificationsAllowed()).toBe(false);
    await h.notifier.start();
    expect(s(h).notificationsAllowed()).toBe(true);
  });
});

describe("claude CLI logins", () => {
  const cliStatus = (over: Partial<Status> = {}, cliOnSwitch = false): Status => {
    const base = makeStatus();
    return {
      ...base,
      cliSupported: true,
      cliStore: "file",
      cliCurrent: A,
      cliRunning: false,
      settings: { ...base.settings, cliOnSwitch },
      accounts: [
        acct(A, { name: "alex@example.com", current: true, savedLogin: true, cli: { saved: true, savedAt: 1, current: true } }),
        acct(B, { name: "sam@example.com", savedLogin: true, cli: { saved: true, savedAt: 1, current: false } }),
        acct(C, { name: "cli@example.com", cli: { saved: true, savedAt: 1, current: false } }),
      ],
      ...over,
    };
  };
  const sessions = [{ pid: 7, cwd: "~/code/web", app: "GNOME Terminal" }, { pid: 8, cwd: "~/my app", app: "" }];

  const listed = (list: object[]): EngineResult => ({ ok: true, output: JSON.stringify({ sessions: list }) });
  const signedOutOfCli = (): Status => {
    const st = cliStatus({ cliCurrent: "" });
    return { ...st, accounts: st.accounts.map((a) => ({ ...a, cli: { ...a.cli!, current: false } })) };
  };
  const ran = (h: ReturnType<typeof harness>) => h.calls.map((c) => c.join(" ")).filter((c) => c !== "status" && c !== "cli sessions");
  const items = (h: ReturnType<typeof harness>) => (s(h).flow?.kind === "done" ? (s(h).flow as { items: object[] }).items : null);

  it("a different account in each place takes one confirmation", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    await s(h).choose("desktop", B);
    await s(h).choose("cli", C);
    expect(s(h).choice).toEqual({ desktop: B, cli: C });
    await s(h).startSwitch();
    expect(ran(h)).toEqual([`switch ${B}`, `verify ${B}`, `cli switch ${C}`]);
    expect(items(h)).toEqual([
      { place: "desktop", id: B, state: "done", message: null },
      { place: "cli", id: C, state: "done", message: null },
    ]);
    expect((s(h).flow as { before: object }).before).toEqual({ desktop: A, cli: A });
  });

  it("cliOnSwitch: the CLI follows the desktop choice, visibly, and can be taken back", async () => {
    const h = harness({ status: cliStatus({}, true) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    await s(h).choose("desktop", B);
    expect(s(h).choice).toEqual({ desktop: B, cli: B });
    await s(h).choose("cli", A);
    expect(s(h).choice).toEqual({ desktop: B });
    await s(h).startSwitch();
    expect(ran(h)).toEqual([`switch ${B} --no-cli`, `verify ${B}`]);
  });

  it("open sessions: lists them, quits exactly those, then switches, and keeps them for the resume commands", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    h.responses.set("cli quit-sessions", { ok: true, output: "{}" });
    h.responses.set("cli quit-sessions 7 8", { ok: true, output: JSON.stringify({ ok: true, quit: sessions, stillRunning: [] }) });
    await s(h).choose("cli", B);
    expect(s(h).sessions).toEqual(sessions);
    await s(h).startSwitch();
    expect(ran(h)).toEqual(["cli quit-sessions 7 8", `cli switch ${B}`]);
    expect((s(h).flow as { quit: object[] }).quit).toEqual(sessions);
  });

  it("a session opened after the list was shown is never quit without a question", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([sessions[0]]));
    await s(h).choose("cli", B);
    h.responses.set("cli sessions", listed(sessions));
    await s(h).startSwitch();
    expect(ran(h)).toEqual([]);
    expect(s(h).choice).toEqual({ cli: B });
    expect(s(h).sessions).toEqual(sessions);
    expect(s(h).busy).toBeNull();
  });

  it("Windows: the app never quits a session; the user does, then the switch runs", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }), platform: "windows" });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    await s(h).choose("cli", B);
    await s(h).startSwitch();
    expect(ran(h)).toEqual([]);
    h.responses.set("cli sessions", listed([]));
    await s(h).readSessions();
    expect(s(h).sessions).toEqual([]);
    await s(h).startSwitch();
    expect(ran(h)).toEqual([`cli switch ${B}`]);
    expect((s(h).flow as { quit: object[] }).quit).toEqual(sessions); // the user can open them again
  });

  it("a session that does not quit stops the whole switch; the ones that quit are kept for the resume commands", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    h.responses.set("cli quit-sessions 7 8", { ok: true, output: JSON.stringify({ ok: false, quit: [sessions[1]], stillRunning: [sessions[0]] }) });
    await s(h).choose("desktop", B);
    await s(h).choose("cli", B);
    await s(h).startSwitch();
    expect(ran(h)).toEqual(["cli quit-sessions 7 8"]);
    expect(items(h)).toEqual([
      { place: "desktop", id: B, state: "skipped", message: null },
      { place: "cli", id: B, state: "failed", message: "1 claude session did not quit: ~/code/web · GNOME Terminal. Type /exit in its terminal, then try again." },
    ]);
    expect((s(h).flow as { quit: object[] }).quit).toEqual([sessions[1]]);
  });

  it("the desktop app switched but the CLI failed: both results show", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    h.responses.set(`cli switch ${B}`, { ok: false, output: "claude runs in a terminal." });
    await s(h).startSwitch({ desktop: B, cli: B });
    expect(items(h)).toEqual([
      { place: "desktop", id: B, state: "done", message: null },
      { place: "cli", id: B, state: "failed", message: "claude runs in a terminal." },
    ]);
  });

  it("the desktop app fails: the CLI is not tried", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`switch ${B}`, { ok: false, output: "Claude did not quit." });
    await s(h).startSwitch({ desktop: B, cli: B });
    expect(ran(h)).toEqual([`switch ${B}`]);
    expect(items(h)?.[1]).toEqual({ place: "cli", id: B, state: "skipped", message: null });
  });

  it("Try again keeps the resume commands and the finished part; Switch back stays possible", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    h.responses.set("cli quit-sessions 7 8", { ok: true, output: JSON.stringify({ ok: true, quit: sessions, stillRunning: [] }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    h.responses.set(`cli switch ${B}`, { ok: false, output: "no" });
    await s(h).choose("desktop", B);
    await s(h).choose("cli", B);
    await s(h).startSwitch();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`cli switch ${B}`, { ok: true, output: "{}" });
    await s(h).startSwitch({ cli: B });
    expect(s(h).flow).toMatchObject({
      items: [{ place: "desktop", id: B, state: "done" }, { place: "cli", id: B, state: "done" }],
      quit: sessions,
      before: { desktop: A, cli: A },
    });
  });

  it("Try again that needs a new question: cancel brings the result back", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`cli switch ${B}`, { ok: false, output: "no" });
    await s(h).startSwitch({ cli: B });
    const result = s(h).flow;
    h.responses.set("cli sessions", listed(sessions));
    await s(h).startSwitch({ cli: B });
    expect(s(h).choice).toEqual({ cli: B });
    s(h).cancelChoice();
    expect(s(h).flow).toEqual(result);
  });

  it("a command that failed late, and that recovery finished, shows as done", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set(`cli switch ${B}`, () => {
      const st = cliStatus({ cliCurrent: B });
      h.status = { ...st, accounts: st.accounts.map((a) => ({ ...a, cli: { ...a.cli!, current: a.id === B } })) };
      return { ok: false, output: "Cannot write ~/.claude.json" };
    });
    await s(h).startSwitch({ cli: B });
    expect(items(h)).toEqual([{ place: "cli", id: B, state: "done", message: null }]);
  });

  it("cliOnSwitch: the CLI choice follows the next desktop choice, a choice by hand does not", async () => {
    const h = harness({ status: cliStatus({}, true) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    await s(h).choose("desktop", B);
    await s(h).choose("desktop", A);
    expect(s(h).choice).toEqual({});
    await s(h).choose("cli", C);
    await s(h).choose("desktop", A);
    expect(s(h).choice).toEqual({ cli: C });
  });

  it("cancel does nothing once a switch or a sign-in started, also while the sessions are read", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    await s(h).openSignIn("cli");
    const gate = deferred<EngineResult>();
    h.responses.set("cli sessions", () => gate.promise);
    const p = s(h).startSignIn();
    s(h).closeSignIn();
    expect(s(h).signIn?.phase).toBe("saving");
    gate.resolve(listed(sessions));
    await p;
    expect(s(h).signIn?.phase).toBe("ready"); // sessions the user has not seen: ask first
    expect(ran(h)).toEqual([]);
    s(h).closeSignIn();
    expect(s(h).signIn).toBeNull();
  });

  it("CLI sign-in to another account than asked: says so and keeps waiting", async () => {
    vi.useFakeTimers();
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", listed([]));
    h.responses.set("cli save", { ok: true, output: JSON.stringify({ ok: true, account: B }) });
    await s(h).openSignIn("cli", C);
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(3000);
    expect(s(h).signIn).toMatchObject({ phase: "waiting", message: "The CLI is signed in to sam@example.com, and that login is saved. Type /login again and sign in to cli@example.com." });
    h.responses.set("cli save", { ok: true, output: JSON.stringify({ ok: true, account: C }) });
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(s(h).signIn).toMatchObject({ phase: "saved", savedId: C });
  });

  it("CLI sign-in: quits the listed sessions, signs out here, saves the login once the CLI has one", async () => {
    vi.useFakeTimers();
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    h.responses.set("cli quit-sessions 7 8", { ok: true, output: JSON.stringify({ ok: true, quit: sessions, stillRunning: [] }) });
    h.responses.set("cli add", () => { h.status = signedOutOfCli(); return { ok: true, output: "{}" }; });
    let saves = 0;
    h.responses.set("cli save", () => (++saves === 1 ? { ok: false, output: "not signed in" } : { ok: true, output: JSON.stringify({ ok: true, account: C }) }));
    await s(h).openSignIn("cli");
    expect(s(h).sessions).toEqual(sessions);
    const p = s(h).startSignIn();
    await vi.advanceTimersByTimeAsync(3000);
    expect(ran(h)).toEqual(["cli quit-sessions 7 8", "cli add"]);
    h.status = cliStatus({ cliCurrent: C });
    await vi.advanceTimersByTimeAsync(6000);
    await p;
    expect(saves).toBe(2);
    expect(s(h).signIn).toMatchObject({ phase: "saved", savedId: C });
  });

  it("CLI sign-in on Windows waits for the user to quit the sessions", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }), platform: "windows" });
    await s(h).refresh();
    h.responses.set("cli sessions", listed(sessions));
    await s(h).openSignIn("cli");
    await s(h).startSignIn();
    expect(ran(h)).toEqual([]);
    expect(s(h).signIn?.phase).toBe("ready");
  });

  it("forget runs cli forget", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    await s(h).cliForget(s(h).account(C)!);
    expect(h.calls).toContainEqual(["cli", "forget", C]);
  });
});
