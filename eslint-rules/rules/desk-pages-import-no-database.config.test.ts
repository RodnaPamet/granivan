// G44 (Step 1h): the repository's ESLint config applies local/desk-pages-import-no-database
// under apps/desk/src/pages/** and nowhere else (the API and the server hold the database by
// design). desk-pages-import-no-database.test.ts proves the RULE; this proves the CONFIG,
// with the no-debugger canary so a planted path the config ignores cannot pass the "not
// fired" case by never being linted. Then the real page files git lists must be clean.
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/desk-pages-import-no-database';
const CANARY = 'no-debugger';
const PLANTED = ["import { DeskViewRepository } from '@granivan/db';", 'export function f() {', '  debugger;', '  return DeskViewRepository;', '}', ''].join('\n');

const IN_SCOPE = ['apps/desk/src/pages/planted.ts', 'apps/desk/src/pages/layout/planted.ts'];
const OUT_OF_SCOPE = ['apps/desk/src/api/planted.ts', 'apps/desk/src/planted.ts', 'apps/worker/src/planted.ts', 'services/executor/src/planted.ts'];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const real = repoFiles().filter((f) => SOURCE.test(f) && f.startsWith('apps/desk/src/pages/'));

let results: LintResult[] = [];
const fired = (r: LintResult) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${m.line}:${m.messageId ?? ''}`);

beforeAll(() => {
  results = lintWithRepoConfig(PLANTED, [...IN_SCOPE, ...OUT_OF_SCOPE], real, [RULE_ID, CANARY]);
}, 120_000);

test('every file parsed', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(IN_SCOPE)('refuses a database import at %s', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual(['1:database']);
});

test.each(OUT_OF_SCOPE)('lints %s and does not apply the rule there', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual([]);
});

test('the real page files are linted and clean of the rule', () => {
  expect(real.length).toBeGreaterThan(0);
  const onDisk = results.filter((r) => real.includes(r.filePath));
  expect(onDisk.map((r) => r.filePath).sort()).toEqual([...real].sort());
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
