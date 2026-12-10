// The repository's ESLint config applies the typed rule local/no-float-money (G1) to
// TypeScript under packages/, services/ and apps/worker/src, and nowhere else; and it
// names exactly the defining modules that may do arithmetic on minor units.
//
// no-float-money.test.ts proves the RULE. This proves the CONFIG, with type information
// from the repository's own tsconfig: planted files inside the scope fire (parseFloat,
// and unary + on a real Money imported from packages/core), planted files outside it do
// not, and every real file in the scope is clean. A canary (no-debugger) shows each
// planted file was linted.
import { execFileSync } from 'node:child_process';
import { lintWithRepoConfig, resultFor, type LintResult } from '../../tests/helpers/lint-with-repo-config.ts';
import { REPO_ROOT, repoFiles } from '../../tests/helpers/repo-files.ts';

const RULE_ID = 'local/no-float-money';
const CANARY = 'no-debugger';

/** A relative import that resolves to the real Money from each planted directory. */
const planted = (moneyImport: string) =>
  [`import type { Money } from '${moneyImport}';`, 'declare const m: Money<"USD">;', 'debugger;', "export const a = parseFloat('1.25');", 'export const b = +m;', ''].join('\n');

const IN_SCOPE: Record<string, string> = {
  'packages/core/src/planted-float.ts': './money.ts',
  'packages/core/scripts/planted-float.mts': '../src/money.ts',
  'services/executor/src/planted-float.ts': '../../../packages/core/src/money.ts',
  'apps/worker/src/planted-float.ts': '../../../packages/core/src/money.ts',
};
const OUT_OF_SCOPE: Record<string, string> = {
  'apps/desk/src/planted-float.ts': '../../../packages/core/src/money.ts',
  'scripts/ci/planted-float.ts': '../../packages/core/src/money.ts',
  'tests/guards/planted-float.test.ts': '../../packages/core/src/money.ts',
};

const TYPED = /^(?:packages\/.+|services\/.+|apps\/worker\/src\/.+)\.(?:ts|tsx|mts|cts)$/;
const scopeFiles = repoFiles().filter((f) => TYPED.test(f));

const fired = (r: LintResult): (string | null)[] => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.messageId);

const results: LintResult[] = [];
beforeAll(() => {
  // One process per planted file: each imports Money by its own relative path.
  for (const [filePath, moneyImport] of Object.entries({ ...IN_SCOPE, ...OUT_OF_SCOPE })) {
    results.push(...lintWithRepoConfig(planted(moneyImport), [filePath], [], [RULE_ID, CANARY]));
  }
  results.push(...lintWithRepoConfig('', [], scopeFiles, [RULE_ID, CANARY]));
}, 300_000);

test('every file parsed, so no verdict below is vacuous', () => {
  expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});

test.each(Object.keys(IN_SCOPE))('refuses parseFloat and unary + on a Money at %s', (filePath) => {
  const result = resultFor(results, filePath);
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual(['parseFloat', 'operation']);
});

test.each(Object.keys(OUT_OF_SCOPE))('lints %s, and does not apply the rule there', (filePath) => {
  const result = resultFor(results, filePath);
  expect(result.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(result)).toEqual([]);
});

test('the defining modules are named exactly, by path, with no glob', () => {
  const program = `
    const { ESLint } = require('eslint');
    new ESLint({ cwd: process.cwd() }).calculateConfigForFile('packages/core/src/money.ts')
      .then((c) => process.stdout.write(JSON.stringify(c.rules['${RULE_ID}'])));
  `;
  const rule = JSON.parse(execFileSync(process.execPath, ['-e', program], { cwd: REPO_ROOT, encoding: 'utf8' })) as [number, { definingModules: string[] }];
  expect(rule[0]).toBe(2);
  expect(rule[1].definingModules).toEqual([
    'packages/core/src/decimal.ts',
    'packages/core/src/money.ts',
    'packages/core/src/price.ts',
    'packages/core/src/quantity.ts',
    'packages/core/src/tick-table.ts',
    'packages/core/src/contract-id.ts',
    'packages/core/src/display.ts',
    'packages/core/src/money.test.ts',
    'packages/core/src/money-vectors.test.ts',
  ]);
}, 120_000);

test('the real files in the scope are linted with types and clean of the rule', () => {
  expect(scopeFiles).toContain('packages/core/src/money.ts');
  const onDisk = results.filter((r) => scopeFiles.includes(r.filePath));
  expect(onDisk).toHaveLength(scopeFiles.length);
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
