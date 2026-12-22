"""ibkr-orders over recorded cassettes (Step 1b2 items 1 and 3 to 6; G5, G7, G8, G11, G49).

Every test replays a cassette into ib_async through ``FakeConnection``: no socket, no
gateway. The harness lists every frame ib_async sent that the cassette did not expect, so a
place, a modify or a cancel sent twice is always seen (G7). Money-path tests: never
quarantined (G51).
"""

from __future__ import annotations

from typing import cast

import pytest

from granivan_broker_ibkr.orders import ORDER_TOOLS, check_tool_table
from granivan_broker_ibkr.testing import ACCOUNT_REF, Replay, load, orders_replay
from granivan_core.clock import FixedClock
from granivan_core.generated.broker_tools import BROKER_TOOL_TABLE
from granivan_core.instant import Instant
from granivan_core.mcp.errors import BrokerContractError

REF = "paper-0-entry-1"
NEW_REF = "paper-0-entry-1r"


def leg(con: int, side: str, strike: str, intent: str = "OPEN") -> dict[str, object]:
    return {
        "contract": {
            "broker_ids": {"ibkr": str(con)},
            "expiry": "2027-01-15",
            "multiplier": {"amount": "100.00", "currency": "USD"},
            "right": "PUT",
            "root": "SPY",
            "settlement": "PHYSICAL",
            "settlement_time": "PM",
            "strike": {"currency": "USD", "price": strike},
            "style": "AMERICAN",
            "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
            "underlying": "SPY",
        },
        "side": side,
        "ratio": 1,
        "position_intent": intent,
    }


def credit_open(**over: object) -> dict[str, object]:
    order: dict[str, object] = {
        "account_ref": ACCOUNT_REF,
        "client_order_id": REF,
        "order_type": "LIMIT",
        "legs": [leg(700001, "SELL", "600.000"), leg(700002, "BUY", "595.000")],
        "quantity": "2",
        "net_limit": {"currency": "USD", "price": "1.25"},
        "price_effect": "CREDIT",
        "time_in_force": "DAY",
    }
    return {"order": {**order, **over}}


def debit_close() -> dict[str, object]:
    return credit_open(
        legs=[leg(700001, "BUY", "600.000", "CLOSE"), leg(700002, "SELL", "595.000", "CLOSE")],
        net_limit={"currency": "USD", "price": "0.40"},
        price_effect="DEBIT",
    )


def error_code(answer: dict[str, object]) -> str | None:
    err = answer.get("error")
    return None if err is None else cast(str, cast(dict[str, object], err)["code"])


def order_of(answer: dict[str, object]) -> dict[str, object]:
    assert "error" not in answer, answer
    return cast(dict[str, object], answer["order"])


def run(*cassettes: str, write_deadline_ms: int = 1_000) -> Replay:
    return orders_replay(*(load(c) for c in cassettes), write_deadline_ms=write_deadline_ms)


def sent(r: Replay, name: str) -> int:
    return r.sent.count(name)


# ---- the tool table (§3.5) -----------------------------------------------------------------


def test_the_tool_table_is_eight_reads_and_three_writes_each_the_contracts_kind() -> None:
    kinds = {row[0]: row[1] for row in BROKER_TOOL_TABLE}
    assert {t: kinds[t] for t in ORDER_TOOLS} == dict(ORDER_TOOLS)
    assert sorted(t for t, k in ORDER_TOOLS.items() if k == "write") == [
        "cancel_order",
        "place_order",
        "replace_order",
    ]
    # The account (ruling of 2026-12-22); no chain, no activities (IBKR's API has no such
    # feed), no untracked orders, no market hours, no conId lookup.
    assert "get_account" in ORDER_TOOLS
    for absent in (
        "get_activities",
        "get_option_chain",
        "get_untracked_orders",
        "get_market_hours",
        "resolve_contracts",
    ):
        assert absent not in ORDER_TOOLS
    r = run("orders_healthy")
    try:
        assert sorted(r.service.handlers()) == sorted(ORDER_TOOLS)
        assert (
            r.call("get_activities", {"since": "2026-12-21T00:00:00.000000Z"}).get("rpc_error")
            is not None
        )
    finally:
        r.close()


def test_a_tool_outside_the_table_stops_the_start() -> None:
    handlers: dict[str, object] = dict.fromkeys(ORDER_TOOLS, object())
    check_tool_table(handlers)
    with pytest.raises(BrokerContractError) as e:
        check_tool_table({**handlers, "get_activities": object()})
    assert e.value.code == "BROKER_TOOL_UNCLASSIFIED"
    with pytest.raises(BrokerContractError) as e:
        check_tool_table({k: v for k, v in handlers.items() if k != "cancel_order"})
    assert e.value.code == "BROKER_TOOL_DRIFT"


def test_preview_is_unsupported_and_reaches_no_gateway() -> None:
    r = run("orders_healthy")
    try:
        answer = r.call("preview_order", credit_open())
        assert answer["status"] == "UNSUPPORTED"
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


# ---- place_order -----------------------------------------------------------------------------


def test_a_credit_opening_order_is_sent_once_and_its_status_is_read_back() -> None:
    r = run("orders_place_credit_open")
    try:
        order = order_of(r.call("place_order", credit_open()))
        assert order["status"] == "ACCEPTED"
        assert order["client_order_id"] == REF
        assert order["price_effect"] == "CREDIT"
        assert order["net_limit"] == {"currency": "USD", "price": "1.25"}
        assert [
            (cast(dict[str, object], g)["side"]) for g in cast(list[object], order["legs"])
        ] == [
            "SELL",
            "BUY",
        ]
        assert sent(r, "PlaceOrderRequest") == 1
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_debit_closing_order_is_a_buy_of_the_legs_as_asked() -> None:
    r = run("orders_place_debit_close")
    try:
        order = order_of(r.call("place_order", debit_close()))
        assert (order["price_effect"], order["status"]) == ("DEBIT", "ACCEPTED")
        assert {
            cast(dict[str, object], g)["position_intent"] for g in cast(list[object], order["legs"])
        } == {"CLOSE"}
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_timeout_on_place_sends_one_request_and_answers_an_unknown_outcome() -> None:
    r = run("orders_place_timeout", write_deadline_ms=300)
    try:
        answer = r.call("place_order", credit_open())
        assert error_code(answer) == "BROKER_CALL_FAILED"
        detail = cast(str, cast(dict[str, object], answer["error"])["detail"])
        assert "outcome is not known" in detail
        assert sent(r, "PlaceOrderRequest") == 1
        assert r.problems == []
        # The same client order id again is refused by this session: never a second send.
        again = r.call("place_order", credit_open())
        assert error_code(again) == "BROKER_CLIENT_ORDER_ID_REUSED"
        assert sent(r, "PlaceOrderRequest") == 1
    finally:
        r.close()


def test_a_session_that_drops_after_the_place_is_an_unknown_outcome() -> None:
    r = run("orders_place_dropped_after_send")
    try:
        assert error_code(r.call("place_order", credit_open())) == "BROKER_CALL_FAILED"
        assert sent(r, "PlaceOrderRequest") == 1 and r.problems == []
    finally:
        r.close()


def test_no_status_is_taken_from_an_order_status_event_alone() -> None:
    # The event says Filled; the read says Submitted with nothing filled: the read decides.
    r = run("orders_place_status_event_says_filled")
    try:
        order = order_of(r.call("place_order", credit_open()))
        assert (order["status"], order["filled_quantity"]) == ("ACCEPTED", "0")
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_rejected_order_is_read_as_rejected_with_ibkrs_error_number() -> None:
    r = run("orders_place_rejected")
    try:
        answer = r.call("place_order", credit_open())
        assert error_code(answer) == "BROKER_ORDER_REJECTED"
        assert "error 201" in cast(str, cast(dict[str, object], answer["error"])["detail"])
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_an_echo_that_is_not_the_order_asked_for_is_an_unknown_outcome() -> None:
    # IBKR shows a debit where a credit was asked: never answered as placed.
    r = run("orders_place_echo_differs")
    try:
        assert error_code(r.call("place_order", credit_open())) == "BROKER_CALL_FAILED"
        assert r.problems == []
    finally:
        r.close()


def test_an_order_the_read_does_not_show_is_an_unknown_outcome_never_not_sent() -> None:
    r = run("orders_place_not_shown")
    try:
        assert error_code(r.call("place_order", credit_open())) == "BROKER_CALL_FAILED"
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_leg_whose_conid_names_another_contract_is_refused_before_the_place() -> None:
    r = run("orders_place_wrong_terms")
    try:
        assert error_code(r.call("place_order", credit_open())) == "BROKER_REQUEST_INVALID"
        assert sent(r, "PlaceOrderRequest") == 0
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


@pytest.mark.parametrize(
    ("over", "code"),
    [
        ({"legs": [leg(700001, "SELL", "600.000")]}, "BROKER_REQUEST_INVALID"),
        ({"net_limit": {"currency": "USD", "price": "1.255"}}, "BROKER_REQUEST_INVALID"),
        ({"account_ref": "paper-other"}, "BROKER_REQUEST_INVALID"),
        ({"order_type": "MARKET"}, "BROKER_REQUEST_INVALID"),
    ],
)
def test_a_request_the_builder_refuses_reaches_no_gateway(
    over: dict[str, object], code: str
) -> None:
    r = run("orders_healthy")
    try:
        assert error_code(r.call("place_order", credit_open(**over))) == code
        assert r.problems == [] and r.connections[0].finished
        assert r.service.first_bytes == 0  # type: ignore[union-attr]
    finally:
        r.close()


# ---- the restart window and the gateway -----------------------------------------------------


@pytest.mark.parametrize(
    ("tool", "args"),
    [
        ("place_order", credit_open()),
        ("cancel_order", {"client_order_id": REF}),
        (
            "replace_order",
            {
                "client_order_id": REF,
                "new_client_order_id": NEW_REF,
                "quantity": "2",
                "net_limit": {"currency": "USD", "price": "1.20"},
            },
        ),
    ],
)
def test_a_send_in_the_restart_window_is_refused_and_never_reaches_the_gateway(
    tool: str, args: dict[str, object]
) -> None:
    # 23:47 New York time: inside the 23:45 restart's window (5 minutes before, 20 after).
    clock = FixedClock(Instant.parse_rfc3339("2026-12-22T04:47:00Z", sub_micro="REFUSE"))
    r = orders_replay(load("orders_healthy"), clock=clock)
    try:
        assert error_code(r.call(tool, args)) == "GATEWAY_RESTART_WINDOW"
        assert r.sent == ["handshake", "StartApiRequest", "CurrentTimeRequest"]
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_gateway_that_is_down_before_the_write_refuses_it_with_nothing_sent() -> None:
    r = run("orders_drops_after_health", "orders_reconnect_not_started")
    try:
        assert error_code(r.call("place_order", credit_open())) == "GATEWAY_NOT_STARTED"
        assert sent(r, "PlaceOrderRequest") == 0 and r.problems == []
    finally:
        r.close()


def test_a_reconnect_onto_another_account_stops_the_service_and_sends_nothing() -> None:
    r = run("orders_drops_after_health", "orders_reconnect_wrong_account")
    try:
        assert error_code(r.call("place_order", credit_open())) == "GATEWAY_UNHEALTHY"
        assert r.service.stopped is not None
        assert error_code(r.call("place_order", credit_open())) == "GATEWAY_UNHEALTHY"
        assert sent(r, "PlaceOrderRequest") == 0 and r.problems == []
    finally:
        r.close()


# ---- cancel_order ---------------------------------------------------------------------------


def test_a_cancel_is_sent_once_and_its_status_is_read_back() -> None:
    r = run("orders_cancel")
    try:
        order = order_of(r.call("cancel_order", {"client_order_id": REF}))
        assert order["status"] == "CANCELED"
        assert sent(r, "CancelOrderRequest") == 1
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_a_timed_out_cancel_is_an_unknown_outcome_and_is_not_sent_again() -> None:
    r = run("orders_cancel_timeout", write_deadline_ms=300)
    try:
        assert error_code(r.call("cancel_order", {"client_order_id": REF})) == "BROKER_CALL_FAILED"
        assert sent(r, "CancelOrderRequest") == 1 and r.problems == []
    finally:
        r.close()


def test_a_cancel_of_an_unknown_id_is_not_found_and_sends_no_cancel() -> None:
    r = run("orders_not_found")
    try:
        assert (
            error_code(r.call("cancel_order", {"client_order_id": REF})) == "BROKER_ORDER_NOT_FOUND"
        )
        assert sent(r, "CancelOrderRequest") == 0 and r.problems == []
    finally:
        r.close()


def test_a_cancel_of_a_final_order_is_refused_and_sends_no_cancel() -> None:
    r = run("orders_cancel_final")
    try:
        assert (
            error_code(r.call("cancel_order", {"client_order_id": REF})) == "BROKER_ORDER_REJECTED"
        )
        assert sent(r, "CancelOrderRequest") == 0
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


# ---- replace_order and get_order ------------------------------------------------------------


def test_a_replace_modifies_in_place_and_both_ids_find_the_order() -> None:
    r = run("orders_replace")
    try:
        order = order_of(
            r.call(
                "replace_order",
                {
                    "client_order_id": REF,
                    "new_client_order_id": NEW_REF,
                    "quantity": "2",
                    "net_limit": {"currency": "USD", "price": "1.20"},
                },
            )
        )
        assert (order["client_order_id"], order["price_effect"]) == (NEW_REF, "CREDIT")
        assert order["net_limit"] == {"currency": "USD", "price": "1.20"}
        assert sent(r, "PlaceOrderRequest") == 1
        found = order_of(r.call("get_order", {"client_order_id": REF}))
        assert found["client_order_id"] == NEW_REF
        assert r.problems == [] and r.connections[0].finished
        reused = r.call(
            "replace_order",
            {
                "client_order_id": NEW_REF,
                "new_client_order_id": REF,
                "quantity": "2",
                "net_limit": {"currency": "USD", "price": "1.15"},
            },
        )
        assert error_code(reused) == "BROKER_CLIENT_ORDER_ID_REUSED"
    finally:
        r.close()


def test_get_order_reads_one_order_by_its_client_order_id() -> None:
    r = run("orders_get_order")
    try:
        order = order_of(r.call("get_order", {"client_order_id": REF}))
        assert (order["status"], order["licence"]) == ("ACCEPTED", "OWN")
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


def test_get_order_of_an_unknown_id_is_not_found() -> None:
    r = run("orders_not_found")
    try:
        assert error_code(r.call("get_order", {"client_order_id": REF})) == "BROKER_ORDER_NOT_FOUND"
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()


# ---- the account (the owner's ruling of 2026-12-22 on Step 1e2) ------------------------------


def test_the_account_is_read_on_the_order_session_and_carries_own() -> None:
    r = run("orders_account")
    try:
        answer = r.call("get_account")
    finally:
        r.close()
    assert {k: v for k, v in answer.items() if k != "as_of"} == {
        "broker": "ibkr",
        "account_ref": ACCOUNT_REF,
        "currency": "USD",
        "cash": {"amount": "100000.00", "currency": "USD"},
        "net_liquidation": {"amount": "102500.50", "currency": "USD"},
        "options_buying_power": {"amount": "80000.00", "currency": "USD"},
        "options_level": None,
        "licence": "OWN",
    }
    # The orders clientId (21) opened the session; one summary request, then its cancel.
    assert r.problems == [] and sent(r, "AccountSummaryRequest") == 1


@pytest.mark.parametrize("cassette", ["orders_account_timeout", "orders_account_other_account"])
def test_an_account_read_that_times_out_or_names_another_account_is_a_failed_read(
    cassette: str,
) -> None:
    # Never an empty or zero account (G18), and the request is not sent again (G7).
    r = run(cassette)
    try:
        answer = r.call("get_account")
    finally:
        r.close()
    assert error_code(answer) == "BROKER_CALL_FAILED"
    assert r.problems == [] and sent(r, "AccountSummaryRequest") == 1


def test_an_account_read_in_the_restart_window_fails_and_never_reaches_the_gateway() -> None:
    clock = FixedClock(Instant.parse_rfc3339("2026-12-22T04:40:00Z", sub_micro="REFUSE"))
    r = orders_replay(load("orders_healthy"), clock=clock)
    try:
        answer = r.call("get_account")
    finally:
        r.close()
    assert error_code(answer) == "BROKER_CALL_FAILED"
    assert "AccountSummaryRequest" not in r.sent


# ---- typed events: executions and commissions -----------------------------------------------


def test_every_execution_carries_its_execution_id_and_its_commission_by_that_id() -> None:
    r = run("orders_executions")
    try:
        answer = r.call("get_executions", {"cursor": None})
        rows = cast(list[dict[str, object]], answer["executions"])
        assert [x["execution_id"] for x in rows] == [
            "0000e1a7.0000b0c1.01.01",
            "0000e1a7.0000b0c2.01.01",
        ]
        assert all(x["client_order_id"] == REF for x in rows)
        # IBKR reported the first leg's commission only: the second has none, never zero.
        assert [x.get("commission") for x in rows] == [
            {"amount": "1.3567", "currency": "USD"},
            None,
        ]
        assert "commission" not in rows[1]
        assert r.problems == [] and r.connections[0].finished
    finally:
        r.close()
