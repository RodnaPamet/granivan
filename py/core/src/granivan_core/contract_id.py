"""ContractId and notional (Step 0b2, G2; MK-1, MK-2, MK-3); twin of
packages/core/src/contract-id.ts.

Every field is required and none has a default: not the multiplier, the style, the
settlement or the settlement time. A refusal is CONTRACT_ID_INVALID with ``field`` and
``reason``, one per object, in a fixed order: a non-object ($), the first missing key in
key order, the first extra key in sorted order, then each field's validity in key order.
``notional`` is the only way from a price to money, computed in integers and never
rounded (NOTIONAL_INEXACT before the range). A ContractId is never built from an OCC
symbol: the multiplier comes from the broker's contract details. The lesson is
clearfills' policy.py, whose notional ignored the 100x multiplier; no code is copied.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Final, Literal, TypeGuard

from granivan_core.instant import CalendarDate
from granivan_core.money import (
    CURRENCY_MISMATCH,
    Currency,
    CurrencyError,
    Money,
)
from granivan_core.occ_symbol import RIGHTS, OccSymbol, Right, format_occ_symbol
from granivan_core.price import Price
from granivan_core.quantity import QUANTITY_UNIT_MISMATCH, Quantity, QuantityError
from granivan_core.tick_table import (
    TickTableRef,
    parse_tick_table_ref,
    tick_table_ref_to_canonical,
)

CONTRACT_ID_INVALID: Final = "CONTRACT_ID_INVALID"
NOTIONAL_INEXACT: Final = "NOTIONAL_INEXACT"

Style = Literal["EUROPEAN", "AMERICAN"]
Settlement = Literal["CASH", "PHYSICAL"]
SettlementTime = Literal["AM", "PM"]
STYLES: Final[tuple[Style, ...]] = ("EUROPEAN", "AMERICAN")
SETTLEMENTS: Final[tuple[Settlement, ...]] = ("CASH", "PHYSICAL")
SETTLEMENT_TIMES: Final[tuple[SettlementTime, ...]] = ("AM", "PM")
STRIKE_SCALE: Final = 3

CONTRACT_ID_KEYS: Final = (
    "broker_ids",
    "expiry",
    "multiplier",
    "right",
    "root",
    "settlement",
    "settlement_time",
    "strike",
    "style",
    "tick_table",
    "underlying",
)

_UNDERLYING_RE: Final = re.compile(r"[A-Z0-9][A-Z0-9.]{0,15}", re.ASCII)
_ROOT_RE: Final = re.compile(r"[A-Z0-9]{1,6}", re.ASCII)
_BROKER_NAME_RE: Final = re.compile(r"[a-z][a-z0-9_]{0,31}", re.ASCII)
_BROKER_ID_RE: Final = re.compile(r"[\x21-\x7e]{1,64}", re.ASCII)


class ContractIdError(ValueError):
    code: Final = CONTRACT_ID_INVALID

    def __init__(self, field_: str, reason: str) -> None:
        super().__init__(f"{CONTRACT_ID_INVALID}: {field_} {reason}")
        self.field = field_
        self.reason = reason


class NotionalError(ValueError):
    code: Final = NOTIONAL_INEXACT

    def __init__(self, detail: str) -> None:
        super().__init__(f"{NOTIONAL_INEXACT}: {detail}")


def _is_right(value: object) -> TypeGuard[Right]:
    return type(value) is str and value in RIGHTS


def _is_style(value: object) -> TypeGuard[Style]:
    return type(value) is str and value in STYLES


def _is_settlement(value: object) -> TypeGuard[Settlement]:
    return type(value) is str and value in SETTLEMENTS


def _is_settlement_time(value: object) -> TypeGuard[SettlementTime]:
    return type(value) is str and value in SETTLEMENT_TIMES


def _matches(value: object, pattern: re.Pattern[str]) -> TypeGuard[str]:
    return type(value) is str and pattern.fullmatch(value) is not None


def _broker_ids(value: object) -> dict[str, str]:
    if type(value) is not dict:
        raise ContractIdError("broker_ids", "INVALID")
    obj: dict[object, object] = value  # pyright: ignore[reportUnknownVariableType]
    out: dict[str, str] = {}
    for name, broker_id in obj.items():
        if not _matches(name, _BROKER_NAME_RE) or not _matches(broker_id, _BROKER_ID_RE):
            raise ContractIdError("broker_ids", "INVALID")
        out[name] = broker_id
    return out


@dataclass(frozen=True, slots=True)
class ContractId:
    underlying: str
    root: str
    expiry: CalendarDate
    strike: Price
    right: Right
    multiplier: Money
    style: Style
    settlement: Settlement
    settlement_time: SettlementTime
    tick_table: TickTableRef
    broker_ids: dict[str, str] = field(hash=False)

    @staticmethod
    def of(
        *,
        underlying: str,
        root: str,
        expiry: CalendarDate,
        strike: Price,
        right: Right,
        multiplier: Money,
        style: Style,
        settlement: Settlement,
        settlement_time: SettlementTime,
        tick_table: TickTableRef,
        broker_ids: dict[str, str],
    ) -> ContractId:
        """Every argument required, checked in key order; no defaults."""
        ids = _broker_ids(dict(broker_ids))
        if not isinstance(expiry, CalendarDate):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise ContractIdError("expiry", "INVALID")
        if not isinstance(multiplier, Money) or multiplier.sign() <= 0:  # pyright: ignore[reportUnnecessaryIsInstance]
            raise ContractIdError("multiplier", "INVALID")
        if not _is_right(right):
            raise ContractIdError("right", "INVALID")
        if not _matches(root, _ROOT_RE):
            raise ContractIdError("root", "INVALID")
        if not _is_settlement(settlement):
            raise ContractIdError("settlement", "INVALID")
        if not _is_settlement_time(settlement_time):
            raise ContractIdError("settlement_time", "INVALID")
        if (
            not isinstance(strike, Price)  # pyright: ignore[reportUnnecessaryIsInstance]
            or strike.currency != multiplier.currency
            or strike.scale != STRIKE_SCALE
            or strike.sign() <= 0
        ):
            raise ContractIdError("strike", "INVALID")
        if not _is_style(style):
            raise ContractIdError("style", "INVALID")
        try:
            ref = parse_tick_table_ref(tick_table_ref_to_canonical(tick_table))
        except (ValueError, AttributeError):
            raise ContractIdError("tick_table", "INVALID") from None
        if not _matches(underlying, _UNDERLYING_RE):
            raise ContractIdError("underlying", "INVALID")
        return ContractId(
            underlying,
            root,
            expiry,
            strike,
            right,
            multiplier,
            style,
            settlement,
            settlement_time,
            ref,
            ids,
        )

    @staticmethod
    def parse(json: object) -> ContractId:
        if type(json) is not dict:
            raise ContractIdError("$", "INVALID")
        obj: dict[str, object] = json  # pyright: ignore[reportUnknownVariableType]
        for k in CONTRACT_ID_KEYS:
            if k not in obj:
                raise ContractIdError(k, "MISSING")
        extra = sorted(k for k in obj if k not in CONTRACT_ID_KEYS)
        if extra:
            raise ContractIdError(extra[0], "EXTRA")
        ids = _broker_ids(obj["broker_ids"])
        try:
            expiry = CalendarDate.parse(obj["expiry"])
        except ValueError:
            raise ContractIdError("expiry", "INVALID") from None
        try:
            multiplier = Money.parse(obj["multiplier"])
        except ValueError:
            raise ContractIdError("multiplier", "INVALID") from None
        if multiplier.sign() <= 0:
            raise ContractIdError("multiplier", "INVALID")
        right, root = obj["right"], obj["root"]
        settlement, settlement_time = obj["settlement"], obj["settlement_time"]
        if not _is_right(right):
            raise ContractIdError("right", "INVALID")
        if not _matches(root, _ROOT_RE):
            raise ContractIdError("root", "INVALID")
        if not _is_settlement(settlement):
            raise ContractIdError("settlement", "INVALID")
        if not _is_settlement_time(settlement_time):
            raise ContractIdError("settlement_time", "INVALID")
        try:
            strike = Price.parse(obj["strike"])
        except ValueError:
            raise ContractIdError("strike", "INVALID") from None
        if (
            strike.currency != multiplier.currency
            or strike.scale != STRIKE_SCALE
            or strike.sign() <= 0
        ):
            raise ContractIdError("strike", "INVALID")
        style = obj["style"]
        if not _is_style(style):
            raise ContractIdError("style", "INVALID")
        try:
            tick_table = parse_tick_table_ref(obj["tick_table"])
        except ValueError:
            raise ContractIdError("tick_table", "INVALID") from None
        underlying = obj["underlying"]
        if not _matches(underlying, _UNDERLYING_RE):
            raise ContractIdError("underlying", "INVALID")
        return ContractId(
            underlying,
            root,
            expiry,
            strike,
            right,
            multiplier,
            style,
            settlement,
            settlement_time,
            tick_table,
            ids,
        )

    @property
    def currency(self) -> Currency:
        return self.multiplier.currency

    def to_canonical(self) -> dict[str, object]:
        return {
            "broker_ids": dict(sorted(self.broker_ids.items())),
            "expiry": str(self.expiry),
            "multiplier": self.multiplier.to_canonical(),
            "right": self.right,
            "root": self.root,
            "settlement": self.settlement,
            "settlement_time": self.settlement_time,
            "strike": self.strike.to_canonical(),
            "style": self.style,
            "tick_table": tick_table_ref_to_canonical(self.tick_table),
            "underlying": self.underlying,
        }

    def to_occ_symbol(self) -> OccSymbol:
        """The one direction allowed: a symbol from a contract."""
        symbol = OccSymbol(self.root, self.expiry, self.right, self.strike.value)
        format_occ_symbol(symbol, "PADDED")
        return symbol


def notional(contract: ContractId, quantity: Quantity, price: Price) -> Money:
    """price x multiplier x quantity, exactly, in integers; NOTIONAL_INEXACT, never rounded."""
    if quantity.unit != "CONTRACT":
        raise QuantityError(
            QUANTITY_UNIT_MISMATCH, f"a notional takes contracts, not {quantity.unit}"
        )
    if price.currency != contract.currency:
        raise CurrencyError(CURRENCY_MISMATCH, f"{price.currency} against {contract.currency}")
    k = price.value.fraction_digits()
    n = price.value.to_unscaled(k) * contract.multiplier.minor * quantity.count
    d = 10**k
    if n % d != 0:
        raise NotionalError(f"{price.text()} x {contract.multiplier.amount()} x {quantity.count}")
    return Money.of_minor(contract.currency, n // d)
