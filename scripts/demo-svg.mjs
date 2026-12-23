// Renders a real scan of the demo app as a terminal-style SVG for the README.
/* eslint-disable no-control-regex -- parses ANSI colour codes */
// Usage: npm run build && node scripts/make-demo.mjs && node scripts/demo-svg.mjs [out.svg]
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderText, scan } from "../dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = process.argv[2] ?? path.join(root, "docs", "demo.svg");
const result = scan(path.join(root, "demo", "vulnerable-app"));
const SHOW = 4; // findings shown in full; the rest are summarised

const shown = { ...result, findings: result.findings.slice(0, SHOW) };
const full = renderText(result, { color: true }).split("\n");
// keep the report compact: drop the "Why:" lines (the full report has them)
const lines = renderText(shown, { color: true }).split("\n").filter((l) => !l.trimStart().startsWith("Why:"));
lines.pop(); // the partial summary line
lines.push(`\u001b[2m… ${result.findings.length - SHOW} more findings …\u001b[22m`, "", full[full.length - 1]);
lines.unshift(`\u001b[32m$\u001b[39m npx github:sarvin-tech/shipguard demo/vulnerable-app`, "");

const COLORS = { 31: "#ff6b6b", 32: "#5af78e", 33: "#f3f99d", 35: "#ff6ac1", 36: "#57c7ff", 39: null };
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const WRAP = 100;

/** ANSI line -> array of {text, color, bold, dim} runs, wrapped to WRAP columns. */
function runs(line) {
  const parts = [];
  let state = { color: null, bold: false, dim: false };
  for (const piece of line.split(/(\u001b\[\d+m)/)) {
    const m = /\u001b\[(\d+)m/.exec(piece);
    if (m) {
      const code = Number(m[1]);
      if (code === 1) state = { ...state, bold: true };
      else if (code === 2) state = { ...state, dim: true };
      else if (code === 22) state = { ...state, bold: false, dim: false };
      else if (code in COLORS) state = { ...state, color: COLORS[code] };
      continue;
    }
    if (piece) parts.push({ text: piece, ...state });
  }
  // truncate to WRAP visible columns
  const row = [];
  let col = 0;
  for (const p of parts) {
    if (col >= WRAP) break;
    const room = WRAP - col;
    const text = p.text.length > room ? `${p.text.slice(0, room - 1)}…` : p.text;
    row.push({ ...p, text });
    col += text.length;
  }
  return [row];
}

const allRows = lines.flatMap(runs);
const CH = 8.4, LH = 19, PAD = 18, TOP = 44;
const width = Math.round(WRAP * CH + PAD * 2);
const height = TOP + allRows.length * LH + PAD;
const text = allRows
  .map((row, i) => {
    const spans = row
      .map((r) => {
        const attrs = [
          r.color ? `fill="${r.color}"` : "",
          r.bold ? 'font-weight="700"' : "",
          r.dim ? 'fill-opacity="0.6"' : "",
        ].filter(Boolean).join(" ");
        return `<tspan ${attrs}>${esc(r.text)}</tspan>`;
      })
      .join("");
    return `<text x="${PAD}" y="${TOP + i * LH}" xml:space="preserve">${spans}</text>`;
  })
  .join("\n");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="shipguard scanning a demo app and listing ${result.findings.length} findings">
<rect width="100%" height="100%" rx="10" fill="#1e1f29"/>
<circle cx="22" cy="18" r="6" fill="#ff5f56"/><circle cx="42" cy="18" r="6" fill="#ffbd2e"/><circle cx="62" cy="18" r="6" fill="#27c93f"/>
<g font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="14" fill="#e6e6e6">
${text}
</g>
</svg>
`;
writeFileSync(out, svg);
console.log(`wrote ${out}: ${allRows.length} rows, ${result.findings.length} findings in the scan`);
