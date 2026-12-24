// The one store the UI talks to. Mirrors Sources/ClaudeAccounts/Store.swift (the macOS app),
// minus two things the window app does differently: no menu bar panel, and no dialogs inside
// the store. The UI shows a confirmation (texts in core/copy.ts) and THEN calls the action.
//
// Implementation: store/useStore.ts (lane "host"). Dev mock: store/mock.ts (same shape).
// Everything that changes files goes through the engine; the store only runs engine commands
// and applies their results: perform → refresh → recover → run.

import type { Place, SignInFlow, SwitchChoice, SwitchFlow } from "~/core/flow";
import type {
  Account,
  BackupInfo,
  Banner,
  CachedUsage,
  CliSession,
  EngineResult,
  LiveRowState,
  PausedSession,
  ShortcutKey,
  Status,
  SyncResult,
  UpdateInfo,
} from "~/core/types";
import type { Suggestion } from "~/core/logic";

export type Platform = "macos" | "linux" | "windows";

export interface ConfirmText {
  title: string;
  text: string;
  ok: string;
}

export interface AppStore {
  // ---- state
  status: Status | null;
  /** Label of the running engine task ("Switching to Alex…"); null when idle. Buttons disable. */
  busy: string | null;
  banner: Banner | null;
  showHidden: boolean;
  backups: BackupInfo[];
  update: UpdateInfo | null;
  /** Last good live usage per account (docs/usage-live.md); empty while the setting is off. No cookie in it. */
  liveCache: Record<string, CachedUsage>;
  /** Why live usage could not be read (for example, no keyring access), shown in Settings. */
  liveUsageProblem: string | null;
  /** The accounts chosen in the table and not confirmed yet; {} when none. */
  choice: SwitchChoice;
  /** The claude sessions in terminals that must quit before the CLI can change (for `choice` or `signIn`). */
  sessions: CliSession[];
  /** The confirmed switch, running or done; null when there is none. */
  flow: SwitchFlow | null;
  /** The sign-in sheet; null when it is closed. */
  signIn: SignInFlow | null;
  /** The dry-run result the user must confirm before the real sync. */
  syncPreview: SyncResult | null;
  launchAtLogin: boolean;
  /** Keep running (tick, notifications) when the window is closed; a tray icon reopens it. */
  keepRunning: boolean;
  shortcuts: Record<ShortcutKey, boolean>;
  usageWarningOn: boolean;
  successfulSwitches: number;
  showStarRequest: boolean;
  whatsNewVersion: string | null;
  welcomeDone: boolean;
  platform: Platform;
  appVersion: string;
  /** The engine program the app runs; "" until the host tells it. */
  enginePath: string;

  // ---- derived (pure rules live in core/logic.ts)
  readonly accounts: Account[];
  readonly visibleAccounts: Account[];
  readonly hiddenCount: number;
  readonly current: Account | null;
  readonly wrongAccountHint: string | null;
  /** A better account for a place whose account is at its limit. */
  readonly suggestion: Suggestion | null;
  isPinned(a: Account): boolean;
  account(id: string): Account | null;
  /** Highest live usage percent of one account, null when it has no bars. */
  maxUsage(a: Account): number | null;
  liveState(accountId: string): LiveRowState | null;
  resetLine(accountId: string): string | null;
  canRemove(a: Account): boolean;
  backupTitle(b: BackupInfo): string;
  /** Title and text of the sync confirmation for the current `syncPreview`. */
  syncPrompt(): ConfirmText | null;
  notificationsAllowed(): boolean;

  // ---- engine and lifecycle
  run(args: string[], input?: string): Promise<EngineResult>;
  refresh(): Promise<void>;
  /** The window came to the front: read the status and the live usage again, one time per call at most. */
  windowFocused(): Promise<void>;
  /** Finish or roll back a switch that stopped in the middle (Settings → Advanced). */
  recover(): Promise<void>;
  refreshLiveUsage(opts?: { panelOpened?: boolean; force?: boolean }): Promise<void>;
  tick(): Promise<void>;
  perform(label: string, args: string[]): Promise<Record<string, unknown> | null>;
  /** Close the current banner. */
  dismissBanner(): void;
  setShowHidden(v: boolean): void;
  setUsageWarning(on: boolean): void;
  setLaunchAtLogin(on: boolean): Promise<void>;
  setKeepRunning(on: boolean): Promise<void>;
  setShortcut(key: ShortcutKey, on: boolean): void;
  answerStarRequest(star: boolean): void;
  closeWhatsNew(open: boolean): void;
  openGitHub(): void;

  // ---- actions (the UI confirmed first)
  /** Choose an account for a place; choosing the one in use takes the choice back. Changes nothing yet. */
  choose(place: Place, id: string): Promise<void>;
  cancelChoice(): void;
  /** Read `sessions` again while the user looks at the list. */
  readSessions(): Promise<void>;
  /** Run the switch of `choice` (or of the given one). Goes back to the review, and changes nothing, when a
   * claude session is open that the user has not seen, or on Windows when any is open. */
  startSwitch(choice?: SwitchChoice): Promise<void>;
  closeResult(): void;
  /** Open the sign-in sheet for an account, or for a new one. */
  openSignIn(place: Place, id?: string | null): Promise<void>;
  /** Save the login in use, sign out here, then wait for the sign-in. After a failed wait: wait again. */
  startSignIn(): Promise<void>;
  /** Stop waiting and switch back to the account used before. */
  stopSignIn(): Promise<void>;
  closeSignIn(): void;
  /** The shortcut: refresh, then choose the next account that is mine with a saved login. */
  switchToNext(): Promise<void>;
  /** Dry-run; sets `syncPreview` when there is something to sync. */
  syncNow(): Promise<void>;
  cancelSync(): void;
  confirmSync(): Promise<void>;
  setOwned(a: Account, mine: boolean): Promise<void>;
  loadBackups(): Promise<void>;
  restore(b: BackupInfo): Promise<void>;
  backup(): Promise<void>;
  rename(a: Account, name: string): Promise<void>;
  forget(a: Account): Promise<void>;
  /** Delete the saved CLI login of `a`. */
  cliForget(a: Account): Promise<void>;
  remove(a: Account): Promise<void>;
  setHidden(a: Account, hide: boolean): Promise<void>;
  setPinned(a: Account, pin: boolean): Promise<void>;
  reorder(ids: string[], to: number): Promise<void>;
  set(key: string, value: boolean): Promise<void>;
  setNumber(key: string, value: number): Promise<void>;
  open(p: PausedSession): Promise<void>;
  checkForUpdate(): Promise<void>;
  /** Opens the release page (the Tauri updater comes in a later pass). */
  installUpdate(): Promise<void>;
  uninstall(): Promise<void>;
  finishWelcome(): void;
  copyDebugReport(): Promise<string>;
  openLog(): Promise<void>;
  /** Show the folder of the saved logins and settings, or of the backups, in the file manager. */
  openFolder(which: "base" | "backups"): Promise<void>;
  /** Open the Claude desktop app. */
  openClaude(): Promise<void>;
  copyAccountId(a: Account): Promise<void>;
  /** Copy a command; false when the clipboard refused it. */
  copyText(text: string): Promise<boolean>;
}

/** The hook: returns the whole store, like the ObservableObject in the macOS app. */
export type UseAppStore = () => AppStore;
