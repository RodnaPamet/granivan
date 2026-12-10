// OD-94: migrations reach a granivan database only through scripts/db/migrate.ts. No
// script or workflow runs prisma migrate deploy|dev|reset|resolve or prisma db
// push|execute, and the runner is imported only by the migrate command, the harness and
// tamper tests; no process migrates on start.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { driverSeamProblems, prismaMigrateProblems } from './lib/prisma-tooling.ts';

test('no package script, workflow or action applies a migration with Prisma', () => {
  const files = repoFiles().filter((f) => /(^|\/)package\.json$|^\.github\/.*\.ya?ml$/.test(f));
  expect(files.flatMap((f) => prismaMigrateProblems(f, readRepoFile(f)))).toEqual([]);
});

test.each(['"deploy": "prisma migrate deploy"', 'run: npx prisma db push --accept-data-loss', 'prisma migrate dev --name x', 'prisma db execute --file x.sql'])(
  'a planted %j fails',
  (text) => {
    expect(prismaMigrateProblems('package.json', text)).toHaveLength(1);
  },
);

test('migrate diff, for drafting and the drift check, is allowed', () => {
  expect(prismaMigrateProblems('x', 'prisma migrate diff --from-config-datasource --to-schema prisma/schema')).toEqual([]);
});

test('the runner is imported by the migrate command, the harness and tamper tests only', () => {
  const imp = "import { applyMigrations } from '../../packages/db/src/migrate/runner.ts';";
  expect(driverSeamProblems('services/worker/src/start.ts', "import { applyMigrations } from '../../../packages/db/src/migrate/runner.ts';")).toHaveLength(1);
  expect(driverSeamProblems('tests/db/x.test.ts', imp)).toHaveLength(1);
  expect(driverSeamProblems('tests/tamper/x.test.ts', imp)).toEqual([]);
  expect(driverSeamProblems('packages/ledger/tests/tamper/x.test.ts', "import { applyMigrations } from '../../../db/src/migrate/runner.ts';")).toEqual([]);
});
