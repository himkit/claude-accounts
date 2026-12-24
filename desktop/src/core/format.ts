// Text helpers for Account and time, ported from Sources/ClaudeAccountsCore/Model.swift.
// Pure functions: no engine, no React.

import type { Account, LimitHit, UsageBar } from "./types";

export const NONE = "—";

export function accountTitle(a: Account): string {
  return a.name === "" ? `Account ${a.id.slice(0, 8)}` : a.name;
}

export function planText(a: Account): string {
  return a.details?.plan ?? NONE;
}

export function orgText(a: Account): string {
  return a.details?.orgName ?? NONE;
}

export function displayNameText(a: Account): string {
  return a.details?.displayName ?? NONE;
}

export function emailText(a: Account): string {
  return a.details?.email ?? NONE;
}

export function switchedText(a: Account, now: number = Date.now() / 1000): string {
  return (a.switchedAt ?? 0) > 0 ? relative(a.switchedAt!, now) : NONE;
}

/** "Weekly · 2 days ago" for the Settings table, or a dash. */
export function lastLimitText(a: Account, now: number = Date.now() / 1000): string {
  if (!a.limit) return NONE;
  return `${windowName(a.limit.window)} · ${relative(a.limit.hitAt, now)}`;
}

/** "5-hour", "Weekly" or "Limit". */
export function windowName(window: string | null | undefined): string {
  switch (window) {
    case "5h":
      return "5-hour";
    case "week":
      return "Weekly";
    default:
      return "Limit";
  }
}

/** Line 1: the display name when the engine knows it, else the title (email). */
export function panelTitle(a: Account): string {
  return a.details?.displayName ?? accountTitle(a);
}

/** The name in the table and in sentences: the display name, or the title when another account has the same one. */
export function accountLabel(a: Account, all: Account[]): string {
  const name = panelTitle(a);
  return all.some((x) => x.id !== a.id && panelTitle(x) === name) ? accountTitle(a) : name;
}

/** `accountLabel` for an ID, also when the account is not in the list (any more). */
export function labelOf(id: string, all: Account[]): string {
  const a = all.find((x) => x.id === id);
  return a ? accountLabel(a, all) : id.slice(0, 8);
}

/** Line 2: plan and organization. */
export function planLine(a: Account): string {
  return [a.details?.plan, a.details?.orgName].filter(Boolean).join(", ") || "Plan unknown";
}

/** Second line in Settings → Accounts: display name, email (when not in the title), short ID. */
export function settingsSubtitle(a: Account): string {
  const email = a.details?.email && !a.name.includes(a.details.email) ? a.details.email : null;
  const parts = [a.details?.displayName, email].filter((p): p is string => p != null);
  return [...parts, a.id.slice(0, 8)].join(" · ");
}

/** Short name: first word of the name, or the first 4 characters of the ID. */
export function shortTitle(a: Account): string {
  if (a.name === "") return a.id.slice(0, 4);
  const first = a.name.split(/[\s@()]+/).filter(Boolean)[0] ?? a.name;
  return first.slice(0, 12);
}

export function initials(a: Account): string {
  const base = a.name === "" ? a.id.slice(0, 2) : a.name;
  return base
    .split(/[\s@._\-()]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.slice(0, 1))
    .join("")
    .toUpperCase();
}

/** Stable index into a color palette (the same on every launch). */
export function colorIndex(a: Account): number {
  let sum = 0;
  for (const ch of a.id) sum = (sum + ch.codePointAt(0)!) >>> 0;
  return sum;
}

export function lastUsedLine(a: Account, now: number = Date.now() / 1000): string {
  return a.lastUsed > 0 ? `Used ${relative(a.lastUsed, now)}` : "Never used";
}

export function loginText(a: Account, now: number = Date.now() / 1000): string {
  if (!a.savedLogin) return "No desktop login";
  return `Desktop login saved ${relative(a.savedAt, now)}${a.savedMode === "auto" ? " (auto)" : ""}`;
}

/** "CLI login saved 5 min. ago" or "No CLI login" (Model.swift cliLoginText). */
export function cliLoginText(a: Account, now: number = Date.now() / 1000): string {
  if (!a.cli?.saved) return "No CLI login";
  return `CLI login saved ${relative(a.cli.savedAt, now)}` + (a.cli.current ? " · in use" : "");
}

/**
 * "55 min. ago", like RelativeDateTimeFormatter with .short. A time a little ahead of the clock
 * (a file written this second) counts as 1 second ago, so the text never reads "in 0 seconds".
 */
export function relative(t: number, now: number = Date.now() / 1000): string {
  const diff = Math.max(1, Math.floor(now - Math.min(t, now - 1)));
  const fmt = (value: number, unit: Intl.RelativeTimeFormatUnit) =>
    new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" }).format(-value, unit);
  if (diff < 60) return fmt(diff, "second");
  if (diff < 3600) return fmt(Math.floor(diff / 60), "minute");
  if (diff < 86400) return fmt(Math.floor(diff / 3600), "hour");
  if (diff < 604800) return fmt(Math.floor(diff / 86400), "day");
  if (diff < 2629800) return fmt(Math.floor(diff / 604800), "week");
  if (diff < 31557600) return fmt(Math.floor(diff / 2629800), "month");
  return fmt(Math.floor(diff / 31557600), "year");
}

/** "4:50 PM" today, else "Mon 4:50 PM" (like the macOS app: en_US, h:mm a / EEE h:mm a). */
export function resetTime(t: number, now: number, timeZone?: string): string {
  const date = new Date(t * 1000);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const opts: Intl.DateTimeFormatOptions = sameDay(date, new Date(now * 1000))
    ? { hour: "numeric", minute: "2-digit" }
    : { weekday: "short", hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone }).format(date);
}

/** The words for a bar label: `title` over the bar, `name` in a sentence ("5-hour limit resets…"). */
export function limitWords(label: string): { title: string; name: string } {
  if (label === "5h") return { title: "5 hours", name: windowName("5h") };
  if (label === "Week") return { title: label, name: windowName("week") };
  return { title: label, name: label };
}

/** The bar label of a limit kind: "5h", "Week", the model name of a scoped limit, or the kind in words. */
export function usageBarLabel(kind: string, model: string | null): string {
  switch (kind) {
    case "session":
      return "5h";
    case "weekly_all":
      return "Week";
    case "weekly_scoped":
      return model ?? "Scoped";
    default:
      return kind
        .split("_")
        .map((p) => p.slice(0, 1).toUpperCase() + p.slice(1))
        .join(" ");
  }
}

export function usageLevel(percent: number): "normal" | "high" | "critical" {
  return percent >= 90 ? "critical" : percent >= 70 ? "high" : "normal";
}

export function usageBar(bar: UsageBar): UsageBar & { text: string; fraction: number; level: "normal" | "high" | "critical"; showsReset: boolean } {
  const level = usageLevel(bar.percent);
  return {
    ...bar,
    text: `${Math.round(bar.percent)}%`,
    fraction: Math.min(Math.max(bar.percent / 100, 0), 1),
    level,
    showsReset: level !== "normal" && bar.resetText != null,
  };
}

/** An error type of live usage in plain words, for the help text. */
export function liveUsageReason(error: string): string {
  switch (error) {
    case "network":
      return "No connection to claude.ai.";
    case "no-login":
      return "This account has no saved desktop login.";
    case "decrypt":
      return "The saved desktop login could not be read.";
    case "decrypt-app-bound":
      return "Windows protects this login so that only Claude can read it. Live usage is not available for it.";
    case "not-json":
      return "claude.ai sent an unexpected answer.";
    case "http-401":
      return "The saved desktop login has expired. Switch the desktop app to this account to sign in again.";
    case "http-403":
      return "claude.ai refused the request (HTTP 403).";
    default:
      return error.startsWith("http-")
        ? `claude.ai answered with an error (HTTP ${error.slice(5)}).`
        : `Live usage failed (${error}).`;
  }
}

export type { LimitHit };
