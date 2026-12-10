// OD-94: the runner applies each file once, in one transaction, recorded in
// granivan_migration; it refuses a missing, edited or out-of-order file before applying
// anything; a failing file rolls back and leaves no row. The binding migration refuses
// a role that is not a migrator, and a database whose name names the other binding.
import { join } from 'node:path';
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { applyMigrations } from '../../packages/db/src/migrate/runner.ts';
import { quoteIdent } from '../../scripts/db/lib/sql.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { asQueryable } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

const REAL = listMigrations(join(REPO_ROOT, 'prisma/migrations'));
const file = (name: string, sql: string) => ({ name, sha256: 'e'.repeat(64), sql });

test('re-running applies nothing; missing, edited and out-of-order files are refused; a failing file leaves no row', async () => {
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      const m = asQueryable(await t.migrator('paper', db));
      const again = await applyMigrations(m, REAL);
      expect([again.applied, again.alreadyApplied]).toEqual([[], REAL.length]);
      const [first, ...rest] = REAL;
      expect((await refusalOf(applyMigrations(m, rest))).message).toMatch(/^MIGRATION_MISSING/);
      expect((await refusalOf(applyMigrations(m, [{ ...(first as (typeof REAL)[number]), sha256: '0'.repeat(64) }, ...rest]))).message).toMatch(
        /^MIGRATION_EDITED/,
      );
      expect((await refusalOf(applyMigrations(m, [file('20200101000000_early', 'SELECT 1'), ...REAL]))).message).toMatch(
        /^MIGRATION_OUT_OF_ORDER/,
      );
      const failing = await refusalOf(
        applyMigrations(m, [...REAL, file('99991231235958_creates_then_fails', 'CREATE TABLE half_done (id int); SELECT 1/0;')]),
      );
      expect(failing.message).toMatch(/^MIGRATION_FAILED: 99991231235958_creates_then_fails: 22012/);
      const rows = await m.query("SELECT name FROM granivan_migration WHERE name LIKE '9999%'");
      expect(rows.rows).toEqual([]);
      expect((await m.query("SELECT to_regclass('public.half_done') AS t")).rows).toEqual([{ t: null }]);
    });
  });
});

test('the migrations refuse the superuser, and a migrator on a database named for the other binding', async () => {
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      const su = asQueryable(await t.superuserOn(db));
      const r = await refusalOf(applyMigrations(su, REAL));
      expect(r.message).toMatch(/^MIGRATION_FAILED: 20261210180200_database_binding: P0001 DATABASE_BINDING_UNKNOWN/);
    }, { empty: true });
    const name = `granivan_test_c_${'0123456789ab'.replace(/./g, () => Math.floor(Math.random() * 16).toString(16))}_live`;
    try {
      await t.superuser.query(`CREATE DATABASE ${quoteIdent(name)} OWNER migrator_paper`);
      const m = asQueryable(await t.migrator('paper', { name, binding: 'paper' }));
      const r = await refusalOf(applyMigrations(m, REAL));
      expect(r.message).toMatch(/DATABASE_BINDING_UNKNOWN/);
    } finally {
      await t.superuser.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
    }
  });
});
