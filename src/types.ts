export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export function severityRank(s: Severity): number {
  return SEVERITIES.length - SEVERITIES.indexOf(s); // critical = 4 ... low = 1
}

export interface Finding {
  ruleId: string;
  severity: Severity;
  title: string;
  /** Path relative to the scanned root, always with forward slashes. */
  file: string;
  line: number;
  column: number;
  /** Why this matters, in one or two sentences. */
  why: string;
  /** What to do about it. */
  fix: string;
  /** The offending line with any secret value masked. */
  snippet?: string;
}

export interface SourceFile {
  /** Relative path with forward slashes. */
  path: string;
  absPath: string;
  content: string;
}

export interface ScanContext {
  root: string;
  files: SourceFile[];
  /** Relative paths tracked by git, or null when the folder is not a git repo. */
  gitTracked: Set<string> | null;
}

export interface RuleInfo {
  id: string;
  title: string;
  description: string;
}

export interface Rule extends RuleInfo {
  run(ctx: ScanContext): Finding[];
}
