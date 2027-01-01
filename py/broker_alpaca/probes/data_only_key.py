"""Probe (c), Step 1b items 7 and 8: what the free data account's key pair may do, and the
shape of its account number (MK-29).

``uv run python py/broker_alpaca/probes/data_only_key.py [--secrets DIR]``

Reads the account the keys open, once, on the paper host (GET /v2/account; never an order,
position or activity endpoint, and never a write). Prints the account's trading flags and
status, which keys the answer carries, and the account number's shape only: its length,
its characters as classes (A a letter, 9 a digit) and whether it starts with "PA". The
number itself is never printed. Whether Alpaca issues a key that can read market data and
cannot trade is a question for the dashboard and the documentation (AL-32): note beside
this output what the dashboard offers when the key is made.
"""

from __future__ import annotations

from typing import cast

from _common import arguments, mask, paper_service, shape

from granivan_broker_alpaca.rest import PAPER_TRADING_BASE_URL, AlpacaRest

FLAGS = (
    "status",
    "crypto_status",
    "trading_blocked",
    "transfers_blocked",
    "account_blocked",
    "trade_suspended_by_user",
    "shorting_enabled",
    "pattern_day_trader",
    "options_approved_level",
    "options_trading_level",
    "currency",
)


def main() -> None:
    args = arguments(__doc__ or "").parse_args()
    _service, session, pair = paper_service(args.secrets)
    rest = AlpacaRest(
        base_url=PAPER_TRADING_BASE_URL,
        api_version="v2",
        key_id=pair.key_id,
        secret_key=pair.secret_key,
        session=session,
    )
    with session.call(deadline_ms=10_000, max_requests=1):
        account = cast(dict[str, object], rest.get_json("/account", {}))
    print("probe data_only_key: the paper host accepted the key pair (a paper account)")
    print(f"answer keys: {sorted((k, shape(v)) for k, v in account.items())}")
    for flag in FLAGS:
        if flag in account:
            print(f"  {flag}: {account[flag]!s}")
    number = account.get("account_number")
    if isinstance(number, str):
        pa = number.startswith("PA")
        print(f"account_number shape: length {len(number)}, classes {mask(number)}")
        print(f"  starts with PA: {pa}")
    else:
        print(f"account_number: {shape(number)}")


if __name__ == "__main__":
    main()
