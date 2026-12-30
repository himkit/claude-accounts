import { useState } from "react";
import { Check, Download, Star } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { openExternal } from "~/views/external";
import { Button } from "~/components/ui";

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
        <Button
          disabled={busy}
          onClick={() => void s.checkForUpdate()}
        >
          Check for updates
        </Button>
        {u?.available && u.latest && (
          <Button
            disabled={busy}
            onClick={() => ui.openDialog({ kind: "installUpdate" })}
            kind="primary"
          >
            <Download size={14} /> Get {u.latest}…
          </Button>
        )}
      </div>
      {u && !u.available && (
        <p className="mt-1.5 text-[12px] text-secondary" role="status">
          {u.error ?? "You have the newest version."}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button
          onClick={() =>
            void s.copyDebugReport().then((m) => {
              setReportMsg(m);
              setTimeout(() => setReportMsg(null), 4000);
            })
          }
        >
          Copy debug report
        </Button>
        <Button
          onClick={() => ui.openDialog({ kind: "uninstall" })}
          style={{ color: "var(--err)" }}
        >
          Remove the command link…
        </Button>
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
      <p className="mt-4 text-[12px] text-secondary">
        Free and open source. Unofficial. Not made by or affiliated with Anthropic.
      </p>
      <p className="mt-1 text-[12px] text-secondary">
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
