"""``skeleton.analyze`` over its bodies and over HTTP (Step 1c; the Placements table)."""

from __future__ import annotations

import http.client
import json
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.generated.quant_error import QuantError
from granivan_core.generated.quant_skeleton_response import QuantSkeletonResponse
from granivan_quant.ids import candidate_set_id
from granivan_quant.parameters import load_parameters
from granivan_quant.server import serve
from granivan_quant.service import analyze
from granivan_quant.testing import IB36_FEE_ROW, Put, SnapshotSpec, build_snapshot, request_for

ROOT = Path(__file__).resolve().parents[3]
TABLE: dict[str, Any] = json.loads(
    (ROOT / "tests/fixtures/sessions/session-table.test-only.json").read_text("utf-8")
)
PARAMS = load_parameters(ROOT / "py/quant/skeleton/spy_skeleton.json")
PUTS = [
    Put("2026-12-18", "570", "0.49", "0.53", "-0.14"),
    Put("2026-12-18", "575", "0.68", "0.72", "-0.15"),
    Put("2026-12-18", "580", "0.99", "1.03", "-0.17"),
]
SNAPSHOT = build_snapshot(SnapshotSpec("2026-12-14T15:30:00.000000Z", "2026-12-14", TABLE, PUTS))


def body(request: object) -> bytes:
    return canonical_json_text(request).encode("utf-8")


def good() -> dict[str, Any]:
    return request_for(SNAPSHOT, PARAMS.pin(), IB36_FEE_ROW)


def error_code(answer_body: str) -> str:
    QuantError.model_validate(parse_json(answer_body))
    return json.loads(answer_body)["error"]["code"]


def test_a_request_gets_a_response_that_passes_its_schema() -> None:
    answer = analyze(body(good()), PARAMS)
    assert answer.status == 200
    response = json.loads(answer.body)
    QuantSkeletonResponse.model_validate(response)
    assert answer.body == canonical_json_text(response)
    assert response["candidate_set_id"] == candidate_set_id(response["candidate_set"])
    assert response["strategy"] == PARAMS.pin()
    assert response["rules_choice"]["outcome"] == "SELECTED"


def test_the_same_request_gives_the_same_bytes() -> None:
    assert analyze(body(good()), PARAMS).body == analyze(body(good()), PARAMS).body


def test_a_request_out_of_shape_is_refused() -> None:
    assert error_code(analyze(b"{not json", PARAMS).body) == "QUANT_REQUEST_INVALID"
    assert error_code(analyze(b"\xff", PARAMS).body) == "QUANT_REQUEST_INVALID"
    not_canonical = json.dumps(good(), indent=1).encode("utf-8")
    answer = analyze(not_canonical, PARAMS)
    assert answer.status == 400 and error_code(answer.body) == "QUANT_REQUEST_INVALID"
    wrong = good()
    wrong["function"] = "skeleton.other"
    assert error_code(analyze(body(wrong), PARAMS).body) == "QUANT_REQUEST_INVALID"


def test_a_strategy_other_than_the_one_loaded_is_refused() -> None:
    for key in ("version", "parameters_hash"):
        req = good()
        req["strategy"] = {**req["strategy"], key: "0" * 64}
        answer = analyze(body(req), PARAMS)
        assert answer.status == 409 and error_code(answer.body) == "STRATEGY_VERSION_MISMATCH"


def test_a_snapshot_id_that_is_not_the_snapshots_is_refused() -> None:
    req = good()
    req["snapshot_id"] = "f" * 64
    answer = analyze(body(req), PARAMS)
    assert answer.status == 409 and error_code(answer.body) == "SNAPSHOT_ID_MISMATCH"


@pytest.fixture
def server() -> Iterator[int]:
    srv = serve(PARAMS, "127.0.0.1", 0)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        yield int(srv.server_address[1])
    finally:
        srv.shutdown()
        srv.server_close()


def _post(port: int, path: str, data: bytes) -> tuple[int, bytes]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request("POST", path, body=data, headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        return resp.status, resp.read()
    finally:
        conn.close()


def test_over_http(server: int) -> None:
    status, data = _post(server, "/v1/skeleton/analyze", body(good()))
    assert status == 200
    assert data.decode("utf-8") == analyze(body(good()), PARAMS).body
    status, _ = _post(server, "/v1/other", body(good()))
    assert status == 404
    conn = http.client.HTTPConnection("127.0.0.1", server, timeout=10)
    try:
        conn.request("GET", "/healthz")
        assert conn.getresponse().status == 200
    finally:
        conn.close()
