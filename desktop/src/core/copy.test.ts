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
