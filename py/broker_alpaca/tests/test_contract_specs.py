"""Contracts from Alpaca's symbols: the terms come from the table, never the symbol (G2)."""

from __future__ import annotations

import pytest

from granivan_broker_alpaca.contract_specs import (
    CONTRACT_SPECS,
    SymbolRefusedError,
    contract_from_symbol,
    symbol_of,
)

SPY = CONTRACT_SPECS["SPY"]


def test_a_spy_symbol_makes_the_full_contract_and_comes_back() -> None:
    cid = contract_from_symbol(SPY, "SPY261218P00600500")
    c = cid.to_canonical()
    assert c["multiplier"] == {"amount": "100.00", "currency": "USD"}
    assert (c["style"], c["settlement"], c["settlement_time"]) == ("AMERICAN", "PHYSICAL", "PM")
    assert c["strike"] == {"currency": "USD", "price": "600.500"}
    assert symbol_of(cid) == "SPY261218P00600500"


@pytest.mark.parametrize(
    "symbol",
    ["QQQ261218P00600000", "SPY  261218P00600000", "SPY261218X00600000", "SPY261318P00600000", ""],
)
def test_a_symbol_of_another_root_or_out_of_form_is_refused(symbol: str) -> None:
    with pytest.raises(SymbolRefusedError):
        contract_from_symbol(SPY, symbol)


def test_a_contract_with_other_terms_or_another_alpaca_id_has_no_symbol() -> None:
    cid = contract_from_symbol(SPY, "SPY261218P00600000")
    c = cid.to_canonical()
    from granivan_core.contract_id import ContractId

    for changed in [
        {**c, "multiplier": {"amount": "10.00", "currency": "USD"}},
        {**c, "style": "EUROPEAN"},
        {**c, "tick_table": {"effective_from": "2026-01-01", "name": "penny-all-prices"}},
        {**c, "broker_ids": {"alpaca": "SPY261218C00600000"}},
        {**c, "underlying": "QQQ", "root": "QQQ"},
    ]:
        assert symbol_of(ContractId.parse(changed)) is None
    assert symbol_of(ContractId.parse({**c, "broker_ids": {"ibkr": "1"}})) == "SPY261218P00600000"
