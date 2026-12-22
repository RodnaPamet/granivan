"""Runs evals/analyzer/ids.json and risk.json through py/quant (Step 1c).

The twin of packages/core/src/analyzer-vectors.test.ts: the same ids and the same risk
numbers in both languages, the known worst case (width 1.00, credit 0.10, one contract:
USD 90.00) and its sign check included (G15).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from granivan_core.contract_id import ContractId
from granivan_core.decimals import Dec
from granivan_core.errors import GranivanError
from granivan_core.price import Price
from granivan_core.quantity import Quantity
from granivan_quant.ids import (
    IdentityLeg,
    candidate_id,
    candidate_set_id,
    snapshot_id,
    strategy_parameters_hash,
    strategy_version,
)
from granivan_quant.risk import max_loss, max_profit, profit_take_limit

ROOT = Path(__file__).resolve().parents[3]
IDS: dict[str, Any] = json.loads((ROOT / "evals/analyzer/ids.json").read_text("utf-8"))
RISK: dict[str, Any] = json.loads((ROOT / "evals/analyzer/risk.json").read_text("utf-8"))
VERSION = strategy_version(
    IDS["strategy"]["name"],
    IDS["strategy"]["code_version"],
    strategy_parameters_hash(IDS["strategy"]["parameters"]),
)
BY_NAME = {c["name"]: c for c in IDS["candidates"]}


def usd(text: str) -> Price:
    return Price.parse({"currency": "USD", "price": text})


def contract(name: str) -> ContractId:
    return ContractId.parse(RISK["contracts"][name])


def refusal(f: Callable[[], object]) -> str:
    with pytest.raises(GranivanError) as caught:
        f()
    return caught.value.code


def test_parameters_hash_and_strategy_version() -> None:
    assert (
        strategy_parameters_hash(IDS["strategy"]["parameters"]) == IDS["expected_parameters_hash"]
    )
    assert VERSION == IDS["expected_strategy_version"]


@pytest.mark.parametrize("vector", IDS["candidates"], ids=lambda v: v["name"])
def test_candidate_id(vector: dict[str, Any]) -> None:
    legs = [
        IdentityLeg(IDS["contracts"][leg["contract"]], leg["ratio"], leg["side"])
        for leg in vector["legs"]
    ]
    expected = BY_NAME[vector["same_as"]]["expected"] if "same_as" in vector else vector["expected"]
    assert candidate_id(VERSION, legs) == expected


def test_snapshot_and_candidate_set_ids() -> None:
    assert snapshot_id(IDS["snapshot_id"]["value"]) == IDS["snapshot_id"]["expected"]
    assert candidate_set_id(IDS["candidate_set_id"]["value"]) == IDS["candidate_set_id"]["expected"]


def test_refuses_a_bad_version_or_no_leg() -> None:
    with pytest.raises(TypeError):
        candidate_id("not-an-id", [])
    with pytest.raises(TypeError):
        candidate_id(VERSION, [])


@pytest.mark.parametrize("vector", RISK["max_loss"], ids=lambda v: v["name"])
def test_max_loss(vector: dict[str, Any]) -> None:
    def run() -> object:
        return max_loss(
            contract(vector["contract"]),
            Quantity.parse("CONTRACT", vector["quantity"]),
            usd(vector["width"]),
            usd(vector["credit"]),
        )

    if "refused" in vector:
        assert refusal(run) == vector["refused"]
        return
    loss = max_loss(
        contract(vector["contract"]),
        Quantity.parse("CONTRACT", vector["quantity"]),
        usd(vector["width"]),
        usd(vector["credit"]),
    )
    assert loss.to_canonical() == vector["expected"]
    assert loss.sign() == 1  # the sign check: a maximum loss is a positive amount


def test_the_known_worst_case() -> None:
    loss = max_loss(contract("spy_575p"), Quantity.contracts(1), usd("1.00"), usd("0.10"))
    assert loss.to_canonical() == {"amount": "90.00", "currency": "USD"}


@pytest.mark.parametrize("vector", RISK["max_profit"], ids=lambda v: v["name"])
def test_max_profit(vector: dict[str, Any]) -> None:
    p = max_profit(
        contract(vector["contract"]),
        Quantity.parse("CONTRACT", vector["quantity"]),
        usd(vector["credit"]),
    )
    assert p.to_canonical() == vector["expected"]
    assert p.sign() == 1


@pytest.mark.parametrize("vector", RISK["profit_take"], ids=lambda v: v["name"])
def test_profit_take(vector: dict[str, Any]) -> None:
    def run() -> Price:
        return profit_take_limit(
            usd(vector["credit"]), Dec.parse(vector["fraction"]), usd(vector["tick"])
        )

    if "refused" in vector:
        assert refusal(run) == vector["refused"]
        return
    assert run().text() == vector["expected"]
