import { ArrowDown, ArrowUp, Pin, PinOff } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import { removeRefusal } from "~/core/copy";
import {
  lastLimitText,
  loginText,
  planText,
  settingsSubtitle,
  shortTitle,
  switchedText,
} from "~/core/format";
import { moveTarget } from "~/core/logic";
import type { Account } from "~/core/types";
import { Avatar } from "~/components/Avatar";
import { RowMenu } from "~/components/RowMenu";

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

  const move = (a: Account, dir: -1 | 1) => {
    const to = moveTarget(rows.map((r) => r.id), a.id, dir);
    if (to !== null) void s.reorder([a.id], to);
  };

  if (rows.length === 0) {
    return (
      <p className="text-[13px] text-secondary">
        No accounts yet. Add one from the main view to save its login.
      </p>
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
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Limit</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Login</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Mine</th>
            <th scope="col" className="whitespace-nowrap px-1.5 font-medium">Show</th>
            <th scope="col" className="px-1 font-medium">
              <span className="sr-only">Pin and order</span>
            </th>
            <th scope="col" className="px-1 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const refusal = removeRefusal(s.status, a);
            return (
              <tr key={a.id} className="border-b border-line align-top last:border-0">
                <td className="py-2 pr-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Avatar account={a} size={24} />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink" title={a.name}>
                        {a.name === "" ? `Account ${a.id.slice(0, 8)}` : a.name}
                      </p>
                      <p className="truncate text-[11px] text-faint">{settingsSubtitle(a)}</p>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">{planText(a)}</td>
                <td className="px-1.5 py-2 tabular-nums text-secondary">{a.sessions}</td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">{switchedText(a)}</td>
                <td className="whitespace-nowrap px-1.5 py-2 text-secondary">{lastLimitText(a)}</td>
                <td className="max-w-[120px] truncate px-1.5 py-2 text-secondary" title={loginText(a)}>
                  {loginText(a)}
                </td>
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
                      aria-label={s.isPinned(a) ? `Unpin ${shortTitle(a)}` : `Pin ${shortTitle(a)}`}
                      title={s.isPinned(a) ? "Unpin" : "Pin to the top"}
                      disabled={busy}
                      onClick={() => void s.setPinned(a, !s.isPinned(a))}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      {s.isPinned(a) ? <PinOff size={14} /> : <Pin size={14} />}
                    </button>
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
                    items={[
                      { label: "Rename", onSelect: () => ui.openDialog({ kind: "rename", id: a.id }) },
                      {
                        label: "Forget login",
                        disabled: !a.savedLogin,
                        disabledReason: "This account has no saved login.",
                        onSelect: () => ui.openDialog({ kind: "forget", id: a.id }),
                      },
                      {
                        label: "Remove",
                        destructive: true,
                        disabled: refusal !== null,
                        disabledReason: refusal ?? undefined,
                        onSelect: () => ui.openDialog({ kind: "remove", id: a.id }),
                      },
                    ]}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
