"""ibkr-read: the broker contract's read tools the Validator needs, over IB Gateway
(Step 1b0 items 5 to 9; §3.5, §4.9, §6.3).

Seven tools and nothing else: ``get_account``, ``get_positions``, ``get_open_orders``,
``get_completed_orders``, ``get_executions``, ``get_quotes`` and ``resolve_contracts``
(the owner's ruling on Step 1d, 2026-12-22: a leg the Observer picked from Alpaca's chain
carries no IBKR conId, so the Validator asks for it here before it quotes the leg). The
server is built with
``broker_server`` from exactly those handlers, so ``tools/list`` names no write tool, and a
call of one is -32602 (unknown tool). Its one client is the Validator signer (§3.5;
tests/guards/ibkr-read-clients-are-declared.test.ts).

Every call, in this order:

1. The restart window (item 5; ``restart_window``): inside it the call is failed at once
   and the gateway is not touched.
2. The pacing gate (``pacing``): a call that would break a limit is refused before
   anything is sent.
3. The session: if the connection dropped, it is opened again and its health checked
   (item 4). A gateway that opens another account stops the service (item 9; G41).
4. The read, under the call's own deadline (``read_deadline_ms``). A timeout, a refusal
   IBKR sent (``RequestError``), a dropped connection or an answer out of shape is a failed
   read: never an empty list (G18), never sent again (G7).

A failed read is BROKER_CALL_FAILED with fixed text: the contract's tool errors have no
BROKER_READ_FAILED, which is the Validator's code for this answer (§6.3.1). No value from
an answer (an account id, a price) is ever put in an error or a log line.

Records (item 7; G17, G19, §16):

- A quote carries ``src`` ibkr, its ``feed``, ``licence`` IBKR, ``plumbing_only`` false
  and ``receipt_time`` from the injected clock. IBKR's bid and ask ticks carry no event
  time, so ``quote_time`` is null (the Validator holds a quote to its receipt time).
  A live quote with both sides is ``ok``; a quote IBKR marks delayed, frozen or delayed
  frozen, or refuses for want of a live subscription, is ``stale`` with null prices and a
  feed that names what IBKR sent (``ibkr_delayed``, ``ibkr_frozen``,
  ``ibkr_delayed_frozen``): it is refused here and the Validator answers QUOTE_STALE
  (item 3). A live quote without both sides is ``unavailable``.
- The account, a position, an order and an execution carry ``licence`` OWN.
- ``account_ref`` is the configured alias of the paper account (the ``account`` table's
  alias), never the account id: the account id stays in the gateway's zone and this
  service's memory, and is compared, never answered.

``resolve_contracts`` asks IBKR's contract details for each contract by its OCC symbol
(IBKR's ``localSymbol`` of an option, MK-28's padded form), never by a float strike, and
holds the one answer to the requested terms (``same_terms``): no answer, more than one, or
an answer with other terms fails the read (G18), and nothing is retried (G7). A conId once
found is kept for the session, so a second lookup of the contract sends nothing.

What IBKR states that the contract cannot hold is refused, never guessed (a failed read):
a position in anything but an option of the contract table (a stock after assignment, for
one), an order that is not a limit order, a time in force other than DAY or GTC, an order
leg whose open or close IBKR leaves unstated, an amount in a currency other than USD.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final, NoReturn, cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ib_async import IB, RequestError
from ib_async.contract import ComboLeg, Contract, ContractDetails
from ib_async.objects import ExecutionFilter, Fill
from ib_async.order import Order, OrderState, Trade
from ib_async.ticker import Ticker
from pydantic import BaseModel

from granivan_broker_ibkr.contracts import (
    CONTRACT_SPECS,
    IBKR_BROKER_ID,
    ContractRefusedError,
    con_id_of,
    contract_from_ib,
    option_by_con_id,
    option_by_local_symbol,
    same_terms,
    stock_of,
)
from granivan_broker_ibkr.gateway import GatewaySession, ReadTimeoutError
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.numbers import is_absent, price_text, tick_price, tick_size, to_dec
from granivan_broker_ibkr.pacing import PacingGate, PacingRefusedError
from granivan_broker_ibkr.restart_window import in_restart_window
from granivan_broker_ibkr.settings import DailyRestart
from granivan_core.clock import Clock
from granivan_core.contract_id import ContractId, ContractIdError
from granivan_core.decimals import Dec, RoundingMode
from granivan_core.generated.broker_get_completed_orders_input import GetCompletedOrdersInput
from granivan_core.generated.broker_get_executions_input import GetExecutionsInput
from granivan_core.generated.broker_get_quotes_input import GetQuotesInput
from granivan_core.generated.broker_resolve_contracts_input import ResolveContractsInput
from granivan_core.instant import Instant
from granivan_core.mcp.broker import broker_server
from granivan_core.mcp.errors import ToolFailure
from granivan_core.mcp.server import JsonObject, McpServer, ToolAnswer, ToolHandler
from granivan_core.occ_symbol import format_occ_symbol

SERVICE_VERSION: Final = "1b0.0"
BROKER: Final = "ibkr"
LICENCE: Final = "IBKR"
OWN: Final = "OWN"
CURRENCY: Final = "USD"

TOOLS: Final[tuple[str, ...]] = (
    "get_account",
    "get_positions",
    "get_open_orders",
    "get_completed_orders",
    "get_executions",
    "get_quotes",
    "resolve_contracts",
)

# IBKR's market data types (reqMarketDataType): 1 live, 2 frozen, 3 delayed, 4 delayed frozen.
LIVE_DATA: Final = 1
STALE_FEEDS: Final[Mapping[int, str]] = {
    2: "ibkr_frozen",
    3: "ibkr_delayed",
    4: "ibkr_delayed_frozen",
}
LIVE_FEED: Final = "ibkr_realtime"
# IBKR's refusals of a quote for want of a live subscription (the delayed data it offers
# instead is never asked for): 354 not subscribed, 10089/10090 needs a subscription,
# 10167/10168 delayed or not subscribed, 10197 a competing live session holds the data.
NO_LIVE_DATA_CODES: Final = frozenset({354, 10089, 10090, 10167, 10168, 10197})

# The account summary tags read (TotalCashValue: cash; NetLiquidation; AvailableFunds: what
# an options order may draw on, as IBKR states it; G9's preview decides margin, Step 5c2).
TAG_CASH: Final = "TotalCashValue"
TAG_NET_LIQUIDATION: Final = "NetLiquidation"
TAG_BUYING_POWER: Final = "AvailableFunds"

_CLIENT_ORDER_ID: Final = re.compile(r"[A-Za-z0-9_.:-]{1,64}", re.ASCII)
_STATUS: Final[Mapping[str, str]] = {
    "ApiPending": "NEW",
    "PendingSubmit": "NEW",
    "PreSubmitted": "ACCEPTED",
    "Submitted": "ACCEPTED",
    "Filled": "FILLED",
    "PendingCancel": "PENDING_CANCEL",
    "ApiCancelled": "CANCELED",
    "Cancelled": "CANCELED",
    "Inactive": "REJECTED",
}
_TIF: Final = frozenset({"DAY", "GTC"})
_INTENT: Final[Mapping[object, str]] = {"O": "OPEN", "C": "CLOSE", 1: "OPEN", 2: "CLOSE"}
_EXEC_SIDE: Final[Mapping[str, str]] = {"BOT": "BUY", "SLD": "SELL"}
_FLIP: Final[Mapping[str, str]] = {"BUY": "SELL", "SELL": "BUY"}
_EPOCH: Final = datetime(1970, 1, 1, tzinfo=UTC)
_CURSOR: Final = re.compile(r"ibkr-exec:(0|[1-9][0-9]{0,6})", re.ASCII)

# Messages each call sends at most, counted by the pacing gate before it sends any.
_ACCOUNT_MESSAGES: Final = 2  # the summary request and its cancel
_ONE_MESSAGE: Final = 1


class ShapeError(ValueError):
    """An answer from ib_async that is not in the shape this service reads."""


# Everything a read can raise: IBKR's refusal, a dropped or closed connection, a missed
# deadline, and an answer out of shape (ShapeError, ContractRefusedError,
# NumberRefusedError, ContractIdError are ValueErrors).
_READ_ERRORS: Final = (
    RequestError,
    ConnectionError,
    OSError,
    TimeoutError,
    ValueError,
    asyncio.CancelledError,
)


def _call_failed(tool: str, name: str = "ibkr-read") -> NoReturn:
    raise ToolFailure("BROKER_CALL_FAILED", f"{name} could not read {tool}")


def _request_invalid(detail: str) -> NoReturn:
    raise ToolFailure("BROKER_REQUEST_INVALID", detail)


def _instant_of(at: datetime) -> Instant:
    if at.tzinfo is None:
        raise ShapeError("a time without its zone")
    return Instant.from_epoch_micros((at - _EPOCH) // timedelta(microseconds=1))


def _money(value: object) -> JsonObject:
    d = to_dec(value)
    if d.fraction_digits() > 2:
        raise ShapeError("an amount finer than a cent")
    return {"amount": d.to_fixed(2), "currency": CURRENCY}


def _whole(value: object) -> Dec:
    d = to_dec(value)
    if not d.is_integer():
        raise ShapeError("a fractional contract count")
    return d


def _price_form(d: Dec) -> JsonObject:
    return {"currency": CURRENCY, "price": price_text(d)}


def _commission(fill: Fill, exec_id: str) -> JsonObject:
    """``{"commission": ...}``: the commission and fees IBKR reported against this execution
    id (Step 1b2), or ``{}`` while IBKR has reported none (the field is absent): never a
    zero standing in for an absent report.

    The amount is IBKR's own, exact: a fee may carry more digits than a cent, and is never
    rounded here. A report under another execution id, in another currency, or negative is
    an answer out of shape (a failed read)."""
    report = fill.commissionReport
    if not report.execId and report.commissionAndFees is None:
        return {}
    if report.execId != exec_id:
        raise ShapeError("a commission report of another execution")
    if is_absent(report.commissionAndFees):
        return {}
    if report.currency != CURRENCY:
        raise ShapeError("a commission IBKR did not state in USD")
    amount = to_dec(report.commissionAndFees)
    if amount.sign() < 0:
        raise ShapeError("a negative commission")
    money = {"amount": amount.to_fixed(max(2, amount.fraction_digits())), "currency": CURRENCY}
    return {"commission": money}


@dataclass
class _Fault:
    """The service's stop: set when the gateway opens another account (item 9)."""

    error: Health | None = None


class IbkrReadService:
    """The seven read tools over one gateway session."""

    def __init__(
        self,
        *,
        session: GatewaySession,
        clock: Clock,
        account_id: str,
        account_ref: str,
        restart: DailyRestart,
        deadline_ms: int,
        pacing: PacingGate,
        on_stop: Callable[[Health], None] | None = None,
        name: str = "ibkr-read",
    ) -> None:
        # ibkr-orders (Step 1b2) serves the same reads over its own session, by this name.
        self.name = name
        self._session = session
        self._clock = clock
        self._account_id = account_id
        self._account_ref = account_ref
        self._restart = restart
        self._deadline_ms = deadline_ms
        self._pacing = pacing
        self._on_stop = on_stop
        self._fault = _Fault()
        self._details: dict[int, ContractId] = {}
        # Each OCC symbol's conId, as IBKR's contract details stated it (resolve_contracts).
        self._resolved: dict[str, int] = {}

    @property
    def stopped(self) -> Health | None:
        return self._fault.error

    def handlers(self) -> Mapping[str, ToolHandler]:
        return {
            "get_account": self._guarded("get_account", self._account),
            "get_positions": self._guarded("get_positions", self._positions),
            "get_open_orders": self._guarded("get_open_orders", self._open_orders),
            "get_completed_orders": self._guarded("get_completed_orders", self._completed),
            "get_executions": self._guarded("get_executions", self._executions),
            "get_quotes": self._guarded("get_quotes", self._quotes),
            "resolve_contracts": self._guarded("resolve_contracts", self._resolve),
        }

    def server(self) -> McpServer:
        return broker_server(name=self.name, version=SERVICE_VERSION, handlers=self.handlers())

    # ---- the session --------------------------------------------------------------------

    def start(self) -> Health:
        """The start's connect and health check (items 4 and 9)."""
        result = self._session.open()
        if result.state == "wrong_account":
            self._fault.error = result  # the start refuses; there is nothing yet to stop
        return result

    def halt(self, result: Health) -> None:
        """Stop the service: the gateway opened another account (item 9)."""
        self._stop(result)

    def _stop(self, result: Health) -> None:
        self._fault.error = result
        if self._on_stop is not None:
            self._on_stop(result)

    def _ensure_open(self, tool: str) -> None:
        if self._session.ready:
            return
        result = self._session.open()
        if result.state == "wrong_account":
            self._stop(result)
        if not result.healthy:
            _call_failed(tool, self.name)

    # ---- the guard of every call ----------------------------------------------------------

    def _guarded(self, tool: str, read: Callable[[BaseModel], JsonObject]) -> ToolHandler:
        def handler(args: BaseModel) -> ToolAnswer:
            if self._fault.error is not None:
                _call_failed(tool, self.name)
            if in_restart_window(self._clock.now(), self._restart):
                raise ToolFailure(
                    "BROKER_CALL_FAILED",
                    f"{self.name} is inside the gateway's daily restart window",
                )
            answer: JsonObject | None = None
            try:
                answer = read(args)
            except PacingRefusedError:
                raise ToolFailure(
                    "BROKER_CALL_FAILED", f"{self.name} refused the call: a pacing limit"
                ) from None
            except _READ_ERRORS:
                answer = None
            if answer is None:
                _call_failed(tool, self.name)
            return answer

        return handler

    def _run[T](self, tool: str, call: Callable[[IB], Awaitable[T]]) -> T:
        self._ensure_open(tool)
        try:
            return self._session.run(call, self._deadline_ms)
        except ReadTimeoutError:
            _call_failed(tool, self.name)

    def _header(self, at: Instant) -> JsonObject:
        return {"broker": BROKER, "as_of": at.to_canonical()}

    # ---- get_account ----------------------------------------------------------------------

    def _account(self, _args: BaseModel) -> JsonObject:
        self._pacing.admit(_ACCOUNT_MESSAGES)

        async def read(ib: IB) -> dict[tuple[str, str], str]:
            ib.wrapper.acctSummary.clear()
            try:
                await ib.reqAccountSummaryAsync()
            finally:
                ib.cancelAccountSummary()
            values: dict[tuple[str, str], str] = {}
            for v in ib.wrapper.acctSummary.values():
                if v.account != self._account_id:
                    raise ShapeError("a summary of another account")
                values[(v.tag, v.currency)] = v.value
            return values

        values = self._run("get_account", read)
        receipt = self._clock.now()

        def amount(tag: str) -> JsonObject:
            text = values.get((tag, CURRENCY))
            if text is None:
                raise ShapeError("an account value IBKR did not state in USD")
            return _money(text)

        return {
            **self._header(receipt),
            "account_ref": self._account_ref,
            "currency": CURRENCY,
            "cash": amount(TAG_CASH),
            "net_liquidation": amount(TAG_NET_LIQUIDATION),
            "options_buying_power": amount(TAG_BUYING_POWER),
            # IBKR states the options level on its website only (IB-2), not over the API.
            "options_level": None,
            "licence": OWN,
        }

    # ---- get_positions ------------------------------------------------------------------

    def _positions(self, _args: BaseModel) -> JsonObject:
        self._pacing.admit(_ONE_MESSAGE)
        positions = self._run("get_positions", lambda ib: ib.reqPositionsAsync())
        receipt = self._clock.now()
        rows: list[object] = []
        for p in positions:
            if p.account != self._account_id:
                raise ShapeError("a position of another account")
            quantity = _whole(p.position)
            if quantity.is_zero():
                continue  # IBKR reports a position closed today with zero
            contract = contract_from_ib(p.contract)
            # IBKR's average cost of an option is per contract, multiplier included.
            multiplier = Dec.parse(contract.multiplier.amount())
            cost = to_dec(p.avgCost)
            average = cost.divided_by(
                multiplier, cost.fraction_digits() + 2, mode=RoundingMode.HALF_EVEN
            )
            if average.times(multiplier).compare(cost) != 0:
                raise ShapeError("an average cost that is not a whole price")
            rows.append(
                {
                    "contract": contract.to_canonical(),
                    "quantity": quantity.to_string(),
                    "average_price": _price_form(average.abs()),
                    "licence": OWN,
                }
            )
        rows.sort(key=lambda r: str(cast(dict[str, object], r)["contract"]))
        return {**self._header(receipt), "positions": rows}

    # ---- orders -------------------------------------------------------------------------

    async def _contract_of_con_id(self, ib: IB, con_id: int) -> ContractId:
        known = self._details.get(con_id)
        if known is not None:
            return known
        details: list[ContractDetails] = await ib.reqContractDetailsAsync(option_by_con_id(con_id))
        if len(details) != 1 or details[0].contract is None:
            raise ShapeError("a conId that is not one contract")
        cid = contract_from_ib(details[0].contract)
        if cid.broker_ids.get(IBKR_BROKER_ID) != str(con_id):
            raise ShapeError("contract details of another conId")
        self._details[con_id] = cid
        return cid

    async def _legs(self, ib: IB, trade: Trade) -> list[JsonObject]:
        c, o = trade.contract, trade.order
        if c.secType == "OPT":
            intent = _INTENT.get(o.openClose)
            if intent is None:
                raise ShapeError("an order whose open or close IBKR leaves unstated")
            return [
                {
                    "contract": contract_from_ib(c).to_canonical(),
                    "side": o.action,
                    "ratio": 1,
                    "position_intent": intent,
                }
            ]
        if c.secType != "BAG" or not c.comboLegs:
            raise ShapeError("an order of neither an option nor a combination")
        legs: list[JsonObject] = []
        combo: list[ComboLeg] = c.comboLegs
        for leg in combo:
            intent = _INTENT.get(leg.openClose)
            if intent is None:
                intent = _INTENT.get(o.openClose)
            if intent is None or leg.action not in _FLIP or leg.ratio < 1:
                raise ShapeError("a combination leg IBKR leaves unstated")
            side = leg.action if o.action == "BUY" else _FLIP[leg.action]
            contract = await self._contract_of_con_id(ib, leg.conId)
            legs.append(
                {
                    "contract": contract.to_canonical(),
                    "side": side,
                    "ratio": leg.ratio,
                    "position_intent": intent,
                }
            )
        return legs

    async def order_record(self, ib: IB, trade: Trade, at: Instant, updated: Instant) -> JsonObject:
        """One order as the contract states it (ibkr-orders, Step 1b2, maps its reads here)."""
        return await self._order(ib, trade, at, updated)

    async def contract_of_con_id(self, ib: IB, con_id: int) -> ContractId:
        """A conId's ContractId from IBKR's contract details, read once and kept."""
        return await self._contract_of_con_id(ib, con_id)

    def guarded(self, tool: str, read: Callable[[BaseModel], JsonObject]) -> ToolHandler:
        """A read handler with this service's guard: stop, restart window, pacing, errors."""
        return self._guarded(tool, read)

    def run_read[T](self, tool: str, call: Callable[[IB], Awaitable[T]]) -> T:
        """``call`` on the session (opened again, with its health check, if it dropped)."""
        return self._run(tool, call)

    async def _order(self, ib: IB, trade: Trade, at: Instant, updated: Instant) -> JsonObject:
        o, s = trade.order, trade.orderStatus
        if o.account != self._account_id:
            raise ShapeError("an order of another account")
        if o.orderType != "LMT" or o.tif not in _TIF or o.action not in _FLIP:
            raise ShapeError("an order the contract cannot state")
        status = _STATUS.get(s.status)
        if status is None:
            raise ShapeError("an order status this service does not read")
        # A completed order's status carries no fill count; its order does (filledQuantity).
        filled = _whole(s.filled if s.filled is not None else o.filledQuantity)
        quantity = _whole(o.totalQuantity)
        if status == "ACCEPTED" and not filled.is_zero():
            status = "PARTIALLY_FILLED"
        limit = to_dec(o.lmtPrice)
        # A combination's net limit is signed (negative: a credit); an option's is not.
        pays = (o.action == "BUY") == (limit.sign() >= 0)
        ref = o.orderRef
        return {
            "client_order_id": ref if _CLIENT_ORDER_ID.fullmatch(ref) else f"ibkr:perm:{o.permId}",
            "broker_order_id": str(o.permId),
            "status": status,
            "legs": cast(list[object], await self._legs(ib, trade)),
            "quantity": quantity.to_string(),
            "filled_quantity": filled.to_string(),
            "net_limit": _price_form(limit.abs()),
            "price_effect": "DEBIT" if pays else "CREDIT",
            "time_in_force": o.tif,
            "source": "CLIENT",
            "source_raw": None,
            "submitted_at": at.to_canonical(),
            "updated_at": updated.to_canonical(),
            "licence": OWN,
        }

    def _open_orders(self, _args: BaseModel) -> JsonObject:
        self._pacing.admit(_ONE_MESSAGE)
        at_holder: list[Instant] = []

        async def read(ib: IB) -> list[JsonObject]:
            trades = await ib.reqAllOpenOrdersAsync()
            at = self._clock.now()
            at_holder.append(at)
            return [await self._order(ib, t, at, at) for t in trades if t.order.permId]

        orders = self._run("get_open_orders", read)
        receipt = at_holder[0]
        orders.sort(key=lambda r: str(r["broker_order_id"]))
        return {**self._header(receipt), "orders": cast(list[object], orders)}

    def _completed(self, args: BaseModel) -> JsonObject:
        a = cast(GetCompletedOrdersInput, args)
        since = Instant.parse_rfc3339(a.since, sub_micro="REFUSE")
        self._pacing.admit(_ONE_MESSAGE)
        at_holder: list[Instant] = []

        async def read(ib: IB) -> list[JsonObject]:
            times = capture_completed_times(ib)
            times.clear()
            trades = await ib.reqCompletedOrdersAsync(apiOnly=False)
            at = self._clock.now()
            at_holder.append(at)
            out: list[JsonObject] = []
            for t in trades:
                done = completed_time(times.get(t.order.permId))
                if done.micros_since(since) < 0:
                    continue
                out.append(await self._order(ib, t, done, done))
            return out

        orders = self._run("get_completed_orders", read)
        orders.sort(key=lambda r: str(r["broker_order_id"]))
        return {**self._header(at_holder[0]), "orders": cast(list[object], orders)}

    # ---- get_executions -------------------------------------------------------------------

    def _executions(self, args: BaseModel) -> JsonObject:
        a = cast(GetExecutionsInput, args)
        start = 0
        if a.cursor is not None:
            m = _CURSOR.fullmatch(a.cursor)
            if m is None:
                _request_invalid("a cursor this service did not give")
            start = int(m.group(1))
        self._pacing.admit(_ONE_MESSAGE)
        fills: list[Fill] = self._run(
            "get_executions", lambda ib: ib.reqExecutionsAsync(ExecutionFilter())
        )
        receipt = self._clock.now()
        rows: list[tuple[Instant, str, JsonObject]] = []
        for f in fills:
            e = f.execution
            if f.contract.secType == "BAG":
                continue  # a combination's summary row; its legs are the executions
            if e.acctNumber != self._account_id:
                raise ShapeError("an execution of another account")
            side = _EXEC_SIDE.get(e.side)
            if side is None:
                raise ShapeError("an execution side IBKR did not state")
            at = _instant_of(e.time)
            ref = e.orderRef
            rows.append(
                (
                    at,
                    e.execId,
                    {
                        "execution_id": e.execId,
                        "client_order_id": ref
                        if _CLIENT_ORDER_ID.fullmatch(ref)
                        else f"ibkr:perm:{e.permId}",
                        "broker_order_id": str(e.permId),
                        "contract": contract_from_ib(f.contract).to_canonical(),
                        "side": side,
                        "quantity": _whole(e.shares).to_string(),
                        "price": _price_form(to_dec(e.price)),
                        "at": at.to_canonical(),
                        "corrects_execution_id": None,
                        "licence": OWN,
                    }
                    | _commission(f, e.execId),
                )
            )
        rows.sort(key=lambda r: (r[0].to_canonical(), r[1]))
        if start > len(rows):
            _request_invalid("a cursor past the day's executions")
        return {
            **self._header(receipt),
            "executions": [r[2] for r in rows[start:]],
            "next_cursor": f"ibkr-exec:{len(rows)}",
        }

    # ---- get_quotes ---------------------------------------------------------------------

    def _quotes(self, args: BaseModel) -> JsonObject:
        a = cast(GetQuotesInput, args)
        asked: list[ContractId] = []
        con_ids: list[int] = []
        for form in a.contracts:
            try:
                cid = ContractId.parse(form.model_dump(mode="json"))
                con_id = con_id_of(cid)
            except (ContractIdError, ContractRefusedError):
                _request_invalid("a contract outside ibkr-read's contract table or without a conId")
            if con_id not in con_ids:
                con_ids.append(con_id)
                asked.append(cid)
        symbols: list[str] = []
        for u in a.underlyings:
            if u.root not in CONTRACT_SPECS:
                _request_invalid("an underlying outside ibkr-read's contract table")
            if u.root not in symbols:
                symbols.append(u.root)
        unknown = [c for c in con_ids if c not in self._details]
        messages = 1 + len(unknown) + len(con_ids) + len(symbols)
        self._pacing.admit(messages, [f"opt:{c}" for c in con_ids] + [f"stk:{s}" for s in symbols])

        async def read(ib: IB) -> tuple[list[object], list[object]]:
            ib.reqMarketDataType(LIVE_DATA)
            for cid, con_id in zip(asked, con_ids, strict=True):
                if not same_terms(cid, await self._contract_of_con_id(ib, con_id)):
                    raise _TermsDifferError
            option_contracts = [option_by_con_id(c) for c in con_ids]
            stock_contracts = [stock_of(s) for s in symbols]
            snaps = await asyncio.gather(
                *(_snapshot(ib, c) for c in [*option_contracts, *stock_contracts]),
                return_exceptions=True,
            )
            return cast(list[object], snaps[: len(con_ids)]), cast(
                list[object], snaps[len(con_ids) :]
            )

        try:
            option_snaps, stock_snaps = self._run("get_quotes", read)
        except _TermsDifferError:
            _request_invalid("a contract's terms differ from IBKR's for its conId")
        receipt = self._clock.now()
        options: list[object] = []
        for cid, con_id, snap in zip(asked, con_ids, option_snaps, strict=True):
            contract = cid.to_canonical()
            contract["broker_ids"] = dict(
                sorted({**cid.broker_ids, IBKR_BROKER_ID: str(con_id)}.items())
            )
            options.append({"contract": contract, **_quote_record(snap, receipt)})
        unders: list[object] = [
            {"symbol": s, **_quote_record(snap, receipt)}
            for s, snap in zip(symbols, stock_snaps, strict=True)
        ]
        return {
            **self._header(receipt),
            "option_quotes": options,
            "underlying_quotes": unders,
        }

    # ---- resolve_contracts -----------------------------------------------------------

    def _resolve(self, args: BaseModel) -> JsonObject:
        a = cast(ResolveContractsInput, args)
        asked: list[tuple[ContractId, str]] = []
        for form in a.contracts:
            try:
                cid = ContractId.parse(form.model_dump(mode="json"))
                spec = CONTRACT_SPECS.get(cid.underlying)
                if spec is None or cid.root != spec.root:
                    raise ContractRefusedError("an underlying outside the contract table")
                symbol = format_occ_symbol(cid.to_occ_symbol(), "PADDED")
            except (ContractIdError, ContractRefusedError, ValueError):
                _request_invalid("a contract outside ibkr-read's contract table")
            asked.append((cid, symbol))
        unknown: list[str] = []
        for _cid, symbol in asked:
            if symbol not in self._resolved and symbol not in unknown:
                unknown.append(symbol)
        if unknown:
            self._pacing.admit(len(unknown))

        async def read(ib: IB) -> dict[str, ContractId]:
            found: dict[str, ContractId] = {}
            for symbol in unknown:
                contract = option_by_local_symbol(symbol)
                details: list[ContractDetails] = await ib.reqContractDetailsAsync(contract)
                if len(details) != 1 or details[0].contract is None:
                    raise ShapeError("an OCC symbol that is not one contract at IBKR")
                found[symbol] = contract_from_ib(details[0].contract)
            return found

        found = self._run("resolve_contracts", read) if unknown else {}
        receipt = self._clock.now()
        for cid, symbol in asked:
            ibkr = found.get(symbol)
            if ibkr is not None:
                if not same_terms(cid, ibkr):
                    raise ShapeError("IBKR's contract for the symbol has other terms")
                con_id = int(ibkr.broker_ids[IBKR_BROKER_ID])
                self._resolved[symbol] = con_id
                self._details.setdefault(con_id, ibkr)
        out: list[object] = []
        for cid, symbol in asked:
            con_id = self._resolved[symbol]
            named = cid.broker_ids.get(IBKR_BROKER_ID)
            if named is not None and named != str(con_id):
                _request_invalid("a contract names another IBKR conId than IBKR's for its terms")
            contract = cid.to_canonical()
            contract["broker_ids"] = dict(
                sorted({**cid.broker_ids, IBKR_BROKER_ID: str(con_id)}.items())
            )
            out.append(contract)
        return {**self._header(receipt), "contracts": out}


class _TermsDifferError(Exception):
    """A requested contract whose terms are not IBKR's for its conId."""


async def _snapshot(ib: IB, contract: Contract) -> Ticker:
    tickers = await ib.reqTickersAsync(contract)
    if len(tickers) != 1:
        raise ShapeError("a snapshot that is not one ticker")
    return tickers[0]


def _empty_quote() -> JsonObject:
    return {"bid": None, "ask": None, "bid_size": None, "ask_size": None, "quote_time": None}


def _tags(feed: str, quality: str, receipt: Instant) -> JsonObject:
    return {
        "src": BROKER,
        "feed": feed,
        "licence": LICENCE,
        "quality": quality,
        "plumbing_only": False,
        "receipt_time": receipt.to_canonical(),
    }


def _quote_record(snap: object, receipt: Instant) -> JsonObject:
    """One leg's VenueQuote, or a refusal of it (stale), or a failed read (raised)."""
    if isinstance(snap, RequestError):
        if snap.code in NO_LIVE_DATA_CODES:
            return {"currency": CURRENCY, **_empty_quote(), **_tags(LIVE_FEED, "stale", receipt)}
        raise snap
    if isinstance(snap, BaseException):
        raise snap
    ticker = cast(Ticker, snap)
    data_type = ticker.marketDataType
    stale_feed = None if data_type is None else STALE_FEEDS.get(int(data_type))
    if stale_feed is not None:
        return {"currency": CURRENCY, **_empty_quote(), **_tags(stale_feed, "stale", receipt)}
    if ticker.marketDataType != LIVE_DATA:
        raise ShapeError("a market data type IBKR does not define")
    bid, ask = tick_price(ticker.bid), tick_price(ticker.ask)
    if bid is None or ask is None:
        return {"currency": CURRENCY, **_empty_quote(), **_tags(LIVE_FEED, "unavailable", receipt)}
    if bid.compare(ask) > 0:
        raise ShapeError("a crossed quote")
    bid_size, ask_size = tick_size(ticker.bidSize), tick_size(ticker.askSize)
    return {
        "currency": CURRENCY,
        "bid": price_text(bid),
        "ask": price_text(ask),
        "bid_size": None if bid_size is None else bid_size.to_string(),
        "ask_size": None if ask_size is None else ask_size.to_string(),
        "quote_time": None,
        **_tags(LIVE_FEED, "ok", receipt),
    }


# ---- completed orders' times ----------------------------------------------------------------

_TIMES_ATTR: Final = "_granivan_completed_times"


def capture_completed_times(ib: IB) -> dict[int, str]:
    """IBKR's completed time of each completed order, by permId.

    ib_async keeps a completed order's status but drops ``OrderState.completedTime``; this
    wraps the wrapper's ``completedOrder`` callback once per connection to keep it.
    """
    wrapper = ib.wrapper
    held = cast(dict[int, str] | None, getattr(wrapper, _TIMES_ATTR, None))
    if held is not None:
        return held
    times: dict[int, str] = {}
    original = wrapper.completedOrder

    def capture(contract: Contract, order: Order, state: OrderState) -> None:
        if state.completedTime:
            times[order.permId] = state.completedTime
        original(contract, order, state)

    setattr(wrapper, "completedOrder", capture)  # noqa: B010 - an instance's callback
    setattr(wrapper, _TIMES_ATTR, times)
    return times


_COMPLETED_TIME: Final = re.compile(
    r"(?P<d>[0-9]{8})[ -](?P<h>[0-9]{2}):(?P<m>[0-9]{2}):(?P<s>[0-9]{2})"
    r"(?: (?P<z>[A-Za-z_/+-]{1,40}))?",
    re.ASCII,
)


def completed_time(text: str | None) -> Instant:
    """IBKR's ``completedTime``, ``YYYYMMDD HH:MM:SS <IANA zone>``, as an Instant."""
    if text is None:
        raise ShapeError("a completed order without its completed time")
    m = _COMPLETED_TIME.fullmatch(text.strip())
    if m is None:
        raise ShapeError("a completed time in a form this service does not read")
    zone_name = m.group("z") or "UTC"
    try:
        zone = ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise ShapeError("a completed time in a zone this service does not know") from None
    d = m.group("d")
    local = datetime(
        int(d[0:4]),
        int(d[4:6]),
        int(d[6:8]),
        int(m.group("h")),
        int(m.group("m")),
        int(m.group("s")),
        tzinfo=zone,
    )
    return _instant_of(local)
