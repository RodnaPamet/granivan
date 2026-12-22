# CLAUDE.md

granivan: an options trading agent for one owner. This file is the index for a session
working in this repository. The rules themselves are in `docs/roadmap/02-architecture.md`
§11 (G1 to G52); the plan of record is `docs/roadmap/` (phases, step index, decisions,
facts). This file holds what §13.5 asks of it (the working agreements, the commands
and the G-rule index), plus a short layout and the list of skills. A guard caps it at
300 lines (`tests/guards/root-claude-md-indexes-every-global-rule.test.ts`).

A rule that binds one directory goes in the `CLAUDE.md` of that directory, not here.
The directories with one today: [apps/console](apps/console/CLAUDE.md), [apps/desk](apps/desk/CLAUDE.md), [apps/worker](apps/worker/CLAUDE.md), [services/executor](services/executor/CLAUDE.md),
[services/validator](services/validator/CLAUDE.md), [packages/core](packages/core/CLAUDE.md),
[packages/db](packages/db/CLAUDE.md),
[packages/ledger](packages/ledger/CLAUDE.md), [packages/runtime](packages/runtime/CLAUDE.md), [py/core](py/core/CLAUDE.md),
[py/broker_ibkr](py/broker_ibkr/CLAUDE.md), [py/broker_alpaca](py/broker_alpaca/CLAUDE.md), [py/broker_fake](py/broker_fake/CLAUDE.md),
[py/devstack](py/devstack/CLAUDE.md) and [py/quant](py/quant/CLAUDE.md).

## Working agreements

- **One step, one pull request (G34).** A step's prompt is in `docs/roadmap/phases/`;
  `docs/roadmap/05-step-index.md` lists every step and what it depends on. Do the step
  the prompt names and nothing beside it. Steps may run in turn in one session, each on
  its own branch (OD-95).
- **Read as built, and stop on a difference (§13.3).** Every prompt was written before
  its phase was built. Before relying on a contract the prompt names, read the code. If
  it differs, stop and report it as: the prompt assumes / as built / what you propose.
  Do not build on the assumption. `docs/plans/` records the differences already found
  and the reading the owner accepted for each.
- **Merge every green pull request.** Green means every required check is present by
  name and succeeded. `REQUIRED_CHECKS` in `tests/guards/required-checks.test.ts` names
  them (today `lint`, `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`,
  `schema-drift`, `migration-safety`, `dev-stack`, `change-class`); the `required-checks`
  job gathers those of `ci.yml`.
  Pending, failed, cancelled or skipped is not green, and a check that never ran looks
  like one that passed, so read the names. Never merge past a red check and never
  admin-merge: fix the failure or report the blocker.
- **A Significant change carries a rollback plan and a risk assessment (§13.4)** in
  the pull-request body (`.github/PULL_REQUEST_TEMPLATE.md`). The `change-class` job
  fails an empty or "N/A" section. Its path rule (`scripts/ci/lib/change-class.ts`)
  raises the class for soak-frozen directories (G42), CI gates and lockfiles; ticking a
  lower class never lowers it.
- **Done (§13.5):** one branch, one pull request, green, merged; the hardening
  checklist ticked only beside the test or recorded run that proves it; an
  implementation note in `docs/implementation-notes/<date>-<slug>.md`; a measured fact
  as a new file in `docs/facts/` (`01-facts.md` is generated; take an id with
  `--next`); a settled OD as `docs/decisions/<OD-id>.md`.
- **Guards (G35, G36).** A structural rule is a lint rule in `eslint-rules/`
  (registered as `local` in `eslint.config.mjs`, with a RuleTester test and a
  real-config test beside it) or a guard in `tests/guards/` named for the invariant it
  protects, never for a step. Every guard has a planted failure that turns it red and a
  test over the real repository. Read the population from git
  (`tests/helpers/repo-files.ts`, `tests/py/repo_files.py`), never by walking a
  directory. Bound a read of one declaration with `tests/helpers/source-blocks.ts`.
- **Secrets (G28).** The pre-commit hook (`.githooks/pre-commit`, installed by
  `npm ci` or `npm run hooks:install`; `npm test` warns while it is off) and the
  guard `tests/guards/no-secret-in-repository.test.ts` scan with `.secret-patterns`.
  Two carve-outs and no others: a line that carries the allowlist pragma as a trailing
  comment (`scripts/ci/lib/secret-scan.ts`), and files under `tests/fixtures/secrets/`.
  The raw-hex key rule fires only beside a key-like name (OD-87, 2026-12-09).
- **Dependencies (G33).** Every dependency is pinned exactly. Adding one is a decision,
  not a fix. `deploy/licence-allowlist.yaml` is never widened: a package outside it
  gets an exception pinned to its version, with the licence and the reason. So a
  Dependabot bump of an excepted package fails the audit job until a person reads the
  new version's licence and moves its exception, and every Dependabot pull request is
  Significant (it changes a lockfile), so `change-class` fails until a person writes
  its rollback plan and risk assessment. Both are by design; neither is bypassed.
- **No person's name, e-mail address or account number** anywhere in the repository.
- **Owner rulings are in the register.** OD-86 to OD-100 (2026-12-09 to 2026-12-12) are rows of
  `docs/roadmap/00-decisions.md` with files in `docs/decisions/`;
  `scripts/roadmap/check-ids.mjs` refuses an undefined id under `docs/roadmap`,
  `docs/facts` and `docs/decisions`.

## Commands

Node 26.15.0 and uv, as `package.json` and `pyproject.toml` pin them.

```bash
# Set up (npm ci also points git at .githooks through the prepare script)
npm ci
uv sync --all-packages --frozen
npm run hooks:install         # turn the pre-commit secret scan on in a clone made without npm ci

# What CI runs (.github/workflows/ci.yml)
npm run lint                  # eslint . with the local plugin in eslint-rules/
uv run ruff check .
uv run ruff format --check .
npm run typecheck             # tsc -p tsconfig.json --noEmit
npm run typecheck:py          # pyright, strict
npx jest                      # every *.test.ts: tests/, packages/, services/, eslint-rules/
uv run pytest                 # py/ and tests/py/
npm run roadmap:check         # 01-facts.md and the step index are current; every id resolves
npm run test:roadmap          # the roadmap scripts' own tests
npm run schemas:check         # generated schemas match their sources
npm audit --audit-level=moderate
node scripts/ci/check-licences.ts
node scripts/ci/check-test-population.ts --runner jest --ran <jest --json report>
make dev && make dev-seed && make dev-smoke   # the dev stack (deploy/README.md); job dev-stack
make dev-down

# One test file
npx jest tests/guards/required-checks.test.ts
uv run pytest tests/py/test_repo_files.py

# Generators and tools
npm run schemas:generate
node scripts/roadmap/build-facts.mjs --next <PREFIX>   # the next free fact id in a group
node scripts/roadmap/build-facts.mjs                   # regenerate 01-facts.md
node scripts/roadmap/build-step-index.mjs              # regenerate 05-step-index.md
node scripts/ci/change-class.ts --event <name> [--pr <pull.json> --files <files.json>]
node scripts/ci/ci-wall-time.ts --repo <owner/name> [--days 7] [--json]
node scripts/ci/similarity-scan.ts --work <directory outside the repository>
```

## Layout

- `apps/` console (the host-console CLI), desk and worker; `services/` executor, validator, validator-review, notifier;
  `packages/` core, db, ledger, runtime, ui; `py/` core, quant, collector, library and the brokers.
- `docs/roadmap/` the plan (architecture, phases, step index, decisions, facts);
  `docs/plans/` per-phase plans; `docs/implementation-notes/` one note per step.
- `deploy/` the data files CI and the stack read, the dev stack (`compose.dev.yml`,
  `dev/`, `config/dev/`) and the paper broker zone (`compose.paper.yml`, `ibgw/`,
  `egress/`; `make paper-up`), `keys/` the one-off ticket key generator; `deploy/README.md`;
  `evals/` shared vectors.
- `tests/guards/` structural guards; `tests/helpers/` and `tests/py/` the shared readers;
  `tests/setup/` the network guard and quarantine for Jest; `tests/fixtures/secrets/`.
- `scripts/ci/` CI entry points (their pure logic in `scripts/ci/lib/`);
  `scripts/roadmap/` the roadmap generators and id check; `scripts/db/` the database
  tools; `scripts/deploy/` the deploy checks (the gateway image).
- `.claude/skills/` the skills below.

## Skills

`granivan-step` (how to run one step) and `why-no-trade` (how to read one cycle's
records) are written in this repository, not vendored, so the rule that vendored skill
text is pinned by commit and hash does not apply to them. If a skill is ever vendored,
add that hash-pin guard in the same pull request. A skill holds no rule of its own; it
points at a G rule or a line of a `CLAUDE.md` (`tests/guards/skills-point-at-defined-rules.test.ts`).

## G-rule index

One row per rule of §11, in its order. The last cell names what enforces the rule in
this repository today: a test file, a lint rule turned on at "error" (`lint`), or a CI
job (`job <workflow>:<job>`). A part that nothing enforces yet says "not yet enforced,
Step <id>", naming the step that will. The guard
(`tests/guards/root-claude-md-indexes-every-global-rule.test.ts`) checks that every
id appears exactly once and that every name resolves.

| Id | Rule | Enforced by |
| --- | --- | --- |
| G1 | Money is integer minor units with its currency in its type; no float touches a price, quantity or P&L; hashed objects carry decimal strings. | `packages/core/src/decimal-string.test.ts`, `packages/core/src/canonical-json.test.ts`, `py/core/tests/test_canonical_json.py`, `packages/core/src/money-vectors.test.ts`, `py/core/tests/test_money_vectors.py`, job `ci.yml:typecheck` (it compiles packages/core/src/money.type-test.ts), `py/core/tests/test_decimals_context.py`, lint `local/no-float-money`, `eslint-rules/rules/no-float-money.test.ts`, `eslint-rules/rules/no-float-money.config.test.ts`, lint `local/single-import-seam`, `eslint-rules/rules/single-import-seam.test.ts`, `eslint-rules/rules/single-import-seam.config.test.ts`, `tests/py/test_no_float_money.py`, `tests/py/test_wall_clock_and_decimal_bans.py`, `tests/guards/money-columns-are-integer-minor-units.test.ts`, `tests/db/schema-hygiene.test.ts`, `py/core/tests/ledger/test_prepare.py`, `packages/ledger/tests/cross-language/decimal-forms.test.ts`, `packages/core/tests/cross-language/canonical-json-agrees.test.ts`; no JSON number in a desk response or its OpenAPI schemas: `apps/desk/tests/api.db.test.ts`, `apps/desk/src/openapi.test.ts` |
| G2 | The multiplier and the full leg identity are part of the type; a notional without the multiplier does not compile. | job `ci.yml:typecheck` (it compiles packages/core/src/money.type-test.ts), `packages/core/src/money.test.ts`, `packages/core/src/occ-symbol.test.ts`, `py/core/tests/test_money.py` |
| G3 | Every time is a UTC instant from an injected clock; schedules use the one session table; expiries and leases read the database clock. | lint `local/no-wall-clock`, `eslint-rules/rules/no-wall-clock.test.ts`, `eslint-rules/rules/no-wall-clock.config.test.ts`, `packages/core/src/clock-runs-without-node-modules.test.ts`, `tests/py/test_wall_clock_and_decimal_bans.py`; the dev stack's services on its replay clock: `tests/guards/processes-take-the-clock-from-the-start-sequence.test.ts`, `packages/runtime/src/replay-clock-source.test.ts`, `py/core/tests/test_replay_clock.py`; the one session-table reader, its twin and the test-only fixture no production path loads: `py/core/tests/test_session_table.py`, `packages/core/src/analyzer-vectors.test.ts`, `tests/guards/session-fixture-is-loaded-only-by-tests.test.ts`; the session table itself, generated, versioned, hashed, checked against MK-17 and MK-18 and drift-checked, and no other calendar library or hand-written session time: `py/quant/tests/test_calendar.py`, `tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts`; periods and schedules read from it: `apps/worker/src/queue/period.test.ts`, `apps/worker/src/queue/run-job.test.ts`, `apps/worker/src/queue/schedules.test.ts`; the entry windows and position checks from it: `apps/worker/src/queue/jobs/market-tick.test.ts`; the time exits from it, 12:30 ET on a 13:00 close on the replay clock: `apps/worker/src/exits/time-exits.test.ts`; clock skew against an NTP reference holds CLOCK_SKEW at the Executor: `packages/runtime/src/clock-skew.test.ts`, `services/executor/tests/trading-state.db.test.ts`; an uncovered day, and a market-hours answer that disagrees or fails, hold REDUCING with CALENDAR_NOT_COVERED once, through the worker's INSERT grant, never UPDATE: `apps/worker/src/queue/jobs/calendar-check.test.ts`, `apps/worker/src/queue/jobs/skeleton-cycle.test.ts`, `tests/db/authority-grants.test.ts`; a database stamp on the database clock: `tests/tamper/owner-command-stamp.test.ts`; the ticket's expiry on the database clock under a skewed process clock: `services/validator/tests/signer.db.test.ts`; the sender lease and the ticket's expiry at the Executor on the database clock: `services/executor/tests/entry.db.test.ts` |
| G4 | No model, no retrieval and no model-vendor call on the send path. | not yet enforced, Step 11a |
| G5 | Options are limit orders only; never a market order for a combination; never leg into or out of a spread. | the broker contract (limit only, no stop field, one order per combination): `packages/core/schemas/broker-contract.test.ts`, `py/broker_fake/tests/test_contract_suite.py`, `packages/core/tests/broker-client/fake-broker.process.test.ts`; ibkr-orders builds one guaranteed BAG at a limit, 2 to 4 legs: `py/broker_ibkr/tests/test_bag.py`, `py/broker_ibkr/tests/test_orders.py`; the Executor sends one limit combination whose legs, sides and quantity are the ticket's or the ExitIntent's: `services/executor/tests/entry.db.test.ts`, `services/executor/tests/exit.db.test.ts`; the exit ladder, a limit on the tick that never pays past the width: `services/executor/src/venue-quote.test.ts`, `services/executor/tests/code-exit.db.test.ts` |
| G6 | Journal before send: the client order id and SEND_ATTEMPTED commit before the broker sees the order. | a kill between the commit and the send, and at each journal state: `services/executor/tests/crash.process.test.ts`; the record sealed with SEND_ATTEMPTED: `services/executor/tests/entry.db.test.ts` |
| G7 | An UNKNOWN outcome is never retried and never ages out; it sets REDUCING and freezes its structure. | lint `local/no-retrying-http` (TypeScript), `eslint-rules/rules/no-retrying-http.test.ts`, `eslint-rules/rules/no-retrying-http.config.test.ts`; the broker clients never resend a call: `packages/core/src/mcp/broker-client.test.ts`, `py/core/tests/test_mcp.py`; alpaca-read sends no request twice (alpaca-py's retry loop off, a repeat in one call refused): `py/broker_alpaca/tests/test_service.py`, `py/broker_alpaca/tests/test_http.py`; ibkr-read sends each request once and a timeout is a failed read: `py/broker_ibkr/tests/test_service.py`, `py/broker_ibkr/tests/test_cassette.py`; ibkr-orders sends a write once and a timeout after it is an unknown outcome: `py/broker_ibkr/tests/test_orders.py`; the Python broker path, py/broker_*, holds no retrying library, retry decorator or retry setting: `tests/py/test_python_broker_path_never_retries.py`; the Executor's UNKNOWN (never resent, never aged out, REDUCING and FROZEN in its transaction): `services/executor/tests/unknown.db.test.ts`, `services/executor/tests/crash.process.test.ts`; the Reconciler's timer never settles an UNKNOWN: `services/executor/tests/reconcile.db.test.ts`; a cancel of a working entry on REDUCING or HALTED is journalled first and never resent: `services/executor/tests/exit.db.test.ts` |
| G8 | A status moves only on broker evidence, never on an error code alone or by inference. | ibkr-orders states a status only from a read of the open and completed orders: `py/broker_ibkr/tests/test_orders.py`; the Executor moves a journal state only on a broker record, through one transition table: `services/executor/tests/unknown.db.test.ts`, `services/executor/tests/journal.db.test.ts`; the Reconciler settles an UNKNOWN only on one broker record carrying its id, and never guesses an assignment: `services/executor/tests/reconcile.db.test.ts`, `services/executor/src/contract-net.test.ts`; an order is cancelled only by the entry cancel and the code exit, each journalled CANCEL_ATTEMPTED first, and a code exit sends only after the broker confirms the cancel: `tests/guards/orders-are-cancelled-only-by-the-entry-cancel-and-the-code-exit-after-journalling.test.ts`, `services/executor/tests/code-exit.db.test.ts` |
| G9 | The broker's own preview decides margin and buying power. | not yet enforced, Step 4d |
| G10 | A reconciliation break sets REDUCING and freezes; a broker position is adopted only by a signed ADOPT_POSITION. | a break or a typed broker event sets REDUCING and FROZEN, every structure at the venue when attribution fails, and no code path adopts or lifts: `services/executor/tests/reconcile.db.test.ts`, `services/executor/src/contract-net.test.ts`, `tests/guards/the-reconciler-never-clears-a-trigger-cancels-an-order-or-adopts.test.ts`; the Executor needs only tools ibkr-orders serves, so its Reconciler runs at IBKR: `tests/guards/the-executor-needs-only-tools-the-order-service-serves.test.ts`; the signed ADOPT_POSITION is verified and recorded by the Executor, its effect refused ADOPT_POSITION_UNAVAILABLE: `services/executor/tests/trading-state.db.test.ts`; the adoption itself: not yet enforced, Step 4e |
| G11 | Exits are never blocked by an entry gate, by REDUCING or by a model outage. | `services/executor/tests/exit.db.test.ts`, the code exits sent while REDUCING: `services/executor/tests/code-exit.db.test.ts`; §5.4 as one table the entry and exit paths read, and the ladder gating entries only: `packages/core/src/trading-state-table.test.ts`, `services/executor/tests/trading-state.db.test.ts` |
| G12 | Every limit is closed by default; a missing key refuses entries. | the database client's limits: `packages/db/src/client-options.test.ts`; process configuration keys: `packages/runtime/src/config/check.test.ts`, `tests/guards/config-schemas-have-no-defaults.test.ts`, `tests/guards/dev-only-key-refused-outside-dev.test.ts`, `tests/guards/runtime-reads-no-environment-and-no-issue-input.test.ts`, `py/core/tests/test_settings.py`, `packages/runtime/src/config/dev-files.test.ts`; the worker's job-class policy keys: `apps/worker/src/queue/job-classes.test.ts`, `tests/guards/heartbeat-limits-span-three-occurrences.test.ts`; the Validator's envelope and policy keys (every one required, no zero limit, each limit flips at one minor unit): `packages/runtime/src/config/check.test.ts`, `services/validator/tests/envelope-limits-flip-at-one-minor-unit.test.ts`; the Executor's keys, and a missing or unverified hard-caps file refuses entries: `services/executor/tests/entry.db.test.ts`; the exit ladder's keys in the Executor and the worker, and a ladder longer than the time exit: `packages/runtime/src/config/check.test.ts`, `apps/worker/src/queue/worker-extension.test.ts`; Mandate policy keys: not yet enforced, Step 4c |
| G13 | Every check runs and every failure is recorded with a stable reason code. | the skeleton's skip and rejection codes and the cycle's refusal codes: `py/quant/tests/test_skeleton.py`, `apps/worker/src/queue/jobs/skeleton-cycle.test.ts`; every Validator check runs and every failure is listed: one case file per reason code in services/validator/tests/cases (the first is `services/validator/tests/cases/schema-invalid.test.ts`), `services/validator/tests/three-failures.test.ts` |
| G14 | The Validator recomputes loss, quantity and price from the legs in its own TypeScript and never calls quant. | `services/validator/tests/arithmetic.test.ts`, `services/validator/tests/max-loss-agrees-with-quant.test.ts`, `services/validator/tests/cases/arithmetic-mismatch.test.ts`, `tests/guards/the-validator-imports-no-queue-and-no-quant.test.ts` |
| G15 | A risk number has a test with a known worst case and a sign check. | `packages/core/src/analyzer-vectors.test.ts`, `py/quant/tests/test_vectors.py`, `apps/worker/src/analyzer/quant-reader.test.ts` |
| G16 | A decision uses only decision_grade snapshots; plumbing_only runs only at binding PAPER. | a free-plan snapshot is plumbing only and never decision grade: `apps/worker/src/observer/snapshot.test.ts`; the Validator refuses it at LIVE and signs it at PAPER with the ticket marked: `tests/guards/live-refuses-data-that-is-not-decision-grade.test.ts`, `services/validator/tests/cases/data-not-decision-grade.test.ts`; the Executor refuses it at LIVE and prices only from IBKR real-time quotes: `services/executor/tests/entry.db.test.ts`, `services/executor/src/venue-quote.test.ts` |
| G17 | Every field carries event time and receipt time; a later value is never served as of an earlier time. | the broker contract's market-data records: `packages/core/schemas/broker-contract.test.ts`, `py/broker_fake/tests/test_contract_suite.py`, `py/broker_alpaca/tests/test_contract_suite.py`, `py/broker_alpaca/tests/test_service.py`, `py/broker_ibkr/tests/test_service.py`, the snapshot's fields: `apps/worker/src/observer/snapshot.test.ts`; a later value never served as of an earlier time: not yet enforced, Step 2b |
| G18 | An empty result from a source that should have data is a failure. | alpaca-read (a timeout, a refusal or a body out of shape is a failed read, never an empty answer): `py/broker_alpaca/tests/test_service.py`; ibkr-read (a timeout or a refusal is a failed read, never an empty list): `py/broker_ibkr/tests/test_service.py`; the snapshot and the cycle (a missing chain, quote, record or table fails with its reason, never a zero): `apps/worker/src/observer/snapshot.test.ts`, `apps/worker/src/observer/market-data.test.ts`, `apps/worker/src/queue/jobs/skeleton-cycle.test.ts` |
| G19 | Every market-data field carries a licence class, and is used only where the licence register clears that use. | the closed licence classes and IBKR bytes for validator and executor only: `packages/core/schemas/licence-class.test.ts`, `packages/ledger/tests/db/licence-enum.test.ts`, `packages/ledger/tests/db/vendor-blob.test.ts`; every market-data record carries its feed and licence class, and an indicative or ALPACA_MSA record is never quality ok: `packages/core/schemas/broker-contract.test.ts`, `py/broker_alpaca/tests/test_contract_suite.py`, `py/broker_fake/tests/test_contract_suite.py`; every IBKR quote is tagged IBKR, the account's own records OWN, and a delayed or frozen quote is stale: `py/broker_ibkr/tests/test_service.py`; a snapshot's market fields are ALPACA_MSA only, its own fields OWN: `apps/worker/src/observer/snapshot.test.ts`; the licence register: not yet enforced, Step 2a |
| G20 | A model sees only fields on the model-view allowlist; never an account number, a name or a credential. | not yet enforced, Step 10a0 |
| G21 | Untrusted text reaches a model only inside the fenced envelope; no output derived from it reaches a writing tool. | not yet enforced, Step 10b |
| G22 | A failed or absent model answer is an incident, never read as "hold" or "no veto". | not yet enforced, Step 4i |
| G23 | A model's authority changes only by the ladder, with an evaluation record and an owner signature. | not yet enforced, Step 10e |
| G24 | No model output is a training label, feature or example; every dataset row carries its origin. | not yet enforced, Step 14a |
| G25 | The ledger is append-only and hash-chained; if the journal cannot be written, nothing is sent. | `packages/ledger/tests/tamper/tamper-detect.test.ts`, `packages/ledger/tests/tamper/append-only-every-role.test.ts`, `packages/ledger/tests/db/grants.test.ts`, `packages/ledger/tests/db/concurrency.test.ts`, `packages/ledger/src/spool/writer.test.ts`, `packages/ledger/tests/crash/kill-before-fsync.test.ts`, `packages/ledger/tests/crash/spool-unwritable.test.ts`, `packages/ledger/tests/db/status.test.ts`, `tests/guards/ledger-writes-only-through-the-ledger-package.test.ts`; no role below the ledger's can hold its chain lock: `tests/db/only-the-ledger-and-the-queue-take-advisory-locks.test.ts`; a job's writes, seal and claim in one transaction: `apps/worker/src/queue/run-job.test.ts`; the Python twin seals into the same chain and both verifiers agree: `packages/ledger/tests/cross-language/interleaved-chain.test.ts`, `packages/ledger/tests/tamper/verifiers-agree.test.ts`, `packages/ledger/tests/tamper/append-calls-record-hash.test.ts`, `packages/ledger/src/golden-chain.test.ts`, `py/core/tests/ledger/test_golden_chain.py`, `packages/ledger/tests/cross-language/spool-ownership.test.ts`, `packages/ledger/tests/cross-language/crash-replay.test.ts`, `packages/ledger/tests/cross-language/status-stall.test.ts`, `packages/ledger/tests/cross-language/constants-agree.test.ts`; nothing sent without the journal; an exit while the ledger is unwritable goes only once its record is spooled: `services/executor/tests/entry.db.test.ts`, `services/executor/tests/exit.db.test.ts`, `services/executor/tests/crash.process.test.ts` |
| G26 | Refusals and no-trade cycles are recorded as fully as trades. | a Validator refusal is a verdict row and a sealed validator.verdict record with every check, and its inputs are sealed beside it: `services/validator/tests/signer.db.test.ts`; every cycle seals one recorder.cycle record, PROPOSED, NO_TRADE or REFUSED with its code, stage and inputs, by the cycle only: `apps/worker/src/queue/jobs/skeleton-cycle.test.ts`, `tests/guards/cycle-records-are-sealed-only-by-the-cycle.test.ts`; the Executor's journal events, ticket refusals and fills sealed once as new records: `services/executor/tests/recorder.db.test.ts`; a recorded day replays 100%, refusals and no-trade cycles included: `tests/tamper/recorded-day-replays-and-verifies-without-blobs.test.ts`, `apps/console/src/replay/replay.test.ts` |
| G27 | Every evaluation is registered before it runs; a result without its trial count is not reported. | not yet enforced, Step 3e |
| G28 | A secret lives in one zone; the ticket signing key only in its validator signer. | `tests/guards/no-secret-in-repository.test.ts`, `tests/guards/pre-commit-refuses-staged-secrets.test.ts`, `tests/guards/secret-pattern-vectors.test.ts`, `tests/guards/secret-patterns-compile-in-both-engines.test.ts`, `tests/py/test_secret_patterns.py`; the secrets of each process and the signing key: `tests/guards/signing-key-declared-only-by-signers.test.ts`, `packages/runtime/src/config/secrets.test.ts`; the signing key mounted into its validator only, drawn by a one-off script that prints no byte, and checked at mode 0400: `tests/guards/ticket-signing-key-reaches-only-its-validator.test.ts`, `deploy/keys/ticket-keys.test.ts`, `packages/runtime/src/signing-key.test.ts`, `packages/runtime/src/no-secret-in-output.test.ts`, `py/core/tests/test_settings.py`; no secret in a log line or a ledger payload: `packages/core/src/egress-scan.test.ts`, `py/core/tests/test_egress_scan.py`, `packages/core/src/observability/log.test.ts`, `py/core/tests/test_log.py`, `packages/ledger/src/record.test.ts`, `tests/guards/no-console.test.ts`; the IBKR paper password only in the gateway, as a file: `tests/guards/paper-gateway-keeps-order-precautions-and-publishes-no-port.test.ts`; ibkr-orders' client token only in the order service and the Executor: `tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts`, `py/broker_ibkr/tests/test_orders_main.py`; the hard-caps signer's private key stays with the operator: `tests/guards/hard-caps-signing-key-stays-with-the-operator.test.ts`, `apps/console/src/hard-caps.test.ts`; committed cassettes hold only fake accounts: `tests/py/test_ibkr_cassettes_hold_only_synthetic_values_and_fake_accounts.py`; the zones' networks: not yet enforced, Step 7b |
| G29 | Every outbound connection goes through the egress proxy's per-zone allowlist. | the allowlist files: `tests/guards/paper-egress-allowlists-hold-no-live-host.test.ts`, `py/broker_alpaca/tests/test_egress.py`; alpaca-read refuses every other host itself: `py/broker_alpaca/tests/test_http.py`, `tests/py/test_alpaca_read_reaches_only_market_data_and_the_account.py`; no gateway port published: `tests/guards/paper-gateway-keeps-order-precautions-and-publishes-no-port.test.ts`; the proxy: not yet enforced, Step 7b |
| G30 | Nothing is reachable from outside the VPN. | the desk listens on loopback only, behind Tailscale Serve: `packages/runtime/src/config/check.test.ts`; the rest: not yet enforced, Step 7b |
| G31 | LIVE runs only a release manifest the owner promoted. | until then no live process starts: `tests/guards/live-binding-enabled-single-definition.test.ts`, `tests/guards/every-live-process-refuses.test.ts`, `tests/guards/every-main-runs-the-start-sequence.test.ts`; the Python broker services: `tests/py/test_live_binding_enabled_single_definition.py`, `py/core/tests/test_broker_services.py`, `py/broker_alpaca/tests/test_main.py`, `py/broker_ibkr/tests/test_main.py`, `py/broker_ibkr/tests/test_orders_main.py`; the gateway image by digest and signature: `scripts/deploy/lib/ibgw-image.test.ts`; the promoted manifest: not yet enforced, Step 7d |
| G32 | Third-party test suites never run on a host that holds live credentials. | `tests/guards/runners-are-github-hosted.test.ts` |
| G33 | No file is copied from a copyleft or unlicensed repository; every dependency is pinned exactly. | `tests/guards/dependency-licences-are-allowed.test.ts`, `tests/guards/dependency-only-licences-are-never-copied.test.ts`, `tests/guards/dependency-pins.test.ts`, `tests/guards/docker-base-images.test.ts`, `tests/guards/workflows.test.ts`, `tests/guards/similarity-scan-finds-shared-token-runs.test.ts`, `tests/guards/similarity-scan-covers-every-copyleft-source.test.ts`, job `ci.yml:audit`, job `similarity-scan.yml:similarity-scan` |
| G34 | One step, one pull request; every prompt opens by reading the code as built. | held by review, no guard: the pull-request template's Step section and §13.3 |
| G35 | Structural rules are lint rules or guards named for the invariant they protect. | `tests/guards/guards-are-named-for-invariants.test.ts`, `tests/guards/local-lint-rules-are-registered-and-tested.test.ts` |
| G36 | A test that only matches source text is not evidence; ship a test that fails when the behaviour regresses. | the mutation harness over canonical JSON, content ids, money, notional, the ledger hash, the verifiers and the egress scanner: `tests/guards/mutation-specs-apply-exactly-once.test.ts`, `tests/helpers/jest-summary.test.ts`, `tests/helpers/pytest-summary.test.ts`, job `phase-0-drills.yml:mutations`; every other test: held by review |
| G37 | account_id is on every account row; only the validator signer and the executor see the account number. | `tests/guards/account-scoped-tables-carry-account-id.test.ts`, `tests/db/account-seam.test.ts`, `tests/db/reconciled-state.test.ts`, `tests/db/role-grants.test.ts`, `tests/tamper/account-id-random.test.ts`, `tests/guards/repositories-filter-by-account-and-never-delete.test.ts`, `tests/guards/account-tables-lead-with-account-id-index.test.ts`, `packages/ledger/tests/db/account-no-leak.test.ts`, `packages/ledger/tests/db/application-roles-cannot-alter-or-bypass.test.ts`; the desk's views carry no broker account: `apps/desk/tests/api.db.test.ts`; the paper account row only by the migrator: `tests/tamper/paper-account-row-inserted-by-the-migrator.test.ts` |
| G38 | At most one working exit order per structure at any time. | the Executor and the journal's unique index: `services/executor/tests/exit.db.test.ts`, `services/executor/tests/journal.db.test.ts`; the Reconciler's profit-take repair, placed once however often it runs, built by one core function: `services/executor/tests/reconcile.db.test.ts`, `packages/core/src/profit-take.test.ts`; the worker's exit rules, one intent per structure, rule and day, and the code exit that cancels the resting profit-take and sends only once its cancel is confirmed, checked after every test: `apps/worker/src/exits/position-check.test.ts`, `services/executor/tests/code-exit.db.test.ts` |
| G39 | An owner signature is verified by the process that acts on it, never by DESK. | the Executor verifies every lift, unfreeze, ladder move and ADOPT_POSITION itself, when it runs, with the stub owner key: `services/executor/tests/trading-state.db.test.ts`, `packages/core/src/owner-command.test.ts`, `apps/console/src/owner-command.test.ts`; a ladder row without a valid signature reads DISABLED and no desk or worker write reaches ladder_state: `packages/core/src/execution-ladder.test.ts`, `tests/db/authority-grants.test.ts`; the desk writes only an unsigned HALT and the Executor ignores every other unsigned row: `apps/desk/tests/halt.db.test.ts`; DESK carrying signed bytes only: not yet enforced, Step 4h |
| G40 | Commands are classed by effect: narrowing needs a session, widening a fresh owner signature. | HALT (the sentinel or an owner_command row) acts unsigned; a lift, an unfreeze and a ladder widening need a fresh signature, a widening one rung after the dwell; only executor holds HALT: `services/executor/tests/trading-state.db.test.ts`, `packages/core/src/execution-ladder.test.ts`, `tests/db/authority-grants.test.ts`, `tests/guards/halt-sentinel-is-mounted-read-only-into-executors-only.test.ts`; the desk's HALT, one tap with a session of the one allowed tailnet login, writing one owner_command row: `apps/desk/tests/halt.db.test.ts`, `apps/desk/tests/pages.db.test.ts`, `apps/desk/src/api/session.test.ts`; passkey sessions and the widening hold (OD-63): not yet enforced, Step 4h |
| G41 | Paper and live are separate stacks: processes, keys, credentials and databases. | the databases and their roles: `tests/db/cross-binding.test.ts`, `tests/db/role-grants.test.ts`, `tests/tamper/account-binding.test.ts`, `tests/db/migrate-command.test.ts`; processes, configuration and credentials: `packages/runtime/src/config/check.test.ts`, `tests/tamper/database-binding-row.test.ts`, `apps/desk/src/connections.test.ts`, `apps/desk/tests/start.process.test.ts`, `tests/tamper/paper-processes-refuse-every-live-value.test.ts`, `packages/runtime/src/ledger-ready.test.ts`; alpaca-read starts only on keys its paper host accepts: `py/broker_alpaca/tests/test_main.py`; ibkr-read stops when the gateway opens another account, and the gateway runs paper only: `py/broker_ibkr/tests/test_main.py`, `py/broker_ibkr/tests/test_orders_main.py`, `py/broker_ibkr/tests/test_health.py`, `tests/guards/paper-gateway-keeps-order-precautions-and-publishes-no-port.test.ts`; a spool line of the other binding halts either language's sealer: `packages/ledger/tests/cross-language/binding-spool.test.ts`, `py/core/tests/ledger/db/test_binding_db.py`; keys: the generator draws paper keys only, and a ticket verifies only under its own key: `deploy/keys/ticket-keys.test.ts`, `packages/core/src/ticket.test.ts`; the execution ladder caps PAPER at AUTOMATIC and LIVE at DISABLED: `tests/guards/ladder-caps-cap-paper-at-automatic-and-live-at-disabled.test.ts` |
| G42 | The soak is bound to the digests of the soak-frozen components; a merge that changes one starts a new segment. | `tests/guards/significant-change-carries-rollback-and-risk.test.ts`, job `change-class.yml:change-class`; the soak record: not yet enforced, Step 7d |
| G43 | Vendor-licensed bytes live in vendor_blob by hash and can be purged without breaking the chain. | `packages/ledger/tests/tamper/blobs-absent.test.ts`, `packages/ledger/tests/tamper/vendor-blob-checks.test.ts`, `packages/ledger/tests/db/vendor-blob.test.ts`, `packages/ledger/src/verify/verify.test.ts`, `packages/ledger/tests/cross-language/vendor-blob.test.ts`, `py/core/tests/ledger/db/test_vendor_blob_db.py`; a cycle's vendor bytes only by reference, its chain verified with every blob deleted and the replay reporting each as absent, never a match: `tests/tamper/recorded-day-replays-and-verifies-without-blobs.test.ts` |
| G44 | No apps/desk page, server component or layout imports the database client or a repository. | lint `local/desk-pages-import-no-database`, `eslint-rules/rules/desk-pages-import-no-database.test.ts`, `eslint-rules/rules/desk-pages-import-no-database.config.test.ts`, `tests/guards/desk-pages-reach-no-database-client.test.ts`; every view an operation of the view API with its schema, the OpenAPI file generated and drift-checked: `apps/desk/src/openapi.test.ts`, `apps/desk/tests/api.db.test.ts` |
| G45 | The owner's own orders take the same path as the agent's. | every Proposal is sealed with origin rules: `apps/worker/src/queue/jobs/skeleton-cycle.test.ts`, `apps/worker/src/model-slots/model-slots.test.ts`; the owner's orders: not yet enforced, Step 8f2 |
| G46 | No model slot is created above SHADOW. | `tests/guards/no-model-slot-starts-above-shadow.test.ts`, `packages/core/src/model-slots.test.ts`, `apps/worker/src/model-slots/model-slots.test.ts` |
| G47 | A System 1 question takes only text or facts code has already bucketed. | not yet enforced, Step 10b |
| G48 | The Executor and the Validator take no work from a queue. | `tests/guards/order-path-takes-no-queue.test.ts`, `tests/guards/the-validator-imports-no-queue-and-no-quant.test.ts`, `tests/db/queue-privileges.test.ts`, lint `local/single-import-seam`, `eslint-rules/rules/single-import-seam.config.test.ts`; the images: not yet enforced, Step 7b |
| G49 | CI never calls a broker, a data vendor or a model vendor. | `tests/guards/workflows.test.ts`, `tests/setup/network-guard.test.ts`, `tests/py/test_network_guard.py`, `tests/guards/similarity-scan-runs-on-schedule-without-secrets.test.ts`; alpaca-read's tests replay cassettes in process and its probes refuse to run in CI: `py/broker_alpaca/tests/test_service.py`, `py/broker_alpaca/tests/test_probes.py`; ibkr-read's and ibkr-orders' tests replay cassettes in process and their probes refuse to run in CI: `py/broker_ibkr/tests/test_cassette.py`, `py/broker_ibkr/tests/test_orders.py`, `py/broker_ibkr/tests/test_probes.py`; the dev stack has no route out: job `ci.yml:dev-stack` |
| G50 | Pull-request CI wall time is at most 15 minutes at p90, measured weekly. | `tests/guards/wall-time.test.ts`, job `ci-wall-time.yml:wall-time` |
| G51 | A flaky test is quarantined by name with an issue and a 14-day expiry; a money-path test never is. | `tests/guards/quarantine.test.ts`, `tests/guards/quarantine-runners.test.ts` |
| G52 | Development model calls use separate keys with a monthly cap. | `packages/core/src/dev-model-budget.test.ts`; the production budget code: not yet enforced, Step 11a |
