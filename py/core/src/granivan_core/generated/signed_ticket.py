# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import ConfigDict, Field, StrictBool, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel

BrokerIdsAdditionalProperty = TypeAliasType(
    "BrokerIdsAdditionalProperty",
    Annotated[StrictStr, Field(pattern="^[\\x21-\\x7e]{1,64}$")],
)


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


class TickTable(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    effective_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    name: Annotated[StrictStr, Field(pattern="^[a-z0-9][a-z0-9-]{0,63}$")]


class LegContract(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker_ids: Annotated[
        dict[Literal["alpaca", "ibkr"], BrokerIdsAdditionalProperty],
        Field(min_length=1),
    ]
    expiry: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    multiplier: Annotated[MoneyForm, Field(title="MoneyForm")]
    right: Literal["CALL", "PUT"]
    root: Annotated[StrictStr, Field(pattern="^[A-Z0-9]{1,6}$")]
    settlement: Literal["CASH", "PHYSICAL"]
    settlement_time: Literal["AM", "PM"]
    strike: Annotated[PriceForm, Field(title="PriceForm")]
    style: Literal["EUROPEAN", "AMERICAN"]
    tick_table: TickTable
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]


class Leg(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    contract: Annotated[LegContract, Field(title="LegContract")]
    side: Literal["BUY", "SELL"]
    ratio: Annotated[StrictInt, Field(ge=1, le=100)]
    position_intent: Literal["OPEN", "CLOSE"]


class TicketBody(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    account_id: Annotated[
        StrictStr,
        Field(pattern="^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"),
    ]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    venue: Literal["ibkr"]
    binding: Literal["paper", "live"]
    order_type: Literal["LIMIT"]
    legs: Annotated[list[Leg], Field(max_length=4, min_length=1)]
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    net_limit: Annotated[PriceForm, Field(title="PriceForm")]
    price_effect: Literal["CREDIT", "DEBIT"]
    worst_price: Annotated[PriceForm, Field(title="PriceForm")]
    time_in_force: Literal["DAY", "GTC"]
    strategy_instance: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    strategy_version: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    proposal_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    snapshot_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    verdict_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    mandate_version: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    approval_request_hash: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    plumbing_only: StrictBool
    max_loss: Annotated[MoneyForm, Field(title="MoneyForm")]
    expires_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    nonce: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class SignedTicket(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    ticket_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    body: Annotated[TicketBody, Field(title="TicketBody")]
    signature: Annotated[StrictStr, Field(pattern="^[0-9a-f]{128}$")]
