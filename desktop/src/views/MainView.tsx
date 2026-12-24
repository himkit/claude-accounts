import { useState } from "react";
import {
  Activity,
  Download,
  ExternalLink,
  KeyRound,
  Pause,
  Pin,
  RefreshCw,
  RotateCw,
  Settings,
  Star,
  SquareTerminal,
  UserPlus,
  X,
} from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { guardBanner } from "~/core/copy";
import { canSwitchElsewhere, cliCurrent, cliDiffers, cliSaved, cliSupported, SWITCH_TARGET_TEXT } from "~/core/logic";
import {
  detailsLine,
  lastUsedLine,
  needsSignInToSave,
  panelSubtitle,
  panelTitle,
} from "~/core/format";
import type { Account, PausedSession } from "~/core/types";
import { Avatar } from "~/components/Avatar";
import { BannerView } from "~/components/Banner";
import { RowMenu } from "~/components/RowMenu";
import { accountMenuItems } from "~/components/accountMenu";
import { UsageBars } from "~/components/UsageBars";

/** Move focus between account rows with ↑/↓; Enter triggers the row action. */
function rowKeyNav(e: React.KeyboardEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const rows = [...document.querySelectorAll<HTMLElement>("[data-acc-row]")];
    const i = rows.indexOf(el);
    const next = e.key === "ArrowDown" ? rows[i + 1] : rows[i - 1];
    next?.focus();
  } else if (e.key === "Enter" && document.activeElement === el) {
    el.querySelector<HTMLElement>("[data-primary]")?.click();
  }
}

function AccountRow({ a, disabled }: { a: Account; disabled: boolean }) {
  const s = useAppStore();
  const ui = useUiStore();
  const live = s.liveState(a.id);
  const reset = s.resetLine(a.id);
  const sub = panelSubtitle(a);
  const det = detailsLine(a);
  const needSignin = needsSignInToSave(a);
  const emphasized = s.emphasizedSwitchId === a.id;
  const pinned = s.isPinned(a);
  const items = accountMenuItems(a, s, ui.openDialog);
  const cli = s.status !== null && cliSupported(s.status);
  const choices = s.switchChoices(a);
  const primary = choices.primary;
  // The second line of the Switch button says what a click changes, once the CLI is in play for this account.
  const detail = cli && primary && (cliSaved(a) || primary !== "desktop") ? SWITCH_TARGET_TEXT[primary].detail : null;
  const switchClass = emphasized
    ? "rounded-md px-2.5 py-1 text-[12px] font-medium text-white disabled:opacity-60"
    : "rounded-md border border-tonal-border bg-tonal px-2.5 py-1 text-[12px] font-medium text-accent-ink disabled:opacity-45";

  return (
    <article
      data-acc-row
      tabIndex={0}
      aria-label={panelTitle(a)}
      onKeyDown={rowKeyNav}
      onContextMenu={(e) => {
        e.preventDefault();
        e.currentTarget.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.click();
      }}
      className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5"
      style={a.current ? { background: "var(--current-bg)", boxShadow: "inset 3px 0 0 var(--accent)" } : undefined}
    >
      <div className="pt-0.5">
        <Avatar account={a} size={32} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[13px] font-semibold text-ink">{panelTitle(a)}</p>
          {a.savedLogin && (
            <span title="Saved login" aria-label="Saved login" className="shrink-0 text-faint">
              <KeyRound size={13} />
            </span>
          )}
          {cli && cliCurrent(a) && (
            <span
              title="The claude CLI in your terminals uses this account"
              aria-label="Used by the CLI"
              className="flex shrink-0 items-center gap-0.5 rounded-full border border-line px-1.5 py-px text-[10px] font-semibold text-secondary"
            >
              <SquareTerminal size={11} aria-hidden /> CLI
            </span>
          )}
          {pinned && (
            <span title="Pinned" aria-label="Pinned" className="shrink-0 text-faint">
              <Pin size={13} />
            </span>
          )}
          {a.owned && (
            <span className="shrink-0 rounded-full border border-tonal-border bg-tonal px-1.5 py-px text-[10px] font-semibold text-accent-ink">
              Mine
            </span>
          )}
        </div>
        {sub && <p className="truncate text-[12px] text-secondary">{sub}</p>}
        {det && det !== sub && <p className="truncate text-[11px] text-faint">{det}</p>}
        {live?.kind === "bars" && (
          <>
            <UsageBars bars={live.bars} />
            {(live.lastRead || live.reason) && (
              <p className="mt-1 text-[11px] text-faint">
                {[live.lastRead, live.reason].filter(Boolean).join(" · ")}
              </p>
            )}
          </>
        )}
        {live?.kind === "unavailable" && (
          <p className="mt-1 text-[11px] text-faint">Usage unavailable: {live.reason}</p>
        )}
        <p className="mt-1 text-[11px] text-faint">
          {[reset, lastUsedLine(a)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {a.current ? (
          <>
            <span className="rounded-md border border-tonal-border bg-tonal px-2.5 py-1 text-[12px] font-medium text-accent-ink">
              Current
            </span>
            {primary === "cli" && (
              <button
                data-primary
                type="button"
                disabled={disabled}
                title={SWITCH_TARGET_TEXT.cli.help}
                onClick={() => void s.requestSwitch(a, "cli")}
                className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
              >
                Switch CLI
              </button>
            )}
          </>
        ) : primary === "cli" && needSignin ? (
          <button
            data-primary
            type="button"
            disabled={disabled}
            title={SWITCH_TARGET_TEXT.cli.help}
            onClick={() => void s.requestSwitch(a, "cli")}
            className={switchClass}
            style={emphasized ? { background: "var(--accent)" } : undefined}
          >
            Switch CLI
          </button>
        ) : needSignin ? (
          <button
            data-primary
            type="button"
            disabled={disabled}
            onClick={() => ui.openDialog({ kind: "signin", id: a.id })}
            className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
          >
            Sign in to save
          </button>
        ) : (
          <button
            data-primary
            type="button"
            disabled={disabled}
            title={primary ? SWITCH_TARGET_TEXT[primary].help : undefined}
            onClick={() => void s.requestSwitch(a)}
            className={switchClass + (detail ? " flex flex-col items-center leading-tight" : "")}
            style={emphasized ? { background: "var(--accent)" } : undefined}
          >
            Switch
            {detail && <span className="text-[10px] font-normal opacity-80">{detail}</span>}
          </button>
        )}
        <RowMenu label={`Actions for ${panelTitle(a)}`} items={items} disabled={disabled} />
      </div>
    </article>
  );
}

/** The CLI part of the status line: which account the claude CLI uses, when it is not the desktop's. */
function cliLine(st: NonNullable<ReturnType<typeof useAppStore>["status"]>): string {
  if (!st.cliCurrent) return "CLI signed out";
  if (!cliDiffers(st)) return "CLI on the same account";
  const c = st.accounts.find((x) => x.id === st.cliCurrent);
  return `CLI: ${c ? panelTitle(c) : st.cliCurrent.slice(0, 8)}` + (st.cliRunning ? " (running)" : "");
}

function PausedRow({ p, disabled }: { p: PausedSession; disabled: boolean }) {
  const s = useAppStore();
  const reset = s.resetLine(p.account);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
      <Pause size={16} className="shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink">{p.title}</p>
        <p className="text-[11px] text-faint">
          {[s.pausedSubtitle(p), reset].filter(Boolean).join(" · ")}
        </p>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void s.open(p)}
        className="shrink-0 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
      >
        Open
      </button>
    </div>
  );
}

export function MainView() {
  const s = useAppStore();
  const ui = useUiStore();
  const st = s.status;
  const cur = s.current;
  const busy = s.busy !== null;
  const liveOn = st?.settings.liveUsage === true;
  const guard = st && !s.banner ? guardBanner(st) : null;
  const paused = st?.paused ?? [];
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await s.refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const statusLine = !st
    ? "Reading accounts…"
    : [
        s.busy ?? (st.pendingRecovery ? "Repairing…" : st.claudeRunning ? "Claude running" : "Claude is not running"),
        st.signedIn ? "signed in" : "not signed in",
        ...(cliSupported(st) && s.busy == null ? [cliLine(st)] : []),
      ].join(" · ");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-line bg-surface px-5 pt-4 pb-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-bold text-ink">Claude Accounts</h1>
            {cur ? (
              <p className="mt-0.5 truncate text-[12px] text-secondary">
                {panelTitle(cur)}
                {[cur.details?.plan, cur.details?.orgName].filter(Boolean).length > 0 &&
                  ` · ${[cur.details?.plan, cur.details?.orgName].filter(Boolean).join(" · ")}`}
              </p>
            ) : (
              <p className="mt-0.5 text-[12px] text-secondary">No current account</p>
            )}
            <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-secondary" role="status">
              <span
                aria-hidden
                className="inline-block h-[7px] w-[7px] rounded-full"
                style={{ background: st?.claudeRunning ? "var(--ok)" : "var(--faint)" }}
              />
              {statusLine}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            <button
              type="button"
              disabled={busy || !st}
              onClick={() => void s.syncNow()}
              className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
            >
              <RefreshCw size={14} /> Sync now
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => ui.openDialog({ kind: "add" })}
              className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
            >
              <UserPlus size={14} /> Add account
            </button>
            <button
              type="button"
              disabled={busy || !st}
              aria-pressed={liveOn}
              title="Live usage from claude.ai (Settings → General)"
              onClick={() => void s.set("liveUsage", !liveOn)}
              className={
                liveOn
                  ? "flex items-center gap-1.5 rounded-full border border-tonal-border bg-tonal px-2.5 py-1 text-[12px] font-medium text-accent-ink disabled:opacity-45"
                  : "flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12px] text-secondary hover:bg-wash disabled:opacity-45"
              }
            >
              <Activity size={14} /> Usage
            </button>
            {s.update?.available && (
              <button
                type="button"
                onClick={() => ui.openSettings("about")}
                title={s.update.latest ? `Version ${s.update.latest} is available` : "An update is available"}
                className="flex items-center gap-1.5 rounded-full border border-tonal-border bg-tonal px-2.5 py-1 text-[12px] font-medium text-accent-ink"
              >
                <Download size={14} /> Update{s.update.latest ? ` ${s.update.latest}` : ""}
              </button>
            )}
            <button
              type="button"
              aria-label="Open Claude"
              title="Open Claude"
              disabled={busy}
              onClick={() => void s.openClaude()}
              className="rounded-md p-1.5 text-secondary hover:bg-wash disabled:opacity-45"
            >
              <ExternalLink size={18} />
            </button>
            <button
              type="button"
              aria-label="Refresh"
              title="Refresh"
              disabled={busy || refreshing}
              onClick={() => void refresh()}
              className="rounded-md p-1.5 text-secondary hover:bg-wash disabled:opacity-45"
            >
              <RotateCw size={18} />
            </button>
            <button
              type="button"
              aria-label="Settings"
              title="Settings"
              onClick={() => ui.setView("settings")}
              className="rounded-md p-1.5 text-secondary hover:bg-wash"
            >
              <Settings size={18} />
            </button>
          </div>
        </div>
        {s.busy && (
          <div className="mt-2.5" role="status">
            <p className="text-[12px] text-secondary">{s.busy}</p>
            <div className="mt-1 h-[3px] overflow-hidden rounded-full" style={{ background: "var(--bar-track)" }}>
              <div className="busy-sweep h-full w-[30%] rounded-full" style={{ background: "var(--accent)" }} />
            </div>
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto w-full max-w-[720px] space-y-3">
          {s.banner && <BannerView banner={s.banner} onDismiss={() => s.dismissBanner()} />}
          {guard && <BannerView banner={guard} />}
          {s.wrongAccountHint && <BannerView banner={{ kind: "warning", text: s.wrongAccountHint }} />}

          {s.whatsNewVersion ? (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2.5">
              <Star size={16} className="mt-[1px] shrink-0 text-warn" aria-hidden />
              <p className="min-w-0 flex-1 text-[12px] text-ink">
                Claude Accounts {s.whatsNewVersion} is installed.{" "}
                <button
                  type="button"
                  onClick={() => s.closeWhatsNew(true)}
                  className="font-medium text-accent-ink underline"
                >
                  See what changed
                </button>
              </p>
              <button
                type="button"
                aria-label="Dismiss what's new"
                onClick={() => s.closeWhatsNew(false)}
                className="shrink-0 rounded-md p-0.5 text-secondary hover:bg-wash"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            s.showStarRequest && (
              <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2.5">
                <Star size={16} className="mt-[1px] shrink-0 text-warn" aria-hidden />
                <p className="min-w-0 flex-1 text-[12px] text-ink">
                  Claude Accounts saved you {s.successfulSwitches} sign-outs. A star on
                  GitHub helps other people find it.
                </p>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => s.answerStarRequest(false)}
                    className="rounded-md px-2 py-1 text-[12px] text-secondary hover:bg-wash"
                  >
                    No thanks
                  </button>
                  <button
                    type="button"
                    onClick={() => s.answerStarRequest(true)}
                    className="flex items-center gap-1 rounded-md border border-tonal-border bg-tonal px-2 py-1 text-[12px] font-medium text-accent-ink"
                  >
                    <Star size={13} /> Star on GitHub
                  </button>
                </div>
              </div>
            )
          )}

          {st && s.accounts.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-line bg-surface px-6 py-10 text-center">
              <UserPlus size={28} className="text-faint" aria-hidden />
              <h2 className="mt-3 text-[14px] font-semibold text-ink">No accounts yet</h2>
              <p className="mt-1 max-w-[380px] text-[13px] text-secondary">
                Add each account you use with Claude. The app saves its login, so you
                can switch with one click.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => ui.openDialog({ kind: "add" })}
                className="mt-4 rounded-md px-3.5 py-1.5 text-[13px] font-medium text-white disabled:opacity-60"
                style={{ background: "var(--accent)" }}
              >
                Add account
              </button>
            </div>
          ) : (
            <section aria-label="Accounts">
              <div className="space-y-2">
                {s.visibleAccounts.map((a) => (
                  <AccountRow key={a.id} a={a} disabled={busy} />
                ))}
              </div>
              {s.hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => s.setShowHidden(!s.showHidden)}
                  className="mt-2 rounded-md px-2 py-1 text-[12px] text-secondary hover:bg-wash"
                >
                  {s.showHidden
                    ? `Hide ${s.hiddenCount} hidden ${s.hiddenCount === 1 ? "account" : "accounts"}`
                    : `Show ${s.hiddenCount} hidden ${s.hiddenCount === 1 ? "account" : "accounts"}`}
                </button>
              )}
            </section>
          )}

          {paused.length > 0 && (
            <section aria-label="Stopped on usage limit" className="pt-1">
              <h2 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-secondary">
                Stopped on usage limit
              </h2>
              <div className="space-y-2">
                {paused.map((p) => (
                  <PausedRow key={p.id} p={p} disabled={busy} />
                ))}
              </div>
              {st && canSwitchElsewhere(st) && (
                <p className="mt-1.5 text-[12px] text-secondary">
                  Switch accounts to keep going, then type “continue”.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
