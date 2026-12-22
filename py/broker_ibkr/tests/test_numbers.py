"""ib_async's numbers to exact decimals (G1): no float is used as a number, IBKR's "no
value" markers are None, and a value that is not an exact decimal is refused."""

from __future__ import annotations

import pytest

from granivan_broker_ibkr.numbers import (
    NumberRefusedError,
    is_absent,
    price_text,
    tick_price,
    tick_size,
    to_dec,
)
from granivan_core.decimals import Dec


@pytest.mark.parametrize(
    ("value", "text"),
    [(1.25, "1.25"), (0.1, "0.1"), (2.05, "2.05"), (100, "100"), ("102500.50", "102500.5")],
)
def test_a_float_is_read_by_its_shortest_text_never_its_binary_value(
    value: object, text: str
) -> None:
    assert to_dec(value).to_string() == text


@pytest.mark.parametrize("value", [float("nan"), float("inf"), 1e-05, 1e16, None, True, object()])
def test_a_value_that_is_not_an_exact_finite_decimal_is_refused(value: object) -> None:
    with pytest.raises(NumberRefusedError):
        to_dec(value)


@pytest.mark.parametrize(
    "value", [None, float("nan"), 1.7976931348623157e308, 2**31 - 1, 2**63 - 1]
)
def test_ibkrs_unset_markers_are_absent(value: object) -> None:
    assert is_absent(value)
    assert tick_price(value) is None and tick_size(value) is None


@pytest.mark.parametrize("value", [-1.0, 0.0, -1, 0])
def test_minus_one_and_zero_are_no_quote(value: object) -> None:
    assert tick_price(value) is None and tick_size(value) is None


def test_a_fractional_size_is_refused_and_a_price_keeps_two_digits_at_least() -> None:
    with pytest.raises(NumberRefusedError):
        tick_size(1.5)
    assert price_text(Dec.parse("2")) == "2.00"
    assert price_text(Dec.parse("1.255")) == "1.255"
