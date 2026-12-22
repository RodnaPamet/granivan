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

## As built (Step 1d)

- `src/evaluate.ts` is the pure evaluator: (Proposal input, broker re-read, context) to
  a Verdict and a ticket plan. It runs the twenty checks of `VALIDATOR_CHECK_CODES`
  (`packages/core/schemas/validator.ts`) in order, each PASS, FAIL or UNTESTABLE with the
  check that blocked it; no early return. Every limit is a fraction of the re-read NLV
  rounded down to the cent; a value passes at or below its limit, the one-lot floor
  strictly below. `src/arithmetic.ts` is the payoff arithmetic, `src/venue-quote.ts` the
  VenueQuote, `src/policy.ts` the configuration's envelope and policy (no default).
- `src/broker-reread.ts` is the one file that reads ibkr-read (the declared client of
  `tests/guards/ibkr-read-clients-are-declared.test.ts`): account, positions, open
  orders and quotes, each call once. A leg without an IBKR conId is first resolved by
  ibkr-read's `resolve_contracts` (the owner's ruling of 2026-12-22), and the answered
  contracts are quoted and carried into the ticket; a failed lookup, or an answer that
  does not give each leg its own IBKR conId, refuses BROKER_READ_FAILED
  (`tests/broker-reread.test.ts`).
- `src/run.ts` is the signer's pass: it polls sealed `analyzer.proposal` records with no
  verdict, takes the account's row lock (`validator_account_lock`, never an advisory
  lock) before the in-flight and peak reads, and writes the Verdict, its ledger record,
  the IBKR VenueQuote bytes (`vendor_blob_ibkr`) and on SIGN the ticket in one
  transaction. Expiry is the database clock plus `ticket_ttl_s` (OD-08); the private key
  is read for each ticket and never logged.
- Step 1f: in the same transaction, right after the Verdict, `validator.inputs` (what the
  evaluator read besides the sealed Proposal: the re-read inline, OWN; the VenueQuote by
  its IBKR hash; the evaluation clock, trading state, in-flight reservations, peak NLV and
  the policy, `policyRecordOf`), so `granivan replay` runs `evaluate` again on exactly
  these inputs (`policyFromRecord`). The evaluator stays pure: the replay imports it.
- The process (`src/main.ts`, `src/extension.ts`) has a ledger section, its spool, and
  the `signing_key` readiness check; the dev stack draws its key with
  `deploy/keys/ticket-keys.ts`.
- `tests/guards/the-validator-imports-no-queue-and-no-quant.test.ts` (G14, G48) and
  `tests/guards/live-refuses-data-that-is-not-decision-grade.test.ts` (G16) hold this
  directory; `tests/guards/ticket-signing-key-reaches-only-its-validator.test.ts` holds
  the key's mounts (G28).

## Tests here (§13.6)

A case file per reason code (`tests/cases/`, over the dev day's baseline in
`tests/scenario.ts`); a mutation test per limit
(`tests/envelope-limits-flip-at-one-minor-unit.test.ts`); the cross-language maximum-loss
property test against the quant service's own function; real Postgres for the signer
(`tests/signer.db.test.ts`).
