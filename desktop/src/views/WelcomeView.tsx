import { useState } from "react";
import { ArrowLeftRight, KeyRound, Pause, Save, Star, UserPlus, Users } from "lucide-react";
import { useAppStore } from "~/store";
import { cliSupported } from "~/core/logic";
import { useUiStore } from "~/store/ui";
import { accountTitle } from "~/core/format";
import { Avatar } from "~/components/Avatar";
import { Toggle } from "~/components/controls";

function Point({ icon: Icon, text }: { icon: typeof KeyRound; text: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon size={18} className="mt-[1px] shrink-0 text-accent" aria-hidden />
      <p className="text-[13px] text-ink">{text}</p>
    </div>
  );
}

/** First-run guide in the app's voice: what it does, your accounts, finish. */
export function WelcomeView({ onDone }: { onDone: () => void }) {
  const s = useAppStore();
  const ui = useUiStore();
  const [page, setPage] = useState(0);
  const st = s.status;

  const finish = () => {
    s.finishWelcome();
    ui.setGuideOpen(false);
    onDone();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-canvas p-4">
      <div className="flex max-h-full w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-line bg-surface" style={{ boxShadow: "var(--shadow)" }}>
        <div className="flex gap-1.5 px-5 pt-5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-1 flex-1 rounded-full"
              style={{ background: i <= page ? "var(--accent)" : "var(--bar-track)" }}
            />
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5" role="region" aria-label={`Guide page ${page + 1} of 3`}>
          {page === 0 && (
            <div className="space-y-3.5">
              <Users size={40} className="text-accent" aria-hidden />
              <h1 className="text-[17px] font-bold text-ink">Welcome to Claude Accounts</h1>
              <p className="text-[13px] text-secondary">
                Switch the Claude desktop app between your accounts with one click. You
                never lose a session.
              </p>
              <div className="space-y-2.5">
                <Point icon={KeyRound} text="Sign in to each account one time. The app saves the login and switches with one click." />
                <Point icon={ArrowLeftRight} text="Keep the session lists of your own accounts in sync." />
                <Point icon={Pause} text="Get a notification when a session stops on the usage limit." />
                <Point icon={Save} text="Daily backups, and a restore that can be undone." />
              </div>
              <p className="text-[12px] text-faint">
                {st && cliSupported(st)
                  ? "The `claude` CLI in your terminals has its own login. To switch it too, add a CLI login later (optional): Settings → Accounts → Add CLI login."
                  : "The Terminal `claude` CLI is not changed. It keeps its own login."}
              </p>
            </div>
          )}
          {page === 1 && (
            <div>
              <h1 className="text-[16px] font-bold text-ink">Your accounts</h1>
              <p className="mt-1 text-[13px] text-secondary">
                Turn on Mine for each account that is yours. Sync uses only these
                accounts. To add a login that is missing, click Add account and sign in
                one time.
              </p>
              <div className="mt-3 space-y-1.5">
                {(st?.accounts ?? []).map((a) => (
                  <div key={a.id} className="flex items-center gap-2.5 rounded-lg bg-wash px-2.5 py-2">
                    <Avatar account={a} size={26} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink">{accountTitle(a)}</p>
                      <p className="text-[11px] text-secondary">
                        {a.sessions} sessions · {a.savedLogin ? "login saved" : "no saved login"}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={a.owned}
                      aria-label={`Mine: ${accountTitle(a)}`}
                      onClick={() => void s.setOwned(a, !a.owned)}
                      className="h-[20px] w-[34px] shrink-0 rounded-full border border-line transition-colors"
                      style={{ background: a.owned ? "var(--accent)" : "var(--switch-off)" }}
                    >
                      <span
                        className="block h-[14px] w-[14px] rounded-full bg-white shadow transition-transform"
                        style={{ transform: a.owned ? "translateX(15px)" : "translateX(3px)" }}
                      />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => ui.openDialog({ kind: "add" })}
                className="mt-3 flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash"
              >
                <UserPlus size={14} /> Add account…
              </button>
            </div>
          )}
          {page === 2 && (
            <div className="space-y-3">
              <h1 className="text-[16px] font-bold text-ink">Almost done</h1>
              <Toggle
                label="Sync sessions on every switch"
                help="Two-way sync between your mine accounts. The first sync shows a preview."
                checked={st?.settings.syncOnSwitch ?? false}
                onChange={(v) => void s.set("syncOnSwitch", v)}
              />
              <Toggle
                label="Open at login"
                help="Keep the app running after a restart."
                checked={s.launchAtLogin}
                onChange={(v) => void s.setLaunchAtLogin(v)}
              />
              <p className="text-[12px] text-secondary">
                You find everything later in this window and in Settings.
              </p>
              <button
                type="button"
                onClick={() => s.openGitHub()}
                className="flex items-center gap-1.5 text-[12px] text-accent-ink underline"
              >
                <Star size={13} /> Free and open source on GitHub
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center border-t border-line px-4 py-3">
          {page > 0 ? (
            <button
              type="button"
              onClick={() => setPage(page - 1)}
              className="rounded-md border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink hover:bg-wash"
            >
              Back
            </button>
          ) : (
            <span />
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => (page < 2 ? setPage(page + 1) : finish())}
            className="rounded-md px-3.5 py-1.5 text-[13px] font-medium text-white"
            style={{ background: "var(--accent)" }}
          >
            {page < 2 ? "Continue" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}
