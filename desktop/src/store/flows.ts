// The two flows of the main window: switch accounts (choose → review → run → result) and sign in
// (one sheet for a new account and for a missing login). Part of the real store (useStore.ts); every
// change of files is an engine command.

import { labelOf } from "~/core/format";
import { resultTitle, sessionsStayedText } from "~/core/copy";
import { account, cliSaved, cliSupported, hasChoice, inUse } from "~/core/logic";
import { engineJson, parseCliQuit, parseCliSessions } from "~/core/parse";
import type { AppNotifier } from "~/core/notifier";
import type { Place, SwitchChoice, SwitchFlow, SwitchItem, SwitchStep } from "~/core/flow";
import type { CliSession } from "~/core/types";
import type { AppStore } from "./contract";

interface Context {
  get: () => AppStore;
  update: (patch: Partial<AppStore>) => void;
  notifier: AppNotifier;
  nowSec: () => number;
  sleep: (ms: number) => Promise<void>;
  recordSuccessfulSwitch: () => void;
}

type FlowActions = Pick<
  AppStore,
  "choose" | "cancelChoice" | "readSessions" | "startSwitch" | "closeResult" | "openSignIn" | "startSignIn" | "stopSignIn" | "closeSignIn"
>;

const SIGN_IN_WAIT = 15 * 60;

export function createFlows({ get, update, notifier, nowSec, sleep, recordSuccessfulSwitch }: Context): FlowActions {
  /** Grows when a sign-in stops, so its waiting loop ends. */
  let signInRun = 0;
  /** The CLI choice comes from the setting cliOnSwitch, so it follows the next desktop choice. */
  let cliFollows = false;
  /** The result on screen when a further switch (Try again, Switch back) stops at the review. */
  let previous: Extract<SwitchFlow, { kind: "done" }> | null = null;

  /** Windows: the sessions the user quit while the list was open, for the way to open them again. */
  let quitByUser: CliSession[] = [];
  const show = (open: CliSession[]) => {
    if (get().platform === "windows") quitByUser.push(...get().sessions.filter((x) => !open.some((y) => y.pid === x.pid)));
    update({ sessions: open });
  };
  const takeQuitByUser = (): CliSession[] => {
    const list = quitByUser;
    quitByUser = [];
    return list;
  };

  /** The claude sessions in terminals and editors; [] also when the engine cannot list them (it then
   * refuses the switch by itself). */
  async function openSessions(): Promise<CliSession[]> {
    const r = await get().run(["cli", "sessions"]);
    try {
      return r.ok ? parseCliSessions(r.output) : [];
    } catch {
      return [];
    }
  }

  /** The sessions that must quit now, or null when the user must look first: one is new since the list
   * on screen, or this is Windows, where only the user can quit them. */
  async function sessionsToQuit(): Promise<CliSession[] | null> {
    const open = await openSessions();
    const seen = new Set(get().sessions.map((x) => x.pid));
    const ask = open.length > 0 && (get().platform === "windows" || open.some((x) => !seen.has(x.pid)));
    show(open);
    return ask ? null : open;
  }

  /** Quit exactly `list`. `error` is null when all of them quit. */
  async function quitSessions(list: CliSession[]): Promise<{ quit: CliSession[]; error: string | null }> {
    if (list.length === 0) return { quit: [], error: null };
    const r = await get().run(["cli", "quit-sessions", ...list.map((x) => String(x.pid))]);
    if (!r.ok) return { quit: [], error: r.output };
    try {
      const q = parseCliQuit(r.output);
      return { quit: q.quit, error: q.ok ? null : sessionsStayedText(q.stillRunning) };
    } catch {
      return { quit: [], error: r.output };
    }
  }

  const label = (id: string): string => labelOf(id, get().accounts);

  async function startSwitch(asked?: SwitchChoice): Promise<void> {
    const choice = asked ?? get().choice;
    const st = get().status;
    if (!st || get().busy !== null || !hasChoice(choice)) return;
    const shown = get().flow;
    if (shown?.kind === "done") previous = shown;
    update({ busy: "Switching…", banner: null });
    let toQuit: CliSession[] = [];
    if (choice.cli) {
      const list = await sessionsToQuit();
      if (list === null) {
        update({ busy: null, choice, flow: null });
        return;
      }
      toQuit = list;
    }

    // After Try again or Switch back, the result keeps what is still true of the one before.
    const old = previous;
    previous = null;
    cliFollows = false;
    const kept = old?.items.filter((x) => (x.state === "done" || x.state === "signin") && !choice[x.place]) ?? [];
    const before = inUse(st);
    for (const x of kept) before[x.place] = old?.before[x.place];
    const steps: SwitchStep[] = [
      ...(toQuit.length > 0 ? (["quit"] as const) : []),
      ...(choice.desktop ? (["desktop", "verify"] as const) : []),
      ...(choice.cli ? (["cli"] as const) : []),
    ];
    const at = (step: SwitchStep) => update({ flow: { kind: "run", steps, at: steps.indexOf(step), choice } });
    const items: SwitchItem[] = [];
    const notes: string[] = [];
    const add = (place: Place, state: SwitchItem["state"], message: string | null = null) =>
      items.push({ place, id: choice[place]!, state, message });
    let quit = takeQuitByUser();
    let stopped = false; // a part failed in a way that leaves the rest undone

    update({ choice: {}, sessions: [] });
    if (toQuit.length > 0) {
      at("quit");
      const q = await quitSessions(toQuit);
      quit = [...quit, ...q.quit];
      if (q.error !== null) {
        stopped = true;
        if (choice.desktop) add("desktop", "skipped");
        add("cli", "failed", q.error);
      }
    }
    if (choice.desktop && !stopped) {
      at("desktop");
      // --no-cli only where the engine would switch the CLI by itself (the cliOnSwitch setting)
      const r = await get().run(["switch", choice.desktop, ...(st.settings.cliOnSwitch ? ["--no-cli"] : [])]);
      if (!r.ok) {
        stopped = true;
        add("desktop", "failed", r.output);
        if (choice.cli) add("cli", "skipped");
      } else {
        const out = engineJson(r.output);
        if (typeof out.shared === "number" && out.shared > 0) notes.push(`${out.shared} sessions shared.`);
        if (typeof out.warning === "string") notes.push(out.warning);
        at("verify");
        const v = await get().run(["verify", choice.desktop]);
        const checked = engineJson(v.output);
        if (checked.ok === true) add("desktop", "done");
        else add("desktop", "signin", typeof checked.message === "string" ? checked.message : v.output);
      }
    }
    if (choice.cli && !stopped) {
      at("cli");
      const r = await get().run(["cli", "switch", choice.cli]);
      if (r.ok) add("cli", "done");
      else add("cli", "failed", r.output);
    }

    await get().refresh();
    // A command can fail after its main step; refresh() then lets the engine finish it (recover).
    const now = get().status ? inUse(get().status!) : {};
    for (const x of items) {
      if (x.state === "failed" && now[x.place] === x.id) Object.assign(x, { state: "done", message: null });
    }
    const all = [...kept, ...items].sort((a, b) => (a.place === b.place ? 0 : a.place === "desktop" ? -1 : 1));
    update({ busy: null, flow: { kind: "done", items: all, notes, quit: [...(old?.quit ?? []), ...quit], before } });
    if (items.some((x) => x.place === "desktop" && x.state === "done")) recordSuccessfulSwitch();
    const lines = items.map((x) => resultTitle(x, label(x.id)) + ".");
    notifier.say(items.every((x) => x.state === "done") ? "Switched account" : "The switch is not complete", lines.join(" "));
  }

  /** A sign-in that stops after claude sessions quit for it still shows how to open them again. */
  function showQuit(quit: CliSession[]): void {
    if (quit.length > 0) update({ flow: { kind: "done", items: [], notes: [], quit, before: {} } });
  }

  /** Ask the engine until the user is signed in and the login is saved, for 15 minutes. */
  async function waitForSignIn(run: number): Promise<void> {
    const stopped = () => run !== signInRun;
    const patch = (p: Partial<NonNullable<AppStore["signIn"]>>) => {
      const f = get().signIn;
      if (f && !stopped()) update({ signIn: { ...f, ...p } });
    };
    const end = nowSec() + SIGN_IN_WAIT;
    while (nowSec() < end) {
      await sleep(3000);
      const f = get().signIn;
      if (!f || stopped()) return;
      let id = f.place === "desktop" ? f.id : null;
      if (id === null) {
        await get().refresh();
        if (stopped()) return;
        const st = get().status;
        id = (f.place === "cli" ? st?.cliCurrent : st?.signedIn ? st.current : "") || null;
        if (id === null) continue;
      }
      const r = await get().run(f.place === "desktop" ? ["save-login", id] : ["cli", "save"]);
      if (stopped()) return;
      const out = engineJson(r.output);
      if (!r.ok) {
        if (f.place === "cli") continue; // the CLI writes its account before its tokens: ask again
        patch({ phase: "failed", message: r.output });
        return;
      }
      if (f.place === "desktop" && out.saved !== true) {
        patch({ message: typeof out.message === "string" ? out.message : null }); // signed in to another account
        continue;
      }
      const savedId = typeof out.account === "string" ? out.account : id;
      if (f.id !== null && savedId !== f.id) { // only the CLI: the desktop command checks the account itself
        patch({ message: `The CLI is signed in to ${label(savedId)}, and that login is saved. Type /login again and sign in to ${label(f.id)}.` });
        continue;
      }
      await get().refresh();
      patch({ phase: "saved", savedId, message: null });
      if (!stopped()) notifier.say("Login saved", `The ${f.place === "cli" ? "CLI" : "desktop"} login of ${label(savedId)} is saved.`);
      return;
    }
    patch({ phase: "failed", message: "No sign-in in 15 minutes." });
  }

  return {
    async choose(place, id) {
      const st = get().status;
      if (!st || get().busy !== null) return;
      const now = inUse(st);
      const choice: SwitchChoice = { ...get().choice, [place]: id };
      if (now[place] === id) delete choice[place];
      if (place === "desktop" && cliFollows) delete choice.cli;
      cliFollows = false;
      previous = null;
      const a = account(st, id);
      // "Switch the CLI with the desktop app": the CLI follows, and the user sees it before the switch.
      if (choice.desktop === id && place === "desktop" && st.settings.cliOnSwitch && a && cliSupported(st) && cliSaved(a) && now.cli !== id) {
        choice.cli = id;
        cliFollows = true;
      }
      update({ choice, flow: null, banner: null });
      await get().readSessions();
    },

    cancelChoice() {
      if (get().busy !== null) return;
      takeQuitByUser();
      update({ choice: {}, sessions: [], flow: previous });
      cliFollows = false;
      previous = null;
    },

    async readSessions() {
      const wanted = () => get().choice.cli !== undefined || (get().signIn?.place === "cli" && get().signIn?.phase === "ready");
      const list = wanted() ? await openSessions() : [];
      if (get().busy !== null) return;
      if (wanted()) show(list);
      else update({ sessions: [] });
    },

    startSwitch,

    closeResult() {
      if (get().flow?.kind === "done") update({ flow: null });
    },

    async openSignIn(place, id = null) {
      const st = get().status;
      if (get().busy !== null) return;
      const before = (st ? inUse(st)[place] : undefined) ?? null;
      previous = null;
      cliFollows = false;
      takeQuitByUser();
      update({ signIn: { place, id, before, phase: "ready", savedId: null, message: null, quit: [] }, choice: {}, flow: null, sessions: [] });
      await get().readSessions();
    },

    async startSignIn() {
      const f = get().signIn;
      if (!f || get().busy !== null || (f.phase !== "ready" && f.phase !== "failed")) return;
      const run = ++signInRun;
      if (f.phase === "ready") {
        let quit = f.quit;
        update({ busy: "Saving the login in use…", banner: null, signIn: { ...f, phase: "saving", message: null } });
        const back = (message: string | null) => update({ busy: null, signIn: { ...f, quit, message } });
        if (f.place === "cli") {
          const list = await sessionsToQuit();
          if (list === null) return back(null);
          const q = await quitSessions(list);
          quit = [...quit, ...takeQuitByUser(), ...q.quit];
          if (q.error !== null) {
            back(q.error);
            return get().readSessions();
          }
        }
        const r = await get().run(f.place === "cli" ? ["cli", "add"] : ["add"]);
        await get().refresh();
        if (!r.ok) return back(r.output);
        update({ signIn: { ...f, quit } });
      }
      update({ busy: null, sessions: [], signIn: { ...get().signIn!, phase: "waiting", message: null } });
      await waitForSignIn(run);
    },

    async stopSignIn() {
      const f = get().signIn;
      if (!f || f.phase === "saving") return;
      signInRun++;
      update({ signIn: null, sessions: [] });
      showQuit(f.quit);
      if (f.before) await startSwitch({ [f.place]: f.before });
    },

    closeSignIn() {
      const f = get().busy === null ? get().signIn : null;
      if (!f || (f.phase !== "ready" && f.phase !== "saved")) return;
      update({ signIn: null, sessions: [] });
      if (f.phase === "ready") showQuit(f.quit); // the saved step showed them already
    },
  };
}
