import { describe, expect, it, vi } from "vitest";
import { createEngine, NOT_TAURI_MESSAGE, type EngineInvoke } from "./engine";
import { engineJson, parseStatus } from "./parse";

const STATUS_OUTPUT = JSON.stringify({
  current: "a",
  signedIn: true,
  claudeRunning: true,
  claudeVersion: "1.0",
  versionTested: true,
  layoutProblems: [],
  pendingRecovery: false,
  settings: {
    syncOnSwitch: false,
    syncConfirmed: false,
    autoSaveLogins: true,
    dailyBackup: true,
    backupKeep: 7,
    showNameInMenuBar: true,
    hidden: [],
    order: [],
    pinned: [],
    liveUsage: true,
  },
  accounts: [],
  paused: [],
});

function fakeInvoke(impl?: (cmd: string, args?: Record<string, unknown>) => unknown): EngineInvoke & ReturnType<typeof vi.fn> {
  return vi.fn(async (cmd: string, args?: Record<string, unknown>) => (impl ? impl(cmd, args) : { ok: true, output: "" })) as never;
}

describe("EngineClient", () => {
  it("decodes status", async () => {
    const invoke = fakeInvoke(() => ({ ok: true, output: STATUS_OUTPUT }));
    const engine = createEngine({ invoke });
    const r = await engine.run(["status"]);
    expect(r.ok).toBe(true);
    expect(parseStatus(r.output).current).toBe("a");
    expect(invoke).toHaveBeenCalledWith("engine_run", { args: ["status"], input: null });
  });
  it("passes arguments and input to engine_run", async () => {
    const invoke = fakeInvoke(() => ({ ok: true, output: '{"got":"pw-123"}' }));
    const engine = createEngine({ invoke });
    const r = await engine.run(["stdin"], "pw-123\n");
    expect(engineJson(r.output).got).toBe("pw-123");
    expect(invoke).toHaveBeenCalledWith("engine_run", { args: ["stdin"], input: "pw-123\n" });
    const call = invoke.mock.calls[0] as unknown[];
    expect(JSON.stringify(call[1])).not.toContain("args\":[\"stdin\",\"pw-123");
  });
  it("error result is not ok", async () => {
    const engine = createEngine({ invoke: fakeInvoke(() => ({ ok: false, output: "Claude did not quit." })) });
    const fail = await engine.run(["fail"]);
    expect(fail.ok).toBe(false);
    expect(fail.output).toBe("Claude did not quit.");
  });
  it("json of a good result", async () => {
    const engine = createEngine({ invoke: fakeInvoke(() => ({ ok: true, output: '{"count": 4}' })) });
    const ok = await engine.run(["sync", "--dry-run"]);
    expect(ok.ok && engineJson(ok.output).count).toBe(4);
  });
  it("json of non-JSON output is empty", async () => {
    const engine = createEngine({ invoke: fakeInvoke(() => ({ ok: true, output: "hello" })) });
    const bad = await engine.run(["badjson"]);
    expect(engineJson(bad.output)).toEqual({});
  });
  it("missing engine is an error, not a crash", async () => {
    const engine = createEngine({
      invoke: fakeInvoke(() => {
        throw new Error("program not found");
      }),
    });
    await expect(engine.run(["status"])).rejects.toThrow("program not found");
  });
  it("rejects with a clear error outside Tauri", async () => {
    const engine = createEngine({ invoke: fakeInvoke(), isTauri: () => false });
    await expect(engine.run(["status"])).rejects.toThrow(NOT_TAURI_MESSAGE);
    await expect(engine.liveUsageFetch()).rejects.toThrow(NOT_TAURI_MESSAGE);
    await expect(engine.platform()).rejects.toThrow(NOT_TAURI_MESSAGE);
    await expect(engine.appVersion()).rejects.toThrow(NOT_TAURI_MESSAGE);
    await expect(engine.openPath("/x")).rejects.toThrow(NOT_TAURI_MESSAGE);
    await expect(engine.setKeepRunning(true)).rejects.toThrow(NOT_TAURI_MESSAGE);
  });
  it("serializes engine runs through a promise queue", async () => {
    const order: string[] = [];
    let releaseFirst: (() => void) | null = null;
    const invoke = fakeInvoke((_cmd, args) => {
      const arg = (args?.args as string[])[0];
      order.push(`start:${arg}`);
      if (arg === "first") {
        return new Promise((resolve) => {
          releaseFirst = () => {
            order.push(`end:${arg}`);
            resolve({ ok: true, output: "{}" });
          };
        });
      }
      order.push(`end:${arg}`);
      return { ok: true, output: "{}" };
    });
    const engine = createEngine({ invoke });
    const first = engine.run(["first"]);
    const second = engine.run(["second"]);
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(["start:first"]);
    releaseFirst!();
    await Promise.all([first, second]);
    expect(order).toEqual(["start:first", "end:first", "start:second", "end:second"]);
  });
  it("continues the queue after a failed run", async () => {
    let calls = 0;
    const engine = createEngine({
      invoke: fakeInvoke(() => {
        calls++;
        if (calls === 1) throw new Error("boom");
        return { ok: true, output: "{}" };
      }),
    });
    const a = engine.run(["a"]);
    const b = engine.run(["b"]);
    await expect(a).rejects.toThrow("boom");
    await expect(b).resolves.toEqual({ ok: true, output: "{}" });
  });
  it("calls the host commands with the contract names and shapes", async () => {
    const invoke = fakeInvoke((cmd, _args) => {
      switch (cmd) {
        case "live_usage_fetch":
          return { a: { ok: true, limits: [], error: null } };
        case "platform":
          return "macos";
        case "app_version":
          return "1.3.0";
        case "open_path":
          return null;
        case "set_keep_running":
          return null;
        default:
          return {};
      }
    });
    const engine = createEngine({ invoke });
    await expect(engine.liveUsageFetch()).resolves.toEqual({ a: { ok: true, limits: [], error: null } });
    await expect(engine.platform()).resolves.toBe("macos");
    await expect(engine.appVersion()).resolves.toBe("1.3.0");
    await expect(engine.openPath("/tmp/switch.log")).resolves.toBeUndefined();
    await expect(engine.setKeepRunning(true)).resolves.toBeUndefined();
    expect(invoke).toHaveBeenNthCalledWith(1, "live_usage_fetch");
    expect(invoke).toHaveBeenNthCalledWith(2, "platform");
    expect(invoke).toHaveBeenNthCalledWith(3, "app_version");
    expect(invoke).toHaveBeenNthCalledWith(4, "open_path", { path: "/tmp/switch.log" });
    expect(invoke).toHaveBeenNthCalledWith(5, "set_keep_running", { value: true });
  });
});
