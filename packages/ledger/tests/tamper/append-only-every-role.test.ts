// Spec 3.3 (F13): the migrator (the owner) and the cluster superuser are refused UPDATE,
// DELETE and TRUNCATE on ledger_record by the append-only triggers (23001).
import { pgErrorOf } from '@granivan/db';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { rawAppend } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

const STATEMENTS = ['UPDATE public.ledger_record SET payload = payload', 'DELETE FROM public.ledger_record', 'TRUNCATE public.ledger_record'];

test('migrator and superuser UPDATE, DELETE and TRUNCATE are APPEND_ONLY_VIOLATION', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      const su = await t.superuserOn(db);
      expect(await rawAppend(su, { chain: 'system' })).toHaveProperty('seq');
      for (const [who, c] of [['migrator', m], ['superuser', su]] as const) {
        for (const sql of STATEMENTS) {
          let e: unknown = null;
          try {
            await c.query(sql);
          } catch (err) {
            e = err;
          }
          expect([who, sql, pgErrorOf(e).sqlstate, pgErrorOf(e).message]).toEqual([who, sql, '23001', 'APPEND_ONLY_VIOLATION']);
        }
      }
      expect(await su.query('SELECT count(*)::int AS n FROM public.ledger_record')).toEqual([{ n: 1 }]);
    }),
  );
});
