"""IBKR contracts and the broker contract's ContractId (Step 1b0 item 6; G2).

IBKR states an option's symbol, trading class, expiry, right, strike, multiplier, currency
and conId, but not its exercise style, its settlement, its settlement time or the tick table
that governs it. A ContractId has no defaults (G2), so those terms come from a reviewed
table, one row per underlying this service serves, as py/broker_alpaca's does
(py/broker_alpaca contract_specs.py). SPY is the only row: American, physically settled,
100 shares, PM-settled (MK-5); pennies at every price (MK-7, the tick table named by its
date, registered by Step 2d). An underlying the table lacks, a trading class other than the
row's root, or a multiplier or currency other than the row's is refused, never guessed.

A contract without a conId is found by its OCC symbol (``option_by_local_symbol``,
``resolve_contracts``), and the answer is held to the requested terms the same way.

A requested contract reaches IBKR by its conId alone (``broker_ids["ibkr"]``). Before a
quote is asked for, the service reads the conId's contract details and holds them to the
requested terms (``same_terms``), so a conId of another contract is refused
(BROKER_REQUEST_INVALID) rather than priced.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from ib_async.contract import Contract, Stock

from granivan_broker_ibkr.numbers import NumberRefusedError, to_dec
from granivan_core.contract_id import ContractId, ContractIdError

IBKR_BROKER_ID: Final = "ibkr"
SMART: Final = "SMART"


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

_RIGHTS: Final = {"P": "PUT", "PUT": "PUT", "C": "CALL", "CALL": "CALL"}


class ContractRefusedError(ValueError):
    """An IBKR contract that is not an option of this service's table, or not as stated."""


def _expiry(text: str) -> str:
    # IBKR's lastTradeDateOrContractMonth of an option is YYYYMMDD.
    if len(text) != 8 or not text.isdigit():
        raise ContractRefusedError("an option expiry that is not YYYYMMDD")
    return f"{text[0:4]}-{text[4:6]}-{text[6:8]}"


def contract_from_ib(c: Contract) -> ContractId:
    """The ContractId of an IBKR option contract, under its underlying's table row."""
    if c.secType != "OPT":
        raise ContractRefusedError("not an option")
    spec = CONTRACT_SPECS.get(c.symbol)
    if spec is None or c.tradingClass not in ("", spec.root):
        raise ContractRefusedError("an option outside the contract table")
    right = _RIGHTS.get(c.right)
    if right is None:
        raise ContractRefusedError("an option right IBKR did not state")
    if c.currency != spec.currency or c.conId <= 0:
        raise ContractRefusedError("another currency, or no conId")
    try:
        multiplier = to_dec(c.multiplier)
        strike = to_dec(c.strike)
        if multiplier.compare(to_dec(spec.multiplier)) != 0:
            raise ContractRefusedError("a multiplier other than the table's")
        return ContractId.parse(
            {
                "broker_ids": {IBKR_BROKER_ID: str(c.conId)},
                "expiry": _expiry(c.lastTradeDateOrContractMonth),
                "multiplier": {"amount": spec.multiplier, "currency": spec.currency},
                "right": right,
                "root": spec.root,
                "settlement": spec.settlement,
                "settlement_time": spec.settlement_time,
                "strike": {"currency": spec.currency, "price": strike.to_fixed(3)},
                "style": spec.style,
                "tick_table": {
                    "effective_from": spec.tick_table_effective_from,
                    "name": spec.tick_table_name,
                },
                "underlying": spec.underlying,
            }
        )
    except (NumberRefusedError, ContractIdError, ValueError) as e:
        if isinstance(e, ContractRefusedError):
            raise
        raise ContractRefusedError("the contract does not make a ContractId") from None


def con_id_of(cid: ContractId) -> int:
    """The IBKR conId a requested contract names (BROKER_REQUEST_INVALID upstream if none)."""
    named = cid.broker_ids.get(IBKR_BROKER_ID)
    if named is None or not named.isdigit() or len(named) > 12 or int(named) <= 0:
        raise ContractRefusedError("a contract without an IBKR conId")
    if CONTRACT_SPECS.get(cid.underlying) is None:
        raise ContractRefusedError("an underlying outside the contract table")
    return int(named)


def option_by_con_id(con_id: int) -> Contract:
    return Contract(conId=con_id, exchange=SMART)


def option_by_local_symbol(local_symbol: str) -> Contract:
    """An option asked for by its OCC symbol, IBKR's ``localSymbol`` (MK-28: padded).

    The symbol's root names the table row, whose underlying and currency go with it; the
    strike travels inside the symbol, as text, so no float carries it (G1).
    """
    spec = CONTRACT_SPECS.get(local_symbol[:6].rstrip(" "))
    if spec is None:
        raise ContractRefusedError("an underlying outside the contract table")
    return Contract(
        secType="OPT",
        symbol=spec.underlying,
        localSymbol=local_symbol,
        exchange=SMART,
        currency=spec.currency,
    )


def stock_of(symbol: str) -> Contract:
    """The underlying of a table row, on SMART in its currency."""
    spec = CONTRACT_SPECS.get(symbol)
    if spec is None:
        raise ContractRefusedError("an underlying outside the contract table")
    return Stock(spec.underlying, SMART, spec.currency)


def same_terms(a: ContractId, b: ContractId) -> bool:
    """Two contracts with the same terms, whatever broker ids each names."""

    def terms(c: ContractId) -> dict[str, object]:
        return {k: v for k, v in c.to_canonical().items() if k != "broker_ids"}

    return terms(a) == terms(b)
