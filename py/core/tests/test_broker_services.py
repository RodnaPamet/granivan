"""The Python broker services' registry and the first steps of their start (Step 1b; G31)."""

from __future__ import annotations

import json

import pytest

from granivan_core.broker_services import (
    BROKER_SERVICES,
    begin_start,
    parse_start_args,
    refusal_line,
    registry_json,
    status_of,
)
from granivan_core.errors import GranivanError


def _refused(argv: list[str], **kw: bool) -> GranivanError:
    with pytest.raises(GranivanError) as caught:
        begin_start("alpaca-read", argv, **kw)
    return caught.value


def test_each_service_exists_once_per_binding_and_declares_only_its_bindings_secrets() -> None:
    assert sorted(BROKER_SERVICES) == [
        "alpaca-read-live",
        "alpaca-read-paper",
        "ibkr-orders-live",
        "ibkr-orders-paper",
        "ibkr-read-live",
        "ibkr-read-paper",
    ]
    for s in BROKER_SERVICES.values():
        assert s.name == f"{s.kind}-{s.binding}"
        assert all(d.binding == s.binding and d.name.endswith(f"-{s.binding}") for d in s.secrets)
    doc = json.loads(registry_json())
    assert [x["name"] for x in doc["services"]] == [
        "alpaca-read-paper",
        "alpaca-read-live",
        "ibkr-read-paper",
        "ibkr-read-live",
        "ibkr-orders-paper",
        "ibkr-orders-live",
    ]
    ibkr = BROKER_SERVICES["ibkr-read-paper"]
    assert (ibkr.module, [d.name for d in ibkr.secrets]) == (
        "granivan_broker_ibkr",
        ["ibkr-account-id-paper"],
    )
    # Step 1b2: the order service holds the account id and its one client's token.
    orders = BROKER_SERVICES["ibkr-orders-paper"]
    assert (orders.module, [d.name for d in orders.secrets]) == (
        "granivan_broker_ibkr",
        ["ibkr-account-id-paper", "ibkr-orders-client-token-paper"],
    )


def test_the_live_ibkr_read_refuses_live_not_enabled_while_the_brake_holds() -> None:
    with pytest.raises(GranivanError) as caught:
        begin_start("ibkr-read", ["--process", "ibkr-read-live", "--config", "/nonexistent/c.yaml"])
    assert caught.value.code == "LIVE_NOT_ENABLED" and status_of(caught.value.code) == 64


def test_the_live_ibkr_orders_refuses_live_not_enabled_while_the_brake_holds() -> None:
    with pytest.raises(GranivanError) as caught:
        begin_start(
            "ibkr-orders", ["--process", "ibkr-orders-live", "--config", "/nonexistent/c.yaml"]
        )
    assert caught.value.code == "LIVE_NOT_ENABLED" and status_of(caught.value.code) == 64


def test_a_service_of_another_kind_is_refused() -> None:
    with pytest.raises(GranivanError) as caught:
        begin_start("ibkr-read", ["--process", "alpaca-read-paper", "--config", "/c.yaml"])
    assert caught.value.code == "BINDING_MISMATCH"


def test_the_live_service_refuses_live_not_enabled_while_the_brake_holds() -> None:
    err = _refused(["--process", "alpaca-read-live", "--config", "/nonexistent/c.yaml"])
    assert err.code == "LIVE_NOT_ENABLED" and status_of(err.code) == 64
    assert (
        refusal_line(err) == "refused LIVE_NOT_ENABLED: alpaca-read-live cannot start until Step 7d"
    )
    # Lifted (Step 7d's switch), the live service passes the brake: the brake is what refused.
    entry, _ = begin_start(
        "alpaca-read",
        ["--process", "alpaca-read-live", "--config", "/c.yaml"],
        live_binding_enabled=True,
    )
    assert entry.binding == "live"


@pytest.mark.parametrize(
    ("argv", "code"),
    [
        (["--process", "alpaca-read-demo", "--config", "/c.yaml"], "CONFIG_REFUSED"),
        (["--process", "worker-paper", "--config", "/c.yaml"], "CONFIG_REFUSED"),
        (["--process", "alpaca-read-paper"], "CONFIG_REFUSED"),
        (["--process", "a", "--process", "b", "--config", "/c.yaml"], "CONFIG_REFUSED"),
        (["--config", "/c.yaml", "--verbose"], "CONFIG_REFUSED"),
    ],
)
def test_bad_arguments_refuse(argv: list[str], code: str) -> None:
    err = _refused(argv)
    assert err.code == code and status_of(err.code) == 65


def test_the_paper_service_passes_and_dev_is_read() -> None:
    entry, args = begin_start(
        "alpaca-read", ["--process", "alpaca-read-paper", "--config", "/c.yaml", "--dev"]
    )
    assert (entry.binding, args.dev, args.config) == ("paper", True, "/c.yaml")
    assert parse_start_args(["--config", "/c", "--process", "p"]).process == "p"


@pytest.mark.parametrize(
    ("code", "status"),
    [
        ("LIVE_NOT_ENABLED", 64),
        ("CONFIG_REFUSED", 65),
        ("BINDING_MISMATCH", 65),
        ("SECRET_FILE_MODE", 65),
        ("DATABASE_BINDING_MISMATCH", 66),
        ("DATABASE_UNREACHABLE", 69),
        ("BROKER_CALL_FAILED", 70),
    ],
)
def test_the_exit_table_is_the_typescript_one(code: str, status: int) -> None:
    assert status_of(code) == status
