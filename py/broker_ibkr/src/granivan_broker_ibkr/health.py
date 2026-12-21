"""The IB Gateway health check (Step 1b0 item 4; Step 5a item 6).

``check`` takes an open ib_async connection and answers one of four states:

- ``healthy``: the API is up, ``reqCurrentTime`` answered within the deadline, and the
  gateway manages exactly one account, the configured paper account;
- ``not_started``: no gateway answered the TCP connect at all (refused, or the connect
  never completed). ``classify_connect_failure`` says this apart from the next;
- ``unhealthy``: TCP was established but the API did not come up, or ``reqCurrentTime``
  did not answer in time (the gateway is up but not serving: logging in, restarting,
  waiting for a second factor);
- ``wrong_account``: the gateway opens another account, or more than one (G41).

Each refuses the start of every service that depends on the gateway: ibkr-read and
ibkr-orders (Step 1b2) run it at start and on every reconnect. ``refusal`` names the
code: GATEWAY_NOT_STARTED, GATEWAY_UNHEALTHY or BINDING_MISMATCH. ``reason`` is a fixed
word; no value the gateway sent (an account id, a time) is ever put in it.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Final, Literal

from ib_async import IB, RequestError

from granivan_core.errors import ErrorCodeLiteral, GranivanError

type HealthState = Literal["healthy", "not_started", "unhealthy", "wrong_account"]

_CODES: Final[dict[HealthState, ErrorCodeLiteral]] = {
    "not_started": "GATEWAY_NOT_STARTED",
    "unhealthy": "GATEWAY_UNHEALTHY",
    "wrong_account": "BINDING_MISMATCH",
}
_DETAIL: Final[dict[HealthState, str]] = {
    "not_started": "IB Gateway did not answer the TCP connect",
    "unhealthy": "IB Gateway is up but its API is not serving",
    "wrong_account": "IB Gateway opens an account other than the configured paper account",
}


@dataclass(frozen=True)
class Health:
    state: HealthState
    reason: str

    @property
    def healthy(self) -> bool:
        return self.state == "healthy"

    def refusal(self) -> GranivanError:
        if self.state == "healthy":
            raise ValueError("a healthy gateway is not a refusal")
        return GranivanError(_CODES[self.state], f"{_DETAIL[self.state]} ({self.reason})")


HEALTHY: Final = Health("healthy", "ok")


def classify_connect_failure(*, tcp_established: bool, reason: str) -> Health:
    """A connect that failed: "not started" if TCP never came up, else "unhealthy"."""
    return Health("unhealthy" if tcp_established else "not_started", reason)


async def check(ib: IB, *, expected_account: str, deadline_s: float) -> Health:
    """The health of the open connection ``ib``."""
    if not ib.isConnected():
        return Health("unhealthy", "api_not_ready")
    try:
        await asyncio.wait_for(ib.reqCurrentTimeAsync(), deadline_s)
    except TimeoutError:
        return Health("unhealthy", "current_time_timeout")
    except (RequestError, ConnectionError, OSError, ValueError, RuntimeError):
        return Health("unhealthy", "current_time_failed")
    if not ib.isConnected():
        return Health("unhealthy", "api_not_ready")
    if ib.managedAccounts() != [expected_account]:
        return Health("wrong_account", "managed_accounts")
    return HEALTHY
