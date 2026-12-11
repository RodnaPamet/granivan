"""seal_in_transaction (Step 0d2; the prompt's ``seal(conn, ...)`` and the twin of TS
sealInTransaction): one record, appended through public.ledger_append in the caller's
transaction, so it commits or rolls back with the caller's own write. It writes no spool
line. Outside a transaction it refuses (LEDGER_ARGUMENT_INVALID, NO_TRANSACTION) before any
statement: a SELECT there would autocommit the record and break the caller's atomicity.

Every parameter is cast: asyncpg binds by the type it infers.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

import asyncpg

from granivan_core.instant import Instant
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import lock_timeout_option
from granivan_core.ledger.db import ledger_error_of
from granivan_core.ledger.record import LedgerRecordInput, PreparedRecord, prepare_record
from granivan_core.ledger.record_types import RecordTypeRegistry

APPEND_SQL = (
    "SELECT a.seq::text AS seq_text, a.record_hash, a.written_at, a.replayed"
    " FROM public.ledger_append($1::text, $2::text, $3::integer, $4::text, $5::text,"
    " $6::text, $7::integer) AS a"
)


@dataclass(frozen=True, slots=True)
class AppendOptions:
    #: The wait for the chain lock, 1..60000 ms; required.
    lock_timeout_ms: int


@dataclass(frozen=True, slots=True)
class SealedRecord:
    chain_id: str
    seq: int
    record_hash: str
    written_at: Instant
    spool_id: str
    replayed: bool


async def append_prepared(
    conn: asyncpg.Connection, record: PreparedRecord, spool_id: str, lock_timeout_ms: int
) -> SealedRecord:
    """Calls ledger_append on ``conn``, in its transaction (seal_in_transaction and the sealer)."""
    try:
        rows = await conn.fetch(
            APPEND_SQL,
            record.chain_id,
            record.type,
            record.schema_version,
            record.payload_text,
            record.payload_refs_text,
            spool_id,
            lock_timeout_ms,
        )
    except BaseException as err:
        if isinstance(err, (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)):
            raise ledger_error_of(err) from None
        raise
    if len(rows) != 1:
        raise LedgerError("LEDGER_ARGUMENT_INVALID", f"ledger_append returned {len(rows)} rows")
    row = rows[0]
    seq_text = row["seq_text"]
    record_hash = row["record_hash"]
    written_at = row["written_at"]
    replayed = row["replayed"]
    if not (
        isinstance(seq_text, str) and isinstance(record_hash, str) and isinstance(written_at, str)
    ):
        raise LedgerError("LEDGER_ARGUMENT_INVALID", "ledger_append returned an unexpected row")
    return SealedRecord(
        chain_id=record.chain_id,
        seq=int(seq_text),
        record_hash=record_hash,
        # Strict canonical form: a cross-check that SQL's text form equals 0b2's.
        written_at=Instant.parse(written_at),
        spool_id=spool_id,
        replayed=replayed is True,
    )


async def seal_in_transaction(
    conn: asyncpg.Connection,
    record: LedgerRecordInput,
    registry: RecordTypeRegistry,
    options: AppendOptions,
) -> SealedRecord:
    lock_timeout_ms = lock_timeout_option(options.lock_timeout_ms)
    if not conn.is_in_transaction():
        raise LedgerError("LEDGER_ARGUMENT_INVALID", "NO_TRANSACTION")
    prepared = prepare_record(record, registry)
    return await append_prepared(conn, prepared, str(uuid.uuid4()), lock_timeout_ms)
