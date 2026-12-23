import type { ScanResult } from "../scan.js";
import { SEVERITIES, type Severity } from "../types.js";

const CODES: Record<string, [number, number]> = {
  bold: [1, 22], dim: [2, 22], red: [31, 39], yellow: [33, 39], cyan: [36, 39], green: [32, 39], magenta: [35, 39],
};

export function painter(enabled: boolean) {
  return (style: keyof typeof CODES, s: string) => {
    if (!enabled) return s;
    const [open, close] = CODES[style]!;
    return `\u001b[${open}m${s}\u001b[${close}m`;
  };
}

const COLOR: Record<Severity, keyof typeof CODES> = {
  critical: "magenta", high: "red", medium: "yellow", low: "cyan",
};

export function countBySeverity(result: Pick<ScanResult, "findings">): Record<Severity, number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of result.findings) counts[f.severity]++;
  return counts;
}

export function renderText(result: ScanResult, opts: { color?: boolean } = {}): string {
  const c = painter(opts.color ?? false);
  const lines: string[] = [];
  lines.push(c("bold", "shipguard") + c("dim", ` · scanned ${result.filesScanned} files`));
  lines.push("");

  if (result.findings.length === 0) {
    lines.push(c("green", "No issues found by the enabled checks."));
    lines.push(c("dim", "A clean scan is not a security audit; it means none of these known mistakes were spotted."));
    if (result.suppressed) lines.push(c("dim", `${result.suppressed} finding${result.suppressed === 1 ? "" : "s"} silenced by shipguard-ignore comments.`));
    return lines.join("\n");
  }

  for (const f of result.findings) {
    const tag = c(COLOR[f.severity], c("bold", f.severity.toUpperCase().padEnd(8)));
    lines.push(`${tag} ${c("bold", f.title)}`);
    lines.push(`         ${c("cyan", `${f.file}:${f.line}`)}  ${c("dim", f.ruleId)}`);
    if (f.snippet) lines.push(`         ${c("dim", "│")} ${f.snippet}`);
    lines.push(`         Why: ${f.why}`);
    lines.push(`         Fix: ${f.fix.replace(/\n/g, "\n              ")}`);
    lines.push("");
  }

  const counts = countBySeverity(result);
  const summary = SEVERITIES.filter((s) => counts[s] > 0)
    .map((s) => c(COLOR[s], `${counts[s]} ${s}`))
    .join(", ");
  const silenced = result.suppressed ? c("dim", ` (${result.suppressed} silenced by shipguard-ignore)`) : "";
  lines.push(`${c("bold", `${result.findings.length} issue${result.findings.length === 1 ? "" : "s"}`)}: ${summary}${silenced}`);
  return lines.join("\n");
}
