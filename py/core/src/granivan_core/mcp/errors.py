"""The typed errors of the MCP framework (Step 1a).

Every refusal the framework raises is a ``BrokerContractError`` whose code is one of the
broker contract's codes (architecture §6.3.1, packages/core/src/errors.ts). ``detail`` is
fixed text plus a tool or method name: never a value taken from a request or a response
(no account reference, no key, no price).

JSON-RPC 2.0 error codes are the protocol's own numbers; they travel in a JSON-RPC error
object, never in a tool result.
"""

from __future__ import annotations

from typing import Final, Literal, get_args

from granivan_core.errors import GranivanError

BrokerCode = Literal[
    "BROKER_TOOL_UNCLASSIFIED",
    "BROKER_TOOL_DRIFT",
    "BROKER_REQUEST_INVALID",
    "BROKER_CLIENT_ORDER_ID_REUSED",
    "BROKER_ORDER_NOT_FOUND",
    "BROKER_ORDER_REJECTED",
    "BROKER_CALL_FAILED",
    "BROKER_RESPONSE_INVALID",
    "GATEWAY_RESTART_WINDOW",
    "GATEWAY_NOT_STARTED",
    "GATEWAY_UNHEALTHY",
]
BROKER_CODES: Final[frozenset[str]] = frozenset(get_args(BrokerCode))

# The codes a tool result with isError: true may carry (BROKER_TOOL_ERROR_CODES in
# packages/core/schemas/broker-contract.ts; the generated BrokerToolError holds the same set).
# GATEWAY_RESTART_WINDOW, GATEWAY_NOT_STARTED and GATEWAY_UNHEALTHY (Step 1b2): a write
# refused before anything reached the broker; BROKER_CALL_FAILED on a write is an outcome
# not known (broker-contract.ts says what each code says about a send).
ToolErrorCode = Literal[
    "BROKER_REQUEST_INVALID",
    "BROKER_CLIENT_ORDER_ID_REUSED",
    "BROKER_ORDER_NOT_FOUND",
    "BROKER_ORDER_REJECTED",
    "BROKER_CALL_FAILED",
    "GATEWAY_RESTART_WINDOW",
    "GATEWAY_NOT_STARTED",
    "GATEWAY_UNHEALTHY",
]
TOOL_ERROR_CODES: Final[frozenset[str]] = frozenset(get_args(ToolErrorCode))

# JSON-RPC 2.0 and MCP error codes (the wire spec, "MCP methods").
PARSE_ERROR: Final = -32700
INVALID_REQUEST: Final = -32600
METHOD_NOT_FOUND: Final = -32601
INVALID_PARAMS: Final = -32602
INTERNAL_ERROR: Final = -32603
NOT_INITIALIZED: Final = -32002


class BrokerContractError(GranivanError):
    """A refusal of the broker contract, raised by the client, the server or the pins.

    ``code`` is the GranivanError field; ``broker_code`` is the same value, typed as one of
    the broker codes."""

    def __init__(self, code: BrokerCode, detail: str | None = None) -> None:
        super().__init__(code, detail)
        self.broker_code: BrokerCode = code


class BrokerToolRefusedError(BrokerContractError):
    """The remote answered a tools/call with ``isError: true`` and a valid BrokerToolError.

    The remote's ``detail`` is kept apart in ``remote_detail``; it is fixed text by the
    contract, but it is the remote's text, so it never becomes this error's message.
    """

    remote_detail: str

    def __init__(self, code: ToolErrorCode, tool: str, remote_detail: str) -> None:
        super().__init__(code, f"the remote refused {tool}")
        self.remote_detail = remote_detail


class ToolFailure(Exception):  # noqa: N818 (a signal a handler raises, not an error of this process)
    """Raised by a server tool handler: the call answers ``isError: true`` with this body."""

    def __init__(self, code: ToolErrorCode, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code: ToolErrorCode = code
        self.detail = detail


class JsonRpcError(Exception):
    """A JSON-RPC error a server answers with (never a tool's contract error)."""

    def __init__(self, code: int, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.rpc_code = code
        self.message = message
