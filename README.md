# shipguard

A pre-launch security check for apps built quickly on **Supabase**, **Firebase** and
**Next.js** (or Vite/React). Point it at your project folder and it lists the common
mistakes that are easy to make when you are moving fast, with the file and line, why it
matters, and how to fix it.

It is a static scanner for **your own code**: it reads files on your machine, makes no
network requests, uploads nothing, and never prints a secret value in full.

```bash
npx @sarvin-tech/shipguard .        # after the package is published to npm
```

## What it checks

| Check | What it looks for |
| --- | --- |
| `secrets` | Stripe secret/restricted keys, Stripe webhook secrets, Supabase `service_role` JWTs and `sb_secret_` keys, OpenAI and Anthropic keys, private keys (including service-account JSON), GitHub tokens, AWS key IDs. A key inside client-side code (`"use client"`, `components/`, `public/`, `pages/` ...) is raised to critical. Secrets placed in browser-exposed env vars (`NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`, `REACT_APP_` ...) are flagged both in `.env*` files and where code reads them. |
| `env-files` | `.env` files that are tracked by git (checked locally with `git ls-files`) or not covered by any `.gitignore`. Templates like `.env.example` are allowed. |
| `supabase` | SQL migrations that create tables in the `public` schema without `enable row level security`, that disable RLS, or that add policies with `using (true)` / `with check (true)`. Read-only `true` policies are rated lower, since public catalogues are a valid use. |
| `firebase` | Firestore/Storage rules that are always true (`allow read, write: if true;` or `allow read;`), rules still in time-limited "test mode", and Realtime Database `".read"`/`".write": true`. |
| `webhooks` | Stripe, Twilio and GitHub webhook handlers that never verify the signature (`constructEvent`, `validateRequest`, HMAC + `timingSafeEqual`). Other routes with "webhook" in the path and no signature check are reported as medium. |
| `cors` | API code or `next.config` headers that allow any origin (`*`, `origin: true`, or echoing the request's `Origin`) **and** allow credentials. |

Every finding has a severity: **critical**, **high**, **medium** or **low**.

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

16 issues: 5 critical, 9 high, 2 medium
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
      --no-color                   plain text output
      --list-rules                 show the checks
```

Exit codes: `0` nothing at or above `--fail-on`, `1` findings at or above it, `2` usage error.

`node_modules`, `.git`, `.next`, `dist`, `build` and similar folders are skipped.
Files over 1 MB and binary files are skipped.

**False positive?** Add a comment containing `shipguard-ignore` on the line or the line
above it, ideally with a reason:

```ts
// shipguard-ignore: public demo key for the docs site
const key = "...";
```

### JSON

```bash
shipguard . --format json
```

```json
{
  "tool": "shipguard",
  "version": "0.1.0",
  "filesScanned": 13,
  "summary": { "critical": 5, "high": 9, "medium": 2, "low": 0 },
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

### SARIF and GitHub code scanning

`--format sarif` writes SARIF 2.1.0 with a `security-severity` per rule, which GitHub
code scanning uses to show results in the Security tab and on pull requests.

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
      - uses: actions/checkout@v4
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
npx @sarvin-tech/shipguard . --fail-on high
```

## Limits

This is a pattern-based scanner, not a full security review. It does not run your app,
follow data flow across files, or check your live Supabase/Firebase project settings
(for those, use the Supabase Security Advisor and the Firebase rules simulator). A clean
report means none of these specific mistakes were found, nothing more. If a key was ever
committed, rotating it matters more than deleting the line.

## Development

```bash
npm install
npm test          # Vitest: rules, masking, CLI, SARIF, demo apps
npm run lint
npm run typecheck
npm run build     # compiles to dist/
npm run demo      # builds demo/ from the fixtures and scans it
```

```text
src/
  cli.ts            argument parsing, exit codes
  scan.ts           walks files, runs rules, de-duplicates, applies shipguard-ignore
  files.ts          file walker, git ls-files
  mask.ts           secret masking
  rules/            secrets, env-files, supabase, firebase, webhooks, cors
  report/           text, json, sarif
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
