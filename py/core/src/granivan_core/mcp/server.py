"""A minimal MCP server over JSON-RPC 2.0 (Step 1a): the skeleton every broker service uses.

Pattern from inflect-compliance packages/sap-mcp-stub/src/handler.ts (OD-96); hand-written,
with no MCP library. It serves only tools of a pinned table:

- At construction (the start gate) every handler's tool must be in the table
  (BROKER_TOOL_UNCLASSIFIED) and its pin APPROVED with an unchanged definition
  (BROKER_TOOL_DRIFT): a server with an unclassified handler never starts.
- tools/list answers the pinned definitions of the registered tools, nothing else.
- tools/call validates the arguments with the tool's input model; a failure answers
  ``isError: true`` with BROKER_REQUEST_INVALID and the handler is not called. A handler
  answers a JSON object, or raises ToolFailure for a contract error. The output is held
  to the tool's output model before it is sent: an answer that fails is
  ``isError: true`` BROKER_CALL_FAILED, never sent as a success. ``UncheckedResult`` skips
  that check and exists for fakes that inject a malformed answer on purpose.
- A result is ``{content: [{type: "text", text: <canonical JSON>}], structuredContent,
  isError}``. Protocol errors are JSON-RPC errors (-32700, -32600, -32601, -32602, -32002).

Extension methods (the fake broker's ``fake/*``) are served only when a mapping of them is
passed; otherwise every other method is -32601.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Final, cast

from pydantic import BaseModel, ValidationError

from granivan_core.canonical_json import CanonicalJsonError, canonical_json_text
from granivan_core.mcp import jsonrpc
from granivan_core.mcp.errors import (
    INVALID_PARAMS,
    INVALID_REQUEST,
    METHOD_NOT_FOUND,
    NOT_INITIALIZED,
    PARSE_ERROR,
    JsonRpcError,
    ToolFailure,
)
from granivan_core.mcp.pins import PinTable

JsonObject = dict[str, object]


@dataclass(frozen=True)
class UncheckedResult:
    """A handler's answer sent without the output-model check (fault injection only)."""

    value: JsonObject


ToolAnswer = JsonObject | UncheckedResult
ToolHandler = Callable[[BaseModel], ToolAnswer]
ExtensionHandler = Callable[[JsonObject], JsonObject]


@dataclass(frozen=True)
class ServedTool:
    name: str
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    handler: ToolHandler


_CALL_FAILED_DETAIL: Final = "the service could not answer in the contract's shape"


def tool_result(structured: Mapping[str, object], *, is_error: bool) -> JsonObject:
    """The tools/call result shape: canonical text, structured content and the error flag."""
    text = canonical_json_text(dict(structured))
    return {
        "content": [{"type": "text", "text": text}],
        "structuredContent": dict(structured),
        "isError": is_error,
    }


def tool_error(code: str, detail: str) -> JsonObject:
    return tool_result({"code": code, "detail": detail}, is_error=True)


class McpServer:
    """Serves the registered tools of one pin table. Build it, then feed it lines."""

    def __init__(
        self,
        *,
        name: str,
        version: str,
        pins: PinTable,
        tools: Mapping[str, ServedTool],
        extensions: Mapping[str, ExtensionHandler] | None = None,
    ) -> None:
        for tool_name in tools:
            pins.check_pin(tool_name)  # UNCLASSIFIED or DRIFT: the server does not start
        self.name = name
        self.version = version
        self.pins = pins
        self.tools: Mapping[str, ServedTool] = dict(tools)
        self.extensions: Mapping[str, ExtensionHandler] = dict(extensions or {})
        self.initialized = False
        # A hook over the tools/list answer, for fakes that serve an altered definition.
        self.list_filter: Callable[[list[JsonObject]], list[JsonObject]] | None = None

    def new_session(self) -> None:
        """A new client connected (``serve_tcp``): it must initialize again."""
        self.initialized = False

    def definitions(self) -> list[JsonObject]:
        return [dict(self.pins.pins[n].definition) for n in sorted(self.tools)]

    # ---- one line in, the lines out ------------------------------------------------------

    def handle_line(self, line: bytes) -> list[bytes]:
        try:
            message = jsonrpc.decode_line(line)
        except jsonrpc.FramingError:
            return [jsonrpc.encode_message(jsonrpc.error(None, PARSE_ERROR, "parse error"))]
        answer = self.handle_message(message)
        return [] if answer is None else [jsonrpc.encode_message(answer)]

    def handle_message(self, message: JsonObject) -> JsonObject | None:
        rid = jsonrpc.request_id_of(message)
        method = message.get("method")
        if message.get("jsonrpc") != "2.0" or type(method) is not str:
            return jsonrpc.error(rid, INVALID_REQUEST, "invalid request")
        if "id" not in message:  # a notification: never answered
            if method == "notifications/initialized":
                self.initialized = True
            return None
        if rid is None:
            return jsonrpc.error(None, INVALID_REQUEST, "the id is not an integer")
        params = message.get("params", {})
        if not isinstance(params, dict):
            return jsonrpc.error(rid, INVALID_PARAMS, "params is not an object")
        try:
            value = self.dispatch(method, cast(JsonObject, params))
        except JsonRpcError as e:
            return jsonrpc.error(rid, e.rpc_code, e.message)
        return jsonrpc.result(rid, value)

    def dispatch(self, method: str, params: JsonObject) -> JsonObject:
        if method == "initialize":
            return self._initialize(params)
        if method == "ping":
            return {}
        if method == "tools/list":
            self._require_initialized()
            listed = self.definitions()
            if self.list_filter is not None:
                listed = self.list_filter(listed)
            return {"tools": cast(list[object], listed)}
        if method == "tools/call":
            self._require_initialized()
            return self._call(params)
        extension = self.extensions.get(method)
        if extension is not None:
            return extension(params)
        raise JsonRpcError(METHOD_NOT_FOUND, "method not found")

    def _require_initialized(self) -> None:
        if not self.initialized:
            raise JsonRpcError(NOT_INITIALIZED, "not initialized")

    def _initialize(self, params: JsonObject) -> JsonObject:
        if params.get("protocolVersion") != jsonrpc.PROTOCOL_VERSION:
            raise JsonRpcError(INVALID_PARAMS, "unsupported protocol version")
        # The client sends notifications/initialized next; a client that skips it but calls
        # is still served, because initialize itself has been answered.
        self.initialized = True
        return {
            "protocolVersion": jsonrpc.PROTOCOL_VERSION,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": self.name, "version": self.version},
        }

    def _call(self, params: JsonObject) -> JsonObject:
        name = params.get("name")
        if type(name) is not str or name not in self.tools:
            raise JsonRpcError(INVALID_PARAMS, "unknown tool")
        tool = self.tools[name]
        arguments = params.get("arguments", {})
        try:
            parsed = tool.input_model.model_validate(arguments)
        except ValidationError:
            return tool_error("BROKER_REQUEST_INVALID", f"the arguments of {name} fail its schema")
        try:
            answer = tool.handler(parsed)
        except ToolFailure as f:
            return tool_error(f.code, f.detail)
        if isinstance(answer, UncheckedResult):
            return tool_result(answer.value, is_error=False)
        try:
            checked = tool.output_model.model_validate(answer)
            # exclude_unset: an optional field the handler left out stays out. Written as
            # null it would fail the contract, which tells absent from null (Step 1b2:
            # an execution's commission is absent until the broker reports one).
            dumped = checked.model_dump(mode="json", exclude_unset=True)
            return tool_result(cast(JsonObject, dumped), is_error=False)
        except (ValidationError, CanonicalJsonError):
            return tool_error("BROKER_CALL_FAILED", _CALL_FAILED_DETAIL)
