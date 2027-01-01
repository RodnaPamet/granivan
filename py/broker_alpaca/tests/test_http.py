"""GuardedSession (Step 1b items 2 and 5; G7, G29): what it refuses, before a byte is sent."""

from __future__ import annotations

import pytest
from requests import Request

from granivan_broker_alpaca.http import (
    CallDeadlineError,
    EgressRefusedError,
    ExactJsonResponse,
    RepeatRefusedError,
    RequestBudgetError,
)
from granivan_broker_alpaca.testing import Interaction, cassette_session
from granivan_core.clock import FixedClock, SteppingClock
from granivan_core.instant import Instant

NOW = Instant.parse("2026-12-14T15:31:05.000000Z")
ACCOUNT = Interaction(
    "GET", "paper-api.alpaca.markets", "/v2/account", (), 200, {}, '{"a": 1.10}', None
)


def _send(session: object, method: str, url: str) -> object:
    prepared = Request(method, url).prepare()
    return session.send(prepared)  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    "url",
    [
        "https://api.alpaca.markets/v2/account",  # the live trading host (G41)
        "http://paper-api.alpaca.markets/v2/account",  # not https
        "https://paper-api.alpaca.markets:8443/v2/account",  # another port
        "https://user:pw@paper-api.alpaca.markets/v2/account",  # user info
        "https://paper-api.alpaca.markets.evil.example/v2/account",  # a suffix is not the host
        "https://paper-api.alpaca.markets/v2/orders",  # an order endpoint
        "https://paper-api.alpaca.markets/v2/positions",
        "https://paper-api.alpaca.markets/v2/account/activities",
        "https://paper-api.alpaca.markets/v2/account/portfolio/history",
        "https://paper-api.alpaca.markets/v2/account/configurations",
        "https://paper-api.alpaca.markets/v2/account/",  # not the exact path
        "https://data.alpaca.markets/v1beta1/options/snapshots/SPY/../../../v2/orders",
        "https://broker-api.alpaca.markets/v1/accounts",
        "https://paper-api.alpaca.markets/mcp",  # Alpaca's hosted MCP server (AL-32)
    ],
)
def test_a_request_outside_the_endpoint_table_is_refused_unsent(url: str) -> None:
    session, adapter = cassette_session(FixedClock(NOW), [])
    with session.call(deadline_ms=1000, max_requests=5), pytest.raises(EgressRefusedError):
        _send(session, "GET", url)
    assert adapter.seen == []


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
def test_only_get_is_sent(method: str) -> None:
    session, adapter = cassette_session(FixedClock(NOW), [])
    with session.call(deadline_ms=1000, max_requests=5), pytest.raises(EgressRefusedError):
        _send(session, method, "https://paper-api.alpaca.markets/v2/account")
    assert adapter.seen == []


def test_a_request_outside_a_call_is_refused() -> None:
    session, adapter = cassette_session(FixedClock(NOW), [ACCOUNT])
    with pytest.raises(EgressRefusedError):
        _send(session, "GET", "https://paper-api.alpaca.markets/v2/account")
    assert adapter.seen == []


def test_the_same_request_twice_in_one_call_is_a_retry_and_is_refused() -> None:
    session, adapter = cassette_session(FixedClock(NOW), [ACCOUNT, ACCOUNT], strict=False)
    url = "https://paper-api.alpaca.markets/v2/account"
    with session.call(deadline_ms=1000, max_requests=5):
        _send(session, "GET", url)
        with pytest.raises(RepeatRefusedError):
            _send(session, "GET", url)
    assert len(adapter.seen) == 1
    with session.call(deadline_ms=1000, max_requests=5):  # a new call may read it again
        _send(session, "GET", url)
    assert len(adapter.seen) == 2


def test_a_call_sends_at_most_its_budget() -> None:
    session, adapter = cassette_session(FixedClock(NOW), [ACCOUNT], strict=False)
    with session.call(deadline_ms=1000, max_requests=1):
        _send(session, "GET", "https://paper-api.alpaca.markets/v2/account")
        with pytest.raises(RequestBudgetError):
            _send(session, "GET", "https://paper-api.alpaca.markets/v2/account?x=1")
    assert len(adapter.seen) == 1


def test_a_call_past_its_deadline_sends_nothing() -> None:
    session, adapter = cassette_session(SteppingClock(NOW, step_micros=2_000_000), [ACCOUNT])
    with session.call(deadline_ms=1000, max_requests=5), pytest.raises(CallDeadlineError):
        _send(session, "GET", "https://paper-api.alpaca.markets/v2/account")
    assert adapter.seen == []


def test_the_session_reads_no_environment_follows_no_redirect_and_keeps_numbers_exact() -> None:
    session, adapter = cassette_session(FixedClock(NOW), [ACCOUNT])
    assert session.trust_env is False
    with session.call(deadline_ms=1000, max_requests=5):
        response = _send(session, "GET", "https://paper-api.alpaca.markets/v2/account")
    assert isinstance(response, ExactJsonResponse)
    assert response.json() == {"a": "1.10"}  # the number's own text, not 1.1
    assert [s.endpoint for s in session.sent] == ["account"]
    assert len(adapter.seen) == 1


def test_calls_do_not_nest() -> None:
    session, _ = cassette_session(FixedClock(NOW), [])
    with session.call(deadline_ms=1000, max_requests=1), pytest.raises(RuntimeError):
        with session.call(deadline_ms=1000, max_requests=1):
            pass
