"""The stateful fake broker (Step 1a, items 5 and 6): one MCP server, two personalities.

It serves every tool of the broker contract through granivan_core.mcp, so the start gate,
the input validation and the result shape are the real services' own. It keeps the
account, orders, positions, executions and activities in memory; every time it states
comes from its injected clock (G3), which only a test moves.

What it enforces, for both personalities:
- A client order id is used once, by place or as a replace's new id, whatever became of
  the order (BROKER_CLIENT_ORDER_ID_REUSED).
- Limit orders only: the contract's models are the single source (``order_type`` is the
  literal LIMIT and every object is strict), so a stop or market order never reaches a
  handler (G5). A combination is one order and fills as one unless a fault says otherwise.
- Each leg names the serving broker's own contract id (``broker_ids[<personality>]``);
  a leg without it is BROKER_REQUEST_INVALID. So are an order for another account, a
  quantity that is not a whole positive number and a negative net limit.
- A status moves only on an event the fake itself produced: a fill, a cancel, a replace,
  a fault (G8).

The personalities differ only where a fact row says the brokers differ; each difference
below names its fact id (docs/facts/). Without a fact they behave alike.

Market data carries the tags its personality's real service stamps (G17, G19, Step 1b),
``MARKET_DATA_TAGS``: alpaca is Alpaca's free plan read by alpaca-read (``ALPACA_MSA``,
quality ``indicative``, ``plumbing_only``; AL-25, DV-13, OD-98), ibkr is IBKR's
real-time API data (``IBKR``, D39). A seed may set a record's tags itself (to test a
``stale`` or ``unavailable`` record); ``receipt_time`` is always the fake's clock when it
answers.

Not modelled: cash and buying power do not move with fills (the account is what the test
seeds); a leg's execution price is the order's net limit on the first leg and zero on the
others, because the contract states a net price only.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import partial
from typing import Final, Literal, cast

from pydantic import BaseModel, ValidationError

from granivan_broker_fake.clock import ManualClock
from granivan_broker_fake.faults import DEFAULTS, FAULTS
from granivan_core.canonical_json import canonical_json_text
from granivan_core.clock import Clock
from granivan_core.decimals import Dec, DecimalError, RoundingMode
from granivan_core.generated.broker_cancel_order_input import CancelOrderInput
from granivan_core.generated.broker_get_account_output import GetAccountOutput
from granivan_core.generated.broker_get_activities_input import GetActivitiesInput
from granivan_core.generated.broker_get_completed_orders_input import GetCompletedOrdersInput
from granivan_core.generated.broker_get_executions_input import GetExecutionsInput
from granivan_core.generated.broker_get_market_hours_input import GetMarketHoursInput
from granivan_core.generated.broker_get_market_hours_output import GetMarketHoursOutput
from granivan_core.generated.broker_get_option_chain_input import GetOptionChainInput
from granivan_core.generated.broker_get_option_chain_output import ChainEntry
from granivan_core.generated.broker_get_order_input import GetOrderInput
from granivan_core.generated.broker_get_positions_output import Position
from granivan_core.generated.broker_get_quotes_input import GetQuotesInput
from granivan_core.generated.broker_get_quotes_output import OptionQuote, UnderlyingQuote
from granivan_core.generated.broker_get_untracked_orders_input import GetUntrackedOrdersInput
from granivan_core.generated.broker_place_order_input import PlaceOrderInput
from granivan_core.generated.broker_preview_order_input import PreviewOrderInput
from granivan_core.generated.broker_replace_order_input import ReplaceOrderInput
from granivan_core.generated.broker_resolve_contracts_input import ResolveContractsInput
from granivan_core.instant import Instant, TimeError
from granivan_core.mcp.broker import broker_server
from granivan_core.mcp.errors import INVALID_PARAMS, JsonRpcError, ToolFailure
from granivan_core.mcp.server import JsonObject, ToolAnswer, ToolHandler, UncheckedResult
from granivan_core.mcp.transport import InProcessTransport
from granivan_core.money import CURRENCY_SCALE, Currency

Personality = Literal["alpaca", "ibkr"]
PERSONALITIES: Final[tuple[Personality, ...]] = ("alpaca", "ibkr")
DEFAULT_START: Final = "2026-12-14T14:30:00.000000Z"
EXTENSION_PREFIX: Final = "fake/"

WORKING: Final = frozenset(
    {"NEW", "ACCEPTED", "PARTIALLY_FILLED", "PENDING_CANCEL", "PENDING_REPLACE"}
)
FINAL: Final = frozenset({"FILLED", "CANCELED", "REPLACED", "REJECTED", "EXPIRED"})
_MICROS_PER_SECOND: Final = 1_000_000
_ZERO: Final = Dec.from_integer(0)
_HALF_EVEN: Final = RoundingMode.HALF_EVEN

# The tags each personality's market data carries unless a seed sets them (Step 1b): the
# delivering service, the feed, the licence class (§16), the quality (§4.3) and whether
# it may only build a plumbing snapshot. alpaca-read reads Alpaca's free plan: the options
# feed is indicative (AL-25) and the equity feed is IEX's own quote (DV-10); OD-98 makes
# both ALPACA_MSA and plumbing-only. IBKR's API data is the venue quote (D39).
MARKET_DATA_TAGS: Final[Mapping[Personality, Mapping[str, JsonObject]]] = {
    "alpaca": {
        "option": {
            "src": "alpaca",
            "feed": "alpaca_indicative",
            "licence": "ALPACA_MSA",
            "quality": "indicative",
            "plumbing_only": True,
        },
        "underlying": {
            "src": "alpaca",
            "feed": "alpaca_iex",
            "licence": "ALPACA_MSA",
            "quality": "indicative",
            "plumbing_only": True,
        },
        "hours": {"src": "alpaca", "licence": "ALPACA_MSA"},
    },
    "ibkr": {
        "option": {
            "src": "ibkr",
            "feed": "ibkr_realtime",
            "licence": "IBKR",
            "quality": "ok",
            "plumbing_only": False,
        },
        "underlying": {
            "src": "ibkr",
            "feed": "ibkr_realtime",
            "licence": "IBKR",
            "quality": "ok",
            "plumbing_only": False,
        },
        "hours": {"src": "ibkr", "licence": "IBKR"},
    },
}

# The account's own records (the account, positions, orders, executions) are class OWN
# (§16, Step 1b0 item 7); the contract states it as a literal.
OWN: Final = "OWN"

# IB-36: IBKR Pro US option commission, USD 0.65 a contract at a premium of 0.10 or more,
# at least USD 1.00 an order. The fake charges the 0.65 rate on every contract.
_IBKR_COMMISSION_PER_CONTRACT: Final = Dec.parse("0.65")
_IBKR_COMMISSION_MINIMUM: Final = Dec.parse("1")


def _as[M: BaseModel](args: BaseModel, model: type[M]) -> M:
    if not isinstance(args, model):
        raise ToolFailure("BROKER_REQUEST_INVALID", "the arguments are not this tool's")
    return args


def _obj(value: object) -> JsonObject:
    return cast(JsonObject, value)


def _contract_key(contract: Mapping[str, object]) -> str:
    """A contract's identity without its broker ids: positions net by contract."""
    return canonical_json_text({k: v for k, v in contract.items() if k != "broker_ids"})


def _dec(text: object, what: str) -> Dec:
    try:
        return Dec.parse(text)
    except DecimalError as e:
        raise ToolFailure("BROKER_REQUEST_INVALID", f"{what} is not a decimal") from e


@dataclass
class Order:
    client_order_id: str
    broker_order_id: str
    status: str
    legs: list[JsonObject]
    quantity: Dec
    net_limit: JsonObject
    price_effect: str
    time_in_force: str
    source: str
    source_raw: str | None
    submitted_at: Instant
    updated_at: Instant
    leg_filled: list[Dec]
    aliases: list[str] = field(default_factory=list[str])
    visible_from: Instant | None = None

    @property
    def filled_quantity(self) -> Dec:
        least = self.leg_filled[0]
        for f in self.leg_filled[1:]:
            if f.compare(least) < 0:
                least = f
        return least

    def remaining(self) -> Dec:
        return self.quantity.minus(self.filled_quantity)

    def names(self, client_order_id: str) -> bool:
        return client_order_id == self.client_order_id or client_order_id in self.aliases

    def wire(self) -> JsonObject:
        return {
            "client_order_id": self.client_order_id,
            "broker_order_id": self.broker_order_id,
            "status": self.status,
            "legs": [dict(leg) for leg in self.legs],
            "quantity": self.quantity.to_string(),
            "filled_quantity": self.filled_quantity.to_string(),
            "net_limit": dict(self.net_limit),
            "price_effect": self.price_effect,
            "time_in_force": self.time_in_force,
            "source": self.source,
            "source_raw": self.source_raw,
            "submitted_at": self.submitted_at.to_canonical(),
            "updated_at": self.updated_at.to_canonical(),
            "licence": OWN,
        }


@dataclass
class PositionRow:
    contract: JsonObject
    quantity: Dec
    average_price: Dec
    currency: str

    def wire(self) -> JsonObject:
        return {
            "contract": dict(self.contract),
            "quantity": self.quantity.to_string(),
            "average_price": {"currency": self.currency, "price": self.average_price.to_string()},
            "licence": OWN,
        }


def _default_account() -> JsonObject:
    usd = "USD"
    return {
        "account_ref": "paper-fake-1",
        "currency": usd,
        "cash": {"amount": "100000.00", "currency": usd},
        "net_liquidation": {"amount": "100000.00", "currency": usd},
        "options_buying_power": {"amount": "50000.00", "currency": usd},
        # Both brokers state an options level (AL-3, IB-2); 3 allows spreads at both.
        "options_level": 3,
        "licence": OWN,
    }


class FakeBroker:
    """The fake broker of one personality. ``handle_line`` is its MCP line handler."""

    def __init__(
        self,
        personality: Personality,
        *,
        clock: Clock | None = None,
        control: bool = False,
    ) -> None:
        if personality not in PERSONALITIES:
            raise ValueError("personality is alpaca or ibkr")
        self.personality: Personality = personality
        # A ManualClock in tests (moved by fake/advance_clock); the replay clock in the dev
        # stack (Step 1a2), which only the replay clock service moves.
        start = ManualClock(Instant.parse(DEFAULT_START))
        self.clock: Clock = clock if clock is not None else start
        self.control = control
        self.account: JsonObject = _default_account()
        self.orders: list[Order] = []
        self.positions: dict[str, PositionRow] = {}
        self.executions: list[JsonObject] = []
        self.activities: list[JsonObject] = []
        self.chain: list[JsonObject] = []
        self.option_quotes: list[JsonObject] = []
        self.underlying_quotes: list[JsonObject] = []
        self.market_hours: dict[str, JsonObject] = {}
        self.used_client_order_ids: set[str] = set()
        self.placed_count = 0
        self.calls: list[str] = []
        self.faults: dict[str, JsonObject] = {}
        self._scheduled: list[tuple[Instant, int, Callable[[], None]]] = []
        self._seq = 0
        self._delivery: str | None = None
        self._torn: tuple[Instant, list[JsonObject]] | None = None
        handlers: dict[str, Callable[[BaseModel], ToolAnswer]] = {
            "get_account": self._get_account,
            "get_positions": self._get_positions,
            "get_open_orders": self._get_open_orders,
            "get_completed_orders": self._get_completed_orders,
            "get_option_chain": self._get_option_chain,
            "get_quotes": self._get_quotes,
            "resolve_contracts": self._resolve_contracts,
            "get_activities": self._get_activities,
            "get_executions": self._get_executions,
            "get_untracked_orders": self._get_untracked_orders,
            "get_market_hours": self._get_market_hours,
            "get_order": self._get_order,
            "preview_order": self._preview_order,
            "place_order": self._place_order,
            "cancel_order": self._cancel_order,
            "replace_order": self._replace_order,
        }
        extensions = {
            "fake/configure": self._configure,
            "fake/seed": self._seed,
            "fake/advance_clock": self._advance_clock,
            "fake/state": self._state,
            "fake/emit": self._emit,
        }
        self.server = broker_server(
            name=f"granivan-broker-fake-{personality}",
            version="0.0.0",
            handlers={name: self._wrap(name, h) for name, h in handlers.items()},
            extensions=extensions if control else None,
        )
        self.server.list_filter = self._list_filter

    # ---- the line handler and the delivery faults ----------------------------------------

    def handle_line(self, line: bytes) -> list[bytes]:
        self._delivery = None
        out = self.server.handle_line(line)
        delivery = self._take_delivery()
        if delivery == "drop":
            return []  # timeout after accept: the work is done, the answer never leaves
        if delivery == "duplicate":
            return out + out
        return out

    def _take_delivery(self) -> str | None:
        delivery, self._delivery = self._delivery, None
        return delivery

    def transport(self) -> InProcessTransport:
        """A client end wired to this fake in the same process (JSON text both ways)."""
        return InProcessTransport(self.handle_line)

    def _wrap(self, name: str, handler: Callable[[BaseModel], ToolAnswer]) -> ToolHandler:
        def run(args: BaseModel) -> ToolAnswer:
            self.calls.append(name)
            self._run_due()
            delivery: str | None = None
            if self._fault_tool("timeout_after_accept") == name:
                delivery = "drop"
            elif self._fault_tool("duplicate_response") == name:
                delivery = "duplicate"
            try:
                return handler(args)
            finally:
                self._delivery = delivery

        return run

    def _fault_tool(self, fault: str) -> str | None:
        params = self.faults.get(fault)
        return None if params is None else cast(str, params["tool"])

    # ---- time and scheduled broker events ------------------------------------------------

    def _now(self) -> Instant:
        return self.clock.now()

    def _header(self) -> JsonObject:
        return {"broker": self.personality, "as_of": self._now().to_canonical()}

    def _later(self, seconds: int) -> Instant:
        return self._now().plus_micros(seconds * _MICROS_PER_SECOND)

    def _schedule(self, at: Instant, event: Callable[[], None]) -> None:
        self._seq += 1
        self._scheduled.append((at, self._seq, event))
        self._scheduled.sort(key=lambda e: (e[0], e[1]))

    def _run_due(self) -> None:
        now = self._now()
        while self._scheduled and self._scheduled[0][0].compare(now) <= 0:
            _at, _seq, event = self._scheduled.pop(0)
            event()

    # ---- orders, fills and positions ------------------------------------------------------

    def _find(self, client_order_id: str) -> Order | None:
        for order in self.orders:
            if order.names(client_order_id):
                return order
        return None

    def _next_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}-{self._seq}"

    def _check_request(self, req: JsonObject) -> Dec:
        """The checks JSON Schema cannot state; the order's quantity."""
        if req["account_ref"] != self.account["account_ref"]:
            raise ToolFailure("BROKER_REQUEST_INVALID", "the order names another account")
        for leg in cast(list[JsonObject], req["legs"]):
            ids = _obj(_obj(leg["contract"])["broker_ids"])
            if self.personality not in ids:
                raise ToolFailure("BROKER_REQUEST_INVALID", "a leg lacks this broker's contract id")
        quantity = _dec(req["quantity"], "the quantity")
        if quantity.sign() <= 0 or not quantity.is_integer():
            raise ToolFailure(
                "BROKER_REQUEST_INVALID", "the quantity is not a whole positive number"
            )
        limit = _dec(_obj(req["net_limit"])["price"], "the net limit")
        if limit.sign() < 0:
            raise ToolFailure("BROKER_REQUEST_INVALID", "the net limit is negative")
        return quantity

    def _new_order(
        self,
        *,
        client_order_id: str,
        legs: list[JsonObject],
        quantity: Dec,
        net_limit: JsonObject,
        price_effect: str,
        time_in_force: str,
        source: str = "CLIENT",
        source_raw: str | None = None,
    ) -> Order:
        now = self._now()
        order = Order(
            client_order_id=client_order_id,
            broker_order_id=self._next_id("fake-order"),
            status="NEW",
            legs=legs,
            quantity=quantity,
            net_limit=net_limit,
            price_effect=price_effect,
            time_in_force=time_in_force,
            source=source,
            source_raw=source_raw,
            submitted_at=now,
            updated_at=now,
            leg_filled=[_ZERO for _ in legs],
        )
        self.used_client_order_ids.add(client_order_id)
        self.orders.append(order)
        return order

    def _fill(self, order: Order, combos: Dec, leg_indexes: Sequence[int] | None = None) -> None:
        """Fill ``combos`` combinations on the given legs (all by default)."""
        indexes = range(len(order.legs)) if leg_indexes is None else leg_indexes
        now = self._now()
        currency = cast(str, order.net_limit["currency"])
        for i in indexes:
            leg = order.legs[i]
            ratio = Dec.from_integer(cast(int, leg["ratio"]))
            qty = combos.times(ratio)
            price = _dec(order.net_limit["price"], "the net limit") if i == 0 else _ZERO
            side = cast(str, leg["side"])
            execution: JsonObject = {
                "execution_id": self._next_id("fake-exec"),
                "client_order_id": order.client_order_id,
                "broker_order_id": order.broker_order_id,
                "contract": dict(_obj(leg["contract"])),
                "side": side,
                "quantity": qty.to_string(),
                "price": {"currency": currency, "price": price.to_string()},
                "at": now.to_canonical(),
                "corrects_execution_id": None,
                # No "commission": the fake reports none against an execution (Step 1b2;
                # its preview's IB-36 schedule is per order), and an absent report is never
                # a zero.
                "licence": OWN,
            }
            self.executions.append(execution)
            order.leg_filled[i] = order.leg_filled[i].plus(combos)
            signed = qty if side == "BUY" else qty.negated()
            self._apply(_obj(leg["contract"]), signed, price, currency)
        if order.filled_quantity.compare(order.quantity) >= 0:
            order.status = "FILLED"
        elif any(f.sign() > 0 for f in order.leg_filled):
            if order.status != "PENDING_CANCEL":
                order.status = "PARTIALLY_FILLED"
        order.updated_at = now

    def _apply(self, contract: JsonObject, signed: Dec, price: Dec, currency: str) -> None:
        key = _contract_key(contract)
        row = self.positions.get(key)
        if row is None:
            self.positions[key] = PositionRow(dict(contract), signed, price, currency)
            return
        new = row.quantity.plus(signed)
        if new.is_zero():
            del self.positions[key]
            return
        if row.quantity.sign() == signed.sign():  # adding: the weighted average price
            cost = row.average_price.times(row.quantity.abs()).plus(price.times(signed.abs()))
            row.average_price = cost.divided_by(new.abs(), 6, mode=_HALF_EVEN)
        elif row.quantity.sign() != new.sign():  # flipped through zero: the new side's price
            row.average_price = price
        row.quantity = new

    def _assign_shorts(self, activity_after_seconds: int = 0) -> None:
        """Assign every short position now; its activity posts ``activity_after_seconds`` later.

        AL-16: on Alpaca paper the OPASN activity can post after the position has already
        changed (a day late), so a reader can see the change before its explanation.
        """
        for key, row in list(self.positions.items()):
            if row.quantity.sign() >= 0:
                continue
            activity: JsonObject = {
                "activity_id": self._next_id("fake-activity"),
                "type": "ASSIGNMENT",
                # AL-16: Alpaca reports assignment as the non-trade activity OPASN. IBKR's
                # own word is not yet recorded (Step 5a), so the contract's word stands.
                "type_raw": "OPASN" if self.personality == "alpaca" else "ASSIGNMENT",
                "contract": dict(row.contract),
                "quantity": row.quantity.abs().to_string(),
                "at": self._now().to_canonical(),
            }
            if activity_after_seconds == 0:
                self.activities.append(activity)
            else:
                self._schedule(
                    self._later(activity_after_seconds),
                    partial(self.activities.append, activity),
                )
            del self.positions[key]

    def _liquidate(self) -> None:
        for row in list(self.positions.values()):
            ids = {k: v for k, v in _obj(row.contract["broker_ids"]).items() if k in PERSONALITIES}
            if not ids:
                ids = {self.personality: self._next_id("fake-contract")}
            leg: JsonObject = {
                "contract": {**row.contract, "broker_ids": ids},
                "side": "SELL" if row.quantity.sign() > 0 else "BUY",
                "ratio": 1,
                "position_intent": "CLOSE",
            }
            order = self._new_order(
                client_order_id=self._next_id("liq"),
                legs=[leg],
                quantity=row.quantity.abs(),
                net_limit={"currency": row.currency, "price": row.average_price.to_string()},
                price_effect="CREDIT" if row.quantity.sign() > 0 else "DEBIT",
                time_in_force="DAY",
                source="BROKER_LIQUIDATION",
                # AL-11: Alpaca's auto-liquidation order carries source alpaca::auto_liquidate.
                # IB-19: IBKR liquidates before expiry too; its own source word is not recorded.
                source_raw="alpaca::auto_liquidate" if self.personality == "alpaca" else None,
            )
            self._fill(order, order.quantity)

    # ---- read tools ------------------------------------------------------------------------

    def _get_account(self, args: BaseModel) -> ToolAnswer:
        del args
        return {**self._header(), **self.account}

    def _get_positions(self, args: BaseModel) -> ToolAnswer:
        del args
        if "torn_snapshot" in self.faults and self._torn is not None:
            at, rows = self._torn  # the positions of another moment, with that moment's as_of
            return {"broker": self.personality, "as_of": at.to_canonical(), "positions": rows}
        return {**self._header(), "positions": [r.wire() for r in self.positions.values()]}

    def _get_open_orders(self, args: BaseModel) -> ToolAnswer:
        del args
        rows = [o.wire() for o in self.orders if o.status in WORKING]
        return {**self._header(), "orders": cast(list[object], rows)}

    def _get_completed_orders(self, args: BaseModel) -> ToolAnswer:
        since = _instant(_as(args, GetCompletedOrdersInput).since)
        rows = [
            o.wire() for o in self.orders if o.status in FINAL and o.updated_at.compare(since) >= 0
        ]
        return {**self._header(), "orders": cast(list[object], rows)}

    def _get_option_chain(self, args: BaseModel) -> ToolAnswer:
        a = _as(args, GetOptionChainInput)
        oversized = self.faults.get("oversized_chain")
        if oversized is not None:
            n = cast(int, oversized["entries"])
            entries = [self._synthetic_entry(a.underlying, a.expiry, i + 1) for i in range(n)]
            body: JsonObject = {**self._header(), "underlying": a.underlying, "expiry": a.expiry}
            return UncheckedResult({**body, "entries": cast(list[object], entries)})
        entries = [
            self._received(e)
            for e in self.chain
            if _obj(e["contract"])["underlying"] == a.underlying
            and _obj(e["contract"])["expiry"] == a.expiry
        ]
        return {
            **self._header(),
            "underlying": a.underlying,
            "expiry": a.expiry,
            "entries": cast(list[object], entries),
        }

    def _tags(self, kind: str) -> JsonObject:
        return dict(MARKET_DATA_TAGS[self.personality][kind])

    def _received(self, record: JsonObject) -> JsonObject:
        """A stored market-data record as it leaves: stamped with the fake's receipt time."""
        return {**record, "receipt_time": self._now().to_canonical()}

    def _tagged(self, model: type[BaseModel], kind: str, value: object) -> JsonObject:
        """A seeded record with this personality's tags where the seed set none, checked
        against its contract model; stored without a receipt time (stamped on answer)."""
        row = {**self._tags(kind), **_params(value)}
        row["receipt_time"] = self._now().to_canonical()
        checked = _checked(model, row)
        del checked["receipt_time"]
        return checked

    def _synthetic_entry(self, underlying: str, expiry: str, strike: int) -> JsonObject:
        return {
            "contract": {
                "broker_ids": {self.personality: f"fake-chain-{strike}"},
                "expiry": expiry,
                "multiplier": {"amount": "100", "currency": "USD"},
                "right": "CALL",
                "root": underlying[:6].replace(".", ""),
                "settlement": "PHYSICAL",
                "settlement_time": "PM",
                "strike": {"currency": "USD", "price": str(strike)},
                "style": "AMERICAN",
                "tick_table": {"effective_from": "2026-01-01", "name": "fake-penny"},
                "underlying": underlying,
            },
            "currency": "USD",
            "bid": None,
            "ask": None,
            "bid_size": None,
            "ask_size": None,
            "quote_time": None,
            **self._tags("option"),
            "receipt_time": self._now().to_canonical(),
            "delta": None,
            "implied_volatility": None,
        }

    def _get_quotes(self, args: BaseModel) -> ToolAnswer:
        a = _as(args, GetQuotesInput)
        wanted = {_contract_key(_obj(c.model_dump(mode="json"))) for c in a.contracts}
        options = [
            self._received(q)
            for q in self.option_quotes
            if _contract_key(_obj(q["contract"])) in wanted
        ]
        symbols = set(cast(list[str], a.model_dump(mode="json")["underlyings"]))
        unders = [self._received(q) for q in self.underlying_quotes if q["symbol"] in symbols]
        return {
            **self._header(),
            "option_quotes": cast(list[object], options),
            "underlying_quotes": cast(list[object], unders),
        }

    def _listed(self) -> dict[str, JsonObject]:
        """Every contract the fake knows, by its terms: the chain, the quotes, the positions
        and the orders' legs (the fake lists nothing else)."""
        known: dict[str, JsonObject] = {}
        contracts: list[JsonObject] = [_obj(e["contract"]) for e in self.chain]
        contracts += [_obj(q["contract"]) for q in self.option_quotes]
        contracts += [r.contract for r in self.positions.values()]
        contracts += [_obj(leg["contract"]) for o in self.orders for leg in o.legs]
        for c in contracts:
            own = _obj(c["broker_ids"]).get(self.personality)
            if own is not None:
                known.setdefault(_contract_key(c), c)
        return known

    def _resolve_contracts(self, args: BaseModel) -> ToolAnswer:
        a = _as(args, ResolveContractsInput)
        known = self._listed()
        out: list[object] = []
        for form in a.contracts:
            asked = _obj(form.model_dump(mode="json"))
            listed = known.get(_contract_key(asked))
            if listed is None:
                # A contract the broker does not list is a failed read, never a shorter
                # answer (G18).
                raise ToolFailure("BROKER_CALL_FAILED", "the broker lists no such contract")
            own = cast(str, _obj(listed["broker_ids"])[self.personality])
            named = _obj(asked["broker_ids"]).get(self.personality)
            if named is not None and named != own:
                raise ToolFailure(
                    "BROKER_REQUEST_INVALID", "the contract names another id for its terms"
                )
            ids = {**_obj(asked["broker_ids"]), self.personality: own}
            out.append({**asked, "broker_ids": dict(sorted(ids.items()))})
        return {**self._header(), "contracts": out}

    def _get_activities(self, args: BaseModel) -> ToolAnswer:
        since = _instant(_as(args, GetActivitiesInput).since)
        rows = [a for a in self.activities if Instant.parse(a["at"]).compare(since) >= 0]
        return {**self._header(), "activities": cast(list[object], rows)}

    def _get_executions(self, args: BaseModel) -> ToolAnswer:
        cursor = _as(args, GetExecutionsInput).cursor
        start = 0
        if cursor is not None:
            if not cursor.isdigit() or int(cursor) > len(self.executions):
                raise ToolFailure(
                    "BROKER_REQUEST_INVALID", "the cursor is not one this broker gave"
                )
            start = int(cursor)
        rows = self.executions[start:]
        return {
            **self._header(),
            "executions": cast(list[object], rows),
            "next_cursor": str(len(self.executions)),
        }

    def _get_untracked_orders(self, args: BaseModel) -> ToolAnswer:
        dumped = _as(args, GetUntrackedOrdersInput).model_dump(mode="json")
        known = set(cast(list[str], dumped["known_client_order_ids"]))
        rows = [
            o.wire()
            for o in self.orders
            if o.client_order_id not in known and not any(a in known for a in o.aliases)
        ]
        return {**self._header(), "orders": cast(list[object], rows)}

    def _get_market_hours(self, args: BaseModel) -> ToolAnswer:
        date = _as(args, GetMarketHoursInput).date
        hours = self.market_hours.get(date)
        if hours is None:
            raise ToolFailure("BROKER_CALL_FAILED", "the broker states no hours for that date")
        return {**self._header(), **self._received(hours)}

    def _get_order(self, args: BaseModel) -> ToolAnswer:
        cid = _as(args, GetOrderInput).client_order_id
        order = self._find(cid)
        if order is None or (
            order.visible_from is not None and self._now().compare(order.visible_from) < 0
        ):
            raise ToolFailure("BROKER_ORDER_NOT_FOUND", "no order has that client order id")
        return {**self._header(), "order": order.wire()}

    def _preview_order(self, args: BaseModel) -> ToolAnswer:
        req = _obj(_as(args, PreviewOrderInput).model_dump(mode="json")["order"])
        if self.personality == "alpaca":
            # AL-7, OD-14: Alpaca offers no margin preview. UNSUPPORTED, never a zero margin.
            return {"status": "UNSUPPORTED", **self._header()}
        # IB-15: IBKR's whatIf order answers the margin impact and the commission.
        quantity = self._check_request(req)
        legs = cast(list[JsonObject], req["legs"])
        limit = _obj(req["net_limit"])
        currency = cast(str, limit["currency"])
        net = _dec(limit["price"], "the net limit")
        multiplier = _dec(_obj(_obj(legs[0]["contract"])["multiplier"])["amount"], "a multiplier")
        if req["price_effect"] == "DEBIT":
            margin = net.times(multiplier).times(quantity)
        else:  # a credit: the widest strike distance less the credit, never below zero
            strikes = [
                _dec(_obj(_obj(leg["contract"])["strike"])["price"], "a strike") for leg in legs
            ]
            width = _ZERO
            for s in strikes:
                for t in strikes:
                    d = s.minus(t)
                    if d.compare(width) > 0:
                        width = d
            per = width.minus(net)
            margin = (per if per.sign() > 0 else _ZERO).times(multiplier).times(quantity)
        contracts = _ZERO
        for leg in legs:
            contracts = contracts.plus(quantity.times(Dec.from_integer(cast(int, leg["ratio"]))))
        commission = contracts.times(_IBKR_COMMISSION_PER_CONTRACT)
        if commission.compare(_IBKR_COMMISSION_MINIMUM) < 0:
            commission = _IBKR_COMMISSION_MINIMUM
        return {
            "status": "OK",
            **self._header(),
            "margin_delta": _money(currency, margin),
            "commission": _money(currency, commission),
        }

    # ---- write tools -----------------------------------------------------------------------

    def _place_order(self, args: BaseModel) -> ToolAnswer:
        req = _obj(_as(args, PlaceOrderInput).model_dump(mode="json")["order"])
        quantity = self._check_request(req)
        cid = cast(str, req["client_order_id"])
        if cid in self.used_client_order_ids:
            raise ToolFailure(
                "BROKER_CLIENT_ORDER_ID_REUSED", "that client order id was used before"
            )
        submit_error = self.faults.get("is_error_on_submit")
        if submit_error is not None and submit_error["placed"] is not True:
            raise ToolFailure("BROKER_CALL_FAILED", "the broker failed the submission")
        order = self._new_order(
            client_order_id=cid,
            legs=[dict(leg) for leg in cast(list[JsonObject], req["legs"])],
            quantity=quantity,
            net_limit=dict(_obj(req["net_limit"])),
            price_effect=cast(str, req["price_effect"]),
            time_in_force=cast(str, req["time_in_force"]),
        )
        self.placed_count += 1
        if submit_error is not None:
            raise ToolFailure("BROKER_CALL_FAILED", "the broker failed the submission")
        if "reject" in self.faults:
            order.status = "REJECTED"
            raise ToolFailure("BROKER_ORDER_REJECTED", "the broker rejected the order")
        window = self.faults.get("order_not_found_window")
        if window is not None:
            order.visible_from = self._later(cast(int, window["seconds"]))
        partial = self.faults.get("partial_fill")
        legged = self.faults.get("leg_fill_delay")
        if partial is not None:
            combos = _dec(partial["quantity"], "the partial quantity")
            self._fill(order, combos if combos.compare(quantity) < 0 else quantity)
        elif legged is not None and len(order.legs) > 1:
            self._fill(order, quantity, [0])
            rest = list(range(1, len(order.legs)))

            def fill_rest() -> None:
                if order.status in WORKING:
                    self._fill(order, quantity, rest)

            self._schedule(self._later(cast(int, legged["seconds"])), fill_rest)
        return {**self._header(), "order": order.wire()}

    def _cancel_order(self, args: BaseModel) -> ToolAnswer:
        cid = _as(args, CancelOrderInput).client_order_id
        order = self._find(cid)
        if order is None:
            raise ToolFailure("BROKER_ORDER_NOT_FOUND", "no order has that client order id")
        if order.status not in WORKING or order.status == "PENDING_CANCEL":
            raise ToolFailure("BROKER_ORDER_REJECTED", "the order is not cancelable")
        late = self.faults.get("late_fill_after_cancel")
        order.updated_at = self._now()
        if late is None:
            order.status = "CANCELED"
            return {**self._header(), "order": order.wire()}
        order.status = "PENDING_CANCEL"

        def late_fill() -> None:
            if order.status == "PENDING_CANCEL":
                self._fill(order, order.remaining())

        self._schedule(self._later(cast(int, late["after_seconds"])), late_fill)
        return {**self._header(), "order": order.wire()}

    def _replace_order(self, args: BaseModel) -> ToolAnswer:
        a = _as(args, ReplaceOrderInput)
        order = self._find(a.client_order_id)
        if order is None:
            raise ToolFailure("BROKER_ORDER_NOT_FOUND", "no order has that client order id")
        if a.new_client_order_id in self.used_client_order_ids:
            raise ToolFailure(
                "BROKER_CLIENT_ORDER_ID_REUSED", "that client order id was used before"
            )
        if order.status not in WORKING or order.status in ("PENDING_CANCEL", "PENDING_REPLACE"):
            raise ToolFailure("BROKER_ORDER_REJECTED", "the order is not replaceable")
        quantity = _dec(a.quantity, "the quantity")
        if quantity.sign() <= 0 or not quantity.is_integer():
            raise ToolFailure(
                "BROKER_REQUEST_INVALID", "the quantity is not a whole positive number"
            )
        if quantity.compare(order.filled_quantity) < 0:
            raise ToolFailure("BROKER_REQUEST_INVALID", "the quantity is below the filled quantity")
        limit = _obj(a.net_limit.model_dump(mode="json"))
        if limit["currency"] != order.net_limit["currency"]:
            raise ToolFailure("BROKER_REQUEST_INVALID", "the net limit is in another currency")
        if _dec(limit["price"], "the net limit").sign() < 0:
            raise ToolFailure("BROKER_REQUEST_INVALID", "the net limit is negative")
        now = self._now()
        if self.personality == "ibkr":
            # IB-17: IBKR modifies a working order in place (one action, not a cancel and a
            # new order): the broker order id stays; the old client order id still finds it.
            order.aliases.append(order.client_order_id)
            order.client_order_id = a.new_client_order_id
            order.quantity = quantity
            order.net_limit = limit
            order.updated_at = now
            self.used_client_order_ids.add(a.new_client_order_id)
            return {**self._header(), "order": order.wire()}
        # Alpaca answers a replace with a new order and marks the old one REPLACED. This is an
        # assumption, not a fact row: whether Alpaca replaces an `mleg` order in place is one
        # of the paper probes of Step 1H-review, and AL-20 leaves open whether a replace counts
        # as a new order. The contract allows both answers; a caller reads the order returned.
        order.status = "REPLACED"
        order.updated_at = now
        new = self._new_order(
            client_order_id=a.new_client_order_id,
            legs=[dict(leg) for leg in order.legs],
            quantity=quantity,
            net_limit=limit,
            price_effect=order.price_effect,
            time_in_force=order.time_in_force,
        )
        return {**self._header(), "order": new.wire()}

    # ---- fake/* control methods ------------------------------------------------------------

    def _configure(self, params: JsonObject) -> JsonObject:
        faults = params.get("faults")
        if not isinstance(faults, dict):
            raise JsonRpcError(INVALID_PARAMS, "faults is not an object")
        for name, value in cast(dict[str, object], faults).items():
            if name not in FAULTS:
                raise JsonRpcError(INVALID_PARAMS, f"unknown fault {name}")
            if value is None or value is False:
                self.faults.pop(name, None)
                if name == "torn_snapshot":
                    self._torn = None
                continue
            given: JsonObject = {} if value is True else _params(value)
            merged = dict(DEFAULTS[name])
            for key, v in given.items():
                if key not in merged or type(v) is not type(merged[key]):
                    raise JsonRpcError(INVALID_PARAMS, f"fault {name}: bad parameter {key}")
                merged[key] = v
            self.faults[name] = merged
            self._switched_on(name, merged)
        self._run_due()
        return {"faults": cast(list[object], sorted(self.faults))}

    def _switched_on(self, name: str, params: JsonObject) -> None:
        if name == "torn_snapshot":
            self._torn = (self._now(), [r.wire() for r in self.positions.values()])
        elif name == "assignment":
            delay = cast(int, params["activity_after_seconds"])
            self._schedule(
                self._later(cast(int, params["after_seconds"])),
                partial(self._assign_shorts, delay),
            )
        elif name == "auto_liquidation":
            self._schedule(self._later(cast(int, params["after_seconds"])), self._liquidate)

    def _list_filter(self, definitions: list[JsonObject]) -> list[JsonObject]:
        out = [dict(d) for d in definitions]
        drift = self._fault_tool("definition_drift")
        flip = self._fault_tool("read_only_hint_flip")
        missing = self._fault_tool("missing_tool")
        for d in out:
            if d["name"] == drift:
                d["description"] = f"{d['description']} (changed)"
            if d["name"] == flip:
                hint = _obj(d.get("annotations", {})).get("readOnlyHint")
                d["annotations"] = {"readOnlyHint": hint is not True}
        out = [d for d in out if d["name"] != missing]
        extra = self.faults.get("extra_tool")
        if extra is not None:
            out.append(
                {
                    "name": extra["name"],
                    "description": "A tool the classification table does not name.",
                    "inputSchema": {"type": "object", "properties": {}},
                    "annotations": {"readOnlyHint": True},
                }
            )
        return out

    def _seed(self, params: JsonObject) -> JsonObject:
        try:
            if "account" in params:
                account = {**self.account, **_params(params["account"])}
                GetAccountOutput.model_validate({**self._header(), **account})
                self.account = account
            if "positions" in params:
                # The class is the record's own (OWN); a seed need not repeat it.
                rows = [
                    _checked(Position, {"licence": OWN, **_params(p)})
                    for p in _list(params["positions"])
                ]
                self.positions = {}
                for p in rows:
                    price = _obj(p["average_price"])
                    self.positions[_contract_key(_obj(p["contract"]))] = PositionRow(
                        _obj(p["contract"]),
                        Dec.parse(p["quantity"]),
                        Dec.parse(price["price"]),
                        cast(str, price["currency"]),
                    )
            if "chain" in params:
                self.chain = [self._tagged(ChainEntry, "option", e) for e in _list(params["chain"])]
            if "quotes" in params:
                quotes = _params(params["quotes"])
                self.option_quotes = [
                    self._tagged(OptionQuote, "option", q)
                    for q in _list(quotes.get("option_quotes", []))
                ]
                self.underlying_quotes = [
                    self._tagged(UnderlyingQuote, "underlying", q)
                    for q in _list(quotes.get("underlying_quotes", []))
                ]
            if "market_hours" in params:
                hours: dict[str, JsonObject] = {}
                for h in _list(params["market_hours"]):
                    stamped = {**self._header(), **self._tags("hours"), **_params(h)}
                    stamped["receipt_time"] = self._now().to_canonical()
                    row = _checked(GetMarketHoursOutput, stamped)
                    hours[cast(str, row["date"])] = {
                        k: v for k, v in row.items() if k not in ("broker", "as_of", "receipt_time")
                    }
                self.market_hours = hours
        except (ValidationError, DecimalError, TypeError, KeyError) as e:
            raise JsonRpcError(INVALID_PARAMS, "seed does not fit the contract") from e
        return {"seeded": True}

    def _advance_clock(self, params: JsonObject) -> JsonObject:
        seconds = params.get("seconds", 0)
        micros = params.get("micros", 0)
        if type(seconds) is not int or type(micros) is not int or seconds < 0 or micros < 0:
            raise JsonRpcError(INVALID_PARAMS, "seconds and micros are whole and not negative")
        if not isinstance(self.clock, ManualClock):
            raise JsonRpcError(INVALID_PARAMS, "this fake reads the replay clock; advance it there")
        self.clock.advance_micros(seconds * _MICROS_PER_SECOND + micros)
        self._run_due()
        return {"as_of": self._now().to_canonical()}

    def _state(self, params: JsonObject) -> JsonObject:
        del params
        self._run_due()
        return {
            "as_of": self._now().to_canonical(),
            "orders": cast(list[object], [o.wire() for o in self.orders]),
            "positions": cast(list[object], [r.wire() for r in self.positions.values()]),
            "executions": cast(list[object], list(self.executions)),
            "activities": cast(list[object], list(self.activities)),
            "placed_count": self.placed_count,
            "calls": cast(list[object], list(self.calls)),
            "faults": cast(list[object], sorted(self.faults)),
        }

    def _emit(self, params: JsonObject) -> JsonObject:
        self._run_due()
        kind = params.get("kind")
        if kind == "fill":
            cid = params.get("client_order_id")
            order = self._find(cid) if type(cid) is str else None
            if order is None or order.status not in WORKING:
                raise JsonRpcError(INVALID_PARAMS, "no working order has that client order id")
            given = params.get("quantity")
            combos = order.remaining() if given is None else Dec.parse(given)
            if combos.sign() <= 0 or combos.compare(order.remaining()) > 0:
                raise JsonRpcError(INVALID_PARAMS, "the fill quantity is out of range")
            self._fill(order, combos)
        elif kind == "assignment":
            self._assign_shorts()
        elif kind == "auto_liquidation":
            self._liquidate()
        elif kind == "correction":
            eid = params.get("execution_id")
            price = params.get("price")
            original = next((e for e in self.executions if e["execution_id"] == eid), None)
            if original is None or type(price) is not str:
                raise JsonRpcError(INVALID_PARAMS, "no execution has that id, or no price")
            Dec.parse(price)
            corrected: JsonObject = {
                **original,
                "execution_id": self._next_id("fake-exec"),
                "price": {**_obj(original["price"]), "price": price},
                "at": self._now().to_canonical(),
                "corrects_execution_id": eid,
            }
            self.executions.append(corrected)
        else:
            raise JsonRpcError(INVALID_PARAMS, "unknown event kind")
        return {"as_of": self._now().to_canonical()}


def _money(currency: str, amount: Dec) -> JsonObject:
    """Money.to_canonical(): the amount at the currency's scale, rounded half-even."""
    scale = CURRENCY_SCALE[cast(Currency, currency)]
    return {"amount": amount.round_to(scale, mode=_HALF_EVEN).to_fixed(scale), "currency": currency}


def _params(value: object) -> JsonObject:
    if not isinstance(value, dict):
        raise JsonRpcError(INVALID_PARAMS, "an object was expected")
    return cast(JsonObject, value)


def _list(value: object) -> list[object]:
    if not isinstance(value, list):
        raise JsonRpcError(INVALID_PARAMS, "a list was expected")
    return cast(list[object], value)


def _checked(model: type[BaseModel], value: object) -> JsonObject:
    return cast(JsonObject, model.model_validate(value).model_dump(mode="json"))


def _instant(text: str) -> Instant:
    try:
        return Instant.parse(text)
    except TimeError as e:
        raise ToolFailure("BROKER_REQUEST_INVALID", "an instant is not valid") from e
