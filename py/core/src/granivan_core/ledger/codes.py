"""The codes the ledger raises, the same set as packages/ledger/src/codes.ts (Step 0d2).

The rules that bind this module are in packages/ledger/CLAUDE.md: a change to a code, the
hash, the spool line or the verifier's checks lands in both languages in one pull request.
"""

from __future__ import annotations

from typing import Literal, TypeGuard, get_args

LedgerCode = Literal[
    "LEDGER_LOCK_TIMEOUT",
    "LEDGER_LICENCE_UNKNOWN",
    "LEDGER_PAYLOAD_NOT_CANONICAL",
    "LEDGER_PAYLOAD_INVALID",
    "LEDGER_PAYLOAD_REFS_INVALID",
    "LEDGER_PAYLOAD_SCHEMA_INVALID",
    "LEDGER_PAYLOAD_SECRET",
    "LEDGER_TYPE_UNKNOWN",
    "LEDGER_CHAIN_UNKNOWN",
    "LEDGER_CLOCK_REGRESSION",
    "LEDGER_ISOLATION_INVALID",
    "LEDGER_ARGUMENT_INVALID",
    "LEDGER_RECORD_TOO_LARGE",
    "LEDGER_SPOOL_UNWRITABLE",
    "LEDGER_SPOOL_CORRUPT",
    "LEDGER_SPOOL_BINDING_MISMATCH",
    "LEDGER_SPOOL_NOT_OWNED",
    "LEDGER_SPOOL_DIR_UNSAFE",
    "LEDGER_SPOOL_LOCKED",
    "LEDGER_STATUS_NOT_OWNER",
    "LEDGER_SEQ_GAP",
    "LEDGER_PREV_HASH_MISMATCH",
    "LEDGER_HASH_MISMATCH",
    "VENDOR_BLOB_IMMUTABLE",
    "LEDGER_CONFIG_INVALID",
    "LEDGER_DATABASE_NOT_UTF8",
    "LEDGER_VERIFY_ARGS_INVALID",
]
LEDGER_CODES: tuple[LedgerCode, ...] = get_args(LedgerCode)

#: The codes ledger_append and ledger_status_write raise as their MESSAGE.
SQL_RAISED_CODES: frozenset[LedgerCode] = frozenset(
    {
        "LEDGER_ARGUMENT_INVALID",
        "LEDGER_ISOLATION_INVALID",
        "LEDGER_PAYLOAD_INVALID",
        "LEDGER_PAYLOAD_REFS_INVALID",
        "LEDGER_LICENCE_UNKNOWN",
        "LEDGER_CHAIN_UNKNOWN",
        "LEDGER_SPOOL_CORRUPT",
        "LEDGER_CLOCK_REGRESSION",
        "LEDGER_STATUS_NOT_OWNER",
        "VENDOR_BLOB_IMMUTABLE",
    }
)


def is_ledger_code(v: object) -> TypeGuard[LedgerCode]:
    return isinstance(v, str) and v in LEDGER_CODES


class LedgerError(Exception):
    """A ledger refusal. ``code`` is a LedgerCode; on LedgerDbError, the status failure code."""

    code: str
    detail: str | None
    spool_id: str | None

    def __init__(
        self, code: LedgerCode, detail: str | None = None, spool_id: str | None = None
    ) -> None:
        super().__init__(code if detail is None else f"{code}: {detail}")
        self.code = code
        self.detail = detail
        self.spool_id = spool_id


class LedgerDbError(LedgerError):
    """A database refusal. ``code`` is what ledger_status.failure_code records: the ledger
    code the SQL raised, ``DB_<SQLSTATE>`` or ``DB_CONNECTION``."""

    sqlstate: str | None
    ledger_code: LedgerCode | None

    def __init__(
        self,
        failure_code: str,
        sqlstate: str | None,
        *,
        ledger_code: LedgerCode | None = None,
        detail: str | None = None,
    ) -> None:
        Exception.__init__(self, failure_code if detail is None else f"{failure_code}: {detail}")
        self.code = failure_code
        self.detail = detail
        self.spool_id = None
        self.sqlstate = sqlstate
        self.ledger_code = ledger_code
