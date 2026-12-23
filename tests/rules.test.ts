import { describe, expect, it } from "vitest";

import { maskIn, maskSecret } from "../src/mask.js";
import { isIgnored, parseGitignore } from "../src/rules/env-files.js";
import { scan } from "../src/scan.js";
import { FAKE, project } from "./helpers.js";

const rules = (files: Record<string, string>, gitTracked: Set<string> | null = null) =>
  scan(project(files), { gitTracked }).findings.map((f) => `${f.ruleId}:${f.severity}`);

describe("masking", () => {
  it("keeps prefix and last four only", () => {
    expect(maskSecret(FAKE.STRIPE_LIVE)).toBe("sk_live_****0000");
    expect(maskSecret("short")).toBe("****");
    expect(maskIn(`key=${FAKE.OPENAI};`, [FAKE.OPENAI])).toBe("key=sk-proj-****C3d4;");
  });
});

describe("secrets", () => {
  it("rates a server-side key lower than the same key in client code", () => {
    expect(rules({ "lib/stripe.ts": `const k = "${FAKE.STRIPE_LIVE}";` })).toEqual(["secrets/stripe-live-secret:critical"]);
    expect(rules({ "lib/stripe.ts": `const k = "${FAKE.STRIPE_LIVE.replace("live", "test")}";` })).toEqual([
      "secrets/stripe-test-secret:medium",
    ]);
    expect(
      rules({ "components/Pay.tsx": `"use client";\nconst k = "${FAKE.STRIPE_LIVE.replace("live", "test")}";` }),
    ).toEqual(["secrets/stripe-test-secret:critical"]);
  });

  it("only flags Supabase JWTs whose role is service_role", () => {
    expect(rules({ "a.ts": `const k = "${FAKE.SUPABASE_ANON}"` })).toEqual([]);
    expect(rules({ "a.ts": `const k = "${FAKE.SUPABASE_SERVICE_ROLE}"` })).toEqual(["secrets/supabase-service-role:critical"]);
  });

  it("flags VITE_ vars holding secrets and ignores placeholders", () => {
    expect(rules({ ".env": `VITE_OPENAI_KEY=${FAKE.OPENAI}\n`, ".gitignore": ".env\n" })).toEqual([
      "secrets/public-env:critical",
    ]);
    expect(rules({ ".env": "VITE_STRIPE_SECRET=your_key_here\n", ".gitignore": ".env\n" })).toEqual([]);
    expect(rules({ "a.ts": 'const k = "sk_live_xxxxxxxxxxxxxxxxxxxxxxxxxx";' })).toEqual([]);
  });

  it("leaves non-public env files alone when they are git-ignored", () => {
    expect(rules({ ".env.local": `STRIPE_SECRET_KEY=${FAKE.STRIPE_LIVE}\n`, ".gitignore": ".env*\n" })).toEqual([]);
  });

  it("respects shipguard-ignore comments", () => {
    expect(rules({ "a.ts": `// shipguard-ignore: test fixture\nconst k = "${FAKE.STRIPE_LIVE}";` })).toEqual([]);
  });

  it("skips node_modules", () => {
    expect(rules({ "node_modules/x/index.js": `const k = "${FAKE.STRIPE_LIVE}";` })).toEqual([]);
  });
});

describe("env files", () => {
  it("reports committed env files that hold secrets as critical", () => {
    expect(rules({ ".env": `A=1\nSTRIPE_SECRET_KEY=${FAKE.STRIPE_LIVE}\n`, ".gitignore": ".env\n" }, new Set([".env"]))).toEqual([
      "env-files/committed:critical",
    ]);
  });

  it("does not report a committed env file of public defaults", () => {
    expect(rules({ ".env": "APP_URL=https://example.org\nLOG_LEVEL=info\n" }, new Set([".env"]))).toEqual([]);
  });

  it("matches gitignore patterns", () => {
    const r = parseGitignore("node_modules\n.env*\n!.env.example\n/config/*.local\nsecrets/\n");
    expect(isIgnored(".env", r)).toBe(true);
    expect(isIgnored("apps/web/.env.local", r)).toBe(true);
    expect(isIgnored(".env.example", r)).toBe(false);
    expect(isIgnored("config/.env.local", r)).toBe(true);
    expect(isIgnored("other/config/x.local", r)).toBe(false);
    expect(isIgnored("secrets/.env", r)).toBe(true);
  });

  it("uses nested .gitignore files", () => {
    expect(rules({ "apps/web/.env": "A=1\n", "apps/web/.gitignore": ".env\n" })).toEqual([]);
    expect(rules({ "apps/web/.env": `API_SECRET=${FAKE.STRIPE_WHSEC}\n` })).toEqual(["env-files/not-ignored:high"]);
    expect(rules({ "apps/web/.env": "A=1\n" })).toEqual(["env-files/not-ignored:low"]);
  });
});

describe("supabase", () => {
  it("accepts RLS enabled in a later migration", () => {
    expect(
      rules({
        "supabase/migrations/1_a.sql": "create table if not exists public.items (id int);",
        "supabase/migrations/2_b.sql": 'alter table "public"."items" enable row level security;',
      }),
    ).toEqual([]);
  });

  it("reports disabled RLS and ignores commented-out SQL", () => {
    expect(rules({ "supabase/migrations/m.sql": "-- create table nope (id int);\ncreate table t (id int);\nalter table t disable row level security;" })).toEqual([
      "supabase/rls-missing:high",
      "supabase/rls-disabled:high",
    ]);
  });

  it("grades always-true policies by command and role", () => {
    const sql = (p: string) => ({ "supabase/migrations/m.sql": `create table t (id int); alter table t enable row level security; ${p}` });
    expect(rules(sql("create policy p on t for insert with check (true);"))).toEqual(["supabase/policy-always-true:high"]);
    expect(rules(sql("create policy p on t for select to authenticated using (true);"))).toEqual(["supabase/policy-always-true:low"]);
    expect(rules(sql("create policy p on t for select using (true);"))).toEqual(["supabase/policy-always-true:low"]);
    expect(rules(sql("create policy p on t for select using (auth.uid() = owner);"))).toEqual([]);
  });
});

describe("firebase", () => {
  it("flags unconditional allow and ignores comments", () => {
    expect(rules({ "storage.rules": "match /b/{bucket}/o { match /{all=**} { allow read; } }" })).toEqual(["firebase/open-rules:medium"]);
    expect(rules({ "firestore.rules": "match /databases/{db}/documents { match /{document=**} { allow read; } }" })).toEqual([
      "firebase/open-rules:high",
    ]);
    expect(rules({ "firestore.rules": "match /databases/{db}/documents { match /posts/{id} { allow read; } }" })).toEqual([
      "firebase/open-rules:low",
    ]);
    expect(rules({ "firestore.rules": "// allow write: if true;\nallow write: if request.auth != null;" })).toEqual([]);
  });
});

describe("webhooks", () => {
  const route = (body: string) => ({ "app/api/webhooks/pay/route.ts": body });

  it("accepts verified handlers", () => {
    expect(rules(route("import Stripe from 'stripe'; export async function POST(req) { stripe.webhooks.constructEvent(a, b, c) }"))).toEqual([]);
    expect(rules(route("import twilio from 'twilio'; export async function POST(req) { twilio.validateRequest(t, s, u, p) }"))).toEqual([]);
  });

  it("does not count a verification call that is commented out", () => {
    expect(rules(route("import Stripe from 'stripe';\nexport async function POST(req) {\n // stripe.webhooks.constructEvent(a, b, c)\n}"))).toEqual([
      "webhooks/unverified-stripe:high",
    ]);
  });

  it("reports unknown webhook routes with no signature check as medium", () => {
    expect(rules(route("export async function POST(req) { return new Response('ok') }"))).toEqual(["webhooks/unverified:medium"]);
  });

  it("finds Express handlers by header name", () => {
    expect(rules({ "server.js": "app.post('/hooks', (req, res) => { const e = req.headers['x-twilio-signature']; res.send('ok') })" })).toEqual([
      "webhooks/unverified-twilio:high",
    ]);
  });
});

describe("cors", () => {
  it("flags the cors package with origin true + credentials", () => {
    expect(rules({ "server.ts": "app.use(cors({ origin: true, credentials: true }))" })).toEqual(["cors/reflected-origin-credentials:high"]);
  });

  it("ignores wildcard without credentials and allowlists", () => {
    expect(rules({ "a.ts": 'res.setHeader("Access-Control-Allow-Origin", "*")' })).toEqual([]);
    expect(rules({ "a.ts": "app.use(cors({ origin: ['https://app.example.com'], credentials: true }))" })).toEqual([]);
  });

  it("flags setHeader with * and credentials", () => {
    expect(
      rules({ "a.ts": 'res.setHeader("Access-Control-Allow-Origin", "*");\nres.setHeader("Access-Control-Allow-Credentials", "true");' }),
    ).toEqual(["cors/wildcard-credentials:medium"]);
  });
});
