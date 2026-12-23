# Roadmap

What is planned next, and small, well-defined tasks that are good first contributions.
Each one comes from something observed while evaluating shipguard on real code
([evaluation](evaluation.md), [comparison](comparison.md)). If you want to take one,
open an issue saying so first, so two people do not build the same thing.

## Good first issues

### 1. Real-looking secrets in example env files and CI config

gitleaks, TruffleHog and Semgrep all flagged values like `NEXTAUTH_SECRET=<random>` in an
`.env.example`, and `JWT_SECRET=<random>` in a `.travis.yml`; shipguard flags neither
([comparison](comparison.md)). Those are not production keys, but a project that copies
the example file ships a secret everyone can read.

- Add a **low** finding for secret-named variables (`*_SECRET`, `*_PRIVATE_KEY`, ...)
  whose value looks random (length ≥ 20, mixed character classes, not a placeholder) in
  env templates and CI files (`.github/workflows/*.yml`, `.travis.yml`, `.gitlab-ci.yml`,
  `docker-compose*.yml`).
- Leave `${{ secrets.X }}`, `$VAR`, `changeme`, `your-...` and short values alone.
- Tests: the three shapes above, plus the placeholders.

### 2. `--format github` for workflow annotations

Code scanning (SARIF) needs GitHub Advanced Security on private repositories. A
`--format github` output that prints
`::error file=src/x.ts,line=3,title=...::message` lines would show findings inline on
pull requests for everyone. Map critical/high to `error`, medium to `warning`, low to
`notice`. Add a CLI test.

### 3. More secret formats

Add patterns (with masking and tests) for keys that starter projects commonly use and
shipguard does not know yet, for example SendGrid (`SG.` + two base64url parts), Resend
(`re_` keys) and Slack incoming-webhook URLs. Each pattern needs at least one test that
it fires and one placeholder it must ignore.

### 4. Supabase functions with a mutable `search_path`

Supabase's own database linter warns about `security definer` functions that do not set
`search_path`. A migration-level check (`create function ... security definer` without
`set search_path = ...`) would catch it before deploy. Medium severity; tests for both
forms of the `set` clause.

## Planned

- Publish to npm as `@sarvin-tech/shipguard` (the action and `npx github:` install work
  today).
- A larger held-out evaluation round on production repositories, labelled before any rule
  change, to report precision on unseen code.
