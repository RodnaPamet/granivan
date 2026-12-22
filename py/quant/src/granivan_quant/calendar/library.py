"""The one reader of the calendar library (Step 1g0; MK-24).

``pandas_market_calendars`` is pinned exactly (``LIBRARY_VERSION``, py/quant's development
group in pyproject.toml and uv.lock) and loaded here only
(tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts). It has no
type information, so it is loaded through ``import_module`` and every value it returns is
turned into a ``CalendarDate`` or an ``Instant`` here, before anything else sees it.

Two calendars are read: ``NYSE``, the equity session SPY trades in, and
``CBOE_Index_Options`` (MK-24), the session of XSP's and SPX's options. Each answers, per
session day, its open and close as UTC instants and whether it closes early. Nothing in this
module decides a close for a root: that is ``granivan_quant.calendar.build``'s.
"""

from __future__ import annotations

from dataclasses import dataclass
from importlib import import_module
from importlib.metadata import PackageNotFoundError, version
from typing import Any, Final

from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant

LIBRARY: Final = "pandas_market_calendars"
LIBRARY_VERSION: Final = "5.7.2"
EQUITY_CALENDAR: Final = "NYSE"
INDEX_OPTIONS_CALENDAR: Final = "CBOE_Index_Options"


@dataclass(frozen=True, slots=True)
class LibrarySession:
    """One session day as one calendar of the library states it."""

    date: CalendarDate
    open: Instant
    close: Instant
    early_close: bool


def _mismatch(detail: str) -> GranivanError:
    return GranivanError("CALENDAR_FACT_MISMATCH", detail)


def _instant(ts: Any) -> Instant:
    # A pandas Timestamp in UTC: its integer nanoseconds since the epoch, to microseconds.
    nanos = int(ts.value)
    if nanos % 1000 != 0:
        raise _mismatch("the library states a time finer than a microsecond")
    return Instant.from_epoch_micros(nanos // 1000)


def _calendar(name: str, first: CalendarDate, last: CalendarDate) -> tuple[LibrarySession, ...]:
    module: Any = import_module(LIBRARY)
    calendar: Any = module.get_calendar(name)
    schedule: Any = calendar.schedule(start_date=str(first), end_date=str(last))
    early: Any = calendar.early_closes(schedule)
    early_days = {CalendarDate.parse(ts.date().isoformat()) for ts in early.index}
    out: list[LibrarySession] = []
    for day, row in schedule.iterrows():
        date = CalendarDate.parse(day.date().isoformat())
        out.append(
            LibrarySession(
                date,
                _instant(row["market_open"]),
                _instant(row["market_close"]),
                date in early_days,
            )
        )
    return tuple(out)


def library_sessions(
    first: CalendarDate, last: CalendarDate
) -> tuple[tuple[LibrarySession, ...], tuple[LibrarySession, ...]]:
    """The equity calendar's and the index-options calendar's sessions in [first, last].

    Refuses CALENDAR_FACT_MISMATCH when the installed library is not the pinned version.
    """
    try:
        installed = version(LIBRARY)
    except PackageNotFoundError:
        raise _mismatch(f"{LIBRARY} is not installed (uv sync --all-packages)") from None
    if installed != LIBRARY_VERSION:
        raise _mismatch(f"{LIBRARY} {installed} is installed, the generator pins {LIBRARY_VERSION}")
    return (
        _calendar(EQUITY_CALENDAR, first, last),
        _calendar(INDEX_OPTIONS_CALENDAR, first, last),
    )
