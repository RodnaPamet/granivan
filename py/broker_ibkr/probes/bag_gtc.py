"""Probe (b): is a 2-leg guaranteed BAG accepted with time in force GTC? (Step 1b2 item 8;
IB-14 does not say.)

``uv run python py/broker_ibkr/probes/bag_gtc.py --place-paper-orders --expiry YYYYMMDD
--short-strike 600 --long-strike 595 --form SELL_POSITIVE [--client-id 94]
[--secrets DIR] [--config FILE]``

Places ONE one-lot paper order: a credit opening of one SPY put vertical, built by
ibkr-orders' BAG builder with time in force GTC in the price form ``--form`` (the one
probe (a) recorded; required, so the probe never assumes it), priced so it cannot fill,
then cancelled and confirmed cancelled by a read. It prints whether IBKR accepted the
order, the time in force IBKR echoed (IBKR may accept an order and change its time in
force), and IBKR's message codes. The owner reads the output into a fact file. If GTC
is refused, Step 1g2 stops and reports; it does not invent a fallback.
"""

from __future__ import annotations

import asyncio
from typing import Final, cast

from _bag_probe import credit_open, new_ref, open_session, place_read_cancel, vertical
from _common import arguments, stop

from granivan_broker_ibkr import bag

PROBE: Final = "bag_gtc"


async def run(
    secrets_dir: str,
    config: str,
    client_id: int,
    expiry: str,
    short: str,
    long: str,
    form: bag.PriceForm,
) -> None:
    s = await open_session(secrets_dir, config, client_id, title=PROBE)
    try:
        v = await vertical(s, expiry, short, long)
        request = credit_open(v, new_ref("gtc"), "GTC")
        ok = await place_read_cancel(s, f"credit-open GTC {form}", request, form)
        s.out.say(f"the probe order confirmed not working: {'yes' if ok else 'NO'}")
    finally:
        s.ib.disconnect()


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=94)
    parser.add_argument("--expiry", required=True, help="YYYYMMDD, an SPY expiry")
    parser.add_argument("--short-strike", required=True, help="the put sold to open")
    parser.add_argument("--long-strike", required=True, help="the put bought to open")
    parser.add_argument("--form", required=True, choices=bag.PRICE_FORMS)
    parser.add_argument("--place-paper-orders", action="store_true")
    args = parser.parse_args()
    if not args.place_paper_orders:
        stop("this probe places one paper order and cancels it: pass --place-paper-orders")
    asyncio.run(
        run(
            args.secrets,
            args.config,
            args.client_id,
            args.expiry,
            args.short_strike,
            args.long_strike,
            cast(bag.PriceForm, args.form),
        )
    )


if __name__ == "__main__":
    main()
