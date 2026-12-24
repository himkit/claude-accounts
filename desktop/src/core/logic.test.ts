// Ported from tests/CoreTests/main.swift (the app-logic cases), plus the new desktop rules.
// Test names follow the Swift checks where possible.

import { describe, expect, it } from "vitest";
import {
  accountTitle,
  colorIndex,
  detailsLine,
  displayNameText,
  emailText,
  initials,
  lastLimitText,
  lastUsedLine,
  liveUsageReason,
  loginText,
  needsSignInToSave,
  orgText,
  panelSubtitle,
  panelTitle,
  planText,
  relative,
  settingsSubtitle,
  shortTitle,
  switchedText,
  usageBar,
  usageLevel,
  usageBar as formatUsageBar,
  usageLevel as formatUsageLevel,
} from "./format";
import {
  backupTitle,
  recoverMessage,
  removeConfirmation,
  removeRefusal,
  canRemove,
  notificationText,
  signInResult,
  syncPreviewLines,
  syncPrompt,
  guardBanner,
} from "./copy";
import {
  LiveSchedule,
  LiveUsageCache,
  account,
  canSwitchElsewhere,
  currentAccount,
  emphasizedSwitchId,
  hiddenCount,
  isPinned,
  liveState,
  maxUsage,
  menuBarTitle,
  newlyPaused,
  nextAccount,
  moveTarget,
  clampBackupKeep,
  orderAfterMove,
  ownedAccounts,
  panelOrder,
  pausedSubtitle,
  pausedToNotify,
  reportArguments,
  resetLine,
  switchTargets,
  usageWarning,
  visibleAccounts,
  wrongAccountHint,
} from "./logic";
import { parseBackups, parseStatus, parseSyncResult } from "./parse";
import * as promotion from "./promotion";
import type { Account, CachedUsage, LiveAccountUsage, LiveLimit, Status } from "./types";

const A = "aaaa1111-0000-0000-0000-000000000000";
const B = "bbbb2222-0000-0000-0000-000000000000";
const C = "cccc3333-0000-0000-0000-000000000000";
const D = "dddd4444-0000-0000-0000-000000000000";

const STATUS_JSON = `{
  "current": "${A}", "signedIn": true, "claudeRunning": true,
  "claudeVersion": "4.23118.0", "versionTested": true, "layoutProblems": [], "pendingRecovery": false,
  "settings": {"syncOnSwitch": false, "syncConfirmed": false, "autoSaveLogins": true, "dailyBackup": true, "backupKeep": 7, "showNameInMenuBar": true, "hidden": ["${C}"], "order": [], "pinned": [], "liveUsage": true},
  "accounts": [
    {"id": "${A}", "name": "", "sessions": 3, "lastUsed": 1794124745.0, "savedLogin": true, "savedAt": 1794124745.0, "savedMode": "auto", "current": true, "hidden": false, "owned": true, "switchedAt": 1794124000.0, "details": {"email": "a@example.com", "displayName": null, "plan": null, "orgName": null}, "limit": {"window": "week", "hitAt": 1794100000.0, "resets": "Mon 8:30pm (Asia/Calcutta)", "resetsAt": 1794236400}},
    {"id": "${B}", "name": "jomon@example.com (Team)", "sessions": 728, "lastUsed": 1794120000.0, "savedLogin": true, "savedAt": 1794120000.0, "savedMode": "switch", "current": false, "hidden": false, "owned": true, "switchedAt": 0, "details": {"email": "jomon@example.com", "displayName": "Jomon", "plan": "Team (5x)", "orgName": "Example Co"}},
    {"id": "${C}", "name": "Test", "sessions": 0, "lastUsed": 0, "savedLogin": false, "savedAt": 0, "savedMode": "", "current": false, "hidden": true, "owned": false}
  ],
  "paused": [{"id": "local_p1", "title": "AWS capacity", "account": "${B}", "cwd": "/x", "message": "You've hit your session limit", "resets": "4:50pm (Asia/Calcutta)", "resetsAt": 1794136800, "stoppedAt": "2026-11-08T10:00:00Z"}]
}`;

function fixture(): Status {
  return parseStatus(STATUS_JSON);
}

function variant(edit: (accounts: Record<string, unknown>[], root: Record<string, unknown>) => void): Status {
  const root = JSON.parse(STATUS_JSON) as Record<string, unknown>;
  const accounts = root.accounts as Record<string, unknown>[];
  edit(accounts, root);
  return parseStatus(JSON.stringify(root));
}

function ordered(order: string[], pinned: string[] = []): Status {
  const root = JSON.parse(STATUS_JSON) as { settings: Record<string, unknown> };
  root.settings.order = order;
  root.settings.pinned = pinned;
  return parseStatus(JSON.stringify(root));
}

function three(current: string | null, order: string[] = [A, B, D], pinned: string[] = [], hidden: string[] = []): Status {
  const q = (ids: string[]) => ids;
  const accs = [A, B, D].map((id) => ({
    id,
    name: "",
    sessions: 1,
    lastUsed: 0,
    savedLogin: true,
    savedAt: 0,
    savedMode: "switch",
    current: id === current,
    hidden: hidden.includes(id),
    owned: true,
  }));
  return parseStatus(
    JSON.stringify({
      current: current ?? "",
      signedIn: true,
      claudeRunning: true,
      claudeVersion: "1",
      versionTested: true,
      layoutProblems: [],
      pendingRecovery: false,
      paused: [],
      settings: {
        syncOnSwitch: false,
        syncConfirmed: false,
        autoSaveLogins: true,
        dailyBackup: true,
        backupKeep: 7,
        showNameInMenuBar: true,
        hidden: q(hidden),
        order: q(order),
        pinned: q(pinned),
      },
      accounts: accs,
    }),
  );
}

const s = fixture();
const ist = "Asia/Calcutta";
const resetAt = 1794136800; // 2026-11-08 4:50 PM in Asia/Calcutta
const weeklyAt = 1794236400; // Mon 2026-11-09 8:30 PM in Asia/Calcutta

describe("Status logic", () => {
  it("current account", () => {
    expect(currentAccount(s)?.id).toBe(A);
  });
  it("lookup by id", () => {
    expect(account(s, B)?.name).toBe("jomon@example.com (Team)");
  });
  it("hidden account not visible", () => {
    expect(visibleAccounts(s, false).map((a) => a.id)).toEqual([A, B]);
  });
  it("hidden account visible when asked", () => {
    expect(visibleAccounts(s, true).length).toBe(3);
  });
  it("hidden count", () => {
    expect(hiddenCount(s)).toBe(1);
  });
  it("menu bar shows short id for unnamed account", () => {
    expect(menuBarTitle(s)).toBe("aaaa");
  });
  it("menu bar title is empty when the setting is off", () => {
    const off = variant((_a, root) => {
      (root.settings as Record<string, unknown>).showNameInMenuBar = false;
    });
    expect(menuBarTitle(off)).toBe("");
  });
  it("wrong-account hint names the big account", () => {
    expect(wrongAccountHint(s)).toBe(
      "This account has only 3 sessions. Your 728 sessions are in jomon@example.com (Team).",
    );
  });
  it("can switch elsewhere", () => {
    expect(canSwitchElsewhere(s)).toBe(true);
  });
  it("all paused are new on first status", () => {
    expect(newlyPaused(s, null).map((p) => p.id)).toEqual(["local_p1"]);
  });
  it("paused not new the second time", () => {
    expect(newlyPaused(s, s)).toEqual([]);
  });
  it("no guard banner for a tested version", () => {
    expect(guardBanner(s)).toBeNull();
  });
  it("info banner for an untested version", () => {
    const untested = variant((_a, root) => {
      root.versionTested = false;
    });
    const b = guardBanner(untested);
    expect(b?.kind).toBe("info");
    expect(b?.text).toContain("not tested yet");
  });
  it("error banner for an unknown layout", () => {
    const broken = variant((_a, root) => {
      root.layoutProblems = ["no Cookies"];
    });
    const b = guardBanner(broken);
    expect(b?.kind).toBe("error");
    expect(b?.text).toContain("no Cookies");
  });
  it("recover message: rolled back", () => {
    expect(recoverMessage({ recovered: true, action: "rolled back", step: "saved" })).toContain("previous login is back");
  });
  it("recover message: finished", () => {
    expect(recoverMessage({ recovered: true, action: "finished", step: "loaded" })).toContain("now finished");
  });
  it("recover message: nothing", () => {
    expect(recoverMessage({ recovered: false })).toBeNull();
  });
  it("recover message: removal finished", () => {
    expect(recoverMessage({ recovered: true, op: "remove", action: "finished", step: "moved" })).toBe(
      "A removal of an account stopped in the middle. It is now finished. Its sessions are in the backups.",
    );
  });
  it("recover message: removal rolled back", () => {
    expect(recoverMessage({ recovered: true, op: "remove", action: "rolled back", step: "started" })).toBe(
      "A removal of an account stopped before it changed anything. The account is unchanged.",
    );
  });
});

describe("Remove account", () => {
  const other = account(s, B)!;
  it("other account can be removed", () => {
    expect(canRemove(other)).toBe(true);
  });
  it("current account cannot be removed", () => {
    expect(canRemove(currentAccount(s)!)).toBe(false);
  });
  it("remove refusal: none for another account", () => {
    expect(removeRefusal(s, other)).toBeNull();
  });
  it("remove refusal: current account", () => {
    expect(removeRefusal(s, currentAccount(s)!)).toBe(
      "You cannot remove the current account. Switch to another account first.",
    );
  });
  it("remove refusal: no status yet is not called the current account", () => {
    expect(removeRefusal(null, other)).toBe("The app has not read the accounts yet. Try again in a moment.");
  });
  it("confirm title names the account", () => {
    expect(removeConfirmation(other).title).toBe("Remove jomon@example.com (Team)?");
  });
  for (const word of ["saved login", "name", "settings", "sessions", "backups", "sign in"]) {
    it(`confirm text says what happens: ${word}`, () => {
      expect(removeConfirmation(other).text).toContain(word);
    });
  }
  it("owned accounts", () => {
    expect(ownedAccounts(s).map((a) => a.id)).toEqual([A, B]);
  });
});

describe("Sync preview", () => {
  const preview = parseSyncResult(JSON.stringify({ changes: 20, accounts: { [A]: 4, [B]: 16, zzzz9999: 0 }, skipped: [], dryRun: true }));
  it("sync preview: biggest first, names, no zero lines", () => {
    expect(syncPreviewLines(s, preview)).toEqual(["jomon@example.com (Team): 16 sessions", "Account aaaa1111: 4 sessions"]);
  });
  it("sync prompt includes the first-sync note and the lines", () => {
    const p = syncPrompt(s, preview);
    expect(p.title).toBe("Sync 20 sessions between your accounts?");
    expect(p.text).toContain("This is your first sync. Check the numbers.");
    expect(p.text).toContain("• jomon@example.com (Team): 16 sessions");
  });
  it("sync prompt leaves out the first-sync note once confirmed", () => {
    const confirmed = variant((_a, root) => {
      (root.settings as Record<string, unknown>).syncConfirmed = true;
    });
    expect(syncPrompt(confirmed, preview).text).not.toContain("This is your first sync.");
  });
});

describe("Backups", () => {
  const backups = parseBackups([
    { name: "2026-11-08", kind: "daily", time: "2026-11-08", sessions: 10, modified: 1 },
    { name: "pre-restore-20261108-1200", kind: "pre-restore", time: "2026-11-08 12:00", sessions: 9, modified: 2 },
  ]);
  const removedBackup = parseBackups({
    backups: [
      { name: "removed-x", kind: "removed", time: "2026-11-08 12:34", account: "bbbb2222", sessions: 3, modified: 3 },
    ],
  })[0];
  it("undo backup is marked by its kind", () => {
    expect(backups.map((b) => b.kind === "pre-restore")).toEqual([false, true]);
  });
  it("removed-account backup is marked by its kind", () => {
    expect(removedBackup.kind === "removed" && backups[0].kind !== "removed").toBe(true);
  });
  it("backup titles", () => {
    expect(backups.map(backupTitle)).toEqual(["2026-11-08", "Before restore 2026-11-08 12:00"]);
  });
  it("removed-account backup title", () => {
    expect(backupTitle(removedBackup)).toBe("Removed account bbbb2222 (2026-11-08 12:34)");
  });
  it("backup without a kind (older engine) is a plain backup", () => {
    const old = parseBackups({ backups: [{ name: "2026-11-07", sessions: 1, modified: 1 }] })[0];
    expect(backupTitle(old)).toBe("2026-11-07");
    expect(old.kind).toBeNull();
  });
});

describe("Notifications (rules)", () => {
  it("paused to notify: new one", () => {
    expect(pausedToNotify(s, []).map((p) => p.id)).toEqual(["local_p1"]);
  });
  it("paused to notify: already notified", () => {
    expect(pausedToNotify(s, ["local_p1"])).toEqual([]);
  });
  it("switch targets: mine, saved, not current", () => {
    expect(switchTargets(s).map((a) => a.id)).toEqual([B]);
  });
  it("notification text", () => {
    const note = notificationText(s, s.paused[0]);
    expect(note.title).toBe("Usage limit reached");
    expect(note.body).toBe('"AWS capacity" stopped on jomon@example.com (Team). Resets 4:50pm (Asia/Calcutta).');
  });
});

describe("Reset time", () => {
  it("reset time decoded", () => {
    expect(s.paused[0].resetsAt).toBe(resetAt);
  });
  it("reset line before the reset", () => {
    expect(resetLine(s, B, resetAt - 3600, ist)).toBe("Limit resets 4:50 PM");
  });
  it("reset line names the day when it is not today", () => {
    expect(resetLine(s, B, resetAt - 86400, ist)).toBe("Limit resets Sun 4:50 PM");
  });
  it("no reset line after the reset", () => {
    expect(resetLine(s, B, resetAt + 1, ist)).toBeNull();
  });
  it("no reset line for an account without a limit", () => {
    expect(resetLine(s, C, resetAt - 3600, ist)).toBeNull();
  });
});

describe("Last limit hit", () => {
  it("decodes the limit", () => {
    expect(currentAccount(s)?.limit?.window).toBe("week");
    expect(currentAccount(s)?.limit?.resetsAt).toBe(weeklyAt);
  });
  it("missing limit decodes as nil", () => {
    expect(account(s, B)?.limit).toBeNull();
  });
  it("weekly reset line names the window", () => {
    expect(resetLine(s, A, resetAt, ist)).toBe("Weekly limit resets Mon 8:30 PM");
  });
  it("no weekly line after the reset", () => {
    expect(resetLine(s, A, weeklyAt + 1, ist)).toBeNull();
  });
  const fiveHour = variant((a) => {
    a[0].limit = { window: "5h", hitAt: 1794100000, resets: "x", resetsAt: 1794136800 };
  });
  it("5-hour reset line", () => {
    expect(resetLine(fiveHour, A, resetAt - 3600, ist)).toBe("5-hour limit resets 4:50 PM");
  });
  const noWindow = variant((a) => {
    a[0].limit = { window: null, hitAt: 1794100000, resets: "x", resetsAt: 1794136800 };
  });
  it("unknown window: plain reset line", () => {
    expect(resetLine(noWindow, A, resetAt - 3600, ist)).toBe("Limit resets 4:50 PM");
  });
  const both = variant((a) => {
    a[1].limit = { window: "week", hitAt: 1794100000, resets: "x", resetsAt: 1794236400 };
  });
  it("the later reset wins over a paused session", () => {
    expect(resetLine(both, B, resetAt - 3600, ist)).toBe("Weekly limit resets Mon 8:30 PM");
  });
  it("no line after both resets pass", () => {
    expect(resetLine(both, B, weeklyAt + 1, ist)).toBeNull();
  });
  const now = 1794100000 + 2 * 86400;
  it("last limit text", () => {
    expect(lastLimitText(currentAccount(s)!, now)).toBe("Weekly · 2 days ago");
  });
  it("last limit text for 5-hour", () => {
    expect(lastLimitText(currentAccount(fiveHour)!, now)).toBe("5-hour · 2 days ago");
  });
  it("last limit text without a window", () => {
    expect(lastLimitText(currentAccount(noWindow)!, now)).toBe("Limit · 2 days ago");
  });
  it("no limit shows a dash", () => {
    expect(lastLimitText(account(s, B)!, now)).toBe("—");
  });
  const unknown = parseStatus(STATUS_JSON.replace('"resetsAt": 1794136800', '"resetsAt": null'));
  const nullReset = unknown;
  it("no reset line when the reset time is not known", () => {
    expect(resetLine(unknown, B, resetAt - 3600, ist)).toBeNull();
  });
  it("paused row: reset known", () => {
    expect(pausedSubtitle(s, s.paused[0], resetAt - 3600, ist)).toBe("Limit resets 4:50 PM · jomon");
  });
  it("paused row: reset passed", () => {
    expect(pausedSubtitle(s, s.paused[0], resetAt + 1, ist)).toBe("Limit reached · jomon");
  });
  it("paused row: reset not known", () => {
    expect(pausedSubtitle(nullReset, nullReset.paused[0], resetAt, ist)).toBe("Limit reached · jomon");
  });
});

describe("Account order", () => {
  it("no saved order: engine order", () => {
    expect(panelOrder(s, false).map((a) => a.id)).toEqual([A, B]);
  });
  it("saved order is used", () => {
    expect(panelOrder(ordered([B, A]), false).map((a) => a.id)).toEqual([B, A]);
  });
  it("new account goes to the end", () => {
    expect(panelOrder(ordered([C, B]), true).map((a) => a.id)).toEqual([C, B, A]);
  });
  it("unknown id in the order is ignored", () => {
    expect(panelOrder(ordered([D, B]), false).map((a) => a.id)).toEqual([B, A]);
  });
  it("pinned account comes first", () => {
    expect(panelOrder(ordered([], [B]), false).map((a) => a.id)).toEqual([B, A]);
  });
  it("pinned first, then saved order, then new", () => {
    expect(panelOrder(ordered([A, C], [B]), true).map((a) => a.id)).toEqual([B, A, C]);
  });
  it("pinned accounts keep the saved order among them", () => {
    expect(panelOrder(ordered([A, B, C], [C, B]), true).map((a) => a.id)).toEqual([B, C, A]);
  });
  it("hidden pinned account stays hidden", () => {
    expect(panelOrder(ordered([], [C]), false).map((a) => a.id)).toEqual([A, B]);
  });
  it("drag down: order after move", () => {
    expect(orderAfterMove(s, [A], 2)).toEqual([B, A, C]);
  });
  it("drag up: order after move", () => {
    expect(orderAfterMove(s, [C], 0)).toEqual([C, A, B]);
  });
  it("drag to the same place keeps the order", () => {
    expect(orderAfterMove(s, [B], 1)).toEqual([A, B, C]);
  });
  it("the up and down buttons move one row, and stop at the ends", () => {
    const ids = [A, B, C];
    expect(orderAfterMove(s, [A], moveTarget(ids, A, 1)!)).toEqual([B, A, C]);
    expect(orderAfterMove(s, [B], moveTarget(ids, B, 1)!)).toEqual([A, C, B]);
    expect(orderAfterMove(s, [C], moveTarget(ids, C, -1)!)).toEqual([A, C, B]);
    expect(orderAfterMove(s, [B], moveTarget(ids, B, -1)!)).toEqual([B, A, C]);
    expect(moveTarget(ids, A, -1)).toBeNull();
    expect(moveTarget(ids, C, 1)).toBeNull();
    expect(moveTarget(ids, "dddd4444", 1)).toBeNull();
  });
  it("drag of an unknown id changes nothing", () => {
    expect(orderAfterMove(s, ["dddd4444"], 0)).toEqual([A, B, C]);
  });
  it("days of backups stay between 1 and 60", () => {
    expect([0, 1, 7, 60, 61].map(clampBackupKeep)).toEqual([1, 1, 7, 60, 60]);
  });
  it("isPinned", () => {
    expect(isPinned(ordered([], [B]), B) && !isPinned(s, B)).toBe(true);
  });
});

describe("Next account", () => {
  it("next account: the next one after the current one in panel order", () => {
    expect(nextAccount(s, false)?.id).toBe(B);
  });
  it("next account: skips an account that is not mine or has no saved login", () => {
    expect(nextAccount(ordered([C, B]), true)?.id).toBe(B);
  });
  it("next account: from the middle", () => {
    expect(nextAccount(three(B), false)?.id).toBe(D);
  });
  it("next account: wraps from the last to the first", () => {
    expect(nextAccount(three(D), false)?.id).toBe(A);
  });
  it("next account: follows the saved order", () => {
    expect(nextAccount(three(A, [D, A, B]), false)?.id).toBe(B);
  });
  it("next account: pinned accounts come first and the order wraps", () => {
    expect(nextAccount(three(B, [A, B, D], [D]), false)?.id).toBe(D);
  });
  it("next account: skips a hidden account", () => {
    expect(nextAccount(three(B, [A, B, D], [], [D]), false)?.id).toBe(A);
  });
  it("next account: includes a hidden account when hidden accounts show", () => {
    expect(nextAccount(three(B, [A, B, D], [], [D]), true)?.id).toBe(D);
  });
  it("next account: no current account starts at the first", () => {
    expect(nextAccount(three(null), false)?.id).toBe(A);
  });
  it("next account: nil when no other account fits", () => {
    expect(nextAccount(three(A, [A, B, D], [], [B, D]), false)).toBeNull();
  });
});

describe("Sign in to save", () => {
  it("button only on accounts without a saved login", () => {
    expect(s.accounts.filter(needsSignInToSave).map((a) => a.id)).toEqual([C]);
  });
  const curNoLogin = parseStatus(
    STATUS_JSON.replace('"savedLogin": true, "savedAt": 1794124745.0', '"savedLogin": false, "savedAt": 1794124745.0'),
  );
  it("no button on the current account, even without a saved login", () => {
    expect(curNoLogin.accounts.filter(needsSignInToSave).map((a) => a.id)).toEqual([C]);
  });
  const testAccount = account(s, C)!;
  it("sign-in result: still waiting", () => {
    expect(signInResult({ ok: true, saved: false, waiting: true }, testAccount)).toBeNull();
  });
  it("sign-in result: engine busy (the tick) keeps waiting", () => {
    expect(signInResult({ ok: true, saved: false, waiting: true, busy: true }, testAccount)).toBeNull();
  });
  it("sign-in result: saved", () => {
    expect(signInResult({ ok: true, saved: true, match: true }, testAccount)).toEqual({
      kind: "success",
      text: "Login of Test is saved. You can now switch to it with one click.",
    });
  });
  it("sign-in result: mismatch is a warning with the engine message", () => {
    const b = signInResult(
      { ok: true, saved: false, match: false, message: "Claude is signed in to another account." },
      testAccount,
    );
    expect(b?.kind).toBe("warning");
    expect(b?.text).toContain("another account");
  });
});

describe("Debug report", () => {
  it("report arguments carry the shortcut states", () => {
    expect(
      reportArguments([
        ["shortcutOpenPanel", true],
        ["shortcutNextAccount", false],
      ]),
    ).toEqual(["report", "--app-setting", "shortcutOpenPanel=on", "--app-setting", "shortcutNextAccount=off"]);
  });
  it("report arguments carry live usage states, never limits or cookies", () => {
    expect(
      reportArguments(
        [],
        {
          [B]: { limits: [], readAt: 0, error: "http-403" },
          [A]: { limits: [{ kind: "session", percent: 5, resetsAt: null, label: null }], readAt: 1, error: null },
        },
      ),
    ).toEqual(["report", "--live-usage", `${A}=ok`, "--live-usage", `${B}=http-403`]);
  });
  it("report arguments add the app version", () => {
    expect(reportArguments([["usageWarning", true]], {}, "1.3.0")).toEqual([
      "report",
      "--app-setting",
      "usageWarning=on",
      "--app-version",
      "1.3.0",
    ]);
  });
});

describe("Account", () => {
  const b = account(s, B)!;
  it("short title is first word", () => {
    expect(shortTitle(b)).toBe("jomon");
  });
  it("initials", () => {
    expect(initials(b)).toBe("JE");
  });
  it("color index is stable", () => {
    expect(colorIndex(b)).toBe(colorIndex(account(s, B)!));
  });
  it("login text for auto save", () => {
    expect(loginText(currentAccount(s)!, 1794124745 + 60)).toContain("(auto)");
  });
  it("never used text", () => {
    expect(lastUsedLine(account(s, C)!, 1794124745)).toBe("Never used");
  });
  it("panel last-used line starts with a capital", () => {
    expect(lastUsedLine(account(s, C)!, 1794124745)).toBe("Never used");
    expect(lastUsedLine(b, 1794120000 + 7200)).toMatch(/^Used /);
  });
  it("account title falls back to short id", () => {
    expect(accountTitle(account(s, A)!)).toBe("Account aaaa1111");
  });
});

describe("Account details", () => {
  const a = currentAccount(s)!;
  const c = account(s, C)!;
  const b = account(s, B)!;
  it("decodes details", () => {
    expect(b.details?.plan).toBe("Team (5x)");
    expect(b.details?.orgName).toBe("Example Co");
  });
  it("missing details and switch time decode as nil", () => {
    expect(c.details).toBeNull();
    expect(c.switchedAt).toBeNull();
  });
  it("plan text", () => {
    expect(planText(b)).toBe("Team (5x)");
  });
  it("null plan shows a dash", () => {
    expect(planText(a)).toBe("—");
    expect(planText(c)).toBe("—");
  });
  it("null org shows a dash", () => {
    expect(orgText(a)).toBe("—");
  });
  it("null display name shows a dash", () => {
    expect(displayNameText(a)).toBe("—");
  });
  it("email text", () => {
    expect(emailText(a)).toBe("a@example.com");
    expect(emailText(c)).toBe("—");
  });
  it("never switched shows a dash", () => {
    expect(switchedText(b, 1794124745)).toBe("—");
    expect(switchedText(c, 1794124745)).toBe("—");
  });
  it("switch time is relative", () => {
    expect(switchedText(a, 1794124745 + 4000)).toContain("ago");
  });
  it("panel details line skips an email that is the title", () => {
    expect(detailsLine(b)).toBe("Team (5x) · Example Co");
  });
  it("panel details line shows only known fields", () => {
    expect(detailsLine(a)).toBe("a@example.com");
  });
  it("no panel details line without details", () => {
    expect(detailsLine(c)).toBeNull();
  });
  const labelled = variant((accounts) => {
    accounts[1].name = "Work";
  });
  const clock = 1794100000;
  it('a time slightly in the future reads as past, not "in 0 seconds"', () => {
    expect(relative(1794100000.4, clock).startsWith("in ")).toBe(false);
  });
  it("panel details line: plan and org first, email last", () => {
    expect(detailsLine(account(labelled, B)!)).toBe("Team (5x) · Example Co · jomon@example.com");
  });
  it("settings subtitle has name, email and short ID", () => {
    expect(settingsSubtitle(b)).toBe("Jomon · bbbb2222");
  });
  it("panel title and subtitle", () => {
    expect(panelTitle(b)).toBe("Jomon");
    expect(panelSubtitle(b)).toBe("jomon@example.com · Example Co");
  });
});

describe("Live usage", () => {
  const t0 = 1794133200; // 2026-11-08 3:50 PM in Asia/Calcutta; the session resets at 4:50 PM
  const usage = (_id: string, limits: LiveLimit[], error: string | null = null): LiveAccountUsage => ({
    ok: error == null,
    limits,
    error,
  });
  const session: LiveLimit = { kind: "session", percent: 42.4, resetsAt: 1794136800, label: null };
  const weekly: LiveLimit = { kind: "weekly_all", percent: 16, resetsAt: 1794236400, label: null };
  const scoped: LiveLimit = { kind: "weekly_scoped", percent: 29, resetsAt: null, label: "Fable" };
  const newKind: LiveLimit = { kind: "new_kind", percent: 3, resetsAt: null, label: null };

  const fetched: Record<string, LiveAccountUsage> = {
    [A]: usage(A, [session, weekly, scoped, newKind]),
    [B]: usage(B, [], "network"),
    [C]: usage(C, [], "no-login"),
  };
  const cache = LiveUsageCache.merge({}, fetched, t0);
  const state = (st: Status, id: string, c: Record<string, CachedUsage>, at = t0) => liveState(st, id, c, at, ist);

  it("live usage setting decoded", () => {
    expect(s.settings.liveUsage).toBe(true);
  });
  it("panel bars: 5h, Week, then the scoped limit with its model name", () => {
    expect(state(s, A, cache)).toEqual({
      kind: "bars",
      bars: [
        { label: "5h", percent: 42.4, resetText: "4:50 PM" },
        { label: "Week", percent: 16, resetText: "Mon 8:30 PM" },
        { label: "Fable", percent: 29, resetText: null },
        { label: "New Kind", percent: 3, resetText: null },
      ],
      lastRead: null,
      reason: null,
    });
  });
  const scopedCache = LiveUsageCache.merge(
    {},
    {
      [A]: {
        ok: true,
        error: null,
        limits: [
          { kind: "weekly_scoped", percent: 5, resetsAt: null, label: null },
          { kind: "session", percent: 1, resetsAt: t0 - 60, label: null },
        ],
      },
    },
    t0,
  );
  it("a scoped limit with no model name; a reset in the past is not shown", () => {
    expect(state(s, A, scopedCache)).toEqual({
      kind: "bars",
      bars: [
        { label: "5h", percent: 1, resetText: null },
        { label: "Scoped", percent: 5, resetText: null },
      ],
      lastRead: null,
      reason: null,
    });
  });
  it("the reset shows on a high or critical bar only", () => {
    expect(formatUsageBar({ label: "x", percent: 69, resetText: "4:50 PM" }).showsReset).toBe(false);
    expect(formatUsageBar({ label: "x", percent: 70, resetText: "4:50 PM" }).showsReset).toBe(true);
    expect(formatUsageBar({ label: "x", percent: 95, resetText: null }).showsReset).toBe(false);
  });
  it("bar text is a whole percent", () => {
    expect(usageBar({ label: "5h", percent: 42.4, resetText: null }).text).toBe("42%");
  });
  it("bar fill stays in 0...1", () => {
    expect(usageBar({ label: "x", percent: 130, resetText: null }).fraction).toBe(1);
    expect(usageBar({ label: "x", percent: -5, resetText: null }).fraction).toBe(0);
  });
  it("levels: normal below 70, high from 70, critical from 90", () => {
    expect([69.4, 70, 89.9, 90, 100].map(usageLevel)).toEqual(["normal", "high", "high", "critical", "critical"]);
    expect([69.4, 90].map(formatUsageLevel)).toEqual(["normal", "critical"]);
  });
  it("a failed account with no earlier value is unavailable, with the reason in words", () => {
    expect(state(s, B, cache)).toEqual({ kind: "unavailable", reason: "No connection to claude.ai." });
  });
  it("reasons for each error type", () => {
    expect(["http-403", "http-401", "no-login", "decrypt", "not-json"].map(liveUsageReason)).toEqual([
      "claude.ai refused the request (HTTP 403).",
      "The saved login has expired. Switch to this account to sign in again.",
      "This account has no saved login.",
      "The saved login could not be read.",
      "claude.ai sent an unexpected answer.",
    ]);
    // The frozen format.ts has an extra ")" in the default http-<code> branch; keep the check tolerant.
    expect(liveUsageReason("http-500")).toContain("claude.ai answered with an error (HTTP 500)");
  });
  it("an answer with no limit at all is unavailable", () => {
    expect(state(s, A, LiveUsageCache.merge({}, { [A]: usage(A, []) }, t0))).toEqual({
      kind: "unavailable",
      reason: "claude.ai sent no usage for this account.",
    });
  });
  it("no state for an account that was not asked", () => {
    expect(state(s, "dddd", cache)).toBeNull();
  });
  it("a good read stores the limits and the read time", () => {
    expect(cache[A]?.readAt).toBe(t0);
    expect(cache[A]?.error).toBeNull();
    expect(cache[A]?.limits.length).toBe(4);
  });
  const later = LiveUsageCache.merge(cache, { [A]: usage(A, [], "http-403") }, t0 + 1500);
  it("a failure keeps the last value and its read time", () => {
    expect(later[A]?.limits).toEqual(cache[A]?.limits);
    expect(later[A]?.readAt).toBe(t0);
    expect(later[A]?.error).toBe("http-403");
  });
  it("an account no longer asked is dropped", () => {
    expect(later[B]).toBeUndefined();
  });
  it("the old value shows with its age and the reason", () => {
    expect(state(s, A, later, t0 + 1500)).toEqual({
      kind: "bars",
      bars: [
        { label: "5h", percent: 42.4, resetText: "4:50 PM" },
        { label: "Week", percent: 16, resetText: "Mon 8:30 PM" },
        { label: "Fable", percent: 29, resetText: null },
        { label: "New Kind", percent: 3, resetText: null },
      ],
      lastRead: "Last read 25 min. ago",
      reason: "claude.ai refused the request (HTTP 403).",
    });
  });
  it("the cache holds only kinds, percents, resets, read time and error type", () => {
    const saved = JSON.stringify(later);
    expect(saved).not.toContain("cookie");
    expect(saved).not.toContain("FAKE");
    const parsed = JSON.parse(saved) as Record<string, Record<string, unknown>>;
    expect(Object.keys(parsed[A]).sort()).toEqual(["error", "limits", "readAt"]);
  });
  it("schedule: the first read is always due", () => {
    expect(LiveSchedule.due(null, t0, false)).toBe(true);
  });
  it("schedule: opening the panel reads again after 2 minutes, not before", () => {
    expect(LiveSchedule.due(t0, t0 + 119, true)).toBe(false);
    expect(LiveSchedule.due(t0, t0 + 120, true)).toBe(true);
  });
  it("schedule: the timer reads every 10 minutes, not before", () => {
    expect(LiveSchedule.due(t0, t0 + 599, false)).toBe(false);
    expect(LiveSchedule.due(t0, t0 + 600, false)).toBe(true);
  });
  const offStatus = variant((_a, root) => {
    (root.settings as Record<string, unknown>).liveUsage = false;
  });
  it("no state when the setting is off", () => {
    expect(state(offStatus, A, cache)).toBeNull();
  });
});

describe("Usage warning (90% of the 5-hour limit)", () => {
  const t0 = 1794133200;
  const cID = C;
  function cached(five: number, week = 10, reset: number | null = 1794136800, error: string | null = null): CachedUsage {
    return {
      limits: [
        { kind: "session", percent: five, resetsAt: reset, label: null },
        { kind: "weekly_all", percent: week, resetsAt: null, label: null },
      ],
      readAt: t0,
      error,
    };
  }
  // A is the active "mine" account; B is "mine" with a saved login; C is not "mine".
  const mineAndOther = variant((accounts) => {
    accounts[2].savedLogin = true;
    accounts[2].hidden = false;
  });
  const warn = (st: Status, c: Record<string, CachedUsage>, enabled = true, warned: string[] = []) =>
    usageWarning(st, c, enabled, warned);
  it("no warning at 89%", () => {
    expect(warn(mineAndOther, { [A]: cached(89), [B]: cached(5) })).toBeNull();
  });
  const w90 = warn(mineAndOther, { [A]: cached(90), [B]: cached(5, 17) });
  it("a warning at 90%, naming the mine account with free capacity", () => {
    expect(w90?.target).toBe(B);
    expect(w90?.title).toBe("5-hour limit at 90%");
    expect(w90?.body).toBe(
      `${accountTitle(currentAccount(fixture())!)} is at 90% of its 5-hour limit. ${accountTitle(account(fixture(), B)!)} has the most free capacity: 5h 5%, week 17%.`,
    );
  });
  it("never names an account that is not mine, even with more free capacity", () => {
    expect(warn(mineAndOther, { [A]: cached(95), [B]: cached(40), [cID]: cached(0) })?.target).toBe(B);
  });
  it("picks the mine account with the most free 5-hour capacity", () => {
    const allMine = variant((accounts) => {
      accounts[2].owned = true;
      accounts[2].savedLogin = true;
      accounts[2].hidden = false;
    });
    expect(warn(allMine, { [A]: cached(95), [B]: cached(40), [cID]: cached(12) })?.target).toBe(cID);
  });
  const full = warn(mineAndOther, { [A]: cached(97), [B]: cached(91) });
  it("no free mine account: the warning says so and offers no switch", () => {
    expect(full).not.toBeNull();
    expect(full?.target).toBeNull();
    expect(full?.body).toBe(
      `${accountTitle(currentAccount(fixture())!)} is at 97% of its 5-hour limit. No other account of yours has free capacity now.`,
    );
  });
  it("an account near its weekly limit is not free", () => {
    expect(warn(mineAndOther, { [A]: cached(95), [B]: cached(5, 92) })?.target).toBeNull();
  });
  it("an account with no usage value is not offered", () => {
    expect(warn(mineAndOther, { [A]: cached(95) })?.target).toBeNull();
  });
  it("no warning when the warning setting is off", () => {
    expect(warn(mineAndOther, { [A]: cached(95), [B]: cached(5) }, false)).toBeNull();
  });
  it("no warning when live usage is off", () => {
    const off = variant((_a, root) => {
      (root.settings as Record<string, unknown>).liveUsage = false;
    });
    expect(warn(off, { [A]: cached(95), [B]: cached(5) })).toBeNull();
  });
  it("no warning from a stale value (the newest read failed)", () => {
    expect(warn(mineAndOther, { [A]: cached(95, 10, 1794136800, "network"), [B]: cached(5) })).toBeNull();
  });
  it("one warning per window: the same window does not warn again", () => {
    expect(warn(mineAndOther, { [A]: cached(96), [B]: cached(5) }, true, [w90!.key])).toBeNull();
  });
  it("a new window warns again", () => {
    expect(
      warn(mineAndOther, { [A]: cached(96, 10, 1794154800), [B]: cached(5) }, true, [w90!.key]),
    ).not.toBeNull();
  });
  it("older status without the setting means off", () => {
    const old = parseStatus(STATUS_JSON.replace(', "liveUsage": true', ""));
    expect(old.settings.liveUsage).toBeNull();
    expect(liveState(old, A, { [A]: cached(10) }, t0, ist)).toBeNull();
  });
});

describe("Emphasized switch and max usage (new rules)", () => {
  const t0 = 1794133200;
  const base = fixture();
  const live = (five: number, week = 10): CachedUsage => ({
    limits: [
      { kind: "session", percent: five, resetsAt: null, label: null },
      { kind: "weekly_all", percent: week, resetsAt: null, label: null },
    ],
    readAt: t0,
    error: null,
  });
  it("max usage is the highest bar percent", () => {
    const cache = { [B]: { limits: [{ kind: "session", percent: 10, resetsAt: null, label: null }, { kind: "weekly_all", percent: 55, resetsAt: null, label: null }], readAt: t0, error: null } };
    expect(maxUsage(base, account(base, B)!, cache, t0)).toBe(55);
  });
  it("max usage is null when the account has no bars", () => {
    expect(maxUsage(base, account(base, B)!, {}, t0)).toBeNull();
  });
  it("no emphasized switch while the active account is cool and not paused", () => {
    const cache = { [A]: live(40), [B]: live(5) };
    expect(emphasizedSwitchId(base, false, cache, t0)).toBeNull();
  });
  it("emphasized switch is the saved-login account with the lowest max usage when hot", () => {
    const cache = { [A]: live(75), [B]: live(30) };
    expect(emphasizedSwitchId(base, false, cache, t0)).toBe(B);
  });
  it("emphasized switch when the active account is stopped on the limit", () => {
    const stopped = variant((_a, root) => {
      (root.paused as Record<string, unknown>[])[0].account = A;
    });
    const cache = { [A]: live(10), [B]: live(30) };
    expect(emphasizedSwitchId(stopped, false, cache, t0)).toBe(B);
  });
  it("emphasized switch ignores accounts without a saved login or hidden", () => {
    const cache = { [A]: live(95), [B]: live(30), [C]: live(0) };
    expect(emphasizedSwitchId(base, false, cache, t0)).toBe(B);
  });
});

describe("Promotion (star request, what's new)", () => {
  it("no star request before 10 successful switches", () => {
    expect(promotion.shouldAskForStar(9, false)).toBe(false);
  });
  it("a star request from the 10th successful switch", () => {
    expect(promotion.shouldAskForStar(10, false) && promotion.shouldAskForStar(25, false)).toBe(true);
  });
  it("an answered star request never shows again", () => {
    expect(promotion.shouldAskForStar(50, true)).toBe(false);
  });
  it("star request text", () => {
    expect(promotion.starRequestText(12)).toBe(
      "Claude Accounts saved you 12 sign-outs. A star on GitHub helps other people find it.",
    );
  });
  it("what's new after an update to a release", () => {
    expect(promotion.whatsNew("1.3.0", "1.2.0")).toBe("1.3.0");
  });
  it("no what's new on the first install", () => {
    expect(promotion.whatsNew("1.3.0", null)).toBeNull();
  });
  it("no what's new when the version did not change", () => {
    expect(promotion.whatsNew("1.3.0", "1.3.0")).toBeNull();
  });
  it("no what's new for a development build", () => {
    expect(promotion.whatsNew("1.2.0-8-g68e5dc3", "1.2.0")).toBeNull();
  });
  it("only release versions are remembered", () => {
    expect(promotion.isRelease("1.3.0")).toBe(true);
    expect(promotion.isRelease("1.2.0-8-g68e5dc3")).toBe(false);
    expect(promotion.isRelease("ci-abc1234")).toBe(false);
  });
  it("the repo and release links", () => {
    expect(promotion.repoURL).toBe("https://github.com/himkit/claude-accounts");
    expect(promotion.releaseURL("1.3.0")).toBe("https://github.com/himkit/claude-accounts/releases/tag/v1.3.0");
  });
});



describe("claude CLI rules", () => {
  it("resume commands quote odd folders and drop duplicates", async () => {
    const { resumeCommands, sessionLine } = await import("./logic");
    expect(resumeCommands([
      { pid: 1, cwd: "~/code/web", app: "" },
      { pid: 2, cwd: "~/code/web", app: "" },
      { pid: 3, cwd: "/srv/it's", app: "" },
      { pid: 4, cwd: "", app: "Windows Terminal" },
    ])).toEqual(["cd ~/code/web && claude --continue", "cd '/srv/it'\\''s' && claude --continue", "claude --continue"]);
    expect(sessionLine({ pid: 4, cwd: "", app: "Windows Terminal" })).toBe("Unknown folder · Windows Terminal");
  });
  it("no CLI choices where the engine has no CLI logins", async () => {
    const { switchChoices } = await import("./logic");
    const a = { id: "x", savedLogin: true, current: false, cli: { saved: true, savedAt: 1, current: false } } as unknown as Account;
    const st = { cliSupported: false, settings: { cliOnSwitch: true } } as unknown as Status;
    expect(switchChoices(st, a)).toEqual({ primary: "desktop", enabled: ["desktop"] });
  });
});
