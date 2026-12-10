// Step 0c, item 8: tests connect as the role under test. A superuser or migrator
// connection is made only through withSuperuserForTamperTest, called from a tamper
// directory; the privileged record is read only by the harness setup, teardown and that
// helper. Each planted file turns the guard red.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { inScope, privilegedDbProblems } from './lib/privileged-db.ts';

const planted = (name: string) => readFileSync(join(REPO_ROOT, 'tests/fixtures/privileged-db', name), 'utf8');

test('the repository: every test file, helper and setup file is clean', () => {
  const files = repoFiles().filter(inScope);
  expect(files).toEqual(expect.arrayContaining(['tests/helpers/db/tamper.ts', 'tests/setup/db-global-setup.ts', 'tests/db/role-grants.test.ts']));
  expect(files.flatMap((f) => privilegedDbProblems(f, readRepoFile(f)))).toEqual([]);
});

test.each([
  ['imports-tamper.txt', 'tests/db/x.test.ts', /imports tests\/helpers\/db\/tamper.ts outside a tamper directory/],
  ['imports-privileged.txt', 'tests/tamper/sub/x.test.ts', /imports tests\/helpers\/db\/privileged.ts/],
  ['reads-superuser-env.txt', 'tests/db/x.test.ts', /names GRANIVAN_TEST_PG_SUPERUSER_FILE/],
  ['names-migrator-secret.txt', 'tests/db/x.test.ts', /names db-migrator-/],
  ['opens-client.txt', 'tests/db/x.test.ts', /opens a database connection \(new pg.Client\)/],
  ['computed-env.txt', 'tests/db/x.test.ts', /reads process.env with a computed key/],
  ['spawns-psql.txt', 'tests/db/x.test.ts', /runs psql outside/],
  ['names-privileged-record.txt', 'tests/db/x.test.ts', /names privileged.json/],
  ['tamper-second-export.txt', 'tests/helpers/db/tamper.ts', /tamper.ts exports withMigratorForTamperTest/],
])('planted %s at %s fails', (name, at, message) => {
  const problems = privilegedDbProblems(at, planted(name));
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(message);
});

test('the tamper import is allowed under a tamper directory', () => {
  expect(privilegedDbProblems('tests/tamper/x.test.ts', planted('imports-tamper.txt'))).toEqual([]);
  expect(privilegedDbProblems('packages/ledger/tests/tamper/x.test.ts', planted('imports-tamper.txt').replace('../helpers', '../../../../tests/helpers'))).toEqual([]);
});
