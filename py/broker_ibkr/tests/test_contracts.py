"""IBKR contracts to ContractIds under the reviewed table (Step 1b0 item 6; G2): what IBKR
does not state comes from the table, and what the table does not hold is refused."""

from __future__ import annotations

import pytest
from ib_async.contract import Contract, Option

from granivan_broker_ibkr.contracts import (
    ContractRefusedError,
    con_id_of,
    contract_from_ib,
    same_terms,
    stock_of,
)


def _put(**kw: object) -> Contract:
    c = Option("SPY", "20270115", 600.0, "P", "SMART", "100", "USD")
    c.conId = 700001
    c.tradingClass = "SPY"
    for k, v in kw.items():
        setattr(c, k, v)
    return c


def test_an_spy_option_takes_its_terms_from_the_table_and_its_conid_as_its_ibkr_id() -> None:
    cid = contract_from_ib(_put())
    assert cid.to_canonical() == {
        "broker_ids": {"ibkr": "700001"},
        "expiry": "2027-01-15",
        "multiplier": {"amount": "100.00", "currency": "USD"},
        "right": "PUT",
        "root": "SPY",
        "settlement": "PHYSICAL",
        "settlement_time": "PM",
        "strike": {"currency": "USD", "price": "600.000"},
        "style": "AMERICAN",
        "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
        "underlying": "SPY",
    }
    assert con_id_of(cid) == 700001


@pytest.mark.parametrize(
    "change",
    [
        {"symbol": "QQQ"},
        {"tradingClass": "SPYW"},
        {"multiplier": "10"},
        {"currency": "EUR"},
        {"right": ""},
        {"secType": "STK"},
        {"lastTradeDateOrContractMonth": "202701"},
        {"conId": 0},
        {"strike": float("nan")},
    ],
)
def test_a_contract_outside_the_table_or_not_fully_stated_is_refused(
    change: dict[str, object],
) -> None:
    with pytest.raises(ContractRefusedError):
        contract_from_ib(_put(**change))


def test_terms_compare_without_broker_ids_and_a_stock_is_only_a_table_row() -> None:
    a = contract_from_ib(_put())
    b = contract_from_ib(_put(conId=999))
    c = contract_from_ib(_put(right="C"))
    assert same_terms(a, b) and not same_terms(a, c)
    assert stock_of("SPY").symbol == "SPY"
    with pytest.raises(ContractRefusedError):
        stock_of("QQQ")
