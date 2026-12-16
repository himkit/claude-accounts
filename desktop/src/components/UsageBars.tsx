import { usageBar } from "~/core/format";
import type { UsageBar as Bar } from "~/core/types";

const levelColor: Record<string, string> = {
  normal: "var(--bar-quiet)",
  high: "var(--bar-high)",
  critical: "var(--bar-critical)",
};

/** One live-usage bar: label, track, percent, and the reset time when it matters. */
export function UsageRow({ bar }: { bar: Bar }) {
  const b = usageBar(bar);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 truncate text-[11px] text-secondary">{b.label}</span>
      <span
        className="h-[6px] min-w-0 flex-1 overflow-hidden rounded-full"
        style={{ background: "var(--bar-track)" }}
        role="img"
        aria-label={`${b.label} ${b.text}${b.showsReset && b.resetText ? `, resets ${b.resetText}` : ""}`}
      >
        <span
          className="block h-full rounded-full transition-[width]"
          style={{ width: `${Math.round(b.fraction * 100)}%`, background: levelColor[b.level] }}
        />
      </span>
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-secondary">
        {b.text}
      </span>
      {b.showsReset && b.resetText && (
        <span className="shrink-0 text-[11px] text-secondary">· {b.resetText}</span>
      )}
    </div>
  );
}

/** Live usage under one account: bars, or the last value with its age + reason. */
export function UsageBars({ bars }: { bars: Bar[] }) {
  return (
    <div className="mt-1.5 space-y-[3px]">
      {bars.map((b) => (
        <UsageRow key={`${b.label}-${b.percent}`} bar={b} />
      ))}
    </div>
  );
}
