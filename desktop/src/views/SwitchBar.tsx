import { useEffect, useRef, type ReactNode } from "react";
import { ArrowRight, X } from "lucide-react";
import { useAppStore } from "~/store";
import { resultTitle } from "~/core/copy";
import { accountLabel } from "~/core/format";
import { cliSupported, hasLogin, inUse, resumeCommands } from "~/core/logic";
import type { Place, SwitchChoice, SwitchFlow, SwitchStep } from "~/core/types";
import { Button, CopyLine, countSessions, PLACE_ICON, PLACE_NAME, placeText, SessionList, Step } from "~/components/ui";

const PLACES: Place[] = ["desktop", "cli"];
const STEP_TEXT: Record<SwitchStep, string> = {
  quit: "Quitting the claude sessions",
  desktop: "Switching the desktop app",
  verify: "Checking the login",
  cli: "Switching the CLI",
};

/** The bar under the table. One place for the whole switch: suggestion, review, progress, result. */
export function SwitchBar() {
  const s = useAppStore();
  const label = useLabel();
  const ref = useRef<HTMLDivElement>(null);
  const { flow } = s;
  const chosen = s.choice.desktop !== undefined || s.choice.cli !== undefined;
  const kind = flow?.kind === "run" ? "run" : chosen ? "review" : flow ? "done" : "none";
  // The button that was just used is gone: keep the keyboard focus here, so Escape and Tab go on from the bar.
  const last = useRef(kind);
  useEffect(() => {
    if (last.current !== kind && document.activeElement === document.body) ref.current?.focus();
    last.current = kind;
  }, [kind]);
  const said =
    flow?.kind === "run" ? STEP_TEXT[flow.steps[flow.at]]
    : flow?.kind === "done" && !chosen ? flow.items.map((x) => `${resultTitle(x, label(x.id))}. ${x.message ?? ""}`).join(" ")
    : "";
  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <div ref={ref} tabIndex={-1} className="flex max-h-[60%] shrink-0 flex-col outline-none!">
        {flow?.kind === "run" ? <Progress flow={flow} /> : chosen ? <Review /> : flow ? <Result flow={flow} /> : <SuggestionBar />}
      </div>
    </>
  );
}

function useLabel() {
  const s = useAppStore();
  return (id: string | null | undefined): string => {
    const a = id ? s.account(id) : null;
    return a ? accountLabel(a, s.accounts) : (id?.slice(0, 8) ?? "");
  };
}

function Bar({ label, children }: { label: string; children: ReactNode }) {
  return <section aria-label={label} className="ds-up min-h-0 overflow-y-auto border-t border-line bg-surface px-5 py-3.5">{children}</section>;
}

function SuggestionBar() {
  const s = useAppStore();
  const label = useLabel();
  const x = s.suggestion;
  if (!x || s.busy !== null) return null;
  const to = label(x.to.id);
  return (
    <Bar label="Suggestion">
      <div className="flex items-center gap-4">
        <p className="ds-body min-w-0 flex-1">
          {label(x.from.id)} is at its limit, or close to it, in the {placeText(x.place)}. {to} has the most room, {Math.round(x.used)}% used.
        </p>
        <Button onClick={() => void s.choose(x.place, x.to.id)}><span className="max-w-[180px] truncate">Choose {to}</span></Button>
      </div>
    </Bar>
  );
}

function Review() {
  const s = useAppStore();
  const label = useLabel();
  const { choice, sessions, readSessions } = s;
  const open = sessions.length > 0;
  // The list stays true while the user reads it, and on Windows it gets shorter as the user quits them.
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void readSessions(), 3000);
    return () => clearInterval(t);
  }, [open, readSessions]);
  if (!s.status) return null;
  const now = inUse(s.status);
  const places = PLACES.filter((p) => choice[p]);
  const wait = s.platform === "windows" && open;
  // One place chosen and the other can follow: offer it here, so both take one confirmation.
  const other: Place = places[0] === "desktop" ? "cli" : "desktop";
  const a = places.length === 1 ? s.account(choice[places[0]]!) : null;
  const follow = a !== null && now[other] !== a.id && hasLogin(a, other) && (other === "desktop" || cliSupported(s.status));
  return (
    <Bar label="Review the switch">
      <div className="flex items-end gap-6">
        <div className="min-w-0 flex-1 space-y-1.5">
          {places.map((p) => {
            const Icon = PLACE_ICON[p];
            return (
              <p key={p} className="ds-body flex items-center gap-2">
                <Icon size={14} className="shrink-0 text-secondary" aria-hidden />
                <span className="w-20 shrink-0 text-secondary">{PLACE_NAME[p]}</span>
                <span className="truncate">{now[p] ? label(now[p]) : "Signed out"}</span>
                <ArrowRight size={14} className="shrink-0 text-secondary" aria-label="to" />
                <strong className="truncate font-semibold">{label(choice[p])}</strong>
              </p>
            );
          })}
          {follow && (
            <Button kind="link" style={{ marginLeft: 14 }} onClick={() => void s.choose(other, a.id)}>
              <span className="max-w-[320px] truncate">Switch the {placeText(other)} to {label(a.id)} too</span>
            </Button>
          )}
          {choice.desktop && <p className="ds-meta">Claude quits and opens again. Tasks that run in it stop.</p>}
          {open && <SessionList sessions={sessions} wait={wait} />}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button kind="quiet" disabled={s.busy !== null} onClick={() => s.cancelChoice()}>Cancel</Button>
          <Button kind="primary" disabled={wait || s.busy !== null} onClick={() => void s.startSwitch()}>
            {wait ? `Waiting for ${countSessions(sessions.length)}` : open ? `Quit ${countSessions(sessions.length)} and switch` : "Switch"}
          </Button>
        </div>
      </div>
    </Bar>
  );
}

function Progress({ flow }: { flow: Extract<SwitchFlow, { kind: "run" }> }) {
  return (
    <Bar label="Switching">
      <ol className="flex flex-wrap gap-x-5 gap-y-2">
        {flow.steps.map((x, i) => <Step key={x} title={STEP_TEXT[x]} state={i < flow.at ? "done" : i === flow.at ? "now" : "todo"} />)}
      </ol>
      {flow.steps[flow.at] === "desktop" && <p className="ds-meta mt-2">If Claude asks to confirm the quit, click Quit.</p>}
    </Bar>
  );
}

const ICON_OF = { done: "done", signin: "error", failed: "error", skipped: "skipped" } as const;

function Result({ flow }: { flow: Extract<SwitchFlow, { kind: "done" }> }) {
  const s = useAppStore();
  const label = useLabel();
  const pick = (f: (p: SwitchFlowItem) => string | undefined): SwitchChoice =>
    Object.fromEntries(flow.items.map((x) => [x.place, f(x)] as const).filter(([, id]) => id));
  const retry = pick((x) => (x.state === "failed" || x.state === "skipped" ? x.id : undefined));
  const back = pick((x) => (x.state === "done" || x.state === "signin" ? flow.before[x.place] : undefined));
  const busy = s.busy !== null;
  return (
    <Bar label="Result">
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1 space-y-2">
          <ul className="space-y-2">
            {flow.items.map((x) => (
              <Step key={x.place} state={ICON_OF[x.state]} title={resultTitle(x, label(x.id))}>
                {x.message && <p className="ds-meta">{x.message}</p>}
              </Step>
            ))}
          </ul>
          {flow.notes.length > 0 && <p className="ds-meta pl-7">{flow.notes.join(" ")}</p>}
          {flow.quit.length > 0 && (
            <div className="pl-7">
              <p className="ds-meta mb-1">Open the conversations again:</p>
              <div className="max-w-[460px] space-y-1">{resumeCommands(flow.quit).map((c) => <CopyLine key={c} text={c} />)}</div>
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {Object.keys(back).length > 0 && <Button disabled={busy} onClick={() => void s.startSwitch(back)}>Switch back</Button>}
          {Object.keys(retry).length > 0 && <Button disabled={busy} onClick={() => void s.startSwitch(retry)}>Try again</Button>}
          <Button kind="quiet" icon aria-label="Close" title="Close" onClick={() => s.closeResult()}><X size={16} /></Button>
        </div>
      </div>
    </Bar>
  );
}
type SwitchFlowItem = Extract<SwitchFlow, { kind: "done" }>["items"][number];
