"""The pacing gate (Step 1b0 item 6; Step 5b): it refuses before anything is sent, never
waits, and frees its budget as the injected monotonic clock moves."""

from __future__ import annotations

import pytest

from granivan_broker_ibkr.pacing import (
    PACING_CONTRACT_WINDOW_MS,
    PACING_MARKET_DATA_LINES,
    PACING_MESSAGES_PER_SECOND,
    PacingGate,
    PacingRefusedError,
)
from granivan_core.clock import SteppingClock
from granivan_core.instant import Instant


def _clock() -> SteppingClock:
    return SteppingClock(Instant.parse_rfc3339("2026-12-21T15:00:00Z", sub_micro="REFUSE"), 0)


def test_messages_past_the_per_second_budget_are_refused_until_the_second_passes() -> None:
    clock = _clock()
    gate = PacingGate(clock)
    gate.admit(PACING_MESSAGES_PER_SECOND)
    with pytest.raises(PacingRefusedError):
        gate.admit(1)
    clock.advance(1_000_000)
    gate.admit(1)
    assert gate.refusals == 1


def test_one_contract_is_quoted_at_most_once_a_window() -> None:
    clock = _clock()
    gate = PacingGate(clock)
    gate.admit(2, ["opt:1"])
    with pytest.raises(PacingRefusedError):
        gate.admit(2, ["opt:1"])
    gate.admit(2, ["opt:2"])
    clock.advance(PACING_CONTRACT_WINDOW_MS * 1_000)
    gate.admit(2, ["opt:1"])


def test_a_call_past_the_market_data_lines_or_naming_a_contract_twice_is_refused() -> None:
    gate = PacingGate(_clock(), messages_per_second=10_000)
    with pytest.raises(PacingRefusedError):
        gate.admit(1, [f"opt:{i}" for i in range(PACING_MARKET_DATA_LINES + 1)])
    with pytest.raises(PacingRefusedError):
        gate.admit(1, ["opt:1", "opt:1"])


def test_a_refused_call_counts_nothing() -> None:
    gate = PacingGate(_clock())
    with pytest.raises(PacingRefusedError):
        gate.admit(PACING_MESSAGES_PER_SECOND + 1, ["opt:1"])
    gate.admit(PACING_MESSAGES_PER_SECOND, ["opt:1"])
