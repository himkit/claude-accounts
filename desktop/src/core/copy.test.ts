import { describe, expect, it } from "vitest";
import { uninstallConfirm } from "./copy";
import { liveUsageReason } from "./format";

describe("texts name only the user's own system", () => {
  it("uninstall on Windows points to Installed apps, on Linux to the package manager", () => {
    expect(uninstallConfirm("windows").text).toContain("Installed apps");
    expect(uninstallConfirm("windows").text).not.toContain("Linux");
    expect(uninstallConfirm("linux").text).toContain("package manager");
  });
  it("a login that Windows binds to Claude has a reason in words", () => {
    expect(liveUsageReason("decrypt-app-bound")).not.toContain("decrypt-app-bound");
  });
});

describe("claude CLI texts", () => {
  it("switch dialog by target and sessions", async () => {
    const { switchConfirm, cliForgetConfirm } = await import("./copy");
    const a = { id: "x", name: "sam@example.com", details: null } as unknown as import("./types").Account;
    expect(switchConfirm(a).title).toBe("Switch to sam@example.com?");
    expect(switchConfirm(a, "cli")).toMatchObject({ title: "Switch the CLI to sam@example.com?", ok: "Switch CLI" });
    const two = [{ pid: 1, cwd: "", app: "" }, { pid: 2, cwd: "", app: "" }];
    expect(switchConfirm(a, "both", two)).toMatchObject({
      title: "Quit 2 claude sessions, then switch the desktop app and the CLI to sam@example.com?", ok: "Quit and Switch",
    });
    expect(switchConfirm(a, "desktop", two).ok).toBe("Switch");
    expect(cliForgetConfirm(a, "dpapi").text).toContain("encrypted for your Windows user");
    expect(cliForgetConfirm(a, "keychain").text).toContain("the Keychain");
  });
});
