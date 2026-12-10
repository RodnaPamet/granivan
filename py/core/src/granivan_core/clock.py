"""The injected clock (Step 0b2, G3); twin of packages/core/src/clock.ts.

This is the one module allowed to read the wall clock: ruff's TID251 bans time.time,
datetime.now and the rest everywhere else (pyproject.toml). Ticket and lease times read
the database clock in later steps; this is only the type and the process clock.
"""

from __future__ import annotations

import time
from typing import Final, Protocol

from granivan_core.instant import Instant


class Clock(Protocol):
    def now(self) -> Instant:
        """A UTC instant."""
        ...

    def monotonic_ns(self) -> int:
        """For durations and budgets only; never stored or compared across processes."""
        ...


class _SystemClock:
    def now(self) -> Instant:
        return Instant.from_epoch_micros(time.time_ns() // 1000)

    def monotonic_ns(self) -> int:
        return time.monotonic_ns()


SYSTEM_CLOCK: Final[Clock] = _SystemClock()


class FixedClock:
    """Always reads ``at``."""

    def __init__(self, at: Instant, monotonic_ns: int = 0) -> None:
        self._at = at
        self._monotonic_ns = monotonic_ns

    def now(self) -> Instant:
        return self._at

    def monotonic_ns(self) -> int:
        return self._monotonic_ns


class SteppingClock:
    """One counter t (µs): now() is start + t, monotonic_ns() is t x 1000; each read
    returns the current value, then adds the step. advance(d) adds d without a read."""

    def __init__(self, start: Instant, step_micros: int) -> None:
        if step_micros < 0:
            raise ValueError("a SteppingClock never steps backwards")
        self._start = start
        self._step = step_micros
        self._t = 0

    def now(self) -> Instant:
        at = self._start.plus_micros(self._t)
        self._t += self._step
        return at

    def monotonic_ns(self) -> int:
        ns = self._t * 1000
        self._t += self._step
        return ns

    def advance(self, us: int) -> None:
        if us < 0:
            raise ValueError("a SteppingClock never steps backwards")
        self._t += us
