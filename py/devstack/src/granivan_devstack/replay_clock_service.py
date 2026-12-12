"""The dev stack's replay clock service (Step 1a2, G3).

``python -m granivan_devstack.replay_clock_service --day-file <path> --listen <host>:<port>``

It replays one recorded day at the day file's rate (60 times real speed for the committed
days), starting at the file's ``start``. Every service of the stack reads its time from
here through its injected clock (granivan_core.replay_clock, and
packages/runtime/src/replay-clock-source.ts):

- ``GET /v1/now`` answers ``{"at": <instant>, "day": <date>, "rate": <n>}``.
- ``POST /v1/advance`` with ``{"to": <instant>}`` jumps the replayed day forward to that
  instant (the smoke test advances through the session open). A jump backwards is refused
  (409): a clock that every service reads never steps back.

This module is the clock: it is the one service of the stack that reads the process's own
monotonic clock to run the replay (tests/guards/processes-take-the-clock-from-the-start-
sequence.test.ts). Postgres keeps its own clock; the rules that read it run in real time.
"""

from __future__ import annotations

import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Final, cast

from granivan_core.canonical_json import canonical_json_text
from granivan_core.clock import SYSTEM_CLOCK, Clock
from granivan_core.instant import CalendarDate, Instant, TimeError
from granivan_devstack.day import load_day

MAX_BODY: Final = 4096


class Replay:
    """The replayed day: an anchor (replayed instant, monotonic reading) and a rate."""

    def __init__(self, day: CalendarDate, start: Instant, rate: int, *, clock: Clock) -> None:
        self.day = day
        self.rate = rate
        self._clock = clock
        self._lock = threading.Lock()
        self._at = start
        self._mono = clock.monotonic_ns()

    def now(self) -> Instant:
        with self._lock:
            return self._now()

    def _now(self) -> Instant:
        elapsed_ns = self._clock.monotonic_ns() - self._mono
        return self._at.plus_micros(elapsed_ns * self.rate // 1000)

    def advance_to(self, to: Instant) -> Instant:
        """Jump forward to ``to``; ValueError if it is before now."""
        with self._lock:
            now = self._now()
            if to.epoch_micros < now.epoch_micros:
                raise ValueError("the replay clock never steps backwards")
            self._at = to
            self._mono = self._clock.monotonic_ns()
            return to

    def reading(self) -> str:
        at = self.now()
        return canonical_json_text(
            {"at": at.to_canonical(), "day": self.day.to_canonical(), "rate": self.rate}
        )


def handler_for(replay: Replay) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _answer(self, status: int, body: str) -> None:
            data = body.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            if self.path != "/v1/now":
                return self._answer(404, '{"error":"not found"}')
            self._answer(200, replay.reading())

        def do_POST(self) -> None:
            if self.path != "/v1/advance":
                return self._answer(404, '{"error":"not found"}')
            length = int(self.headers.get("Content-Length") or "0")
            if length < 1 or length > MAX_BODY:
                return self._answer(400, '{"error":"a body of 1 to 4096 bytes"}')
            try:
                doc = cast(object, json.loads(self.rfile.read(length)))
                if not isinstance(doc, dict) or list(cast(dict[str, object], doc)) != ["to"]:
                    raise ValueError("the body is {to}")
                to = Instant.parse(cast(dict[str, object], doc)["to"])
            except (ValueError, TimeError):
                return self._answer(400, '{"error":"the body is {\\"to\\": <instant>}"}')
            try:
                replay.advance_to(to)
            except ValueError:
                return self._answer(409, '{"error":"the replay clock never steps backwards"}')
            self._answer(200, replay.reading())

        def log_message(self, format: str, *args: object) -> None:
            del format, args  # no access log: nothing here is worth a line

    return Handler


def serve(replay: Replay, host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), handler_for(replay))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_devstack.replay_clock_service")
    parser.add_argument("--day-file", required=True, type=Path)
    parser.add_argument("--listen", required=True)
    args = parser.parse_args(argv)
    host, _, port = cast(str, args.listen).rpartition(":")
    day = load_day(cast(Path, args.day_file))
    replay = Replay(day.day, day.start, day.rate, clock=SYSTEM_CLOCK)
    serve(replay, host, int(port)).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
