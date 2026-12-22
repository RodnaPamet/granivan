# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictBool, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


class Proposal(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    chain_id: Annotated[
        StrictStr,
        Field(pattern="^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"),
    ]
    seq: Annotated[StrictStr, Field(pattern="^[1-9][0-9]{0,18}$")]
    record_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class CheckFigure(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    name: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9_]{0,63}$")]
    value: Annotated[StrictStr | None, Field(max_length=200, min_length=1)]


class CheckResult(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    code: Literal[
        "SCHEMA_INVALID",
        "LICENCE_NOT_CLEARED",
        "DATA_NOT_DECISION_GRADE",
        "SNAPSHOT_STALE",
        "BROKER_READ_FAILED",
        "SNAPSHOT_DISAGREES_WITH_BROKER",
        "ARITHMETIC_MISMATCH",
        "NOT_DEFINED_RISK",
        "ENVELOPE_PER_TRADE",
        "ENVELOPE_DAILY_LOSS",
        "ENVELOPE_OPEN_RISK",
        "ENVELOPE_DRAWDOWN",
        "ENVELOPE_STRUCTURE_COUNT",
        "QUOTE_STALE",
        "SPREAD_TOO_WIDE",
        "LIMIT_OUTSIDE_BAND",
        "LEG_OVERLAP",
        "OUTSIDE_WINDOW",
        "PREVIEW_REFUSED",
        "TRADING_STATE_FORBIDS",
    ]
    outcome: Literal["PASS", "FAIL", "UNTESTABLE"]
    blocked_by: Annotated[
        StrictStr | None,
        Field(
            pattern="^(SCHEMA_INVALID|LICENCE_NOT_CLEARED|DATA_NOT_DECISION_GRADE|SNAPSHOT_STALE|BROKER_READ_FAILED|SNAPSHOT_DISAGREES_WITH_BROKER|ARITHMETIC_MISMATCH|NOT_DEFINED_RISK|ENVELOPE_PER_TRADE|ENVELOPE_DAILY_LOSS|ENVELOPE_OPEN_RISK|ENVELOPE_DRAWDOWN|ENVELOPE_STRUCTURE_COUNT|QUOTE_STALE|SPREAD_TOO_WIDE|LIMIT_OUTSIDE_BAND|LEG_OVERLAP|OUTSIDE_WINDOW|PREVIEW_REFUSED|TRADING_STATE_FORBIDS)$"
        ),
    ]
    figures: Annotated[list[CheckFigure], Field(max_length=24)]


class VerdictReread(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK", "FAILED"]
    as_of: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    net_liquidation_usd: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    options_buying_power_usd: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    positions: Annotated[StrictInt | None, Field(ge=0, le=500)]
    open_orders: Annotated[StrictInt | None, Field(ge=0, le=500)]
    venue_quote_sha256: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]


class VerdictPreview(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["UNSUPPORTED"]
    rule: Literal["OD-14-a"]
    required_buying_power_usd: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]


class ReviewVerdict(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class Verdict(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    proposal: Proposal
    snapshot_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    candidate_set_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    candidate_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    evaluated_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    decision: Literal["SIGN", "REFUSE"]
    refusal_codes: Annotated[
        list[
            Literal[
                "SCHEMA_INVALID",
                "LICENCE_NOT_CLEARED",
                "DATA_NOT_DECISION_GRADE",
                "SNAPSHOT_STALE",
                "BROKER_READ_FAILED",
                "SNAPSHOT_DISAGREES_WITH_BROKER",
                "ARITHMETIC_MISMATCH",
                "NOT_DEFINED_RISK",
                "ENVELOPE_PER_TRADE",
                "ENVELOPE_DAILY_LOSS",
                "ENVELOPE_OPEN_RISK",
                "ENVELOPE_DRAWDOWN",
                "ENVELOPE_STRUCTURE_COUNT",
                "QUOTE_STALE",
                "SPREAD_TOO_WIDE",
                "LIMIT_OUTSIDE_BAND",
                "LEG_OVERLAP",
                "OUTSIDE_WINDOW",
                "PREVIEW_REFUSED",
                "TRADING_STATE_FORBIDS",
            ]
        ],
        Field(max_length=20),
    ]
    checks: Annotated[list[CheckResult], Field(max_length=20, min_length=20)]
    reread: Annotated[VerdictReread, Field(title="VerdictReread")]
    preview: Annotated[VerdictPreview, Field(title="VerdictPreview")]
    review_verdicts: Annotated[list[ReviewVerdict], Field(max_length=0)]
    trading_state: Literal["ACTIVE", "REDUCING", "HALTED"]
    plumbing_only: StrictBool
