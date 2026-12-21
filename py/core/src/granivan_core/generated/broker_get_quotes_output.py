# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import (
    ConfigDict,
    Field,
    RootModel,
    StrictBool,
    StrictStr,
    StringConstraints,
)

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


class OptionQuote(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    contract: Annotated[ContractIdForm, Field(title="ContractIdForm")]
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


class GetQuotesOutput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    broker: Literal["alpaca", "ibkr"]
    as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    option_quotes: list[OptionQuote]
    underlying_quotes: list[UnderlyingQuote]
