// Tolerant runtime parsers at the IPC boundary (engine JSON on stdout).
// Required fields are validated, optional fields are defaulted, unknown fields are dropped,
// and null is tolerated where the engine prints null.

import type {
  Account,
  AccountDetails,
  BackupInfo,
  CliLogin,
  CliQuitResult,
  CliSession,
  EngineSettings,
  LimitHit,
  LiveLimit,
  PausedSession,
  Status,
  SyncResult,
  UpdateInfo,
} from "./types";

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Parse engine stdout as a JSON object, or return {} (like EngineResult.json in Swift). */
export function engineJson(output: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(output);
    return isRecord(v) ? v : {};
  } catch {
    return {};
  }
}

function asInput(input: unknown, what: string): Record<string, unknown> {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch (e) {
      throw new Error(`Cannot read the engine output (${what}): ${errorMessage(e)}`);
    }
  }
  if (!isRecord(input)) throw new Error(`Cannot read the engine output (${what}): not an object`);
  return input;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function reqString(o: Record<string, unknown>, key: string, what: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new Error(`Cannot read the engine output (${what}.${key}): expected text`);
  return v;
}

function reqNumber(o: Record<string, unknown>, key: string, what: string): number {
  const v = o[key];
  if (typeof v !== "number" || Number.isNaN(v)) throw new Error(`Cannot read the engine output (${what}.${key}): expected a number`);
  return v;
}

function reqBool(o: Record<string, unknown>, key: string, what: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") throw new Error(`Cannot read the engine output (${what}.${key}): expected true or false`);
  return v;
}

function reqArray(o: Record<string, unknown>, key: string, what: string): unknown[] {
  const v = o[key];
  if (!Array.isArray(v)) throw new Error(`Cannot read the engine output (${what}.${key}): expected a list`);
  return v;
}

function optString(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function optNumber(v: unknown): number | null {
  return typeof v === "number" && !Number.isNaN(v) ? v : null;
}

function numOr(v: unknown, fallback: number): number {
  return typeof v === "number" && !Number.isNaN(v) ? v : fallback;
}

function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function stringOr(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

function stringsOr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function parseDetails(v: unknown): AccountDetails | null {
  if (!isRecord(v)) return null;
  return {
    email: optString(v.email),
    displayName: optString(v.displayName),
    plan: optString(v.plan),
    orgName: optString(v.orgName),
  };
}

function parseLimit(v: unknown): LimitHit | null {
  if (!isRecord(v)) return null;
  return {
    window: optString(v.window),
    hitAt: numOr(v.hitAt, 0),
    resets: stringOr(v.resets, ""),
    resetsAt: optNumber(v.resetsAt),
  };
}

function parseAccount(v: unknown, index: number): Account {
  if (!isRecord(v)) throw new Error(`Cannot read the engine output (status.accounts[${index}]): not an object`);
  const what = `status.accounts[${index}]`;
  return {
    id: reqString(v, "id", what),
    name: reqString(v, "name", what),
    sessions: reqNumber(v, "sessions", what),
    lastUsed: reqNumber(v, "lastUsed", what),
    savedLogin: reqBool(v, "savedLogin", what),
    savedAt: reqNumber(v, "savedAt", what),
    savedMode: reqString(v, "savedMode", what),
    current: reqBool(v, "current", what),
    hidden: reqBool(v, "hidden", what),
    owned: reqBool(v, "owned", what),
    switchedAt: optNumber(v.switchedAt),
    details: parseDetails(v.details),
    limit: parseLimit(v.limit),
    ...(isRecord(v.cli) ? { cli: parseCliLogin(v.cli) } : {}),
  };
}

function parseCliLogin(v: Record<string, unknown>): CliLogin {
  return { saved: boolOr(v.saved, false), savedAt: numOr(v.savedAt, 0), current: boolOr(v.current, false) };
}

function parseCliSession(v: unknown): CliSession | null {
  if (!isRecord(v)) return null;
  return { pid: numOr(v.pid, 0), cwd: stringOr(v.cwd, ""), app: stringOr(v.app, "") };
}

function cliSessionList(v: unknown): CliSession[] {
  return Array.isArray(v) ? v.map(parseCliSession).filter((x): x is CliSession => x !== null) : [];
}

/** Output of `claude-switch cli sessions`. */
export function parseCliSessions(input: unknown): CliSession[] {
  return cliSessionList(asInput(input, "cli sessions").sessions);
}

/** Output of `claude-switch cli quit-sessions`. */
export function parseCliQuit(input: unknown): CliQuitResult {
  const o = asInput(input, "cli quit-sessions");
  return { ok: reqBool(o, "ok", "cli quit-sessions"), quit: cliSessionList(o.quit), stillRunning: cliSessionList(o.stillRunning) };
}

function parseSettings(v: unknown): EngineSettings {
  const o = isRecord(v) ? v : {};
  return {
    syncOnSwitch: boolOr(o.syncOnSwitch, false),
    syncConfirmed: boolOr(o.syncConfirmed, false),
    autoSaveLogins: boolOr(o.autoSaveLogins, true),
    dailyBackup: boolOr(o.dailyBackup, true),
    backupKeep: numOr(o.backupKeep, 7),
    showNameInMenuBar: boolOr(o.showNameInMenuBar, true),
    hidden: stringsOr(o.hidden),
    order: stringsOr(o.order),
    pinned: stringsOr(o.pinned),
    liveUsage: typeof o.liveUsage === "boolean" ? o.liveUsage : null,
    ...(typeof o.cliOnSwitch === "boolean" ? { cliOnSwitch: o.cliOnSwitch } : {}),
  };
}

function parsePaused(v: unknown, index: number): PausedSession {
  if (!isRecord(v)) throw new Error(`Cannot read the engine output (status.paused[${index}]): not an object`);
  const what = `status.paused[${index}]`;
  return {
    id: reqString(v, "id", what),
    title: reqString(v, "title", what),
    account: reqString(v, "account", what),
    cwd: stringOr(v.cwd, ""),
    message: stringOr(v.message, ""),
    resets: stringOr(v.resets, ""),
    resetsAt: optNumber(v.resetsAt),
    stoppedAt: stringOr(v.stoppedAt, ""),
  };
}

function parsePaths(v: unknown): Status["paths"] {
  if (!isRecord(v)) return undefined;
  const app = optString(v.app);
  const base = optString(v.base);
  const backups = optString(v.backups);
  if (app == null || base == null || backups == null) return undefined;
  return { app, base, backups };
}

export function parseStatus(input: unknown): Status {
  const o = asInput(input, "status");
  const what = "status";
  const settings = o.settings;
  if (!isRecord(settings)) throw new Error("Cannot read the engine output (status.settings): expected an object");
  const accounts = reqArray(o, "accounts", what).map((a, i) => parseAccount(a, i));
  const paused = reqArray(o, "paused", what).map((p, i) => parsePaused(p, i));
  const status: Status = {
    current: reqString(o, "current", what),
    signedIn: reqBool(o, "signedIn", what),
    claudeRunning: reqBool(o, "claudeRunning", what),
    claudeVersion: reqString(o, "claudeVersion", what),
    versionTested: reqBool(o, "versionTested", what),
    layoutProblems: stringsOr(reqArray(o, "layoutProblems", what)),
    pendingRecovery: reqBool(o, "pendingRecovery", what),
    settings: parseSettings(settings),
    accounts,
    paused,
  };
  if (typeof o.switchRunning === "boolean") status.switchRunning = o.switchRunning;
  const paths = parsePaths(o.paths);
  if (paths) status.paths = paths;
  if (typeof o.cliCurrent === "string") status.cliCurrent = o.cliCurrent;
  if (typeof o.cliRunning === "boolean") status.cliRunning = o.cliRunning;
  if (typeof o.cliSupported === "boolean") status.cliSupported = o.cliSupported;
  if (typeof o.cliStore === "string") status.cliStore = o.cliStore;
  return status;
}

export function parseSyncResult(input: unknown): SyncResult {
  const o = asInput(input, "sync");
  const what = "sync";
  const changes = reqNumber(o, "changes", what);
  const accounts: Record<string, number> = {};
  if (isRecord(o.accounts)) {
    for (const [id, n] of Object.entries(o.accounts)) {
      if (typeof n === "number" && !Number.isNaN(n)) accounts[id] = n;
    }
  }
  return {
    changes,
    accounts,
    skipped: stringsOr(o.skipped),
    dryRun: boolOr(o.dryRun, false),
  };
}

function parseLimitEntry(v: unknown): LiveLimit | null {
  if (!isRecord(v)) return null;
  if (typeof v.kind !== "string" || typeof v.percent !== "number" || Number.isNaN(v.percent)) return null;
  return {
    kind: v.kind,
    percent: v.percent,
    resetsAt: optNumber(v.resetsAt),
    label: optString(v.label),
  };
}

function parseBackup(v: unknown, index: number): BackupInfo {
  if (!isRecord(v)) throw new Error(`Cannot read the engine output (backups[${index}]): not an object`);
  return {
    name: reqString(v, "name", `backups[${index}]`),
    kind: optString(v.kind),
    time: optString(v.time),
    account: optString(v.account),
    sessions: numOr(v.sessions, 0),
    modified: numOr(v.modified, 0),
  };
}

/** Accepts the engine's `{"backups": [...]}` wrapper or a bare list. */
export function parseBackups(input: unknown): BackupInfo[] {
  let root: unknown = input;
  if (typeof root === "string") {
    try {
      root = JSON.parse(root);
    } catch (e) {
      throw new Error(`Cannot read the engine output (backups): ${errorMessage(e)}`);
    }
  }
  let list: unknown;
  if (Array.isArray(root)) list = root;
  else if (isRecord(root)) list = root.backups ?? [];
  else throw new Error("Cannot read the engine output (backups): expected a list");
  if (!Array.isArray(list)) throw new Error("Cannot read the engine output (backups): expected a list");
  return list.map((b, i) => parseBackup(b, i));
}

export function parseUpdateInfo(input: unknown): UpdateInfo {
  const o = asInput(input, "update-check");
  return {
    available: reqBool(o, "available", "update-check"),
    latest: optString(o.latest),
    url: optString(o.url),
    error: optString(o.error),
  };
}

export interface RecoverResult {
  ok: boolean;
  message: string | null;
  recovered: boolean;
  op: string | null;
  action: string | null;
  step: string | null;
  [key: string]: unknown;
}

export function parseRecover(input: unknown): RecoverResult {
  const o = asInput(input, "recover");
  return {
    ok: boolOr(o.ok, true),
    message: optString(o.message),
    recovered: boolOr(o.recovered, false),
    op: optString(o.op),
    action: optString(o.action),
    step: optString(o.step),
  };
}

/** Live usage from Rust: tolerant for one account record. */
export function parseLiveLimit(v: unknown): LiveLimit | null {
  return parseLimitEntry(v);
}

export { parseLimitEntry };
