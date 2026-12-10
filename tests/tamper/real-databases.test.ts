// The CI steps that migrate granivan_paper and granivan_live ran (section 3.5 of the
// Step 0c plan): each holds its binding row and exactly the repository's migrations.
import { join } from 'node:path';
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { realDatabase } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(30_000);

test.each(BINDINGS)('granivan_%s carries its binding and the repository\'s migrations in order', async (binding) => {
  const files = listMigrations(join(REPO_ROOT, 'prisma/migrations'));
  await withSuperuserForTamperTest(async (t) => {
    const m = await t.migrator(binding, realDatabase(binding));
    expect(await m.query('SELECT binding FROM database_binding')).toEqual([{ binding: binding.toUpperCase() }]);
    expect(await m.query('SELECT name, sha256 FROM granivan_migration ORDER BY name')).toEqual(
      files.map((f) => ({ name: f.name, sha256: f.sha256 })),
    );
  });
});
