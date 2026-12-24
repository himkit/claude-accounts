import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useAppStore } from "~/store";
import { confirmLabel, noLogoutText, placeText, signOutHereText } from "~/core/copy";
import { cliSupported, hasLogin } from "~/core/logic";
import type { Place, SignInFlow } from "~/core/flow";
import { useAccountLabel, useSessionsToQuit } from "~/components/hooks";
import { Button, CopyLine, PLACE_NAME, Radio, ReopenCommands, SessionList, Step } from "~/components/ui";

const ORDER: SignInFlow["phase"][] = ["ready", "saving", "waiting", "saved"];

/** The sign-in for a new account or a missing login, step by step. */
export function SignInSheet({ flow }: { flow: SignInFlow }) {
  const s = useAppStore();
  const ref = useRef<HTMLElement>(null);
  const { place, id, phase, message } = flow;
  const { closeSignIn } = s;
  const label = useAccountLabel();
  const { sessions, wait } = useSessionsToQuit(phase === "ready");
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
    if (!mayClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSignIn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mayClose, closeSignIn]);

  const a = id ? s.account(id) : null;
  const who = a ? label(a.id) : "the new account";
  const cli = s.status !== null && cliSupported(s.status);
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
    <div className="fixed inset-0 z-50 flex justify-end bg-scrim">
      <aside ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="ds-side flex w-[360px] flex-col bg-surface outline-none!">
        <div className="flex items-center gap-2 px-6 py-3">
          <h2 className="ds-title min-w-0 flex-1 truncate leading-7!">{title}</h2>
          {mayClose && <Button kind="quiet" icon aria-label="Close" title="Close" onClick={closeSignIn}><X size={16} /></Button>}
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-2">
          {phase === "ready" && cli && !(a && (hasLogin(a, "desktop") || hasLogin(a, "cli"))) && (
            <div role="radiogroup" aria-label="Where to sign in">
              <p className="ds-meta mb-1">Where do you want to sign in?</p>
              <div className="grid grid-cols-2 gap-2">
                {(["desktop", "cli"] as const).map((p) => (
                  <Radio key={p} checked={p === place} onClick={() => void s.openSignIn(p, id)}>{PLACE_NAME[p]}</Radio>
                ))}
              </div>
            </div>
          )}
          <p role="status" className="sr-only">{said}</p>
          <ol className="space-y-4">
            <Step state={step(1)} title={flow.before ? `Save the login of ${label(flow.before)}, then sign out here` : "Get ready for the sign-in"}>
              {at <= 1 && (
                <p className="ds-meta">
                  {signOutHereText(place, s.status?.cliStore)}
                </p>
              )}
              {phase === "ready" && sessions.length > 0 && <SessionList sessions={sessions} wait={wait} />}
              {phase === "ready" && message && <p className="ds-meta mt-1" role="alert" style={{ color: "var(--err)" }}>{message}</p>}
            </Step>
            <Step state={step(2)} title={place === "desktop" ? `Sign in to ${who} in the desktop app` : `Sign in to ${who} in a terminal`}>
              {phase === "waiting" && place === "cli" && (
                <div className="mt-2 space-y-2">
                  <CopyLine text="claude" />
                  <CopyLine text="/login" />
                  <p className="ds-meta">{noLogoutText}</p>
                </div>
              )}
              {phase === "waiting" && place === "desktop" && <p className="ds-meta">This page continues by itself after the sign-in.</p>}
              {at === 2 && message && <p className="ds-meta mt-1" role="alert" style={{ color: phase === "failed" ? "var(--err)" : "var(--warn)" }}>{message}</p>}
            </Step>
            <Step state={at >= 3 ? "done" : "todo"} title={saved ? `The login of ${label(saved.id)} is saved` : "The app saves the login"} />
          </ol>
          {phase === "saved" && <ReopenCommands sessions={flow.quit} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
          {phase === "ready" && (
            <>
              <Button kind="quiet" onClick={closeSignIn}>Cancel</Button>
              <Button kind="primary" disabled={wait || s.busy !== null} onClick={() => void s.startSignIn()}>
                {confirmLabel("Start", sessions.length, wait)}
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
