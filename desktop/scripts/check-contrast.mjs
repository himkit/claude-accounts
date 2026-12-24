// Contrast guard for the app's semantic tokens: parses styles/tokens.css,
// resolves the effective value of every color var per (theme, palette),
// composites translucent layers, and asserts WCAG 2.1 AA pairs.
// Text >= 4.5:1, meaningful graphics/controls >= 3:1, hairline borders and
// progress tracks only need visible separation (documented below).
// Run: node desktop/scripts/check-contrast.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "styles", "tokens.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, ""); // a comma in a comment would split the selector after it

function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const f = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function parseColor(v) {
  v = v.trim();
  let m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return { hex: `#${m[1].toLowerCase()}`, a: 1 };
  m = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (m) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    return { hex: `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`, a: m[4] == null ? 1 : Number(m[4]) };
  }
  throw new Error(`cannot parse color ${v}`);
}

function composite(fg, bgHex) {
  if (fg.a >= 1) return fg.hex;
  const f = [1, 3, 5].map((i) => parseInt(fg.hex.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(bgHex.slice(i, i + 2), 16));
  const c = f.map((n, i) => Math.round(n * fg.a + b[i] * (1 - fg.a)));
  return `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

function ratio(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Collect var definitions in cascade order: [mediaDark, palette, theme, vars].
const layers = [];
const blockRe = /([^{}]+)\{([^{}]*)\}/g;
let m;
const stack = [{ dark: null }];
const mediaRe = /@media[^{]*prefers-color-scheme:\s*dark[^{]*\{/g;
// Split top-level: walk the css, tracking @media dark spans.
function spans() {
  const out = [];
  let i = 0;
  for (const mm of css.matchAll(mediaRe)) {
    out.push({ text: css.slice(i, mm.index), dark: false });
    const start = (mm.index ?? 0) + mm[0].length;
    let depth = 1, j = start;
    while (depth > 0) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; j++; }
    out.push({ text: css.slice(start, j - 1), dark: true });
    i = j;
  }
  out.push({ text: css.slice(i), dark: false });
  return out;
}
for (const { text, dark } of spans()) {
  for (const bm of text.matchAll(blockRe)) {
    const sel = bm[1].trim().replace(/\s+/g, " ");
    if (!bm[2].includes("--")) continue;
    if (sel.startsWith("@")) continue;
    const vars = {};
    for (const lm of bm[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[lm[1].trim()] = lm[2].trim();
    if (Object.keys(vars).length === 0) continue;
    for (const part of sel.split(",")) {
      const s = part.trim();
      const pal = (s.match(/\[data-palette="(\w+)"\]/) || [])[1] || null;
      const theme = (s.match(/\[data-theme="(light|dark)"\]/) || [])[1] || null;
      const notLight = /:not\(\[data-theme="light"\]\)/.test(s);
      layers.push({ dark, pal, theme, notLight, vars });
    }
  }
}

function effective(theme, pal) {
  const out = {};
  for (const L of layers) {
    if (L.pal && L.pal !== pal) continue;
    if (!L.pal && pal) {
      // palette blocks only apply when the palette is selected; base layers
      // (no pal) always apply.
    }
    if (L.dark === true) {
      if (theme !== "dark") continue;
      if (L.notLight) { /* applies to dark unless overridden */ }
      if (L.theme === "light") continue;
    } else if (L.dark === false) {
      if (L.theme && L.theme !== theme) continue;
    }
    Object.assign(out, L.vars);
  }
  return out;
}

function val(vars, name) {
  const v = vars[name];
  if (!v) throw new Error(`missing var ${name}`);
  return v;
}

// [fg, bgLayers..., min, label] — bg layers composite in order over `surface`/`canvas` base.
const PAIRS = [
  [["--ink"], ["--canvas"], 4.5, "ink/canvas"],
  [["--ink"], ["--surface"], 4.5, "ink/surface"],
  [["--secondary"], ["--surface"], 4.5, "secondary/surface"],
  [["--faint"], ["--surface"], 4.5, "faint/surface (11px meta text)"],
  [["--ok"], ["--surface"], 4.5, "ok/surface"],
  [["--warn"], ["--surface"], 4.5, "warn/surface"],
  [["--err"], ["--surface"], 4.5, "err/surface"],
  [["--info"], ["--surface"], 4.5, "info/surface"],
  [["--bar-quiet"], ["--surface"], 3, "bar-quiet/surface"],
  [["--bar-high"], ["--surface"], 3, "bar-high/surface"],
  [["--bar-critical"], ["--surface"], 3, "bar-critical/surface"],
  [["--accent"], ["--surface"], 3, "accent/surface (focus ring, icons)"],
];

const WHITE = "#ffffff"; // --on-fill, and the knob of a toggle
let failures = 0;
const combos = [];
for (const theme of ["light", "dark"]) {
  combos.push([theme, null]);
  const pals = new Set(layers.filter((L) => L.pal).map((L) => L.pal));
  for (const p of pals) combos.push([theme, p]);
}

for (const [theme, pal] of combos) {
  const vars = effective(theme, pal);
  const tag = `${theme}${pal ? `/${pal}` : ""}`;
  const check = (fgHex, bgHex, min, label) => {
    const r = ratio(fgHex, bgHex);
    const ok = r >= min;
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${tag} ${label}: ${r.toFixed(2)} (needs ${min}) [${fgHex} on ${bgHex}]`);
  };
  const bg = (name) => parseColor(val(vars, name)).hex;
  for (const [fgN, bgN, min, label] of PAIRS) {
    check(parseColor(val(vars, fgN[0])).hex, bg(bgN[0]), min, label);
  }
  // White button text on the filled accent.
  check(WHITE, bg("--accent"), 4.5, "white/accent (filled buttons)");
  check(WHITE, bg("--danger"), 4.5, "white/danger (destructive buttons)");
  // Tonal text on the tonal fill (fill sits on surface cards).
  check(
    parseColor(val(vars, "--accent-ink")).hex,
    composite(parseColor(val(vars, "--tonal-bg")), bg("--surface")),
    4.5,
    "accent-ink/tonal-bg (tonal buttons, Mine badge, nav)",
  );
  // Current-account tint behind body text.
  check(
    parseColor(val(vars, "--ink")).hex,
    composite(parseColor(val(vars, "--current-bg")), bg("--surface")),
    4.5,
    "ink/current-bg (current row)",
  );
  // Border of a choice.
  const mix = val(vars, "--control").match(/^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/);
  check(composite({ hex: bg(mix[1]), a: mix[2] / 100 }, bg(mix[3])), bg("--surface"), 3, "control/surface (choice border)");
  // Toggle knob on the on-track (accent) and off-track (switch-off).
  check(WHITE, bg("--accent"), 3, "knob/accent (toggle on)");
  check(WHITE, bg("--switch-off"), 3, "knob/switch-off (toggle off)");
  // Avatar initials.
  for (let i = 0; i < 8; i++) {
    const f = vars[`--av${i}-fg`], b = vars[`--av${i}-bg`];
    if (f && b) check(parseColor(f).hex, parseColor(b).hex, 4.5, `avatar av${i}`);
  }
}

if (failures > 0) {
  console.log(`\n${failures} failing pair(s)`);
  process.exit(1);
} else {
  console.log("\nall pairs pass");
}
