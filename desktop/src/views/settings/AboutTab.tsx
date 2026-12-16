import { useState } from "react";
import { Check, Download, Star } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { openExternal } from "~/views/external";

const REPO = "https://github.com/himkit/claude-accounts";
const RELEASES = "https://github.com/himkit/claude-accounts/releases";

/** About tab: version, updates, debug report, uninstall, links. */
export function AboutTab() {
  const s = useAppStore();
  const ui = useUiStore();
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const busy = s.busy !== null;
  const u = s.update;

  return (
    <div className="max-w-[560px] text-[13px]">
      <p className="text-ink">
        Claude Accounts {s.appVersion} · {s.platform}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void s.checkForUpdate()}
          className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          Check for updates
        </button>
        {u?.available && u.latest && (
          <button
            type="button"
            disabled={busy}
            onClick={() => ui.openDialog({ kind: "installUpdate" })}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium text-white disabled:opacity-60"
            style={{ background: "var(--accent)" }}
          >
            <Download size={14} /> Install {u.latest}
          </button>
        )}
      </div>
      {u && !u.available && (
        <p className="mt-1.5 text-[12px] text-secondary" role="status">
          {u.error ?? "You have the newest version."}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            void s.copyDebugReport().then((m) => {
              setReportMsg(m);
              setTimeout(() => setReportMsg(null), 4000);
            })
          }
          className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash"
        >
          Copy debug report
        </button>
        <button
          type="button"
          onClick={() => ui.openDialog({ kind: "uninstall" })}
          className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] hover:bg-wash"
          style={{ color: "var(--err)" }}
        >
          Uninstall…
        </button>
      </div>
      {reportMsg && (
        <p className="mt-1.5 flex items-center gap-1 text-[12px] text-secondary" role="status">
          <Check size={13} /> {reportMsg}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
        <button
          type="button"
          onClick={() => s.openGitHub()}
          className="flex items-center gap-1 text-accent-ink underline"
        >
          <Star size={13} /> Repository
        </button>
        <button
          type="button"
          onClick={() => openExternal(RELEASES)}
          className="text-accent-ink underline"
        >
          Releases
        </button>
        <button
          type="button"
          onClick={() => ui.setGuideOpen(true)}
          className="text-accent-ink underline"
        >
          Show the guide
        </button>
      </div>
      <p className="mt-4 text-[12px] text-faint">
        Free and open source. Unofficial. Not made by or affiliated with Anthropic.
      </p>
      <p className="mt-1 text-[12px] text-faint">
        <button
          type="button"
          onClick={() => openExternal(REPO)}
          className="underline"
        >
          github.com/himkit/claude-accounts
        </button>
      </p>
    </div>
  );
}
