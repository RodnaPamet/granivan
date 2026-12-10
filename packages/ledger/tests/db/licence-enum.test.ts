// Spec 2.6 and 3.2: the licence list in SQL (the function ledger_append calls, and the two
// table CHECKs written as literals) equals the Zod enum, with IBKR only in its own table.
import { LicenceClass } from '@granivan/core/schemas/licence-class.ts';
import { withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

const literals = (def: string): string[] => [...def.matchAll(/'([A-Z_]+)'(?:::text)?/g)].map((m) => m[1] as string);

test('ledger_licence_classes() and the two CHECKs together equal LicenceClass.options', async () => {
  await withConn('worker', 'paper', async (c) => {
    const [fn] = await c.query<{ v: string[] }>('SELECT public.ledger_licence_classes() AS v');
    expect(fn?.v).toEqual(LicenceClass.options);
    await withConn('desk', 'paper', async (d) => {
      const defs = await d.query<{ conname: string; def: string }>(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c
          WHERE c.conname IN ('vendor_blob_licence', 'vendor_blob_ibkr_licence') ORDER BY 1`,
      );
      const general = literals(defs.find((x) => x.conname === 'vendor_blob_licence')?.def ?? '');
      const ibkr = literals(defs.find((x) => x.conname === 'vendor_blob_ibkr_licence')?.def ?? '');
      expect(ibkr).toEqual(['IBKR']);
      expect(general).not.toContain('IBKR');
      expect([...general, ...ibkr].sort()).toEqual([...LicenceClass.options].sort());
    });
  });
});
