// Global keyboard shortcuts through @tauri-apps/plugin-global-shortcut.
// Registered per prefs: Ctrl+Alt+Shift+C opens the window, Ctrl+Alt+Shift+N switches to the
// next account. A collision with another app is tolerated and reported as an info banner.

import type { Banner, ShortcutKey } from "./types";
import type { Prefs } from "./prefs";

export const SHORTCUT_ACCELERATORS: Record<ShortcutKey, string> = {
  openPanel: "Ctrl+Alt+Shift+C",
  nextAccount: "Ctrl+Alt+Shift+N",
};

export const SHORTCUT_KEYS: ShortcutKey[] = ["openPanel", "nextAccount"];

export interface ShortcutHandlers {
  openPanel: () => void;
  nextAccount: () => void;
}

export interface ShortcutDeps {
  prefs: Prefs;
  onBanner?: (b: Banner) => void;
  register?: (accelerator: string, handler: () => void) => Promise<void>;
  unregister?: (accelerator: string) => Promise<void>;
}

export interface Shortcuts {
  apply(handlers: ShortcutHandlers): Promise<void>;
  dispose(): Promise<void>;
}

async function pluginRegister(accelerator: string, handler: () => void): Promise<void> {
  const mod = await import("@tauri-apps/plugin-global-shortcut");
  await mod.register(accelerator, (event) => {
    if (!event || event.state === "Pressed") handler();
  });
}

async function pluginUnregister(accelerator: string): Promise<void> {
  const mod = await import("@tauri-apps/plugin-global-shortcut");
  await mod.unregister(accelerator);
}

export function createShortcuts(deps: ShortcutDeps): Shortcuts {
  const registerFn = deps.register ?? pluginRegister;
  const unregisterFn = deps.unregister ?? pluginUnregister;

  let handlers: ShortcutHandlers | null = null;
  const registered: Partial<Record<ShortcutKey, boolean>> = {};
  let tail: Promise<void> = Promise.resolve();

  async function applyNow(): Promise<void> {
    if (!handlers) return;
    const want = deps.prefs.getShortcuts();
    for (const key of SHORTCUT_KEYS) {
      const accelerator = SHORTCUT_ACCELERATORS[key];
      if (want[key] && !registered[key]) {
        try {
          await registerFn(accelerator, () => {
            handlers?.[key]();
          });
          registered[key] = true;
        } catch {
          deps.onBanner?.({ kind: "info", text: `The shortcut ${accelerator} is taken by another app.` });
        }
      } else if (!want[key] && registered[key]) {
        try {
          await unregisterFn(accelerator);
        } catch {
          // Already gone; nothing to do.
        }
        registered[key] = false;
      }
    }
  }

  return {
    apply(h: ShortcutHandlers): Promise<void> {
      handlers = h;
      const job = tail.then(applyNow, applyNow);
      tail = job.then(
        () => undefined,
        () => undefined,
      );
      return job;
    },

    async dispose(): Promise<void> {
      handlers = null;
      for (const key of SHORTCUT_KEYS) {
        if (!registered[key]) continue;
        try {
          await unregisterFn(SHORTCUT_ACCELERATORS[key]);
        } catch {
          // ignore
        }
        registered[key] = false;
      }
    },
  };
}
