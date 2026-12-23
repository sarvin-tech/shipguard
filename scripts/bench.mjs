// Times a full scan of a folder: node scripts/bench.mjs <folder> [runs]
// Uses the compiled build (npm run build first). Each run is a fresh scan: file walk,
// git ls-files, all rules, de-duplication. Reports the median run.
import { Buffer } from "node:buffer";
import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { collectFiles } from "../dist/files.js";
import { scan } from "../dist/index.js";

const target = process.argv[2];
const runs = Number(process.argv[3] ?? 5);
if (!target || !statSync(target).isDirectory()) {
  console.error("usage: node scripts/bench.mjs <folder> [runs]");
  process.exit(2);
}

const files = collectFiles(path.resolve(target));
const bytes = files.reduce((n, f) => n + Buffer.byteLength(f.content), 0);

scan(target); // warm-up: file cache and JIT
const times = [];
let findings = 0;
for (let i = 0; i < runs; i++) {
  const t = performance.now();
  findings = scan(target).findings.length;
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];

console.log(
  JSON.stringify(
    {
      folder: path.basename(path.resolve(target)),
      filesScanned: files.length,
      megabytes: +(bytes / 1e6).toFixed(1),
      runs,
      medianMs: Math.round(median),
      minMs: Math.round(times[0]),
      maxMs: Math.round(times[times.length - 1]),
      filesPerSecond: Math.round(files.length / (median / 1000)),
      megabytesPerSecond: +(bytes / 1e6 / (median / 1000)).toFixed(1),
      findings,
      node: process.version,
      cpu: os.cpus()[0]?.model ?? "unknown",
      cores: os.cpus().length,
    },
    null,
    2,
  ),
);
