// G37, D1 and the repository conventions of Step 0c: a repository has no delete path,
// and every query on an account-scoped model filters by account_id.
// AccountRepository.listVisible is the one read without a filter: account defines the
// scope, and it lists the accounts a role may see (packages/db/src/repositories/account.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { repositoryProblems } from './lib/prisma-tooling.ts';

const scoped = repoSchemaModels().filter((m) => m.docTags.some((t) => /^@scope account(-or-binding)?$/.test(t)));
const delegates = scoped.map((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1));
const tables = scoped.map((m) => m.tableName);
const planted = (name: string) => readFileSync(join(REPO_ROOT, 'tests/fixtures/repositories-planted', name), 'utf8');

test('the account-scoped models are read from the schema', () => {
  expect(delegates).toEqual(['orderJournal', 'orderJournalEvent', 'executorTicketRefusal', 'exitIntent', 'exitIntentEvent', 'ownerCommand', 'reconciledState', 'orderExecution', 'orderFill', 'reconciliation', 'reconcilerFinding', 'recorderSeal', 'tradingTrigger', 'ladderState', 'executorOwnerCommand', 'verdict', 'ticket', 'ticketNonce', 'validatorAccountLock']);
});

test('the repository\'s repositories', () => {
  const files = repoFiles().filter((f) => f.startsWith('packages/db/src/repositories/') && f.endsWith('.ts') && !f.endsWith('.test.ts'));
  expect(files.length).toBeGreaterThan(0);
  expect(files.flatMap((f) => repositoryProblems(f, readRepoFile(f), delegates, tables))).toEqual([]);
});

test.each([
  ['deletes.ts.txt', /a delete path/],
  ['no-account-filter.ts.txt', /ownerCommand.findMany without where.accountId/],
  ['raw-delete.ts.txt', /raw SQL that deletes/],
])('a planted %s fails', (name, message) => {
  const problems = repositoryProblems(name, planted(name), delegates, tables);
  expect(problems).toEqual([expect.stringMatching(message)]);
});

test('a planted repository that filters by account passes', () => {
  expect(repositoryProblems('filtered.ts.txt', planted('filtered.ts.txt'), delegates, tables)).toEqual([]);
});
