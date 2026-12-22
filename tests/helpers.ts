import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FAKE, materialize } from "../fixtures/fake-secrets.mjs";

export { FAKE };

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function demoApp(name: "vulnerable-app" | "safe-app"): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "shipguard-"));
  return materialize(path.join(FIXTURES, name), path.join(dir, name));
}

/** Write a small throwaway project: { "relative/path": "content" }. */
export function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "shipguard-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return dir;
}
