import { useEffect } from "react";
import { useAppStore } from "~/store";
import { labelOf } from "~/core/format";
import type { CliSession } from "~/core/types";

/** The name of an account by its ID, as in the table; "" for no ID. */
export function useAccountLabel(): (id: string | null | undefined) => string {
  const { accounts } = useAppStore();
  return (id) => (id ? labelOf(id, accounts) : "");
}

/** The claude sessions that must quit first. While `asking`, the list is read again every 3 s, so it stays true
 * and, on Windows, gets shorter as the user quits them. `wait`: only the user can quit them (Windows). */
export function useSessionsToQuit(asking: boolean): { sessions: CliSession[]; wait: boolean } {
  const { sessions, platform, readSessions } = useAppStore();
  const poll = asking && sessions.length > 0;
  useEffect(() => {
    if (!poll) return;
    const t = setInterval(() => void readSessions(), 3000);
    return () => clearInterval(t);
  }, [poll, readSessions]);
  return { sessions, wait: platform === "windows" && sessions.length > 0 };
}
