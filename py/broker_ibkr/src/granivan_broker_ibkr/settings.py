"""ibkr-read's configuration (Step 1b0 items 2, 5 and 9; G3, G12, G41).

Every key is required and none has a default (G12). ``profile`` and ``binding`` must agree
with the process name (``load_settings``; G41).

- ``gateway``: where the gateway's API listens on the paper stack's private network
  (``ibgw-paper``; deploy/compose.paper.yml) and how long one connect may take.
- ``client_ids``: one pinned clientId per role (item 2; §6.4.1). ``read`` is this
  service's, ``orders`` ibkr-orders-paper's (Step 1b2), ``health`` the deploy check's (it is
  never an order clientId), and ``master`` the gateway's master API client id (IBC
  ``OverrideTwsMasterClientID``), so that the reconciler (Step 1e2) sees the orders of every
  clientId. read, orders and health are pairwise distinct; the master is neither the read
  nor the health clientId. clientId 0 is excluded: IBKR binds manual orders to it.
  On paper the master **is** the orders clientId (the owner's ruling of 2026-12-22 on Step
  1e: "Yes, on paper"): ibkr-orders, the Executor's only broker service, is the gateway's
  master API client, so its reads of the open and completed orders and the executions
  show every clientId's orders, not only its own, and the reconciler sees an order it did
  not place. A paper configuration whose master differs is refused. ibkr-read's file sets
  the gateway's master (``deploy.py``), ibkr-orders' file its own clientId; Step 1i writes
  the same ``client_ids`` into both. A live binding is not ruled on yet (Phase 5).
- ``daily_restart``: the gateway's daily restart (MH-10; IBC ``AutoRestartTime``), as a
  time in the gateway's time zone, America/New_York, plus the planned-outage window around
  it (item 5). The time is configuration, never a local clock (G3); Step 1g0 adds the check
  that it lies outside every entry and exit window of the session table.

- ``account_ref``: what ibkr-read answers as ``account_ref``: the paper account's alias
  (the ``account`` table's alias, the shape that table allows), never its number. The
  start refuses an alias that holds the account id.

The paper account id is not configuration: it is the secret file
``ibkr-account-id-<binding>`` (granivan_core.broker_services; §3.3 keeps the account
number in one zone), read after the check with ``read_start_secret``. The gateway's login
is ibgw-paper's alone (a compose secret); this service never holds it.

No configuration file is committed: Step 1i writes the paper stack's files.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from granivan_core.settings import ConfigSection, GranivanSettings

_HOST = r"^[A-Za-z0-9.:-]{1,253}$"
_CLIENT_ID = Field(ge=1, le=999)


class Listen(ConfigSection):
    host: Annotated[str, Field(pattern=_HOST)]
    port: Annotated[int, Field(ge=1, le=65535)]


class Gateway(ConfigSection):
    host: Annotated[str, Field(pattern=_HOST)]
    port: Annotated[int, Field(ge=1, le=65535)]
    # One connect, the API handshake included; the health check has its own deadline.
    connect_timeout_ms: Annotated[int, Field(ge=100, le=30_000)]


class ClientIds(ConfigSection):
    read: Annotated[int, _CLIENT_ID]
    orders: Annotated[int, _CLIENT_ID]
    health: Annotated[int, _CLIENT_ID]
    master: Annotated[int, _CLIENT_ID]


class DailyRestart(ConfigSection):
    # HH:MM, 24-hour, America/New_York (the gateway's TIME_ZONE in deploy/compose.paper.yml).
    time_et: Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    # The planned outage: from this many minutes before the restart to this many after it.
    window_before_minutes: Annotated[int, Field(ge=1, le=60)]
    window_after_minutes: Annotated[int, Field(ge=1, le=120)]


class IbkrReadSettings(GranivanSettings):
    profile: Literal["dev", "paper", "live"]
    binding: Literal["paper", "live"]
    listen: Listen
    gateway: Gateway
    account_ref: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,31}$")]
    client_ids: ClientIds
    daily_restart: DailyRestart
    # The deadline of one tool call, every request of it included (item 6).
    read_deadline_ms: Annotated[int, Field(ge=100, le=30_000)]
    # The deadline of the health check's reqCurrentTime (item 4).
    health_deadline_ms: Annotated[int, Field(ge=100, le=30_000)]
    log_level: Literal["debug", "info", "warn", "error"]

    def cross_key_problem(self) -> tuple[str, str] | None:
        ids = self.client_ids
        roles = {"read": ids.read, "orders": ids.orders, "health": ids.health}
        if len(set(roles.values())) != len(roles):
            return (
                "client_ids",
                "client_ids.read, client_ids.orders and client_ids.health must differ",
            )
        if ids.master in (ids.read, ids.health):
            return (
                "client_ids.master",
                "client_ids.master must differ from client_ids.read and client_ids.health",
            )
        if self.binding == "paper" and ids.master != ids.orders:
            return (
                "client_ids.master",
                "on paper, client_ids.master must be client_ids.orders: ibkr-orders is the "
                "gateway's master API client",
            )
        return None


class IbkrOrdersSettings(IbkrReadSettings):
    """ibkr-orders' configuration (Step 1b2): ibkr-read's keys, read the same way, plus two.

    ibkr-orders connects with ``client_ids.orders`` (§6.4.1: one fixed clientId per binding,
    so its orders stay modifiable across restarts) and serves its reads under
    ``read_deadline_ms``. ``daily_restart`` is the same window: every send in it is refused
    with GATEWAY_RESTART_WINDOW before anything reaches the gateway (item 6).

    - ``write_deadline_ms``: one write's deadline, from the request to the read that states
      its status (item 5). A write that misses it answers BROKER_CALL_FAILED, the outcome
      not known, and is never sent again (G7).
    - ``client_first_line_ms``: how long a new connection has to send its initialize with
      the client token (item 2); a silent connection is closed, so it cannot hold the one
      client slot.

    The client token is not configuration: it is the secret file
    ``ibkr-orders-client-token-<binding>`` (granivan_core.broker_services).
    """

    write_deadline_ms: Annotated[int, Field(ge=500, le=30_000)]
    client_first_line_ms: Annotated[int, Field(ge=100, le=30_000)]
