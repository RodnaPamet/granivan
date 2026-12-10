"""Quantity (Step 0b2, G1); twin of packages/core/src/quantity.ts.

A signed integer count of contracts or shares within ±(2^63 - 1), serialised as a scale-0
decimal string. "2.5" is QUANTITY_FRACTIONAL; "2.0" is QUANTITY_INVALID (an integer, but
not canonical). ``bool`` is refused wherever an int is taken.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, Literal, TypeGuard, final

from granivan_core.decimal_string import DecimalString, assert_decimal_string
from granivan_core.decimals import ValueCoercionError

QUANTITY_INVALID: Final = "QUANTITY_INVALID"
QUANTITY_FRACTIONAL: Final = "QUANTITY_FRACTIONAL"
QUANTITY_UNIT_MISMATCH: Final = "QUANTITY_UNIT_MISMATCH"
QUANTITY_OUT_OF_RANGE: Final = "QUANTITY_OUT_OF_RANGE"

QuantityUnit = Literal["CONTRACT", "SHARE"]
QUANTITY_UNITS: Final[tuple[QuantityUnit, ...]] = ("CONTRACT", "SHARE")
QUANTITY_MAX: Final = 2**63 - 1


class QuantityError(ValueError):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


def is_quantity_unit(value: object) -> TypeGuard[QuantityUnit]:
    return type(value) is str and value in QUANTITY_UNITS


def _check_range(n: int) -> int:
    if not -QUANTITY_MAX <= n <= QUANTITY_MAX:
        raise QuantityError(QUANTITY_OUT_OF_RANGE, str(n))
    return n


def _int(value: object, what: str) -> int:
    if type(value) is not int:
        raise QuantityError(QUANTITY_INVALID, f"{what} must be an int")
    return value


@final
@dataclass(frozen=True, slots=True, eq=False)
class Quantity:
    unit: QuantityUnit
    count: int

    @staticmethod
    def of(unit: object, count: int) -> Quantity:
        if not is_quantity_unit(unit):
            raise QuantityError(QUANTITY_INVALID, f"{unit!r} is not a quantity unit")
        return Quantity(unit, _check_range(_int(count, "a count")))

    @staticmethod
    def contracts(n: int) -> Quantity:
        return Quantity.of("CONTRACT", n)

    @staticmethod
    def shares(n: int) -> Quantity:
        return Quantity.of("SHARE", n)

    @staticmethod
    def parse(unit: object, text: object) -> Quantity:
        """Grammar (DECIMAL_STRING_INVALID), then the fraction, then the range."""
        s = assert_decimal_string(text)
        whole, dot, fraction = s.partition(".")
        if dot:
            integral = fraction.strip("0") == ""
            code = QUANTITY_INVALID if integral else QUANTITY_FRACTIONAL
            raise QuantityError(code, f"{s} is not a whole count written as one")
        return Quantity.of(unit, int(whole))

    def _same(self, other: Quantity) -> Quantity:
        if self.unit != other.unit:
            raise QuantityError(QUANTITY_UNIT_MISMATCH, f"{self.unit} against {other.unit}")
        return other

    def __add__(self, other: Quantity) -> Quantity:
        return Quantity(self.unit, _check_range(self.count + self._same(other).count))

    def __sub__(self, other: Quantity) -> Quantity:
        return Quantity(self.unit, _check_range(self.count - self._same(other).count))

    def __neg__(self) -> Quantity:
        return Quantity(self.unit, -self.count)

    def __abs__(self) -> Quantity:
        return Quantity(self.unit, abs(self.count))

    def __mul__(self, ratio: int) -> Quantity:
        if type(ratio) is not int:
            return NotImplemented
        return Quantity(self.unit, _check_range(self.count * ratio))

    def times_ratio(self, ratio: int) -> Quantity:
        return Quantity(self.unit, _check_range(self.count * _int(ratio, "a ratio")))

    def compare(self, other: Quantity) -> int:
        o = self._same(other).count
        return -1 if self.count < o else 1 if self.count > o else 0

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Quantity):
            return NotImplemented
        return self.compare(other) == 0

    def __hash__(self) -> int:
        return hash((self.unit, self.count))

    def __bool__(self) -> bool:
        raise ValueCoercionError("Quantity")

    def sign(self) -> int:
        return -1 if self.count < 0 else 1 if self.count > 0 else 0

    def is_zero(self) -> bool:
        return self.count == 0

    def to_canonical(self) -> DecimalString:
        return DecimalString(str(self.count))
