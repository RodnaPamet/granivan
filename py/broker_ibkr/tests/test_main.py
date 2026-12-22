"""ibkr-read's start (Step 1b0 items 2, 4, 9 and 11; G31, G41): the live brake before any
file, the binding from the name and the configuration, the gateway's health, and the
account the gateway opens against the configured paper account."""

from __future__ import annotations

import io
import json
import os
import threading
from pathlib import Path
from typing import cast

import pytest

from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS, Cassette, FakeConnection
from granivan_broker_ibkr.main import main
from granivan_broker_ibkr.service import IbkrReadService
from granivan_broker_ibkr.settings import IbkrReadSettings
from granivan_broker_ibkr.testing import CONFIG, REPLAY_AT, load
from granivan_core.clock import FixedClock
from granivan_core.log import Logger


class Started:
    def __init__(self, *then: str) -> None:
        self.served: list[IbkrReadSettings] = []
        self.answers: list[dict[str, object]] = []
        self._then = then

    def __call__(
        self,
        service: IbkrReadService,
        settings: IbkrReadSettings,
        log: Logger,
        stop: threading.Event,
    ) -> None:
        del log
        self.served.append(settings)
        server = service.server()
        hello = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "validator", "version": "1"},
            },
        }
        server.handle_line(json.dumps(hello).encode())
        for i, tool in enumerate(self._then):
            line = json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": i + 2,
                    "method": "tools/call",
                    "params": {"name": tool, "arguments": {}},
                }
            ).encode()
            self.answers.append(json.loads(server.handle_line(line)[0]))
        assert stop.is_set() == (service.stopped is not None)


def _secrets(
    root: Path, account: str = FAKE_ACCOUNTS["@fake-paper"], binding: str = "paper"
) -> Path:
    root.mkdir()
    p = root / f"ibkr-account-id-{binding}"
    p.write_text(account)
    os.chmod(p, 0o400)
    return root


def _config(tmp: Path, text: str = CONFIG) -> Path:
    p = tmp / "ibkr-read.yaml"
    p.write_text(text)
    return p


def _run(
    argv: list[str], secrets: Path, cassettes: list[Cassette], serve: Started | None = None
) -> tuple[int, str, str, Started, list[FakeConnection]]:
    out, err = io.StringIO(), io.StringIO()
    started = serve if serve is not None else Started()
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
        serve=started,
    )
    return code, out.getvalue(), err.getvalue(), started, conns


ARGV = ["--process", "ibkr-read-paper", "--config"]


def test_a_healthy_gateway_on_the_paper_account_starts_the_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    code, out, err, started, conns = _run(
        [*ARGV, str(_config(tmp_path))], secrets, [load("health_healthy")]
    )
    assert (code, err) == (0, "")
    assert len(started.served) == 1 and conns[0].problems == []
    (line,) = [json.loads(x) for x in out.splitlines()]
    assert (line["event"], line["process"], line["binding"]) == (
        "ibkr_read.started",
        "ibkr-read-paper",
        "paper",
    )
    assert FAKE_ACCOUNTS["@fake-paper"] not in out


def test_a_gateway_that_opens_another_account_stops_the_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    code, out, err, started, _conns = _run(
        [*ARGV, str(_config(tmp_path))], secrets, [load("health_wrong_account")]
    )
    assert code == 65
    assert err == (
        "refused BINDING_MISMATCH: IB Gateway opens an account other than the configured "
        "paper account (managed_accounts)\n"
    )
    assert started.served == [] and out == ""
    assert FAKE_ACCOUNTS["@fake-paper-other"] not in err + out


def test_a_reconnect_onto_another_account_stops_the_running_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    serve = Started("get_positions", "get_positions")
    code, _out, err, started, conns = _run(
        [*ARGV, str(_config(tmp_path))],
        secrets,
        [load("drops_after_health"), load("reconnect_wrong_account")],
        serve,
    )
    assert code == 65 and err.startswith("refused BINDING_MISMATCH")
    assert len(started.served) == 1 and len(conns) == 2
    results = [cast(dict[str, object], a["result"]) for a in started.answers]
    assert [r["isError"] for r in results] == [True, True]


@pytest.mark.parametrize(
    ("cassette", "code", "refusal"),
    [
        ("health_not_started", 70, "GATEWAY_NOT_STARTED"),
        ("health_current_time_timeout", 70, "GATEWAY_UNHEALTHY"),
    ],
)
def test_a_gateway_that_is_not_started_or_unhealthy_refuses_the_start(
    tmp_path: Path, cassette: str, code: int, refusal: str
) -> None:
    secrets = _secrets(tmp_path / "secrets")
    got, _out, err, started, _c = _run([*ARGV, str(_config(tmp_path))], secrets, [load(cassette)])
    assert got == code and err.startswith(f"refused {refusal}")
    assert started.served == []


def test_the_live_process_refuses_before_it_reads_any_file(tmp_path: Path) -> None:
    argv = ["--process", "ibkr-read-live", "--config", "/nonexistent/c.yaml"]
    code, out, err, started, conns = _run(argv, tmp_path / "absent", [])
    assert code == 64
    assert err == "refused LIVE_NOT_ENABLED: ibkr-read-live cannot start until Step 7d\n"
    assert (out, started.served, conns) == ("", [], [])


def test_an_account_ref_that_holds_the_account_id_is_refused(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    config = CONFIG.replace('account_ref: "paper-main"', 'account_ref: "acct-du1234567"')
    code, _out, err, _s, conns = _run([*ARGV, str(_config(tmp_path, config))], secrets, [])
    assert code == 65 and err.startswith("refused CONFIG_REFUSED: account_ref")
    assert conns == []


@pytest.mark.parametrize(
    ("config", "refusal"),
    [
        (CONFIG.replace('profile: "paper"', 'profile: "live"'), "BINDING_MISMATCH"),
        (CONFIG.replace('binding: "paper"', 'binding: "live"'), "BINDING_MISMATCH"),
        (CONFIG.replace("  orders: 21\n", "  orders: 11\n"), "CONFIG_REFUSED"),
        (CONFIG.replace("  master: 21\n", "  master: 11\n"), "CONFIG_REFUSED"),
        (CONFIG.replace("  master: 21\n", "  master: 31\n"), "CONFIG_REFUSED"),
        # On paper ibkr-orders is the gateway's master API client (ruling of 2026-12-22).
        (CONFIG.replace("  master: 21\n", "  master: 41\n"), "CONFIG_REFUSED"),
        (CONFIG.replace('  time_et: "23:45"\n', '  time_et: "24:10"\n'), "CONFIG_REFUSED"),
        (CONFIG.replace("health_deadline_ms: 500\n", ""), "CONFIG_REFUSED"),
        (CONFIG.replace('account_ref: "paper-main"\n', ""), "CONFIG_REFUSED"),
    ],
)
def test_a_configuration_that_disagrees_or_lacks_a_key_refuses(
    tmp_path: Path, config: str, refusal: str
) -> None:
    secrets = _secrets(tmp_path / "secrets")
    code, _out, err, started, conns = _run([*ARGV, str(_config(tmp_path, config))], secrets, [])
    assert code == 65 and err.startswith(f"refused {refusal}")
    assert started.served == [] and conns == []


def test_the_account_id_of_the_live_binding_in_the_paper_directory_refuses(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    p = secrets / "ibkr-account-id-live"
    p.write_text(FAKE_ACCOUNTS["@fake-live"])
    os.chmod(p, 0o400)
    code, _out, err, _s, conns = _run([*ARGV, str(_config(tmp_path))], secrets, [])
    assert code == 65 and err.startswith("refused SECRET_BINDING_MISMATCH")
    assert conns == []
