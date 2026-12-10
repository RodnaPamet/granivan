// Step 0c2, item 1 (OD-94), on real Postgres: the history check finds a recorded row
// whose file is gone, a recorded file that was edited, a row the migrator did not write,
// and a file a stopped run left without a row; a migration file that fails stops the
// migrate command and records no row. Both bindings.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BINDINGS } from '../../../packages/db/src/roles.ts';
import { runDbCli } from '../../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../../helpers/db/tamper.ts';
import { checkArgs, migrateArgs, treeWithMigrations, withMigratedScratch } from './migrated-scratch.ts';

jest.setTimeout(180_000);

const history = (args: string[], tree?: string) => runDbCli('check-migration-history.ts', args, {}, tree);
const roleNames = (stdout: string): string[] => [...stdout.matchAll(/role=(granivan_check_[0-9a-f]{12})/g)].map((m) => m[1] as string);

describe.each(BINDINGS)('%s', (binding) => {
  test('a clean history passes; a recorded row whose file is gone, and one the migrator did not write, fail', async () => {
    const roles: string[] = [];
    await withSuperuserForTamperTest(async (t) => {
      await withMigratedScratch(t, binding, async (db) => {
        const clean = history(checkArgs(t, db));
        roles.push(...roleNames(clean.stdout));
        expect([clean.status, clean.stdout]).toEqual([0, expect.stringContaining(`binding=${binding.toUpperCase()}`)]);
        const m = await t.migrator(binding, db);
        await m.query(`INSERT INTO granivan_migration (name, sha256) VALUES ('29991231235959_planted_failure', repeat('0', 64))`);
        const gone = history(checkArgs(t, db));
        roles.push(...roleNames(gone.stdout));
        expect(gone.status).toBe(1);
        expect(gone.stdout).toContain('MIGRATION_APPLIED_MISSING: 29991231235959_planted_failure');
        await m.query(`DELETE FROM granivan_migration WHERE name LIKE '2999%'`);
        const su = await t.superuserOn(db);
        await su.query(`UPDATE granivan_migration SET applied_by = current_user WHERE name = (SELECT max(name) FROM granivan_migration)`);
        const forged = history(checkArgs(t, db));
        roles.push(...roleNames(forged.stdout));
        expect([forged.status, forged.stdout]).toEqual([1, expect.stringMatching(/MIGRATION_APPLIED_BY_UNEXPECTED: \d{14}_\w+ /)]);
      });
      // The check roles these runs made are gone (another worker's may exist meanwhile).
      expect(roles).toHaveLength(3);
      expect(await t.superuser.query('SELECT rolname FROM pg_roles WHERE rolname = ANY($1)', [roles])).toEqual([]);
    });
  });

  test('a recorded migration whose file was edited fails', async () => {
    const tree = treeWithMigrations();
    const dir = join(tree, 'prisma', 'migrations', '20261210180300_account');
    writeFileSync(join(dir, 'migration.sql'), `${readFileSync(join(dir, 'migration.sql'), 'utf8')}\n-- edited after merge\n`);
    await withSuperuserForTamperTest(async (t) => {
      await withMigratedScratch(t, binding, async (db) => {
        const r = history(checkArgs(t, db), tree);
        expect(r.status).toBe(1);
        expect(r.stdout).toContain('MIGRATION_APPLIED_EDITED: 20261210180300_account');
      });
    });
  });

  test('a migration file that fails stops the run and records no row; the history then shows it pending', async () => {
    const tree = treeWithMigrations({ '99991231235959_planted_fails': 'CREATE TABLE planted_half (id int);\nSELECT 1/0;\n' });
    await withSuperuserForTamperTest(async (t) => {
      await withMigratedScratch(t, binding, async (db) => {
        const run = runDbCli('migrate.ts', migrateArgs(t, db), {}, tree);
        expect(run.status).not.toBe(0);
        expect(run.stderr).toMatch(/^MIGRATION_FAILED: 99991231235959_planted_fails: 22012/);
        const m = await t.migrator(binding, db);
        expect(await m.query(`SELECT name FROM granivan_migration WHERE name LIKE '9999%'`)).toEqual([]);
        expect(await m.query(`SELECT to_regclass('public.planted_half') AS t`)).toEqual([{ t: null }]);
        const r = history(checkArgs(t, db), tree);
        expect([r.status, r.stdout]).toEqual([1, expect.stringContaining('MIGRATION_PENDING: 99991231235959_planted_fails')]);
      });
    });
  });
});

test('a database on a cluster not marked throwaway is refused before any role is made', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const r = history(['--binding', 'paper', ...t.dbCli().args]);
    expect([r.status, r.stdout]).toEqual([2, expect.stringContaining('MIGRATION_CHECK_NOT_THROWAWAY: granivan_paper')]);
    const name = `granivan_test_c_${randomBytes(6).toString('hex')}_paper`;
    try {
      await t.superuser.query(`CREATE DATABASE ${name}`);
      const unmarked = history(['--binding', 'paper', ...t.dbCli().args, '--database', name]);
      expect([unmarked.status, unmarked.stdout]).toEqual([2, expect.stringContaining(`MIGRATION_CHECK_NOT_THROWAWAY: ${name} carries no harness run marker`)]);
    } finally {
      await t.superuser.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    }
  });
});
