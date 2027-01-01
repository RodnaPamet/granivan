"""alpaca-read's tools against cassettes (Step 1b): every tool, the tags, a failed read is
never an empty answer, and no request is ever sent twice."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import cast

import pytest
from alpaca.common.rest import RESTClient

from granivan_broker_alpaca.service import AlpacaReadService
from granivan_broker_alpaca.testing import (
    TEST_KEYS,
    CassetteAdapter,
    Interaction,
    cassette_service,
    load_cassette,
)
from granivan_core.clock import FixedClock, SteppingClock
from granivan_core.instant import Instant
from granivan_core.mcp.broker import MARKET_DATA_TOOLS, BrokerClient
from granivan_core.mcp.errors import BrokerToolRefusedError
from granivan_core.mcp.transport import InProcessTransport

CASSETTES = Path(__file__).parent / "cassettes"
NOW = Instant.parse("2026-12-14T15:31:05.000000Z")
SPY_600_PUT = {
    "broker_ids": {"alpaca": "SPY261218P00600000"},
    "expiry": "2026-12-18",
    "multiplier": {"amount": "100.00", "currency": "USD"},
    "right": "PUT",
    "root": "SPY",
    "settlement": "PHYSICAL",
    "settlement_time": "PM",
    "strike": {"currency": "USD", "price": "600.000"},
    "style": "AMERICAN",
    "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
    "underlying": "SPY",
}
TAGS = {"src": "alpaca", "licence": "ALPACA_MSA", "plumbing_only": True}


def cassette(name: str) -> list[Interaction]:
    return load_cassette(CASSETTES / name)


def client_of(name: str, *, deadline_ms: int = 2_000) -> tuple[BrokerClient, CassetteAdapter]:
    service, adapter = cassette_service(FixedClock(NOW), cassette(name), deadline_ms=deadline_ms)
    client = BrokerClient(
        InProcessTransport(service.server().handle_line), needed=MARKET_DATA_TOOLS
    )
    return client.start(), adapter


# ---- every tool against its cassette ----------------------------------------------------


def test_the_chain_reads_every_page_and_tags_every_entry() -> None:
    client, adapter = client_of("chain_spy_two_pages.json")
    chain = client.get_option_chain("SPY", "2026-12-18").model_dump(mode="json")
    assert adapter.unused == 0 and len(adapter.seen) == 2
    assert chain["broker"] == "alpaca" and chain["as_of"] == NOW.to_canonical()
    entries = {e["contract"]["broker_ids"]["alpaca"]: e for e in chain["entries"]}
    assert sorted(entries) == ["SPY261218C00600000", "SPY261218P00590500", "SPY261218P00600000"]
    put = entries["SPY261218P00600000"]
    assert put["contract"] == SPY_600_PUT
    assert (put["bid"], put["ask"], put["bid_size"], put["ask_size"]) == (
        "1.20",
        "1.27",
        "16",
        "91",
    )
    assert put["quote_time"] == "2026-12-14T15:30:28.046330Z"  # truncated, never rounded
    assert put["delta"] == "-0.2512304109871954"  # exact: no float between the wire and here
    assert put["implied_volatility"] == "0.1872405712050441"
    # A bid of 0 is no bid (Alpaca's own meaning); an exponent is read exactly.
    call = entries["SPY261218C00600000"]
    assert (call["bid"], call["bid_size"], call["ask"]) == (None, None, "14.35")
    assert call["implied_volatility"] == "0.15"
    assert call["quote_time"] == "2026-12-14T15:30:27.000000Z"
    bare = entries["SPY261218P00590500"]
    assert bare["contract"]["strike"]["price"] == "590.500"
    assert (bare["bid"], bare["ask"], bare["quote_time"], bare["delta"]) == (None,) * 4
    for e in chain["entries"]:
        assert {k: e[k] for k in TAGS} == TAGS
        assert (e["feed"], e["quality"]) == ("alpaca_indicative", "indicative")
        assert e["receipt_time"] == NOW.to_canonical()


def test_an_empty_chain_is_answered_only_because_alpaca_answered_one() -> None:
    client, adapter = client_of("chain_spy_empty.json")
    chain = client.get_option_chain("SPY", "2026-12-18")
    assert chain.entries == [] and len(adapter.seen) == 1


def test_quotes_for_options_and_the_underlying_and_unavailable_for_a_missing_one() -> None:
    client, adapter = client_of("quotes_spy.json")
    missing = {**SPY_600_PUT, "broker_ids": {}, "strike": {"currency": "USD", "price": "590.000"}}
    quotes = client.get_quotes([SPY_600_PUT, missing], ["SPY"]).model_dump(mode="json")
    assert len(adapter.seen) == 2
    have, gone = quotes["option_quotes"]
    assert have["contract"] == SPY_600_PUT
    assert (have["bid"], have["ask"], have["quality"]) == ("1.21", "1.28", "indicative")
    assert have["quote_time"] == "2026-12-14T15:31:02.123456Z"
    assert gone["contract"]["broker_ids"] == {"alpaca": "SPY261218P00590000"}
    assert (gone["bid"], gone["ask"], gone["quote_time"], gone["quality"]) == (
        None,
        None,
        None,
        "unavailable",
    )
    (spy,) = quotes["underlying_quotes"]
    assert (spy["symbol"], spy["bid"], spy["ask"], spy["feed"]) == (
        "SPY",
        "602.10",
        "602.18",
        "alpaca_iex",
    )
    for r in [have, gone, spy]:
        assert {k: r[k] for k in TAGS} == TAGS
        assert r["quality"] != "ok"  # DV-13
        assert r["receipt_time"] == NOW.to_canonical()


def test_market_hours_of_a_trading_day_in_utc() -> None:
    client, _ = client_of("market_hours_open.json")
    hours = client.get_market_hours("2026-12-14").model_dump(mode="json")
    assert hours == {
        "broker": "alpaca",
        "as_of": NOW.to_canonical(),
        "date": "2026-12-14",
        "is_open": True,
        "open": "2026-12-14T14:30:00.000000Z",
        "close": "2026-12-14T21:00:00.000000Z",
        "src": "alpaca",
        "licence": "ALPACA_MSA",
        "receipt_time": NOW.to_canonical(),
    }


def test_market_hours_of_a_closed_day() -> None:
    client, _ = client_of("market_hours_closed.json")
    hours = client.get_market_hours("2026-12-25")
    assert (hours.is_open, hours.open, hours.close) == (False, None, None)


# ---- a failed read is a failure, never an empty answer (G18) ----------------------------


def test_a_timeout_is_a_failed_read_not_an_empty_list() -> None:
    client, adapter = client_of("chain_spy_timeout.json")
    with pytest.raises(BrokerToolRefusedError) as caught:
        client.get_option_chain("SPY", "2026-12-18")
    assert caught.value.code == "BROKER_CALL_FAILED"
    assert len(adapter.seen) == 1
    # The request carried the call's deadline as its timeout, never None (no wait forever).
    timeout = cast(tuple[float, float], adapter.seen[0].timeout)
    assert 0 < timeout[0] <= 2 and timeout[0] == timeout[1]


def test_a_call_past_its_deadline_sends_nothing_more_and_fails() -> None:
    # Each reading of the monotonic clock moves it on 1.5 s: the second page is past 2 s.
    clock = SteppingClock(NOW, step_micros=1_500_000)
    service, adapter = cassette_service(clock, cassette("chain_spy_two_pages.json"))
    client = BrokerClient(
        InProcessTransport(service.server().handle_line), needed=MARKET_DATA_TOOLS
    )
    with pytest.raises(BrokerToolRefusedError) as caught:
        client.start().get_option_chain("SPY", "2026-12-18")
    assert caught.value.code == "BROKER_CALL_FAILED"
    assert len(adapter.seen) == 1


def _chain(c: BrokerClient) -> object:
    return c.get_option_chain("SPY", "2026-12-18")


def _underlying(c: BrokerClient) -> object:
    return c.get_quotes([], ["SPY"])


@pytest.mark.parametrize(
    ("name", "call"),
    [("chain_spy_rate_limited_429.json", _chain), ("quotes_spy_gateway_504.json", _underlying)],
)
def test_a_429_or_504_is_one_request_and_a_failed_read(
    name: str, call: Callable[[BrokerClient], object]
) -> None:
    client, adapter = client_of(name)
    with pytest.raises(BrokerToolRefusedError) as caught:
        call(client)
    assert caught.value.code == "BROKER_CALL_FAILED"
    assert len(adapter.seen) == 1  # the cassette holds four answers; one request went out
    # The refusal carries fixed text: nothing of Alpaca's answer.
    assert caught.value.remote_detail.startswith("alpaca-read could not read")


def test_the_library_as_pinned_retries_despite_retry_attempts_zero(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Why AlpacaRest exists: alpaca-py reads retry_attempts=0 as 3 and resends a 429."""
    sleeps: list[object] = []
    monkeypatch.setattr("alpaca.common.rest.time.sleep", sleeps.append)
    plain = RESTClient(
        base_url="https://data.alpaca.markets",
        api_key=TEST_KEYS.key_id,
        secret_key=TEST_KEYS.secret_key,
        api_version="v1beta1",
        retry_attempts=0,
    )
    adapter = CassetteAdapter(cassette("chain_spy_rate_limited_429.json"))
    plain._session.mount("https://", adapter)  # pyright: ignore[reportPrivateUsage]
    params = {
        "feed": "indicative",
        "expiration_date": "2026-12-18",
        "root_symbol": "SPY",
        "limit": "1000",
    }
    with pytest.raises(Exception):  # noqa: B017 - the library's own APIError
        plain.get("/options/snapshots/SPY", params)  # pyright: ignore[reportUnknownMemberType]
    assert len(adapter.seen) == 4 and len(sleeps) == 3


def test_every_alpaca_client_of_the_service_has_its_retry_loop_off() -> None:
    service, _ = cassette_service(FixedClock(NOW), [])
    assert [c.retry_attempts for c in service.clients] == [0, 0, 0, 0]
    assert all(c._retry_codes == [] for c in service.clients)  # pyright: ignore[reportPrivateUsage]


# ---- requests that are not alpaca-read's -------------------------------------------------


def test_an_underlying_outside_the_contract_table_is_refused_with_nothing_sent() -> None:
    client, adapter = client_of("chain_spy_empty.json")
    with pytest.raises(BrokerToolRefusedError) as caught:
        client.get_option_chain("QQQ", "2026-12-18")
    assert caught.value.code == "BROKER_REQUEST_INVALID"
    other = {**SPY_600_PUT, "multiplier": {"amount": "10.00", "currency": "USD"}}
    with pytest.raises(BrokerToolRefusedError) as caught:
        client.get_quotes([other], [])
    assert caught.value.code == "BROKER_REQUEST_INVALID"
    with pytest.raises(BrokerToolRefusedError) as caught:
        client.get_quotes([{**SPY_600_PUT, "broker_ids": {"alpaca": "SPY261218C00600000"}}], [])
    assert caught.value.code == "BROKER_REQUEST_INVALID"
    assert adapter.seen == []


def test_the_service_serves_the_three_market_data_tools_and_nothing_else() -> None:
    service, _ = cassette_service(FixedClock(NOW), [])
    assert isinstance(service, AlpacaReadService)
    assert set(service.server().tools) == MARKET_DATA_TOOLS
    client, _ = client_of("chain_spy_empty.json")
    assert set(client.mcp.remote_tools) == MARKET_DATA_TOOLS
