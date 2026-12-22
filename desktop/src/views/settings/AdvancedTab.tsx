import { useState } from "react";
import { Check, Copy, FileText, FolderOpen } from "lucide-react";
import { useAppStore } from "~/store";

function FolderRow({ label, path }: { label: string; path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 py-1">
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-secondary">{label}</p>
        <p className="truncate font-mono text-[12px] text-ink" title={path}>
          {path}
        </p>
      </div>
      <button
        type="button"
        aria-label={`Copy ${label} path`}
        onClick={() => {
          void navigator.clipboard.writeText(path).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="shrink-0 rounded-md p-1.5 text-secondary hover:bg-wash"
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}

/** Advanced tab: data folders, the log, and the Claude version check. */
export function AdvancedTab() {
  const s = useAppStore();
  const st = s.status;
  const paths = st?.paths;

  return (
    <div className="max-w-[560px]">
      <h3 className="text-[12px] font-semibold uppercase tracking-wide text-secondary">
        Data folders
      </h3>
      {paths ? (
        <div className="mt-1 divide-y divide-[var(--line)]">
          <FolderRow label="Saved logins and settings" path={paths.base} />
          <FolderRow label="Backups" path={paths.backups} />
          <FolderRow label="App data" path={paths.app} />
          {s.enginePath && <FolderRow label="Engine" path={s.enginePath} />}
        </div>
      ) : (
        <p className="mt-1 text-[12px] text-secondary">
          The app has not read the folders yet. They show here after the first refresh.
        </p>
      )}
      <div className="mt-3 flex gap-1.5">
        <button
          type="button"
          disabled={!paths}
          onClick={() => void s.openFolder("base")}
          className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <FolderOpen size={14} /> Show saved logins
        </button>
        <button
          type="button"
          onClick={() => void s.openLog()}
          className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash"
        >
          <FileText size={14} /> Open log
        </button>
      </div>

      <h3 className="mt-5 text-[12px] font-semibold uppercase tracking-wide text-secondary">
        Claude version
      </h3>
      {!st ? (
        <p className="mt-1 text-[12px] text-secondary">Reading accounts…</p>
      ) : (
        <p className="mt-1 text-[13px] text-ink">
          Claude {st.claudeVersion === "" ? "(unknown version)" : st.claudeVersion} ·{" "}
          {st.versionTested ? (
            <span style={{ color: "var(--ok)" }}>tested</span>
          ) : (
            <span style={{ color: "var(--warn)" }}>not tested yet</span>
          )}
        </p>
      )}
      {st && (
        <p className="mt-1 text-[13px] text-ink">
          Login layout:{" "}
          {st.layoutProblems.length === 0 ? (
            <span style={{ color: "var(--ok)" }}>known</span>
          ) : (
            <span style={{ color: "var(--err)" }}>not known, switching is blocked</span>
          )}
        </p>
      )}
      {st && st.layoutProblems.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] text-err">
          {st.layoutProblems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <h3 className="mt-5 text-[12px] font-semibold uppercase tracking-wide text-secondary">Repair</h3>
      <div className="mt-1 flex items-center justify-between gap-3">
        <p className="text-[13px] text-ink">
          {st?.pendingRecovery ? "A switch stopped in the middle." : "No unfinished switch."}
        </p>
        <button
          type="button"
          disabled={!st?.pendingRecovery || s.busy !== null}
          onClick={() => void s.recover()}
          className="shrink-0 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          Recover now
        </button>
      </div>
    </div>
  );
}
