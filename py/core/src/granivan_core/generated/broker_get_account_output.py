# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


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


class GetAccountOutput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    account_ref: Annotated[StrictStr, Field(max_length=64, min_length=1)]
    currency: Literal["USD", "EUR"]
    cash: Annotated[MoneyForm, Field(title="MoneyForm")]
    net_liquidation: Annotated[MoneyForm, Field(title="MoneyForm")]
    options_buying_power: Annotated[MoneyForm, Field(title="MoneyForm")]
    options_level: Annotated[StrictInt | None, Field(ge=0, le=9)]
    licence: Literal["OWN"]
