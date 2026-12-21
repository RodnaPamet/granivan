"""The paper gateway's deploy steps (Step 1b0 items 1, 2 and 4): the settings that come
from configuration, and the health check run once on the health clientId."""

from __future__ import annotations

import io
import os
from pathlib import Path

from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS, FakeConnection
from granivan_broker_ibkr.deploy import main
from granivan_broker_ibkr.testing import CONFIG, load


def _setup(tmp: Path) -> tuple[Path, Path]:
    secrets = tmp / "secrets"
    secrets.mkdir()
    p = secrets / "ibkr-account-id-paper"
    p.write_text(FAKE_ACCOUNTS["@fake-paper"])
    os.chmod(p, 0o400)
    config = tmp / "ibkr-read.yaml"
    config.write_text(CONFIG)
    return secrets, config


def _run(
    args: list[str], secrets: Path, cassette: str | None = None
) -> tuple[int, str, str, list[FakeConnection]]:
    out, err = io.StringIO(), io.StringIO()
    conns: list[FakeConnection] = []

    def factory() -> FakeConnection:
        assert cassette is not None
        c = FakeConnection(load(cassette))
        conns.append(c)
        return c

    code = main(args, secrets_root=secrets, stdout=out, stderr=err, connection_factory=factory)
    return code, out.getvalue(), err.getvalue(), conns


def test_env_prints_the_restart_time_in_ibcs_form_and_the_master_client_id(tmp_path: Path) -> None:
    secrets, config = _setup(tmp_path)
    code, out, err, conns = _run(
        ["env", "--process", "ibkr-read-paper", "--config", str(config)], secrets
    )
    assert (code, err, conns) == (0, "", [])
    assert out == "IBGW_AUTO_RESTART_TIME=11:45 PM\nIBGW_MASTER_CLIENT_ID=21\n"


def test_check_runs_the_health_check_on_the_health_client_id(tmp_path: Path) -> None:
    secrets, config = _setup(tmp_path)
    args = ["check", "--process", "ibkr-read-paper", "--config", str(config)]
    # The cassette expects StartApiRequest with clientId 11; the health clientId is 31.
    code, _out, err, conns = _run(args, secrets, "health_healthy")
    assert code == 70 and err.startswith("refused GATEWAY_UNHEALTHY")
    assert conns[0].problems == ["StartApiRequest at step 2 does not match"]


def test_check_answers_healthy_and_each_refusal(tmp_path: Path) -> None:
    secrets, config = _setup(tmp_path)
    config.write_text(
        CONFIG.replace("  health: 31\n", "  health: 11\n").replace("  read: 11\n", "  read: 12\n")
    )
    args = ["check", "--process", "ibkr-read-paper", "--config", str(config)]
    assert _run(args, secrets, "health_healthy")[:3] == (0, "healthy\n", "")
    code, _o, err, _c = _run(args, secrets, "health_not_started")
    assert code == 70 and err.startswith("refused GATEWAY_NOT_STARTED")
    code, _o, err, _c = _run(args, secrets, "health_wrong_account")
    assert code == 65 and err.startswith("refused BINDING_MISMATCH")


def test_the_live_name_and_a_bad_subcommand_refuse(tmp_path: Path) -> None:
    code, _o, err, _c = _run(
        ["env", "--process", "ibkr-read-live", "--config", "/x.yaml"], tmp_path
    )
    assert code == 64 and err.startswith("refused LIVE_NOT_ENABLED")
    code, _o, err, _c = _run(["up"], tmp_path)
    assert code == 65 and err.startswith("refused CONFIG_REFUSED")
