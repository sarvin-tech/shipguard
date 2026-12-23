import { RULES } from "../rules/index.js";
import type { ScanResult } from "../scan.js";
import { type Severity, severityRank } from "../types.js";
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
    // the most severe instance sets the rule's level (a test key in client code outranks one on the server)
    const sample = result.findings
      .filter((f) => f.ruleId === id)
      .reduce((a, b) => (severityRank(b.severity) > severityRank(a.severity) ? b : a));
    const family = RULES.find((r) => id.startsWith(`${r.id}/`) || id === r.id);
    return {
      id,
      name: id.replace(/[/-](\w)/g, (_, ch: string) => ch.toUpperCase()),
      shortDescription: { text: family?.title ?? id },
      fullDescription: { text: family?.description ?? sample.title },
      help: { text: sample.fix },
      helpUri: `https://github.com/sarvin-tech/shipguard/blob/main/docs/rules.md#${family?.id ?? id.split("/")[0]}`,
      defaultConfiguration: { level: LEVEL[sample.severity] },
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
          originalUriBaseIds: { "%SRCROOT%": { description: { text: "The scanned folder" } } },
          columnKind: "utf16CodeUnits",
          invocations: [{ executionSuccessful: true }],
          results,
        },
      ],
    },
    null,
    2,
  );
}
