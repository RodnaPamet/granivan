// Step 0c2, item 3: no findMany without take, in any non-test source under apps/,
// services/, packages/ or scripts/ (Prisma is called only from packages/db's
// repositories; the wider population keeps working if that slips). The exemption list
// starts empty; an entry is keyed path::declaration::delegate, and a stale entry fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { exemptionProblems, unexempted, type Exemptions } from '../helpers/exemptions.ts';
import { findManyCalls, inFindManyScope } from './lib/find-many.ts';

/** path::declaration::delegate to the reason it may read without a bound. Empty. */
export const FIND_MANY_EXEMPTIONS: Exemptions = {};

const planted = (name: string) => readFileSync(join(REPO_ROOT, 'tests/fixtures/find-many', name), 'utf8');

test('the repository: every findMany is bounded by take', () => {
  const files = repoFiles().filter(inFindManyScope);
  expect(files.length).toBeGreaterThan(10);
  const calls = files.flatMap((f) => findManyCalls(f, readRepoFile(f)));
  expect(calls.length).toBeGreaterThan(0); // AccountRepository.listVisible
  const offenders = calls.filter((c) => c.verdict !== 'bounded').map((c) => c.key);
  expect(unexempted(offenders, FIND_MANY_EXEMPTIONS)).toEqual([]);
  expect(exemptionProblems('find-many', FIND_MANY_EXEMPTIONS, offenders, calls.map((c) => c.key))).toEqual([]);
});

test('planted findMany calls without take fail, each with its reason', () => {
  expect(findManyCalls('x.ts', planted('unbounded.ts.txt')).map((c) => [c.key, c.verdict])).toEqual([
    ['x.ts::all::tx.ownerCommand', 'NO_TAKE'],
    ['x.ts::none::tx.account', 'NO_ARGUMENT'],
    ['x.ts::spread::tx.account', 'NO_TAKE'],
    ['x.ts::passed::tx.account', 'NOT_AN_OBJECT_LITERAL'],
    ['x.ts::undef::tx.account', 'NO_TAKE'],
  ]);
});

test('bounded calls pass, and a stale exemption fails', () => {
  const calls = findManyCalls('y.ts', planted('bounded.ts.txt'));
  expect(calls.map((c) => c.verdict)).toEqual(['bounded', 'bounded']);
  expect(exemptionProblems('find-many', { 'y.ts::page::tx.account': 'paged by its caller, always with take' }, [], calls.map((c) => c.key))).toEqual([
    'find-many: EXEMPTION_STALE y.ts::page::tx.account no longer matches an offender; remove it',
  ]);
});

test('tests and generated files are outside the scan', () => {
  expect(inFindManyScope('packages/db/src/repositories/account.ts')).toBe(true);
  expect(inFindManyScope('packages/db/src/client-options.test.ts')).toBe(false);
  expect(inFindManyScope('packages/db/src/generated/prisma/client.ts')).toBe(false);
  expect(inFindManyScope('tests/db/account-seam.test.ts')).toBe(false);
});
