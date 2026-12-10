// Step 0c, item 6: UPDATE, DELETE and TRUNCATE on an append-only table fail for every
// role, the table owner (the migrator) and the cluster superuser included, with
// APPEND_ONLY_VIOLATION (23001). TRUNCATE account CASCADE reaches owner_command and is
// refused the same way. Every case runs in a rolled-back transaction.
import { randomUUID } from 'node:crypto';
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { testDatabase, type RoleConnection } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(30_000);

const STATEMENTS = [
  `UPDATE owner_command SET body = '{}'`,
  'DELETE FROM owner_command',
  'TRUNCATE owner_command',
  `UPDATE database_binding SET binding = binding`,
  'DELETE FROM database_binding',
  'TRUNCATE database_binding',
  'TRUNCATE account CASCADE',
];

async function expectAllRefused(c: RoleConnection): Promise<void> {
  await c.query('BEGIN');
  try {
    await c.query(`INSERT INTO owner_command (command_id, body) VALUES ($1, '{"x":1}')`, [randomUUID()]);
    for (const sql of STATEMENTS) {
      await c.query('SAVEPOINT s');
      const r = await refusalOf(c.query(sql));
      await c.query('ROLLBACK TO SAVEPOINT s');
      expect([sql, r.sqlstate, r.code]).toEqual([sql, '23001', 'APPEND_ONLY_VIOLATION']);
    }
  } finally {
    await c.query('ROLLBACK');
  }
}

describe.each(BINDINGS)('%s', (binding) => {
  test('the table owner (migrator) is refused', async () => {
    await withSuperuserForTamperTest(async (t) => expectAllRefused(await t.migrator(binding)));
  });

  test('the cluster superuser is refused', async () => {
    await withSuperuserForTamperTest(async (t) => expectAllRefused(await t.superuserOn(testDatabase(binding))));
  });
});
