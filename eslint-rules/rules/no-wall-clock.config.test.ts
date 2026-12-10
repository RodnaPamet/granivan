// The repository's ESLint config applies local/no-wall-clock (G3) to every file it
// lints, and allows exactly packages/core/src/clock.ts.
//
// no-wall-clock.test.ts proves the RULE. This proves the CONFIG: a planted clock read is
// linted with eslint.config.mjs at paths across the repository and in every source
// extension, and must fire; the real clock.ts, which does read the clock, must not;
// and every real source file git lists must be clean. A canary (no-debugger) shows each
// planted file was linted at all.
import { execFileSync } from 'node:child_process';
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { REPO_ROOT, readRepoFile, repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/no-wall-clock';
const CANARY = 'no-debugger';
const PLANTED = 'debugger;\nexport const t = Date.now();\n';
const CLOCK = 'packages/core/src/clock.ts';

const IN_SCOPE = [
  'packages/core/src/planted-clock.ts',
  'packages/core/src/planted-clock.mjs',
  'services/executor/src/planted-clock.ts',
  'apps/desk/src/planted-clock.tsx',
  'apps/worker/src/planted-clock.cts',
  'scripts/ci/planted-clock.ts',
  'tests/guards/planted-clock.test.ts',
  'eslint-rules/rules/planted-clock.js',
];

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const sourceFiles = repoFiles().filter((f) => SOURCE.test(f));

let results: LintResult[] = [];
beforeAll(() => {
  results = lintWithRepoConfig(PLANTED, IN_SCOPE, sourceFiles, [RULE_ID, CANARY]);
}, 300_000);

const fired = (r: LintResult): (string | null)[] => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.messageId);

test('every file parsed, so no verdict below is vacuous', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(IN_SCOPE)('refuses a planted Date.now() at %s', (filePath) => {
  const result = resultFor(results, filePath);
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual(['member']);
});

test('the one allowed file reads the clock and is not reported', () => {
  expect(readRepoFile(CLOCK)).toMatch(/Date\.now\(\)/);
  expect(fired(resultFor(results, CLOCK))).toEqual([]);
});

test('the allow list names exactly packages/core/src/clock.ts', () => {
  const program = `
    const { ESLint } = require('eslint');
    new ESLint({ cwd: process.cwd() }).calculateConfigForFile('scripts/ci/ci-wall-time.ts')
      .then((c) => process.stdout.write(JSON.stringify(c.rules['${RULE_ID}'])));
  `;
  const rule = JSON.parse(execFileSync(process.execPath, ['-e', program], { cwd: REPO_ROOT, encoding: 'utf8' })) as unknown[];
  expect(rule).toEqual([2, { allow: [CLOCK] }]);
}, 120_000);

test('the real source files git lists are linted and clean of the rule', () => {
  expect(sourceFiles.length).toBeGreaterThan(100);
  const onDisk = results.filter((r) => sourceFiles.includes(r.filePath));
  expect(onDisk.map((r) => r.filePath).sort()).toEqual([...sourceFiles].sort());
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}:${m.line}: ${m.message}`))).toEqual([]);
});
