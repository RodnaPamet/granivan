"""vendor_blob (Step 0d2, spec 2.4; the twin of packages/ledger/src/vendor-blob.ts; G43, G19).

Vendor-licensed bytes by (licence, sha256), so a licence class can be purged (Step 6h) without
breaking a chain, which holds only the hashes in payload_refs. IBKR-class bytes live in
vendor_blob_ibkr, which only validator and executor may read and write. ``put`` needs SELECT
on (licence, sha256) as well as INSERT: every form of ON CONFLICT reads the conflict target.

The table is chosen from a fixed two-entry table of statements; its name is never built from
input. Each call runs in its own transaction (a savepoint inside the caller's).
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Final, Literal, cast

import asyncpg

from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.db import ledger_error_of
from granivan_core.ledger.licence import LICENCE_CLASSES

BLOB_ABSENT: Final = "BLOB_ABSENT"
VENDOR_BLOB_MAX_BYTES: Final = 67_108_864
_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True, slots=True)
class BlobPresent:
    data: bytes
    status: Literal["PRESENT"] = "PRESENT"


@dataclass(frozen=True, slots=True)
class BlobAbsent:
    status: Literal["BLOB_ABSENT"] = "BLOB_ABSENT"


BlobRead = BlobPresent | BlobAbsent


@dataclass(frozen=True, slots=True)
class _Statements:
    put: str
    get: str
    has: str


_IBKR: Final = _Statements(
    put=(
        "INSERT INTO public.vendor_blob_ibkr (licence, sha256, bytes)"
        " VALUES ($1::text, $2::text, $3::bytea) ON CONFLICT (licence, sha256) DO NOTHING"
    ),
    get=(
        "SELECT b.bytes FROM public.vendor_blob_ibkr b"
        " WHERE b.licence = $1::text AND b.sha256 = $2::text"
    ),
    has=(
        "SELECT 1 AS n FROM public.vendor_blob_ibkr b"
        " WHERE b.licence = $1::text AND b.sha256 = $2::text"
    ),
)
_OTHER: Final = _Statements(
    put=(
        "INSERT INTO public.vendor_blob (licence, sha256, bytes)"
        " VALUES ($1::text, $2::text, $3::bytea) ON CONFLICT (licence, sha256) DO NOTHING"
    ),
    get=(
        "SELECT b.bytes FROM public.vendor_blob b"
        " WHERE b.licence = $1::text AND b.sha256 = $2::text"
    ),
    has=(
        "SELECT 1 AS n FROM public.vendor_blob b WHERE b.licence = $1::text AND b.sha256 = $2::text"
    ),
)


def _statements(licence: str) -> _Statements:
    return _IBKR if licence == "IBKR" else _OTHER


def _check_licence(licence: object) -> str:
    if not isinstance(licence, str) or licence not in LICENCE_CLASSES:
        raise LedgerError("LEDGER_LICENCE_UNKNOWN", f"{licence!r} is not a licence class")
    return licence


def _check_hash(sha256: object) -> str:
    if not isinstance(sha256, str) or _SHA256_RE.fullmatch(sha256) is None:
        raise LedgerError("LEDGER_ARGUMENT_INVALID", "sha256 must be 64 lowercase hex")
    return sha256


def _sha256_of(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class VendorBlobStore:
    def __init__(self, conn: asyncpg.Connection) -> None:
        self._conn = conn

    async def _run[T](self, fn: Callable[[], Awaitable[T]]) -> T:
        try:
            async with self._conn.transaction():
                return await fn()
        except BaseException as err:
            if isinstance(
                err, (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)
            ):
                raise ledger_error_of(err) from None
            raise

    async def put(self, licence: str, data: bytes) -> str:
        """Returns the sha256 hex; idempotent."""
        lic = _check_licence(licence)
        raw = cast("object", data)
        if not isinstance(raw, bytes):
            raise LedgerError("LEDGER_ARGUMENT_INVALID", "data must be bytes")
        if len(raw) > VENDOR_BLOB_MAX_BYTES:
            raise LedgerError(
                "LEDGER_ARGUMENT_INVALID", f"a blob is at most {VENDOR_BLOB_MAX_BYTES} bytes"
            )
        sha256 = _sha256_of(raw)
        sql = _statements(lic).put
        await self._run(lambda: self._conn.execute(sql, lic, sha256, raw))
        return sha256

    async def get(self, licence: str, sha256: str) -> BlobRead:
        lic = _check_licence(licence)
        h = _check_hash(sha256)
        sql = _statements(lic).get
        rows = await self._run(lambda: self._conn.fetch(sql, lic, h))
        if len(rows) == 0:
            return BlobAbsent()
        stored: object = rows[0]["bytes"]
        if not isinstance(stored, bytes) or _sha256_of(stored) != h:
            raise LedgerError("LEDGER_ARGUMENT_INVALID", "stored bytes do not hash to their sha256")
        return BlobPresent(stored)

    async def has(self, licence: str, sha256: str) -> bool:
        lic = _check_licence(licence)
        h = _check_hash(sha256)
        sql = _statements(lic).has
        rows = await self._run(lambda: self._conn.fetch(sql, lic, h))
        return len(rows) == 1
