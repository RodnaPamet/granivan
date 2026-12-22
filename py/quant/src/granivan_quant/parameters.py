"""The skeleton strategy's one parameter file (Step 1c item 2), read as data.

The file is ``py/quant/skeleton/spy_skeleton.json`` (the Placements table of Phase 1),
marked ``"skeleton_only": true``. The worker reads the same file in TypeScript
(apps/worker/src/analyzer/parameters.ts) and both refuse the same files with
STRATEGY_PARAMETERS_INVALID: a file missing, not canonical-JSON-parsable, failing the
``SkeletonParameters`` schema, with a tie-break order or a time-exit list other than the
stated one, a range upside down, or a minimum credit whose profit-take would be below one
tick (item 3: so at least 0.02 at a 50% profit-take and a 0.01 tick).

The parameters hash is the content id of the file as parsed, so reformatting the file keeps
it and changing a value changes it; the strategy version covers the code version and that
hash (§6.2).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Final

from pydantic import ValidationError

from granivan_core.canonical_json import parse_json
from granivan_core.decimals import Dec
from granivan_core.errors import GranivanError
from granivan_core.generated.skeleton_parameters import SkeletonParameters
from granivan_core.price import Price
from granivan_core.quantity import Quantity
from granivan_quant.ids import strategy_parameters_hash, strategy_version
from granivan_quant.risk import profit_take_limit

TIE_BREAKS: Final = (
    "NEAREST_EXPIRY",
    "SMALLEST_SHORT_DELTA",
    "HIGHEST_NATURAL_CREDIT",
    "LOWEST_CANDIDATE_ID",
)
TIME_EXIT_RULES: Final = ("BEFORE_EXPIRY", "BEFORE_EX_DIVIDEND")
# The floor item 3 states for the minimum credit; the tick check below also holds it.
MINIMUM_CREDIT_FLOOR: Final = Dec.parse("0.02")
DEFAULT_PARAMETERS_PATH: Final = Path("py/quant/skeleton/spy_skeleton.json")


@dataclass(frozen=True)
class Parameters:
    document: object
    name: str
    code_version: str
    parameters_hash: str
    version: str
    days_to_expiry_min: int
    days_to_expiry_max: int
    quantity: Quantity
    short_strike_min_otm: Dec
    short_delta_abs_min: Dec
    short_delta_abs_max: Dec
    width_max: Price
    credit_min: Price
    profit_take_fraction: Dec
    profit_take_tick: Price
    time_exit_minutes_before_close: int

    def pin(self) -> dict[str, str]:
        return {"name": self.name, "version": self.version, "parameters_hash": self.parameters_hash}


def _invalid(detail: str) -> GranivanError:
    return GranivanError("STRATEGY_PARAMETERS_INVALID", detail)


def parameters_from_document(document: object) -> Parameters:
    try:
        p = SkeletonParameters.model_validate(document)
    except ValidationError:
        raise _invalid("the parameter file fails its schema") from None
    if tuple(p.rules_twin.tie_break) != TIE_BREAKS:
        raise _invalid("the tie-break order is not the stated one")
    if tuple(p.exits.time_exit_rules) != TIME_EXIT_RULES:
        raise _invalid("the time-exit rules are not the stated ones")
    e, r, x = p.entry, p.rules_twin, p.exits
    if e.days_to_expiry_min > e.days_to_expiry_max:
        raise _invalid("days_to_expiry_min is above days_to_expiry_max")
    otm = Dec.parse(e.short_strike_min_otm)
    if otm.sign() < 0 or otm.compare(Dec.from_integer(1)) >= 0:
        raise _invalid("short_strike_min_otm is outside [0, 1)")
    dmin, dmax = Dec.parse(r.short_delta_abs_min), Dec.parse(r.short_delta_abs_max)
    if dmin.sign() < 0 or dmin.compare(dmax) > 0 or dmax.compare(Dec.from_integer(1)) > 0:
        raise _invalid("the delta band is not within [0, 1] in order")
    width_max = Price.parse(r.width_max.model_dump())
    credit_min = Price.parse(r.credit_min.model_dump())
    tick = Price.parse(x.profit_take_tick.model_dump())
    fraction = Dec.parse(x.profit_take_fraction)
    for price in (width_max, credit_min, tick):
        if price.currency != "USD" or price.sign() <= 0:
            raise _invalid("a price parameter is a positive USD price")
    if credit_min.value.compare(MINIMUM_CREDIT_FLOOR) < 0:
        raise _invalid("the minimum credit is below 0.02")
    try:
        take = profit_take_limit(credit_min, fraction, tick)
    except GranivanError:
        raise _invalid("the profit-take fraction is outside (0, 1)") from None
    if take.compare(tick) < 0:
        raise _invalid("the minimum credit's profit-take is below one tick")
    params_hash = strategy_parameters_hash(document)
    return Parameters(
        document=document,
        name=p.strategy,
        code_version=p.code_version,
        parameters_hash=params_hash,
        version=strategy_version(p.strategy, p.code_version, params_hash),
        days_to_expiry_min=e.days_to_expiry_min,
        days_to_expiry_max=e.days_to_expiry_max,
        quantity=Quantity.parse("CONTRACT", e.quantity),
        short_strike_min_otm=otm,
        short_delta_abs_min=dmin,
        short_delta_abs_max=dmax,
        width_max=width_max,
        credit_min=credit_min,
        profit_take_fraction=fraction,
        profit_take_tick=tick,
        time_exit_minutes_before_close=x.time_exit_minutes_before_close,
    )


def load_parameters(path: Path) -> Parameters:
    try:
        text = path.read_text("utf-8")
    except OSError:
        raise _invalid("the parameter file cannot be read") from None
    try:
        document = parse_json(text)
    except ValueError:
        raise _invalid("the parameter file is not JSON") from None
    return parameters_from_document(document)
