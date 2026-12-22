"""The content ids of the Analyzer's objects (Step 1c); the twin of
packages/core/src/analyzer-ids.ts. Both pass evals/analyzer/ids.json.

A candidate id is the content id of {strategy_version, legs}: each leg is {contract, ratio,
side} with the contract as ``ContractId.to_canonical()`` writes it but with ``broker_ids``
emptied, and the legs sorted by their canonical text. It never includes the snapshot id, so
the same structure has the same id across cycles (§4.4), whichever order its legs come in
and whichever broker's alias the chain carried.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal

from granivan_core.canonical_json import canonical_json_text
from granivan_core.content_id import content_id
from granivan_core.contract_id import ContractId

SNAPSHOT_ID_DOMAIN: Final = "granivan.snapshot/1"
CANDIDATE_ID_DOMAIN: Final = "granivan.candidate/1"
CANDIDATE_SET_ID_DOMAIN: Final = "granivan.candidate-set/1"
STRATEGY_PARAMETERS_DOMAIN: Final = "granivan.strategy-parameters/1"
STRATEGY_VERSION_DOMAIN: Final = "granivan.strategy-version/1"

_HEX64: Final = re.compile(r"^[0-9a-f]{64}$")

LegSide = Literal["BUY", "SELL"]


@dataclass(frozen=True)
class IdentityLeg:
    contract: object
    ratio: int
    side: LegSide


def snapshot_id(snapshot: object) -> str:
    return content_id(SNAPSHOT_ID_DOMAIN, snapshot)


def candidate_set_id(candidate_set: object) -> str:
    return content_id(CANDIDATE_SET_ID_DOMAIN, candidate_set)


def candidate_identity(strategy_version: str, legs: list[IdentityLeg]) -> dict[str, object]:
    hashed: list[tuple[str, dict[str, object]]] = []
    for leg in legs:
        if type(leg.ratio) is not int or leg.ratio < 1:
            raise TypeError("a leg ratio is a positive integer")
        if leg.side not in ("BUY", "SELL"):
            raise TypeError("a leg side is BUY or SELL")
        no_alias: dict[str, str] = {}
        contract = {**ContractId.parse(leg.contract).to_canonical(), "broker_ids": no_alias}
        h: dict[str, object] = {"contract": contract, "ratio": leg.ratio, "side": leg.side}
        hashed.append((canonical_json_text(h), h))
    hashed.sort(key=lambda kv: kv[0])
    return {"strategy_version": strategy_version, "legs": [h for _, h in hashed]}


def candidate_id(strategy_version: str, legs: list[IdentityLeg]) -> str:
    if _HEX64.match(strategy_version) is None:
        raise TypeError("a strategy version is a content id")
    if not legs:
        raise TypeError("a candidate has at least one leg")
    return content_id(CANDIDATE_ID_DOMAIN, candidate_identity(strategy_version, legs))


def strategy_parameters_hash(parameters: object) -> str:
    return content_id(STRATEGY_PARAMETERS_DOMAIN, parameters)


def strategy_version(name: str, code_version: str, parameters_hash: str) -> str:
    return content_id(
        STRATEGY_VERSION_DOMAIN,
        {"code_version": code_version, "name": name, "parameters_hash": parameters_hash},
    )
