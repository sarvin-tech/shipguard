/**
 * Cases found while running shipguard on public starter projects (docs/evaluation.md).
 * Each one is a small, freshly written reproduction of the pattern, not code from those projects.
 */
import { describe, expect, it } from "vitest";

import { isEnvTemplate } from "../src/files.js";
import { scan } from "../src/scan.js";
import { FAKE, project } from "./helpers.js";

const rules = (files: Record<string, string>, gitTracked: Set<string> | null = null) =>
  scan(project(files), { gitTracked }).findings.map((f) => `${f.ruleId}:${f.severity}`);

describe("false positives fixed", () => {
  it("treats .env.local.example and friends as templates", () => {
    for (const name of [".env.local.example", ".env.production.sample", ".env.development.template", ".env.example.local"]) {
      expect(isEnvTemplate(name)).toBe(true);
    }
    for (const name of [".env", ".env.local", ".env.production", ".env.test"]) expect(isEnvTemplate(name)).toBe(false);
    const files = { ".env.local.example": "STRIPE_SECRET_KEY=sk_test_your_key\n" };
    expect(rules(files, new Set(Object.keys(files)))).toEqual([]);
  });

  it("does not flag committed env files holding only public config", () => {
    const files = {
      ".env": [
        `EXPO_PUBLIC_SUPABASE_ANON_KEY=${FAKE.SUPABASE_ANON}`,
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_Zm9vYmFyYmF6cXV4",
        "DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres",
        "CLERK_SECRET_KEY=your_clerk_secret_key",
        "SWAGGER_PASSWORD=1234",
      ].join("\n"),
      ".devcontainer/.env": "DOMAIN=http://web:4242\n",
    };
    expect(rules(files, new Set(Object.keys(files)))).toEqual([]);
  });

  it("still flags a committed connection string with a password for a remote host", () => {
    const files = { ".env": "DATABASE_URL=postgres://app:Xk29fLq0vPz8@db.acme-prod-cluster.net:5432/app\n" };
    expect(rules(files, new Set(Object.keys(files)))).toEqual(["env-files/committed:critical"]);
  });

  it("only applies RLS checks to projects that use Supabase", () => {
    const migration = 'CREATE TABLE IF NOT EXISTS "users" ("id" serial PRIMARY KEY, "email" text NOT NULL);';
    // Prisma / Drizzle on a plain Postgres: the table is not exposed over a REST API
    expect(rules({ "drizzle/0000_init.sql": migration, "package.json": '{"dependencies":{"drizzle-orm":"^0.33.0"}}' })).toEqual([]);
    expect(rules({ "prisma/migrations/1_init/migration.sql": migration })).toEqual([]);
    // the same migration in a project that ships supabase-js
    expect(
      rules({ "drizzle/0000_init.sql": migration, "package.json": '{"dependencies":{"@supabase/supabase-js":"^2.45.0"}}' }),
    ).toEqual(["supabase/rls-missing:high"]);
  });

  it("rates public-read catalogue policies as low", () => {
    const sql =
      "create table products (id text primary key); alter table products enable row level security;\n" +
      'create policy "public read" on products for select using (true);';
    expect(rules({ "supabase/migrations/1_init.sql": sql })).toEqual(["supabase/policy-always-true:low"]);
  });

  it("rates public reads of one Firestore collection low and keeps writes critical", () => {
    const fs = (body: string) => ({
      "firestore.rules": `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /listings/{id} {\n      ${body}\n    }\n  }\n}`,
    });
    expect(rules(fs("allow read;"))).toEqual(["firebase/open-rules:low"]);
    expect(rules(fs("allow read, write: if true;"))).toEqual(["firebase/open-rules:critical"]);
  });

  it("ignores React components and hooks that are named after webhooks", () => {
    expect(
      rules({
        "components/webhook/EditWebhook.tsx": "export default function EditWebhook() { return null }",
        "hooks/useWebhooks.ts": "export default function useWebhooks() { return [] }",
        "pages/teams/[slug]/webhooks.tsx": "export default function Page() { return null }",
      }),
    ).toEqual([]);
  });

  it("ignores API routes that manage webhook settings for a signed-in user", () => {
    expect(
      rules({
        "pages/api/teams/[slug]/webhooks/index.ts":
          "export default async function handler(req, res) { const session = await getSession(req, res); res.json([]) }",
        "app/api/projects/[id]/webhooks/route.ts": "export async function POST(req) { return Response.json({ ok: true }) }",
      }),
    ).toEqual([]);
  });

  it("accepts a custom HMAC check, with a low note when it is not constant-time", () => {
    const handler = (compare: string) => ({
      "pages/api/webhooks/directory.ts": [
        "import crypto from 'crypto';",
        "export default async function handler(req, res) {",
        "  const sig = String(req.headers['x-signature']);",
        "  const expected = crypto.createHmac('sha256', process.env.HOOK_SECRET).update(req.rawBody).digest('hex');",
        `  if (!${compare}) return res.status(401).end();`,
        "  res.end();",
        "}",
      ].join("\n"),
    });
    expect(rules(handler("(sig === expected)"))).toEqual(["webhooks/non-constant-time-compare:low"]);
    expect(rules(handler("crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))"))).toEqual([]);
  });
});

describe("missed cases now caught", () => {
  it("flags a Stripe handler that skips verification when the signature header is missing", () => {
    const route = [
      "export async function POST(req) {",
      "  const body = await req.text();",
      "  const signature = req.headers.get('stripe-signature');",
      "  let event;",
      "  if (process.env.STRIPE_WEBHOOK_SECRET && signature) {",
      "    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET);",
      "  } else {",
      "    event = JSON.parse(body);",
      "  }",
      "  return Response.json({ type: event.type });",
      "}",
    ].join("\n");
    expect(rules({ "app/api/webhook/route.ts": route })).toEqual(["webhooks/optional-verification:high"]);
  });

  it("flags verification that only runs when the secret is set (Express)", () => {
    const server = [
      "app.post('/webhook', (req, res) => {",
      "  let event;",
      "  if (process.env.STRIPE_WEBHOOK_SECRET) {",
      "    try { event = stripe.webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); }",
      "    catch (e) { return res.sendStatus(400); }",
      "  } else {",
      "    event = req.body;",
      "  }",
      "  res.sendStatus(200);",
      "});",
    ].join("\n");
    expect(rules({ "server.js": server })).toEqual(["webhooks/optional-verification:medium"]);
  });

  it("does not flag the same shape when the else branch rejects the request", () => {
    const server = [
      "app.post('/webhook', (req, res) => {",
      "  if (process.env.STRIPE_WEBHOOK_SECRET) {",
      "    event = stripe.webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);",
      "  } else {",
      "    console.warn('STRIPE_WEBHOOK_SECRET is required');",
      "    return res.sendStatus(400);",
      "  }",
      "});",
    ].join("\n");
    expect(rules({ "server.js": server })).toEqual([]);
  });

  it("finds the fallback in Python, Ruby, PHP and Go handlers", () => {
    const python = [
      "@app.route('/webhook', methods=['POST'])",
      "def webhook():",
      "    secret = os.getenv('STRIPE_WEBHOOK_SECRET')",
      "    if secret:",
      "        event = stripe.Webhook.construct_event(request.data, request.headers.get('stripe-signature'), secret)",
      "    else:",
      "        event = json.loads(request.data)",
      "    return '', 200",
    ].join("\n");
    const ruby = [
      "post '/webhook' do",
      "  payload = request.body.read",
      "  if webhook_secret",
      "    event = Stripe::Webhook.construct_event(payload, request.env['HTTP_STRIPE_SIGNATURE'], webhook_secret)",
      "  else",
      "    event = JSON.parse(payload)",
      "  end",
      "end",
    ].join("\n");
    const php = [
      "<?php",
      "if ($webhookSecret) {",
      "  $event = \\Stripe\\Webhook::constructEvent($payload, $_SERVER['HTTP_STRIPE_SIGNATURE'], $webhookSecret);",
      "} else {",
      "  $event = json_decode($payload, true);",
      "}",
    ].join("\n");
    const go = [
      "func handleWebhook(w http.ResponseWriter, r *http.Request) {",
      "  payload, _ := io.ReadAll(r.Body)",
      '  secret := os.Getenv("STRIPE_WEBHOOK_SECRET")',
      '  if secret != "" {',
      '    if _, err := webhook.ConstructEvent(payload, r.Header.Get("Stripe-Signature"), secret); err != nil {',
      "      w.WriteHeader(http.StatusBadRequest)",
      "      return",
      "    }",
      "  }",
      "  var event stripe.Event",
      "  json.Unmarshal(payload, &event)",
      "}",
    ].join("\n");
    expect(rules({ "server.py": python, "server.rb": ruby, "webhook.php": php, "server.go": go })).toEqual([
      "webhooks/optional-verification:medium",
      "webhooks/optional-verification:medium",
      "webhooks/optional-verification:medium",
      "webhooks/optional-verification:medium",
    ]);
  });

  it("leaves a Python handler that rejects a missing secret alone", () => {
    const python = [
      "def webhook():",
      "    if secret:",
      "        event = stripe.Webhook.construct_event(request.data, sig, secret)",
      "    else:",
      "        abort(400)",
    ].join("\n");
    expect(rules({ "server.py": python })).toEqual([]);
  });
});

/** Round 2 (docs/evaluation.md): larger production repositories, fixed in 0.2.1. */
describe("round 2 false positives fixed", () => {
  const handler = (body: string) => `export async function POST(req: Request) {\n${body}\n  return new Response("ok");\n}\n`;

  it("ignores pages, layouts, email templates and config files with webhook in the path", () => {
    expect(
      rules({
        "app/settings/webhooks/page.tsx": "export default function Page() { return null }",
        "app/settings/webhooks/layout.tsx": "export default function Layout({ children }) { return children }",
        "emails/webhook-failed.tsx": "export default function WebhookFailed() { return null }",
        "lib/swr/use-webhook.ts": "export default function useWebhook() { return null }",
        "packages/webhook/vitest.config.ts": "export default {}",
      }),
    ).toEqual([]);
  });

  it("treats verification inside an SDK call or a helper given the signature as verified", () => {
    expect(rules({ "app/api/webhooks/slack/route.ts": "import { bot } from './bot';\n" + handler("  return bot.webhooks.slack(req);") })).toEqual([]);
    expect(
      rules({
        "app/api/webhooks/stripe/route.ts":
          "import { webhookHandler } from './lib';\n" +
          handler('  const signature = req.headers.get("stripe-signature");\n  if (!signature) return new Response("", { status: 400 });\n  await webhookHandler(await req.text(), signature);'),
      }),
    ).toEqual([]);
  });

  it("recognises other verification helper names, token checks and constant-time helpers", () => {
    for (const body of [
      "  await verifyQstashSignature({ req });",
      "  const evt = await verifyWorkOSWebhook({ payload: await req.text() });",
      '  if (new URL(req.url).searchParams.get("token") !== process.env.PUBSUB_TOKEN) return new Response("", { status: 401 });',
    ]) {
      expect(rules({ "app/api/webhooks/x/route.ts": handler(body) })).toEqual([]);
    }
  });

  it("does not treat an outbound sender's .post() as a webhook receiver", () => {
    expect(rules({ "src/outbox/webhook.ts": "export async function deliver(deps) {\n  await deps.post({ url: 'https://example.com' });\n}\n" })).toEqual([]);
  });

  it("still flags an unverified webhook route", () => {
    expect(rules({ "app/api/webhooks/x/route.ts": handler("  const body = await req.json();\n  await save(body);") })).toEqual([
      "webhooks/unverified:medium",
    ]);
  });

  it("skips feature-flag env vars that mention a sensitive word", () => {
    expect(rules({ "lib/flags.ts": "export const off = process.env.NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNIN === 'true';" })).toEqual([]);
    expect(rules({ "lib/ai.ts": "export const k = process.env.NEXT_PUBLIC_OPENAI_SECRET;" })).toEqual(["secrets/public-env:high"]);
  });

  it("skips true policies granted only to service_role", () => {
    const sql =
      "create table insights (id int primary key); alter table insights enable row level security;\n" +
      'create policy "system insert" on insights for insert to service_role with check (true);';
    expect(rules({ "supabase/migrations/1.sql": sql })).toEqual([]);
  });

  it("reports keys in unit-test files as low", () => {
    expect(rules({ "lib/sign.test.ts": `const secret = "${FAKE.STRIPE_WHSEC}";` })).toEqual(["secrets/stripe-webhook-secret:low"]);
  });
});
