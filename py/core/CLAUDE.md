# py/core

Shared Python: canonical JSON, money types, the ledger client and the egress scanner
(`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands;
§11 holds the full text. This file names the rules that bind this directory. A new rule
that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen, like `packages/core`: a merge that changes this directory starts
  a new soak segment. The change-class path rule classes every change here Significant.
- **G1.** Money is integer minor units; Python uses `decimal.Decimal` with one fixed
  context (`granivan_core.decimals.CONTEXT`) and never a float. Only `decimals.py`
  imports `decimal` (ruff TID251 bans it elsewhere, because operators on Decimal use the
  thread-local context); every rounding is keyword `mode=` and required.
  `tests/py/test_no_float_money.py` refuses `float()` under `py/core/src` and
  `py/broker_*/src`. Canonical JSON, the decimal-string grammar, the money types and the
  display match `packages/core` byte for byte, proved by the shared vectors in
  `evals/canonical/`, `evals/money/` and `evals/display/`.
- **G2.** A `ContractId` has no defaults; `contract_id.notional` is the only way from a
  price to money, and nothing builds a ContractId from an OCC symbol.
- **G3.** No code reads the wall clock; a clock is injected (`clock.py`, the one module
  TID251 allows to read it). `ReplayClock` there and `replay_clock.py` (its reader) give a
  dev-stack service the replayed day (Step 1a2), the twins of `packages/core/src/clock.ts`
  and `packages/runtime/src/replay-clock-source.ts`.
- **G7 (MCP).** `mcp/` speaks the broker contract over stdio and over TCP (`serve_tcp`,
  `TcpTransport`, Step 1a2), one line per message both ways; a TCP server serves one client
  at a time and closes a second unanswered (§3.5). No call is resent. A handler that
  raises `DropConnectionError` closes its connection unanswered, and `first_line_timeout_ms`
  closes one whose first line does not come in time (Step 1b2: ibkr-orders' client gate).
  The one client slot is freed before the served connection's socket closes, so a client
  that has seen the close finds the slot free when it connects again
  (`tests/test_mcp.py`, the slot-freed-before-the-close test).
  A client may carry a token in `initialize`'s `_meta` (`CLIENT_TOKEN_META`, the twin of
  `packages/core/src/mcp/broker-client.ts`).
- **G31, G41 (broker services).** `live_binding.py` holds `LIVE_BINDING_ENABLED = False`,
  the twin of `packages/core/src/live-binding.ts`, defined once
  (`tests/py/test_live_binding_enabled_single_definition.py`); only Step 7d lifts it.
  `broker_services.py` registers every Python broker service per binding (alpaca-read and
  ibkr-read and ibkr-orders today: name, module, secrets) and runs the first steps of its start: the arguments, the name, then the brake,
  before any file is read, with the TypeScript exit table. A new py/broker_* main is
  registered there, or `tests/guards/every-live-process-refuses.test.ts` fails.
  `settings.read_start_secret` is the one reader of a secret's value after `load_settings`.
- **G25.** The ledger client appends; it never edits or deletes a record. It is the twin of
  `packages/ledger` (Step 0d2), and its rules are in
  [packages/ledger/CLAUDE.md](../../packages/ledger/CLAUDE.md): the hash, the spool line, the
  lock file, `prepare_record`'s checks and the verifier change in both languages in one pull
  request. Every generated model is strict at every `int`, `str` and `bool`
  (`tests/test_generated_models_strict.py`), so a payload Zod refuses is refused here too.
- **G28.** The egress scanner (`egress_scan.py`, Step 0f) uses the rule table generated
  from `.secret-patterns` (`generated/secret_patterns.py`, written by
  `npm run secret-patterns:generate`, never by hand); keep the patterns in the subset
  JavaScript and Python `re` both accept. It passes the TypeScript scanner's vectors
  (`evals/egress-scan/vectors.json`). The logger (`log.py`) redacts, scans and drops a line
  that still hits, with the field names of the shared `log-line` schema; a library's
  standard `logging` records go through it too (`StdlibBridge`, `install_stdlib_bridge`),
  never to stderr. Metrics (`metrics.py`, closed names and label values, no label carrying
  an account id, alias or order id) and traces (`trace.py`) are the twins of
  `packages/core/src/observability/`, with a no-op and an in-memory sink and no exporter;
  `tests/test_metrics.py` compares the table with `metrics.ts`. No `print()` in
  application code (ruff `T20`).
- **G33.** Every dependency is pinned exactly.
- **G3 (Step 1c).** `session_table.py` is the twin of packages/core's session-table reader:
  the one interface to sessions, early closes, expiry days and ex-dividend dates, with a
  typed NOT_COVERED, passing the same vectors (`evals/analyzer/session-table.json`). Step
  1g0 adds each expiring root's close, the quarterly flags, the table's version and each
  ex-dividend date's source and retrieval date, in both readers.

## Layout

A src layout (`src/granivan_core/`), tests in `tests/`, strict pyright and ruff from the
root `pyproject.toml`.
