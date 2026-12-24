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
    expect(s(h).banner?.text).toContain("previous login is back");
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
  it("requestSwitch and cancelSwitch", () => {
    const h = harness();
    s(h).requestSwitch(acct(B));
    expect(s(h).pendingSwitch?.id).toBe(B);
    s(h).cancelSwitch();
    expect(s(h).pendingSwitch).toBeNull();
  });

  it("switches, verifies, shows the success banner and records the switch", async () => {
    const h = harness();
    await h.notifier.start();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, () => {
      h.status = makeStatus({ current: B });
      return { ok: true, output: JSON.stringify({ shared: 12 }) };
    });
    const verify = deferred<EngineResult>();
    h.responses.set(`verify ${B}`, () => verify.promise);
    s(h).requestSwitch(s(h).account(B)!);
    const p = s(h).confirmSwitch();
    for (let i = 0; i < 30 && s(h).busy !== "Checking the login…"; i++) await Promise.resolve();
    expect(s(h).busy).toBe("Checking the login…");
    verify.resolve({ ok: true, output: JSON.stringify({ ok: true }) });
    await p;
    expect(s(h).busy).toBeNull();
    expect(s(h).pendingSwitch).toBeNull();
    expect(s(h).banner).toEqual({ kind: "success", text: "Signed in as sam@example.com. 12 sessions shared." });
    expect(s(h).successfulSwitches).toBe(1);
    expect(h.prefs.getSuccessfulSwitches()).toBe(1);
    expect(h.sent).toContainEqual({ title: "Switched account", body: "Signed in as sam@example.com. 12 sessions shared." });
    expect(s(h).status?.current).toBe(B);
  });

  it("omits the shared sessions sentence when shared is 0", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, { ok: true, output: JSON.stringify({ shared: 0 }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    s(h).requestSwitch(s(h).account(B)!);
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({ kind: "success", text: "Signed in as sam@example.com." });
  });

  it("shows a warning banner when shared plus warning", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, { ok: true, output: JSON.stringify({ shared: 5, warning: "Some sync was skipped." }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    s(h).requestSwitch(s(h).account(B)!);
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({
      kind: "warning",
      text: "Signed in as sam@example.com. 5 sessions shared. Some sync was skipped.",
    });
  });

  it("shows an error banner and a notification when the login expired", async () => {
    const h = harness();
    await s(h).refresh();
    await h.notifier.start();
    h.responses.set(`switch ${B}`, { ok: true, output: JSON.stringify({ shared: 0 }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: false, message: "Login expired" }) });
    s(h).requestSwitch(s(h).account(B)!);
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({ kind: "error", text: "Login expired" });
    expect(s(h).successfulSwitches).toBe(0);
    expect(h.sent).toContainEqual({
      title: "Login expired",
      body: "sam@example.com: sign in again in Claude. The app saves the new login.",
    });
  });

  it("stops when the switch itself fails", async () => {
    const h = harness();
    await s(h).refresh();
    h.responses.set(`switch ${B}`, { ok: false, output: "Claude did not quit." });
    s(h).requestSwitch(s(h).account(B)!);
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({ kind: "error", text: "Claude did not quit." });
    expect(parseCalls(h.calls, "verify").length).toBe(0);
  });

  it("switchToNext shows the hidden window before requesting the switch", async () => {
    const h = harness();
    await s(h).refresh();
    const order: string[] = [];
    const origRequestSwitch = s(h).requestSwitch;
    h.store.setState({
      requestSwitch: async (a) => {
        order.push("requestSwitch");
        await origRequestSwitch(a);
      },
    });
    h.showWindow.mockImplementation(async () => {
      order.push("showWindow");
    });
    await s(h).switchToNext();
    expect(order).toEqual(["showWindow", "requestSwitch"]);
    expect(s(h).pendingSwitch?.id).toBe(B);
  });

  it("switchToNext requests the next account or notifies when none fits", async () => {
    const h = harness();
    await h.notifier.start();
    await s(h).switchToNext();
    expect(s(h).pendingSwitch?.id).toBe(B);

    const h2 = harness({ status: makeStatus({ accounts: [acct(A, { current: true }), acct(C)] }) });
    await h2.notifier.start();
    await s(h2).switchToNext();
    expect(s(h2).pendingSwitch).toBeNull();
    expect(h2.sent).toContainEqual({
      title: "No other account",
      body: "Save the login of another account first. Then the shortcut can switch to it.",
    });
  });
});

describe("addAccount, signInToSave and polling", () => {
  it("addAccount shows the info banner on success", async () => {
    const h = harness();
    await s(h).addAccount();
    expect(parseCalls(h.calls, "add").length).toBe(1);
    expect(s(h).banner).toEqual({
      kind: "info",
      text: "Sign in to the new account in Claude. The app saves the login within 5 minutes, or when you switch.",
    });
  });

  it("addAccount shows the error banner on failure", async () => {
    const h = harness();
    h.responses.set("add", { ok: false, output: "add failed" });
    await s(h).addAccount();
    expect(s(h).banner).toEqual({ kind: "error", text: "add failed" });
  });

  it("signInToSave polls save-login every 3 s and shows the result", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    await h.notifier.start();
    let polls = 0;
    h.responses.set(`save-login ${B}`, () => {
      polls++;
      if (polls < 2) return { ok: true, output: JSON.stringify({ ok: true, saved: false, waiting: true }) };
      return { ok: true, output: JSON.stringify({ ok: true, saved: true, match: true }) };
    });
    const p = s(h).signInToSave(s(h).account(B)!);
    await vi.advanceTimersByTimeAsync(1);
    expect(s(h).banner).toEqual({
      kind: "info",
      text: "Now sign in to sam@example.com in Claude. The app waits for the sign-in.",
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(polls).toBe(1);
    expect(s(h).banner?.kind).toBe("info");
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(polls).toBe(2);
    expect(s(h).banner).toEqual({
      kind: "success",
      text: "Login of sam@example.com is saved. You can now switch to it with one click.",
    });
    expect(h.sent).toContainEqual({
      title: "Login saved",
      body: "Login of sam@example.com is saved. You can now switch to it with one click.",
    });
  });

  it("signInToSave notifies on another-account mismatch", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    await h.notifier.start();
    h.responses.set(`save-login ${B}`, {
      ok: true,
      output: JSON.stringify({ ok: true, saved: false, match: false, message: "Claude is signed in to another account." }),
    });
    const p = s(h).signInToSave(s(h).account(B)!);
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(s(h).banner).toEqual({ kind: "warning", text: "Claude is signed in to another account." });
    expect(h.sent.some((n) => n.title === "Other account")).toBe(true);
  });

  it("signInToSave stops with an error banner when save-login fails", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    h.responses.set(`save-login ${B}`, { ok: false, output: "save failed" });
    const p = s(h).signInToSave(s(h).account(B)!);
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(s(h).banner).toEqual({ kind: "error", text: "save failed" });
  });

  it("signInToSave gives up after 15 minutes", async () => {
    vi.useFakeTimers();
    const h = harness();
    await s(h).refresh();
    h.responses.set(`save-login ${B}`, { ok: true, output: JSON.stringify({ ok: true, saved: false, waiting: true }) });
    const p = s(h).signInToSave(s(h).account(B)!);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await p;
    expect(s(h).banner).toEqual({
      kind: "info",
      text: "No sign-in to sam@example.com in 15 minutes. Click Sign in to save to try again.",
    });
    const polls = parseCalls(h.calls, "save-login").length;
    expect(polls).toBeGreaterThanOrEqual(299);
    expect(polls).toBeLessThanOrEqual(301);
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
    expect(s(h).banner?.text).toContain("cannot remove the current account");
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
    expect(s(h).pausedSubtitle({
      id: "p",
      title: "T",
      account: B,
      cwd: "/x",
      message: "m",
      resets: "",
      resetsAt: null,
      stoppedAt: "t",
    })).toBe("Limit reached · sam");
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
    s(h).requestSwitch(s(h).account(B)!);
    await s(h).confirmSwitch();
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

  it("the main button follows the cliOnSwitch setting", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    expect(s(h).switchChoices(s(h).account(B)!)).toEqual({ primary: "desktop", enabled: ["both", "desktop", "cli"] });
    expect(s(h).switchChoices(s(h).account(C)!)).toEqual({ primary: "cli", enabled: ["cli"] });
    h.status = cliStatus({}, true);
    await s(h).refresh();
    expect(s(h).switchChoices(s(h).account(B)!).primary).toBe("both");
    expect(s(h).switchChoices(s(h).account(A)!)).toEqual({ primary: null, enabled: [] });
  });

  it("switch CLI only: no sessions, no quit, banner says to start claude again", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", { ok: true, output: JSON.stringify({ sessions: [] }) });
    await s(h).requestSwitch(s(h).account(B)!, "cli");
    expect(s(h).pendingTarget).toBe("cli");
    expect(s(h).pendingSessions).toEqual([]);
    await s(h).confirmSwitch();
    expect(h.calls).toContainEqual(["cli", "switch", B]);
    expect(h.calls.some((c) => c[0] === "cli" && c[1] === "quit-sessions")).toBe(false);
    expect(h.calls.some((c) => c[0] === "switch")).toBe(false);
    expect(s(h).banner).toEqual({ kind: "success", text: "The CLI now uses sam@example.com. Start claude again in your terminals." });
  });

  it("switch CLI only with open sessions: lists them, quits them, then switches, with resume commands", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", { ok: true, output: JSON.stringify({ sessions }) });
    h.responses.set("cli quit-sessions", { ok: true, output: JSON.stringify({ ok: true, quit: sessions, stillRunning: [] }) });
    await s(h).requestSwitch(s(h).account(B)!, "cli");
    expect(s(h).pendingSessions).toEqual(sessions);
    await s(h).confirmSwitch();
    const quitAt = h.calls.findIndex((c) => c.join(" ") === "cli quit-sessions");
    const switchAt = h.calls.findIndex((c) => c.join(" ") === `cli switch ${B}`);
    expect(quitAt).toBeGreaterThanOrEqual(0);
    expect(switchAt).toBeGreaterThan(quitAt);
    expect(s(h).banner?.text).toBe(
      "The CLI now uses sam@example.com. 2 claude sessions were quit. To open them again, run:\n" +
        "cd ~/code/web && claude --continue\ncd ~/'my app' && claude --continue",
    );
  });

  it("a session that does not quit stops the switch, and the banner names it", async () => {
    const h = harness({ status: cliStatus({ cliRunning: true }) });
    await s(h).refresh();
    h.responses.set("cli sessions", { ok: true, output: JSON.stringify({ sessions }) });
    h.responses.set("cli quit-sessions", { ok: true, output: JSON.stringify({ ok: false, quit: [sessions[1]], stillRunning: [sessions[0]] }) });
    await s(h).requestSwitch(s(h).account(B)!, "cli");
    await s(h).confirmSwitch();
    expect(h.calls.some((c) => c[0] === "cli" && c[1] === "switch")).toBe(false);
    expect(s(h).banner).toEqual({
      kind: "error",
      text: "1 claude session did not quit, so the CLI did not switch: ~/code/web · GNOME Terminal. Quit it in its terminal (type /exit), then switch again.",
    });
  });

  it("desktop and CLI together: --cli, and the banner says the CLI follows", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli sessions", { ok: true, output: JSON.stringify({ sessions: [] }) });
    h.responses.set(`switch ${B} --cli`, { ok: true, output: JSON.stringify({ ok: true, shared: 0, cli: "switched" }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    await s(h).requestSwitch(s(h).account(B)!, "both");
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({ kind: "success", text: "Signed in as sam@example.com. The CLI uses it too." });
  });

  it("desktop switch where the CLI was kept: a warning with the engine's reason", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set(`switch ${B} --cli`, { ok: true, output: JSON.stringify({ ok: true, cli: "kept", cliMessage: "claude runs in a terminal." }) });
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    h.responses.set("cli sessions", { ok: true, output: JSON.stringify({ sessions: [] }) });
    await s(h).requestSwitch(s(h).account(B)!, "both");
    await s(h).confirmSwitch();
    expect(s(h).banner).toEqual({ kind: "warning", text: "Signed in as sam@example.com. The CLI did not switch: claude runs in a terminal." });
  });

  it("desktop only while cliOnSwitch is on passes --no-cli and reads no sessions", async () => {
    const h = harness({ status: cliStatus({}, true) });
    await s(h).refresh();
    h.responses.set(`verify ${B}`, { ok: true, output: JSON.stringify({ ok: true }) });
    await s(h).requestSwitch(s(h).account(B)!, "desktop");
    await s(h).confirmSwitch();
    expect(h.calls).toContainEqual(["switch", B, "--no-cli"]);
    expect(h.calls.some((c) => c[0] === "cli")).toBe(false);
  });

  it("add a CLI login shows the engine's message; forget runs cli forget", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli add", { ok: true, output: JSON.stringify({ ok: true, saved: A, message: "Run claude and /login." }) });
    await s(h).cliAdd();
    expect(s(h).banner).toEqual({ kind: "info", text: "Run claude and /login." });
    await s(h).cliForget(s(h).account(C)!);
    expect(h.calls).toContainEqual(["cli", "forget", C]);
  });

  it("an engine refusal of cli add shows as an error", async () => {
    const h = harness({ status: cliStatus() });
    await s(h).refresh();
    h.responses.set("cli add", { ok: false, output: "claude runs in a terminal. Quit every claude session first." });
    await s(h).cliAdd();
    expect(s(h).banner).toEqual({ kind: "error", text: "claude runs in a terminal. Quit every claude session first." });
  });
});
