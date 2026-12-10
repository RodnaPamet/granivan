// Step 0c2, item 1, on real Postgres: a database built from the migrations alone matches
// the Prisma schema, and a schema change with no migration, or a database object no
// migration made, is drift. Both bindings; the check reads as its own ephemeral role.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BINDINGS } from '../../../packages/db/src/roles.ts';
import { REPO_ROOT } from '../../helpers/repo-files.ts';
import { runDbCli } from '../../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../../helpers/db/tamper.ts';
import { checkArgs, withMigratedScratch } from './migrated-scratch.ts';

jest.setTimeout(240_000);

const drift = (args: string[]) => runDbCli('check-schema-drift.ts', args);

function schemaWith(change: (account: string) => string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'granivan-schema-')), 'schema');
  cpSync(join(REPO_ROOT, 'prisma/schema'), dir, { recursive: true });
  const file = join(dir, 'account.prisma');
  writeFileSync(file, change(readFileSync(file, 'utf8')));
  return dir;
}

describe.each(BINDINGS)('%s', (binding) => {
  test('the migrations match the schema; a schema change with no migration, and a database-only index, are drift', async () => {
    let seen = '';
    await withSuperuserForTamperTest(async (t) => {
      await withMigratedScratch(t, binding, async (db) => {
        const clean = drift(checkArgs(t, db));
        seen += clean.stdout;
        expect([clean.status, clean.stdout]).toEqual([0, expect.stringContaining('prisma migrate diff: empty')]);

        const planted = schemaWith((s) => s.replace('  binding             String\n', '  binding             String\n  nickname            String?\n'));
        const noMigration = drift([...checkArgs(t, db), '--schema', planted]);
        seen += noMigration.stdout;
        expect(noMigration.status).toBe(1);
        expect(noMigration.stdout).toMatch(/MIGRATION_SCHEMA_DRIFT[\s\S]*nickname/);

        const m = await t.migrator(binding, db);
        await m.query('CREATE INDEX planted_sql_only ON account (created_at)');
        const sqlOnly = drift(checkArgs(t, db));
        seen += sqlOnly.stdout;
        expect(sqlOnly.status).toBe(1);
        expect(sqlOnly.stdout).toMatch(/MIGRATION_SCHEMA_DRIFT[\s\S]*planted_sql_only/);
        expect(sqlOnly.stdout).not.toContain(':'.concat('//'));
      });
      const roles = [...seen.matchAll(/role=(granivan_check_[0-9a-f]{12})/g)].map((x) => x[1]);
      expect(roles).toHaveLength(3);
      expect(await t.superuser.query('SELECT rolname FROM pg_roles WHERE rolname = ANY($1)', [roles])).toEqual([]);
    });
  });
});
