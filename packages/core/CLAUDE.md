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
  file `local/no-wall-clock` allows). `ReplayClock` there is the dev stack's replayed day
  (Step 1a2): `now()` runs at the replay rate from its last reading and never steps back;
  `monotonicNs()` stays the process's own. `src/clock.ts` and `src/instant.ts` import no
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

## The broker contract (Step 1a)

- **One contract for every broker.** `schemas/broker-contract.ts` holds the tool inputs and
  outputs, `schemas/broker-tools.ts` the classification table (read or write, input and
  output schema). The pipeline builds each tool's MCP definition and pins it by its content
  id (`granivan.broker-tool/1`) in `schemas/generated/broker-tools.json`, APPROVED, with the
  same bytes in py/core's generated package; `schemas:check` fails a stale pin. A changed
  definition is a changed pin, reviewed in the diff.
- **Limit orders only (G5, OD-58).** `order_type` is the literal `LIMIT`, every object is
  strict, and no schema has a stop, trigger or trailing field
  (`schemas/broker-contract.test.ts` walks every emitted schema). A price, money or
  quantity is a decimal string with its currency (G1).
- **The client gate.** `src/mcp/broker-client.ts` is the one way TypeScript calls a broker
  service. It refuses to start on a tool the table does not name
  (`BROKER_TOOL_UNCLASSIFIED`) or on a definition that differs from its APPROVED pin, a
  `readOnlyHint` flip included (`BROKER_TOOL_DRIFT`). A tool is a read only when its
  `readOnlyHint` is literally `true`. A call is validated before sending and after
  answering, and never retried (G7). Its Python twin is `granivan_core.mcp`.
- **Transports.** stdio (`src/mcp/json-rpc.ts`) and TCP (`src/mcp/tcp.ts`, Step 1a2), the
  same line framing. A TCP server serves one client at a time and closes a second one
  unanswered (§3.5); a connection that fails is `BROKER_CALL_FAILED` and is not reopened
  here.
- **Adding a tool** is a row of the table, its schemas, `npm run schemas:generate`, and the
  contract suite (`granivan_core.testing.broker_contract`) run against every broker service.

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

## The Observer's and the Analyzer's objects (Step 1c)

- **Schemas.** `schemas/snapshot.ts` (the reconciled body, the session-table document,
  Snapshot v0) and `schemas/analyzer.ts` (the skeleton parameters, candidates, the
  candidate set, the rules choice, py/quant's bodies, the Proposal). A nullable is a scalar
  (UI-25): a nullable code is a pattern string, never a nullable enum.
- **Content ids** (`src/analyzer-ids.ts`): `granivan.snapshot/1`, `granivan.candidate/1`
  (the strategy version and each leg's contract with its broker aliases emptied, its ratio
  and side; never the snapshot id), `granivan.candidate-set/1`,
  `granivan.strategy-parameters/1`, `granivan.strategy-version/1`,
  `granivan.session-table/1`. Vectors shared with py/core and py/quant: `evals/analyzer/`.
- **The session-table reader** (`src/session-table.ts`, twin `granivan_core.session_table`)
  is the one interface to sessions, early closes, option closes, expiry days and
  ex-dividend dates, with a typed NOT_COVERED. Step 1g0 fills it from py/quant's generated
  table (`py/quant/calendar/session-table.json`, versioned and hashed): each row also gives
  each expiring root's close and the quarterly and post-quarterly flags, and every
  ex-dividend date its source and retrieval date. No session time is computed elsewhere
  (G3; `tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts`).
- **Spread risk** (`src/spread-risk.ts`, G15): maximum loss is (width − credit) ×
  multiplier × quantity through `notional()`; the profit-take is rounded DOWN to the tick.
- **Model slots** (`src/model-slots.ts`, G46): §6's ten slots, each at OFF; `createSlot`
  refuses one above SHADOW (MODEL_SLOT_ABOVE_SHADOW).

## The Validator's objects (Step 1d)

- **Schemas** (`schemas/validator.ts`): VenueQuote (class `IBKR`, its bytes only in
  `vendor_blob_ibkr`), CheckResult (PASS, FAIL or UNTESTABLE with `blocked_by`), Verdict
  (every check of `VALIDATOR_CHECK_CODES` in order, `refusal_codes` every FAIL), TicketBody
  and SignedTicket. Ledger types `validator.verdict` and `validator.ticket`.
- **The Recorder's records** (`schemas/recorder.ts`, Step 1f): CycleRecord
  (`recorder.cycle`, its outcome, refusal code and stage, every input a replay needs by
  hash or inline), ValidatorInputs (`validator.inputs`), JournalEventRecord,
  TicketRefusalRecord and FillRecord (`executor.journal-event`, `executor.ticket-refusal`,
  `executor.fill`). `SessionTableReader.document` is the table's document, stored as a
  PUBLIC blob by the cycle record.
- **The ticket** (`src/ticket.ts`): `ticketId` is the content id of the body under
  `granivan.ticket/1`; `signTicket` signs its 32 bytes with Ed25519; `verifyTicket` never
  throws and answers SCHEMA, ID_MISMATCH or SIGNATURE. Every leg's ContractId (its
  multiplier), side, ratio and position intent are in the body.
- **Key files** (`src/ed25519-pem.ts`): PKCS#8 and SPKI PEM to raw keys and back; a file
  that is not one key of its kind is TICKET_KEY_INVALID, naming no byte.
  `generateKeyPairPem` serves the one-off generator (`deploy/keys/ticket-keys.ts`) and
  tests' throwaway keys; no key is committed.
- **Trading state** (`src/trading-state.ts`): no held trigger reads ACTIVE, else the
  highest held (`HALT` sets HALTED, any other REDUCING), and a failed read reads HALTED
  (§5.3); the signer passes a truncated read as a failed one.

## The Executor's objects (Step 1e)

- **Schemas** (`schemas/executor.ts`): ExitIntent (§4.7; closing legs, EXIT_LADDER or
  FLATTEN, origin rules, reconciler or owner), ExecutorOrderRecord (the order as about to
  be sent, sealed as `executor.order` v1 with SEND_ATTEMPTED, or spooled for an exit while
  the ledger is unwritable; its VenueQuote named by hash in payload_refs), HardCapsBody and
  SignedHardCaps.
- **Hard caps** (`src/hard-caps.ts`): `hardCapsId` is the body's content id under
  `granivan.hard-caps/1`; `signHardCaps` signs it with Ed25519 (the ticket's suite);
  `verifyHardCaps` never throws (SCHEMA or SIGNATURE). `exitIntentHash` is the ExitIntent's
  content id under `granivan.exit-intent/1`. The host console signs (`apps/console`); the
  Executor verifies with `hard-caps-public-key-<binding>` (`SecretKind`
  `hard-caps-public-key`, checked-if-present: absent, every entry is refused).
- **The profit-take** (`src/profit-take.ts`, Step 1e2): `profitTakeExitIntent` is the one
  function that builds it, for the Reconciler's repair and for Step 1g2's exit rules: every
  entry leg reversed and CLOSE, the reconciled open quantity, a DEBIT of the entry's average
  credit × `profit_take_fraction` rounded DOWN to `profit_take_tick` (MK-7,
  `profitTakeLimit`), the parameter file's time in force, price policy PROFIT_TAKE with its
  own `limit` (the schema allows a limit with that policy and only with it). A debit entry,
  a credit that rounds to zero or a non-whole quantity is ARITHMETIC_MISMATCH, never a zero
  price. `PROFIT_TAKE_FACTS` names Step 1b2's two fact files; both are null until their
  probes run, and while either is null no profit-take is sent.
- **The code exit** (`src/exit-intent.ts`, Step 1g2): `closingExitIntent` is the one
  function that builds the ExitIntent of a rule that closes a structure (TIME, EXPIRY_RULE,
  LOSS): every open leg reversed and CLOSE, ratios kept, the reconciled open quantity,
  EXIT_LADDER at DAY, origin `rules`, no owner command. No leg or a quantity that is not a
  whole positive number is ARITHMETIC_MISMATCH.
- **Trading state as a table** (`src/trading-state.ts`, Step 1g): `STATE_ALLOWS` is §5.4,
  read through `allows(state, action)`; `TRIGGER_CATALOG` names every hold code, its scope
  and what clears it.
- **The execution ladder** (`src/execution-ladder.ts`, Step 1g): `LADDER_CAPS` (PAPER
  AUTOMATIC, LIVE DISABLED; frozen), `readLadder` (an unknown or unverified row, another
  stack or a rung above the cap reads lower, never higher) and `decideLadderMove` (widen
  one rung after the dwell, narrow at once).
- **Owner commands** (`src/owner-command.ts`, Step 1g): LIFT, UNFREEZE, LADDER_MOVE and
  ADOPT_POSITION, signed with Ed25519 over the content id `granivan.owner-command/1`;
  `verifyOwnerCommand` never throws (SCHEMA or SIGNATURE). HALT is never signed.
