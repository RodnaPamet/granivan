# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictStr

from granivan_core.schema_base import GeneratedModel


class PreviewOrderOutput1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["UNSUPPORTED"]
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class MoneyForm(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    amount: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    currency: Literal["USD", "EUR"]


class PreviewOrderOutput2(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK"]
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    margin_delta: Annotated[MoneyForm, Field(title="MoneyForm")]
    commission: Annotated[MoneyForm, Field(title="MoneyForm")]


class PreviewOrderOutput(RootModel[PreviewOrderOutput1 | PreviewOrderOutput2]):
    root: Annotated[
        PreviewOrderOutput1 | PreviewOrderOutput2,
        Field(discriminator="status", title="PreviewOrderOutput"),
    ]
