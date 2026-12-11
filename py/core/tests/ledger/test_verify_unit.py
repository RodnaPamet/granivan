"""Step 0d2, spec 2.2 and 3.1: verify_chain over in-memory chains, the Python port of 0d's
chain-fixtures. Each tamper kind gives its first {seq, code} in TypeScript's fixed order;
pages are bounded by page_size (3 here), a break at a page boundary is found, rows appended
after max_seq is read are ignored, and the tail cross-check reports TAIL_BELOW_STATUS."""

from __future__ import annotations

import asyncio
import dataclasses
import hashlib
from collections.abc import Callable, Mapping, Sequence

import pytest

from granivan_core.canonical_json import canonical_json_text
from granivan_core.instant import Instant
from granivan_core.ledger import ZERO_HASH, RecordHashFields, record_hash
from granivan_core.ledger.verify import (
    PAGE_SIZE,
    StoredRecordRow,
    VerifyBreak,
    VerifyCode,
    VerifyOk,
    VerifyResult,
    verify_chain,
    verify_chain_with_tail,
)

CHAIN = "system"
BASE = Instant.parse("2026-12-09T00:00:00.000000Z")


def fixture_uuid(seed: str, i: int) -> str:
    """chain-fixtures.ts fixtureUuid: a UUID v4 drawn from SHA-256(seed, i)."""
    h = hashlib.sha256(f"granivan.ledger-fixture/1\0{seed}\0{i}".encode()).hexdigest()
    variant = format((int(h[16], 16) & 0x3) | 0x8, "x")
    return f"{h[0:8]}-{h[8:12]}-4{h[13:16]}-{variant}{h[17:20]}-{h[20:32]}"


def rehash(chain_id: str, row: StoredRecordRow) -> StoredRecordRow:
    h = record_hash(
        RecordHashFields(
            chain_id=chain_id,
            seq=int(row.seq),
            prev_hash=row.prev_hash,
            type=row.type,
            schema_version=row.schema_version,
            payload=row.payload,
            payload_refs=row.payload_refs,
            written_at=Instant.from_epoch_micros(int(row.written_at_micros)).to_canonical(),
            spool_id=row.spool_id,
        )
    )
    return dataclasses.replace(row, record_hash=h)


def rechain(chain_id: str, rows: list[StoredRecordRow], start: int) -> list[StoredRecordRow]:
    for i in range(start, len(rows)):
        prev = ZERO_HASH if i == 0 else rows[i - 1].record_hash
        rows[i] = rehash(chain_id, dataclasses.replace(rows[i], prev_hash=prev))
    return rows


def build_chain(chain_id: str, count: int, seed: str) -> list[StoredRecordRow]:
    rows: list[StoredRecordRow] = []
    for i in range(1, count + 1):
        refs = (
            canonical_json_text(
                [{"licence": "IBKR", "sha256": hashlib.sha256(f"{seed}:{i}".encode()).hexdigest()}]
            )
            if i % 3 == 0
            else "[]"
        )
        rows.append(
            StoredRecordRow(
                seq=str(i),
                prev_hash="",
                record_hash="",
                type="ledger-synthetic",
                schema_version=1,
                payload=canonical_json_text(
                    {"kind": "SYNTHETIC", "note": f"fixture {seed} record {i}", "n": i}
                ),
                payload_refs=refs,
                written_at_micros=str(BASE.plus_micros(i * 1_000_001).epoch_micros),
                spool_id=fixture_uuid(seed, i),
            )
        )
    return rechain(chain_id, rows, 0)


def at(rows: Sequence[StoredRecordRow], seq: int) -> int:
    return next(i for i, r in enumerate(rows) if r.seq == str(seq))


def edited(seq: int) -> str:
    return canonical_json_text({"kind": "SYNTHETIC", "note": "edited", "n": seq})


Tamper = tuple[list[StoredRecordRow], int, VerifyCode]


def edit_payload(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    out = list(rows)
    i = at(out, seq)
    out[i] = dataclasses.replace(out[i], payload=edited(seq))
    return out, seq, "LEDGER_HASH_MISMATCH"


def delete_row(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    return [r for r in rows if r.seq != str(seq)], seq + 1, "LEDGER_SEQ_GAP"


def swap_seq(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    out = list(rows)
    i, j = at(out, seq), at(out, seq + 1)
    a, b = out[i], out[j]
    out[i] = dataclasses.replace(b, seq=a.seq)
    out[j] = dataclasses.replace(a, seq=b.seq)
    return out, seq, "LEDGER_PREV_HASH_MISMATCH"


def edit_and_rehash(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    out = list(rows)
    i = at(out, seq)
    out[i] = rehash(CHAIN, dataclasses.replace(out[i], payload=edited(seq)))
    return out, seq + 1, "LEDGER_PREV_HASH_MISMATCH"


def non_canonical_tail(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    out = list(rows)
    i = at(out, seq)
    out[i] = dataclasses.replace(out[i], payload='{"note": "spaced", "kind": "SYNTHETIC"}')
    rechain(CHAIN, out, i)
    return out, seq, "LEDGER_PAYLOAD_NOT_CANONICAL"


def unsorted_refs_tail(rows: Sequence[StoredRecordRow], seq: int) -> Tamper:
    """Canonical JSON refs in the wrong order, the tail rehashed: refs check 4 only."""
    out = list(rows)
    i = at(out, seq)
    refs = canonical_json_text(
        [{"licence": "THETADATA", "sha256": "a" * 64}, {"licence": "IBKR", "sha256": "b" * 64}]
    )
    out[i] = dataclasses.replace(out[i], payload_refs=refs)
    rechain(CHAIN, out, i)
    return out, seq, "LEDGER_PAYLOAD_NOT_CANONICAL"


class Memory:
    """An in-memory page source that records the most rows it handed out in one call."""

    def __init__(
        self, by_chain: Mapping[str, Sequence[StoredRecordRow]], max_seq: int | None = None
    ) -> None:
        self.by_chain = by_chain
        self.forced_max = max_seq
        self.max_rows = 0
        self.pages = 0

    async def read_page(self, chain_id: str, after_seq: int, limit: int) -> list[StoredRecordRow]:
        rows = sorted(
            (r for r in self.by_chain.get(chain_id, []) if int(r.seq) > after_seq),
            key=lambda r: int(r.seq),
        )[:limit]
        self.max_rows = max(self.max_rows, len(rows))
        self.pages += 1
        return rows

    async def max_seq(self, chain_id: str) -> int | None:
        if self.forced_max is not None:
            return self.forced_max
        rows = self.by_chain.get(chain_id, [])
        return max((int(r.seq) for r in rows), default=None)

    async def next_chains(self, after: str | None, limit: int) -> list[str]:
        return sorted(c for c, rs in self.by_chain.items() if rs and c > (after or ""))[:limit]


class Tail:
    def __init__(self, sealed: int | None) -> None:
        self.sealed = sealed

    async def max_sealed_seq(self, chain_id: str) -> int | None:
        del chain_id
        return self.sealed


ROWS = build_chain(CHAIN, 10, "verify-unit")


def run(source: Memory, page_size: int = PAGE_SIZE) -> VerifyResult:
    return asyncio.run(verify_chain(source, CHAIN, page_size))


def first_break(r: VerifyResult) -> tuple[int, str]:
    assert isinstance(r, VerifyBreak), r
    return (r.seq, r.code)


def test_page_size_is_ten_thousand() -> None:
    assert PAGE_SIZE == 10_000


def test_a_built_chain_verifies_with_any_page_size() -> None:
    for size in (1, 3, 10, PAGE_SIZE):
        assert run(Memory({CHAIN: ROWS}), size) == VerifyOk(CHAIN, 10, ROWS[9].record_hash)


TAMPERS: list[tuple[str, Callable[[Sequence[StoredRecordRow], int], Tamper], int]] = [
    ("edit_payload", edit_payload, 4),
    ("delete_row", delete_row, 5),
    ("swap_seq", swap_seq, 3),
    ("edit_and_rehash", edit_and_rehash, 6),
    ("non_canonical_tail", non_canonical_tail, 7),
    ("unsorted_refs_tail", unsorted_refs_tail, 8),
]


@pytest.mark.parametrize(("name", "tamper", "seq"), TAMPERS, ids=[t[0] for t in TAMPERS])
@pytest.mark.parametrize("page_size", [3, PAGE_SIZE])
def test_each_tamper_gives_its_first_break(
    name: str,
    tamper: Callable[[Sequence[StoredRecordRow], int], Tamper],
    seq: int,
    page_size: int,
) -> None:
    del name
    rows, want_seq, want_code = tamper(ROWS, seq)
    assert first_break(run(Memory({CHAIN: rows}), page_size)) == (want_seq, want_code)


@pytest.mark.parametrize(
    ("tamper", "seq"),
    [
        (edit_payload, 3),
        (edit_payload, 4),
        (delete_row, 3),
        (delete_row, 4),
        (swap_seq, 3),
        (edit_and_rehash, 3),
        (non_canonical_tail, 4),
    ],
)
def test_a_break_at_a_page_boundary_is_found(
    tamper: Callable[[Sequence[StoredRecordRow], int], Tamper], seq: int
) -> None:
    # With page_size 3, seq 3 is the last row of the first page and seq 4 the first of the next.
    rows, want_seq, want_code = tamper(ROWS, seq)
    assert first_break(run(Memory({CHAIN: rows}), 3)) == (want_seq, want_code)


def test_the_checks_run_in_the_fixed_order() -> None:
    # A row that fails all four at once is reported as a seq gap.
    bad = list(ROWS)
    bad[4] = dataclasses.replace(bad[4], seq="6", prev_hash="1" * 64, payload='{"b":1, "a":2}')
    assert first_break(run(Memory({CHAIN: [r for i, r in enumerate(bad) if i != 5]}))) == (
        6,
        "LEDGER_SEQ_GAP",
    )
    # Link and hash both wrong: the link is reported.
    link_and_hash = list(ROWS)
    link_and_hash[2] = dataclasses.replace(link_and_hash[2], prev_hash="2" * 64)
    assert first_break(run(Memory({CHAIN: link_and_hash}))) == (3, "LEDGER_PREV_HASH_MISMATCH")
    # Hash and canonical form both wrong: the hash is reported.
    hash_and_form = list(ROWS)
    hash_and_form[1] = dataclasses.replace(hash_and_form[1], payload='{"b":1, "a":2}')
    assert first_break(run(Memory({CHAIN: hash_and_form}))) == (2, "LEDGER_HASH_MISMATCH")


def test_unhashable_stored_fields_are_a_hash_mismatch() -> None:
    bad = list(ROWS)
    bad[0] = dataclasses.replace(bad[0], spool_id="not-a-uuid")
    assert first_break(run(Memory({CHAIN: bad}))) == (1, "LEDGER_HASH_MISMATCH")
    beyond = list(ROWS)
    beyond[1] = dataclasses.replace(beyond[1], written_at_micros=str(10**20))
    assert first_break(run(Memory({CHAIN: beyond}))) == (2, "LEDGER_HASH_MISMATCH")


def test_a_cut_tail_below_max_seq_is_a_seq_gap() -> None:
    # max_seq says 10, the pages end at 8.
    assert first_break(run(Memory({CHAIN: ROWS[:8]}, max_seq=10), 3)) == (9, "LEDGER_SEQ_GAP")


def test_pages_hold_at_most_page_size_rows() -> None:
    m = Memory({CHAIN: ROWS})
    assert isinstance(run(m, 3), VerifyOk)
    assert m.max_rows == 3
    assert m.pages == 4


def test_an_empty_chain_verifies_and_appends_after_max_seq_are_ignored() -> None:
    assert run(Memory({})) == VerifyOk(CHAIN, 0, None)
    # max_seq read as 7; the source then hands out rows beyond it, which are not verified.
    tampered_after = list(ROWS)
    tampered_after[8] = dataclasses.replace(tampered_after[8], payload=edited(9))
    for size in (3, 4, PAGE_SIZE):
        assert run(Memory({CHAIN: tampered_after}, max_seq=7), size) == VerifyOk(
            CHAIN, 7, ROWS[6].record_hash
        )


def test_page_size_must_be_a_positive_integer() -> None:
    for bad in (0, -1):
        with pytest.raises(ValueError, match="page_size"):
            run(Memory({CHAIN: ROWS}), bad)


def test_the_tail_cross_check_reports_tail_below_status() -> None:
    m = Memory({CHAIN: ROWS[:9]})
    r = asyncio.run(verify_chain_with_tail(m, Tail(10), CHAIN))
    assert isinstance(r, VerifyBreak)
    assert (r.seq, r.code, r.detail.startswith("TAIL_BELOW_STATUS")) == (
        10,
        "LEDGER_SEQ_GAP",
        True,
    )
    assert isinstance(asyncio.run(verify_chain_with_tail(m, Tail(9), CHAIN)), VerifyOk)
    assert isinstance(asyncio.run(verify_chain_with_tail(m, Tail(None), CHAIN)), VerifyOk)
    # A break verify_chain found is reported, never replaced by the tail check.
    rows, _, _ = edit_payload(ROWS[:9], 2)
    r2 = asyncio.run(verify_chain_with_tail(Memory({CHAIN: rows}), Tail(10), CHAIN))
    assert first_break(r2) == (2, "LEDGER_HASH_MISMATCH")


def test_the_source_protocol_has_no_way_to_read_blobs() -> None:
    from granivan_core.ledger.verify import ChainPageSource

    methods = {n for n in vars(ChainPageSource) if not n.startswith("_")}
    assert methods == {"read_page", "max_seq", "next_chains"}


def test_a_genesis_prev_hash_that_is_not_zero_is_a_link_break() -> None:
    # Step 0H-review: every link and hash relinked from a non-zero genesis; only the genesis
    # check sees it.
    rows = list(ROWS)
    rows[0] = rehash(CHAIN, dataclasses.replace(rows[0], prev_hash="1" * 64))
    for i in range(1, len(rows)):
        rows[i] = rehash(CHAIN, dataclasses.replace(rows[i], prev_hash=rows[i - 1].record_hash))
    assert first_break(run(Memory({CHAIN: rows}))) == (1, "LEDGER_PREV_HASH_MISMATCH")
