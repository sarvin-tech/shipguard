import path from "node:path";

import { type Config, settingFor } from "./config.js";
import { collectFiles, gitTrackedFiles } from "./files.js";
import { maskIn } from "./mask.js";
import { RULES } from "./rules/index.js";
import { secretValuesIn } from "./rules/secrets.js";
import type { Finding, Rule, ScanContext, SourceFile } from "./types.js";
import { severityRank } from "./types.js";

export interface ScanOptions {
  exclude?: string[];
  rules?: Rule[];
  /** Rule overrides and excludes, usually from .shipguardrc. */
  config?: Config;
  /** Override git detection (tests). */
  gitTracked?: Set<string> | null;
}

export interface ScanResult {
  root: string;
  filesScanned: number;
  findings: Finding[];
  /** Findings silenced by shipguard-ignore comments. */
  suppressed: number;
  /** Wall time of the scan in milliseconds. */
  durationMs: number;
}

/**
 * Inline suppressions, in any comment syntax (//, #, --, /* *\/):
 *   shipguard-ignore                       every rule, this line or the next
 *   shipguard-ignore[webhooks, cors/x]     only these rules (family or exact id)
 *   shipguard-ignore-file[...]             anywhere in the first 10 lines: the whole file
 * Anything after a colon is a free-text reason.
 */
const IGNORE = /shipguard-ignore(-file)?(?:\[([^\]]*)\])?/g;

interface Ignore {
  scope: "line" | "file";
  line: number;
  rules: string[] | null; // null = all rules
}

function parseIgnores(file: SourceFile): Ignore[] {
  if (!file.content.includes("shipguard-ignore")) return [];
  const out: Ignore[] = [];
  file.content.split(/\r?\n/).forEach((text, i) => {
    for (const m of text.matchAll(IGNORE)) {
      const rules = m[2] === undefined ? null : m[2].split(",").map((r) => r.trim()).filter(Boolean);
      const scope = m[1] ? "file" : "line";
      if (scope === "file" && i >= 10) continue;
      out.push({ scope, line: i + 1, rules });
    }
  });
  return out;
}

function covers(ig: Ignore, f: Finding): boolean {
  if (ig.scope === "line" && ig.line !== f.line && ig.line !== f.line - 1) return false;
  if (!ig.rules) return true;
  return ig.rules.some((r) => r === f.ruleId || r === f.ruleId.split("/")[0]);
}

export function scan(rootDir: string, opts: ScanOptions = {}): ScanResult {
  const started = performance.now();
  const root = path.resolve(rootDir);
  const ctx: ScanContext = {
    root,
    files: collectFiles(root, { exclude: [...(opts.config?.exclude ?? []), ...(opts.exclude ?? [])] }),
    gitTracked: opts.gitTracked !== undefined ? opts.gitTracked : gitTrackedFiles(root),
  };
  const byPath = new Map(ctx.files.map((f) => [f.path, f]));
  const ignoreCache = new Map<string, Ignore[]>();
  const ignoresFor = (file: string) => {
    let list = ignoreCache.get(file);
    if (!list) {
      const src = byPath.get(file);
      list = src ? parseIgnores(src) : [];
      ignoreCache.set(file, list);
    }
    return list;
  };

  const rules = (opts.rules ?? RULES).filter((r) => opts.config?.rules?.[r.id] !== "off");
  const seen = new Set<string>();
  const findings: Finding[] = [];
  let suppressed = 0;
  for (const rule of rules) {
    for (const f of rule.run(ctx)) {
      const key = `${f.ruleId}|${f.file}|${f.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const setting = settingFor(f.ruleId, opts.config?.rules);
      if (setting === "off") continue;
      if (setting) f.severity = setting;
      if (ignoresFor(f.file).some((ig) => covers(ig, f))) {
        suppressed++;
        continue;
      }
      // belt and braces: never print a secret, whichever rule produced the snippet
      if (f.snippet) f.snippet = maskIn(f.snippet, secretValuesIn(f.snippet));
      findings.push(f);
    }
  }
  findings.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId),
  );
  return { root, filesScanned: ctx.files.length, findings, suppressed, durationMs: performance.now() - started };
}
