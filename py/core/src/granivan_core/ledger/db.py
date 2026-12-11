"""Connections and database refusals (Step 0d2; the twin of packages/ledger/src/db-error.ts and
of 0c's TS client options).

connect_role passes every asyncpg argument explicitly, so no PG* variable can fill a gap; the
password is read from its file (OD-91). The server bounds every transaction:
``lock_timeout`` and ``transaction_timeout`` (the transaction budget plus 1000 ms, as 0c's
TS client sets it).

The message is read before the SQLSTATE: LEDGER_STATUS_NOT_OWNER carries 42501, like a
revoked EXECUTE, but retrying cannot change who owns a row, so it is terminal while the
revoked EXECUTE is retried.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

import asyncpg

from granivan_core.ledger.codes import SQL_RAISED_CODES, LedgerDbError, LedgerError, is_ledger_code
from granivan_core.ledger.config import Binding, config_invalid, database_option, int_option

ErrorClass = Literal["TERMINAL", "RETRYABLE"]

LEDGER_ROLE_BASES = ("worker", "validator", "executor", "registrar", "updater")


def read_password_file(path: str) -> str:
    """One line, no newline or NUL, at most 256 bytes (OD-91, as 0c's readPasswordFile)."""
    p = Path(path)
    if not p.is_absolute():
        config_invalid("password_file", "must be an absolute path")
    try:
        data = p.read_bytes()
    except OSError:
        config_invalid("password_file", "cannot be read")
    if len(data) == 0 or len(data) > 256 or b"\n" in data or b"\0" in data:
        config_invalid("password_file", "must hold one line of 1 to 256 bytes")
    return data.decode("utf-8")


async def connect_role(
    *,
    host: str,
    port: int,
    database: str,
    role_base: str,
    binding: Binding,
    password_file: str,
    ssl: bool,
    connect_timeout_ms: int,
    lock_wait_timeout_ms: int,
    transaction_timeout_ms: int,
) -> asyncpg.Connection:
    """One connection as <role_base>_<binding> to the binding's own database."""
    database_option(database, binding)
    int_option("port", port, 1, 65_535)
    int_option("connect_timeout_ms", connect_timeout_ms, 100, 60_000)
    int_option("lock_wait_timeout_ms", lock_wait_timeout_ms, 1, 60_000)
    int_option("transaction_timeout_ms", transaction_timeout_ms, 100, 300_000)
    if lock_wait_timeout_ms >= transaction_timeout_ms:
        config_invalid("lock_wait_timeout_ms", "must be below transaction_timeout_ms")
    password = read_password_file(password_file)
    try:
        return await asyncpg.connect(
            host=host,
            port=port,
            user=f"{role_base}_{binding}",
            password=password,
            database=database,
            ssl=ssl,
            timeout=connect_timeout_ms / 1000,
            server_settings={
                "lock_timeout": f"{lock_wait_timeout_ms}ms",
                "transaction_timeout": f"{transaction_timeout_ms + 1000}ms",
                "application_name": f"granivan-ledger-{role_base}",
            },
        )
    except BaseException as err:
        if isinstance(err, (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError)):
            raise ledger_error_of(err) from None
        raise


def ledger_error_of(err: BaseException) -> LedgerDbError:
    """The error a ledger call raises for a database refusal: 55P03 is LEDGER_LOCK_TIMEOUT."""
    if isinstance(err, LedgerDbError):
        return err
    if isinstance(err, asyncpg.PostgresError):
        sqlstate: str | None = err.sqlstate or None
        message = err.args[0] if err.args and isinstance(err.args[0], str) else None
        detail_v: object = getattr(err, "detail", None)
        detail = detail_v if isinstance(detail_v, str) else None
        if message is not None and is_ledger_code(message) and message in SQL_RAISED_CODES:
            return LedgerDbError(message, sqlstate, ledger_code=message, detail=detail)
        if sqlstate == "55P03":
            return LedgerDbError(
                "LEDGER_LOCK_TIMEOUT", sqlstate, ledger_code="LEDGER_LOCK_TIMEOUT", detail=detail
            )
        return LedgerDbError(f"DB_{sqlstate}" if sqlstate else "DB_CONNECTION", sqlstate)
    return LedgerDbError("DB_CONNECTION", None)


_RETRYABLE_LEDGER = frozenset({"LEDGER_CLOCK_REGRESSION", "LEDGER_LOCK_TIMEOUT"})


def classify(err: BaseException) -> tuple[ErrorClass, str]:
    """TERMINAL halts the sealer at that line; RETRYABLE holds the line and tries it again
    after a back-off, never skipping it. The second value is the status failure code."""
    if isinstance(err, LedgerError) and not isinstance(err, LedgerDbError):
        return ("TERMINAL", err.code)
    e = ledger_error_of(err)
    if e.ledger_code is not None:
        return ("RETRYABLE" if e.ledger_code in _RETRYABLE_LEDGER else "TERMINAL", e.code)
    s = e.sqlstate
    if s is None:
        return ("RETRYABLE", e.code)
    if s in ("22P02", "22023"):
        return ("TERMINAL", e.code)
    if (
        s in ("42501", "40001", "40P01", "57014", "25P04", "23505")
        or s.startswith("08")
        or s.startswith("57P0")
        or s.startswith("53")
    ):
        return ("RETRYABLE", e.code)
    # Anything else is unexpected: stop and wait for a person rather than loop.
    return ("TERMINAL", e.code)
