"""The injected clock (G3)."""

from __future__ import annotations

from granivan_core.clock import SYSTEM_CLOCK, FixedClock, SteppingClock
from granivan_core.instant import Instant

T0 = Instant.parse("2026-12-09T15:00:00.000000Z")


def test_fixed_clock() -> None:
    c = FixedClock(T0, 42)
    assert (c.now(), c.now(), c.monotonic_ns()) == (T0, T0, 42)


def test_stepping_clock() -> None:
    c = SteppingClock(T0, 1_000_000)
    assert str(c.now()) == "2026-12-09T15:00:00.000000Z"
    assert str(c.now()) == "2026-12-09T15:00:01.000000Z"
    assert c.monotonic_ns() == 2_000_000_000
    c.advance(500_000)
    assert str(c.now()) == "2026-12-09T15:00:03.500000Z"


def test_system_clock_reads_a_later_utc_instant() -> None:
    assert SYSTEM_CLOCK.now().compare(T0) == 1
    a = SYSTEM_CLOCK.monotonic_ns()
    assert SYSTEM_CLOCK.monotonic_ns() >= a
