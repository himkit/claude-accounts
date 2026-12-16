import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// `?theme=light|dark` forces the color scheme (screenshots); otherwise the OS
// preference wins through prefers-color-scheme.
try {
  const theme = new URLSearchParams(location.search).get("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
} catch {
  // Non-browser environment: leave the theme alone.
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
