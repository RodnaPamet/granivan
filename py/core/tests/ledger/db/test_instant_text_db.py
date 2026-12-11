"""Step 0d2, spec 2.2 and 3.2, as worker_paper on a harness clone: the verifier rebuilds
written_at from epoch microseconds read in SQL; for 200 stored rows, and for 200 instants
across the calendar (leap days, year boundaries, .000000 and .999999, before 1970), Python's
Instant.from_epoch_micros(...).to_canonical() equals public.ledger_instant_text of the same
value read in the same query."""

from __future__ import annotations

import asyncio
import hashlib
import uuid

import asyncpg

from granivan_core.instant import Instant
from granivan_core.ledger import (
    LEDGER_RECORD_TYPES,
    AppendOptions,
    LedgerRecordInput,
    connect_role,
    seal_in_transaction,
)
from granivan_core.testing.postgres import HarnessRun, role_credentials

STORED_SQL = """SELECT ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS us,
       public.ledger_instant_text(r.written_at) AS t
  FROM public.ledger_record r
 WHERE r.chain_id = 'system'
 ORDER BY r.seq DESC LIMIT 200"""

GIVEN_SQL = """SELECT u.us::text AS given,
       ((EXTRACT(EPOCH FROM v.t) * 1000000)::numeric(30,0))::text AS us,
       public.ledger_instant_text(v.t) AS t
  FROM unnest($1::bigint[]) AS u(us),
       LATERAL (SELECT pg_catalog.timestamptz '1970-01-01T00:00:00Z'
                       + u.us * interval '1 microsecond' AS t) AS v"""

EDGES = [
    "1900-01-01T00:00:00.000000Z",
    "1969-12-31T23:59:59.999999Z",
    "1970-01-01T00:00:00.000000Z",
    "1970-01-01T00:00:00.000001Z",
    "2000-02-29T12:34:56.789012Z",
    "2027-12-31T23:59:59.999999Z",
    "2028-01-01T00:00:00.000000Z",
    "2028-02-29T00:00:00.999999Z",
    "2100-02-28T23:59:59.999999Z",
    "2100-03-01T00:00:00.000000Z",
]


def given_micros() -> list[int]:
    edges = [Instant.parse(t).epoch_micros for t in EDGES]
    lo = Instant.parse("1900-01-01T00:00:00.000000Z").epoch_micros
    hi = Instant.parse("2200-01-01T00:00:00.000000Z").epoch_micros
    spread = [
        lo + int.from_bytes(hashlib.sha256(f"instant-text {i}".encode()).digest()[:8]) % (hi - lo)
        for i in range(200 - len(edges))
    ]
    return edges + spread


async def connect(run: HarnessRun) -> asyncpg.Connection:
    c = role_credentials(
        run.databases["paper"],
        "worker",
        secrets_dir=run.role_secrets_dir,
        role_bases=run.role_bases,
    )
    return await connect_role(
        host=c.host,
        port=c.port,
        database=c.database,
        role_base="worker",
        binding=c.binding,
        password_file=str(c.password_file),
        ssl=False,
        connect_timeout_ms=10_000,
        lock_wait_timeout_ms=5000,
        transaction_timeout_ms=60_000,
    )


def test_python_formatting_equals_sql_for_stored_and_given_instants(
    granivan_databases: HarnessRun,
) -> None:
    async def body() -> None:
        conn = await connect(granivan_databases)
        try:
            have = await conn.fetchval(
                "SELECT count(*)::int FROM public.ledger_record r WHERE r.chain_id = 'system'"
            )
            assert isinstance(have, int)
            note = f"t-{uuid.uuid4().hex[:8]}"
            async with conn.transaction():
                for i in range(max(0, 200 - have)):
                    await seal_in_transaction(
                        conn,
                        LedgerRecordInput(
                            "system",
                            "ledger-synthetic",
                            1,
                            {"kind": "SYNTHETIC", "note": f"{note} {i}", "n": i},
                            [],
                        ),
                        LEDGER_RECORD_TYPES,
                        AppendOptions(lock_timeout_ms=5000),
                    )
            stored = await conn.fetch(STORED_SQL)
            assert len(stored) == 200
            for r in stored:
                us, text = r["us"], r["t"]
                assert isinstance(us, str) and isinstance(text, str)
                assert Instant.from_epoch_micros(int(us)).to_canonical() == text

            micros = given_micros()
            given = await conn.fetch(GIVEN_SQL, micros)
            assert len(given) == 200
            for r in given:
                g, us, text = r["given"], r["us"], r["t"]
                assert isinstance(g, str) and isinstance(us, str) and isinstance(text, str)
                assert us == g
                assert Instant.from_epoch_micros(int(us)).to_canonical() == text
            assert {r["t"] for r in given} >= set(EDGES)
        finally:
            await conn.close()

    asyncio.run(body())
