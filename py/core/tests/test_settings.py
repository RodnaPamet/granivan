"""P-SET-1 to P-SET-4 (Step 0e, spec 2.4.6 and 2.5): ``load_settings`` against the shared
``loader`` vectors of evals/config/vectors.json (packages/runtime check.test.ts runs the
same file), with a model mirroring the worker's paper and dev schemas
(packages/runtime/src/config/schemas/common.ts and worker.ts): strict, closed, every key
required, the same ranges and the same cross-key rules.
"""

from __future__ import annotations

import json
import os
from collections.abc import Sequence
from pathlib import Path
from typing import Annotated, Any, Literal

import pytest
from pydantic import Field, ValidationError

from granivan_core.errors import ConfigRefusalError
from granivan_core.settings import (
    ConfigSection,
    GranivanSettings,
    SecretDecl,
    is_connection_string,
    load_settings,
    read_start_secret,
)

VECTORS: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parents[3] / "evals/config/vectors.json").read_text("utf-8")
)["loader"]
VALID: str = next(v for v in VECTORS if v["name"] == "a valid worker-paper file")["config"]

PLANTED = "planted-0e-a7f3c9e1d5b2"
OTHER_PLANTED = "planted-0e-b8e4d0f2a6c3"

type Text = Annotated[str, Field(min_length=1, max_length=255)]
type AbsolutePath = Annotated[str, Field(min_length=2, max_length=1024, pattern=r"^/")]


class Probe(ConfigSection):
    host: Text
    port: Annotated[int, Field(ge=0, le=65535)]
    check_timeout_ms: Annotated[int, Field(ge=1, le=10_000)]


class WorkerStages(ConfigSection):
    """The worker's shutdown stages (Step 0f); pg-boss never stops in under 1000 ms."""

    stop_taking_work_ms: Annotated[int, Field(ge=1, le=60_000)]
    finish_or_release_job_ms: Annotated[int, Field(ge=1000, le=60_000)]
    stop_sealer_ms: Annotated[int, Field(ge=1, le=60_000)]
    close_database_ms: Annotated[int, Field(ge=1, le=60_000)]
    flush_logs_ms: Annotated[int, Field(ge=1, le=60_000)]


class Shutdown(ConfigSection):
    grace_ms: Annotated[int, Field(ge=1000, le=120_000)]
    stages: WorkerStages


class Queue(ConfigSection):
    pool_size: Annotated[int, Field(ge=1, le=32)]
    polling_interval_s: Annotated[int, Field(ge=1, le=60)]


class JobPolicy(ConfigSection):
    retry_limit: Annotated[int, Field(ge=0, le=100)]
    retry_delay_s: Annotated[int, Field(ge=0, le=3600)]
    retry_backoff: bool
    retry_delay_max_s: Annotated[int, Field(ge=0, le=86_400)]
    expire_s: Annotated[int, Field(ge=1, le=86_400)]
    retention_s: Annotated[int, Field(ge=60, le=31_536_000)]
    delete_after_s: Annotated[int, Field(ge=0, le=31_536_000)]
    concurrency: Annotated[int, Field(ge=1, le=16)]
    heartbeat_limit_s: Annotated[int, Field(ge=1, le=31_536_000)]


class Jobs(ConfigSection):
    sample_daily_seal: JobPolicy
    skeleton_cycle: JobPolicy
    calendar_check: JobPolicy
    market_tick: JobPolicy


type UsdAmount = Annotated[str, Field(pattern=r"^(0|[1-9][0-9]{0,5})\.[0-9]{2}$")]


class MarketData(ConfigSection):
    host: Text
    port: Annotated[int, Field(ge=1, le=65535)]
    connect_timeout_ms: Annotated[int, Field(ge=100, le=30_000)]
    call_timeout_ms: Annotated[int, Field(ge=100, le=30_000)]


class Observer(ConfigSection):
    """Step 1c: the Observer's account alias and market-data service."""

    account_alias: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,31}$")]
    market_data: MarketData


class Quant(ConfigSection):
    host: Text
    port: Annotated[int, Field(ge=1, le=65535)]
    deadline_ms: Annotated[int, Field(ge=100, le=60_000)]


class FeeRow(ConfigSection):
    per_contract: UsdAmount
    per_order_minimum: UsdAmount


class Analyzer(ConfigSection):
    """Step 1c: the skeleton's parameter file, py/quant and the IB-36 fee row."""

    parameters_file: AbsolutePath
    quant: Quant
    fee_row: FeeRow


class DevSessionTable(ConfigSection):
    day_file: AbsolutePath


class Connection(ConfigSection):
    host: Text
    port: Annotated[int, Field(ge=1, le=65535)]
    name: Text
    pool_size: Annotated[int, Field(ge=1, le=32)]
    connect_timeout_ms: Annotated[int, Field(ge=100, le=60_000)]
    lock_wait_timeout_ms: Annotated[int, Field(ge=1, le=60_000)]
    transaction_timeout_ms: Annotated[int, Field(ge=100, le=300_000)]
    application_name: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,62}$")]


class Ledger(ConfigSection):
    spool_root: AbsolutePath
    sealer_child_entry: AbsolutePath
    lock_timeout_ms: Annotated[int, Field(ge=1, le=60_000)]
    pass_interval_ms: Annotated[int, Field(ge=10, le=60_000)]
    sealer_seen_limit_ms: Annotated[int, Field(ge=1, le=3_600_000)]
    oldest_unsealed_limit_ms: Annotated[int, Field(ge=1, le=86_400_000)]


class Exits(ConfigSection):
    """Step 1g2: the exit ladder's policy keys (the executor's own, required here too)."""

    exit_step_s: Annotated[int, Field(ge=5, le=600)]
    exit_max_min: Annotated[int, Field(ge=1, le=60)]


class Worker(GranivanSettings):
    """The keys every worker profile shares (orderPathShape plus ledger)."""

    binding: Literal["paper", "live"]
    probe: Probe
    shutdown: Shutdown
    database: Connection
    ledger: Ledger
    queue: Queue
    jobs: Jobs
    observer: Observer
    analyzer: Analyzer
    exits: Exits

    def cross_key_problem(self) -> tuple[str, str] | None:
        db, ledger, sd = self.database, self.ledger, self.shutdown
        if db.lock_wait_timeout_ms >= db.transaction_timeout_ms:
            return (
                "database.lock_wait_timeout_ms",
                "database.lock_wait_timeout_ms must be below database.transaction_timeout_ms",
            )
        stages = sd.stages
        stage_sum = (
            stages.stop_taking_work_ms
            + stages.finish_or_release_job_ms
            + stages.stop_sealer_ms
            + stages.close_database_ms
            + stages.flush_logs_ms
        )
        if stage_sum + 1000 > sd.grace_ms:
            return (
                "shutdown.grace_ms",
                "the sum of shutdown.stages plus 1000 must be at most shutdown.grace_ms",
            )
        for name, job in (
            ("sample_daily_seal", self.jobs.sample_daily_seal),
            ("skeleton_cycle", self.jobs.skeleton_cycle),
            ("calendar_check", self.jobs.calendar_check),
            ("market_tick", self.jobs.market_tick),
        ):
            if job.expire_s * 1000 <= db.transaction_timeout_ms + stages.finish_or_release_job_ms:
                return (
                    f"jobs.{name}.expire_s",
                    f"jobs.{name}.expire_s x 1000 must exceed database.transaction_timeout_ms"
                    " + shutdown.stages.finish_or_release_job_ms",
                )
            if job.retry_delay_max_s < job.retry_delay_s:
                return (
                    f"jobs.{name}.retry_delay_max_s",
                    f"jobs.{name}.retry_delay_max_s must be at least jobs.{name}.retry_delay_s",
                )
        quant_ms = self.observer.market_data.call_timeout_ms + self.analyzer.quant.deadline_ms
        if quant_ms >= db.transaction_timeout_ms:
            return (
                "analyzer.quant.deadline_ms",
                "observer.market_data.call_timeout_ms + analyzer.quant.deadline_ms must be below"
                " database.transaction_timeout_ms",
            )
        if db.transaction_timeout_ms > ledger.lock_timeout_ms + 5000:
            return (
                "database.transaction_timeout_ms",
                "database.transaction_timeout_ms must be at most ledger.lock_timeout_ms + 5000",
            )
        if ledger.sealer_seen_limit_ms <= 2 * ledger.pass_interval_ms:
            return (
                "ledger.sealer_seen_limit_ms",
                "ledger.sealer_seen_limit_ms must exceed 2 x ledger.pass_interval_ms",
            )
        return None


class SessionTableFile(ConfigSection):
    file: AbsolutePath


class WorkerPaper(Worker):
    profile: Literal["paper"]
    session_table: SessionTableFile


class DevReplayClock(ConfigSection):
    host: Text
    port: Annotated[int, Field(ge=1, le=65535)]
    poll_interval_ms: Annotated[int, Field(ge=100, le=60_000)]
    timeout_ms: Annotated[int, Field(ge=100, le=10_000)]


class WorkerDev(Worker):
    profile: Literal["dev"]
    dev_replay_clock: DevReplayClock
    dev_session_table: DevSessionTable


WORKER_PAPER: tuple[SecretDecl, ...] = (SecretDecl("db-worker-paper", "start-required", "paper"),)


def _secrets_dir(root: Path, files: Sequence[dict[str, str]]) -> Path:
    root.mkdir()
    for f in files:
        p = root / f["name"]
        p.write_bytes(f["content"].encode("utf-8"))
        os.chmod(p, int(f["mode"], 8))
    return root


def _config(tmp: Path, text: str) -> Path:
    p = tmp / "c.yaml"
    p.write_bytes(text.encode("latin-1"))
    return p


def _load(
    tmp: Path,
    text: str,
    files: Sequence[dict[str, str]],
    *,
    dev: bool = False,
    declared: Sequence[SecretDecl] = WORKER_PAPER,
) -> Worker:
    model = WorkerDev if dev else WorkerPaper
    return load_settings(
        model,
        config_path=_config(tmp, text),
        secrets_root=_secrets_dir(tmp / "secrets", files),
        declared=declared,
        binding="paper",
        process="worker-paper",
        dev=dev,
    )


def _refusal(
    tmp: Path, text: str, files: Sequence[dict[str, str]], **kw: Any
) -> ConfigRefusalError:
    with pytest.raises(ConfigRefusalError) as caught:
        _load(tmp, text, files, **kw)
    return caught.value


def _shown(err: BaseException) -> list[str]:
    return [str(err), repr(err), repr(err.args), repr(vars(err))]


def _with(text: str, old: str, new: str) -> str:
    assert old in text
    return text.replace(old, new, 1)


PASSWORD = {"name": "db-worker-paper", "mode": "0400", "content": PLANTED}


# The shared vectors (P-SET-1, P-SET-4).


def test_the_vectors_are_all_for_worker_paper_and_not_few() -> None:
    assert len(VECTORS) > 30
    assert {v["process"] for v in VECTORS} == {"worker-paper"}


@pytest.mark.parametrize("vector", VECTORS, ids=[v["name"] for v in VECTORS])
def test_loader_vector(vector: dict[str, Any], tmp_path: Path) -> None:
    expected = vector["expected"]
    if expected["code"] is None:
        got = _load(tmp_path, vector["config"], vector["secrets"], dev=vector["dev"])
        assert got.binding == "paper"
        return
    err = _refusal(tmp_path, vector["config"], vector["secrets"], dev=vector["dev"])
    assert err.code == expected["code"]
    if "key_path" in expected:
        assert err.key_path == expected["key_path"]
    if "secret" in expected:
        assert err.secret_name == expected["secret"]
    for f in vector["secrets"]:
        if f["content"]:
            for shown in _shown(err):
                assert f["content"] not in shown
    assert err.__context__ is None


# P-SET-1: the prompt's four cases, each naming the key.


def test_a_missing_key_refuses_naming_it(tmp_path: Path) -> None:
    err = _refusal(tmp_path, _with(VALID, "  pool_size: 2\n", ""), [PASSWORD])
    assert (err.code, str(err)) == (
        "CONFIG_REFUSED",
        "CONFIG_REFUSED: missing required key database.pool_size",
    )


def test_an_empty_string_is_a_missing_key(tmp_path: Path) -> None:
    err = _refusal(
        tmp_path,
        _with(VALID, 'application_name: "worker-paper"', 'application_name: ""'),
        [PASSWORD],
    )
    assert str(err) == "CONFIG_REFUSED: missing required key database.application_name"


def test_an_unknown_key_refuses_naming_it(tmp_path: Path) -> None:
    err = _refusal(tmp_path, VALID + 'role: "worker_paper"\n', [PASSWORD])
    assert (err.code, err.key_path, str(err)) == (
        "CONFIG_REFUSED",
        "role",
        "CONFIG_REFUSED: unknown key role",
    )


def test_two_files_holding_one_value_refuse_naming_both(tmp_path: Path) -> None:
    declared = (*WORKER_PAPER, SecretDecl("db-extra-paper", "start-required", "paper"))
    files = [PASSWORD, {"name": "db-extra-paper", "mode": "0400", "content": PLANTED}]
    err = _refusal(tmp_path, VALID, files, declared=declared)
    assert (
        str(err) == "CONFIG_REFUSED: secrets db-extra-paper and db-worker-paper hold the same value"
    )
    for shown in _shown(err):
        assert PLANTED not in shown


def test_a_configuration_value_equal_to_a_secret_refuses_naming_both(tmp_path: Path) -> None:
    text = _with(VALID, 'host: "127.0.0.1"\n  port: 5432', f'host: "{PLANTED}"\n  port: 5432')
    err = _refusal(tmp_path, text, [PASSWORD])
    assert (err.code, err.key_path, err.secret_name) == (
        "CONFIG_REFUSED",
        "database.host",
        "db-worker-paper",
    )
    for shown in _shown(err):
        assert PLANTED not in shown


# P-SET-2: no environment variable and no .env file is read.


def test_an_environment_variable_named_like_a_field_is_ignored(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("database", json.dumps({"host": "127.0.0.1"}))
    monkeypatch.setenv("DATABASE", json.dumps({"host": "127.0.0.1"}))
    monkeypatch.setenv("database__host", "127.0.0.1")
    monkeypatch.setenv("ledger", "{}")
    err = _refusal(
        tmp_path, _with(VALID, '  host: "127.0.0.1"\n  port: 5432', "  port: 5432"), [PASSWORD]
    )
    assert str(err) == "CONFIG_REFUSED: missing required key database.host"


def test_a_dot_env_file_in_the_working_directory_is_ignored(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    work = tmp_path / "work"
    work.mkdir()
    (work / ".env").write_text('database={"host": "127.0.0.1"}\ndatabase__host=127.0.0.1\n')
    monkeypatch.chdir(work)
    err = _refusal(
        tmp_path, _with(VALID, '  host: "127.0.0.1"\n  port: 5432', "  port: 5432"), [PASSWORD]
    )
    assert str(err) == "CONFIG_REFUSED: missing required key database.host"


def test_the_settings_model_reads_only_what_it_is_given(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class One(GranivanSettings):
        value: int

    monkeypatch.setenv("value", "1")
    (tmp_path / ".env").write_text("value=1\n")
    monkeypatch.chdir(tmp_path)
    with pytest.raises(ValidationError) as caught:
        One()  # pyright: ignore[reportCallIssue]
    assert [e["type"] for e in caught.value.errors()] == ["missing"]
    assert One(value=2).value == 2


# P-SET-3: no planted value in any refusal, and errors() carries no input.


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ('host: "127.0.0.1"\n  port: 5432', f'host: "u:{PLANTED}@h"\n  port: 5432'),
        ("port: 5432", f'port: "{PLANTED}"'),
        ('application_name: "worker-paper"', f'application_name: "{PLANTED.upper()}"'),
        ('spool_root: "/var/lib/granivan/spool"', f'spool_root: "{PLANTED}"'),
        ('spool_root: "/var/lib/granivan/spool"', f'spool_root: "/run/secrets/{PLANTED}"'),
        ('spool_root: "/var/lib/granivan/spool"', f'spool_root: "/{PLANTED}/live"'),
        ('name: "granivan_paper"', f'name: "{PLANTED}"'),
        ("pool_size: 2", f"pool_size: {PLANTED}"),
        ('profile: "paper"', f'profile: "{PLANTED}"'),
    ],
)
def test_no_refusal_carries_a_planted_configuration_value(
    tmp_path: Path, old: str, new: str
) -> None:
    err = _refusal(tmp_path, _with(VALID, old, new), [PASSWORD])
    for shown in _shown(err):
        assert PLANTED not in shown
        assert PLANTED.upper() not in shown
    assert err.__context__ is None


@pytest.mark.parametrize(
    "files",
    [
        [{"name": "db-worker-paper", "mode": "0600", "content": PLANTED}],
        [{"name": "db-worker-paper", "mode": "0400", "content": f"{PLANTED}\n"}],
        [PASSWORD, {"name": "x-live", "mode": "0400", "content": OTHER_PLANTED}],
        [PASSWORD, {"name": "x-paper", "mode": "0400", "content": OTHER_PLANTED}],
    ],
)
def test_no_refusal_carries_a_planted_secret(tmp_path: Path, files: list[dict[str, str]]) -> None:
    err = _refusal(tmp_path, VALID, files)
    for shown in _shown(err):
        assert PLANTED not in shown
        assert OTHER_PLANTED not in shown


def test_validation_errors_are_read_without_their_input() -> None:
    with pytest.raises(ValidationError) as caught:
        Connection.model_validate({"host": PLANTED, "port": PLANTED})
    entries = caught.value.errors(include_input=False, include_url=False, include_context=False)
    assert entries
    for e in entries:
        assert "input" not in e
        assert "ctx" not in e
        assert PLANTED not in repr(e)


# P-SET-4: the secret and binding refusals beside the vectors.


def test_a_foreign_secret_file_refuses_but_delivery_passes(tmp_path: Path) -> None:
    (tmp_path / "a").mkdir()
    foreign = {"name": "x-live", "mode": "0400", "content": OTHER_PLANTED}
    err = _refusal(tmp_path / "a", VALID, [PASSWORD, foreign])
    assert (err.code, err.secret_name) == ("SECRET_BINDING_MISMATCH", "x-live")
    declared = (*WORKER_PAPER, SecretDecl("db-delivery-paper", "start-required", "paper"))
    (tmp_path / "b").mkdir()
    files = [PASSWORD, {"name": "db-delivery-paper", "mode": "0400", "content": OTHER_PLANTED}]
    assert isinstance(_load(tmp_path / "b", VALID, files, declared=declared), WorkerPaper)
    (tmp_path / "c").mkdir()
    text = _with(VALID, 'spool_root: "/var/lib/granivan/spool"', 'spool_root: "/var/lib/delivery"')
    assert _load(tmp_path / "c", text, [PASSWORD]).ledger.spool_root == "/var/lib/delivery"


def test_a_symlink_or_a_directory_is_not_a_regular_file(tmp_path: Path) -> None:
    target = tmp_path / "elsewhere"
    target.write_text(PLANTED)
    os.chmod(target, 0o400)
    root = tmp_path / "secrets"
    root.mkdir()
    (root / "db-worker-paper").symlink_to(target)
    config = _config(tmp_path, VALID)
    with pytest.raises(ConfigRefusalError) as caught:
        load_settings(
            WorkerPaper,
            config_path=config,
            secrets_root=root,
            declared=WORKER_PAPER,
            binding="paper",
            process="worker-paper",
        )
    assert (caught.value.code, caught.value.secret_name) == (
        "SECRET_FILE_INVALID",
        "db-worker-paper",
    )
    (root / "db-worker-paper").unlink()
    (root / "db-worker-paper").mkdir()
    with pytest.raises(ConfigRefusalError) as caught:
        load_settings(
            WorkerPaper,
            config_path=config,
            secrets_root=root,
            declared=WORKER_PAPER,
            binding="paper",
            process="worker-paper",
        )
    assert caught.value.code == "SECRET_FILE_INVALID"


def test_readiness_checked_and_live_connection_files_are_not_opened(tmp_path: Path) -> None:
    declared = (
        *WORKER_PAPER,
        SecretDecl("ticket-signing-key-paper", "readiness-checked", "paper"),
    )
    files = [PASSWORD, {"name": "ticket-signing-key-paper", "mode": "0600", "content": ""}]
    assert isinstance(_load(tmp_path, VALID, files, declared=declared), WorkerPaper)


def test_a_relative_config_path_refuses(tmp_path: Path) -> None:
    with pytest.raises(ConfigRefusalError) as caught:
        load_settings(
            WorkerPaper,
            config_path=Path("c.yaml"),
            secrets_root=tmp_path,
            declared=WORKER_PAPER,
            binding="paper",
            process="worker-paper",
        )
    assert (caught.value.code, caught.value.key_path) == ("CONFIG_REFUSED", "--config")


@pytest.mark.parametrize(
    ("value", "refused"),
    [
        ("postgres://u:planted@h/granivan_paper", True),
        ("POSTGRES://u:planted@h/granivan_paper", True),
        ("postgresql://h/db?password=planted", True),
        ("u:planted@h", True),
        ("//u:planted@h/db", True),
        ("host=h password=planted", True),
        ("postgres:///db?host=/tmp&PASSWORD=planted", True),
        ("postgresql://u@h/db", True),
        ("u:@h", True),
        ("postgres", False),
        ("127.0.0.1", False),
        ("0.0.0.0", False),  # noqa: S104 - a value under test, not a bind
        ("db.internal", False),
        ("granivan_paper", False),
        ("/var/lib/granivan/spool", False),
        ("/app/x.ts", False),
        ("worker-paper", False),
        ("h:5432", False),
    ],
)
def test_connection_strings_match_t_cfg_2(value: str, refused: bool) -> None:
    assert is_connection_string(value) is refused


# read_start_secret (Step 1b): the value of a declared start-required secret, re-checked.


def test_a_declared_start_required_secret_is_read_after_the_check(tmp_path: Path) -> None:
    root = _secrets_dir(
        tmp_path / "s", [{"name": "db-worker-paper", "mode": "0400", "content": "a-value"}]
    )
    assert read_start_secret(root, WORKER_PAPER, "worker-paper", "db-worker-paper") == "a-value"


def test_an_undeclared_or_unreadable_secret_is_refused(tmp_path: Path) -> None:
    root = _secrets_dir(
        tmp_path / "s",
        [
            {"name": "db-worker-paper", "mode": "0400", "content": "two\nlines"},
            {"name": "other-paper", "mode": "0400", "content": "x-value"},
        ],
    )
    for name, code in [
        ("other-paper", "SECRET_NOT_IN_ZONE"),
        ("db-worker-paper", "SECRET_FILE_INVALID"),
    ]:
        with pytest.raises(ConfigRefusalError) as caught:
            read_start_secret(root, WORKER_PAPER, "worker-paper", name)
        assert caught.value.code == code
        assert "x-value" not in str(caught.value) and "two" not in str(caught.value)
    with pytest.raises(ConfigRefusalError) as caught:
        read_start_secret(tmp_path / "absent", WORKER_PAPER, "worker-paper", "db-worker-paper")
    assert caught.value.code == "SECRET_FILE_INVALID"
