// Spec 2.6 and 3.2 (G19, G43): IBKR-class blobs are put, read and found by validator and
// executor; put is idempotent; absent bytes are BLOB_ABSENT; worker and model_read are
// refused 42501 through the store and through raw SQL; executor cannot UPDATE. Step 1c:
// the worker puts and reads ALPACA_MSA bytes in its own transaction, never IBKR ones.
import { randomBytes } from 'node:crypto';
import { pgErrorOf } from '@granivan/db';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { LedgerDbError } from '../../src/codes.ts';
import { BLOB_ABSENT, createVendorBlobStore, putVendorBlobInTransaction } from '../../src/vendor-blob.ts';
import { withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

test.each(['validator', 'executor'] as const)('%s puts, gets and finds an IBKR blob; put twice stores one row; absent is BLOB_ABSENT', async (base) => {
  const db = dbClientAs(base, 'paper');
  try {
    const store = createVendorBlobStore(db);
    const bytes = new Uint8Array(randomBytes(300));
    const h1 = await store.put('IBKR', bytes);
    const h2 = await store.put('IBKR', bytes);
    expect(h2).toBe(h1);
    expect(await store.get('IBKR', h1)).toEqual({ status: 'PRESENT', bytes });
    expect(await store.has('IBKR', h1)).toBe(true);
    const absent = 'f'.repeat(64);
    expect(await store.get('IBKR', absent)).toEqual({ status: BLOB_ABSENT });
    expect(await store.has('IBKR', absent)).toBe(false);
    await withConn(base, 'paper', async (c) => {
      expect(await c.query('SELECT count(*)::int AS n FROM public.vendor_blob_ibkr b WHERE b.sha256 = $1', [h1])).toEqual([{ n: 1 }]);
    });
  } finally {
    await db.close();
  }
});

test.each(['worker', 'model_read'] as const)('%s reading an IBKR blob is refused 42501, through the store and through SQL', async (base) => {
  const db = dbClientAs(base, 'paper');
  try {
    let err: unknown;
    try {
      await createVendorBlobStore(db).get('IBKR', 'a'.repeat(64));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(LedgerDbError);
    expect((err as LedgerDbError).sqlstate).toBe('42501');
  } finally {
    await db.close();
  }
  await withConn(base, 'paper', async (c) => {
    let state: string | null = null;
    try {
      await c.query('SELECT b.bytes FROM public.vendor_blob_ibkr b');
    } catch (e) {
      state = pgErrorOf(e).sqlstate;
    }
    expect(state).toBe('42501');
  });
});

test('executor UPDATE of an IBKR blob is refused 42501', async () => {
  await withConn('executor', 'paper', async (c) => {
    let state: string | null = null;
    try {
      await c.query('UPDATE public.vendor_blob_ibkr SET stored_at = stored_at');
    } catch (e) {
      state = pgErrorOf(e).sqlstate;
    }
    expect(state).toBe('42501');
  });
});

test('an unknown licence is LEDGER_LICENCE_UNKNOWN before any database call', async () => {
  const db = dbClientAs('executor', 'paper');
  try {
    await expect(createVendorBlobStore(db).put('BLOOMBERG' as never, new Uint8Array([1]))).rejects.toThrow(/^LEDGER_LICENCE_UNKNOWN/);
  } finally {
    await db.close();
  }
});

// Step 1c, item 10 (the owner's ruling of 2026-12-12): the worker stores and reads the
// ALPACA_MSA bytes the Observer reads, on its job's own transaction; it still may not put
// an IBKR blob, and a role without the grant is refused.
test('worker puts an ALPACA_MSA blob in its transaction and reads it; a rollback leaves none', async () => {
  const db = dbClientAs('worker', 'paper');
  try {
    const bytes = new Uint8Array(randomBytes(200));
    const h = await db.transaction((tx) => putVendorBlobInTransaction(tx, 'ALPACA_MSA', bytes));
    expect(await db.transaction((tx) => putVendorBlobInTransaction(tx, 'ALPACA_MSA', bytes))).toBe(h);
    const store = createVendorBlobStore(db);
    expect(await store.get('ALPACA_MSA', h)).toEqual({ status: 'PRESENT', bytes });
    const other = new Uint8Array(randomBytes(200));
    let rolledBack: string | null = null;
    await expect(
      db.transaction(async (tx) => {
        rolledBack = await putVendorBlobInTransaction(tx, 'ALPACA_MSA', other);
        throw new Error('the job failed after the put');
      }),
    ).rejects.toThrow('the job failed after the put');
    expect(rolledBack).not.toBeNull();
    expect(await store.has('ALPACA_MSA', rolledBack as unknown as string)).toBe(false);
  } finally {
    await db.close();
  }
});

test.each([
  ['worker', 'IBKR'],
  ['model_read', 'ALPACA_MSA'],
  ['desk', 'ALPACA_MSA'],
] as const)('%s putting a %s blob in a transaction is refused 42501', async (base, licence) => {
  const db = dbClientAs(base, 'paper');
  try {
    let err: unknown;
    try {
      await db.transaction((tx) => putVendorBlobInTransaction(tx, licence, new Uint8Array([7])));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(LedgerDbError);
    expect((err as LedgerDbError).sqlstate).toBe('42501');
  } finally {
    await db.close();
  }
});
