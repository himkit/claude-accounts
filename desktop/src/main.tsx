import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// `?theme=light|dark` forces the color scheme (screenshots); otherwise the OS
// preference wins through prefers-color-scheme. `?palette=claude|slate`
// previews an alternate palette (default: neutral).
try {
  const q = new URLSearchParams(location.search);
  const theme = q.get("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
  const palette = q.get("palette");
  if (palette === "claude" || palette === "slate") {
    document.documentElement.dataset.palette = palette;
  }
} catch {
  // Non-browser environment: leave the theme alone.
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
