"""The writable signal (Step 0d2, spec 2.3; the twin of packages/ledger/src/status.ts, OD-86).

A process reads its own row of the status table for a chain through public.ledger_writable,
the one verdict rule TypeScript and Python share, judged against the database clock (G3).
Anything that is not one known row is UNKNOWN/READ_FAILED, and UNKNOWN is not writable.

There is no client-side read timeout, as in TypeScript: ``connect`` returns a connection from
``connect_role``, which sets the server-side transaction_timeout, so a hung read ends in an
error and READ_FAILED. The reader closes each connection it opens.

``write_ledger_status`` is the one Python caller of public.ledger_status_write (the seam a
Python sealer and the database tests use). The function binds a row to the LOGIN role that
created it and raises LEDGER_STATUS_NOT_OWNER for another role.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Final, Literal, cast

import asyncpg

from granivan_core.instant import Instant
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import config_invalid, int_option, process_name_option
from granivan_core.ledger.db import ledger_error_of

LedgerWritable = Literal["WRITABLE", "UNWRITABLE", "UNKNOWN"]
LedgerWritableReason = Literal[
    "OK",
    "LATEST_ATTEMPT_FAILED",
    "SEALER_STALE",
    "UNSEALED_TOO_OLD",
    "NO_ROW",
    "NOT_OWNER",
    "LIMIT_INVALID",
    "READ_FAILED",
]


@dataclass(frozen=True, slots=True)
class LedgerWritableReading:
    verdict: LedgerWritable
    reason: LedgerWritableReason


_VERDICT_OF: Final[dict[str, LedgerWritable]] = {
    "OK": "WRITABLE",
    "LATEST_ATTEMPT_FAILED": "UNWRITABLE",
    "SEALER_STALE": "UNWRITABLE",
    "UNSEALED_TOO_OLD": "UNWRITABLE",
    "NO_ROW": "UNKNOWN",
    "NOT_OWNER": "UNKNOWN",
    "LIMIT_INVALID": "UNKNOWN",
}

READ_FAILED: Final = LedgerWritableReading("UNKNOWN", "READ_FAILED")

WRITABLE_SQL: Final = (
    "SELECT w.verdict, w.reason"
    " FROM public.ledger_writable($1::text, $2::text, $3::integer, $4::integer) AS w"
)

_LIMIT_MAX: Final = 2_147_483_647


def is_ledger_writable(v: LedgerWritable) -> bool:
    """True only for WRITABLE: every consumer treats UNKNOWN as UNWRITABLE."""
    return v == "WRITABLE"


class LedgerWritableReader:
    def __init__(
        self,
        *,
        connect: Callable[[], Awaitable[asyncpg.Connection]],
        process_name: str,
        sealer_seen_limit_ms: int,
        oldest_unsealed_limit_ms: int,
    ) -> None:
        # Read as objects: every option is required and checked at run time (G12).
        connect_v = cast("object", connect)
        if connect_v is None:
            config_invalid("connect", "is required")
        if not callable(connect_v):
            config_invalid("connect", "must be a function")
        self._connect = connect
        self._process_name = process_name_option(process_name)
        #: Required, no default; 0e's loader checks it is above 2 x the sealer's pass interval.
        self._seen = int_option("sealer_seen_limit_ms", sealer_seen_limit_ms, 1, _LIMIT_MAX)
        self._unsealed = int_option(
            "oldest_unsealed_limit_ms", oldest_unsealed_limit_ms, 1, _LIMIT_MAX
        )

    async def read(self, chain_id: str) -> LedgerWritableReading:
        try:
            conn = await self._connect()
        except Exception:
            return READ_FAILED
        try:
            async with conn.transaction():
                rows = await conn.fetch(
                    WRITABLE_SQL, chain_id, self._process_name, self._seen, self._unsealed
                )
        except Exception:
            return READ_FAILED
        finally:
            try:
                await conn.close()
            except Exception:  # noqa: S110 - a failed close changes no verdict
                pass
        if len(rows) != 1:
            return READ_FAILED
        reason: object = rows[0]["reason"]
        verdict: object = rows[0]["verdict"]
        if not isinstance(reason, str):
            return READ_FAILED
        expected = _VERDICT_OF.get(reason)
        if expected is None or verdict != expected:
            return READ_FAILED
        return LedgerWritableReading(expected, cast("LedgerWritableReason", reason))

    async def read_ledger_writable(self, chain_id: str) -> LedgerWritable:
        return (await self.read(chain_id)).verdict


StatusEvent = Literal["SEEN", "SUCCESS", "FAILURE"]

STATUS_WRITE_SQL: Final = (
    "SELECT public.ledger_status_write($1::text, $2::text, $3::text, $4::bigint, $5::text,"
    " $6::text::timestamptz) AS seen_at"
)


async def write_ledger_status(
    conn: asyncpg.Connection,
    *,
    chain_id: str,
    process_name: str,
    event: StatusEvent,
    sealed_seq: int | None,
    failure_code: str | None,
    oldest_unsealed_at: Instant | None,
) -> Instant:
    """One call of the status write function on ``conn``, in its transaction if it has one.
    Returns the database time it recorded. SUCCESS carries ``sealed_seq`` and FAILURE
    ``failure_code``; the function refuses any other pairing (LEDGER_ARGUMENT_INVALID)."""
    try:
        v: object = await conn.fetchval(
            STATUS_WRITE_SQL,
            chain_id,
            process_name,
            event,
            sealed_seq,
            failure_code,
            None if oldest_unsealed_at is None else oldest_unsealed_at.to_canonical(),
        )
    except BaseException as err:
        if isinstance(err, (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)):
            raise ledger_error_of(err) from None
        raise
    if not isinstance(v, str):
        raise LedgerError("LEDGER_ARGUMENT_INVALID", "the status write returned no time")
    return Instant.parse(v)
