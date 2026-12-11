"""Step 0d2: the Python record hash gives 0d's vectors (evals/ledger/record-hash-v1.json), the
preimage bytes where a case gives them, and refuses fields the TS hash refuses."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from granivan_core.ledger import LedgerError, RecordHashFields, record_hash, record_hash_preimage

ROOT = Path(__file__).resolve().parents[4]
VECTORS = json.loads((ROOT / "evals/ledger/record-hash-v1.json").read_text(encoding="utf-8"))


def fields_of(raw: dict[str, str]) -> RecordHashFields:
    return RecordHashFields(
        chain_id=raw["chain_id"],
        seq=int(raw["seq"]),
        prev_hash=raw["prev_hash"],
        type=raw["type"],
        schema_version=int(raw["schema_version"]),
        payload=raw["payload"],
        payload_refs=raw["payload_refs"],
        written_at=raw["written_at"],
        spool_id=raw["spool_id"],
    )


def test_the_vector_file_is_0ds() -> None:
    assert VECTORS["domain"] == "granivan.ledger-record/1"
    assert len(VECTORS["cases"]) >= 10


@pytest.mark.parametrize("case", VECTORS["cases"], ids=lambda c: str(c["name"]))
def test_each_vector(case: dict[str, object]) -> None:
    raw = case["fields"]
    assert isinstance(raw, dict)
    f = fields_of({str(k): str(v) for k, v in raw.items()})  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    if "preimage_hex" in case:
        assert record_hash_preimage(f).hex() == case["preimage_hex"]
    assert record_hash(f) == case["record_hash"]


@pytest.mark.parametrize(
    "change",
    [
        {"chain_id": "acct-1"},
        {"seq": 0},
        {"prev_hash": "0" * 63},
        {"prev_hash": "A" * 64},
        {"seq": True},
        {"schema_version": True},
        {"type": ""},
        {"schema_version": 0},
        {"written_at": "2026-12-09T00:00:00Z"},
        {"spool_id": "00000000-0000-1000-8000-000000000001"},
        {"payload": "\ud800"},
    ],
)
def test_refused_fields(change: dict[str, object]) -> None:
    base = fields_of({str(k): str(v) for k, v in VECTORS["cases"][0]["fields"].items()})
    values = {**{s: getattr(base, s) for s in RecordHashFields.__slots__}, **change}  # pyright: ignore[reportUnknownMemberType]
    with pytest.raises(LedgerError) as info:
        record_hash(RecordHashFields(**values))  # pyright: ignore[reportArgumentType]
    assert info.value.code == "LEDGER_ARGUMENT_INVALID"
