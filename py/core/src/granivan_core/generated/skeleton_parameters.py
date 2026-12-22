# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, RootModel, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


class Entry(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    days_to_expiry_min: Annotated[StrictInt, Field(ge=1, le=60)]
    days_to_expiry_max: Annotated[StrictInt, Field(ge=1, le=60)]
    width_listed_strikes: Literal[1]
    quantity: Literal["1"]
    short_strike_min_otm: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    otm_reference: Literal["UNDERLYING_BID"]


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


class RulesTwin(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    short_delta_abs_min: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    short_delta_abs_max: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    width_max: Annotated[PriceForm, Field(title="PriceForm")]
    credit_min: Annotated[PriceForm, Field(title="PriceForm")]
    tie_break: Annotated[
        list[
            Literal[
                "NEAREST_EXPIRY",
                "SMALLEST_SHORT_DELTA",
                "HIGHEST_NATURAL_CREDIT",
                "LOWEST_CANDIDATE_ID",
            ]
        ],
        Field(max_length=4, min_length=4),
    ]


class Exits(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    profit_take_fraction: Annotated[
        StrictStr,
        Field(
            pattern="^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$"
        ),
    ]
    profit_take_tick: Annotated[PriceForm, Field(title="PriceForm")]
    profit_take_time_in_force: Literal["GTC"]
    time_exit_minutes_before_close: Literal[30]
    time_exit_rules: Annotated[
        list[Literal["BEFORE_EXPIRY", "BEFORE_EX_DIVIDEND"]],
        Field(max_length=2, min_length=2),
    ]


class PendingOwnerRulingItem(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(max_length=120, min_length=1)]


class SkeletonParameters(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    skeleton_only: Literal[True]
    schema_version: Literal[1]
    note: Annotated[StrictStr, Field(max_length=2000, min_length=1)]
    strategy: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}$")]
    code_version: Annotated[StrictStr, Field(pattern="^[a-z][a-z0-9-]{0,63}\\/[0-9]{1,6}$")]
    underlying: Literal["SPY"]
    structure: Literal["PUT_CREDIT_VERTICAL"]
    entry: Entry
    rules_twin: RulesTwin
    exits: Exits
    pending_owner_ruling: Annotated[list[PendingOwnerRulingItem], Field(max_length=20)]
