# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import ConfigDict, Field, StrictInt, StrictStr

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


class OrderRequest(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    account_ref: Annotated[StrictStr, Field(max_length=64, min_length=1)]
    client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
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
    time_in_force: Literal["DAY", "GTC"]


class ExecutorOrderRecord(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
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
    origin: Literal["rules", "reconciler", "owner"]
    sender_epoch: Annotated[StrictStr, Field(pattern="^[1-9][0-9]{0,18}$")]
    restore_epoch: Annotated[StrictInt, Field(ge=0, le=999999999)]
    order: Annotated[OrderRequest, Field(title="OrderRequest")]
    venue_quote_sha256: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
