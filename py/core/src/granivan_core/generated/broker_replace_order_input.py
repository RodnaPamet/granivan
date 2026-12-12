# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class PriceForm(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    currency: Literal["USD", "EUR"]
    price: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]


class ReplaceOrderInput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
    new_client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    net_limit: Annotated[PriceForm, Field(title="PriceForm")]
