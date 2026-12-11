"""Step 0d2, spec 2.3 and 3.2, as worker_paper on a harness clone: the reader's verdicts come
from public.ledger_writable on the database clock, for rows written through
write_ledger_status (the Python seam of the status write function): NO_ROW, OK,
LATEST_ATTEMPT_FAILED, SEALER_STALE (a 300 ms limit and a real wait), UNSEALED_TOO_OLD. A row
is bound to the role that created it: another role's write is LEDGER_STATUS_NOT_OWNER, and a
row of another role reads UNKNOWN/NOT_OWNER.

A SUCCESS here records a seq the chain holds, so the verify CLI's tail cross-check, which
reads the highest recorded seq, stays inert for the other tests of this session."""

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
    connect_role,
    seal_in_transaction,
)
from granivan_core.ledger.status import (
    LedgerWritableReader,
    LedgerWritableReading,
    write_ledger_status,
)
from granivan_core.testing.postgres import HarnessRun, role_credentials


def connector(run: HarnessRun, base: str) -> Callable[[], Awaitable[asyncpg.Connection]]:
    c = role_credentials(
        run.databases["paper"], base, secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
    )

    async def connect() -> asyncpg.Connection:
        return await connect_role(
            host=c.host,
            port=c.port,
            database=c.database,
            role_base=base,
            binding=c.binding,
            password_file=str(c.password_file),
            ssl=False,
            connect_timeout_ms=10_000,
            lock_wait_timeout_ms=5000,
            transaction_timeout_ms=30_000,
        )

    return connect


def name() -> str:
    return f"t-{uuid.uuid4().hex[:8]}"


def reader(
    run: HarnessRun, process: str, seen_ms: int = 60_000, unsealed_ms: int = 60_000
) -> LedgerWritableReader:
    return LedgerWritableReader(
        connect=connector(run, "worker"),
        process_name=process,
        sealer_seen_limit_ms=seen_ms,
        oldest_unsealed_limit_ms=unsealed_ms,
    )


def test_reader_verdicts_through_the_real_function(granivan_databases: HarnessRun) -> None:
    run = granivan_databases

    async def body() -> None:
        conn = await connector(run, "worker")()
        try:
            p = name()
            assert await reader(run, p).read("system") == LedgerWritableReading("UNKNOWN", "NO_ROW")

            async with conn.transaction():
                sealed = await seal_in_transaction(
                    conn,
                    LedgerRecordInput(
                        "system",
                        "ledger-synthetic",
                        1,
                        {"kind": "SYNTHETIC", "note": p, "n": None},
                        [],
                    ),
                    LEDGER_RECORD_TYPES,
                    AppendOptions(lock_timeout_ms=5000),
                )
            seen_at = await write_ledger_status(
                conn,
                chain_id="system",
                process_name=p,
                event="SUCCESS",
                sealed_seq=sealed.seq,
                failure_code=None,
                oldest_unsealed_at=None,
            )
            assert isinstance(seen_at, Instant)
            ok = reader(run, p)
            assert await ok.read("system") == LedgerWritableReading("WRITABLE", "OK")
            assert await ok.read_ledger_writable("system") == "WRITABLE"

            await write_ledger_status(
                conn,
                chain_id="system",
                process_name=p,
                event="FAILURE",
                sealed_seq=None,
                failure_code="DB_CONNECTION",
                oldest_unsealed_at=None,
            )
            assert await reader(run, p).read("system") == LedgerWritableReading(
                "UNWRITABLE", "LATEST_ATTEMPT_FAILED"
            )

            stale = name()
            await write_ledger_status(
                conn,
                chain_id="system",
                process_name=stale,
                event="SEEN",
                sealed_seq=None,
                failure_code=None,
                oldest_unsealed_at=None,
            )
            await asyncio.sleep(0.5)
            assert await reader(run, stale, seen_ms=300).read("system") == LedgerWritableReading(
                "UNWRITABLE", "SEALER_STALE"
            )

            old = name()
            text = await conn.fetchval(
                "SELECT public.ledger_instant_text(pg_catalog.clock_timestamp()"
                " - interval '10 seconds')"
            )
            assert isinstance(text, str)
            await write_ledger_status(
                conn,
                chain_id="system",
                process_name=old,
                event="SEEN",
                sealed_seq=None,
                failure_code=None,
                oldest_unsealed_at=Instant.parse(text),
            )
            assert await reader(run, old, unsealed_ms=1000).read("system") == LedgerWritableReading(
                "UNWRITABLE", "UNSEALED_TOO_OLD"
            )
            # The same row under a wider limit is fresh.
            assert await reader(run, old).read("system") == LedgerWritableReading("WRITABLE", "OK")
        finally:
            await conn.close()

    asyncio.run(body())


def test_a_row_belongs_to_the_role_that_created_it(granivan_databases: HarnessRun) -> None:
    run = granivan_databases

    async def body() -> None:
        worker = await connector(run, "worker")()
        validator = await connector(run, "validator")()
        try:
            mine = name()
            await write_ledger_status(
                worker,
                chain_id="system",
                process_name=mine,
                event="SEEN",
                sealed_seq=None,
                failure_code=None,
                oldest_unsealed_at=None,
            )
            with pytest.raises(LedgerError) as info:
                await write_ledger_status(
                    validator,
                    chain_id="system",
                    process_name=mine,
                    event="SEEN",
                    sealed_seq=None,
                    failure_code=None,
                    oldest_unsealed_at=None,
                )
            assert info.value.code == "LEDGER_STATUS_NOT_OWNER"

            theirs = name()
            await write_ledger_status(
                validator,
                chain_id="system",
                process_name=theirs,
                event="SEEN",
                sealed_seq=None,
                failure_code=None,
                oldest_unsealed_at=None,
            )
            assert await reader(run, theirs).read("system") == LedgerWritableReading(
                "UNKNOWN", "NOT_OWNER"
            )
        finally:
            await worker.close()
            await validator.close()

    asyncio.run(body())


def test_the_status_write_refuses_a_bad_pairing(granivan_databases: HarnessRun) -> None:
    async def body() -> None:
        conn = await connector(granivan_databases, "worker")()
        try:
            with pytest.raises(LedgerError) as info:
                await write_ledger_status(
                    conn,
                    chain_id="system",
                    process_name=name(),
                    event="SUCCESS",
                    sealed_seq=None,
                    failure_code=None,
                    oldest_unsealed_at=None,
                )
            assert info.value.code == "LEDGER_ARGUMENT_INVALID"
        finally:
            await conn.close()

    asyncio.run(body())
