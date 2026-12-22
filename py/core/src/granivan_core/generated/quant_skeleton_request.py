# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import (
    ConfigDict,
    Field,
    RootModel,
    StrictBool,
    StrictInt,
    StrictStr,
    StringConstraints,
)

from granivan_core.schema_base import GeneratedModel


class StrategyPin(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    name: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    version: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    parameters_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class StrategyInstance(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]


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


class ReconciledAccount(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    currency: Literal["USD", "EUR"]
    cash: Annotated[MoneyForm, Field(title="MoneyForm")]
    net_liquidation: Annotated[MoneyForm, Field(title="MoneyForm")]
    options_buying_power: Annotated[MoneyForm, Field(title="MoneyForm")]


class SnapshotAccount(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    value: Annotated[ReconciledAccount, Field(title="ReconciledAccount")]
    src: Literal["reconciler"]
    feed: Literal["reconciled_state"]
    licence: Literal["OWN"]
    quality: Literal["ok"]
    plumbing_only: Literal[False]
    event_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


BrokerIdsAdditionalProperty = TypeAliasType(
    "BrokerIdsAdditionalProperty",
    Annotated[StrictStr, Field(pattern="^[\\x21-\\x7e]{1,64}$")],
)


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


class ReconciledPosition(GeneratedModel):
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


class SnapshotPositions(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    records: Annotated[list[ReconciledPosition], Field(max_length=500)]
    src: Literal["reconciler"]
    feed: Literal["reconciled_state"]
    licence: Literal["OWN"]
    quality: Literal["ok"]
    plumbing_only: Literal[False]
    event_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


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


class ReconciledOpenOrder(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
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
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    legs: Annotated[list[Leg], Field(max_length=4, min_length=1)]


class SnapshotOpenOrders(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    records: Annotated[list[ReconciledOpenOrder], Field(max_length=500)]
    src: Literal["reconciler"]
    feed: Literal["reconciled_state"]
    licence: Literal["OWN"]
    quality: Literal["ok"]
    plumbing_only: Literal[False]
    event_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class MarketDataFeed(
    RootModel[
        Literal[
            "alpaca_indicative",
            "alpaca_iex",
            "ibkr_realtime",
            "ibkr_frozen",
            "ibkr_delayed",
            "ibkr_delayed_frozen",
        ]
    ]
):
    root: Annotated[
        Literal[
            "alpaca_indicative",
            "alpaca_iex",
            "ibkr_realtime",
            "ibkr_frozen",
            "ibkr_delayed",
            "ibkr_delayed_frozen",
        ],
        Field(title="MarketDataFeed"),
    ]


class LicenceClass(
    RootModel[Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"]]
):
    root: Annotated[
        Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"],
        Field(title="LicenceClass"),
    ]


class DataQuality(RootModel[Literal["ok", "stale", "unavailable", "indicative"]]):
    root: Annotated[Literal["ok", "stale", "unavailable", "indicative"], Field(title="DataQuality")]


class UnderlyingQuote(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    symbol: Annotated[StrictStr, Field(max_length=16, min_length=1)]
    currency: Literal["USD", "EUR"]
    bid: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    ask: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    bid_size: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    ask_size: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    quote_time: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    src: Literal["alpaca", "ibkr"]
    feed: Annotated[MarketDataFeed, Field(title="MarketDataFeed")]
    licence: Annotated[LicenceClass, Field(title="LicenceClass")]
    quality: Annotated[DataQuality, Field(title="DataQuality")]
    plumbing_only: StrictBool
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class ContractIdForm1(GeneratedModel):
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


class ChainEntry(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    contract: Annotated[ContractIdForm1, Field(title="ContractIdForm")]
    currency: Literal["USD", "EUR"]
    bid: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    ask: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    bid_size: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    ask_size: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    quote_time: Annotated[
        StrictStr | None,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    src: Literal["alpaca", "ibkr"]
    feed: Annotated[MarketDataFeed, Field(title="MarketDataFeed")]
    licence: Annotated[LicenceClass, Field(title="LicenceClass")]
    quality: Annotated[DataQuality, Field(title="DataQuality")]
    plumbing_only: StrictBool
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    delta: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    implied_volatility: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]


class ChainSlice(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]
    expiry: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    entries: Annotated[list[ChainEntry], Field(max_length=2000, min_length=1)]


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


class Date(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]


class SnapshotExDividend(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]
    covered_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    covered_to: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    dates: Annotated[list[Date], Field(max_length=50)]


class SnapshotCalendar(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    table_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    covered_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    covered_to: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    window_from: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    window_to: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    sessions: Annotated[list[SessionDay], Field(max_length=40)]
    ex_dividend: Annotated[list[SnapshotExDividend], Field(max_length=10)]
    src: Literal["session_table"]
    feed: Literal["session_table"]
    licence: Literal["PUBLIC"]
    quality: Literal["ok"]
    plumbing_only: Literal[False]
    event_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class Snapshot(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    entry_date: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    strategy_instances: Annotated[list[StrategyInstance], Field(max_length=10, min_length=1)]
    session_table_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    decision_grade: StrictBool
    plumbing_only: StrictBool
    account: Annotated[SnapshotAccount, Field(title="SnapshotAccount")]
    positions: Annotated[SnapshotPositions, Field(title="SnapshotPositions")]
    open_orders: Annotated[SnapshotOpenOrders, Field(title="SnapshotOpenOrders")]
    underlying: Annotated[UnderlyingQuote, Field(title="UnderlyingQuote")]
    chain: Annotated[list[ChainSlice], Field(max_length=10, min_length=1)]
    calendar: Annotated[SnapshotCalendar, Field(title="SnapshotCalendar")]


class FeeRow(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    venue: Literal["ibkr"]
    source: Literal["IB-36"]
    per_contract: Annotated[MoneyForm, Field(title="MoneyForm")]
    per_order_minimum: Annotated[MoneyForm, Field(title="MoneyForm")]


class QuantSkeletonRequest(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    function: Literal["skeleton.analyze"]
    strategy: Annotated[StrategyPin, Field(title="StrategyPin")]
    snapshot_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    snapshot: Annotated[Snapshot, Field(title="Snapshot")]
    fee_row: Annotated[FeeRow, Field(title="FeeRow")]
