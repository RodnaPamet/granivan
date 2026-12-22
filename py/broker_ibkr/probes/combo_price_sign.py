"""Probe (a): the sign convention of a BAG's net limit (Step 1b2 item 8; IB-12, IB-13).

``uv run python py/broker_ibkr/probes/combo_price_sign.py --place-paper-orders
--expiry YYYYMMDD --short-strike 600 --long-strike 595 [--client-id 93] [--secrets DIR]
[--config FILE]``

Places FOUR one-lot paper orders, one at a time, each cancelled and confirmed cancelled
by a read before the next: a credit opening and a debit closing of one SPY put vertical
(sell the higher put, buy the lower), each in both of the builder's price forms
(``granivan_broker_ibkr.bag.PRICE_FORMS``):

- ``SELL_POSITIVE``: a credit is a SELL of the combination, every leg reversed, at a
  positive limit; a debit is a BUY of the legs as asked at a positive limit;
- ``BUY_NEGATIVE``: always a BUY of the legs as asked; a credit is a negative limit.

For each it prints what was built and what IBKR accepted and echoed (action, the limit
and its sign, legs, status, IBKR's message codes). The owner reads the output into a
fact file (``node scripts/roadmap/build-facts.mjs --next IB``): which form IBKR accepts
for each case and whether its echo states the same order. ibkr-orders refuses to start
on paper until ``bag.SIGN_FACT`` names that file and ``bag.PRICE_FORM`` is the form it
records. Pick strikes within a few dollars of SPY's price, 5 USD or more apart, and run
outside the regular session (the probe refuses inside it): ``_bag_probe`` says why
nothing can fill.
"""

from __future__ import annotations

import asyncio
from typing import Final

from _bag_probe import (
    credit_open,
    debit_close,
    new_ref,
    open_session,
    place_read_cancel,
    vertical,
)
from _common import arguments, stop

from granivan_broker_ibkr import bag

PROBE: Final = "combo_price_sign"


async def run(
    secrets_dir: str, config: str, client_id: int, expiry: str, short: str, long: str
) -> None:
    s = await open_session(secrets_dir, config, client_id, title=PROBE)
    try:
        v = await vertical(s, expiry, short, long)
        confirmed: list[bool] = []
        for form in bag.PRICE_FORMS:
            for case, make in (("credit-open", credit_open), ("debit-close", debit_close)):
                request = make(v, new_ref(case), "DAY")
                confirmed.append(await place_read_cancel(s, f"{case} {form}", request, form))
        s.out.say(f"every probe order confirmed not working: {'yes' if all(confirmed) else 'NO'}")
    finally:
        s.ib.disconnect()


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=93)
    parser.add_argument("--expiry", required=True, help="YYYYMMDD, an SPY expiry")
    parser.add_argument("--short-strike", required=True, help="the put sold to open")
    parser.add_argument("--long-strike", required=True, help="the put bought to open")
    parser.add_argument("--place-paper-orders", action="store_true")
    args = parser.parse_args()
    if not args.place_paper_orders:
        stop("this probe places four paper orders and cancels each: pass --place-paper-orders")
    asyncio.run(
        run(
            args.secrets,
            args.config,
            args.client_id,
            args.expiry,
            args.short_strike,
            args.long_strike,
        )
    )


if __name__ == "__main__":
    main()
