"""A minimal MCP client over JSON-RPC 2.0 (Step 1a), with the client gate of the wire spec.

Pattern from inflect-compliance src/app-layer/integrations/mcp/client.ts and
src/app-layer/usecases/external-mcp-tools.ts (OD-96). ``start()`` sends initialize, then
notifications/initialized, then tools/list, and holds every listed tool to the pin table
(``PinTable.check_remote``): a tool the table does not name stops the client
(BROKER_TOOL_UNCLASSIFIED); a changed definition, a readOnlyHint flip, a pin that is not
APPROVED or a needed tool the remote does not list stops it (BROKER_TOOL_DRIFT). A client
that failed its gate refuses every later call.

``call`` validates the arguments with the input model before anything is sent
(BROKER_REQUEST_INVALID, nothing sent), then the result: the structured content with the
output model, or with BrokerToolError when ``isError`` is true; the text content must be
the canonical text of the structured content. A result that fails is
BROKER_RESPONSE_INVALID. A remote contract error raises BrokerToolRefusedError with the
remote's code. A transport failure, a timeout or a JSON-RPC error is BROKER_CALL_FAILED.

It never retries (G7): one call sends one request. An answer that arrives for a request it
no longer waits for (a duplicate, or a late answer after a timeout) is dropped and counted
in ``stale_answers``; an answer to an id it never sent is BROKER_RESPONSE_INVALID.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from typing import Final, cast

from pydantic import BaseModel, ValidationError

from granivan_core.canonical_json import CanonicalJsonError, canonical_json_text
from granivan_core.generated.broker_tool_error import BrokerToolError
from granivan_core.mcp import jsonrpc
from granivan_core.mcp.errors import BrokerContractError, BrokerToolRefusedError
from granivan_core.mcp.pins import PinTable, ToolPin
from granivan_core.mcp.transport import ClientTransport, TransportClosedError

JsonObject = dict[str, object]
ToolModels = Mapping[str, tuple[type[BaseModel], type[BaseModel]]]

DEFAULT_TIMEOUT_MS: Final = 10_000
# The key of initialize's ``_meta`` that carries an order service's client token (Step 1b2;
# the twin of CLIENT_TOKEN_META in packages/core/src/mcp/broker-client.ts).
CLIENT_TOKEN_META: Final = "granivan/client_token"  # noqa: S105 - a key name, not a token


class McpClient:
    """One connection to one MCP server, gated by a pin table."""

    def __init__(
        self,
        transport: ClientTransport,
        *,
        pins: PinTable,
        models: ToolModels,
        needed: Iterable[str],
        client_name: str,
        client_version: str = "0.0.0",
        timeout_ms: int = DEFAULT_TIMEOUT_MS,
        extension_prefixes: Sequence[str] = (),
        client_token: str | None = None,
    ) -> None:
        self._transport = transport
        # An order service's client token (Step 1b2, §3.5), sent once in initialize's _meta.
        self._client_token = client_token
        self._pins = pins
        self._models = dict(models)
        self._needed = frozenset(needed)
        for name in self._needed:
            if name not in self._models:
                raise BrokerContractError("BROKER_TOOL_UNCLASSIFIED", f"no models for {name}")
        self._client_info: JsonObject = {"name": client_name, "version": client_version}
        self.timeout_ms = timeout_ms  # how long one request waits for its answer
        self._extension_prefixes = tuple(extension_prefixes)
        self._next_id = 1
        self._started = False
        self._refused: BrokerContractError | None = None
        self.remote_tools: dict[str, ToolPin] = {}
        self.server_info: JsonObject = {}
        self.stale_answers = 0

    # ---- the gate ------------------------------------------------------------------------

    def start(self) -> None:
        """initialize, notifications/initialized, tools/list, then the gate. Raises on refusal."""
        if self._started:
            return
        try:
            params: JsonObject = {
                "protocolVersion": jsonrpc.PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": self._client_info,
            }
            if self._client_token is not None:
                params["_meta"] = {CLIENT_TOKEN_META: self._client_token}
            init = self._rpc("initialize", params)
            if init.get("protocolVersion") != jsonrpc.PROTOCOL_VERSION:
                raise BrokerContractError("BROKER_RESPONSE_INVALID", "another protocol version")
            info = init.get("serverInfo")
            self.server_info = cast(JsonObject, info) if isinstance(info, dict) else {}
            self._notify("notifications/initialized")
            listed = self._rpc("tools/list", {})
            self.remote_tools = self._pins.check_remote(listed.get("tools"), self._needed)
        except BrokerContractError as e:
            self._refused = e
            raise
        self._started = True

    def _usable(self) -> None:
        if self._refused is not None:
            raise BrokerContractError(self._refused.broker_code, "the client failed its start gate")
        if not self._started:
            raise BrokerContractError("BROKER_CALL_FAILED", "the client has not started")

    # ---- tools/call ----------------------------------------------------------------------

    def call(self, name: str, arguments: Mapping[str, object]) -> BaseModel:
        """Call one needed tool; the validated output model. Raises BrokerContractError."""
        self._usable()
        if name not in self._needed or name not in self.remote_tools:
            raise BrokerContractError("BROKER_REQUEST_INVALID", f"{name} is not a needed tool")
        input_model, output_model = self._models[name]
        try:
            checked = input_model.model_validate(dict(arguments))
        except ValidationError as e:
            raise BrokerContractError(
                "BROKER_REQUEST_INVALID", f"the arguments of {name} fail its schema"
            ) from e
        wire_args = cast(JsonObject, checked.model_dump(mode="json"))
        result = self._rpc("tools/call", {"name": name, "arguments": wire_args})
        return self._read_result(name, result, output_model)

    def _read_result(
        self, name: str, result: JsonObject, output_model: type[BaseModel]
    ) -> BaseModel:
        invalid = BrokerContractError("BROKER_RESPONSE_INVALID", f"the answer of {name} is invalid")
        structured = result.get("structuredContent")
        is_error = result.get("isError")
        content = result.get("content")
        if not isinstance(structured, dict) or type(is_error) is not bool:
            raise invalid
        structured = cast(JsonObject, structured)
        if not isinstance(content, list) or len(cast(list[object], content)) != 1:
            raise invalid
        block = cast(list[object], content)[0]
        if not isinstance(block, dict):
            raise invalid
        block_map = cast(JsonObject, block)
        try:
            same_text = block_map.get("text") == canonical_json_text(structured)
        except CanonicalJsonError as e:
            raise invalid from e
        if block_map.get("type") != "text" or not same_text:
            raise invalid
        if is_error:
            try:
                err = BrokerToolError.model_validate(structured)
            except ValidationError as e:
                raise invalid from e
            raise BrokerToolRefusedError(err.code, name, err.detail)
        try:
            return output_model.model_validate(structured)
        except ValidationError as e:
            raise invalid from e

    # ---- extension methods (the fake broker's control channel) ---------------------------

    def extension_request(self, method: str, params: Mapping[str, object]) -> JsonObject:
        """A non-MCP method; only one under a prefix this client was built to allow."""
        if not any(method.startswith(p) for p in self._extension_prefixes):
            raise BrokerContractError("BROKER_REQUEST_INVALID", "extension method not allowed")
        return self._rpc(method, params)

    # ---- JSON-RPC ------------------------------------------------------------------------

    def _send(self, message: JsonObject) -> None:
        try:
            self._transport.send(jsonrpc.encode_message(message))
        except TransportClosedError as e:
            raise BrokerContractError("BROKER_CALL_FAILED", "the transport is closed") from e

    def _notify(self, method: str) -> None:
        self._send(jsonrpc.notification(method))

    def _rpc(self, method: str, params: Mapping[str, object]) -> JsonObject:
        rid = self._next_id
        self._next_id += 1
        self._send(jsonrpc.request(rid, method, params))
        while True:
            try:
                line = self._transport.receive(self.timeout_ms)
            except TransportClosedError as e:
                raise BrokerContractError(
                    "BROKER_CALL_FAILED", f"{method}: the server is gone"
                ) from e
            if line is None:
                raise BrokerContractError("BROKER_CALL_FAILED", f"{method}: no answer in time")
            try:
                message = jsonrpc.decode_line(line)
            except jsonrpc.FramingError as e:
                raise BrokerContractError("BROKER_RESPONSE_INVALID", f"{method}: bad line") from e
            answer_id = jsonrpc.request_id_of(message)
            if answer_id is not None and answer_id < rid:
                self.stale_answers += 1  # a duplicate or a late answer: never acted on
                continue
            if answer_id != rid:
                if answer_id is None and "error" in message:
                    raise BrokerContractError("BROKER_CALL_FAILED", f"{method}: protocol error")
                raise BrokerContractError(
                    "BROKER_RESPONSE_INVALID", f"{method}: answer to another id"
                )
            if "error" in message:
                raise BrokerContractError(
                    "BROKER_CALL_FAILED", f"{method}: the server answered an error"
                )
            value = message.get("result")
            if not isinstance(value, dict):
                raise BrokerContractError("BROKER_RESPONSE_INVALID", f"{method}: no result object")
            return cast(JsonObject, value)

    def close(self) -> None:
        self._transport.close()
