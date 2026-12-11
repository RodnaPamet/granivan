"""Step 0d2, spec 2.6: the golden chain evals/ledger/chain-v1.jsonl. Its author script imports
the standard library only; it derives the committed file byte for byte; every payload is
canonical by core's rule; every row would pass the record table's CHECKs; granivan_core's
record_hash gives the twenty stored hashes; and verify_chain over it is OK with 20 records."""

from __future__ import annotations

import ast
import asyncio
import re
import runpy
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import cast

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.instant import Instant
from granivan_core.ledger import LEDGER_RECORD_TYPES, ZERO_HASH, RecordHashFields, record_hash
from granivan_core.ledger.record import prepare_refs
from granivan_core.ledger.verify import StoredRecordRow, VerifyOk, verify_chain

ROOT = Path(__file__).resolve().parents[4]
SCRIPT = ROOT / "scripts" / "evals" / "derive_ledger_chain_v1.py"
FIXTURE = ROOT / "evals" / "ledger" / "chain-v1.jsonl"
ALLOWED_IMPORTS = {"argparse", "hashlib", "json", "pathlib", "struct", "sys"}

UUID_V4 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
TYPE_RE = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$")
KEYS = {
    "chain_id",
    "seq",
    "prev_hash",
    "type",
    "schema_version",
    "payload",
    "payload_refs",
    "written_at",
    "spool_id",
    "record_hash",
}


def lines() -> list[str]:
    # Split on \n only: a line holds a raw U+2028, which str.splitlines() would split on.
    text = FIXTURE.read_bytes().decode("utf-8")
    assert text.endswith("\n")
    return text[:-1].split("\n")


def rows() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for line in lines():
        v = parse_json(line)
        assert isinstance(v, dict)
        d = cast("dict[str, object]", v)
        assert set(d) == KEYS
        assert all(isinstance(x, str) for x in d.values())
        out.append(cast("dict[str, str]", d))
    return out


def test_the_author_imports_only_the_listed_standard_library_modules() -> None:
    tree = ast.parse(SCRIPT.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            imported.add((node.module or "").split(".")[0] if node.level == 0 else ".")
    assert imported <= ALLOWED_IMPORTS, imported - ALLOWED_IMPORTS


def test_derive_reproduces_the_committed_file_byte_for_byte() -> None:
    ns = runpy.run_path(str(SCRIPT))
    derive = cast("Callable[[], str]", ns["derive"])
    assert derive().encode("utf-8") == FIXTURE.read_bytes()


def test_twenty_linked_rows_that_the_record_table_would_accept() -> None:
    rs = rows()
    assert len(rs) == 20
    spool_ids: set[str] = set()
    prev = ZERO_HASH
    last_time: Instant | None = None
    for i, r in enumerate(rs, start=1):
        assert r["chain_id"] == "system"
        assert r["seq"] == str(i)
        assert r["prev_hash"] == prev
        assert HEX64.fullmatch(r["prev_hash"]) and HEX64.fullmatch(r["record_hash"])
        assert TYPE_RE.fullmatch(r["type"]) and len(r["type"].encode("utf-8")) <= 128
        assert r["schema_version"] == "1"
        assert UUID_V4.fullmatch(r["spool_id"])
        spool_ids.add(r["spool_id"])
        t = Instant.parse(r["written_at"])
        assert t.to_canonical() == r["written_at"]
        assert last_time is None or t.compare(last_time) > 0
        last_time = t
        prev = r["record_hash"]
    assert len(spool_ids) == 20


def test_every_line_and_payload_is_canonical_and_a_valid_synthetic_payload() -> None:
    model = LEDGER_RECORD_TYPES.get("ledger-synthetic", 1)
    assert model is not None
    for line in lines():
        assert canonical_json_text(parse_json(line)) == line
    for r in rows():
        assert canonical_json_text(parse_json(r["payload"])) == r["payload"]
        assert prepare_refs(parse_json(r["payload_refs"])) == r["payload_refs"]
        payload = parse_json(r["payload"])
        assert isinstance(payload, dict) and set(cast("dict[str, object]", payload)) == {
            "kind",
            "note",
            "n",
        }
        model.model.model_validate_json(r["payload"])


def test_the_variety_spec_2_6_asks_for_is_present() -> None:
    payloads = [r["payload"] for r in rows()]
    joined = "".join(payloads)
    for needle in ("\u00e9", "\u4e2d", "\U0001f600", "\\u0000", "\\u001f", "\u007f", "\u2028"):
        assert needle in joined, needle
    for esc in ('\\"', "\\\\", "\\b", "\\f", "\\n", "\\r", "\\t", "/"):
        assert esc in joined, esc
    notes = [cast("dict[str, object]", parse_json(p))["note"] for p in payloads]
    assert any(isinstance(n, str) and len(n.encode("utf-8")) == 300 for n in notes)
    assert any(isinstance(n, str) and len(n) == 32_768 for n in notes)
    assert "0.3 2.68 1.01 0.00000001" in notes
    ref_counts = {len(cast("list[object]", parse_json(r["payload_refs"]))) for r in rows()}
    assert {0, 1, 2} <= ref_counts
    times = [r["written_at"] for r in rows()]
    assert "2028-02-29T00:00:00.999999Z" in times
    assert any(t.endswith(".000000Z") for t in times)
    assert any(t.endswith(".999999Z") for t in times)
    assert any(t.startswith("2027-12-31T23:59:59") for t in times)


def stored(r: dict[str, str]) -> StoredRecordRow:
    return StoredRecordRow(
        seq=r["seq"],
        prev_hash=r["prev_hash"],
        record_hash=r["record_hash"],
        type=r["type"],
        schema_version=int(r["schema_version"]),
        payload=r["payload"],
        payload_refs=r["payload_refs"],
        written_at_micros=str(Instant.parse(r["written_at"]).epoch_micros),
        spool_id=r["spool_id"],
    )


class _Memory:
    def __init__(self, chain: Sequence[StoredRecordRow]) -> None:
        self._rows = list(chain)

    async def read_page(self, chain_id: str, after_seq: int, limit: int) -> list[StoredRecordRow]:
        del chain_id
        return [r for r in self._rows if int(r.seq) > after_seq][:limit]

    async def max_seq(self, chain_id: str) -> int | None:
        del chain_id
        return max((int(r.seq) for r in self._rows), default=None)

    async def next_chains(self, after: str | None, limit: int) -> list[str]:
        del after, limit
        return ["system"]


def test_granivan_core_reproduces_the_twenty_hashes_and_verify_chain_is_ok() -> None:
    rs = rows()
    for r in rs:
        assert (
            record_hash(
                RecordHashFields(
                    chain_id=r["chain_id"],
                    seq=int(r["seq"]),
                    prev_hash=r["prev_hash"],
                    type=r["type"],
                    schema_version=int(r["schema_version"]),
                    payload=r["payload"],
                    payload_refs=r["payload_refs"],
                    written_at=r["written_at"],
                    spool_id=r["spool_id"],
                )
            )
            == r["record_hash"]
        )
    result = asyncio.run(verify_chain(_Memory([stored(r) for r in rs]), "system", 7))
    assert result == VerifyOk("system", 20, rs[-1]["record_hash"])
