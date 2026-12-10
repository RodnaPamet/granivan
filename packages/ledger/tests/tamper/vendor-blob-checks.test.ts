// Spec 3.3 (G43, G19): even the owner cannot store IBKR bytes in vendor_blob or a blob under
// a wrong hash (the CHECKs), nor UPDATE a blob (VENDOR_BLOB_IMMUTABLE); DELETE stays open so
// Step 6h can purge. As the paper migrator (the owner), in a scratch database.
import { createHash } from 'node:crypto';
import { pgErrorOf } from '@granivan/db';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';

jest.setTimeout(60_000);

async function failure(p: Promise<unknown>): Promise<[string | null, string | null]> {
  try {
    await p;
    return [null, null];
  } catch (err) {
    const e = pgErrorOf(err);
    return [e.sqlstate, e.message];
  }
}

test('the CHECKs and the UPDATE trigger hold for the owner; DELETE succeeds', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      const bytes = Buffer.from('vendor bytes');
      const sha = createHash('sha256').update(bytes).digest('hex');
      const ins = 'INSERT INTO public.%t (licence, sha256, bytes) VALUES ($1, $2, $3)';
      const [ibkrState] = await failure(m.query(ins.replace('%t', 'vendor_blob'), ['IBKR', sha, bytes]));
      expect(ibkrState).toBe('23514');
      const [wrongState] = await failure(m.query(ins.replace('%t', 'vendor_blob'), ['OWN', 'a'.repeat(64), bytes]));
      expect(wrongState).toBe('23514');
      const [publicIntoIbkr] = await failure(m.query(ins.replace('%t', 'vendor_blob_ibkr'), ['PUBLIC', sha, bytes]));
      expect(publicIntoIbkr).toBe('23514');
      await m.query(ins.replace('%t', 'vendor_blob'), ['OWN', sha, bytes]);
      await m.query(ins.replace('%t', 'vendor_blob_ibkr'), ['IBKR', sha, bytes]);
      for (const table of ['vendor_blob', 'vendor_blob_ibkr']) {
        expect(await failure(m.query(`UPDATE public.${table} SET stored_at = stored_at`))).toEqual(['23001', 'VENDOR_BLOB_IMMUTABLE']);
        await m.query(`DELETE FROM public.${table}`);
        expect(await m.query(`SELECT count(*)::int AS n FROM public.${table}`)).toEqual([{ n: 0 }]);
      }
    }),
  );
});
