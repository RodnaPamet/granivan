"""Probe: a second API client on a clientId already in use (Step 1b0 item 2; Step 5a item 4).

``uv run python py/broker_ibkr/probes/duplicate_client_id.py [--client-id 91]
[--secrets DIR] [--config FILE]``

Opens one read-only API connection to ibgw-paper on the probe's own clientId (never one
ibkr-read's configuration gives a role), checks it is healthy, then opens a second
connection on the same clientId. Prints how the second attempt ends (connected or not,
the exception type, every error code and message IBKR sends in the meantime) and whether
the first connection still answers reqCurrentTime afterwards. Sends no order and asks for
no market data. Paste the output into the fact file.
"""

from __future__ import annotations

import asyncio

from _common import CONNECT_TIMEOUT_S, Output, arguments, connect, paper, probe_client_id
from ib_async import IB, StartupFetchNONE

PROBE = "duplicate_client_id"


async def run(args_secrets: str, args_config: str, client_id: int) -> None:
    p = paper(args_secrets, args_config)
    out = Output(p.account)
    cid = probe_client_id(p, client_id)
    first = await connect(p, cid)
    errors: list[str] = []

    def on_error(req_id: int, code: int, message: str, _contract: object = None) -> None:
        errors.append(f"reqId {req_id} code {code}: {message}")

    first.errorEvent += on_error
    second = IB()
    second.errorEvent += on_error
    outcome = "connected"
    try:
        await second.connectAsync(
            p.settings.gateway.host,
            p.settings.gateway.port,
            clientId=cid,
            timeout=CONNECT_TIMEOUT_S,
            readonly=True,
            fetchFields=StartupFetchNONE,
        )
    except Exception as e:
        outcome = f"refused ({type(e).__name__}: {e})"
    second_connected = second.isConnected()
    await asyncio.sleep(2)
    try:
        await asyncio.wait_for(first.reqCurrentTimeAsync(), 5)
        first_answers = "yes"
    except Exception as e:
        first_answers = f"no ({type(e).__name__})"
    out.say(f"probe {PROBE}: clientId {cid}, gateway {p.settings.gateway.host}")
    out.say(f"second connection on the same clientId: {outcome}")
    out.say(f"second connection isConnected afterwards: {'yes' if second_connected else 'no'}")
    out.say(f"first connection still connected: {'yes' if first.isConnected() else 'no'}")
    out.say(f"first connection answers reqCurrentTime afterwards: {first_answers}")
    out.say(f"error messages seen ({len(errors)}):")
    for line in errors:
        out.say(f"  {line}")
    second.disconnect()
    first.disconnect()


def main() -> None:
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=91)
    args = parser.parse_args()
    asyncio.run(run(args.secrets, args.config, args.client_id))


if __name__ == "__main__":
    main()
