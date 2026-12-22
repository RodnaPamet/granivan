# services/executor

The VAULT sender and reconciler (`docs/roadmap/02-architecture.md` §10). The root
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
- **G6.** Journal before send: the client order id and SEND_ATTEMPTED commit before the
  broker sees the order. **G25:** if the journal cannot be written, nothing is sent.
- **G7.** An UNKNOWN outcome is never retried and never ages out. The lint rule
  `local/no-retrying-http` is on for this directory (`eslint.config.mjs`).
- **G8.** A status moves only on broker evidence. **G10:** a break sets REDUCING and
  freezes; a broker position is adopted only by a signed ADOPT_POSITION.
- **G5.** Limit orders only for options; never leg into or out of a spread.
  **G38:** at most one working exit order per structure.
- **G11.** Exits are never blocked by an entry gate, by REDUCING or by a model outage.
- **G4.** No model, no retrieval and no model-vendor call on the send path.
- **G1, G2, G3.** Integer minor units with the currency in the type; the multiplier in
  the type; an injected clock, and the database clock for expiries and the lease.
- **G28, G37, G41.** Broker write credentials live only in VAULT; this process may see
  the account number; paper and live are separate processes, keys and databases.
- **G31.** A live process refuses to start on a manifest the owner did not promote.
- **G39.** It verifies the owner signatures it acts on (lifts, unfreezes,
  ADOPT_POSITION); DESK never does.

## As built

- Step 1d: the `ticket_public_key` readiness check (`src/checks.ts`,
  `packages/runtime/src/signing-key.ts`) reads `ticket-public-key-<binding>`, mode 0400,
  one Ed25519 SPKI PEM: absent is TICKET_PUBLIC_KEY_ABSENT, unparsable TICKET_KEY_INVALID.
  Verifying a ticket and consuming its nonce (`ticket_nonce`) are Step 1e's.

- Step 1e: the sender (`src/run.ts` one pass at a time: the lease on the database clock,
  recovery, held exits, pending tickets). An entry (`src/entry.ts`) is checked in a fixed
  order (ticket, trading state, hard caps, the ledger's writable signal, the restart
  window, expiry, a fresh IBKR VenueQuote and the limit in the ticket's band), then
  reserved in one transaction (lease epoch, expiry again, the cycle record sealed, the
  nonce consumed, the journal row RESERVED), then sent by `src/send.ts`: SEND_ATTEMPTED and
  the `executor.order` record commit before `place_order`, which is called once. An exit
  (`src/exit.ts`) needs no ticket and is stopped only by HALTED, FROZEN, UNKNOWN,
  SEND_BLOCKED, the restart window and its own §6.4.5 checks. `src/journal.ts` holds the
  one transition table (the database trigger holds the same one); a settle that moves zero
  rows raises JOURNAL_STATE_CONFLICT and stops the sender. `src/recovery.ts` closes a
  RESERVED row NEVER_SENT, turns a SEND_ATTEMPTED row without broker evidence into
  UNKNOWN, and resolves an UNKNOWN only on broker evidence (the absent rule: two lookups on
  distinct connections, 60 s, positions unchanged, no broker list carrying the id).
- Step 1e2: the Reconciler (`src/reconciler.ts`, its arithmetic pure in
  `src/contract-net.ts`) runs in the pass after recovery: after a restart, after a connect
  that follows a failed one, and every `recon_interval_s` on the database clock. It holds
  RECONCILIATION_BREAK and BROKER_EVENT triggers (REDUCING on the account, FROZEN on the
  structures a finding touches, every live structure at the venue when none can carry it),
  records each finding once (`reconciler_finding`), never clears a trigger, never calls a
  write tool itself, never cancels or adopts (`adoptPosition` refuses,
  ADOPT_POSITION_UNAVAILABLE), and moves an UNKNOWN only on exactly one broker record
  (`tests/guards/the-reconciler-never-clears-a-trigger-cancels-an-order-or-adopts.test.ts`).
  A missing profit-take goes through `exitOne` once per structure (`origin` reconciler),
  priced by `profitTakeExitIntent`; while Step 1b2's facts are missing it is recorded as
  PROFIT_TAKE_MISSING and nothing is sent. `src/reconciled.ts` reads the latest
  `reconciliation` row: only a structure that run attributed OPEN passes the exit's
  reconciliation check. The account (`get_account`) is a needed tool, so every completed
  run writes the `reconciled_state` row the Observer reads; ibkr-orders serves it since the
  owner's ruling of 2026-12-22. `get_activities` is the one optional tool
  (`EXECUTOR_OPTIONAL_TOOLS`): ibkr-orders does not serve it (IBKR's API has no activity
  feed), and without it every position change no execution explains is a held break,
  never read as an event (G8; `tests/reconcile.db.test.ts`). A tool goes into
  `EXECUTOR_ORDER_TOOLS` only if ibkr-orders' `ORDER_TOOLS` lists it, or the Executor never
  opens its session at IBKR
  (`tests/guards/the-executor-needs-only-tools-the-order-service-serves.test.ts`). The dev
  stack runs no Reconciler (`dev_reconciler.run: false`).
- Named constants: `UNKNOWN_SCOPE` (OD-06's default) and the trigger codes in
  `src/send.ts` and `src/entry.ts`; `ABSENT_MIN_WAIT_S`, `ABSENT_MIN_LOOKUPS` in
  `src/recovery.ts`; `CYCLE_RECORD_TYPE` (`analyzer.proposal`: the record the ticket names;
  Step 1f seals the `recorder.cycle` record beside it in the same transaction).
- Step 1f: the Recorder step (`src/recorder.ts`), at the end of each pass that holds the
  lease, after the pass's own transactions: every journal event, final ticket refusal and
  fill not yet sealed becomes a new ledger record (`executor.journal-event`,
  `executor.ticket-refusal`, `executor.fill`; OWN, inline), in the order the database
  stamped them, each marked in `recorder_seal` in the same transaction so it is sealed
  once (`RECORDER_BATCH_LIMIT` per source per pass). A ledger it cannot write never stops a
  send or an exit (G11): it pages `OUTCOME_RECORD_NOT_SEALED` once and the next pass seals
  what waited (`tests/recorder.db.test.ts`, accounts `record-04` to `record-06`).
- Step 1g: trading state as a table and the owner's control. Every effect asks
  `allows(state, action)` (core `STATE_ALLOWS`, §5.4); a working ENTRY order is moved to
  CANCEL_ATTEMPTED and cancelled once when the state is REDUCING or HALTED
  (`src/cancel-entries.ts`; never an exit, never resent). The execution ladder is read per
  venue and strategy before a send (`ladderReader`): DISABLED refuses AUTHORITY_DISABLED,
  DRY_RUN logs and refuses AUTHORITY_DRY_RUN before a sender exists, APPROVE_EACH waits.
  The owner-control step (`src/owner-control.ts`) holds HALT while the sentinel
  `<owner_control_dir>/HALT` exists or an owner_command names HALT, and takes each signed
  command (LIFT, UNFREEZE, LADDER_MOVE, ADOPT_POSITION) once, verified here with
  `hard-caps-public-key-<binding>` (G39), recorded in `executor_owner_command`; an unsigned,
  expired, reused or foreign command is IGNORED_UNSIGNED. It is the one file that clears a
  hold. An unreadable directory reads HALTED. Clock skew against one SNTP reference holds
  CLOCK_SKEW before the lease (`runtime` `checkClockSkew`, at most 1 s). Tests take
  `state-01` to `state-12` (`tests/trading-state.db.test.ts`).
- Step 1g2: the code exits (`src/code-exit.ts`), each pass after the held exits and before
  the tickets, skipped while SEND_BLOCKED. It polls `exit_intent` (G48), checks each intent
  itself (schema, hash, structure, account) and records what it did in `exit_intent_event`
  (REFUSED once per code and paged once, CANCEL_REQUESTED, SENT with its Order Efficiency
  Ratio actions, ENDED). A resting profit-take is cancelled first, only with a fresh
  VenueQuote and §5.4's leave (CANCEL_ATTEMPTED, then `cancel_order` once); the exit is
  sent only after the broker's record confirms the cancel and a reconciliation newer than
  it, at the reconciled open quantity. The ladder (`venue-quote.ts` `ladderLimit`) starts at
  the mid and moves at least a tick each `exit_step_s`, at the natural by `exit_max_min`,
  never past the width; a reprice is a cancel and a new order. The Reconciler places no
  profit-take beside a live code exit (PROFIT_TAKE_MISSING, CODE_EXIT_LIVE). Tests take
  `toexit-01` to `toexit-10` (`tests/code-exit.db.test.ts`).

## Tests here (§13.6)

Real Postgres and the fake broker in both personalities; crash tests that kill at each
journal state; no journal mocks; a mutation test per hard cap. Each DB test file holds
triggers on its own seeded account (`sender-1` to `sender-6`, seed-paper.sql), so files
running in parallel never read each other's trading state; the Reconciler's tests
(`tests/reconcile.db.test.ts`) take one account each (`recon-01` to `recon-13`) and one
fake broker each, since a run compares the whole account with everything the broker holds. `tests/fixture.ts` reaches the
fake over TCP through the production connector; `tests/crash-child.ts` is the process the
crash test kills.
