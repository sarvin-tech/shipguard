# Rules

Every finding has an id of the form `<family>/<check>`. A family can be turned off or
re-rated as a whole in `.shipguardrc`, or one check at a time by its exact id.

Severities mean:

| Severity | Meaning | Fails CI by default (`--fail-on high`) |
| --- | --- | --- |
| critical | Exploitable as it stands, usually by anyone on the internet | yes |
| high | Exploitable, or one config mistake away from it | yes |
| medium | A real weakness that depends on context | no |
| low | A review note: accurate, but often intended | no |

Each section lists what does **not** trigger the rule. Those exclusions are where most of
the work went; see [evaluation.md](evaluation.md) for the false positives that led to them.

## secrets

| Id | Severity | Trigger |
| --- | --- | --- |
| `secrets/stripe-live-secret` | critical | `sk_live_` / `rk_live_` keys |
| `secrets/stripe-test-secret` | medium | `sk_test_` / `rk_test_` keys |
| `secrets/stripe-webhook-secret` | high | `whsec_` signing secrets |
| `secrets/supabase-service-role` | critical | a JWT whose payload decodes to `"role": "service_role"` |
| `secrets/supabase-secret-key` | critical | `sb_secret_` keys |
| `secrets/openai-key`, `secrets/anthropic-key` | critical | provider key formats |
| `secrets/private-key` | critical | PEM private keys, including inside service-account JSON |
| `secrets/github-token`, `secrets/aws-access-key` | high | `ghp_`/`github_pat_` tokens, `AKIA` key ids |
| `secrets/public-env` | critical / high | a secret in a `NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`, `REACT_APP_` ... variable (critical in an env file, high where code reads it) |

Any key found in browser code (`"use client"`, `components/`, `hooks/`, `public/`, `pages/` outside `pages/api/`, `.vue`, `.svelte`, `.html`) is raised to critical.

Does not trigger on: Supabase anon keys (the JWT role is checked, not the prefix),
publishable keys (`pk_`), values containing `your_`, `example`, `xxxxx`, `<...>`,
`changeme` and similar placeholders, or anything in `node_modules`, build output or
files over 1 MB.

## env-files

| Id | Severity | Trigger |
| --- | --- | --- |
| `env-files/committed` | critical | an env file tracked by git that holds at least one secret-looking value |
| `env-files/not-ignored` | high / low | an env file no `.gitignore` covers; high if it holds a secret-looking value, low otherwise |

A value counts as secret-looking when it matches one of the key formats above, or when
the variable name says it is a credential (`SECRET`, `PASSWORD`, `TOKEN`, `API_KEY`,
`PRIVATE_KEY`, `DATABASE_URL` ...) and the value looks real: at least 8 characters, not a
placeholder, not a `${VAR}` reference. Connection strings only count when they carry a
password for a non-local host.

Does not trigger on: templates (`.env.example`, `.env.local.example`, `.env.sample`,
`.env.*.template` ...), committed env files that only hold public configuration (URLs,
flags, anon or publishable keys, local database URLs), or names like `ANON_KEY`,
`PUBLISHABLE_KEY`, `TOKEN_TTL`.

## supabase

Runs only when the project uses Supabase: a `supabase/` folder, a manifest
(`package.json`, `requirements.txt`, `pubspec.yaml` ...) that mentions Supabase, or SQL
that uses `auth.uid()`, `auth.users`, `storage.objects` or the `anon` / `authenticated`
roles. Supabase serves the `public` schema over a REST API with a key that ships to the
browser; a plain Postgres database behind Prisma or Drizzle does not, so the same
`CREATE TABLE` is not a finding there.

| Id | Severity | Trigger |
| --- | --- | --- |
| `supabase/rls-missing` | high | a table created in `public` with no `enable row level security` in any migration |
| `supabase/rls-disabled` | high | `disable row level security` |
| `supabase/policy-always-true` | high / low | `using (true)` or `with check (true)`; high for insert/update/delete/all, low for select-only |

Migrations are read in order across files, so RLS enabled in a later migration counts.
Tables in other schemas (`private`, `auth`, `extensions`) are not reported. SQL comments
are ignored.

## firebase

| Id | Severity | Trigger |
| --- | --- | --- |
| `firebase/open-rules` | critical | an unconditional `allow write` (or `create`/`update`/`delete`) in Firestore or Storage rules, or `".write": true` in Realtime Database rules |
| `firebase/open-rules` | high | unconditional read of the whole Firestore database (`match /{document=**}` at the root), or `".read": true` |
| `firebase/open-rules` | medium | unconditional read of a whole Storage bucket (`match /{allPaths=**}` at the root) |
| `firebase/open-rules` | low | unconditional read of one collection or path |
| `firebase/test-mode-rules` | critical / high | the console's "test mode" rule, `request.time < timestamp.date(...)` |

The title includes the full `match` path, so a reviewer can tell `listings/{id}` from
`users/{uid}` without opening the file. Commented-out rules are ignored.

## webhooks

| Id | Severity | Trigger |
| --- | --- | --- |
| `webhooks/unverified-stripe`, `-twilio`, `-github` | high | a handler for that provider with no signature check at all |
| `webhooks/unverified` | medium | a route under a `webhook` path with no recognisable signature check |
| `webhooks/optional-verification` | high | verification runs only when the request carries a signature header, and the else-branch parses the body anyway |
| `webhooks/optional-verification` | medium | verification runs only when the secret is configured, with a fallback that parses the body |
| `webhooks/non-constant-time-compare` | low | a hand-written HMAC check compared with `===` instead of `timingSafeEqual` |

Handlers are found by path (`webhook` in the file path) or by signature header names in
the code. The "never verified" checks read JavaScript and TypeScript; the
`optional-verification` check also reads Python, Ruby, PHP, Go, Java, Kotlin and C#.

Does not trigger on: React components and hooks named after webhooks (any browser-side
file), routes that manage webhook settings for a signed-in user (a dynamic segment before
`webhooks/`, such as `teams/[slug]/webhooks`, or a session check in the handler), a
fallback branch that rejects the request (`return 400`, `throw`, `abort(400)` ...), or
verification calls that are commented out (those count as missing).

## cors

| Id | Severity | Trigger |
| --- | --- | --- |
| `cors/reflected-origin-credentials` | high | echoing the request's `Origin` header (or `cors({ origin: true })`) together with `Allow-Credentials: true` |
| `cors/wildcard-credentials` | medium | `Access-Control-Allow-Origin: *` together with credentials (browsers reject it, and the usual "fix" is the reflected version above) |

Does not trigger on a wildcard origin without credentials (normal for public APIs) or on
an origin allowlist.
