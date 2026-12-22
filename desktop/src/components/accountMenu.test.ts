import { describe, expect, it, vi } from "vitest";
import type { AppStore } from "~/store/contract";
import type { Account, Status } from "~/core/types";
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
});
