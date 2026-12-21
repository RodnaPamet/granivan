"""Probe: an order of another clientId, seen on the master API client id (Step 1b0 item 2;
Step 5a item 4).

``uv run python py/broker_ibkr/probes/master_client_sees_orders.py --place-paper-order
[--client-id 92] [--secrets DIR] [--config FILE]``

Places ONE paper order and cancels it. Run it with ibkr-orders-paper stopped (Step 1b2),
on the paper stack only. It:

1. connects read-only on the master client id (``client_ids.master``) and on the health
   clientId (``client_ids.health``, never the master: a client that is not the master);
2. connects on the probe's own clientId (never one the configuration gives a role) and
   places a DAY limit order to buy 1 share of SPY at 1.00 USD, far below any price SPY
   trades at, so it does not fill, with an orderRef of the probe's own;
3. records whether the master connection is told of the order unasked, and whether
   reqOpenOrders on the master, reqOpenOrders on the other client and reqAllOpenOrders on
   the other client each list it, with the clientId IBKR reports for it;
4. cancels the order from the clientId that placed it and waits for IBKR to report it
   cancelled. If it does not, it says so in capitals: cancel it by hand.

Without ``--place-paper-order`` it stops before connecting. It refuses an account id that
does not begin with ``D`` (IBKR's paper account ids do, as the fake ``DU`` ids of the
cassettes assume; no fact file records it yet, pending the owner's confirmation): a
live id filed as the paper secret by mistake is never traded. Prints no price IBKR
sends, and the account as ``<paper-account>``. Paste the output into the fact file.
"""

from __future__ import annotations

import asyncio
import secrets
from collections.abc import Callable
from typing import Final

from _common import Output, arguments, connect, paper, probe_client_id, stop
from ib_async import IB, LimitOrder, Stock, Trade

PROBE: Final = "master_client_sees_orders"
LIMIT_USD: Final = 1  # far below SPY's price: the order rests and never fills
WAIT_S: Final = 10


def _listed(trades: list[Trade], ref: str) -> str:
    hits = [t for t in trades if t.order.orderRef == ref]
    if not hits:
        return "no"
    return f"yes (clientId reported {hits[0].order.clientId}, status {hits[0].orderStatus.status})"


async def _until(predicate: Callable[[], bool], seconds: int) -> bool:
    for _ in range(seconds * 10):
        if predicate():
            return True
        await asyncio.sleep(0.1)
    return predicate()


async def run(secrets_dir: str, config: str, client_id: int) -> None:
    p = paper(secrets_dir, config)
    if not p.account.startswith("D"):
        stop("the configured account id does not begin with D: not taken for a paper account")
    out = Output(p.account)
    cid = probe_client_id(p, client_id)
    ids = p.settings.client_ids
    master = await connect(p, ids.master)
    other = await connect(p, ids.health)
    placer: IB = await connect(p, cid, readonly=False)
    ref = f"granivan-probe-{secrets.token_hex(4)}"
    told: list[str] = []

    def on_open_order(trade: Trade) -> None:
        if trade.order.orderRef == ref:
            told.append(f"clientId reported {trade.order.clientId}")

    master.openOrderEvent += on_open_order
    order = LimitOrder("BUY", 1, LIMIT_USD, tif="DAY", orderRef=ref, account=p.account)
    trade = placer.placeOrder(Stock("SPY", "SMART", "USD"), order)
    resting = await _until(
        lambda: trade.orderStatus.status in ("PreSubmitted", "Submitted"), WAIT_S
    )
    await _until(lambda: bool(told), 5)
    master_list = await master.reqOpenOrdersAsync()
    other_list = await other.reqOpenOrdersAsync()
    other_all = await other.reqAllOpenOrdersAsync()
    out.say(f"probe {PROBE}: master clientId {ids.master}, other clientId {ids.health}")
    out.say(f"placing clientId {cid}")
    status = trade.orderStatus.status
    out.say(f"order resting within {WAIT_S} s: {'yes' if resting else 'no'} (status {status})")
    out.say(f"master told of the order unasked (openOrder): {'yes, ' + told[0] if told else 'no'}")
    out.say(f"master reqOpenOrders lists it: {_listed(master_list, ref)}")
    out.say(f"other client reqOpenOrders lists it: {_listed(other_list, ref)}")
    out.say(f"other client reqAllOpenOrders lists it: {_listed(other_all, ref)}")
    placer.cancelOrder(order)
    cancelled = await _until(
        lambda: trade.orderStatus.status in ("Cancelled", "ApiCancelled"), WAIT_S
    )
    status = trade.orderStatus.status
    out.say(f"cancelled within {WAIT_S} s: {'yes' if cancelled else 'no'} (status {status})")
    if not cancelled:
        out.say(f"THE PROBE ORDER IS STILL OPEN: CANCEL IT BY HAND (orderRef {ref})")
    for ib in (placer, other, master):
        ib.disconnect()


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=92)
    parser.add_argument("--place-paper-order", action="store_true")
    args = parser.parse_args()
    if not args.place_paper_order:
        stop("this probe places one paper order and cancels it: pass --place-paper-order")
    asyncio.run(run(args.secrets, args.config, args.client_id))


if __name__ == "__main__":
    main()
