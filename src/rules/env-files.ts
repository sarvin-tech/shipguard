import path from "node:path";

import { isEnvFile, isEnvTemplate } from "../files.js";
import type { Finding, Rule, ScanContext } from "../types.js";

interface IgnoreRule {
  base: string; // directory of the .gitignore, relative to root ("" for root)
  regex: RegExp;
  negate: boolean;
  dirOnly: boolean;
}

function globToRegex(glob: string): string {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return re;
}

export function parseGitignore(content: string, base = ""): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (let line of content.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith("/");
    if (dirOnly) line = line.slice(0, -1);
    const anchored = line.includes("/");
    if (line.startsWith("/")) line = line.slice(1);
    const body = globToRegex(line);
    const regex = new RegExp(anchored ? `^${body}(?:/.*)?$` : `(?:^|/)${body}(?:/.*)?$`);
    rules.push({ base, regex, negate, dirOnly });
  }
  return rules;
}

export function isIgnored(rel: string, rules: IgnoreRule[]): boolean {
  let ignored = false;
  for (const r of rules) {
    if (r.base && !rel.startsWith(`${r.base}/`)) continue;
    const local = r.base ? rel.slice(r.base.length + 1) : rel;
    // a dir-only rule must match a parent directory, not the file itself
    const target = r.dirOnly ? path.posix.dirname(local) : local;
    if (r.dirOnly && target === ".") continue;
    if (r.regex.test(target)) ignored = !r.negate;
  }
  return ignored;
}

function gitignoreRules(ctx: ScanContext): IgnoreRule[] {
  return ctx.files
    .filter((f) => path.posix.basename(f.path) === ".gitignore")
    .flatMap((f) => {
      const dir = path.posix.dirname(f.path);
      return parseGitignore(f.content, dir === "." ? "" : dir);
    });
}

export const envFilesRule: Rule = {
  id: "env-files",
  title: "Env files in git",
  description: ".env files that are committed to git, or that no .gitignore rule covers.",
  run(ctx) {
    const rules = gitignoreRules(ctx);
    const out: Finding[] = [];
    for (const file of ctx.files) {
      if (!isEnvFile(file.path) || isEnvTemplate(file.path)) continue;
      const hasValues = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S/m.test(file.content);
      if (!hasValues) continue;

      if (ctx.gitTracked?.has(file.path)) {
        out.push({
          ruleId: "env-files/committed",
          severity: "critical",
          title: `${file.path} is committed to git`,
          file: file.path,
          line: 1,
          column: 1,
          why: "Everything in this file is in the repository history, and stays there even after you delete the file.",
          fix: `Run git rm --cached ${file.path}, add it to .gitignore, and rotate every secret it contained. Commit a .env.example with placeholders instead.`,
        });
      } else if (!isIgnored(file.path, rules)) {
        out.push({
          ruleId: "env-files/not-ignored",
          severity: "high",
          title: `${file.path} is not covered by .gitignore`,
          file: file.path,
          line: 1,
          column: 1,
          why: "The next git add . will commit it, along with any keys inside.",
          fix: "Add these lines to .gitignore:\n  .env\n  .env.*\n  !.env.example",
        });
      }
    }
    return out;
  },
};
