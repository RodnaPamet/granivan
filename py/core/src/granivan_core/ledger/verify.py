"""The Python chain verifier (Step 0d2, spec 2.2; the twin of packages/ledger/src/verify/verify.ts).

It walks one chain in keyset pages on its primary key (chain_id, seq), each page its own short
read, holding at most one page of rows. It reads max_seq first and verifies up to it, so appends
made after the start are ignored. It never reads vendor_blob: a chain verifies with every blob
purged (G43).

Per row, in TypeScript's fixed order (both verifiers report the same first seq and code):

1. seq is the next expected (1, 2, ...)                       -> LEDGER_SEQ_GAP
2. prev_hash is the previous record_hash (genesis: 64 zeros)  -> LEDGER_PREV_HASH_MISMATCH
3. record_hash(fields) equals the stored record_hash          -> LEDGER_HASH_MISMATCH
4. payload and payload_refs are canonical, refs well-formed   -> LEDGER_PAYLOAD_NOT_CANONICAL

A deleted tail, or a whole tail rewritten with valid payloads, is invisible to a hash chain;
the outside anchor (6a, 13d) and the CLI's status cross-check address it.
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Final, Literal, Protocol, cast

import asyncpg

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.instant import Instant
from granivan_core.ledger.db import ledger_error_of
from granivan_core.ledger.record import prepare_refs
from granivan_core.ledger.record_hash import ZERO_HASH, RecordHashFields, record_hash

PAGE_SIZE: Final = 10_000

VerifyCode = Literal[
    "LEDGER_SEQ_GAP",
    "LEDGER_PREV_HASH_MISMATCH",
    "LEDGER_HASH_MISMATCH",
    "LEDGER_PAYLOAD_NOT_CANONICAL",
]


@dataclass(frozen=True, slots=True)
class StoredRecordRow:
    seq: str
    prev_hash: str
    record_hash: str
    type: str
    schema_version: int
    payload: str
    payload_refs: str
    #: Epoch microseconds as decimal text, read in SQL; never a driver datetime.
    written_at_micros: str
    spool_id: str


class ChainPageSource(Protocol):
    async def read_page(
        self, chain_id: str, after_seq: int, limit: int
    ) -> Sequence[StoredRecordRow]: ...

    async def max_seq(self, chain_id: str) -> int | None: ...

    async def next_chains(self, after: str | None, limit: int) -> Sequence[str]: ...


class StatusTailSource(Protocol):
    """The highest last_sealed_seq any sealer recorded for the chain (the CLI's tail check)."""

    async def max_sealed_seq(self, chain_id: str) -> int | None: ...


@dataclass(frozen=True, slots=True)
class VerifyOk:
    chain_id: str
    records: int
    last_hash: str | None
    ok: Literal[True] = True


@dataclass(frozen=True, slots=True)
class VerifyBreak:
    chain_id: str
    seq: int
    code: VerifyCode
    detail: str
    ok: Literal[False] = False


VerifyResult = VerifyOk | VerifyBreak

# JavaScript's BigInt(text) for the decimal forms a row can carry; anything else throws there
# and raises here (an error, not a break).
_SEQ_TEXT_RE = re.compile(r"[ \t\n\r]*[+-]?[0-9]+[ \t\n\r]*", re.ASCII)


def _seq_of(text: str) -> int:
    if _SEQ_TEXT_RE.fullmatch(text) is None:
        raise ValueError(f"seq {text!r} is not an integer")
    return int(text)


def _is_canonical(text: str) -> bool:
    try:
        return canonical_json_text(parse_json(text)) == text
    except Exception:
        return False


def _refs_canonical(text: str) -> bool:
    if not _is_canonical(text):
        return False
    try:
        return prepare_refs(parse_json(text)) == text
    except Exception:
        return False


async def verify_chain(
    source: ChainPageSource, chain_id: str, page_size: int = PAGE_SIZE
) -> VerifyResult:
    size = cast("object", page_size)
    if isinstance(size, bool) or not isinstance(size, int) or size < 1:
        raise ValueError("page_size must be a positive integer")
    top = await source.max_seq(chain_id)
    if top is None:
        return VerifyOk(chain_id, 0, None)
    expected = 1
    prev = ZERO_HASH
    after = 0

    def fail(seq: int, code: VerifyCode, detail: str) -> VerifyBreak:
        return VerifyBreak(chain_id, seq, code, detail)

    while expected <= top:
        page = await source.read_page(chain_id, after, page_size)
        if len(page) == 0:
            return fail(
                expected,
                "LEDGER_SEQ_GAP",
                f"expected {expected}, found the end of the chain below max {top}",
            )
        for row in page:
            seq = _seq_of(row.seq)
            if seq > top:
                return VerifyOk(chain_id, top, prev)
            if seq != expected:
                return fail(seq, "LEDGER_SEQ_GAP", f"expected {expected}, found {seq}")
            if row.prev_hash != prev:
                return fail(
                    seq, "LEDGER_PREV_HASH_MISMATCH", f"prev_hash {row.prev_hash} is not {prev}"
                )
            try:
                computed = record_hash(
                    RecordHashFields(
                        chain_id=chain_id,
                        seq=seq,
                        prev_hash=row.prev_hash,
                        type=row.type,
                        schema_version=row.schema_version,
                        payload=row.payload,
                        payload_refs=row.payload_refs,
                        written_at=Instant.from_epoch_micros(
                            _seq_of(row.written_at_micros)
                        ).to_canonical(),
                        spool_id=row.spool_id,
                    )
                )
            except Exception as err:
                return fail(
                    seq, "LEDGER_HASH_MISMATCH", f"the stored fields cannot be hashed: {err}"
                )
            if computed != row.record_hash:
                return fail(
                    seq,
                    "LEDGER_HASH_MISMATCH",
                    f"record_hash {row.record_hash}, recomputed {computed}",
                )
            if not _is_canonical(row.payload):
                return fail(seq, "LEDGER_PAYLOAD_NOT_CANONICAL", "payload is not canonical JSON")
            if not _refs_canonical(row.payload_refs):
                return fail(
                    seq,
                    "LEDGER_PAYLOAD_NOT_CANONICAL",
                    "payload_refs is not a canonical, sorted array of {licence, sha256}",
                )
            prev = row.record_hash
            after = seq
            expected = seq + 1
    return VerifyOk(chain_id, top, prev)


async def verify_chain_with_tail(
    source: ChainPageSource,
    status: StatusTailSource,
    chain_id: str,
    page_size: int = PAGE_SIZE,
) -> VerifyResult:
    """verify_chain, then the tail cross-check: a sealer writes last_sealed_seq in its append's
    transaction, so a value read before max_seq can never exceed it unless the tail was cut.
    Reported beside verify_chain's result, never instead of a break it found."""
    sealed = await status.max_sealed_seq(chain_id)
    r = await verify_chain(source, chain_id, page_size)
    if isinstance(r, VerifyOk) and sealed is not None and sealed > r.records:
        return VerifyBreak(
            chain_id,
            r.records + 1,
            "LEDGER_SEQ_GAP",
            f"TAIL_BELOW_STATUS: a sealer recorded seq {sealed}, the chain ends at {r.records}",
        )
    return r


# The SQL is TypeScript's (verify.ts), with $n placeholders. Every column is qualified and no
# output column is named like one the query sorts or filters on: a bare ORDER BY seq after
# seq::text would sort as text (1, 10, 11, ..., 2).
READ_PAGE_SQL: Final = """SELECT r.seq::text AS seq_text, r.prev_hash, r.record_hash, r.type, r.schema_version, r.payload, r.payload_refs,
                 ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS written_at_us, r.spool_id
            FROM public.ledger_record r
           WHERE r.chain_id = $1::text AND r.seq > $2::bigint
           ORDER BY r.seq LIMIT $3::integer"""  # noqa: E501 - TypeScript's text, character for character
MAX_SEQ_SQL: Final = (
    "SELECT max(r.seq)::text AS max_seq FROM public.ledger_record r WHERE r.chain_id = $1::text"
)
# --all walks every chain with a record or a status row with a sealed seq (Step 0H-review): a
# chain whose every record was deleted, or a TRUNCATE, is named only by its status row.
NEXT_CHAINS_SQL: Final = """SELECT c.chain FROM (SELECT r.chain_id AS chain FROM public.ledger_record r
           UNION SELECT s.chain_id AS chain FROM public.ledger_status s WHERE s.last_sealed_seq IS NOT NULL) c
           WHERE c.chain > $1::text ORDER BY c.chain LIMIT $2::integer"""  # noqa: E501 - TypeScript's text
MAX_SEALED_SEQ_SQL: Final = "SELECT max(s.last_sealed_seq)::text AS m FROM public.ledger_status s WHERE s.chain_id = $1::text"  # noqa: E501 - TypeScript's text


async def _read[T](conn: asyncpg.Connection, fn: Callable[[], Awaitable[T]]) -> T:
    """One short read transaction; a database refusal is a LedgerDbError (DB_<SQLSTATE>)."""
    try:
        async with conn.transaction():
            return await fn()
    except BaseException as err:
        if isinstance(err, (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)):
            raise ledger_error_of(err) from None
        raise


def _text(v: object, name: str) -> str:
    if not isinstance(v, str):
        raise TypeError(f"{name} is not text")
    return v


def _optional_int(v: object) -> int | None:
    if v is None:
        return None
    return int(_text(v, "max"))


class PostgresChainSource:
    """Reads through one asyncpg connection, each call its own short transaction."""

    def __init__(self, conn: asyncpg.Connection) -> None:
        self._conn = conn

    async def read_page(self, chain_id: str, after_seq: int, limit: int) -> list[StoredRecordRow]:
        rows = await _read(
            self._conn, lambda: self._conn.fetch(READ_PAGE_SQL, chain_id, after_seq, limit)
        )
        out: list[StoredRecordRow] = []
        for r in rows:
            version: object = r["schema_version"]
            if isinstance(version, bool) or not isinstance(version, int):
                raise TypeError("schema_version is not an integer")
            out.append(
                StoredRecordRow(
                    seq=_text(r["seq_text"], "seq"),
                    prev_hash=_text(r["prev_hash"], "prev_hash"),
                    record_hash=_text(r["record_hash"], "record_hash"),
                    type=_text(r["type"], "type"),
                    schema_version=version,
                    payload=_text(r["payload"], "payload"),
                    payload_refs=_text(r["payload_refs"], "payload_refs"),
                    written_at_micros=_text(r["written_at_us"], "written_at"),
                    spool_id=_text(r["spool_id"], "spool_id"),
                )
            )
        return out

    async def max_seq(self, chain_id: str) -> int | None:
        v = await _read(self._conn, lambda: self._conn.fetchval(MAX_SEQ_SQL, chain_id))
        return _optional_int(v)

    async def next_chains(self, after: str | None, limit: int) -> list[str]:
        rows = await _read(
            self._conn,
            lambda: self._conn.fetch(NEXT_CHAINS_SQL, "" if after is None else after, limit),
        )
        return [_text(r["chain"], "chain") for r in rows]


class PostgresStatusTailSource:
    def __init__(self, conn: asyncpg.Connection) -> None:
        self._conn = conn

    async def max_sealed_seq(self, chain_id: str) -> int | None:
        v = await _read(self._conn, lambda: self._conn.fetchval(MAX_SEALED_SEQ_SQL, chain_id))
        return _optional_int(v)
