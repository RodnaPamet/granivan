# py/broker_ibkr

The IBKR read service and order service on ib_async (`docs/roadmap/02-architecture.md`
§10). The root [CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what
enforces each one, the working agreements and the commands; §11 holds the full text.
This file names the rules that bind this directory. A new rule that binds it goes here.

Built so far: ibkr-read-paper (Step 1b0), the broker contract's read tools for the
Validator signer over IB Gateway for the paper username; the gateway's deploy helpers
(`deploy.py`); the cassette format and replay harness; the hand probes. ibkr-orders-paper
(Step 1b2): the order tools for the Executor (`orders.py`, `orders_main.py`), the BAG
builder (`bag.py`) and the client gate (`client_gate.py`).

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G7.** Nothing is re-sent. ibkr-read sends each request once, with its own deadline,
  and a timeout is a failed read (`tests/test_service.py`); it reconnects only at the next
  call, and runs the health check first. ibkr-orders sends one `placeOrder` or
  `cancelOrder` per call and never again: a failure before the first byte is a refusal
  (nothing was sent), after it `BROKER_CALL_FAILED`, whose outcome is unknown; a client
  order id it has sent is `BROKER_CLIENT_ORDER_ID_REUSED` (`tests/test_orders.py`). No
  retrying library, retry decorator or retry setting anywhere in py/broker_*
  (`tests/py/test_python_broker_path_never_retries.py`).
- **G5.** Limit orders only for options; a combination is one order, never leg by leg.
  `bag.build_bag` builds one guaranteed SMART BAG of 2 to 4 legs, ratios reduced by their
  GCD, an explicit action and open or close per leg, `LMT` at one net limit, the client
  order id as `orderRef`; `wire_limit_problem` encodes it as ib_async will and refuses a
  limit or quantity the wire changes, or any order type but a limit (`tests/test_bag.py`).
  The net limit's sign convention is `bag.PRICE_FORM`; ibkr-orders refuses to start on
  paper until `bag.SIGN_FACT` names probe (a)'s fact file.
- **G8.** A status moves only on broker evidence, never on an error code alone.
  ibkr-orders answers a write with the status a read of the open and completed orders
  states, never an order-status event's; an order the read does not show, or an echo that
  is not the order asked for, is an unknown outcome (`tests/test_orders.py`).
- **§6.3.1 (Step 1b2).** In the daily restart window of the configuration every write
  answers `GATEWAY_RESTART_WINDOW` before anything reaches the gateway.
- **G9.** The broker's WhatIf preview decides margin and buying power (Step 5c2). Until
  then the paper order service's preview answers `unsupported` and the Validator applies
  the Phase 1 rule (Step 1d; OD-97).
- **G17, G18, G19.** Every field carries event time and receipt time; an empty result
  that should have data is a failure; every market-data field carries its licence class.
  Every IBKR quote carries `src`, `feed`, `receipt_time` and the class `IBKR`; a delayed
  or frozen quote is a stale record (`ibkr_delayed`, `ibkr_frozen`,
  `ibkr_delayed_frozen`), never priced; the account's own records carry `OWN`.
- **G19, G43 (D39, DT-26).** An IBKR price never enters a tracked file, a log line, the
  decision snapshot, the tape, a model request or an off-site copy. This service holds no
  database role; the Validator (Step 1d) and the Executor (Step 1e) store the raw bytes
  in `vendor_blob`.
- **G28, G29, G41.** Credentials live in one zone; outbound connections go through the
  egress proxy's allowlist; paper and live are separate stacks. The account id is the
  secret `ibkr-account-id-<binding>`, never configuration; `account_ref` is an alias.
  At start and on every reconnect the health check compares the account the gateway
  opens with it, and a different account stops the service (BINDING_MISMATCH).
- **G32, G49.** Third-party suites never run on a host with live credentials; CI never
  calls the broker, so tests replay cassettes and run the fake broker. A cassette
  (`tests/cassettes/`) holds `values: synthetic` and only the fake account names of
  `cassette.FAKE_ACCOUNTS`
  (`tests/py/test_ibkr_cassettes_hold_only_synthetic_values_and_fake_accounts.py`).
- **The hand probes** (`probes/`) run by hand only, by the owner or a session on the
  machine that holds the paper login (OA-31), never in CI (`tests/test_probes.py`). Each
  refuses CI, takes the account id from the secrets directory, stops on any other account,
  never takes a configured role's clientId, and prints only what is safe to paste into a
  fact file. A probe's output is a fact file; a result is never invented. Step 1b2's two
  order probes (`combo_price_sign.py`, `bag_gtc.py`, sharing `_bag_probe.py`) place one
  lot at a time through `bag.build_bag`, only outside the regular session by IBKR's clock,
  priced where the spread cannot fill, and confirm each cancelled by a read.
  `option_lifecycle_events.py` (the owner's ruling of 2026-12-22 on Step 1e2) measures
  whether an assignment, exercise or expiry shows as an execution or a position change;
  its snapshots hold the account's positions and are written outside the repository only.
- **G18, G7 (conIds).** `resolve_contracts` finds a leg's IBKR conId by its OCC symbol
  (IBKR's `localSymbol`), never by a float strike, and holds IBKR's one answer to the
  requested terms; no answer, two, or other terms is a failed read, never a guess
  (`tests/test_service.py`). It was added on the owner's ruling of 2026-12-22 on Step 1d.
- **§3.5.** ibkr-read's one client is the Validator signer, and no model tool reaches it
  (`tests/guards/ibkr-read-clients-are-declared.test.ts`). ibkr-orders' one client is the
  Executor (`tests/guards/ibkr-orders-clients-are-declared.test.ts`): the first message
  must be `initialize` carrying the client token `ibkr-orders-client-token-<binding>`,
  held by this service and the Executor only
  (`tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts`); any
  other connection, and a second one, is dropped unanswered and logged
  (`tests/test_client_gate.py`). Its tool table is default-deny (`orders.ORDER_TOOLS`): a
  handler outside it stops the start.
- **§6.4.1 (the master client).** On paper ibkr-orders' clientId is the gateway's master
  API client id, so its order and execution reads show every clientId's orders; a paper
  configuration whose `client_ids.master` is not `client_ids.orders` is refused
  (`tests/test_main.py`, `tests/test_orders_main.py`; the owner's ruling of 2026-12-22).
  ibkr-orders serves `get_account` for the reconciler; it serves no `get_activities`,
  because IBKR's API has no activity feed and an activity is never inferred (G8). Until
  `option_lifecycle_events.py` records a fact, the reconciler holds such a change as a
  break.
- **MH-12.** The gateway's username is never logged in to Client Portal or a second
  trading application while the gateway runs.
