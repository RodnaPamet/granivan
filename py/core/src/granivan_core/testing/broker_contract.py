# ruff: noqa: S101  (a pytest suite: assert is how its cases state their claims)
"""The broker contract suite (Step 1a, item 7): one pytest suite for every broker service.

A service's tests subclass the suites and supply a ``harness`` fixture (``BrokerHarness``):
a way to open a connection, the contracts it may trade and, for the fake broker only, its
control channel. py/broker_fake runs them on both personalities; Steps 1b, 1b2 and 5a run
``BrokerContractSuite`` against the real services with their own harness (in their
scheduled job, never on a pull request: G49).

- ``BrokerContractSuite`` needs no control channel: it observes state only through the
  broker's own reads (``get_untracked_orders`` with no known ids lists every order).
- ``MarketDataContractSuite`` needs only the market-data reads (``MARKET_DATA_TOOLS``), so a
  service of market data only (alpaca-read, Step 1b) runs it as well: every record states
  who delivered it, its feed, licence class, quality and receipt time, and an indicative
  or ALPACA_MSA record is never ``ok`` and always plumbing-only (G17, G19, DV-13).
- ``FakeBrokerFaultSuite`` drives the fake's faults (``fake/configure``) and the gates: an
  unknown remote tool, a changed definition, a readOnlyHint flip. It skips on a harness
  without control.
- The ported brake tests are granivan_core.testing.broker_brake.BrakeCases.

Every refusal is asserted by its code; every ALLOW asserts that the broker's state changed
and every DENY that it did not (the positive-control pairing of the brake tests).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Final, Protocol, cast

import pytest

from granivan_core.canonical_json import canonical_json_text
from granivan_core.instant import Instant
from granivan_core.mcp import jsonrpc
from granivan_core.mcp.broker import (
    BROKER_TOOL_NAMES,
    MARKET_DATA_TOOLS,
    READ_TOOLS,
    BrokerClient,
)
from granivan_core.mcp.errors import BrokerContractError, BrokerToolRefusedError
from granivan_core.mcp.transport import ClientTransport

JsonObject = dict[str, object]

FAKE_PREFIX: Final = "fake/"
SUITE_TIMEOUT_MS: Final = 5_000
EPOCH: Final = "2000-01-01T00:00:00.000000Z"
# The market day and chain the market-data suite reads (a real service's harness replays
# recordings of these).
SUITE_MARKET_DAY: Final = "2026-12-14"
SUITE_EXPIRY: Final = "2026-12-18"
# Feeds that are not firm quotes (AL-25, DV-10): a record from one is never quality ok.
INDICATIVE_FEEDS: Final = frozenset({"alpaca_indicative", "alpaca_iex"})


class FakeControl:
    """The fake broker's control channel (``fake/*``), over a connection of its own."""

    def __init__(self, client: BrokerClient) -> None:
        self._client = client

    def request(self, method: str, params: Mapping[str, object]) -> JsonObject:
        return self._client.mcp.extension_request(method, params)

    def configure(self, **faults: object) -> JsonObject:
        return self.request("fake/configure", {"faults": dict(faults)})

    def seed(self, **parts: object) -> JsonObject:
        return self.request("fake/seed", dict(parts))

    def advance(self, seconds: int = 0, micros: int = 0) -> str:
        answer = self.request("fake/advance_clock", {"seconds": seconds, "micros": micros})
        return cast(str, answer["as_of"])

    def state(self) -> JsonObject:
        return self.request("fake/state", {})

    def emit(self, kind: str, **params: object) -> JsonObject:
        return self.request("fake/emit", {"kind": kind, **params})

    def placed_count(self) -> int:
        return cast(int, self.state()["placed_count"])


class BrokerHarness(Protocol):
    """What a service's tests supply to run the suites against it."""

    @property
    def personality(self) -> str:
        """The broker name the service states in every read (``alpaca`` or ``ibkr``)."""
        ...

    @property
    def account_ref(self) -> str: ...

    def contract(self, strike: int, right: str = "PUT") -> JsonObject:
        """A full ContractIdForm the service may trade, its broker ids included."""
        ...

    def transport(self) -> ClientTransport:
        """A fresh connection to the service."""
        ...

    def control(self) -> FakeControl | None:
        """The fake's control channel; None for a real service."""
        ...


def connect(
    harness: BrokerHarness,
    *,
    needed: Iterable[str] = BROKER_TOOL_NAMES,
    timeout_ms: int = SUITE_TIMEOUT_MS,
    transport: ClientTransport | None = None,
) -> BrokerClient:
    """A started client: its gate passed, or BrokerContractError."""
    client = BrokerClient(
        harness.transport() if transport is None else transport,
        needed=needed,
        client_name="granivan-contract-suite",
        timeout_ms=timeout_ms,
    )
    return client.start()


def require_control(harness: BrokerHarness) -> FakeControl:
    control = harness.control()
    if control is None:
        pytest.skip("needs the fake broker's control channel")
    return control


def other_broker(personality: str) -> str:
    return "ibkr" if personality == "alpaca" else "alpaca"


def leg(contract: JsonObject, side: str, ratio: int = 1, intent: str = "OPEN") -> JsonObject:
    return {"contract": contract, "side": side, "ratio": ratio, "position_intent": intent}


def vertical(
    harness: BrokerHarness,
    client_order_id: str,
    *,
    quantity: str = "1",
    net: str = "1.25",
    short_strike: int = 600,
    long_strike: int = 595,
) -> JsonObject:
    """A put credit spread, one order of two legs."""
    return {
        "account_ref": harness.account_ref,
        "client_order_id": client_order_id,
        "order_type": "LIMIT",
        "legs": [
            leg(harness.contract(short_strike), "SELL"),
            leg(harness.contract(long_strike), "BUY"),
        ],
        "quantity": quantity,
        "net_limit": {"currency": "USD", "price": net},
        "price_effect": "CREDIT",
        "time_in_force": "DAY",
    }


def single(
    harness: BrokerHarness,
    client_order_id: str,
    *,
    side: str = "BUY",
    strike: int = 600,
    quantity: str = "1",
    net: str = "2.10",
) -> JsonObject:
    return {
        "account_ref": harness.account_ref,
        "client_order_id": client_order_id,
        "order_type": "LIMIT",
        "legs": [leg(harness.contract(strike), side)],
        "quantity": quantity,
        "net_limit": {"currency": "USD", "price": net},
        "price_effect": "DEBIT" if side == "BUY" else "CREDIT",
        "time_in_force": "DAY",
    }


def every_order(client: BrokerClient) -> list[str]:
    """The client order id of every order the broker holds, by the broker's own read."""
    return [o.client_order_id for o in client.get_untracked_orders([]).orders]


def reads_are_torn(*as_of: str) -> bool:
    """True when reads that must describe one moment were taken at different instants."""
    return len({Instant.parse(a).to_canonical() for a in as_of}) > 1


def refused(code: str, call: Callable[[], object]) -> BrokerContractError:
    """Run ``call``; it must raise BrokerContractError with ``code``. The error."""
    with pytest.raises(BrokerContractError) as caught:
        call()
    assert caught.value.code == code, str(caught.value)
    return caught.value


class RawSession:
    """JSON-RPC straight over a transport, with no gate and no argument check: it sends what
    a careless or hostile client would, to prove the server refuses it on its own."""

    def __init__(self, transport: ClientTransport) -> None:
        self._t = transport
        self._id = 0
        init = self.request(
            "initialize",
            {
                "protocolVersion": jsonrpc.PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "raw", "version": "0"},
            },
        )
        assert "result" in init
        self._t.send(jsonrpc.encode_message(jsonrpc.notification("notifications/initialized")))

    def send_line(self, line: bytes) -> JsonObject:
        self._t.send(line)
        answer = self._t.receive(SUITE_TIMEOUT_MS)
        assert answer is not None, "the server did not answer"
        return jsonrpc.decode_line(answer)

    def request(self, method: str, params: Mapping[str, object]) -> JsonObject:
        self._id += 1
        return self.send_line(jsonrpc.encode_message(jsonrpc.request(self._id, method, params)))

    def call(self, name: str, arguments: Mapping[str, object]) -> JsonObject:
        """A tools/call; its result (``isError`` may be true)."""
        message = self.request("tools/call", {"name": name, "arguments": dict(arguments)})
        assert "result" in message, message
        return cast(JsonObject, message["result"])


def tool_error_code(result: JsonObject) -> str | None:
    if result.get("isError") is not True:
        return None
    return cast(str, cast(JsonObject, result["structuredContent"])["code"])


@dataclass
class TamperingTransport:
    """Wraps a transport and rewrites each line the server sends (a man in the middle)."""

    inner: ClientTransport
    edit: Callable[[JsonObject], JsonObject]

    def send(self, line: bytes) -> None:
        self.inner.send(line)

    def receive(self, timeout_ms: int) -> bytes | None:
        line = self.inner.receive(timeout_ms)
        if line is None:
            return None
        return jsonrpc.encode_message(self.edit(jsonrpc.decode_line(line)))

    def close(self) -> None:
        self.inner.close()


# ---- the contract suite (any service) ---------------------------------------------------


class BrokerContractSuite:
    """The behaviour every broker service shows, observed only through the contract."""

    def test_every_read_states_its_broker_and_the_instant_it_read(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness, needed=READ_TOOLS)
        answers = [
            client.get_account(),
            client.get_positions(),
            client.get_open_orders(),
            client.get_completed_orders(EPOCH),
            client.get_option_chain("SPY", "2026-12-18"),
            client.get_quotes([harness.contract(600)], ["SPY"]),
            client.get_activities(EPOCH),
            client.get_executions(None),
            client.get_untracked_orders([]),
        ]
        for answer in answers:
            dumped = answer.model_dump(mode="json")
            assert dumped["broker"] == harness.personality
            Instant.parse(dumped["as_of"])

    def test_the_accounts_own_records_carry_the_licence_class_own(
        self, harness: BrokerHarness
    ) -> None:
        # Step 1b0 item 7 (§16): the account, its positions, orders and executions are OWN.
        client = connect(harness)
        client.place_order(single(harness, "suite-own-1"))
        records: list[JsonObject] = [client.get_account().model_dump(mode="json")]
        records += [p.model_dump(mode="json") for p in client.get_positions().positions]
        records += [o.model_dump(mode="json") for o in client.get_untracked_orders([]).orders]
        records += [e.model_dump(mode="json") for e in client.get_executions(None).executions]
        assert len(records) >= 2
        for r in records:
            assert r["licence"] == "OWN", r

    def test_a_limit_order_is_placed_and_found_by_its_client_order_id(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        placed = client.place_order(vertical(harness, "suite-place-1")).order
        assert placed.client_order_id == "suite-place-1"
        assert placed.status in ("NEW", "ACCEPTED")
        assert len(placed.legs) == 2
        found = client.get_order("suite-place-1").order
        assert found.broker_order_id == placed.broker_order_id
        assert every_order(client) == [*before, "suite-place-1"]  # ALLOW changed the state
        assert "suite-place-1" in [o.client_order_id for o in client.get_open_orders().orders]

    def test_client_order_id_reuse_is_refused_and_places_nothing(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        client.place_order(vertical(harness, "suite-reuse-1"))
        before = every_order(client)
        for again in (
            vertical(harness, "suite-reuse-1"),
            single(harness, "suite-reuse-1"),
        ):
            refused("BROKER_CLIENT_ORDER_ID_REUSED", lambda o=again: client.place_order(o))
        assert every_order(client) == before  # DENY left the state alone

    def test_any_order_type_but_limit_is_refused_by_client_and_server(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        raw = RawSession(harness.transport())
        for kind in ("MARKET", "STOP", "STOP_LIMIT", "limit", "TRAILING_STOP"):
            order = {**vertical(harness, f"suite-type-{kind}"), "order_type": kind}
            refused("BROKER_REQUEST_INVALID", lambda o=order: client.place_order(o))
            assert tool_error_code(raw.call("place_order", {"order": order})) == (
                "BROKER_REQUEST_INVALID"
            )
        assert every_order(client) == before

    def test_a_stop_price_or_order_class_field_is_refused_never_stripped(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        raw = RawSession(harness.transport())
        extras: list[JsonObject] = [
            {"stop_price": {"currency": "USD", "price": "1.00"}},
            {"order_class": "bracket"},
            {"notional": "500"},
        ]
        for i, extra in enumerate(extras):
            order = {**vertical(harness, f"suite-extra-{i}"), **extra}
            refused("BROKER_REQUEST_INVALID", lambda o=order: client.place_order(o))
            result = raw.call("place_order", {"order": order})
            assert tool_error_code(result) == "BROKER_REQUEST_INVALID"
        assert every_order(client) == before

    def test_a_leg_without_this_brokers_contract_id_is_refused(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        order = vertical(harness, "suite-leg-ids")
        legs = cast(list[JsonObject], order["legs"])
        first = cast(JsonObject, legs[0]["contract"])
        ids = cast(JsonObject, first["broker_ids"])
        theirs = other_broker(harness.personality)
        other_only = {**first, "broker_ids": {theirs: ids.get(theirs, "OTHER-1")}}
        wrong = {**order, "legs": [{**legs[0], "contract": other_only}, legs[1]]}
        # Another broker's id only: the schema passes it, the serving broker refuses it.
        refused("BROKER_REQUEST_INVALID", lambda: client.place_order(wrong))
        # No broker id at all: the schema itself refuses it, before anything is sent.
        no_ids: JsonObject = {**first, "broker_ids": {}}
        empty = {**order, "legs": [{**legs[0], "contract": no_ids}, legs[1]]}
        refused("BROKER_REQUEST_INVALID", lambda: client.place_order(empty))
        # No multiplier: a leg carries a full ContractId.
        bare = {k: v for k, v in first.items() if k != "multiplier"}
        partial = {**order, "legs": [{**legs[0], "contract": bare}, legs[1]]}
        refused("BROKER_REQUEST_INVALID", lambda: client.place_order(partial))
        assert every_order(client) == before

    def test_preview_is_the_brokers_own_or_unsupported_never_zero_margin(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        preview = client.preview_order(vertical(harness, "suite-preview-1")).model_dump(mode="json")
        assert preview["broker"] == harness.personality
        if harness.personality == "alpaca":
            # AL-7, OD-14: Alpaca has no margin preview; the answer carries no margin at all.
            assert preview["status"] == "UNSUPPORTED"
            assert "margin_delta" not in preview
        else:
            # IB-15: IBKR's whatIf states the margin and the commission.
            assert preview["status"] == "OK"
            assert cast(JsonObject, preview["commission"])["currency"] == "USD"
            assert cast(JsonObject, preview["margin_delta"])["amount"] != "0"
        assert every_order(client) == before  # a preview never places an order

    def test_cancel_moves_a_working_order_and_refuses_a_final_one(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        client.place_order(vertical(harness, "suite-cancel-1"))
        canceled = client.cancel_order("suite-cancel-1").order
        assert canceled.status in ("CANCELED", "PENDING_CANCEL")
        if canceled.status == "CANCELED":
            refused("BROKER_ORDER_REJECTED", lambda: client.cancel_order("suite-cancel-1"))
            assert client.get_order("suite-cancel-1").order.status == "CANCELED"
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.cancel_order("suite-cancel-none"))

    def test_replace_names_a_new_client_order_id_used_once(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        old = client.place_order(vertical(harness, "suite-replace-1")).order
        limit = {"currency": "USD", "price": "1.30"}
        new = client.replace_order("suite-replace-1", "suite-replace-2", "2", limit).order
        assert (new.client_order_id, new.quantity, new.net_limit.price) == (
            "suite-replace-2",
            "2",
            "1.30",
        )
        assert client.get_order("suite-replace-2").order.broker_order_id == new.broker_order_id
        if new.broker_order_id == old.broker_order_id:  # replaced in place (IBKR, IB-17)
            assert client.get_order("suite-replace-1").order.broker_order_id == old.broker_order_id
        else:  # a new order; the old one is final
            assert client.get_order("suite-replace-1").order.status == "REPLACED"
        refused(
            "BROKER_CLIENT_ORDER_ID_REUSED",
            lambda: client.replace_order("suite-replace-2", "suite-replace-1", "1", limit),
        )
        refused(
            "BROKER_ORDER_NOT_FOUND",
            lambda: client.replace_order("suite-replace-x", "suite-replace-y", "1", limit),
        )

    def test_a_listed_contract_resolves_to_this_brokers_id_and_an_unlisted_one_fails_the_read(
        self, harness: BrokerHarness
    ) -> None:
        # Step 1b0's follow-up (the owner's 1d ruling, 2026-12-22): a contract asked for by
        # its terms alone comes back with the serving broker's own id, in the order asked;
        # a contract the broker does not list fails the read (G18), never a shorter answer.
        client = connect(harness)
        client.place_order(single(harness, "suite-resolve-1"))
        listed = harness.contract(600)
        no_ids: dict[str, str] = {}
        bare: JsonObject = {**listed, "broker_ids": no_ids}
        answer = client.resolve_contracts([bare]).model_dump(mode="json")
        assert answer["broker"] == harness.personality
        (resolved,) = cast(list[JsonObject], answer["contracts"])
        ids = cast(dict[str, str], resolved["broker_ids"])
        own = cast(dict[str, str], listed["broker_ids"])[harness.personality]
        assert ids == {harness.personality: own}
        assert {k: v for k, v in resolved.items() if k != "broker_ids"} == {
            k: v for k, v in bare.items() if k != "broker_ids"
        }
        unlisted: JsonObject = {**harness.contract(1), "broker_ids": no_ids}
        with pytest.raises(BrokerToolRefusedError) as refused:
            client.resolve_contracts([bare, unlisted])
        assert refused.value.code == "BROKER_CALL_FAILED"

    def test_an_unknown_client_order_id_is_not_found(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.get_order("suite-never-placed"))

    def test_the_execution_cursor_moves_forward_only(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        first = client.get_executions(None)
        again = client.get_executions(first.next_cursor)
        assert again.executions == []
        assert again.next_cursor == first.next_cursor
        refused("BROKER_REQUEST_INVALID", lambda: client.get_executions("not-a-cursor"))

    def test_untracked_orders_are_those_the_caller_does_not_name(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        client.place_order(vertical(harness, "suite-tracked-1"))
        client.place_order(vertical(harness, "suite-untracked-1"))
        untracked = [
            o.client_order_id for o in client.get_untracked_orders(["suite-tracked-1"]).orders
        ]
        assert "suite-untracked-1" in untracked
        assert "suite-tracked-1" not in untracked

    def test_the_answer_text_is_the_canonical_text_of_the_structured_content(
        self, harness: BrokerHarness
    ) -> None:
        raw = RawSession(harness.transport())
        result = raw.call("get_account", {})
        content = cast(list[JsonObject], result["content"])
        assert result["isError"] is False
        assert content == [
            {"type": "text", "text": canonical_json_text(result["structuredContent"])}
        ]

    def test_a_call_with_arguments_outside_the_schema_answers_request_invalid(
        self, harness: BrokerHarness
    ) -> None:
        raw = RawSession(harness.transport())
        for args in ({"client_order_id": 7}, {}, {"client_order_id": "a", "extra": 1}):
            assert tool_error_code(raw.call("get_order", args)) == "BROKER_REQUEST_INVALID"
        unknown = raw.request("tools/call", {"name": "transfer_funds", "arguments": {}})
        assert cast(JsonObject, unknown["error"])["code"] == -32602
        other = raw.request("resources/list", {})
        assert cast(JsonObject, other["error"])["code"] == -32601


# ---- the market-data suite (any service that serves the market-data reads) --------------


def seed_market_data(control: FakeControl, harness: BrokerHarness) -> None:
    """Untagged records, so the fake stamps its personality's own tags on each."""
    quote: JsonObject = {
        "currency": "USD",
        "bid": "1.10",
        "ask": "1.20",
        "bid_size": "5",
        "ask_size": "7",
        "quote_time": "2026-12-14T14:29:59.000000Z",
    }
    contract = harness.contract(600)
    control.seed(
        chain=[{"contract": contract, **quote, "delta": "-0.31", "implied_volatility": "0.18"}],
        quotes={
            "option_quotes": [{"contract": contract, **quote}],
            "underlying_quotes": [{"symbol": "SPY", **quote}],
        },
        market_hours=[
            {
                "date": SUITE_MARKET_DAY,
                "is_open": True,
                "open": "2026-12-14T14:30:00.000000Z",
                "close": "2026-12-14T21:00:00.000000Z",
            }
        ],
    )


def market_data_records(client: BrokerClient, harness: BrokerHarness) -> list[JsonObject]:
    """Every chain entry and quote of the suite's reads, as JSON."""
    chain = client.get_option_chain("SPY", SUITE_EXPIRY).model_dump(mode="json")
    quotes = client.get_quotes([harness.contract(600)], ["SPY"]).model_dump(mode="json")
    return [
        *cast(list[JsonObject], chain["entries"]),
        *cast(list[JsonObject], quotes["option_quotes"]),
        *cast(list[JsonObject], quotes["underlying_quotes"]),
    ]


class MarketDataContractSuite:
    """What every market-data read states about where its data came from (G17, G19)."""

    @pytest.fixture(autouse=True)
    def _market_data(self, harness: BrokerHarness) -> None:
        control = harness.control()
        if control is not None:
            seed_market_data(control, harness)

    def test_every_market_data_record_states_its_source_feed_licence_and_both_times(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness, needed=MARKET_DATA_TOOLS)
        records = market_data_records(client, harness)
        assert records, "the suite's reads answered no record"
        for r in records:
            assert r["src"] == harness.personality
            assert cast(str, r["feed"]).startswith(f"{harness.personality}_")
            Instant.parse(r["receipt_time"])
            if r["quote_time"] is not None:
                Instant.parse(r["quote_time"])
            if r["quality"] == "unavailable":
                assert (r["bid"], r["ask"], r["quote_time"]) == (None, None, None)
        hours = client.get_market_hours(SUITE_MARKET_DAY).model_dump(mode="json")
        assert (hours["broker"], hours["src"]) == (harness.personality, harness.personality)
        Instant.parse(hours["receipt_time"])

    def test_an_indicative_or_alpaca_msa_record_is_never_ok_and_always_plumbing_only(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness, needed=MARKET_DATA_TOOLS)
        for r in market_data_records(client, harness):
            if r["feed"] in INDICATIVE_FEEDS or r["licence"] == "ALPACA_MSA":
                assert r["quality"] != "ok", r
                assert r["plumbing_only"] is True, r
            if r["licence"] == "IBKR":
                assert r["src"] == "ibkr"  # IBKR data is IBKR's own venue quote (D39)

    def test_a_market_data_client_needs_no_account_order_or_write_tool(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness, needed=MARKET_DATA_TOOLS)
        assert MARKET_DATA_TOOLS <= set(client.mcp.remote_tools)


# ---- the fault suite (the fake broker only) -----------------------------------------------


class FakeBrokerFaultSuite:
    """One test per injected fault and the client gates. Needs the fake's control channel."""

    def test_an_unknown_tool_on_the_remote_stops_the_client(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        control.configure(extra_tool={"name": "transfer_funds"})
        client = BrokerClient(harness.transport(), timeout_ms=SUITE_TIMEOUT_MS)
        refused("BROKER_TOOL_UNCLASSIFIED", client.start)
        # A client that failed its gate refuses every later call, and sends nothing.
        refused("BROKER_TOOL_UNCLASSIFIED", client.get_account)

    def test_a_changed_definition_stops_the_client(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        control.configure(definition_drift={"tool": "get_account"})
        refused("BROKER_TOOL_DRIFT", lambda: connect(harness))

    @pytest.mark.parametrize("tool", ["get_order", "place_order", "preview_order"])
    def test_a_read_only_hint_flip_stops_the_client(
        self, harness: BrokerHarness, tool: str
    ) -> None:
        control = require_control(harness)
        control.configure(read_only_hint_flip={"tool": tool})
        refused("BROKER_TOOL_DRIFT", lambda: connect(harness))

    def test_a_needed_tool_the_remote_does_not_list_stops_the_client(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        control.configure(missing_tool={"tool": "cancel_order"})
        refused("BROKER_TOOL_DRIFT", lambda: connect(harness))
        # A read-only client does not need it, and starts.
        connect(harness, needed=READ_TOOLS).get_account()

    def test_timeout_after_accept_places_the_order_and_never_answers(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness, timeout_ms=200)
        control.configure(timeout_after_accept=True)
        refused("BROKER_CALL_FAILED", lambda: client.place_order(vertical(harness, "f-timeout")))
        control.configure(timeout_after_accept=False)
        assert control.placed_count() == 1  # the broker has it, though the answer was lost
        assert client.get_order("f-timeout").order.client_order_id == "f-timeout"
        refused(
            "BROKER_CLIENT_ORDER_ID_REUSED",
            lambda: client.place_order(vertical(harness, "f-timeout")),
        )
        assert control.placed_count() == 1  # never sent twice

    def test_a_duplicate_response_is_dropped_never_acted_on(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(duplicate_response=True)
        placed = client.place_order(vertical(harness, "f-dup")).order
        control.configure(duplicate_response=False)
        found = client.get_order("f-dup").order  # answered by its own id, not the duplicate
        assert found.broker_order_id == placed.broker_order_id
        assert client.mcp.stale_answers == 1
        assert control.placed_count() == 1

    def test_partial_fill(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(partial_fill={"quantity": "1"})
        order = client.place_order(vertical(harness, "f-partial", quantity="3")).order
        assert (order.status, order.filled_quantity, order.quantity) == (
            "PARTIALLY_FILLED",
            "1",
            "3",
        )
        executions = [
            e for e in client.get_executions(None).executions if e.client_order_id == "f-partial"
        ]
        assert sorted(e.side for e in executions) == ["BUY", "SELL"]
        assert {p.quantity for p in client.get_positions().positions} == {"1", "-1"}

    def test_reject(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(reject=True)
        error = refused(
            "BROKER_ORDER_REJECTED", lambda: client.place_order(vertical(harness, "f-reject"))
        )
        assert isinstance(error, BrokerToolRefusedError)
        assert client.get_order("f-reject").order.status == "REJECTED"  # the evidence (G8)
        assert "f-reject" not in [o.client_order_id for o in client.get_open_orders().orders]
        completed = client.get_completed_orders(EPOCH).orders
        assert "f-reject" in [o.client_order_id for o in completed]
        assert client.get_positions().positions == []

    def test_late_fill_after_cancel(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(late_fill_after_cancel={"after_seconds": 1})
        client.place_order(vertical(harness, "f-late"))
        assert client.cancel_order("f-late").order.status == "PENDING_CANCEL"
        assert client.get_order("f-late").order.status == "PENDING_CANCEL"
        control.advance(seconds=1)
        filled = client.get_order("f-late").order
        assert (filled.status, filled.filled_quantity) == ("FILLED", "1")
        assert len(client.get_positions().positions) == 2

    def test_assignment(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        client.place_order(single(harness, "f-assign", side="SELL", net="3.00"))
        control.emit("fill", client_order_id="f-assign")
        assert [p.quantity for p in client.get_positions().positions] == ["-1"]
        control.configure(assignment={"after_seconds": 30})
        control.advance(seconds=29)
        assert client.get_activities(EPOCH).activities == []
        control.advance(seconds=1)
        activities = client.get_activities(EPOCH).activities
        assert [(a.type, a.quantity) for a in activities] == [("ASSIGNMENT", "1")]
        # AL-16: Alpaca's own code for an assignment is OPASN.
        expected_raw = "OPASN" if harness.personality == "alpaca" else "ASSIGNMENT"
        assert activities[0].type_raw == expected_raw
        assert client.get_positions().positions == []

    def test_leg_a_fills_and_leg_b_fills_eight_seconds_later(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(leg_fill_delay={"seconds": 8})
        order = client.place_order(vertical(harness, "f-legs")).order
        assert (order.status, order.filled_quantity) == ("PARTIALLY_FILLED", "0")
        sides = [e.side for e in client.get_executions(None).executions]
        assert sides == ["SELL"]  # leg A only
        assert [p.quantity for p in client.get_positions().positions] == ["-1"]
        control.advance(seconds=7)
        assert client.get_order("f-legs").order.status == "PARTIALLY_FILLED"
        control.advance(seconds=1)
        done = client.get_order("f-legs").order
        assert (done.status, done.filled_quantity) == ("FILLED", "1")
        legs = client.get_executions(None).executions
        assert [e.side for e in legs] == ["SELL", "BUY"]
        assert Instant.parse(legs[1].at).micros_since(Instant.parse(legs[0].at)) == 8_000_000

    def test_order_lookup_is_not_found_for_twenty_seconds_then_found(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(order_not_found_window={"seconds": 20})
        client.place_order(vertical(harness, "f-404"))
        control.configure(order_not_found_window=False)
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.get_order("f-404"))
        control.advance(seconds=19)
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.get_order("f-404"))
        control.advance(seconds=1)
        assert client.get_order("f-404").order.client_order_id == "f-404"
        assert control.placed_count() == 1

    def test_auto_liquidation_is_a_broker_order_with_its_own_source(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness)
        client.place_order(vertical(harness, "f-liq"))
        control.emit("fill", client_order_id="f-liq")
        control.configure(auto_liquidation={"after_seconds": 0})
        assert client.get_positions().positions == []
        untracked = client.get_untracked_orders(["f-liq"]).orders
        assert len(untracked) == 2  # one closing order per contract, none named by the caller
        for o in untracked:
            assert (o.source, o.status) == ("BROKER_LIQUIDATION", "FILLED")
            # AL-11: Alpaca marks these alpaca::auto_liquidate; IBKR's word is not recorded.
            expected = "alpaca::auto_liquidate" if harness.personality == "alpaca" else None
            assert o.source_raw == expected

    def test_contract_net_positions_are_shared_by_two_structures(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness)
        # Two verticals share the 600 put: one sells it, so does the other.
        client.place_order(vertical(harness, "f-net-a", short_strike=600, long_strike=595))
        client.place_order(vertical(harness, "f-net-b", short_strike=600, long_strike=590))
        control.emit("fill", client_order_id="f-net-a")
        control.emit("fill", client_order_id="f-net-b")
        rows = {p.contract.strike.price: p.quantity for p in client.get_positions().positions}
        assert rows == {"600": "-2", "595": "1", "590": "1"}  # one row for the shared contract
        # A third structure buys the 600 put back twice: the shared row nets to nothing.
        client.place_order(single(harness, "f-net-c", side="BUY", strike=600, quantity="2"))
        control.emit("fill", client_order_id="f-net-c")
        rows = {p.contract.strike.price: p.quantity for p in client.get_positions().positions}
        assert rows == {"595": "1", "590": "1"}

    def test_is_error_on_submit(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(is_error_on_submit=True)
        refused("BROKER_CALL_FAILED", lambda: client.place_order(vertical(harness, "f-err-1")))
        assert control.placed_count() == 0
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.get_order("f-err-1"))
        # The nasty case: the broker answers an error, yet holds the order.
        control.configure(is_error_on_submit={"placed": True})
        refused("BROKER_CALL_FAILED", lambda: client.place_order(vertical(harness, "f-err-2")))
        assert control.placed_count() == 1
        assert client.get_order("f-err-2").order.status == "NEW"

    def test_an_oversized_chain_is_refused_by_the_client(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        assert client.get_option_chain("SPY", "2026-12-18").entries == []
        control.configure(oversized_chain={"entries": 2001})
        refused("BROKER_RESPONSE_INVALID", lambda: client.get_option_chain("SPY", "2026-12-18"))
        control.configure(oversized_chain={"entries": 2000})  # the contract's maximum passes
        assert len(client.get_option_chain("SPY", "2026-12-18").entries) == 2000

    def test_a_torn_snapshot_is_detectable_by_its_read_times(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        client.place_order(vertical(harness, "f-torn"))
        positions = client.get_positions()
        orders = client.get_open_orders()
        assert not reads_are_torn(positions.as_of, orders.as_of)
        control.configure(torn_snapshot=True)  # positions freeze at this moment
        control.advance(seconds=5)
        control.emit("fill", client_order_id="f-torn")
        positions = client.get_positions()
        orders = client.get_completed_orders(EPOCH)
        # Inconsistent: the order is FILLED, yet the positions show nothing.
        assert positions.positions == []
        assert [o.status for o in orders.orders] == ["FILLED"]
        assert reads_are_torn(positions.as_of, orders.as_of)
        control.configure(torn_snapshot=False)
        assert not reads_are_torn(client.get_positions().as_of, client.get_open_orders().as_of)

    def test_an_execution_correction_names_the_execution_it_corrects(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness)
        client.place_order(single(harness, "f-corr"))
        control.emit("fill", client_order_id="f-corr")
        first = client.get_executions(None)
        original = first.executions[0]
        control.emit("correction", execution_id=original.execution_id, price="2.05")
        later = client.get_executions(first.next_cursor).executions
        assert [(e.corrects_execution_id, e.price.price) for e in later] == [
            (original.execution_id, "2.05")
        ]
