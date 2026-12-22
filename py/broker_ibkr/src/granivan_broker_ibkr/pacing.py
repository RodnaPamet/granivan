"""The pacing gate: ibkr-read stays inside IBKR's request limits (Step 1b0 item 6; Step 5b).

IBKR answers a pacing breach with error 100 (too many messages) or 162 (a pacing
violation), and repeated breaches end the session (Phase 5, Step 5b). The gate counts what
the service is about to send and refuses the call before it sends anything, so a breach is
a local refusal (a failed read, BROKER_CALL_FAILED) and never an IBKR error. It never
waits and never queues: a caller that is refused asks again later, and nothing is sent
twice (G7).

Three limits, all on the injected clock's monotonic reading (G3):

- ``PACING_MESSAGES_PER_SECOND``: messages sent in any one-second window. IBKR's own
  limit is 50 a second (IB-28); ib_async also throttles at 45. The gate stays well under.
- ``PACING_MARKET_DATA_LINES``: market-data lines one call may open. A snapshot holds a
  line until it completes; a paper account has the market-data lines of the live login it
  shares (IB-22), at least 100. One call opens at most this many.
- ``PACING_CONTRACT_WINDOW_MS``: one quote of a contract at most once a window, so a
  caller that loops on one contract is refused before IBKR sees a burst of identical
  requests.

Every value is UNMEASURED: set low from IBKR's documentation, never from a measurement.
Step 5f measures the limits in steps and replaces them (Phase 5, item 11).
"""

from __future__ import annotations

import threading
from collections import deque
from collections.abc import Iterable
from typing import Final

from granivan_core.clock import Clock

# UNMEASURED (Step 5f): low values from IBKR's documented limits (IB-28).
PACING_MESSAGES_PER_SECOND: Final = 20
PACING_MARKET_DATA_LINES: Final = 40
PACING_CONTRACT_WINDOW_MS: Final = 1_000

_SECOND_NS: Final = 1_000_000_000
_MS_NS: Final = 1_000_000


class PacingRefusedError(Exception):
    """A call that would break a pacing limit; nothing of it was sent."""


class PacingGate:
    """Admits one call's messages and contracts, or refuses all of them."""

    def __init__(
        self,
        clock: Clock,
        *,
        messages_per_second: int = PACING_MESSAGES_PER_SECOND,
        market_data_lines: int = PACING_MARKET_DATA_LINES,
        contract_window_ms: int = PACING_CONTRACT_WINDOW_MS,
    ) -> None:
        self._clock = clock
        self._per_second = messages_per_second
        self._lines = market_data_lines
        self._window_ns = contract_window_ms * _MS_NS
        self._sent: deque[int] = deque()
        self._last_quote: dict[str, int] = {}
        self._lock = threading.Lock()
        self.refusals = 0

    def admit(self, messages: int, contracts: Iterable[str] = ()) -> None:
        """Count ``messages`` and the quotes of ``contracts`` now, or refuse them all."""
        keys = list(contracts)
        with self._lock:
            now = self._clock.monotonic_ns()
            while self._sent and now - self._sent[0] >= _SECOND_NS:
                self._sent.popleft()
            refused = (
                messages < 0
                or len(self._sent) + messages > self._per_second
                or len(keys) > self._lines
                or len(set(keys)) != len(keys)
                or any(
                    k in self._last_quote and now - self._last_quote[k] < self._window_ns
                    for k in keys
                )
            )
            if refused:
                self.refusals += 1
                raise PacingRefusedError("the call would break a pacing limit")
            self._sent.extend([now] * messages)
            for k in keys:
                self._last_quote[k] = now
