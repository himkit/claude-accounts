// The building blocks of the design system (looks: styles/ds.css).

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Check, Copy, LoaderCircle, Minus, Monitor, SquareTerminal, TriangleAlert } from "lucide-react";
import { useAppStore } from "~/store";
import { usageLevel } from "~/core/format";
import { sessionLine } from "~/core/logic";
import type { CliSession, Place, UsageBar } from "~/core/types";

export const PLACE_NAME: Record<Place, string> = { desktop: "Desktop app", cli: "CLI" };
export const PLACE_ICON = { desktop: Monitor, cli: SquareTerminal };
/** The name inside a sentence. */
export const placeText = (p: Place) => (p === "desktop" ? "desktop app" : "CLI");

/** One primary button on screen at a time. `icon`: a square button; give it an aria-label. */
export function Button({ kind, icon, ...p }: { kind?: "primary" | "danger" | "quiet" | "link"; icon?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="ds-btn" data-kind={kind} data-icon={icon || undefined} {...p} />;
}

const levelText = { normal: "var(--ink)", high: "var(--warn)", critical: "var(--err)" };
const levelFill = { normal: "var(--bar-quiet)", high: "var(--bar-high)", critical: "var(--bar-critical)" };

/** One usage limit: name, percent, bar. */
export function Meter({ bar }: { bar: UsageBar }) {
  const level = usageLevel(bar.percent);
  return (
    <div title={bar.resetText ? `Resets ${bar.resetText}` : undefined}>
      <div className="ds-meta flex justify-between gap-2">
        <span className="truncate">{bar.label === "5h" ? "5 hours" : bar.label}</span>
        <span className="font-semibold tabular-nums" style={{ color: levelText[level] }}>{Math.round(bar.percent)}%</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-track" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, bar.percent))}%`, background: levelFill[level] }} />
      </div>
    </div>
  );
}

export type ChoiceState = "in-use" | "ready" | "next" | "leaving";
const CHOICE_TEXT: Record<ChoiceState, string> = { "in-use": "In use", ready: "Ready", next: "Will switch", leaving: "In use now" };

/** One account in one place of the table. `label` names both for a screen reader. */
export function Choice({ state, label, ...p }: { state: ChoiceState; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={state === "in-use" || state === "next"}
      aria-label={`${label}: ${CHOICE_TEXT[state]}`}
      data-state={state}
      className="ds-choice"
      {...p}
    >
      <i aria-hidden />
      {CHOICE_TEXT[state]}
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
    <div className="flex items-center gap-2 rounded-md bg-wash py-0.5 pr-0.5 pl-2.5">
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
  const one = sessions.length === 1;
  return (
    <div className="ds-meta">
      <p>
        {wait
          ? `Type /exit in ${one ? "this claude session" : "these claude sessions"} first. The list updates by itself.`
          : `${one ? "This claude session quits" : "These claude sessions quit"} first, so none can write its old login back. Work in progress stops, the conversations stay.`}
      </p>
      <ul className="mt-1">
        {sessions.map((x) => <li key={x.pid} className="ds-code truncate">{sessionLine(x)}</li>)}
      </ul>
    </div>
  );
}

/** "1 session" or "2 sessions". */
export const countSessions = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);
