# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictBool, StrictStr

from granivan_core.schema_base import GeneratedModel


class LicenceClass(
    RootModel[Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"]]
):
    root: Annotated[
        Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"],
        Field(title="LicenceClass"),
    ]


class GetMarketHoursOutput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    date: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    is_open: StrictBool
    open: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    close: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    src: Literal["alpaca", "ibkr"]
    licence: Annotated[LicenceClass, Field(title="LicenceClass")]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
