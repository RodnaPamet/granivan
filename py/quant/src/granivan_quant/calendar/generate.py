"""Generate, write and check the committed session table (Step 1g0, items 1, 1a, 2 and 5).

The table lives beside the package, outside the installed tree, like the skeleton's parameter
file (the Placements table of Phase 1): ``py/quant/calendar/session-table.json`` (canonical
JSON text and a newline), ``session-table.content-id`` (its content id,
``granivan.session-table/1``) and the hand-entered input ``ex-dividend.json``.

``check`` regenerates the table with the committed version, generation time and covered
range and refuses SESSION_TABLE_DRIFT unless the file, its content id and the regeneration
agree byte for byte (the drift check; py/quant/tests/test_calendar.py runs it in CI).
``write`` writes a new version only when the content changed: the version rises by one and
the generation time is the one given (no clock is read here, G3).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final, cast

from pydantic import ValidationError

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.content_id import content_id
from granivan_core.errors import GranivanError
from granivan_core.generated.session_table_document import ExDividendTable
from granivan_core.instant import CalendarDate, Instant
from granivan_core.session_table import SESSION_TABLE_DOMAIN, session_table_from_document
from granivan_quant.calendar.build import Json, build_document, merge
from granivan_quant.calendar.library import library_sessions

CALENDAR_DIR: Final = Path(__file__).resolve().parents[3] / "calendar"
TABLE_FILE: Final = "session-table.json"
CONTENT_ID_FILE: Final = "session-table.content-id"
EX_DIVIDEND_FILE: Final = "ex-dividend.json"


@dataclass(frozen=True, slots=True)
class Written:
    content_id: str
    version: int
    changed: bool


def _drift(detail: str) -> GranivanError:
    return GranivanError("SESSION_TABLE_DRIFT", detail)


def read_ex_dividend(path: Path) -> list[Json]:
    """The hand-entered ex-dividend tables (item 1a): each row names its source and the date
    it was read; no code fetches them."""
    doc = parse_json(path.read_text("utf-8"))
    if not isinstance(doc, dict):
        raise GranivanError("SCHEMA_INVALID", f"{path.name}: not an object")
    d = cast(dict[str, object], doc)
    tables = d.get("tables")
    if (
        set(d) != {"schema_version", "licence", "note", "tables"}
        or d.get("schema_version") != 1
        or d.get("licence") != "PUBLIC"
        or not isinstance(tables, list)
    ):
        raise GranivanError("SCHEMA_INVALID", f"{path.name}: out of shape")
    out: list[Json] = []
    for t in cast(list[object], tables):
        try:
            ExDividendTable.model_validate(t)
        except ValidationError:
            raise GranivanError("SCHEMA_INVALID", f"{path.name}: a table out of shape") from None
        out.append(cast(Json, t))
    return out


def generate(
    first: CalendarDate,
    last: CalendarDate,
    ex_dividend: Sequence[Json],
    *,
    version: int,
    generated_at: Instant,
) -> Json:
    """The document from the pinned library; the one reader must accept it."""
    equity, index = library_sessions(first, last)
    doc = build_document(
        merge(equity, index),
        first,
        last,
        ex_dividend,
        version=version,
        generated_at=generated_at,
    )
    session_table_from_document(doc)
    return doc


def _committed(directory: Path) -> Json:
    doc = parse_json((directory / TABLE_FILE).read_text("utf-8"))
    if not isinstance(doc, dict):
        raise _drift("the committed table is not an object")
    table = cast(Json, doc)
    session_table_from_document(table)
    return table


def check(directory: Path = CALENDAR_DIR) -> str:
    """The drift check: the committed table is exactly what the generator writes."""
    committed = _committed(directory)
    regenerated = generate(
        CalendarDate.parse(committed["covered_from"]),
        CalendarDate.parse(committed["covered_to"]),
        read_ex_dividend(directory / EX_DIVIDEND_FILE),
        version=_version(committed),
        generated_at=Instant.parse(committed["generated_at"]),
    )
    text = canonical_json_text(regenerated) + "\n"
    if (directory / TABLE_FILE).read_text("utf-8") != text:
        raise _drift(f"{TABLE_FILE} is not what the generator writes; run its write command")
    cid = content_id(SESSION_TABLE_DOMAIN, regenerated)
    if (directory / CONTENT_ID_FILE).read_text("utf-8") != cid + "\n":
        raise _drift(f"{CONTENT_ID_FILE} is not the table's content id")
    return cid


def _body(doc: Json) -> Json:
    return {k: v for k, v in doc.items() if k not in ("version", "generated_at")}


def write(
    first: CalendarDate,
    last: CalendarDate,
    generated_at: Instant,
    directory: Path = CALENDAR_DIR,
) -> Written:
    """Writes a new version when the content changed; otherwise leaves the files as they are."""
    ex_dividend = read_ex_dividend(directory / EX_DIVIDEND_FILE)
    version = 1
    if (directory / TABLE_FILE).exists():
        committed = _committed(directory)
        same = generate(
            first,
            last,
            ex_dividend,
            version=_version(committed),
            generated_at=Instant.parse(committed["generated_at"]),
        )
        if _body(same) == _body(committed):
            return Written(content_id(SESSION_TABLE_DOMAIN, committed), _version(committed), False)
        version = _version(committed) + 1
    doc = generate(first, last, ex_dividend, version=version, generated_at=generated_at)
    cid = content_id(SESSION_TABLE_DOMAIN, doc)
    (directory / TABLE_FILE).write_text(canonical_json_text(doc) + "\n", "utf-8")
    (directory / CONTENT_ID_FILE).write_text(cid + "\n", "utf-8")
    return Written(cid, version, True)


def _version(doc: Json) -> int:
    return cast(int, doc["version"])
