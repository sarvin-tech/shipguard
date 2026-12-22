import path from "node:path";

import { collectFiles, gitTrackedFiles } from "./files.js";
import { maskIn } from "./mask.js";
import { RULES } from "./rules/index.js";
import { secretValuesIn } from "./rules/secrets.js";
import type { Finding, Rule, ScanContext } from "./types.js";
import { severityRank } from "./types.js";

export interface ScanOptions {
  exclude?: string[];
  rules?: Rule[];
  /** Override git detection (tests). */
  gitTracked?: Set<string> | null;
}

export interface ScanResult {
  root: string;
  filesScanned: number;
  findings: Finding[];
}

const IGNORE_MARK = /shipguard-ignore/;

function suppressed(f: Finding, ctx: ScanContext): boolean {
  const file = ctx.files.find((s) => s.path === f.file);
  if (!file) return false;
  const lines = file.content.split(/\r?\n/);
  return IGNORE_MARK.test(lines[f.line - 1] ?? "") || IGNORE_MARK.test(lines[f.line - 2] ?? "");
}

export function scan(rootDir: string, opts: ScanOptions = {}): ScanResult {
  const root = path.resolve(rootDir);
  const ctx: ScanContext = {
    root,
    files: collectFiles(root, { exclude: opts.exclude }),
    gitTracked: opts.gitTracked !== undefined ? opts.gitTracked : gitTrackedFiles(root),
  };
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const rule of opts.rules ?? RULES) {
    for (const f of rule.run(ctx)) {
      const key = `${f.ruleId}|${f.file}|${f.line}`;
      if (seen.has(key) || suppressed(f, ctx)) continue;
      seen.add(key);
      // belt and braces: never print a secret, whichever rule produced the snippet
      if (f.snippet) f.snippet = maskIn(f.snippet, secretValuesIn(f.snippet));
      findings.push(f);
    }
  }
  findings.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
  return { root, filesScanned: ctx.files.length, findings };
}
