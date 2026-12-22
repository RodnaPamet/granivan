"""The skeleton's parameter file (Step 1c items 2 and 3): one file, marked skeleton only,
read as data, refused with STRATEGY_PARAMETERS_INVALID when out of shape."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from granivan_core.errors import GranivanError
from granivan_quant.parameters import load_parameters, parameters_from_document

ROOT = Path(__file__).resolve().parents[3]
FILE = ROOT / "py/quant/skeleton/spy_skeleton.json"
DOC: dict[str, Any] = json.loads(FILE.read_text("utf-8"))
# The cases the worker's reader runs too (apps/worker/src/analyzer/parameters.test.ts).
VECTORS: dict[str, Any] = json.loads(
    (ROOT / "evals/analyzer/parameters.json").read_text("utf-8")
)


def refused(doc: object) -> str:
    with pytest.raises(GranivanError) as caught:
        parameters_from_document(doc)
    return caught.value.code


def test_the_file_loads_and_is_marked_skeleton_only() -> None:
    params = load_parameters(FILE)
    assert DOC["skeleton_only"] is True
    assert params.name == "spy-put-credit-skeleton"
    assert params.credit_min.text() == "0.05"
    assert params.days_to_expiry_min == 2 and params.days_to_expiry_max == 7
    assert params.pin()["version"] == params.version
    # Every rules-twin value is listed as pending the owner's ruling.
    for key in ("short_delta_abs_min", "short_delta_abs_max", "width_max", "credit_min"):
        assert f"rules_twin.{key}" in DOC["pending_owner_ruling"]


def test_reformatting_keeps_the_hash_and_a_changed_value_changes_it() -> None:
    a = parameters_from_document(DOC)
    b = parameters_from_document(json.loads(json.dumps(DOC, indent=7)))
    assert a.parameters_hash == b.parameters_hash and a.version == b.version
    changed = copy.deepcopy(DOC)
    changed["rules_twin"]["credit_min"]["price"] = "0.06"
    c = parameters_from_document(changed)
    assert c.parameters_hash != a.parameters_hash and c.version != a.version


def _with(path: list[str], value: object) -> dict[str, Any]:
    doc = copy.deepcopy(DOC)
    node: Any = doc
    for key in path[:-1]:
        node = node[key]
    node[path[-1]] = value
    return doc


@pytest.mark.parametrize(
    ("path", "value"),
    [
        (["skeleton_only"], False),
        (["rules_twin", "credit_min"], {"currency": "USD", "price": "0.01"}),
        (["rules_twin", "credit_min"], {"currency": "USD", "price": "0.019"}),
        (["rules_twin", "credit_min"], {"currency": "EUR", "price": "0.05"}),
        (
            ["rules_twin", "tie_break"],
            [
                "SMALLEST_SHORT_DELTA",
                "NEAREST_EXPIRY",
                "HIGHEST_NATURAL_CREDIT",
                "LOWEST_CANDIDATE_ID",
            ],
        ),
        (["exits", "time_exit_rules"], ["BEFORE_EX_DIVIDEND", "BEFORE_EXPIRY"]),
        (["entry", "days_to_expiry_min"], 8),
        (["rules_twin", "short_delta_abs_min"], "0.30"),
        (["exits", "profit_take_fraction"], "1"),
        (["entry", "short_strike_min_otm"], "-0.01"),
        (["extra"], 1),
    ],
    ids=lambda v: str(v),
)
def test_refuses(path: list[str], value: object) -> None:
    assert refused(_with(path, value)) == "STRATEGY_PARAMETERS_INVALID"


def test_the_committed_file_pins_as_the_worker_pins_it() -> None:
    assert load_parameters(FILE).pin() == VECTORS["committed_pin"]


def _edited(case: dict[str, Any]) -> dict[str, Any]:
    doc = _with(case["path"], case["value"])
    if "also" in case:
        node: Any = doc
        for key in case["also"]["path"][:-1]:
            node = node[key]
        node[case["also"]["path"][-1]] = case["also"]["value"]
    return doc


@pytest.mark.parametrize("case", VECTORS["refused"], ids=lambda c: c["name"])
def test_the_shared_refusals(case: dict[str, Any]) -> None:
    assert refused(_edited(case)) == "STRATEGY_PARAMETERS_INVALID"


@pytest.mark.parametrize("case", VECTORS["accepted"], ids=lambda c: c["name"])
def test_the_shared_acceptances(case: dict[str, Any]) -> None:
    assert parameters_from_document(_edited(case)).name == "spy-put-credit-skeleton"


def test_the_minimum_credit_is_at_least_two_ticks_at_a_half_profit_take() -> None:
    # 0.02 at 50% gives a 0.01 profit-take, one tick: allowed (item 3).
    doc = _with(["rules_twin", "credit_min"], {"currency": "USD", "price": "0.02"})
    assert parameters_from_document(doc).credit_min.text() == "0.02"
    # At a 25% profit-take 0.02 gives less than a tick: refused.
    doc["exits"]["profit_take_fraction"] = "0.25"
    assert refused(doc) == "STRATEGY_PARAMETERS_INVALID"


def test_a_missing_or_unparsable_file_is_refused(tmp_path: Path) -> None:
    with pytest.raises(GranivanError) as caught:
        load_parameters(tmp_path / "absent.json")
    assert caught.value.code == "STRATEGY_PARAMETERS_INVALID"
    bad = tmp_path / "bad.json"
    bad.write_text("{not json", "utf-8")
    with pytest.raises(GranivanError) as caught:
        load_parameters(bad)
    assert caught.value.code == "STRATEGY_PARAMETERS_INVALID"
