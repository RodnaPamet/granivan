"""The dev stack's replay clock (Step 1a2): the ReplayClock and its source."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from granivan_core.clock import ReplayClock, SteppingClock
from granivan_core.errors import GranivanError
from granivan_core.instant import Instant
from granivan_core.replay_clock import ReplayClockSource, parse_reading

DAY_OPEN = Instant.parse("2026-12-14T14:30:00.000000Z")


def mono() -> SteppingClock:
    return SteppingClock(Instant.parse("2000-01-01T00:00:00.000000Z"), 0)


def test_now_runs_at_the_rate_from_the_last_reading() -> None:
    m = mono()
    clock = ReplayClock(DAY_OPEN, 60, monotonic=m)
    assert clock.now() == DAY_OPEN
    m.advance(1_000_000)  # one real second
    assert clock.now() == DAY_OPEN.plus_micros(60_000_000)


def test_a_new_reading_moves_now_and_a_later_rate_applies_from_it() -> None:
    m = mono()
    clock = ReplayClock(DAY_OPEN, 60, monotonic=m)
    later = DAY_OPEN.plus_micros(3_600_000_000)
    clock.set_reading(later, 1)
    m.advance(2_000_000)
    assert clock.now() == later.plus_micros(2_000_000)


def test_now_never_steps_backwards_after_an_earlier_reading() -> None:
    m = mono()
    clock = ReplayClock(DAY_OPEN, 60, monotonic=m)
    m.advance(1_000_000)
    seen = clock.now()
    clock.set_reading(DAY_OPEN, 60)  # a reading that lags what this process already saw
    assert clock.now() == seen


def test_monotonic_time_is_the_process_own_at_any_rate() -> None:
    m = mono()
    clock = ReplayClock(DAY_OPEN, 60, monotonic=m)
    m.advance(5)
    assert clock.monotonic_ns() == 5000


@pytest.mark.parametrize("rate", [0, -1, True, 1.5])
def test_a_rate_that_is_not_a_whole_number_of_at_least_one_is_refused(rate: object) -> None:
    with pytest.raises(ValueError):
        ReplayClock(DAY_OPEN, rate)  # type: ignore[arg-type]


def test_a_reading_is_exactly_at_day_and_rate() -> None:
    r = parse_reading(b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14","rate":60}')
    assert (r.at, r.day.to_canonical(), r.rate) == (DAY_OPEN, "2026-12-14", 60)


@pytest.mark.parametrize(
    "body",
    [
        b"not json",
        b"[]",
        b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14"}',
        b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14","rate":60,"x":1}',
        b'{"at":"2026-12-14T14:30:00Z","day":"2026-12-14","rate":60}',
        b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14","rate":"60"}',
        b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14","rate":0}',
    ],
)
def test_any_other_answer_is_refused(body: bytes) -> None:
    with pytest.raises(ValueError):
        parse_reading(body)


class _Service:
    """A stand-in replay clock service: answers its current body to GET /v1/now."""

    def __init__(self) -> None:
        self.body = b'{"at":"2026-12-14T14:30:00.000000Z","day":"2026-12-14","rate":60}'
        service = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                status = 200 if self.path == "/v1/now" else 404
                self.send_response(status)
                self.end_headers()
                self.wfile.write(service.body)

            def log_message(self, format: str, *args: object) -> None:
                del format, args

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def service() -> Iterator[_Service]:
    s = _Service()
    yield s
    s.close()


def test_the_source_reads_the_service_and_follows_a_jump(service: _Service) -> None:
    source = ReplayClockSource("127.0.0.1", service.port, poll_interval_ms=20, timeout_ms=2000)
    clock = source.start()
    try:
        assert clock.now().epoch_micros >= DAY_OPEN.epoch_micros
        service.body = b'{"at":"2026-12-14T21:00:00.000000Z","day":"2026-12-14","rate":60}'
        jumped = Instant.parse("2026-12-14T21:00:00.000000Z")
        for _ in range(250):
            if clock.now().epoch_micros >= jumped.epoch_micros:
                break
            threading.Event().wait(0.02)
        assert clock.now().epoch_micros >= jumped.epoch_micros
    finally:
        source.stop()


def test_a_process_that_cannot_read_the_service_does_not_start(service: _Service) -> None:
    port = service.port
    service.close()
    source = ReplayClockSource("127.0.0.1", port, poll_interval_ms=20, timeout_ms=500)
    with pytest.raises(GranivanError) as caught:
        source.start()
    assert caught.value.code == "REPLAY_CLOCK_UNREACHABLE"
