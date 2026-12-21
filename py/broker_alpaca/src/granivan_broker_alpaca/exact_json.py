"""JSON from Alpaca with every number kept as its own text (G1).

Alpaca states prices, sizes, greeks and implied volatility as JSON numbers. Python's json
module reads them as float by default; here each number stays a ``JsonNumber`` (its exact
text), and ``to_dec`` turns that text into a ``Dec`` with no float on the way, an exponent
included (``1.5e-05``). ``GuardedSession`` gives alpaca-py responses whose ``json()`` reads
this way, so no float exists anywhere between the socket and the contract's decimal
strings.
"""

from __future__ import annotations

import json
import re
from typing import Final, NoReturn

from granivan_core.decimals import DECIMAL_MAX_SCALE, Dec, DecimalError

_NUMBER: Final = re.compile(
    r"(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]{1,3}))?", re.ASCII
)
# A number further from 1 than this cannot be a price, a size, a greek or a volatility.
_MAX_EXPONENT: Final = 40


class JsonNumber(str):
    """A JSON number's own text, as Alpaca sent it."""

    __slots__ = ()


class ExactJsonError(ValueError):
    """A body that is not JSON, or a number that is not a finite decimal in the domain."""


def _no_constant(name: str) -> NoReturn:
    raise ExactJsonError(f"the JSON constant {name} is not a number")


def loads_exact(text: str) -> object:
    """Parse ``text``; every number is a ``JsonNumber``. NaN and Infinity are refused."""
    try:
        return json.loads(
            text, parse_float=JsonNumber, parse_int=JsonNumber, parse_constant=_no_constant
        )
    except json.JSONDecodeError as e:
        raise ExactJsonError("the body is not JSON") from e


def to_dec(value: object) -> Dec:
    """A JSON number as a Dec, exactly. Anything else is ExactJsonError."""
    if not isinstance(value, JsonNumber):
        raise ExactJsonError("a number was expected")
    m = _NUMBER.fullmatch(value)
    if m is None:
        raise ExactJsonError("a number is not in JSON's form")
    sign, whole, fraction, exponent = m[1], m[2], m[3] or "", m[4] or "0"
    shift = int(exponent) - len(fraction)
    if abs(int(exponent)) > _MAX_EXPONENT:
        raise ExactJsonError("a number is out of range")
    unscaled = int(whole + fraction) * (-1 if sign else 1)
    try:
        if shift >= 0:
            return Dec.from_integer(unscaled * 10**shift)
        if -shift > DECIMAL_MAX_SCALE:
            raise ExactJsonError("a number has more fraction digits than the decimal domain")
        return Dec.from_unscaled(unscaled, -shift)
    except DecimalError as e:
        raise ExactJsonError("a number is outside the decimal domain") from e


def to_whole(value: object) -> int:
    """A JSON number that must be a whole, non-negative count (a size)."""
    d = to_dec(value)
    if not d.is_integer() or d.sign() < 0:
        raise ExactJsonError("a count is not a whole non-negative number")
    return d.to_unscaled(0)
