// The building blocks of the design system (looks: styles/ds.css).

import { useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { Check, Copy, LoaderCircle, Minus, Monitor, SquareTerminal, TriangleAlert } from "lucide-react";
import { useAppStore } from "~/store";
import { reopenText, sessionsText } from "~/core/copy";
import { limitWords, usageBar } from "~/core/format";
import { resumeCommands, sessionLine } from "~/core/logic";
import type { Place } from "~/core/flow";
import type { CliSession, UsageBar } from "~/core/types";

export const PLACE_NAME: Record<Place, string> = { desktop: "Desktop app", cli: "CLI" };
export const PLACE_ICON = { desktop: Monitor, cli: SquareTerminal };

/** One primary button on screen at a time. `icon`: a square button; give it an aria-label. */
export function Button({ kind, icon, ...p }: { kind?: "primary" | "danger" | "quiet" | "link"; icon?: boolean; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="ds-btn" data-kind={kind} data-icon={icon || undefined} {...p} />;
}

const LEVEL_TEXT = { normal: "var(--ink)", high: "var(--warn)", critical: "var(--err)" };
/** The color of a usage bar by its level. */
export const LEVEL_FILL = { normal: "var(--bar-quiet)", high: "var(--bar-high)", critical: "var(--bar-critical)" };

/** One usage limit: name, percent, bar. */
export function Meter({ bar }: { bar: UsageBar }) {
  const b = usageBar(bar);
  return (
    <div title={b.resetText ? `Resets ${b.resetText}` : undefined}>
      <div className="ds-meta flex justify-between gap-2">
        <span className="truncate">{limitWords(b.label).title}</span>
        <span className="font-semibold tabular-nums" style={{ color: LEVEL_TEXT[b.level] }}>{b.text}</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-track" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${Math.round(b.fraction * 100)}%`, background: LEVEL_FILL[b.level] }} />
      </div>
    </div>
  );
}

export type ChoiceState = "in-use" | "ready" | "next" | "leaving";
const CHOICE_TEXT: Record<ChoiceState, string> = { "in-use": "In use", ready: "Ready", next: "Will switch", leaving: "In use now" };

/** One account in one place of the table. `label` names both for a screen reader. */
export function Choice({ state, label, ...p }: { state: ChoiceState; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Radio checked={state === "in-use" || state === "next"} aria-label={`${label}: ${CHOICE_TEXT[state]}`} data-state={state} {...p}>
      {CHOICE_TEXT[state]}
    </Radio>
  );
}

/** One of several, as a button with a round mark. */
export function Radio({ checked, children, ...p }: { checked: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="ds-choice" {...p}>
      <i aria-hidden />
      {children}
    </button>
  );
}

const stepIcon = {
  todo: <span className="h-2.5 w-2.5 rounded-full border" style={{ borderColor: "var(--control)" }} />,
  now: <LoaderCircle size={16} className="motion-safe:animate-spin" style={{ color: "var(--accent-ink)" }} />,
  done: <Check size={16} style={{ color: "var(--ok)" }} />,
  error: <TriangleAlert size={16} style={{ color: "var(--err)" }} />,
  skipped: <Minus size={16} style={{ color: "var(--secondary)" }} />,
};

/** One step or one result: an icon, a title, and details below it. */
export function Step({ state, title, children }: { state: keyof typeof stepIcon; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3" aria-current={state === "now" ? "step" : undefined}>
      <span className="mt-px grid h-4 w-4 shrink-0 place-items-center" aria-hidden>{stepIcon[state]}</span>
      <div className="min-w-0 flex-1">
        <p className={state === "todo" ? "ds-body text-secondary!" : "ds-body font-medium"}>{title}</p>
        {children}
      </div>
    </li>
  );
}

/** A command with a copy button. */
export function CopyLine({ text }: { text: string }) {
  const s = useAppStore();
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md bg-wash py-1 pr-1 pl-3">
      <code className="ds-code min-w-0 flex-1 truncate" title={text}>{text}</code>
      <Button
        kind="quiet"
        icon
        aria-label={done ? "Copied" : `Copy ${text}`}
        title={done ? "Copied" : "Copy"}
        onClick={() => {
          void s.copyText(text).then((ok) => {
            if (!ok) return;
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          });
        }}
      >
        {done ? <Check size={14} /> : <Copy size={14} />}
      </Button>
    </div>
  );
}

/** The claude sessions that must quit before the CLI can change. On Windows the user quits them. */
export function SessionList({ sessions, wait }: { sessions: CliSession[]; wait: boolean }) {
  return (
    <div className="ds-meta">
      <p>{sessionsText(sessions.length, wait)}</p>
      <ul className="mt-1">
        {sessions.map((x) => <li key={x.pid} className="ds-code truncate">{sessionLine(x)}</li>)}
      </ul>
    </div>
  );
}

/** The commands that open quit claude sessions again. */
export function ReopenCommands({ sessions }: { sessions: CliSession[] }) {
  if (sessions.length === 0) return null;
  const commands = resumeCommands(sessions);
  return (
    <div className="max-w-[492px] pl-7">
      <p className="ds-meta mb-1">{reopenText(commands)}</p>
      <div className="space-y-1">{commands.map((c) => <CopyLine key={c} text={c} />)}</div>
    </div>
  );
}
