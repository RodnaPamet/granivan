"""Step 0d2, spec 2.4 and 3.2, on a harness clone: as validator, put is idempotent and returns
the hash, get returns the bytes, has sees them, and an absent hash reads BLOB_ABSENT; executor
may put too. The grants of 0d hold: worker is refused on the IBKR table (DB_42501), and no
role holds anything on the non-IBKR table yet, so a THETADATA put is refused (DB_42501).
Arguments are checked before any statement."""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from collections.abc import Awaitable, Callable

import asyncpg
import pytest

from granivan_core.ledger import LedgerError, connect_role
from granivan_core.ledger.vendor_blob import (
    BLOB_ABSENT,
    VENDOR_BLOB_MAX_BYTES,
    BlobAbsent,
    BlobPresent,
    VendorBlobStore,
)
from granivan_core.testing.postgres import HarnessRun, role_credentials


async def connect(run: HarnessRun, base: str) -> asyncpg.Connection:
    c = role_credentials(
        run.databases["paper"], base, secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
    )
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


def as_role(run: HarnessRun, base: str, fn: Callable[[VendorBlobStore], Awaitable[None]]) -> None:
    async def main() -> None:
        conn = await connect(run, base)
        try:
            await fn(VendorBlobStore(conn))
        finally:
            await conn.close()

    asyncio.run(main())


def test_validator_puts_gets_and_has_ibkr_bytes(granivan_databases: HarnessRun) -> None:
    data = f"ibkr bytes {uuid.uuid4()}".encode() + bytes(range(256))
    want = hashlib.sha256(data).hexdigest()

    async def body(store: VendorBlobStore) -> None:
        assert await store.put("IBKR", data) == want
        assert await store.put("IBKR", data) == want
        assert await store.get("IBKR", want) == BlobPresent(data)
        assert await store.has("IBKR", want) is True
        absent = hashlib.sha256(f"never stored {uuid.uuid4()}".encode()).hexdigest()
        got = await store.get("IBKR", absent)
        assert got == BlobAbsent() and got.status == BLOB_ABSENT
        assert await store.has("IBKR", absent) is False

    as_role(granivan_databases, "validator", body)

    async def executor(store: VendorBlobStore) -> None:
        other = f"executor bytes {uuid.uuid4()}".encode()
        h = await store.put("IBKR", other)
        assert await store.get("IBKR", h) == BlobPresent(other)
        assert await store.has("IBKR", want) is True

    as_role(granivan_databases, "executor", executor)


def test_roles_without_the_grant_are_refused(granivan_databases: HarnessRun) -> None:
    data = f"refused {uuid.uuid4()}".encode()
    h = hashlib.sha256(data).hexdigest()

    async def worker(store: VendorBlobStore) -> None:
        for call in (
            lambda: store.put("IBKR", data),
            lambda: store.get("IBKR", h),
            lambda: store.has("IBKR", h),
        ):
            with pytest.raises(LedgerError) as info:
                await call()
            assert info.value.code == "DB_42501"

    as_role(granivan_databases, "worker", worker)

    async def validator(store: VendorBlobStore) -> None:
        with pytest.raises(LedgerError) as info:
            await store.put("THETADATA", data)
        assert info.value.code == "DB_42501"

    as_role(granivan_databases, "validator", validator)


def test_arguments_are_checked_before_any_statement() -> None:
    class NoConn:
        def __getattr__(self, attr: str) -> object:
            raise AssertionError(f"the store touched the connection ({attr})")

    store = VendorBlobStore(NoConn())  # pyright: ignore[reportArgumentType]

    async def body() -> None:
        cases: list[tuple[Callable[[], Awaitable[object]], str]] = [
            (lambda: store.put("NASDAQ", b"x"), "LEDGER_LICENCE_UNKNOWN"),
            (lambda: store.get("ibkr", "0" * 64), "LEDGER_LICENCE_UNKNOWN"),
            (lambda: store.has("IBKR", "A" * 64), "LEDGER_ARGUMENT_INVALID"),
            (lambda: store.get("IBKR", "0" * 63), "LEDGER_ARGUMENT_INVALID"),
            (lambda: store.put("IBKR", "text"), "LEDGER_ARGUMENT_INVALID"),  # pyright: ignore[reportArgumentType]
            (
                lambda: store.put("IBKR", bytes(VENDOR_BLOB_MAX_BYTES + 1)),
                "LEDGER_ARGUMENT_INVALID",
            ),
        ]
        for call, code in cases:
            with pytest.raises(LedgerError) as info:
                await call()
            assert info.value.code == code

    asyncio.run(body())
