"""Alpaca's JSON numbers as exact decimals (G1): no float on the way."""

from __future__ import annotations

import pytest

from granivan_broker_alpaca.exact_json import (
    ExactJsonError,
    JsonNumber,
    loads_exact,
    to_dec,
    to_whole,
)


def test_every_number_keeps_its_text() -> None:
    assert loads_exact('{"p": 0.1, "q": 10, "r": [1e2, -0.0]}') == {
        "p": "0.1",
        "q": "10",
        "r": ["1e2", "-0.0"],
    }
    assert all(isinstance(v, JsonNumber) for v in [loads_exact("0.1"), loads_exact("3")])


@pytest.mark.parametrize(
    ("text", "exact"),
    [
        ("0.1", "0.1"),
        ("1.20", "1.2"),
        ("1.5e-1", "0.15"),
        ("15E-2", "0.15"),
        ("2e3", "2000"),
        ("-0.2512304109871954", "-0.2512304109871954"),
        ("0.30000000000000004", "0.30000000000000004"),
    ],
)
def test_a_number_becomes_the_exact_decimal_it_writes(text: str, exact: str) -> None:
    assert to_dec(loads_exact(text)).to_string() == exact


@pytest.mark.parametrize("text", ["NaN", "Infinity", "-Infinity", "{", "1e400"])
def test_what_is_not_a_finite_number_in_range_is_refused(text: str) -> None:
    with pytest.raises(ExactJsonError):
        to_dec(loads_exact(text))


def test_a_string_is_not_a_number_and_a_size_is_whole() -> None:
    with pytest.raises(ExactJsonError):
        to_dec("1.5")
    assert to_whole(loads_exact("16")) == 16
    for bad in ["1.5", "-1"]:
        with pytest.raises(ExactJsonError):
            to_whole(loads_exact(bad))
