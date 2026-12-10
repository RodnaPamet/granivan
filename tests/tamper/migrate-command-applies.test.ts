// OD-94, OD-54: the migrate command applies every migration to an empty database of its
// binding as its migrator, reading the password from the secrets directory, and a second
// run applies nothing. Live needs the explicit flag (refused without it in
// tests/db/migrate-command.test.ts).
import { join } from 'node:path';
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { lastJsonLine, runDbCli } from '../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

test.each(BINDINGS)('%s: an empty database is migrated, then a second run applies nothing', async (binding) => {
  const names = listMigrations(join(REPO_ROOT, 'prisma/migrations')).map((f) => f.name);
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase(
      binding,
      async (db) => {
        const args = ['--binding', binding, ...(binding === 'live' ? ['--i-am-applying-a-promoted-manifest'] : []), ...t.dbCli().migrateArgs, '--database', db.name];
        const first = runDbCli('migrate.ts', args);
        expect([first.status, first.stderr]).toEqual([0, '']);
        expect(lastJsonLine<{ applied: string[] }>(first.stdout).applied).toEqual(names);
        const second = runDbCli('migrate.ts', args);
        expect(lastJsonLine<{ applied: string[]; alreadyApplied: number }>(second.stdout)).toMatchObject({ applied: [], alreadyApplied: names.length });
        const m = await t.migrator(binding, db);
        expect(await m.query('SELECT binding FROM database_binding')).toEqual([{ binding: binding.toUpperCase() }]);
      },
      { empty: true },
    );
  });
});
