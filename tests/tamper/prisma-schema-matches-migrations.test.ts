// The Prisma schema and the migrations agree (Step 0c, 2.4b of the plan): a database the
// runner built from the migrations alone, compared with prisma/schema by
// `prisma migrate diff`, needs no change. 0c2's job runs the same comparison.
//
// The datasource URL carries the scratch database's migrator password into the schema
// engine's argv: accepted for a throwaway test cluster only (OD-94: Prisma never applies
// a migration, and never sees a production credential).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { runRecord, type TestDatabase } from '../helpers/db/harness.ts';
import { runDbCli } from '../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import type { Binding } from '../../packages/db/src/roles.ts';

jest.setTimeout(180_000);

function migrateDiff(schemaDir: string, db: TestDatabase, password: string): { status: number | null; out: string } {
  const run = runRecord();
  const dir = mkdtempSync(join(tmpdir(), 'granivan-prisma-diff-'));
  const config = join(dir, 'prisma.config.ts');
  const url = `postgresql://migrator_${db.binding}:${encodeURIComponent(password)}@${run.host}:${run.port}/${db.name}`;
  writeFileSync(config, `export default { schema: ${JSON.stringify(schemaDir)}, datasource: { url: ${JSON.stringify(url)} } };\n`, { mode: 0o600 });
  const r = spawnSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-config-datasource', '--to-schema', schemaDir, '--script', '--exit-code', '--config', config],
    {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env['PATH'] ?? '',
        HOME: dir,
        CHECKPOINT_DISABLE: '1',
        PRISMA_HIDE_UPDATE_MESSAGE: '1',
        PRISMA_SCHEMA_ENGINE_BINARY: process.env['PRISMA_SCHEMA_ENGINE_BINARY'] ?? '',
      },
      timeout: 120_000,
    },
  );
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const DEFAULT_LINE = '@default(dbgenerated("clock_timestamp()")) @map("created_at")';

test.each(['paper', 'live'] as Binding[])('%s: the database built by the runner matches prisma/schema; a missing default is found', async (binding) => {
  expect(process.env['PRISMA_SCHEMA_ENGINE_BINARY']).toBeTruthy();
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase(
      binding,
      async (db) => {
        const cli = t.dbCli();
        const migrate = runDbCli('migrate.ts', [
          '--binding', binding, ...(binding === 'live' ? ['--i-am-applying-a-promoted-manifest'] : []), ...cli.migrateArgs, '--database', db.name,
        ]);
        expect(migrate.status).toBe(0);
        const password = readFileSync(join(cli.secretsDir, `db-migrator-${binding}`), 'utf8');
        const same = migrateDiff(join(REPO_ROOT, 'prisma/schema'), db, password);
        expect([same.status, same.out]).toEqual([0, expect.stringContaining('-- This is an empty migration.')]);

        const planted = join(mkdtempSync(join(tmpdir(), 'granivan-schema-')), 'schema');
        cpSync(join(REPO_ROOT, 'prisma/schema'), planted, { recursive: true });
        const account = join(planted, 'account.prisma');
        const text = readFileSync(account, 'utf8');
        expect(text).toContain(DEFAULT_LINE);
        writeFileSync(account, text.replace(DEFAULT_LINE, '@map("created_at")'));
        const differs = migrateDiff(planted, db, password);
        expect([differs.status, differs.out]).toEqual([2, expect.stringContaining('DROP DEFAULT')]);
      },
      { empty: true },
    );
  });
});
