// Ported from Sources/ClaudeAccounts/Notifier.swift.
// Tauri notifications have no action buttons here: they inform only (no Switch / Open buttons).

import type { CachedUsage, Status, UsageWarning } from "./types";
import { notificationText } from "./copy";
import { usageWarning as usageWarningRule, pausedToNotify } from "./logic";
import type { Prefs } from "./prefs";

export interface NotifierDeps {
  prefs: Prefs;
  /** Sends one notification; defaults to @tauri-apps/plugin-notification. */
  send?: (options: { title: string; body?: string }) => void | Promise<void>;
  isPermissionGranted?: () => Promise<boolean>;
  requestPermission?: () => Promise<string>;
  onError?: (error: unknown) => void;
}

export interface AppNotifier {
  start(): Promise<void>;
  notificationsAllowed(): boolean;
  say(title: string, body: string): void;
  update(status: Status): void;
  usageWarning(w: UsageWarning): void;
  warnIfNearLimit(status: Status, cache: Record<string, CachedUsage>, enabled: boolean): void;
}

async function defaultSend(options: { title: string; body?: string }): Promise<void> {
  const mod = await import("@tauri-apps/plugin-notification");
  mod.sendNotification(options);
}

async function defaultIsPermissionGranted(): Promise<boolean> {
  const mod = await import("@tauri-apps/plugin-notification");
  return mod.isPermissionGranted();
}

async function defaultRequestPermission(): Promise<string> {
  const mod = await import("@tauri-apps/plugin-notification");
  return mod.requestPermission();
}

export function createNotifier(deps: NotifierDeps): AppNotifier {
  const { prefs } = deps;
  const send = deps.send ?? defaultSend;
  const isGranted = deps.isPermissionGranted ?? defaultIsPermissionGranted;
  const request = deps.requestPermission ?? defaultRequestPermission;

  let started = false;
  let starting: Promise<void> | null = null;
  let allowed = false;

  function deliver(title: string, body: string): void {
    try {
      void Promise.resolve(send({ title, body })).catch((e) => deps.onError?.(e));
    } catch (e) {
      deps.onError?.(e);
    }
  }

  const notifier: AppNotifier = {
    async start(): Promise<void> {
      if (started) return;
      if (starting) return starting;
      starting = (async () => {
        try {
          let granted = await isGranted();
          if (!granted) {
            const permission = await request();
            granted = permission === "granted";
          }
          allowed = granted;
        } catch {
          allowed = false;
        }
        started = true;
        starting = null;
      })();
      await starting;
    },

    notificationsAllowed(): boolean {
      return allowed;
    },

    say(title: string, body: string): void {
      if (!started || !allowed) return;
      deliver(title, body);
    },

    /**
     * Notify each paused session one time. Sessions that are no longer paused are forgotten,
     * so a session that stops on the limit again is notified again.
     */
    update(status: Status): void {
      if (!started) return;
      const currentIds = new Set(status.paused.map((p) => p.id));
      const previous = prefs.getNotifiedPausedSessions();
      const known = new Set(previous);
      const fresh = pausedToNotify(status, known);
      const next = new Set(previous.filter((id) => currentIds.has(id)));
      for (const p of fresh) next.add(p.id);
      prefs.setNotifiedPausedSessions([...next]);
      if (!allowed) return;
      for (const p of fresh) {
        const text = notificationText(status, p);
        deliver(text.title, text.body);
      }
    },

    usageWarning(w: UsageWarning): void {
      if (!started || !allowed) return;
      deliver(w.title, w.body);
    },

    /** Send the 90% warning once for each 5-hour window of the active account. */
    warnIfNearLimit(status: Status, cache: Record<string, CachedUsage>, enabled: boolean): void {
      const warned = prefs.getUsageWarningsSent();
      const w = usageWarningRule(status, cache, enabled, warned);
      if (!w) return;
      prefs.addUsageWarningSent(w.key);
      notifier.usageWarning(w);
    },
  };

  return notifier;
}
