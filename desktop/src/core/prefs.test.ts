import { describe, expect, it } from "vitest";
import { createPrefs, memoryStorage, PREFS_KEYS } from "./prefs";
import type { CachedUsage } from "./types";

describe("prefs", () => {
  it("uses the claudeAccounts. namespace", () => {
    const storage = memoryStorage();
    const prefs = createPrefs(storage);
    prefs.setUsageWarning(false);
    prefs.setWelcomeDone(true);
    expect(storage.getItem("claudeAccounts.usageWarning")).toBe("false");
    expect(storage.getItem("claudeAccounts.welcomeDone")).toBe("true");
    expect(Object.values(PREFS_KEYS).every((k) => k.startsWith("claudeAccounts."))).toBe(true);
  });

  it("has the documented defaults", () => {
    const prefs = createPrefs(memoryStorage());
    expect(prefs.getUsageWarning()).toBe(true);
    expect(prefs.getKeepRunning()).toBeUndefined();
    expect(prefs.getShortcuts()).toEqual({ openPanel: true, nextAccount: true });
    expect(prefs.getSuccessfulSwitches()).toBe(0);
    expect(prefs.getStarRequestAnswered()).toBe(false);
    expect(prefs.getLastSeenVersion()).toBeNull();
    expect(prefs.getWelcomeDone()).toBe(false);
    expect(prefs.getLiveCache()).toEqual({});
    expect(prefs.getUsageWarningsSent()).toEqual([]);
    expect(prefs.getNotifiedPausedSessions()).toEqual([]);
  });

  it("round-trips every value", () => {
    const storage = memoryStorage();
    const prefs = createPrefs(storage);
    const cache: Record<string, CachedUsage> = {
      a: {
        limits: [{ kind: "session", percent: 42, resetsAt: 100, label: null }],
        readAt: 50,
        error: "http-403",
      },
    };
    prefs.setLiveCache(cache);
    prefs.setUsageWarning(false);
    prefs.setUsageWarningsSent(["k2", "k1"]);
    prefs.setSuccessfulSwitches(12);
    prefs.setStarRequestAnswered(true);
    prefs.setLastSeenVersion("1.3.0");
    prefs.setWelcomeDone(true);
    prefs.setShortcut("nextAccount", false);
    prefs.setKeepRunning(false);
    prefs.setNotifiedPausedSessions(["p1", "p2"]);

    const again = createPrefs(storage);
    expect(again.getLiveCache()).toEqual(cache);
    expect(again.getUsageWarning()).toBe(false);
    expect(again.getUsageWarningsSent()).toEqual(["k1", "k2"]);
    expect(again.getSuccessfulSwitches()).toBe(12);
    expect(again.getStarRequestAnswered()).toBe(true);
    expect(again.getLastSeenVersion()).toBe("1.3.0");
    expect(again.getWelcomeDone()).toBe(true);
    expect(again.getShortcuts()).toEqual({ openPanel: true, nextAccount: false });
    expect(again.getKeepRunning()).toBe(false);
    expect(again.getNotifiedPausedSessions()).toEqual(["p1", "p2"]);
  });

  it("keepRunning is undefined without a stored pref and boolean once stored", () => {
    const storage = memoryStorage();
    const prefs = createPrefs(storage);
    expect(prefs.getKeepRunning()).toBeUndefined();
    prefs.setKeepRunning(true);
    expect(createPrefs(storage).getKeepRunning()).toBe(true);
    prefs.setKeepRunning(false);
    expect(createPrefs(storage).getKeepRunning()).toBe(false);
  });

  it("round-trips through a real localStorage-like store", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    const prefs = createPrefs(storage);
    prefs.setSuccessfulSwitches(7);
    expect(createPrefs(storage).getSuccessfulSwitches()).toBe(7);
  });

  it("keeps only the last 200 warning keys, sorted", () => {
    const prefs = createPrefs(memoryStorage());
    for (let i = 0; i < 210; i++) prefs.addUsageWarningSent(`key-${String(i).padStart(3, "0")}`);
    const sent = prefs.getUsageWarningsSent();
    expect(sent.length).toBe(200);
    expect(sent[0]).toBe("key-010");
    expect(sent[sent.length - 1]).toBe("key-209");
    prefs.addUsageWarningSent("key-010");
    expect(prefs.getUsageWarningsSent().length).toBe(200);
  });

  it("live cache holds only limits, readAt and error (no cookies)", () => {
    const storage = memoryStorage();
    const prefs = createPrefs(storage);
    prefs.setLiveCache({
      a: {
        limits: [{ kind: "session", percent: 5, resetsAt: null, label: "Fable", extra: true } as never],
        readAt: 1,
        error: null,
      },
    });
    const raw = storage.getItem("claudeAccounts.liveCache")!;
    expect(raw).not.toContain("cookie");
    expect(raw).not.toContain("extra");
    const parsed = JSON.parse(raw) as { a: { limits: unknown[] } };
    expect(Object.keys(parsed.a).sort()).toEqual(["error", "limits", "readAt"]);
  });

  it("clears the live cache key when empty and tolerates bad stored data", () => {
    const storage = memoryStorage();
    const prefs = createPrefs(storage);
    prefs.setLiveCache({ a: { limits: [], readAt: 1, error: null } });
    expect(storage.getItem("claudeAccounts.liveCache")).not.toBeNull();
    prefs.setLiveCache({});
    expect(storage.getItem("claudeAccounts.liveCache")).toBeNull();
    storage.setItem("claudeAccounts.liveCache", "not json");
    expect(prefs.getLiveCache()).toEqual({});
    storage.setItem("claudeAccounts.usageWarning", "garbage");
    expect(prefs.getUsageWarning()).toBe(true);
  });

  it("tolerates partial shortcut storage", () => {
    const storage = memoryStorage();
    storage.setItem("claudeAccounts.shortcuts", JSON.stringify({ openPanel: false }));
    const prefs = createPrefs(storage);
    expect(prefs.getShortcuts()).toEqual({ openPanel: false, nextAccount: true });
    prefs.setShortcuts({ nextAccount: false });
    expect(prefs.getShortcuts()).toEqual({ openPanel: false, nextAccount: false });
  });

  it("keeps at most 500 notified paused session ids", () => {
    const prefs = createPrefs(memoryStorage());
    const ids = Array.from({ length: 510 }, (_, i) => `p${i}`);
    prefs.setNotifiedPausedSessions(ids);
    const saved = prefs.getNotifiedPausedSessions();
    expect(saved.length).toBe(500);
    expect(saved[0]).toBe("p10");
    expect(saved[499]).toBe("p509");
  });
});
