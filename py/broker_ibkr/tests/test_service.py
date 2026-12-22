"""ibkr-read's tools over recorded cassettes (Step 1b0 items 3 and 5 to 7; G7, G17 to G19, G49).

Every test replays a cassette into ib_async through ``FakeConnection``: no socket, no
gateway. A tool's answer is checked against the contract's output model by the server
itself (an answer out of shape would be BROKER_CALL_FAILED), and every test that expects an
answer checks that ib_async sent exactly the frames the cassette expected: a request sent
twice is a problem the harness lists (G7).
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import cast

import pytest

from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS
from granivan_broker_ibkr.pacing import PacingGate
from granivan_broker_ibkr.service import TOOLS
from granivan_broker_ibkr.testing import ACCOUNT_REF, Replay, load, replay
from granivan_core.clock import FixedClock
from granivan_core.instant import Instant

CALL_FAILED = "BROKER_CALL_FAILED"
SINCE = {"since": "2026-12-21T00:00:00.000000Z"}


def _leg(con_id: int, right: str = "PUT", strike: str = "600.000") -> dict[str, object]:
    return {
        "broker_ids": {"ibkr": str(con_id)},
        "expiry": "2027-01-15",
        "multiplier": {"amount": "100.00", "currency": "USD"},
        "right": right,
        "root": "SPY",
        "settlement": "PHYSICAL",
        "settlement_time": "PM",
        "strike": {"currency": "USD", "price": strike},
        "style": "AMERICAN",
        "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
        "underlying": "SPY",
    }


def _quotes(*legs: dict[str, object], underlyings: list[str] | None = None) -> dict[str, object]:
    return {"contracts": list(legs), "underlyings": underlyings or []}


def _run(
    cassette: str, tool: str, args: Mapping[str, object] | None = None
) -> tuple[dict[str, object], Replay]:
    r = replay(load(cassette))
    try:
        return r.call(tool, args), r
    finally:
        r.close()


def _rows(answer: dict[str, object], key: str) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], answer[key])


def _failed(answer: dict[str, object]) -> bool:
    return (
        answer.get("error") is not None
        and cast(dict[str, object], answer["error"])["code"] == CALL_FAILED
    )


def test_the_server_lists_the_seven_read_tools_and_no_write_tool() -> None:
    r = replay(load("health_healthy"))
    try:
        assert sorted(r.service.handlers()) == sorted(TOOLS)
        assert r.call("place_order", {}).get("rpc_error") is not None
    finally:
        r.close()


# ---- get_account -------------------------------------------------------------------------


def test_the_account_reads_cash_net_liquidation_and_buying_power_and_carries_own() -> None:
    answer, r = _run("account", "get_account")
    assert r.problems == [] and r.connections[0].finished
    assert answer == {
        "broker": "ibkr",
        "as_of": "2026-12-21T15:00:00.000000Z",
        "account_ref": ACCOUNT_REF,
        "currency": "USD",
        "cash": {"amount": "100000.00", "currency": "USD"},
        "net_liquidation": {"amount": "102500.50", "currency": "USD"},
        "options_buying_power": {"amount": "80000.00", "currency": "USD"},
        "options_level": None,
        "licence": "OWN",
    }
    # The account id is compared, never answered.
    assert FAKE_ACCOUNTS["@fake-paper"] not in str(answer)


@pytest.mark.parametrize(
    "cassette", ["account_timeout", "account_refused", "account_other_account"]
)
def test_an_account_read_that_times_out_is_refused_or_names_another_account_fails(
    cassette: str,
) -> None:
    answer, r = _run(cassette, "get_account")
    assert _failed(answer)
    assert r.problems == []


# ---- get_positions -----------------------------------------------------------------------


def test_positions_carry_the_contract_the_average_price_per_share_and_own() -> None:
    answer, r = _run("positions", "get_positions")
    assert r.problems == [] and r.connections[0].finished
    (row,) = _rows(answer, "positions")  # the zero row of a position closed today is left out
    assert row["contract"] == _leg(700001)
    assert (row["quantity"], row["average_price"], row["licence"]) == (
        "-2",
        {"currency": "USD", "price": "1.30"},
        "OWN",
    )


def test_an_empty_answer_is_returned_only_when_ibkr_answered_one() -> None:
    answer, _r = _run("positions_empty", "get_positions")
    assert answer["positions"] == []


def test_a_timeout_is_a_failed_read_and_never_an_empty_list() -> None:
    # The same tool, the same empty account: only the missing answer differs (G18).
    for cassette, tool, args in [
        ("positions_timeout", "get_positions", None),
        ("open_orders_timeout", "get_open_orders", None),
        ("completed_orders_timeout", "get_completed_orders", SINCE),
        ("executions_timeout", "get_executions", {"cursor": None}),
        ("account_timeout", "get_account", None),
    ]:
        answer, r = _run(cassette, tool, args)
        assert _failed(answer), cassette
        assert "positions" not in answer and "orders" not in answer
        # The request went once and was not sent again after the deadline (G7).
        assert r.problems == [], cassette


def test_a_position_the_contract_cannot_state_fails_the_read() -> None:
    answer, _r = _run("positions_stock", "get_positions")
    assert _failed(answer)


# ---- orders ------------------------------------------------------------------------------


def test_an_open_combination_order_reads_its_legs_its_credit_and_own() -> None:
    answer, r = _run("open_orders", "get_open_orders")
    assert r.problems == [] and r.connections[0].finished
    (order,) = _rows(answer, "orders")
    assert order["client_order_id"] == "cyc-1.entry"
    assert order["broker_order_id"] == "1900000001"
    assert (order["status"], order["quantity"], order["filled_quantity"]) == ("ACCEPTED", "2", "0")
    assert (order["net_limit"], order["price_effect"]) == (
        {"currency": "USD", "price": "1.25"},
        "CREDIT",
    )
    legs = cast(list[dict[str, object]], order["legs"])
    assert [(leg["side"], leg["ratio"], leg["position_intent"]) for leg in legs] == [
        ("SELL", 1, "OPEN"),
        ("BUY", 1, "OPEN"),
    ]
    assert [leg["contract"] for leg in legs] == [_leg(700001), _leg(700002, strike="590.000")]
    assert order["licence"] == "OWN"


def test_no_open_order_is_an_empty_list_ibkr_answered() -> None:
    answer, _r = _run("open_orders_empty", "get_open_orders")
    assert answer["orders"] == []


def test_completed_orders_since_an_instant_carry_their_completed_time() -> None:
    answer, r = _run("completed_orders", "get_completed_orders", SINCE)
    assert r.problems == [] and r.connections[0].finished
    (order,) = _rows(answer, "orders")  # the order cancelled on 2026-12-18 is before `since`
    assert (order["status"], order["filled_quantity"]) == ("FILLED", "2")
    # 10:31:44 New York time is 15:31:44 UTC.
    assert order["updated_at"] == "2026-12-21T15:31:44.000000Z"


# ---- get_executions ----------------------------------------------------------------------


def test_executions_are_the_legs_fills_with_a_cursor() -> None:
    answer, r = _run("executions", "get_executions", {"cursor": None})
    assert r.problems == []
    rows = _rows(answer, "executions")
    assert [(e["execution_id"], e["side"], e["price"]) for e in rows] == [
        ("0000e1a7.6767b0c1.01.01", "SELL", {"currency": "USD", "price": "2.10"}),
        ("0000e1a7.6767b0c2.01.01", "BUY", {"currency": "USD", "price": "0.90"}),
    ]
    assert all(e["licence"] == "OWN" and e["client_order_id"] == "cyc-2.entry" for e in rows)
    assert rows[0]["at"] == "2026-12-21T15:31:44.000000Z"
    assert answer["next_cursor"] == "ibkr-exec:2"
    later, _r = _run("executions", "get_executions", {"cursor": "ibkr-exec:1"})
    assert [e["execution_id"] for e in _rows(later, "executions")] == ["0000e1a7.6767b0c2.01.01"]


def test_a_cursor_the_service_did_not_give_is_refused_before_anything_is_sent() -> None:
    answer, r = _run("health_healthy", "get_executions", {"cursor": "abc"})
    assert cast(dict[str, object], answer["error"])["code"] == "BROKER_REQUEST_INVALID"
    assert r.sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]


# ---- get_quotes --------------------------------------------------------------------------


def test_live_quotes_are_ok_tagged_ibkr_with_their_receipt_time() -> None:
    answer, r = _run(
        "quotes_live", "get_quotes", _quotes(_leg(700001), _leg(700002, strike="590.000"))
    )
    assert r.problems == [] and r.connections[0].finished
    first, second = _rows(answer, "option_quotes")
    assert (first["bid"], first["ask"], first["bid_size"], first["ask_size"]) == (
        "2.05",
        "2.15",
        "10",
        "12",
    )
    assert (second["bid"], second["ask"]) == ("0.85", "0.95")
    for q in (first, second):
        assert (q["src"], q["feed"], q["licence"], q["quality"], q["plumbing_only"]) == (
            "ibkr",
            "ibkr_realtime",
            "IBKR",
            "ok",
            False,
        )
        # IBKR's bid and ask carry no event time; the receipt time is the injected clock's.
        assert (q["quote_time"], q["receipt_time"]) == (None, "2026-12-21T15:00:00.000000Z")


@pytest.mark.parametrize(
    ("cassette", "feed"),
    [
        ("quotes_delayed", "ibkr_delayed"),
        ("quotes_frozen", "ibkr_frozen"),
        ("quotes_not_subscribed", "ibkr_realtime"),
    ],
)
def test_a_delayed_or_frozen_quote_is_refused_as_stale_with_no_price(
    cassette: str, feed: str
) -> None:
    answer, r = _run(cassette, "get_quotes", _quotes(_leg(700001)))
    assert r.problems == []
    (q,) = _rows(answer, "option_quotes")
    assert (q["quality"], q["feed"], q["licence"]) == ("stale", feed, "IBKR")
    assert (q["bid"], q["ask"], q["bid_size"], q["ask_size"]) == (None, None, None, None)


def test_a_one_sided_live_quote_is_unavailable_never_ok() -> None:
    answer, _r = _run("quotes_one_sided", "get_quotes", _quotes(_leg(700001)))
    (q,) = _rows(answer, "option_quotes")
    assert (q["quality"], q["bid"], q["ask"]) == ("unavailable", None, None)


def test_the_underlying_is_quoted_by_symbol() -> None:
    answer, r = _run("quotes_underlying", "get_quotes", _quotes(underlyings=["SPY"]))
    assert r.problems == []
    (q,) = _rows(answer, "underlying_quotes")
    assert (q["symbol"], q["bid"], q["ask"], q["quality"]) == ("SPY", "601.25", "601.27", "ok")


def test_a_quote_that_does_not_arrive_in_time_fails_the_read() -> None:
    answer, r = _run("quotes_timeout", "get_quotes", _quotes(_leg(700001)))
    assert _failed(answer) and r.problems == []


def test_a_conid_of_another_contract_is_refused_and_never_priced() -> None:
    answer, r = _run("quotes_other_terms", "get_quotes", _quotes(_leg(700001)))
    assert cast(dict[str, object], answer["error"])["code"] == "BROKER_REQUEST_INVALID"
    assert "MarketDataRequest" not in r.sent


@pytest.mark.parametrize(
    "args",
    [
        _quotes({**_leg(700001), "broker_ids": {"alpaca": "SPY270115P00600000"}}),
        _quotes({**_leg(700001), "underlying": "QQQ", "root": "QQQ"}),
        _quotes(underlyings=["QQQ"]),
    ],
)
def test_a_contract_outside_the_table_or_without_a_conid_is_refused_before_anything_is_sent(
    args: dict[str, object],
) -> None:
    answer, r = _run("health_healthy", "get_quotes", args)
    assert cast(dict[str, object], answer["error"])["code"] == "BROKER_REQUEST_INVALID"
    assert r.sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]


# ---- resolve_contracts ---------------------------------------------------------------------


def _bare(strike: str, right: str = "PUT") -> dict[str, object]:
    """A leg as the Observer picks it from Alpaca's chain: its terms, no IBKR conId."""
    return {
        **_leg(1, right, strike),
        "broker_ids": {"alpaca": f"SPY270115{right[0]}00{strike[:3]}000"},
    }


def _resolve(*contracts: dict[str, object]) -> dict[str, object]:
    return {"contracts": list(contracts)}


def test_contracts_are_resolved_by_their_occ_symbols_to_ibkrs_conids_in_the_order_asked() -> None:
    r = replay(load("resolve_two_legs"))
    try:
        answer = r.call("resolve_contracts", _resolve(_bare("600.000"), _bare("595.000")))
        again = r.call("resolve_contracts", _resolve(_bare("595.000")))
    finally:
        r.close()
    rows = _rows(answer, "contracts")
    assert [row["broker_ids"] for row in rows] == [
        {"alpaca": "SPY270115P00600000", "ibkr": "700001"},
        {"alpaca": "SPY270115P00595000", "ibkr": "700002"},
    ]
    for row, asked in zip(rows, (_bare("600.000"), _bare("595.000")), strict=True):
        assert {k: v for k, v in row.items() if k != "broker_ids"} == {
            k: v for k, v in asked.items() if k != "broker_ids"
        }
    assert answer["broker"] == "ibkr"
    # A conId once found is kept: the second lookup sends no request (G7, pacing).
    assert _rows(again, "contracts")[0]["broker_ids"] == {
        "alpaca": "SPY270115P00595000",
        "ibkr": "700002",
    }
    assert r.problems == [] and r.sent.count("ContractDataRequest") == 2


@pytest.mark.parametrize(
    "cassette",
    ["resolve_not_found", "resolve_timeout", "resolve_other_terms", "resolve_two_answers"],
)
def test_a_symbol_ibkr_does_not_state_as_one_contract_of_those_terms_fails_the_read(
    cassette: str,
) -> None:
    # No contract (error 200), no answer in time, another contract, or two: a failed read,
    # never a shorter list or a guessed conId (G18), and the request is not sent again (G7).
    answer, r = _run(cassette, "resolve_contracts", _resolve(_bare("600.000")))
    assert _failed(answer)
    assert r.problems == [] and r.sent.count("ContractDataRequest") == 1


def test_a_contract_that_names_another_conid_than_ibkrs_is_refused() -> None:
    named = {**_bare("600.000"), "broker_ids": {"ibkr": "799999"}}
    r = replay(load("resolve_two_legs"))
    try:
        answer = r.call("resolve_contracts", _resolve(named, _bare("595.000")))
    finally:
        r.close()
    assert cast(dict[str, object], answer["error"])["code"] == "BROKER_REQUEST_INVALID"


@pytest.mark.parametrize(
    "contract",
    [
        {**_leg(1), "underlying": "QQQ", "root": "QQQ", "broker_ids": {}},
        {**_leg(1), "strike": {"currency": "USD", "price": "600.0005"}, "broker_ids": {}},
    ],
)
def test_a_contract_outside_the_table_is_refused_before_anything_is_sent(
    contract: dict[str, object],
) -> None:
    answer, r = _run("health_healthy", "resolve_contracts", _resolve(contract))
    assert cast(dict[str, object], answer["error"])["code"] == "BROKER_REQUEST_INVALID"
    assert r.sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]


# ---- the pacing gate ---------------------------------------------------------------------


def test_the_pacing_gate_refuses_a_second_quote_of_one_contract_before_ibkr_sees_it() -> None:
    clock = FixedClock(Instant.parse_rfc3339("2026-12-21T15:00:00Z", sub_micro="REFUSE"))
    pacing = PacingGate(clock)
    r = replay(load("two_reads_of_one_contract"), clock=clock, pacing=pacing)
    try:
        first = r.call("get_quotes", _quotes(_leg(700001)))
        second = r.call("get_quotes", _quotes(_leg(700001)))
    finally:
        r.close()
    assert _rows(first, "option_quotes")[0]["quality"] == "ok"
    assert cast(dict[str, object], second["error"]) == {
        "code": CALL_FAILED,
        "detail": "ibkr-read refused the call: a pacing limit",
    }
    assert r.problems == [] and r.sent.count("MarketDataRequest") == 1
    assert pacing.refusals == 1


# ---- the restart window ------------------------------------------------------------------


@pytest.mark.parametrize(
    "at",
    [
        "2026-12-22T04:40:00Z",  # 23:40 New York, five minutes before the 23:45 restart
        "2026-12-22T04:59:00Z",  # 23:59, inside the twenty minutes after it
    ],
)
def test_inside_the_restart_window_every_read_fails_and_the_gateway_is_not_touched(at: str) -> None:
    clock = FixedClock(Instant.parse_rfc3339(at, sub_micro="REFUSE"))
    r = replay(load("health_healthy"), clock=clock)
    try:
        answers = [
            r.call(
                tool,
                SINCE
                if tool == "get_completed_orders"
                else {"cursor": None}
                if tool == "get_executions"
                else _quotes(_leg(700001))
                if tool == "get_quotes"
                else _resolve(_bare("600.000"))
                if tool == "resolve_contracts"
                else None,
            )
            for tool in TOOLS
        ]
    finally:
        r.close()
    for answer in answers:
        assert cast(dict[str, object], answer["error"]) == {
            "code": CALL_FAILED,
            "detail": "ibkr-read is inside the gateway's daily restart window",
        }
    assert r.sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]


# ---- reconnects --------------------------------------------------------------------------


def test_a_dropped_connection_is_opened_again_with_its_health_check_on_the_next_call() -> None:
    r = replay(load("drops_after_health"), load("reconnect_positions"))
    try:
        dropped = r.call("get_positions")
        answer = r.call("get_positions")
    finally:
        r.close()
    # The read in flight when the connection dropped failed; it was not sent again.
    assert _failed(dropped)
    assert answer["positions"] == []
    assert len(r.connections) == 2 and r.session.opens == 2
    assert r.connections[1].sent == [
        "handshake",
        "StartApiRequest",
        "CurrentTimeRequest",
        "PositionsRequest",
    ]
    assert r.problems == []


def test_a_reconnect_that_finds_another_account_stops_the_service() -> None:
    r = replay(load("drops_after_health"), load("reconnect_wrong_account"))
    try:
        answers = [r.call("get_positions"), r.call("get_positions"), r.call("get_account")]
    finally:
        r.close()
    assert all(_failed(a) for a in answers)
    stopped = r.service.stopped
    assert stopped is not None and stopped.state == "wrong_account"
    # Stopped, the service sends nothing more: no third connection, no read on the second.
    assert len(r.connections) == 2
    assert r.connections[1].sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]
