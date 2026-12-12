"""A recorded day for the dev stack (Step 1a2): ``deploy/dev/days/<date>.json``.

One JSON object::

    {
      "header": {"source": ..., "licence_class": "OWN", "vendor_bytes": false, ...},
      "day": "<calendar date>",
      "start": "<instant the replay starts at>",
      "rate": <replayed seconds per real second>,
      "seed": {<the fake broker's fake/seed params: account, positions, chain, quotes,
               market_hours>}
    }

The header states where the data came from and its licence class (G19). A recorded day
holds no vendor-licensed bytes, so it may be committed: ``load_day`` refuses a header that
says otherwise, and a class other than ``OWN`` or ``PUBLIC``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Final, cast

from granivan_core.instant import CalendarDate, Instant, TimeError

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
    if sorted(doc) != ["day", "header", "rate", "seed", "start"]:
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
    try:
        day = RecordedDay(
            CalendarDate.parse(doc["day"]), Instant.parse(doc["start"]), rate, header, seed
        )
    except TimeError as e:
        raise DayFileError("day or start is malformed") from e
    day.open_and_close()
    return day


def load_day(path: Path) -> RecordedDay:
    return parse_day(path.read_text(encoding="utf-8"))
