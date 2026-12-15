// The UI imports `useAppStore` from "~/store". Until the real store lands (store/useStore.ts),
// this exports the dev mock with demo data (store/mock.ts), so `npm run dev` works in a browser.
export { useAppStore } from "./mock";
export type { AppStore, ConfirmText, Platform, UseAppStore } from "./contract";
