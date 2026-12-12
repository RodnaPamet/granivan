"""``python -m granivan_broker_fake --personality alpaca|ibkr [--control] [--start <instant>]
[--listen <host>:<port>] [--replay-clock <host>:<port>]``.

Serves the fake broker over stdio: one JSON-RPC message per line on stdin and stdout,
nothing else on stdout. With ``--listen`` it serves the same lines over TCP instead, one
client at a time (the dev stack, Step 1a2). With ``--replay-clock`` its clock is the dev
stack's replay clock (granivan_core.replay_clock), and ``fake/advance_clock`` is refused.
``--control`` adds the ``fake/*`` methods (faults, seed, clock, state, events); without it
they answer -32601. ``--start`` sets the instant the fake's clock starts at (default
granivan_broker_fake.broker.DEFAULT_START); that clock moves only by ``fake/advance_clock``
(G3). A test starts it through tests/py/guarded_main.py so the
network guard runs in the child too (G49).
"""

from __future__ import annotations

import argparse
import sys

from granivan_broker_fake.broker import DEFAULT_START, FakeBroker
from granivan_broker_fake.clock import ManualClock
from granivan_core.clock import Clock
from granivan_core.instant import Instant
from granivan_core.mcp.transport import serve_stdio, serve_tcp
from granivan_core.replay_clock import ReplayClockSource

REPLAY_POLL_INTERVAL_MS = 1000
REPLAY_TIMEOUT_MS = 2000


def _host_port(text: str) -> tuple[str, int]:
    host, sep, port = text.rpartition(":")
    if sep == "" or host == "" or not port.isdigit() or not 0 <= int(port) <= 65535:
        raise argparse.ArgumentTypeError("expected <host>:<port>")
    return host, int(port)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_broker_fake")
    parser.add_argument("--personality", choices=["alpaca", "ibkr"], required=True)
    parser.add_argument("--control", action="store_true")
    parser.add_argument("--start", default=DEFAULT_START)
    parser.add_argument("--listen", type=_host_port, default=None)
    parser.add_argument("--replay-clock", type=_host_port, default=None)
    args = parser.parse_args(argv)
    personality = "alpaca" if args.personality == "alpaca" else "ibkr"
    clock: Clock
    if args.replay_clock is None:
        clock = ManualClock(Instant.parse(args.start))
    else:
        host, port = args.replay_clock
        source = ReplayClockSource(
            host, port, poll_interval_ms=REPLAY_POLL_INTERVAL_MS, timeout_ms=REPLAY_TIMEOUT_MS
        )
        clock = source.start()
    fake = FakeBroker(personality, clock=clock, control=bool(args.control))
    if args.listen is None:
        serve_stdio(fake.handle_line, sys.stdin.buffer, sys.stdout.buffer)
    else:
        host, port = args.listen
        serve_tcp(fake.handle_line, host, port, on_session=fake.server.new_session)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
