# py/broker_fake

The fake broker MCP server used by tests and drills (`docs/roadmap/02-architecture.md` §10,
Step 1a): one stateful server with two personalities, `alpaca` and `ibkr`, serving the
broker contract through `granivan_core.mcp`. Test-only: no production process starts it,
and it holds no credential. The root [CLAUDE.md](../../CLAUDE.md) holds the index of every
G rule, what enforces each one, the working agreements and the commands; §11 holds the
full text. This file names the rules that bind this directory. A new rule that binds it
goes here.

## Rules that bind this directory

- **G42.** Soak-frozen by the change-class path rule `py/broker_*`
  (`scripts/ci/lib/change-class.ts`): every change here is Significant, because the
  contract suite every broker service passes runs against this server.
- **G51.** Money path (`py/broker_*`): a flaky test here is never quarantined; it is
  fixed first.
- **G5.** Limit orders only; a combination is one order. The contract's generated models
  are the single source of that rule (`order_type` is the literal `LIMIT`, every object is
  strict); the fake adds no order type and never legs a spread unless a test switches on
  the `leg_fill_delay` fault.
- **G8.** A status moves only on an event the fake produced (a fill, a cancel, a replace,
  a fault), never by inference. An execution's `commission` is null: the fake states no
  commission, and a null is never read as zero (Step 1b2).
- **G3.** No wall clock: the fake's clock (`clock.py`) starts at a fixed instant and moves
  only by `fake/advance_clock`. On the dev stack (`--replay-clock`, Step 1a2) its clock is
  the replay clock instead, and `fake/advance_clock` is refused.
- **G1.** No float: quantities and prices are decimal strings and `Dec`
  (`tests/py/test_no_float_money.py` scans `py/broker_*/src`).
- **G49.** Tests never open a socket off loopback: in process the fake is a line handler; as
  a process it is started through `tests/py/guarded_main.py` and spoken to over stdio, or
  over TCP on loopback (`--listen`, Step 1a2), one client at a time (§3.5). A test asks for
  `127.0.0.1:0` and reads the port the fake bound from its first stdout line,
  `fake_broker.listening` (Step 1h): a port the parent picks can be taken by another Jest
  worker's child before the fake binds it.

## Personalities

Every market-data record carries its personality's tags (`MARKET_DATA_TAGS`, Step 1b):
Alpaca's are `ALPACA_MSA`, quality `indicative` and plumbing-only (AL-25, DV-13), IBKR's
`IBKR`, `ok` and not plumbing-only; a seed may override them, and the receipt time is
stamped when the fake answers.

They differ only where a fact row says the brokers differ, and each difference in
`broker.py` names its fact id: Alpaca's preview is `UNSUPPORTED` (AL-7, OD-14), IBKR's states
margin and commission (IB-15, IB-36); IBKR replaces in place (IB-17), Alpaca answers a new
order (an assumption with no fact row; Step 1H-review probes an `mleg` replace in place); Alpaca's assignment code is `OPASN` (AL-16) and its
auto-liquidation source `alpaca::auto_liquidate` (AL-11). A new difference needs its fact.
The `assignment` fault's `activity_after_seconds` (Step 1e2) posts the activity after the
position has changed, as AL-16 reports on Alpaca paper; the activity states when the
assignment happened.

## Layout

`src/granivan_broker_fake/`: `broker.py` (state, tools, control methods), `faults.py` (the
fault table), `harness.py` (the contract suite's harness), `__main__.py`
(`python -m granivan_broker_fake --personality alpaca|ibkr [--control] [--listen <host>:<port>]
[--replay-clock <host>:<port>]`). The suites
themselves live in `py/core/src/granivan_core/testing/` so the real services reuse them.
