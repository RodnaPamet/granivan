"""Runs evals/analyzer/session-table.json through granivan_core.session_table (Steps 1c, 1g0).

The twin of packages/core/src/analyzer-vectors.test.ts: both read the one file and the one
test-only fixture, so the table hash and every lookup agree.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate
from granivan_core.session_table import session_table_from_document

ROOT = Path(__file__).resolve().parents[3]
DOC: dict[str, Any] = json.loads((ROOT / "evals/analyzer/session-table.json").read_text("utf-8"))
FIXTURE: object = json.loads((ROOT / DOC["fixture"]).read_text("utf-8"))
TABLE = session_table_from_document(FIXTURE)


def test_hashes_the_fixture() -> None:
    assert TABLE.table_hash == DOC["expected_table_hash"]


@pytest.mark.parametrize("vector", DOC["sessions"], ids=lambda v: v["date"])
def test_session(vector: dict[str, Any]) -> None:
    got = TABLE.session(CalendarDate.parse(vector["date"]))
    expected = vector["expected"]
    assert got.kind == expected["kind"]
    if got.kind != "OPEN":
        assert got.day is None
        return
    assert got.day is not None
    assert str(got.day.open) == expected["open"]
    assert str(got.day.close) == expected["close"]
    assert got.day.early_close is expected["early_close"]
    assert {k: str(v) for k, v in got.day.option_close.items()} == expected["option_close"]
    assert {k: str(v) for k, v in got.day.expiring_close.items()} == expected["expiring_close"]
    assert sorted(got.day.expiries) == expected["expiries"]
    assert got.day.quarterly_expiry is expected["quarterly_expiry"]
    assert got.day.post_quarterly_expiry is expected["post_quarterly_expiry"]


@pytest.mark.parametrize(
    "vector", DOC["ex_dividend"], ids=lambda v: f"{v['underlying']} {v['from']}..{v['to']}"
)
def test_ex_dividend(vector: dict[str, Any]) -> None:
    got = TABLE.ex_dividend_dates(
        vector["underlying"], CalendarDate.parse(vector["from"]), CalendarDate.parse(vector["to"])
    )
    assert got.kind == vector["expected"]["kind"]
    if got.kind == "COVERED":
        assert [str(d) for d in got.dates] == vector["expected"]["dates"]


@pytest.mark.parametrize("vector", DOC["refused"], ids=lambda v: v["name"])
def test_refuses(vector: dict[str, Any]) -> None:
    with pytest.raises(GranivanError) as caught:
        session_table_from_document(vector["document"])
    assert caught.value.code == "SCHEMA_INVALID"
