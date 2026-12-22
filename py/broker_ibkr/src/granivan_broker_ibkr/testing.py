"""ibkr-read and ibkr-orders over a cassette, for tests (Step 1b0 item 14, Step 1b2; G49).

``replay`` builds the service exactly as ``main`` does, with a cassette's ``FakeConnection``
where the socket would be: no gateway, no network. ``Replay.call`` sends one MCP
``tools/call`` line through the server and answers the decoded result; ``Replay.problems``
lists every frame ib_async sent that the cassette did not expect (a request sent twice
among them, G7).
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final, cast

from granivan_broker_ibkr.bag import PriceForm
from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS, Cassette, FakeConnection
from granivan_broker_ibkr.gateway import GatewaySession
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.orders import IbkrOrdersService
from granivan_broker_ibkr.pacing import PacingGate
from granivan_broker_ibkr.service import IbkrReadService
from granivan_broker_ibkr.settings import DailyRestart
from granivan_core.clock import Clock, FixedClock
from granivan_core.instant import Instant
from granivan_core.mcp.server import McpServer

CASSETTES: Final = Path(__file__).resolve().parents[2] / "tests" / "cassettes"
PAPER_ACCOUNT: Final = FAKE_ACCOUNTS["@fake-paper"]
ACCOUNT_REF: Final = "paper-main"
# A replay at 10:00 New York time on a Monday, far from the 23:45 restart.
REPLAY_AT: Final = Instant.parse_rfc3339("2026-12-21T15:00:00Z", sub_micro="REFUSE")
RESTART: Final = DailyRestart(time_et="23:45", window_before_minutes=5, window_after_minutes=20)
READ_CLIENT_ID: Final = 11
ORDERS_CLIENT_ID: Final = 21
# A throwaway client token for tests (Step 1b2 item 2); never a deployed one.
TEST_CLIENT_TOKEN: Final = "test-only-client-token-0123456789abcdef"  # noqa: S105 - a test-only stand-in
# A paper configuration of ibkr-read for tests (Step 1i writes the stack's own files).
CONFIG: Final = """profile: "paper"
binding: "paper"
listen:
  host: "127.0.0.1"
  port: 7421
gateway:
  host: "ibgw-paper"
  port: 4004
  connect_timeout_ms: 500
account_ref: "paper-main"
client_ids:
  read: 11
  orders: 21
  health: 31
  master: 21
daily_restart:
  time_et: "23:45"
  window_before_minutes: 5
  window_after_minutes: 20
read_deadline_ms: 1000
health_deadline_ms: 500
log_level: "info"
"""


# ibkr-orders' paper configuration for tests: ibkr-read's keys and its own two (Step 1b2).
ORDERS_CONFIG: Final = CONFIG.replace(
    'log_level: "info"', 'write_deadline_ms: 2000\nclient_first_line_ms: 500\nlog_level: "info"'
)


def load(name: str) -> Cassette:
    return Cassette.load(CASSETTES / f"{name}.json")


@dataclass
class Replay:
    service: IbkrReadService | IbkrOrdersService
    session: GatewaySession
    server: McpServer
    connections: list[FakeConnection] = field(default_factory=lambda: [])
    started: Health | None = None
    _next_id: int = 1

    @property
    def problems(self) -> list[str]:
        return [p for c in self.connections for p in c.problems]

    @property
    def sent(self) -> list[str]:
        return [s for c in self.connections for s in c.sent]

    def call(self, tool: str, arguments: Mapping[str, object] | None = None) -> dict[str, object]:
        """The tool's structured answer; an error answer is ``{"error": {code, detail}}``."""
        self._next_id += 1
        line = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": self._next_id,
                "method": "tools/call",
                "params": {"name": tool, "arguments": arguments or {}},
            }
        ).encode()
        replies = self.server.handle_line(line)
        if len(replies) != 1:
            raise AssertionError("not one answer")
        doc = cast(dict[str, object], json.loads(replies[0]))
        if "error" in doc:
            return {"rpc_error": doc["error"]}
        result = cast(dict[str, object], doc["result"])
        structured = cast(dict[str, object], result["structuredContent"])
        if result.get("isError"):
            return {"error": structured}
        return structured

    def close(self) -> None:
        self.session.close()


def _initialize(server: McpServer) -> None:
    server.handle_line(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {"name": "tests", "version": "1"},
                },
            }
        ).encode()
    )


def _factory(
    cassettes: tuple[Cassette, ...], connections: list[FakeConnection]
) -> Callable[[], FakeConnection]:
    queue = list(cassettes)

    def factory() -> FakeConnection:
        if not queue:
            raise AssertionError("a connection the test did not give a cassette for")
        conn = FakeConnection(queue.pop(0))
        connections.append(conn)
        return conn

    return factory


def orders_replay(
    *cassettes: Cassette,
    clock: Clock | None = None,
    account_id: str = PAPER_ACCOUNT,
    read_deadline_ms: int = 1_000,
    write_deadline_ms: int = 1_000,
    pacing: PacingGate | None = None,
    price_form: PriceForm = "SELL_POSITIVE",
    start: bool = True,
) -> Replay:
    """ibkr-orders over ``cassettes`` (one per connection, in order), as main builds it."""
    the_clock = clock if clock is not None else FixedClock(REPLAY_AT)
    connections: list[FakeConnection] = []
    session = GatewaySession(
        host="ibgw-paper",
        port=4004,
        client_id=ORDERS_CLIENT_ID,
        expected_account=account_id,
        connect_timeout_ms=500,
        health_deadline_ms=500,
        connection_factory=_factory(cassettes, connections),
        readonly=False,
    )
    service = IbkrOrdersService(
        session=session,
        clock=the_clock,
        account_id=account_id,
        account_ref=ACCOUNT_REF,
        client_id=ORDERS_CLIENT_ID,
        restart=RESTART,
        read_deadline_ms=read_deadline_ms,
        write_deadline_ms=write_deadline_ms,
        pacing=pacing if pacing is not None else PacingGate(the_clock),
        price_form=price_form,
    )
    server = service.server()
    _initialize(server)
    r = Replay(service=service, session=session, server=server, connections=connections)
    if start:
        r.started = service.start()
    return r


def replay(
    *cassettes: Cassette,
    clock: Clock | None = None,
    account_id: str = PAPER_ACCOUNT,
    deadline_ms: int = 1_000,
    health_deadline_ms: int = 500,
    connect_timeout_ms: int = 500,
    pacing: PacingGate | None = None,
    start: bool = True,
) -> Replay:
    """ibkr-read over ``cassettes``: the first connection replays the first, a reconnect
    the next one, and so on."""
    the_clock = clock if clock is not None else FixedClock(REPLAY_AT)
    queue = list(cassettes)
    connections: list[FakeConnection] = []

    def factory() -> FakeConnection:
        if not queue:
            raise AssertionError("a connection the test did not give a cassette for")
        conn = FakeConnection(queue.pop(0))
        connections.append(conn)
        return conn

    session = GatewaySession(
        host="ibgw-paper",
        port=4004,
        client_id=READ_CLIENT_ID,
        expected_account=account_id,
        connect_timeout_ms=connect_timeout_ms,
        health_deadline_ms=health_deadline_ms,
        connection_factory=factory,
    )
    service = IbkrReadService(
        session=session,
        clock=the_clock,
        account_id=account_id,
        account_ref=ACCOUNT_REF,
        restart=RESTART,
        deadline_ms=deadline_ms,
        pacing=pacing if pacing is not None else PacingGate(the_clock),
    )
    server = service.server()
    server.handle_line(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {"name": "tests", "version": "1"},
                },
            }
        ).encode()
    )
    r = Replay(service=service, session=session, server=server, connections=connections)
    if start:
        r.started = service.start()
    return r
