"""The decimal-string grammar (architecture section 4.1, G1); twin of decimal-string.ts.

    -?(0|[1-9][0-9]*)(\\.[0-9]+)?

No exponent, no leading plus, no leading zeros, no trailing dot, ASCII digits only. A
negative zero ("-0", "-0.00") is refused: it would be a second spelling, and so a
second content id, of zero. The scale is fixed per type (Step 0b2: decimals.py, money.py,
price.py, quantity.py).
"""

from __future__ import annotations

import re
from typing import Final, NewType

DECIMAL_STRING_INVALID: Final = "DECIMAL_STRING_INVALID"

# A string that passed the grammar; only assert_decimal_string and the value types make one.
DecimalString = NewType("DecimalString", str)

# The grammar minus negative zero, without look-around, so pydantic's Rust regex engine
# and the Swift generator read the same pattern from the emitted JSON Schema.
DECIMAL_STRING_PATTERN: Final = (
    r"^((0|[1-9][0-9]*)(\.[0-9]+)?|-([1-9][0-9]*(\.[0-9]+)?|0\.[0-9]*[1-9][0-9]*))$"
)

# re.ASCII keeps [0-9] ASCII; fullmatch keeps "$" from matching before a trailing newline.
_DECIMAL_STRING_RE: Final = re.compile(DECIMAL_STRING_PATTERN, re.ASCII)


class DecimalStringError(ValueError):
    """A string that is not a decimal string. ``code`` is DECIMAL_STRING_INVALID."""

    code: Final = DECIMAL_STRING_INVALID

    def __init__(self, value: object) -> None:
        super().__init__(f"{DECIMAL_STRING_INVALID}: {value!r} is not a decimal string")


def is_decimal_string(value: object) -> bool:
    return type(value) is str and _DECIMAL_STRING_RE.fullmatch(value) is not None


def assert_decimal_string(value: object) -> DecimalString:
    if type(value) is not str or _DECIMAL_STRING_RE.fullmatch(value) is None:
        raise DecimalStringError(value)
    return DecimalString(value)
