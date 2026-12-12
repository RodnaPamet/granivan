"""Load one recorded day into the dev stack's fake brokers (Step 1a2).

``python -m granivan_devstack.seed --day-file <path> --broker <host>:<port> [--broker ...]``

For each broker: connect over TCP, pass the start gate (every tool pinned and APPROVED),
send the day's seed (account, positions, chain slices, quotes, calendar) through the
fake's ``fake/seed`` control method, then read the account back to check it took. A
broker that refuses fails the command; nothing is retried (G7). ``make dev-seed`` runs it.
"""

from __future__ import annotations

import argparse
import sys
import threading
from collections.abc import Sequence
from pathlib import Path
from typing import Final, cast

from granivan_core.mcp.broker import BrokerClient
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.transport import TcpTransport, TransportClosedError
from granivan_devstack.day import RecordedDay, load_day

TIMEOUT_MS: Final = 10_000
CONNECT_DEADLINE_S: Final = 30.0


def host_port(text: str) -> tuple[str, int]:
    host, sep, port = text.rpartition(":")
    if sep == "" or host == "" or not port.isdigit() or not 0 < int(port) <= 65535:
        raise argparse.ArgumentTypeError("expected <host>:<port>")
    return host, int(port)


def open_transport(host: str, port: int, deadline_s: float = CONNECT_DEADLINE_S) -> TcpTransport:
    """Connect, waiting up to ``deadline_s`` for the fake to listen. Only the connection is
    waited for; a call is never resent (G7)."""
    wait = threading.Event()
    for _ in range(int(deadline_s / 0.5)):
        try:
            return TcpTransport(host, port, connect_timeout_ms=TIMEOUT_MS)
        except TransportClosedError:
            wait.wait(0.5)
    return TcpTransport(host, port, connect_timeout_ms=TIMEOUT_MS)


def connect(host: str, port: int) -> BrokerClient:
    transport = open_transport(host, port)
    return BrokerClient(
        transport,
        client_name="granivan-devstack-seed",
        timeout_ms=TIMEOUT_MS,
        extension_prefixes=("fake/",),
    ).start()


def seed_broker(host: str, port: int, day: RecordedDay) -> str:
    """Seed one fake broker; its account_ref after the seed."""
    client = connect(host, port)
    try:
        client.mcp.extension_request("fake/seed", day.seed)
        account = client.get_account()
        expected = cast(dict[str, object], day.seed["account"]).get("account_ref")
        if expected is not None and account.account_ref != expected:
            raise BrokerContractError("BROKER_RESPONSE_INVALID", "the seed did not take")
        return account.account_ref
    finally:
        client.close()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_devstack.seed")
    parser.add_argument("--day-file", required=True, type=Path)
    parser.add_argument("--broker", required=True, action="append", type=host_port)
    args = parser.parse_args(argv)
    day = load_day(cast(Path, args.day_file))
    for host, port in cast(list[tuple[str, int]], args.broker):
        try:
            ref = seed_broker(host, port, day)
        except (BrokerContractError, TransportClosedError) as e:
            sys.stderr.write(f"seed: {host}:{port} refused: {type(e).__name__}\n")
            return 1
        sys.stdout.write(f"seed: {host}:{port} seeded {day.day.to_canonical()} ({ref})\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
