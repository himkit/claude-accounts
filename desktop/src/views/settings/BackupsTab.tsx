import { useEffect } from "react";
import { Archive, FolderOpen, Minus, Plus } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { Toggle } from "~/components/controls";
import { clampBackupKeep } from "~/core/logic";

/** Format the backup's modified time the way the list does: relative. */
function modifiedLine(modified: number): string {
  const diff = Math.max(1, Math.floor(Date.now() / 1000) - modified);
  if (diff < 60) return `${diff} sec. ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)} min. ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hr. ago`;
  return `${Math.floor(diff / 86400)} days ago`;
}

/** Backups tab: restore an earlier list, or back up now. */
export function BackupsTab() {
  const s = useAppStore();
  const ui = useUiStore();
  const busy = s.busy !== null;
  const st = s.status;
  const keep = st?.settings.backupKeep ?? 7;
  const setKeep = (days: number) => void s.setNumber("backupKeep", clampBackupKeep(days));
  const step = "rounded-md border border-line bg-surface p-1 text-secondary hover:bg-wash disabled:opacity-45";

  useEffect(() => {
    void s.loadBackups();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="max-w-[560px]">
      <Toggle
        label="Daily backup"
        help="Copy all session lists to the backup folder once a day."
        checked={st?.settings.dailyBackup ?? true}
        disabled={!st || busy}
        onChange={(v) => void s.set("dailyBackup", v)}
      />
      <div className="flex items-center justify-between gap-4 py-1.5">
        <span className="text-[13px] text-ink">Days of backups to keep</span>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Keep one day less" disabled={!st || busy || keep <= 1} onClick={() => setKeep(keep - 1)} className={step}>
            <Minus size={14} />
          </button>
          <span className="w-6 text-center text-[13px] tabular-nums text-ink" aria-live="polite">{keep}</span>
          <button type="button" aria-label="Keep one day more" disabled={!st || busy || keep >= 60} onClick={() => setKeep(keep + 1)} className={step}>
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div className="mb-3 mt-1 border-t border-line" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-secondary">
          A restore backs up the current state first, so you can undo it.
        </p>
        <div className="flex shrink-0 gap-1.5">
        <button
          type="button"
          disabled={!st?.paths}
          onClick={() => void s.openFolder("backups")}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <FolderOpen size={14} /> Open folder
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void s.backup().then(() => s.loadBackups())}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <Archive size={14} /> Back up now
        </button>
        </div>
      </div>
      {s.backups.length === 0 ? (
        <p className="mt-4 text-[13px] text-secondary">No backups yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {s.backups.map((b) => (
            <li
              key={b.name}
              className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink">
                  {s.backupTitle(b)}
                </p>
                <p className="text-[11px] text-faint">
                  {b.sessions} sessions · {modifiedLine(b.modified)}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => ui.openDialog({ kind: "restore", name: b.name })}
                className="shrink-0 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
