"""What Step 1b2's two order probes share: one SPY put vertical, built by ibkr-orders' own
BAG builder (``granivan_broker_ibkr.bag.build_bag``), placed once, read back, cancelled and
confirmed cancelled by a read. Run by hand only, never by CI (G49); ``_common`` holds the
rest (the CI refusal, the paper start, the health check, safe output).

Safety, in order:

- ``--place-paper-orders`` must be passed, or the probe stops before it connects;
- the account id must look like a paper id (begins with ``D``), as Step 1b0's order probe
  asks;
- IBKR's own clock (``reqCurrentTime``, never the machine's) must be outside the regular
  session in New York (a weekday 09:25 to 16:05, and every minute of a weekday when the
  probe cannot tell a holiday is refused too, so the window errs closed). Every order is
  sent with ``outsideRth`` false, so it cannot fill before the session opens; the probe
  cancels it within seconds;
- the strikes are at least 5 USD apart and the prices sit at the far edge of what the
  spread can be worth: a credit asked of the width less 0.05, a debit offered of 0.05. A
  near-the-money spread is worth neither;
- one lot; each order is cancelled from the clientId that placed it, and the probe reads
  the open and completed orders until IBKR lists it cancelled. If it does not, it says so
  in capitals: cancel it by hand.

Run with ibkr-orders-paper stopped. The probe uses a clientId of its own, never the orders
clientId. It prints the orders it built and what IBKR echoed (action, the limit's sign and
value, which are the probe's own numbers, legs, time in force, status, IBKR's message
codes), never an IBKR price.
"""

from __future__ import annotations

import asyncio
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, time
from typing import Final
from zoneinfo import ZoneInfo

from _common import Output, Paper, connect, paper, probe_client_id, stop
from ib_async import IB, Contract, Option, Trade

from granivan_broker_ibkr import bag
from granivan_broker_ibkr.contracts import contract_from_ib
from granivan_broker_ibkr.numbers import to_dec
from granivan_core.decimals import Dec

NEW_YORK: Final = ZoneInfo("America/New_York")
SESSION_GUARD: Final = (time(9, 25), time(16, 5))
MIN_WIDTH: Final = Dec.parse("5")
EDGE: Final = Dec.parse("0.05")
WAIT_S: Final = 10
OPEN_STATES: Final = frozenset({"PendingSubmit", "PreSubmitted", "Submitted"})
CANCELLED_STATES: Final = frozenset({"Cancelled", "ApiCancelled"})


def session_problem(ibkr_now: datetime) -> str | None:
    """Why the probe may not place an order at IBKR's ``ibkr_now``; None when it may."""
    local = ibkr_now.astimezone(NEW_YORK)
    if local.weekday() >= 5:
        return None
    if SESSION_GUARD[0] <= local.time() <= SESSION_GUARD[1]:
        return "IBKR's clock is inside New York's regular session: run the probe after 16:05"
    return None


def limits_for(short_strike: Dec, long_strike: Dec) -> tuple[Dec, Dec]:
    """The credit (width less 0.05) and the debit (0.05) that cannot fill on this spread."""
    width = short_strike.minus(long_strike).abs()
    if width.compare(MIN_WIDTH) < 0:
        stop("the strikes must be at least 5 USD apart")
    return width.minus(EDGE), EDGE


@dataclass(frozen=True, slots=True)
class Vertical:
    short: dict[str, object]
    long: dict[str, object]
    credit: Dec
    debit: Dec


def _leg(contract: dict[str, object], side: str, intent: str) -> dict[str, object]:
    return {"contract": contract, "side": side, "ratio": 1, "position_intent": intent}


def credit_open(v: Vertical, ref: str, tif: str) -> dict[str, object]:
    """Sell the higher put, buy the lower one: a credit, opening."""
    return _request(
        ref, [_leg(v.short, "SELL", "OPEN"), _leg(v.long, "BUY", "OPEN")], v.credit, "CREDIT", tif
    )


def debit_close(v: Vertical, ref: str, tif: str) -> dict[str, object]:
    """Buy the higher put back, sell the lower one: a debit, closing."""
    return _request(
        ref, [_leg(v.short, "BUY", "CLOSE"), _leg(v.long, "SELL", "CLOSE")], v.debit, "DEBIT", tif
    )


def _request(
    ref: str, legs: list[dict[str, object]], limit: Dec, effect: str, tif: str
) -> dict[str, object]:
    return {
        "account_ref": "probe",
        "client_order_id": ref,
        "order_type": "LIMIT",
        "legs": legs,
        "quantity": "1",
        "net_limit": {"currency": "USD", "price": limit.to_fixed(2)},
        "price_effect": effect,
        "time_in_force": tif,
    }


async def _until(predicate: Callable[[], bool], seconds: int) -> bool:
    for _ in range(seconds * 10):
        if predicate():
            return True
        await asyncio.sleep(0.1)
    return predicate()


async def _option(ib: IB, expiry: str, strike: Dec) -> dict[str, object]:
    # Every SPY put of the expiry, then the one whose strike reads as the same decimal: no
    # float strike is ever built (G1).
    asked = Option("SPY", expiry, right="P", exchange="SMART", currency="USD")
    asked.tradingClass = "SPY"
    found = [
        d.contract
        for d in await ib.reqContractDetailsAsync(asked)
        if d.contract is not None and to_dec(d.contract.strike).compare(strike) == 0
    ]
    if len(found) != 1:
        stop(f"IBKR did not name exactly one SPY put at {strike.to_fixed(2)} on {expiry}")
    return contract_from_ib(found[0]).to_canonical()


@dataclass(frozen=True, slots=True)
class Session:
    paper: Paper
    out: Output
    ib: IB


async def open_session(secrets_dir: str, config: str, client_id: int, *, title: str) -> Session:
    p = paper(secrets_dir, config)
    if not p.account.startswith("D"):
        stop("the configured account id does not begin with D: not taken for a paper account")
    cid = probe_client_id(p, client_id)
    ib = await connect(p, cid, readonly=False)
    now = await ib.reqCurrentTimeAsync()
    problem = session_problem(now if now.tzinfo else now.replace(tzinfo=UTC))
    if problem is not None:
        ib.disconnect()
        stop(problem)
    out = Output(p.account)
    out.say(f"probe {title}: clientId {cid}, IBKR's clock outside the regular session")
    return Session(p, out, ib)


async def vertical(s: Session, expiry: str, short_strike: str, long_strike: str) -> Vertical:
    hi, lo = Dec.parse(short_strike), Dec.parse(long_strike)
    if hi.compare(lo) <= 0:
        stop("the short (sold) put's strike must be above the long one's")
    credit, debit = limits_for(hi, lo)
    return Vertical(
        short=await _option(s.ib, expiry, hi),
        long=await _option(s.ib, expiry, lo),
        credit=credit,
        debit=debit,
    )


def new_ref(case: str) -> str:
    return f"granivan-probe-{case}-{secrets.token_hex(3)}"


def _legs_text(c: Contract) -> str:
    return ", ".join(f"{leg.action} {leg.ratio} (openClose {leg.openClose})" for leg in c.comboLegs)


async def place_read_cancel(
    s: Session, label: str, request: dict[str, object], form: bag.PriceForm
) -> bool:
    """Build, place once, read the echo, cancel, confirm by a read. True when confirmed."""
    out, ib = s.out, s.ib
    b = bag.build_bag(request, account=s.paper.account, form=form)
    ref = str(request["client_order_id"])
    out.say(
        f"[{label}] built ({form}): {b.order.action} {b.order.totalQuantity} BAG at limit "
        f"{b.order.lmtPrice}, tif {b.order.tif}, legs {_legs_text(b.contract)}"
    )
    trade: Trade = ib.placeOrder(b.contract, b.order)  # once; never sent again (G7)
    await _until(lambda: trade.orderStatus.status not in ("", "PendingSubmit"), WAIT_S)
    codes = sorted({e.errorCode for e in trade.log if e.errorCode})
    out.say(f"[{label}] status after {WAIT_S} s: {trade.orderStatus.status}; IBKR codes {codes}")
    echoed = [t for t in await ib.reqAllOpenOrdersAsync() if t.order.orderRef == ref]
    if echoed:
        o, c = echoed[0].order, echoed[0].contract
        out.say(
            f"[{label}] IBKR echoed: {o.action} {o.totalQuantity} at limit {o.lmtPrice} "
            f"(sign {_sign(o.lmtPrice)}), tif {o.tif}, "
            f"legs {_legs_text(c)}, status {echoed[0].orderStatus.status}"
        )
    else:
        out.say(f"[{label}] IBKR's open orders do not list it (refused or already final)")
    if trade.orderStatus.status in OPEN_STATES:
        ib.cancelOrder(trade.order)
    confirmed = await _confirm_cancelled(ib, ref)
    out.say(f"[{label}] confirmed not working by a read: {'yes' if confirmed else 'no'}")
    if not confirmed:
        out.say(f"THE PROBE ORDER MAY STILL BE OPEN: CANCEL IT BY HAND (orderRef {ref})")
    return confirmed


def _sign(limit: object) -> str:
    try:
        return {-1: "negative", 0: "zero", 1: "positive"}[to_dec(limit).sign()]
    except ValueError:
        return "not a number IBKR stated"


async def _confirm_cancelled(ib: IB, ref: str) -> bool:
    for _ in range(WAIT_S):
        still = [t for t in await ib.reqAllOpenOrdersAsync() if t.order.orderRef == ref]
        if not still or all(t.orderStatus.status in CANCELLED_STATES for t in still):
            done = [t for t in await ib.reqCompletedOrdersAsync(True) if t.order.orderRef == ref]
            if not still and (not done or done[0].orderStatus.status in CANCELLED_STATES):
                return True
        await asyncio.sleep(1)
    return False
