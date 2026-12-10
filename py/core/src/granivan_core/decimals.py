"""Dec: the one decimal type of py/core (Step 0b2, G1); twin of packages/core/src/decimal.ts.

This module is the only one that imports the standard ``decimal`` module (ruff TID251 bans
it elsewhere): operators on ``decimal.Decimal`` use the thread-local context, precision 28,
so a plain ``a + b`` anywhere else would round silently. Here every operation names its
context. ``CONTEXT`` is the one module-level context the step asks for: precision 34,
ROUND_HALF_EVEN, trapping InvalidOperation, DivisionByZero and Overflow. ``_EXACT`` is a
copy that also traps Inexact, so plus, minus and times are exact or refused: it raises
exactly when the exact result has more than 34 significant digits, the same predicate as
the TypeScript ``sd() > 34``.

The domain, as in TypeScript: at most 34 significant digits, at most 34 fraction digits in
the minimal form, and |v| < 10^34. Nothing rounds except ``round_to`` and ``divided_by``,
whose mode is keyword-only and required. ``divided_by`` is one integer algorithm
(``round_quotient``), written the same in both languages: the context's divide rounds to
its precision first (double rounding), so it is never used.
"""

from __future__ import annotations

import decimal
import re
from enum import StrEnum
from typing import Final, final

from granivan_core.decimal_string import (
    DECIMAL_STRING_INVALID,
    DECIMAL_STRING_PATTERN,
    DecimalString,
)

DECIMAL_PRECISION_EXCEEDED: Final = "DECIMAL_PRECISION_EXCEEDED"
DECIMAL_OUT_OF_RANGE: Final = "DECIMAL_OUT_OF_RANGE"
DECIMAL_DIVISION_BY_ZERO: Final = "DECIMAL_DIVISION_BY_ZERO"
DECIMAL_SCALE_EXCEEDED: Final = "DECIMAL_SCALE_EXCEEDED"
DECIMAL_SCALE_INVALID: Final = "DECIMAL_SCALE_INVALID"
VALUE_COERCION: Final = "VALUE_COERCION"

DECIMAL_PRECISION: Final = 34
DECIMAL_MAX_SCALE: Final = 34
DECIMAL_MAX_INPUT_LENGTH: Final = 72

CONTEXT: Final = decimal.Context(
    prec=34,
    rounding=decimal.ROUND_HALF_EVEN,
    traps=[decimal.InvalidOperation, decimal.DivisionByZero, decimal.Overflow],
)
_EXACT: Final = CONTEXT.copy()
_EXACT.traps[decimal.Inexact] = True

_PATTERN: Final = re.compile(DECIMAL_STRING_PATTERN, re.ASCII)
_LIMIT: Final = 10**34


class DecimalError(ValueError):
    """A refused decimal; ``code`` names the rule."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


class ValueCoercionError(TypeError):
    """A value class used as a number or a truth value."""

    code: Final = VALUE_COERCION

    def __init__(self, what: str) -> None:
        super().__init__(f"{VALUE_COERCION}: a {what} is not a number; use its methods")


class RoundingMode(StrEnum):
    HALF_EVEN = "HALF_EVEN"
    HALF_UP = "HALF_UP"
    HALF_DOWN = "HALF_DOWN"
    UP = "UP"
    DOWN = "DOWN"
    CEILING = "CEILING"
    FLOOR = "FLOOR"


# UP and DOWN are away from and toward zero; HALF_UP and HALF_DOWN break ties so.
_MODES: Final = {
    RoundingMode.HALF_EVEN: decimal.ROUND_HALF_EVEN,
    RoundingMode.HALF_UP: decimal.ROUND_HALF_UP,
    RoundingMode.HALF_DOWN: decimal.ROUND_HALF_DOWN,
    RoundingMode.UP: decimal.ROUND_UP,
    RoundingMode.DOWN: decimal.ROUND_DOWN,
    RoundingMode.CEILING: decimal.ROUND_CEILING,
    RoundingMode.FLOOR: decimal.ROUND_FLOOR,
}


def _mode(mode: object) -> RoundingMode:
    if type(mode) is not RoundingMode:
        try:
            return RoundingMode(mode)
        except ValueError:
            raise TypeError(f"{mode!r} is not a rounding mode") from None
    return mode


def assert_scale(scale: object) -> int:
    """A scale argument is an int in 0..34, checked before anything else."""
    if type(scale) is not int or not 0 <= scale <= DECIMAL_MAX_SCALE:
        raise DecimalError(DECIMAL_SCALE_INVALID, f"{scale!r} is not a scale in 0..34")
    return scale


def round_quotient(n: int, d: int, mode: RoundingMode) -> int:
    """n / d rounded once to an int by ``mode``; twin of the TypeScript roundQuotient.

    Truncation is toward zero, with explicit signs: Python's ``//`` floors, so it is never
    used on a signed value. The mode then uses the sign, 2|r| against |d|, and the parity
    of q.
    """
    mode = _mode(mode)
    if d == 0:
        raise DecimalError(DECIMAL_DIVISION_BY_ZERO, "division by zero")
    negative = (n < 0) != (d < 0)
    q, r = divmod(abs(n), abs(d))
    up = False
    if r != 0:
        twice = 2 * r
        ad = abs(d)
        if mode is RoundingMode.UP:
            up = True
        elif mode is RoundingMode.DOWN:
            up = False
        elif mode is RoundingMode.CEILING:
            up = not negative
        elif mode is RoundingMode.FLOOR:
            up = negative
        elif mode is RoundingMode.HALF_UP:
            up = twice >= ad
        elif mode is RoundingMode.HALF_DOWN:
            up = twice > ad
        else:
            up = twice > ad or (twice == ad and q % 2 == 1)
    magnitude = q + 1 if up else q
    return -magnitude if negative else magnitude


def _utf16_length(text: str) -> int:
    return sum(2 if ord(c) > 0xFFFF else 1 for c in text)


def _minimal(v: decimal.Decimal) -> tuple[int, int, int]:
    """(sign, coefficient, fraction digits) of the minimal form; zero is (0, 0, 0)."""
    t = v.as_tuple()
    exp = t.exponent
    if not isinstance(exp, int):
        raise DecimalError(DECIMAL_OUT_OF_RANGE, "not a finite decimal")
    coefficient = int("".join(str(digit) for digit in t.digits) or "0")
    if coefficient == 0:
        return 0, 0, 0
    while exp < 0 and coefficient % 10 == 0:
        coefficient //= 10
        exp += 1
    if exp > 0:
        coefficient *= 10**exp
        exp = 0
    return t.sign, coefficient, -exp


def _significant(coefficient: int) -> int:
    """From the first to the last non-zero digit; 1 for zero (decimal.js sd())."""
    if coefficient == 0:
        return 1
    s = str(coefficient).rstrip("0")
    return len(s)


@final
class Dec:
    """A finite decimal in the domain. Immutable; no arithmetic operators."""

    __slots__ = ("_coefficient", "_fd", "_sign")

    _sign: int
    _coefficient: int
    _fd: int

    def __init__(self, sign: int, coefficient: int, fraction_digits: int) -> None:
        # Private: use the static methods. Every instance is in minimal form, zero unsigned.
        object.__setattr__(self, "_sign", sign if coefficient else 0)
        object.__setattr__(self, "_coefficient", coefficient)
        object.__setattr__(self, "_fd", fraction_digits if coefficient else 0)

    def __setattr__(self, name: str, value: object) -> None:
        raise AttributeError("Dec is immutable")

    @staticmethod
    def _checked(v: decimal.Decimal, what: str) -> Dec:
        sign, coefficient, fd = _minimal(v)
        if _significant(coefficient) > DECIMAL_PRECISION:
            raise DecimalError(DECIMAL_PRECISION_EXCEEDED, f"{what} needs more than 34 digits")
        if coefficient >= _LIMIT * 10**fd or fd > DECIMAL_MAX_SCALE:
            raise DecimalError(DECIMAL_OUT_OF_RANGE, f"{what} is outside the decimal domain")
        return Dec(sign, coefficient, fd)

    @staticmethod
    def parse(text: object) -> Dec:
        """Length (72 UTF-16 units), grammar, precision, range, in that order. Never rounds."""
        if type(text) is not str:
            raise DecimalError(DECIMAL_STRING_INVALID, f"{type(text).__name__} is not a string")
        if _utf16_length(text) > DECIMAL_MAX_INPUT_LENGTH:
            raise DecimalError(DECIMAL_OUT_OF_RANGE, "a decimal string longer than 72 units")
        if _PATTERN.fullmatch(text) is None:
            raise DecimalError(DECIMAL_STRING_INVALID, f"{text!r} is not a decimal string")
        return Dec._checked(decimal.Decimal(text), repr(text))

    @staticmethod
    def from_integer(n: int) -> Dec:
        if type(n) is not int:
            raise TypeError("from_integer takes an int")
        return Dec._checked(decimal.Decimal(n), str(n))

    @staticmethod
    def from_unscaled(unscaled: int, scale: int) -> Dec:
        """unscaled x 10^-scale, exactly."""
        assert_scale(scale)
        if type(unscaled) is not int:
            raise TypeError("from_unscaled takes an int")
        sign = 1 if unscaled < 0 else 0
        digits = tuple(int(c) for c in str(abs(unscaled)))
        return Dec._checked(decimal.Decimal((sign, digits, -scale)), f"{unscaled}e-{scale}")

    def as_decimal(self) -> decimal.Decimal:
        """The value as a ``decimal.Decimal``, for later py/quant interop."""
        digits = tuple(int(c) for c in str(self._coefficient))
        return decimal.Decimal((1 if self._sign else 0, digits, -self._fd))

    def _exact(self, op: str, other: Dec) -> Dec:
        a, b = self.as_decimal(), other.as_decimal()
        try:
            if op == "plus":
                r = _EXACT.add(a, b)
            elif op == "minus":
                r = _EXACT.subtract(a, b)
            else:
                r = _EXACT.multiply(a, b)
        except decimal.Inexact:
            raise DecimalError(DECIMAL_PRECISION_EXCEEDED, f"{self} {op} {other}") from None
        return Dec._checked(r, f"{self} {op} {other}")

    def plus(self, other: Dec) -> Dec:
        return self._exact("plus", other)

    def minus(self, other: Dec) -> Dec:
        return self._exact("minus", other)

    def times(self, other: Dec) -> Dec:
        return self._exact("times", other)

    def negated(self) -> Dec:
        return Dec(0 if self._sign else 1, self._coefficient, self._fd)

    def abs(self) -> Dec:
        return Dec(0, self._coefficient, self._fd)

    def divided_by(self, divisor: Dec, scale: int, *, mode: RoundingMode) -> Dec:
        """self / divisor at ``scale`` fraction digits, rounded once from the exact quotient."""
        assert_scale(scale)
        mode = _mode(mode)
        if divisor.is_zero():
            raise DecimalError(DECIMAL_DIVISION_BY_ZERO, f"{self} / 0")
        ca, ea = self._signed_coefficient(), self._fd
        cb, eb = divisor._signed_coefficient(), divisor._fd
        shift = eb - ea + scale
        n = ca * 10**shift if shift >= 0 else ca
        d = cb if shift >= 0 else cb * 10 ** (-shift)
        q = round_quotient(n, d, mode)
        return Dec._checked(Dec._decimal_of(q, scale), f"{self} / {divisor}")

    @staticmethod
    def _decimal_of(unscaled: int, scale: int) -> decimal.Decimal:
        sign = 1 if unscaled < 0 else 0
        return decimal.Decimal((sign, tuple(int(c) for c in str(abs(unscaled))), -scale))

    def round_to(self, scale: int, *, mode: RoundingMode) -> Dec:
        """Rounds once to ``scale`` fraction digits; the value itself when it already fits."""
        assert_scale(scale)
        mode = _mode(mode)
        if self._fd <= scale:
            return self
        exp = decimal.Decimal((0, (1,), -scale))
        r = self.as_decimal().quantize(exp, rounding=_MODES[mode], context=CONTEXT)
        return Dec._checked(r, f"{self} rounded to {scale}")

    def _signed_coefficient(self) -> int:
        return -self._coefficient if self._sign else self._coefficient

    def compare(self, other: Dec) -> int:
        k = max(self._fd, other._fd)
        a = self._signed_coefficient() * 10 ** (k - self._fd)
        b = other._signed_coefficient() * 10 ** (k - other._fd)
        return -1 if a < b else 1 if a > b else 0

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Dec):
            return NotImplemented
        return self.compare(other) == 0

    def __hash__(self) -> int:
        return hash((self._sign, self._coefficient, self._fd))

    def __bool__(self) -> bool:
        raise ValueCoercionError("Dec")

    def sign(self) -> int:
        return 0 if self._coefficient == 0 else -1 if self._sign else 1

    def is_zero(self) -> bool:
        return self._coefficient == 0

    def is_integer(self) -> bool:
        return self._fd == 0

    def fraction_digits(self) -> int:
        return self._fd

    def significant_digits(self) -> int:
        return _significant(self._coefficient)

    def to_unscaled(self, scale: int) -> int:
        """self x 10^scale as an int, exactly; DECIMAL_SCALE_EXCEEDED if it is not one."""
        assert_scale(scale)
        if self._fd > scale:
            raise DecimalError(DECIMAL_SCALE_EXCEEDED, f"{self} has more than {scale} digits")
        return self._signed_coefficient() * 10 ** (scale - self._fd)

    def to_fixed(self, scale: int) -> DecimalString:
        """Padded with zeros; never rounds (DECIMAL_SCALE_EXCEEDED instead)."""
        unscaled = abs(self.to_unscaled(scale))
        digits = str(unscaled).rjust(scale + 1, "0")
        body = f"{digits[:-scale]}.{digits[-scale:]}" if scale else digits
        return DecimalString(("-" if self._sign and unscaled else "") + body)

    def to_string(self) -> DecimalString:
        """The minimal form: no exponent, no trailing zeros, "0" never "-0"."""
        return self.to_fixed(self._fd)

    def __str__(self) -> str:
        return self.to_string()

    def __repr__(self) -> str:
        return f"Dec({self.to_string()!r})"


ZERO: Final = Dec(0, 0, 0)
ONE: Final = Dec(0, 1, 0)
