"""ibkr-orders' one client over TCP (Step 1b2 item 2; §3.5, §6.4.1): the Executor's token
opens the session; a second connection, a connection without the token or with another,
and a silent connection are each dropped and logged; nothing reaches the gateway for them.

The server is the real one (``serve_tcp`` behind ``ClientGate``) on loopback, with ibkr-orders
over a cassette behind it; the clients are the real ``BrokerClient`` and raw sockets."""

from __future__ import annotations

import json
import socket
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass

import pytest

from granivan_broker_ibkr.client_gate import ClientGate
from granivan_broker_ibkr.testing import TEST_CLIENT_TOKEN, Replay, load, orders_replay
from granivan_core.mcp.broker import BrokerClient
from granivan_core.mcp.client import CLIENT_TOKEN_META
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.transport import TcpServer, TcpTransport, TransportClosedError, serve_tcp

FIRST_LINE_MS = 300
NEEDED = ("preview_order",)


@dataclass
class Served:
    port: int
    gate: ClientGate
    replay: Replay
    refusals: list[str]


@pytest.fixture
def served() -> Iterator[Served]:
    r = orders_replay(load("orders_healthy"))
    refusals: list[str] = []
    gate = ClientGate(r.server, TEST_CLIENT_TOKEN, on_refused=refusals.append)
    ready = threading.Event()
    holder: list[TcpServer] = []

    def on_ready(tcp: TcpServer) -> None:
        holder.append(tcp)
        ready.set()

    t = threading.Thread(
        target=serve_tcp,
        args=(gate.handle_line, "127.0.0.1", 0),
        kwargs={
            "on_session": gate.new_session,
            "ready": on_ready,
            "on_refused": gate.second_connection,
            "first_line_timeout_ms": FIRST_LINE_MS,
        },
        daemon=True,
    )
    t.start()
    assert ready.wait(5)
    try:
        yield Served(holder[0].port, gate, r, refusals)
    finally:
        holder[0].close()
        r.close()


def _client(port: int, token: str | None = TEST_CLIENT_TOKEN) -> BrokerClient:
    transport = TcpTransport("127.0.0.1", port, connect_timeout_ms=1_000)
    return BrokerClient(
        transport, needed=NEEDED, client_name="executor-paper", timeout_ms=1_000, client_token=token
    )


def _closed_unanswered(sock: socket.socket) -> bool:
    """The server closed the connection without a byte of answer (a reset counts: the line
    was sent to a socket the server had already closed)."""
    sock.settimeout(2)
    try:
        return sock.recv(1024) == b""
    except ConnectionResetError:
        return True
    except TimeoutError:
        return False


def _initialize_line(meta: dict[str, object] | None) -> bytes:
    params: dict[str, object] = {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "x", "version": "1"},
    }
    if meta is not None:
        params["_meta"] = meta
    return (
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": params}).encode()
        + b"\n"
    )


def _wait_for(predicate: object, tries: int = 200) -> bool:
    # A bounded count of 10 ms sleeps (about 2 s), not a wall-clock deadline (G3).
    for _ in range(tries):
        if callable(predicate) and predicate():
            return True
        time.sleep(0.01)
    return False


def test_the_executors_token_opens_the_session_and_its_calls_are_served(served: Served) -> None:
    client = _client(served.port).start()
    try:
        assert sorted(client.mcp.remote_tools) == sorted(served.replay.service.handlers())
        leg = {
            "contract": {
                "broker_ids": {"ibkr": "700001"},
                "expiry": "2027-01-15",
                "multiplier": {"amount": "100.00", "currency": "USD"},
                "right": "PUT",
                "root": "SPY",
                "settlement": "PHYSICAL",
                "settlement_time": "PM",
                "strike": {"currency": "USD", "price": "600.000"},
                "style": "AMERICAN",
                "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
                "underlying": "SPY",
            },
            "side": "SELL",
            "ratio": 1,
            "position_intent": "OPEN",
        }
        answer = client.preview_order(
            {
                "account_ref": "paper-main",
                "client_order_id": "paper-0-x",
                "order_type": "LIMIT",
                "legs": [leg],
                "quantity": "1",
                "net_limit": {"currency": "USD", "price": "1.00"},
                "price_effect": "CREDIT",
                "time_in_force": "DAY",
            }
        )
        assert answer.model_dump(mode="json")["status"] == "UNSUPPORTED"
        assert served.refusals == []
    finally:
        client.close()


def test_a_second_connection_is_dropped_and_logged_while_the_executor_is_served(
    served: Served,
) -> None:
    first = _client(served.port).start()
    try:
        second = socket.create_connection(("127.0.0.1", served.port), timeout=2)
        try:
            second.sendall(_initialize_line({CLIENT_TOKEN_META: TEST_CLIENT_TOKEN}))
            assert _closed_unanswered(second)
        finally:
            second.close()
        assert _wait_for(
            lambda: served.refusals == ["a second connection while a client is served"]
        )
        # The first client is still served.
        assert "get_order" in first.mcp.remote_tools
    finally:
        first.close()


@pytest.mark.parametrize(
    ("first_line", "reason"),
    [
        (_initialize_line(None), "an initialize without the client token"),
        (
            _initialize_line({CLIENT_TOKEN_META: "another-token-0123456789abcdef0123"}),
            "an initialize with another client token",
        ),
        (_initialize_line({"other": TEST_CLIENT_TOKEN}), "an initialize without the client token"),
        (
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}).encode()
            + b"\n",
            "a first message that is not initialize",
        ),
        (b"not json\n", "a first line that is not JSON"),
    ],
)
def test_a_connection_without_the_token_is_dropped_unanswered_and_logged(
    served: Served, first_line: bytes, reason: str
) -> None:
    sock = socket.create_connection(("127.0.0.1", served.port), timeout=2)
    try:
        sock.sendall(first_line)
        assert _closed_unanswered(sock)
    finally:
        sock.close()
    assert _wait_for(lambda: served.refusals == [reason])
    # The slot is free again: the Executor connects next.
    client = _client(served.port).start()
    client.close()


def test_the_broker_client_without_a_token_is_refused(served: Served) -> None:
    client = _client(served.port, token=None)
    with pytest.raises((BrokerContractError, TransportClosedError)):
        client.start()
    client.close()


def test_a_silent_connection_is_closed_and_cannot_hold_the_one_slot(served: Served) -> None:
    sock = socket.create_connection(("127.0.0.1", served.port), timeout=2)
    try:
        assert _closed_unanswered(sock)  # closed after FIRST_LINE_MS, nothing sent
    finally:
        sock.close()
    client = _client(served.port).start()
    client.close()


def test_the_token_never_reaches_the_mcp_server() -> None:
    seen: list[bytes] = []

    class Recorder:
        def handle_line(self, line: bytes) -> list[bytes]:
            seen.append(line)
            return []

        def new_session(self) -> None:
            pass

    gate = ClientGate(Recorder(), TEST_CLIENT_TOKEN, on_refused=lambda _r: None)  # type: ignore[arg-type]
    gate.handle_line(_initialize_line({CLIENT_TOKEN_META: TEST_CLIENT_TOKEN}))
    assert seen and TEST_CLIENT_TOKEN.encode() not in seen[0]
    assert b"_meta" not in seen[0]


def test_an_empty_token_is_refused() -> None:
    with pytest.raises(ValueError, match="empty"):
        ClientGate(object(), "", on_refused=lambda _r: None)  # type: ignore[arg-type]
