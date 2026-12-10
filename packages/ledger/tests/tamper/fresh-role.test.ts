// Spec 3.3 (Step 0d item 1): a fresh role with CONNECT and schema USAGE only (no grant of
// its own, so PUBLIC's would be all it has) is refused both write functions with 42501.
// The role is dropped in finally.
import { randomBytes } from 'node:crypto';
import { pgErrorOf } from '@granivan/db';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { quoteIdent } from '../../../../scripts/db/lib/sql.ts';

jest.setTimeout(60_000);

test('a fresh role is refused ledger_append and ledger_status_write (42501)', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const role = `granivan_fresh_${randomBytes(4).toString('hex')}`;
      const password = randomBytes(18).toString('base64url');
      const su = await t.superuserOn(db);
      await su.query(`CREATE ROLE ${quoteIdent(role)} LOGIN PASSWORD '${password}'`);
      try {
        await su.query(`GRANT CONNECT ON DATABASE ${quoteIdent(db.name)} TO ${quoteIdent(role)}`);
        await su.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdent(role)}`);
        const c = await t.connectWithPassword(role, password, db);
        const states: (string | null)[] = [];
        for (const sql of [
          "SELECT * FROM public.ledger_append('system', 'ledger-synthetic', 1, '{}', '[]', gen_random_uuid()::text, 1000)",
          "SELECT public.ledger_status_write('system', 't-fresh', 'SEEN', NULL, NULL, NULL)",
        ]) {
          try {
            await c.query(sql);
            states.push(null);
          } catch (err) {
            states.push(pgErrorOf(err).sqlstate);
          }
        }
        await c.close();
        expect(states).toEqual(['42501', '42501']);
      } finally {
        await su.query(`REVOKE ALL ON SCHEMA public FROM ${quoteIdent(role)}`).catch(() => undefined);
        await su.query(`REVOKE ALL ON DATABASE ${quoteIdent(db.name)} FROM ${quoteIdent(role)}`).catch(() => undefined);
        await su.query(`DROP ROLE IF EXISTS ${quoteIdent(role)}`);
      }
    }),
  );
});
