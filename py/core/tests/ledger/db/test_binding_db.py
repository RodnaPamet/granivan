"""Step 0d2, spec 2.8 and 3.2 (binding): (a) a Python sealer with paper spool options whose
connection is worker_live on the live database refuses at start() with
LEDGER_SPOOL_BINDING_MISMATCH; (b) worker_paper cannot connect to the live database (42501,
DB_42501), before any binding check; (c) a valid line written for the live binding inside a
paper spool halts the sealer with LEDGER_SPOOL_BINDING_MISMATCH."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Awaitable, Callable
from pathlib import Path

import asyncpg
import pytest

from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerError, LedgerRecordInput, prepare_record
from granivan_core.ledger.db import connect_role, ledger_error_of, read_password_file
from granivan_core.ledger.sealer.db_port import PostgresSealerDbPort
from granivan_core.ledger.sealer.sealer import SealerEvent, SealerOptions, create_sealer
from granivan_core.ledger.spool.files import spool_file_name
from granivan_core.ledger.spool.line import SpoolContext, encode_spool_line
from granivan_core.ledger.spool.writer import SpoolOptions, SpoolWriter, open_spool
from granivan_core.testing.postgres import HarnessRun, TestDatabase, role_credentials


def creds_connect(run: HarnessRun, db: TestDatabase) -> Callable[[], Awaitable[asyncpg.Connection]]:
    cred = role_credentials(
        db, "worker", secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
    )

    async def connect() -> asyncpg.Connection:
        return await connect_role(
            host=cred.host,
            port=cred.port,
            database=cred.database,
            role_base="worker",
            binding=db.binding,
            password_file=str(cred.password_file),
            ssl=False,
            connect_timeout_ms=10_000,
            lock_wait_timeout_ms=5000,
            transaction_timeout_ms=10_000,
        )

    return connect


async def paper_writer(root: Path, name: str, paper: TestDatabase) -> SpoolWriter:
    return await open_spool(
        SpoolOptions(
            spool_root=str(root),
            binding="paper",
            database=paper.name,
            process_name=name,
            registry=LEDGER_RECORD_TYPES,
        )
    )


def test_a_paper_sealer_on_the_live_database_refuses_at_start(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    paper = granivan_databases.databases["paper"]
    live = granivan_databases.databases["live"]
    name = f"t-{os.urandom(4).hex()}"

    async def body() -> None:
        w = await paper_writer(tmp_path, name, paper)
        port = PostgresSealerDbPort(creds_connect(granivan_databases, live), name, 5000)
        events: list[SealerEvent] = []
        s = create_sealer(
            SealerOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database=paper.name,
                process_name=name,
                owner=w.owner,
                db=port,
                lock_timeout_ms=5000,
                pass_interval_ms=50,
                chains=[],
                registry=LEDGER_RECORD_TYPES,
                clock=SYSTEM_CLOCK,
                events=events.append,
            )
        )
        try:
            with pytest.raises(LedgerError) as e:
                await s.start()
            assert e.value.code == "LEDGER_SPOOL_BINDING_MISMATCH"
            assert live.name in (e.value.detail or "") and "(live)" in (e.value.detail or "")
            assert s.state == "STOPPED"
        finally:
            await w.close()
            await port.close()

    asyncio.run(body())


def test_a_paper_role_cannot_connect_to_the_live_database(
    granivan_databases: HarnessRun,
) -> None:
    paper = granivan_databases.databases["paper"]
    live = granivan_databases.databases["live"]
    cred = role_credentials(
        paper,
        "worker",
        secrets_dir=granivan_databases.role_secrets_dir,
        role_bases=granivan_databases.role_bases,
    )

    async def body() -> None:
        with pytest.raises(asyncpg.PostgresError) as e:
            await asyncpg.connect(
                host=cred.host,
                port=cred.port,
                user="worker_paper",
                password=read_password_file(str(cred.password_file)),
                database=live.name,
                ssl=False,
                timeout=10,
            )
        assert ledger_error_of(e.value).code == "DB_42501"
        # And connect_role refuses the pairing itself, before it dials.
        with pytest.raises(LedgerError) as e2:
            await connect_role(
                host=cred.host,
                port=cred.port,
                database=live.name,
                role_base="worker",
                binding="paper",
                password_file=str(cred.password_file),
                ssl=False,
                connect_timeout_ms=10_000,
                lock_wait_timeout_ms=5000,
                transaction_timeout_ms=10_000,
            )
        assert e2.value.code == "LEDGER_CONFIG_INVALID"

    asyncio.run(body())


def test_a_live_line_in_a_paper_spool_halts_with_binding_mismatch(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    paper = granivan_databases.databases["paper"]
    name = f"t-{os.urandom(4).hex()}"
    d = tmp_path / "paper" / name
    d.mkdir(parents=True, mode=0o700)
    os.chmod(tmp_path / "paper", 0o700)
    prepared = prepare_record(
        LedgerRecordInput(
            "system", "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": name, "n": None}, []
        ),
        LEDGER_RECORD_TYPES,
    )
    data, _ = encode_spool_line(
        prepared,
        "00000000-0000-4000-8000-000000000042",
        SpoolContext(name, "live", "granivan_live"),
    )
    (d / spool_file_name(name, 1)).write_bytes(data)
    os.chmod(d / spool_file_name(name, 1), 0o600)

    async def body() -> None:
        w = await paper_writer(tmp_path, name, paper)
        port = PostgresSealerDbPort(creds_connect(granivan_databases, paper), name, 5000)
        events: list[SealerEvent] = []
        s = create_sealer(
            SealerOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database=paper.name,
                process_name=name,
                owner=w.owner,
                db=port,
                lock_timeout_ms=5000,
                pass_interval_ms=50,
                chains=[],
                registry=LEDGER_RECORD_TYPES,
                clock=SYSTEM_CLOCK,
                events=events.append,
            )
        )
        try:
            await s.start()
            for _ in range(500):
                if s.state == "HALTED":
                    break
                await asyncio.sleep(0.02)
            assert s.halt_code == "LEDGER_SPOOL_BINDING_MISMATCH"
            halted = [e for e in events if e["type"] == "sealer.halted"]
            assert halted and halted[0]["file"] == str(d / spool_file_name(name, 1))
            assert (d / spool_file_name(name, 1)).exists()
            rows = await port.owned_rows(name)
            assert [r.chain_id for r in rows] == ["system"]
            conn = await creds_connect(granivan_databases, paper)()
            try:
                st = await conn.fetchrow(
                    """SELECT s.last_attempt, s.failure_code FROM public.ledger_status s
                       WHERE s.chain_id = 'system' AND s.process_name = $1::text""",
                    name,
                )
            finally:
                await conn.close()
            assert st is not None
            assert (st["last_attempt"], st["failure_code"]) == (
                "FAILURE",
                "LEDGER_SPOOL_BINDING_MISMATCH",
            )
        finally:
            await s.stop()
            await w.close()
            await port.close()

    asyncio.run(body())
