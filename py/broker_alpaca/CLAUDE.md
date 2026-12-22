# py/broker_alpaca

The Alpaca read service and order service on alpaca-py
(`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md) holds the
index of every G rule, what enforces each one, the working agreements and the commands;
§11 holds the full text. This file names the rules that bind this directory. A new rule
that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G7.** alpaca-read (Step 1b) never sends a request twice. alpaca-py is pinned exactly
  (0.45.0); its `RESTClient` reads `retry_attempts=0` as "not given" and keeps 3, so
  `rest.AlpacaRest` sets `_retry` to 0 and `_retry_codes` to none after the library's
  constructor, and `http.GuardedSession` refuses the same request twice inside one call
  (`tests/test_service.py` proves the library as pinned would resend a 429). Never use
  alpaca-py's `TradingClient` or the data clients: they take no `retry_attempts`. Over
  every py/broker_* the guard `tests/py/test_python_broker_path_never_retries.py`
  (Step 1b2) refuses a retrying library, a retry decorator and a retry setting other
  than 0 or none. Since OD-98 the Phase 1 service
  here reads market data only; the Alpaca order service is Phase 17's (OD-97).
- **G5.** Limit orders only for options; a combination is one order, never leg by leg.
- **G8.** A status moves only on broker evidence, never on an error code alone.
- **G17, G18, G19.** Every market-data record carries `src`, `feed`, `licence`
  (`ALPACA_MSA`), `quality` (`indicative`, or `unavailable` for a contract Alpaca had no
  quote for; never `ok`, DV-13), `plumbing_only=true`, its event time and its receipt time.
  A timeout, a refusal or a body out of shape is BROKER_CALL_FAILED, never an empty answer;
  an empty list only when Alpaca answered one. Prices come through `exact_json` as their
  own text: no float between the wire and the contract (G1).
- **G28, G29, G41.** Credentials live in one zone; outbound connections go through the
  egress proxy's allowlist; paper and live are separate stacks. `endpoints.ENDPOINTS` is
  the service's whole reach (five GETs on `data.alpaca.markets` and
  `paper-api.alpaca.markets`), equal to its block in `deploy/egress/venue.yaml`; no order,
  position, account-history or activity endpoint and no live host is reachable
  (`tests/py/test_alpaca_read_reaches_only_market_data_and_the_account.py`). The start runs
  `granivan_core.broker_services.begin_start` (the live brake, G31) before any file, then
  reads the account once on the paper host and refuses keys it does not accept. Its MCP
  clients are declared in `tests/guards/alpaca-read-clients-are-declared.test.ts`: the
  worker's Observer and market-hours reads, no model tool.
- **G32, G49.** Third-party suites never run on a host with live credentials; CI never
  calls the broker, so tests replay cassettes (`tests/cassettes/`, synthetic, read by
  `granivan_broker_alpaca.testing`) in process and use the fake broker. The probes under
  `probes/` run by hand only: they refuse when `CI` is set, read the key pair from the
  secrets directory, refuse a non-paper account and print no key, account number or quote
  value.

## Layout

`src/granivan_broker_alpaca/`: `endpoints.py` (the reach), `http.py` (GuardedSession),
`rest.py` (AlpacaRest), `exact_json.py`, `contract_specs.py` (the contract terms Alpaca's
symbols do not carry; SPY only), `service.py` (the three tools and the account check),
`settings.py`, `main.py` and `__main__.py` (`python -m granivan_broker_alpaca --process
alpaca-read-<binding> --config <path> [--dev]`), `testing.py` (cassettes and the contract
suite's harness). `probes/`: the hand probes of Step 1b item 7.
