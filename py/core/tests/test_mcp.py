"""The MCP framework (Step 1a): framing, classification, pins, the server's start gate and
the client's gate, validation, timeouts and no-retry. The broker contract suite itself runs
in py/broker_fake/tests against the fake broker."""

from __future__ import annotations

import io
import json
import socket
import threading
from collections.abc import Callable, Iterator
from typing import cast

import pytest
from pydantic import BaseModel

from granivan_core.canonical_json import canonical_json_text
from granivan_core.mcp import jsonrpc
from granivan_core.mcp.broker import (
    BROKER_TOOL_NAMES,
    READ_TOOLS,
    WRITE_TOOLS,
    BrokerClient,
    broker_pins,
    broker_pins_text,
    broker_server,
    load_broker_pins,
)
from granivan_core.mcp.classify import classify
from granivan_core.mcp.errors import BrokerContractError, ToolFailure
from granivan_core.mcp.server import JsonObject, McpServer, ToolAnswer, UncheckedResult
from granivan_core.mcp.transport import (
    DropConnectionError,
    InProcessTransport,
    TcpServer,
    TcpTransport,
    TransportClosedError,
    serve_stdio,
)

AS_OF = "2026-12-14T14:30:00.000000Z"
ACCOUNT: JsonObject = {
    "broker": "alpaca",
    "as_of": AS_OF,
    "account_ref": "paper-1",
    "currency": "USD",
    "cash": {"amount": "10", "currency": "USD"},
    "net_liquidation": {"amount": "10", "currency": "USD"},
    "options_buying_power": {"amount": "10", "currency": "USD"},
    "options_level": 3,
    "licence": "OWN",
}


def account_handler(args: BaseModel) -> ToolAnswer:
    del args
    return dict(ACCOUNT)


def order_handler(args: BaseModel) -> ToolAnswer:
    del args
    raise ToolFailure("BROKER_ORDER_NOT_FOUND", "no order has that client order id")


def server(**handlers: Callable[[BaseModel], ToolAnswer]) -> McpServer:
    chosen = handlers or {"get_account": account_handler, "get_order": order_handler}
    return broker_server(name="test", version="0", handlers=chosen)


def code_of(call: Callable[[], object]) -> str:
    with pytest.raises(BrokerContractError) as caught:
        call()
    return caught.value.code


def answer(srv: McpServer, message: JsonObject) -> JsonObject:
    lines = srv.handle_line(jsonrpc.encode_message(message))
    assert len(lines) == 1
    return jsonrpc.decode_line(lines[0])


def initialized(srv: McpServer) -> McpServer:
    init = jsonrpc.request(
        1, "initialize", {"protocolVersion": jsonrpc.PROTOCOL_VERSION, "capabilities": {}}
    )
    assert "result" in answer(srv, init)
    return srv


# ---- classification -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "definition",
    [
        {"name": "t"},
        {"name": "t", "annotations": {}},
        {"name": "t", "annotations": {"readOnlyHint": False}},
        {"name": "t", "annotations": {"readOnlyHint": "true"}},
        {"name": "t", "annotations": {"readOnlyHint": 1}},
        {"name": "t", "annotations": {"readOnlyHint": None}},
        {"name": "t", "annotations": {"readOnlyHint": [True]}},
        {"name": "t", "annotations": "readOnlyHint"},
        {"name": "t", "annotations": None},
        "not a definition",
        None,
    ],
)
def test_read_only_hint_other_than_literal_true_classifies_as_write(definition: object) -> None:
    assert classify(definition) == "write"


def test_read_only_hint_literally_true_classifies_as_read() -> None:
    assert classify({"name": "t", "annotations": {"readOnlyHint": True}}) == "read"
    # Read from JSON text, `true` is the Python True; 1 stays 1.
    assert classify(json.loads('{"annotations": {"readOnlyHint": true}}')) == "read"
    assert classify(json.loads('{"annotations": {"readOnlyHint": 1}}')) == "write"


# ---- pins -----------------------------------------------------------------------------------


def test_the_generated_pins_hold_every_tool_of_the_table_with_its_kind() -> None:
    pins = broker_pins()
    assert set(pins.pins) == set(BROKER_TOOL_NAMES)
    assert {n for n, p in pins.pins.items() if p.kind == "write"} == set(WRITE_TOOLS)
    assert WRITE_TOOLS == {"place_order", "cancel_order", "replace_order"}
    for name in BROKER_TOOL_NAMES:
        p = pins.check_pin(name)
        assert p.status == "APPROVED"
        assert classify(p.definition) == p.kind


def _pins_doc() -> dict[str, object]:
    return cast(dict[str, object], json.loads(broker_pins_text()))


def _tools(doc: dict[str, object]) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], doc["tools"])


def _with(doc: dict[str, object]) -> str:
    return canonical_json_text(doc)


def test_a_pin_whose_definition_changed_is_drift() -> None:
    doc = _pins_doc()
    definition = cast(dict[str, object], _tools(doc)[0]["definition"])
    definition["description"] = "changed"
    assert code_of(lambda: load_broker_pins(_with(doc)).check_pin("get_account")) == (
        "BROKER_TOOL_DRIFT"
    )


def test_a_pin_that_is_not_approved_is_drift() -> None:
    doc = _pins_doc()
    _tools(doc)[0]["status"] = "PENDING"
    assert code_of(lambda: load_broker_pins(_with(doc)).check_pin("get_account")) == (
        "BROKER_TOOL_DRIFT"
    )


def test_pins_and_table_must_name_the_same_tools_with_the_same_kinds() -> None:
    doc = _pins_doc()
    _tools(doc).pop()
    assert code_of(lambda: load_broker_pins(_with(doc))) == "BROKER_TOOL_UNCLASSIFIED"
    doc = _pins_doc()
    _tools(doc).append({**_tools(doc)[0], "name": "transfer_funds"})
    assert code_of(lambda: load_broker_pins(_with(doc))) == "BROKER_TOOL_UNCLASSIFIED"
    doc = _pins_doc()
    _tools(doc)[0]["kind"] = "write"
    assert code_of(lambda: load_broker_pins(_with(doc))) == "BROKER_TOOL_DRIFT"
    doc = _pins_doc()
    doc["format"] = "granivan.broker-tools/2"
    assert code_of(lambda: load_broker_pins(_with(doc))) == "BROKER_TOOL_DRIFT"


# ---- the server -----------------------------------------------------------------------------


def test_a_server_with_a_handler_the_table_does_not_name_refuses_to_start() -> None:
    assert code_of(lambda: server(transfer_funds=account_handler)) == "BROKER_TOOL_UNCLASSIFIED"
    assert code_of(lambda: server(get_account=account_handler, close_all=account_handler)) == (
        "BROKER_TOOL_UNCLASSIFIED"
    )


def test_a_server_whose_pinned_definition_changed_refuses_to_start() -> None:
    doc = _pins_doc()
    definition = cast(dict[str, object], _tools(doc)[0]["definition"])
    definition["annotations"] = {"readOnlyHint": False}  # a flip
    pins = load_broker_pins(_with(doc))
    with pytest.raises(BrokerContractError) as caught:
        broker_server(name="t", version="0", handlers={"get_account": account_handler}, pins=pins)
    assert caught.value.code == "BROKER_TOOL_DRIFT"
    # A server that does not serve the drifted tool starts.
    broker_server(name="t", version="0", handlers={"get_order": order_handler}, pins=pins)


def test_the_server_lists_only_its_registered_tools_as_pinned() -> None:
    srv = initialized(server())
    listed = answer(srv, jsonrpc.request(2, "tools/list", {}))
    tools = cast(list[JsonObject], cast(JsonObject, listed["result"])["tools"])
    assert [t["name"] for t in tools] == ["get_account", "get_order"]
    assert tools[0] == dict(broker_pins().pin("get_account").definition)


def test_protocol_errors_are_json_rpc_errors() -> None:
    srv = server()
    early = answer(srv, jsonrpc.request(1, "tools/list", {}))
    assert cast(JsonObject, early["error"])["code"] == -32002
    wrong = jsonrpc.request(2, "initialize", {"protocolVersion": "2024-11-05"})
    assert cast(JsonObject, answer(srv, wrong)["error"])["code"] == -32602
    initialized(srv)
    assert cast(JsonObject, answer(srv, jsonrpc.request(3, "x/y", {}))["error"])["code"] == -32601
    unknown = jsonrpc.request(4, "tools/call", {"name": "place_order", "arguments": {}})
    assert cast(JsonObject, answer(srv, unknown)["error"])["code"] == -32602
    assert srv.handle_line(jsonrpc.encode_message(jsonrpc.notification("x/y"))) == []
    for bad in (b"not json\n", b'{"a":1.5}\n', b"[1]\n", b'{"a":1,"a":2}\n'):
        parsed = jsonrpc.decode_line(srv.handle_line(bad)[0])
        assert (parsed["id"], cast(JsonObject, parsed["error"])["code"]) == (None, -32700)
    fake_ext = answer(srv, jsonrpc.request(5, "fake/state", {}))
    assert cast(JsonObject, fake_ext["error"])["code"] == -32601


def test_invalid_arguments_answer_request_invalid_and_never_reach_the_handler() -> None:
    reached: list[BaseModel] = []

    def handler(args: BaseModel) -> ToolAnswer:
        reached.append(args)
        return dict(ACCOUNT)

    srv = initialized(server(get_account=handler))
    call = jsonrpc.request(2, "tools/call", {"name": "get_account", "arguments": {"x": 1}})
    result = cast(JsonObject, answer(srv, call)["result"])
    assert result["isError"] is True
    assert cast(JsonObject, result["structuredContent"])["code"] == "BROKER_REQUEST_INVALID"
    assert reached == []


def test_an_answer_outside_the_output_model_is_never_sent_as_a_success() -> None:
    def bad(args: BaseModel) -> ToolAnswer:
        del args
        return {**ACCOUNT, "cash": {"amount": 10, "currency": "USD"}}  # a JSON number

    srv = initialized(server(get_account=bad))
    call = jsonrpc.request(2, "tools/call", {"name": "get_account", "arguments": {}})
    result = cast(JsonObject, answer(srv, call)["result"])
    assert (result["isError"], cast(JsonObject, result["structuredContent"])["code"]) == (
        True,
        "BROKER_CALL_FAILED",
    )

    def unchecked(args: BaseModel) -> ToolAnswer:
        del args
        return UncheckedResult({"anything": "goes"})

    srv = initialized(server(get_account=unchecked))
    result = cast(JsonObject, answer(srv, call)["result"])
    assert result["isError"] is False  # only a fake injecting a fault does this


def test_a_message_is_one_line_and_a_line_over_the_limit_is_refused() -> None:
    line = jsonrpc.encode_message({"jsonrpc": "2.0", "id": 1, "result": {"t": "a\nb\rc"}})
    assert line.count(b"\n") == 1 and line.endswith(b"\n")
    with pytest.raises(jsonrpc.FramingError):
        jsonrpc.decode_line(b"{" + b" " * jsonrpc.MAX_LINE_BYTES + b"}")


def test_serve_stdio_answers_line_by_line_and_refuses_an_oversized_line() -> None:
    srv = server()
    init = jsonrpc.request(1, "initialize", {"protocolVersion": jsonrpc.PROTOCOL_VERSION})
    lines = [
        jsonrpc.encode_message(init),
        b'{"x":"' + b"y" * (jsonrpc.MAX_LINE_BYTES + 10) + b'"}\n',
        jsonrpc.encode_message(jsonrpc.notification("notifications/initialized")),
        jsonrpc.encode_message(jsonrpc.request(2, "tools/list", {})),
    ]
    out = io.BytesIO()
    serve_stdio(srv.handle_line, io.BytesIO(b"".join(lines)), out)
    answers = [jsonrpc.decode_line(x) for x in out.getvalue().splitlines()]
    assert [a.get("id") for a in answers] == [1, None, 2]
    assert cast(JsonObject, answers[1]["error"])["code"] == -32700


# ---- the client -----------------------------------------------------------------------------


class Scripted:
    """A transport that answers from a script: each send pops the next answer lines."""

    def __init__(self, inner: InProcessTransport, edit: Callable[[list[bytes]], list[bytes]]):
        self.inner = inner
        self.edit = edit
        self.sent = 0
        self.queue: list[bytes] = []

    def send(self, line: bytes) -> None:
        self.sent += 1
        self.inner.send(line)
        got: list[bytes] = []
        while (x := self.inner.receive(0)) is not None:
            got.append(x)
        self.queue.extend(self.edit(got))

    def receive(self, timeout_ms: int) -> bytes | None:
        del timeout_ms
        return self.queue.pop(0) if self.queue else None

    def close(self) -> None:
        self.inner.close()


def client_over(
    edit: Callable[[list[bytes]], list[bytes]] | None = None, srv: McpServer | None = None
) -> tuple[BrokerClient, Scripted]:
    transport = Scripted(InProcessTransport((srv or server()).handle_line), edit or (lambda x: x))
    client = BrokerClient(transport, needed={"get_account", "get_order"})
    return client, transport


def test_the_client_refuses_calls_before_start_and_after_a_failed_gate() -> None:
    client, _ = client_over()
    assert code_of(client.get_account) == "BROKER_CALL_FAILED"
    refused, _ = client_over(srv=broker_server(name="t", version="0", handlers={}))
    assert code_of(refused.start) == "BROKER_TOOL_DRIFT"  # needed tools are not listed
    assert code_of(refused.get_account) == "BROKER_TOOL_DRIFT"


def test_a_contract_error_raises_with_the_remote_code() -> None:
    client, _ = client_over()
    client.start()
    assert code_of(lambda: client.get_order("abc")) == "BROKER_ORDER_NOT_FOUND"
    assert client.get_account().account_ref == "paper-1"


def test_arguments_are_checked_before_anything_is_sent() -> None:
    client, transport = client_over()
    client.start()
    sent = transport.sent
    assert code_of(lambda: client.get_order("not valid!")) == "BROKER_REQUEST_INVALID"
    assert code_of(lambda: client.call("get_account", {"extra": 1})) == "BROKER_REQUEST_INVALID"
    assert code_of(lambda: client.call("place_order", {})) == "BROKER_REQUEST_INVALID"
    assert transport.sent == sent


def test_a_timeout_is_call_failed_and_never_retried() -> None:
    def drop_calls(lines: list[bytes]) -> list[bytes]:
        return [x for x in lines if b'"structuredContent"' not in x]

    client, transport = client_over(drop_calls)
    client.start()
    sent = transport.sent
    assert code_of(client.get_account) == "BROKER_CALL_FAILED"
    assert transport.sent == sent + 1  # one send, no retry (G7)


def test_a_closed_transport_is_call_failed() -> None:
    client, transport = client_over()
    client.start()
    transport.close()
    assert code_of(client.get_account) == "BROKER_CALL_FAILED"
    with pytest.raises(TransportClosedError):
        transport.inner.send(b"{}\n")


def test_a_stale_answer_is_dropped_and_an_answer_to_an_unsent_id_is_refused() -> None:
    def twice(lines: list[bytes]) -> list[bytes]:
        return lines + lines

    client, _ = client_over(twice)
    client.start()
    assert client.get_account().account_ref == "paper-1"
    assert client.get_account().account_ref == "paper-1"
    assert client.mcp.stale_answers >= 2

    def renumber(lines: list[bytes]) -> list[bytes]:
        out: list[bytes] = []
        for line in lines:
            m = jsonrpc.decode_line(line)
            if "result" in m and "structuredContent" in cast(JsonObject, m["result"]):
                m["id"] = 999
            out.append(jsonrpc.encode_message(m))
        return out

    client, _ = client_over(renumber)
    client.start()
    assert code_of(client.get_account) == "BROKER_RESPONSE_INVALID"


def test_an_answer_that_fails_the_output_model_or_the_text_is_response_invalid() -> None:
    def edit_result(
        change: Callable[[JsonObject], JsonObject],
    ) -> Callable[[list[bytes]], list[bytes]]:
        def run(lines: list[bytes]) -> list[bytes]:
            out: list[bytes] = []
            for line in lines:
                m = jsonrpc.decode_line(line)
                r = m.get("result")
                if isinstance(r, dict) and "structuredContent" in r:
                    m["result"] = change(cast(JsonObject, r))
                out.append(jsonrpc.encode_message(m))
            return out

        return run

    def extra_field(r: JsonObject) -> JsonObject:
        body = {**cast(JsonObject, r["structuredContent"]), "account_number": "x"}
        return {
            **r,
            "structuredContent": body,
            "content": [{"type": "text", "text": canonical_json_text(body)}],
        }

    def other_text(r: JsonObject) -> JsonObject:
        return {**r, "content": [{"type": "text", "text": "{}"}]}

    def error_without_code(r: JsonObject) -> JsonObject:
        body: JsonObject = {"detail": "x"}
        return {
            "isError": True,
            "structuredContent": body,
            "content": [{"type": "text", "text": canonical_json_text(body)}],
        }

    def unknown_error_code(r: JsonObject) -> JsonObject:
        body: JsonObject = {"code": "BROKER_TOOL_DRIFT", "detail": "x"}
        return {
            "isError": True,
            "structuredContent": body,
            "content": [{"type": "text", "text": canonical_json_text(body)}],
        }

    for change in (extra_field, other_text, error_without_code, unknown_error_code):
        client, _ = client_over(edit_result(change))
        client.start()
        assert code_of(client.get_account) == "BROKER_RESPONSE_INVALID", change.__name__


def test_another_protocol_version_from_the_server_stops_the_client() -> None:
    def downgrade(lines: list[bytes]) -> list[bytes]:
        out: list[bytes] = []
        for line in lines:
            m = jsonrpc.decode_line(line)
            r = m.get("result")
            if isinstance(r, dict) and "protocolVersion" in r:
                m["result"] = {**cast(JsonObject, r), "protocolVersion": "2024-11-05"}
            out.append(jsonrpc.encode_message(m))
        return out

    client, _ = client_over(downgrade)
    assert code_of(client.start) == "BROKER_RESPONSE_INVALID"


def test_a_read_only_client_needs_only_the_read_tools() -> None:
    srv = broker_server(name="t", version="0", handlers={n: account_handler for n in READ_TOOLS})
    client = BrokerClient(InProcessTransport(srv.handle_line), needed=READ_TOOLS)
    client.start()
    assert set(client.mcp.remote_tools) == set(READ_TOOLS)


# ---- MCP over TCP (Step 1a2): one client at a time (§3.5) ---------------------------------

TCP_TIMEOUT_MS = 5000


@pytest.fixture
def served() -> Iterator[tuple[McpServer, TcpServer]]:
    srv = server(get_account=account_handler, get_order=order_handler)
    tcp = TcpServer("127.0.0.1", 0)
    thread = threading.Thread(
        target=tcp.serve, args=(srv.handle_line, srv.new_session), daemon=True
    )
    thread.start()
    yield srv, tcp
    tcp.close()
    thread.join(timeout=5)


def tcp_client(tcp: TcpServer) -> BrokerClient:
    transport = TcpTransport("127.0.0.1", tcp.port, connect_timeout_ms=TCP_TIMEOUT_MS)
    return BrokerClient(
        transport, needed=["get_account", "get_order"], timeout_ms=TCP_TIMEOUT_MS
    ).start()


def test_a_broker_client_reads_over_tcp(served: tuple[McpServer, TcpServer]) -> None:
    _, tcp = served
    c = tcp_client(tcp)
    try:
        assert c.get_account().account_ref == "paper-1"
    finally:
        c.close()


def test_a_second_client_is_closed_unanswered_while_the_first_is_connected(
    served: tuple[McpServer, TcpServer],
) -> None:
    _, tcp = served
    first = tcp_client(tcp)
    try:
        second = TcpTransport("127.0.0.1", tcp.port, connect_timeout_ms=TCP_TIMEOUT_MS)
        try:
            second.send(b'{"jsonrpc":"2.0","id":1,"method":"ping"}\n')
        except TransportClosedError:
            pass  # closed before the send: also refused
        with pytest.raises(TransportClosedError):
            second.receive(TCP_TIMEOUT_MS)
        second.close()
        assert tcp.refused == 1
        assert first.get_account().account_ref == "paper-1"  # the first is untouched
    finally:
        first.close()


def test_after_the_client_goes_the_next_one_is_served_and_must_initialize_again(
    served: tuple[McpServer, TcpServer],
) -> None:
    srv, tcp = served
    first = tcp_client(tcp)
    first.close()
    for _ in range(50):  # the server notices the close on its next read
        second = TcpTransport("127.0.0.1", tcp.port, connect_timeout_ms=TCP_TIMEOUT_MS)
        second.send(b'{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n')
        try:
            line = second.receive(TCP_TIMEOUT_MS)
        except TransportClosedError:
            second.close()
            continue
        assert line is not None
        assert b'"code":-32002' in line or b"not initialized" in line
        second.close()
        break
    else:
        pytest.fail("the server never served a second client")
    assert srv.initialized is False


def test_a_connection_the_server_closed_has_freed_the_slot_before_its_client_sees_the_close(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A client that saw the server close its connection connects again and is served,
    even while the thread that served the first connection has not ended yet.

    The race the order service's client gate met under load (Step 1b2): the slot was freed
    only when the serving thread ended, after the socket closed, so a reconnect in between
    was refused as a second connection. Here the serving thread is held after the close
    until the reconnect has been answered, so the race is taken every time."""
    first_closed = threading.Event()
    reconnect_done = threading.Event()
    real_exit = socket.socket.__exit__

    def exit_then_hold(self: socket.socket, *args: object) -> None:
        real_exit(self, *args)
        if not first_closed.is_set():
            first_closed.set()
            reconnect_done.wait(TCP_TIMEOUT_MS / 1000)

    monkeypatch.setattr(socket.socket, "__exit__", exit_then_hold)
    srv = server(get_account=account_handler, get_order=order_handler)
    drops: list[bytes] = []

    def handle(line: bytes) -> list[bytes]:
        if not drops:
            drops.append(line)
            raise DropConnectionError("the first connection is dropped")
        return srv.handle_line(line)

    tcp = TcpServer("127.0.0.1", 0)
    thread = threading.Thread(target=tcp.serve, args=(handle, srv.new_session), daemon=True)
    thread.start()
    try:
        dropped = TcpTransport("127.0.0.1", tcp.port, connect_timeout_ms=TCP_TIMEOUT_MS)
        dropped.send(b'{"jsonrpc":"2.0","id":1,"method":"ping"}\n')
        with pytest.raises(TransportClosedError):
            dropped.receive(TCP_TIMEOUT_MS)
        dropped.close()
        assert first_closed.wait(TCP_TIMEOUT_MS / 1000)  # its thread is held after the close
        c = tcp_client(tcp)
        try:
            assert c.get_account().account_ref == "paper-1"
        finally:
            c.close()
        assert tcp.refused == 0
    finally:
        reconnect_done.set()
        tcp.close()
        thread.join(timeout=5)


def test_a_client_that_cannot_connect_is_a_closed_transport() -> None:
    with socket.socket() as s:  # a port with nothing listening on it
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    with pytest.raises(TransportClosedError):
        TcpTransport("127.0.0.1", port, connect_timeout_ms=500)
