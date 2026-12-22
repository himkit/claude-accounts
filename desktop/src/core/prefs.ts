// Host-only preferences, kept in localStorage under the `claudeAccounts.` namespace.
// Everything in the engine's DEFAULTS (syncOnSwitch, autoSaveLogins, dailyBackup, backupKeep,
// showNameInMenuBar, hidden, order, pinned, owned, labels, liveUsage) goes through the engine
// only — never here.

import type { CachedUsage, LiveLimit, ShortcutKey } from "./types";

export const PREFIX = "claudeAccounts.";

export const PREFS_KEYS = {
  liveCache: PREFIX + "liveCache",
  usageWarning: PREFIX + "usageWarning",
  usageWarningsSent: PREFIX + "usageWarningsSent",
  successfulSwitches: PREFIX + "successfulSwitches",
  starRequestAnswered: PREFIX + "starRequestAnswered",
  lastSeenVersion: PREFIX + "lastSeenVersion",
  welcomeDone: PREFIX + "welcomeDone",
  shortcuts: PREFIX + "shortcuts",
  keepRunning: PREFIX + "keepRunning",
  notifiedPausedSessions: PREFIX + "notifiedPausedSessions",
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

function browserStorage(): StorageLike {
  try {
    // In a plain Node process (tests, scripts) there is no window; avoid touching localStorage.
    if (typeof (globalThis as { window?: unknown }).window === "undefined") return memoryStorage();
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (ls && typeof ls.getItem === "function") return ls;
  } catch {
    // Access to localStorage can throw (privacy mode, node); fall back to memory.
  }
  return memoryStorage();
}

export interface Prefs {
  getLiveCache(): Record<string, CachedUsage>;
  setLiveCache(cache: Record<string, CachedUsage>): void;

  getUsageWarning(): boolean;
  setUsageWarning(on: boolean): void;

  getUsageWarningsSent(): string[];
  setUsageWarningsSent(keys: string[]): void;
  addUsageWarningSent(key: string): void;

  getSuccessfulSwitches(): number;
  setSuccessfulSwitches(n: number): void;

  getStarRequestAnswered(): boolean;
  setStarRequestAnswered(v: boolean): void;

  getLastSeenVersion(): string | null;
  setLastSeenVersion(v: string): void;

  getWelcomeDone(): boolean;
  setWelcomeDone(v: boolean): void;

  getShortcuts(): Record<ShortcutKey, boolean>;
  setShortcuts(value: Partial<Record<ShortcutKey, boolean>>): void;
  setShortcut(key: ShortcutKey, on: boolean): void;

  /** Undefined when the user never chose; the store picks the platform default. */
  getKeepRunning(): boolean | undefined;
  setKeepRunning(on: boolean): void;

  getNotifiedPausedSessions(): string[];
  setNotifiedPausedSessions(ids: string[]): void;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseRaw(raw: string | null): unknown {
  if (raw == null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function cleanLimit(v: unknown): LiveLimit | null {
  if (!isRecord(v) || typeof v.kind !== "string" || typeof v.percent !== "number") return null;
  return {
    kind: v.kind,
    percent: v.percent,
    resetsAt: typeof v.resetsAt === "number" ? v.resetsAt : null,
    label: typeof v.label === "string" ? v.label : null,
  };
}

function cleanCacheEntry(v: unknown): CachedUsage | null {
  if (!isRecord(v) || !Array.isArray(v.limits)) return null;
  const limits: LiveLimit[] = [];
  for (const l of v.limits) {
    const c = cleanLimit(l);
    if (c) limits.push(c);
  }
  return {
    limits,
    readAt: typeof v.readAt === "number" ? v.readAt : 0,
    error: typeof v.error === "string" ? v.error : null,
  };
}

function cleanLiveCache(v: unknown): Record<string, CachedUsage> {
  const out: Record<string, CachedUsage> = {};
  if (!isRecord(v)) return out;
  for (const [id, entry] of Object.entries(v)) {
    const c = cleanCacheEntry(entry);
    if (c) out[id] = c;
  }
  return out;
}

export function createPrefs(storage: StorageLike = browserStorage()): Prefs {
  const getRaw = (key: string): string | null => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  const setRaw = (key: string, value: string): void => {
    try {
      storage.setItem(key, value);
    } catch {
      // Storage full or blocked: keep working with the in-memory state.
    }
  };
  const removeRaw = (key: string): void => {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
  };

  const getBool = (key: string, fallback: boolean): boolean => {
    const v = parseRaw(getRaw(key));
    return typeof v === "boolean" ? v : fallback;
  };
  const setBool = (key: string, v: boolean): void => setRaw(key, JSON.stringify(v));
  const getNumber = (key: string, fallback: number): number => {
    const v = parseRaw(getRaw(key));
    return typeof v === "number" && !Number.isNaN(v) ? v : fallback;
  };
  const getString = (key: string): string | null => {
    const v = parseRaw(getRaw(key));
    return typeof v === "string" ? v : null;
  };
  const getStrings = (key: string): string[] => {
    const v = parseRaw(getRaw(key));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  };

  const prefs: Prefs = {
    getLiveCache(): Record<string, CachedUsage> {
      return cleanLiveCache(parseRaw(getRaw(PREFS_KEYS.liveCache)));
    },
    setLiveCache(cache: Record<string, CachedUsage>): void {
      const clean = cleanLiveCache(cache);
      if (Object.keys(clean).length === 0) {
        removeRaw(PREFS_KEYS.liveCache);
        return;
      }
      setRaw(PREFS_KEYS.liveCache, JSON.stringify(clean));
    },

    getUsageWarning: () => getBool(PREFS_KEYS.usageWarning, true),
    setUsageWarning: (on) => setBool(PREFS_KEYS.usageWarning, on),

    getUsageWarningsSent: () => getStrings(PREFS_KEYS.usageWarningsSent),
    setUsageWarningsSent(keys: string[]): void {
      const out = [...new Set(keys)].sort().slice(-200);
      if (out.length === 0) removeRaw(PREFS_KEYS.usageWarningsSent);
      else setRaw(PREFS_KEYS.usageWarningsSent, JSON.stringify(out));
    },
    addUsageWarningSent(key: string): void {
      const merged = [...new Set([...getStrings(PREFS_KEYS.usageWarningsSent), key])].sort().slice(-200);
      setRaw(PREFS_KEYS.usageWarningsSent, JSON.stringify(merged));
    },

    getSuccessfulSwitches: () => getNumber(PREFS_KEYS.successfulSwitches, 0),
    setSuccessfulSwitches: (n) => setRaw(PREFS_KEYS.successfulSwitches, JSON.stringify(Math.max(0, Math.trunc(n)))),

    getStarRequestAnswered: () => getBool(PREFS_KEYS.starRequestAnswered, false),
    setStarRequestAnswered: (v) => setBool(PREFS_KEYS.starRequestAnswered, v),

    getLastSeenVersion: () => getString(PREFS_KEYS.lastSeenVersion),
    setLastSeenVersion: (v) => setRaw(PREFS_KEYS.lastSeenVersion, JSON.stringify(v)),

    getWelcomeDone: () => getBool(PREFS_KEYS.welcomeDone, false),
    setWelcomeDone: (v) => setBool(PREFS_KEYS.welcomeDone, v),

    getShortcuts(): Record<ShortcutKey, boolean> {
      const raw = parseRaw(getRaw(PREFS_KEYS.shortcuts));
      const o = isRecord(raw) ? raw : {};
      return {
        openPanel: typeof o.openPanel === "boolean" ? o.openPanel : true,
        nextAccount: typeof o.nextAccount === "boolean" ? o.nextAccount : true,
      };
    },
    setShortcuts(value: Partial<Record<ShortcutKey, boolean>>): void {
      const current = prefs.getShortcuts();
      const next: Record<ShortcutKey, boolean> = {
        openPanel: value.openPanel ?? current.openPanel,
        nextAccount: value.nextAccount ?? current.nextAccount,
      };
      setRaw(PREFS_KEYS.shortcuts, JSON.stringify(next));
    },
    setShortcut(key: ShortcutKey, on: boolean): void {
      prefs.setShortcuts({ [key]: on } as Partial<Record<ShortcutKey, boolean>>);
    },

    getKeepRunning(): boolean | undefined {
      const v = parseRaw(getRaw(PREFS_KEYS.keepRunning));
      return typeof v === "boolean" ? v : undefined;
    },
    setKeepRunning: (on) => setBool(PREFS_KEYS.keepRunning, on),

    getNotifiedPausedSessions: () => getStrings(PREFS_KEYS.notifiedPausedSessions),
    setNotifiedPausedSessions(ids: string[]): void {
      const out = ids.slice(-500);
      if (out.length === 0) removeRaw(PREFS_KEYS.notifiedPausedSessions);
      else setRaw(PREFS_KEYS.notifiedPausedSessions, JSON.stringify(out));
    },
  };
  return prefs;
}
