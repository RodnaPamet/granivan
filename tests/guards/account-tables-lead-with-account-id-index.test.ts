// Step 0c2, item 3 (G37, D1): every table that carries account_id has an index, unique or
// key led by account_id, because every query on it filters by account. The exemption
// list starts empty; an entry needs a reason, and a stale entry fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { countModelLines, parseSchemaModels, repoSchemaModels } from '../helpers/prisma-schema-models.ts';
import { exemptionProblems, unexempted, type Exemptions } from '../helpers/exemptions.ts';
import { accountIndexOffenders, accountModels } from './lib/schema-indexes.ts';

/** Model name to the reason it may lack the index. Empty. */
export const ACCOUNT_INDEX_EXEMPTIONS: Exemptions = {};

const planted = (name: string) => parseSchemaModels(readFileSync(join(REPO_ROOT, 'tests/fixtures/prisma-schema', name), 'utf8'), name);

test('the repository: the parser reads every model, and every account table leads with account_id', () => {
  const files = repoFiles().filter((f) => /^prisma\/schema\/[^/]+\.prisma$/.test(f));
  const models = repoSchemaModels();
  expect(models.length).toBe(files.reduce((n, f) => n + countModelLines(readRepoFile(f)), 0));
  expect(accountModels(models).map((m) => m.name).sort()).toEqual(['Account', 'ExecutorOwnerCommand', 'ExecutorTicketRefusal', 'ExitIntent', 'ExitIntentEvent', 'LadderState', 'OrderExecution', 'OrderFill', 'OrderJournal', 'OrderJournalEvent', 'OwnerCommand', 'ReconciledState', 'ReconcilerFinding', 'Reconciliation', 'RecorderSeal', 'Ticket', 'TicketNonce', 'TradingTrigger', 'ValidatorAccountLock', 'Verdict']);
  const offenders = accountIndexOffenders(models);
  expect(unexempted(offenders, ACCOUNT_INDEX_EXEMPTIONS)).toEqual([]);
  expect(exemptionProblems('account-index', ACCOUNT_INDEX_EXEMPTIONS, offenders, models.map((m) => m.name))).toEqual([]);
});

test('a planted account table whose only index puts account_id second fails', () => {
  expect(accountIndexOffenders(planted('account-index-missing.prisma'))).toEqual(['Order']);
});

test('a stale exemption, an unknown one and one without a reason fail', () => {
  const models = planted('foreign-key-indexed.prisma');
  const known = models.map((m) => m.name);
  const offenders = accountIndexOffenders(models);
  expect(offenders).toEqual([]);
  expect(exemptionProblems('account-index', { Order: 'reads go through the fill table, by account' }, offenders, known)).toEqual([
    'account-index: EXEMPTION_STALE Order no longer matches an offender; remove it',
  ]);
  expect(exemptionProblems('account-index', { Nope: 'a reason that is long enough here' }, offenders, known)[0]).toMatch(/EXEMPTION_UNKNOWN Nope/);
  const missing = planted('account-index-missing.prisma');
  expect(exemptionProblems('account-index', { Order: 'TODO' }, accountIndexOffenders(missing), missing.map((m) => m.name))).toEqual([
    'account-index: EXEMPTION_REASON_INVALID Order needs a written reason of at least 25 characters',
  ]);
});
