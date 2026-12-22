"""The broker contract on the MCP framework (Step 1a): its pins, models and typed client.

The pins are the generated granivan_core/generated/broker_tools.json (a copy of
packages/core/schemas/generated/broker-tools.json, written by `npm run schemas:generate`);
the classification table and the models are granivan_core.generated.broker_tools. A broker
service (the fake of Step 1a, the real ones of Steps 1b, 1b2 and 5a) builds its McpServer
with ``broker_server``; a Python caller connects with ``BrokerClient``.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from functools import cache
from importlib import resources
from typing import Final, TypeVar, cast

from pydantic import BaseModel

from granivan_core.generated.broker_cancel_order_output import CancelOrderOutput
from granivan_core.generated.broker_get_account_output import GetAccountOutput
from granivan_core.generated.broker_get_activities_output import GetActivitiesOutput
from granivan_core.generated.broker_get_completed_orders_output import GetCompletedOrdersOutput
from granivan_core.generated.broker_get_executions_output import GetExecutionsOutput
from granivan_core.generated.broker_get_market_hours_output import GetMarketHoursOutput
from granivan_core.generated.broker_get_open_orders_output import GetOpenOrdersOutput
from granivan_core.generated.broker_get_option_chain_output import GetOptionChainOutput
from granivan_core.generated.broker_get_order_output import GetOrderOutput
from granivan_core.generated.broker_get_positions_output import GetPositionsOutput
from granivan_core.generated.broker_get_quotes_output import GetQuotesOutput
from granivan_core.generated.broker_get_untracked_orders_output import GetUntrackedOrdersOutput
from granivan_core.generated.broker_place_order_output import PlaceOrderOutput
from granivan_core.generated.broker_preview_order_output import PreviewOrderOutput
from granivan_core.generated.broker_replace_order_output import ReplaceOrderOutput
from granivan_core.generated.broker_resolve_contracts_output import ResolveContractsOutput
from granivan_core.generated.broker_tools import BROKER_TOOL_TABLE
from granivan_core.mcp.client import DEFAULT_TIMEOUT_MS, McpClient
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.pins import PinTable, load_pins
from granivan_core.mcp.server import ExtensionHandler, McpServer, ServedTool, ToolHandler
from granivan_core.mcp.transport import ClientTransport

BROKER_TOOLS_FORMAT: Final = "granivan.broker-tools/1"
BROKER_TOOL_NAMES: Final[tuple[str, ...]] = tuple(row[0] for row in BROKER_TOOL_TABLE)
READ_TOOLS: Final[frozenset[str]] = frozenset(r[0] for r in BROKER_TOOL_TABLE if r[1] == "read")
WRITE_TOOLS: Final[frozenset[str]] = frozenset(r[0] for r in BROKER_TOOL_TABLE if r[1] == "write")
# The market-data reads (Step 1b): what a read service of market data only serves
# (alpaca-read, OD-98), and what MarketDataContractSuite checks.
MARKET_DATA_TOOLS: Final[frozenset[str]] = frozenset(
    {"get_option_chain", "get_quotes", "get_market_hours"}
)
BROKER_TOOL_MODELS: Final[Mapping[str, tuple[type[BaseModel], type[BaseModel]]]] = {
    name: (inp, out) for name, _kind, inp, out in BROKER_TOOL_TABLE
}

M = TypeVar("M", bound=BaseModel)


def broker_pins_text() -> str:
    """The generated pins file, as shipped in the granivan_core package."""
    return (
        resources.files("granivan_core.generated").joinpath("broker_tools.json").read_text("utf-8")
    )


def load_broker_pins(text: str) -> PinTable:
    table = [(name, kind) for name, kind, _i, _o in BROKER_TOOL_TABLE]
    return load_pins(text, expected_format=BROKER_TOOLS_FORMAT, table=table)


@cache
def broker_pins() -> PinTable:
    """The broker pin table; every pin's id is recomputed before it is served or trusted."""
    pins = load_broker_pins(broker_pins_text())
    for name in BROKER_TOOL_NAMES:
        pins.check_pin(name)
    return pins


def broker_server(
    *,
    name: str,
    version: str,
    handlers: Mapping[str, ToolHandler],
    pins: PinTable | None = None,
    extensions: Mapping[str, ExtensionHandler] | None = None,
) -> McpServer:
    """An McpServer for the broker contract. A handler whose tool the table does not name
    stops it (BROKER_TOOL_UNCLASSIFIED); a pin that drifted stops it (BROKER_TOOL_DRIFT)."""
    table = broker_pins() if pins is None else pins
    tools: dict[str, ServedTool] = {}
    for tool, handler in handlers.items():
        models = BROKER_TOOL_MODELS.get(tool)
        if models is None:
            raise BrokerContractError(
                "BROKER_TOOL_UNCLASSIFIED", f"tool {tool} is not in the table"
            )
        tools[tool] = ServedTool(tool, models[0], models[1], handler)
    return McpServer(name=name, version=version, pins=table, tools=tools, extensions=extensions)


class BrokerClient:
    """A typed client of the broker contract. ``start()`` runs the gate; then one method per
    tool, each answering its generated output model or raising BrokerContractError."""

    def __init__(
        self,
        transport: ClientTransport,
        *,
        needed: Iterable[str] = BROKER_TOOL_NAMES,
        client_name: str = "granivan-broker-client",
        timeout_ms: int = DEFAULT_TIMEOUT_MS,
        pins: PinTable | None = None,
        extension_prefixes: Sequence[str] = (),
        client_token: str | None = None,
    ) -> None:
        self.mcp = McpClient(
            transport,
            pins=broker_pins() if pins is None else pins,
            models=BROKER_TOOL_MODELS,
            needed=needed,
            client_name=client_name,
            timeout_ms=timeout_ms,
            extension_prefixes=extension_prefixes,
            client_token=client_token,
        )

    def start(self) -> BrokerClient:
        self.mcp.start()
        return self

    def close(self) -> None:
        self.mcp.close()

    def _call(self, name: str, args: Mapping[str, object], out: type[M]) -> M:
        answer = self.mcp.call(name, args)
        if not isinstance(answer, out):  # the table pairs each tool with this model
            raise BrokerContractError("BROKER_RESPONSE_INVALID", f"{name} answered another model")
        return answer

    def call(self, name: str, args: Mapping[str, object]) -> BaseModel:
        return self.mcp.call(name, args)

    def get_account(self) -> GetAccountOutput:
        return self._call("get_account", {}, GetAccountOutput)

    def get_positions(self) -> GetPositionsOutput:
        return self._call("get_positions", {}, GetPositionsOutput)

    def get_open_orders(self) -> GetOpenOrdersOutput:
        return self._call("get_open_orders", {}, GetOpenOrdersOutput)

    def get_completed_orders(self, since: str) -> GetCompletedOrdersOutput:
        return self._call("get_completed_orders", {"since": since}, GetCompletedOrdersOutput)

    def get_option_chain(self, underlying: str, expiry: str) -> GetOptionChainOutput:
        args = {"underlying": underlying, "expiry": expiry}
        return self._call("get_option_chain", args, GetOptionChainOutput)

    def get_quotes(
        self, contracts: Sequence[Mapping[str, object]], underlyings: Sequence[str]
    ) -> GetQuotesOutput:
        args = {"contracts": [dict(c) for c in contracts], "underlyings": list(underlyings)}
        return self._call("get_quotes", cast(dict[str, object], args), GetQuotesOutput)

    def resolve_contracts(
        self, contracts: Sequence[Mapping[str, object]]
    ) -> ResolveContractsOutput:
        args: dict[str, object] = {"contracts": [dict(c) for c in contracts]}
        return self._call("resolve_contracts", args, ResolveContractsOutput)

    def get_activities(self, since: str) -> GetActivitiesOutput:
        return self._call("get_activities", {"since": since}, GetActivitiesOutput)

    def get_executions(self, cursor: str | None) -> GetExecutionsOutput:
        return self._call("get_executions", {"cursor": cursor}, GetExecutionsOutput)

    def get_untracked_orders(self, known: Sequence[str]) -> GetUntrackedOrdersOutput:
        args: dict[str, object] = {"known_client_order_ids": list(known)}
        return self._call("get_untracked_orders", args, GetUntrackedOrdersOutput)

    def get_market_hours(self, date: str) -> GetMarketHoursOutput:
        return self._call("get_market_hours", {"date": date}, GetMarketHoursOutput)

    def get_order(self, client_order_id: str) -> GetOrderOutput:
        return self._call("get_order", {"client_order_id": client_order_id}, GetOrderOutput)

    def preview_order(self, order: Mapping[str, object]) -> PreviewOrderOutput:
        return self._call("preview_order", {"order": dict(order)}, PreviewOrderOutput)

    def place_order(self, order: Mapping[str, object]) -> PlaceOrderOutput:
        return self._call("place_order", {"order": dict(order)}, PlaceOrderOutput)

    def cancel_order(self, client_order_id: str) -> CancelOrderOutput:
        return self._call("cancel_order", {"client_order_id": client_order_id}, CancelOrderOutput)

    def replace_order(
        self,
        client_order_id: str,
        new_client_order_id: str,
        quantity: str,
        net_limit: Mapping[str, object],
    ) -> ReplaceOrderOutput:
        args: dict[str, object] = {
            "client_order_id": client_order_id,
            "new_client_order_id": new_client_order_id,
            "quantity": quantity,
            "net_limit": dict(net_limit),
        }
        return self._call("replace_order", args, ReplaceOrderOutput)
