# apps/worker

BRAIN's worker (`docs/roadmap/02-architecture.md` §10): cycles, exit rules and nightly jobs
on the Postgres job queue (Step 0f, D45). The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands;
§11 holds the full text. This file names the rules that bind this directory. A new rule
that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen, except `src/model-slots/`: a merge that changes the rest starts a
  new soak segment. The change-class path rule classes every change here Significant (the
  model slots for model authority, G23 and G46).
- **G48.** The queue is the worker's alone. `pg-boss` is loaded only by
  `src/queue/pgboss-adapter.ts`, `src/queue/test-clock.ts` (tests) and the migration
  generator's `scripts/queue/lib/pgboss-plans.ts` (`local/single-import-seam`); no file reachable from
  `services/executor`, `services/validator` or `services/validator-review` imports it or
  this package (`tests/guards/order-path-takes-no-queue.test.ts`); only the `worker` role
  holds any privilege on the `pgboss` schema, `job_idempotency`, `worker_heartbeat` or the
  heartbeat functions (`tests/db/queue-privileges.test.ts`).
- **G12.** Every job class's retry count, back-off, expiry, retention, concurrency and
  heartbeat limit is a required key of `jobs.<class>` in the worker's configuration; the
  adapter passes each to pg-boss, so no pg-boss default reaches a job. The heartbeat limit
  is at least three cadences (`tests/guards/heartbeat-limits-span-three-occurrences.test.ts`).
- **G3.** Schedules are crons in America/New_York (pg-boss evaluates them), never a session
  time; a period is the New York calendar date with the session table's answer for it,
  OPEN, CLOSED or NOT_COVERED (`src/queue/period.ts`, Step 1g0). A class whose trigger runs on
  `session-days` completes without its handler on a CLOSED day (`src/queue/run-job.ts`); a
  handler sees NOT_COVERED and refuses, never a guessed day. The session table is the
  committed one (`session_table.file`) on paper and live, the dev day's under the dev
  profile, read once at start (`src/observer/session-table-source.ts`); no other code
  knows the market's hours
  (`tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts`). No
  schedule runs within 30 minutes of New York midnight (`src/queue/schedules.test.ts`). The worker's clock is the one its
  start gives it (`ExtendContext.clock`): the replay clock on the dev stack (Step 1a2).
  pg-boss's schedules and the heartbeat stay on real time there, like every rule that reads
  the database clock (deploy/README.md).
- **G25, G26.** A job's writes, its ledger seal, its claim, its heartbeat and pg-boss's
  completion commit in one transaction (`src/queue/run-job.ts`).
- **OD-88, G3 (Step 1g0).** The worker's one write on `trading_trigger` is the hold
  CALENDAR_NOT_COVERED (`src/queue/jobs/calendar-hold.ts`): INSERT, never UPDATE, so it can
  never clear a hold; it reads the held rows (SELECT, the owner's ruling of 2026-12-22) and
  places the hold only when none of its code is held, so it never repeats. The daily calendar check
  (`src/queue/jobs/calendar-check.ts`, 09:05 New York) compares the table's row with
  alpaca-read's `get_market_hours`; a disagreement or a failed read holds, and the
  broker's hours are never adopted. A cycle refused CALENDAR_NOT_COVERED holds too.
  Since Step 1g the same grant holds DATA_STALE when a cycle is refused
  SNAPSHOT_INPUT_MISSING at stage RECORDS or MARKET_DATA (`holdDataStale`).
- **G3, G13 (Step 1g).** The `market-tick` class (`src/queue/jobs/market-tick.ts`) runs
  every five minutes of a session day and plans from the session table only: an entry
  cycle at each `ENTRY_WINDOWS` minute after the open, a position check every five minutes
  from the open to the SPY option close. It enqueues `skeleton-cycle:<date>:<HHMM>` (the
  slot key of `src/queue/period.ts`), so a tick that runs twice enqueues once.
  `POSITION_CHECK_HOOKS` holds the exit rules (Step 1g2); `RISK_EVENT_HOOKS` (Step 2e) is
  empty; both are frozen.
- **G38, G48, G11 (Step 1g2).** The exit rules (`src/exits/`) read the structures from the
  Executor's latest `reconciliation` row (SELECT only) and never a broker service. A due
  rule is one ExitIntent (core `closingExitIntent`) inserted into `exit_intent` once per
  structure, rule and New York day; the worker never sends, never cancels and never reads
  the trading state or the ladder, so nothing here stops an exit. The time rules
  (`src/exits/time-exits.ts`) take every close from the session table: 15:30 ET (12:30 ET
  on a 13:00 close) on the trading day before the expiry and before each ex-dividend date;
  a day the table does not cover is RULE_NOT_COVERED, due now and paged, never a guess. A
  structure still open on its expiry day pages EXIT_OPEN_ON_EXPIRY_DAY at each check on a
  half hour. The worker's start refuses `exits.exit_max_min` at or above the skeleton's
  `time_exit_minutes_before_close`.

- **G45, G46 (Step 1c).** The skeleton cycle (`src/queue/jobs/skeleton-cycle.ts`) seals
  every Proposal with origin `rules`; every model slot (`src/model-slots/`) is created at
  OFF and answers ABSENT, which never blocks the rules choice and is never read as a yes
  (`tests/guards/no-model-slot-starts-above-shadow.test.ts`).
- **G18, G19 (Step 1c).** The Observer (`src/observer/`) reads the account, positions and
  working orders from the reconciled records only (licence OWN) and from a broker service
  only the chain and the quotes, through `src/observer/market-data.ts`, the one file that
  imports the broker MCP client
  (`tests/guards/worker-reads-no-broker-account-position-or-order-tool.test.ts`). A missing,
  empty or refused input fails the cycle with its code (SNAPSHOT_INPUT_MISSING,
  SESSION_NOT_OPEN), never a zero; a market field of a class other than ALPACA_MSA is
  LICENCE_NOT_CLEARED. py/quant's answer is read by one validated reader
  (`src/analyzer/quant-reader.ts`) that recomputes every id, width and maximum loss.

## The skeleton cycle (Step 1c)

Admission (the clock's instant and the strategy pin from the "skeleton only" parameter
file), the Observer's Snapshot v0, one call to py/quant, the slots and the selection, then
the ALPACA_MSA bytes into vendor_blob and the `analyzer.proposal` record on the account
chain, all in the claim transaction. Its calls out are reads, bounded by the transaction
timeout (the configuration refuses `call_timeout_ms + quant.deadline_ms` at or above it).
The session table is the dev day's under the dev profile (`dev_session_table.day_file`) and
the committed one on paper and live (`session_table.file`, Step 1g0); a day it does not
cover, at entry or in the expiry window, refuses the cycle CALENDAR_NOT_COVERED and holds
the account REDUCING.
On the dev stack `make dev-smoke` runs one cycle to its sealed Proposal
(`scripts/dev/cycle-check.ts`).

## The cycle record (Step 1f)

- **G26, G25.** Every cycle seals one `recorder.cycle` record in its claim transaction
  (`src/recorder/cycle-record.ts`, called only by the skeleton cycle:
  `tests/guards/cycle-records-are-sealed-only-by-the-cycle.test.ts`): PROPOSED and NO_TRADE
  right after the Proposal it names; a refusal of the cycle (`CYCLE_REFUSAL_CODES` of
  `packages/core/schemas/recorder.ts`) with its code, its stage and every input read up to
  there, sealed on the system chain when the account was not found. Such a job ends
  `refused-recorded`: run-job commits it with the claim and pages `job.refused_recorded`
  with the code. Any other failure still rolls the whole job back and pages
  `job.failed_final`.
- **G19, G43.** The record carries the session table (PUBLIC), every market-data answer,
  the snapshot and py/quant's answer (ALPACA_MSA) by sha256 in payload_refs only; the
  reconciled records (OWN) inline. `src/observer/market-answers.ts` holds the answers'
  checks without the broker client, so the replay (apps/console) reads a recorded answer
  with the same checks; `reassembleSnapshot` is the snapshot again from recorded inputs.

## Writing a job class

1. Add the class to `JobClass`, `JOB_CLASSES` and `JOB_HANDLER_REGISTRY` in
   `src/queue/job-classes.ts`: a strict payload schema, its trigger (`schedule` or
   `enqueue`), `watched` or `on-demand` for the heartbeat, and the handler.
2. A scheduled class gets one row in `src/queue/schedules.ts` with its bindings and a
   written reason for its time; an enqueued one is enqueued with `enqueue()` in the
   caller's transaction, with an idempotency key and the caller's trace carrier.
3. Add `jobs.<class with _ for ->` to `WORKER_JOB_CLASS_KEYS` in
   `packages/runtime/src/config/schemas/worker.ts`, to both `deploy/config/worker-*.yaml`,
   to `tests/helpers/runtime-config.ts` and to the worker model in
   `py/core/tests/test_settings.py`.
   `src/queue/job-classes.test.ts` fails until the keys and the classes agree.
4. A handler re-reads what it acts on; nothing in its payload is a snapshot to trust. Its
   writes go through `ctx.tx`. An effect outside that transaction (a broker or vendor
   call) can repeat: delivery is at least once.
5. A pg-boss bump that moves its schema adds a migration with
   `node scripts/queue/write-pgboss-migration.ts --bump`; never edit the install file.

## Tests here (§13.6)

Real Postgres on harness clones as `worker_paper` (`src/queue/*.test.ts`), the spawned main
on the real `granivan_paper` (`tests/start.process.test.ts` runs the sample job through the
process), and pure tests of the period, the envelope, staleness and the schedules. A spawned
worker fires its schedules on the database clock, which no injected clock moves, so the
process harness holds pg-boss's cron pass for every worker it runs (`withRunSecrets`,
`tests/helpers/process-harness.test.ts`): a process test sees no scheduled job whatever the
hour. A scheduled class is proven here, on a clone, never through the spawned main.
