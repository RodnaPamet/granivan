"""The fake broker's clock (G3): it never reads the wall clock.

Time starts at a fixed instant and moves only when a test (or the dev stack's replay clock,
Step 1a2) advances it through ``fake/advance_clock``. Every ``as_of``, fill delay, lookup
window and activity time in the fake reads it.
"""

from __future__ import annotations

from granivan_core.instant import Instant


class ManualClock:
    """A Clock (granivan_core.clock.Clock) that moves only by ``advance_micros``."""

    def __init__(self, start: Instant) -> None:
        self._start = start
        self._t = 0

    def now(self) -> Instant:
        return self._start.plus_micros(self._t)

    def monotonic_ns(self) -> int:
        return self._t * 1000

    def advance_micros(self, us: int) -> None:
        if type(us) is not int or us < 0:
            raise ValueError("the fake clock never steps backwards")
        self._t += us
