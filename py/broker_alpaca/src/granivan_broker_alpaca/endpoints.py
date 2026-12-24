"""Every request alpaca-read may send: two hosts, five GET endpoints (Step 1b; G29, §14).

This table is the service's whole reach. ``GuardedSession`` (http.py) refuses any request
that is not a GET to one of these paths on one of these hosts, before a byte is sent, so no
order, position, account-history or activity endpoint is reachable from the service, and
no live host is (G41). Since OD-98 the key pair is a free data account's, and whether
Alpaca offers a key that reads but cannot trade is unverified (§14, AL-32): this table and
the guard over it (tests/py/test_alpaca_read_reaches_only_market_data_and_the_account.py)
are what bound a trading-capable key.

- ``data.alpaca.markets``: the option chain, the latest option quotes and the latest
  stock quotes (AL-25: the free plan's options feed is ``indicative``, its equity feed
  ``iex``).
- ``paper-api.alpaca.markets``: the account the keys open, read once at start (item 3:
  a paper host answers only paper keys, AL-30), and the market calendar
  (``/v3/calendar/{market}``, the market-hours read; its fact is AL-34).

``ALLOWED_HOSTS`` is the block of ``alpaca-read-paper`` in deploy/egress/venue.yaml;
tests/test_egress.py holds the two equal.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal

DATA_HOST: Final = "data.alpaca.markets"
PAPER_TRADING_HOST: Final = "paper-api.alpaca.markets"
ALLOWED_HOSTS: Final[tuple[str, ...]] = (DATA_HOST, PAPER_TRADING_HOST)
HTTPS_PORT: Final = 443

# The market whose calendar states today's hours: the New York Stock Exchange's regular
# session, which Alpaca's legacy /v2/calendar also states (AL-34). Step 1g0 compares it
# with the session table.
MARKET_HOURS_MARKET: Final = "XNYS"

EndpointName = Literal[
    "option_chain",
    "option_latest_quotes",
    "stock_latest_quotes",
    "market_calendar",
    "account",
]


@dataclass(frozen=True)
class Endpoint:
    name: EndpointName
    method: Literal["GET"]
    host: str
    path: re.Pattern[str]


def _path(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.ASCII)


ENDPOINTS: Final[tuple[Endpoint, ...]] = (
    Endpoint(
        "option_chain", "GET", DATA_HOST, _path(r"/v1beta1/options/snapshots/[A-Z0-9.]{1,16}")
    ),
    Endpoint("option_latest_quotes", "GET", DATA_HOST, _path(r"/v1beta1/options/quotes/latest")),
    Endpoint("stock_latest_quotes", "GET", DATA_HOST, _path(r"/v2/stocks/quotes/latest")),
    Endpoint(
        "market_calendar",
        "GET",
        PAPER_TRADING_HOST,
        _path(rf"/v3/calendar/{MARKET_HOURS_MARKET}"),
    ),
    Endpoint("account", "GET", PAPER_TRADING_HOST, _path(r"/v2/account")),
)


def endpoint_for(method: str, host: str, path: str) -> Endpoint | None:
    """The endpoint a request is for, or None: the request is refused."""
    for e in ENDPOINTS:
        if method == e.method and host == e.host and e.path.fullmatch(path) is not None:
            return e
    return None
