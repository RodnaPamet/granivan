"""Step 0d2, spec 2.2 and 3.2, as worker_paper on a harness clone: a 25-record chain sealed with
seal_in_transaction verifies with the Python verifier (in pages of 7, so the keyset crosses
seq 10, where a text sort would report a false gap) and with the in-process CLI, exit 0. A
password file that does not match the role exits 1. Assertions are relative to the chain's
state when the test began: other tests append to the same system chain."""

from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path

import asyncpg
import pytest

from granivan_core.ledger import (
    LEDGER_RECORD_TYPES,
    AppendOptions,
    LedgerRecordInput,
    connect_role,
    seal_in_transaction,
)
from granivan_core.ledger.__main__ import main
from granivan_core.ledger.verify import PostgresChainSource, VerifyOk, verify_chain
from granivan_core.testing.postgres import HarnessRun, RoleCredentials, role_credentials


def creds(run: HarnessRun, base: str) -> RoleCredentials:
    return role_credentials(
        run.databases["paper"], base, secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
    )


async def connect(run: HarnessRun, base: str) -> asyncpg.Connection:
    c = creds(run, base)
    return await connect_role(
        host=c.host,
        port=c.port,
        database=c.database,
        role_base=base,
        binding=c.binding,
        password_file=str(c.password_file),
        ssl=False,
        connect_timeout_ms=10_000,
        lock_wait_timeout_ms=5000,
        transaction_timeout_ms=30_000,
    )


def cli_argv(run: HarnessRun, target: list[str], password_file: str) -> list[str]:
    c = creds(run, "worker")
    return [
        "verify",
        "--database",
        c.database,
        *target,
        "--host",
        c.host,
        "--port",
        str(c.port),
        "--role",
        "worker",
        "--password-file",
        password_file,
    ]


def test_a_sealed_chain_verifies_and_the_cli_exits_0(
    granivan_databases: HarnessRun, capsys: pytest.CaptureFixture[str]
) -> None:
    process = f"t-{uuid.uuid4().hex[:8]}"

    async def body() -> tuple[int, VerifyOk]:
        conn = await connect(granivan_databases, "worker")
        try:
            source = PostgresChainSource(conn)
            before = await source.max_seq("system") or 0
            for i in range(25):
                async with conn.transaction():
                    await seal_in_transaction(
                        conn,
                        LedgerRecordInput(
                            "system",
                            "ledger-synthetic",
                            1,
                            {"kind": "SYNTHETIC", "note": f"{process} {i}", "n": i},
                            [],
                        ),
                        LEDGER_RECORD_TYPES,
                        AppendOptions(lock_timeout_ms=5000),
                    )
            r = await verify_chain(source, "system", 7)
            assert isinstance(r, VerifyOk), r
            # The default page size reads the same chain the same way.
            r2 = await verify_chain(source, "system")
            assert isinstance(r2, VerifyOk) and r2.records >= r.records
            return before, r
        finally:
            await conn.close()

    before, r = asyncio.run(body())
    assert r.records >= before + 25
    assert r.last_hash is not None and len(r.last_hash) == 64

    password_file = str(creds(granivan_databases, "worker").password_file)
    assert main(cli_argv(granivan_databases, ["--chain", "system"], password_file)) == 0
    out = capsys.readouterr().out.splitlines()
    assert len(out) == 1
    line = json.loads(out[0])
    assert (line["chain"], line["result"]) == ("system", "OK")
    assert int(line["records"]) >= before + 25

    assert main(cli_argv(granivan_databases, ["--all"], password_file)) == 0
    lines = [json.loads(x) for x in capsys.readouterr().out.splitlines()]
    assert {"chain": "system", "result": "OK"}.items() <= next(
        x for x in lines if x["chain"] == "system"
    ).items()
    assert all(x["result"] == "OK" for x in lines)


def test_a_bad_password_file_exits_1(
    granivan_databases: HarnessRun, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    wrong = tmp_path / "db-worker-paper"
    wrong.write_text(f"not-the-password-{uuid.uuid4().hex}", encoding="utf-8")
    wrong.chmod(0o600)
    assert main(cli_argv(granivan_databases, ["--chain", "system"], str(wrong))) == 1
    out, err = capsys.readouterr()
    assert out == ""
    assert err.startswith("granivan-ledger: DB_")
    missing = str(tmp_path / "absent")
    assert main(cli_argv(granivan_databases, ["--chain", "system"], missing)) == 1
    assert "LEDGER_CONFIG_INVALID" in capsys.readouterr().err
