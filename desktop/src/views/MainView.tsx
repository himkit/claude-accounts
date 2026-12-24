import { useState } from "react";
import { Pause, Settings, Star, UserPlus, X } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { guardBanner } from "~/core/copy";
import { accountLabel, accountTitle, lastUsedLine, planLine, usageLevel } from "~/core/format";
import { cliSupported, hasLogin, inUse, liveUsageOn } from "~/core/logic";
import type { Account, Place, UsageBar } from "~/core/types";
import { Avatar } from "~/components/Avatar";
import { BannerView } from "~/components/Banner";
import { RowMenu } from "~/components/RowMenu";
import { accountMenuItems } from "~/components/accountMenu";
import { Button, Choice, Meter, PLACE_ICON, PLACE_NAME, placeText, type ChoiceState } from "~/components/ui";
import { SwitchBar } from "./SwitchBar";

const columns = (places: Place[]) => ({ gridTemplateColumns: `minmax(0,1fr) 92px 92px ${"124px ".repeat(places.length)}28px` });

/** Arrows move between the choices of the table: up and down in a column, left and right in a row. */
function moveFocus(e: React.KeyboardEvent) {
  const el = e.target as HTMLElement;
  const place = el.dataset?.place;
  if (!place || !e.key.startsWith("Arrow")) return;
  e.preventDefault();
  const rows = [...e.currentTarget.querySelectorAll("[data-acc-row]")];
  const at = rows.findIndex((r) => r.contains(el));
  const find = (row: Element | undefined, p: string) => row?.querySelector<HTMLElement>(`[data-place="${p}"]`);
  if (e.key === "ArrowLeft") find(rows[at], "desktop")?.focus();
  else if (e.key === "ArrowRight") find(rows[at], "cli")?.focus();
  else find(rows[at + (e.key === "ArrowDown" ? 1 : -1)], place)?.focus();
}

export function MainView() {
  const s = useAppStore();
  const ui = useUiStore();
  const [refreshing, setRefreshing] = useState(false);
  const st = s.status;
  const busy = s.busy !== null;
  const guard = st && !s.banner ? guardBanner(st) : null;
  const live = st !== null && liveUsageOn(st);
  const places: Place[] = st && cliSupported(st) ? ["desktop", "cli"] : ["desktop"];
  const chosen = s.choice.desktop !== undefined || s.choice.cli !== undefined;
  const refresh = async () => {
    setRefreshing(true);
    await s.refresh();
    await s.refreshLiveUsage({ panelOpened: true });
    setRefreshing(false);
  };
  const add = () => void s.openSignIn("desktop");

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      onKeyDown={(e) => {
        if (e.key === "Escape" && chosen) s.cancelChoice();
        else moveFocus(e);
      }}
    >
      <header className="flex shrink-0 items-center gap-2 px-5 py-3">
        <h1 className="ds-title flex-1">Accounts</h1>
        {s.update?.available && <Button kind="link" onClick={() => ui.openSettings("about")}>Update{s.update.latest ? ` to ${s.update.latest}` : ""}</Button>}
        <Button disabled={busy} onClick={add}><UserPlus size={14} /> Add account</Button>
        <Button kind="quiet" icon aria-label="Settings" title="Settings" onClick={() => ui.setView("settings")}><Settings size={16} /></Button>
        <RowMenu
          label="More actions"
          disabled={busy || refreshing}
          items={[
            { label: "Sync sessions now", disabled: !st, onSelect: () => void s.syncNow() },
            { label: "Refresh", onSelect: () => void refresh() },
            { label: "Open Claude", onSelect: () => void s.openClaude() },
            { label: live ? "Hide live usage" : "Show live usage", disabled: !st, onSelect: () => void s.set("liveUsage", !live) },
          ]}
        />
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
        {s.busy && !s.flow && (
          <div role="status">
            <p className="ds-meta">{s.busy}</p>
            <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-track">
              <div className="busy-sweep h-full w-[30%] rounded-full bg-accent" />
            </div>
          </div>
        )}
        {s.banner && <BannerView banner={s.banner} onDismiss={() => s.dismissBanner()} />}
        {guard && <BannerView banner={guard} />}
        {s.wrongAccountHint && <BannerView banner={{ kind: "warning", text: s.wrongAccountHint }} />}

        {!st || s.accounts.length === 0 ? (
          <div className="ds-panel grid justify-items-center px-6 py-16 text-center">
            <h2 className="ds-title">{st ? "Add your first account" : "Reading accounts"}</h2>
            {st && (
              <>
                <p className="ds-body mt-1 mb-4 max-w-[340px] text-secondary!">Sign in one time for each account. The app saves the login, so a switch needs no new sign-in.</p>
                <Button kind="primary" disabled={busy} onClick={add}>Add account</Button>
              </>
            )}
          </div>
        ) : (
          <section aria-label="Accounts" className="ds-panel">
            <div className="grid items-center gap-x-4 border-b border-line px-4 py-2" style={columns(places)}>
              <span className="ds-meta font-medium">Account</span>
              <span className="ds-meta col-span-2 font-medium">{live ? "Usage" : "Last used"}</span>
              {places.map((p) => {
                const Icon = PLACE_ICON[p];
                return <span key={p} className="ds-meta flex items-center gap-1.5 pl-2 font-medium"><Icon size={14} aria-hidden /> {PLACE_NAME[p]}</span>;
              })}
            </div>
            {s.visibleAccounts.map((a) => <Row key={a.id} a={a} places={places} />)}
          </section>
        )}
        {s.hiddenCount > 0 && (
          <Button kind="link" onClick={() => s.setShowHidden(!s.showHidden)}>
            {s.showHidden ? "Hide" : "Show"} {s.hiddenCount} hidden {s.hiddenCount === 1 ? "account" : "accounts"}
          </Button>
        )}
        <News />
      </div>
      {st && s.accounts.length > 0 && <SwitchBar />}
    </div>
  );
}

const limitName = (b: UsageBar) => (b.label === "5h" ? "5-hour" : b.label === "Week" ? "Weekly" : b.label);

function Row({ a, places }: { a: Account; places: Place[] }) {
  const s = useAppStore();
  const ui = useUiStore();
  const busy = s.busy !== null;
  const now = s.status ? inUse(s.status) : {};
  const name = accountLabel(a, s.accounts);
  const live = s.liveState(a.id);
  const bars = live?.kind === "bars" ? live.bars : [];
  // The line under the row: what needs attention, and only then.
  const hot = bars.filter((b) => usageLevel(b.percent) !== "normal");
  const stopped = s.status?.paused.filter((p) => p.account === a.id) ?? [];
  const notes = [
    ...bars.slice(2).filter((b) => hot.includes(b)).map((b) => `${limitName(b)} limit at ${Math.round(b.percent)}%`),
    hot[0]?.resetText ? `${limitName(hot[0])} limit resets ${hot[0].resetText}` : hot.length === 0 && stopped.length > 0 ? s.resetLine(a.id) : null,
    live?.kind === "bars" && live.lastRead ? `Usage: ${live.lastRead.toLowerCase()}` : null,
  ].filter((x): x is string => x !== null);

  const cell = (p: Place) => {
    const using = now[p] === a.id;
    if (!hasLogin(a, p) && !using) {
      return (
        <Button key={p} kind="link" disabled={busy} style={{ justifySelf: "start" }} data-place={p} data-cell={`${a.id} ${p}`} aria-label={`Sign in to ${name} in the ${placeText(p)}`} onClick={() => void s.openSignIn(p, a.id)}>
          Sign in
        </Button>
      );
    }
    const state: ChoiceState = s.choice[p] === a.id ? "next" : using ? (s.choice[p] ? "leaving" : "in-use") : "ready";
    return <Choice key={p} state={state} data-place={p} data-cell={`${a.id} ${p}`} disabled={busy} label={`${name}, ${placeText(p)}`} onClick={() => void s.choose(p, a.id)} />;
  };

  return (
    <article
      data-acc-row
      aria-label={name}
      className="border-line px-4 py-2.5 not-last:border-b"
      onContextMenu={(e) => {
        e.preventDefault();
        e.currentTarget.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.click();
      }}
    >
      <div className="grid items-center gap-x-4" style={columns(places)}>
        <div className="flex min-w-0 items-center gap-3" title={accountTitle(a)}>
          <Avatar account={a} size={28} />
          <div className="min-w-0">
            <p className="ds-name truncate">{name}</p>
            <p className="ds-meta truncate">{planLine(a)}</p>
          </div>
        </div>
        {bars.length > 0 ? (
          <>
            {bars.slice(0, 2).map((b) => <Meter key={b.label} bar={b} />)}
            {bars.length === 1 && <span />}
          </>
        ) : (
          <span className="ds-meta col-span-2" title={live?.kind === "unavailable" ? live.reason : undefined}>
            {live?.kind === "unavailable" ? "Usage unavailable" : lastUsedLine(a)}
          </span>
        )}
        {places.map(cell)}
        <RowMenu label={`Actions for ${name}`} items={accountMenuItems(a, s, ui.openDialog)} disabled={busy} />
      </div>
      {(stopped.length > 0 || notes.length > 0) && (
        <div className="ds-meta mt-1.5 space-y-1 pl-10">
          {stopped.map((p) => (
            <p key={p.id} className="flex min-w-0 items-center gap-1.5">
              <Pause size={12} className="shrink-0 text-warn" aria-hidden />
              <span className="truncate">{p.title}: stopped on the limit</span>
              <button type="button" className="shrink-0 text-accent-ink underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={() => void s.open(p)}>Open</button>
            </p>
          ))}
          {notes.length > 0 && <p>{notes.join(". ")}</p>}
        </div>
      )}
    </article>
  );
}

/** One quiet line after an update, or the request for a star. */
function News() {
  const s = useAppStore();
  if (s.whatsNewVersion) {
    return (
      <div className="flex items-center gap-2">
        <p className="ds-meta">Claude Accounts {s.whatsNewVersion} is installed.</p>
        <Button kind="link" onClick={() => s.closeWhatsNew(true)}>See what changed</Button>
        <Button kind="quiet" icon aria-label="Dismiss what's new" title="Dismiss" onClick={() => s.closeWhatsNew(false)}><X size={14} /></Button>
      </div>
    );
  }
  if (!s.showStarRequest) return null;
  return (
    <div className="flex items-center gap-2">
      <p className="ds-meta">Claude Accounts saved you {s.successfulSwitches} sign-outs. A star on GitHub helps other people find it.</p>
      <Button kind="link" onClick={() => s.answerStarRequest(true)}><Star size={14} /> Star on GitHub</Button>
      <Button kind="quiet" onClick={() => s.answerStarRequest(false)}>No thanks</Button>
    </div>
  );
}
