"""The session-table generator and the committed table (Step 1g0; §17, G3).

Golden rows of the committed table, read through the one reader: an early close, holidays,
an expiry day, the SPY option close, the quarterly expiries (one moved by a holiday, MK-19)
and the sessions after them; "not covered" outside the table; the holidays and early closes
equal MK-17 and MK-18; the drift check over the committed files, and each refusal of the
generator (a fact mismatch, calendars that disagree, a library that is not the pinned one).
"""

from __future__ import annotations

import json
import shutil
from importlib.metadata import files, metadata
from pathlib import Path
from typing import Final, cast

import pytest

from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant
from granivan_core.session_table import SessionTableReader, session_table_from_document
from granivan_quant.calendar import build, generate, library
from granivan_quant.calendar.build import Session, check_facts, merge, quarterly_flags
from granivan_quant.calendar.library import LibrarySession

COMMITTED = generate.CALENDAR_DIR / generate.TABLE_FILE
DOC: dict[str, object] = json.loads(COMMITTED.read_text("utf-8"))
TABLE: SessionTableReader = session_table_from_document(DOC)


def _closes(date: str) -> dict[str, tuple[str, str | None]]:
    got = TABLE.session(CalendarDate.parse(date))
    assert got.day is not None
    return {
        root: (str(c), str(got.day.expiring_close[root]) if root in got.day.expiries else None)
        for root, c in got.day.option_close.items()
    }


# ---- golden rows of the committed table ----------------------------------------------------


def test_the_committed_table_covers_this_year_and_next_and_is_hashed_and_versioned() -> None:
    assert (str(TABLE.covered_from), str(TABLE.covered_to)) == ("2026-01-01", "2027-12-31")
    assert TABLE.version >= 1
    sidecar = (generate.CALENDAR_DIR / generate.CONTENT_ID_FILE).read_text("utf-8")
    assert sidecar == TABLE.table_hash + "\n"


def test_a_full_day_spy_closes_1600_and_its_options_1615_et() -> None:
    got = TABLE.session(CalendarDate.parse("2026-12-14"))
    assert got.day is not None
    assert (str(got.day.open), str(got.day.close)) == (
        "2026-12-14T14:30:00.000000Z",
        "2026-12-14T21:00:00.000000Z",
    )
    assert got.day.early_close is False
    assert _closes("2026-12-14") == {
        "SPX": ("2026-12-14T21:15:00.000000Z", "2026-12-14T21:00:00.000000Z"),
        "SPY": ("2026-12-14T21:15:00.000000Z", "2026-12-14T21:00:00.000000Z"),
        "XSP": ("2026-12-14T21:15:00.000000Z", "2026-12-14T21:00:00.000000Z"),
    }
    # In summer time too: 16:15 ET is 20:15 UTC.
    assert _closes("2026-07-01")["SPY"][0] == "2026-07-01T20:15:00.000000Z"


def test_a_known_early_close_closes_at_1300_et() -> None:
    got = TABLE.session(CalendarDate.parse("2026-11-27"))
    assert got.day is not None
    assert (str(got.day.close), got.day.early_close) == ("2026-11-27T18:00:00.000000Z", True)
    assert _closes("2026-11-27") == {
        "SPX": ("2026-11-27T18:15:00.000000Z", "2026-11-27T18:00:00.000000Z"),
        "SPY": ("2026-11-27T18:00:00.000000Z", "2026-11-27T18:00:00.000000Z"),
        "XSP": ("2026-11-27T18:15:00.000000Z", "2026-11-27T18:00:00.000000Z"),
    }


@pytest.mark.parametrize("date", ["2026-11-26", "2026-12-25", "2027-03-26", "2026-12-19"])
def test_a_known_holiday_or_weekend_is_closed(date: str) -> None:
    assert TABLE.session(CalendarDate.parse(date)).kind == "CLOSED"


def test_a_known_expiry_day_lists_each_root_and_its_expiring_close() -> None:
    got = TABLE.session(CalendarDate.parse("2026-12-14"))
    assert got.day is not None
    assert sorted(got.day.expiries) == ["SPX", "SPY", "XSP"]
    assert str(got.day.expiring_close["XSP"]) == "2026-12-14T21:00:00.000000Z"


@pytest.mark.parametrize(
    ("quarterly", "post"),
    [
        ("2026-03-20", "2026-03-23"),
        ("2026-09-18", "2026-09-21"),
        ("2026-12-18", "2026-12-21"),
        ("2027-03-19", "2027-03-22"),
        ("2027-09-17", "2027-09-20"),
        ("2027-12-17", "2027-12-20"),
        # Juneteenth falls on the third Friday: the expiry moves to the Thursday (MK-19) and
        # the next session is the Monday.
        ("2026-06-18", "2026-06-22"),
        ("2027-06-17", "2027-06-21"),
    ],
)
def test_a_quarterly_expiry_and_its_next_session_are_flagged(quarterly: str, post: str) -> None:
    q = TABLE.session(CalendarDate.parse(quarterly))
    p = TABLE.session(CalendarDate.parse(post))
    assert q.day is not None and p.day is not None
    assert (q.day.quarterly_expiry, q.day.post_quarterly_expiry) == (True, False)
    assert (p.day.quarterly_expiry, p.day.post_quarterly_expiry) == (False, True)


def test_no_other_day_carries_a_quarterly_flag() -> None:
    doc = json.loads(COMMITTED.read_text("utf-8"))
    flagged = [r["date"] for r in doc["sessions"] if r["quarterly_expiry"]]
    after = [r["date"] for r in doc["sessions"] if r["post_quarterly_expiry"]]
    assert len(flagged) == 8 and len(after) == 8
    assert "2026-06-19" not in flagged


@pytest.mark.parametrize("date", ["2025-12-31", "2028-01-03"])
def test_a_date_outside_the_table_is_not_covered(date: str) -> None:
    assert TABLE.session(CalendarDate.parse(date)).kind == "NOT_COVERED"


SSGA_2026: Final = (
    "https://www.ssga.com/library-content/products/fund-data/etfs/us/distribution/"
    "SPDR_Dividend_Distribution_Schedule.pdf"
)


def test_spy_2026_ex_dividend_dates_are_entered_with_their_source_and_2027_is_not() -> None:
    # The owner's ruling of 2026-12-22: Claude transcribes State Street's 2026 schedule (the
    # quarterly table, SPY's row) and the owner checks each row; 2027 is not yet published.
    # A second ruling that day counts the schedule's potential excise distribution, ex-date
    # 2026-12-31, as an ex-dividend date.
    got = TABLE.ex_dividend_dates(
        "SPY", CalendarDate.parse("2026-01-01"), CalendarDate.parse("2026-12-31")
    )
    assert (got.kind, [str(d) for d in got.dates]) == (
        "COVERED",
        ["2026-03-20", "2026-06-18", "2026-09-18", "2026-12-18", "2026-12-31"],
    )
    window = TABLE.ex_dividend_dates(
        "SPY", CalendarDate.parse("2026-12-14"), CalendarDate.parse("2026-12-18")
    )
    assert (window.kind, [str(d) for d in window.dates]) == ("COVERED", ["2026-12-18"])
    quiet = TABLE.ex_dividend_dates(
        "SPY", CalendarDate.parse("2026-12-21"), CalendarDate.parse("2026-12-30")
    )
    assert (quiet.kind, quiet.dates) == ("COVERED", ())
    excise = TABLE.ex_dividend_dates(
        "SPY", CalendarDate.parse("2026-12-21"), CalendarDate.parse("2026-12-31")
    )
    assert (excise.kind, [str(d) for d in excise.dates]) == ("COVERED", ["2026-12-31"])
    # A range whose end passes 2026-12-31 is not covered: no 2027 row is entered.
    past = TABLE.ex_dividend_dates(
        "SPY", CalendarDate.parse("2026-12-28"), CalendarDate.parse("2027-01-04")
    )
    assert past.kind == "NOT_COVERED"
    # Each committed date names its source and the day it was read.
    tables = cast(list[dict[str, object]], DOC["ex_dividend"])
    dates = cast(list[dict[str, str]], tables[0]["dates"])
    assert {(d["source"], d["retrieved_on"]) for d in dates} == {(SSGA_2026, "2026-12-22")}
    assert not any("Ex-dividend" in str(u) for u in cast(list[object], DOC["unverified"]))


@pytest.mark.parametrize("year", [2026, 2027])
def test_the_holidays_and_early_closes_equal_mk17_and_mk18(year: int) -> None:
    d = CalendarDate.of(year, 1, 1)
    holidays: list[str] = []
    early: list[str] = []
    while d.year == year:
        s = TABLE.session(d)
        if build.weekday(d) < 5 and s.kind == "CLOSED":
            holidays.append(str(d))
        if s.day is not None and s.day.early_close:
            early.append(str(d))
        d = d.plus_days(1)
    assert tuple(holidays) == build.HOLIDAY_FACTS[year]
    assert tuple(early) == build.EARLY_CLOSE_FACTS[year]


# ---- the drift check -----------------------------------------------------------------------


def test_the_committed_table_is_what_the_generator_writes() -> None:
    assert generate.check() == TABLE.table_hash


@pytest.fixture
def copy(tmp_path: Path) -> Path:
    for name in (generate.TABLE_FILE, generate.CONTENT_ID_FILE, generate.EX_DIVIDEND_FILE):
        shutil.copy(generate.CALENDAR_DIR / name, tmp_path / name)
    return tmp_path


def test_a_hand_edit_of_the_table_is_drift(copy: Path) -> None:
    path = copy / generate.TABLE_FILE
    doc = json.loads(path.read_text("utf-8"))
    doc["sessions"][0]["close"] = "2026-01-02T21:15:00.000000Z"
    path.write_text(json.dumps(doc, separators=(",", ":"), sort_keys=True) + "\n", "utf-8")
    with pytest.raises(GranivanError) as caught:
        generate.check(copy)
    assert caught.value.code == "SESSION_TABLE_DRIFT"


def test_a_stale_content_id_is_drift(copy: Path) -> None:
    (copy / generate.CONTENT_ID_FILE).write_text("0" * 64 + "\n", "utf-8")
    with pytest.raises(GranivanError) as caught:
        generate.check(copy)
    assert caught.value.code == "SESSION_TABLE_DRIFT"


def test_an_unchanged_write_keeps_the_version_and_a_changed_one_raises_it(copy: Path) -> None:
    before = (copy / generate.TABLE_FILE).read_text("utf-8")
    first, last = CalendarDate.parse("2026-01-01"), CalendarDate.parse("2027-12-31")
    at = Instant.parse("2027-01-05T00:00:00.000000Z")
    same = generate.write(first, last, at, copy)
    assert (same.changed, same.version) == (False, TABLE.version)
    assert (copy / generate.TABLE_FILE).read_text("utf-8") == before
    # An entered ex-dividend table changes the content: a new version, read through the reader.
    ex = json.loads((copy / generate.EX_DIVIDEND_FILE).read_text("utf-8"))
    ex["tables"] = [
        {
            "underlying": "SPY",
            "covered_from": "2027-01-01",
            "covered_to": "2027-06-30",
            "dates": [
                {
                    "date": "2027-03-19",
                    "source": "test only: invented",
                    "retrieved_on": "2027-01-04",
                }
            ],
        }
    ]
    (copy / generate.EX_DIVIDEND_FILE).write_text(json.dumps(ex), "utf-8")
    changed = generate.write(first, last, at, copy)
    assert (changed.changed, changed.version) == (True, TABLE.version + 1)
    assert generate.check(copy) == changed.content_id
    t = session_table_from_document(json.loads((copy / generate.TABLE_FILE).read_text("utf-8")))
    covered = t.ex_dividend_dates("SPY", CalendarDate.of(2027, 3, 1), CalendarDate.of(2027, 3, 31))
    assert (covered.kind, [str(d) for d in covered.dates]) == ("COVERED", ["2027-03-19"])
    beyond = t.ex_dividend_dates("SPY", CalendarDate.of(2027, 6, 1), CalendarDate.of(2027, 7, 1))
    assert beyond.kind == "NOT_COVERED"


def test_an_ex_dividend_date_without_its_source_is_refused(copy: Path) -> None:
    path = copy / generate.EX_DIVIDEND_FILE
    ex = json.loads(path.read_text("utf-8"))
    ex["tables"] = [
        {
            "underlying": "SPY",
            "covered_from": "2027-01-01",
            "covered_to": "2027-06-30",
            "dates": [{"date": "2027-03-19", "retrieved_on": "2027-01-04"}],
        }
    ]
    path.write_text(json.dumps(ex), "utf-8")
    with pytest.raises(GranivanError) as caught:
        generate.read_ex_dividend(path)
    assert caught.value.code == "SCHEMA_INVALID"


# ---- the generator's refusals ----------------------------------------------------------------


def _sessions(first: str, last: str) -> list[Session]:
    equity, index = library.library_sessions(CalendarDate.parse(first), CalendarDate.parse(last))
    return merge(equity, index)


def test_a_holiday_the_facts_do_not_name_fails_the_generator() -> None:
    sessions = [s for s in _sessions("2026-01-01", "2026-12-31") if str(s.date) != "2026-08-03"]
    with pytest.raises(GranivanError) as caught:
        check_facts(sessions, CalendarDate.of(2026, 1, 1), CalendarDate.of(2026, 12, 31))
    assert caught.value.code == "CALENDAR_FACT_MISMATCH"
    assert "MK-17" in str(caught.value)


def test_an_early_close_the_facts_do_not_name_fails_the_generator() -> None:
    sessions = [
        Session(s.date, s.open, s.close, True, s.index_close) if str(s.date) == "2027-07-02" else s
        for s in _sessions("2027-01-01", "2027-12-31")
    ]
    with pytest.raises(GranivanError) as caught:
        check_facts(sessions, CalendarDate.of(2027, 1, 1), CalendarDate.of(2027, 12, 31))
    assert "MK-18" in str(caught.value)


def test_a_year_without_its_fact_fails_the_generator() -> None:
    with pytest.raises(GranivanError) as caught:
        check_facts([], CalendarDate.of(2028, 1, 1), CalendarDate.of(2028, 12, 31))
    assert caught.value.code == "CALENDAR_FACT_MISMATCH"


def test_calendars_that_disagree_fail_the_generator() -> None:
    equity, index = library.library_sessions(
        CalendarDate.of(2026, 12, 1), CalendarDate.of(2026, 12, 31)
    )
    with pytest.raises(GranivanError):
        merge(equity, index[1:])
    first = index[0]
    moved = LibrarySession(first.date, first.open.plus_micros(60_000_000), first.close, False)
    with pytest.raises(GranivanError):
        merge(equity, (moved, *index[1:]))


def test_a_holiday_shifted_quarterly_expiry_is_the_session_before() -> None:
    def at(d: str) -> Session:
        i = Instant.parse(f"{d}T14:30:00.000000Z")
        return Session(CalendarDate.parse(d), i, i.plus_micros(1), False, i.plus_micros(2))

    # A March whose third Friday (2031-03-21) and the Thursday before are not sessions.
    days = [at(d) for d in ("2031-03-18", "2031-03-19", "2031-03-24", "2031-03-25")]
    quarterly, post = quarterly_flags(days)
    assert ([str(d) for d in quarterly], [str(d) for d in post]) == (["2031-03-19"], ["2031-03-24"])


def test_a_library_other_than_the_pinned_version_is_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(library, "LIBRARY_VERSION", "0.0.1")
    with pytest.raises(GranivanError) as caught:
        library.library_sessions(CalendarDate.of(2026, 1, 1), CalendarDate.of(2026, 1, 31))
    assert caught.value.code == "CALENDAR_FACT_MISMATCH"


def test_the_library_is_pinned_exactly_and_keeps_its_mit_notice() -> None:
    pyproject = (Path(__file__).resolve().parents[1] / "pyproject.toml").read_text("utf-8")
    assert f'"pandas-market-calendars=={library.LIBRARY_VERSION}"' in pyproject
    meta = metadata(library.LIBRARY)
    assert (meta["Version"], meta["License"]) == (library.LIBRARY_VERSION, "MIT")
    licence_files = [str(f) for f in files(library.LIBRARY) or [] if f.name == "LICENSE"]
    assert licence_files, "the installed distribution carries its LICENSE"
