"""The decimal-string grammar: -?(0|[1-9][0-9]*)(\\.[0-9]+)? without a negative zero."""

from __future__ import annotations

import re

from hypothesis import given
from hypothesis import strategies as st

from granivan_core.decimal_string import is_decimal_string

GRAMMAR = re.compile(r"-?(0|[1-9][0-9]*)(\.[0-9]+)?", re.ASCII)
NEGATIVE_ZERO = re.compile(r"-0(\.0+)?", re.ASCII)


def _expected(s: str) -> bool:
    return GRAMMAR.fullmatch(s) is not None and NEGATIVE_ZERO.fullmatch(s) is None


_digits = st.text(alphabet="019", max_size=4)


@given(st.tuples(st.sampled_from(["", "-", "+"]), _digits, st.sampled_from(["", "."]), _digits))
def test_pattern_equals_grammar_minus_negative_zero_on_grammar_shaped_strings(
    parts: tuple[str, str, str, str],
) -> None:
    s = "".join(parts)
    assert is_decimal_string(s) == _expected(s)


@given(st.text(max_size=8))
def test_pattern_equals_grammar_minus_negative_zero_on_any_string(s: str) -> None:
    assert is_decimal_string(s) == _expected(s)


def test_a_value_that_is_not_a_str_is_never_a_decimal_string() -> None:
    for v in (0, 1.5, None, b"1", ["1"]):
        assert not is_decimal_string(v)
