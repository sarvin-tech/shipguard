import type { ScanResult } from "../scan.js";
import { VERSION } from "../version.js";
import { countBySeverity } from "./text.js";

export function renderJson(result: ScanResult): string {
  return JSON.stringify(
    {
      tool: "shipguard",
      version: VERSION,
      filesScanned: result.filesScanned,
      summary: countBySeverity(result),
      findings: result.findings,
    },
    null,
    2,
  );
}
