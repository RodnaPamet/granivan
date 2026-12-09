"""Canonical JSON: the Python-only refusals, and properties over generated values."""

from __future__ import annotations

import datetime
import decimal
import enum
import json
from collections import OrderedDict
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from granivan_core.canonical_json import (
    CANONICAL_VALUE_REFUSED,
    MAX_CANONICAL_INTEGER,
    MAX_DEPTH,
    CanonicalJsonError,
    canonical_json,
    canonical_json_text,
    parse_json,
    utf16_key,
)


class Colour(enum.IntEnum):
    RED = 1


class Text(str):
    pass


def _code(value: object) -> str:
    try:
        canonical_json(value)
    except CanonicalJsonError as exc:
        return exc.code
    return "ACCEPTED"


cyclic: list[object] = []
cyclic.append(cyclic)


@pytest.mark.parametrize(
    "value",
    [
        1.0,
        0.5,
        float("nan"),
        float("inf"),
        -0.0,
        decimal.Decimal("1.50"),
        datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC),
        datetime.date(2026, 1, 1),
        (1, 2),
        {1, 2},
        frozenset({1}),
        b"bytes",
        Colour.RED,
        Text("a subclass of str"),
        OrderedDict[str, int](a=1),
        {1: "an int key"},
        {"a": 1.5},
        "\ud800",
        {"\udc00": 1},
        MAX_CANONICAL_INTEGER + 1,
        -(MAX_CANONICAL_INTEGER + 1),
        object(),
        cyclic,
    ],
    ids=repr,
)
def test_values_with_no_canonical_form_are_refused(value: object) -> None:
    assert _code(value) == CANONICAL_VALUE_REFUSED


def test_true_is_written_true_never_one() -> None:
    assert canonical_json(True) == b"true"
    assert canonical_json([1, True, 0, False]) == b"[1,true,0,false]"
    assert canonical_json({"flag": True, "n": 1}) == b'{"flag":true,"n":1}'


def test_the_integer_bounds() -> None:
    assert canonical_json_text(MAX_CANONICAL_INTEGER) == "9007199254740991"
    assert canonical_json_text(-MAX_CANONICAL_INTEGER) == "-9007199254740991"


def test_nesting_bound() -> None:
    def nest(n: int) -> object:
        return [] if n == 0 else [nest(n - 1)]

    assert _code(nest(MAX_DEPTH - 1)) == "ACCEPTED"
    assert _code(nest(MAX_DEPTH)) == CANONICAL_VALUE_REFUSED


def test_keys_sort_by_utf16_code_units_not_code_points() -> None:
    assert sorted(["ｱ", "\U0001f600"], key=utf16_key) == ["\U0001f600", "ｱ"]
    assert sorted(["ｱ", "\U0001f600"]) == ["ｱ", "\U0001f600"]  # Python's own order
    assert canonical_json_text({"ｱ": 1, "\U0001f600": 2}) == '{"\U0001f600":2,"ｱ":1}'


_keys = st.text(alphabet=st.characters(exclude_categories=["Cs"]), max_size=6)
_leaves = (
    st.none()
    | st.booleans()
    | st.integers(min_value=-MAX_CANONICAL_INTEGER, max_value=MAX_CANONICAL_INTEGER)
    | st.text(alphabet=st.characters(exclude_categories=["Cs"]), max_size=12)
)
canonical_values = st.recursive(
    _leaves,
    lambda inner: st.lists(inner, max_size=4) | st.dictionaries(_keys, inner, max_size=4),
    max_leaves=20,
)


def _reversed_keys(value: Any) -> Any:
    if type(value) is list:
        return [_reversed_keys(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    if type(value) is dict:
        return {k: _reversed_keys(v) for k, v in reversed(list(value.items()))}  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    return value


@given(canonical_values)
def test_output_does_not_change_when_keys_are_inserted_in_another_order(value: object) -> None:
    assert canonical_json(_reversed_keys(value)) == canonical_json(value)


@given(canonical_values)
def test_parsing_the_output_and_canonicalising_again_gives_the_same_bytes(value: object) -> None:
    raw = canonical_json(value)
    assert canonical_json(parse_json(raw.decode("utf-8"))) == raw


@given(canonical_values)
def test_the_output_is_json_that_json_loads_reads_back_to_the_same_value(value: object) -> None:
    assert json.loads(canonical_json(value)) == value
