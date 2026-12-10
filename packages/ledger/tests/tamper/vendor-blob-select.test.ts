// Spec 3.3 (F29): put's ON CONFLICT needs SELECT on the conflict target. With SELECT on
// vendor_blob_ibkr revoked from executor (re-granted in finally), put fails 42501 while a
// plain INSERT by the same role succeeds: the reason validator and executor hold both.
import { randomBytes, createHash } from 'node:crypto';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { LedgerDbError } from '../../src/codes.ts';
import { createVendorBlobStore } from '../../src/vendor-blob.ts';
import { withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

test('without SELECT, put is refused 42501 and a plain INSERT is not', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      await m.query('REVOKE SELECT ON public.vendor_blob_ibkr FROM executor');
      try {
        const client = dbClientAs('executor', 'paper', db);
        let err: unknown;
        try {
          await createVendorBlobStore(client).put('IBKR', new Uint8Array(randomBytes(32)));
        } catch (e) {
          err = e;
        } finally {
          await client.close();
        }
        expect(err).toBeInstanceOf(LedgerDbError);
        expect((err as LedgerDbError).sqlstate).toBe('42501');
        const bytes = randomBytes(32);
        await withConn(
          'executor',
          'paper',
          (c) =>
            c.query('INSERT INTO public.vendor_blob_ibkr (licence, sha256, bytes) VALUES ($1, $2, $3)', [
              'IBKR',
              createHash('sha256').update(bytes).digest('hex'),
              bytes,
            ]),
          db,
        );
      } finally {
        await m.query('GRANT SELECT ON public.vendor_blob_ibkr TO executor');
      }
    }),
  );
});
