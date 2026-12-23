# What a pre-launch security scanner gets wrong, and how I measured it

*Draft*

Most small web apps today start from a template. You pick a Next.js starter with
Supabase or Stripe already wired in, change the landing page, add a few tables, and
ship. The template saved you a week, but it also decided some security questions for
you, and the ones it left open are easy to miss when you are focused on launch.

I wrote shipguard, a small command-line scanner, to catch a handful of those mistakes
before launch. It runs locally, has no runtime dependencies, and checks six things:
hardcoded keys, committed env files, Supabase row level security, Firebase rules,
webhook signature checks, and CORS with credentials. This post covers what those
mistakes look like, why a naive scanner for them is almost useless, and what happened
when I ran mine against 20 public starter projects and checked every finding by hand.

## The mistakes

**Keys in the wrong place.** The classic one is a secret key committed to the repo. The
more modern one is a secret in a variable prefixed with `NEXT_PUBLIC_` or `VITE_`. Those
prefixes tell the bundler to inline the value into the JavaScript sent to every
browser. People add the prefix because "the variable was undefined in my component",
which is exactly the case where the value should not be there. Supabase adds a twist:
the anon key and the service-role key look the same (both are JWTs starting with
`eyJ`), but one is meant to be public and the other bypasses every access rule. The
only reliable way to tell them apart is to decode the token and read its `role` claim.

**Tables without row level security.** Supabase serves your `public` schema over a REST
API, and the key that reaches it ships in your frontend. That design is fine as long as
every table has RLS enabled and sensible policies. A table created in a migration
without `enable row level security` is readable, and often writable, by anyone who opens
the browser's network tab.

**Firebase rules left open.** The console offers a "test mode" that allows everything
until a date. Many projects either forget to replace it or replace it with
`allow read, write: if true`.

**Webhooks that trust the body.** A payment provider's webhook URL is public. If the
handler parses the JSON and marks an order as paid without checking the signature
header, anyone can send a "payment succeeded" event. Stripe's libraries make the check
one line (`constructEvent`), but only if you call it.

**CORS that reflects the origin.** `Access-Control-Allow-Origin: *` with credentials is
rejected by browsers, so a common "fix" is to echo back whatever `Origin` the request
sent, together with `Allow-Credentials: true`. That lets any site a signed-in user
visits call the API with their cookies.

None of this is new. What makes it worth a tool is that every one of these mistakes is
easy to spot in a single file and easy to miss across fifty.

## Why the obvious version fails

The first version of shipguard implemented each check in the straightforward way: find
`CREATE TABLE` without a matching `ENABLE ROW LEVEL SECURITY`, find routes with
"webhook" in the path that never call a verification function, flag any `.env` file
tracked by git, and so on. It passed its own tests, which used a deliberately broken
demo app.

Then I ran it on 15 popular public starters and samples. It produced 73 findings. After
reading each one in context, 2 were real problems, 55 were wrong, and 16 were accurate
but described something the authors clearly intended, like a product catalogue that
everyone may read. As a CI gate with the default threshold, it would have failed 12 of
the 15 projects, 11 of them for no real reason.

The false positives clustered into a few causes, and each one taught me something about
the rule rather than about the code being scanned.

**Context the rule did not check.** 31 of the 55 were "table has no row level
security" in projects that do not use Supabase at all. They use Prisma or Drizzle
against an ordinary Postgres database, which is not exposed over a public API. The
same SQL is a vulnerability in one project and completely normal in another. The fix
was to make the rule establish its own precondition first: it now runs only when the
project shows signs of Supabase, such as a `supabase/` folder, a dependency on a
Supabase client, or SQL that uses Supabase's `auth.uid()` and roles.

**Names are weak evidence.** 10 more came from the webhook rule matching React
components and hooks called `EditWebhook.tsx` or `useWebhooks.ts`, plus API routes that
let a signed-in user manage their webhook settings. A file named after webhooks is not
necessarily one that receives them. Browser-side files are now skipped, and routes
behind a session check or under a resource path like `teams/[slug]/webhooks` are
treated as management endpoints.

**Treating "has the file" as "has the problem".** 13 findings were committed env files.
Eight were templates with a suffix the template check did not expect
(`.env.local.example`). The other five were committed on purpose and held only public
values: URLs, feature flags, a Supabase anon key, a local database URL with the default
password. Committing an env file of non-secret defaults is a legitimate pattern. The
finding now requires at least one value that looks like a real secret, and it names the
variables so the reader can check quickly.

**Severity is part of correctness.** A public-read policy on a `products` table and a
public-read rule on a whole Firestore database are both "readable by anyone", but only
one of them is likely to be a mistake. The first version rated both medium or high.
Now a read-only rule scoped to one collection is a low-severity note that says it is
fine for public data, while a read on the database root stays high. Writes for everyone
stay critical in every case.

The general lesson I took from this: each rule should be able to explain why this
specific code is dangerous in this specific project, not just that a risky-looking
token appeared. When a rule cannot gather that evidence cheaply, it should report at a
lower severity and say what to check.

## What the evaluation also found

Reading every webhook handler in the corpus turned up a pattern the first version missed
entirely, 30 times. Several multi-language sample projects verify the signature only
when it is configured:

```js
if (process.env.STRIPE_WEBHOOK_SECRET && signature) {
  event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET);
} else {
  event = JSON.parse(body);
}
```

The intent is friendly: the sample works before you have set up the secret. But if this
code is copied into a real app, two things can go wrong. If the secret is missing in one
environment, the handler silently accepts unsigned events. Worse, in the version that
also checks `&& signature`, the sender decides which branch runs: a forged request
simply leaves out the header.

shipguard now reports this as `webhooks/optional-verification`, at high severity when
the request controls the bypass and medium when only the configuration does. Because the
samples come in Python, Ruby, PHP, Go, Java and C# as well as JavaScript, this one check
reads those languages too, using a small brace matcher for C-style languages and an
indentation matcher for Python and Ruby. It does not flag the same shape when the else
branch rejects the request (`return 400`, `abort(400)`, `throw`), because that version is
safe.

## The numbers after the fixes

On the same 15 repositories, version 0.2.0 reports 49 findings: 33 true positives, 0
false positives, and 16 intended reads at low severity. The targeted manual review found
no remaining misses of the kinds it looked for, down from 31.

Those numbers are optimistic, because I changed the rules until those repositories came
out right. So before looking at any results, I froze the rules and cloned 5 starters I
had not used. On those, shipguard reported 26 findings: 12 true positives, 0 false
positives, and 14 intended public reads, all at low severity. The manual review found no
misses there either.

I want to be careful about what that means. Five repositories, two of which produced
every finding, is a small sample. 34 of the 45 true positives across both sets are the
same webhook pattern repeated across languages. And "no known misses" only covers what
I searched for. A secret in a format shipguard does not know would not show up in this
review. The fair summary is that the false-positive problem of the first version is
fixed for these kinds of projects, and the next round of evaluation needs more, and more
varied, repositories.

## Engineering notes

A few decisions that kept the tool useful in CI:

- **Output formats.** Text for people, JSON with a published schema for scripts, and
  SARIF 2.1.0 for GitHub code scanning. The tests validate the SARIF output against the
  official OASIS schema and the JSON output against the project's own schema, so a
  format regression fails the build.
- **Configuration.** A `.shipguardrc` file can turn a rule family or a single check off
  or change its severity, and inline comments
  (`shipguard-ignore[webhooks]: signed by the proxy`) silence one line or one file. The
  JSON report counts suppressed findings so a reviewer can see that something was
  silenced.
- **Exit codes.** 0 for clean, 1 for findings at or above the threshold, 2 for a usage
  or config error, 3 if the scan itself fails. A broken config never looks like a pass.
- **No secret ever printed in full.** Every snippet goes through a masking step that
  keeps the prefix and last four characters, whichever rule produced it.
- **Speed.** On a 30,871-file monorepo (75 MB), a full scan takes about 1.1 seconds on a
  2-vCPU container, roughly 28,000 files per second. Profiling showed most time going to
  regular expressions on files that could not possibly match, so cheap pre-checks cut
  the scan from 1.8 to 1.1 seconds without changing any finding. The same profiling
  found a real bug: on big repositories, the `git ls-files` output exceeded Node's
  default 1 MB buffer, the error was swallowed, and committed-file detection turned
  itself off without a word.

## Limits

shipguard reads files; it does not run the app or follow data across files. It cannot
see your live Supabase or Firebase settings, so a table created in the dashboard and not
in a migration is invisible to it. A clean report means these particular mistakes were
not found, nothing more. If a key was ever committed, rotating it matters more than
deleting the line.
