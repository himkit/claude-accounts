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
  it("the result of a switch names the place and the account", async () => {
    const { resultTitle } = await import("./copy");
    const x = { place: "cli", id: "x", message: null } as const;
    expect(resultTitle({ ...x, state: "done" }, "Sam")).toBe("The CLI now uses Sam");
    expect(resultTitle({ ...x, state: "failed" }, "Sam")).toBe("The CLI did not switch to Sam");
    expect(resultTitle({ ...x, state: "skipped" }, "Sam")).toBe("The CLI was not changed");
    expect(resultTitle({ ...x, place: "desktop", state: "signin" }, "Sam")).toBe("Sam needs a new sign-in in the desktop app");
  });
  it("where saved CLI logins are kept", async () => {
    const { cliForgetConfirm } = await import("./copy");
    const a = { id: "x", name: "sam@example.com", details: null } as unknown as import("./types").Account;
    expect(cliForgetConfirm(a, "dpapi").text).toContain("encrypted for your Windows user");
    expect(cliForgetConfirm(a, "keychain").text).toContain("the Keychain");
  });
});
