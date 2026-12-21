"""ib_async's numbers to exact decimals (G1; Step 1b0 item 6, Step 5b's money rules).

ib_async 3.x hands quantities and order prices over as ``decimal.Decimal`` and market data
(bid, ask, sizes, a contract's strike) as ``float``. Neither is used as a number here:

- a ``Decimal`` is written with ``format(value, "f")`` (no exponent) and parsed as ``Dec``;
- a ``float`` is written with ``repr``, the shortest text that reads back as the same
  float (so 1.25 is "1.25", never 1.2499999...), and parsed as ``Dec``. A value whose
  shortest text has an exponent (1e-05, 1e+16) is refused, never rounded;
- NaN and the infinities are refused.

Market data has three "no value" markers (5b): NaN, -1 and 0. ``tick_price`` and
``tick_size`` turn each into None, so none of them reaches a caller as a number.
"""

from __future__ import annotations

import math

from granivan_core.decimals import Dec, DecimalError


class NumberRefusedError(ValueError):
    """A value from ib_async that is not an exact, finite decimal."""


def _text(value: object) -> str:
    if isinstance(value, bool) or value is None:
        raise NumberRefusedError("not a number")
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            raise NumberRefusedError("not a finite number")
        return repr(value)
    if isinstance(value, str):
        return value
    # decimal.Decimal (this package may not import the decimal module, G1).
    try:
        return format(value, "f")
    except (TypeError, ValueError):
        raise NumberRefusedError("not a number") from None


def to_dec(value: object) -> Dec:
    """An exact Dec of an ib_async number, or NumberRefusedError."""
    text = _text(value)
    try:
        return Dec.parse(text)
    except DecimalError:
        raise NumberRefusedError("not an exact decimal") from None


def is_absent(value: object) -> bool:
    """None, NaN, or one of IBKR's unset markers (2**31 - 1, 2**63 - 1, 1.7976931348623157e308)."""
    if value is None:
        return True
    if isinstance(value, float):
        return math.isnan(value) or value >= 1e300
    if isinstance(value, int) and not isinstance(value, bool):
        return value in (2**31 - 1, 2**63 - 1)
    return False


def tick_price(value: object) -> Dec | None:
    """A bid or ask: None for absent, -1 and 0 (IBKR's "no quote"), else a positive Dec."""
    if is_absent(value):
        return None
    d = to_dec(value)
    if d.sign() <= 0:
        return None
    return d


def tick_size(value: object) -> Dec | None:
    """A bid or ask size: None for absent, -1 and 0, else a positive whole Dec."""
    if is_absent(value):
        return None
    d = to_dec(value)
    if d.sign() <= 0:
        return None
    if not d.is_integer():
        raise NumberRefusedError("a fractional quote size")
    return d


def price_text(d: Dec) -> str:
    """A price's decimal string: at least two fraction digits (as the fake broker and Alpaca)."""
    return d.to_fixed(max(2, d.fraction_digits()))
