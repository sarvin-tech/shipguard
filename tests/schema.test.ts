import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import Ajv2020 from "ajv/dist/2020.js";
import AjvDraft04 from "ajv-draft-04";
import { describe, expect, it } from "vitest";

import { renderJson } from "../src/report/json.js";
import { renderSarif } from "../src/report/sarif.js";
import { scan } from "../src/scan.js";
import { demoApp } from "./helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

describe("output schemas", () => {
  const vulnerable = scan(demoApp("vulnerable-app"), { gitTracked: null });
  const safe = scan(demoApp("safe-app"), { gitTracked: null });

  it("JSON reports match schema/report.schema.json", () => {
    const ajv = new Ajv2020.default({ allErrors: true });
    const validate = ajv.compile(readJson(path.join(here, "..", "schema", "report.schema.json")));
    for (const result of [vulnerable, safe]) {
      const ok = validate(JSON.parse(renderJson(result)));
      expect(validate.errors ?? []).toEqual([]);
      expect(ok).toBe(true);
    }
  });

  it("the config schema accepts a full example", () => {
    const ajv = new Ajv2020.default({ allErrors: true });
    const validate = ajv.compile(readJson(path.join(here, "..", "schema", "shipguardrc.schema.json")));
    expect(validate({ rules: { cors: "off", "webhooks/unverified": "low" }, exclude: ["scripts"], failOn: "medium" })).toBe(true);
    expect(validate({ rules: { cors: "disabled" } })).toBe(false);
  });

  it("SARIF output validates against the official SARIF 2.1.0 schema", () => {
    // tests/schemas/sarif-schema-2.1.0.json is the OASIS schema (draft-04), vendored so CI needs no network
    const ajv = new AjvDraft04.default({ allErrors: true, strict: false });
    const validate = ajv.compile(readJson(path.join(here, "schemas", "sarif-schema-2.1.0.json")));
    for (const result of [vulnerable, safe]) {
      const ok = validate(JSON.parse(renderSarif(result)));
      expect(validate.errors ?? []).toEqual([]);
      expect(ok).toBe(true);
    }
  });
});
