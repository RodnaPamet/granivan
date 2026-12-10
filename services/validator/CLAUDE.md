# services/validator

The GATE signer (`docs/roadmap/02-architecture.md` §10). The root
[CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each one,
the working agreements and the commands; §11 holds the full text. This file names the
rules that bind this directory. A new rule that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G48.** Takes no work from a queue: it polls its own tables and verifies every
  object. It imports no queue client: nothing reachable from `src/` loads `pg-boss` or
  `apps/worker` (`tests/guards/order-path-takes-no-queue.test.ts`), and its role holds no
  privilege on the queue (`tests/db/queue-privileges.test.ts`).
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G14.** Maximum loss, quantity and price are recomputed from the legs in this
  directory's own TypeScript; nothing the proposer states is trusted, and it never
  calls `quant`.
- **G12, G13.** Every limit is closed by default; every check runs and every failure is
  recorded with a stable reason code (§6.3.1).
- **G9.** The broker's preview decides margin and buying power; local arithmetic is a
  pre-filter.
- **G16.** Only `decision_grade` snapshots decide; at LIVE a non-decision-grade one is
  refused with DATA_NOT_DECISION_GRADE.
- **G19.** A field enters a decision only where the licence register clears that use.
- **G22.** A failed or absent review answer is an incident, never "no veto".
- **G26.** A refusal is recorded as fully as a trade.
- **G45.** The owner's own orders pass the same checks.
- **G1, G2, G3.** Integer minor units with the currency in the type; the multiplier in
  the type; an injected clock, and the database clock for expiries.
- **G4.** No model, no retrieval and no model-vendor call on the send path.
- **G7.** The lint rule `local/no-retrying-http` is on for this directory
  (`eslint.config.mjs`).
- **G28, G37, G41.** The ticket signing key lives only in the signer of its binding,
  which has no internet egress; the signer may see the account number; paper and live
  are separate processes, keys and databases.
- **G39.** The signer verifies the owner signatures it acts on (approvals, owner
  orders, Mandates, model-ladder moves).

## Tests here (§13.6)

A case file per reason code; a mutation test per limit; real Postgres for
reservations.
