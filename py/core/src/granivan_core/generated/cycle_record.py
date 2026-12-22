# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal, TypeAliasType

from pydantic import (
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    StringConstraints,
)

from granivan_core.schema_base import GeneratedModel


class Refusal(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class Refusal1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    code: Literal[
        "STRATEGY_PARAMETERS_INVALID",
        "SNAPSHOT_INPUT_MISSING",
        "SESSION_NOT_OPEN",
        "CALENDAR_NOT_COVERED",
        "LICENCE_NOT_CLEARED",
        "QUANT_CALL_FAILED",
        "QUANT_RESPONSE_INVALID",
        "QUANT_REQUEST_INVALID",
        "STRATEGY_VERSION_MISMATCH",
        "SNAPSHOT_ID_MISMATCH",
    ]
    stage: Literal[
        "ADMISSION",
        "ACCOUNT",
        "SESSION",
        "RECORDS",
        "MARKET_DATA",
        "SNAPSHOT",
        "ANALYZER",
    ]


class Strategy(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class StrategyPin(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    name: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    version: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    parameters_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class Strategy1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    pin: Annotated[StrategyPin, Field(title="StrategyPin")]


class EntryWindow(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class EntryWindow1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    days_to_expiry_min: Annotated[StrictInt, Field(ge=1, le=60)]
    days_to_expiry_max: Annotated[StrictInt, Field(ge=1, le=60)]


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


class FeeRow(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    venue: Literal["ibkr"]
    source: Literal["IB-36"]
    per_contract: Annotated[MoneyForm, Field(title="MoneyForm")]
    per_order_minimum: Annotated[MoneyForm, Field(title="MoneyForm")]


class SessionTable(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class SessionTable1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    table_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]
    sha256: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class Reconciled(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class ReconciledAccount(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    currency: Literal["USD", "EUR"]
    cash: Annotated[MoneyForm, Field(title="MoneyForm")]
    net_liquidation: Annotated[MoneyForm, Field(title="MoneyForm")]
    options_buying_power: Annotated[MoneyForm, Field(title="MoneyForm")]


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


class ReconciledStateBody(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    broker: Literal["alpaca", "ibkr"]
    broker_as_of: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    account: Annotated[ReconciledAccount, Field(title="ReconciledAccount")]
    positions: Annotated[list[ReconciledPosition], Field(max_length=500)]
    open_orders: Annotated[list[ReconciledOpenOrder], Field(max_length=500)]


class Reconciled1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    body: Annotated[ReconciledStateBody, Field(title="ReconciledStateBody")]
    event_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    receipt_time: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]


class CycleMarketRead(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    tool: Literal["get_option_chain", "get_quotes"]
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]
    expiry: Annotated[StrictStr | None, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
    sha256: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class QuantAnswer(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class QuantAnswer1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    http_status: Annotated[StrictInt, Field(ge=200, le=409)]
    sha256: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class Proposal(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ABSENT"]


class Proposal1(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["PRESENT"]
    seq: Annotated[StrictStr, Field(pattern="^[1-9][0-9]{0,18}$")]
    record_hash: Annotated[StrictStr, Field(pattern="^[0-9a-f]{64}$")]


class CycleRecord(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    binding: Literal["paper", "live"]
    account_alias: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,31}$")]
    cycle_id: Annotated[
        StrictStr,
        Field(pattern="^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"),
    ]
    admitted_at: Annotated[
        StrictStr,
        Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z$"),
    ]
    outcome: Literal["PROPOSED", "NO_TRADE", "REFUSED"]
    refusal: Annotated[Refusal | Refusal1, Field(discriminator="status")]
    origin: Annotated[StrictStr | None, Field(pattern="^(rules|model|owner)$")]
    strategy: Annotated[Strategy | Strategy1, Field(discriminator="status")]
    entry_window: Annotated[EntryWindow | EntryWindow1, Field(discriminator="status")]
    fee_row: Annotated[FeeRow, Field(title="FeeRow")]
    session_table: Annotated[SessionTable | SessionTable1, Field(discriminator="status")]
    reconciled: Annotated[Reconciled | Reconciled1, Field(discriminator="status")]
    market_reads: Annotated[list[CycleMarketRead], Field(max_length=64)]
    snapshot_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    snapshot_sha256: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    quant_answer: Annotated[QuantAnswer | QuantAnswer1, Field(discriminator="status")]
    candidate_set_id: Annotated[StrictStr | None, Field(pattern="^[0-9a-f]{64}$")]
    proposal: Annotated[Proposal | Proposal1, Field(discriminator="status")]
    plumbing_only: StrictBool
