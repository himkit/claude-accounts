// The IPC boundary to the Rust host (src-tauri). Every call goes through `invoke`.
// Engine runs are serialized with a promise queue: the engine holds a lock, so two runs
// must never race from the webview. Importing this module in a plain browser never throws;
// calls reject with a clear message instead.

import { invoke as tauriInvoke, isTauri as tauriIsTauri } from "@tauri-apps/api/core";
import type { EngineResult, LiveAccountUsage } from "./types";
import type { Platform } from "~/store/contract";

export const NOT_TAURI_MESSAGE = "This action is only available in the Claude Accounts desktop app.";

export type EngineInvoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export interface EngineDeps {
  invoke?: EngineInvoke;
  /** Injection for tests; defaults to Tauri's isTauri() (or true when invoke is injected). */
  isTauri?: () => boolean;
}

export interface Engine {
  run(args: string[], input?: string): Promise<EngineResult>;
  liveUsageFetch(): Promise<Record<string, LiveAccountUsage>>;
  platform(): Promise<Platform>;
  appVersion(): Promise<string>;
  /** The engine program the host runs, for Settings → Advanced. */
  enginePath(): Promise<string>;
  openPath(path: string): Promise<void>;
  setKeepRunning(value: boolean): Promise<void>;
}

export function createEngine(deps: EngineDeps = {}): Engine {
  const invokeImpl: EngineInvoke = deps.invoke ?? ((cmd, args) => tauriInvoke(cmd, args));
  const available = deps.isTauri ?? (deps.invoke ? () => true : () => tauriIsTauri());

  let tail: Promise<void> = Promise.resolve();

  async function runNow(args: string[], input?: string): Promise<EngineResult> {
    requireTauri();
    const result = await invokeImpl<EngineResult>("engine_run", { args, input: input ?? null });
    if (result && typeof result === "object") {
      const r = result as Partial<EngineResult>;
      return {
        ok: r.ok === true,
        output: typeof r.output === "string" ? r.output : "",
      };
    }
    throw new Error("Cannot read the engine output.");
  }

  function requireTauri(): void {
    if (!available()) throw new Error(NOT_TAURI_MESSAGE);
  }

  return {
    run(args: string[], input?: string): Promise<EngineResult> {
      // Chain on the shared tail so runs happen one after another; a failed run does not stop the queue.
      const job = tail.then(() => runNow(args, input));
      tail = job.then(
        () => undefined,
        () => undefined,
      );
      return job;
    },

    async liveUsageFetch(): Promise<Record<string, LiveAccountUsage>> {
      requireTauri();
      const r = await invokeImpl<Record<string, LiveAccountUsage>>("live_usage_fetch");
      return r ?? {};
    },

    async platform(): Promise<Platform> {
      requireTauri();
      return (await invokeImpl<Platform>("platform")) as Platform;
    },

    async appVersion(): Promise<string> {
      requireTauri();
      return String((await invokeImpl<string>("app_version")) ?? "");
    },

    async enginePath(): Promise<string> {
      requireTauri();
      return String((await invokeImpl<string>("engine_path")) ?? "");
    },

    async openPath(path: string): Promise<void> {
      requireTauri();
      await invokeImpl<void>("open_path", { path });
    },

    async setKeepRunning(value: boolean): Promise<void> {
      requireTauri();
      await invokeImpl<void>("set_keep_running", { value });
    },
  };
}
