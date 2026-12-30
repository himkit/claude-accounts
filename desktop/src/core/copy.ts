// The words of the confirmations and result banners, ported from Store.swift and Logic.swift so
// the dialogs say the same as the macOS app. The store runs no dialogs: the UI shows these, then
// calls the action. Pure functions; `now` is epoch seconds.
//
// Frozen contract file: changes go through the orchestrator so both lanes see them.

import { accountTitle, shortTitle } from "./format";
import { sessionLine, type Suggestion } from "./logic";
import type { Place, SwitchItem } from "./flow";
import type { Account, BackupInfo, Banner, CliSession, Status, SyncResult } from "./types";
import type { ConfirmText, Platform } from "~/store/contract";

const PLACE: Record<Place, string> = { desktop: "desktop app", cli: "CLI" };

/** The name of a place inside a sentence. */
export function placeText(p: Place): string {
  return PLACE[p];
}

/** "1 session" or "2 sessions". */
export function countSessions(n: number): string {
  return n === 1 ? "1 session" : `${n} sessions`;
}

/** What a switch of the desktop app does, in the review. */
export const desktopSwitchText = "The desktop app quits and opens again. Tasks that run in it stop.";

/** Above the list of claude sessions that must quit before the CLI can change. `wait`: only the user can
 * quit them (Windows). */
export function sessionsText(n: number, wait: boolean): string {
  const these = n === 1 ? "this claude session" : "these claude sessions";
  if (wait) return `Type /exit in ${these} first. The list updates by itself.`;
  const start = n === 1 ? "This claude session quits" : "These claude sessions quit";
  return `${start} first, so none can write its old login back. Work in progress stops, the conversations stay.`;
}

/** The button that confirms a switch or a sign-in: `verb` alone, or with the sessions that quit first. */
export function confirmLabel(verb: string, sessions: number, wait: boolean): string {
  if (sessions === 0) return verb;
  return wait ? `Waiting for ${countSessions(sessions)}` : `Quit ${countSessions(sessions)} and ${verb.toLowerCase()}`;
}

/** Step 1 of a sign-in: what saving the login in use and signing out does. */
export function signOutHereText(place: Place, store: string | undefined): string {
  return place === "desktop"
    ? "The desktop app quits and opens signed out. Tasks that run in it stop."
    : `Only on this computer. The saved CLI login keeps working, in ${cliStoreText(store)}.`;
}

export const noLogoutText = "Do not use /logout. It ends the login on the server, and the saved copy stops working too.";

/** The line above the commands that open quit claude sessions again. */
export function reopenText(commands: string[]): string {
  return commands.every((c) => c.startsWith("cd ")) ? "Open the conversations again:" : "Open the conversations again, in the folder of each one:";
}

/** Why another account is a better choice for a place now. */
export function suggestionText(x: Suggestion, from: string, to: string): string {
  return x.used === null
    ? `${from} is at its limit in the ${PLACE[x.place]}. ${to} is on no limit that the app knows of.`
    : `${from} is at its limit, or close to it, in the ${PLACE[x.place]}. ${to} has the most room, ${Math.round(x.used)}% used.`;
}

/** The result of a switch in one place, in one sentence without a period. */
export function resultTitle(x: SwitchItem, name: string): string {
  switch (x.state) {
    case "done":
      return `The ${PLACE[x.place]} now uses ${name}`;
    case "signin":
      return `${name} needs a new sign-in in the ${PLACE[x.place]}`;
    case "failed":
      return `The ${PLACE[x.place]} did not switch to ${name}`;
    case "skipped":
      return `The ${PLACE[x.place]} was not changed`;
  }
}

/** Where saved CLI logins are kept, for the dialogs: the engine's `cliStore`. */
export function cliStoreText(store: string | undefined): string {
  switch (store) {
    case "keychain":
      return "the Keychain";
    case "dpapi":
      return "a file encrypted for your Windows user";
    default:
      return "a file only your user can read";
  }
}

export function cliForgetConfirm(a: Account, store?: string): ConfirmText {
  return {
    title: `Forget the CLI login of ${accountTitle(a)}?`,
    text: `The saved CLI login of this account is deleted from ${cliStoreText(store)}. Its desktop login and sessions stay. If the CLI uses this account now, it stays signed in.`,
    ok: "Forget",
  };
}

/** Why the switch stopped: these claude sessions did not quit. */
export function sessionsStayedText(stuck: CliSession[]): string {
  const left = stuck.length === 1 ? "1 claude session did not quit" : `${stuck.length} claude sessions did not quit`;
  return `${left}: ${stuck.map(sessionLine).join(", ")}. Type /exit in its terminal, then try again.`;
}

export const noOwnedBanner: Banner = {
  kind: "info",
  text: "Mark your own accounts first: open the menu of an account, then Mark as mine.",
};

export const nothingToSyncBanner: Banner = { kind: "info", text: "All your accounts already have every session." };

/** Lines for the sync preview, for example "alex@example.com: 9 sessions". Accounts with 0 changes are left out. */
export function syncPreviewLines(s: Status, r: SyncResult): string[] {
  return Object.entries(r.accounts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([id, n]) => `${s.accounts.find((a) => a.id === id) ? accountTitle(s.accounts.find((a) => a.id === id)!) : id.slice(0, 8)}: ${n} sessions`);
}

/** Title and text of the sync confirmation. */
export function syncPrompt(s: Status, r: SyncResult): ConfirmText {
  const lines = syncPreviewLines(s, r).map((l) => "• " + l).join("\n");
  const first = s.settings.syncConfirmed ? "" : "This is your first sync. Check the numbers.\n\n";
  return {
    title: `Sync ${r.changes} sessions between your accounts?`,
    text: first + lines + "\n\nA backup is made first. The desktop app quits during the sync and opens again. Accounts that are not marked as mine are not touched.",
    ok: "Sync",
  };
}

export function forgetConfirm(a: Account): ConfirmText {
  return {
    title: `Forget the desktop login of ${accountTitle(a)}?`,
    text: "Its sessions and its CLI login stay. To switch the desktop app to this account again, you must sign in once more.",
    ok: "Forget",
  };
}

/** The desktop app and the claude CLI always keep their signed-in account, so neither can be removed. */
export function canRemove(a: Account): boolean {
  return !a.current && !(a.cli?.current ?? false);
}

/** Why `a` cannot be removed now, or null when it can. `status` is null before the first refresh. */
export function removeRefusal(status: Status | null, a: Account): string | null {
  if (!status) return "The app has not read the accounts yet. Try again in a moment.";
  if (a.current) return "The desktop app uses this account. Switch the desktop app to another account first.";
  return canRemove(a) ? null : "The CLI uses this account. Switch the CLI to another account first.";
}

export function removeConfirmation(a: Account): ConfirmText {
  return {
    title: `Remove ${accountTitle(a)}?`,
    text:
      "The app deletes the saved desktop login, the saved CLI login, the name and the settings of this account. " +
      "Sync no longer uses it. Its sessions move into the backups. " +
      `To get them back, restore "Removed account ${a.id.slice(0, 8)}" in Backups.\n\n` +
      "The account comes back only when you sign in to it again in the desktop app or the CLI.",
    ok: "Remove",
  };
}

export function restoreConfirm(b: BackupInfo): ConfirmText {
  return {
    title: `Restore the backup ${backupTitle(b)}?`,
    text: b.kind === "removed"
      ? "The sessions of the removed account come back. Newer session files stay. Other accounts do not change. The account comes back as not mine and without a saved desktop login."
      : "The session lists of all accounts go back to this backup. The current state is backed up first, so you can undo this. The desktop app quits and opens again.",
    ok: "Restore",
  };
}

export function renamePrompt(a: Account): { title: string; text: string; value: string; placeholder: string; ok: string } {
  return {
    title: "Name this account",
    text: "For example, its email address. Leave empty to remove the name.",
    value: a.name,
    placeholder: "name@example.com",
    ok: "Save",
  };
}

/** Pass 1: the update check opens the release page; the in-app updater comes in a later pass. */
export function installUpdateConfirm(tag: string): ConfirmText {
  return {
    title: `Get Claude Accounts ${tag}?`,
    text: "The release page opens in your browser. Download the file for your system and run it. Saved logins, settings and backups stay. Claude is not touched.",
    ok: "Open the release page",
  };
}

export function uninstallConfirm(platform: Platform, paths?: { base: string; backups: string }): ConfirmText {
  const base = paths?.base ?? (platform === "linux" ? "~/.local/share/claude-account-switcher" : "%APPDATA%\\Claude Account Switcher");
  const backups = paths?.backups ?? "~/Backups/claude-sessions";
  const how = platform === "windows"
    ? "To remove the app itself, use Settings → Apps → Installed apps."
    : "To remove the app itself, use your package manager.";
  return {
    title: "Remove the claude-switch command link?",
    text:
      `The claude-switch command no longer works in your terminals, and Claude Accounts closes. ${how} Claude and its sessions do not change.\n\n` +
      `These stay, so you can install again without losing anything:\n• Saved logins and settings: ${base}\n• Backups: ${backups}`,
    ok: "Remove the command link",
  };
}

/** Text for the result of `claude-switch recover`. */
export function recoverMessage(json: Record<string, unknown>): string | null {
  if (json.recovered !== true) return null;
  const step = (json.step as string) ?? "?";
  if (json.op === "remove") {
    return json.action === "finished"
      ? "A removal of an account stopped in the middle. It is now finished. Its sessions are in the backups."
      : "A removal of an account stopped before it changed anything. The account is unchanged.";
  }
  if (json.op === "cli-switch") {
    if (json.action === "unclear" && typeof json.message === "string") return json.message;
    return json.action === "finished"
      ? "A CLI switch stopped in the middle. It is now finished."
      : "A CLI switch stopped before it changed anything. The CLI is unchanged.";
  }
  switch (json.action) {
    case "rolled back":
      return `A switch stopped in the middle (after ${step}). The previous desktop login is back.`;
    case "finished":
      return `A switch stopped in the middle (after ${step}). It is now finished.`;
    default:
      return "A switch stopped before it changed anything. The desktop app is unchanged.";
  }
}

/** Warning about the Claude version or login layout, or null when all is known. */
export function guardBanner(s: Status): Banner | null {
  if (s.layoutProblems.length > 0) {
    return {
      kind: "error",
      text: `Switching is blocked. Claude ${s.claudeVersion} stores its login in a way this app does not know: ${s.layoutProblems.join("; ")}. Update Claude Accounts.`,
    };
  }
  if (!s.versionTested) {
    return {
      kind: "info",
      text: `Claude ${s.claudeVersion === "" ? "(unknown version)" : s.claudeVersion} is not tested yet. Its login layout looks the same, so switching works. The first good switch marks it as tested.`,
    };
  }
  return null;
}

/** Title and body of the notification for a paused session. */
export function notificationText(s: Status, p: { account: string; title: string; resets: string }): { title: string; body: string } {
  const who = s.accounts.find((a) => a.id === p.account)?.name || p.account.slice(0, 8);
  const reset = p.resets === "" ? "" : ` Resets ${p.resets}.`;
  return { title: "Usage limit reached", body: `"${p.title}" stopped on ${who}.${reset}` };
}

export function backupTitle(b: BackupInfo): string {
  switch (b.kind) {
    case "pre-restore":
      return `Before restore ${b.time ?? b.name}`;
    case "removed":
      return `Removed account ${b.account ?? "?"} (${b.time ?? b.name})`;
    default:
      return b.name;
  }
}

export { shortTitle };
