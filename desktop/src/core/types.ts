// The engine's JSON contract, mirrored from Sources/ClaudeAccountsCore/Model.swift.
// The engine (engine/claude-switch) prints these shapes on stdout; the app never changes
// files itself. Field names are the wire format: keep them identical to the Swift models.

export interface Account {
  id: string;
  name: string;
  sessions: number;
  lastUsed: number;
  savedLogin: boolean;
  savedAt: number;
  savedMode: string;
  current: boolean;
  hidden: boolean;
  owned: boolean;
  /** Last switch to this account (epoch seconds); null when never. */
  switchedAt: number | null;
  /** From the Claude Code sign-in data; null from an older engine. */
  details: AccountDetails | null;
  /** Newest usage-limit error of this account in the last 8 days; null when none. */
  limit: LimitHit | null;
  /** The claude CLI login of this account; absent from an older engine. */
  cli?: CliLogin;
}

/** The saved login of the claude CLI for one account. The tokens stay with the engine; this is only the state. */
export interface CliLogin {
  saved: boolean;
  savedAt: number;
  /** The claude CLI in a terminal uses this account now. */
  current: boolean;
}

/** A claude session in a terminal or an editor (`claude-switch cli sessions`). */
export interface CliSession {
  pid: number;
  /** Its folder, with ~ for the home folder; empty when unknown (always on Windows). */
  cwd: string;
  /** The app it runs in, for example "GNOME Terminal"; empty when unknown. */
  app: string;
}

/** The result of `claude-switch cli quit-sessions`. */
export interface CliQuitResult {
  ok: boolean;
  quit: CliSession[];
  stillRunning: CliSession[];
}

/** The two places that use an account, each with its own login. */
export type Place = "desktop" | "cli";

/** The account ID chosen for each place in the table, before the user confirms the switch. */
export type SwitchChoice = Partial<Record<Place, string>>;

export type SwitchStep = "quit" | "desktop" | "verify" | "cli";

/** The result of a switch in one place. */
export interface SwitchItem {
  place: Place;
  id: string;
  /** signin: the desktop app switched, but the saved login does not work any more. skipped: not tried. */
  state: "done" | "signin" | "failed" | "skipped";
  /** The engine's text for signin and failed. */
  message: string | null;
}

/** A confirmed switch: running, or its result until the user closes it. */
export type SwitchFlow =
  | { kind: "run"; steps: SwitchStep[]; at: number; choice: SwitchChoice }
  | {
      kind: "done";
      items: SwitchItem[];
      notes: string[];
      /** The claude sessions that quit for this switch, so the user can open them again. */
      quit: CliSession[];
      /** What each place used before, for Switch back. */
      before: SwitchChoice;
    };

/** The sign-in sheet. */
export interface SignInFlow {
  place: Place;
  /** The account to sign in to; null for a new one. */
  id: string | null;
  /** The account `place` used when the sheet opened, for "go back". */
  before: string | null;
  phase: "ready" | "saving" | "waiting" | "saved" | "failed";
  savedId: string | null;
  message: string | null;
  /** The claude sessions that quit for this sign-in, so the user can open them again. */
  quit: CliSession[];
}

/** What the Claude Code sign-in data says about an account. Each field may be null. */
export interface AccountDetails {
  email: string | null;
  displayName: string | null;
  plan: string | null;
  orgName: string | null;
}

export interface LimitHit {
  /** "5h", "week", or null when the error text names no known window. */
  window: string | null;
  hitAt: number;
  resets: string;
  /** When the limit resets (epoch seconds), or null when the reset text could not be read. */
  resetsAt: number | null;
}

/** A session whose last turn ended on a usage-limit error. */
export interface PausedSession {
  id: string;
  title: string;
  account: string;
  cwd: string;
  message: string;
  resets: string;
  resetsAt: number | null;
  stoppedAt: string;
}

export interface EngineSettings {
  syncOnSwitch: boolean;
  syncConfirmed: boolean;
  autoSaveLogins: boolean;
  dailyBackup: boolean;
  backupKeep: number;
  showNameInMenuBar: boolean;
  hidden: string[];
  /** Account IDs in the order the user chose. Accounts not in the list go last. */
  order: string[];
  /** Account IDs pinned to the top of the list. */
  pinned: string[];
  /** Show live usage from claude.ai (docs/usage-live.md). Null from an older engine. */
  liveUsage: boolean | null;
  /** A switch of the desktop app switches the claude CLI too; absent from an older engine. */
  cliOnSwitch?: boolean;
}

export interface LiveLimit {
  /** session, weekly_all, weekly_scoped, or a kind this app does not know yet. */
  kind: string;
  percent: number;
  resetsAt: number | null;
  /** The model name of a scoped limit, for example "Fable". */
  label: string | null;
}

/** Live usage of one account, from the claude.ai usage request. */
export interface LiveAccountUsage {
  ok: boolean;
  limits: LiveLimit[];
  /** decrypt, no-login, network, http-<code>, not-json; null when ok. */
  error: string | null;
}

/** Output of `claude-switch usage-cookies`. Secret: keep it in memory only. */
export interface LiveCookiesResult {
  accounts: Record<string, LiveCookies>;
}

export interface LiveCookies {
  ok: boolean;
  org: string | null;
  cookie: string | null;
  /** decrypt or no-login; null when ok. */
  error: string | null;
}

/** How full a usage bar is: the bar color. */
export type UsageLevel = "normal" | "high" | "critical";

/** One usage bar in the list, for example "5h 42%". */
export interface UsageBar {
  label: string;
  percent: number;
  /** When the limit resets, for example "4:50 PM" or "Mon 8:30 PM"; null when unknown or past. */
  resetText: string | null;
}

/** What the list shows for live usage under one account. */
export type LiveRowState =
  | { kind: "bars"; bars: UsageBar[]; lastRead: string | null; reason: string | null }
  | { kind: "unavailable"; reason: string };

/** The last good live usage of one account, kept between reads and launches. No cookie in it. */
export interface CachedUsage {
  limits: LiveLimit[];
  /** When `limits` was read (epoch seconds); 0 when never. */
  readAt: number;
  /** The newest read's error type, when it failed; null when the newest read was good. */
  error: string | null;
}

/** A warning that the active account is near its 5-hour limit (90% or more). */
export interface UsageWarning {
  /** The account and its 5-hour window: one warning for each key. */
  key: string;
  title: string;
  body: string;
  /** The "mine" account with the most free capacity, or null when none has free capacity. */
  target: string | null;
}

/** Output of `claude-switch sync --dry-run` and `sync`. */
export interface SyncResult {
  changes: number;
  accounts: Record<string, number>;
  skipped: string[];
  dryRun: boolean;
}

/** Output of `claude-switch update-check <version>`. */
export interface UpdateInfo {
  available: boolean;
  latest: string | null;
  url: string | null;
  error: string | null;
}

/** One entry of `claude-switch backups`. */
export interface BackupInfo {
  name: string;
  /** "daily", "pre-restore" (the undo of a restore) or "removed" (the sessions of a removed account). */
  kind: string | null;
  /** Time to show, for example "2026-11-08 12:34". */
  time: string | null;
  /** First 8 characters of the removed account (kind "removed"). */
  account: string | null;
  sessions: number;
  modified: number;
}

/** Output of `claude-switch status`. */
export interface Status {
  current: string;
  signedIn: boolean;
  claudeRunning: boolean;
  claudeVersion: string;
  versionTested: boolean;
  layoutProblems: string[];
  pendingRecovery: boolean;
  /** A switch runs now in another engine process (the lock is held); absent from older engines. */
  switchRunning?: boolean;
  /** Folders the engine uses (newer engines); shown in Settings and in the uninstall text. */
  paths?: { app: string; base: string; backups: string };
  /** The account the claude CLI uses now ("" when signed out); absent from an older engine. */
  cliCurrent?: string;
  /** claude runs in a terminal now: a CLI switch must quit it first. */
  cliRunning?: boolean;
  /** The engine can switch CLI logins on this computer (false in an engine with them turned off). */
  cliSupported?: boolean;
  /** Where saved CLI logins are kept: "keychain" (macOS), "file" (Linux, mode 600), "dpapi" (Windows). */
  cliStore?: string;
  settings: EngineSettings;
  accounts: Account[];
  paused: PausedSession[];
}

export type BannerKind = "error" | "warning" | "success" | "info";
export interface Banner {
  kind: BannerKind;
  text: string;
}

export type SettingsTab = "general" | "accounts" | "sync" | "backups" | "advanced" | "about";
export type ShortcutKey = "openPanel" | "nextAccount";

/** Result of one engine run: exit 0 with stdout, or the error message from stderr. */
export interface EngineResult {
  ok: boolean;
  /** stdout on success; the error message (without "ERROR: ") on failure. */
  output: string;
}
