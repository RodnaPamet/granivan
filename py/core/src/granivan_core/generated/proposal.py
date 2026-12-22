# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictBool, StrictStr

from granivan_core.schema_base import GeneratedModel


class Cycle(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    job_id: Annotated[StrictStr, Field(pattern="^[0-9a-f-]{36}$")]
    admitted_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class RulesChoice(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    candidate_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    no_trade_reason: Annotated[StrictStr | None, Field(pattern="^(NO_CANDIDATE|OWNER_ABSENT)$")]


class CallRecordHash(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class ModelChoice(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    slot: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    authority: Literal["OFF", "SHADOW", "VETO", "SELECT"]
    answer: Literal["ABSENT"]
    call_record_hashes: Annotated[list[CallRecordHash], Field(max_length=0)]


class Selected(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    candidate_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    no_trade_reason: Annotated[StrictStr | None, Field(pattern="^(NO_CANDIDATE|OWNER_ABSENT)$")]


class StrategyPin(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    name: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    version: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    parameters_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class LibraryChunk(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class References(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    strategy: Annotated[StrategyPin, Field(title="StrategyPin")]
    snapshot_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    candidate_set_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    library_chunks: Annotated[list[LibraryChunk], Field(max_length=0)]


class Proposal(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    origin: Literal["rules", "model", "owner"]
    cycle: Cycle
    rules_choice: RulesChoice
    model_choices: Annotated[list[ModelChoice], Field(max_length=20)]
    selected: Selected
    references: References
    selected_structure: Annotated[StrictStr | None, Field(pattern="^(PUT_CREDIT_VERTICAL)$")]
    selected_expiry: Annotated[StrictStr | None, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    selected_short_strike: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    selected_long_strike: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    quantity: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    plumbing_only: StrictBool
    owner_command_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f-]{36}$")]
