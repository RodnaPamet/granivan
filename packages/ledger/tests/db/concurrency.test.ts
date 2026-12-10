// Spec 2.3 and 3.2: concurrent appends to one chain are gap-free and verify; overlapping
// transactions store written_at in seq order (clock_timestamp() after the lock, never
// now()); a one-bigint advisory lock of the same bit pattern does not block an append.
//
// Five connections, not the spec's eight: a Jest worker may hold six (0c's connection
// budget), and five concurrent writers exercise the same lock.
import { Instant } from '@granivan/core';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { connectAs, type RoleConnection } from '../../../../tests/helpers/db/harness.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { accountId, maxSeq, rawAppend, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

test('5 connections x 80 concurrent appends to one chain: seq start+1 .. start+400, no gap, verifies, written_at non-decreasing', async () => {
  const chain = await accountId('fixture-3');
  const start = await withConn('worker', 'paper', (c) => maxSeq(c, chain));
  const conns: RoleConnection[] = [];
  try {
    for (let i = 0; i < 5; i++) conns.push(await connectAs(i % 2 === 0 ? 'worker' : 'executor', 'paper'));
    await Promise.all(
      conns.map(async (c, w) => {
        for (let k = 0; k < 80; k++) {
          const r = await rawAppend(c, { chain, payload: `{"kind":"SYNTHETIC","n":${w * 100 + k},"note":"concurrent"}`, lockMs: 10_000 });
          if (!('seq' in r)) throw new Error(`refused: ${JSON.stringify(r)}`);
        }
      }),
    );
  } finally {
    for (const c of conns) await c.close();
  }
  await withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ seq: string; us: string }>(
      `SELECT r.seq::text AS seq, ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS us
         FROM public.ledger_record r WHERE r.chain_id = $1 AND r.seq > $2 ORDER BY r.seq`,
      [chain, start.toString()],
    );
    expect(rows.map((r) => BigInt(r.seq))).toEqual(Array.from({ length: 400 }, (_, i) => start + 1n + BigInt(i)));
    for (let i = 1; i < rows.length; i++) expect(BigInt((rows[i] as { us: string }).us)).toBeGreaterThanOrEqual(BigInt((rows[i - 1] as { us: string }).us));
  });
  const db = dbClientAs('worker', 'paper');
  try {
    const v = await verifyChain(postgresChainSource(db), chain);
    expect(v.ok).toBe(true);
  } finally {
    await db.close();
  }
});

test('overlapping transactions: T1 begins, T2 appends and commits, T1 appends -> T1 is later in seq and written_at, and after its own now()', async () => {
  const chain = await accountId('fixture-4');
  const t1 = await connectAs('worker', 'paper');
  const t2 = await connectAs('validator', 'paper');
  try {
    await t1.query('BEGIN');
    const [n] = await t1.query<{ us: string }>('SELECT ((EXTRACT(EPOCH FROM now()) * 1000000)::numeric(30,0))::text AS us');
    await new Promise((r) => setTimeout(r, 20));
    const r2 = await rawAppend(t2, { chain });
    const r1 = await rawAppend(t1, { chain });
    await t1.query('COMMIT');
    if (!('seq' in r1) || !('seq' in r2)) throw new Error('refused');
    expect(BigInt(r1.seq)).toBe(BigInt(r2.seq) + 1n);
    const w1 = Instant.parse(r1.written_at);
    expect(w1.compare(Instant.parse(r2.written_at))).toBe(1);
    expect(w1.epochMicros > BigInt((n as { us: string }).us)).toBe(true);
  } finally {
    await t1.close();
    await t2.close();
  }
});

test('a one-bigint advisory lock holding the same 64-bit pattern does not block an append (separate key spaces)', async () => {
  const chain = await accountId('fixture-5');
  const holder = await connectAs('worker', 'paper');
  const appender = await connectAs('worker', 'paper');
  try {
    await holder.query('BEGIN');
    await holder.query(
      `SELECT pg_advisory_xact_lock((1818584167::bigint << 32) |
         (('x' || substr(encode(sha256(convert_to($1::text, 'UTF8')), 'hex'), 1, 8))::bit(32)::integer::bigint & 4294967295))`,
      [chain],
    );
    const r = await rawAppend(appender, { chain, lockMs: 500 });
    await holder.query('ROLLBACK');
    expect(r).toHaveProperty('seq');
  } finally {
    await holder.close();
    await appender.close();
  }
});
