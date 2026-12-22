"""ibkr-orders: the broker contract's order tools over IB Gateway, for one client, the
Executor (Step 1b2; §3.2 VAULT, §3.5, §4.8, §6.4; G5 to G8, G11).

**The tool table (default deny, §3.5).** ``ORDER_TOOLS`` lists every tool the service
serves with its kind; the start refuses (BROKER_TOOL_UNCLASSIFIED) if a handler is not in
it, or a kind differs from the contract's classification table. Eight reads and three
writes, nothing else: no generic request tool, no global cancel (``reqGlobalCancel`` is
never called; a cancel names one client order id). ``preview_order``
answers ``UNSUPPORTED`` until Step 5c2 builds WhatIf (the Validator applies the Phase 1
margin rule, Step 1d); the service never sends ``whatIf``.

**The session.** One gateway session on ``client_ids.orders`` (§6.4.1: fixed, so an order
stays modifiable across restarts; only the clientId that placed an order may change it),
opened read-write, with the health check at start and on every reconnect (Step 1b0). The
reads are ibkr-read's own code (``IbkrReadService``) on this session, named ibkr-orders:
the Executor takes its VenueQuote (each leg's quote, class ``IBKR``, a delayed or frozen
quote a stale record) and the reconciler's reads (Steps 1e, 1e2) from here, the only
broker service its zone reaches (§3.5). On paper ``client_ids.orders`` is the gateway's
master API client id (``settings``; the owner's ruling of 2026-12-22), so the reads of the
open and completed orders and the executions show the orders of every clientId; a write
still changes only an order this clientId placed.

**The account and activities (the owner's ruling of 2026-12-22 on Step 1e2: "Yes,
follow-up on 1b2").** ``get_account`` is ibkr-read's own read (cash ``TotalCashValue``,
net liquidation, options buying power ``AvailableFunds``, class OWN), so the reconciler
can write the reconciled account for the Observer. ``get_activities`` is **not** served:
the contract's Activity is an assignment, exercise, expiry or option trade with the
broker's own activity id and type code, and the TWS API that ib_async speaks has no such
feed. It delivers orders, executions (with their commissions), positions and account
values; none of IBKR's documented API callbacks states an assignment, an exercise or an
expiry as such (IBKR states them in its statements, a separate service with its own host
and token). An activity built from a position change would be a guess (G8), so the
reconciler keeps reading an unexplained position change as a break (Step 1e2).

**A write**, in this order:

1. The restart window (item 6): inside it every write answers GATEWAY_RESTART_WINDOW
   and nothing reaches the gateway.
2. The request, checked and built (``bag.build_bag``; BROKER_REQUEST_INVALID, nothing
   sent). A client order id this session has already sent is BROKER_CLIENT_ORDER_ID_REUSED
   (IBKR does not deduplicate on orderRef; the journal's reservation is what prevents a
   second send, §6.4.2: this check is a second guard only, and holds for one session).
3. The session: a dropped session is opened again with its health check; a failure is
   GATEWAY_NOT_STARTED or GATEWAY_UNHEALTHY, nothing sent. Another account stops the
   service.
4. Reads before the first byte: each leg's contract details, held to the request's terms
   (a conId of another contract is refused, nothing sent); for a cancel or a replace, the
   order as IBKR holds it.
5. **The first byte**: one ``placeOrder`` or ``cancelOrder``. It is never sent again (G7):
   no retry, no second attempt on any error, timeout or dropped connection.
6. The status, **from a read** (item 5, G8): after the gateway's first word on the order
   (an echo, a status or an error: only the cue to read), one read of the open orders, and
   of the completed orders if it is not open. The record answered is built from that
   read's own ``openOrder``/``completedOrder`` rows, never from an order-status event and
   never from an error code. An order the read shows REJECTED answers
   BROKER_ORDER_REJECTED with IBKR's error number.

After the first byte, anything that is not that read's record answers BROKER_CALL_FAILED:
a missed deadline, a dropped connection, an order the read does not show, a read that
fails, or an echo that differs from the request (its price effect, legs, quantity or
limit). The contract reads BROKER_CALL_FAILED on a write as "the outcome is not known"
(G7, G8): the Executor journals UNKNOWN and reconciles; the service guesses nothing.

The service seals nothing, sets no trading state and sends nothing on its own: it acts only
on the Executor's call (Steps 1e, 1e2 wire what an UNKNOWN or a break does). It holds no
database role. No price, account id or token is put in an error or a log line.
"""

from __future__ import annotations

import asyncio
import dataclasses
import threading
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import Final, Literal, NoReturn, cast

from ib_async import IB
from ib_async.contract import Contract
from ib_async.order import Order, OrderState, OrderStatus, Trade
from pydantic import BaseModel

from granivan_broker_ibkr.bag import (
    PRICE_FORM,
    Bag,
    BagRefusedError,
    PriceForm,
    build_bag,
    net_limit_of,
    whole_quantity,
    wire_limit_problem,
)
from granivan_broker_ibkr.contracts import same_terms
from granivan_broker_ibkr.gateway import GatewaySession, ReadTimeoutError
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.numbers import to_dec
from granivan_broker_ibkr.pacing import PacingGate, PacingRefusedError
from granivan_broker_ibkr.restart_window import in_restart_window
from granivan_broker_ibkr.service import (
    BROKER,
    SERVICE_VERSION,
    IbkrReadService,
    ShapeError,
    capture_completed_times,
    completed_time,
)
from granivan_broker_ibkr.settings import DailyRestart
from granivan_core.clock import Clock
from granivan_core.decimals import Dec
from granivan_core.generated.broker_cancel_order_input import CancelOrderInput
from granivan_core.generated.broker_get_order_input import GetOrderInput
from granivan_core.generated.broker_place_order_input import PlaceOrderInput
from granivan_core.generated.broker_replace_order_input import ReplaceOrderInput
from granivan_core.generated.broker_tools import BROKER_TOOL_TABLE
from granivan_core.instant import Instant
from granivan_core.mcp.broker import broker_server
from granivan_core.mcp.errors import BrokerContractError, ToolErrorCode, ToolFailure
from granivan_core.mcp.server import JsonObject, McpServer, ToolAnswer, ToolHandler

NAME: Final = "ibkr-orders"

type ToolKind = Literal["read", "write"]

# The default-deny table (§3.5): every tool ibkr-orders serves, with its kind.
ORDER_TOOLS: Final[Mapping[str, ToolKind]] = {
    "get_account": "read",
    "get_order": "read",
    "get_open_orders": "read",
    "get_completed_orders": "read",
    "get_executions": "read",
    "get_positions": "read",
    "get_quotes": "read",
    "preview_order": "read",
    "place_order": "write",
    "cancel_order": "write",
    "replace_order": "write",
}

_CONTRACT_KINDS: Final[Mapping[str, str]] = {row[0]: row[1] for row in BROKER_TOOL_TABLE}
_WORKING: Final = frozenset({"NEW", "ACCEPTED", "PARTIALLY_FILLED", "PENDING_REPLACE"})
# Order statuses IBKR states before it has looked at an order (ib_async's local ones).
_UNANSWERED: Final = frozenset({"", "PendingSubmit", "ApiPending"})
_POLL_S: Final = 0.01
_READ_MESSAGES: Final = 1


def check_tool_table(handlers: Mapping[str, object]) -> None:
    """The start gate of the default-deny table: every handler listed, every kind the
    contract's own. A tool outside the table stops the start (BROKER_TOOL_UNCLASSIFIED)."""
    for tool in handlers:
        kind = ORDER_TOOLS.get(tool)
        if kind is None:
            raise BrokerContractError(
                "BROKER_TOOL_UNCLASSIFIED", f"{tool} is not in ibkr-orders' tool table"
            )
        if _CONTRACT_KINDS.get(tool) != kind:
            raise BrokerContractError(
                "BROKER_TOOL_DRIFT", f"{tool} is a {kind} in ibkr-orders' table only"
            )
    missing = sorted(set(ORDER_TOOLS) - set(handlers))
    if missing:
        raise BrokerContractError("BROKER_TOOL_DRIFT", f"no handler for {missing[0]}")


def _fail(code: ToolErrorCode, detail: str) -> NoReturn:
    raise ToolFailure(code, detail)


def _unknown(tool: str, why: str) -> NoReturn:
    raise ToolFailure(
        "BROKER_CALL_FAILED", f"ibkr-orders {tool}: {why}; the outcome is not known (G7, G8)"
    )


class _Unknown(Exception):  # noqa: N818 - a signal, raised inside a write after its first byte
    def __init__(self, why: str) -> None:
        super().__init__(why)
        self.why = why


class _Refused(Exception):  # noqa: N818 - a signal: a contract code, raised before any send
    def __init__(self, code: ToolErrorCode, detail: str) -> None:
        super().__init__(detail)
        self.code: ToolErrorCode = code
        self.detail = detail


@dataclass
class _Row:
    """One order of one read, as that read stated it."""

    contract: Contract
    order: Order
    status: str
    where: Literal["open", "completed"]
    completed_at: Instant | None = None


@dataclass
class _Write:
    """What one write has done; ``sent`` turns true at its first byte."""

    sent: bool = False
    errors: list[int] = field(default_factory=lambda: [])


_OPEN_ROWS: Final = "_granivan_open_rows"


def _open_rows(ib: IB) -> list[_Row]:
    """The rows of the open orders read in flight, captured from each ``openOrder``.

    ib_async keeps the order this client placed as it was sent and merges only some of
    IBKR's fields into it, and never takes an open order's state from ``openOrder``; this
    wraps the wrapper's callback once per connection so the record is IBKR's own word."""
    wrapper = ib.wrapper
    held = cast(list[_Row] | None, getattr(wrapper, _OPEN_ROWS, None))
    if held is not None:
        return held
    rows: list[_Row] = []
    original = wrapper.openOrder

    def capture(order_id: int, contract: Contract, order: Order, state: OrderState) -> None:
        if not order.whatIf:
            rows.append(_Row(contract, dataclasses.replace(order), state.status, "open"))
        original(order_id, contract, order, state)

    setattr(wrapper, "openOrder", capture)  # noqa: B010 - an instance's callback
    setattr(wrapper, _OPEN_ROWS, rows)
    return rows


def _trade_of(row: _Row) -> Trade:
    status = OrderStatus(orderId=row.order.orderId, status=row.status)
    return Trade(row.contract, row.order, status, [], [])


class IbkrOrdersService:
    """The order tools and the Executor's reads over one read-write gateway session."""

    def __init__(
        self,
        *,
        session: GatewaySession,
        clock: Clock,
        account_id: str,
        account_ref: str,
        client_id: int,
        restart: DailyRestart,
        read_deadline_ms: int,
        write_deadline_ms: int,
        pacing: PacingGate,
        on_stop: Callable[[Health], None] | None = None,
        on_write: Callable[[str, str, str], None] | None = None,
        price_form: PriceForm = PRICE_FORM,
    ) -> None:
        self._session = session
        self._clock = clock
        self._account_id = account_id
        self._account_ref = account_ref
        self._client_id = client_id
        self._restart = restart
        self._write_s = write_deadline_ms / 1_000
        self._write_ms = write_deadline_ms
        self._pacing = pacing
        self._on_write = on_write
        self._form: PriceForm = price_form
        self._reads = IbkrReadService(
            session=session,
            clock=clock,
            account_id=account_id,
            account_ref=account_ref,
            restart=restart,
            deadline_ms=read_deadline_ms,
            pacing=pacing,
            on_stop=on_stop,
            name=NAME,
        )
        self._sent_refs: set[str] = set()
        # A replaced order's earlier client order ids, by the id IBKR now holds (IB-17).
        self._aliases: dict[str, str] = {}
        self._lock = threading.Lock()
        self.first_bytes = 0
        """Writes that reached their first byte (a place, a modify or a cancel sent)."""

    @property
    def stopped(self) -> Health | None:
        return self._reads.stopped

    def handlers(self) -> Mapping[str, ToolHandler]:
        reads = self._reads.handlers()
        handlers: dict[str, ToolHandler] = {
            "get_account": reads["get_account"],
            "get_order": self._reads.guarded("get_order", self._get_order),
            "get_open_orders": reads["get_open_orders"],
            "get_completed_orders": reads["get_completed_orders"],
            "get_executions": reads["get_executions"],
            "get_positions": reads["get_positions"],
            "get_quotes": reads["get_quotes"],
            "preview_order": self._preview,
            "place_order": self._write("place_order", self._place),
            "cancel_order": self._write("cancel_order", self._cancel),
            "replace_order": self._write("replace_order", self._replace),
        }
        return handlers

    def server(self) -> McpServer:
        handlers = self.handlers()
        check_tool_table(handlers)
        return broker_server(name=NAME, version=SERVICE_VERSION, handlers=handlers)

    def start(self) -> Health:
        return self._reads.start()

    # ---- the guard of every write ----------------------------------------------------------

    def _write(self, tool: str, write: Callable[[BaseModel], JsonObject]) -> ToolHandler:
        def handler(args: BaseModel) -> ToolAnswer:
            if self._reads.stopped is not None:
                _fail(
                    "GATEWAY_UNHEALTHY",
                    "ibkr-orders is stopping: the gateway opened another account",
                )
            if in_restart_window(self._clock.now(), self._restart):
                _fail(
                    "GATEWAY_RESTART_WINDOW",
                    "ibkr-orders is inside the gateway's daily restart window; nothing was sent",
                )
            with self._lock:
                try:
                    return write(args)
                except PacingRefusedError:
                    _fail(
                        "GATEWAY_UNHEALTHY",
                        "ibkr-orders refused the write: a pacing limit; nothing was sent",
                    )

        return handler

    def _open_session(self) -> None:
        if self._session.ready:
            return
        result = self._session.open()
        if result.state == "wrong_account":
            self._reads.halt(result)
            _fail("GATEWAY_UNHEALTHY", "the gateway opens another account; nothing was sent")
        if result.state == "not_started":
            _fail("GATEWAY_NOT_STARTED", "IB Gateway did not answer; nothing was sent")
        if not result.healthy:
            _fail("GATEWAY_UNHEALTHY", "IB Gateway is not serving; nothing was sent")

    def _run_write[T](self, tool: str, w: _Write, call: Callable[[IB], Awaitable[T]]) -> T:
        """``call`` under the write deadline. Before the first byte a failure is a refusal
        (nothing sent); after it, the outcome is not known."""
        self._open_session()
        try:
            return self._session.run(call, self._write_ms)
        except _Refused as r:
            _fail(r.code, r.detail)
        except _Unknown as u:
            _unknown(tool, u.why)
        except ToolFailure:
            raise
        except ReadTimeoutError:
            if not w.sent:
                _fail(
                    "GATEWAY_UNHEALTHY",
                    "the reads before the write missed their deadline; nothing was sent",
                )
            _unknown(tool, "the write's deadline passed before a read stated its status")
        except (ConnectionError, OSError):
            if not w.sent:
                _fail("GATEWAY_UNHEALTHY", "the gateway session dropped; nothing was sent")
            _unknown(tool, "the gateway session dropped after the first byte")
        except Exception:  # after the first byte nothing may be read as "not sent"
            if not w.sent:
                _fail(
                    "BROKER_REQUEST_INVALID", "the request could not be checked; nothing was sent"
                )
            _unknown(tool, "an answer out of shape after the first byte")

    # ---- reads the writes take ----------------------------------------------------------

    async def _leg_terms(self, ib: IB, bag: Bag) -> None:
        for leg in bag.legs:
            try:
                held = await self._reads.contract_of_con_id(ib, leg.con_id)
            except (ValueError, ShapeError):
                raise _Refused(
                    "BROKER_REQUEST_INVALID", "a leg's conId is not one option of the table"
                ) from None
            if not same_terms(leg.contract, held):
                raise _Refused(
                    "BROKER_REQUEST_INVALID", "a leg's terms differ from IBKR's for its conId"
                )

    async def _read_open(self, ib: IB) -> list[_Row]:
        rows = _open_rows(ib)
        rows.clear()
        await ib.reqAllOpenOrdersAsync()
        out = list(rows)
        rows.clear()
        return out

    async def _read_completed(self, ib: IB) -> list[_Row]:
        times = capture_completed_times(ib)
        times.clear()
        trades = await ib.reqCompletedOrdersAsync(apiOnly=True)
        out: list[_Row] = []
        for t in trades:
            done = completed_time(times.get(t.order.permId))
            out.append(_Row(t.contract, t.order, t.orderStatus.status, "completed", done))
        return out

    def _current_ref(self, ref: str) -> str:
        return self._aliases.get(ref, ref)

    async def _find(self, ib: IB, ref: str, *, completed: bool) -> _Row | None:
        target = self._current_ref(ref)
        for row in await self._read_open(ib):
            if row.order.orderRef == target:
                return row
        if not completed:
            return None
        for row in await self._read_completed(ib):
            if row.order.orderRef == target:
                return row
        return None

    async def _record(self, ib: IB, row: _Row) -> JsonObject:
        at = self._clock.now() if row.completed_at is None else row.completed_at
        return await self._reads.order_record(ib, _trade_of(row), at, at)

    async def _first_word(self, trade: Trade, w: _Write, since: tuple[int, object]) -> None:
        """Wait for the gateway's first word on the order since the send: an echo
        (``openOrder`` replaces ``serverOrder``), a status or an error (a new log entry).
        It is only the cue to read; no status is taken from it (G8)."""
        seen_log, seen_server = since
        while trade.serverOrder is seen_server and len(trade.log) <= seen_log:
            await asyncio.sleep(_POLL_S)
        w.errors.extend(e.errorCode for e in trade.log[seen_log:] if e.errorCode)

    @staticmethod
    def _mark(trade: Trade) -> tuple[int, object]:
        return len(trade.log), trade.serverOrder

    async def _status_read(self, ib: IB, ref: str, w: _Write) -> JsonObject:
        row = await self._find(ib, ref, completed=True)
        if row is None:
            raise _Unknown("the read after the write does not show the order")
        try:
            record = await self._record(ib, row)
        except (ValueError, ShapeError):
            raise _Unknown("the order the read shows is out of shape") from None
        if record["status"] == "REJECTED":
            code = f" (error {w.errors[0]})" if w.errors else ""
            raise _Refused("BROKER_ORDER_REJECTED", f"IBKR rejected the order{code}")
        return record

    def _written(self, tool: str, ref: str, status: str) -> None:
        if self._on_write is not None:
            self._on_write(tool, ref, status)

    def _answer(self, record: JsonObject) -> JsonObject:
        return {"broker": BROKER, "as_of": self._clock.now().to_canonical(), "order": record}

    # ---- get_order and preview_order ------------------------------------------------------

    def _get_order(self, args: BaseModel) -> JsonObject:
        ref = cast(GetOrderInput, args).client_order_id
        self._pacing.admit(2 * _READ_MESSAGES)

        async def read(ib: IB) -> JsonObject | None:
            row = await self._find(ib, ref, completed=True)
            return None if row is None else await self._record(ib, row)

        record = self._reads.run_read("get_order", read)
        if record is None:
            _fail("BROKER_ORDER_NOT_FOUND", "no order carries that client order id")
        return self._answer(record)

    def _preview(self, args: BaseModel) -> ToolAnswer:
        del args
        # G9: the broker's own WhatIf decides margin (Step 5c2). Until then: UNSUPPORTED,
        # never a zero margin; nothing is sent to the gateway.
        return {
            "status": "UNSUPPORTED",
            "broker": BROKER,
            "as_of": self._clock.now().to_canonical(),
        }

    # ---- place_order ----------------------------------------------------------------------

    def _place(self, args: BaseModel) -> JsonObject:
        request = cast(
            dict[str, object], cast(PlaceOrderInput, args).model_dump(mode="json")["order"]
        )
        ref = cast(str, request["client_order_id"])
        if request.get("account_ref") != self._account_ref:
            _fail("BROKER_REQUEST_INVALID", "the order names another account")
        if ref in self._sent_refs or ref in self._aliases:
            _fail("BROKER_CLIENT_ORDER_ID_REUSED", "this session has sent that client order id")
        try:
            bag = build_bag(request, account=self._account_id, form=self._form)
        except BagRefusedError as e:
            _fail("BROKER_REQUEST_INVALID", str(e))
        self._pacing.admit(len(bag.legs) + 1 + 2 * _READ_MESSAGES)
        w = _Write()

        async def place(ib: IB) -> JsonObject:
            await self._leg_terms(ib, bag)
            trade = ib.placeOrder(bag.contract, bag.order)  # the first byte, once (G7)
            w.sent = True
            self.first_bytes += 1
            self._sent_refs.add(ref)
            await self._first_word(trade, w, self._mark(trade))
            record = await self._status_read(ib, ref, w)
            _hold_to_request(record, bag)
            return record

        record = self._run_write("place_order", w, place)
        self._written("place_order", ref, cast(str, record["status"]))
        return self._answer(record)

    # ---- cancel_order ---------------------------------------------------------------------

    def _cancel(self, args: BaseModel) -> JsonObject:
        ref = cast(CancelOrderInput, args).client_order_id
        self._pacing.admit(1 + 4 * _READ_MESSAGES)
        w = _Write()

        async def cancel(ib: IB) -> JsonObject:
            row = await self._working_row(ib, ref)
            trade = ib.cancelOrder(row.order)  # the first byte, once (G7)
            w.sent = True
            self.first_bytes += 1
            if trade is not None:
                await self._first_word(trade, w, self._mark(trade))
            return await self._status_read(ib, ref, w)

        record = self._run_write("cancel_order", w, cancel)
        self._written("cancel_order", ref, cast(str, record["status"]))
        return self._answer(record)

    async def _working_row(self, ib: IB, ref: str) -> _Row:
        """The order to change, as IBKR holds it: open, this client's, working."""
        row = await self._find(ib, ref, completed=True)
        if row is None:
            raise _Refused("BROKER_ORDER_NOT_FOUND", "no order carries that client order id")
        if row.where == "completed":
            raise _Refused("BROKER_ORDER_REJECTED", "the order is final; it cannot be changed")
        if row.order.clientId != self._client_id:
            raise _Refused(
                "BROKER_ORDER_REJECTED", "another clientId placed the order; only it may change it"
            )
        try:
            record = await self._record(ib, row)
        except (ValueError, ShapeError):
            raise _Refused(
                "BROKER_ORDER_REJECTED", "the order is not one this service states"
            ) from None
        if record["status"] not in _WORKING:
            raise _Refused("BROKER_ORDER_REJECTED", "the order is not working")
        return row

    # ---- replace_order --------------------------------------------------------------------

    def _replace(self, args: BaseModel) -> JsonObject:
        a = cast(ReplaceOrderInput, args)
        ref, new_ref = a.client_order_id, a.new_client_order_id
        if new_ref in self._sent_refs or new_ref in self._aliases or new_ref == ref:
            _fail("BROKER_CLIENT_ORDER_ID_REUSED", "this session has sent that client order id")
        try:
            quantity = whole_quantity(a.quantity)
            limit = net_limit_of(cast(dict[str, object], a.net_limit.model_dump(mode="json")))
        except BagRefusedError as e:
            _fail("BROKER_REQUEST_INVALID", str(e))
        self._pacing.admit(1 + 4 * _READ_MESSAGES)
        w = _Write()
        before: list[JsonObject] = []

        async def replace(ib: IB) -> JsonObject:
            row = await self._working_row(ib, ref)
            old = await self._record(ib, row)
            before.append(old)
            if quantity.compare(Dec.parse(cast(str, old["filled_quantity"]))) < 0:
                raise _Refused(
                    "BROKER_REQUEST_INVALID", "the quantity is below the filled quantity"
                )
            current = to_dec(row.order.lmtPrice)
            # The working order's sign is kept: a credit stays a credit (IB-17: in place).
            signed = limit.negated() if current.sign() < 0 else limit
            modified = dataclasses.replace(
                row.order,
                totalQuantity=quantity.as_decimal(),
                lmtPrice=signed.as_decimal(),
                orderRef=new_ref,
                transmit=True,
                whatIf=False,
                outsideRth=False,
            )
            if modified.orderType != "LMT":
                raise _Refused("BROKER_REQUEST_INVALID", "the working order is not a limit order")
            problem = wire_limit_problem(row.contract, modified, signed, quantity)
            if problem is not None:
                raise _Refused("BROKER_REQUEST_INVALID", problem)
            trade = ib.placeOrder(row.contract, modified)  # the first byte, once (G7)
            mark = self._mark(trade)  # after ib_async's own "Modify" log entry
            w.sent = True
            self.first_bytes += 1
            self._sent_refs.add(new_ref)
            self._aliases[ref] = new_ref
            for earlier, now in list(self._aliases.items()):
                if now == ref:
                    self._aliases[earlier] = new_ref
            await self._first_word(trade, w, mark)
            record = await self._status_read(ib, new_ref, w)
            if (
                record["price_effect"] != old["price_effect"]
                or record["quantity"] != quantity.to_string()
                or Dec.parse(cast(dict[str, str], record["net_limit"])["price"]).compare(limit) != 0
            ):
                raise _Unknown("the order IBKR echoed differs from the replace")
            return record

        record = self._run_write("replace_order", w, replace)
        self._written("replace_order", new_ref, cast(str, record["status"]))
        return self._answer(record)


def _hold_to_request(record: JsonObject, bag: Bag) -> None:
    """The order IBKR echoed must be the order asked for; otherwise the outcome is unknown
    (a wrong sign would turn a credit into a debit paid)."""
    asked = sorted(
        (_canonical_terms(leg.contract.to_canonical()), leg.side, leg.ratio, leg.position_intent)
        for leg in bag.legs
    )
    echoed = sorted(
        (
            _canonical_terms(cast(dict[str, object], leg["contract"])),
            cast(str, leg["side"]),
            cast(int, leg["ratio"]),
            cast(str, leg["position_intent"]),
        )
        for leg in cast(list[dict[str, object]], record["legs"])
    )
    if (
        record["price_effect"] != bag.price_effect
        or echoed != asked
        or record["quantity"] != bag.quantity.to_string()
        or Dec.parse(cast(dict[str, str], record["net_limit"])["price"]).compare(bag.net_limit) != 0
        or record["time_in_force"] != bag.order.tif
    ):
        raise _Unknown("the order IBKR echoed differs from the request")


def _canonical_terms(contract: Mapping[str, object]) -> str:
    """A contract's terms, whatever broker ids it names."""
    return repr(sorted((k, repr(v)) for k, v in contract.items() if k != "broker_ids"))
