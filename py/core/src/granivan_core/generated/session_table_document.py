# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictBool, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


class UnverifiedItem(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(max_length=400, min_length=1)]


class OptionClose(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    root: Annotated[StrictStr, Field(pattern="^[A-Z0-9]{1,6}$")]
    close: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    expiring_close: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class Expiry(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[A-Z0-9]{1,6}$")]


class SessionDay(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    date: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    open: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    close: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    early_close: StrictBool
    option_close: Annotated[list[OptionClose], Field(max_length=50)]
    expiries: Annotated[list[Expiry], Field(max_length=50)]
    quarterly_expiry: StrictBool
    post_quarterly_expiry: StrictBool


class ExDividendDate(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    date: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    source: Annotated[StrictStr, Field(max_length=400, min_length=1)]
    retrieved_on: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]


class ExDividendTable(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]
    covered_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    covered_to: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    dates: Annotated[list[ExDividendDate], Field(max_length=400)]


class SessionTableDocument(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    version: Annotated[StrictInt, Field(ge=1, le=1000000)]
    label: Annotated[StrictStr, Field(max_length=200, min_length=1)]
    source: Annotated[StrictStr, Field(max_length=400, min_length=1)]
    licence: Literal["PUBLIC"]
    unverified: Annotated[list[UnverifiedItem], Field(max_length=20)]
    generated_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    covered_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    covered_to: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    sessions: Annotated[list[SessionDay], Field(max_length=1000)]
    ex_dividend: Annotated[list[ExDividendTable], Field(max_length=50)]
