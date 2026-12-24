import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useAppStore } from "~/store";
import { cliStoreText } from "~/core/copy";
import { accountLabel } from "~/core/format";
import { cliSupported, hasLogin, resumeCommands } from "~/core/logic";
import type { Place, SignInFlow } from "~/core/types";
import { Button, CopyLine, countSessions, PLACE_NAME, placeText, SessionList, Step } from "~/components/ui";

const ORDER: SignInFlow["phase"][] = ["ready", "saving", "waiting", "saved"];

/** The sign-in for a new account or a missing login, step by step. */
export function SignInSheet({ flow }: { flow: SignInFlow }) {
  const s = useAppStore();
  const ref = useRef<HTMLElement>(null);
  const { place, id, phase, message } = flow;
  const { readSessions, closeSignIn } = s;
  const open = s.sessions.length > 0;
  const mayClose = (phase === "ready" || phase === "saved") && s.busy === null;
  // The keyboard focus moves into the sheet, stays in it when a step replaces its buttons, and returns
  // to the button that opened it.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    ref.current?.focus();
    return () => {
      if (!(opener instanceof HTMLElement)) return;
      // After a sign-in from the table, the "Sign in" button is now the choice in the same cell.
      const cell = opener.isConnected ? opener : document.querySelector<HTMLElement>(`[data-cell="${opener.dataset.cell}"]`);
      cell?.focus();
    };
  }, [opener]);
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus();
  }, [phase, place]);
  useEffect(() => {
    if (!open || phase !== "ready") return;
    const t = setInterval(() => void readSessions(), 3000);
    return () => clearInterval(t);
  }, [open, phase, readSessions]);
  useEffect(() => {
    if (!mayClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSignIn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mayClose, closeSignIn]);

  const label = (x: string | null) => {
    const a = x ? s.account(x) : null;
    return a ? accountLabel(a, s.accounts) : x ? x.slice(0, 8) : "";
  };
  const a = id ? s.account(id) : null;
  const who = a ? label(a.id) : "the new account";
  const cli = s.status !== null && cliSupported(s.status);
  const wait = s.platform === "windows" && open;
  const saved = flow.savedId ? s.account(flow.savedId) : null;
  const other: Place = place === "desktop" ? "cli" : "desktop";
  const otherMissing = saved !== null && !hasLogin(saved, other) && (other === "desktop" || cli);
  const at = phase === "failed" ? 2 : ORDER.indexOf(phase);
  const step = (i: number) => (at > i ? "done" : at < i ? "todo" : phase === "failed" ? "error" : "now");
  const said =
    phase === "waiting" ? message ?? `Waiting for the sign-in to ${who}`
    : phase === "saved" ? `The login of ${label(flow.savedId)} is saved`
    : "";
  const title = a ? `Sign in to ${who}` : "Add account";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
      <aside ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="ds-side flex w-[360px] flex-col bg-surface outline-none!">
        <div className="flex items-center gap-2 px-5 py-3">
          <h2 className="ds-title min-w-0 flex-1 truncate leading-7!">{title}</h2>
          {mayClose && <Button kind="quiet" icon aria-label="Close" title="Close" onClick={closeSignIn}><X size={16} /></Button>}
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-2">
          {phase === "ready" && cli && !(a && (hasLogin(a, "desktop") || hasLogin(a, "cli"))) && (
            <div role="radiogroup" aria-label="Where to sign in">
              <p className="ds-meta mb-1">Where do you want to sign in?</p>
              <div className="grid grid-cols-2 gap-2">
                {(["desktop", "cli"] as const).map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={p === place} className="ds-choice" onClick={() => void s.openSignIn(p, id)}>
                    <i aria-hidden />
                    {PLACE_NAME[p]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p role="status" className="sr-only">{said}</p>
          <ol className="space-y-4">
            <Step state={step(1)} title={flow.before ? `Save the login of ${label(flow.before)}, then sign out here` : "Get ready for the sign-in"}>
              {at <= 1 && (
                <p className="ds-meta">
                  {place === "desktop"
                    ? "Claude quits and opens signed out. Tasks that run in it stop."
                    : `Only on this computer. The saved login keeps working, in ${cliStoreText(s.status?.cliStore)}.`}
                </p>
              )}
              {phase === "ready" && open && <SessionList sessions={s.sessions} wait={wait} />}
              {phase === "ready" && message && <p className="ds-meta mt-1" role="alert" style={{ color: "var(--err)" }}>{message}</p>}
            </Step>
            <Step state={step(2)} title={place === "desktop" ? `Sign in to ${who} in the Claude window` : `Sign in to ${who} in a terminal`}>
              {phase === "waiting" && place === "cli" && (
                <div className="mt-1.5 space-y-1.5">
                  <CopyLine text="claude" />
                  <CopyLine text="/login" />
                  <p className="ds-meta">Do not use /logout. It ends the login on the server, and the saved copy stops working too.</p>
                </div>
              )}
              {phase === "waiting" && place === "desktop" && <p className="ds-meta">This page continues by itself after the sign-in.</p>}
              {at === 2 && message && <p className="ds-meta mt-1" role="alert" style={{ color: phase === "failed" ? "var(--err)" : "var(--warn)" }}>{message}</p>}
            </Step>
            <Step state={at >= 3 ? "done" : "todo"} title={saved ? `The login of ${label(saved.id)} is saved` : "The app saves the login"} />
          </ol>
          {phase === "saved" && flow.quit.length > 0 && (
            <div className="pl-7">
              <p className="ds-meta mb-1">Open the conversations again:</p>
              <div className="space-y-1">{resumeCommands(flow.quit).map((c) => <CopyLine key={c} text={c} />)}</div>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
          {phase === "ready" && (
            <>
              <Button kind="quiet" onClick={closeSignIn}>Cancel</Button>
              <Button kind="primary" disabled={wait || s.busy !== null} onClick={() => void s.startSignIn()}>
                {wait ? `Waiting for ${countSessions(s.sessions.length)}` : open ? `Quit ${countSessions(s.sessions.length)} and start` : "Start"}
              </Button>
            </>
          )}
          {(phase === "saving" || phase === "waiting" || phase === "failed") && (
            <Button disabled={phase === "saving"} onClick={() => void s.stopSignIn()}>
              <span className="max-w-[180px] truncate" title={label(flow.before)}>{flow.before ? `Go back to ${label(flow.before)}` : "Stop"}</span>
            </Button>
          )}
          {phase === "failed" && <Button kind="primary" onClick={() => void s.startSignIn()}>Wait again</Button>}
          {phase === "saved" && (
            <>
              {otherMissing && <Button onClick={() => void s.openSignIn(other, saved.id)}>Sign in to the {placeText(other)} too</Button>}
              <Button kind="primary" onClick={closeSignIn}>Done</Button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
