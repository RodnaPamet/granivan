"""The skeleton strategy v0 and its rules twin (Step 1c items 2 to 7).

Snapshots are built by granivan_quant.testing from the test-only session fixture
(tests/fixtures/sessions/session-table.test-only.json) and stated test quotes.
"""

from __future__ import annotations

import copy
import json
import random
from pathlib import Path
from typing import Any, cast

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from granivan_core.canonical_json import canonical_json_text
from granivan_core.generated.candidate_set import CandidateSet
from granivan_quant.ids import IdentityLeg, candidate_id, snapshot_id
from granivan_quant.parameters import Parameters, load_parameters, parameters_from_document
from granivan_quant.skeleton import choose, generate
from granivan_quant.testing import IB36_FEE_ROW, Put, SnapshotSpec, build_snapshot, spy_contract

ROOT = Path(__file__).resolve().parents[3]
TABLE: dict[str, Any] = json.loads(
    (ROOT / "tests/fixtures/sessions/session-table.test-only.json").read_text("utf-8")
)
PARAMS = load_parameters(ROOT / "py/quant/skeleton/spy_skeleton.json")
ENTRY = "2026-12-14"
AS_OF = "2026-12-14T15:30:00.000000Z"

# The dev day's chain (deploy/dev/days/2026-12-14.json), 2026-12-18 puts, test values.
DEV_PUTS = [
    Put("2026-12-18", "570", "0.49", "0.53", "-0.14"),
    Put("2026-12-18", "575", "0.68", "0.72", "-0.15"),
    Put("2026-12-18", "580", "0.99", "1.03", "-0.17"),
    Put("2026-12-18", "585", "1.40", "1.45", "-0.21"),
    Put("2026-12-18", "590", "1.95", "2.01", "-0.26"),
]


def snap(**overrides: Any) -> dict[str, object]:
    fields: dict[str, Any] = {"as_of": AS_OF, "entry_date": ENTRY, "table": TABLE, "puts": DEV_PUTS}
    fields.update(overrides)
    return build_snapshot(SnapshotSpec(**fields))


def run(snapshot: dict[str, object], params: Parameters = PARAMS) -> tuple[Any, Any]:
    cs = generate(snapshot, snapshot_id(snapshot), params, IB36_FEE_ROW)
    CandidateSet.model_validate(cs)
    return cs, choose(cs, params)


def by_short(cs: Any) -> dict[str, Any]:
    return {c["legs"][0]["contract"]["strike"]["price"]: c for c in cs["candidates"]}


def reasons(cs: Any) -> list[tuple[str, str | None, str]]:
    return [(s["expiry"], s["short_strike"], s["reason"]) for s in cs["skipped"]]


def test_the_dev_day_selects_short_575_long_570() -> None:
    cs, rc = run(snap())
    cands = by_short(cs)
    # 602.38 x 0.97 = 584.3086: shorts 575 and 580 qualify; 570 has no lower strike.
    assert sorted(cands) == ["575.000", "580.000"]
    assert ("2026-12-18", "570.000", "NO_LOWER_STRIKE") in reasons(cs)
    c = cands["575.000"]
    assert rc["outcome"] == "SELECTED" and rc["candidate_id"] == c["candidate_id"]
    assert [leg["side"] for leg in c["legs"]] == ["SELL", "BUY"]
    assert c["legs"][1]["contract"]["strike"]["price"] == "570.000"
    assert c["width"] == {"currency": "USD", "price": "5.000"}
    assert c["net_price"]["natural"] == {"currency": "USD", "price": "0.15"}
    assert c["net_price"]["mid"] == {"currency": "USD", "price": "0.190"}
    assert c["net_price"]["strategy_bound"] == c["net_price"]["natural"]
    assert c["risk"]["max_loss"] == {"amount": "485.00", "currency": "USD"}
    assert c["risk"]["max_profit"] == {"amount": "15.00", "currency": "USD"}
    assert c["risk"]["break_even"] == {"currency": "USD", "price": "574.850"}
    assert c["risk"]["net_delta"] == "0.01"
    assert c["days_to_expiry"] == 4
    # IB-36: two orders, each max(0.65 x 2 contracts, 1.00) = 1.30.
    assert c["costs"]["cost_round_trip"] == {"amount": "2.60", "currency": "USD"}
    assert c["costs"]["half_spread_at_entry"] == {"amount": "4.00", "currency": "USD"}
    # 50% of 0.15 rounded down to the 0.01 tick.
    assert c["exits"]["profit_take_limit"] == {"currency": "USD", "price": "0.07"}
    # The trading day before expiry (the ex-dividend date is the expiry itself), 15:30 ET.
    assert c["exits"]["time_exit_session"] == "2026-12-17"
    assert c["exits"]["time_exit_at"] == "2026-12-17T20:30:00.000000Z"
    assert c["exits"]["time_exit_rule"] == "BEFORE_EXPIRY"
    assert c["licence"] == "ALPACA_MSA" and c["plumbing_only"] is True
    assert rc["eligible"] == [c["candidate_id"], cands["580.000"]["candidate_id"]]


def test_the_same_snapshot_gives_the_same_bytes_and_the_same_pick() -> None:
    a = run(snap())
    b = run(copy.deepcopy(snap()))
    assert canonical_json_text(a[0]) == canonical_json_text(b[0])
    assert a[1] == b[1]


def test_candidate_ids_exclude_the_snapshot() -> None:
    """Two snapshots with other quotes and another as_of: the same structure, the same id."""
    other_puts = [
        Put(p.expiry, p.strike, p.bid, "0.60" if p.strike == "570" else p.ask, p.delta)
        for p in DEV_PUTS
    ]
    s1 = snap()
    s2 = snap(as_of="2026-12-14T16:45:00.000000Z", puts=other_puts, underlying_bid="601.10")
    assert snapshot_id(s1) != snapshot_id(s2)
    c1, c2 = by_short(run(s1)[0]), by_short(run(s2)[0])
    assert c1["575.000"]["candidate_id"] == c2["575.000"]["candidate_id"]
    assert c1["575.000"]["net_price"] != c2["575.000"]["net_price"]
    legs = [
        IdentityLeg(spy_contract("2026-12-18", "575"), 1, "SELL"),
        IdentityLeg(spy_contract("2026-12-18", "570"), 1, "BUY"),
    ]
    assert c1["575.000"]["candidate_id"] == candidate_id(PARAMS.version, legs)


@settings(max_examples=40, deadline=None)
@given(
    strikes=st.lists(st.integers(540, 600), min_size=2, max_size=8, unique=True),
    bids=st.lists(st.sampled_from(["0.40", "0.60", "0.90"]), min_size=8, max_size=8),
    order=st.randoms(use_true_random=False),
)
def test_candidate_ids_property_distinct_structures_distinct_ids(
    strikes: list[int], bids: list[str], order: random.Random
) -> None:
    """Over generated chains: every id is its structure's alone, and the same structures
    keep their ids when the chain comes in another order on a later snapshot."""
    strikes = sorted(strikes)
    puts = [Put("2026-12-18", str(k), bids[i], "0.95", "-0.10") for i, k in enumerate(strikes)]
    cs = run(snap(puts=puts))[0]
    ids = [c["candidate_id"] for c in cs["candidates"]]
    assert len(set(ids)) == len(ids)
    shuffled = list(puts)
    order.shuffle(shuffled)
    again = run(snap(puts=shuffled, as_of="2026-12-14T17:00:00.000000Z"))[0]
    assert [c["candidate_id"] for c in again["candidates"]] == ids


@pytest.mark.parametrize("strike", ["570", "575", "580"])
def test_a_held_leg_is_never_proposed(strike: str) -> None:
    held = spy_contract("2026-12-18", strike)
    # A broker alias does not hide the leg: the position carries none.
    held["broker_ids"] = {}
    cs, rc = run(snap(held=[held]))
    for c in cs["candidates"]:
        for leg in c["legs"]:
            assert leg["contract"]["strike"]["price"] != f"{strike}.000"
    assert any(s["reason"] == "LEG_HELD" for s in cs["skipped"])
    if rc["candidate_id"] is not None:
        chosen = next(c for c in cs["candidates"] if c["candidate_id"] == rc["candidate_id"])
        assert all(leg["contract"]["strike"]["price"] != f"{strike}.000" for leg in chosen["legs"])


@settings(max_examples=40, deadline=None)
@given(held=st.sets(st.sampled_from(["570", "575", "580", "585", "590"]), min_size=1, max_size=5))
def test_held_legs_property_over_generated_positions(held: set[str]) -> None:
    cs, rc = run(snap(held=[spy_contract("2026-12-18", k) for k in sorted(held)]))
    used = {leg["contract"]["strike"]["price"] for c in cs["candidates"] for leg in c["legs"]}
    assert not used & {f"{k}.000" for k in held}
    if rc["candidate_id"] is not None:
        assert rc["candidate_id"] in {c["candidate_id"] for c in cs["candidates"]}


def test_a_leg_in_a_working_order_is_never_proposed() -> None:
    cs, rc = run(snap(working=[spy_contract("2026-12-18", "570")]))
    assert ("2026-12-18", "575.000", "LEG_IN_WORKING_ORDER") in reasons(cs)
    assert rc["candidate_id"] == by_short(cs)["580.000"]["candidate_id"]


def test_on_a_13_00_close_the_time_exit_is_12_30_et() -> None:
    """Golden: entry Monday 2026-12-21, expiry Monday 2026-12-28. The trading day before
    expiry is Thursday 2026-12-24, which closes at 13:00 ET (18:00Z): the exit is 30 minutes
    before, 12:30 ET (17:30Z), never 15:30 ET."""
    puts = [
        Put("2026-12-28", k, b, a, d)
        for k, b, a, d in [("560", "0.40", "0.45", "-0.08"), ("565", "0.60", "0.64", "-0.10")]
    ]
    cs, rc = run(snap(as_of="2026-12-21T15:00:00.000000Z", entry_date="2026-12-21", puts=puts))
    (c,) = cs["candidates"]
    assert c["exits"]["time_exit_session"] == "2026-12-24"
    assert c["exits"]["time_exit_at"] == "2026-12-24T17:30:00.000000Z"
    assert c["exits"]["time_exit_rule"] == "BEFORE_EXPIRY"
    assert rc["candidate_id"] == c["candidate_id"]


def test_an_expiry_whose_time_exit_falls_on_the_entry_day_is_skipped() -> None:
    """Entry Wednesday 2026-11-25, expiry Friday 2026-11-27: Thanksgiving is closed, so the
    trading day before expiry is the entry day itself."""
    puts = [
        Put("2026-11-27", k, b, a, "-0.10")
        for k, b, a in [("560", "0.40", "0.45"), ("565", "0.60", "0.64")]
    ]
    cs, rc = run(snap(as_of="2026-11-25T15:00:00.000000Z", entry_date="2026-11-25", puts=puts))
    assert cs["candidates"] == []
    assert reasons(cs) == [("2026-11-27", None, "TIME_EXIT_ON_ENTRY_DAY")]
    assert rc == {
        "outcome": "NO_TRADE",
        "candidate_id": None,
        "no_trade_reason": "NO_CANDIDATE",
        "eligible": [],
        "rejected": [],
    }


def test_an_ex_dividend_date_in_the_life_moves_the_exit_earlier() -> None:
    ex = [
        {
            "underlying": "SPY",
            "covered_from": "2026-12-01",
            "covered_to": "2026-12-31",
            "dates": ["2026-12-17"],
        }
    ]
    cs, _ = run(snap(ex_dividend=ex))
    c = by_short(cs)["575.000"]
    assert c["exits"]["time_exit_session"] == "2026-12-16"
    assert c["exits"]["time_exit_rule"] == "BEFORE_EX_DIVIDEND"


def test_an_ex_dividend_date_on_the_entry_day_skips_the_expiry() -> None:
    ex = [
        {
            "underlying": "SPY",
            "covered_from": "2026-12-01",
            "covered_to": "2026-12-31",
            "dates": ["2026-12-14"],
        }
    ]
    cs, _ = run(snap(ex_dividend=ex))
    assert reasons(cs) == [("2026-12-18", None, "TIME_EXIT_ON_ENTRY_DAY")]


@pytest.mark.parametrize(
    "ex",
    [
        [],
        [
            {
                "underlying": "SPY",
                "covered_from": "2026-12-15",
                "covered_to": "2026-12-31",
                "dates": [],
            }
        ],
        [
            {
                "underlying": "SPY",
                "covered_from": "2026-12-01",
                "covered_to": "2026-12-17",
                "dates": [],
            }
        ],
        [
            {
                "underlying": "QQQ",
                "covered_from": "2026-12-01",
                "covered_to": "2026-12-31",
                "dates": [],
            }
        ],
    ],
    ids=["no table", "starts after entry", "ends before expiry", "another underlying"],
)
def test_a_structure_whose_life_the_ex_dividend_table_does_not_cover_is_not_entered(
    ex: list[dict[str, object]],
) -> None:
    cs, rc = run(snap(ex_dividend=ex))
    assert cs["candidates"] == []
    assert reasons(cs) == [("2026-12-18", None, "EX_DIVIDEND_NOT_COVERED")]
    assert rc["outcome"] == "NO_TRADE"


def test_expiries_outside_the_range_or_not_listed_are_skipped() -> None:
    puts = [
        Put("2026-12-15", "570", "0.10", "0.12", "-0.05"),  # 1 day
        Put("2026-12-15", "575", "0.20", "0.22", "-0.07"),
        Put("2027-01-15", "570", "4.00", "4.10", "-0.20"),  # 32 days
        Put("2027-01-15", "575", "4.50", "4.60", "-0.22"),
        *DEV_PUTS,
    ]
    cs, _ = run(snap(puts=puts))
    assert ("2026-12-15", None, "OUTSIDE_DAYS_TO_EXPIRY") in reasons(cs)
    assert ("2027-01-15", None, "OUTSIDE_DAYS_TO_EXPIRY") in reasons(cs)
    # A day the table lists no SPY expiry on.
    table = copy.deepcopy(TABLE)
    for row in table["sessions"]:
        if row["date"] == "2026-12-18":
            row["expiries"] = []
            for oc in row["option_close"]:
                oc["expiring_close"] = None
    cs, _ = run(snap(table=table))
    assert reasons(cs) == [("2026-12-18", None, "NOT_AN_EXPIRY")]


def test_missing_crossed_or_creditless_quotes_are_skipped() -> None:
    puts = [
        Put("2026-12-18", "565", "0.30", "0.34", "-0.12"),
        Put("2026-12-18", "570", None, "0.53", "-0.14"),
        Put("2026-12-18", "575", "0.40", "0.72", "-0.15"),  # its long leg, 570, has no bid
        Put("2026-12-18", "580", "0.70", "0.60", "-0.17"),  # crossed
    ]
    cs, rc = run(snap(puts=puts))
    assert ("2026-12-18", "580.000", "QUOTE_UNAVAILABLE") in reasons(cs)
    assert ("2026-12-18", "575.000", "QUOTE_UNAVAILABLE") in reasons(cs)
    assert ("2026-12-18", "570.000", "QUOTE_UNAVAILABLE") in reasons(cs)
    puts = [
        Put("2026-12-18", "570", "0.49", "0.80", "-0.14"),
        Put("2026-12-18", "575", "0.68", "0.72", "-0.15"),
    ]
    cs, rc = run(snap(puts=puts))
    assert reasons(cs) == [
        ("2026-12-18", "575.000", "NO_CREDIT"),
        ("2026-12-18", "570.000", "NO_LOWER_STRIKE"),
    ]
    assert rc["outcome"] == "NO_TRADE"


def test_no_underlying_bid_proposes_nothing() -> None:
    cs, rc = run(snap(underlying_bid=None))
    assert reasons(cs) == [("2026-12-18", None, "QUOTE_UNAVAILABLE")]
    assert rc["outcome"] == "NO_TRADE"


def test_a_null_delta_is_never_a_candidate_for_the_band() -> None:
    puts = [Put(p.expiry, p.strike, p.bid, p.ask, None) for p in DEV_PUTS]
    cs, rc = run(snap(puts=puts))
    assert len(cs["candidates"]) == 2
    assert all(
        c["short_delta"] is None and c["risk"]["net_delta"] is None for c in cs["candidates"]
    )
    assert rc["outcome"] == "NO_TRADE" and rc["no_trade_reason"] == "NO_CANDIDATE"
    assert {r["reason"] for r in rc["rejected"]} == {"DELTA_MISSING"}
    # One null delta: that candidate is rejected and the other selected, never defaulted.
    puts = [
        Put(p.expiry, p.strike, p.bid, p.ask, None if p.strike == "575" else p.delta)
        for p in DEV_PUTS
    ]
    cs, rc = run(snap(puts=puts))
    assert rc["candidate_id"] == by_short(cs)["580.000"]["candidate_id"]
    assert rc["rejected"] == [
        {"candidate_id": by_short(cs)["575.000"]["candidate_id"], "reason": "DELTA_MISSING"}
    ]


def _params(path: list[str], value: object) -> Parameters:
    doc = cast(dict[str, Any], copy.deepcopy(PARAMS.document))
    node: Any = doc
    for key in path[:-1]:
        node = node[key]
    node[path[-1]] = value
    return parameters_from_document(doc)


def test_the_rules_twin_rejects_by_band_width_and_minimum_credit_in_that_order() -> None:
    s = snap()
    _, rc = run(s, _params(["rules_twin", "short_delta_abs_max"], "0.16"))
    assert {r["reason"] for r in rc["rejected"]} == {"DELTA_OUTSIDE_BAND"}
    _, rc = run(s, _params(["rules_twin", "width_max"], {"currency": "USD", "price": "4.99"}))
    assert {r["reason"] for r in rc["rejected"]} == {"WIDTH_ABOVE_MAX"} and rc[
        "outcome"
    ] == "NO_TRADE"
    cs, rc = run(s, _params(["rules_twin", "credit_min"], {"currency": "USD", "price": "0.20"}))
    assert rc["rejected"] == [
        {"candidate_id": by_short(cs)["575.000"]["candidate_id"], "reason": "CREDIT_BELOW_MINIMUM"}
    ]
    assert rc["candidate_id"] == by_short(cs)["580.000"]["candidate_id"]


def test_ties_break_on_the_stated_order() -> None:
    # Equal deltas: the higher natural credit wins.
    puts = [
        Put("2026-12-18", "570", "0.49", "0.53", "-0.15"),
        Put("2026-12-18", "575", "0.68", "0.72", "-0.15"),
        Put("2026-12-18", "580", "0.99", "1.03", "-0.15"),
    ]
    cs, rc = run(snap(puts=puts))
    assert rc["candidate_id"] == by_short(cs)["580.000"]["candidate_id"]
    # Equal deltas and credits: the lower candidate id wins.
    puts = [
        Put("2026-12-18", "570", "0.40", "0.50", "-0.15"),
        Put("2026-12-18", "575", "0.70", "0.80", "-0.15"),
        Put("2026-12-18", "580", "1.00", "1.10", "-0.15"),
    ]
    cs, rc = run(snap(puts=puts))
    assert rc["candidate_id"] == min(c["candidate_id"] for c in cs["candidates"])
    # The nearest expiry first, whatever its delta.
    near = [
        Put("2026-12-17", k, b, a, "-0.19")
        for k, b, a in [("570", "0.30", "0.35"), ("575", "0.50", "0.55")]
    ]
    cs, rc = run(snap(puts=[*near, *DEV_PUTS]))
    chosen = next(c for c in cs["candidates"] if c["candidate_id"] == rc["candidate_id"])
    assert chosen["expiry"] == "2026-12-17"
