"""Probe: does the paper username get live market data, or delayed or frozen (Step 1b0
item 3; Step 5a item 5; IB-21 to IB-23)?

``uv run python py/broker_ibkr/probes/market_data_type.py [--client-id 93]
[--secrets DIR] [--config FILE]``

Connects read-only on the probe's own clientId, asks for live data (reqMarketDataType 1),
as ibkr-read does, and takes one snapshot of SPY and of one SPY call (the nearest
expiration on SMART, the middle strike of its chain). For each it prints the market data
type IBKR served (1 live, 2 frozen, 3 delayed, 4 delayed frozen), the feed and quality
ibkr-read would give the quote (a delayed or frozen quote is refused as stale, never
accepted), whether a bid and an ask were present (yes or no, never the price: IBKR data
stays local, D39), and every error code IBKR sent (354 and 10089 to 10197 say the
username has no subscription). Run it during regular trading hours, with the live
username's subscription shared to paper as IB-22 and IB-23 describe, and once without, if
the owner wants both answers. Paste the output into the fact file.
"""

from __future__ import annotations

import asyncio
from typing import Final

from _common import Output, arguments, connect, paper, probe_client_id
from ib_async import Contract, Option, RequestError, Stock, Ticker

from granivan_broker_ibkr.numbers import tick_price
from granivan_broker_ibkr.service import LIVE_DATA, LIVE_FEED, NO_LIVE_DATA_CODES, STALE_FEEDS

PROBE: Final = "market_data_type"


def verdict(ticker: Ticker | None, error_code: int | None) -> str:
    """The feed and quality ibkr-read gives this snapshot (service._quote_record)."""
    if error_code is not None:
        return f"{LIVE_FEED} stale" if error_code in NO_LIVE_DATA_CODES else "a failed read"
    if ticker is None or ticker.marketDataType is None:
        return "a failed read"
    stale = STALE_FEEDS.get(int(ticker.marketDataType))
    if stale is not None:
        return f"{stale} stale (refused)"
    if int(ticker.marketDataType) != LIVE_DATA:
        return "a failed read"
    both = tick_price(ticker.bid) is not None and tick_price(ticker.ask) is not None
    return f"{LIVE_FEED} {'ok' if both else 'unavailable'}"


async def run(secrets_dir: str, config: str, client_id: int) -> None:
    p = paper(secrets_dir, config)
    out = Output(p.account)
    ib = await connect(p, probe_client_id(p, client_id))
    errors: list[tuple[int, int, str]] = []

    def on_error(req_id: int, code: int, message: str, _contract: object = None) -> None:
        errors.append((req_id, code, message))

    ib.errorEvent += on_error
    ib.reqMarketDataType(LIVE_DATA)
    out.say(f"probe {PROBE}: asked for market data type {LIVE_DATA} (live)")
    stock = Stock("SPY", "SMART", "USD")
    (stock_details,) = await ib.reqContractDetailsAsync(stock)
    chains = await ib.reqSecDefOptParamsAsync(
        "SPY", "", "STK", stock_details.contract.conId if stock_details.contract else 0
    )
    smart = [c for c in chains if c.exchange == "SMART" and c.tradingClass == "SPY"]
    contracts: list[tuple[str, Contract]] = [("SPY stock", stock)]
    if smart and smart[0].expirations and smart[0].strikes:
        expiry = sorted(smart[0].expirations)[0]
        strikes = sorted(smart[0].strikes)
        option = Option(
            "SPY",
            expiry,
            strikes[len(strikes) // 2],
            "C",
            "SMART",
            tradingClass="SPY",
            currency="USD",
        )
        contracts.append((f"SPY call, expiry {expiry}, middle strike of {len(strikes)}", option))
    else:
        out.say("no SMART SPY option chain was returned: only the stock is probed")
    for label, contract in contracts:
        errors.clear()
        ticker: Ticker | None = None
        code: int | None = None
        try:
            (ticker,) = await asyncio.wait_for(ib.reqTickersAsync(contract), 15)
        except RequestError as e:
            code = e.code
        except TimeoutError:
            out.say(f"{label}: no snapshot within 15 s")
        data_type = (
            None if ticker is None or ticker.marketDataType is None else int(ticker.marketDataType)
        )
        out.say(f"{label}: market data type served {data_type}")
        if ticker is not None:
            bid = "no" if tick_price(ticker.bid) is None else "yes"
            ask = "no" if tick_price(ticker.ask) is None else "yes"
            out.say(f"{label}: bid present {bid}, ask present {ask}")
        out.say(f"{label}: ibkr-read's record would be {verdict(ticker, code)}")
        for _req, err_code, message in errors:
            out.say(f"{label}: error {err_code}: {message}")
    ib.disconnect()


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=93)
    args = parser.parse_args()
    asyncio.run(run(args.secrets, args.config, args.client_id))


if __name__ == "__main__":
    main()
