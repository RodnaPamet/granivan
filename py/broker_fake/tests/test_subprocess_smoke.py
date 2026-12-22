"""The fake broker as a real process: started the way every Python test child is, through
tests/py/guarded_main.py (the network guard runs in the child too, G49), and spoken to over
its stdin and stdout with one JSON-RPC message per line."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import pytest

from granivan_broker_fake.harness import fake_contract
from granivan_core.mcp.broker import BrokerClient
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.transport import SubprocessTransport

REPO_ROOT = Path(__file__).resolve().parents[3]
GUARDED = [sys.executable, "-I", str(REPO_ROOT / "tests" / "py" / "guarded_main.py")]


def start(*args: str) -> SubprocessTransport:
    argv = [*GUARDED, "granivan_broker_fake", *args]
    return SubprocessTransport(argv, env={"PATH": os.environ.get("PATH", "")}, cwd=str(REPO_ROOT))


def order(cid: str) -> dict[str, object]:
    return {
        "account_ref": "paper-fake-1",
        "client_order_id": cid,
        "order_type": "LIMIT",
        "legs": [
            {"contract": fake_contract(600), "side": "SELL", "ratio": 1, "position_intent": "OPEN"},
            {"contract": fake_contract(595), "side": "BUY", "ratio": 1, "position_intent": "OPEN"},
        ],
        "quantity": "1",
        "net_limit": {"currency": "USD", "price": "1.25"},
        "price_effect": "CREDIT",
        "time_in_force": "DAY",
    }


@pytest.mark.parametrize("personality", ["alpaca", "ibkr"])
def test_the_fake_broker_serves_the_contract_over_stdio(personality: str) -> None:
    transport = start("--personality", personality, "--control")
    client = BrokerClient(transport, timeout_ms=10_000, extension_prefixes=("fake/",))
    client.start()
    assert client.mcp.server_info["name"] == f"granivan-broker-fake-{personality}"
    assert client.get_account().broker == personality
    assert client.place_order(order("smoke-1")).order.status == "NEW"
    client.mcp.extension_request("fake/emit", {"kind": "fill", "client_order_id": "smoke-1"})
    assert len(client.get_positions().positions) == 2
    with pytest.raises(BrokerContractError) as caught:
        client.place_order(order("smoke-1"))
    assert caught.value.code == "BROKER_CLIENT_ORDER_ID_REUSED"
    # Timeout after accept over a real pipe: the client gives up, the broker has the order.
    client.mcp.extension_request("fake/configure", {"faults": {"timeout_after_accept": True}})
    client.mcp.timeout_ms = 300
    with pytest.raises(BrokerContractError) as lost:
        client.place_order(order("smoke-2"))
    assert lost.value.code == "BROKER_CALL_FAILED"
    client.mcp.timeout_ms = 10_000
    state = client.mcp.extension_request("fake/state", {})
    assert state["placed_count"] == 2
    assert client.get_order("smoke-2").order.client_order_id == "smoke-2"
    assert transport.close() == 0  # end of stdin ends the server cleanly


def test_without_control_the_fake_methods_are_refused() -> None:
    transport = start("--personality", "alpaca")
    client = BrokerClient(transport, timeout_ms=10_000, extension_prefixes=("fake/",))
    client.start()
    with pytest.raises(BrokerContractError) as caught:
        client.mcp.extension_request("fake/state", {})
    assert caught.value.code == "BROKER_CALL_FAILED"  # the server answered -32601
    assert transport.close() == 0


def _listening(*args: str) -> subprocess.Popen[bytes]:
    argv = [*GUARDED, "granivan_broker_fake", "--personality", "ibkr", "--control", *args]
    env = {"PATH": os.environ.get("PATH", "")}
    return subprocess.Popen(  # noqa: S603 - the guarded fake, fixed arguments; no shell
        argv, env=env, cwd=str(REPO_ROOT), stdout=subprocess.PIPE, stderr=subprocess.PIPE
    )


def test_over_tcp_it_states_the_port_it_bound_and_answers_there() -> None:
    # A test asks for port 0 and reads the port the fake bound itself: no other process can
    # take a port between a parent's choice and the child's bind (Step 1h).
    child = _listening("--listen", "127.0.0.1:0")
    try:
        assert child.stdout is not None
        line = json.loads(child.stdout.readline())
        assert line["event"] == "fake_broker.listening"
        assert line["ts"] == "2026-12-14T14:30:00.000000Z"  # the fake's own clock (G3)
        port = line["fields"]["port"]
        assert isinstance(port, int) and port > 0
        with socket.create_connection(("127.0.0.1", port), timeout=10) as conn:
            conn.sendall(b'{"jsonrpc":"2.0","id":1,"method":"fake/state","params":{}}\n')
            answer = json.loads(conn.makefile("rb").readline())
        assert answer["id"] == 1 and answer["result"]["placed_count"] == 0
    finally:
        child.terminate()
        child.wait(timeout=10)


def test_over_tcp_a_port_already_taken_ends_the_fake_and_states_no_port() -> None:
    with socket.create_server(("127.0.0.1", 0)) as squatter:
        port = squatter.getsockname()[1]
        child = _listening("--listen", f"127.0.0.1:{port}")
        out, _ = child.communicate(timeout=30)
    assert child.returncode != 0
    assert b"fake_broker.listening" not in out
