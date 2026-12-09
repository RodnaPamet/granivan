# py/core

Shared Python: canonical JSON, money types, the ledger client and the egress scanner
(`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands;
§11 holds the full text. This file names the rules that bind this directory. A new rule
that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen, like `packages/core`: a merge that changes this directory starts
  a new soak segment. The change-class path rule classes every change here Significant.
- **G1.** Money is integer minor units; Python uses `decimal.Decimal` with a fixed
  context and never a float. Canonical JSON and the decimal-string grammar match
  `packages/core` byte for byte, proved by the shared vectors in `evals/canonical/`.
- **G3.** No code reads the wall clock; a clock is injected.
- **G25.** The ledger client appends; it never edits or deletes a record.
- **G28.** The egress scanner (Step 0f) reads `.secret-patterns` by rule id; keep the
  patterns in the subset JavaScript and Python `re` both accept.
- **G33.** Every dependency is pinned exactly.

## Layout

A src layout (`src/granivan_core/`), tests in `tests/`, strict pyright and ruff from the
root `pyproject.toml`.
