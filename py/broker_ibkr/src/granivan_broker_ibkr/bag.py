"""The BAG builder: one guaranteed SMART combination per order, at a limit (Step 1b2 item 3;
IB-12, IB-13; G5, G1, G2). Step 5c2 reuses it.

``build_bag`` takes one broker-contract OrderRequest and answers the ib_async ``Contract``
(secType ``BAG``) and ``Order`` that ibkr-orders sends, or raises ``BagRefusedError`` (the
service answers BROKER_REQUEST_INVALID, nothing sent). What it builds, and only that:

- **One combination.** 2 to 4 legs (the skeleton sends 2), every leg an option of the
  contract table on one underlying, named by its IBKR conId, each conId once. One leg is
  refused: a leg is never sent alone (G5). Five are refused.
- **Guaranteed.** No ``NonGuaranteed`` routing parameter, no ``smartComboRoutingParams``
  at all: IBKR fills a guaranteed combination as a unit (IB-13), never leg by leg.
- **Ratios reduced** by their greatest common divisor (2:2 is sent as 1:1).
- **An explicit action and open or close on every leg**: ``BUY`` or ``SELL`` as the request
  states it, ``openClose`` 1 (open) or 2 (close) from ``position_intent`` (never 0, "same
  as the parent"), and the parent's ``openClose`` empty.
- **A limit, only.** ``orderType`` ``LMT``: the builder has no other order type to build,
  and no stop, trigger or auxiliary price is ever set (G5, OD-58). One net limit for the
  whole combination; ``whatIf`` false (the preview is Step 5c2's); ``transmit`` true;
  ``outsideRth`` false on every order (§6.4.5 asks it of exits; the builder does not tell
  an entry from an exit, so it sets it on all).
- **The time in force** of the request (``DAY`` or ``GTC``; IB-14: whether paper takes GTC
  on a BAG is probe (b)).
- **orderRef** is the request's client order id, unchanged (§6.4.2); the builder makes no
  id of its own.
- **The account** is the configured paper account (never read from the request).
- **Money (G1).** The quantity is a whole positive number; the net limit is USD, not
  negative, and on SPY's complex tick (pennies, MK-7): a limit off the tick is refused,
  never rounded. ib_async writes a Decimal as a float on the wire; ``wire_limit_problem``
  encodes the request with ib_async's own encoder and refuses a limit whose wire float does
  not read back as the same decimal.

**The sign of the net limit** (credit against debit) is not assumed here; it is
``PRICE_FORM``, one named constant, until probe (a) records what IBKR paper accepted and
echoed (``probes/combo_price_sign.py``; ``SIGN_FACT`` names the fact file once it exists).
Two forms are built:

- ``SELL_POSITIVE`` (the default): a debit is ``BUY`` at the limit; a credit is ``SELL`` of
  the combination, every leg's action reversed, at the limit. No price is ever negative,
  and both rest on the one rule IBKR documents for every combination: selling a
  combination reverses each leg. It is the reading ibkr-read's mapping (Step 1b0) holds:
  ``DEBIT`` when (action is BUY) equals (limit >= 0).
- ``BUY_NEGATIVE``: a combination is always ``BUY`` with the legs as asked; a credit is a
  negative limit.

Until ``SIGN_FACT`` names a fact file, ibkr-orders refuses to start on the paper binding
(``sign_convention_problem``): a wrong sign turns a credit entry into a debit paid.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final, Literal, cast

from ib_async._proto.orders import createPlaceOrderRequestProto
from ib_async.contract import ComboLeg, Contract
from ib_async.order import Order

from granivan_broker_ibkr.contracts import (
    CONTRACT_SPECS,
    SMART,
    ContractRefusedError,
    con_id_of,
)
from granivan_broker_ibkr.numbers import NumberRefusedError, to_dec
from granivan_core.contract_id import ContractId, ContractIdError
from granivan_core.decimals import Dec, DecimalError

type PriceForm = Literal["SELL_POSITIVE", "BUY_NEGATIVE"]
PRICE_FORMS: Final[tuple[PriceForm, ...]] = ("SELL_POSITIVE", "BUY_NEGATIVE")
# The form ibkr-orders builds (see the module text). A one-line change once probe (a)'s
# fact file records what IBKR paper accepted and echoed.
PRICE_FORM: Final[PriceForm] = "SELL_POSITIVE"
# The fact id that records the sign convention (probe (a)); None until the owner runs it.
SIGN_FACT: Final[str | None] = None

MIN_LEGS: Final = 2
MAX_LEGS: Final = 4
CURRENCY: Final = "USD"
# SPY's complex orders tick in pennies at every price (MK-7); the only underlying served.
LIMIT_FRACTION_DIGITS: Final = 2
_OPEN_CLOSE: Final[Mapping[str, int]] = {"OPEN": 1, "CLOSE": 2}
_FLIP: Final[Mapping[str, str]] = {"BUY": "SELL", "SELL": "BUY"}
# IBKR's limit on one order's quantity is far above anything the Mandate allows; this is a
# sanity bound against a malformed request, not a risk limit (the Executor's caps are).
MAX_QUANTITY: Final = 1_000


class BagRefusedError(ValueError):
    """An order request the builder will not turn into a BAG; nothing is sent."""


@dataclass(frozen=True)
class BagLeg:
    con_id: int
    contract: ContractId
    side: str
    ratio: int
    position_intent: str


@dataclass(frozen=True)
class Bag:
    """What ibkr-orders sends for one request: the BAG contract and its order."""

    contract: Contract
    order: Order
    legs: tuple[BagLeg, ...]
    quantity: Dec
    net_limit: Dec
    price_effect: str


def _obj(value: object, what: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise BagRefusedError(f"{what} is not an object")
    return cast(dict[str, object], value)


def reduced_ratios(ratios: Sequence[int]) -> list[int]:
    """Each ratio divided by the greatest common divisor of them all."""
    if not ratios or any(r < 1 for r in ratios):
        raise BagRefusedError("a leg ratio that is not a positive whole number")
    g = math.gcd(*ratios)
    return [r // g for r in ratios]


def whole_quantity(text: object) -> Dec:
    try:
        q = Dec.parse(text)
    except DecimalError:
        raise BagRefusedError("the quantity is not a decimal") from None
    if q.sign() <= 0 or not q.is_integer() or q.compare(Dec.from_integer(MAX_QUANTITY)) > 0:
        raise BagRefusedError("the quantity is not a whole number from 1 to 1000")
    return q


def net_limit_of(form: Mapping[str, object]) -> Dec:
    if form.get("currency") != CURRENCY:
        raise BagRefusedError("the net limit is not in USD")
    try:
        limit = Dec.parse(form.get("price"))
    except DecimalError:
        raise BagRefusedError("the net limit is not a decimal") from None
    if limit.sign() < 0:
        raise BagRefusedError("the net limit is negative; price_effect says credit or debit")
    if limit.fraction_digits() > LIMIT_FRACTION_DIGITS:
        raise BagRefusedError("the net limit is off the complex tick; it is never rounded")
    return limit


def legs_of(raw_legs: object) -> tuple[BagLeg, ...]:
    if not isinstance(raw_legs, list):
        raise BagRefusedError("the legs are not a list")
    items = cast(list[object], raw_legs)
    if len(items) < MIN_LEGS:
        raise BagRefusedError("a combination has at least 2 legs; a leg is never sent alone")
    if len(items) > MAX_LEGS:
        raise BagRefusedError("a combination has at most 4 legs")
    parsed: list[tuple[int, ContractId, str, int, str]] = []
    for raw in items:
        leg = _obj(raw, "a leg")
        side, intent, ratio = leg.get("side"), leg.get("position_intent"), leg.get("ratio")
        if side not in _FLIP:
            raise BagRefusedError("a leg without an explicit BUY or SELL")
        if intent not in _OPEN_CLOSE:
            raise BagRefusedError("a leg without an explicit OPEN or CLOSE")
        if type(ratio) is not int:
            raise BagRefusedError("a leg ratio that is not a whole number")
        try:
            cid = ContractId.parse(_obj(leg.get("contract"), "a leg's contract"))
            con_id = con_id_of(cid)
        except (ContractIdError, ContractRefusedError):
            raise BagRefusedError("a leg outside the contract table or without its conId") from None
        parsed.append((con_id, cid, cast(str, side), ratio, cast(str, intent)))
    if len({p[0] for p in parsed}) != len(parsed):
        raise BagRefusedError("a conId named by two legs")
    if len({p[1].underlying for p in parsed}) != 1:
        raise BagRefusedError("legs on more than one underlying")
    ratios = reduced_ratios([p[3] for p in parsed])
    return tuple(
        BagLeg(con_id=p[0], contract=p[1], side=p[2], ratio=r, position_intent=p[4])
        for p, r in zip(parsed, ratios, strict=True)
    )


def build_bag(request: Mapping[str, object], *, account: str, form: PriceForm = PRICE_FORM) -> Bag:
    """The BAG and its order for one OrderRequest (its JSON form), or BagRefusedError."""
    if request.get("order_type") != "LIMIT":
        raise BagRefusedError("an order type other than limit")  # G5: never built
    if form not in PRICE_FORMS:
        raise BagRefusedError("an unknown price form")
    tif = request.get("time_in_force")
    if tif not in ("DAY", "GTC"):
        raise BagRefusedError("a time in force other than DAY or GTC")
    effect = request.get("price_effect")
    if effect not in ("CREDIT", "DEBIT"):
        raise BagRefusedError("a price effect other than CREDIT or DEBIT")
    ref = request.get("client_order_id")
    if not isinstance(ref, str) or not ref:
        raise BagRefusedError("no client order id")
    legs = legs_of(request.get("legs"))
    quantity = whole_quantity(request.get("quantity"))
    limit = net_limit_of(_obj(request.get("net_limit"), "the net limit"))
    spec = CONTRACT_SPECS[legs[0].contract.underlying]

    credit = effect == "CREDIT"
    if form == "SELL_POSITIVE":
        action, flip, signed = ("SELL", True, limit) if credit else ("BUY", False, limit)
    else:
        action, flip, signed = ("BUY", False, limit.negated() if credit else limit)
    combo = [
        ComboLeg(
            conId=leg.con_id,
            ratio=leg.ratio,
            action=_FLIP[leg.side] if flip else leg.side,
            exchange=SMART,
            openClose=_OPEN_CLOSE[leg.position_intent],
        )
        for leg in legs
    ]
    contract = Contract(
        secType="BAG",
        symbol=spec.underlying,
        exchange=SMART,
        currency=spec.currency,
        comboLegs=combo,
    )
    order = Order(
        action=action,
        totalQuantity=quantity.as_decimal(),
        orderType="LMT",
        lmtPrice=signed.as_decimal(),
        tif=cast(str, tif),
        orderRef=ref,
        account=account,
        transmit=True,
        outsideRth=False,
        whatIf=False,
        openClose="",
        smartComboRoutingParams=[],
    )
    problem = wire_limit_problem(contract, order, signed, quantity)
    if problem is not None:
        raise BagRefusedError(problem)
    return Bag(contract, order, legs, quantity, limit, cast(str, effect))


def wire_limit_problem(contract: Contract, order: Order, limit: Dec, quantity: Dec) -> str | None:
    """Encode the order as ib_async will, and refuse a limit or quantity the wire changes."""
    try:
        proto = createPlaceOrderRequestProto(0, contract, order)
        wire_limit = to_dec(proto.order.lmtPrice)
        wire_quantity = Dec.parse(proto.order.totalQuantity)
    except (NumberRefusedError, DecimalError, ValueError, TypeError):
        return "the order does not encode"
    if wire_limit.compare(limit) != 0:
        return "the limit's wire float does not read back as the same decimal"
    if wire_quantity.compare(quantity) != 0:
        return "the quantity's wire form does not read back as the same number"
    if proto.order.orderType != "LMT" or proto.order.whatIf:
        return "an order that is not a limit, or a preview"
    return None


def price_effect_of(action: str, signed_limit: Dec) -> str:
    """The price effect IBKR's combination order states (ibkr-read's mapping, Step 1b0)."""
    return "DEBIT" if (action == "BUY") == (signed_limit.sign() >= 0) else "CREDIT"


def sign_convention_problem(binding: str) -> str | None:
    """Why ibkr-orders may not start on ``binding`` yet; None when it may."""
    if binding == "paper" and SIGN_FACT is None:
        return (
            "the combination limit's sign convention is not recorded yet "
            "(probe (a), probes/combo_price_sign.py)"
        )
    return None
