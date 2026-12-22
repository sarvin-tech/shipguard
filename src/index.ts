export { scan, type ScanOptions, type ScanResult } from "./scan.js";
export { RULES } from "./rules/index.js";
export { renderText } from "./report/text.js";
export { renderJson } from "./report/json.js";
export { renderSarif } from "./report/sarif.js";
export { maskSecret } from "./mask.js";
export type { Finding, Severity, Rule } from "./types.js";
