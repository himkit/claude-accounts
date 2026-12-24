// The demo for `npm run dev` in a plain browser: the real store (useStore.ts) with a pretend engine that
// keeps the demo data of the README screenshots in memory. It reads and writes no files.
//
// URL parameters:
//   scene=main|welcome|empty|busy|hidden   the data set
//   os=windows                             the user quits the claude sessions; here they end by themselves
//   fail=cli|desktop|login                 that part of a switch fails
//   dialog=switch|sync|signin|signinCli|add   open that step (other dialogs: store/ui.ts)
// `window.__demo = { scene }` set before load works too. `?theme=light|dark` is read by main.tsx.

import { create } from "zustand";
import type { Engine } from "~/core/engine";
import { createNotifier } from "~/core/notifier";
import { createPrefs, memoryStorage } from "~/core/prefs";
import type { Account, CachedUsage, CliSession, EngineResult, Status } from "~/core/types";
import type { AppStore, UseAppStore } from "./contract";
import { createAppStore } from "./useStore";

const A = "aaaa1111-0000-4000-8000-000000000001";
const S = "bbbb2222-0000-4000-8000-000000000002";
const J = "cccc3333-0000-4000-8000-000000000003";
const T = "dddd4444-0000-4000-8000-000000000004";
const now = Math.floor(Date.now() / 1000);

const DEMO_SESSIONS: CliSession[] = [
  { pid: 11, cwd: "~/code/billing-api", app: "GNOME Terminal" },
  { pid: 12, cwd: "~/code/web", app: "Visual Studio Code" },
];

const DEMO_STATUS: Status = {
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

const DEMO_LIVE: Record<string, CachedUsage> = {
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

const NEW: Account = {
  id: "eeee5555-0000-4000-8000-000000000005", name: "robin@example.com", sessions: 0, lastUsed: 0, savedLogin: false, savedAt: 0, savedMode: "",
  current: false, hidden: false, owned: false, switchedAt: 0,
  details: { email: "robin@example.com", displayName: "Robin", plan: "Pro", orgName: null }, limit: null,
};

const q = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const scene = (globalThis as { __demo?: { scene?: string } }).__demo?.scene ?? q.get("scene") ?? "main";
const windows = q.get("os") === "windows";
const fail = q.get("fail");
const dialog = q.get("dialog");

function demoEngine(): Engine {
  const st = structuredClone(DEMO_STATUS);
  // Windows does not tell the folder of another process.
  let sessions = DEMO_SESSIONS.map((x) => (windows ? { ...x, cwd: "", app: "Windows Terminal" } : x));
  /** The account the pretend user signs in to next, for each place. */
  const next: Record<"desktop" | "cli", number> = { desktop: 0, cli: 0 };
  if (scene === "empty") Object.assign(st, { accounts: [], paused: [], current: "", signedIn: false, cliCurrent: "" });
  if (scene === "hidden") {
    st.settings.hidden = [T];
    st.accounts = st.accounts.map((a) => (a.id === T ? { ...a, hidden: true } : a));
  }
  const time = () => Math.floor(Date.now() / 1000);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const ok = (o: object = { ok: true }): EngineResult => ({ ok: true, output: JSON.stringify(o) });
  const no = (output: string): EngineResult => ({ ok: false, output });
  const change = (id: string, f: (a: Account) => Account) => {
    st.accounts = st.accounts.map((a) => (a.id === id ? f(a) : a));
  };
  const useDesktop = (id: string) => {
    st.current = id;
    st.signedIn = id !== "";
    st.accounts = st.accounts.map((a) => ({ ...a, current: a.id === id }));
  };
  const useCli = (id: string) => {
    st.cliCurrent = id;
    st.accounts = st.accounts.map((a) => (a.cli || a.id === id ? { ...a, cli: { saved: false, savedAt: 0, ...a.cli, current: a.id === id } } : a));
  };
  /** The pretend user signs in 5 s after the sign-out: to the account the sheet asks for, or a new one. */
  const signsIn = (place: "desktop" | "cli") => {
    if (!next[place] || Date.now() < next[place]) return;
    next[place] = 0;
    let a = st.accounts.find((x) => x.id === (store.getState().signIn?.id ?? NEW.id));
    if (!a) st.accounts = [...st.accounts, (a = { ...NEW })];
    (place === "desktop" ? useDesktop : useCli)(a.id);
  };

  async function run(args: string[]): Promise<EngineResult> {
    const [cmd, id] = args;
    const list = (key: "hidden" | "pinned", on: boolean) => {
      st.settings[key] = on ? [...new Set([...st.settings[key], id])] : st.settings[key].filter((x) => x !== id);
    };
    if (!["status", "tick", "cli"].includes(cmd) || args[1] === "switch" || args[1] === "add") await wait(700);
    switch (cmd) {
      case "status":
        signsIn("desktop");
        signsIn("cli");
        return ok({ ...st, cliRunning: sessions.length > 0 });
      case "switch":
        if (fail === "desktop") return no("Claude did not quit. Nothing was changed.");
        useDesktop(id);
        change(id, (a) => ({ ...a, switchedAt: time() }));
        return ok({ ok: true, account: id, shared: 0 });
      case "verify":
        return ok(fail === "login" ? { ok: false, message: "Claude did not stay signed in. The saved login may have expired. Sign in again in Claude; the app saves the new login." } : { ok: true });
      case "add":
        useDesktop("");
        next.desktop = Date.now() + 5000;
        return ok();
      case "save-login":
        if (next.desktop && Date.now() >= next.desktop) {
          next.desktop = 0;
          useDesktop(id);
        }
        if (st.current !== id) return ok({ ok: true, saved: false, waiting: true });
        change(id, (a) => ({ ...a, savedLogin: true, savedAt: time(), savedMode: "signin" }));
        return ok({ ok: true, saved: true, match: true, account: id });
      case "cli":
        switch (args[1]) {
          case "sessions":
            return ok({ sessions });
          case "quit-sessions": {
            await wait(700);
            const quit = sessions.filter((x) => args.includes(String(x.pid)));
            sessions = sessions.filter((x) => !quit.includes(x));
            return ok({ ok: true, quit, stillRunning: [] });
          }
          case "switch":
            if (fail === "cli") return no("Cannot read the saved CLI login. Nothing was changed.");
            useCli(args[2]);
            return ok({ ok: true, account: args[2] });
          case "add":
            useCli("");
            next.cli = Date.now() + 5000;
            return ok({ ok: true, saved: null });
          case "save":
            if (!st.cliCurrent) return no("The claude CLI is not signed in. Run claude, then /login.");
            change(st.cliCurrent, (a) => ({ ...a, cli: { saved: true, savedAt: time(), current: true } }));
            return ok({ ok: true, account: st.cliCurrent });
          case "forget":
            change(args[2], (a) => ({ ...a, cli: { saved: false, savedAt: 0, current: a.cli?.current ?? false } }));
        }
        return ok();
      case "forget":
        change(id, (a) => ({ ...a, savedLogin: false, savedAt: 0, savedMode: "" }));
        return ok();
      case "remove":
        st.accounts = st.accounts.filter((a) => a.id !== id);
        return ok({ ok: true, backup: `removed-${id.slice(0, 8)}` });
      case "label":
        change(id, (a) => ({ ...a, name: args[2] }));
        return ok();
      case "mine":
      case "not-mine":
        change(id, (a) => ({ ...a, owned: cmd === "mine" }));
        return ok();
      case "hide":
      case "unhide":
        list("hidden", cmd === "hide");
        change(id, (a) => ({ ...a, hidden: cmd === "hide" }));
        return ok();
      case "pin":
      case "unpin":
        list("pinned", cmd === "pin");
        return ok();
      case "order":
        st.settings.order = args.slice(1);
        return ok();
      case "set":
        Object.assign(st.settings, { [id]: /^\d+$/.test(args[2]) ? Number(args[2]) : args[2] === "true" });
        return ok();
      case "sync":
        return ok({ changes: 23, accounts: { [A]: 9, [S]: 14 }, skipped: [J, T], dryRun: args.includes("--dry-run") });
      case "backups":
        return ok({
          backups: [
            { name: "2026-11-09", kind: "daily", time: "2026-11-09", sessions: 307, modified: now - 3600, account: null },
            { name: "2026-11-08", kind: "daily", time: "2026-11-08", sessions: 301, modified: now - 90000, account: null },
            { name: "2026-11-07", kind: "pre-restore", time: "2026-11-07", sessions: 296, modified: now - 176400, account: null },
          ],
        });
      case "backup":
        return ok({ path: "~/Backups/claude-sessions/2026-11-10" });
      case "restore":
        return ok({ ok: true, undo: "2026-11-10" });
      case "update-check":
        return ok({ available: true, latest: "v1.3.1", url: "https://github.com/himkit/claude-accounts/releases/tag/v1.3.1", error: null });
      default:
        return ok();
    }
  }
  if (windows) {
    // The pretend user types /exit in one terminal after the other.
    const exit = () => { sessions = sessions.slice(1); };
    setTimeout(exit, 8000);
    setTimeout(exit, 12000);
  }
  return {
    run,
    liveUsageFetch: async () => Object.fromEntries(Object.entries(DEMO_LIVE).map(([id, u]) => [id, { ok: u.error === null, limits: u.limits, error: u.error }])),
    platform: async () => (windows ? "windows" : "linux"),
    appVersion: async () => "1.3.0",
    enginePath: async () => "~/claude-accounts/engine/claude-switch",
    openPath: async () => undefined,
    setKeepRunning: async () => undefined,
  };
}

const prefs = createPrefs(memoryStorage());
prefs.setWelcomeDone(scene !== "welcome");
prefs.setLiveCache(DEMO_LIVE);
const store = create<AppStore>()(
  createAppStore({
    engine: demoEngine(),
    prefs,
    notifier: createNotifier({ prefs, send: () => undefined, isPermissionGranted: async () => false, requestPermission: async () => "denied" }),
    copyText: async (text) => { await navigator.clipboard?.writeText(text).catch(() => undefined); },
    openUrl: async () => undefined,
    appVersion: "1.3.0",
    platform: windows ? "windows" : "linux",
  }),
);

void (async () => {
  store.setState({ enginePath: "~/claude-accounts/engine/claude-switch", whatsNewVersion: q.has("whatsnew") ? "1.3.0" : null });
  const s = store.getState;
  await s().refresh();
  await s().checkForUpdate();
  await s().loadBackups();
  if (scene === "busy") store.setState({ busy: "Syncing sessions…" });
  if (dialog === "switch") await s().choose("cli", A);
  if (dialog === "sync") await s().syncNow();
  if (dialog === "add") await s().openSignIn("desktop");
  if (dialog === "signin") await s().openSignIn("desktop", T);
  if (dialog === "signinCli") await s().openSignIn("cli", J);
})();

export const useAppStore: UseAppStore = store;
