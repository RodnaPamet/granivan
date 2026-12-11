# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


class PipelineSampleQuote(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["quote"]
    bid: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    ask: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    size: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]


class PipelineSampleNote(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["note"]
    text: Annotated[StrictStr, Field(max_length=200, min_length=1)]
    count: Annotated[StrictInt, Field(ge=0, le=9007199254740991)]
    tag: StrictStr | None = None


class PipelineSample(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    account_alias: Annotated[StrictStr, Field(min_length=1)]
    item: Annotated[PipelineSampleQuote | PipelineSampleNote, Field(discriminator="kind")]
