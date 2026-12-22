// Step 0c2, item 3: every foreign key's columns lead an index, unique or key, or follow
// account_id in one. An unindexed foreign key makes every delete or key update of the
// parent scan the child. The exemption list starts empty; a stale entry fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { parseSchemaModels, repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { exemptionProblems, unexempted, type Exemptions } from '../helpers/exemptions.ts';
import { foreignKeyIndexOffenders, foreignKeys } from './lib/schema-indexes.ts';

/** Model.relationField to the reason its foreign key may be unindexed. Empty. */
export const FOREIGN_KEY_INDEX_EXEMPTIONS: Exemptions = {};

const planted = (name: string) => parseSchemaModels(readFileSync(join(REPO_ROOT, 'tests/fixtures/prisma-schema', name), 'utf8'), name);

test('the repository: every foreign key is indexed', () => {
  const models = repoSchemaModels();
  const fks = foreignKeys(models);
  expect(fks.map((f) => f.key)).toEqual([
    'OrderJournal.account',
    'OrderJournal.ticket',
    'OrderJournalEvent.account',
    'OrderJournalEvent.order',
    'ExecutorTicketRefusal.ticket',
    'ExecutorTicketRefusal.account',
    'ExitIntent.account',
    'ExitIntentEvent.account',
    'ExitIntentEvent.intent',
    'ExitIntentEvent.order',
    'OwnerCommand.account',
    'ReconciledState.account',
    'OrderExecution.account',
    'OrderFill.account',
    'OrderFill.order',
    'Reconciliation.account',
    'ReconcilerFinding.account',
    'ReconcilerFinding.explains',
    'RecorderSeal.account',
    'TradingTrigger.account',
    'LadderState.account',
    'ExecutorOwnerCommand.account',
    'Verdict.account',
    'Ticket.account',
    'Ticket.verdict',
    'TicketNonce.account',
    'TicketNonce.ticket',
    'ValidatorAccountLock.account',
  ]);
  const offenders = foreignKeyIndexOffenders(models);
  expect(unexempted(offenders, FOREIGN_KEY_INDEX_EXEMPTIONS)).toEqual([]);
  expect(exemptionProblems('foreign-key-index', FOREIGN_KEY_INDEX_EXEMPTIONS, offenders, fks.map((f) => f.key))).toEqual([]);
});

test('a planted foreign key with no index on its column fails', () => {
  expect(foreignKeyIndexOffenders(planted('foreign-key-unindexed.prisma'))).toEqual(['Fill.order']);
});

test('the same key indexed second after account_id passes', () => {
  expect(foreignKeyIndexOffenders(planted('foreign-key-indexed.prisma'))).toEqual([]);
});

test('an exemption for a key that is indexed is stale', () => {
  const models = planted('foreign-key-indexed.prisma');
  expect(exemptionProblems('foreign-key-index', { 'Fill.order': 'fills are never deleted, so no scan' }, [], foreignKeys(models).map((f) => f.key))).toEqual([
    'foreign-key-index: EXEMPTION_STALE Fill.order no longer matches an offender; remove it',
  ]);
});
