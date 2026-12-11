"""The only database calls a sealer makes (Step 0d2, the twin of
packages/ledger/src/sealer/db-port.ts), injectable so the sealer's unit tests run without a
database and a crash test can stop a child inside an append. Every call is its own short
transaction; ``append_and_record`` appends and writes the status SUCCESS in one, so
last_sealed_seq can never run ahead of the chain.

``PostgresSealerDbPort`` holds one asyncpg connection, opened on first use through
``connect``; a connection that has closed (a dropped link, a terminated backend) is replaced
through ``connect`` on the next call. Every instant goes in as text through
``$n::text::timestamptz``: asyncpg refuses a str bound to timestamptz.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Literal, Protocol, TypeVar

import asyncpg

from granivan_core.ledger.append import append_prepared
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.db import ledger_error_of
from granivan_core.ledger.spool.line import SpoolLineRecord

T = TypeVar("T")

StatusEvent = Literal["SEEN", "FAILURE"]


@dataclass(frozen=True, slots=True)
class AppendResult:
    seq: int
    record_hash: str
    replayed: bool


@dataclass(frozen=True, slots=True)
class OwnedRow:
    chain_id: str
    oldest_unsealed_at: str | None


@dataclass(frozen=True, slots=True)
class DatabaseIdentity:
    database: str
    #: lower(database_binding.binding): 0c stores PAPER/LIVE.
    binding: str | None


class SealerDbPort(Protocol):
    async def db_time(self) -> str:
        """ledger_instant_text(clock_timestamp())."""
        ...

    async def identity(self) -> DatabaseIdentity: ...

    async def owned_rows(self, process_name: str) -> Sequence[OwnedRow]: ...

    async def append_and_record(
        self, line: SpoolLineRecord, oldest_unsealed_at: str | None, spool_failure: bool
    ) -> AppendResult: ...

    async def record_status(
        self,
        chain_id: str,
        event: StatusEvent,
        failure_code: str | None,
        oldest_unsealed_at: str | None,
    ) -> None: ...

    async def count_sealed(self, spool_ids: Sequence[str]) -> int: ...


@dataclass(frozen=True, slots=True)
class PortHooks:
    #: Runs inside append_and_record's transaction after the append, before the commit.
    after_append: Callable[[SpoolLineRecord, asyncpg.Connection], Awaitable[None]] | None = None


DB_TIME_SQL = "SELECT public.ledger_instant_text(pg_catalog.clock_timestamp()) AS t"
IDENTITY_SQL = (
    "SELECT pg_catalog.current_database()::text AS db,"
    " (SELECT lower(b.binding) FROM public.database_binding b) AS binding"
)
OWNED_ROWS_SQL = (
    "SELECT s.chain_id, public.ledger_instant_text(s.oldest_unsealed_at) AS oldest"
    " FROM public.ledger_status s WHERE s.process_name = $1::text"
    " AND s.owner_role = session_user::text ORDER BY s.chain_id LIMIT 10000"
)
STATUS_WRITE_SQL = (
    "SELECT public.ledger_status_write($1::text, $2::text, $3::text, $4::bigint, $5::text,"
    " $6::text::timestamptz)"
)
COUNT_SEALED_SQL = (
    "SELECT count(*)::text AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])"
)

_DB_ERRORS = (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)


class PostgresSealerDbPort:
    def __init__(
        self,
        connect: Callable[[], Awaitable[asyncpg.Connection]],
        process_name: str,
        lock_timeout_ms: int,
        hooks: PortHooks | None = None,
    ) -> None:
        self._connect = connect
        self._process_name = process_name
        self._lock_timeout_ms = lock_timeout_ms
        self._hooks = hooks if hooks is not None else PortHooks()
        self._conn: asyncpg.Connection | None = None

    async def _get(self) -> asyncpg.Connection:
        if self._conn is not None and not self._conn.is_closed():
            return self._conn
        old, self._conn = self._conn, None
        if old is not None:
            old.terminate()
        self._conn = await self._connect()
        return self._conn

    async def _run(self, fn: Callable[[asyncpg.Connection], Awaitable[T]]) -> T:
        try:
            conn = await self._get()
            return await fn(conn)
        except LedgerError:
            raise
        except _DB_ERRORS as err:
            raise ledger_error_of(err) from None

    async def close(self) -> None:
        conn, self._conn = self._conn, None
        if conn is not None and not conn.is_closed():
            try:
                await conn.close(timeout=5)
            except (*_DB_ERRORS, RuntimeError):
                conn.terminate()

    async def db_time(self) -> str:
        async def fn(conn: asyncpg.Connection) -> str:
            t = await conn.fetchval(DB_TIME_SQL)
            if not isinstance(t, str):
                raise LedgerError("LEDGER_ARGUMENT_INVALID", "ledger_instant_text returned no text")
            return t

        return await self._run(fn)

    async def identity(self) -> DatabaseIdentity:
        async def fn(conn: asyncpg.Connection) -> DatabaseIdentity:
            row = await conn.fetchrow(IDENTITY_SQL)
            if row is None:
                raise LedgerError("LEDGER_ARGUMENT_INVALID", "the identity query returned no row")
            db, binding = row["db"], row["binding"]
            if not isinstance(db, str) or not (binding is None or isinstance(binding, str)):
                raise LedgerError("LEDGER_ARGUMENT_INVALID", "the identity row has wrong types")
            return DatabaseIdentity(db, binding)

        return await self._run(fn)

    async def owned_rows(self, process_name: str) -> Sequence[OwnedRow]:
        async def fn(conn: asyncpg.Connection) -> Sequence[OwnedRow]:
            rows = await conn.fetch(OWNED_ROWS_SQL, process_name)
            out: list[OwnedRow] = []
            for r in rows:
                chain, oldest = r["chain_id"], r["oldest"]
                if not isinstance(chain, str) or not (oldest is None or isinstance(oldest, str)):
                    raise LedgerError("LEDGER_ARGUMENT_INVALID", "a status row has wrong types")
                out.append(OwnedRow(chain, oldest))
            return out

        return await self._run(fn)

    async def append_and_record(
        self, line: SpoolLineRecord, oldest_unsealed_at: str | None, spool_failure: bool
    ) -> AppendResult:
        async def fn(conn: asyncpg.Connection) -> AppendResult:
            async with conn.transaction():
                sealed = await append_prepared(
                    conn, line.prepared(), line.spool_id, self._lock_timeout_ms
                )
                if self._hooks.after_append is not None:
                    await self._hooks.after_append(line, conn)
                await conn.fetchval(
                    STATUS_WRITE_SQL,
                    line.chain_id,
                    self._process_name,
                    "SUCCESS",
                    sealed.seq,
                    None,
                    oldest_unsealed_at,
                )
                if spool_failure:
                    await conn.fetchval(
                        STATUS_WRITE_SQL,
                        line.chain_id,
                        self._process_name,
                        "FAILURE",
                        None,
                        "LEDGER_SPOOL_UNWRITABLE",
                        oldest_unsealed_at,
                    )
            return AppendResult(sealed.seq, sealed.record_hash, sealed.replayed)

        return await self._run(fn)

    async def record_status(
        self,
        chain_id: str,
        event: StatusEvent,
        failure_code: str | None,
        oldest_unsealed_at: str | None,
    ) -> None:
        async def fn(conn: asyncpg.Connection) -> None:
            async with conn.transaction():
                await conn.fetchval(
                    STATUS_WRITE_SQL,
                    chain_id,
                    self._process_name,
                    event,
                    None,
                    failure_code,
                    oldest_unsealed_at,
                )

        await self._run(fn)

    async def count_sealed(self, spool_ids: Sequence[str]) -> int:
        if len(spool_ids) == 0:
            return 0

        async def fn(conn: asyncpg.Connection) -> int:
            n = await conn.fetchval(COUNT_SEALED_SQL, list(spool_ids))
            if not isinstance(n, str):
                raise LedgerError("LEDGER_ARGUMENT_INVALID", "count returned no text")
            return int(n)

        return await self._run(fn)
