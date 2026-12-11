"""Step 0d2, spec 2.1.7 (child): the launch (argv, the exact environment, the options line with
a password file path and the parent's start token but no pid), the coalesced control channel,
and a real child started through the guarded entry: refused with LEDGER_SPOOL_NOT_OWNED when
its start token is not the parent's owner lock, and started, sealing and stopping with exit 0
when it is."""

from __future__ import annotations

import asyncio
import os
import sys
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from typing import cast

import pytest
from repo_files import REPO_ROOT, list_git_files

from granivan_core.canonical_json import parse_json
from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerError, LedgerRecordInput
from granivan_core.ledger.sealer.child import (
    CHILD_MODULE,
    ControlChannel,
    SealerChildDb,
    SealerChildOptions,
    build_child_launch,
    start_sealer_child,
)
from granivan_core.ledger.sealer.sealer import SealerEvent
from granivan_core.ledger.spool.process_info import LINUX_PROCESS_INFO
from granivan_core.ledger.spool.writer import SPOOL_UNWRITABLE, SpoolOptions, open_spool
from granivan_core.testing.postgres import HarnessRun, role_credentials

#: A path only; no test here reads it (OD-91: the child gets the path, never the secret).
PW_PATH = "/run/secrets/db-worker-paper"
RELATIVE = "relative"
WRONG_START = "1"
GUARDED = [sys.executable, "-I", str(REPO_ROOT / "tests" / "py" / "guarded_main.py"), CHILD_MODULE]


def child_options(
    root: Path,
    process_name: str = "t-0c0ffee1",
    *,
    database: str = "granivan_paper",
    db: SealerChildDb | None = None,
) -> SealerChildOptions:
    return SealerChildOptions(
        spool_root=str(root),
        binding="paper",
        database=database,
        process_name=process_name,
        lock_timeout_ms=5000,
        pass_interval_ms=50,
        chains=[],
        db=db
        or SealerChildDb(
            host="127.0.0.1",
            port=5432,
            database=database,
            role_base="worker",
            password_file=PW_PATH,
            ssl=False,
            connect_timeout_ms=5000,
            lock_wait_timeout_ms=5000,
            transaction_timeout_ms=10_000,
        ),
    )


def test_the_production_launch_is_the_running_interpreter_with_lang_only(tmp_path: Path) -> None:
    launch = build_child_launch(child_options(tmp_path), "123456")
    assert launch.argv == (sys.executable, "-I", "-m", "granivan_core.ledger.sealer.child_main")
    assert os.path.isabs(launch.argv[0])
    assert dict(launch.env) == {"LANG": "C.UTF-8"}


def test_a_test_launch_adds_only_the_network_guards_host(tmp_path: Path) -> None:
    parent = {"GRANIVAN_TEST_DB_HOST": "db", "PGPASSWORD": "x", "PATH": "/bin", "PGHOST": "h"}
    with_host = build_child_launch(
        child_options(tmp_path), "1", python_argv=GUARDED, parent_env=parent
    )
    assert dict(with_host.env) == {"LANG": "C.UTF-8", "GRANIVAN_TEST_DB_HOST": "db"}
    assert with_host.argv == tuple(GUARDED)
    without = build_child_launch(
        child_options(tmp_path), "1", python_argv=GUARDED, parent_env={"PGHOST": "h"}
    )
    assert dict(without.env) == {"LANG": "C.UTF-8"}
    # Production ignores the parent's GRANIVAN_TEST_DB_HOST.
    prod = build_child_launch(child_options(tmp_path), "1", parent_env=parent)
    assert dict(prod.env) == {"LANG": "C.UTF-8"}


def test_the_options_line_carries_a_password_file_and_the_start_token_but_no_pid(
    tmp_path: Path,
) -> None:
    launch = build_child_launch(child_options(tmp_path), "987654")
    assert launch.options_line.endswith(b"\n") and launch.options_line.count(b"\n") == 1
    obj = parse_json(launch.options_line.decode("utf-8")[:-1])
    assert isinstance(obj, dict)
    o = cast("dict[str, object]", obj)
    assert o["owner"] == {"startToken": "987654"}
    db = o["db"]
    assert isinstance(db, dict)
    assert cast("dict[str, object]", db)["password_file"] == PW_PATH
    text = launch.options_line.decode("utf-8")
    assert '"password"' not in text and "pid" not in text


def test_launch_options_are_checked(tmp_path: Path) -> None:
    good = child_options(tmp_path)
    assert good.db is not None
    bad_cases = {
        "db.transaction_timeout_ms": replace(
            good, db=replace(good.db, transaction_timeout_ms=10_001)
        ),
        "db": replace(good, db=replace(good.db, database="granivan_test_c_0123456789ab_paper")),
        "db.password_file": replace(good, db=replace(good.db, password_file=RELATIVE)),
        "pass_interval_ms": replace(good, pass_interval_ms=5),
        "chains": replace(good, chains=["x"]),
    }
    for key, opts in bad_cases.items():
        with pytest.raises(LedgerError) as e:
            build_child_launch(opts, "1")
        assert e.value.code == "LEDGER_CONFIG_INVALID"
        assert (e.value.detail or "").startswith(key), (key, e.value.detail)
    with pytest.raises(LedgerError) as e2:
        build_child_launch(good, "1", python_argv=["python3", "-I"])
    assert e2.value.code == "LEDGER_CONFIG_INVALID"


class FakeSink:
    def __init__(self) -> None:
        self.written: list[bytes] = []
        self.buffered = True
        self.drained = asyncio.Event()

    def write(self, data: bytes) -> None:
        self.written.append(data)

    async def wait_empty(self) -> None:
        if self.buffered:
            await self.drained.wait()

    def is_closing(self) -> bool:
        return False


def test_control_writes_nothing_while_buffered_then_latest_health_before_wake() -> None:
    async def body() -> None:
        sink = FakeSink()
        ch = ControlChannel(sink)
        ch.wake()
        ch.report("UNWRITABLE")
        ch.wake()
        ch.report("OK")
        for _ in range(5):
            await asyncio.sleep(0)
        assert sink.written == []
        sink.buffered = False
        sink.drained.set()
        for _ in range(5):
            await asyncio.sleep(0)
        assert sink.written == [b"h OK\n", b"w\n"]
        ch.report("UNWRITABLE")
        for _ in range(5):
            await asyncio.sleep(0)
        assert sink.written[2:] == [b"h UNWRITABLE\n"]
        ch.close()

    asyncio.run(body())


def test_no_product_module_passes_python_argv() -> None:
    offenders: list[str] = []
    for rel in list_git_files(REPO_ROOT):
        if not rel.startswith("py/core/src/granivan_core/") or not rel.endswith(".py"):
            continue
        if rel.startswith("py/core/src/granivan_core/testing/"):
            continue
        if rel == "py/core/src/granivan_core/ledger/sealer/child.py":
            continue  # where it is defined
        if "python_argv=" in (REPO_ROOT / rel).read_text("utf-8"):
            offenders.append(rel)
    assert offenders == []


async def _raw_child(options: SealerChildOptions, token: str) -> tuple[list[object], int]:
    launch = build_child_launch(options, token, python_argv=GUARDED)
    proc = await asyncio.create_subprocess_exec(
        *launch.argv,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        env=dict(launch.env),
    )
    assert proc.stdin is not None
    proc.stdin.write(launch.options_line)
    await proc.stdin.drain()
    out, _ = await asyncio.wait_for(proc.communicate(), 60)
    lines = [parse_json(x) for x in out.decode("utf-8").splitlines() if x]
    return lines, cast("int", proc.returncode)


def test_a_child_whose_start_token_is_not_the_parents_lock_refuses_not_owned(
    tmp_path: Path,
) -> None:
    async def body() -> None:
        w = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database="granivan_paper",
                process_name="t-0c0ffee1",
                registry=LEDGER_RECORD_TYPES,
            )
        )
        try:
            assert w.owner.start_token != WRONG_START
            lines, code = await _raw_child(child_options(tmp_path), WRONG_START)
            assert code == 1
            last = lines[-1]
            assert isinstance(last, dict)
            assert cast("dict[str, object]", last)["type"] == "start-failed"
            assert cast("dict[str, object]", last)["code"] == "LEDGER_SPOOL_NOT_OWNED"
        finally:
            await w.close()

        # Through start_sealer_child: no owner lock at all, so the start is refused too.
        with pytest.raises(LedgerError) as e:
            await start_sealer_child(child_options(tmp_path), lambda _e: None, python_argv=GUARDED)
        assert e.value.code == "LEDGER_CONFIG_INVALID"
        assert "LEDGER_SPOOL_NOT_OWNED" in (e.value.detail or "")

    asyncio.run(body())


def test_a_child_with_the_parents_token_seals_and_stops_with_exit_0(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    db = granivan_databases.databases["paper"]
    cred = role_credentials(
        db,
        "worker",
        secrets_dir=granivan_databases.role_secrets_dir,
        role_bases=granivan_databases.role_bases,
    )
    name = f"t-{os.urandom(4).hex()}"
    opts = child_options(
        tmp_path,
        name,
        database=db.name,
        db=SealerChildDb(
            host=cred.host,
            port=cred.port,
            database=cred.database,
            role_base="worker",
            password_file=str(cred.password_file),
            ssl=False,
            connect_timeout_ms=10_000,
            lock_wait_timeout_ms=5000,
            transaction_timeout_ms=10_000,
        ),
    )

    async def body() -> None:
        events: list[SealerEvent] = []
        w = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database=db.name,
                process_name=name,
                registry=LEDGER_RECORD_TYPES,
            )
        )
        try:
            assert LINUX_PROCESS_INFO.start_token(os.getpid()) == w.owner.start_token
            h = await start_sealer_child(opts, events.append, python_argv=GUARDED)
            ids: Sequence[str] = [
                (
                    await w.seal(
                        LedgerRecordInput(
                            "system",
                            "ledger-synthetic",
                            1,
                            {"kind": "SYNTHETIC", "note": f"{name}-{i}", "n": i},
                            [],
                        )
                    )
                ).spool_id
                for i in range(3)
            ]
            h.wake()
            h.report_spool_health(SPOOL_UNWRITABLE)
            for _ in range(1000):
                if sum(1 for e in events if e["type"] == "sealer.sealed") >= len(ids):
                    break
                await asyncio.sleep(0.02)
            assert sum(1 for e in events if e["type"] == "sealer.sealed") == len(ids)
            ex = await h.stop()
            assert (ex.code, ex.signal, ex.halt_code) == (0, None, None)
        finally:
            await w.close()

    asyncio.run(body())
