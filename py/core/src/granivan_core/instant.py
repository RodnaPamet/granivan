"""Instant and CalendarDate (Step 0b2, G3); twin of packages/core/src/instant.ts.

An Instant is a UTC instant held as integer epoch microseconds, with one canonical spelling
(``2026-12-09T16:00:00.000000Z``). A CalendarDate is a proleptic-Gregorian date from
0001-01-01 to 9999-12-31; a contract's expiry is one, and it means the America/New_York
date. Nothing here converts between zones.

Both parsers are hand-written: ``datetime.fromisoformat`` silently truncates a 7- to
9-digit fraction to 6 digits, and the TypeScript twin cannot use ``Date``. Tests use
``datetime`` only as an oracle.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal

INSTANT_INVALID: Final = "INSTANT_INVALID"
CALENDAR_DATE_INVALID: Final = "CALENDAR_DATE_INVALID"

InstantReason = Literal["FORMAT", "RANGE", "LEAP_SECOND", "SUB_MICROSECOND", "OFFSET"]
CalendarDateReason = Literal["FORMAT", "RANGE", "DAY"]
SubMicrosecond = Literal["REFUSE", "TRUNCATE"]

_MICROS_PER_SECOND: Final = 1_000_000
_MICROS_PER_DAY: Final = 86_400_000_000


class TimeError(ValueError):
    """``code`` is INSTANT_INVALID or CALENDAR_DATE_INVALID; ``reason`` says which rule."""

    def __init__(self, code: str, reason: str, detail: str) -> None:
        super().__init__(f"{code} ({reason}): {detail}")
        self.code = code
        self.reason = reason


def _instant_error(reason: InstantReason, text: object) -> TimeError:
    return TimeError(INSTANT_INVALID, reason, f"{text!r} is not an instant")


def _date_error(reason: CalendarDateReason, text: object) -> TimeError:
    return TimeError(CALENDAR_DATE_INVALID, reason, f"{text!r} is not a calendar date")


def _is_leap(y: int) -> bool:
    return (y % 4 == 0 and y % 100 != 0) or y % 400 == 0


def _days_in_month(y: int, m: int) -> int:
    if m == 2:
        return 29 if _is_leap(y) else 28
    return 30 if m in (4, 6, 9, 11) else 31


def _days_from_civil(y: int, m: int, d: int) -> int:
    """Days from 1970-01-01 (H. Hinnant's days_from_civil); // floors, as Math.floor does."""
    yy = y - 1 if m <= 2 else y
    era = yy // 400
    yoe = yy - era * 400
    mp = (m + 9) % 12
    doy = (153 * mp + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def _civil_from_days(z0: int) -> tuple[int, int, int]:
    z = z0 + 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = mp + 3 if mp < 10 else mp - 9
    return yoe + era * 400 + (1 if m <= 2 else 0), m, d


_MIN_DAY: Final = _days_from_civil(1, 1, 1)
_MAX_DAY: Final = _days_from_civil(9999, 12, 31)

_DATE_RE: Final = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})", re.ASCII)
_STRICT_RE: Final = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})\.([0-9]{6})Z", re.ASCII
)
_RFC3339_RE: Final = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})[Tt]([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,9}))?"
    r"(?:([Zz])|([+-])([0-9]{2}):([0-9]{2}))",
    re.ASCII,
)


@dataclass(frozen=True, slots=True, order=True)
class CalendarDate:
    """A proleptic-Gregorian date, 0001-01-01 to 9999-12-31."""

    year: int
    month: int
    day: int

    @staticmethod
    def parse(text: object) -> CalendarDate:
        """``YYYY-MM-DD``; CALENDAR_DATE_INVALID with reason FORMAT, RANGE or DAY."""
        m = _DATE_RE.fullmatch(text) if type(text) is str else None
        if m is None:
            raise _date_error("FORMAT", text)
        return CalendarDate._checked(int(m[1]), int(m[2]), int(m[3]), text)

    @staticmethod
    def of(year: int, month: int, day: int) -> CalendarDate:
        if any(type(n) is not int for n in (year, month, day)):
            raise _date_error("FORMAT", (year, month, day))
        return CalendarDate._checked(year, month, day, (year, month, day))

    @staticmethod
    def _checked(y: int, m: int, d: int, text: object) -> CalendarDate:
        if not 1 <= y <= 9999 or not 1 <= m <= 12:
            raise _date_error("RANGE", text)
        if not 1 <= d <= _days_in_month(y, m):
            raise _date_error("DAY", text)
        return CalendarDate(y, m, d)

    @staticmethod
    def from_epoch_day(day: int) -> CalendarDate:
        if not _MIN_DAY <= day <= _MAX_DAY:
            raise _date_error("RANGE", f"epoch day {day}")
        return CalendarDate(*_civil_from_days(day))

    def epoch_day(self) -> int:
        return _days_from_civil(self.year, self.month, self.day)

    def plus_days(self, days: int) -> CalendarDate:
        target = self.epoch_day() + days
        if not _MIN_DAY <= target <= _MAX_DAY:
            raise _date_error("RANGE", f"{self} plus {days} days")
        return CalendarDate.from_epoch_day(target)

    def compare(self, other: CalendarDate) -> int:
        a, b = self.epoch_day(), other.epoch_day()
        return -1 if a < b else 1 if a > b else 0

    def to_canonical(self) -> str:
        return str(self)

    def __str__(self) -> str:
        return f"{self.year:04d}-{self.month:02d}-{self.day:02d}"


@dataclass(frozen=True, slots=True, order=True)
class Instant:
    """A UTC instant at microsecond resolution."""

    epoch_micros: int

    @staticmethod
    def parse(text: object) -> Instant:
        """The canonical form only: ``YYYY-MM-DDTHH:MM:SS.ffffffZ``, 27 characters."""
        m = _STRICT_RE.fullmatch(text) if type(text) is str else None
        if m is None:
            raise _instant_error("FORMAT", text)
        return Instant._from_parts(m, m[7], 0, text)

    @staticmethod
    def parse_rfc3339(text: str, *, sub_micro: SubMicrosecond) -> Instant:
        """RFC 3339 as a broker or database writes it; more than 6 fraction digits are refused
        (SUB_MICROSECOND) or truncated (a floor in time), as the caller names."""
        m = _RFC3339_RE.fullmatch(text) if type(text) is str else None
        if m is None:
            raise _instant_error("FORMAT", text)
        fraction = m[7] or ""
        if len(fraction) > 6:
            if sub_micro == "REFUSE":
                raise _instant_error("SUB_MICROSECOND", text)
            fraction = fraction[:6]
        offset = 0
        if m[8] is None:
            oh, om = int(m[10]), int(m[11])
            if oh > 23 or om > 59:
                raise _instant_error("OFFSET", text)
            offset = (-1 if m[9] == "-" else 1) * (oh * 3600 + om * 60) * _MICROS_PER_SECOND
        return Instant._from_parts(m, fraction.ljust(6, "0"), offset, text)

    @staticmethod
    def _from_parts(m: re.Match[str], fraction6: str, offset: int, text: object) -> Instant:
        y, mo, d, h, mi, s = (int(m[i]) for i in range(1, 7))
        if y < 1 or not 1 <= mo <= 12 or not 1 <= d <= _days_in_month(y, mo) or h > 23 or mi > 59:
            raise _instant_error("RANGE", text)
        if s == 60:
            raise _instant_error("LEAP_SECOND", text)
        if s > 59:
            raise _instant_error("RANGE", text)
        local = (
            _days_from_civil(y, mo, d) * _MICROS_PER_DAY
            + (h * 3600 + mi * 60 + s) * _MICROS_PER_SECOND
            + int(fraction6)
        )
        return Instant._in_range(local - offset, text)

    @staticmethod
    def _in_range(us: int, text: object) -> Instant:
        if not MIN_MICROS <= us <= MAX_MICROS:
            raise _instant_error("RANGE", text)
        return Instant(us)

    @staticmethod
    def from_epoch_micros(us: int) -> Instant:
        if type(us) is not int:
            raise _instant_error("RANGE", us)
        return Instant._in_range(us, f"{us} µs")

    def plus_micros(self, us: int) -> Instant:
        return Instant.from_epoch_micros(self.epoch_micros + us)

    def micros_since(self, earlier: Instant) -> int:
        return self.epoch_micros - earlier.epoch_micros

    def compare(self, other: Instant) -> int:
        a, b = self.epoch_micros, other.epoch_micros
        return -1 if a < b else 1 if a > b else 0

    def utc_date(self) -> CalendarDate:
        return CalendarDate.from_epoch_day(self.epoch_micros // _MICROS_PER_DAY)

    def to_canonical(self) -> str:
        return str(self)

    def __str__(self) -> str:
        day, in_day = divmod(self.epoch_micros, _MICROS_PER_DAY)
        seconds, micros = divmod(in_day, _MICROS_PER_SECOND)
        h, rest = divmod(seconds, 3600)
        mi, s = divmod(rest, 60)
        return f"{CalendarDate.from_epoch_day(day)}T{h:02d}:{mi:02d}:{s:02d}.{micros:06d}Z"


MIN_MICROS: Final = _MIN_DAY * _MICROS_PER_DAY
MAX_MICROS: Final = (_MAX_DAY + 1) * _MICROS_PER_DAY - 1
INSTANT_MIN: Final = Instant(MIN_MICROS)
INSTANT_MAX: Final = Instant(MAX_MICROS)
