import { describe, expect, it, vi } from "vitest";
import type { AppStore } from "~/store/contract";
import type { Account, Status } from "~/core/types";
import { switchChoices } from "~/core/logic";
import { accountMenuItems } from "./accountMenu";

function account(over: Partial<Account>): Account {
  return {
    id: "aaaa1111", name: "sam@example.com", sessions: 1, lastUsed: 0, savedLogin: true, savedAt: 0, savedMode: "",
    current: false, hidden: false, owned: true, switchedAt: null, details: null, limit: null, ...over,
  };
}

function items(a: Account) {
  const store = { status: {} as Status, isPinned: () => false, setHidden: vi.fn(), copyAccountId: vi.fn() };
  const open = vi.fn();
  const list = accountMenuItems(a, store as unknown as AppStore, open);
  const item = (label: string) => list.find((i) => i.label === label);
  return { list, item, open, store };
}

describe("account menu", () => {
  it("the current account cannot be hidden or removed, with the reason", () => {
    const { item } = items(account({ current: true }));
    expect(item("Hide from list")).toMatchObject({ disabled: true, disabledReason: "The current account always shows." });
    expect(item("Remove account…")?.disabled).toBe(true);
    expect(item("Remove account…")?.disabledReason).toContain("current account");
  });
  it("a hidden account can be shown again", () => {
    const a = account({ hidden: true });
    const { item, store } = items(a);
    item("Show in list")?.onSelect();
    expect(store.setHidden).toHaveBeenCalledWith(a, false);
  });
  it("sign-in shows only without a saved login, and forget is off then", () => {
    expect(items(account({})).item("Sign in to save…")).toBeUndefined();
    const { item, open } = items(account({ savedLogin: false }));
    item("Sign in to save…")?.onSelect();
    expect(open).toHaveBeenCalledWith({ kind: "signin", id: "aaaa1111" });
    expect(item("Forget login…")?.disabled).toBe(true);
  });

  describe("with CLI logins", () => {
    function cliItems(a: Account, cliOnSwitch = false) {
      const status = {
        cliSupported: true, cliCurrent: "", current: "", accounts: [a],
        settings: { cliOnSwitch } as Status["settings"],
      } as unknown as Status;
      const store = {
        status, isPinned: () => false, setHidden: vi.fn(), copyAccountId: vi.fn(), requestSwitch: vi.fn(),
        switchChoices: (x: Account) => switchChoices(status, x),
      };
      const open = vi.fn();
      const list = accountMenuItems(a, store as unknown as AppStore, open);
      return { list, item: (label: string) => list.find((i) => i.label === label), open, store };
    }
    it("offers each switch target when the desktop and the CLI can both switch", () => {
      const a = account({ cli: { saved: true, savedAt: 1, current: false } });
      const { list, item, store } = cliItems(a);
      expect(list.slice(0, 3).map((i) => i.label)).toEqual(["Switch desktop app and CLI", "Switch desktop app only", "Switch CLI only"]);
      item("Switch CLI only")?.onSelect();
      expect(store.requestSwitch).toHaveBeenCalledWith(a, "cli");
    });
    it("no switch items when there is only one thing to switch", () => {
      const { list } = cliItems(account({ cli: { saved: false, savedAt: 0, current: false } }));
      expect(list.some((i) => i.label.startsWith("Switch"))).toBe(false);
    });
    it("Forget CLI login is off without a saved CLI login, and opens its dialog with one", () => {
      expect(cliItems(account({})).item("Forget CLI login…")?.disabled).toBe(true);
      const { item, open } = cliItems(account({ cli: { saved: true, savedAt: 1, current: false } }));
      item("Forget CLI login…")?.onSelect();
      expect(open).toHaveBeenCalledWith({ kind: "cliForget", id: "aaaa1111" });
    });
    it("the account the CLI uses cannot be removed", () => {
      const { item } = cliItems(account({ cli: { saved: true, savedAt: 1, current: true } }));
      expect(item("Remove account…")?.disabledReason).toContain("The CLI uses this account");
    });
    it("no CLI items where the engine has no CLI logins", () => {
      const { item } = items(account({ cli: { saved: true, savedAt: 1, current: false } }));
      expect(item("Forget CLI login…")).toBeUndefined();
    });
  });
});
