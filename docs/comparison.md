# shipguard next to gitleaks, TruffleHog and Semgrep

These are good, widely used tools, and they do not all try to do the same job. This page
records what happened when all four were run on the same code, so you can pick the right
mix. Every number here was measured on 2026-12-23; nothing is estimated.

**Short version.** On the 20 public starter projects from the
[evaluation](evaluation.md), the three established tools found **none** of the 45 problems
shipguard reports there (unsigned or optionally-signed webhooks, open Firebase rules, a
table without row level security), because they do not have rules for them. In the
other direction, gitleaks, TruffleHog and Semgrep look at things shipguard does not:
secrets in many more formats, git history, CI workflow hardening, Dockerfiles, general
code patterns. Use shipguard for the pre-launch app checks and a secret scanner for
secrets; they do not replace each other.

## Setup

| Tool | Version | How it was run |
| --- | --- | --- |
| shipguard | 0.2.1 | `shipguard <repo> --format json --fail-on none --no-config` |
| gitleaks | 8.30.1 | `gitleaks dir <repo>` (working tree only, like the others; no git history) |
| TruffleHog (OSS) | 3.101.0 | `trufflehog filesystem <repo> --no-verification` (verification off, so no found key was sent anywhere) |
| Semgrep (OSS CLI) | 1.190.0 | `semgrep scan --config p/default --config p/secrets --config p/javascript --config p/typescript --config p/nextjs` |

Same machine for all runs: 2 vCPU ARM64 Linux container, Node 22, shallow clones on local
disk. A `p/supabase` registry pack was also requested and does not exist (HTTP 404).

Labels follow the [evaluation](evaluation.md) method: **TP** (real weakness if
deployed), **FP** (wrong), and for secrets a third bucket, **judgment call**: a
real-looking secret committed in an example env file or CI config. Those are not live
production keys, but a team may still want to hear about them, so they are counted on
their own instead of being called right or wrong.

## Results on the 20 public starter projects

Findings per category, all 20 repositories together (15 development + 5 held-out from
the evaluation; shipguard's labels are the ones published there).

| Category | shipguard | gitleaks | TruffleHog | Semgrep (5 packs) |
| --- | --- | --- | --- | --- |
| Webhook signature not verified, or verified only when a header/secret is present | **36 TP**, 0 FP | no rule | no rule | 0 findings |
| Firebase rules open to everyone | **8 TP**, 0 FP (+24 low notes on intended public reads) | no rule | no rule | 0 findings |
| Supabase tables without row level security / `true` policies | **1 TP**, 0 FP (+6 low notes on public catalogue reads) | no rule | no rule | 0 findings |
| CORS that reflects any origin with credentials | 0 findings | no rule | no rule | 0 findings |
| Hardcoded secrets | 0 findings | 15 findings: 0 live keys, 4 judgment calls, 11 FP | 6 findings: 0 live keys, 2 judgment calls, 4 FP | 9 findings: 0 live keys, 2 judgment calls, 7 FP |
| Committed env files with secrets | 0 findings | (covered by the secrets row) | (covered by the secrets row) | (covered by the secrets row) |
| Outside shipguard's scope (CI workflow hardening, Dockerfile user, subresource integrity, path traversal, ...) | not checked | not checked | not checked | 301 findings, not labelled |

What the secret findings were, so the labels can be checked:

- **Judgment calls (all three tools flagged some of these; shipguard flagged none):** a
  `NEXTAUTH_SECRET` value in one starter's `.env.example`, a base64 SAML test-IdP private
  key in another starter's CI workflow, and a `JWT_SECRET` value repeated in an
  `.env.example` and a `.travis.yml`. None is a production credential, but a project that
  copies the example file as-is ships a known secret. **This is a real gap in shipguard**
  and is now on the [roadmap](roadmap.md).
- **False positives:** Supabase anon keys and a Clerk publishable key (public by design),
  the well-known local Supabase demo key in a template, a Firebase web `apiKey` (public by
  design), sample JWTs in API documentation, minified webpack output, a UUID in a code
  comment, and package names in lock files.

Run time per repository (same 20 repos):

| Tool | Median | Slowest | All 20 |
| --- | ---: | ---: | ---: |
| shipguard | 0.25 s | 0.65 s | 5.4 s |
| gitleaks | 0.58 s | 1.78 s | 13.2 s |
| TruffleHog | 2.76 s | 4.95 s | 61.0 s |
| Semgrep (5 packs) | 6.21 s | 14.69 s | 145.5 s |

Semgrep's time includes downloading its rule packs from the registry on every run and
it runs ~1,000 rules; it is doing a much broader job. TruffleHog was run without
verification; with verification on it would also check each candidate against the
provider, which is its main strength and is slower.

## Results on the planted demo app

[`fixtures/vulnerable-app`](../fixtures/vulnerable-app) has 16 planted problems across 13
files. This app was written together with shipguard, so this table is biased in
shipguard's favour by construction; it is here only to show which kinds of problems each
tool is built to see.

| | shipguard | gitleaks | TruffleHog | Semgrep (5 packs) |
| --- | ---: | ---: | ---: | ---: |
| Planted problems reported | 16 / 16 | 2 / 16 | 0 / 16 | 3 / 16 |
| Other findings | 0 | 1 (a Supabase anon key, public by design) | 0 | 1 (anon key) |

gitleaks and Semgrep found the service-role key in `.env.local`; Semgrep also found the
service-account private key. TruffleHog reported nothing, most likely because the demo's
fake keys are generated at test time and do not pass its format checks; a real leaked
key would look different, so read that zero with care.

The Pro rule fixture (`pro-vulnerable`, 17 planted problems: server actions without auth,
unprotected admin routes, Lemon Squeezy / Paddle / Clerk / Shopify webhooks, Supabase and
Firebase storage rules) gave: shipguard Pro 17 / 17, gitleaks 0, TruffleHog 0, Semgrep 0
(14 files scanned, no findings).

## Tools that were not run

These were not run here, so nothing on this page compares against them:

- **GitGuardian** (ggshield): secret detection with provider validity checks and history
  scanning, as a hosted service.
- **Snyk Code / Snyk Open Source**: general SAST and dependency vulnerability scanning,
  hosted.
- **GitHub secret scanning and push protection**: secret detection built into GitHub,
  with partner validity checks.
- **Supabase Security Advisor** and the **Firebase rules simulator**: check your *live*
  project settings, which a code scanner like shipguard cannot see. Run them too.

## Caveats

- 20 repositories is a small sample, and the same 20 were used to tune shipguard's
  rules (15 of them directly). See [evaluation.md](evaluation.md) for the held-out numbers
  and for a second round on 13 larger repositories, where shipguard 0.2.0 produced
  mostly false positives before the 0.2.1 fixes.
- Only the categories in the first table were labelled. Semgrep's 301 out-of-scope
  findings were counted, not judged.
- None of the tools was configured beyond the commands above. Each one can be tuned
  with custom rules, which would change these numbers.
- Raw outputs and the scripts that produced them are kept outside the repository because
  they point at files in third-party projects.
