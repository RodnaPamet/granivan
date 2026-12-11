"""Step 0d2, spec 2.1.6: Python reads 0d's spool-line vectors. Every valid line re-encodes to
the vector's bytes, and every reader case gets the vector's classification."""

from __future__ import annotations

import json
from pathlib import Path
from typing import cast

import pytest

from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerRecordInput, prepare_record
from granivan_core.ledger.record import PreparedRecord
from granivan_core.ledger.spool.line import (
    SPOOL_LINE_FORMAT,
    SpoolContext,
    decode_spool_line,
    encode_spool_line,
)

ROOT = Path(__file__).resolve().parents[4]
VECTORS = cast(
    "dict[str, object]",
    json.loads((ROOT / "evals" / "ledger" / "spool-line-v1.json").read_text("utf-8")),
)
VALID = cast("list[dict[str, str]]", VECTORS["valid"])
READER = cast("list[dict[str, str]]", VECTORS["reader"])
_CTX = cast("dict[str, str]", VECTORS["reader_context"])
READER_CTX = SpoolContext(
    _CTX["process"], "paper" if _CTX["binding"] == "paper" else "live", _CTX["database"]
)


def test_the_vector_file_names_the_domain() -> None:
    assert VECTORS["domain"] == SPOOL_LINE_FORMAT
    assert len(VALID) >= 1 and len(READER) >= 1


@pytest.mark.parametrize("case", VALID, ids=[c["name"] for c in VALID])
def test_valid_line_encodes_to_the_vector_bytes(case: dict[str, str]) -> None:
    obj = cast("dict[str, object]", json.loads(case["line"]))
    ctx = SpoolContext(
        cast("str", obj["process"]),
        "paper" if obj["binding"] == "paper" else "live",
        cast("str", obj["database"]),
    )
    prepared = PreparedRecord(
        cast("str", obj["chain_id"]),
        cast("str", obj["type"]),
        cast("int", obj["schema_version"]),
        cast("str", obj["payload"]),
        cast("str", obj["payload_refs"]),
    )
    data, line = encode_spool_line(prepared, cast("str", obj["spool_id"]), ctx)
    assert data == case["line"].encode("utf-8")
    assert line.line_hash == case["line_hash"]
    decoded = decode_spool_line(data[:-1], ctx, LEDGER_RECORD_TYPES)
    assert decoded.kind == "OK" and decoded.line == line


@pytest.mark.parametrize("case", READER, ids=[c["name"] for c in READER])
def test_reader_case_classifies_as_the_vector(case: dict[str, str]) -> None:
    text = case["text"]
    first = text[: text.index("\n")] if "\n" in text else None
    d = (
        None
        if first is None
        else decode_spool_line(first.encode("utf-8"), READER_CTX, LEDGER_RECORD_TYPES)
    )
    expect = case["expect"]
    if expect == "TORN":
        # No newline, or failing checks 1-3 (the reader cuts such a tail of a closed file).
        assert d is None or (d.kind == "CORRUPT" and d.step is not None and d.step <= 3)
    else:
        assert d is not None and d.kind == expect


def test_encode_then_decode_round_trips_with_the_prepared_text() -> None:
    ctx = SpoolContext("worker-paper", "paper", "granivan_paper")
    prepared = prepare_record(
        LedgerRecordInput(
            "system",
            "ledger-synthetic",
            1,
            {"kind": "SYNTHETIC", "note": "é 中 😀 \u0000", "n": None},
            [],
        ),
        LEDGER_RECORD_TYPES,
    )
    data, line = encode_spool_line(prepared, "00000000-0000-4000-8000-000000000999", ctx)
    d = decode_spool_line(data[:-1], ctx, LEDGER_RECORD_TYPES)
    assert d.kind == "OK" and d.line == line
    assert line.payload_text == prepared.payload_text
