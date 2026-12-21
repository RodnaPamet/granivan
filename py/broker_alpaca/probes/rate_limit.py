"""Probe (a), Step 1b item 7: the market-data rate limit, and how a 429 looks (AL-21).

``uv run python py/broker_alpaca/probes/rate_limit.py [--max 260] [--secrets DIR]``

Reads the latest SPY stock quote (feed ``iex``) once per call, one call after another, up
to ``--max`` calls or the first answer that is not 200, then stops: it never sends a
request again after a 429 (G7). Prints the rate-limit headers of the first answer and of
the last, how many calls answered 200 and in how many seconds, and the status, headers
and body keys of the first refusal. No quote value is printed. Paste the output into the
fact file.
"""

from __future__ import annotations

from typing import cast

from _common import arguments, paper_service, shape
from requests import Response

from granivan_broker_alpaca.rest import DATA_BASE_URL
from granivan_broker_alpaca.service import ALPACA_STOCK_FEED
from granivan_core.clock import SYSTEM_CLOCK

RATE_HEADERS = ("X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "Retry-After")


def _headers(r: Response) -> str:
    return ", ".join(f"{h}={r.headers.get(h)}" for h in RATE_HEADERS)


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--max", type=int, default=260)
    args = parser.parse_args()
    _service, session, pair = paper_service(args.secrets)
    url = f"{DATA_BASE_URL}/v2/stocks/quotes/latest"
    auth = {"APCA-API-KEY-ID": pair.key_id, "APCA-API-SECRET-KEY": pair.secret_key}
    start = SYSTEM_CLOCK.monotonic_ns()
    ok = 0
    first: Response | None = None
    last: Response | None = None
    refused: Response | None = None
    params = {"symbols": "SPY", "feed": ALPACA_STOCK_FEED}
    for _ in range(args.max):
        # One request per call: the session refuses the same request twice inside one call
        # (a retry), not one request in each of many calls.
        with session.call(deadline_ms=10_000, max_requests=1):
            r = session.get(url, params=params, headers=auth)
        first = first or r
        last = r
        if r.status_code != 200:
            refused = r
            break
        ok += 1
    seconds = (SYSTEM_CLOCK.monotonic_ns() - start) // 1_000_000_000
    print(f"probe rate_limit: {ok} calls answered 200 in about {seconds} s (max {args.max})")
    if first is not None:
        print(f"first answer headers: {_headers(first)}")
    if last is not None:
        print(f"last answer headers: {_headers(last)}")
    if refused is None:
        print("no refusal within the run")
        return
    print(f"first refusal: status {refused.status_code}; {_headers(refused)}")
    print(f"content-type: {refused.headers.get('Content-Type')}")
    try:
        body = cast(object, refused.json())
    except ValueError:
        print("body: not JSON")
        return
    if isinstance(body, dict):
        items = cast(dict[str, object], body).items()
        print(f"body keys: {sorted((k, shape(v)) for k, v in items)}")
        print(f"body message: {cast(dict[str, object], body).get('message')!r}")


if __name__ == "__main__":
    main()
