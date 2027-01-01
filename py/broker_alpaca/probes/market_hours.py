"""Probe, Step 1b item 1: what Alpaca's market calendar answers for one date.

``uv run python py/broker_alpaca/probes/market_hours.py --date YYYY-MM-DD [--secrets DIR]``

Reads GET /v3/calendar/XNYS for the date (the endpoint alpaca-read serves market hours
from) and prints the answer's keys, the day's field names and how its times are written
(the offset form), then alpaca-read's own answer for the date: open and close in UTC.
Market hours are public; they still carry ALPACA_MSA in the service (Step 1g0 compares them
with the session table). Run it on a trading day, a weekend day and a holiday.
"""

from __future__ import annotations

from typing import cast

from _common import arguments, paper_service, shape

from granivan_broker_alpaca.endpoints import MARKET_HOURS_MARKET
from granivan_broker_alpaca.rest import PAPER_TRADING_BASE_URL, AlpacaRest
from granivan_core.generated.broker_get_market_hours_input import GetMarketHoursInput


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--date", required=True)
    args = parser.parse_args()
    service, session, pair = paper_service(args.secrets)
    rest = AlpacaRest(
        base_url=PAPER_TRADING_BASE_URL,
        api_version="v3",
        key_id=pair.key_id,
        secret_key=pair.secret_key,
        session=session,
    )
    with session.call(deadline_ms=10_000, max_requests=1):
        body = cast(
            dict[str, object],
            rest.get_json(
                f"/calendar/{MARKET_HOURS_MARKET}", {"start": args.date, "end": args.date}
            ),
        )
    print(f"probe market_hours: {MARKET_HOURS_MARKET} {args.date}")
    print(f"answer keys: {sorted((k, shape(v)) for k, v in body.items())}")
    market = body.get("market")
    if isinstance(market, dict):
        print(f"market: {sorted(cast(dict[str, object], market).items())}")
    days = cast(list[dict[str, object]], body.get("calendar") or [])
    print(f"days answered: {len(days)}")
    for day in days:
        print(f"  day keys: {sorted(day)}")
        print(
            f"  core_start written as: {day.get('core_start')!s}; core_end: {day.get('core_end')!s}"
        )
    answer = service.handlers()["get_market_hours"](GetMarketHoursInput(date=args.date))
    print(f"alpaca-read answers: {answer}")


if __name__ == "__main__":
    main()
