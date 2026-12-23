# Evaluation on public starter projects

shipguard is meant to run on a project the week before it launches, so the useful
question is not "does it find the planted bugs in its own demo app" but "what happens
when you point it at the kind of code people actually start from". This page records one
round of that: 20 public starter and sample repositories, every finding checked by hand.

## Method

- **Corpus.** 15 popular public starters and samples (Next.js + Supabase, Next.js +
  Stripe SaaS kits, official payment samples, Express API boilerplates, a Firebase
  codelab) were used while fixing the rules ("development set"). 5 more were cloned only
  after the rule changes were finished and scanned once ("held-out set"), to check that
  the fixes were not just fitted to the first 15.
- **Run.** Shallow clone of the default branch, read-only, then
  `shipguard <repo> --format json --fail-on none`. Git tracking was detected from the
  clone, so committed env files were checked for real.
- **Labels.** Each finding was opened and read in context and given one of three labels:
  - **TP**: the finding is correct and describes a real weakness if the code is deployed.
  - **FP**: the finding is wrong (the code is safe, or the rule misread it).
  - **Intended**: the statement is accurate but the code clearly means it, e.g. a public
    product catalogue readable by everyone. These are reported at low severity (one is
    medium) and never fail the default CI gate. They are counted separately so they
    neither inflate the true positives nor hide as false positives.
- **Misses.** For each repo I also searched for the things the rules are about (webhook
  handlers in every language, env files, SQL migrations, Firebase rules files, CORS
  credential settings, service-role key usage) and read the matches, to find cases the
  scanner should have reported and did not. This is a targeted review, not a full audit:
  a secret in a format shipguard does not know would not show up this way.
- **Disclosure.** Repositories where a finding is a real weakness are listed under a
  letter instead of their name, and their commits are withheld. Most of these are sample
  or tutorial code that is not meant to be deployed as-is; the point here is the
  scanner's accuracy, not the projects.

## Results

### Development set, before and after the fixes

"Before" is version 0.1.0; "after" is 0.2.0 on the same commits.

| Repository | Commit | Files | Before: findings | TP | FP | Intended | After: findings | TP | FP | Intended |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| KolbySisk/next-supabase-stripe-starter | 9839fd4 | 66 | 3 | 0 | 1 | 2 | 2 | 0 | 0 | 2 |
| Razikus/supabase-nextjs-template | d519bf1 | 109 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| Starter A (Next.js SaaS kit, Prisma) | withheld | 312 | 26 | 0 | 26 | 0 | 1 | 1 | 0 | 0 |
| danielfsousa/express-rest-boilerplate | b8bed6d | 42 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Starter B (Next.js + Supabase + Stripe) | withheld | 56 | 2 | 2 | 0 | 0 | 2 | 2 | 0 | 0 |
| firebase/friendlyeats-web | 0120c72 | 155 | 10 | 0 | 0 | 10 | 10 | 0 | 0 | 10 |
| hagopj13/node-express-boilerplate | 179ae84 | 64 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ixartz/SaaS-Boilerplate | e3952a7 | 120 | 3 | 0 | 3 | 0 | 0 | 0 | 0 | 0 |
| mickasmt/next-saas-stripe-starter | c6df229 | 183 | 10 | 0 | 10 | 0 | 0 | 0 | 0 | 0 |
| nextjs/saas-starter | 6e33e58 | 51 | 5 | 0 | 5 | 0 | 0 | 0 | 0 | 0 |
| shadcn-ui/taxonomy | 298a885 | 141 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Samples C (payment samples, many server languages) | withheld | 482 | 4 | 0 | 4 | 0 | 18 | 18 | 0 | 0 |
| Samples D (subscription samples, many server languages) | withheld | 217 | 3 | 0 | 3 | 0 | 12 | 12 | 0 | 0 |
| vercel/nextjs-subscription-payments | bdd0813 | 70 | 5 | 0 | 1 | 4 | 4 | 0 | 0 | 4 |
| w3tecch/express-typescript-boilerplate | 1772701 | 95 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| **Total** | | **2,163** | **73** | **2** | **55** | **16** | **49** | **33** | **0** | **16** |

File counts are for 0.2.0, which also reads C# files; 0.1.0 scanned 2,109 of them.

Misses found by the manual review: **31 before** (30 webhook handlers that verify the
signature only when a secret or header is present, and 1 HMAC compared with `===`),
**0 after**.

### Held-out set (0.2.0 only, scanned once after the rules were frozen)

| Repository | Commit | Files | Findings | TP | FP | Intended |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Codelab E (Firebase chat app) | withheld | 176 | 22 | 8 | 0 | 14 |
| gothinkster/node-express-realworld-example-app | 30b68e1 | 59 | 0 | 0 | 0 | 0 |
| Samples F (checkout samples, several server languages) | withheld | 63 | 4 | 4 | 0 | 0 |
| supabase-community/nextjs-openai-doc-search | 50d6bb7 | 29 | 0 | 0 | 0 | 0 |
| supabase-community/vercel-ai-chatbot | 5a8fcfe | 77 | 0 | 0 | 0 | 0 |
| **Total** | | **404** | **26** | **12** | **0** | **14** |

The manual review found no misses in the held-out set.

### Summary

| | Dev, 0.1.0 | Dev, 0.2.0 | Held-out, 0.2.0 |
| --- | ---: | ---: | ---: |
| Findings | 73 | 49 | 26 |
| True positives | 2 | 33 | 12 |
| False positives | 55 | 0 | 0 |
| Intended (review notes) | 16 | 16 | 14 |
| Precision, TP / (TP + FP) | 3.5% | 100% | 100% |
| Known misses | 31 | 0 | 0 |
| Repos failing the default gate (`--fail-on high`) | 12 of 15 | 3 of 15 | 2 of 5 |
| ...of which only because of FPs or intended reads | 11 | 0 | 0 |

How to read this honestly:

- 0.1.0 was not usable on real projects: 55 of 57 non-intended findings were wrong, and
  a CI gate would have failed 11 projects for no real reason.
- The 0.2.0 development numbers are optimistic by construction, since the rules were
  changed until those 15 repositories came out clean.
- The held-out set is the fairer test. 0 false positives in 26 findings is encouraging,
  but 5 repositories, two of which produced all the findings, is a small sample. More
  repositories will find more false positives.
- 34 of the 45 true positives come from one pattern (`webhooks/optional-verification`)
  repeated across official multi-language samples, so the count says more about how
  often that pattern is copied than about breadth.
- "Known misses" only covers what the targeted review looked for. It is not recall.

## What changed because of this

Each item has a regression test in `tests/regressions.test.ts`, written as a small new
reproduction rather than copied code.

| Problem found | Count (dev, 0.1.0) | Fix |
| --- | ---: | --- |
| `supabase/rls-missing` on Prisma/Drizzle migrations in projects that do not use Supabase | 31 FP | The Supabase rule now runs only when the project shows Supabase signals (a `supabase/` folder, a manifest naming it, or Supabase-specific SQL). |
| `webhooks/unverified` on React components and hooks named `*Webhook*`, and on API routes that manage webhook settings | 10 FP | Browser-side files are skipped; routes behind a session check or under a dynamic segment (`teams/[slug]/webhooks`) are treated as management APIs. |
| `webhooks/unverified` on a handler that does verify with a hand-written HMAC | 1 FP | Any `createHmac` / `verify()` counts as verification; a non-constant-time compare is a separate low finding. |
| `env-files/committed` on `.env.local.example` templates | 8 FP | Template detection now accepts a suffix after any number of segments (`.env.local.example`, `.env.production.sample`). |
| `env-files/committed` on env files that hold only public config (anon keys, local URLs, flags, test-only values) | 5 FP | The finding now needs at least one secret-looking value, and names the variables. |
| Public-read catalogue policies (`for select using (true)`) and single-collection Firebase reads reported as medium/high | 16 intended | Now low, with wording that says it is fine for public data. Whole-database reads stay high. |
| Webhook verification that runs only when the secret, or the signature header, is present, with a fallback that parses the raw body | 30 missed | New check `webhooks/optional-verification` (high when the sender controls the bypass by omitting the header), for JS/TS and, for this one check, Python, Ruby, PHP, Go, Java and C#. |
| A `git ls-files` listing larger than 1 MB was silently dropped, turning off committed-file detection on big monorepos | found while benchmarking | `maxBuffer` raised; covered by the benchmark run. |

## Round 2: 13 larger repositories (0.2.0, then 0.2.1)

The first round used starters and samples. Round 2 added 13 repositories that 0.2.0 had
never seen, including 6 production monorepos with 1,500 to 11,000 files each, to see how
the rules hold up on real products. 0.2.0 was run first, unchanged, and every finding
was labelled. Then the rules were fixed (0.2.1) and the same repositories were scanned
again.

| Repository | Commit | Files | 0.2.0: findings | TP | FP | 0.2.1: findings | TP | FP |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starter H (Next.js + Paddle + Supabase) | withheld | 140 | 3 | 2 | 1 | 2 | 2 | 0 |
| Shopify/shopify-app-template-remix | e30978f | 34 | 0 | 0 | 0 | 0 | 0 | 0 |
| clerk/clerk-nextjs-demo-app-router | 9e5619c | 26 | 0 | 0 | 0 | 0 | 0 | 0 |
| documenso/documenso | 1af8027 | 2,815 | 13 | 0 | 13 | 1 | 0 | 1 |
| dubinc/dub | d491d09 | 2,257 | 20 | 0 | 20 | 1 | 0 | 1 |
| elie222/inbox-zero | e94ee71 | 4,808 | 7 | 0 | 7 | 1 | 0 | 1 |
| formbricks/formbricks | 67afcf6 | 11,282 | 7 | 0 | 7 | 1 | 0 | 1 |
| ixartz/Next-js-Boilerplate | bdb82ed | 88 | 0 | 0 | 0 | 0 | 0 | 0 |
| lmsqueezy/nextjs-billing | 5ddd768 | 57 | 0 | 0 | 0 | 0 | 0 | 0 |
| App G (document sharing app) | withheld | 1,556 | 5 | 1 | 4 | 1 | 1 | 0 |
| midday-ai/midday | 5158731 | 2,200 | 6 | 0 | 6 | 0 | 0 | 0 |
| openstatusHQ/openstatus | 705729f | 4,503 | 7 | 0 | 7 | 0 | 0 | 0 |
| vercel/ai-chatbot | a8989b5 | 171 | 0 | 0 | 0 | 0 | 0 | 0 |
| **Total** | | **29,937** | **68** | **3** | **65** | **7** | **3** | **4** |

How to read this honestly:

- **0.2.0 did badly on unseen production code: 3 true positives and 65 false positives
  (4% precision), and 5 of the 6 repositories that failed the default gate failed only
  because of false positives.** The 100% precision of round 1 did not carry over to
  large codebases. Most of the noise came from one rule, `webhooks/unverified`.
- The 0.2.1 column is **not** a held-out result: these 13 repositories are the ones the
  fixes were made against. It shows the fixes work on the code they were made for, and
  that they did not cost anything on round 1 (the 20 round-1 repositories give exactly
  the same 75 findings with 0.2.1 as with 0.2.0).
- Of the 4 remaining false positives, 3 are low-severity notes about keys in test files
  and 1 is a private key that the project documents as a throwaway for local testing.
- The 3 true positives: an API route that echoes any `Origin` with
  `Access-Control-Allow-Credentials: true`, and two policies that let any signed-in user
  read every customer and subscription row (reported as low-severity notes; arguably
  they deserve more).

What 0.2.1 changed, each with a regression test:

| False-positive pattern in 0.2.0 | Count | Fix |
| --- | ---: | --- |
| Next.js pages and layouts, React components, SWR hooks, email templates and test config files with "webhook" in their path | 21 | Only route-like files are treated as webhook receivers. |
| Verification done by an SDK (`bot.webhooks.slack(req.raw)`, `paddle.webhooks.unmarshal`) or a helper that receives the signature header (`webhookHandler(body, signature)`) | 6 | Treated as verified. |
| Verification helpers with other names (`verifyQstashSignature`, `verifyWorkOSWebhook`, `verifyAppleNotificationPayload`), shared-token checks, `timingSafeCompare` | 14 | Recognised. |
| Webhook-management APIs behind a session, an API key or a Bearer token | 6 | Treated as authenticated user APIs, not receivers. |
| An outbound webhook *sender* (`deps.post(...)`) and a URL-rewrite middleware | 2 | Only `app`/`router`/`server`-style `.post()` counts as a receiver; middleware files are skipped. |
| Feature-flag env vars that contain a sensitive word (`NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNIN`) | 10 | Flag-like names are skipped by `secrets/public-env`. |
| `using (true)` policies granted only `to service_role` (which bypasses RLS anyway) | 2 | Skipped. |
| Keys in unit-test files reported as critical/high | 3 | Still reported, but as low "check it is a fake" (counted as FP above). |

## Reproducing

```bash
git clone --depth 1 https://github.com/<owner>/<repo>.git
npx github:sarvin-tech/shipguard <repo> --format json --fail-on none > <repo>.json
```

The per-finding labels are kept privately and not committed, because they point at
specific files in third-party projects.
