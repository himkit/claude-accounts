import { RefreshCw } from "lucide-react";
import { useAppStore } from "~/store";
import { Toggle } from "~/components/controls";

/** Sync tab: the switch toggle, a manual sync, and the three safety rules. */
export function SyncTab() {
  const s = useAppStore();
  const busy = s.busy !== null;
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
      <div className="mt-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void s.syncNow()}
          className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <RefreshCw size={14} /> Sync now
        </button>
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
