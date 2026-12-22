# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictInt, StrictStr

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


class UniverseItem(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]


class HardCapsBody(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    venue: Literal["ibkr"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    defined_risk_only: Literal[True]
    max_loss_per_trade: Annotated[MoneyForm, Field(title="MoneyForm")]
    max_contracts: Annotated[StrictInt, Field(ge=1, le=100)]
    universe: Annotated[list[UniverseItem], Field(max_length=50, min_length=1)]


class SignedHardCaps(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    body: Annotated[HardCapsBody, Field(title="HardCapsBody")]
    signature: Annotated[StrictStr, Field(pattern="^[0-9a-f]{128}$")]
