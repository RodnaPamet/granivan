// The repository's ESLint config applies local/no-bare-error to services/** and apps/**
// source files, test files excepted, and nowhere else. no-bare-error.test.ts proves the
// RULE; this proves the CONFIG, with the no-debugger canary so a planted path the config
// ignores cannot pass the "not fired" case by never being linted. Then the real files git
// lists in scope must be clean of the rule.
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/no-bare-error';
const CANARY = 'no-debugger';
const PLANTED = ["export function f(x) {", '  debugger;', "  if (x) throw new Error('bare');", '  return x;', '}', ''].join('\n');

const IN_SCOPE = ['services/executor/src/planted.ts', 'services/validator-review/src/planted.ts', 'services/notifier/src/planted.ts', 'apps/worker/src/planted.ts', 'apps/desk/src/nested/planted.ts'];
const OUT_OF_SCOPE = ['packages/runtime/src/planted.ts', 'scripts/ci/planted.ts', 'apps/worker/src/planted.test.ts', 'services/executor/tests/planted.test.ts'];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const inScope = (f: string) => SOURCE.test(f) && /^(services\/|apps\/[^/]+\/src\/)/.test(f) && !/\.test\.[cm]?[jt]sx?$/.test(f);
const real = repoFiles().filter(inScope);

let results: LintResult[] = [];
const fired = (r: LintResult) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.messageId);

beforeAll(() => {
  results = lintWithRepoConfig(PLANTED, [...IN_SCOPE, ...OUT_OF_SCOPE], real, [RULE_ID, CANARY]);
}, 120_000);

test('every file parsed', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(IN_SCOPE)('refuses the planted bare Error at %s', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual(['builtin']);
});

test.each(OUT_OF_SCOPE)('lints %s and does not apply the rule there', (p) => {
  const r = resultFor(results, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toEqual([]);
});

test('the real files in scope are linted and clean of the rule', () => {
  expect(real.length).toBeGreaterThan(5);
  const onDisk = results.filter((r) => real.includes(r.filePath));
  expect(onDisk.map((r) => r.filePath).sort()).toEqual([...real].sort());
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
