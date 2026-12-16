// Dev mock of the store: the demo data of scripts/demo/claude-switch (README screenshots).
// It reads and writes no files and runs no engine, so `npm run dev` works in a plain browser.
// The real store is store/useStore.ts; both satisfy store/contract.ts.

import { create } from "zustand";
import { liveUsageReason, relative, resetTime, usageBarLabel } from "~/core/format";
import type { Account, CachedUsage, LiveRowState, Status, SyncResult, UsageBar } from "~/core/types";
import type { AppStore, ConfirmText, UseAppStore } from "./contract";

const A = "aaaa1111-0000-4000-8000-000000000001";
const S = "bbbb2222-0000-4000-8000-000000000002";
const J = "cccc3333-0000-4000-8000-000000000003";
const T = "dddd4444-0000-4000-8000-000000000004";
const now = Math.floor(Date.now() / 1000);

export const DEMO_STATUS: Status = {
  current: A,
  signedIn: true,
  claudeRunning: true,
  claudeVersion: "1.0.1307",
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
    order: [A, J, T],
    pinned: [S],
    liveUsage: true,
  },
  accounts: [
    {
      id: A, name: "alex@example.com", sessions: 142, lastUsed: now - 60, savedLogin: true, savedAt: now - 240, savedMode: "auto",
      current: true, hidden: false, owned: true, switchedAt: now - 3600,
      details: { email: "alex@example.com", displayName: "Alex", plan: "Max 5x", orgName: null },
      limit: { window: "5h", hitAt: now - 2 * 86400, resets: "9pm", resetsAt: now - 2 * 86400 + 9000 },
    },
    {
      id: S, name: "sam@example.com (Team)", sessions: 128, lastUsed: now - 7200, savedLogin: true, savedAt: now - 7200, savedMode: "switch",
      current: false, hidden: false, owned: true, switchedAt: now - 7200,
      details: { email: "sam@example.com", displayName: "Sam", plan: "Team (5x)", orgName: "Example Co" },
      limit: { window: "5h", hitAt: now - 1800, resets: "4:50pm", resetsAt: now + 5400 },
    },
    {
      id: J, name: "jordan@example.com", sessions: 37, lastUsed: now - 3 * 86400, savedLogin: true, savedAt: now - 3 * 86400, savedMode: "switch",
      current: false, hidden: false, owned: false, switchedAt: now - 3 * 86400,
      details: { email: "jordan@example.com", displayName: "Jordan", plan: "Pro", orgName: null },
      limit: { window: "week", hitAt: now - 86400, resets: "Mon 8:30pm", resetsAt: now + 3 * 86400 },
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

function liveState(id: string, cache: Record<string, CachedUsage>): LiveRowState | null {
  const u = cache[id];
  if (!u) return null;
  const bars: UsageBar[] = u.limits
    .filter((l) => l.resetsAt == null || l.resetsAt > now)
    .map((l) => ({
      label: usageBarLabel(l.kind, l.label),
      percent: l.percent,
      resetText: l.resetsAt == null ? null : resetTime(l.resetsAt, now),
    }));
  return { kind: "bars", bars, lastRead: u.error ? `Last read ${relative(u.readAt, now)}` : null, reason: u.error ? liveUsageReason(u.error) : null };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useAppStore: UseAppStore = create<AppStore>()((set, get) => ({
  status: DEMO_STATUS,
  busy: null,
  banner: null,
  showHidden: false,
  backups: [
    { name: "2026-11-09", kind: "daily", time: "2026-11-09", sessions: 307, modified: now - 3600, account: null },
    { name: "2026-11-08", kind: "daily", time: "2026-11-08", sessions: 301, modified: now - 90000, account: null },
    { name: "2026-11-07", kind: "pre-restore", time: "2026-11-07", sessions: 296, modified: now - 176400, account: null },
  ],
  update: { available: true, latest: "v1.3.1", url: "https://github.com/himkit/claude-accounts/releases/tag/v1.3.1", error: null },
  liveCache: DEMO_LIVE,
  liveUsageProblem: null,
  pendingSwitch: null,
  syncPreview: null,
  launchAtLogin: false,
  keepRunning: true,
  shortcuts: { openPanel: true, nextAccount: true },
  usageWarningOn: true,
  successfulSwitches: 3,
  showStarRequest: true,
  whatsNewVersion: "1.3.0",
  welcomeDone: false,
  platform: "macos",
  appVersion: "1.3.0",

  get accounts() { return panelOrder(DEMO_STATUS, true); },
  get visibleAccounts() { return panelOrder(DEMO_STATUS, get().showHidden); },
  get hiddenCount() { return DEMO_STATUS.settings.hidden.length; },
  get current() { return DEMO_STATUS.accounts.find((a) => a.id === DEMO_STATUS.current) ?? null; },
  get wrongAccountHint() { return null; },
  get emphasizedSwitchId() {
    const s = get();
    const activeMax = Math.max(0, ...(liveState(DEMO_STATUS.current, DEMO_LIVE)?.kind === "bars" ? (liveState(DEMO_STATUS.current, DEMO_LIVE) as { bars: UsageBar[] }).bars.map((b) => b.percent) : [0]));
    if (activeMax < 70) return null;
    return s.visibleAccounts.filter((a) => !a.current && a.savedLogin)
      .map((a) => ({ a, m: s.maxUsage(a) }))
      .filter((x): x is { a: Account; m: number } => x.m != null)
      .sort((x, y) => x.m - y.m)[0]?.a.id ?? null;
  },
  isPinned: (a) => DEMO_STATUS.settings.pinned.includes(a.id),
  account: (id) => DEMO_STATUS.accounts.find((a) => a.id === id) ?? null,
  maxUsage: (a) => {
    const st = liveState(a.id, get().liveCache);
    return st?.kind === "bars" && st.bars.length ? Math.max(...st.bars.map((b) => b.percent)) : null;
  },
  liveState: (id) => (DEMO_STATUS.settings.liveUsage ? liveState(id, get().liveCache) : null),
  resetLine: (id) => {
    const a = get().account(id);
    if (!a?.limit?.resetsAt || a.limit.resetsAt < now) return null;
    return `${a.limit.window === "week" ? "Weekly" : "5-hour"} limit resets ${resetTime(a.limit.resetsAt, now)}`;
  },
  pausedSubtitle: (p) => `Stopped ${p.stoppedAt.slice(11, 16)} · resets ${p.resets}`,
  canRemove: (a) => !a.current,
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
  refreshLiveUsage: async () => {},
  tick: async () => {},
  perform: async (label) => { set({ busy: label, banner: null }); await wait(600); set({ busy: null }); return {}; },
  setShowHidden: (v) => set({ showHidden: v }),
  setUsageWarning: (on) => set({ usageWarningOn: on }),
  setLaunchAtLogin: async (on) => { set({ launchAtLogin: on }); },
  setKeepRunning: async (on) => { set({ keepRunning: on }); },
  setShortcut: (key, on) => set((s) => ({ shortcuts: { ...s.shortcuts, [key]: on } })),
  answerStarRequest: () => set({ showStarRequest: false }),
  closeWhatsNew: () => set({ whatsNewVersion: null }),
  openGitHub: () => {},

  requestSwitch: (a) => set({ pendingSwitch: a }),
  cancelSwitch: () => set({ pendingSwitch: null }),
  confirmSwitch: async () => {
    const a = get().pendingSwitch;
    if (!a) return;
    set({ pendingSwitch: null });
    await get().perform(`Switching to ${a.name}…`, []);
    set({ banner: { kind: "success", text: `Signed in as ${a.name}.` } });
  },
  switchToNext: async () => {},
  addAccount: async () => { await get().perform("Saving your login…", []); set({ banner: { kind: "info", text: "Sign in to the new account in Claude. The app saves the login within 5 minutes, or when you switch." } }); },
  signInToSave: async () => {},
  syncNow: async () => set({ syncPreview: DEMO_SYNC }),
  cancelSync: () => set({ syncPreview: null }),
  confirmSync: async () => { set({ syncPreview: null }); await get().perform("Syncing sessions…", []); set({ banner: { kind: "success", text: "23 sessions synced." } }); },
  setOwned: async () => {},
  loadBackups: async () => {},
  restore: async () => {},
  backup: async () => set({ banner: { kind: "success", text: "Backup saved to ~/Backups/claude-sessions/2026-12-16." } }),
  rename: async () => {},
  forget: async () => {},
  remove: async () => {},
  setHidden: async () => {},
  setPinned: async () => {},
  reorder: async () => {},
  set: async () => {},
  setNumber: async () => {},
  open: async () => {},
  checkForUpdate: async () => {},
  installUpdate: async () => {},
  uninstall: async () => {},
  finishWelcome: () => set({ welcomeDone: true }),
  copyDebugReport: async () => "Report copied. It has no emails and no account IDs.",
  openLog: async () => {},
}));
