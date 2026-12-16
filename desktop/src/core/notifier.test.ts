import { describe, expect, it, vi } from "vitest";
import { createNotifier } from "./notifier";
import { createPrefs, memoryStorage } from "./prefs";
import type { Status } from "./types";

const A = "aaaa1111-0000-0000-0000-000000000000";
const B = "bbbb2222-0000-0000-0000-000000000000";

function status(overrides: Partial<Status> = {}): Status {
  return {
    current: A,
    signedIn: true,
    claudeRunning: true,
    claudeVersion: "1",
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
        id: A,
        name: "alex@example.com",
        sessions: 5,
        lastUsed: 0,
        savedLogin: true,
        savedAt: 0,
        savedMode: "switch",
        current: true,
        hidden: false,
        owned: true,
        switchedAt: null,
        details: null,
        limit: null,
      },
      {
        id: B,
        name: "sam@example.com",
        sessions: 5,
        lastUsed: 0,
        savedLogin: true,
        savedAt: 0,
        savedMode: "switch",
        current: false,
        hidden: false,
        owned: true,
        switchedAt: null,
        details: null,
        limit: null,
      },
    ],
    paused: [],
    ...overrides,
  };
}

function pausedStatus(ids: string[], resetsAt: number | null = 9000): Status {
  const base = status();
  return {
    ...base,
    paused: ids.map((id) => ({
      id,
      title: `Session ${id}`,
      account: B,
      cwd: "/x",
      message: "limit",
      resets: resetsAt ? "4pm" : "",
      resetsAt,
      stoppedAt: "2026-11-08T10:00:00Z",
    })),
  };
}

function harness(opts: { granted?: boolean; permission?: string } = {}) {
  const prefs = createPrefs(memoryStorage());
  const sent: { title: string; body?: string }[] = [];
  const send = vi.fn((o: { title: string; body?: string }) => {
    sent.push(o);
  });
  const isPermissionGranted = vi.fn(async () => opts.granted ?? true);
  const requestPermission = vi.fn(async () => opts.permission ?? "granted");
  const notifier = createNotifier({ prefs, send, isPermissionGranted, requestPermission });
  return { prefs, sent, send, isPermissionGranted, requestPermission, notifier };
}

describe("notifier", () => {
  it("notificationsAllowed follows permission granted, requesting once", async () => {
    const h = harness({ granted: false, permission: "denied" });
    expect(h.notifier.notificationsAllowed()).toBe(false);
    await h.notifier.start();
    expect(h.requestPermission).toHaveBeenCalledTimes(1);
    expect(h.notifier.notificationsAllowed()).toBe(false);
    await h.notifier.start();
    expect(h.requestPermission).toHaveBeenCalledTimes(1);
    expect(h.isPermissionGranted).toHaveBeenCalledTimes(1);
  });

  it("requests permission when not yet granted and allows when granted", async () => {
    const h = harness({ granted: false, permission: "granted" });
    await h.notifier.start();
    expect(h.requestPermission).toHaveBeenCalledTimes(1);
    expect(h.notifier.notificationsAllowed()).toBe(true);
  });

  it("does not request when permission is already granted", async () => {
    const h = harness({ granted: true });
    await h.notifier.start();
    expect(h.requestPermission).not.toHaveBeenCalled();
    expect(h.notifier.notificationsAllowed()).toBe(true);
  });

  it("say sends title and body only once started and allowed", async () => {
    const h = harness();
    h.notifier.say("Switched account", "Signed in.");
    expect(h.sent).toEqual([]);
    await h.notifier.start();
    h.notifier.say("Switched account", "Signed in.");
    expect(h.sent).toEqual([{ title: "Switched account", body: "Signed in." }]);
  });

  it("does not send when notifications are not allowed", async () => {
    const h = harness({ granted: false, permission: "denied" });
    await h.notifier.start();
    h.notifier.say("T", "B");
    expect(h.sent).toEqual([]);
  });

  it("notifies paused sessions once, persists the ids, and forgets sessions that resume", async () => {
    const h = harness();
    await h.notifier.start();
    h.notifier.update(pausedStatus(["p1", "p2"]));
    expect(h.sent.map((x) => x.body)).toEqual([
      '"Session p1" stopped on sam@example.com. Resets 4pm.',
      '"Session p2" stopped on sam@example.com. Resets 4pm.',
    ]);
    expect(h.prefs.getNotifiedPausedSessions().sort()).toEqual(["p1", "p2"]);

    h.notifier.update(pausedStatus(["p1", "p2"]));
    expect(h.sent.length).toBe(2);

    // p2 resumes; a new p3 is notified.
    h.notifier.update(pausedStatus(["p1", "p3"]));
    expect(h.sent.length).toBe(3);
    expect(h.prefs.getNotifiedPausedSessions().sort()).toEqual(["p1", "p3"]);

    // p2 stops again: it is new again.
    h.notifier.update(pausedStatus(["p1", "p2"]));
    expect(h.sent.length).toBe(4);
  });

  it("does not notify before start", () => {
    const h = harness();
    h.notifier.update(pausedStatus(["p1"]));
    expect(h.sent).toEqual([]);
    expect(h.prefs.getNotifiedPausedSessions()).toEqual([]);
  });

  it("usageWarning sends the warning body", async () => {
    const h = harness();
    await h.notifier.start();
    h.notifier.usageWarning({
      key: "k",
      title: "5-hour limit at 92%",
      body: "alex@example.com is at 92% of its 5-hour limit.",
      target: B,
    });
    expect(h.sent).toEqual([
      { title: "5-hour limit at 92%", body: "alex@example.com is at 92% of its 5-hour limit." },
    ]);
  });

  it("warnIfNearLimit warns once per 5-hour window key", async () => {
    const h = harness();
    await h.notifier.start();
    const st = status();
    const cache = {
      [A]: {
        limits: [
          { kind: "session", percent: 93, resetsAt: 1794136800, label: null },
          { kind: "weekly_all", percent: 20, resetsAt: null, label: null },
        ],
        readAt: 100,
        error: null,
      },
    };
    h.notifier.warnIfNearLimit(st, cache, true);
    expect(h.sent.length).toBe(1);
    expect(h.prefs.getUsageWarningsSent()).toEqual([`${A}|1794136800`]);

    h.notifier.warnIfNearLimit(st, cache, true);
    expect(h.sent.length).toBe(1);

    // Disabled setting or live usage off sends nothing.
    h.notifier.warnIfNearLimit(st, cache, false);
    expect(h.sent.length).toBe(1);
  });

  it("warnIfNearLimit does not warn without permission but still records the key", async () => {
    const h = harness({ granted: false, permission: "denied" });
    await h.notifier.start();
    const cache = {
      [A]: {
        limits: [{ kind: "session", percent: 95, resetsAt: null, label: null }],
        readAt: 1,
        error: null,
      },
    };
    h.notifier.warnIfNearLimit(status(), cache, true);
    expect(h.sent).toEqual([]);
    expect(h.prefs.getUsageWarningsSent()).toEqual([`${A}|unknown`]);
  });
});
