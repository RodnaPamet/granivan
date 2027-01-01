"""Probe (b), Step 1b item 7: which fields the free plan's SPY option chain carries.

``uv run python py/broker_alpaca/probes/chain_fields.py --expiry YYYY-MM-DD [--secrets DIR]``

Reads one SPY chain (feed ``indicative``) for the expiry given, through alpaca-read, and
prints, per field (bid, ask, sizes, the quote time, delta, the other greeks, implied
volatility, the latest trade), how many entries carry it, and the precision of the event
times. No quote value is printed (ALPACA_MSA, G19). If delta is absent, Step 1c stops and
asks the owner how the skeleton selects. Paste the output into the fact file.
"""

from __future__ import annotations

from collections import Counter
from typing import cast

from _common import arguments, fraction_digits, paper_service, shape

from granivan_broker_alpaca.contract_specs import CONTRACT_SPECS
from granivan_broker_alpaca.rest import DATA_BASE_URL, AlpacaRest
from granivan_broker_alpaca.service import ALPACA_OPTION_FEED, CHAIN_PAGE_LIMIT
from granivan_core.generated.broker_get_option_chain_input import GetOptionChainInput


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--expiry", required=True)
    args = parser.parse_args()
    service, session, pair = paper_service(args.secrets)
    spec = CONTRACT_SPECS["SPY"]
    rest = AlpacaRest(
        base_url=DATA_BASE_URL,
        api_version="v1beta1",
        key_id=pair.key_id,
        secret_key=pair.secret_key,
        session=session,
    )
    params = {
        "feed": ALPACA_OPTION_FEED,
        "expiration_date": args.expiry,
        "root_symbol": spec.root,
        "limit": str(CHAIN_PAGE_LIMIT),
    }
    with session.call(deadline_ms=10_000, max_requests=1):
        page = cast(dict[str, object], rest.get_json("/options/snapshots/SPY", params))
    snapshots = cast(dict[str, dict[str, object]], page.get("snapshots") or {})
    present: Counter[str] = Counter()
    nonzero: Counter[str] = Counter()
    precision: Counter[str] = Counter()
    for snap in snapshots.values():
        for key, value in snap.items():
            present[key] += 1
            if isinstance(value, dict):
                for sub, v in cast(dict[str, object], value).items():
                    present[f"{key}.{sub}:{shape(v)}"] += 1
                    if shape(v) == "number" and str(v).strip("0.-") != "":
                        nonzero[f"{key}.{sub}"] += 1
                    if sub == "t" and isinstance(v, str):
                        precision[f"{key}.t fraction digits {fraction_digits(v)}"] += 1
            else:
                present[f"{key}:{shape(value)}"] += 1
    print(f"probe chain_fields: SPY expiry {args.expiry}, feed {ALPACA_OPTION_FEED}")
    more = page.get("next_page_token") is not None
    print(f"entries on the first page: {len(snapshots)}; next_page_token present: {more}")
    print(f"top-level keys: {sorted(page)}")
    for key in sorted(present):
        print(f"  {key}: present in {present[key]}")
    for key in sorted(nonzero):
        print(f"  {key}: non-zero in {nonzero[key]}")
    for key in sorted(precision):
        print(f"  {key}: {precision[key]}")
    chain = service.handlers()["get_option_chain"]
    answer = cast(
        dict[str, object], chain(GetOptionChainInput(underlying="SPY", expiry=args.expiry))
    )
    entries = cast(list[dict[str, object]], answer["entries"])
    with_delta = sum(1 for e in entries if e["delta"] is not None)
    with_quote = sum(1 for e in entries if e["bid"] is not None or e["ask"] is not None)
    print(f"through alpaca-read: {len(entries)} entries, {with_quote} with a bid or an ask,")
    print(f"  {with_delta} with delta")
    tags = {
        tuple(str(e[k]) for k in ("feed", "licence", "quality", "plumbing_only")) for e in entries
    }
    print(f"tags: {sorted(tags)}")


if __name__ == "__main__":
    main()
