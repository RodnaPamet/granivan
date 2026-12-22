"""The BAG builder (Step 1b2 item 3; IB-12, IB-13; G5, G1): one guaranteed combination at a
limit, 2 to 4 legs, ratios reduced, an explicit action and open or close on every leg, and
the sign of the net limit in each of the two forms probe (a) chooses between."""

from __future__ import annotations

from typing import Any, cast

import pytest
from google.protobuf import json_format
from ib_async._proto.orders import createPlaceOrderRequestProto

from granivan_broker_ibkr import bag
from granivan_broker_ibkr.bag import (
    PRICE_FORM,
    SIGN_FACT,
    BagRefusedError,
    build_bag,
    price_effect_of,
    reduced_ratios,
    sign_convention_problem,
)
from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS
from granivan_core.decimals import Dec

ACCOUNT = FAKE_ACCOUNTS["@fake-paper"]


def leg(
    con: int, side: str, strike: str, intent: str = "OPEN", ratio: int = 1, right: str = "PUT"
) -> dict[str, object]:
    return {
        "contract": {
            "broker_ids": {"ibkr": str(con)},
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
        },
        "side": side,
        "ratio": ratio,
        "position_intent": intent,
    }


def request(**over: object) -> dict[str, object]:
    base: dict[str, object] = {
        "account_ref": "paper-main",
        "client_order_id": "paper-0-entry-1",
        "order_type": "LIMIT",
        "legs": [leg(700001, "SELL", "600.000"), leg(700002, "BUY", "595.000")],
        "quantity": "2",
        "net_limit": {"currency": "USD", "price": "1.25"},
        "price_effect": "CREDIT",
        "time_in_force": "DAY",
    }
    return {**base, **over}


def wire(b: bag.Bag) -> dict[str, Any]:
    return json_format.MessageToDict(createPlaceOrderRequestProto(7, b.contract, b.order))


def legs_on_the_wire(b: bag.Bag) -> list[tuple[int, str, int, int]]:
    w = wire(b)
    return [
        (int(x["conId"]), x["action"], int(x["ratio"]), int(x["openClose"]))
        for x in w["contract"]["comboLegs"]
    ]


# ---- one guaranteed combination at a limit -------------------------------------------------


def test_a_credit_spread_is_one_guaranteed_smart_bag_at_a_limit() -> None:
    b = build_bag(request(), account=ACCOUNT)
    w = wire(b)
    assert w["contract"]["secType"] == "BAG"
    assert w["contract"]["exchange"] == "SMART"
    assert w["contract"]["symbol"] == "SPY"
    o = w["order"]
    assert o["orderType"] == "LMT"
    assert "auxPrice" not in o and "trailStopPrice" not in o and "triggerPrice" not in o
    assert not o.get("whatIf", False)
    assert o["transmit"] is True
    assert not o.get("outsideRth", False)
    assert "smartComboRoutingParams" not in o  # guaranteed: no NonGuaranteed tag (IB-13)
    assert o["orderRef"] == "paper-0-entry-1"
    assert o["account"] == ACCOUNT
    assert o["tif"] == "DAY"
    assert o["totalQuantity"] == "2"


@pytest.mark.parametrize("tif", ["DAY", "GTC"])
def test_the_time_in_force_is_the_requests(tif: str) -> None:
    assert wire(build_bag(request(time_in_force=tif), account=ACCOUNT))["order"]["tif"] == tif


@pytest.mark.parametrize("order_type", ["MARKET", "STOP", "STOP_LIMIT", "market", ""])
def test_any_order_type_but_limit_is_never_built(order_type: str) -> None:
    with pytest.raises(BagRefusedError, match="other than limit"):
        build_bag(request(order_type=order_type), account=ACCOUNT)


def test_one_leg_is_refused_a_leg_is_never_sent_alone() -> None:
    with pytest.raises(BagRefusedError, match="at least 2 legs"):
        build_bag(request(legs=[leg(700001, "SELL", "600.000")]), account=ACCOUNT)


def test_five_legs_are_refused_and_four_are_built() -> None:
    four = [
        leg(700001, "SELL", "600.000"),
        leg(700002, "BUY", "595.000"),
        leg(700003, "SELL", "640.000", right="CALL"),
        leg(700004, "BUY", "645.000", right="CALL"),
    ]
    assert len(build_bag(request(legs=four), account=ACCOUNT).legs) == 4
    five = [*four, leg(700005, "BUY", "650.000", right="CALL")]
    with pytest.raises(BagRefusedError, match="at most 4 legs"):
        build_bag(request(legs=five), account=ACCOUNT)


def test_a_conid_named_by_two_legs_is_refused() -> None:
    with pytest.raises(BagRefusedError, match="two legs"):
        build_bag(
            request(legs=[leg(700001, "SELL", "600.000"), leg(700001, "BUY", "600.000")]),
            account=ACCOUNT,
        )


def test_a_leg_without_its_ibkr_conid_is_refused() -> None:
    no_id = leg(700002, "BUY", "595.000")
    cast(dict[str, object], no_id["contract"])["broker_ids"] = {"alpaca": "SPY270115P00595000"}
    with pytest.raises(BagRefusedError, match="conId"):
        build_bag(request(legs=[leg(700001, "SELL", "600.000"), no_id]), account=ACCOUNT)


# ---- ratios and actions --------------------------------------------------------------------


def test_leg_ratios_are_reduced_by_their_greatest_common_divisor() -> None:
    assert reduced_ratios([2, 2]) == [1, 1]
    assert reduced_ratios([2, 4]) == [1, 2]
    assert reduced_ratios([3, 1]) == [3, 1]
    b = build_bag(
        request(
            legs=[leg(700001, "SELL", "600.000", ratio=2), leg(700002, "BUY", "595.000", ratio=2)]
        ),
        account=ACCOUNT,
    )
    assert [r for (_c, _a, r, _o) in legs_on_the_wire(b)] == [1, 1]


@pytest.mark.parametrize("bad", [0, -1])
def test_a_ratio_below_one_is_refused(bad: int) -> None:
    with pytest.raises(BagRefusedError):
        reduced_ratios([bad, 1])


def test_every_leg_has_an_explicit_action_and_open_or_close() -> None:
    b = build_bag(request(price_effect="DEBIT"), account=ACCOUNT)
    assert legs_on_the_wire(b) == [(700001, "SELL", 1, 1), (700002, "BUY", 1, 1)]
    close = build_bag(
        request(
            price_effect="DEBIT",
            legs=[leg(700001, "BUY", "600.000", "CLOSE"), leg(700002, "SELL", "595.000", "CLOSE")],
        ),
        account=ACCOUNT,
    )
    assert legs_on_the_wire(close) == [(700001, "BUY", 1, 2), (700002, "SELL", 1, 2)]
    assert all(oc in (1, 2) for (_c, _a, _r, oc) in legs_on_the_wire(close))
    missing = leg(700002, "BUY", "595.000")
    del missing["side"]
    with pytest.raises(BagRefusedError, match="BUY or SELL"):
        build_bag(request(legs=[leg(700001, "SELL", "600.000"), missing]), account=ACCOUNT)


# ---- the sign of the net limit -------------------------------------------------------------


def test_the_default_form_is_sell_positive_and_no_sign_fact_is_recorded_yet() -> None:
    # Probe (a) has not run: the start refuses on paper until its fact file is named.
    assert PRICE_FORM == "SELL_POSITIVE"
    assert SIGN_FACT is None
    assert sign_convention_problem("paper") is not None


def test_sell_positive_credit_is_a_sell_of_the_reversed_legs_at_a_positive_limit() -> None:
    b = build_bag(request(), account=ACCOUNT, form="SELL_POSITIVE")
    assert wire(b)["order"]["action"] == "SELL"
    assert wire(b)["order"]["lmtPrice"] == 1.25
    # Selling the combination reverses each leg: the legs as asked are SELL 600, BUY 595.
    assert legs_on_the_wire(b) == [(700001, "BUY", 1, 1), (700002, "SELL", 1, 1)]


def test_sell_positive_debit_is_a_buy_of_the_legs_as_asked() -> None:
    b = build_bag(
        request(
            price_effect="DEBIT",
            net_limit={"currency": "USD", "price": "0.40"},
            legs=[leg(700001, "BUY", "600.000", "CLOSE"), leg(700002, "SELL", "595.000", "CLOSE")],
        ),
        account=ACCOUNT,
        form="SELL_POSITIVE",
    )
    assert (wire(b)["order"]["action"], wire(b)["order"]["lmtPrice"]) == ("BUY", 0.4)
    assert legs_on_the_wire(b) == [(700001, "BUY", 1, 2), (700002, "SELL", 1, 2)]


def test_buy_negative_credit_is_a_buy_at_a_negative_limit() -> None:
    b = build_bag(request(), account=ACCOUNT, form="BUY_NEGATIVE")
    assert (wire(b)["order"]["action"], wire(b)["order"]["lmtPrice"]) == ("BUY", -1.25)
    assert legs_on_the_wire(b) == [(700001, "SELL", 1, 1), (700002, "BUY", 1, 1)]


@pytest.mark.parametrize("form", ["SELL_POSITIVE", "BUY_NEGATIVE"])
@pytest.mark.parametrize("effect", ["CREDIT", "DEBIT"])
def test_a_credit_never_leaves_as_a_debit_nor_the_reverse(form: bag.PriceForm, effect: str) -> None:
    b = build_bag(request(price_effect=effect), account=ACCOUNT, form=form)
    o = wire(b)["order"]
    stated = price_effect_of(o["action"], Dec.parse(repr(o["lmtPrice"])))
    assert stated == effect
    # The legs IBKR fills, once the combination's action is applied, are the legs asked for.
    applied = [
        (c, a if o["action"] == "BUY" else {"BUY": "SELL", "SELL": "BUY"}[a])
        for (c, a, _r, _oc) in legs_on_the_wire(b)
    ]
    assert applied == [(700001, "SELL"), (700002, "BUY")]


# ---- money ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("price", "why"),
    [("-1.25", "negative"), ("1.255", "off the complex tick"), ("x", "not a decimal")],
)
def test_a_limit_that_is_negative_off_tick_or_not_a_decimal_is_refused(
    price: str, why: str
) -> None:
    with pytest.raises(BagRefusedError, match=why):
        build_bag(request(net_limit={"currency": "USD", "price": price}), account=ACCOUNT)


def test_a_limit_in_another_currency_is_refused() -> None:
    with pytest.raises(BagRefusedError, match="USD"):
        build_bag(request(net_limit={"currency": "EUR", "price": "1.25"}), account=ACCOUNT)


@pytest.mark.parametrize("quantity", ["0", "-1", "1.5", "1001"])
def test_a_quantity_that_is_not_a_whole_number_from_1_to_1000_is_refused(quantity: str) -> None:
    with pytest.raises(BagRefusedError, match="quantity"):
        build_bag(request(quantity=quantity), account=ACCOUNT)


def test_a_limit_whose_wire_float_does_not_read_back_is_refused() -> None:
    b = build_bag(request(), account=ACCOUNT)
    assert bag.wire_limit_problem(b.contract, b.order, Dec.parse("1.25"), Dec.parse("2")) is None
    # The same order held to another decimal: the wire's 1.25 is not 1.2500001.
    assert bag.wire_limit_problem(b.contract, b.order, Dec.parse("1.2500001"), Dec.parse("2"))


@pytest.mark.parametrize(
    ("field", "value"),
    [("orderType", "MKT"), ("orderType", "STP LMT"), ("orderType", "STP"), ("whatIf", True)],
)
def test_the_last_check_before_the_wire_refuses_any_order_but_a_limit(
    field: str, value: object
) -> None:
    # The builder only writes LMT; this is the check that would catch an edit that did not.
    b = build_bag(request(), account=ACCOUNT)
    setattr(b.order, field, value)
    assert (
        bag.wire_limit_problem(b.contract, b.order, Dec.parse("1.25"), Dec.parse("2"))
        == "an order that is not a limit, or a preview"
    )
