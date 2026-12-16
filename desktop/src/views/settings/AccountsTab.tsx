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
import type { Account } from "~/core/types";
import { Avatar } from "~/components/Avatar";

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
      style={{ background: checked ? "var(--accent)" : "var(--bar-track)" }}
    >
      <span
        className="block h-[14px] w-[14px] rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? "translateX(15px)" : "translateX(3px)" }}
      />
    </button>
  );
}

/** Accounts tab: one table row per account, with sort, Mine, and actions. */
export function AccountsTab() {
  const s = useAppStore();
  const ui = useUiStore();
  const rows = s.visibleAccounts;
  const busy = s.busy !== null;

  const move = (a: Account, dir: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    const to = ids.indexOf(a.id) + dir;
    if (to < 0 || to >= ids.length) return;
    void s.reorder(ids, to);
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
      <table className="w-full min-w-[760px] border-collapse text-left text-[12px]">
        <thead>
          <tr className="border-b border-line text-secondary">
            <th scope="col" className="py-1.5 pr-2 font-medium">Account</th>
            <th scope="col" className="px-2 font-medium">Plan</th>
            <th scope="col" className="px-2 font-medium">Sessions</th>
            <th scope="col" className="px-2 font-medium">Last switch</th>
            <th scope="col" className="px-2 font-medium">Last limit</th>
            <th scope="col" className="px-2 font-medium">Login</th>
            <th scope="col" className="px-2 font-medium">Mine</th>
            <th scope="col" className="px-2 font-medium">Show</th>
            <th scope="col" className="px-2 font-medium">
              <span className="sr-only">Pin and order</span>
            </th>
            <th scope="col" className="px-2 font-medium">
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
                  <div className="flex items-start gap-2">
                    <Avatar account={a} size={26} />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink" title={a.name}>
                        {a.name === "" ? `Account ${a.id.slice(0, 8)}` : a.name}
                      </p>
                      <p className="truncate text-[11px] text-faint">{settingsSubtitle(a)}</p>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-secondary">{planText(a)}</td>
                <td className="px-2 py-2 tabular-nums text-secondary">{a.sessions}</td>
                <td className="whitespace-nowrap px-2 py-2 text-secondary">{switchedText(a)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-secondary">{lastLimitText(a)}</td>
                <td className="max-w-[160px] truncate px-2 py-2 text-secondary" title={loginText(a)}>
                  {loginText(a)}
                </td>
                <td className="px-2 py-2">
                  <MiniSwitch
                    label={`Mine: ${shortTitle(a)}`}
                    checked={a.owned}
                    disabled={busy}
                    onChange={(v) => void s.setOwned(a, v)}
                  />
                </td>
                <td className="px-2 py-2">
                  <MiniSwitch
                    label={`Show: ${shortTitle(a)}`}
                    checked={!a.hidden}
                    disabled={busy}
                    onChange={(v) => void s.setHidden(a, !v)}
                  />
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={s.isPinned(a) ? `Unpin ${shortTitle(a)}` : `Pin ${shortTitle(a)}`}
                      title={s.isPinned(a) ? "Unpin" : "Pin to the top"}
                      disabled={busy}
                      onClick={() => void s.setPinned(a, !s.isPinned(a))}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      {s.isPinned(a) ? <PinOff size={15} /> : <Pin size={15} />}
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${shortTitle(a)} up`}
                      disabled={busy}
                      onClick={() => move(a, -1)}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${shortTitle(a)} down`}
                      disabled={busy}
                      onClick={() => move(a, 1)}
                      className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      <ArrowDown size={15} />
                    </button>
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => ui.openDialog({ kind: "rename", id: a.id })}
                      className="rounded-md px-1.5 py-0.5 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={busy || !a.savedLogin}
                      title={a.savedLogin ? undefined : "This account has no saved login."}
                      onClick={() => ui.openDialog({ kind: "forget", id: a.id })}
                      className="rounded-md px-1.5 py-0.5 text-secondary hover:bg-wash disabled:opacity-45"
                    >
                      Forget
                    </button>
                    <button
                      type="button"
                      disabled={busy || refusal !== null}
                      title={refusal ?? undefined}
                      onClick={() => ui.openDialog({ kind: "remove", id: a.id })}
                      className="rounded-md px-1.5 py-0.5 hover:bg-wash disabled:opacity-45"
                      style={{ color: "var(--err)" }}
                    >
                      Remove
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
