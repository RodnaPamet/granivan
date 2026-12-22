"""``skeleton.analyze``: one request body in, one response body out (Step 1c).

The worker POSTs a ``QuantSkeletonRequest`` in canonical JSON and reads a
``QuantSkeletonResponse`` or a ``QuantError``. The function is pure: the same request gives
the same bytes. It refuses, with a QuantError and no partial answer:

- QUANT_REQUEST_INVALID: the body is not canonical JSON or fails its schema;
- STRATEGY_VERSION_MISMATCH: the strategy the cycle pinned at admission (name, version,
  parameter-file hash) is not the one this process loaded;
- SNAPSHOT_ID_MISMATCH: the snapshot id is not the content id of the snapshot sent.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, cast

from pydantic import ValidationError

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.errors import GranivanError
from granivan_core.generated.quant_skeleton_request import QuantSkeletonRequest
from granivan_quant.ids import candidate_set_id, snapshot_id
from granivan_quant.parameters import Parameters
from granivan_quant.skeleton import Json, choose, generate

FUNCTION: Final = "skeleton.analyze"
PATH: Final = "/v1/skeleton/analyze"
MAX_REQUEST_BYTES: Final = 8 * 1024 * 1024


@dataclass(frozen=True)
class Answer:
    status: int
    body: str


def _error(status: int, code: str, detail: str) -> Answer:
    return Answer(
        status,
        canonical_json_text({"schema_version": 1, "error": {"code": code, "detail": detail}}),
    )


def analyze(body: bytes, params: Parameters) -> Answer:
    try:
        request = parse_json(body.decode("utf-8"))
        if canonical_json_text(request).encode("utf-8") != body:
            return _error(400, "QUANT_REQUEST_INVALID", "the body is not canonical JSON")
        QuantSkeletonRequest.model_validate(request)
    except (UnicodeDecodeError, ValueError, ValidationError):
        return _error(400, "QUANT_REQUEST_INVALID", "the body is not a skeleton.analyze request")
    req = cast(Json, request)
    if req["strategy"] != params.pin():
        return _error(409, "STRATEGY_VERSION_MISMATCH", "the pinned strategy is not the one loaded")
    snapshot = cast(Json, req["snapshot"])
    sid = snapshot_id(snapshot)
    if req["snapshot_id"] != sid:
        return _error(409, "SNAPSHOT_ID_MISMATCH", "the snapshot id is not the snapshot's")
    try:
        candidate_set = generate(snapshot, sid, params, cast(Json, req["fee_row"]))
    except GranivanError as e:
        return _error(400, "QUANT_REQUEST_INVALID", e.detail or e.code)
    response = {
        "schema_version": 1,
        "function": FUNCTION,
        "strategy": params.pin(),
        "snapshot_id": sid,
        "candidate_set_id": candidate_set_id(candidate_set),
        "candidate_set": candidate_set,
        "rules_choice": choose(candidate_set, params),
    }
    return Answer(200, canonical_json_text(response))
