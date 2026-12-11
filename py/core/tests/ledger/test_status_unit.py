"""Step 0d2, spec 2.3 and 3.1: anything other than one known row reads UNKNOWN/READ_FAILED; a
known row passes through; only WRITABLE is writable; every option is required (G12); the
reader has no client-side read timeout (R4) and closes each connection it opens."""

from __future__ import annotations

import asyncio
import inspect
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import cast

import asyncpg
import pytest

from granivan_core.ledger import LedgerError
from granivan_core.ledger.status import (
    LedgerWritableReader,
    LedgerWritableReading,
    is_ledger_writable,
)


class FakeConn:
    def __init__(self, result: object) -> None:
        self.result = result
        self.closed = False
        self.sql: list[str] = []

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[None]:
        if self.closed:
            raise asyncpg.exceptions.ConnectionDoesNotExistError("the connection is closed")
        yield

    async def fetch(self, sql: str, *args: object) -> object:
        del args
        self.sql.append(sql)
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result

    async def close(self) -> None:
        self.closed = True


def connecting(conn: FakeConn) -> Callable[[], Awaitable[asyncpg.Connection]]:
    async def connect() -> asyncpg.Connection:
        return cast("asyncpg.Connection", conn)

    return connect


def reader(connect: Callable[[], Awaitable[asyncpg.Connection]]) -> LedgerWritableReader:
    return LedgerWritableReader(
        connect=connect,
        process_name="worker-paper",
        sealer_seen_limit_ms=1000,
        oldest_unsealed_limit_ms=1000,
    )


def read(result: object) -> LedgerWritableReading:
    return asyncio.run(reader(connecting(FakeConn(result))).read("system"))


READ_FAILED = LedgerWritableReading("UNKNOWN", "READ_FAILED")


@pytest.mark.parametrize(
    "result",
    [
        asyncpg.exceptions.QueryCanceledError("canceling statement due to transaction timeout"),
        asyncpg.exceptions.InsufficientPrivilegeError("permission denied"),
        RuntimeError("anything else"),
        [],
        [{"verdict": "WRITABLE", "reason": "OK"}, {"verdict": "WRITABLE", "reason": "OK"}],
        [{"verdict": "WRITABLE", "reason": "FINE"}],
        [{"verdict": "FINE", "reason": "OK"}],
        [{"verdict": "WRITABLE", "reason": "SEALER_STALE"}],
        [{"verdict": "UNKNOWN", "reason": "READ_FAILED"}],
        [{"verdict": None, "reason": None}],
    ],
    ids=[
        "transaction-timeout",
        "permission-denied",
        "runtime-error",
        "zero-rows",
        "two-rows",
        "unknown-reason",
        "unknown-verdict",
        "verdict-disagrees",
        "read-failed-from-the-database",
        "nulls",
    ],
)
def test_anything_but_one_known_row_reads_read_failed(result: object) -> None:
    assert read(result) == READ_FAILED


def test_a_raising_connect_and_a_closed_connection_read_read_failed() -> None:
    async def refuse() -> asyncpg.Connection:
        raise OSError("connection refused")

    assert asyncio.run(reader(refuse).read("system")) == READ_FAILED
    closed = FakeConn([{"verdict": "WRITABLE", "reason": "OK"}])
    closed.closed = True
    assert asyncio.run(reader(connecting(closed)).read_ledger_writable("system")) == "UNKNOWN"


@pytest.mark.parametrize(
    ("verdict", "reason"),
    [
        ("WRITABLE", "OK"),
        ("UNWRITABLE", "LATEST_ATTEMPT_FAILED"),
        ("UNWRITABLE", "SEALER_STALE"),
        ("UNWRITABLE", "UNSEALED_TOO_OLD"),
        ("UNKNOWN", "NO_ROW"),
        ("UNKNOWN", "NOT_OWNER"),
        ("UNKNOWN", "LIMIT_INVALID"),
    ],
)
def test_a_known_row_passes_through(verdict: str, reason: str) -> None:
    assert read([{"verdict": verdict, "reason": reason}]) == LedgerWritableReading(
        verdict,  # pyright: ignore[reportArgumentType]
        reason,  # pyright: ignore[reportArgumentType]
    )


def test_the_reader_calls_the_shared_function_and_closes_its_connection() -> None:
    conn = FakeConn([{"verdict": "WRITABLE", "reason": "OK"}])
    assert asyncio.run(reader(connecting(conn)).read_ledger_writable("system")) == "WRITABLE"
    assert conn.closed
    assert len(conn.sql) == 1 and "public.ledger_writable(" in conn.sql[0]
    failing = FakeConn(RuntimeError("x"))
    asyncio.run(reader(connecting(failing)).read("system"))
    assert failing.closed


def test_is_ledger_writable_is_true_only_for_writable() -> None:
    assert [is_ledger_writable(v) for v in ("WRITABLE", "UNWRITABLE", "UNKNOWN")] == [
        True,
        False,
        False,
    ]


def options() -> dict[str, object]:
    return {
        "connect": connecting(FakeConn([])),
        "process_name": "worker-paper",
        "sealer_seen_limit_ms": 1000,
        "oldest_unsealed_limit_ms": 1000,
    }


@pytest.mark.parametrize(
    "key", ["connect", "process_name", "sealer_seen_limit_ms", "oldest_unsealed_limit_ms"]
)
def test_each_required_option_removed_is_config_invalid(key: str) -> None:
    o = {**options(), key: None}
    with pytest.raises(LedgerError) as info:
        LedgerWritableReader(**o)  # pyright: ignore[reportArgumentType]
    assert info.value.code == "LEDGER_CONFIG_INVALID"
    assert (info.value.detail or "").startswith(f"{key} is required")


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("connect", "not a function"),
        ("process_name", "Worker_paper"),
        ("sealer_seen_limit_ms", 0),
        ("oldest_unsealed_limit_ms", 2**31),
        ("sealer_seen_limit_ms", True),
    ],
)
def test_invalid_options_are_config_invalid(key: str, value: object) -> None:
    with pytest.raises(LedgerError) as info:
        LedgerWritableReader(**{**options(), key: value})  # pyright: ignore[reportArgumentType]
    assert info.value.code == "LEDGER_CONFIG_INVALID"


def test_the_constructor_has_no_defaults_and_no_read_timeout() -> None:
    params = inspect.signature(LedgerWritableReader.__init__).parameters
    assert "read_timeout_ms" not in params
    assert all(p.default is inspect.Parameter.empty for name, p in params.items() if name != "self")
