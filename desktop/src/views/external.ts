// External links: `<a target="_blank">` does nothing in the Tauri webview,
// so links open through the opener plugin there and plain window.open in a browser.

import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

export function openExternal(url: string): void {
  if (isTauri()) {
    void openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
