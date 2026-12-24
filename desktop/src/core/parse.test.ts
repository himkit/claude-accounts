import { describe, expect, it } from "vitest";
import {
  engineJson,
  parseBackups,
  parseRecover,
  parseStatus,
  parseSyncResult,
  parseUpdateInfo,
} from "./parse";

const MINIMAL = {
  current: "a",
  signedIn: true,
  claudeRunning: false,
  claudeVersion: "1.0",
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
    {
      id: "a",
      name: "alex@example.com",
      sessions: 2,
      lastUsed: 10,
      savedLogin: true,
      savedAt: 10,
      savedMode: "switch",
      current: true,
      hidden: false,
      owned: true,
    },
  ],
  paused: [],
};

describe("parseStatus", () => {
  it("parses valid status JSON from a string", () => {
    const st = parseStatus(JSON.stringify(MINIMAL));
    expect(st.current).toBe("a");
    expect(st.accounts[0].name).toBe("alex@example.com");
    expect(st.accounts[0].switchedAt).toBeNull();
    expect(st.accounts[0].details).toBeNull();
    expect(st.accounts[0].limit).toBeNull();
  });
  it("defaults optional status fields and drops unknown fields", () => {
    const raw = { ...MINIMAL, switchRunning: true, extra: "drop me", settings: { ...MINIMAL.settings, unknownSetting: 1 } };
    const st = parseStatus(raw);
    expect(st.switchRunning).toBe(true);
    expect((st as unknown as Record<string, unknown>).extra).toBeUndefined();
    expect((st.settings as unknown as Record<string, unknown>).unknownSetting).toBeUndefined();
    expect(st.paths).toBeUndefined();
  });
  it("keeps paths when complete and drops incomplete paths", () => {
    const paths = { app: "/app", base: "/base", backups: "/backups" };
    expect(parseStatus({ ...MINIMAL, paths }).paths).toEqual(paths);
    expect(parseStatus({ ...MINIMAL, paths: { app: "/app" } }).paths).toBeUndefined();
  });
  it("tolerates null optional fields (details, limit, switchedAt, window, resetsAt)", () => {
    const raw = structuredClone(MINIMAL);
    Object.assign(raw.accounts[0], {
      switchedAt: null,
      details: null,
      limit: { window: null, hitAt: 1, resets: "x", resetsAt: null },
    });
    const st = parseStatus(raw);
    expect(st.accounts[0].switchedAt).toBeNull();
    expect(st.accounts[0].details).toBeNull();
    expect(st.accounts[0].limit).toEqual({ window: null, hitAt: 1, resets: "x", resetsAt: null });
  });
  it("keeps account details fields, nulling missing ones", () => {
    const raw = structuredClone(MINIMAL);
    Object.assign(raw.accounts[0], { details: { email: "a@example.com", plan: "Pro" } });
    const st = parseStatus(raw);
    expect(st.accounts[0].details).toEqual({ email: "a@example.com", displayName: null, plan: "Pro", orgName: null });
  });
  it("defaults settings from an older engine (no liveUsage)", () => {
    const raw = structuredClone(MINIMAL) as Record<string, unknown>;
    const settings = { ...(raw.settings as Record<string, unknown>) };
    delete settings.liveUsage;
    delete settings.syncOnSwitch;
    raw.settings = settings;
    const st = parseStatus(raw);
    expect(st.settings.liveUsage).toBeNull();
    expect(st.settings.syncOnSwitch).toBe(false);
    expect(st.settings.backupKeep).toBe(7);
  });
  it("rejects missing accounts and wrong types", () => {
    expect(() => parseStatus({ ...MINIMAL, accounts: undefined })).toThrow();
    expect(() => parseStatus({ ...MINIMAL, current: 5 })).toThrow();
    expect(() => parseStatus({ ...MINIMAL, settings: null })).toThrow();
    expect(() => parseStatus("not json")).toThrow();
    expect(() => parseStatus(null)).toThrow();
  });
  it("rejects malformed accounts", () => {
    const raw = structuredClone(MINIMAL) as { accounts: Record<string, unknown>[] };
    delete raw.accounts[0].id;
    expect(() => parseStatus(raw)).toThrow();
    raw.accounts[0].id = "a";
    raw.accounts[0].sessions = "many";
    expect(() => parseStatus(raw)).toThrow();
  });
  it("parses paused sessions with null resetsAt", () => {
    const raw = structuredClone(MINIMAL) as Record<string, unknown>;
    raw.paused = [
      { id: "p", title: "T", account: "a", cwd: "/x", message: "m", resets: "", resetsAt: null, stoppedAt: "t" },
    ];
    const st = parseStatus(raw);
    expect(st.paused[0].resetsAt).toBeNull();
  });
});

describe("parseSyncResult", () => {
  it("parses changes, accounts, skipped and dryRun", () => {
    expect(
      parseSyncResult(JSON.stringify({ changes: 4, accounts: { a: 2, b: 2 }, skipped: ["c"], dryRun: true })),
    ).toEqual({ changes: 4, accounts: { a: 2, b: 2 }, skipped: ["c"], dryRun: true });
  });
  it("drops unknown fields and bad account counts", () => {
    const r = parseSyncResult({ changes: 1, accounts: { a: 2, b: "x" }, skipped: [1, "c"], dryRun: false, extra: 1 });
    expect(r).toEqual({ changes: 1, accounts: { a: 2 }, skipped: ["c"], dryRun: false });
  });
  it("defaults missing optional fields", () => {
    expect(parseSyncResult({ changes: 0 })).toEqual({ changes: 0, accounts: {}, skipped: [], dryRun: false });
  });
  it("validates changes", () => {
    expect(() => parseSyncResult({ accounts: {} })).toThrow();
    expect(() => parseSyncResult("nope")).toThrow();
  });
});

describe("parseBackups", () => {
  it("accepts the engine wrapper and a bare array", () => {
    const entry = { name: "2026-11-08", sessions: 10, modified: 1 };
    expect(parseBackups({ backups: [entry] })).toEqual(parseBackups([entry]));
    expect(parseBackups({ backups: [] })).toEqual([]);
    expect(parseBackups({})).toEqual([]);
  });
  it("defaults optional fields and drops unknown fields", () => {
    const [b] = parseBackups([
      { name: "n", kind: "removed", time: "t", account: "abcdef12", sessions: 3, modified: 4, extra: true },
      { name: "old" },
    ]);
    expect(b).toEqual({
      name: "n",
      kind: "removed",
      time: "t",
      account: "abcdef12",
      sessions: 3,
      modified: 4,
    });
    expect(parseBackups([{ name: "old" }])[0]).toEqual({
      name: "old",
      kind: null,
      time: null,
      account: null,
      sessions: 0,
      modified: 0,
    });
  });
  it("rejects malformed backups", () => {
    expect(() => parseBackups([{ sessions: 1 }])).toThrow();
    expect(() => parseBackups(42)).toThrow();
    expect(() => parseBackups("not json")).toThrow();
  });
});

describe("parseUpdateInfo", () => {
  it("parses available and null optionals", () => {
    expect(parseUpdateInfo({ available: true, latest: "v1.3.1", url: "https://x", error: null })).toEqual({
      available: true,
      latest: "v1.3.1",
      url: "https://x",
      error: null,
    });
    expect(parseUpdateInfo({ available: false })).toEqual({ available: false, latest: null, url: null, error: null });
  });
  it("validates available", () => {
    expect(() => parseUpdateInfo({ latest: "v1" })).toThrow();
    expect(() => parseUpdateInfo("bad")).toThrow();
  });
});

describe("parseRecover", () => {
  it("parses ok, message, recovered, op, action and step", () => {
    expect(
      parseRecover({
        ok: true,
        message: null,
        recovered: true,
        op: "remove",
        action: "finished",
        step: "moved",
        extra: 1,
      }),
    ).toEqual({
      ok: true,
      message: null,
      recovered: true,
      op: "remove",
      action: "finished",
      step: "moved",
    });
  });
  it("keeps a failed recovery's ok=false and message", () => {
    expect(
      parseRecover({
        ok: false,
        message: "Recovery did not finish. Close Claude and run recover again.",
      }),
    ).toEqual({
      ok: false,
      message: "Recovery did not finish. Close Claude and run recover again.",
      recovered: false,
      op: null,
      action: null,
      step: null,
    });
  });
  it("defaults missing fields to ok=true, message null, recovered false", () => {
    expect(parseRecover({})).toEqual({
      ok: true,
      message: null,
      recovered: false,
      op: null,
      action: null,
      step: null,
    });
  });
  it("rejects non-objects", () => {
    expect(() => parseRecover("nope")).toThrow();
  });
});

describe("engineJson", () => {
  it("reads a JSON object and returns {} otherwise", () => {
    expect(engineJson('{"ok":true,"shared":2}')).toEqual({ ok: true, shared: 2 });
    expect(engineJson("not json")).toEqual({});
    expect(engineJson("[1,2]")).toEqual({});
    expect(engineJson("")).toEqual({});
  });
});

describe("claude CLI fields", () => {
  it("status reads the CLI fields; an older engine leaves them out", async () => {
    const { parseStatus } = await import("./parse");
    const base = {
      current: "a", signedIn: true, claudeRunning: false, claudeVersion: "", versionTested: true, layoutProblems: [],
      pendingRecovery: false, settings: { cliOnSwitch: true }, paused: [],
      accounts: [{ id: "a", name: "", sessions: 0, lastUsed: 0, savedLogin: true, savedAt: 0, savedMode: "", current: true,
        hidden: false, owned: false, cli: { saved: true, savedAt: 5, current: true } }],
    };
    const st = parseStatus({ ...base, cliCurrent: "a", cliRunning: true, cliSupported: true, cliStore: "file" });
    expect([st.cliCurrent, st.cliRunning, st.cliSupported, st.cliStore, st.settings.cliOnSwitch]).toEqual(["a", true, true, "file", true]);
    expect(st.accounts[0].cli).toEqual({ saved: true, savedAt: 5, current: true });
    const old = parseStatus({ ...base, settings: {}, accounts: [{ ...base.accounts[0], cli: undefined }] });
    expect([old.cliCurrent, old.cliSupported, old.settings.cliOnSwitch, old.accounts[0].cli]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it("cli sessions and quit-sessions", async () => {
    const { parseCliQuit, parseCliSessions } = await import("./parse");
    expect(parseCliSessions('{"sessions": [{"pid": 3, "cwd": "~/a", "app": "kitty"}, 5]}')).toEqual([{ pid: 3, cwd: "~/a", app: "kitty" }]);
    expect(parseCliQuit({ ok: false, quit: [], stillRunning: [{ pid: 1 }] })).toEqual({ ok: false, quit: [], stillRunning: [{ pid: 1, cwd: "", app: "" }] });
    expect(() => parseCliQuit("{}")).toThrow();
  });
});
