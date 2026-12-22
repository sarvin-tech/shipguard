// Materialises fixtures/vulnerable-app into demo/vulnerable-app (git-ignored) with fake keys.
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { materialize } from "../fixtures/fake-secrets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const name of ["vulnerable-app", "safe-app"]) {
  const dest = path.join(root, "demo", name);
  rmSync(dest, { recursive: true, force: true });
  materialize(path.join(root, "fixtures", name), dest);
}
console.log("demo apps written to demo/ (fake keys only)");
