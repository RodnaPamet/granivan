# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

"""The broker tools of packages/core/schemas/broker-tools.ts; the pins are broker_tools.json."""

from __future__ import annotations

from pydantic import BaseModel

from granivan_core.generated.broker_cancel_order_input import CancelOrderInput
from granivan_core.generated.broker_cancel_order_output import CancelOrderOutput
from granivan_core.generated.broker_get_account_input import GetAccountInput
from granivan_core.generated.broker_get_account_output import GetAccountOutput
from granivan_core.generated.broker_get_activities_input import GetActivitiesInput
from granivan_core.generated.broker_get_activities_output import GetActivitiesOutput
from granivan_core.generated.broker_get_completed_orders_input import GetCompletedOrdersInput
from granivan_core.generated.broker_get_completed_orders_output import GetCompletedOrdersOutput
from granivan_core.generated.broker_get_executions_input import GetExecutionsInput
from granivan_core.generated.broker_get_executions_output import GetExecutionsOutput
from granivan_core.generated.broker_get_market_hours_input import GetMarketHoursInput
from granivan_core.generated.broker_get_market_hours_output import GetMarketHoursOutput
from granivan_core.generated.broker_get_open_orders_input import GetOpenOrdersInput
from granivan_core.generated.broker_get_open_orders_output import GetOpenOrdersOutput
from granivan_core.generated.broker_get_option_chain_input import GetOptionChainInput
from granivan_core.generated.broker_get_option_chain_output import GetOptionChainOutput
from granivan_core.generated.broker_get_order_input import GetOrderInput
from granivan_core.generated.broker_get_order_output import GetOrderOutput
from granivan_core.generated.broker_get_positions_input import GetPositionsInput
from granivan_core.generated.broker_get_positions_output import GetPositionsOutput
from granivan_core.generated.broker_get_quotes_input import GetQuotesInput
from granivan_core.generated.broker_get_quotes_output import GetQuotesOutput
from granivan_core.generated.broker_get_untracked_orders_input import GetUntrackedOrdersInput
from granivan_core.generated.broker_get_untracked_orders_output import GetUntrackedOrdersOutput
from granivan_core.generated.broker_place_order_input import PlaceOrderInput
from granivan_core.generated.broker_place_order_output import PlaceOrderOutput
from granivan_core.generated.broker_preview_order_input import PreviewOrderInput
from granivan_core.generated.broker_preview_order_output import PreviewOrderOutput
from granivan_core.generated.broker_replace_order_input import ReplaceOrderInput
from granivan_core.generated.broker_replace_order_output import ReplaceOrderOutput
from granivan_core.generated.broker_resolve_contracts_input import ResolveContractsInput
from granivan_core.generated.broker_resolve_contracts_output import ResolveContractsOutput

BROKER_TOOL_TABLE: tuple[tuple[str, str, type[BaseModel], type[BaseModel]], ...] = (
    ("get_account", "read", GetAccountInput, GetAccountOutput),
    ("get_positions", "read", GetPositionsInput, GetPositionsOutput),
    ("get_open_orders", "read", GetOpenOrdersInput, GetOpenOrdersOutput),
    ("get_completed_orders", "read", GetCompletedOrdersInput, GetCompletedOrdersOutput),
    ("get_option_chain", "read", GetOptionChainInput, GetOptionChainOutput),
    ("get_quotes", "read", GetQuotesInput, GetQuotesOutput),
    ("resolve_contracts", "read", ResolveContractsInput, ResolveContractsOutput),
    ("get_activities", "read", GetActivitiesInput, GetActivitiesOutput),
    ("get_executions", "read", GetExecutionsInput, GetExecutionsOutput),
    ("get_untracked_orders", "read", GetUntrackedOrdersInput, GetUntrackedOrdersOutput),
    ("get_market_hours", "read", GetMarketHoursInput, GetMarketHoursOutput),
    ("get_order", "read", GetOrderInput, GetOrderOutput),
    ("preview_order", "read", PreviewOrderInput, PreviewOrderOutput),
    ("place_order", "write", PlaceOrderInput, PlaceOrderOutput),
    ("cancel_order", "write", CancelOrderInput, CancelOrderOutput),
    ("replace_order", "write", ReplaceOrderInput, ReplaceOrderOutput),
)
