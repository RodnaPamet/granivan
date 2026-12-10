"""Price (Step 0b2, G1, G2); twin of packages/core/src/price.ts.

A decimal at a stated scale with its currency. The scale is part of the value: on the wire
it is stated by the string itself ({"currency": "USD", "price": "1.250"} has scale 3) and
kept, so a round trip is byte-exact. Signed prices are allowed. There is no ``__mul__``
and no method that returns Money: ``contract_id.notional`` is the only way to money.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, final

from granivan_core.decimal_string import DecimalString
from granivan_core.decimals import DECIMAL_MAX_SCALE, Dec, RoundingMode, ValueCoercionError
from granivan_core.money import Currency, assert_currency, assert_same_currency

PRICE_INVALID: Final = "PRICE_INVALID"
PRICE_SCALE_INVALID: Final = "PRICE_SCALE_INVALID"


class PriceError(ValueError):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


def _check_scale(value: Dec, scale: object) -> int:
    if (
        type(scale) is not int
        or not 0 <= scale <= DECIMAL_MAX_SCALE
        or value.fraction_digits() > scale
    ):
        raise PriceError(PRICE_SCALE_INVALID, f"{value} at scale {scale!r}")
    return scale


@final
@dataclass(frozen=True, slots=True, eq=False)
class Price:
    currency: Currency
    value: Dec
    scale: int

    @staticmethod
    def of(currency: object, value: Dec, scale: int) -> Price:
        c = assert_currency(currency)
        if not isinstance(value, Dec):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise PriceError(PRICE_INVALID, "the value must be a Dec")
        return Price(c, value, _check_scale(value, scale))

    @staticmethod
    def parse(json: object) -> Price:
        """{"currency", "price"}: shape, currency, decimal, stated scale, in that order."""
        if type(json) is not dict:
            raise PriceError(PRICE_INVALID, 'a price is an object {"currency", "price"}')
        obj: dict[str, object] = json  # pyright: ignore[reportUnknownVariableType]
        if (
            sorted(obj) != ["currency", "price"]
            or type(obj["currency"]) is not str
            or type(obj["price"]) is not str
        ):
            raise PriceError(PRICE_INVALID, 'a price has exactly "currency" and "price"')
        c = assert_currency(obj["currency"])
        text = str(obj["price"])
        value = Dec.parse(text)
        _, dot, fraction = text.partition(".")
        return Price(c, value, _check_scale(value, len(fraction) if dot else 0))

    @staticmethod
    def parse_as(currency: Currency, json: object) -> Price:
        p = Price.parse(json)
        assert_same_currency(currency, p.currency)
        return p

    def _same(self, other: Price) -> Price:
        assert_same_currency(self.currency, other.currency)
        return other

    def __add__(self, other: Price) -> Price:
        o = self._same(other)
        v = self.value.plus(o.value)
        return Price(self.currency, v, _check_scale(v, max(self.scale, o.scale)))

    def __sub__(self, other: Price) -> Price:
        o = self._same(other)
        v = self.value.minus(o.value)
        return Price(self.currency, v, _check_scale(v, max(self.scale, o.scale)))

    def __neg__(self) -> Price:
        return Price(self.currency, self.value.negated(), self.scale)

    def __abs__(self) -> Price:
        return Price(self.currency, self.value.abs(), self.scale)

    def times(self, factor: Dec, scale: int, *, mode: RoundingMode) -> Price:
        v = self.value.times(factor).round_to(scale, mode=mode)
        return Price(self.currency, v, _check_scale(v, scale))

    def rescaled(self, scale: int, *, mode: RoundingMode) -> Price:
        v = self.value.round_to(scale, mode=mode)
        return Price(self.currency, v, _check_scale(v, scale))

    def compare(self, other: Price) -> int:
        return self.value.compare(self._same(other).value)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Price):
            return NotImplemented
        return self.compare(other) == 0

    def __hash__(self) -> int:
        return hash((self.currency, self.value))

    def __bool__(self) -> bool:
        raise ValueCoercionError("Price")

    def sign(self) -> int:
        return self.value.sign()

    def is_zero(self) -> bool:
        return self.value.is_zero()

    def text(self) -> DecimalString:
        return self.value.to_fixed(self.scale)

    def to_canonical(self) -> dict[str, str]:
        return {"currency": self.currency, "price": self.text()}
