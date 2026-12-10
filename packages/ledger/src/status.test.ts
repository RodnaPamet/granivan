// Spec 2.5: anything other than one known row is UNKNOWN/READ_FAILED, and only WRITABLE is writable.
import type { DbClient, Tx } from '@granivan/db';
import { systemChain } from './chain-id.ts';
import { createLedgerWritableReader, isLedgerWritable } from './status.ts';

function clientReturning(rows: unknown | (() => never)): DbClient {
  return {
    binding: 'paper',
    role: 'worker_paper',
    transaction: async <T>(fn: (tx: Tx) => Promise<T>) => {
      const tx = { $queryRaw: async () => (typeof rows === 'function' ? (rows as () => never)() : rows) } as unknown as Tx;
      return fn(tx);
    },
    close: async () => undefined,
  };
}

const reader = (db: DbClient) => createLedgerWritableReader({ db, processName: 'worker-paper', sealerSeenLimitMs: 1000, oldestUnsealedLimitMs: 1000 });

test.each([
  ['a thrown error', () => { throw new Error('connection refused'); }],
  ['two rows', [{ verdict: 'WRITABLE', reason: 'OK' }, { verdict: 'WRITABLE', reason: 'OK' }]],
  ['no rows', []],
  ['an unknown reason', [{ verdict: 'WRITABLE', reason: 'FINE' }]],
  ['a verdict that disagrees with its reason', [{ verdict: 'WRITABLE', reason: 'SEALER_STALE' }]],
])('%s reads UNKNOWN/READ_FAILED', async (_n, rows) => {
  expect(await reader(clientReturning(rows)).read(systemChain)).toEqual({ verdict: 'UNKNOWN', reason: 'READ_FAILED' });
});

test('a closed client reads UNKNOWN', async () => {
  const db = clientReturning([]);
  const closed = { ...db, transaction: async () => Promise.reject(new Error('the client is closed')) } as DbClient;
  expect(await reader(closed).readLedgerWritable(systemChain)).toBe('UNKNOWN');
});

test('a known row passes through', async () => {
  expect(await reader(clientReturning([{ verdict: 'UNWRITABLE', reason: 'SEALER_STALE' }])).read(systemChain)).toEqual({
    verdict: 'UNWRITABLE',
    reason: 'SEALER_STALE',
  });
});

test('isLedgerWritable is true only for WRITABLE', () => {
  expect([isLedgerWritable('WRITABLE'), isLedgerWritable('UNWRITABLE'), isLedgerWritable('UNKNOWN')]).toEqual([true, false, false]);
});
