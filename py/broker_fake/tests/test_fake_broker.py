"""The fake broker itself: its personalities, its control channel, its seed, its clock, and
proof that a fault switched on fails the contract suite as expected."""

from __future__ import annotations

from collections.abc import Callable
from typing import cast

import pytest

from granivan_broker_fake import PACKAGE_NAME
from granivan_broker_fake.broker import DEFAULT_START, PERSONALITIES, FakeBroker
from granivan_broker_fake.faults import DEFAULTS, FAULTS
from granivan_broker_fake.harness import FakeHarness, fake_contract
from granivan_core.clock import FixedClock, ReplayClock
from granivan_core.instant import Instant
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.server import JsonObject
from granivan_core.testing.broker_contract import (
    EPOCH,
    BrokerContractSuite,
    RawSession,
    connect,
    single,
    vertical,
)


@pytest.fixture(params=PERSONALITIES)
def harness(request: pytest.FixtureRequest) -> FakeHarness:
    return FakeHarness(request.param)


def code_of(call: Callable[[], object]) -> str:
    with pytest.raises(BrokerContractError) as caught:
        call()
    return caught.value.code


def rpc_error(message: JsonObject) -> int:
    return cast(int, cast(JsonObject, message["error"])["code"])


def test_the_package_loads_under_its_distribution_name() -> None:
    assert PACKAGE_NAME == "granivan-broker-fake"


def test_every_fault_has_defaults_and_nothing_else_does() -> None:
    assert set(DEFAULTS) == FAULTS
    assert len(FAULTS) == 16


def test_the_control_channel_is_refused_without_control_mode() -> None:
    raw = RawSession(FakeBroker("alpaca", control=False).transport())
    for method in ("fake/configure", "fake/seed", "fake/advance_clock", "fake/state", "fake/emit"):
        assert rpc_error(raw.request(method, {})) == -32601


def test_configure_refuses_an_unknown_fault_or_parameter(harness: FakeHarness) -> None:
    raw = RawSession(harness.transport())
    for faults in (
        {"no_such_fault": True},
        {"partial_fill": {"quantity": 1}},  # a number where the parameter is a string
        {"reject": {"after": 1}},
        {"oversized_chain": {"entries": "2001"}},
    ):
        assert rpc_error(raw.request("fake/configure", {"faults": faults})) == -32602
    # A float never gets past the framing: the line is not canonical JSON.
    line = b'{"id":9,"jsonrpc":"2.0","method":"fake/configure",'
    line += b'"params":{"faults":{"oversized_chain":{"entries":2001.5}}}}\n'
    assert rpc_error(raw.send_line(line)) == -32700


def test_the_clock_starts_fixed_and_moves_only_when_advanced(harness: FakeHarness) -> None:
    control = harness.control()
    assert control is not None
    client = connect(harness)
    assert client.get_account().as_of == DEFAULT_START
    assert client.get_account().as_of == DEFAULT_START  # no wall clock (G3)
    assert control.advance(seconds=90) == "2026-12-14T14:31:30.000000Z"
    assert client.get_positions().as_of == "2026-12-14T14:31:30.000000Z"
    raw = RawSession(harness.transport())
    assert rpc_error(raw.request("fake/advance_clock", {"seconds": -1})) == -32602


def test_on_the_replay_clock_the_fake_reads_it_and_refuses_advance_clock() -> None:
    at = Instant.parse("2026-12-14T15:00:00.000000Z")
    fake = FakeBroker("alpaca", clock=ReplayClock(at, 60, monotonic=FixedClock(at)), control=True)
    raw = RawSession(fake.transport())
    assert rpc_error(raw.request("fake/advance_clock", {"seconds": 1})) == -32602
    assert fake.clock.now() == at


def test_replace_differs_by_personality(harness: FakeHarness) -> None:
    client = connect(harness)
    old = client.place_order(vertical(harness, "r-1")).order
    limit = {"currency": "USD", "price": "1.40"}
    new = client.replace_order("r-1", "r-2", "1", limit).order
    if harness.personality == "ibkr":
        # IB-17: modified in place; the broker order id stays and the old id still finds it.
        assert new.broker_order_id == old.broker_order_id
        assert client.get_order("r-1").order.client_order_id == "r-2"
        assert len(client.get_untracked_orders([]).orders) == 1
    else:
        # Alpaca: a new order, the old one REPLACED (no fact row yet; Step 1b measures it).
        assert new.broker_order_id != old.broker_order_id
        assert client.get_order("r-1").order.status == "REPLACED"
        assert len(client.get_untracked_orders([]).orders) == 2


def test_preview_differs_by_personality(harness: FakeHarness) -> None:
    client = connect(harness)
    preview = client.preview_order(vertical(harness, "p-1", quantity="2", net="1.25"))
    dumped = preview.model_dump(mode="json")
    if harness.personality == "alpaca":
        assert dumped == {"status": "UNSUPPORTED", "broker": "alpaca", "as_of": DEFAULT_START}
    else:
        # (5 wide - 1.25 credit) x 100 x 2 = 750.00; 4 contracts x 0.65 = 2.60 (IB-36).
        assert dumped["margin_delta"] == {"amount": "750.00", "currency": "USD"}
        assert dumped["commission"] == {"amount": "2.60", "currency": "USD"}
        one = client.preview_order(single(harness, "p-2", net="2.10")).model_dump(mode="json")
        assert one["commission"] == {"amount": "1.00", "currency": "USD"}  # the minimum
        assert one["margin_delta"] == {"amount": "210.00", "currency": "USD"}


def test_seeded_reads_answer_what_was_seeded(harness: FakeHarness) -> None:
    control = harness.control()
    assert control is not None
    contract = fake_contract(600)
    quote: JsonObject = {
        "currency": "USD",
        "bid": "1.10",
        "ask": "1.20",
        "bid_size": "5",
        "ask_size": "7",
        "quote_time": DEFAULT_START,
    }
    control.seed(
        account={"cash": {"amount": "2500.50", "currency": "USD"}},
        positions=[
            {
                "contract": contract,
                "quantity": "-3",
                "average_price": {"currency": "USD", "price": "1.15"},
            }
        ],
        chain=[{"contract": contract, **quote, "delta": "-0.31", "implied_volatility": "0.18"}],
        quotes={
            "option_quotes": [{"contract": contract, **quote}],
            "underlying_quotes": [{"symbol": "SPY", **quote}],
        },
        market_hours=[
            {
                "date": "2026-12-14",
                "is_open": True,
                "open": "2026-12-14T14:30:00.000000Z",
                "close": "2026-12-14T21:00:00.000000Z",
            }
        ],
    )
    client = connect(harness)
    assert client.get_account().cash.amount == "2500.50"
    assert [p.quantity for p in client.get_positions().positions] == ["-3"]
    chain = client.get_option_chain("SPY", "2026-12-18").entries
    assert [(e.bid, e.delta) for e in chain] == [("1.10", "-0.31")]
    quotes = client.get_quotes([contract], ["SPY", "QQQ"])
    assert (len(quotes.option_quotes), [q.symbol for q in quotes.underlying_quotes]) == (1, ["SPY"])
    hours = client.get_market_hours("2026-12-14")
    assert (hours.is_open, hours.close) == (True, "2026-12-14T21:00:00.000000Z")
    assert code_of(lambda: client.get_market_hours("2026-12-15")) == "BROKER_CALL_FAILED"
    raw = RawSession(harness.transport())
    bad_seed = raw.request("fake/seed", {"positions": [{"contract": contract, "quantity": 3}]})
    assert rpc_error(bad_seed) == -32602


def test_market_data_carries_its_personalitys_tags_and_the_receipt_time_of_the_answer(
    harness: FakeHarness,
) -> None:
    control = harness.control()
    assert control is not None
    contract = fake_contract(600)
    quote: JsonObject = {
        "currency": "USD",
        "bid": "1.10",
        "ask": "1.20",
        "bid_size": "5",
        "ask_size": "7",
        "quote_time": DEFAULT_START,
    }
    stale = {"contract": fake_contract(605), **quote, "quality": "stale"}
    control.seed(quotes={"option_quotes": [{"contract": contract, **quote}, stale]})
    client = connect(harness)
    later = control.advance(seconds=90)
    tagged, overridden = client.get_quotes([contract, fake_contract(605)], []).option_quotes
    if harness.personality == "alpaca":
        # Alpaca's free plan as alpaca-read serves it (AL-25, DV-13, OD-98).
        expected = ("alpaca", "alpaca_indicative", "ALPACA_MSA", "indicative", True)
    else:
        expected = ("ibkr", "ibkr_realtime", "IBKR", "ok", False)
    got = (tagged.src, tagged.feed.root, tagged.licence.root, tagged.quality.root)
    assert (*got, tagged.plumbing_only) == expected
    # Event time is what was seeded; receipt time is the fake's clock when it answered.
    assert (tagged.quote_time, tagged.receipt_time) == (DEFAULT_START, later)
    assert overridden.quality.root == "stale"  # a seed may set a record's own tags
    raw = RawSession(harness.transport())
    bad = {"contract": contract, **quote, "licence": "NOT_A_CLASS"}
    assert rpc_error(raw.request("fake/seed", {"chain": [bad]})) == -32602


def test_an_order_placed_before_now_is_listed_by_completed_orders_since(
    harness: FakeHarness,
) -> None:
    control = harness.control()
    assert control is not None
    client = connect(harness)
    client.place_order(single(harness, "c-1"))
    client.cancel_order("c-1")
    later = control.advance(seconds=60)
    assert [o.client_order_id for o in client.get_completed_orders(EPOCH).orders] == ["c-1"]
    assert client.get_completed_orders(later).orders == []


@pytest.mark.parametrize(
    ("fault", "case"),
    [
        ("is_error_on_submit", "test_a_limit_order_is_placed_and_found_by_its_client_order_id"),
        ("reject", "test_client_order_id_reuse_is_refused_and_places_nothing"),
        ("missing_tool", "test_every_read_states_its_broker_and_the_instant_it_read"),
        ("oversized_chain", "test_every_read_states_its_broker_and_the_instant_it_read"),
    ],
)
def test_a_fault_switched_on_fails_the_contract_suite(
    harness: FakeHarness, fault: str, case: str
) -> None:
    suite = BrokerContractSuite()
    run = cast(Callable[[FakeHarness], None], getattr(suite, case))
    run(FakeHarness(harness.fake.personality))  # the positive control: it passes clean
    control = harness.control()
    assert control is not None
    params: object = {"tool": "get_activities"} if fault == "missing_tool" else True
    control.configure(**{fault: params})
    with pytest.raises(BrokerContractError):
        run(harness)


@pytest.mark.parametrize("delay", [0, 30])
def test_assignment_changes_the_position_at_once_and_posts_its_activity_after_its_delay(
    harness: FakeHarness, delay: int
) -> None:
    # AL-16 (Step 1e2): the position changes first; the activity can post later.
    control = harness.control()
    assert control is not None
    contract = fake_contract(600)
    short = {
        "contract": contract,
        "quantity": "-1",
        "average_price": {"currency": "USD", "price": "1.15"},
    }
    control.seed(positions=[short])
    client = connect(harness)
    control.configure(assignment={"activity_after_seconds": delay})
    assert client.get_positions().positions == []
    seen = client.get_activities(EPOCH).activities
    if delay == 0:
        assert [a.type for a in seen] == ["ASSIGNMENT"]
        return
    assert seen == []
    control.advance(seconds=delay - 1)
    assert client.get_activities(EPOCH).activities == []
    control.advance(seconds=1)
    posted = client.get_activities(EPOCH).activities
    assert [(a.type, a.quantity) for a in posted] == [("ASSIGNMENT", "1")]
    # The activity states when the assignment happened, not when it posted.
    assert posted[0].at == DEFAULT_START
