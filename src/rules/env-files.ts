import path from "node:path";

import { isEnvFile, isEnvTemplate } from "../files.js";
import { envSecretLines } from "./secrets.js";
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
  description:
    ".env files that hold secret-looking values and are committed to git or not covered by any .gitignore. Env files with only public config (URLs, flags, anon/publishable keys) are left alone.",
  run(ctx) {
    const rules = gitignoreRules(ctx);
    const out: Finding[] = [];
    for (const file of ctx.files) {
      if (!isEnvFile(file.path) || isEnvTemplate(file.path)) continue;
      const secrets = envSecretLines(file.content);
      const names = secrets.map((s) => s.name);
      const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
      const first = secrets[0];

      if (ctx.gitTracked?.has(file.path)) {
        // Committing an env file of public defaults is a deliberate, common pattern; only secrets matter here.
        if (!first) continue;
        out.push({
          ruleId: "env-files/committed",
          severity: "critical",
          title: `${file.path} is committed to git and holds secrets (${list})`,
          file: file.path,
          line: first.line,
          column: 1,
          why: "Everything in this file is in the repository history, and stays there even after you delete the file.",
          fix: `Run git rm --cached ${file.path}, add it to .gitignore, and rotate every secret it contained. Commit a .env.example with placeholders instead.`,
        });
      } else if (!isIgnored(file.path, rules)) {
        const hasValues = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S/m.test(file.content);
        if (!hasValues) continue;
        out.push({
          ruleId: "env-files/not-ignored",
          severity: first ? "high" : "low",
          title: first
            ? `${file.path} holds secrets (${list}) and is not covered by .gitignore`
            : `${file.path} is not covered by .gitignore`,
          file: file.path,
          line: first?.line ?? 1,
          column: 1,
          why: first
            ? "The next git add . will commit it, along with the keys inside."
            : "It holds no secrets today, but the next one added to it will be committed by git add .",
          fix: "Add these lines to .gitignore:\n  .env\n  .env.*\n  !.env.example",
        });
      }
    }
    return out;
  },
};
