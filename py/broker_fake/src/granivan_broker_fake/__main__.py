"""``python -m granivan_broker_fake --personality alpaca|ibkr [--control] [--start <instant>]``.

Serves the fake broker over stdio: one JSON-RPC message per line on stdin and stdout,
nothing else on stdout. ``--control`` adds the ``fake/*`` methods (faults, seed, clock,
state, events); without it they answer -32601. ``--start`` sets the instant the fake's
clock starts at (default granivan_broker_fake.broker.DEFAULT_START); the clock moves only by
``fake/advance_clock`` (G3). A test starts it through tests/py/guarded_main.py so the
network guard runs in the child too (G49).
"""

from __future__ import annotations

import argparse
import sys

from granivan_broker_fake.broker import DEFAULT_START, FakeBroker
from granivan_broker_fake.clock import ManualClock
from granivan_core.instant import Instant
from granivan_core.mcp.transport import serve_stdio


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_broker_fake")
    parser.add_argument("--personality", choices=["alpaca", "ibkr"], required=True)
    parser.add_argument("--control", action="store_true")
    parser.add_argument("--start", default=DEFAULT_START)
    args = parser.parse_args(argv)
    personality = "alpaca" if args.personality == "alpaca" else "ibkr"
    clock = ManualClock(Instant.parse(args.start))
    fake = FakeBroker(personality, clock=clock, control=bool(args.control))
    serve_stdio(fake.handle_line, sys.stdin.buffer, sys.stdout.buffer)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
