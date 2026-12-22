import { describe, expect, it } from "vitest";

import { renderJson } from "../src/report/json.js";
import { renderSarif } from "../src/report/sarif.js";
import { renderText } from "../src/report/text.js";
import { scan } from "../src/scan.js";
import { demoApp, FAKE } from "./helpers.js";

describe("vulnerable demo app", () => {
  const result = scan(demoApp("vulnerable-app"), { gitTracked: null });
  const ids = result.findings.map((f) => `${f.ruleId} ${f.file}:${f.line}`);

  it("finds every planted problem", () => {
    expect(ids).toEqual(
      expect.arrayContaining([
        "secrets/public-env .env.local:3",
        "secrets/public-env src/lib/supabase-admin.ts:5",
        "secrets/openai-key src/components/AskAssistant.tsx:5",
        "secrets/private-key service-account.json:4",
        "env-files/not-ignored .env.local:1",
        "supabase/rls-missing supabase/migrations/20240101000000_init.sql:8",
        "supabase/policy-always-true supabase/migrations/20240101000000_init.sql:21",
        "supabase/policy-always-true supabase/migrations/20240101000000_init.sql:6",
        "firebase/open-rules firestore.rules:5",
        "firebase/test-mode-rules firestore.rules:8",
        "firebase/open-rules database.rules.json:3",
        "firebase/open-rules database.rules.json:4",
        "webhooks/unverified-stripe src/app/api/webhooks/stripe/route.ts:3",
        "webhooks/unverified-github src/app/api/github/route.ts:1",
        "cors/reflected-origin-credentials src/app/api/profile/route.ts:5",
        "cors/wildcard-credentials next.config.js:7",
      ]),
    );
    expect(result.findings).toHaveLength(16);
  });

  it("does not report the anon key, the private schema or the placeholder template", () => {
    expect(ids.some((i) => i.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY"))).toBe(false);
    expect(result.findings.some((f) => f.title.includes("audit_log"))).toBe(false);
    expect(result.findings.some((f) => f.file === ".env.example")).toBe(false);
  });

  it("orders findings by severity", () => {
    const order = result.findings.map((f) => f.severity);
    const rank = { critical: 4, high: 3, medium: 2, low: 1 };
    for (let i = 1; i < order.length; i++) expect(rank[order[i - 1]!]).toBeGreaterThanOrEqual(rank[order[i]!]);
    expect(order[0]).toBe("critical");
  });

  it.each([
    ["text", () => renderText(result)],
    ["json", () => renderJson(result)],
    ["sarif", () => renderSarif(result)],
  ])("never prints a secret value in %s output", (_name, render) => {
    const out = render();
    for (const value of [FAKE.STRIPE_LIVE, FAKE.OPENAI, FAKE.SUPABASE_SERVICE_ROLE, FAKE.STRIPE_WHSEC]) {
      expect(out).not.toContain(value);
    }
    expect(out).not.toContain("ShipguardDemoNotARealKey");
    expect(out).not.toContain(FAKE.OPENAI.slice(8, 30));
  });
});

describe("safe demo app", () => {
  it("has no findings", () => {
    expect(scan(demoApp("safe-app"), { gitTracked: null }).findings).toEqual([]);
  });
});
