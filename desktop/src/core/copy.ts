// The words of the confirmations and result banners, ported from Store.swift and Logic.swift so
// the dialogs say the same as the macOS app. The store runs no dialogs: the UI shows these, then
// calls the action. Pure functions; `now` is epoch seconds.
//
// Frozen contract file: changes go through the orchestrator so both lanes see them.

import { accountTitle, shortTitle } from "./format";
import type { Account, BackupInfo, Banner, CliSession, Status, SwitchTarget, SyncResult } from "./types";
import type { ConfirmText, Platform } from "~/store/contract";

export function switchConfirm(a: Account, target: SwitchTarget = "desktop", sessions: CliSession[] = []): ConfirmText {
  const quit = target !== "desktop" && sessions.length > 0;
  const n = sessions.length === 1 ? "1 claude session" : `${sessions.length} claude sessions`;
  const quitText = quit
    ? `\n\n${n} in your terminals quit first, so none can write its old login back. Work in progress in them stops, for example a running build. The conversations are kept: open one again with claude --continue in its folder.`
    : "";
  if (target === "cli") {
    return {
      title: quit ? `Quit ${n}, then switch the CLI to ${accountTitle(a)}?` : `Switch the CLI to ${accountTitle(a)}?`,
      text: "New claude sessions in your terminals use this account. The desktop app does not change." + quitText,
      ok: quit ? "Quit and Switch" : "Switch CLI",
    };
  }
  const both = target === "both";
  return {
    title: quit
      ? `Quit ${n}, then switch the desktop app and the CLI to ${accountTitle(a)}?`
      : both ? `Switch the desktop app and the CLI to ${accountTitle(a)}?` : `Switch to ${accountTitle(a)}?`,
    text:
      "Claude quits, loads the saved login of this account, and opens again. Your current login is saved first, so you can switch back at any time.\n\nRunning tasks in Claude stop. Finish them first." +
      (both ? "\n\nThe claude CLI in your terminals switches too." : "") + quitText,
    ok: quit ? "Quit and Switch" : "Switch",
  };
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

export function cliAddConfirm(store?: string): ConfirmText {
  return {
    title: "Add a CLI login?",
    text:
      `The app saves the claude CLI login you use now (in ${cliStoreText(store)}), then signs the CLI out on this computer only.\n\n` +
      "Then run claude in a terminal and sign in with the other account (/login). The app saves that login within 5 minutes.\n\n" +
      "Do not use /logout in claude: it ends the login on the server, and its saved copy stops working too.",
    ok: "Continue",
  };
}

export function cliForgetConfirm(a: Account, store?: string): ConfirmText {
  return {
    title: `Forget the CLI login of ${accountTitle(a)}?`,
    text: `The saved CLI login of this account is deleted from ${cliStoreText(store)}. Its desktop login and sessions stay. If the CLI uses this account now, it stays signed in.`,
    ok: "Forget",
  };
}

/** " 2 claude sessions were quit. To open them again, run:\ncd … && claude --continue", or "". */
export function resumeText(quit: CliSession[], commands: string[]): string {
  if (quit.length === 0) return "";
  const n = quit.length === 1 ? "1 claude session was" : `${quit.length} claude sessions were`;
  return ` ${n} quit. To open them again, run:\n` + commands.join("\n");
}

/** The banner when a claude session did not quit, so the CLI did not switch. */
export function sessionsStayedText(stuck: CliSession[], lines: string[]): string {
  const left = stuck.length === 1 ? "1 claude session did not quit" : `${stuck.length} claude sessions did not quit`;
  return `${left}, so the CLI did not switch: ${lines.join(", ")}. Quit it in its terminal (type /exit), then switch again.`;
}

export const addAccountConfirm: ConfirmText = {
  title: "Add another account?",
  text: "Claude quits, saves your current login, and opens signed out. Sign in with the other account. The app saves that login too, so you can switch with one click.",
  ok: "Continue",
};

export function signInToSaveConfirm(a: Account): ConfirmText {
  return {
    title: `Sign in to ${accountTitle(a)}?`,
    text: `Claude quits and opens signed out. Your login is saved first.\n\nThen sign in to ${accountTitle(a)} in Claude. The app saves that login and tells you.\n\nRunning tasks in Claude stop.`,
    ok: "Continue",
  };
}

export const addAccountBanner: Banner = {
  kind: "info",
  text: "Sign in to the new account in Claude. The app saves the login within 5 minutes, or when you switch.",
};

export function signInToSaveBanner(a: Account): Banner {
  return { kind: "info", text: `Now sign in to ${accountTitle(a)} in Claude. The app waits for the sign-in.` };
}

export function noSignInBanner(a: Account): Banner {
  return { kind: "info", text: `No sign-in to ${accountTitle(a)} in 15 minutes. Click Sign in to save to try again.` };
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
    text: first + lines + "\n\nA backup is made first. Claude quits during the sync and opens again. Accounts that are not marked as mine are not touched.",
    ok: "Sync",
  };
}

export function forgetConfirm(a: Account): ConfirmText {
  return {
    title: `Forget the saved login of ${accountTitle(a)}?`,
    text: "Its sessions stay. To switch to this account again, you must sign in once more.",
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
  if (a.current) return "You cannot remove the current account. Switch to another account first.";
  return canRemove(a) ? null : "The CLI uses this account. Switch the CLI to another account first.";
}

export function removeConfirmation(a: Account): ConfirmText {
  return {
    title: `Remove ${accountTitle(a)}?`,
    text:
      "The app deletes the saved login, the saved CLI login, the name and the settings of this account. " +
      "Sync no longer uses it. Its sessions move into the backups. " +
      `To get them back, restore "Removed account ${a.id.slice(0, 8)}" in Backups.\n\n` +
      "The account comes back only when you sign in to it again in Claude or the CLI.",
    ok: "Remove",
  };
}

export function restoreConfirm(b: BackupInfo): ConfirmText {
  return {
    title: `Restore the backup ${backupTitle(b)}?`,
    text: b.kind === "removed"
      ? "The sessions of the removed account come back. Newer session files stay. Other accounts do not change. The account comes back as not mine and without a saved login."
      : "The session lists of all accounts go back to this backup. The current state is backed up first, so you can undo this. Claude quits and opens again.",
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
    title: `Install Claude Accounts ${tag}?`,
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
    title: "Uninstall Claude Accounts?",
    text:
      `This removes the claude-switch command link. ${how} Claude and its sessions do not change.\n\n` +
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
    return json.action === "finished"
      ? "A CLI switch stopped in the middle. It is now finished."
      : "A CLI switch stopped before it changed anything. The CLI is unchanged.";
  }
  switch (json.action) {
    case "rolled back":
      return `A switch stopped in the middle (after ${step}). Your previous login is back.`;
    case "finished":
      return `A switch stopped in the middle (after ${step}). It is now finished.`;
    default:
      return "A switch stopped before it changed anything. Claude is unchanged.";
  }
}

/** Banner for the result of `claude-switch save-login <account>`, or null while Claude is not signed in yet. */
export function signInResult(json: Record<string, unknown>, a: Account): Banner | null {
  if (json.saved === true) return { kind: "success", text: `Login of ${accountTitle(a)} is saved. You can now switch to it with one click.` };
  if (json.match === false) {
    return { kind: "warning", text: (json.message as string) ?? `Claude is signed in to another account. The login of ${accountTitle(a)} was not saved.` };
  }
  return null;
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
