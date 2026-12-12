"""The client of the dev stack's replay clock service (Step 1a2); twin of
packages/runtime/src/replay-clock-source.ts.

The service answers ``GET /v1/now`` with one canonical JSON object::

    {"at": "<instant>", "day": "<calendar date>", "rate": <whole number>}

``at`` is the replayed instant when the answer was made, ``rate`` how many replayed seconds
pass in one real second. A ``ReplayClockSource`` reads it once at start (a process that
cannot read it does not start: ``REPLAY_CLOCK_UNREACHABLE``) and then every
``poll_interval_ms`` from a daemon thread, each reading handed to a ``ReplayClock``
(granivan_core.clock). A poll that fails is counted and the next one runs on schedule; it
is a fresh reading, never a retried call. The service lives on the dev stack's internal
network only; nothing here runs in paper or live (the key that turns it on is dev-only).
"""

from __future__ import annotations

import http.client
import json
import threading
from dataclasses import dataclass
from typing import Final, cast

from granivan_core.clock import ReplayClock
from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant, TimeError

NOW_PATH: Final = "/v1/now"


@dataclass(frozen=True)
class ReplayReading:
    at: Instant
    day: CalendarDate
    rate: int


def parse_reading(body: bytes) -> ReplayReading:
    """One ``/v1/now`` answer; ValueError on anything else."""
    try:
        doc = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ValueError("the replay clock answer is not JSON") from e
    if not isinstance(doc, dict):
        raise ValueError("the replay clock answer is not an object")
    fields = cast(dict[str, object], doc)
    if sorted(fields) != ["at", "day", "rate"]:
        raise ValueError("the replay clock answer has the wrong keys")
    rate = fields["rate"]
    if type(rate) is not int or rate < 1:
        raise ValueError("the replay rate is not a whole number of at least 1")
    try:
        return ReplayReading(Instant.parse(fields["at"]), CalendarDate.parse(fields["day"]), rate)
    except TimeError as e:
        raise ValueError("the replay clock answer holds a bad instant or date") from e


class ReplayClockSource:
    """Reads the replay clock service into a ReplayClock."""

    def __init__(self, host: str, port: int, *, poll_interval_ms: int, timeout_ms: int) -> None:
        self.host = host
        self.port = port
        self.poll_interval_ms = poll_interval_ms
        self.timeout_ms = timeout_ms
        self.failed_polls = 0
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def read(self) -> ReplayReading:
        conn = http.client.HTTPConnection(self.host, self.port, timeout=self.timeout_ms / 1000)
        try:
            conn.request("GET", NOW_PATH)
            response = conn.getresponse()
            body = response.read(4096)
            if response.status != 200:
                raise ValueError(f"the replay clock answered {response.status}")
            return parse_reading(body)
        finally:
            conn.close()

    def start(self) -> ReplayClock:
        """Read once (or refuse), then keep the returned clock current until ``stop``."""
        try:
            first = self.read()
        except (OSError, ValueError) as e:
            raise GranivanError(
                "REPLAY_CLOCK_UNREACHABLE", f"no reading from {self.host}:{self.port}"
            ) from e
        clock = ReplayClock(first.at, first.rate)
        self._thread = threading.Thread(target=self._poll, args=(clock,), daemon=True)
        self._thread.start()
        return clock

    def _poll(self, clock: ReplayClock) -> None:
        while not self._stop.wait(self.poll_interval_ms / 1000):
            try:
                reading = self.read()
            except (OSError, ValueError):
                self.failed_polls += 1
                continue
            clock.set_reading(reading.at, reading.rate)

    def stop(self) -> None:
        self._stop.set()
