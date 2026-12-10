// Spec 2.3 and 3.2: ledger_append as the worker role on PostgreSQL 18: chain and account
// appends, idempotent replay, every SQL refusal, written_at from the database clock in the
// canonical form whatever the session's time zone, READ COMMITTED only, the lock timeout,
// and the caller's lock_timeout left alone.
import { randomUUID } from 'node:crypto';
import { Instant } from '@granivan/core';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { LedgerDbError } from '../../src/codes.ts';
import { accountId, maxSeq, rawAppend, seal, synthetic, withConn, writtenAtOf } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

test('worker appends on system and on a seeded account chain; seq follows the chain', async () => {
  const acct = await accountId('fixture-1');
  const db = dbClientAs('worker', 'paper');
  try {
    await withConn('worker', 'paper', async (c) => {
      for (const chain of [systemChain, acct]) {
        const start = await maxSeq(c, chain);
        const a = await seal(db, synthetic(chain, 'append-1'));
        const b = await seal(db, synthetic(chain, 'append-2'));
        expect([a.seq, b.seq]).toEqual([start + 1n, start + 2n]);
        expect([a.replayed, b.replayed]).toEqual([false, false]);
        expect(b.writtenAt.compare(a.writtenAt)).toBeGreaterThanOrEqual(0);
        // written_at as returned equals the stored value read as epoch microseconds.
        expect((await writtenAtOf(c, b.spoolId)).toString()).toBe(b.writtenAt.toString());
      }
    });
  } finally {
    await db.close();
  }
});

test('a replay of one spool_id returns the stored row (replayed) and adds none; different content is LEDGER_SPOOL_CORRUPT', async () => {
  await withConn('worker', 'paper', async (c) => {
    const spoolId = randomUUID();
    const start = await maxSeq(c, 'system');
    const first = await rawAppend(c, { chain: 'system', spoolId });
    const again = await rawAppend(c, { chain: 'system', spoolId });
    expect(again).toEqual({ ...first, replayed: true });
    expect(await maxSeq(c, 'system')).toBe(start + 1n);
    const other = await rawAppend(c, { chain: 'system', spoolId, payload: '{"kind":"SYNTHETIC","note":"other"}' });
    expect(other).toEqual({ refused: 'LEDGER_SPOOL_CORRUPT', sqlstate: '23505' });
  });
});

test.each([
  ['a payload that is not a JSON object', { payload: '[1]' }, 'LEDGER_PAYLOAD_INVALID'],
  ['a payload that is not JSON', { payload: '{"a":' }, 'LEDGER_PAYLOAD_INVALID'],
  ['refs that are not an array', { refs: '{}' }, 'LEDGER_PAYLOAD_REFS_INVALID'],
  ['a ref with an extra key', { refs: `[{"licence":"OWN","sha256":"${'a'.repeat(64)}","x":1}]` }, 'LEDGER_PAYLOAD_REFS_INVALID'],
  ['a ref with a duplicated key', { refs: `[{"licence":"OWN","sha256":"a","sha256":"${'a'.repeat(64)}"}]` }, 'LEDGER_PAYLOAD_REFS_INVALID'],
  ['an empty ref object', { refs: '[{}]' }, 'LEDGER_PAYLOAD_REFS_INVALID'],
  ['an unknown licence', { refs: `[{"licence":"BLOOMBERG","sha256":"${'a'.repeat(64)}"}]` }, 'LEDGER_LICENCE_UNKNOWN'],
  ['an unknown chain', { chain: '00000000-0000-4000-8000-00000000dead' }, 'LEDGER_CHAIN_UNKNOWN'],
  ['a lock timeout of 0', { lockMs: 0 }, 'LEDGER_ARGUMENT_INVALID'],
  ['a lock timeout over 60000', { lockMs: 60_001 }, 'LEDGER_ARGUMENT_INVALID'],
])('%s is refused %s', async (_n, args, code) => {
  await withConn('worker', 'paper', async (c) => {
    const r = await rawAppend(c, { chain: 'system', ...args });
    expect(r).toMatchObject({ refused: code });
  });
});

test('REPEATABLE READ is LEDGER_ISOLATION_INVALID', async () => {
  await withConn('worker', 'paper', async (c) => {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const r = await rawAppend(c, { chain: 'system' });
    await c.query('ROLLBACK');
    expect(r).toEqual({ refused: 'LEDGER_ISOLATION_INVALID', sqlstate: '25001' });
  });
});

test('written_at is the same canonical text under another session time zone and lc_time', async () => {
  await withConn('worker', 'paper', async (c) => {
    await c.query("SET TIME ZONE 'America/New_York'");
    await c.query("SET lc_time = 'C'");
    const spoolId = randomUUID();
    const r = await rawAppend(c, { chain: 'system', spoolId });
    if (!('written_at' in r)) throw new Error(`refused ${JSON.stringify(r)}`);
    expect(r.written_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(Instant.parse(r.written_at).toString()).toBe((await writtenAtOf(c, spoolId)).toString());
  });
});

test('a second connection holding the chain lock makes the append LEDGER_LOCK_TIMEOUT; the caller\'s lock_timeout is unchanged after an append', async () => {
  const acct = await accountId('fixture-2');
  const db = dbClientAs('worker', 'paper');
  try {
    await withConn('worker', 'paper', async (holder) => {
      await holder.query('BEGIN');
      const held = await rawAppend(holder, { chain: acct });
      expect(held).toHaveProperty('seq');
      let refused: unknown;
      try {
        await seal(db, synthetic(acct, 'blocked'), 200);
      } catch (err) {
        refused = err;
      }
      await holder.query('ROLLBACK');
      expect(refused).toBeInstanceOf(LedgerDbError);
      expect([(refused as LedgerDbError).code, (refused as LedgerDbError).sqlstate]).toEqual(['LEDGER_LOCK_TIMEOUT', '55P03']);
    });
    await withConn('worker', 'paper', async (c) => {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout = '7s'");
      await rawAppend(c, { chain: acct, lockMs: 1500 });
      const [row] = await c.query<{ lock_timeout: string }>('SHOW lock_timeout');
      await c.query('COMMIT');
      expect(row?.lock_timeout).toBe('7s');
    });
  } finally {
    await db.close();
  }
});
