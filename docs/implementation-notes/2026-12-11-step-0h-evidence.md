# 2026-12-11 — Step 0H-evidence: operational evidence of Phase 0

## What was measured

| Budget | Figure | Criterion | Source |
| --- | --- | --- | --- |
| TypeScript ledger verifier, 100,000 records, on the CI runner | median 6.7 s on one runner, 12.5 s on another (worst 12.7 s), 5 runs each | under 60 s | CI-16 |
| Python ledger verifier, the same chain | median 51.9 s and 105.5 s (worst 106.6 s) | recorded beside it | CI-16 |
| Pull-request CI wall time (G50) | p90 3m 14s, p50 0m 44s, worst 3m 26s, 31 runs | p90 at most 15 minutes over one full week | CI-15 |

The verifier runs, both on GitHub-hosted ubuntu-24.04 runners (image ubuntu24 20261129.29.1, 4 vCPUs, Postgres 18.7):
https://github.com/RodnaPamet/granivan/actions/runs/48879420962/job/150316722940 (commit 514ead9, the
merge of head 7e7256c into main at 88286f6) and
https://github.com/RodnaPamet/granivan/actions/runs/48880833792/job/150321628904 (commit 1194ee8, the
merge of the docs-only head cb60d82). The second runner was about 1.9 times slower than the first,
for sealing and for both verifiers alike, on the same image and vCPU count. The fact records both and
takes the slower one as its headline.

## Design

```
scripts/ledger/seed-synthetic.ts      seeded synthetic records, sealed through prepareRecord and ledger_append in transactions of 250
scripts/ledger/measure-verify.ts      a fresh harness, the seed, each verifier --runs times (alternating), one JSON line and a job-summary table
scripts/ledger/measure-verify-lib.ts  the median and worst, the summary markdown (pure, tested)
scripts/ledger/seed-synthetic.test.ts the smoke test: 100 records verify once in both languages; the record shapes; the seed is deterministic
.github/workflows/ledger-verify-time.yml  weekly (Monday 07:41 UTC), on dispatch, and on a pull request that changes scripts/ledger/ or itself
```

- **The records.** 99% of payloads are 1 to 3 KB of canonical text and 1% sit at 32 KB (a note of
  32,700 characters, near ledger-synthetic's 32,768 limit). The measured median is 2,054 B and the
  p99 32,739 B. 10% of records carry one to three payload_refs over four licence classes, and no
  referenced blob is stored. The verifier never reads `vendor_blob` (G43), so absent blobs cost it
  nothing; they are there because real records will have them. The notes are plain words, so the
  egress scanner passes them as the prose they stand for. Every record takes the real seal path:
  canonical form, schema, egress scan, size, then `ledger_append`.
- **The timing** is wall time around each verifier process, as an operator runs it: node with the
  network guard, or `uv run python -I tests/py/guarded_main.py`. Process start is included, so
  the figure overstates rather than understates. The two languages alternate run by run, so
  neither gets the warmer cache. A run counts only if it exits 0 with one result line, `OK`, over
  exactly 100,000 records.
- **The harness** is the drills' (`tests/setup/db-global-setup.ts`): a template from the
  migrations and a clone, dropped afterwards. The script refuses to run without the G49 network
  guard.
- **CI cost (G50).** The workflow is not a required check. It runs on a pull request only when
  that pull request changes `scripts/ledger/` or the workflow, so it adds nothing to other pull
  requests. The weekly schedule repeats the measurement on main.

## Read as built

- Both verifier CLIs exist and read keyset pages of 10,000, as the prompt assumes.
- The weekly CI-time job writes p50 and p90 to its job summary, as assumed. But it had **never
  run**: its first scheduled run is Monday 2026-12-14, and the repository's first pull request
  was opened on 2026-12-08. I dispatched it on main at 88286f6
  (https://github.com/RodnaPamet/granivan/actions/runs/48879231313). The job summary is not
  readable through the REST API, so the figures in CI-15 come from the same script run over the
  same window.
- That window (the 7 days from 2026-12-04) holds about 3.5 days of pull-request CI. The budget is
  met by a wide margin (p90 3m 14s against 15 minutes), but "one full week" is not yet
  measurable. That evidence item stays open until the weekly report of 2026-12-21. The step's
  "Must close before" is the soak start (Step 7H-evidence), so this blocks no Phase 1 build step.

## Findings

- **The Python verifier is about 8 times slower than the TypeScript one** (51.9 s against 6.7 s
  on one runner, 105.5 s against 12.5 s on another; 63.2 s against 11.0 s in a development
  container). No budget binds it today. On the slower runner it is already past 60 s at 100,000
  records. If an
  operator procedure ever relies on the Python verifier at the 60-second budget, Step
  7H-review's Mac measurement should time it too. Not fixed here: the step's rollback note says
  no product code changes unless a budget fails, and none did.
- **Runner-to-runner spread.** Two runs on the same runner image differed by a factor of about
  1.9 for everything they timed. The 60 s budget holds with room on both (12.5 s at worst), but a
  single run is not a stable figure. The weekly schedule repeats it, and the Mac measurement of
  Step 7H-review should take several runs too.
- **Sealing throughput.** 100,000 records sealed in 106.8 s and 203.5 s on the two runners, about
  940 and 490 records a second through `sealInTransaction` in transactions of 250. This is not a budget, but it is
  recorded in CI-16.

## Evidence items

- [x] 100,000 records verified by TypeScript in under 60 s on the CI runner, median of 5, with
  runner and commit: CI-16.
- [x] The Python figure beside it: CI-16.
- [ ] Pull-request CI p90 at most 15 minutes over one full week: the figure so far is CI-15, over
  a short window. It waits for the weekly report of 2026-12-21.
- [ ] A merge to `packages/ledger` after the measurement restarts the window. This is a standing
  rule. The weekly `ledger-verify-time.yml` run repeats the measurement on main; the figure is
  taken again on the commit of each such merge.

## Handed to later steps

- Step 7H-review measures the ledger verifier again on the Mac (both languages).
- Step 7H-evidence: before the soak starts, the "one full week" G50 item is ticked from a weekly
  report.
