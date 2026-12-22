import { ArrowLeft } from "lucide-react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import type { SettingsTab } from "~/core/types";
import { BannerView } from "~/components/Banner";
import { AboutTab } from "./settings/AboutTab";
import { AccountsTab } from "./settings/AccountsTab";
import { AdvancedTab } from "./settings/AdvancedTab";
import { BackupsTab } from "./settings/BackupsTab";
import { GeneralTab } from "./settings/GeneralTab";
import { SyncTab } from "./settings/SyncTab";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "accounts", label: "Accounts" },
  { id: "sync", label: "Sync" },
  { id: "backups", label: "Backups" },
  { id: "advanced", label: "Advanced" },
  { id: "about", label: "About" },
];

/** Settings fills the window: a left tab list, the tab on the right. */
export function SettingsView() {
  const s = useAppStore();
  const ui = useUiStore();
  const tab = ui.settingsTab;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-5 py-3">
        <button
          type="button"
          aria-label="Back to accounts"
          onClick={() => ui.setView("main")}
          className="rounded-md p-1.5 text-secondary hover:bg-wash"
        >
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-[15px] font-bold text-ink">Settings</h1>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Settings sections"
          className="w-36 shrink-0 overflow-y-auto border-r border-line bg-surface px-2 py-3"
        >
          <ul className="space-y-0.5">
            {TABS.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-current={tab === t.id ? "page" : undefined}
                  onClick={() => ui.openSettings(t.id)}
                  className={
                    tab === t.id
                      ? "w-full rounded-md bg-tonal px-2.5 py-1.5 text-left text-[13px] font-medium text-accent-ink"
                      : "w-full rounded-md px-2.5 py-1.5 text-left text-[13px] text-secondary hover:bg-wash"
                  }
                >
                  {t.label}
                  {t.id === "about" && s.update?.available && (
                    <span
                      aria-label="Update available"
                      className="ml-1.5 inline-block h-[8px] w-[8px] rounded-full"
                      style={{ background: "var(--accent)" }}
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4" role="tabpanel">
          {s.busy && (
            <p className="mb-3 text-[12px] text-secondary" role="status">
              {s.busy}
            </p>
          )}
          {s.banner && (
            <div className="mb-3 max-w-[560px]">
              <BannerView banner={s.banner} onDismiss={() => s.dismissBanner()} />
            </div>
          )}
          {tab === "general" && <GeneralTab />}
          {tab === "accounts" && <AccountsTab />}
          {tab === "sync" && <SyncTab />}
          {tab === "backups" && <BackupsTab />}
          {tab === "advanced" && <AdvancedTab />}
          {tab === "about" && <AboutTab />}
        </div>
      </div>
    </div>
  );
}
