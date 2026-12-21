"""The IB Gateway health check over cassettes (Step 1b0 item 4; Step 5a item 6).

Healthy, not started, unhealthy (the API silent, reqCurrentTime unanswered) and the wrong
account, each from a recorded conversation; each refusal names its own code.
"""

from __future__ import annotations

import pytest

from granivan_broker_ibkr.health import HEALTHY, Health, classify_connect_failure
from granivan_broker_ibkr.testing import load, replay


def _start(cassette: str) -> Health:
    r = replay(load(cassette))
    try:
        assert r.started is not None
        assert r.problems == []
        return r.started
    finally:
        r.close()


def test_a_gateway_that_answers_and_opens_the_paper_account_is_healthy() -> None:
    assert _start("health_healthy") == HEALTHY


@pytest.mark.parametrize(
    ("cassette", "state", "reason", "code"),
    [
        ("health_not_started", "not_started", "connect_failed", "GATEWAY_NOT_STARTED"),
        ("health_connect_hangs", "not_started", "connect_failed", "GATEWAY_NOT_STARTED"),
        ("health_api_silent", "unhealthy", "connect_failed", "GATEWAY_UNHEALTHY"),
        ("health_current_time_timeout", "unhealthy", "current_time_timeout", "GATEWAY_UNHEALTHY"),
        ("health_wrong_account", "wrong_account", "managed_accounts", "BINDING_MISMATCH"),
        ("health_two_accounts", "wrong_account", "managed_accounts", "BINDING_MISMATCH"),
    ],
)
def test_each_failure_is_told_apart_and_refuses_with_its_code(
    cassette: str, state: str, reason: str, code: str
) -> None:
    health = _start(cassette)
    assert (health.state, health.reason) == (state, reason)
    refusal = health.refusal()
    assert refusal.code == code
    # The refusal names the state in fixed words, never a value the gateway sent.
    assert "DU" not in str(refusal) and "@fake" not in str(refusal)


def test_a_not_started_gateway_is_one_whose_tcp_never_came_up() -> None:
    assert classify_connect_failure(tcp_established=False, reason="x").state == "not_started"
    assert classify_connect_failure(tcp_established=True, reason="x").state == "unhealthy"


def test_a_healthy_gateway_is_not_a_refusal() -> None:
    with pytest.raises(ValueError, match="not a refusal"):
        HEALTHY.refusal()


def test_an_unhealthy_gateway_leaves_the_session_closed() -> None:
    r = replay(load("health_current_time_timeout"))
    try:
        assert not r.session.ready
    finally:
        r.close()
