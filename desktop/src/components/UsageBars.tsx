import { usageBar } from "~/core/format";
import type { LiveRowState } from "~/core/types";

const levelColor: Record<string, string> = {
  normal: "var(--bar-quiet)",
  high: "var(--bar-high)",
  critical: "var(--bar-critical)",
};

/** Live usage in the Settings table: the first two limits, small. The tooltip has every limit and reset. */
export function UsageCell({ state }: { state: LiveRowState | null }) {
  if (!state) return <span title="No usage for this account: it has no saved login.">—</span>;
  if (state.kind === "unavailable") return <span title={state.reason}>Unavailable</span>;
  const help = [
    ...state.bars.map((bar) => {
      const b = usageBar(bar);
      return `${b.label}: ${b.text}${b.resetText ? `, resets ${b.resetText}` : ""}`;
    }),
    state.lastRead ? `${state.lastRead}${state.reason ? ` (${state.reason})` : ""}` : "Live from claude.ai",
  ].join("\n");
  return (
    <div className="w-[108px] space-y-[3px]" title={help} style={{ opacity: state.lastRead ? 0.6 : 1 }}>
      {state.bars.slice(0, 2).map((bar) => {
        const b = usageBar(bar);
        return (
          <div key={b.label} className="flex items-center gap-1.5">
            <span className="w-8 shrink-0 truncate text-[11px]">{b.label}</span>
            <span className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: "var(--bar-track)" }}>
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.round(b.fraction * 100)}%`, background: levelColor[b.level] }}
              />
            </span>
            <span className="w-8 shrink-0 text-right text-[11px] tabular-nums">{b.text}</span>
          </div>
        );
      })}
    </div>
  );
}
