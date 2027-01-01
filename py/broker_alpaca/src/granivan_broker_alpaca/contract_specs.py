"""The contract terms Alpaca's market data does not carry, per underlying (Step 1b).

Alpaca's option snapshots and quotes are keyed by the OCC symbol alone, and a symbol carries
no multiplier, style, settlement or tick table, so a ContractId is never built from one
(G2; granivan_core.occ_symbol). alpaca-read takes those terms from this reviewed table, one
row per underlying it serves, and the symbol gives only the root, expiry, right and strike.
An underlying or a root the table does not hold is refused (BROKER_REQUEST_INVALID for an
underlying asked for; a chain row of another root is a failed read), never guessed.

SPY is the only row (the skeleton's underlying): American, physically settled, 100 shares,
PM-settled (MK-5); quoted in pennies at every price (MK-7, Cboe Rule 5.4 as updated
2026-11-16). The tick-table reference names that rule by its date; Step 2d registers the
table itself. A new row is a reviewed change with its facts, as this one is.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from granivan_core.contract_id import ContractId, ContractIdError
from granivan_core.occ_symbol import OccSymbolError, format_occ_symbol, parse_occ_symbol_from

ALPACA_BROKER_ID: Final = "alpaca"


@dataclass(frozen=True)
class ContractSpec:
    underlying: str
    root: str
    multiplier: str
    currency: str
    style: str
    settlement: str
    settlement_time: str
    tick_table_name: str
    tick_table_effective_from: str


CONTRACT_SPECS: Final[dict[str, ContractSpec]] = {
    "SPY": ContractSpec(
        underlying="SPY",
        root="SPY",
        multiplier="100.00",
        currency="USD",
        style="AMERICAN",
        settlement="PHYSICAL",
        settlement_time="PM",
        tick_table_name="penny-all-prices",
        tick_table_effective_from="2026-11-16",
    ),
}


class SymbolRefusedError(ValueError):
    """An Alpaca symbol that is not a contract of a known underlying's root."""


def contract_from_symbol(spec: ContractSpec, symbol: str) -> ContractId:
    """The ContractId of ``symbol`` under ``spec``; the symbol must be the spec's root and
    must come back from the ContractId unchanged."""
    try:
        occ = parse_occ_symbol_from("alpaca", symbol)
    except OccSymbolError:
        raise SymbolRefusedError("not an OCC symbol in Alpaca's form") from None
    if occ.root != spec.root:
        raise SymbolRefusedError("a symbol of another root")
    try:
        cid = ContractId.parse(
            {
                "broker_ids": {ALPACA_BROKER_ID: symbol},
                "expiry": str(occ.expiry),
                "multiplier": {"amount": spec.multiplier, "currency": spec.currency},
                "right": occ.right,
                "root": spec.root,
                "settlement": spec.settlement,
                "settlement_time": spec.settlement_time,
                "strike": {"currency": spec.currency, "price": occ.strike.to_fixed(3)},
                "style": spec.style,
                "tick_table": {
                    "effective_from": spec.tick_table_effective_from,
                    "name": spec.tick_table_name,
                },
                "underlying": spec.underlying,
            }
        )
    except ContractIdError:
        raise SymbolRefusedError("the symbol does not make a contract") from None
    if format_occ_symbol(cid.to_occ_symbol(), "COMPACT") != symbol:
        raise SymbolRefusedError("the symbol does not come back unchanged")
    return cid


def symbol_of(contract: ContractId) -> str | None:
    """The Alpaca symbol of a requested contract, when its terms are this table's, else None.

    The symbol is written from the contract (the one direction G2 allows); a contract whose
    broker_ids name an Alpaca symbol must name this one.
    """
    spec = CONTRACT_SPECS.get(contract.underlying)
    if spec is None or contract.root != spec.root:
        return None
    try:
        symbol = format_occ_symbol(contract.to_occ_symbol(), "COMPACT")
        expected = contract_from_symbol(spec, symbol)
    except (OccSymbolError, SymbolRefusedError):
        return None
    if {k: v for k, v in expected.to_canonical().items() if k != "broker_ids"} != {
        k: v for k, v in contract.to_canonical().items() if k != "broker_ids"
    }:
        return None
    named = contract.broker_ids.get(ALPACA_BROKER_ID)
    if named is not None and named != symbol:
        return None
    return symbol
