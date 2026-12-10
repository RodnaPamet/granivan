// OD-54, G41: a LIVE account in the paper database, and a PAPER account in the live one,
// are refused with ACCOUNT_BINDING_MISMATCH; account_id is drawn by the database and
// never supplied or changed. No application role may insert into account, so this is
// proved as the migrator (the table owner), on the clones and on granivan_paper and
// granivan_live themselves, each case in a transaction that is rolled back.
import { realDatabase, testDatabase, type RoleConnection } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import type { Binding } from '../../packages/db/src/roles.ts';

jest.setTimeout(30_000);

async function inRolledBack<T>(c: RoleConnection, fn: () => Promise<T>): Promise<T> {
  await c.query('BEGIN');
  try {
    return await fn();
  } finally {
    await c.query('ROLLBACK');
  }
}

const CASES: { binding: Binding; other: 'PAPER' | 'LIVE'; own: 'PAPER' | 'LIVE' }[] = [
  { binding: 'paper', other: 'LIVE', own: 'PAPER' },
  { binding: 'live', other: 'PAPER', own: 'LIVE' },
];

describe.each(CASES)('$binding', ({ binding, other, own }) => {
  test.each([
    ['this worker\'s clone', testDatabase],
    ['the real database', realDatabase],
  ])('in %s, a row of the other binding is refused, insert and update', async (_label, dbOf) => {
    await withSuperuserForTamperTest(async (t) => {
      const m = await t.migrator(binding, dbOf(binding));
      const r = await inRolledBack(m, () => refusalOf(m.query(`INSERT INTO account (alias, binding) VALUES ('mismatch', $1)`, [other])));
      expect([r.sqlstate, r.code]).toEqual(['23514', 'ACCOUNT_BINDING_MISMATCH']);
      await inRolledBack(m, async () => {
        await m.query(`INSERT INTO account (alias, binding) VALUES ('own', $1)`, [own]);
        const u = await refusalOf(m.query(`UPDATE account SET binding = $1 WHERE alias = 'own'`, [other]));
        expect(u.code).toBe('ACCOUNT_BINDING_MISMATCH');
      });
      const left = await m.query(`SELECT count(*)::int AS n FROM account WHERE binding = $1`, [other]);
      expect(left).toEqual([{ n: 0 }]);
    });
  });

  test('a supplied account_id is refused; changing one is refused', async () => {
    await withSuperuserForTamperTest(async (t) => {
      const m = await t.migrator(binding);
      const supplied = await inRolledBack(m, () =>
        refusalOf(m.query(`INSERT INTO account (account_id, alias, binding) VALUES (gen_random_uuid()::text, 'x', $1)`, [own])),
      );
      expect(supplied.code).toBe('ACCOUNT_ID_NOT_GENERATED');
      await inRolledBack(m, async () => {
        await m.query(`INSERT INTO account (alias, binding) VALUES ('y', $1)`, [own]);
        const changed = await refusalOf(m.query(`UPDATE account SET account_id = gen_random_uuid()::text WHERE alias = 'y'`));
        expect(changed.code).toBe('ACCOUNT_ID_IMMUTABLE');
      });
    });
  });
});
