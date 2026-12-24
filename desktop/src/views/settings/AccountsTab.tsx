import { ArrowDown, ArrowUp, Pin, SquareTerminal, UserPlus } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import {
  accountTitle,
  cliLoginText,
  lastLimitText,
  loginText,
  planText,
  settingsSubtitle,
  shortTitle,
  switchedText,
} from "~/core/format";
import { cliCurrent, cliSaved, cliSupported, moveTarget } from "~/core/logic";
import type { Account } from "~/core/types";
import { Avatar } from "~/components/Avatar";
import { RowMenu } from "~/components/RowMenu";
import { accountMenuItems } from "~/components/accountMenu";
import { UsageCell } from "~/components/UsageBars";

function MiniSwitch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="h-[20px] w-[34px] shrink-0 rounded-full border border-line transition-colors disabled:opacity-45"
      style={{ background: checked ? "var(--accent)" : "var(--switch-off)" }}
    >
      <span
        className="block h-[14px] w-[14px] rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? "translateX(15px)" : "translateX(3px)" }}
      />
    </button>
  );
}

/**
 * Accounts tab: one table row per account, with sort, Mine, and actions.
 * The table shrinks to its container (long cells truncate, short columns stay
 * on one line), so nothing clips at the 860 px minimum window.
 */
export function AccountsTab() {
  const s = useAppStore();
  const ui = useUiStore();
  const rows = s.accounts; // hidden accounts too: Show turns them on again here
  const busy = s.busy !== null;
  const liveOn = s.status?.settings.liveUsage === true;
  const cli = s.status !== null && cliSupported(s.status);

  const move = (a: Account, dir: -1 | 1) => {
    const to = moveTarget(rows.map((r) => r.id), a.id, dir);
    if (to !== null) void s.reorder([a.id], to);
  };

  const footer = (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => ui.openDialog({ kind: "add" })}
        className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
      >
        <UserPlus size={14} /> Add account…
      </button>
      {cli && (
        <button
          type="button"
          disabled={busy}
          onClick={() => ui.openDialog({ kind: "addCli" })}
          className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:bg-wash disabled:opacity-45"
        >
          <SquareTerminal size={14} /> Add CLI login…
        </button>
      )}
      </div>
      <p className="text-[12px] text-secondary">
        Sort with the arrows. Only accounts marked as mine take part in sync.
      </p>
    </div>
  );

  if (rows.length === 0) {
    return (
      <>
        <p className="text-[13px] text-secondary">No accounts yet. Add one to save its login.</p>
        {footer}
      </>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-[12px]">
        <thead>
          <tr className="border-b border-line text-secondary">
            <th scope="col" className="py-1.5 pr-2 font-medium">Account</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Plan</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium" title="Sessions">Sess.</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Switched</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">{liveOn ? "Usage" : "Limit"}</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Login</th>
            {cli && <th scope="col" className="whitespace-nowrap px-1.5 font-medium">CLI</th>}
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Mine</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Show</th>
            <th scope="col" className="px-1 font-medium">
              <span className="sr-only">Order</span>
            </th>
            <th scope="col" className="px-1 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            return (
              <tr key={a.id} className="border-b border-line align-top last:border-0">
                <td className="w-full max-w-0 py-2 pr-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Avatar account={a} size={24} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-[13px] font-medium text-ink" title={accountTitle(a)}>
                        <span className="truncate">{accountTitle(a)}</span>
                        {s.isPinned(a) && <Pin size={11} className="shrink-0 text-faint" aria-label="Pinned" />}
                      </p>
                      <p className="truncate text-[11px] text-faint">{settingsSubtitle(a)}</p>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">{planText(a)}</td>
                <td className="px-1.5 py-2 tabular-nums text-secondary">{a.sessions}</td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">{switchedText(a)}</td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">
                  {liveOn ? <UsageCell state={s.liveState(a.id)} /> : lastLimitText(a)}
                </td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary" title={loginText(a)}>
                  {a.savedLogin ? (a.current ? "Active" : "Saved") : "—"}
                </td>
                {cli && (
                  <td className="whitespace-nowrap px-1.5 py-2 text-secondary" title={cliLoginText(a)}>
                    {cliCurrent(a) ? "Active" : cliSaved(a) ? "Saved" : "—"}
                  </td>
                )}
                <td className="px-1.5 py-2">
                  <MiniSwitch
                    label={`Mine: ${shortTitle(a)}`}
                    checked={a.owned}
                    disabled={busy}
                    onChange={(v) => void s.setOwned(a, v)}
                  />
                </td>
                <td className="px-1.5 py-2">
                  <MiniSwitch
                    label={`Show: ${shortTitle(a)}`}
                    checked={!a.hidden}
                    disabled={busy || (a.current && !a.hidden)}
                    onChange={(v) => void s.setHidden(a, !v)}
                  />
                </td>
                <td className="whitespace-nowrap px-1 py-2">
                  <div className="flex items-center">
                    <button
                      type="button"
                      aria-label={`Move ${shortTitle(a)} up`}
                      disabled={busy}
                      onClick={() => move(a, -1)}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${shortTitle(a)} down`}
                      disabled={busy}
                      onClick={() => move(a, 1)}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                </td>
                <td className="px-1 py-2">
                  <RowMenu
                    label={`Actions for ${shortTitle(a)}`}
                    disabled={busy}
                    items={accountMenuItems(a, s, ui.openDialog)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {footer}
    </div>
  );
}
