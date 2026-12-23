# Changelog

All notable changes to this project. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/).

## [Unreleased]

## [0.2.1] - 2026-12-23

Accuracy release after scanning 13 larger repositories, 6 of them production monorepos
([docs/evaluation.md](docs/evaluation.md#round-2-13-larger-repositories-020-then-021)).
On those repositories 0.2.0 reported 68 findings of which 65 were wrong; 0.2.1 reports 7
(3 correct). The 20 round-1 repositories give exactly the same results as before.

### Fixed
- `webhooks/*`: Next.js pages and layouts, React components, SWR hooks, email templates,
  middleware and `*.config.*` files are no longer treated as webhook receivers.
- `webhooks/*`: verification done by an SDK (`x.webhooks.provider(req)`), by a helper that
  receives the signature header, by helpers named `verify…Signature` / `verify…Webhook` /
  `verify…(…)`, by shared-token comparisons, or with `timingSafeCompare`-style helpers is
  recognised.
- `webhooks/*`: routes behind a Bearer token, an API key or an `auth: "session"` wrapper
  count as authenticated management APIs; an outbound sender's `deps.post()` is not a
  receiver.
- `secrets/public-env`: feature-flag variables such as
  `NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNIN` are no longer reported.
- `supabase/policy-always-true`: policies granted only `to service_role` are skipped.

### Changed
- Keys found in unit-test files are reported as **low** ("check it is a fake") instead of
  critical/high.
- The GitHub Action uses `actions/setup-node@v6` (Node 24), so runners no longer warn
  about the Node 20 deprecation; the README example uses `actions/checkout@v6`.

### Added
- [docs/comparison.md](docs/comparison.md): measured side-by-side with gitleaks,
  TruffleHog and Semgrep on the same 20 repositories.
- `scripts/demo-svg.mjs` renders the README demo from a real scan.
- Contributing guide, security policy, code of conduct, issue and PR templates,
  [roadmap](docs/roadmap.md).
- README section and FUNDING link for shipguard Pro, a paid add-on sold separately.

## [0.2.0] - 2026-12-23

### Added
- `webhooks/optional-verification`: verification that only runs when the secret or the
  signature header is present (JS/TS, Python, Ruby, PHP, Go, Java, C#).
- `.shipguardrc` config file (rule severity overrides, excludes, `failOn`), validated
  against a JSON Schema.
- Scoped inline suppressions: `shipguard-ignore[rule]` and `shipguard-ignore-file[...]`.
- JSON report schema (`schema/report.schema.json`); SARIF output validated against the
  OASIS SARIF 2.1.0 schema in tests.
- Evaluation on 20 public starter projects and a benchmark.

### Fixed
- 55 false positives found in the evaluation (Supabase checks on non-Supabase Postgres,
  env templates such as `.env.local.example`, webhook-named UI components and management
  APIs, env files holding only public config).
- Large `git ls-files` output was silently dropped on big monorepos.

## [0.1.0] - 2026-12-22

### Added
- First release: checks for hardcoded secrets, env files in git, Supabase row level
  security, Firebase rules, unverified Stripe / Twilio / GitHub webhooks and permissive
  CORS. Text, JSON and SARIF output, a GitHub Action, and a planted demo app.

[Unreleased]: https://github.com/sarvin-tech/shipguard/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/sarvin-tech/shipguard/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/sarvin-tech/shipguard/releases/tag/v0.2.0
[0.1.0]: https://github.com/sarvin-tech/shipguard/commits/v0.2.0
