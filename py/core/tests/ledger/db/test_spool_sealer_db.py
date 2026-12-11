"""Step 0d2, spec 3.2, as worker_paper on a harness clone: the Python spool writer and an
in-process Python sealer through PostgresSealerDbPort. 100 lines seal and their files are
deleted; a line on an unknown chain halts with FAILURE on every owned row and the file is kept;
a connection dropped inside an append is recorded as DB_CONNECTION and sealing resumes on a new
connection with no duplicate."""

from __future__ import annotations

import asyncio
import os
import uuid
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path

import asyncpg

from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerRecordInput
from granivan_core.ledger.db import connect_role
from granivan_core.ledger.sealer.db_port import PortHooks, PostgresSealerDbPort
from granivan_core.ledger.sealer.sealer import Sealer, SealerEvent, SealerOptions, create_sealer
from granivan_core.ledger.spool.line import SpoolLineRecord
from granivan_core.ledger.spool.writer import RotateAt, SpoolOptions, SpoolWriter, open_spool
from granivan_core.testing.postgres import (
    HarnessRun,
    TestDatabase,
    open_role_connection,
    role_credentials,
)


def rec(name: str, i: int, chain: str = "system") -> LedgerRecordInput:
    return LedgerRecordInput(
        chain, "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": f"{name}-{i}", "n": i}, []
    )


def connector(run: HarnessRun, db: TestDatabase) -> Callable[[], Awaitable[asyncpg.Connection]]:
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


async def until(cond: Callable[[], bool], what: str, seconds: float = 20.0) -> None:
    waited = 0.0
    while not cond():
        if waited >= seconds:
            raise AssertionError(f"timed out waiting for {what}")
        await asyncio.sleep(0.02)
        waited += 0.02


class Rig:
    def __init__(self, root: Path, name: str, db: TestDatabase) -> None:
        self.root = root
        self.name = name
        self.db = db
        self.dir = root / db.binding / name
        self.events: list[SealerEvent] = []
        self.sealer: Sealer | None = None
        self.writer: SpoolWriter | None = None

    async def open(
        self,
        connect: Callable[[], Awaitable[asyncpg.Connection]],
        *,
        hooks: PortHooks | None = None,
        rotate_at: RotateAt | None = None,
    ) -> tuple[SpoolWriter, Sealer, PostgresSealerDbPort]:
        self.writer = await open_spool(
            SpoolOptions(
                spool_root=str(self.root),
                binding=self.db.binding,
                database=self.db.name,
                process_name=self.name,
                registry=LEDGER_RECORD_TYPES,
                on_accepted=lambda: self.sealer.wake() if self.sealer else None,
                rotate_at=rotate_at,
            )
        )
        port = PostgresSealerDbPort(connect, self.name, 5000, hooks)
        self.sealer = create_sealer(
            SealerOptions(
                spool_root=str(self.root),
                binding=self.db.binding,
                database=self.db.name,
                process_name=self.name,
                owner=self.writer.owner,
                db=port,
                lock_timeout_ms=5000,
                pass_interval_ms=50,
                chains=[],
                registry=LEDGER_RECORD_TYPES,
                clock=SYSTEM_CLOCK,
                events=self.events.append,
            )
        )
        await self.sealer.start()
        return self.writer, self.sealer, port

    def spool_files(self) -> list[str]:
        return sorted(n for n in os.listdir(self.dir) if n.endswith(".jsonl"))


async def count_spool_ids(conn: asyncpg.Connection, ids: Sequence[str]) -> int:
    n = await conn.fetchval(
        "SELECT count(*)::int FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])",
        list(ids),
    )
    assert isinstance(n, int)
    return n


async def status_row(conn: asyncpg.Connection, chain: str, name: str) -> dict[str, object]:
    row = await conn.fetchrow(
        """SELECT s.last_attempt, s.failure_code, s.last_sealed_seq::text AS seq
           FROM public.ledger_status s WHERE s.chain_id = $1::text AND s.process_name = $2::text""",
        chain,
        name,
    )
    assert row is not None
    return dict(row)


def run_with(run: HarnessRun, body: Callable[[asyncpg.Connection], Awaitable[None]]) -> None:
    async def main() -> None:
        db = run.databases["paper"]
        check = await open_role_connection(
            db, "worker", secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
        )
        try:
            await body(check)
        finally:
            await check.close()

    asyncio.run(main())


def test_100_lines_seal_and_their_files_are_deleted(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    db = granivan_databases.databases["paper"]
    rig = Rig(tmp_path, f"t-{os.urandom(4).hex()}", db)

    async def body(check: asyncpg.Connection) -> None:
        w, s, port = await rig.open(
            connector(granivan_databases, db), rotate_at=RotateAt(bytes=10**9, lines=30)
        )
        try:
            ids = [
                a.spool_id
                for a in await asyncio.gather(*(w.seal(rec(rig.name, i)) for i in range(100)))
            ]
            await until(
                lambda: sum(1 for e in rig.events if e["type"] == "sealer.sealed") >= 100,
                "100 sealed",
            )
            await w.close()  # the owner is gone: its last file is closed too
            await until(lambda: rig.spool_files() == [], "every file deleted")
            assert await count_spool_ids(check, ids) == 100
            row = await status_row(check, "system", rig.name)
            assert row["last_attempt"] == "SUCCESS" and row["failure_code"] is None
            assert s.state == "RUNNING"
        finally:
            await s.stop()
            await w.close()
            await port.close()

    run_with(granivan_databases, body)


def test_an_unknown_chain_halts_with_failure_on_every_owned_row_and_keeps_the_file(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    db = granivan_databases.databases["paper"]
    rig = Rig(tmp_path, f"t-{os.urandom(4).hex()}", db)
    unknown = str(uuid.uuid4())

    async def body(check: asyncpg.Connection) -> None:
        w, s, port = await rig.open(connector(granivan_databases, db))
        try:
            await w.seal(rec(rig.name, 1))
            await w.seal(rec(rig.name, 2, unknown))
            await w.seal(rec(rig.name, 3))
            await until(lambda: s.state == "HALTED", "HALTED")
            assert s.halt_code == "LEDGER_CHAIN_UNKNOWN"
            for chain in ("system", unknown):
                row = await status_row(check, chain, rig.name)
                assert (row["last_attempt"], row["failure_code"]) == (
                    "FAILURE",
                    "LEDGER_CHAIN_UNKNOWN",
                )
            sealed = [e for e in rig.events if e["type"] == "sealer.sealed"]
            assert len(sealed) == 1
            assert rig.spool_files() != []
        finally:
            await s.stop()
            await w.close()
            await port.close()

    run_with(granivan_databases, body)


def test_a_dropped_connection_is_recorded_and_sealing_resumes_without_a_duplicate(
    tmp_path: Path, granivan_databases: HarnessRun
) -> None:
    db = granivan_databases.databases["paper"]
    rig = Rig(tmp_path, f"t-{os.urandom(4).hex()}", db)
    dropped: list[str] = []

    async def after_append(line: SpoolLineRecord, conn: asyncpg.Connection) -> None:
        if not dropped:
            dropped.append(line.spool_id)
            conn.terminate()  # mid-pass, inside the append's transaction

    async def body(check: asyncpg.Connection) -> None:
        w, s, port = await rig.open(
            connector(granivan_databases, db), hooks=PortHooks(after_append=after_append)
        )
        try:
            ids = [(await w.seal(rec(rig.name, i))).spool_id for i in range(5)]
            await until(
                lambda: sum(1 for e in rig.events if e["type"] == "sealer.sealed") >= 5,
                "five sealed",
            )
            failures = [e for e in rig.events if e["type"] == "sealer.failure"]
            assert failures == [
                {
                    "type": "sealer.failure",
                    "chainId": "system",
                    "code": "DB_CONNECTION",
                    "retry": True,
                }
            ]
            assert dropped == [ids[0]]
            for i in ids:
                assert await count_spool_ids(check, [i]) == 1
            row = await status_row(check, "system", rig.name)
            assert (row["last_attempt"], row["failure_code"]) == ("SUCCESS", "DB_CONNECTION")
            assert s.state == "RUNNING"
        finally:
            await s.stop()
            await w.close()
            await port.close()

    run_with(granivan_databases, body)
