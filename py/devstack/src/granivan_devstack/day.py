"""A recorded day for the dev stack (Step 1a2): ``deploy/dev/days/<date>.json``.

One JSON object::

    {
      "header": {"source": ..., "licence_class": "OWN", "vendor_bytes": false, ...},
      "day": "<calendar date>",
      "start": "<instant the replay starts at>",
      "rate": <replayed seconds per real second>,
      "seed": {<the fake broker's fake/seed params: account, positions, chain, quotes,
               market_hours>},
      "session_table": {<a SessionTableDocument>}     (optional; Step 1c)
    }

The header states where the data came from and its licence class (G19). A recorded day
holds no vendor-licensed bytes, so it may be committed: ``load_day`` refuses a header that
says otherwise, and a class other than ``OWN`` or ``PUBLIC``.

``session_table`` is the dev stack's stand-in for the session and ex-dividend tables Step
1g0 builds (Step 1c item 1a): the worker's cycle reads it under the dev profile only
(``dev_session_table.day_file``). ``parse_day`` refuses one the session-table reader
refuses, one whose licence is not ``PUBLIC``, and one that does not cover the day or does
not list the day's session with the open and close of ``market_hours``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Final, cast

from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant, TimeError
from granivan_core.session_table import SessionTableReader, session_table_from_document

COMMITTABLE_CLASSES: Final = frozenset({"OWN", "PUBLIC"})
HEADER_KEYS: Final = frozenset({"source", "licence_class", "vendor_bytes", "note"})
SEED_KEYS: Final = frozenset({"account", "positions", "chain", "quotes", "market_hours"})

JsonObject = dict[str, object]


class DayFileError(ValueError):
    """The recorded day file does not have the shape above."""


@dataclass(frozen=True)
class RecordedDay:
    day: CalendarDate
    start: Instant
    rate: int
    header: JsonObject
    seed: JsonObject
    session_table: SessionTableReader | None = None

    def open_and_close(self) -> tuple[Instant, Instant]:
        """The session open and close of ``day``, from the seeded market hours."""
        for h in cast(list[JsonObject], self.seed["market_hours"]):
            if h["date"] == self.day.to_canonical() and h["is_open"] is True:
                return Instant.parse(h["open"]), Instant.parse(h["close"])
        raise DayFileError("the market hours do not hold an open session on the day")


def _obj(value: object, what: str) -> JsonObject:
    if not isinstance(value, dict):
        raise DayFileError(f"{what} is not an object")
    return cast(JsonObject, value)


def parse_day(text: str) -> RecordedDay:
    try:
        doc = _obj(json.loads(text), "the day file")
    except json.JSONDecodeError as e:
        raise DayFileError("the day file is not JSON") from e
    keys = sorted(doc)
    if keys not in (
        ["day", "header", "rate", "seed", "start"],
        ["day", "header", "rate", "seed", "session_table", "start"],
    ):
        raise DayFileError("the day file has the wrong keys")
    header = _obj(doc["header"], "header")
    if not set(header) <= HEADER_KEYS or not {"source", "licence_class", "vendor_bytes"} <= set(
        header
    ):
        raise DayFileError("the header states source, licence_class and vendor_bytes")
    if header["vendor_bytes"] is not False:
        raise DayFileError("a recorded day in the repository holds no vendor-licensed bytes")
    if header["licence_class"] not in COMMITTABLE_CLASSES:
        raise DayFileError("a committed recorded day is OWN or PUBLIC")
    if not isinstance(header["source"], str) or header["source"] == "":
        raise DayFileError("the header names its source")
    seed = _obj(doc["seed"], "seed")
    if frozenset(seed) != SEED_KEYS:
        raise DayFileError("the seed holds account, positions, chain, quotes and market_hours")
    rate = doc["rate"]
    if type(rate) is not int or rate < 1:
        raise DayFileError("the rate is a whole number of at least 1")
    table = None
    if "session_table" in doc:
        try:
            table = session_table_from_document(doc["session_table"])
        except GranivanError as e:
            raise DayFileError("the session table is not a session-table document") from e
    try:
        day = RecordedDay(
            CalendarDate.parse(doc["day"]), Instant.parse(doc["start"]), rate, header, seed, table
        )
    except TimeError as e:
        raise DayFileError("day or start is malformed") from e
    opens, closes = day.open_and_close()
    if table is not None:
        found = table.session(day.day)
        if (
            found.kind != "OPEN"
            or found.day is None
            or found.day.open.epoch_micros != opens.epoch_micros
            or found.day.close.epoch_micros != closes.epoch_micros
        ):
            raise DayFileError("the session table does not hold the day's session as market_hours")
    return day


def load_day(path: Path) -> RecordedDay:
    return parse_day(path.read_text(encoding="utf-8"))
