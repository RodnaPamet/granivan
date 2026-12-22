# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import ConfigDict, Field, StrictInt, StrictStr, StringConstraints

from granivan_core.schema_base import GeneratedModel


class Proposal(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    chain_id: Annotated[
        StrictStr,
        Field(pattern="^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"),
    ]
    seq: Annotated[StrictStr, Field(pattern="^[1-9][0-9]{0,18}$")]
    record_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class InFlight(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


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


class InFlight1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    reservations: Annotated[list[MoneyForm], Field(max_length=100)]


class PeakNlv(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class PeakNlv1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    amount: Annotated[MoneyForm, Field(title="MoneyForm")]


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


class ValidatorPolicyRecord(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    per_trade_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    one_lot_floor_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    daily_loss_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    open_risk_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    drawdown_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    max_structures: Annotated[StrictInt, Field(ge=1, le=100)]
    nlv_tolerance_fraction: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    snapshot_max_age_micros: Annotated[StrictInt, Field(ge=0, le=1000000000000000)]
    quote_max_age_micros: Annotated[StrictInt, Field(ge=0, le=1000000000000000)]
    spread_max: Annotated[PriceForm, Field(title="PriceForm")]
    limit_band: Annotated[PriceForm, Field(title="PriceForm")]
    limit_tick: Annotated[PriceForm, Field(title="PriceForm")]
    margin_house_factor: Annotated[StrictStr, Field(pattern="^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$")]
    entry_after_open_micros: Annotated[StrictInt, Field(ge=0, le=1000000000000000)]
    entry_before_close_micros: Annotated[StrictInt, Field(ge=0, le=1000000000000000)]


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


class Account(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK"]
    value: Annotated[GetAccountOutput, Field(title="GetAccountOutput")]


class Account1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["FAILED"]
    code: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]


BrokerIdsAdditionalProperty = TypeAliasType(
    "BrokerIdsAdditionalProperty",
    Annotated[StrictStr, Field(pattern="^[\\x21-\\x7e]{1,64}$")],
)


class TickTable(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    effective_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    name: Annotated[StrictStr, Field(pattern="^[a-z0-9][a-z0-9-]{0,63}$")]


class ContractIdForm(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker_ids: dict[
        Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,31}$", strict=True)],
        BrokerIdsAdditionalProperty,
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


class Position(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    contract: Annotated[ContractIdForm, Field(title="ContractIdForm")]
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    average_price: Annotated[PriceForm, Field(title="PriceForm")]
    licence: Literal["OWN"]


class GetPositionsOutput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    positions: list[Position]


class Positions(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK"]
    value: Annotated[GetPositionsOutput, Field(title="GetPositionsOutput")]


class Positions1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["FAILED"]
    code: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]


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


class BrokerOrder(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
    broker_order_id: Annotated[StrictStr, Field(pattern="^[\\x21-\\x7e]{1,64}$")]
    status: Literal[
        "NEW",
        "ACCEPTED",
        "PARTIALLY_FILLED",
        "FILLED",
        "PENDING_CANCEL",
        "CANCELED",
        "PENDING_REPLACE",
        "REPLACED",
        "REJECTED",
        "EXPIRED",
    ]
    legs: Annotated[list[Leg], Field(max_length=4, min_length=1)]
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    filled_quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    net_limit: Annotated[PriceForm, Field(title="PriceForm")]
    price_effect: Literal["CREDIT", "DEBIT"]
    time_in_force: Literal["DAY", "GTC"]
    source: Literal["CLIENT", "BROKER_LIQUIDATION", "BROKER_ADMIN"]
    source_raw: Annotated[StrictStr | None, Field(max_length=64)]
    submitted_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    updated_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    licence: Literal["OWN"]


class GetOpenOrdersOutput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    orders: list[BrokerOrder]


class OpenOrders(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK"]
    value: Annotated[GetOpenOrdersOutput, Field(title="GetOpenOrdersOutput")]


class OpenOrders1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["FAILED"]
    code: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]


class VenueQuote(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["OK"]
    sha256: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class VenueQuote1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["FAILED"]
    code: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]


class ValidatorInputs(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    proposal: Proposal
    verdict_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    now: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    trading_state: Literal["ACTIVE", "REDUCING", "HALTED"]
    in_flight: Annotated[InFlight | InFlight1, Field(discriminator="status")]
    peak_nlv: Annotated[PeakNlv | PeakNlv1, Field(discriminator="status")]
    policy: Annotated[ValidatorPolicyRecord, Field(title="ValidatorPolicyRecord")]
    account: Annotated[Account | Account1, Field(discriminator="status")]
    positions: Annotated[Positions | Positions1, Field(discriminator="status")]
    open_orders: Annotated[OpenOrders | OpenOrders1, Field(discriminator="status")]
    venue_quote: Annotated[VenueQuote | VenueQuote1, Field(discriminator="status")]
