# packages/core

Schemas, canonical JSON, hashing, Money and decimal types, the ticket, ladders, the
session-table reader and the owner-signature verifier library
(`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands;
§11 holds the full text. This file names the rules that bind this directory. A new rule
that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G1.** Money is integer minor units with an ISO currency in its type; no float
  touches a price, a quantity or P&L. TypeScript uses one pinned decimal library,
  decimal.js, and only `src/decimal.ts` imports it (`local/single-import-seam`).
  Every rounding names its mode and scale; nothing else rounds. Hashed objects carry
  decimal strings (§4.1), written by `toCanonical()`: `canonicalJson` refuses the value
  classes themselves. `local/no-float-money` (typed) refuses `parseFloat`, `Number()` and
  arithmetic on Money, Price, Quantity, Dec and decimal strings; the modules that
  implement that arithmetic are named in `eslint.config.mjs`, by exact path, and a new
  one is a reviewed change there. Canonical JSON, the decimal-string grammar, the money
  types and the display have golden vectors shared with `py/core` (`evals/canonical/`,
  `evals/money/`, `evals/display/`); a change to a vector changes both languages.
- **G2.** The contract multiplier and the full leg identity are part of the type:
  `ContractId` has no defaults, `notional()` in `src/contract-id.ts` is the only way
  from a price to money, and a ContractId is never built from an OCC symbol
  (`src/occ-symbol.ts` does not import `src/contract-id.ts`). `src/money.type-test.ts`
  holds the type tests; `npm run typecheck` compiles it.
- **G3.** No code reads the wall clock; a clock is injected (`src/clock.ts`, the one
  file `local/no-wall-clock` allows). `src/clock.ts` and `src/instant.ts` import no
  npm package: `scripts/ci/ci-wall-time.ts` runs them with no install. Schedules come
  from the one session table.
- **G7.** The lint rule `local/no-retrying-http` is on for this directory
  (`eslint.config.mjs`).
- **G33.** Every dependency is pinned exactly; the decimal library is one of them.
- **G39.** The owner-signature verifier library lives here; the process that acts on a
  signature calls it, never DESK.
- **G28 (Step 0f).** The egress scanner (`src/egress-scan.ts`) returns rule ids, never the
  matched text; it normalises (NFKC, invisible and bidirectional controls removed), scans
  keys and values, and returns a hit past its depth limit. Its rules are the table
  generated from `.secret-patterns` (`src/generated/secret-patterns.ts`,
  `npm run secret-patterns:generate`; `secret-patterns:check` fails a stale table) plus the
  broker account-number shapes. The Python twin (`py/core`) passes the same vectors
  (`evals/egress-scan/vectors.json`). The logger (`src/observability/log.ts`) redacts by key
  and value, then scans every line and drops one that still hits (counted, never written).
- **Observability (Step 0f).** Metrics and spans go through `MetricSink` and `Tracer`; this
  package ships a no-op and an in-memory sink, and no exporter (Step 7f picks the store).
  Metric names and label values are closed sets (`src/observability/metrics.ts`): no label
  carries an account id, an alias or an order id. No `console` in application code
  (`no-console`, `tests/guards/no-console.test.ts`). `src/shutdown.ts` runs a process's
  stop in stages, each cut at its budget.

## Changing soak-frozen code

Every change here is Significant and starts a new soak segment (G42): it carries a
rollback plan and a risk assessment. A display tweak is such a change too; surface
formatting (colour, layout) belongs in the renderer, outside this package. A tick size
is never a constant here: a contract names a dated tick table (`src/tick-table.ts`), and
the real tables arrive in Step 2d.

## Tests here (§13.6)

Property tests (fast-check) on Money and canonical JSON; cross-language golden vectors
(TypeScript, Python, later Swift), including a value that differs between float and
decimal formatting; display vectors.
