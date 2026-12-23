# shipguard

**Catch the security mistakes that ship with fast-built Supabase, Firebase and Next.js
apps: before launch, on your own machine, in about a second.**

[![CI](https://github.com/sarvin-tech/shipguard/actions/workflows/ci.yml/badge.svg)](https://github.com/sarvin-tech/shipguard/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/sarvin-tech/shipguard?sort=semver)](https://github.com/sarvin-tech/shipguard/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D20-339933)
![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-brightgreen)

Leaked service-role keys, tables without row level security, Firebase rules left in test
mode, webhook handlers that never check the signature, CORS that hands your cookies to
any site. shipguard finds them with the file and line, says why it matters, and shows
the fix. It reads files locally, makes no network requests, uploads nothing, and never
prints a secret in full.

<p align="center"><img src="docs/demo.svg" alt="shipguard scanning the bundled demo app and reporting 16 issues" width="820"></p>

<sub>A real run on the bundled demo app (`npm run demo:svg` regenerates it), shortened to the first 4 of 16 findings.</sub>

## Quick start

```bash
npx github:sarvin-tech/shipguard .
```

That's it: no config, no account. Exit code `1` when something at or above `high` is
found, so the same command works as a CI gate. See [Usage](#usage) for JSON, SARIF and
options.

## How accurate is it?

Measured, with every finding read by hand ([docs/evaluation.md](docs/evaluation.md)):

| Corpus | Findings | True positives | False positives |
| --- | ---: | ---: | ---: |
| 15 public starters (rules tuned on these) | 49 | 33 | 0 |
| 5 held-out starters (scanned once, rules frozen) | 26 | 12 | 0 |
| 13 larger repos, 0.2.0 before fixes (unseen code) | 68 | 3 | 65 |
| same 13 repos, 0.2.1 after fixes (not held-out) | 7 | 3 | 4 |

The rest of each row is intended public reads, reported as low-severity notes. The third
row is the honest warning: on large production codebases 0.2.0 was noisy, mostly from
one webhook rule. 0.2.1 fixes the patterns found there without changing any round-1
result, but it has not yet been tested on a fresh held-out set of large repositories.

Next to gitleaks, TruffleHog and Semgrep on the same 20 starters, none of them reported
any of shipguard's 45 webhook, Firebase-rules or RLS findings (they have no rules for
them), while they do cover secrets, git history and CI hardening far more broadly; use
a secret scanner alongside shipguard ([docs/comparison.md](docs/comparison.md)). A full
scan of a 30,871-file monorepo takes about 1.1 s ([docs/performance.md](docs/performance.md)).

## What it checks

| Check | What it looks for |
| --- | --- |
| `secrets` | Stripe secret/restricted keys, Stripe webhook secrets, Supabase `service_role` JWTs and `sb_secret_` keys, OpenAI and Anthropic keys, private keys (including service-account JSON), GitHub tokens, AWS key IDs. A key inside client-side code (`"use client"`, `components/`, `public/`, `pages/` ...) is raised to critical. Secrets placed in browser-exposed env vars (`NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`, `REACT_APP_` ...) are flagged both in `.env*` files and where code reads them. |
| `env-files` | `.env` files holding secret-looking values that are tracked by git (checked locally with `git ls-files`) or not covered by any `.gitignore`. Templates (`.env.example`, `.env.local.example` ...) and env files with only public config are left alone. |
| `supabase` | In projects that use Supabase: SQL migrations that create tables in the `public` schema without `enable row level security`, that disable RLS, or that add policies with `using (true)` / `with check (true)`. Read-only `true` policies are a low-severity note, since public catalogues are a valid use. Plain Postgres projects (Prisma, Drizzle) are not checked, because their tables are not exposed over an API. |
| `firebase` | Firestore/Storage rules that are always true (`allow read, write: if true;` or `allow read;`), rules still in time-limited "test mode", and Realtime Database `".read"`/`".write": true`. Severity follows the `match` path: open writes are critical, an open read of the whole database is high, an open read of one collection is a low note. |
| `webhooks` | Stripe, Twilio and GitHub webhook handlers that never verify the signature (`constructEvent`, `validateRequest`, an HMAC check). Handlers that verify **only when** the secret or the signature header is present and otherwise parse the body anyway (also checked in Python, Ruby, PHP, Go, Java and C#). Other routes with "webhook" in the path and no signature check are medium; an HMAC compared with `===` is a low note. |
| `cors` | API code or `next.config` headers that allow any origin (`*`, `origin: true`, or echoing the request's `Origin`) **and** allow credentials. |

Every finding has a severity: **critical**, **high**, **medium** or **low**. The full
list of rule ids, what triggers each one and, just as important, what does not, is in
[docs/rules.md](docs/rules.md).

## Example

The repo includes a small, intentionally broken demo app in
[`fixtures/vulnerable-app`](fixtures/vulnerable-app) (the keys in it are fake and filled
in at test time). This is real output from `npm run demo`, shortened:

```text
shipguard · scanned 13 files

CRITICAL Secret in a browser-exposed env var (NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY)
         .env.local:3  secrets/public-env
         │ NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=eyJ****0000
         Why: Variables starting with NEXT_PUBLIC_ are inlined into the JavaScript bundle at build time, so anyone who opens your site can read this value.
         Fix: Rename it without the public prefix, read it only in server code, and rotate the value since it may already have shipped.

CRITICAL Firestore rule allows read, write for everyone
         firestore.rules:5  firebase/open-rules
         │ allow read, write: if true;
         Why: Your Firebase config is public by design, so a rule that is always true lets anyone overwrite or delete this data directly, without going through your app.
         Fix: Require authentication and ownership, e.g. allow read, write: if request.auth != null && request.auth.uid == userId;

CRITICAL OpenAI API key in client-side code
         src/components/AskAssistant.tsx:5  secrets/openai-key
         │ const OPENAI_KEY = "sk-proj-****C3d4";
         Why: This file is bundled for the browser, so the key (sk-proj-****C3d4) is visible to every visitor.
         Fix: API keys are billed to you; a leaked key can run up usage. Call the API from your server only. Rotate (revoke and re-create) the key in the provider's dashboard, then load it from a server-side environment variable.

HIGH     CORS echoes any origin and allows credentials
         src/app/api/profile/route.ts:5  cors/reflected-origin-credentials
         │ "Access-Control-Allow-Origin": req.headers.get("origin") ?? "",
         Why: Any website a signed-in user visits can call this API with their cookies and read the response.
         Fix: Allow a fixed list of your own origins, e.g. const allowed = ['https://app.example.com']; and only send Allow-Credentials for those.

HIGH     Stripe webhook handler does not verify the signature
         src/app/api/webhooks/stripe/route.ts:3  webhooks/unverified-stripe
         │ export async function POST(req: Request) {
         Why: Webhook URLs are public. Without a signature check, anyone can POST a fake event (for example "payment succeeded") and your code will act on it.
         Fix: Read the raw body and call stripe.webhooks.constructEvent(rawBody, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET) before trusting the event.

HIGH     Table "orders" has no row level security
         supabase/migrations/20240101000000_init.sql:8  supabase/rls-missing
         │ create table orders (
         Why: Tables in the public schema are reachable through Supabase's REST API with the anon key that ships in your frontend. Without RLS there is no per-row check at all.
         Fix: Add: alter table orders enable row level security; then create policies for the access you need.

… 10 more findings …

16 issues: 5 critical, 9 high, 1 medium, 1 low
```

Secrets are masked to their prefix and last four characters (`sk-proj-****C3d4`), so a
report can be pasted into an issue or a CI log. The tests check that none of the fake
key values appear in the text, JSON or SARIF output.

A matching [`fixtures/safe-app`](fixtures/safe-app) shows the fixed versions (RLS with
owner policies, verified webhooks, an origin allowlist, server-only keys) and produces
no findings.

## Usage

```text
shipguard [path] [options]

  -f, --format <text|json|sarif>   output format (default: text)
  -o, --output <file>              write the report to a file
      --fail-on <level>            exit 1 if any finding is at/above this level:
                                   critical | high | medium | low | none (default: high)
  -e, --exclude <name>             skip a folder or relative path (repeatable)
  -c, --config <file>              config file (default: .shipguardrc or .shipguardrc.json
                                   in the scanned folder)
      --no-config                  ignore any config file
      --no-color                   plain text output
      --list-rules                 show the checks
```

| Exit code | Meaning |
| --- | --- |
| `0` | nothing at or above `--fail-on` |
| `1` | findings at or above `--fail-on` |
| `2` | usage or config error (a broken config never looks like a pass) |
| `3` | the scan itself failed |

`node_modules`, `.git`, `.next`, `dist`, `build` and similar folders are skipped.
Files over 1 MB and binary files are skipped.

### Silencing a finding

Add a comment on the finding's line or the line above it, in whatever comment syntax the
file uses. Anything after a colon is a reason, which is worth writing:

```ts
// shipguard-ignore[secrets]: public demo key for the docs site
const key = "...";
```

```sql
-- shipguard-ignore[supabase/rls-missing]: lookup table with no user data
create table countries (code text primary key);
```

| Comment | Silences |
| --- | --- |
| `shipguard-ignore` | every rule, on this line or the next |
| `shipguard-ignore[webhooks, cors/wildcard-credentials]` | only these rule families or exact ids |
| `shipguard-ignore-file[secrets]` | the whole file (must be within its first 10 lines) |

Silenced findings are counted in the JSON summary (`suppressed`) and the text footer, so
a reviewer can see that something was turned off.

### Config file

`.shipguardrc` (or `.shipguardrc.json`) in the scanned folder, validated on load
([schema](schema/shipguardrc.schema.json)):

```json
{
  "rules": {
    "cors": "off",
    "supabase/policy-always-true": "off",
    "webhooks/unverified": "high"
  },
  "exclude": ["scripts/seed"],
  "failOn": "medium"
}
```

A rule key is a family (`cors`) or an exact id (`webhooks/unverified`); the exact id
wins. A value is `off` or a new severity. Command-line flags win over the file.

### JSON

```bash
shipguard . --format json
```

The shape is documented as a JSON Schema in
[`schema/report.schema.json`](schema/report.schema.json); `schemaVersion` changes only
when a field is removed or changes meaning.

```json
{
  "schemaVersion": 1,
  "tool": "shipguard",
  "version": "0.2.1",
  "filesScanned": 13,
  "durationMs": 41,
  "summary": { "critical": 5, "high": 9, "medium": 1, "low": 1, "total": 16, "suppressed": 0 },
  "findings": [
    {
      "ruleId": "secrets/public-env",
      "severity": "critical",
      "title": "Secret in a browser-exposed env var (NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY)",
      "file": ".env.local",
      "line": 3,
      "column": 1,
      "why": "...",
      "fix": "...",
      "snippet": "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=eyJ****0000"
    }
  ]
}
```

## GitHub Action and code scanning

`--format sarif` writes SARIF 2.1.0 with a `security-severity` per rule, which GitHub
code scanning uses to show results in the Security tab and on pull requests. The tests
validate the output against the official OASIS SARIF 2.1.0 schema.

The repo is also a GitHub Action. Example workflow (also in
[`examples/github-action.yml`](examples/github-action.yml)):

```yaml
name: shipguard
on: [pull_request]
permissions:
  contents: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: sarvin-tech/shipguard@v0
        with:
          fail-on: high
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: shipguard.sarif
```

Or without the action, in any CI:

```bash
npx github:sarvin-tech/shipguard . --fail-on high
```

## Limits

This is a pattern-based scanner, not a full security review. It does not run your app,
follow data flow across files, or check your live Supabase/Firebase project settings
(for those, use the Supabase Security Advisor and the Firebase rules simulator). A clean
report means none of these specific mistakes were found, nothing more. If a key was ever
committed, rotating it matters more than deleting the line.

## shipguard Pro

Everything above is free and MIT-licensed, and stays that way. If your team wants
shipguard on every pull request, there is a paid add-on,
[shipguard Pro](https://sarvinbh.gumroad.com/l/shipguard-pro): one self-updating PR
comment, changed-files-only scans, baselines, an HTML report, and 11 extra checks (server
actions without auth, unprotected admin routes, Lemon Squeezy / Paddle / Clerk /
Shopify webhooks, Supabase and Firebase storage rules). It also runs entirely in your
own CI. Buying it is the simplest way to support this project.

## Development

```bash
npm install
npm test          # Vitest: rules, regressions, config, CLI, schema validation, demo apps
npm run lint
npm run typecheck
npm run build     # compiles to dist/
npm run demo      # builds demo/ from the fixtures and scans it
npm run bench -- <folder> [runs]   # median scan time and files/s
npm run demo:svg  # regenerates docs/demo.svg from a real scan
```

```text
src/
  cli.ts            argument parsing, exit codes
  config.ts         .shipguardrc loading and validation
  scan.ts           walks files, runs rules, applies config and shipguard-ignore
  files.ts          file walker, git ls-files
  mask.ts           secret masking
  rules/            secrets, env-files, supabase, firebase, webhooks, cors
  report/           text, json, sarif
schema/             JSON Schemas for the report and the config file
docs/               rules, evaluation, comparison, performance, roadmap, write-up
tests/
  regressions.test.ts  one test per false positive / miss found in the evaluation
  schemas/          vendored SARIF 2.1.0 schema (OASIS) for offline validation
fixtures/
  vulnerable-app/   planted problems with {{TOKEN}} placeholders
  safe-app/         the same app, fixed
  fake-secrets.mjs  builds fake keys at runtime and fills the templates
```

Fake keys are assembled at runtime instead of being committed, so this repository does
not itself contain anything that looks like a live credential.

Each rule is a function from the scanned files to a list of findings, so adding a check
means adding one file in `src/rules/` and a test.

## License

MIT, see [LICENSE](LICENSE).
