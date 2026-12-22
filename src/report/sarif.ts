import { RULES } from "../rules/index.js";
import type { ScanResult } from "../scan.js";
import type { Severity } from "../types.js";
import { VERSION } from "../version.js";

const LEVEL: Record<Severity, "error" | "warning" | "note"> = {
  critical: "error", high: "error", medium: "warning", low: "note",
};
// GitHub code scanning reads this to sort alerts
const SECURITY_SEVERITY: Record<Severity, string> = {
  critical: "9.5", high: "8.0", medium: "5.5", low: "3.0",
};

/** SARIF 2.1.0, accepted by GitHub code scanning (github/codeql-action/upload-sarif). */
export function renderSarif(result: ScanResult): string {
  const ruleIds = [...new Set(result.findings.map((f) => f.ruleId))].sort();
  const rules = ruleIds.map((id) => {
    const sample = result.findings.find((f) => f.ruleId === id)!;
    const family = RULES.find((r) => id.startsWith(`${r.id}/`) || id === r.id);
    return {
      id,
      name: id.replace(/[/-](\w)/g, (_, ch: string) => ch.toUpperCase()),
      shortDescription: { text: family?.title ?? id },
      fullDescription: { text: family?.description ?? sample.title },
      help: { text: sample.fix },
      properties: {
        tags: ["security"],
        "security-severity": SECURITY_SEVERITY[sample.severity],
      },
    };
  });

  const results = result.findings.map((f) => ({
    ruleId: f.ruleId,
    ruleIndex: ruleIds.indexOf(f.ruleId),
    level: LEVEL[f.severity],
    message: { text: `${f.title}. ${f.why} Fix: ${f.fix}` },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: f.file, uriBaseId: "%SRCROOT%" },
          region: { startLine: f.line, startColumn: f.column },
        },
      },
    ],
    partialFingerprints: { "shipguard/v1": `${f.ruleId}:${f.file}:${f.line}` },
    properties: { severity: f.severity },
  }));

  return JSON.stringify(
    {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "shipguard",
              version: VERSION,
              informationUri: "https://github.com/sarvin-tech/shipguard",
              rules,
            },
          },
          results,
        },
      ],
    },
    null,
    2,
  );
}
