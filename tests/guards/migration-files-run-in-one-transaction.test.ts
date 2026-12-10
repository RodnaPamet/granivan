// OD-94, Step 0c2 item 1: granivan's runner applies each migration file in one
// transaction and records it only when it commits. A file that commits on its own, or
// runs a statement PostgreSQL cannot run in a transaction, defeats that: it can fail
// half-applied and leave no history row. Refused here, before it reaches a database.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { transactionProblems, type MigrationText } from './lib/migration-statements.ts';

const fixture = (name: string): MigrationText => ({ name, sql: readFileSync(join(REPO_ROOT, 'tests/fixtures/migration-statements', name), 'utf8') });

test('the repository: no migration controls its transaction', () => {
  const files = repoFiles()
    .filter((f) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(f))
    .map((f) => ({ name: f, sql: readRepoFile(f) }));
  expect(files.length).toBeGreaterThan(0);
  expect(transactionProblems(files)).toEqual([]);
});

test.each([
  ['commits-midway.sql', /commits-midway.sql:2: MIGRATION_TRANSACTION_CONTROL COMMIT/],
  ['commit-in-do.sql', /MIGRATION_TRANSACTION_CONTROL COMMIT/],
  ['index-concurrently.sql', /MIGRATION_NOT_TRANSACTIONAL CREATE INDEX CONCURRENTLY/],
])('a planted %s fails', (name, message) => {
  expect(transactionProblems([fixture(name)])).toEqual([expect.stringMatching(message)]);
});

test('COMMIT in a comment or a string, and BEGIN/END of PL/pgSQL blocks, are not refused', () => {
  expect(transactionProblems([fixture('transactional.sql')])).toEqual([]);
});
