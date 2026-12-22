# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class JournalEventRecord(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    event_id: Annotated[
        StrictStr,
        Field(pattern="^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"),
    ]
    client_order_id: Annotated[
        StrictStr,
        Field(
            pattern="^(paper|live)-(0|[1-9][0-9]{0,8})-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
        ),
    ]
    intent: Literal["ENTRY", "EXIT"]
    ticket_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    exit_intent_hash: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    structure_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,128}$")]
    kind: Literal["TRANSITION", "LOOKUP"]
    from_state: Annotated[StrictStr | None, Field(pattern="^[A-Z][A-Z_]{0,31}$")]
    to_state: Annotated[StrictStr | None, Field(pattern="^[A-Z][A-Z_]{0,31}$")]
    evidence: Annotated[StrictStr, Field(max_length=1048576, min_length=2)]
    recorded_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
