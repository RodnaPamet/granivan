# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import (
    ConfigDict,
    Field,
    RootModel,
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


class CandidateLeg(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    contract: Annotated[ContractIdForm, Field(title="ContractIdForm")]
    side: Literal["BUY", "SELL"]
    ratio: Annotated[StrictInt, Field(ge=1, le=100)]
    position_intent: Literal["OPEN", "CLOSE"]


class NetPrice(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    price_effect: Literal["CREDIT"]
    mid: Annotated[PriceForm, Field(title="PriceForm")]
    natural: Annotated[PriceForm, Field(title="PriceForm")]
    strategy_bound: Annotated[PriceForm, Field(title="PriceForm")]


class Risk(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    max_loss: Annotated[MoneyForm, Field(title="MoneyForm")]
    max_profit: Annotated[MoneyForm, Field(title="MoneyForm")]
    break_even: Annotated[PriceForm, Field(title="PriceForm")]
    net_delta: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]


class Costs(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    cost_round_trip: Annotated[MoneyForm, Field(title="MoneyForm")]
    half_spread_at_entry: Annotated[MoneyForm, Field(title="MoneyForm")]
    fee_source: Literal["IB-36"]


class Exits(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    profit_take_limit: Annotated[PriceForm, Field(title="PriceForm")]
    profit_take_time_in_force: Literal["GTC"]
    time_exit_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    time_exit_session: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    time_exit_rule: Literal["BEFORE_EXPIRY", "BEFORE_EX_DIVIDEND"]


class Candidate(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    candidate_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    structure: Literal["PUT_CREDIT_VERTICAL"]
    underlying: Literal["SPY"]
    expiry: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    days_to_expiry: Annotated[StrictInt, Field(ge=0, le=366)]
    legs: Annotated[list[CandidateLeg], Field(max_length=2, min_length=2)]
    quantity: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    width: Annotated[PriceForm, Field(title="PriceForm")]
    net_price: NetPrice
    short_delta: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    long_delta: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    risk: Risk
    costs: Costs
    exits: Exits
    licence: Literal["ALPACA_MSA"]
    plumbing_only: Literal[True]


class SkippedItem(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    expiry: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    short_strike: Annotated[
        StrictStr | None,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    reason: Literal[
        "CALENDAR_NOT_COVERED",
        "OUTSIDE_DAYS_TO_EXPIRY",
        "EX_DIVIDEND_NOT_COVERED",
        "NOT_AN_EXPIRY",
        "TIME_EXIT_ON_ENTRY_DAY",
        "NO_LOWER_STRIKE",
        "LEG_HELD",
        "LEG_IN_WORKING_ORDER",
        "QUOTE_UNAVAILABLE",
        "NO_CREDIT",
    ]


class CandidateSet(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    strategy: Annotated[StrategyPin, Field(title="StrategyPin")]
    snapshot_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    entry_date: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    candidates: Annotated[list[Candidate], Field(max_length=2000)]
    skipped: Annotated[list[SkippedItem], Field(max_length=10000)]


class EligibleItem(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class RejectedItem(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    candidate_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    reason: Literal[
        "DELTA_MISSING", "DELTA_OUTSIDE_BAND", "WIDTH_ABOVE_MAX", "CREDIT_BELOW_MINIMUM"
    ]


class RulesChoice(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    outcome: Literal["SELECTED", "NO_TRADE"]
    candidate_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    no_trade_reason: Annotated[StrictStr | None, Field(pattern="^(NO_CANDIDATE)$")]
    eligible: Annotated[list[EligibleItem], Field(max_length=2000)]
    rejected: Annotated[list[RejectedItem], Field(max_length=2000)]


class QuantSkeletonResponse(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    function: Literal["skeleton.analyze"]
    strategy: Annotated[StrategyPin, Field(title="StrategyPin")]
    snapshot_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    candidate_set_id: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    candidate_set: Annotated[CandidateSet, Field(title="CandidateSet")]
    rules_choice: Annotated[RulesChoice, Field(title="RulesChoice")]
