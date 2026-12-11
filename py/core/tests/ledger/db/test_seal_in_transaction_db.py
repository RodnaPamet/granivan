"""Step 0d2, spec 2.1.3, as worker_paper on a harness clone: seal_in_transaction appends through
the append function in the caller's transaction; a rollback leaves no row; outside a transaction it
refuses before any statement; REPEATABLE READ, a held chain lock, a repeated spool id and an
unknown chain each give their code."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable

import asyncpg
import pytest

from granivan_core.instant import Instant
from granivan_core.ledger import (
    LEDGER_RECORD_TYPES,
    AppendOptions,
    LedgerError,
    LedgerRecordInput,
    prepare_record,
    seal_in_transaction,
)
from granivan_core.ledger.append import append_prepared
from granivan_core.testing.postgres import HarnessRun, open_role_connection

OPTS = AppendOptions(lock_timeout_ms=5000)


def rec(note: str) -> LedgerRecordInput:
    return LedgerRecordInput(
        "system", "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": note, "n": None}, []
    )


def with_conns(run: HarnessRun, n: int, fn: Callable[..., Awaitable[None]]) -> None:
    async def main() -> None:
        db = run.databases["paper"]
        conns = [
            await open_role_connection(
                db, "worker", secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
            )
            for _ in range(n)
        ]
        try:
            await fn(*conns)
        finally:
            for c in conns:
                await c.close()

    asyncio.run(main())


async def count_note(conn: asyncpg.Connection, note: str) -> int:
    v = await conn.fetchval(
        "SELECT count(*)::int FROM public.ledger_record WHERE payload::jsonb->>'note' = $1::text",
        note,
    )
    assert isinstance(v, int)
    return v


def test_seal_commit_rollback_and_no_transaction(granivan_databases: HarnessRun) -> None:
    async def body(conn: asyncpg.Connection) -> None:
        kept = f"kept-{uuid.uuid4().hex[:8]}"
        async with conn.transaction():
            sealed = await seal_in_transaction(conn, rec(kept), LEDGER_RECORD_TYPES, OPTS)
        assert (
            sealed.seq >= 1
            and len(sealed.record_hash) == 64
            and isinstance(sealed.written_at, Instant)
        )
        assert sealed.replayed is False
        assert await count_note(conn, kept) == 1

        rolled = f"rolled-{uuid.uuid4().hex[:8]}"
        with pytest.raises(RuntimeError):
            async with conn.transaction():
                await seal_in_transaction(conn, rec(rolled), LEDGER_RECORD_TYPES, OPTS)
                raise RuntimeError("roll back")
        assert await count_note(conn, rolled) == 0

        with pytest.raises(LedgerError) as info:
            await seal_in_transaction(conn, rec("outside"), LEDGER_RECORD_TYPES, OPTS)
        assert (info.value.code, info.value.detail) == ("LEDGER_ARGUMENT_INVALID", "NO_TRANSACTION")
        assert await count_note(conn, "outside") == 0

    with_conns(granivan_databases, 1, body)


def test_isolation_lock_replay_and_unknown_chain(granivan_databases: HarnessRun) -> None:
    async def body(a: asyncpg.Connection, b: asyncpg.Connection) -> None:
        with pytest.raises(LedgerError) as info:
            async with a.transaction(isolation="repeatable_read"):
                await seal_in_transaction(a, rec("rr"), LEDGER_RECORD_TYPES, OPTS)
        assert info.value.code == "LEDGER_ISOLATION_INVALID"

        # b waits on the chain lock a holds: 50 ms then LEDGER_LOCK_TIMEOUT.
        tx = a.transaction()
        await tx.start()
        try:
            await seal_in_transaction(a, rec("holder"), LEDGER_RECORD_TYPES, OPTS)
            with pytest.raises(LedgerError) as info2:
                async with b.transaction():
                    await seal_in_transaction(
                        b, rec("waiter"), LEDGER_RECORD_TYPES, AppendOptions(lock_timeout_ms=50)
                    )
            assert info2.value.code == "LEDGER_LOCK_TIMEOUT"
        finally:
            await tx.rollback()

        prepared = prepare_record(rec(f"replay-{uuid.uuid4().hex[:8]}"), LEDGER_RECORD_TYPES)
        spool_id = str(uuid.uuid4())
        async with a.transaction():
            first = await append_prepared(a, prepared, spool_id, 5000)
        async with a.transaction():
            again = await append_prepared(a, prepared, spool_id, 5000)
        assert (again.seq, again.record_hash, again.replayed) == (
            first.seq,
            first.record_hash,
            True,
        )

        with pytest.raises(LedgerError) as info3:
            async with a.transaction():
                await seal_in_transaction(
                    a,
                    LedgerRecordInput(
                        str(uuid.uuid4()),
                        "ledger-synthetic",
                        1,
                        {"kind": "SYNTHETIC", "note": "x", "n": None},
                        [],
                    ),
                    LEDGER_RECORD_TYPES,
                    OPTS,
                )
        assert info3.value.code == "LEDGER_CHAIN_UNKNOWN"

    with_conns(granivan_databases, 2, body)
