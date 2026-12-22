"""The session-table reader (Step 1c item 1a; §17, G3); twin of packages/core
src/session-table.ts. Both pass the same hand-written test-only fixture and vectors
(evals/analyzer/session-table.json).

Step 1g0 generates the one production table (``granivan_quant.calendar``, committed as
py/quant/calendar/session-table.json) and this same interface reads it. The reader computes
no session time: every open, close, early-close flag, option close, expiry day,
quarterly-expiry flag and ex-dividend date is read from the document as written; a date the
table does not cover is NOT_COVERED, never a guessed normal day. ``session_table_from_document``
reads the document form (``SessionTableDocument``, packages/core/schemas/snapshot.ts). No
production path loads the test fixture
(tests/guards/session-fixture-is-loaded-only-by-tests.test.ts).
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import pairwise
from typing import Final, Literal

from pydantic import ValidationError

from granivan_core.content_id import content_id
from granivan_core.errors import GranivanError
from granivan_core.generated.session_table_document import SessionTableDocument
from granivan_core.instant import CalendarDate, Instant

SESSION_TABLE_DOMAIN: Final = "granivan.session-table/1"
NOT_COVERED: Final = "NOT_COVERED"


@dataclass(frozen=True)
class SessionDayView:
    date: CalendarDate
    open: Instant
    close: Instant
    early_close: bool
    option_close: dict[str, Instant]
    expiring_close: dict[str, Instant]
    expiries: frozenset[str]
    quarterly_expiry: bool
    post_quarterly_expiry: bool


@dataclass(frozen=True)
class SessionLookup:
    kind: Literal["OPEN", "CLOSED", "NOT_COVERED"]
    day: SessionDayView | None


@dataclass(frozen=True)
class ExDividendLookup:
    kind: Literal["COVERED", "NOT_COVERED"]
    covered_from: CalendarDate | None
    covered_to: CalendarDate | None
    dates: tuple[CalendarDate, ...]


def _invalid(detail: str) -> GranivanError:
    return GranivanError("SCHEMA_INVALID", f"session table: {detail}")


def _within(d: CalendarDate, a: CalendarDate, b: CalendarDate) -> bool:
    return d.compare(a) >= 0 and d.compare(b) <= 0


class SessionTableReader:
    """A reader over one document; refuses a document out of shape or out of order."""

    table_hash: str
    covered_from: CalendarDate
    covered_to: CalendarDate
    generated_at: Instant
    version: int

    def __init__(self, document: object) -> None:
        try:
            doc = SessionTableDocument.model_validate(document)
        except ValidationError:
            raise _invalid("the session table document fails its schema") from None
        self.table_hash = content_id(SESSION_TABLE_DOMAIN, document)
        self.covered_from = CalendarDate.parse(doc.covered_from)
        self.covered_to = CalendarDate.parse(doc.covered_to)
        self.generated_at = Instant.parse(doc.generated_at)
        self.version = doc.version
        if self.covered_from.compare(self.covered_to) > 0:
            raise _invalid("covered_from is after covered_to")
        self._days: dict[int, SessionDayView] = {}
        last: CalendarDate | None = None
        for row in doc.sessions:
            date = CalendarDate.parse(row.date)
            if last is not None and date.compare(last) <= 0:
                raise _invalid("the sessions are not in date order, one row a day")
            if not _within(date, self.covered_from, self.covered_to):
                raise _invalid("a session lies outside the covered range")
            opens, closes = Instant.parse(row.open), Instant.parse(row.close)
            if opens.compare(closes) >= 0:
                raise _invalid("a session closes before it opens")
            expiries = frozenset(e.root for e in row.expiries)
            if len(expiries) != len(row.expiries):
                raise _invalid("a root expires twice on one day")
            option_close: dict[str, Instant] = {}
            expiring_close: dict[str, Instant] = {}
            for oc in row.option_close:
                if oc.root in option_close:
                    raise _invalid("a root has two option closes on one day")
                option_close[oc.root] = Instant.parse(oc.close)
                if (oc.expiring_close is not None) != (oc.root in expiries):
                    raise _invalid(
                        "an expiring close is given exactly for a root that expires that day"
                    )
                if oc.expiring_close is not None:
                    expiring_close[oc.root] = Instant.parse(oc.expiring_close)
            if not expiries <= option_close.keys():
                raise _invalid("a root that expires has no option close")
            self._days[date.epoch_day()] = SessionDayView(
                date,
                opens,
                closes,
                row.early_close,
                option_close,
                expiring_close,
                expiries,
                row.quarterly_expiry,
                row.post_quarterly_expiry,
            )
            last = date
        self._ex_div: dict[str, tuple[CalendarDate, CalendarDate, tuple[CalendarDate, ...]]] = {}
        for t in doc.ex_dividend:
            if t.underlying in self._ex_div:
                raise _invalid("an underlying has two ex-dividend tables")
            a, b = CalendarDate.parse(t.covered_from), CalendarDate.parse(t.covered_to)
            if a.compare(b) > 0:
                raise _invalid("an ex-dividend table ends before it starts")
            dates = tuple(CalendarDate.parse(d.date) for d in t.dates)
            for x, y in pairwise(dates):
                if y.compare(x) <= 0:
                    raise _invalid("ex-dividend dates are not in order")
            self._ex_div[t.underlying] = (a, b, dates)

    def session(self, date: CalendarDate) -> SessionLookup:
        if not _within(date, self.covered_from, self.covered_to):
            return SessionLookup(NOT_COVERED, None)
        day = self._days.get(date.epoch_day())
        return SessionLookup("CLOSED", None) if day is None else SessionLookup("OPEN", day)

    def ex_dividend_dates(
        self, underlying: str, start: CalendarDate, end: CalendarDate
    ) -> ExDividendLookup:
        t = self._ex_div.get(underlying)
        if t is None or start.compare(end) > 0:
            return ExDividendLookup(NOT_COVERED, None, None, ())
        a, b, dates = t
        if not (_within(start, a, b) and _within(end, a, b)):
            return ExDividendLookup(NOT_COVERED, None, None, ())
        return ExDividendLookup("COVERED", a, b, tuple(d for d in dates if _within(d, start, end)))


def session_table_from_document(document: object) -> SessionTableReader:
    return SessionTableReader(document)
