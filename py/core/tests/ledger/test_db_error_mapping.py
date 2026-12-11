"""Step 0d2: database refusals map as TS toLedgerDbError and classify do
(packages/ledger/src/db-error.ts)."""

from __future__ import annotations

import asyncpg
import pytest

from granivan_core.ledger import LedgerError, classify, ledger_error_of


def test_a_lock_wait_is_ledger_lock_timeout_and_retryable() -> None:
    e = ledger_error_of(
        asyncpg.exceptions.LockNotAvailableError("canceling statement due to lock timeout")
    )
    assert (e.code, e.sqlstate, e.ledger_code) == (
        "LEDGER_LOCK_TIMEOUT",
        "55P03",
        "LEDGER_LOCK_TIMEOUT",
    )
    assert classify(e) == ("RETRYABLE", "LEDGER_LOCK_TIMEOUT")


def test_a_code_raised_by_the_sql_is_that_code() -> None:
    e = ledger_error_of(asyncpg.exceptions.InvalidParameterValueError("LEDGER_CHAIN_UNKNOWN"))
    assert (e.code, e.sqlstate) == ("LEDGER_CHAIN_UNKNOWN", "22023")
    assert classify(e) == ("TERMINAL", "LEDGER_CHAIN_UNKNOWN")


def test_not_owner_is_terminal_although_42501() -> None:
    e = ledger_error_of(asyncpg.exceptions.InsufficientPrivilegeError("LEDGER_STATUS_NOT_OWNER"))
    assert classify(e) == ("TERMINAL", "LEDGER_STATUS_NOT_OWNER")


@pytest.mark.parametrize(
    ("err", "expected"),
    [
        (
            asyncpg.exceptions.InsufficientPrivilegeError("permission denied"),
            ("RETRYABLE", "DB_42501"),
        ),
        (asyncpg.exceptions.SerializationError("x"), ("RETRYABLE", "DB_40001")),
        (asyncpg.exceptions.InvalidTextRepresentationError("x"), ("TERMINAL", "DB_22P02")),
        (asyncpg.exceptions.UniqueViolationError("x"), ("RETRYABLE", "DB_23505")),
        (asyncpg.exceptions.DivisionByZeroError("x"), ("TERMINAL", "DB_22012")),
        (asyncpg.InterfaceError("connection is closed"), ("RETRYABLE", "DB_CONNECTION")),
        (ConnectionResetError(), ("RETRYABLE", "DB_CONNECTION")),
        (LedgerError("LEDGER_SPOOL_CORRUPT"), ("TERMINAL", "LEDGER_SPOOL_CORRUPT")),
    ],
)
def test_classification(err: BaseException, expected: tuple[str, str]) -> None:
    assert classify(err) == expected
