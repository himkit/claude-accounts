import { RefreshCw } from "lucide-react";
import { useAppStore } from "~/store";
import { Toggle } from "~/components/controls";
import { accountTitle } from "~/core/format";
import { ownedAccounts } from "~/core/logic";

/** Sync tab: the switch toggle, a manual sync, and the three safety rules. */
export function SyncTab() {
  const s = useAppStore();
  const busy = s.busy !== null;
  const mine = s.status ? ownedAccounts(s.status) : [];
  const on = s.status?.settings.syncOnSwitch ?? false;

  return (
    <div className="max-w-[560px]">
      <Toggle
        label="Sync sessions on every switch"
        help="Two-way sync between your mine accounts. The first sync shows a preview."
        checked={on}
        disabled={busy}
        onChange={(v) => void s.set("syncOnSwitch", v)}
      />
      <h3 className="mt-4 text-[12px] font-semibold uppercase tracking-wide text-secondary">My accounts</h3>
      {mine.length === 0 ? (
        <p className="mt-1.5 text-[12px] text-secondary">
          No account is marked as mine. Mark them in the Accounts tab.
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-[var(--line)]">
          {mine.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-1.5 text-[13px] text-ink">
              <span className="min-w-0 truncate">{accountTitle(a)}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-secondary">{a.sessions} sessions</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void s.syncNow()}
          className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <RefreshCw size={14} /> Sync now
        </button>
        <span className="text-[12px] text-secondary">
          {s.status?.settings.syncConfirmed ? "You confirmed a sync before." : "The first sync shows a preview."}
        </span>
      </div>
      <div className="mt-4">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-secondary">
          Safety design
        </h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[12px] text-secondary">
          <li>The newest copy of each session wins. Sync never deletes.</li>
          <li>Sync never reads or writes accounts that are not marked as mine.</li>
          <li>A backup is made first, so a sync can be undone.</li>
        </ul>
      </div>
    </div>
  );
}
