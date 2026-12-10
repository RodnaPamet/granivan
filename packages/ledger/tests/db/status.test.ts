// Spec 2.5 and 3.2 (OD-86): ledger_status rows bound to their LOGIN role, the verdict read
// against the database clock, and a row created under another role's name never trusted.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import { pgErrorOf } from '@granivan/db';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresSealerDbPort } from '../../src/sealer/db-port.ts';
import { createSealer } from '../../src/sealer/sealer.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { createLedgerWritableReader } from '../../src/status.ts';
import { accountId, processName, sleep, synthetic, testDb, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

const write = (c: { query: (sql: string, p?: readonly unknown[]) => Promise<unknown[]> }, chain: string, name: string, event: string, seq: number | null, code: string | null, oldestSql = 'NULL') =>
  c.query(`SELECT public.ledger_status_write($1, $2, $3, $4::bigint, $5, ${oldestSql})`, [chain, name, event, seq, code]);

async function refusal(p: Promise<unknown>): Promise<[string | null, string | null]> {
  try {
    await p;
    return [null, null];
  } catch (err) {
    const e = pgErrorOf(err);
    return [e.sqlstate, e.message];
  }
}

test('one role cannot write another role\'s row; two process names under one role keep two rows', async () => {
  const name = processName();
  await withConn('worker', 'paper', (c) => write(c, 'system', name, 'SEEN', null, null));
  await withConn('registrar', 'paper', async (c) => {
    expect(await refusal(write(c, 'system', name, 'SEEN', null, null))).toEqual(['42501', 'LEDGER_STATUS_NOT_OWNER']);
    const a = processName();
    const b = processName();
    await write(c, 'system', a, 'SEEN', null, null);
    await write(c, 'system', b, 'FAILURE', null, 'DB_42501');
    const rows = await c.query<{ process_name: string; owner_role: string; last_attempt: string | null }>(
      'SELECT s.process_name, s.owner_role, s.last_attempt FROM public.ledger_status s WHERE s.process_name = ANY($1) ORDER BY s.process_name',
      [[a, b].sort()],
    );
    expect(rows).toEqual(
      [a, b].sort().map((p) => ({ process_name: p, owner_role: 'registrar_paper', last_attempt: p === b ? 'FAILURE' : null })),
    );
  });
});

test('a FAILURE reads UNWRITABLE/LATEST_ATTEMPT_FAILED at once; a later SUCCESS clears it; a SEEN does not', async () => {
  const name = processName();
  const db = dbClientAs('worker', 'paper');
  try {
    const reader = createLedgerWritableReader({ db, processName: name, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
    expect(await reader.read(systemChain)).toEqual({ verdict: 'UNKNOWN', reason: 'NO_ROW' });
    await withConn('worker', 'paper', async (c) => {
      await write(c, 'system', name, 'SEEN', null, null);
      expect(await reader.read(systemChain)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });
      await write(c, 'system', name, 'FAILURE', null, 'LEDGER_LOCK_TIMEOUT');
      expect(await reader.read(systemChain)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
      await write(c, 'system', name, 'SEEN', null, null);
      expect(await reader.read(systemChain)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
      await write(c, 'system', name, 'SUCCESS', 1, null);
      expect(await reader.read(systemChain)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });
      // oldest_unsealed_at past its limit.
      await write(c, 'system', name, 'SEEN', null, null, "pg_catalog.clock_timestamp() - interval '5 seconds'");
      const strict = createLedgerWritableReader({ db, processName: name, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 1000 });
      expect(await strict.read(systemChain)).toEqual({ verdict: 'UNWRITABLE', reason: 'UNSEALED_TOO_OLD' });
      // A future oldest_unsealed_at is refused.
      expect(await refusal(write(c, 'system', name, 'SEEN', null, null, "pg_catalog.clock_timestamp() + interval '1 hour'"))).toEqual([
        '22023',
        'LEDGER_ARGUMENT_INVALID',
      ]);
    });
  } finally {
    await db.close();
  }
});

test('a stale row reads SEALER_STALE past its limit while another process\'s row on the same chain, refreshed every 200 ms, reads WRITABLE', async () => {
  const stalled = processName();
  const fresh = processName();
  const db = dbClientAs('worker', 'paper');
  try {
    const opts = { db, sealerSeenLimitMs: 1500, oldestUnsealedLimitMs: 60_000 };
    const rStalled = createLedgerWritableReader({ ...opts, processName: stalled });
    const rFresh = createLedgerWritableReader({ ...opts, processName: fresh });
    await withConn('worker', 'paper', async (c) => {
      await write(c, 'system', stalled, 'SUCCESS', 1, null);
      await write(c, 'system', fresh, 'SUCCESS', 1, null);
      expect(await rStalled.readLedgerWritable(systemChain)).toBe('WRITABLE');
      for (let i = 0; i < 10; i++) {
        await sleep(200);
        await write(c, 'system', fresh, 'SEEN', null, null);
      }
    });
    expect(await rStalled.read(systemChain)).toEqual({ verdict: 'UNWRITABLE', reason: 'SEALER_STALE' });
    expect(await rFresh.read(systemChain)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });
  } finally {
    await db.close();
  }
});

test('a reader as model_read (no EXECUTE) reads UNKNOWN; so does an invalid limit', async () => {
  const db = dbClientAs('model_read', 'paper');
  try {
    const r = createLedgerWritableReader({ db, processName: processName(), sealerSeenLimitMs: 1000, oldestUnsealedLimitMs: 1000 });
    expect(await r.read(systemChain)).toEqual({ verdict: 'UNKNOWN', reason: 'READ_FAILED' });
  } finally {
    await db.close();
  }
  await withConn('worker', 'paper', async (c) => {
    expect(await c.query('SELECT * FROM public.ledger_writable($1, $2, 0, 1000)', ['system', processName()])).toEqual([{ verdict: 'UNKNOWN', reason: 'LIMIT_INVALID' }]);
  });
});

test('a row pre-created under executor\'s process name by worker reads UNKNOWN/NOT_OWNER for executor, and executor\'s sealer halts appending nothing', async () => {
  const name = processName();
  const acct = await accountId('fixture-6');
  await withConn('worker', 'paper', (c) => write(c, 'system', name, 'SEEN', null, null));
  const db = dbClientAs('executor', 'paper');
  const root = mkdtempSync(join(tmpdir(), 'ledger-status-'));
  const writer = await openSpool({ spoolRoot: root, binding: 'paper', database: testDb('paper').name, processName: name, registry: LEDGER_RECORD_TYPES });
  try {
    const reader = createLedgerWritableReader({ db, processName: name, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
    expect(await reader.read(systemChain)).toEqual({ verdict: 'UNKNOWN', reason: 'NOT_OWNER' });
    await writer.seal(synthetic(acct, 'never sealed'));
    const sealer = createSealer({
      spoolRoot: root,
      binding: 'paper',
      database: testDb('paper').name,
      processName: name,
      owner: writer.owner,
      db: postgresSealerDbPort(db, name, 1000),
      lockTimeoutMs: 1000,
      passIntervalMs: 50,
      chains: [],
      registry: LEDGER_RECORD_TYPES,
      clock: systemClock,
      events: () => undefined,
    });
    await expect(sealer.start()).rejects.toThrow(/LEDGER_STATUS_NOT_OWNER/);
    expect([sealer.state, sealer.haltCode]).toEqual(['HALTED', 'LEDGER_STATUS_NOT_OWNER']);
    await withConn('executor', 'paper', async (c) => {
      const mine = await c.query("SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE '%never sealed%'");
      expect(mine).toEqual([{ n: 0 }]);
    });
  } finally {
    await writer.close();
    await db.close();
  }
});
