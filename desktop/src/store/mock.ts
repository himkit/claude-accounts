// Dev mock of the store: the demo data of scripts/demo/claude-switch (README screenshots).
// It reads and writes no files and runs no engine, so `npm run dev` works in a plain browser.
// The real store is store/useStore.ts; both satisfy store/contract.ts.
//
// Demo scenes: `?scene=` in the URL (or `window.__demo = { scene }` set before
// load, e.g. via Playwright addInitScript) switches the data set:
//   main (default), welcome, empty, busy, hidden.
// `?theme=light|dark` is read by main.tsx and forces the color scheme.

import { create } from "zustand";
import { orderAfterMove, switchChoices } from "~/core/logic";
import { liveUsageReason, relative, resetTime, usageBarLabel } from "~/core/format";
import type { Account, CachedUsage, CliSession, LiveRowState, Status, SyncResult, UsageBar } from "~/core/types";
import type { AppStore, ConfirmText, UseAppStore } from "./contract";

const A = "aaaa1111-0000-4000-8000-000000000001";
const S = "bbbb2222-0000-4000-8000-000000000002";
const J = "cccc3333-0000-4000-8000-000000000003";
const T = "dddd4444-0000-4000-8000-000000000004";
const now = Math.floor(Date.now() / 1000);

const DEMO_SESSIONS: CliSession[] = [
  { pid: 1, cwd: "~/code/billing-api", app: "GNOME Terminal" },
  { pid: 2, cwd: "~/code/web", app: "Visual Studio Code" },
];

export const DEMO_STATUS: Status = {
  current: A,
  signedIn: true,
  claudeRunning: true,
  claudeVersion: "1.0.1307",
  versionTested: true,
  layoutProblems: [],
  pendingRecovery: false,
  paths: { app: "~/.config/Claude", base: "~/.local/share/claude-account-switcher", backups: "~/Backups/claude-sessions" },
  cliCurrent: S,
  cliRunning: true,
  cliSupported: true,
  cliStore: "file",
  settings: {
    syncOnSwitch: false,
    syncConfirmed: true,
    autoSaveLogins: true,
    dailyBackup: true,
    backupKeep: 7,
    showNameInMenuBar: true,
    hidden: [],
    order: [A, J, T],
    pinned: [S],
    liveUsage: true,
    cliOnSwitch: false,
  },
  accounts: [
    {
      id: A, name: "alex@example.com", sessions: 142, lastUsed: now - 60, savedLogin: true, savedAt: now - 240, savedMode: "auto",
      current: true, hidden: false, owned: true, switchedAt: now - 3600,
      details: { email: "alex@example.com", displayName: "Alex", plan: "Max 5x", orgName: null },
      limit: { window: "5h", hitAt: now - 2 * 86400, resets: "9pm", resetsAt: now - 2 * 86400 + 9000 },
      cli: { saved: true, savedAt: now - 900, current: false },
    },
    {
      id: S, name: "sam@example.com (Team)", sessions: 128, lastUsed: now - 7200, savedLogin: true, savedAt: now - 7200, savedMode: "switch",
      current: false, hidden: false, owned: true, switchedAt: now - 7200,
      details: { email: "sam@example.com", displayName: "Sam", plan: "Team (5x)", orgName: "Example Co" },
      limit: { window: "5h", hitAt: now - 1800, resets: "4:50pm", resetsAt: now + 5400 },
      cli: { saved: true, savedAt: now - 300, current: true },
    },
    {
      id: J, name: "jordan@example.com", sessions: 37, lastUsed: now - 3 * 86400, savedLogin: true, savedAt: now - 3 * 86400, savedMode: "switch",
      current: false, hidden: false, owned: false, switchedAt: now - 3 * 86400,
      details: { email: "jordan@example.com", displayName: "Jordan", plan: "Pro", orgName: null },
      limit: { window: "week", hitAt: now - 86400, resets: "Mon 8:30pm", resetsAt: now + 3 * 86400 },
      cli: { saved: false, savedAt: 0, current: false },
    },
    {
      id: T, name: "taylor@example.com", sessions: 0, lastUsed: 0, savedLogin: false, savedAt: 0, savedMode: "",
      current: false, hidden: false, owned: false, switchedAt: 0,
      details: { email: null, displayName: null, plan: null, orgName: null }, limit: null,
    },
  ],
  paused: [
    {
      id: "local_demo1", title: "Refactor the billing module", account: S, cwd: "/Users/demo/projects/shop",
      message: "You've hit your session limit", resets: "4:50pm", resetsAt: now + 5400, stoppedAt: "2026-11-08T10:00:00Z",
    },
  ],
};

export const DEMO_LIVE: Record<string, CachedUsage> = {
  [A]: { readAt: now, error: null, limits: [
    { kind: "session", percent: 12, resetsAt: now + 9000, label: null },
    { kind: "weekly_all", percent: 17, resetsAt: now + 4 * 86400, label: null },
    { kind: "weekly_scoped", percent: 9, resetsAt: now + 4 * 86400, label: "Fable" },
  ] },
  [S]: { readAt: now, error: null, limits: [
    { kind: "session", percent: 93, resetsAt: now + 5400, label: null },
    { kind: "weekly_all", percent: 76, resetsAt: now + 2 * 86400, label: null },
  ] },
  [J]: { readAt: now - 1500, error: "http-403", limits: [
    { kind: "session", percent: 0, resetsAt: null, label: null },
    { kind: "weekly_all", percent: 41, resetsAt: now + 5 * 86400, label: null },
  ] },
};

const DEMO_SYNC: SyncResult = { changes: 23, accounts: { [A]: 9, [S]: 14 }, skipped: [J, T], dryRun: true };

function readScene(): string {
  try {
    const w = (globalThis as unknown as { __demo?: { scene?: string } }).__demo;
    if (w?.scene) return w.scene;
    if (typeof location !== "undefined") {
      const q = new URLSearchParams(location.search).get("scene");
      if (q) return q;
    }
  } catch {
    // No scene hook: fall through to the default data set.
  }
  return "main";
}

export const DEMO_IDS = { A, S, J, T };

function initialDemo(): {
  status: Status;
  busy: string | null;
  welcomeDone: boolean;
  pendingSwitch: Account | null;
  syncPreview: SyncResult | null;
} {
  const scene = readScene();
  const status: Status = structuredClone(DEMO_STATUS);
  let busy: string | null = null;
  let welcomeDone = true;
  let pendingSwitch: Account | null = null;
  let syncPreview: SyncResult | null = null;
  if (scene === "welcome") {
    welcomeDone = false;
  } else if (scene === "empty") {
    status.accounts = [];
    status.paused = [];
    status.current = "";
    status.signedIn = false;
  } else if (scene === "busy") {
    busy = "Switching to sam@example.com…";
  } else if (scene === "hidden") {
    status.settings.hidden = [T];
    status.accounts = status.accounts.map((a) => (a.id === T ? { ...a, hidden: true } : a));
  }
  // `?dialog=switch|sync` opens an engine confirmation for screenshots.
  try {
    const dialog = typeof location !== "undefined" ? new URLSearchParams(location.search).get("dialog") : null;
    if (dialog === "switch") pendingSwitch = status.accounts.find((a) => a.id === S) ?? null;
    else if (dialog === "sync") syncPreview = DEMO_SYNC;
  } catch {
    // No dialog hook.
  }
  return { status, busy, welcomeDone, pendingSwitch, syncPreview };
}

/** Panel order: pinned first, then the chosen order, then the rest; hidden accounts last while shown. */
function panelOrder(status: Status, showHidden: boolean): Account[] {
  const { pinned, order, hidden } = status.settings;
  const byId = new Map(status.accounts.map((a) => [a.id, a]));
  const pos = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? order.length : i;
  };
  return [...status.accounts]
    .filter((a) => showHidden || !hidden.includes(a.id))
    .sort((a, b) => {
      const pa = pinned.includes(a.id) ? 0 : 1, pb = pinned.includes(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const ha = hidden.includes(a.id) ? 1 : 0, hb = hidden.includes(b.id) ? 1 : 0;
      if (ha !== hb) return ha - hb;
      return pos(a.id) - pos(b.id);
    })
    .map((a) => byId.get(a.id)!);
}

function liveRow(id: string, cache: Record<string, CachedUsage>, liveOn: boolean | null): LiveRowState | null {
  if (!liveOn) return null;
  const u = cache[id];
  if (!u) return null;
  if (u.limits.length === 0) return { kind: "unavailable", reason: liveUsageReason(u.error ?? "unknown") };
  const bars: UsageBar[] = u.limits
    .filter((l) => l.resetsAt == null || l.resetsAt > now)
    .map((l) => ({
      label: usageBarLabel(l.kind, l.label),
      percent: l.percent,
      resetText: l.resetsAt == null ? null : resetTime(l.resetsAt, now),
    }));
  if (bars.length === 0) return { kind: "unavailable", reason: liveUsageReason(u.error ?? "unknown") };
  return { kind: "bars", bars, lastRead: u.error ? `Last read ${relative(u.readAt)}` : null, reason: u.error ? liveUsageReason(u.error) : null };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const init = initialDemo();

const store = create<AppStore>()((set, get) => ({
  status: init.status,
  busy: init.busy,
  banner: null,
  showHidden: false,
  backups: [
    { name: "2026-11-09", kind: "daily", time: "2026-11-09", sessions: 307, modified: now - 3600, account: null },
    { name: "2026-11-08", kind: "daily", time: "2026-11-08", sessions: 301, modified: now - 90000, account: null },
    { name: "2026-11-07", kind: "pre-restore", time: "2026-11-07", sessions: 296, modified: now - 176400, account: null },
  ],
  update: { available: true, latest: "v1.3.1", url: "https://github.com/himkit/claude-accounts/releases/tag/v1.3.1", error: null },
  liveCache: structuredClone(DEMO_LIVE),
  liveUsageProblem: null,
  pendingSwitch: init.pendingSwitch,
  pendingTarget: "desktop",
  pendingSessions: [],
  syncPreview: init.syncPreview,
  launchAtLogin: false,
  keepRunning: true,
  shortcuts: { openPanel: true, nextAccount: true },
  usageWarningOn: true,
  successfulSwitches: 3,
  showStarRequest: true,
  whatsNewVersion: "1.3.0",
  welcomeDone: init.welcomeDone,
  platform: "macos",
  appVersion: "1.3.0",
  enginePath: "~/claude-accounts/engine/claude-switch",

  get accounts() { return panelOrder(get().status ?? init.status, true); },
  get visibleAccounts() {
    const st = get().status;
    return st ? panelOrder(st, get().showHidden) : [];
  },
  get hiddenCount() { return get().status?.settings.hidden.length ?? 0; },
  get current() { const st = get().status; return st?.accounts.find((a) => a.id === st.current) ?? null; },
  get wrongAccountHint() { return null; },
  get emphasizedSwitchId() {
    const s = get();
    const st = liveRow(s.status?.current ?? "", s.liveCache, s.status?.settings.liveUsage ?? null);
    const activeMax = st?.kind === "bars" ? Math.max(0, ...st.bars.map((b) => b.percent)) : 0;
    if (activeMax < 70) return null;
    return s.visibleAccounts.filter((a) => !a.current && a.savedLogin)
      .map((a) => ({ a, m: s.maxUsage(a) }))
      .filter((x): x is { a: Account; m: number } => x.m != null)
      .sort((x, y) => x.m - y.m)[0]?.a.id ?? null;
  },
  isPinned: (a) => get().status?.settings.pinned.includes(a.id) ?? false,
  account: (id) => get().status?.accounts.find((a) => a.id === id) ?? null,
  maxUsage: (a) => {
    const st = liveRow(a.id, get().liveCache, get().status?.settings.liveUsage ?? null);
    return st?.kind === "bars" && st.bars.length ? Math.max(...st.bars.map((b) => b.percent)) : null;
  },
  liveState: (id) => liveRow(id, get().liveCache, get().status?.settings.liveUsage ?? null),
  resetLine: (id) => {
    const a = get().account(id);
    if (!a?.limit?.resetsAt || a.limit.resetsAt < now) return null;
    return `${a.limit.window === "week" ? "Weekly" : "5-hour"} limit resets ${resetTime(a.limit.resetsAt, now)}`;
  },
  pausedSubtitle: (p) => `Stopped ${p.stoppedAt.slice(11, 16)} · resets ${p.resets}`,
  canRemove: (a) => !a.current && !(a.cli?.current ?? false),
  switchChoices: (a) => {
    const st = get().status;
    return st ? switchChoices(st, a) : { primary: null, enabled: [] };
  },
  backupTitle: (b) => (b.kind === "pre-restore" ? `Before restore ${b.time ?? b.name}` : b.kind === "removed" ? `Removed account ${b.account ?? "?"} (${b.time ?? b.name})` : b.name),
  syncPrompt: () => {
    const r = get().syncPreview;
    if (!r) return null;
    const lines = Object.entries(r.accounts).map(([id, n]) => `${n} sessions to ${get().account(id)?.name ?? id.slice(0, 8)}`);
    return {
      title: `Sync ${r.changes} sessions between your accounts?`,
      text: ["• " + lines.join("\n• "), "A backup is made first. Claude quits during the sync and opens again. Accounts that are not marked as mine are not touched."].join("\n\n"),
      ok: "Sync",
    } satisfies ConfirmText;
  },
  notificationsAllowed: () => true,

  run: async () => ({ ok: true, output: "{}" }),
  refresh: async () => {},
  windowFocused: async () => {},
  recover: async () => { await get().perform("Repairing an unfinished switch…", []); },
  refreshLiveUsage: async () => {},
  tick: async () => {},
  perform: async (label) => { set({ busy: label, banner: null }); await wait(600); set({ busy: null }); return {}; },
  dismissBanner: () => set({ banner: null }),
  setShowHidden: (v) => set({ showHidden: v }),
  setUsageWarning: (on) => set({ usageWarningOn: on }),
  setLaunchAtLogin: async (on) => { set({ launchAtLogin: on }); },
  setKeepRunning: async (on) => { set({ keepRunning: on }); },
  setShortcut: (key, on) => set((s) => ({ shortcuts: { ...s.shortcuts, [key]: on } })),
  answerStarRequest: () => set({ showStarRequest: false }),
  closeWhatsNew: () => set({ whatsNewVersion: null }),
  openGitHub: () => {},

  requestSwitch: async (a, target) => {
    const t = target ?? get().switchChoices(a).primary ?? "desktop";
    set({ pendingSwitch: a, pendingTarget: t, pendingSessions: t !== "desktop" && get().status?.cliRunning ? DEMO_SESSIONS : [] });
  },
  cancelSwitch: () => set({ pendingSwitch: null, pendingSessions: [] }),
  confirmSwitch: async () => {
    const a = get().pendingSwitch;
    if (!a) return;
    const st = get().status;
    const target = get().pendingTarget;
    set({ pendingSwitch: null, pendingSessions: [] });
    const withCli = (x: Account): Account => (x.cli ? { ...x, cli: { ...x.cli, current: x.id === a.id } } : x);
    if (target === "cli") {
      await get().perform("Switching the CLI…", []);
      set((s) => ({
        status: s.status ? { ...s.status, cliCurrent: a.id, cliRunning: false, accounts: s.status.accounts.map(withCli) } : s.status,
        banner: { kind: "success", text: `The CLI now uses ${a.name}. 2 claude sessions were quit. To open them again, run:\ncd ~/code/billing-api && claude --continue\ncd ~/code/web && claude --continue` },
      }));
      return;
    }
    await get().perform(`Switching to ${a.name}…`, []);
    if (!get().status) return;
    set((s) => ({
      status: st && s.status ? {
        ...s.status,
        current: a.id,
        ...(target === "both" ? { cliCurrent: a.id, cliRunning: false } : {}),
        accounts: s.status.accounts.map((x) => {
          const y = { ...x, current: x.id === a.id, switchedAt: x.id === a.id ? Math.floor(Date.now() / 1000) : x.switchedAt };
          return target === "both" ? withCli(y) : y;
        }),
      } : s.status,
      banner: { kind: "success", text: `Signed in as ${a.name}.${target === "both" ? " The CLI uses it too." : ""}` },
    }));
  },
  switchToNext: async () => {
    const s = get();
    const mine = s.visibleAccounts.filter((a) => a.owned && a.savedLogin && !a.current);
    if (mine.length > 0) await s.requestSwitch(mine[0]);
  },
  addAccount: async () => { await get().perform("Saving your login…", []); set({ banner: { kind: "info", text: "Sign in to the new account in Claude. The app saves the login within 5 minutes, or when you switch." } }); },
  signInToSave: async (a) => { await get().perform(`Signing in to ${a.name}…`, []); set({ banner: { kind: "info", text: `Now sign in to ${a.name} in Claude. The app waits for the sign-in.` } }); },
  syncNow: async () => set({ syncPreview: DEMO_SYNC }),
  cancelSync: () => set({ syncPreview: null }),
  confirmSync: async () => { set({ syncPreview: null }); await get().perform("Syncing sessions…", []); set({ banner: { kind: "success", text: "23 sessions synced." } }); },
  setOwned: async (a, mine) => set((s) => (s.status ? { status: { ...s.status, accounts: s.status.accounts.map((x) => (x.id === a.id ? { ...x, owned: mine } : x)) } } : s)),
  loadBackups: async () => {},
  restore: async (b) => { await get().perform(`Restoring ${b.name}…`, []); set({ banner: { kind: "success", text: `Restored ${get().backupTitle(b)}. The previous state was backed up first.` } }); },
  backup: async () => {
    await get().perform("Backing up…", []);
    set((s) => ({
      backups: [{ name: "2026-12-16", kind: "daily", time: "2026-12-16", sessions: 307, modified: Math.floor(Date.now() / 1000), account: null }, ...s.backups],
      banner: { kind: "success", text: "Backup saved to ~/Backups/claude-sessions/2026-12-16." },
    }));
  },
  rename: async (a, name) => set((s) => (s.status ? { status: { ...s.status, accounts: s.status.accounts.map((x) => (x.id === a.id ? { ...x, name } : x)) } } : s)),
  forget: async (a) => set((s) => (s.status ? {
    status: { ...s.status, accounts: s.status.accounts.map((x) => (x.id === a.id ? { ...x, savedLogin: false, savedAt: 0, savedMode: "" } : x)) },
    banner: { kind: "success", text: `Forgot the saved login of ${a.name}. Its sessions stay.` },
  } : s)),
  cliAdd: async () => {
    await get().perform("Saving the CLI login…", []);
    set((s) => ({
      status: s.status ? { ...s.status, cliCurrent: "", accounts: s.status.accounts.map((x) => (x.cli ? { ...x, cli: { ...x.cli, current: false } } : x)) } : s.status,
      banner: { kind: "info", text: "The claude CLI is signed out on this computer only. Run claude and sign in with the other account (/login). The app saves that login within 5 minutes. Do not use /logout: it ends the login on the server, and its saved copy stops working too." },
    }));
  },
  cliForget: async (a) => set((s) => (s.status ? {
    status: { ...s.status, accounts: s.status.accounts.map((x) => (x.id === a.id && x.cli ? { ...x, cli: { ...x.cli, saved: false, savedAt: 0 } } : x)) },
  } : s)),
  remove: async (a) => set((s) => (s.status ? {
    status: { ...s.status, accounts: s.status.accounts.filter((x) => x.id !== a.id) },
    banner: { kind: "success", text: `Removed ${a.name}. Its sessions moved into the backups.` },
  } : s)),
  setHidden: async (a, hide) => set((s) => {
    if (!s.status) return s;
    const hidden = hide ? [...new Set([...s.status.settings.hidden, a.id])] : s.status.settings.hidden.filter((id) => id !== a.id);
    return { status: { ...s.status, settings: { ...s.status.settings, hidden }, accounts: s.status.accounts.map((x) => (x.id === a.id ? { ...x, hidden: hide } : x)) } };
  }),
  setPinned: async (a, pin) => set((s) => {
    if (!s.status) return s;
    const pinned = pin ? [...new Set([...s.status.settings.pinned, a.id])] : s.status.settings.pinned.filter((id) => id !== a.id);
    return { status: { ...s.status, settings: { ...s.status.settings, pinned } } };
  }),
  reorder: async (ids, to) => set((s) => {
    if (!s.status) return s;
    return { status: { ...s.status, settings: { ...s.status.settings, order: orderAfterMove(s.status, ids, to) } } };
  }),
  set: async (key, value) => set((s) => (s.status ? { status: { ...s.status, settings: { ...s.status.settings, [key]: value } } } : s)),
  setNumber: async (key, value) => set((s) => (s.status ? { status: { ...s.status, settings: { ...s.status.settings, [key]: value } } } : s)),
  open: async () => {},
  checkForUpdate: async () => { await get().perform("Checking for updates…", []); set({ update: { available: false, latest: "v1.3.0", url: "https://github.com/himkit/claude-accounts/releases", error: null } }); },
  installUpdate: async () => { set({ update: { available: false, latest: null, url: null, error: null } }); },
  uninstall: async () => { set({ banner: { kind: "success", text: "The command link is removed. Saved logins, settings and backups stay." } }); },
  finishWelcome: () => set({ welcomeDone: true }),
  copyDebugReport: async () => {
    const text = "Report copied. It has no emails and no account IDs.";
    try { await navigator.clipboard.writeText("Claude Accounts debug report (demo)"); } catch { /* clipboard needs permission */ }
    return text;
  },
  openLog: async () => {},
  openFolder: async () => {},
  openClaude: async () => {},
  copyAccountId: async (a) => set({ banner: { kind: "success", text: `The account ID of ${a.name} is copied.` } }),
}));

// A zustand update copies the getters above as plain values, so derive the lists again after each change.
store.subscribe((s, old) => {
  if (s.status === old.status && s.showHidden === old.showHidden) return;
  const st = s.status;
  store.setState({
    accounts: st ? panelOrder(st, true) : [],
    visibleAccounts: st ? panelOrder(st, s.showHidden) : [],
    hiddenCount: st?.settings.hidden.length ?? 0,
    current: st?.accounts.find((a) => a.id === st.current) ?? null,
  });
});

export const useAppStore: UseAppStore = store;
