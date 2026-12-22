"""The gateway's daily restart as a planned outage (Step 1b0 item 5; G3): the window is read
from the configured time in New York, from the injected instant, across midnight and both
daylight-saving changes."""

from __future__ import annotations

import pytest

from granivan_broker_ibkr.restart_window import ibc_restart_time, in_restart_window
from granivan_broker_ibkr.settings import DailyRestart
from granivan_core.instant import Instant

LATE = DailyRestart(time_et="23:45", window_before_minutes=5, window_after_minutes=20)


def _at(text: str) -> Instant:
    return Instant.parse_rfc3339(text, sub_micro="REFUSE")


@pytest.mark.parametrize(
    ("at", "inside"),
    [
        ("2026-12-22T04:39:59Z", False),  # 23:39:59 EST, just before the window
        ("2026-12-22T04:40:00Z", True),  # 23:40 EST, its first instant
        ("2026-12-22T04:45:00Z", True),  # the restart itself
        ("2026-12-22T05:04:59Z", True),  # 00:04:59 the next day: the window crosses midnight
        ("2026-12-22T05:05:00Z", False),  # its end is not in it
        ("2026-12-21T15:00:00Z", False),  # 10:00 EST
        ("2026-07-01T03:45:00Z", True),  # 23:45 EDT, in summer (UTC-4)
        ("2026-07-01T04:45:00Z", False),  # 00:45 EDT: an hour late in summer
    ],
)
def test_the_window_is_new_york_time_around_the_restart(at: str, inside: bool) -> None:
    assert in_restart_window(_at(at), LATE) is inside


def test_the_window_holds_on_the_days_the_clocks_change() -> None:
    # 2026-03-08 and 2026-11-01: the restart is still 23:45 New York time.
    assert in_restart_window(_at("2026-03-09T03:45:00Z"), LATE)
    assert in_restart_window(_at("2026-11-02T04:45:00Z"), LATE)


@pytest.mark.parametrize(
    ("time_et", "ibc"),
    [("23:45", "11:45 PM"), ("00:05", "12:05 AM"), ("12:00", "12:00 PM"), ("09:30", "09:30 AM")],
)
def test_the_ibc_form_of_the_restart_time(time_et: str, ibc: str) -> None:
    restart = DailyRestart(time_et=time_et, window_before_minutes=1, window_after_minutes=1)
    assert ibc_restart_time(restart) == ibc
