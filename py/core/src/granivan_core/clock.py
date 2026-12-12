"""The injected clock (Step 0b2, G3); twin of packages/core/src/clock.ts.

This is the one module allowed to read the wall clock: ruff's TID251 bans time.time,
datetime.now and the rest everywhere else (pyproject.toml). Ticket and lease times read
the database clock in later steps; this is only the type and the process clock.
"""

from __future__ import annotations

import threading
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


class ReplayClock:
    """The dev stack's replayed day (Step 1a2); twin of ReplayClock in clock.ts.

    ``now()`` is the replay instant of the last reading plus the process's monotonic time
    since that reading, times the rate, and never steps backwards. ``monotonic_ns()`` is the
    process's own: a duration or a budget is real time, at every rate. A reading comes from
    the replay clock service through ``granivan_core.replay_clock.ReplayClockSource``; a jump
    of the replayed day (the smoke test advances it through a session open) arrives with the
    next reading. Thread-safe: the source writes from its own thread.
    """

    def __init__(self, at: Instant, rate: int, *, monotonic: Clock = SYSTEM_CLOCK) -> None:
        if type(rate) is not int or rate < 1:
            raise ValueError("a replay rate is a whole number of at least 1")
        self._monotonic = monotonic
        self._lock = threading.Lock()
        self._at = at
        self._rate = rate
        self._read_ns = monotonic.monotonic_ns()
        self._last = at

    def set_reading(self, at: Instant, rate: int) -> None:
        if type(rate) is not int or rate < 1:
            raise ValueError("a replay rate is a whole number of at least 1")
        with self._lock:
            self._at = at
            self._rate = rate
            self._read_ns = self._monotonic.monotonic_ns()

    def now(self) -> Instant:
        with self._lock:
            elapsed_ns = self._monotonic.monotonic_ns() - self._read_ns
            at = self._at.plus_micros(elapsed_ns * self._rate // 1000)
            if at.epoch_micros < self._last.epoch_micros:
                at = self._last
            self._last = at
            return at

    def monotonic_ns(self) -> int:
        return self._monotonic.monotonic_ns()
