// G37, Step 0c item 4: every Prisma model carries one @scope tag, and a table that
// belongs to an account carries account_id with a relation to Account.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { parseSchemaModels, repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { accountScopeProblems } from './lib/account-scope.ts';

const planted = (name: string) =>
  parseSchemaModels(readFileSync(join(REPO_ROOT, 'tests/fixtures/prisma-schema', name), 'utf8'), name);

test('the repository schema passes, and reads the 0c, 0d, 0f, 1c, 1d, 1e, 1e2, 1f, 1g and 1g2 models', () => {
  const models = repoSchemaModels();
  expect(models.map((m) => m.name).sort()).toEqual([
    'Account', 'DatabaseBinding', 'ExecutorOwnerCommand', 'ExecutorTicketRefusal', 'ExitIntent', 'ExitIntentEvent', 'GranivanMigration', 'JobIdempotency', 'LadderState', 'LedgerRecord', 'LedgerStatus', 'OrderExecution', 'OrderFill', 'OrderJournal', 'OrderJournalEvent',
    'OwnerCommand', 'ReconciledState', 'ReconcilerFinding', 'Reconciliation', 'RecorderSeal', 'RestoreEpoch', 'SenderLease', 'Ticket', 'TicketNonce',
    'TradingTrigger', 'ValidatorAccountLock', 'VendorBlob', 'VendorBlobIbkr', 'Verdict', 'WorkerHeartbeat',
  ]);
  expect(accountScopeProblems(models)).toEqual([]);
});

test.each([
  ['account-scope-missing.prisma', /needs a required String account_id/],
  ['account-scope-untagged.prisma', /has no @scope tag/],
  ['account-scope-two-tags.prisma', /more than one @scope tag/],
  ['chain-scope-missing.prisma', /@scope chain needs a required String chain_id/],
])('a planted %s fails', (file, message) => {
  const problems = accountScopeProblems(planted(file));
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(message);
});

test('a planted account-scoped table with account_id passes', () => {
  expect(accountScopeProblems(planted('account-scope-ok.prisma'))).toEqual([]);
});
