"""Runs every vector of evals/display/vectors.json through py/core's formatter.

packages/core reads the same file in src/display-vectors.test.ts; Swift will read it too.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from granivan_core.display import DISPLAY_INPUT_INVALID, DisplayError, format_display_vector
from granivan_core.tick_table import TickTableRegistry

ROOT = Path(__file__).resolve().parents[3]
DOC: dict[str, Any] = json.loads((ROOT / "evals/display/vectors.json").read_text("utf-8"))
REGISTRY = TickTableRegistry.from_json(
    json.loads((ROOT / "evals/money/tick-tables.json").read_text("utf-8"))
)


def tuple_of(v: dict[str, Any]) -> dict[str, Any]:
    return {k: v[k] for k in ("value", "instrument", "kind", "context")}


@pytest.mark.parametrize("v", [pytest.param(v, id=v["id"]) for v in DOC["vectors"]])
def test_accepted(v: dict[str, Any]) -> None:
    assert format_display_vector(tuple_of(v), REGISTRY) == v["expected"]


@pytest.mark.parametrize("v", [pytest.param(v, id=v["id"]) for v in DOC["refused"]])
def test_refused(v: dict[str, Any]) -> None:
    assert v["code"] == DISPLAY_INPUT_INVALID
    with pytest.raises(DisplayError):
        format_display_vector(tuple_of(v), REGISTRY)


def test_an_amount_given_as_a_json_number_is_refused() -> None:
    v = {
        "value": {"state": "present", "value": {"amount": 125, "currency": "USD"}, "as_of": None},
        "instrument": None,
        "kind": "money",
        "context": {"surface": "text", "now": None, "stale_after_s": None},
    }
    with pytest.raises(DisplayError):
        format_display_vector(v, REGISTRY)


def test_a_missing_value_never_renders_a_digit() -> None:
    missing = [v for v in DOC["vectors"] if v["value"]["state"] == "missing"]
    assert len(missing) >= 4
    for v in missing:
        assert v["expected"].startswith("— ")
        assert re.search(r"[0-9]", v["expected"]) is None
