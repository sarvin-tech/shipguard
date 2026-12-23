import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { run } from "../src/cli.js";
import { ConfigError, settingFor, validateConfig } from "../src/config.js";
import { scan } from "../src/scan.js";
import { FAKE, project } from "./helpers.js";

function cli(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(args, { stdout: (s) => out.push(s), stderr: (s) => err.push(s), isTTY: false });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const CORS = 'res.setHeader("Access-Control-Allow-Origin", "*");\nres.setHeader("Access-Control-Allow-Credentials", "true");\n';
const UNVERIFIED = "export async function POST(req) { return new Response('ok') }\n";

describe("config", () => {
  it("validates shape and values", () => {
    expect(validateConfig({ rules: { cors: "off", "webhooks/unverified": "low" }, failOn: "medium" }, "x")).toEqual({
      rules: { cors: "off", "webhooks/unverified": "low" },
      failOn: "medium",
    });
    expect(() => validateConfig({ rules: { cors: "disabled" } }, "x")).toThrow(ConfigError);
    expect(() => validateConfig({ failOn: "urgent" }, "x")).toThrow(/failOn/);
    expect(() => validateConfig({ ignore: [] }, "x")).toThrow(/unknown key "ignore"/);
    expect(() => validateConfig([], "x")).toThrow(/object/);
  });

  it("lets an exact rule id win over its family", () => {
    const rules = { webhooks: "off", "webhooks/unverified-stripe": "medium" } as const;
    expect(settingFor("webhooks/unverified-stripe", rules)).toBe("medium");
    expect(settingFor("webhooks/unverified", rules)).toBe("off");
    expect(settingFor("cors/wildcard-credentials", rules)).toBeUndefined();
  });

  it("turns rules off and re-rates them", () => {
    const dir = project({ "a.ts": CORS, "app/api/webhooks/x/route.ts": UNVERIFIED });
    const ids = (config: object) => scan(dir, { gitTracked: null, config }).findings.map((f) => `${f.ruleId}:${f.severity}`);
    expect(ids({})).toEqual(["cors/wildcard-credentials:medium", "webhooks/unverified:medium"]);
    expect(ids({ rules: { cors: "off" } })).toEqual(["webhooks/unverified:medium"]);
    expect(ids({ rules: { "webhooks/unverified": "high" } })).toEqual(["webhooks/unverified:high", "cors/wildcard-credentials:medium"]);
    expect(ids({ exclude: ["app"] })).toEqual(["cors/wildcard-credentials:medium"]);
  });

  it("is picked up from the scanned folder and overridden by flags", () => {
    const dir = project({ "a.ts": CORS, ".shipguardrc": JSON.stringify({ failOn: "medium" }) });
    expect(cli([dir]).code).toBe(1);
    expect(cli([dir, "--fail-on", "high"]).code).toBe(0);
    expect(cli([dir, "--no-config"]).code).toBe(0);
  });

  it("accepts an explicit --config path", () => {
    const dir = project({ "a.ts": CORS });
    const file = path.join(dir, "custom.json");
    writeFileSync(file, JSON.stringify({ rules: { cors: "critical" } }));
    expect(cli([dir, "--config", file]).code).toBe(1);
  });

  it("exits 2 on a broken config", () => {
    const dir = project({ "a.ts": CORS, ".shipguardrc.json": "{ rules: nope" });
    const { code, err } = cli([dir]);
    expect(code).toBe(2);
    expect(err).toContain("invalid JSON");
    expect(cli([project({ ".shipguardrc": '{"rules":{"cors":"maybe"}}' })]).code).toBe(2);
    expect(cli([dir, "--config", "/nope/missing.json"]).code).toBe(2);
  });
});

describe("inline ignores", () => {
  const key = `const k = "${FAKE.STRIPE_LIVE}";`;
  const result = (files: Record<string, string>) => scan(project(files), { gitTracked: null });

  it("silences one line, or the line below the comment", () => {
    expect(result({ "a.ts": `${key} // shipguard-ignore: rotated, kept for docs` }).findings).toEqual([]);
    const r = result({ "a.ts": `// shipguard-ignore\n${key}\n${key.replace("k =", "k2 =")}` });
    expect(r.findings.map((f) => f.line)).toEqual([3]);
    expect(r.suppressed).toBe(1);
  });

  it("can name the rules it silences", () => {
    expect(result({ "a.ts": `// shipguard-ignore[secrets]\n${key}` }).findings).toEqual([]);
    expect(result({ "a.ts": `// shipguard-ignore[secrets/stripe-live-secret, cors]\n${key}` }).findings).toEqual([]);
    expect(result({ "a.ts": `// shipguard-ignore[cors]\n${key}` }).findings.map((f) => f.ruleId)).toEqual([
      "secrets/stripe-live-secret",
    ]);
  });

  it("works with # and -- comments", () => {
    const sql = "-- shipguard-ignore[supabase/rls-missing]: lookup table, no user data\ncreate table countries (code text);";
    expect(result({ "supabase/migrations/1.sql": sql }).findings).toEqual([]);
  });

  it("supports a file-level ignore near the top only", () => {
    expect(result({ "a.ts": `/* shipguard-ignore-file[secrets]: test fixtures */\n\n${key}\n${key}` }).findings).toEqual([]);
    const late = `${"\n".repeat(12)}// shipguard-ignore-file\n\n${key}`;
    expect(result({ "a.ts": late }).findings).toHaveLength(1);
  });
});
