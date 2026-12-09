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
  wrapped here; hashed objects carry decimal strings (§4.1). Canonical JSON and the
  decimal-string grammar have golden vectors shared with `py/core` (`evals/canonical/`).
- **G2.** The contract multiplier and the full leg identity are part of the type.
- **G3.** No code reads the wall clock; a clock is injected. Schedules come from the
  one session table.
- **G7.** The lint rule `local/no-retrying-http` is on for this directory
  (`eslint.config.mjs`).
- **G33.** Every dependency is pinned exactly; the decimal library is one of them.
- **G39.** The owner-signature verifier library lives here; the process that acts on a
  signature calls it, never DESK.

## Tests here (§13.6)

Property tests (fast-check) on Money and canonical JSON; cross-language golden vectors
(TypeScript, Python, later Swift), including a value that differs between float and
decimal formatting; display vectors.
