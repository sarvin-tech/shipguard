# Performance

shipguard reads every text file once, runs six rule families over the in-memory copies,
and calls `git ls-files` once. There is no AST parsing, so cost grows with the bytes
read and the number of regular-expression passes.

## Benchmark

`npm run bench -- <folder> [runs]` (source: [`scripts/bench.mjs`](../scripts/bench.mjs))
runs one warm-up scan, then times full scans (file walk, git listing, all rules,
de-duplication) and reports the median.

Target: a shallow clone of the Next.js repository at commit `c72aa5e6`, a large
TypeScript/JavaScript/Rust monorepo, on a local disk.

| | Value |
| --- | --- |
| Files scanned (after built-in excludes and the 1 MB size limit) | 30,871 |
| Bytes read | 75.2 MB |
| Runs | 5 |
| Median scan time | 1,092 ms (min 1,027, max 1,221) |
| Throughput | **28,258 files/s**, 68.8 MB/s |
| Machine | 2 vCPU Linux container, Node.js 22.24.0, single thread |

## Where the time went, and two cheap fixes

Timing each rule on the same tree showed that most files never contain anything a rule
cares about, but the rules were still running their full set of expressions on them:

| Step | Before | After |
| --- | ---: | ---: |
| `secrets` | 566 ms | 315 ms |
| `cors` | 460 ms | 77 ms |
| `webhooks` | 162 ms | 63 ms |
| Median full scan | 1,805 ms (17,105 files/s) | 1,092 ms (28,258 files/s) |

The changes:

- **secrets**: one combined pre-check for the prefixes every key format starts with
  (`sk_live_`, `whsec_`, `eyJ` ...) before running the ten individual patterns, and a
  similar check for public env-var prefixes. An early version of the pre-check matched
  `sk-` inside words like `task-` and `disk-`; anchoring it to a word boundary removed
  most of the remaining cost.
- **cors**: test the raw file for a credentials header before blanking out comments,
  which copies the whole file.
- **webhooks**: decide whether a file is a webhook handler from its path and header names
  before running the client-file checks.

The findings were identical before and after on this tree and on all 20 evaluation
repositories.

## A bug found by benchmarking

On this tree `git ls-files` printed more than 1 MB, which is Node's default buffer for
`execFileSync`. The call threw, the error was caught as "not a git repository", and
committed-env-file detection quietly turned itself off. The buffer is now 512 MB.

## Filesystems

On a network-backed FUSE filesystem the same scan was dominated by reading files: the
walk alone took 22 to 37 seconds, against about 0.6 seconds on local disk. Reading is
synchronous and sequential, which is simple and fast on local disks. If network
filesystems matter, concurrent reads would be the next change.
