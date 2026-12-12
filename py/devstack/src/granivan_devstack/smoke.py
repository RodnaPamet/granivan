"""The dev stack's smoke test (Step 1a2), run on the stack's internal network.

``python -m granivan_devstack.smoke --day-file <path> --replay-clock <host>:<port>
--broker <host>:<port> [...] --probe <host>:<port> [...] --model <name>=<host>:<port> [...]``

It checks, in order, and stops at the first failure (exit 1, one line naming the check):

1. No egress (G49): a TCP connection to a public address and a lookup of a public name
   both fail from inside the stack's network.
2. Every zone service's readiness probe answers 200; one named with ``--live`` (the
   validator, whose readiness waits for the signing key Step 1d makes) its liveness probe.
3. The replay clock is before the day's session open; the test advances it through the
   open, and each fake broker's own time (it reads the replay clock) follows within the
   poll interval.
4. Each fake broker answers the account and the positions the seed loaded.
5. Each fake model server answers its recorded fixture and refuses a request it has none
   for (404 ``no_fixture``).
"""

from __future__ import annotations

import argparse
import http.client
import json
import socket
import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Final, cast

from granivan_core.canonical_json import canonical_json_text
from granivan_core.instant import Instant
from granivan_core.mcp.broker import BrokerClient
from granivan_core.replay_clock import ReplayClockSource
from granivan_devstack.day import RecordedDay, load_day
from granivan_devstack.seed import connect, host_port

PUBLIC_ADDRESS: Final = ("1.1.1.1", 443)
PUBLIC_NAME: Final = "example.com"
TIMEOUT_S: Final = 5.0
FOLLOW_DEADLINE_S: Final = 15.0
FIXTURE_DIR: Final = Path("deploy/dev/fixtures")


class SmokeFailedError(AssertionError):
    pass


def check(ok: bool, what: str) -> None:
    if not ok:
        raise SmokeFailedError(what)


def no_egress() -> None:
    try:
        socket.create_connection(PUBLIC_ADDRESS, timeout=TIMEOUT_S).close()
    except OSError:
        pass
    else:
        raise SmokeFailedError(f"egress: a TCP connection to {PUBLIC_ADDRESS[0]} opened")
    try:
        socket.getaddrinfo(PUBLIC_NAME, 443)
    except OSError:
        pass
    else:
        # A name may resolve through Docker's embedded DNS; the connection must still fail.
        try:
            socket.create_connection((PUBLIC_NAME, 443), timeout=TIMEOUT_S).close()
        except OSError:
            return
        raise SmokeFailedError(f"egress: a TCP connection to {PUBLIC_NAME} opened")


def http_call(
    host: str, port: int, method: str, path: str, body: object = None
) -> tuple[int, bytes]:
    conn = http.client.HTTPConnection(host, port, timeout=TIMEOUT_S)
    try:
        data = None if body is None else json.dumps(body).encode("utf-8")
        headers = {} if data is None else {"Content-Type": "application/json"}
        conn.request(method, path, body=data, headers=headers)
        res = conn.getresponse()
        return res.status, res.read()
    finally:
        conn.close()


def probes_ready(probes: Sequence[tuple[str, int]], live: Sequence[tuple[str, int]]) -> None:
    for host, port in probes:
        status, _ = http_call(host, port, "GET", "/readyz")
        check(status == 200, f"readiness: {host}:{port}/readyz answered {status}")
    for host, port in live:  # live, not yet ready by design (the validator until Step 1d)
        status, _ = http_call(host, port, "GET", "/livez")
        check(status == 200, f"liveness: {host}:{port}/livez answered {status}")


def wait_until(predicate: Callable[[], bool], deadline_s: float) -> bool:
    stop = threading.Event()
    for _ in range(int(deadline_s / 0.25)):
        if predicate():
            return True
        stop.wait(0.25)
    return predicate()


def _caught_up(client: BrokerClient, target: Instant) -> Callable[[], bool]:
    return lambda: Instant.parse(client.get_account().as_of).epoch_micros >= target.epoch_micros


def through_the_open(
    replay: tuple[str, int], brokers: Sequence[tuple[str, int]], day: RecordedDay
) -> Instant:
    host, port = replay
    source = ReplayClockSource(host, port, poll_interval_ms=1000, timeout_ms=5000)
    before = source.read()
    opens, _ = day.open_and_close()
    check(before.day == day.day, "replay: the clock replays another day than the seed's")
    check(before.at.epoch_micros < opens.epoch_micros, "replay: the clock is already past the open")
    target = opens.plus_micros(60_000_000)
    status, body = http_call(host, port, "POST", "/v1/advance", {"to": target.to_canonical()})
    check(status == 200, f"replay: advance answered {status}")
    landed = Instant.parse(json.loads(body)["at"])
    check(landed.epoch_micros >= target.epoch_micros, "replay: advance did not land")
    for b_host, b_port in brokers:
        client = connect(b_host, b_port)
        try:
            followed = wait_until(_caught_up(client, target), FOLLOW_DEADLINE_S)
            check(followed, f"replay: {b_host}:{b_port} did not follow the jump")
            hours = client.get_market_hours(day.day.to_canonical())
            check(hours.is_open and hours.open == opens.to_canonical(), "replay: market hours")
        finally:
            client.close()
    return target


def reads(brokers: Sequence[tuple[str, int]], day: RecordedDay) -> None:
    account = cast(dict[str, object], day.seed["account"])
    positions = cast(list[dict[str, object]], day.seed["positions"])
    for host, port in brokers:
        client = connect(host, port)
        try:
            got = client.get_account()
            check(got.account_ref == account["account_ref"], f"reads: {host}:{port} account_ref")
            check(got.cash.amount == cast(dict[str, str], account["cash"])["amount"], "reads: cash")
            held = sorted(p.quantity for p in client.get_positions().positions)
            check(held == sorted(str(p["quantity"]) for p in positions), "reads: positions")
        finally:
            client.close()


def models(targets: Sequence[tuple[str, str, int]], fixtures: Path) -> None:
    for name, host, port in targets:
        files = sorted((fixtures / name).glob("*.json"))
        check(files != [], f"models: no fixture for the fake {name}")
        fixture = cast(dict[str, dict[str, object]], json.loads(files[0].read_text("utf-8")))
        req, res = fixture["request"], fixture["response"]
        status, body = http_call(host, port, str(req["method"]), str(req["path"]), req["body"])
        check(status == res["status"], f"models: {name} did not answer its fixture")
        check(
            canonical_json_text(json.loads(body)) == canonical_json_text(res["body"]),
            f"models: {name} answered another body",
        )
        status, body = http_call(host, port, "POST", str(req["path"]), {"no": "fixture"})
        refused = json.loads(body)
        check(
            status == 404 and refused["error"]["type"] == "no_fixture",
            f"models: {name} answered a request it has no fixture for",
        )


def model_target(text: str) -> tuple[str, str, int]:
    name, sep, rest = text.partition("=")
    if sep == "":
        raise argparse.ArgumentTypeError("expected <name>=<host>:<port>")
    host, port = host_port(rest)
    return name, host, port


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_devstack.smoke")
    parser.add_argument("--day-file", required=True, type=Path)
    parser.add_argument("--fixtures", default=FIXTURE_DIR, type=Path)
    parser.add_argument("--replay-clock", required=True, type=host_port)
    parser.add_argument("--broker", required=True, action="append", type=host_port)
    parser.add_argument("--probe", action="append", type=host_port, default=[])
    parser.add_argument("--live", action="append", type=host_port, default=[])
    parser.add_argument("--model", action="append", type=model_target, default=[])
    args = parser.parse_args(argv)
    day = load_day(cast(Path, args.day_file))
    brokers = cast(list[tuple[str, int]], args.broker)
    steps: list[tuple[str, Callable[[], object]]] = [
        ("no egress", no_egress),
        ("readiness", lambda: probes_ready(args.probe, args.live)),
        ("replay through the open", lambda: through_the_open(args.replay_clock, brokers, day)),
        ("account and positions", lambda: reads(brokers, day)),
        ("fake models", lambda: models(args.model, cast(Path, args.fixtures))),
    ]
    for name, step in steps:
        try:
            step()
        except (SmokeFailedError, OSError, ValueError, KeyError) as e:
            sys.stderr.write(f"smoke: FAIL {name}: {e}\n")
            return 1
        sys.stdout.write(f"smoke: ok {name}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
