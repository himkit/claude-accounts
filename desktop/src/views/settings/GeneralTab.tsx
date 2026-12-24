import { useAppStore } from "~/store";
import { Toggle } from "~/components/controls";
import { SHORTCUT_ACCELERATORS } from "~/core/shortcuts";
import { cliSupported } from "~/core/logic";
import type { ShortcutKey } from "~/core/types";

/** The keys of a shortcut as they are registered, for example Ctrl Alt Shift C. */
function Keys({ of }: { of: ShortcutKey }) {
  return SHORTCUT_ACCELERATORS[of].split("+").map((k) => (
    <span key={k}>
      <kbd>{k}</kbd>{" "}
    </span>
  ));
}

/** General tab: launch at login, tray, shortcuts, usage warning, live usage. */
export function GeneralTab() {
  const s = useAppStore();
  const st = s.status;
  const live = st?.settings.liveUsage ?? null;
  const cli = st !== null && cliSupported(st);

  return (
    <div className="max-w-[560px]">
      <Toggle
        label="Open at login"
        help="Start Claude Accounts when you sign in to your computer."
        checked={s.launchAtLogin}
        onChange={(v) => void s.setLaunchAtLogin(v)}
      />
      <div className="my-1 border-t border-line" />
      <Toggle
        label="Keep running when the window is closed"
        help="The app keeps checking your accounts and shows a tray icon to reopen it."
        checked={s.keepRunning}
        onChange={(v) => void s.setKeepRunning(v)}
      />
      <div className="my-1 border-t border-line" />
      <Toggle
        label="Save logins automatically"
        help={cli ? "Every 5 minutes, save the desktop login and the CLI login in use." : "Every 5 minutes, save the login Claude uses now."}
        checked={st?.settings.autoSaveLogins ?? true}
        disabled={!st || s.busy !== null}
        onChange={(v) => void s.set("autoSaveLogins", v)}
      />
      {cli && (
        <>
          <div className="my-1 border-t border-line" />
          <Toggle
            label="Switch the CLI with the desktop app"
            help="The Switch button then changes both, when a CLI login is saved for that account. claude sessions in your terminals quit first (the app asks). The menu of an account always lets you pick one. Off by default."
            checked={st?.settings.cliOnSwitch ?? false}
            disabled={!st || s.busy !== null}
            onChange={(v) => void s.set("cliOnSwitch", v)}
          />
        </>
      )}
      <div className="my-1 border-t border-line" />
      <div className="py-1.5">
        <p className="text-[13px] text-ink">Shortcuts</p>
        <div className="mt-1.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="text-[12px] text-secondary">
              Show window <Keys of="openPanel" />
            </span>
            <Toggle
              label="Show window shortcut"
              checked={s.shortcuts.openPanel}
              onChange={(v) => s.setShortcut("openPanel", v)}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="text-[12px] text-secondary">
              Next account <Keys of="nextAccount" />
            </span>
            <Toggle
              label="Next account shortcut"
              checked={s.shortcuts.nextAccount}
              onChange={(v) => s.setShortcut("nextAccount", v)}
            />
          </div>
        </div>
      </div>
      <div className="my-1 border-t border-line" />
      <Toggle
        label="Warn me at 90% of the 5-hour limit"
        help="A notification names the account with the most free capacity."
        checked={s.usageWarningOn}
        onChange={(v) => s.setUsageWarning(v)}
      />
      <div className="my-1 border-t border-line" />
      <Toggle
        label="Live usage"
        help="Show a bar for each limit on your claude.ai Usage page: 5-hour, weekly, and model limits. A bar turns orange at 70% and red at 90%. Reads every 10 minutes, one request per account with a saved login."
        checked={live === true}
        onChange={(v) => void s.set("liveUsage", v)}
      />
      {s.liveUsageProblem && (
        <p className="mt-1 text-[12px] text-err" role="status">
          {s.liveUsageProblem}
        </p>
      )}
    </div>
  );
}
