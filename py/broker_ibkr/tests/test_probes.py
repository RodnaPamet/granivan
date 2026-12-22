"""The hand probes (Step 1b0 items 2, 3 and 14; G49, D39): they refuse to run in CI, start
as ibkr-read-paper does (paper only, the account id from a file of mode 0400), stop on any
account but the configured paper account, never take a configured role's clientId, print
no account id and no secret, and nothing in CI starts them."""

from __future__ import annotations

import asyncio
import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from ib_async import IB
from repo_files import read_repo_file, repo_files

from granivan_broker_ibkr.bag import PriceForm
from granivan_broker_ibkr.cassette import FAKE_ACCOUNTS
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.testing import CONFIG

PROBES = Path(__file__).resolve().parents[1] / "probes"
PAPER = FAKE_ACCOUNTS["@fake-paper"]
OTHER = FAKE_ACCOUNTS["@fake-paper-other"]
LIVE = FAKE_ACCOUNTS["@fake-live"]


def _module(monkeypatch: pytest.MonkeyPatch, name: str) -> Any:
    monkeypatch.syspath_prepend(str(PROBES))  # pyright: ignore[reportUnknownMemberType]
    spec = importlib.util.spec_from_file_location(f"_probe_{name}", PROBES / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module: ModuleType = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, module)  # dataclasses look their module up
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def common(monkeypatch: pytest.MonkeyPatch) -> Any:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    return _module(monkeypatch, "_common")


def _paper_files(tmp: Path, *, account: str = PAPER, mode: int = 0o400) -> tuple[str, str]:
    secrets = tmp / "secrets"
    secrets.mkdir()
    f = secrets / "ibkr-account-id-paper"
    f.write_text(account)
    os.chmod(f, mode)
    config = tmp / "ibkr-read-paper.yaml"
    config.write_text(CONFIG)
    return str(secrets), str(config)


@pytest.mark.parametrize("variable", ["CI", "GITHUB_ACTIONS"])
def test_a_probe_refuses_to_run_in_ci_before_it_reads_a_file(
    common: Any,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    variable: str,
) -> None:
    monkeypatch.setenv(variable, "true")
    with pytest.raises(SystemExit) as caught:
        common.paper("/nonexistent", "/nonexistent.yaml")
    assert caught.value.code == 2
    assert f"{variable} is set" in capsys.readouterr().err


def test_a_probe_reads_the_configuration_and_the_paper_account_as_the_service_does(
    common: Any, tmp_path: Path
) -> None:
    p = common.paper(*_paper_files(tmp_path))
    assert p.account == PAPER
    assert p.settings.binding == "paper"
    assert p.configured_client_ids == frozenset({11, 21, 31})


def test_an_account_file_readable_by_others_is_refused_and_never_quoted(
    common: Any, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit):
        common.paper(*_paper_files(tmp_path, mode=0o444))
    err = capsys.readouterr().err
    assert PAPER not in err
    assert "refused" in err


def test_a_live_configuration_is_refused(
    common: Any, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    secrets, config = _paper_files(tmp_path)
    Path(config).write_text(CONFIG.replace('binding: "paper"', 'binding: "live"'))
    with pytest.raises(SystemExit):
        common.paper(secrets, config)
    assert "configuration was refused" in capsys.readouterr().err


def test_a_probe_never_takes_a_configured_roles_client_id(common: Any, tmp_path: Path) -> None:
    p = common.paper(*_paper_files(tmp_path))
    assert common.probe_client_id(p, 91) == 91
    for taken in (11, 21, 31):
        with pytest.raises(SystemExit):
            common.probe_client_id(p, taken)


def test_a_connection_to_another_account_stops_the_probe(
    common: Any,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    p = common.paper(*_paper_files(tmp_path))
    seen: dict[str, object] = {}

    async def connect_async(self: IB, *args: object, **kwargs: object) -> IB:
        seen.update(kwargs)
        return self

    async def check(ib: IB, *, expected_account: str, deadline_s: float) -> Health:
        seen["expected"] = expected_account
        return Health("wrong_account", "managed_accounts")

    monkeypatch.setattr(IB, "connectAsync", connect_async)
    monkeypatch.setattr(common.health, "check", check)
    with pytest.raises(SystemExit):
        asyncio.run(common.connect(p, 91))
    assert seen["expected"] == PAPER
    assert seen["readonly"] is True
    err = capsys.readouterr().err
    assert "wrong_account" in err and PAPER not in err


def test_output_never_holds_an_account_id_or_a_flagged_secret(common: Any) -> None:
    line = f"order 7 for account {PAPER}; other {OTHER}; live {LIVE}"
    out = common.safe(line, PAPER)
    assert PAPER not in out and OTHER not in out and LIVE not in out
    assert "<paper-account>" in out and "AA9999999" in out and "A9999999" in out
    armour = "-----BEGIN " + "PRIVATE KEY-----"
    assert common.safe(f"x {armour}", PAPER).startswith("[line withheld")


def test_the_order_probe_does_nothing_without_its_flag(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    probe = _module(monkeypatch, "master_client_sees_orders")
    monkeypatch.setattr("sys.argv", ["master_client_sees_orders.py"])
    with pytest.raises(SystemExit) as caught:
        probe.main()
    assert caught.value.code == 2
    assert "--place-paper-order" in capsys.readouterr().err


def test_the_order_probe_refuses_an_account_that_is_not_a_paper_id(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    probe = _module(monkeypatch, "master_client_sees_orders")

    async def never(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("connected")

    monkeypatch.setattr(probe, "connect", never)
    with pytest.raises(SystemExit):
        asyncio.run(probe.run(*_paper_files(tmp_path, account=LIVE), 92))
    err = capsys.readouterr().err
    assert "not taken for a paper account" in err and LIVE not in err


def test_no_workflow_and_no_test_runner_starts_a_probe() -> None:
    probes = [f for f in repo_files() if f.startswith("py/broker_ibkr/probes/")]
    assert "py/broker_ibkr/probes/market_data_type.py" in probes
    assert not any(Path(f).name.startswith("test_") for f in probes)
    workflows = [f for f in repo_files() if f.startswith(".github/")]
    assert workflows and not any("broker_ibkr/probes" in read_repo_file(f) for f in workflows)


# ---- Step 1b2's order probes (item 8): the sign convention and GTC on a BAG ----------------


@pytest.fixture
def bag_probe(monkeypatch: pytest.MonkeyPatch) -> Any:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    _module(monkeypatch, "_common")
    return _module(monkeypatch, "_bag_probe")


@pytest.mark.parametrize("probe", ["combo_price_sign", "bag_gtc"])
def test_an_order_probe_does_nothing_without_its_flag(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], probe: str
) -> None:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    module = _module(monkeypatch, probe)
    argv = [f"{probe}.py", "--expiry", "20270115", "--short-strike", "600", "--long-strike", "595"]
    if probe == "bag_gtc":
        argv += ["--form", "SELL_POSITIVE"]
    monkeypatch.setattr("sys.argv", argv)
    with pytest.raises(SystemExit) as caught:
        module.main()
    assert caught.value.code == 2
    assert "--place-paper-orders" in capsys.readouterr().err


def test_the_gtc_probe_never_assumes_the_price_form(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    module = _module(monkeypatch, "bag_gtc")
    argv = ["bag_gtc.py", "--place-paper-orders", "--expiry", "20270115"]
    monkeypatch.setattr("sys.argv", [*argv, "--short-strike", "600", "--long-strike", "595"])
    with pytest.raises(SystemExit) as caught:
        module.main()
    assert caught.value.code == 2 and "--form" in capsys.readouterr().err


@pytest.mark.parametrize("variable", ["CI", "GITHUB_ACTIONS"])
def test_an_order_probe_refuses_ci_and_a_live_account_before_it_connects(
    bag_probe: Any,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    variable: str,
) -> None:
    async def never(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("connected")

    monkeypatch.setattr(bag_probe, "connect", never)
    files = _paper_files(tmp_path, account=LIVE)
    with pytest.raises(SystemExit):
        asyncio.run(bag_probe.open_session(*files, 93, title="t"))
    err = capsys.readouterr().err
    assert "not taken for a paper account" in err and LIVE not in err
    monkeypatch.setenv(variable, "true")
    with pytest.raises(SystemExit):
        asyncio.run(bag_probe.open_session(*files, 93, title="t"))
    assert "a probe runs by hand only" in capsys.readouterr().err


@pytest.mark.parametrize(
    ("utc", "refused"),
    [
        ("2026-12-22T14:30:00+00:00", True),  # Tuesday 09:30 New York
        ("2026-12-22T14:26:00+00:00", True),  # 09:26, inside the guard before the open
        ("2026-12-22T21:04:00+00:00", True),  # 16:04, inside the guard after the close
        ("2026-12-22T21:10:00+00:00", False),  # 16:10
        ("2026-12-22T12:00:00+00:00", False),  # 07:00
        ("2026-12-26T15:00:00+00:00", False),  # Saturday
        ("2026-07-07T13:30:00+00:00", True),  # 09:30 EDT
    ],
)
def test_an_order_probe_runs_only_outside_the_regular_session_by_ibkrs_clock(
    bag_probe: Any, utc: str, refused: bool
) -> None:
    from datetime import datetime

    problem = bag_probe.session_problem(datetime.fromisoformat(utc))
    assert (problem is not None) == refused


def test_the_probe_prices_sit_where_a_near_the_money_spread_cannot_fill(bag_probe: Any) -> None:
    from granivan_core.decimals import Dec

    credit, debit = bag_probe.limits_for(Dec.parse("600"), Dec.parse("595"))
    assert (credit.to_fixed(2), debit.to_fixed(2)) == ("4.95", "0.05")
    with pytest.raises(SystemExit):
        bag_probe.limits_for(Dec.parse("600"), Dec.parse("599"))


def _probe_vertical(bag_probe: Any) -> Any:
    from ib_async import Contract

    from granivan_broker_ibkr.contracts import contract_from_ib
    from granivan_core.decimals import Dec

    def put(con_id: int, strike: float) -> dict[str, object]:
        c = Contract(
            secType="OPT",
            conId=con_id,
            symbol="SPY",
            lastTradeDateOrContractMonth="20270115",
            strike=strike,
            right="P",
            multiplier="100",
            exchange="SMART",
            currency="USD",
            tradingClass="SPY",
        )
        return contract_from_ib(c).to_canonical()

    return bag_probe.Vertical(
        short=put(700001, 600),
        long=put(700002, 595),
        credit=Dec.parse("4.95"),
        debit=Dec.parse("0.05"),
    )


@pytest.mark.parametrize("form", ["SELL_POSITIVE", "BUY_NEGATIVE"])
def test_the_probe_orders_are_built_by_the_services_own_builder(
    bag_probe: Any, form: PriceForm
) -> None:
    from granivan_broker_ibkr import bag

    v = _probe_vertical(bag_probe)
    credit = bag.build_bag(bag_probe.credit_open(v, "r1", "DAY"), account=PAPER, form=form)
    debit = bag.build_bag(bag_probe.debit_close(v, "r2", "GTC"), account=PAPER, form=form)
    assert (credit.price_effect, credit.quantity.to_string()) == ("CREDIT", "1")
    assert (debit.price_effect, debit.order.tif) == ("DEBIT", "GTC")
    assert [leg.openClose for leg in credit.contract.comboLegs] == [1, 1]
    assert [leg.openClose for leg in debit.contract.comboLegs] == [2, 2]
    assert credit.order.orderType == debit.order.orderType == "LMT"
    assert not credit.order.outsideRth and not debit.order.outsideRth


# ---- Step 1e2's lifecycle probe (the owner's ruling of 2026-12-22, "Probe first") -------


@pytest.fixture
def lifecycle(monkeypatch: pytest.MonkeyPatch) -> Any:
    for name in ("CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    _module(monkeypatch, "_common")
    return _module(monkeypatch, "option_lifecycle_events")


@pytest.mark.parametrize("variable", ["CI", "GITHUB_ACTIONS"])
def test_the_lifecycle_probe_refuses_to_run_in_ci_before_it_reads_anything(
    lifecycle: Any,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    variable: str,
) -> None:
    async def never(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("connected")

    monkeypatch.setattr(lifecycle, "connect", never)
    monkeypatch.setenv(variable, "true")
    monkeypatch.setattr(
        "sys.argv", ["option_lifecycle_events.py", "--snapshot", "/nonexistent/s.json"]
    )
    with pytest.raises(SystemExit) as caught:
        lifecycle.main()
    assert caught.value.code == 2
    assert f"{variable} is set" in capsys.readouterr().err


def test_the_lifecycle_probe_takes_exactly_one_mode_and_exercises_only_on_its_flag(
    lifecycle: Any, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for argv in ([], ["--con-id", "700001", "--quantity", "1"]):
        monkeypatch.setattr("sys.argv", ["option_lifecycle_events.py", *argv])
        with pytest.raises(SystemExit) as caught:
            lifecycle.main()
        assert caught.value.code == 2
        assert "--exercise-paper-option" in capsys.readouterr().err


def test_the_lifecycle_probe_refuses_a_live_account_before_it_exercises(
    lifecycle: Any,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    async def never(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("connected")

    monkeypatch.setattr(lifecycle, "connect", never)
    with pytest.raises(SystemExit):
        asyncio.run(lifecycle.exercise(*_paper_files(tmp_path, account=LIVE), 94, 700001, 1))
    err = capsys.readouterr().err
    assert "not taken for a paper account" in err and LIVE not in err


def test_the_lifecycle_snapshot_is_never_written_inside_the_repository(lifecycle: Any) -> None:
    snap = lifecycle.Snapshot(as_of="2027-01-18T14:00:00+00:00", positions=(), executions=())
    with pytest.raises(SystemExit):
        lifecycle.save(snap, lifecycle.REPOSITORY / "docs" / "snapshot.json")


def _held(lifecycle: Any, con_id: int, sec_type: str, qty: str) -> Any:
    option = sec_type == "OPT"
    return lifecycle.Held(
        con_id=con_id,
        sec_type=sec_type,
        symbol="SPY",
        right="P" if option else "",
        strike="600" if option else "",
        expiry="20270115" if option else "",
        multiplier="100" if option else "1",
        quantity=qty,
    )


def _fill(lifecycle: Any, exec_id: str, con_id: int, kind: int) -> Any:
    return lifecycle.Executed(
        exec_id=exec_id,
        con_id=con_id,
        sec_type="OPT",
        symbol="SPY",
        side="BOT",
        shares="1",
        time="2027-01-16T02:00:00+00:00",
        exchange="",
        order_id=0,
        client_id=0,
        liquidation=0,
        exercise_or_lapse=kind,
        has_order_ref=False,
    )


def test_the_lifecycle_report_pairs_each_position_change_with_its_new_executions(
    lifecycle: Any, tmp_path: Path
) -> None:
    before = lifecycle.Snapshot(
        as_of="2027-01-15T21:00:00+00:00",
        positions=(_held(lifecycle, 700001, "OPT", "-1"), _held(lifecycle, 756733, "STK", "0")),
        executions=(_fill(lifecycle, "old.1", 700001, -1),),
    )
    after = lifecycle.Snapshot(
        as_of="2027-01-18T14:00:00+00:00",
        positions=(_held(lifecycle, 756733, "STK", "100"),),
        executions=(_fill(lifecycle, "old.1", 700001, -1), _fill(lifecycle, "new.1", 700001, 0)),
    )
    found = lifecycle.changes(before, after)
    assert [(c.held.con_id, str(c.before), str(c.after)) for c in found] == [
        (700001, "-1", "0"),
        (756733, "0", "100"),
    ]
    assert [e.exec_id for e in found[0].explained_by] == ["new.1"]
    lines = lifecycle.report("assignment", before, after)
    assert "every option position change has an execution: yes" in lines
    assert any("optExerciseOrLapseType 0" in line for line in lines)
    assert any(
        "underlying SPY position changed beside the option: yes, 0 -> 100" in line for line in lines
    )
    unexplained = lifecycle.Snapshot(as_of=after.as_of, positions=after.positions, executions=())
    assert "every option position change has an execution: no" in lifecycle.report(
        "assignment", before, unexplained
    )
    text = lifecycle.draft("assignment", before, after, PAPER)
    assert text.startswith("# IB-??") and "- Measured: 2027-01-18" in text
    assert "ibkr-option-lifecycle-on-the-tws-api.md" in text and PAPER not in text
    path = tmp_path / "snap.json"
    lifecycle.save(after, path)
    assert os.stat(path).st_mode & 0o777 == 0o600
    assert lifecycle.load(path) == after
