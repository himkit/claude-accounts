// Pure rules ported from Sources/ClaudeAccountsCore/Logic.swift and Model.swift
// (LiveSchedule, LiveUsageCache). Text already in format.ts / copy.ts is imported, not duplicated.
// Every function takes `now` (epoch seconds); time text takes an optional IANA `timeZone`.

import {
  accountTitle,
  liveUsageReason,
  relative,
  resetTime,
  shortTitle,
  usageBarLabel,
  windowName,
} from "./format";
import type { Place, SwitchChoice } from "./flow";
import type {
  Account,
  CachedUsage,
  CliSession,
  LiveAccountUsage,
  LiveLimit,
  LiveRowState,
  PausedSession,
  Status,
  UsageBar,
  UsageWarning,
} from "./types";

export function liveUsageOn(s: Status): boolean {
  return s.settings.liveUsage === true;
}

export function currentAccount(s: Status): Account | null {
  return s.accounts.find((a) => a.current) ?? null;
}

export function account(s: Status, id: string): Account | null {
  return s.accounts.find((a) => a.id === id) ?? null;
}

/** Accounts to list. An account in use, by the desktop app or the CLI, always shows, even when hidden. */
export function visibleAccounts(s: Status, showHidden: boolean): Account[] {
  return s.accounts.filter((a) => showHidden || !a.hidden || a.current || cliCurrent(a));
}

/**
 * Accounts in panel order: pinned accounts first, then the saved order, then accounts not in the
 * saved order (new ones) in engine order. The panel, Settings and the next-account shortcut all
 * use this order.
 */
export function panelOrder(s: Status, showHidden: boolean): Account[] {
  const rank = new Map<string, number>();
  s.settings.order.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  const pinned = new Set(s.settings.pinned);
  const keyed = visibleAccounts(s, showHidden).map((a, offset) => ({
    a,
    key: [pinned.has(a.id) ? 0 : 1, rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER, offset] as const,
  }));
  keyed.sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2]);
  return keyed.map((k) => k.a);
}

/** The `index` that moves `id` one row up (-1) or down (1) with `orderAfterMove`, or null at the end of the list.
 * An index is a gap between rows, as in a drag: one row down is the gap after the next row. */
export function moveTarget(ids: string[], id: string, dir: -1 | 1): number | null {
  const i = ids.indexOf(id);
  if (i < 0 || i + dir < 0 || i + dir >= ids.length) return null;
  return dir === 1 ? i + 2 : i - 1;
}

/** The full saved order after a drag in Settings: `ids` move to `index` of the panel order with hidden accounts shown. */
export function orderAfterMove(s: Status, ids: string[], index: number): string[] {
  const all = panelOrder(s, true).map((a) => a.id);
  const movingSet = new Set(ids);
  const moving = all.filter((id) => movingSet.has(id));
  const clamped = Math.max(0, Math.min(index, all.length));
  const before = all.slice(0, clamped).filter((id) => movingSet.has(id)).length;
  const rest = all.filter((id) => !movingSet.has(id));
  const at = Math.max(0, Math.min(index - before, rest.length));
  rest.splice(at, 0, ...moving);
  return rest;
}

/**
 * The account the next-account shortcut switches to: the first account after the current one in
 * panel order that is mine and has a saved login. Wraps from the last account to the first.
 * Null when no other account fits.
 */
export function nextAccount(s: Status, showHidden: boolean): Account | null {
  const list = panelOrder(s, showHidden);
  const found = list.findIndex((a) => a.current);
  const start = found === -1 ? 0 : found + 1;
  const order = [...list.slice(start), ...list.slice(0, start)];
  return order.find((a) => !a.current && a.owned && a.savedLogin) ?? null;
}

export function isPinned(s: Status, id: string): boolean {
  return s.settings.pinned.includes(id);
}

export function hiddenCount(s: Status): number {
  return s.accounts.filter((a) => a.hidden && !a.current && !cliCurrent(a)).length;
}

/** Text next to the menu bar icon, or "" when the setting is off. */
export function menuBarTitle(s: Status): string {
  if (!s.settings.showNameInMenuBar) return "";
  const c = currentAccount(s);
  return c ? shortTitle(c) : "";
}

/** Warning when the active account has few sessions and another account has many. */
export function wrongAccountHint(s: Status): string | null {
  const cur = currentAccount(s);
  let top: Account | null = null;
  for (const a of s.accounts) {
    if (!top || a.sessions > top.sessions) top = a;
  }
  if (!cur || !top || top.id === cur.id || !(cur.sessions < 10) || !(top.sessions > 50)) return null;
  return `This account has only ${cur.sessions} sessions. Your ${top.sessions} sessions are in ${accountTitle(top)}.`;
}

export function ownedAccounts(s: Status): Account[] {
  return s.accounts.filter((a) => a.owned);
}

/** The days of backups to keep, in the range Settings allows. */
export function clampBackupKeep(days: number): number {
  return Math.max(1, Math.min(60, Math.round(days)));
}

/**
 * Engine arguments for the debug report. The app adds the settings only it knows
 * (the keyboard shortcuts), as on/off, and its own version.
 * `liveUsage` adds each account's live usage state: "ok", or the newest error type.
 * Never a percent or a cookie: the report is for a GitHub issue.
 */
export function reportArguments(
  appSettings: [string, boolean][],
  liveUsage: Record<string, CachedUsage> = {},
  appVersion?: string,
): string[] {
  const args = ["report"];
  for (const [key, on] of appSettings) args.push("--app-setting", `${key}=${on ? "on" : "off"}`);
  for (const id of Object.keys(liveUsage).sort()) {
    args.push("--live-usage", `${id}=${liveUsage[id].error ?? "ok"}`);
  }
  if (appVersion) args.push("--app-version", appVersion);
  return args;
}

/** Paused sessions that have not been notified yet. */
export function pausedToNotify(s: Status, alreadyNotified: Iterable<string>): PausedSession[] {
  const known = alreadyNotified instanceof Set ? alreadyNotified : new Set(alreadyNotified);
  return s.paused.filter((p) => !known.has(p.id));
}

/** Accounts a notification can offer to switch to: mine, with a saved login, not current. */
export function switchTargets(s: Status, limit = 3): Account[] {
  if (limit <= 0) return [];
  return s.accounts.filter((a) => !a.current && a.savedLogin && a.owned).slice(0, limit);
}

/**
 * Grey line under an account that hit its limit, for example "Weekly limit resets Mon 8:30 PM".
 * It uses the latest future reset of the account's last limit hit and its paused sessions;
 * the window is named when the last limit hit gives that time. Null when no reset is in the future.
 */
export function resetLine(s: Status, accountID: string, now: number, timeZone?: string): string | null {
  const limit = account(s, accountID)?.limit ?? null;
  const resets: number[] = [];
  for (const p of s.paused) {
    if (p.account === accountID && p.resetsAt != null) resets.push(p.resetsAt);
  }
  if (limit?.resetsAt != null) resets.push(limit.resetsAt);
  const future = resets.filter((t) => t > now);
  if (future.length === 0) return null;
  const next = Math.max(...future);
  const name = limit && limit.resetsAt === next && limit.window != null ? `${windowName(limit.window)} limit` : "Limit";
  return `${name} resets ${resetTime(next, now, timeZone)}`;
}

/**
 * Live usage under an account: a bar for each limit (5h, Week, then scoped and new kinds), or
 * why it is unavailable. Null when the setting is off or the account was not asked (no login).
 */
export function liveState(
  s: Status,
  accountID: string,
  cache: Record<string, CachedUsage>,
  now: number,
  timeZone?: string,
): LiveRowState | null {
  if (!liveUsageOn(s)) return null;
  const c = cache[accountID];
  if (!c) return null;
  if (c.limits.length === 0) {
    return {
      kind: "unavailable",
      reason: c.error != null ? liveUsageReason(c.error) : "claude.ai sent no usage for this account.",
    };
  }
  const first = ["session", "weekly_all"];
  const ordered: LiveLimit[] = [];
  for (const kind of first) {
    const l = c.limits.find((x) => x.kind === kind);
    if (l) ordered.push(l);
  }
  for (const l of c.limits) {
    if (!first.includes(l.kind)) ordered.push(l);
  }
  const bars: UsageBar[] = ordered.map((l) => ({
    label: usageBarLabel(l.kind, l.label),
    percent: l.percent,
    resetText: l.resetsAt != null && l.resetsAt > now ? resetTime(l.resetsAt, now, timeZone) : null,
  }));
  if (c.error == null) return { kind: "bars", bars, lastRead: null, reason: null };
  return {
    kind: "bars",
    bars,
    lastRead: `Last read ${relative(c.readAt, now)}`,
    reason: liveUsageReason(c.error),
  };
}

/**
 * The warning when the active account reaches 90% of its 5-hour limit, or null. It uses fresh
 * values only (a failed newest read can be out of date), and comes once for each 5-hour window:
 * `alreadyWarned` has the keys of the warnings already sent. It names the "mine" account with a
 * saved login and the most free capacity: under 90% of both its 5-hour and weekly limits.
 */
export function usageWarning(
  s: Status,
  cache: Record<string, CachedUsage>,
  enabled: boolean,
  alreadyWarned: Iterable<string>,
): UsageWarning | null {
  if (!enabled || !liveUsageOn(s)) return null;
  const cur = currentAccount(s);
  if (!cur) return null;
  const c = cache[cur.id];
  if (!c || c.error != null) return null;
  const five = c.limits.find((l) => l.kind === "session");
  if (!five || !(five.percent >= 90)) return null;
  const key = `${cur.id}|${five.resetsAt != null ? String(Math.trunc(five.resetsAt)) : "unknown"}`;
  const warned = alreadyWarned instanceof Set ? alreadyWarned : new Set(alreadyWarned);
  if (warned.has(key)) return null;

  const percent = (u: CachedUsage | undefined, kind: string): number | undefined =>
    u?.limits.find((l) => l.kind === kind)?.percent;
  let free: { a: Account; f: number; w: number } | null = null;
  const less = (x: { a: Account; f: number; w: number }, y: { a: Account; f: number; w: number }): boolean => {
    if (x.f !== y.f) return x.f < y.f;
    if (x.w !== y.w) return x.w < y.w;
    return accountTitle(x.a) < accountTitle(y.a);
  };
  for (const a of s.accounts) {
    if (!(a.owned && !a.current && a.savedLogin)) continue;
    const f = percent(cache[a.id], "session");
    if (f == null || !(f < 90)) continue;
    const w = percent(cache[a.id], "weekly_all") ?? 0;
    if (!(w < 90)) continue;
    const cand = { a, f, w };
    if (!free || less(cand, free)) free = cand;
  }

  const pct = (p: number) => `${Math.round(p)}%`;
  const first = `${accountTitle(cur)} is at ${pct(five.percent)} of its 5-hour limit.`;
  const body = free
    ? `${first} ${accountTitle(free.a)} has the most free capacity: 5h ${pct(free.f)}, week ${pct(free.w)}.`
    : `${first} No other account of yours has free capacity now.`;
  return {
    key,
    title: `5-hour limit at ${pct(five.percent)}`,
    body,
    target: free ? free.a.id : null,
  };
}

/** Sessions that are paused now but were not paused in `previous`. */
export function newlyPaused(s: Status, previous: Status | null): PausedSession[] {
  const old = new Set(previous ? previous.paused.map((p) => p.id) : []);
  return s.paused.filter((p) => !old.has(p.id));
}

/**
 * When live usage is read again: every 10 minutes, and when the panel opens if the last read
 * is 2 minutes old or more. Never more often than every 2 minutes.
 */
export const LiveSchedule = {
  minimum: 120,
  interval: 600,
  due(lastAttempt: number | null | undefined, now: number, panelOpened: boolean): boolean {
    if (lastAttempt == null) return true;
    return now - lastAttempt >= (panelOpened ? LiveSchedule.minimum : LiveSchedule.interval);
  },
};

export const LiveUsageCache = {
  /**
   * The cache after a read: a good read replaces the value; a failed read keeps the last good
   * value and notes the error. Accounts the read did not ask (no login any more) are dropped.
   */
  merge(
    old: Record<string, CachedUsage>,
    fresh: Record<string, LiveAccountUsage>,
    now: number,
  ): Record<string, CachedUsage> {
    const out: Record<string, CachedUsage> = {};
    for (const [id, u] of Object.entries(fresh)) {
      if (u.ok) {
        out[id] = {
          limits: u.limits.map((l) => ({
            kind: l.kind,
            percent: l.percent,
            resetsAt: l.resetsAt ?? null,
            label: l.label ?? null,
          })),
          readAt: now,
          error: null,
        };
      } else {
        out[id] = {
          limits: old[id]?.limits ?? [],
          readAt: old[id]?.readAt ?? 0,
          error: u.error ?? "network",
        };
      }
    }
    return out;
  },
};

/** Highest live usage percent of one account, null when it has no bars. */
export function maxUsage(
  s: Status,
  a: Account,
  cache: Record<string, CachedUsage>,
  now: number,
  timeZone?: string,
): number | null {
  const state = liveState(s, a.id, cache, now, timeZone);
  if (state?.kind === "bars" && state.bars.length > 0) {
    return Math.max(...state.bars.map((b) => b.percent));
  }
  return null;
}

/** A better account for a place: `from` is at 90% of a limit or stopped on it, `to` has the most room. */
export interface Suggestion {
  place: Place;
  from: Account;
  to: Account;
  /** The highest limit of `to`, in percent; null when live usage is off or was not read. */
  used: number | null;
}

/** The desktop app first, then the CLI. Only visible accounts with a saved login for that place: the one with
 * the lowest usage under 70%, or, without a reading, one that is on no limit the app knows of. */
export function suggestion(
  s: Status,
  showHidden: boolean,
  cache: Record<string, CachedUsage>,
  now: number,
): Suggestion | null {
  const stopped = new Set(s.paused.filter((p) => p.resetsAt === null || p.resetsAt > now).map((p) => p.account));
  const places: Place[] = cliSupported(s) ? ["desktop", "cli"] : ["desktop"];
  for (const place of places) {
    const from = account(s, inUse(s)[place] ?? "");
    if (!from || !((maxUsage(s, from, cache, now) ?? 0) >= 90 || stopped.has(from.id))) continue;
    let best: Suggestion | null = null;
    for (const to of visibleAccounts(s, showHidden)) {
      const used = maxUsage(s, to, cache, now);
      const limited = stopped.has(to.id) || (to.limit?.resetsAt ?? 0) > now;
      if (to.id === from.id || !hasLogin(to, place) || (used === null ? limited : used >= 70 || stopped.has(to.id))) continue;
      if (!best || (used !== null && used < (best.used ?? 100))) best = { place, from, to, used };
    }
    if (best) return best;
  }
  return null;
}

export { accountTitle };

// ---------- the claude CLI (Model.swift CliSession) ----------

/** The claude CLI uses `a` now. */
export function cliCurrent(a: Account): boolean {
  return a.cli?.current ?? false;
}

/** A CLI login is saved for `a`. */
export function cliSaved(a: Account): boolean {
  return a.cli?.saved ?? false;
}

/** The engine can switch CLI logins. An older engine (no cliSupported) could not off macOS, and the
 * desktop app always runs the engine it ships with, so absent means no. */
export function cliSupported(s: Status): boolean {
  return s.cliSupported === true;
}

/** The account each place uses now; a place that is signed out is missing. */
export function inUse(s: Status): SwitchChoice {
  const desktop = currentAccount(s)?.id;
  const cli = cliSupported(s) ? s.accounts.find(cliCurrent)?.id : undefined;
  return { ...(desktop ? { desktop } : {}), ...(cli ? { cli } : {}) };
}

/** A login of `a` is saved for `place`. */
export function hasLogin(a: Account, place: Place): boolean {
  return place === "desktop" ? a.savedLogin : cliSaved(a);
}

/** The user chose an account for a place and has not confirmed it yet. */
export function hasChoice(c: SwitchChoice): boolean {
  return c.desktop !== undefined || c.cli !== undefined;
}

/** One line of the quit list: "~/code/web · GNOME Terminal". Without a folder (Windows), the process ID tells
 * two sessions in one terminal app apart. */
export function sessionLine(x: CliSession): string {
  return [x.cwd === "" ? `Process ${x.pid}` : x.cwd, x.app].filter((p) => p !== "").join(" · ");
}

function shellQuote(v: string): string {
  return "'" + v.replace(/'/g, "'\\''") + "'";
}

/** The command that opens a quit session's conversation again, in its folder. */
export function resumeCommand(x: CliSession): string {
  // A control character in a folder name could end the paste in a terminal and run the rest.
  if (x.cwd === "" || /[\u0000-\u001f\u007f-\u009f]/.test(x.cwd)) return "claude --continue";
  const plain = /^[A-Za-z0-9_./~+-]+$/.test(x.cwd);
  const path = plain ? x.cwd : x.cwd.startsWith("~/") ? "~/" + shellQuote(x.cwd.slice(2)) : shellQuote(x.cwd);
  return `cd ${path} && claude --continue`;
}

/** The commands to open quit sessions again: one for each folder. */
export function resumeCommands(sessions: CliSession[]): string[] {
  return [...new Set(sessions.map(resumeCommand))];
}
