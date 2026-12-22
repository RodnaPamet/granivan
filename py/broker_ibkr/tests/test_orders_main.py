"""ibkr-orders' start (Step 1b2; G28, G31, G41): the live brake before any file, the sign
convention's refusal until probe (a) is recorded, the two secrets (account id and client
token) read from this zone's files only, the orders clientId read-write, and the health
check; a process of another zone cannot read the client token."""

from __future__ import annotations

import io
import os
import threading
from pathlib import Path

import pytest

from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS, Cassette, FakeConnection
from granivan_broker_ibkr.client_gate import ClientGate
from granivan_broker_ibkr.orders_main import main
from granivan_broker_ibkr.settings import IbkrOrdersSettings
from granivan_broker_ibkr.testing import (
    ORDERS_CONFIG,
    REPLAY_AT,
    TEST_CLIENT_TOKEN,
    load,
)
from granivan_core.broker_services import BROKER_SERVICES
from granivan_core.clock import FixedClock
from granivan_core.errors import GranivanError
from granivan_core.log import Logger
from granivan_core.settings import read_start_secret

ARGV = ["--process", "ibkr-orders-paper", "--config"]
RECORDED = "IB-TEST"  # a stand-in fact id: the tests that pass it start past the sign check


def _secrets(root: Path, *, token: str | None = TEST_CLIENT_TOKEN, binding: str = "paper") -> Path:
    root.mkdir()
    files = {f"ibkr-account-id-{binding}": FAKE_ACCOUNTS["@fake-paper"]}
    if token is not None:
        files[f"ibkr-orders-client-token-{binding}"] = token
    for name, value in files.items():
        p = root / name
        p.write_text(value)
        os.chmod(p, 0o400)
    return root


def _config(tmp: Path, text: str = ORDERS_CONFIG) -> Path:
    p = tmp / "ibkr-orders.yaml"
    p.write_text(text)
    return p


class Served:
    def __init__(self) -> None:
        self.gates: list[ClientGate] = []

    def __call__(
        self, gate: ClientGate, settings: IbkrOrdersSettings, log: Logger, stop: threading.Event
    ) -> None:
        del settings, log, stop
        self.gates.append(gate)


def _run(
    argv: list[str],
    secrets: Path,
    cassettes: list[Cassette],
    *,
    sign_fact: str | None = RECORDED,
) -> tuple[int, str, str, Served, list[FakeConnection]]:
    out, err = io.StringIO(), io.StringIO()
    served = Served()
    queue = list(cassettes)
    conns: list[FakeConnection] = []

    def factory() -> FakeConnection:
        conn = FakeConnection(queue.pop(0))
        conns.append(conn)
        return conn

    code = main(
        argv,
        clock=FixedClock(REPLAY_AT),
        secrets_root=secrets,
        stdout=out,
        stderr=err,
        connection_factory=factory,
        serve=served,
        sign_fact=sign_fact,
    )
    return code, out.getvalue(), err.getvalue(), served, conns


def test_a_healthy_gateway_starts_the_service_behind_its_client_gate(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    code, out, err, served, conns = _run(
        [*ARGV, str(_config(tmp_path))], secrets, [load("orders_healthy")]
    )
    assert (code, err) == (0, "")
    assert len(served.gates) == 1
    assert "ibkr_orders.started" in out
    assert TEST_CLIENT_TOKEN not in out and FAKE_ACCOUNTS["@fake-paper"] not in out
    # The orders clientId (21), read-write: the cassette matched clientId 21.
    assert conns[0].problems == [] and conns[0].finished


def test_the_start_refuses_until_the_sign_convention_is_recorded(tmp_path: Path) -> None:
    # bag.SIGN_FACT is None until probe (a)'s fact file exists: the default start refuses.
    secrets = _secrets(tmp_path / "secrets")
    code, _out, err, served, conns = _run(
        [*ARGV, str(_config(tmp_path))], secrets, [], sign_fact=None
    )
    assert code == 65
    assert err.startswith("refused CONFIG_REFUSED: the combination limit's sign convention")
    assert served.gates == [] and conns == []


def test_on_paper_the_orders_clientid_is_the_gateways_master_or_the_start_refuses(
    tmp_path: Path,
) -> None:
    # The owner's ruling of 2026-12-22 on Step 1e ("Yes, on paper"): ibkr-orders is the
    # gateway's master API client, so its reads show every clientId's orders.
    assert "  orders: 21\n" in ORDERS_CONFIG and "  master: 21\n" in ORDERS_CONFIG
    secrets = _secrets(tmp_path / "secrets")
    config = ORDERS_CONFIG.replace("  master: 21\n", "  master: 41\n")
    code, _out, err, served, conns = _run(
        [*ARGV, str(_config(tmp_path, config))], secrets, [load("orders_healthy")]
    )
    assert code == 65
    assert err.startswith("refused CONFIG_REFUSED: on paper, client_ids.master must be")
    assert served.gates == [] and conns == []


def test_a_live_process_refuses_before_any_file_is_read(tmp_path: Path) -> None:
    code, _out, err, _s, conns = _run(
        ["--process", "ibkr-orders-live", "--config", str(tmp_path / "absent.yaml")],
        tmp_path / "no-secrets",
        [],
    )
    assert code == 64 and err.startswith("refused LIVE_NOT_ENABLED")
    assert conns == []


def test_a_missing_client_token_refuses_the_start(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets", token=None)
    code, _out, err, _s, conns = _run([*ARGV, str(_config(tmp_path))], secrets, [])
    # The start sequence's own refusal for a declared start-required secret that is absent.
    assert code == 65
    assert err == "refused CONFIG_REFUSED: secret ibkr-orders-client-token-paper missing\n"
    assert conns == []


def test_a_short_client_token_refuses_the_start(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets", token="short")  # noqa: S106 - a test value
    code, _out, err, _s, conns = _run([*ARGV, str(_config(tmp_path))], secrets, [])
    assert code == 65 and err.startswith("refused SECRET_FILE_INVALID")
    assert "short" not in err.split(":", 1)[1].replace("shorter", "")
    assert conns == []


def test_a_gateway_on_another_account_refuses_the_start(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    code, _out, err, served, _c = _run(
        [*ARGV, str(_config(tmp_path))], secrets, [load("orders_reconnect_wrong_account")]
    )
    assert code == 65 and err.startswith("refused BINDING_MISMATCH")
    assert served.gates == []


def test_no_process_of_another_zone_can_read_the_client_token(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    for name in ("ibkr-read-paper", "alpaca-read-paper"):
        entry = BROKER_SERVICES[name]
        with pytest.raises(GranivanError) as e:
            read_start_secret(secrets, entry.secrets, name, "ibkr-orders-client-token-paper")
        assert e.value.code == "SECRET_NOT_IN_ZONE"
    orders = BROKER_SERVICES["ibkr-orders-paper"]
    token = read_start_secret(
        secrets, orders.secrets, "ibkr-orders-paper", "ibkr-orders-client-token-paper"
    )
    assert token == TEST_CLIENT_TOKEN
