#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from "node:fs";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { type Config, ConfigError, findConfig, loadConfigFile } from "./config.js";
import { renderJson } from "./report/json.js";
import { renderSarif } from "./report/sarif.js";
import { renderText } from "./report/text.js";
import { RULES } from "./rules/index.js";
import { scan } from "./scan.js";
import { SEVERITIES, type Severity, severityRank } from "./types.js";
import { VERSION } from "./version.js";

const HELP = `shipguard ${VERSION}
Pre-launch security checks for your own Supabase / Firebase / Next.js codebase.
Runs locally; nothing is uploaded and no network requests are made.

Usage
  shipguard [path] [options]

Options
  -f, --format <text|json|sarif>   output format (default: text)
  -o, --output <file>              write the report to a file instead of stdout
      --fail-on <level>            exit 1 if any finding is at or above this level:
                                   critical | high | medium | low | none (default: high)
  -e, --exclude <name>             skip a folder or relative path (repeatable)
  -c, --config <file>              config file (default: .shipguardrc or
                                   .shipguardrc.json in the scanned folder)
      --no-config                  ignore any config file
      --no-color                   plain text output
      --list-rules                 show the checks and exit
  -v, --version
  -h, --help

Silence a finding with a comment on its line or the line above:
  shipguard-ignore                  every rule
  shipguard-ignore[webhooks]        one rule family (or an exact id, comma-separated)
  shipguard-ignore-file[cors]       whole file (within its first 10 lines)

Exit codes
  0  no findings at or above --fail-on
  1  findings at or above --fail-on
  2  usage or config error
  3  the scan itself failed (unexpected error)`;

export interface CliIO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  isTTY: boolean;
}

const defaultIO: CliIO = {
  stdout: (s) => process.stdout.write(`${s}\n`),
  stderr: (s) => process.stderr.write(`${s}\n`),
  isTTY: Boolean(process.stdout.isTTY),
};

export function run(argv: string[], io: CliIO = defaultIO): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        format: { type: "string", short: "f", default: "text" },
        output: { type: "string", short: "o" },
        "fail-on": { type: "string" },
        config: { type: "string", short: "c" },
        "no-config": { type: "boolean", default: false },
        exclude: { type: "string", short: "e", multiple: true, default: [] },
        "no-color": { type: "boolean", default: false },
        "list-rules": { type: "boolean", default: false },
        version: { type: "boolean", short: "v", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    io.stderr(`shipguard: ${(err as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;

  if (values.help) {
    io.stdout(HELP);
    return 0;
  }
  if (values.version) {
    io.stdout(VERSION);
    return 0;
  }
  if (values["list-rules"]) {
    for (const r of RULES) io.stdout(`${r.id.padEnd(10)} ${r.title}\n           ${r.description}`);
    return 0;
  }

  const format = values.format ?? "text";
  if (!["text", "json", "sarif"].includes(format)) {
    io.stderr(`shipguard: unknown format "${format}" (use text, json or sarif)`);
    return 2;
  }
  if (positionals.length > 1) {
    io.stderr("shipguard: pass a single folder to scan");
    return 2;
  }
  const target = positionals[0] ?? ".";
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    io.stderr(`shipguard: "${target}" is not a folder`);
    return 2;
  }

  let config: Config = {};
  try {
    const file = values["no-config"] ? null : (values.config ?? findConfig(target));
    if (file) config = loadConfigFile(file);
  } catch (err) {
    if (err instanceof ConfigError) {
      io.stderr(`shipguard: ${err.message}`);
      return 2;
    }
    throw err;
  }

  const failOn = values["fail-on"] ?? config.failOn ?? "high";
  if (failOn !== "none" && !(SEVERITIES as readonly string[]).includes(failOn)) {
    io.stderr(`shipguard: --fail-on must be one of ${SEVERITIES.join(", ")}, none`);
    return 2;
  }

  let result;
  try {
    result = scan(target, { exclude: values.exclude, config });
  } catch (err) {
    io.stderr(`shipguard: scan failed: ${(err as Error).stack ?? String(err)}`);
    return 3;
  }
  const color = format === "text" && !values["no-color"] && !values.output && io.isTTY && !process.env.NO_COLOR;
  const report =
    format === "json" ? renderJson(result) : format === "sarif" ? renderSarif(result) : renderText(result, { color });

  if (values.output) {
    writeFileSync(values.output, `${report}\n`);
    io.stderr(`shipguard: wrote ${format} report to ${values.output} (${result.findings.length} findings)`);
  } else {
    io.stdout(report);
  }

  if (failOn === "none") return 0;
  const threshold = severityRank(failOn as Severity);
  return result.findings.some((f) => severityRank(f.severity) >= threshold) ? 1 : 0;
}

function isMain(): boolean {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exitCode = run(process.argv.slice(2));
}
