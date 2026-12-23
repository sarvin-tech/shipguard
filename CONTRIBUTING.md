# Contributing to shipguard

Thanks for taking the time. shipguard is small on purpose: zero runtime dependencies, one
file per rule, and every rule backed by tests. Contributions that keep it that way are
very welcome.

## Getting started

```bash
git clone https://github.com/sarvin-tech/shipguard.git
cd shipguard
npm install
npm test           # Vitest
npm run lint
npm run typecheck
npm run demo       # scans the planted demo app
```

Node 20 or newer.

## What makes a good change

- **A new check** goes in `src/rules/<name>.ts` and is added to `src/rules/index.ts`.
  Add tests in `tests/rules.test.ts` for what it finds **and** for the safe versions it
  must leave alone. False positives cost users more than misses, so the "leave alone"
  cases matter as much as the hits.
- **A false positive or a miss you hit on real code**: please open an issue with a small,
  self-written reproduction (not code copied from a private project). Fixes go with a
  test in `tests/regressions.test.ts`.
- **Accuracy claims** in the docs must come from a run you can describe. See
  [docs/evaluation.md](docs/evaluation.md) for how findings are labelled.
- Never commit anything that looks like a real credential. Test keys are assembled at
  runtime in `fixtures/fake-secrets.mjs`; use those helpers.

Ideas that are ready to pick up are listed in [docs/roadmap.md](docs/roadmap.md).

## Pull requests

- Keep each PR to one change, with a short description of the problem it solves.
- `npm test`, `npm run lint` and `npm run typecheck` must pass (CI runs them on Node 20
  and 22).
- Update `CHANGELOG.md` under "Unreleased" for anything a user would notice.

By contributing you agree that your contribution is licensed under the MIT license of
this project.
