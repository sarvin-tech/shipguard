import type { ScanResult } from "../scan.js";
import { VERSION } from "../version.js";
import { countBySeverity } from "./text.js";

/** Bump when a field is removed or changes meaning; adding fields does not bump it. */
export const JSON_SCHEMA_VERSION = 1;

/** Shape documented in schema/report.schema.json. */
export function renderJson(result: ScanResult): string {
  return JSON.stringify(
    {
      schemaVersion: JSON_SCHEMA_VERSION,
      tool: "shipguard",
      version: VERSION,
      filesScanned: result.filesScanned,
      durationMs: Math.round(result.durationMs),
      summary: { ...countBySeverity(result), total: result.findings.length, suppressed: result.suppressed },
      findings: result.findings,
    },
    null,
    2,
  );
}
