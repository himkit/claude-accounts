// Window navigation and dialog state. Engine-related state stays in useAppStore;
// this store only remembers where the user is: which view, which Settings tab,
// which dialog is open, and whether the guide is showing.
//
// A dialog is one value so only one opens at a time. Engine confirmations that
// already live in the store (pendingSwitch, syncPreview) need no entry here.
//
// Demo hook: `?view=settings&tab=accounts` and `?dialog=add|signin|forget|
// remove|rename|restore|install|uninstall|addCli|cliForget` set the initial state for screenshots.

import { create } from "zustand";
import type { SettingsTab } from "~/core/types";

export type View = "main" | "settings";

export type DialogState =
  | { kind: "none" }
  | { kind: "add" }
  | { kind: "addCli" }
  | { kind: "cliForget"; id: string }
  | { kind: "signin"; id: string }
  | { kind: "forget"; id: string }
  | { kind: "remove"; id: string }
  | { kind: "rename"; id: string }
  | { kind: "restore"; name: string }
  | { kind: "installUpdate" }
  | { kind: "uninstall" };

// Account IDs of the dev-mock demo data (store/mock.ts DEMO_IDS).
const DEMO_A = "aaaa1111-0000-4000-8000-000000000001";
const DEMO_J = "cccc3333-0000-4000-8000-000000000003";
const DEMO_T = "dddd4444-0000-4000-8000-000000000004";

const TABS: SettingsTab[] = ["general", "accounts", "sync", "backups", "advanced", "about"];

function initialUi(): { view: View; settingsTab: SettingsTab; dialog: DialogState } {
  const fallback = { view: "main" as View, settingsTab: "general" as SettingsTab, dialog: { kind: "none" } as DialogState };
  try {
    if (typeof location === "undefined") return fallback;
    const q = new URLSearchParams(location.search);
    const view: View = q.get("view") === "settings" ? "settings" : "main";
    const tab = q.get("tab");
    const settingsTab: SettingsTab = tab && (TABS as string[]).includes(tab) ? (tab as SettingsTab) : "general";
    let dialog: DialogState = { kind: "none" };
    switch (q.get("dialog")) {
      case "add": dialog = { kind: "add" }; break;
      case "addCli": dialog = { kind: "addCli" }; break;
      case "cliForget": dialog = { kind: "cliForget", id: DEMO_A }; break;
      case "signin": dialog = { kind: "signin", id: DEMO_T }; break;
      case "forget": dialog = { kind: "forget", id: DEMO_J }; break;
      case "remove": dialog = { kind: "remove", id: DEMO_J }; break;
      case "rename": dialog = { kind: "rename", id: DEMO_A }; break;
      case "restore": dialog = { kind: "restore", name: "2026-11-09" }; break;
      case "install": dialog = { kind: "installUpdate" }; break;
      case "uninstall": dialog = { kind: "uninstall" }; break;
    }
    return { view, settingsTab, dialog };
  } catch {
    return fallback;
  }
}

const uiInit = initialUi();

interface UiStore {
  view: View;
  settingsTab: SettingsTab;
  dialog: DialogState;
  /** The guide opened from Settings → About (not first run). */
  guideOpen: boolean;
  setView: (v: View) => void;
  openSettings: (tab?: SettingsTab) => void;
  openDialog: (d: DialogState) => void;
  closeDialog: () => void;
  setGuideOpen: (open: boolean) => void;
}

export const useUiStore = create<UiStore>()((set) => ({
  view: uiInit.view,
  settingsTab: uiInit.settingsTab,
  dialog: uiInit.dialog,
  guideOpen: false,
  setView: (view) => set({ view }),
  openSettings: (tab) => set((s) => ({ view: "settings", settingsTab: tab ?? s.settingsTab })),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: { kind: "none" } }),
  setGuideOpen: (guideOpen) => set({ guideOpen }),
}));
