import { describe, expect, it, vi } from "vitest";
import { createShortcuts, SHORTCUT_ACCELERATORS } from "./shortcuts";
import { createPrefs, memoryStorage } from "./prefs";
import type { Banner } from "./types";

describe("shortcuts", () => {
  it("registers both shortcuts per prefs with the documented accelerators", async () => {
    const prefs = createPrefs(memoryStorage());
    const registered: string[] = [];
    const handlers: Record<string, () => void> = {};
    const shortcuts = createShortcuts({
      prefs,
      register: vi.fn(async (acc, cb) => {
        registered.push(acc);
        handlers[acc] = cb;
      }),
      unregister: vi.fn(async () => undefined),
    });
    const pressed: string[] = [];
    await shortcuts.apply({
      openPanel: () => pressed.push("openPanel"),
      nextAccount: () => pressed.push("nextAccount"),
    });
    expect(registered).toEqual(["Ctrl+Alt+Shift+C", "Ctrl+Alt+Shift+N"]);
    expect(SHORTCUT_ACCELERATORS.openPanel).toBe("Ctrl+Alt+Shift+C");
    handlers["Ctrl+Alt+Shift+C"]();
    handlers["Ctrl+Alt+Shift+N"]();
    expect(pressed).toEqual(["openPanel", "nextAccount"]);
  });

  it("registers only the enabled shortcuts and unregisters when turned off", async () => {
    const prefs = createPrefs(memoryStorage());
    prefs.setShortcut("nextAccount", false);
    const register = vi.fn(async () => undefined);
    const unregister = vi.fn(async () => undefined);
    const shortcuts = createShortcuts({ prefs, register, unregister });
    const handlers = { openPanel: () => undefined, nextAccount: () => undefined };
    await shortcuts.apply(handlers);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith("Ctrl+Alt+Shift+C", expect.any(Function));

    prefs.setShortcut("openPanel", false);
    await shortcuts.apply(handlers);
    expect(unregister).toHaveBeenCalledWith("Ctrl+Alt+Shift+C");

    prefs.setShortcut("nextAccount", true);
    await shortcuts.apply(handlers);
    expect(register).toHaveBeenCalledWith("Ctrl+Alt+Shift+N", expect.any(Function));
  });

  it("does not register a shortcut twice on repeated apply", async () => {
    const prefs = createPrefs(memoryStorage());
    const register = vi.fn(async () => undefined);
    const shortcuts = createShortcuts({ prefs, register, unregister: vi.fn(async () => undefined) });
    const handlers = { openPanel: () => undefined, nextAccount: () => undefined };
    await shortcuts.apply(handlers);
    await shortcuts.apply(handlers);
    expect(register).toHaveBeenCalledTimes(2);
  });

  it("tolerates a registration collision and reports an info banner", async () => {
    const prefs = createPrefs(memoryStorage());
    const banners: Banner[] = [];
    const register = vi.fn(async (acc: string) => {
      if (acc === "Ctrl+Alt+Shift+C") throw new Error("already registered");
    });
    const shortcuts = createShortcuts({ prefs, register, onBanner: (b) => banners.push(b) });
    await shortcuts.apply({ openPanel: () => undefined, nextAccount: () => undefined });
    expect(banners).toEqual([{ kind: "info", text: "The shortcut Ctrl+Alt+Shift+C is taken by another app." }]);
    // The other shortcut still registers.
    expect(register).toHaveBeenCalledWith("Ctrl+Alt+Shift+N", expect.any(Function));
  });

  it("dispose unregisters the registered shortcuts", async () => {
    const prefs = createPrefs(memoryStorage());
    const unregister = vi.fn(async () => undefined);
    const shortcuts = createShortcuts({ prefs, register: vi.fn(async () => undefined), unregister });
    await shortcuts.apply({ openPanel: () => undefined, nextAccount: () => undefined });
    await shortcuts.dispose();
    expect(unregister).toHaveBeenCalledTimes(2);
  });
});
