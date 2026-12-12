"""The fake broker as a real process: started the way every Python test child is, through
tests/py/guarded_main.py (the network guard runs in the child too, G49), and spoken to over
its stdin and stdout with one JSON-RPC message per line."""

from __future__ import annotations

import os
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
