import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import type { SourceFile } from "./types.js";

export const DEFAULT_EXCLUDES = [
  "node_modules", ".git", ".next", ".nuxt", ".svelte-kit", ".vercel", ".turbo", "dist", "build",
  "out", "coverage", "vendor", ".venv", "__pycache__",
];

const TEXT_EXT = new Set([
  ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte", ".astro",
  ".json", ".sql", ".rules", ".env", ".yml", ".yaml", ".toml", ".html", ".py", ".rb", ".go",
  ".php", ".java", ".kt", ".cs", ".swift", ".dart", ".sh", ".txt", ".pem", ".key", ".tf",
]);

const MAX_BYTES = 1024 * 1024;

export function isEnvFile(rel: string): boolean {
  return /^\.env(\..+)?$/.test(path.posix.basename(rel));
}

/** .env.example, .env.local.example, .env.sample, .env.production.template ... */
export function isEnvTemplate(rel: string): boolean {
  return /^\.env(?:\.[^.]+)*\.(?:example|sample|template|dist|defaults|tpl)$|^\.env\.(?:example|sample|template)\./i.test(
    path.posix.basename(rel),
  );
}

function wanted(name: string): boolean {
  if (/^\.env(\..+)?$/.test(name)) return true;
  if (name === ".gitignore" || name === "Dockerfile") return true;
  return TEXT_EXT.has(path.extname(name).toLowerCase());
}

export interface WalkOptions {
  exclude?: string[];
}

/** Collect text files under root, skipping dependency/build folders and big files. */
export function collectFiles(root: string, opts: WalkOptions = {}): SourceFile[] {
  const excludes = new Set([...DEFAULT_EXCLUDES, ...(opts.exclude ?? [])]);
  const out: SourceFile[] = [];

  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs).split(path.sep).join("/");
      if (excludes.has(e.name) || excludes.has(rel)) continue;
      if (e.isDirectory()) {
        walk(abs);
      } else if (e.isFile() && wanted(e.name)) {
        try {
          if (statSync(abs).size > MAX_BYTES) continue;
          const content = readFileSync(abs, "utf8");
          if (content.includes("\u0000")) continue; // binary
          out.push({ path: rel, absPath: abs, content });
        } catch {
          /* unreadable file: skip */
        }
      }
    }
  };

  walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Files tracked by git (local `git ls-files`), or null if not a repo / git missing. */
export function gitTrackedFiles(root: string): Set<string> | null {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 512 * 1024 * 1024, // big monorepos list far more than the 1 MB default
    });
    // ls-files prints paths relative to cwd, which matches our relative paths
    return new Set(out.split("\0").filter(Boolean));
  } catch {
    return null;
  }
}
