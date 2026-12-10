// G12, Step 0e spec 2.4.3 and 2.5.6: in packages/runtime/src and the process sources
// (apps/*/src, services/*/src), only packages/runtime/src/start.ts reads process.env, and
// no configuration refusal sets Zod's reportInput. Linted with the repository config; the
// no-debugger canary shows each planted path was linted.
import { lintWithRepoConfig, resultFor, type LintResult } from '../helpers/lint-with-repo-config.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const RULE_ID = 'no-restricted-syntax';
const CANARY = 'no-debugger';
const ENV = "export const h = () => { debugger; return process.env['HOME']; };\n";
const INPUT = "export const o = () => { debugger; return { reportInput: true }; };\n";

const IN_SCOPE = ['packages/runtime/src/config/planted.ts', 'apps/worker/src/planted.ts', 'services/executor/src/planted.ts'];
const OUT_OF_SCOPE = ['scripts/ci/planted.ts', 'packages/runtime/src/planted.test.ts'];
const real = repoFiles().filter((f) => /^(packages\/runtime\/src|apps\/[^/]+\/src|services\/[^/]+\/src)\/.*\.ts$/.test(f) && !f.endsWith('.test.ts'));

let env: LintResult[] = [];
let input: LintResult[] = [];
const fired = (r: LintResult) => r.messages.filter((m) => m.ruleId === RULE_ID).length;

beforeAll(() => {
  env = lintWithRepoConfig(ENV, [...IN_SCOPE, ...OUT_OF_SCOPE], real, [RULE_ID, CANARY]);
  input = lintWithRepoConfig(INPUT, IN_SCOPE, [], [RULE_ID, CANARY]);
}, 120_000);

test.each(IN_SCOPE)('a process.env read and a reportInput at %s are refused', (p) => {
  for (const results of [env, input]) {
    const r = resultFor(results, p);
    expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
    expect(fired(r)).toBe(1);
  }
});

test.each(OUT_OF_SCOPE)('a process.env read at %s is not refused', (p) => {
  const r = resultFor(env, p);
  expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
  expect(fired(r)).toBe(0);
});

test('the real files in scope are clean; start.ts, which reads process.env, is left out', () => {
  expect(real).toContain('packages/runtime/src/start.ts');
  expect(readRepoFile('packages/runtime/src/start.ts')).toContain('env: process.env');
  const onDisk = env.filter((r) => real.includes(r.filePath));
  expect(onDisk.length).toBe(real.length);
  expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
});
