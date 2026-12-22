// The UI imports `useAppStore` from "~/store". Inside the Tauri app this is the real store
// (store/useStore.ts: engine through Rust, timers, notifications). In a plain browser there is
// no engine, so `npm run dev` gets the demo mock (store/mock.ts) with the README's demo data.
import { isTauri } from "@tauri-apps/api/core";
import { useAppStore as realStore } from "./useStore";
import { useAppStore as mockStore } from "./mock";

export const useAppStore = isTauri() ? realStore : mockStore;
export type { AppStore, ConfirmText, Platform, UseAppStore } from "./contract";
