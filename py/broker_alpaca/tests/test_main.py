"""alpaca-read's start (Step 1b items 3 and 9; G31, G41): the live brake before any file,
the binding from the name and the configuration, and the account the keys open."""

from __future__ import annotations

import io
import json
import os
from pathlib import Path

import pytest

from granivan_broker_alpaca.http import GuardedSession
from granivan_broker_alpaca.main import main
from granivan_broker_alpaca.service import AlpacaReadService
from granivan_broker_alpaca.settings import AlpacaReadSettings
from granivan_broker_alpaca.testing import TEST_KEYS, CassetteAdapter, load_cassette
from granivan_core.clock import Clock, FixedClock
from granivan_core.instant import Instant
from granivan_core.log import Logger

CASSETTES = Path(__file__).parent / "cassettes"
NOW = Instant.parse("2026-12-14T15:31:05.000000Z")
CONFIG = """profile: "paper"
binding: "paper"
listen:
  host: "127.0.0.1"
  port: 7411
read_deadline_ms: 2000
log_level: "info"
"""


class Started:
    def __init__(self) -> None:
        self.served: list[AlpacaReadSettings] = []

    def __call__(
        self, service: AlpacaReadService, settings: AlpacaReadSettings, log: Logger
    ) -> None:
        del service, log
        self.served.append(settings)


def _secrets(root: Path, binding: str = "paper") -> Path:
    root.mkdir()
    for name, value in [
        (f"alpaca-data-key-id-{binding}", TEST_KEYS.key_id),
        (f"alpaca-data-secret-key-{binding}", TEST_KEYS.secret_key),
    ]:
        p = root / name
        p.write_text(value)
        os.chmod(p, 0o400)
    return root


def _config(tmp: Path, text: str = CONFIG) -> Path:
    p = tmp / "alpaca-read.yaml"
    p.write_text(text)
    return p


def _run(
    argv: list[str], secrets: Path, cassette: str | None
) -> tuple[int, str, str, Started, list[CassetteAdapter]]:
    out, err, started = io.StringIO(), io.StringIO(), Started()
    adapters: list[CassetteAdapter] = []

    def session(clock: Clock) -> GuardedSession:
        s = GuardedSession(clock)
        a = CassetteAdapter(load_cassette(CASSETTES / cassette) if cassette else [])
        s.mount("https://", a)
        adapters.append(a)
        return s

    code = main(
        argv,
        clock=FixedClock(NOW),
        secrets_root=secrets,
        stdout=out,
        stderr=err,
        session_factory=session,
        serve=started,
    )
    return code, out.getvalue(), err.getvalue(), started, adapters


def test_a_paper_account_behind_the_keys_starts_the_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    argv = ["--process", "alpaca-read-paper", "--config", str(_config(tmp_path))]
    code, out, err, started, adapters = _run(argv, secrets, "account_paper.json")
    assert (code, err) == (0, "")
    assert len(started.served) == 1 and adapters[0].unused == 0
    (line,) = [json.loads(x) for x in out.splitlines()]
    assert (line["event"], line["process"], line["binding"]) == (
        "alpaca_read.started",
        "alpaca-read-paper",
        "paper",
    )
    # The key pair went to Alpaca as its headers, and nowhere else.
    headers = adapters[0].seen[0].headers
    assert (headers["APCA-API-KEY-ID"], headers["APCA-API-SECRET-KEY"]) == (
        TEST_KEYS.key_id,
        TEST_KEYS.secret_key,
    )
    assert TEST_KEYS.key_id not in out and TEST_KEYS.secret_key not in out


def test_keys_that_are_not_a_paper_accounts_stop_the_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    argv = ["--process", "alpaca-read-paper", "--config", str(_config(tmp_path))]
    code, out, err, started, adapters = _run(argv, secrets, "account_not_paper_401.json")
    assert code == 65
    assert (
        err == "refused BINDING_MISMATCH: the keys do not open an account on Alpaca's paper host\n"
    )
    assert started.served == [] and out == ""
    assert len(adapters[0].seen) == 1
    assert "request is not authorized" not in err  # nothing of Alpaca's answer is echoed


def test_an_account_that_cannot_be_read_stops_the_service(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    argv = ["--process", "alpaca-read-paper", "--config", str(_config(tmp_path))]
    code, _out, err, started, _ = _run(argv, secrets, "account_timeout.json")
    assert code == 70 and err.startswith("refused BROKER_CALL_FAILED")
    assert started.served == []


def test_the_live_process_refuses_before_it_reads_any_file(tmp_path: Path) -> None:
    argv = ["--process", "alpaca-read-live", "--config", "/nonexistent/c.yaml"]
    code, out, err, started, adapters = _run(argv, tmp_path / "absent", None)
    assert code == 64
    assert err == "refused LIVE_NOT_ENABLED: alpaca-read-live cannot start until Step 7d\n"
    assert (out, started.served, adapters) == ("", [], [])


@pytest.mark.parametrize(
    ("argv_process", "config", "code", "refusal"),
    [
        (
            "alpaca-read-paper",
            CONFIG.replace('profile: "paper"', 'profile: "live"'),
            65,
            "BINDING_MISMATCH",
        ),
        (
            "alpaca-read-paper",
            CONFIG.replace('binding: "paper"', 'binding: "live"'),
            65,
            "BINDING_MISMATCH",
        ),
        ("alpaca-read-paper", CONFIG.replace("read_deadline_ms: 2000\n", ""), 65, "CONFIG_REFUSED"),
        ("alpaca-read-paper", CONFIG.replace("2000", "60000"), 65, "CONFIG_REFUSED"),
        ("ibkr-read-paper", CONFIG, 65, "BINDING_MISMATCH"),
        ("worker-paper", CONFIG, 65, "CONFIG_REFUSED"),
    ],
)
def test_a_name_and_configuration_that_disagree_refuse(
    tmp_path: Path, argv_process: str, config: str, code: int, refusal: str
) -> None:
    secrets = _secrets(tmp_path / "secrets")
    argv = ["--process", argv_process, "--config", str(_config(tmp_path, config))]
    got, _out, err, started, adapters = _run(argv, secrets, "account_paper.json")
    assert got == code and err.startswith(f"refused {refusal}")
    assert started.served == [] and adapters == []


def test_a_secret_of_the_live_binding_in_the_paper_directory_refuses(tmp_path: Path) -> None:
    secrets = _secrets(tmp_path / "secrets")
    p = secrets / "alpaca-data-key-id-live"
    p.write_text("another-key-value")
    os.chmod(p, 0o400)
    argv = ["--process", "alpaca-read-paper", "--config", str(_config(tmp_path))]
    code, _out, err, _s, adapters = _run(argv, secrets, "account_paper.json")
    assert code == 65 and err.startswith("refused SECRET_BINDING_MISMATCH")
    assert adapters == []
