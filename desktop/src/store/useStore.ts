// The real store: Sources/ClaudeAccounts/Store.swift ported to the webview.
// All file work happens in the engine; this file runs engine commands, applies their results
// (perform → refresh → recover → run), and keeps host-only preferences in localStorage.
// The UI shows dialogs from core/copy.ts and THEN calls these actions.

import { create } from "zustand";
import type { StateCreator } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  Account,
  BackupInfo,
  Banner,
  CachedUsage,
  CliSession,
  EngineResult,
  LiveAccountUsage,
  PausedSession,
  ShortcutKey,
  Status,
  SwitchTarget,
  SyncResult,
  UpdateInfo,
} from "~/core/types";
import {
  addAccountBanner,
  backupTitle as backupTitleText,
  canRemove as canRemoveRule,
  noOwnedBanner,
  noSignInBanner,
  nothingToSyncBanner,
  recoverMessage,
  removeRefusal,
  resumeText,
  sessionsStayedText,
  signInResult,
  signInToSaveBanner,
  syncPrompt as syncPromptRule,
} from "~/core/copy";
import { accountTitle } from "~/core/format";
import { createEngine, type Engine } from "~/core/engine";
import {
  account as accountRule,
  currentAccount,
  emphasizedSwitchId as emphasizedSwitchIdRule,
  hiddenCount as hiddenCountRule,
  isPinned as isPinnedRule,
  liveState as liveStateRule,
  LiveSchedule,
  LiveUsageCache,
  maxUsage as maxUsageRule,
  nextAccount,
  orderAfterMove,
  ownedAccounts,
  panelOrder,
  pausedSubtitle as pausedSubtitleRule,
  resetLine as resetLineRule,
  resumeCommands,
  sessionLine,
  switchChoices as switchChoicesRule,
  wrongAccountHint as wrongAccountHintRule,
  reportArguments,
} from "~/core/logic";
import {
  engineJson,
  parseBackups,
  parseCliQuit,
  parseCliSessions,
  parseRecover,
  parseStatus,
  parseSyncResult,
  parseUpdateInfo,
} from "~/core/parse";
import { createPrefs, type Prefs } from "~/core/prefs";
import { createNotifier, type AppNotifier } from "~/core/notifier";
import { createShortcuts, type Shortcuts, type ShortcutHandlers } from "~/core/shortcuts";
import { isRelease, releaseURL, repoURL, shouldAskForStar, whatsNew } from "~/core/promotion";
import type { AppStore, Platform, UseAppStore } from "./contract";

const TICK_MS = 5 * 60 * 1000;

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export interface AppStoreDeps {
  engine: Engine;
  prefs: Prefs;
  notifier: AppNotifier;
  /** Epoch seconds. */
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  timeZone?: string;
  // Host capabilities (the default store wires these to Tauri; tests omit them).
  shortcuts?: Shortcuts;
  showWindow?: () => Promise<void>;
  openUrl?: (url: string) => Promise<void>;
  copyText?: (text: string) => Promise<void>;
  autostart?: { enable(): Promise<void>; disable(): Promise<void>; isEnabled(): Promise<boolean> };
  closeWindow?: () => Promise<void>;
  exitApp?: () => Promise<void>;
  homeDir?: string;
  appVersion?: string;
  platform?: Platform;
}

function sameLimits(a: CachedUsage["limits"], b: CachedUsage["limits"]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.kind !== y.kind || x.percent !== y.percent || x.resetsAt !== y.resetsAt || x.label !== y.label) return false;
  }
  return true;
}

function sameCache(a: Record<string, CachedUsage>, b: Record<string, CachedUsage>): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const id of ak) {
    const x = a[id];
    const y = b[id];
    if (!y) return false;
    if (x.readAt !== y.readAt || x.error !== y.error || !sameLimits(x.limits, y.limits)) return false;
  }
  return true;
}

export function createAppStore(deps: AppStoreDeps): StateCreator<AppStore, [], [], AppStore> {
  return (set, get) => {
    const prefs = deps.prefs;
    const notifier = deps.notifier;
    const engine = deps.engine;
    const nowSec = (): number => (deps.now ? deps.now() : Date.now() / 1000);
    const setTimer = deps.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
    const sleep = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        setTimer(() => resolve(), ms);
      });

    let recovering = false;
    let focusRunning = false;
    let lastRecoverAttempt: number | null = null;
    let liveUsageRunning = false;
    let nextRunning = false;
    let lastLiveAttempt: number | null = null;
    let lastUpdateCheck: number | null = null;
    const showWindow = deps.showWindow ?? showCurrentWindow;

    type Derived = Pick<
      AppStore,
      "accounts" | "visibleAccounts" | "hiddenCount" | "current" | "wrongAccountHint" | "emphasizedSwitchId"
    >;
    const derivedFor = (status: Status | null, showHidden: boolean, liveCache: Record<string, CachedUsage>): Derived => ({
      accounts: status ? panelOrder(status, true) : [],
      visibleAccounts: status ? panelOrder(status, showHidden) : [],
      hiddenCount: status ? hiddenCountRule(status) : 0,
      current: status ? currentAccount(status) : null,
      wrongAccountHint: status ? wrongAccountHintRule(status) : null,
      emphasizedSwitchId: status
        ? emphasizedSwitchIdRule(status, showHidden, liveCache, nowSec(), deps.timeZone)
        : null,
    });

    const update = (patch: Partial<AppStore> | ((s: AppStore) => Partial<AppStore>)): void => {
      const cur = get();
      const p = typeof patch === "function" ? patch(cur) : patch;
      const next = { ...cur, ...p } as AppStore;
      set({ ...p, ...derivedFor(next.status, next.showHidden, next.liveCache) });
    };

    const initialLiveCache = prefs.getLiveCache();
    const initialSwitches = prefs.getSuccessfulSwitches();
    const initialShortcuts = prefs.getShortcuts();
    const initialPlatform = deps.platform ?? "macos";
    const initialKeepRunning = prefs.getKeepRunning() ?? initialPlatform !== "linux";
    const initialAppVersion = deps.appVersion ?? "";
    let initialWhatsNew: string | null = null;
    if (initialAppVersion) {
      initialWhatsNew = whatsNew(initialAppVersion, prefs.getLastSeenVersion());
      if (initialWhatsNew == null && isRelease(initialAppVersion)) prefs.setLastSeenVersion(initialAppVersion);
    }

    const initialDerived = derivedFor(null, false, initialLiveCache);

    const shortcutHandlers: ShortcutHandlers = {
      openPanel: () => {
        void showWindow().catch(() => undefined);
      },
      nextAccount: () => {
        void get().switchToNext();
      },
    };

    async function openUrlSafe(url: string): Promise<void> {
      if (!deps.openUrl) return;
      try {
        await deps.openUrl(url);
      } catch (e) {
        update({ banner: { kind: "error", text: message(e) } });
      }
    }

    /** The claude sessions in terminals and editors; [] also when the engine cannot list them. */
    async function cliSessions(): Promise<CliSession[]> {
      const r = await get().run(["cli", "sessions"]);
      if (!r.ok) return [];
      try {
        return parseCliSessions(r.output);
      } catch {
        return [];
      }
    }

    /** Before a CLI switch: quit the claude sessions in terminals (the engine sends SIGTERM and waits up
     * to 5 s), so none can write its old login back. The dialog listed `shown`; a session that started
     * since then is not quit without asking (the engine then refuses the switch). Returns the quit
     * sessions, or null when one did not quit (the banner says which). */
    async function quitCliSessions(shown: CliSession[]): Promise<CliSession[] | null> {
      if (shown.length === 0) return [];
      update({ busy: "Quitting claude sessions…", banner: null });
      const r = await get().run(["cli", "quit-sessions"]);
      update({ busy: null });
      let q;
      try {
        q = r.ok ? parseCliQuit(r.output) : null;
      } catch {
        q = null;
      }
      if (!q) {
        update({ banner: { kind: "error", text: r.output } });
        return null;
      }
      if (!q.ok) {
        update({ banner: { kind: "error", text: sessionsStayedText(q.stillRunning, q.stillRunning.map(sessionLine)) } });
        await get().refresh();
        return null;
      }
      return q.quit;
    }

    function recordSuccessfulSwitch(): void {
      const n = prefs.getSuccessfulSwitches() + 1;
      prefs.setSuccessfulSwitches(n);
      update({
        successfulSwitches: n,
        showStarRequest: shouldAskForStar(n, prefs.getStarRequestAnswered()),
      });
    }

    function replaceHome(path: string): string {
      const home = deps.homeDir;
      if (home && (path === home || path.startsWith(home + "/") || path.startsWith(home + "\\"))) {
        return "~" + path.slice(home.length);
      }
      const m = path.match(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/);
      if (m && path.length > m[1].length) return "~" + path.slice(m[1].length);
      return path;
    }

    function fallbackLogPath(): string {
      const platform = get().platform;
      const home = deps.homeDir;
      if (platform === "windows") {
        const appData = home ? `${home}\\AppData\\Roaming` : "%APPDATA%";
        return `${appData}\\Claude Account Switcher\\switch.log`;
      }
      if (platform === "linux") {
        return `${home ?? "~"}/.local/share/claude-account-switcher/switch.log`;
      }
      return `${home ?? "~"}/Library/Application Support/Claude Account Switcher/switch.log`;
    }

    async function waitForSignIn(a: Account): Promise<void> {
      const end = nowSec() + 15 * 60;
      while (nowSec() < end) {
        await sleep(3000);
        const r = await get().run(["save-login", a.id]);
        if (!r.ok) {
          update({ banner: { kind: "error", text: r.output } });
          return;
        }
        const b = signInResult(engineJson(r.output), a);
        if (b) {
          update({ banner: b });
          await get().refresh();
          if (b.kind === "success") notifier.say("Login saved", b.text);
          else if (b.kind === "warning") notifier.say("Other account", b.text);
          return;
        }
      }
      update({ banner: noSignInBanner(a) });
    }

    /** Finish or roll back a switch that stopped in the middle (for example, the computer lost power). */
    async function recoverNow(): Promise<void> {
      if (recovering) return;
      recovering = true;
      try {
        update({ busy: "Repairing an unfinished switch…" });
        const r = await get().run(["recover"]);
        update({ busy: null });
        let failed = !r.ok;
        if (r.ok) {
          try {
            const parsed = parseRecover(r.output);
            if (parsed.ok === false) {
              failed = true;
              update({
                banner: { kind: "error", text: parsed.message ?? "Recovery did not finish." },
              });
            } else {
              const msg = recoverMessage(parsed);
              if (msg) update({ banner: { kind: "warning", text: msg } });
            }
          } catch {
            // The recover output has no message to show.
          }
        } else {
          update({ banner: { kind: "error", text: r.output } });
        }
        if (failed) lastRecoverAttempt = nowSec();
        const sr = await get().run(["status"]);
        if (sr.ok) {
          try {
            update({ status: parseStatus(sr.output) });
          } catch {
            // Keep the status we had.
          }
        }
      } finally {
        recovering = false;
      }
    }

    const store: AppStore = {
      status: null,
      busy: null,
      banner: null,
      showHidden: false,
      backups: [],
      update: null,
      liveCache: initialLiveCache,
      liveUsageProblem: null,
      pendingSwitch: null,
      pendingTarget: "desktop",
      pendingSessions: [],
      syncPreview: null,
      launchAtLogin: false,
      keepRunning: initialKeepRunning,
      shortcuts: initialShortcuts,
      usageWarningOn: prefs.getUsageWarning(),
      successfulSwitches: initialSwitches,
      showStarRequest: shouldAskForStar(initialSwitches, prefs.getStarRequestAnswered()),
      whatsNewVersion: initialWhatsNew,
      welcomeDone: prefs.getWelcomeDone(),
      platform: initialPlatform,
      appVersion: initialAppVersion,
      enginePath: "",

      ...initialDerived,

      isPinned: (a) => {
        const s = get().status;
        return s ? isPinnedRule(s, a.id) : false;
      },
      account: (id) => {
        const s = get().status;
        return s ? accountRule(s, id) : null;
      },
      maxUsage: (a) => {
        const s = get().status;
        return s ? maxUsageRule(s, a, get().liveCache, nowSec(), deps.timeZone) : null;
      },
      liveState: (id) => {
        const s = get().status;
        return s ? liveStateRule(s, id, get().liveCache, nowSec(), deps.timeZone) : null;
      },
      resetLine: (id) => {
        const s = get().status;
        return s ? resetLineRule(s, id, nowSec(), deps.timeZone) : null;
      },
      pausedSubtitle: (p) => {
        const s = get().status;
        if (!s) return `Limit reached · ${p.account.slice(0, 8)}`;
        return pausedSubtitleRule(s, p, nowSec(), deps.timeZone);
      },
      canRemove: (a) => canRemoveRule(a),
      switchChoices: (a) => {
        const s = get().status;
        return s ? switchChoicesRule(s, a) : { primary: null, enabled: [] };
      },
      backupTitle: (b) => backupTitleText(b),
      syncPrompt: () => {
        const s = get().status;
        const r = get().syncPreview;
        return s && r ? syncPromptRule(s, r) : null;
      },
      notificationsAllowed: () => notifier.notificationsAllowed(),

      async run(args: string[], input?: string): Promise<EngineResult> {
        try {
          return await engine.run(args, input);
        } catch (e) {
          return { ok: false, output: message(e) };
        }
      },

      async refresh(): Promise<void> {
        const r = await get().run(["status"]);
        if (!r.ok) {
          update({ banner: { kind: "error", text: r.output } });
          return;
        }
        let st: Status;
        try {
          st = parseStatus(r.output);
        } catch (e) {
          update({ banner: { kind: "error", text: `Cannot read the engine output: ${message(e)}` } });
          return;
        }
        update({ status: st });
        if (
          st.pendingRecovery &&
          !recovering &&
          !(lastRecoverAttempt != null && nowSec() - lastRecoverAttempt < 60)
        ) {
          await recoverNow();
        }
        notifier.update(get().status ?? st);
      },

      async windowFocused(): Promise<void> {
        if (focusRunning || get().busy != null) return;
        focusRunning = true;
        try {
          await get().refresh();
          await get().refreshLiveUsage({ panelOpened: true });
        } finally {
          focusRunning = false;
        }
      },

      recover: () => recoverNow(),

      async refreshLiveUsage(opts?: { panelOpened?: boolean; force?: boolean }): Promise<void> {
        const panelOpened = opts?.panelOpened ?? false;
        const force = opts?.force ?? false;
        const now = nowSec();
        if (get().status?.settings.liveUsage !== true) {
          if (Object.keys(get().liveCache).length > 0) {
            update({ liveCache: {} });
            prefs.setLiveCache({});
          }
          if (get().liveUsageProblem !== null) update({ liveUsageProblem: null });
          lastLiveAttempt = null;
          return;
        }
        if (liveUsageRunning) return;
        if (!force && !LiveSchedule.due(lastLiveAttempt, now, panelOpened)) return;
        liveUsageRunning = true;
        try {
          lastLiveAttempt = now;
          let result: Record<string, LiveAccountUsage>;
          try {
            result = await engine.liveUsageFetch();
          } catch (e) {
            update({ liveUsageProblem: message(e) });
            return;
          }
          if (Object.keys(result).length === 0 && get().status?.accounts.some((a) => a.savedLogin)) {
            update({ liveUsageProblem: "Live usage could not be read. Try again later." });
            return;
          }
          update({ liveUsageProblem: null });
          const merged = LiveUsageCache.merge(get().liveCache, result, nowSec());
          if (!sameCache(merged, get().liveCache)) {
            update({ liveCache: merged });
            prefs.setLiveCache(merged);
          }
          const s = get().status;
          if (s) notifier.warnIfNearLimit(s, get().liveCache, get().usageWarningOn);
        } finally {
          liveUsageRunning = false;
        }
      },

      async tick(): Promise<void> {
        await get().run(["tick"]);
        await get().refresh();
        await get().refreshLiveUsage();
        const now = nowSec();
        if (lastUpdateCheck == null || now - lastUpdateCheck > 24 * 3600) await get().checkForUpdate();
      },

      async perform(label: string, args: string[]): Promise<Record<string, unknown> | null> {
        update({ busy: label, banner: null });
        const r = await get().run(args);
        update({ busy: null });
        await get().refresh();
        if (!r.ok) {
          update({ banner: { kind: "error", text: r.output } });
          return null;
        }
        return engineJson(r.output);
      },

      dismissBanner(): void {
        update({ banner: null });
      },

      setShowHidden(v: boolean): void {
        update({ showHidden: v });
      },

      setUsageWarning(on: boolean): void {
        prefs.setUsageWarning(on);
        update({ usageWarningOn: on });
      },

      async setLaunchAtLogin(on: boolean): Promise<void> {
        try {
          if (deps.autostart) {
            if (on) await deps.autostart.enable();
            else await deps.autostart.disable();
          }
          update({ launchAtLogin: on });
        } catch (e) {
          update({ banner: { kind: "error", text: message(e) } });
        }
      },

      async setKeepRunning(on: boolean): Promise<void> {
        prefs.setKeepRunning(on);
        update({ keepRunning: on });
        try {
          await engine.setKeepRunning(on);
        } catch (e) {
          update({ banner: { kind: "error", text: message(e) } });
        }
      },

      setShortcut(key: ShortcutKey, on: boolean): void {
        prefs.setShortcut(key, on);
        update((s) => ({ shortcuts: { ...s.shortcuts, [key]: on } }));
        if (deps.shortcuts) void deps.shortcuts.apply(shortcutHandlers);
      },

      answerStarRequest(star: boolean): void {
        prefs.setStarRequestAnswered(true);
        update({ showStarRequest: false });
        if (star) get().openGitHub();
      },

      closeWhatsNew(open: boolean): void {
        const v = get().whatsNewVersion;
        if (v) {
          prefs.setLastSeenVersion(v);
          if (open) void openUrlSafe(releaseURL(v));
        }
        update({ whatsNewVersion: null });
      },

      openGitHub(): void {
        void openUrlSafe(repoURL);
      },

      async requestSwitch(a: Account, target?: SwitchTarget): Promise<void> {
        const t = target ?? get().switchChoices(a).primary ?? "desktop";
        const sessions = t === "desktop" ? [] : await cliSessions();
        update({ pendingSwitch: a, pendingTarget: t, pendingSessions: sessions });
      },

      cancelSwitch(): void {
        update({ pendingSwitch: null, pendingSessions: [] });
      },

      async confirmSwitch(): Promise<void> {
        const a = get().pendingSwitch;
        if (!a) return;
        const target = get().pendingTarget;
        const shown = get().pendingSessions;
        update({ pendingSwitch: null, pendingSessions: [] });
        let quit: CliSession[] = [];
        if (target !== "desktop") {
          const q = await quitCliSessions(shown);
          if (q === null) return;
          quit = q;
        }
        const resume = resumeText(quit, resumeCommands(quit));
        if (target === "cli") {
          const r = await get().perform("Switching the CLI…", ["cli", "switch", a.id]);
          if (r == null) return;
          const text = `The CLI now uses ${accountTitle(a)}.` + (quit.length === 0 ? " Start claude again in your terminals." : resume);
          update({ banner: { kind: "success", text } });
          notifier.say("CLI switched", `The CLI now uses ${accountTitle(a)}.`);
          return;
        }
        const r = await get().perform(
          `Switching to ${accountTitle(a)}… If Claude asks to confirm the quit, click Quit.`,
          // --no-cli only where the engine would switch the CLI by itself (the cliOnSwitch setting)
          ["switch", a.id, ...(target === "both" ? ["--cli"] : get().status?.settings.cliOnSwitch ? ["--no-cli"] : [])],
        );
        if (!r) return;
        const shared = typeof r.shared === "number" ? r.shared : 0;
        const cli = typeof r.cli === "string" ? r.cli : null;
        const warnings = [
          typeof r.warning === "string" ? r.warning : null,
          cli === "kept" ? "The CLI did not switch: " + (typeof r.cliMessage === "string" ? r.cliMessage : "") : null,
        ].filter((w): w is string => w !== null);
        const warning = warnings.length > 0 ? warnings.join(" ") : null;
        update({ busy: "Checking the login…" });
        const v = await get().run(["verify", a.id]);
        update({ busy: null });
        await get().refresh();
        const obj = engineJson(v.output);
        if (obj.ok === true) {
          recordSuccessfulSwitch();
          const text = `Signed in as ${accountTitle(a)}.` + (cli === "switched" ? " The CLI uses it too." : "")
            + (shared > 0 ? ` ${shared} sessions shared.` : "") + resume;
          update({ banner: warning != null ? { kind: "warning", text: text + " " + warning } : { kind: "success", text } });
          notifier.say("Switched account", text);
        } else {
          const text = typeof obj.message === "string" ? obj.message : v.output;
          update({ banner: { kind: "error", text } });
          notifier.say("Login expired", `${accountTitle(a)}: sign in again in Claude. The app saves the new login.`);
        }
      },

      async switchToNext(): Promise<void> {
        if (get().busy != null || nextRunning) return;
        nextRunning = true;
        try {
          await get().refresh();
          if (get().busy != null) return;
          const s = get().status;
          const next = s ? nextAccount(s, get().showHidden) : null;
          if (!next) {
            notifier.say("No other account", "Save the login of another account first. Then the shortcut can switch to it.");
            return;
          }
          try {
            await showWindow();
          } catch {
            // The dialog can still render when the window is already visible.
          }
          get().requestSwitch(next);
        } finally {
          nextRunning = false;
        }
      },

      async addAccount(): Promise<void> {
        const r = await get().perform("Saving your login…", ["add"]);
        if (r != null) update({ banner: addAccountBanner });
      },

      async signInToSave(a: Account): Promise<void> {
        const r = await get().perform("Saving your login…", ["add"]);
        if (r == null) return;
        update({ banner: signInToSaveBanner(a) });
        await waitForSignIn(a);
      },

      async syncNow(): Promise<void> {
        const s = get().status;
        if (!s) return;
        if (ownedAccounts(s).length === 0) {
          update({ banner: noOwnedBanner });
          return;
        }
        const dry = await get().run(["sync", "--dry-run"]);
        if (!dry.ok) {
          update({ banner: { kind: "error", text: dry.output } });
          return;
        }
        let r: SyncResult;
        try {
          r = parseSyncResult(engineJson(dry.output));
        } catch {
          update({ banner: { kind: "error", text: dry.output } });
          return;
        }
        if (r.changes <= 0) {
          update({ banner: nothingToSyncBanner });
          return;
        }
        update({ syncPreview: r });
      },

      cancelSync(): void {
        update({ syncPreview: null });
      },

      async confirmSync(): Promise<void> {
        update({ syncPreview: null });
        const out = await get().perform("Syncing sessions…", ["sync"]);
        if (out != null) {
          const n = typeof out.changes === "number" ? out.changes : 0;
          update({ banner: { kind: "success", text: `${n} sessions synced.` } });
        }
      },

      async setOwned(a: Account, mine: boolean): Promise<void> {
        await get().perform("Saving…", [mine ? "mine" : "not-mine", a.id]);
      },

      async loadBackups(): Promise<void> {
        const r = await get().run(["backups"]);
        if (!r.ok) return;
        try {
          const list = parseBackups(engineJson(r.output));
          update({ backups: list });
        } catch {
          // Leave the old list when the output cannot be read.
        }
      },

      async restore(b: BackupInfo): Promise<void> {
        const out = await get().perform("Restoring…", ["restore", b.name]);
        if (out != null) {
          const undo = `To undo, restore "Before restore" (${typeof out.undo === "string" ? out.undo : ""}).`;
          const text =
            b.kind === "removed" ? `The sessions of the removed account are back. ${undo}` : `Restored ${backupTitleText(b)}. ${undo}`;
          update({ banner: { kind: "success", text } });
        }
        await get().loadBackups();
      },

      async backup(): Promise<void> {
        const r = await get().perform("Backing up…", ["backup"]);
        if (r != null && typeof r.path === "string") {
          update({ banner: { kind: "success", text: `Backup saved to ${replaceHome(r.path)}.` } });
        }
      },

      async rename(a: Account, name: string): Promise<void> {
        await get().perform("Saving…", ["label", a.id, name.trim()]);
      },

      async forget(a: Account): Promise<void> {
        await get().perform("Saving…", ["forget", a.id]);
      },

      async cliAdd(): Promise<void> {
        const r = await get().perform("Saving the CLI login…", ["cli", "add"]);
        if (r == null) return;
        const text = typeof r.message === "string" ? r.message : "Run claude and sign in with the other account (/login).";
        update({ banner: { kind: "info", text } });
      },

      async cliForget(a: Account): Promise<void> {
        await get().perform("Saving…", ["cli", "forget", a.id]);
      },

      async remove(a: Account): Promise<void> {
        const why = removeRefusal(get().status, a);
        if (why) {
          update({ banner: { kind: "info", text: why } });
          return;
        }
        const r = await get().perform(`Removing ${accountTitle(a)}…`, ["remove", a.id]);
        if (r != null) {
          const backup = typeof r.backup === "string" ? r.backup : "";
          update({
            banner: {
              kind: "success",
              text: `Removed ${accountTitle(a)}. Its sessions are in the backup ${backup}.`,
            },
          });
          await get().loadBackups();
        }
      },

      async setHidden(a: Account, hide: boolean): Promise<void> {
        await get().perform("Saving…", [hide ? "hide" : "unhide", a.id]);
      },

      async setPinned(a: Account, pin: boolean): Promise<void> {
        await get().perform("Saving…", [pin ? "pin" : "unpin", a.id]);
      },

      async reorder(ids: string[], to: number): Promise<void> {
        const s = get().status;
        if (!s) return;
        const order = orderAfterMove(s, ids, to);
        const currentOrder = panelOrder(s, true).map((a) => a.id);
        if (order.length === currentOrder.length && order.every((id, i) => id === currentOrder[i])) return;
        await get().perform("Saving…", ["order", ...order]);
      },

      async set(key: string, value: boolean): Promise<void> {
        await get().perform("Saving…", ["set", key, value ? "true" : "false"]);
        if (key === "liveUsage") await get().refreshLiveUsage({ force: true });
      },

      async setNumber(key: string, value: number): Promise<void> {
        await get().perform("Saving…", ["set", key, String(value)]);
      },

      async open(p: PausedSession): Promise<void> {
        await get().perform("Opening…", ["open-session", p.id]);
      },

      async checkForUpdate(): Promise<void> {
        lastUpdateCheck = nowSec();
        let version = get().appVersion;
        if (!version && typeof engine.appVersion === "function") {
          try {
            version = await engine.appVersion();
            if (version) update({ appVersion: version });
          } catch {
            // keep the fallback
          }
        }
        const r = await get().run(["update-check", version || "0.0.0"]);
        let info: UpdateInfo | null = null;
        try {
          info = parseUpdateInfo(engineJson(r.output));
        } catch {
          info = null;
        }
        update({ update: info });
      },

      async installUpdate(): Promise<void> {
        const u = get().update;
        const tag = u?.latest;
        if (!tag) return;
        const url = u?.url ?? releaseURL(tag);
        await openUrlSafe(url);
      },

      async uninstall(): Promise<void> {
        update({ busy: "Uninstalling…", banner: null });
        const r = await get().run(["uninstall"]);
        update({ busy: null });
        if (r.ok) {
          try {
            if (deps.closeWindow) await deps.closeWindow();
          } catch {
            // ignore
          }
          try {
            if (deps.exitApp) await deps.exitApp();
          } catch {
            // ignore
          }
        } else {
          update({ banner: { kind: "error", text: r.output } });
        }
      },

      finishWelcome(): void {
        prefs.setWelcomeDone(true);
        update({ welcomeDone: true });
      },

      async copyDebugReport(): Promise<string> {
        const appSettings: [string, boolean][] = [
          ["shortcutOpenPanel", get().shortcuts.openPanel],
          ["shortcutNextAccount", get().shortcuts.nextAccount],
          ["usageWarning", get().usageWarningOn],
        ];
        const r = await get().run(reportArguments(appSettings, get().liveCache, get().appVersion || undefined));
        if (!r.ok || r.output === "") return `Cannot make the report: ${r.output}`;
        try {
          if (deps.copyText) await deps.copyText(r.output);
        } catch (e) {
          return `Cannot copy the report: ${message(e)}`;
        }
        return "Report copied. It has no emails and no account IDs.";
      },

      async openLog(): Promise<void> {
        const s = get().status;
        const base = s?.paths?.base;
        const path = base ? `${base.replace(/[\\/]+$/, "")}/switch.log` : fallbackLogPath();
        try {
          await engine.openPath(path);
        } catch (e) {
          update({ banner: { kind: "error", text: message(e) } });
        }
      },

      async openFolder(which: "base" | "backups"): Promise<void> {
        const path = get().status?.paths?.[which];
        if (!path) return;
        try {
          await engine.openPath(path);
        } catch (e) {
          update({ banner: { kind: "error", text: `Cannot open ${replaceHome(path)}: ${message(e)}` } });
        }
      },

      async openClaude(): Promise<void> {
        const r = await get().run(["open-claude"]);
        if (!r.ok) update({ banner: { kind: "error", text: r.output } });
      },

      async copyAccountId(a: Account): Promise<void> {
        try {
          if (deps.copyText) await deps.copyText(a.id);
          update({ banner: { kind: "success", text: `The account ID of ${accountTitle(a)} is copied.` } });
        } catch (e) {
          update({ banner: { kind: "error", text: `Cannot copy the account ID: ${message(e)}` } });
        }
      },
    };

    return store;
  };
}

// ---- Default store built from the real Tauri/engine/prefs/notifier dependencies ----

const defaultEngine = createEngine();
const defaultPrefs = createPrefs();
const defaultNotifier = createNotifier({ prefs: defaultPrefs });

let setBannerForShortcuts: ((b: Banner) => void) | null = null;
const defaultShortcuts = createShortcuts({
  prefs: defaultPrefs,
  onBanner: (b) => setBannerForShortcuts?.(b),
});

async function defaultOpenUrl(url: string): Promise<void> {
  const mod = await import("@tauri-apps/plugin-opener");
  await mod.openUrl(url);
}

async function defaultCopyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
  } else {
    throw new Error("The clipboard is not available.");
  }
}

const defaultAutostart = {
  async enable(): Promise<void> {
    const mod = await import("@tauri-apps/plugin-autostart");
    await mod.enable();
  },
  async disable(): Promise<void> {
    const mod = await import("@tauri-apps/plugin-autostart");
    await mod.disable();
  },
  async isEnabled(): Promise<boolean> {
    const mod = await import("@tauri-apps/plugin-autostart");
    return mod.isEnabled();
  },
};

async function showCurrentWindow(): Promise<void> {
  if (!isTauri()) return;
  const w = getCurrentWindow();
  await w.show();
  await w.setFocus();
}

async function defaultShowWindow(): Promise<void> {
  await showCurrentWindow();
}

async function defaultCloseWindow(): Promise<void> {
  await getCurrentWindow().close();
}

async function defaultExitApp(): Promise<void> {
  const mod = await import("@tauri-apps/api/app");
  await mod.exit(0);
}

const store = create<AppStore>()(
  createAppStore({
    engine: defaultEngine,
    prefs: defaultPrefs,
    notifier: defaultNotifier,
    shortcuts: defaultShortcuts,
    showWindow: defaultShowWindow,
    openUrl: defaultOpenUrl,
    copyText: defaultCopyText,
    autostart: defaultAutostart,
    closeWindow: defaultCloseWindow,
    exitApp: defaultExitApp,
  }),
);
setBannerForShortcuts = (b) => store.setState({ banner: b });

export const useAppStore: UseAppStore = store;

let started = false;

const defaultShortcutHandlers: ShortcutHandlers = {
  openPanel: () => {
    void defaultShowWindow().catch(() => undefined);
  },
  nextAccount: () => {
    void store.getState().switchToNext();
  },
};

/** Starts the timers, shortcuts, notification permission and the first refresh + tick. Runs once. */
export function initStore(): void {
  if (started) return;
  started = true;

  const scheduleTick = (): void => {
    globalThis.setTimeout(() => {
      void store.getState().tick();
      scheduleTick();
    }, TICK_MS);
  };

  void (async () => {
    try {
      const version = await defaultEngine.appVersion();
      if (version) {
        store.setState({ appVersion: version });
        const lastSeen = defaultPrefs.getLastSeenVersion();
        const nw = whatsNew(version, lastSeen);
        if (nw == null && isRelease(version)) defaultPrefs.setLastSeenVersion(version);
        store.setState({ whatsNewVersion: nw });
      }
    } catch {
      // leave the empty version
    }
    try {
      const platform = await defaultEngine.platform();
      if (platform) {
        store.setState({ platform });
        if (defaultPrefs.getKeepRunning() === undefined) {
          store.setState({ keepRunning: platform !== "linux" });
        }
      }
    } catch {
      // leave the default platform
    }
    try {
      store.setState({ enginePath: await defaultEngine.enginePath() });
    } catch {
      // Settings shows no engine path
    }
    try {
      store.setState({ launchAtLogin: await defaultAutostart.isEnabled() });
    } catch {
      // leave off
    }
    try {
      await defaultEngine.setKeepRunning(store.getState().keepRunning);
    } catch {
      // the UI can still show the preference
    }
    if (!store.getState().welcomeDone) store.setState({ welcomeDone: defaultPrefs.getWelcomeDone() });

    // The notification permission is asked without waiting: the system dialog waits for the user,
    // and the first refresh and tick must not wait for it (notifications start once it is answered).
    void defaultNotifier.start().catch(() => undefined);
    void defaultShortcuts.apply(defaultShortcutHandlers).catch(() => undefined);

    await store.getState().refresh();
    await store.getState().tick();
    scheduleTick();
    // After the first read, so the start does not read twice.
    await getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) void store.getState().windowFocused();
    });
  })();
}

/** Alias kept for callers that look for the start-up entry point by its descriptive name. */
export const startAppStore = initStore;

// Start automatically in the desktop runtime; importing this module in a plain browser/tests does nothing.
if (isTauri()) initStore();
