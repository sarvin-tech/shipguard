import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { run } from "../src/cli.js";
import { demoApp, FAKE, project } from "./helpers.js";

function cli(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(args, { stdout: (s) => out.push(s), stderr: (s) => err.push(s), isTTY: false });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("cli", () => {
  const vulnerable = demoApp("vulnerable-app");

  it("exits 1 when findings reach --fail-on and 0 with none", () => {
    expect(cli([vulnerable]).code).toBe(1);
    expect(cli([vulnerable, "--fail-on", "none"]).code).toBe(0);
    expect(cli([demoApp("safe-app")]).code).toBe(0);
  });

  it("respects the threshold", () => {
    const dir = project({ "a.ts": 'res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Credentials", "true");' });
    expect(cli([dir]).code).toBe(0); // medium < high
    expect(cli([dir, "--fail-on", "medium"]).code).toBe(1);
  });

  it("prints JSON with a summary", () => {
    const { out } = cli([vulnerable, "--format", "json"]);
    const data = JSON.parse(out);
    expect(data.tool).toBe("shipguard");
    expect(data.schemaVersion).toBe(1);
    expect(data.summary).toEqual({ critical: 5, high: 9, medium: 1, low: 1, total: 16, suppressed: 0 });
    expect(out).not.toContain(FAKE.OPENAI);
  });

  it("writes valid SARIF to a file", () => {
    const file = path.join(os.tmpdir(), `shipguard-${Date.now()}.sarif`);
    const { err } = cli([vulnerable, "-f", "sarif", "-o", file]);
    expect(err).toContain("wrote sarif report");
    const sarif = JSON.parse(readFileSync(file, "utf8"));
    expect(sarif.version).toBe("2.1.0");
    const runResult = sarif.runs[0];
    expect(runResult.results).toHaveLength(16);
    const ruleIds = runResult.tool.driver.rules.map((r: { id: string }) => r.id);
    for (const r of runResult.results) {
      expect(ruleIds[r.ruleIndex]).toBe(r.ruleId);
      expect(r.locations[0].physicalLocation.region.startLine).toBeGreaterThan(0);
    }
  });

  it("supports --exclude", () => {
    const { out } = cli([vulnerable, "-f", "json", "--exclude", "supabase", "--exclude", "src"]);
    const files = JSON.parse(out).findings.map((f: { file: string }) => f.file);
    expect(files.some((f: string) => f.startsWith("supabase/") || f.startsWith("src/"))).toBe(false);
  });

  it("handles usage errors with exit code 2", () => {
    expect(cli(["--format", "xml"]).code).toBe(2);
    expect(cli(["--fail-on", "urgent"]).code).toBe(2);
    expect(cli(["/definitely/not/here"]).code).toBe(2);
    expect(cli(["--bogus"]).code).toBe(2);
  });

  it("prints help, version and rules", () => {
    expect(cli(["--help"]).out).toContain("Usage");
    expect(cli(["--version"]).out).toMatch(/^\d+\.\d+\.\d+$/);
    expect(cli(["--list-rules"]).out).toContain("webhooks");
  });

  it("detects an env file committed to a real git repo", () => {
    // a token-shaped value under a credential name (built at runtime, not a real token)
    const dir = project({ ".env": `API_TOKEN=${"tok_" + "a1B2c3D4e5F6".repeat(2)}\n`, "index.ts": "export {};\n" });
    const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init");
    const { out, code } = cli([dir, "-f", "json"]);
    expect(code).toBe(1);
    expect(JSON.parse(out).findings[0].ruleId).toBe("env-files/committed");
  });
});
