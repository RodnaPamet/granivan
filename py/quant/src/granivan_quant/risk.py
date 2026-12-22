"""The risk numbers of a vertical spread (Step 1c items 3 and 5; G1, G2, G15); the twin of
packages/core/src/spread-risk.ts. Both pass evals/analyzer/risk.json, the known worst case
and its sign check included.

- ``max_loss``: (strike width - credit per share) x multiplier x quantity, through
  ``notional`` (the multiplier comes from the contract, G2). A non-positive width or credit,
  or a credit at or above the width, is refused rather than signed the wrong way.
- ``profit_take_limit``: the closing debit, credit x fraction rounded DOWN to the tick
  (MK-7), so it never pays more than that fraction of the credit.
"""

from __future__ import annotations

from granivan_core.contract_id import ContractId, notional
from granivan_core.decimals import Dec, RoundingMode
from granivan_core.errors import GranivanError
from granivan_core.money import Money
from granivan_core.price import Price
from granivan_core.quantity import Quantity

_ONE = Dec.from_integer(1)


def _refuse(detail: str) -> GranivanError:
    return GranivanError("ARITHMETIC_MISMATCH", detail)


def max_loss(contract: ContractId, quantity: Quantity, width: Price, credit: Price) -> Money:
    if width.sign() <= 0:
        raise _refuse("a spread width is positive")
    if credit.sign() <= 0:
        raise _refuse("a credit spread takes a positive credit")
    if credit.compare(width) >= 0:
        raise _refuse("a credit at or above the width has no defined loss")
    if quantity.count <= 0:
        raise _refuse("a quantity is positive")
    return notional(contract, quantity, width - credit)


def max_profit(contract: ContractId, quantity: Quantity, credit: Price) -> Money:
    if credit.sign() <= 0:
        raise _refuse("a credit spread takes a positive credit")
    return notional(contract, quantity, credit)


def profit_take_limit(credit: Price, fraction: Dec, tick: Price) -> Price:
    if credit.sign() <= 0:
        raise _refuse("a credit spread takes a positive credit")
    if fraction.sign() <= 0 or fraction.compare(_ONE) >= 0:
        raise _refuse("the profit-take fraction is in (0, 1)")
    if tick.sign() <= 0:
        raise _refuse("a tick is positive")
    ticks = credit.value.times(fraction).divided_by(tick.value, 0, mode=RoundingMode.DOWN)
    return Price.of(credit.currency, ticks.times(tick.value), tick.scale)
