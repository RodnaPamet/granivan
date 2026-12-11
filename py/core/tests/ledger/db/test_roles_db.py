"""Step 0d2, spec 3.0 and 3.2: the roles outside the five ledger roles hold nothing on the
ledger. For each, on a harness clone: seal_in_transaction raises LedgerDbError DB_42501 (the
roles without schema USAGE are refused at the schema, the others at the function; both are
42501 because every call is schema-qualified); PostgresChainSource.max_seq raises DB_42501;
the writable reader reads UNKNOWN/READ_FAILED; and a Python sealer connected as that role
refuses at start() with DB_42501 and stops, holding no lock."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Awaitable, Callable
from pathlib import Path

import asyncpg
import pytest

from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.ledger import (
    LEDGER_RECORD_TYPES,
    AppendOptions,
    LedgerDbError,
    LedgerRecordInput,
    connect_role,
    seal_in_transaction,
)
from granivan_core.ledger.sealer.db_port import PostgresSealerDbPort
from granivan_core.ledger.sealer.sealer import SealerEvent, SealerOptions, create_sealer
from granivan_core.ledger.spool.writer import SpoolOptions, open_spool
from granivan_core.ledger.status import LedgerWritableReader, LedgerWritableReading
from granivan_core.ledger.verify import PostgresChainSource
from granivan_core.testing.postgres import HarnessRun, role_credentials

OTHER_ROLES = [
    "collector",
    "backtest",
    "heartbeat",
    "licence_purge",
    "model_read",
    "notifier",
    "desk",
    "validator_review",
]


def connector(run: HarnessRun, base: str) -> Callable[[], Awaitable[asyncpg.Connection]]:
    c = role_credentials(
        run.databases["paper"], base, secrets_dir=run.role_secrets_dir, role_bases=run.role_bases
    )

    async def connect() -> asyncpg.Connection:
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

    return connect


@pytest.mark.parametrize("base", OTHER_ROLES)
def test_a_role_outside_the_five_is_refused_everywhere(
    granivan_databases: HarnessRun, base: str
) -> None:
    connect = connector(granivan_databases, base)

    async def body() -> None:
        conn = await connect()
        try:
            with pytest.raises(LedgerDbError) as sealed:
                async with conn.transaction():
                    await seal_in_transaction(
                        conn,
                        LedgerRecordInput(
                            "system",
                            "ledger-synthetic",
                            1,
                            {"kind": "SYNTHETIC", "note": f"refused {base}", "n": None},
                            [],
                        ),
                        LEDGER_RECORD_TYPES,
                        AppendOptions(lock_timeout_ms=5000),
                    )
            assert (sealed.value.code, sealed.value.sqlstate) == ("DB_42501", "42501")

            with pytest.raises(LedgerDbError) as read:
                await PostgresChainSource(conn).max_seq("system")
            assert read.value.code == "DB_42501"
        finally:
            await conn.close()
        reading = await LedgerWritableReader(
            connect=connect,
            process_name="t-roles",
            sealer_seen_limit_ms=60_000,
            oldest_unsealed_limit_ms=60_000,
        ).read("system")
        assert reading == LedgerWritableReading("UNKNOWN", "READ_FAILED")

    asyncio.run(body())


@pytest.mark.parametrize("base", OTHER_ROLES)
def test_a_python_sealer_of_a_role_outside_the_five_refuses_at_start(
    tmp_path: Path, granivan_databases: HarnessRun, base: str
) -> None:
    paper = granivan_databases.databases["paper"]
    name = f"t-{os.urandom(4).hex()}"

    async def body() -> None:
        w = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database=paper.name,
                process_name=name,
                registry=LEDGER_RECORD_TYPES,
            )
        )
        port = PostgresSealerDbPort(connector(granivan_databases, base), name, 5000)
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
            with pytest.raises(LedgerDbError) as e:
                await s.start()
            assert e.value.code == "DB_42501"
            assert s.state == "STOPPED"
            locks = [
                f for f in os.listdir(tmp_path / "paper" / name) if f.startswith("lock.sealer.")
            ]
            assert locks == []
        finally:
            await w.close()
            await port.close()

    asyncio.run(body())
