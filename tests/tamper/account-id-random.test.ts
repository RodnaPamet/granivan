// G37: account_id is random, never derived from the broker account number nor a hash of
// it. The same number twice gets two different ids, neither equal to a hash of the
// number; a thousand inserts give a thousand ids.
import { createHash } from 'node:crypto';
import { ACCOUNT_ID_RE } from '../../packages/db/src/account-id.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(60_000);

test('the same broker number gets a different, random id each time', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const m = await t.migrator('paper');
    await m.query('BEGIN');
    try {
      const insert = async () =>
        (await m.query<{ account_id: string }>(
          `INSERT INTO account (alias, broker_account_number, binding) VALUES ('same', 'TESTSAME01', 'PAPER') RETURNING account_id`,
        ))[0]?.account_id ?? '';
      const first = await insert();
      await m.query(`DELETE FROM account WHERE alias = 'same'`);
      const second = await insert();
      expect(first).not.toBe(second);
      const derived = new Set(
        ['TESTSAME01', 'testsame01'].flatMap((n) => [
          createHash('sha256').update(n).digest('hex'),
          createHash('sha256').update(n).digest('base64'),
          createHash('md5').update(n).digest('hex'),
        ]),
      );
      for (const id of [first, second]) {
        expect(id).toMatch(ACCOUNT_ID_RE);
        expect(derived.has(id) || derived.has(id.replaceAll('-', '')) || id.includes('testsame01')).toBe(false);
      }
      await m.query(`DELETE FROM account WHERE alias = 'same'`);
      const many = await m.query<{ n: number; d: number }>(
        `WITH ins AS (INSERT INTO account (alias, binding) SELECT 'bulk-' || g, 'PAPER' FROM generate_series(1, 1000) g RETURNING account_id)
         SELECT count(*)::int AS n, count(DISTINCT account_id)::int AS d FROM ins`,
      );
      expect(many).toEqual([{ n: 1000, d: 1000 }]);
    } finally {
      await m.query('ROLLBACK');
    }
  });
});
