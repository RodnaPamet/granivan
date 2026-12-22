"""Typed errors (Step 0e, spec 2.6.2); twin of packages/core errors.ts.

``ErrorCodeLiteral`` is written out by hand, not derived at run time from the generated
``granivan_core.generated.error_code.ErrorCode`` model: pyright cannot check a ``Literal``
built that way. tests/test_errors.py compares it with the JSON Schema enum
(packages/core/schemas/generated/error-code.schema.json) both ways, so it cannot drift
from the TypeScript union.

A refusal's message is ``CODE`` or ``CODE: detail``. ``detail`` is fixed text plus key
paths, secret file names, a file and a line; never a configuration or secret value.
"""

from __future__ import annotations

from typing import Literal

ErrorCodeLiteral = Literal[
    "ACCOUNT_BELOW_FLOOR",
    "ACCOUNT_BINDING_MISMATCH",
    "ACCOUNT_ID_IMMUTABLE",
    "ACCOUNT_ID_INVALID",
    "ACCOUNT_ID_NOT_GENERATED",
    "APPEND_ONLY_VIOLATION",
    "APPROVAL_SIGNATURE_INVALID",
    "APPROVAL_SIGNATURE_MISSING",
    "APPROVAL_STALE",
    "ARITHMETIC_MISMATCH",
    "BINDING_MISMATCH",
    "BROKER_CALL_FAILED",
    "BROKER_CLIENT_ORDER_ID_REUSED",
    "BROKER_ORDER_NOT_FOUND",
    "BROKER_ORDER_REJECTED",
    "BROKER_READ_FAILED",
    "BROKER_REQUEST_INVALID",
    "BROKER_RESPONSE_INVALID",
    "BROKER_TOOL_DRIFT",
    "BROKER_TOOL_UNCLASSIFIED",
    "CALENDAR_DATE_INVALID",
    "CALENDAR_NOT_COVERED",
    "CANONICAL_TEXT_INVALID",
    "CANONICAL_VALUE_REFUSED",
    "CONCENTRATION_LIMIT",
    "CONFIG_REFUSED",
    "CONSOLE_ARGS_INVALID",
    "CONTENT_ID_DOMAIN_INVALID",
    "CONTENT_ID_DOMAIN_RESERVED",
    "CONTRACT_ID_INVALID",
    "CONTRACT_LIMIT",
    "COST_DRAG",
    "CURRENCY_MISMATCH",
    "CURRENCY_UNKNOWN",
    "CYCLE_RECORD_NOT_SEALED",
    "DATABASE_BINDING_MISMATCH",
    "DATABASE_BINDING_UNKNOWN",
    "DATABASE_UNREACHABLE",
    "DATA_NOT_DECISION_GRADE",
    "DB_CLIENT_CONFIG_INVALID",
    "DB_PASSWORD_FILE_INVALID",
    "DECIMAL_DIVISION_BY_ZERO",
    "DECIMAL_OUT_OF_RANGE",
    "DECIMAL_PRECISION_EXCEEDED",
    "DECIMAL_SCALE_EXCEEDED",
    "DECIMAL_SCALE_INVALID",
    "DECIMAL_STRING_INVALID",
    "DISPLAY_INPUT_INVALID",
    "EDGE_NEGATIVE",
    "ENTRY_ATTEMPT_LIMIT",
    "ENVELOPE_DAILY_LOSS",
    "ENVELOPE_DRAWDOWN",
    "ENVELOPE_OPEN_RISK",
    "ENVELOPE_PER_TRADE",
    "ENVELOPE_STRUCTURE_COUNT",
    "EVENT_BLACKOUT",
    "EXIT_LEGS_MISMATCH",
    "EXIT_NO_VENUE_QUOTE",
    "EXIT_PRICE_OUTSIDE_POLICY",
    "EXIT_QUANTITY_EXCEEDS_OPEN",
    "EXIT_RECON_STALE",
    "EXIT_STRUCTURE_FROZEN",
    "EXIT_STRUCTURE_UNKNOWN",
    "EXIT_WORKING_EXIT_EXISTS",
    "EXPIRY_TOO_NEAR",
    "FEED_DISAGREE",
    "FX_RATE_INVALID",
    "GATEWAY_NOT_STARTED",
    "GATEWAY_RESTART_WINDOW",
    "GATEWAY_UNHEALTHY",
    "GO_RECORD_MISSING",
    "HARD_CAPS_KEY_UNSAFE",
    "HARD_CAPS_UNVERIFIED",
    "HARD_CAP_EXCEEDED",
    "IBKR_CONTRACT_ID_ABSENT",
    "INSTANT_INVALID",
    "JOB_CLASS_NOT_ENQUEUABLE",
    "JOB_HANDLER_FAILED",
    "JOB_IDEMPOTENCY_KEY_MISSING",
    "JOB_OUTCOME_LOST",
    "JOB_PAYLOAD_INVALID",
    "JOURNAL_NOT_WRITTEN",
    "JOURNAL_STATE_CONFLICT",
    "JOURNAL_TRANSITION_INVALID",
    "LEASE_NOT_HELD",
    "LEASE_NOT_WRITTEN",
    "LEDGER_ARGUMENT_INVALID",
    "LEDGER_CHAIN_UNKNOWN",
    "LEDGER_CLOCK_REGRESSION",
    "LEDGER_CONFIG_INVALID",
    "LEDGER_DATABASE_NOT_UTF8",
    "LEDGER_HASH_MISMATCH",
    "LEDGER_ISOLATION_INVALID",
    "LEDGER_LICENCE_UNKNOWN",
    "LEDGER_LOCK_TIMEOUT",
    "LEDGER_PAYLOAD_INVALID",
    "LEDGER_PAYLOAD_NOT_CANONICAL",
    "LEDGER_PAYLOAD_REFS_INVALID",
    "LEDGER_PAYLOAD_SCHEMA_INVALID",
    "LEDGER_PAYLOAD_SECRET",
    "LEDGER_PREV_HASH_MISMATCH",
    "LEDGER_RECORD_TOO_LARGE",
    "LEDGER_SEQ_GAP",
    "LEDGER_SPOOL_BINDING_MISMATCH",
    "LEDGER_SPOOL_CORRUPT",
    "LEDGER_SPOOL_DIR_UNSAFE",
    "LEDGER_SPOOL_LOCKED",
    "LEDGER_SPOOL_NOT_OWNED",
    "LEDGER_SPOOL_UNWRITABLE",
    "LEDGER_STATUS_NOT_OWNER",
    "LEDGER_TYPE_UNKNOWN",
    "LEDGER_UNWRITABLE",
    "LEDGER_VERIFY_ARGS_INVALID",
    "LEG_CONTRACT_MISMATCH",
    "LEG_OVERLAP",
    "LICENCE_NOT_CLEARED",
    "LIMIT_OUTSIDE_BAND",
    "LIVE_MIGRATION_NOT_ALLOWED",
    "LIVE_NOT_ENABLED",
    "LOSS_BUDGET_EXHAUSTED",
    "MANDATE_EXPIRED",
    "MANDATE_PAUSED",
    "MANIFEST_NOT_PROMOTED",
    "MARKET_HALT",
    "MIGRATION_EDITED",
    "MIGRATION_FAILED",
    "MIGRATION_MISSING",
    "MIGRATION_NAME_INVALID",
    "MIGRATION_OUT_OF_ORDER",
    "MODEL_SLOT_ABOVE_SHADOW",
    "MODEL_VETO",
    "MONEY_INVALID",
    "MONEY_OUT_OF_RANGE",
    "MONEY_SCALE_INVALID",
    "NONCE_USED",
    "NOTIONAL_INEXACT",
    "NOT_DEFINED_RISK",
    "NOT_IN_MANDATE",
    "OCC_SYMBOL_INVALID",
    "OER_LIMIT",
    "ORDER_METER_LIMIT",
    "ORDER_OUTCOME_UNKNOWN",
    "OUTSIDE_WINDOW",
    "OWNER_COMMAND_NOT_WRITTEN",
    "OWNER_COMMAND_TEXT_NOT_CANONICAL",
    "OWNER_ORDER_NOT_ALLOWED",
    "POLICY_DRIFT",
    "POLICY_KEY_MISSING",
    "PREMIUM_CAP",
    "PREVIEW_REFUSED",
    "PREVIEW_UNAVAILABLE",
    "PRICE_INVALID",
    "PRICE_OFF_TICK",
    "PRICE_SCALE_INVALID",
    "QUANTITY_FRACTIONAL",
    "QUANTITY_INVALID",
    "QUANTITY_OUT_OF_RANGE",
    "QUANTITY_UNIT_MISMATCH",
    "QUANT_CALL_FAILED",
    "QUANT_REQUEST_INVALID",
    "QUANT_RESPONSE_INVALID",
    "QUEUE_SCHEMA_MISMATCH",
    "QUEUE_START_FAILED",
    "QUOTE_MISSING",
    "QUOTE_STALE",
    "READY_CHECK_TIMEOUT",
    "RECONCILED_STATE_NOT_WRITTEN",
    "REPLAY_CLOCK_UNREACHABLE",
    "REVIEW_ABSENT",
    "SCHEMA_INVALID",
    "SCHEMA_OUT_OF_RANGE",
    "SECRET_BINDING_MISMATCH",
    "SECRET_FILE_INVALID",
    "SECRET_FILE_MODE",
    "SECRET_NOT_IN_ZONE",
    "SEND_BLOCKED",
    "SESSION_NOT_OPEN",
    "SHUTDOWN_STAGE_TIMEOUT",
    "SIGNING_KEY_ABSENT",
    "SNAPSHOT_DISAGREES_WITH_BROKER",
    "SNAPSHOT_ID_MISMATCH",
    "SNAPSHOT_INPUT_MISSING",
    "SNAPSHOT_STALE",
    "SPREAD_TOO_WIDE",
    "STRATEGY_PARAMETERS_INVALID",
    "STRATEGY_VERSION_MISMATCH",
    "TICKET_EXPIRED",
    "TICKET_INVALID",
    "TICKET_KEY_INVALID",
    "TICKET_NOT_WRITTEN",
    "TICKET_PUBLIC_KEY_ABSENT",
    "TICK_TABLE_CONFLICT",
    "TICK_TABLE_INVALID",
    "TICK_TABLE_UNKNOWN",
    "TRADING_STATE_FORBIDS",
    "USD_CASH_SHORT",
    "VALUE_COERCION",
    "VENDOR_BLOB_IMMUTABLE",
    "VERDICT_NOT_WRITTEN",
    "WORKER_STALE",
    "WRONG_ACCOUNT",
]


class GranivanError(ValueError):
    """An error with a code from the closed union. ``detail`` never holds a value."""

    code: ErrorCodeLiteral
    detail: str | None

    def __init__(self, code: ErrorCodeLiteral, detail: str | None = None) -> None:
        super().__init__(code if detail is None else f"{code}: {detail}")
        self.code = code
        self.detail = detail


class ConfigRefusalError(GranivanError):
    """A start-up refusal (twin of packages/runtime refusal.ts).

    Its detail is built from fixed text and the fields below only: a key path, a secret's
    file name, a configuration file and a line. No configuration value, secret or library
    message reaches it.
    """

    key_path: str | None
    secret_name: str | None
    file: str | None
    line: int | None

    def __init__(
        self,
        code: ErrorCodeLiteral,
        detail: str,
        *,
        key_path: str | None = None,
        secret_name: str | None = None,
        file: str | None = None,
        line: int | None = None,
    ) -> None:
        super().__init__(code, detail)
        self.key_path = key_path
        self.secret_name = secret_name
        self.file = file
        self.line = line
