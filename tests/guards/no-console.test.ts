// T23 (Step 0f, spec 2.5.5): application source writes through the logger, never the
// console or print(). ESLint's no-console is on for apps/*/src, services/*/src and
// packages/*/src; ruff's T20 is on everywhere but tests and scripts. Each half is proved
// on planted text at paths inside and outside its scope (a canary shows a planted file
// was linted at all), and then on the real files git lists.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { lintWithRepoConfig, resultFor, type LintResult } from '../helpers/lint-with-repo-config.ts';
import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';

jest.setTimeout(180_000);

describe('ESLint no-console', () => {
  const RULE_ID = 'no-console';
  const CANARY = 'no-debugger';
  const PLANTED = ['export function f(x: number): number {', '  debugger;', "  console.log('planted', x);", '  return x;', '}', ''].join('\n');
  const IN_SCOPE = ['apps/worker/src/planted.ts', 'apps/desk/src/nested/planted.ts', 'services/notifier/src/planted.ts', 'packages/core/src/planted.ts', 'packages/ledger/src/spool/planted.ts', 'apps/worker/src/planted.test.ts'];
  const OUT_OF_SCOPE = ['scripts/ci/planted.ts', 'scripts/db/planted.ts', 'tests/guards/planted.ts', 'packages/core/scripts/planted.ts'];

  const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
  const real = repoFiles().filter((f) => SOURCE.test(f) && /^(apps|services|packages)\/[^/]+\/src\//.test(f));

  let results: LintResult[] = [];
  beforeAll(() => {
    results = lintWithRepoConfig(PLANTED, [...IN_SCOPE, ...OUT_OF_SCOPE], real, [RULE_ID, CANARY]);
  });

  const fired = (r: LintResult) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => m.line);

  test('every file parsed', () => {
    expect(results.flatMap((r) => r.messages.filter((m) => m.fatal).map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
  });

  test.each(IN_SCOPE)('a planted console.log under %s fails', (p) => {
    const r = resultFor(results, p);
    expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
    expect(fired(r)).toEqual([3]);
  });

  test.each(OUT_OF_SCOPE)('a planted console.log under %s passes', (p) => {
    const r = resultFor(results, p);
    expect(r.messages.map((m) => m.ruleId)).toContain(CANARY);
    expect(fired(r)).toEqual([]);
  });

  test('the real application source git lists is linted and has no console call', () => {
    expect(real.length).toBeGreaterThan(20);
    const onDisk = results.filter((r) => real.includes(r.filePath));
    expect(onDisk.map((r) => r.filePath).sort()).toEqual([...real].sort());
    expect(onDisk.flatMap((r) => r.messages.filter((m) => m.ruleId === RULE_ID).map((m) => `${r.filePath}:${m.line}`))).toEqual([]);
  });
});

describe('ruff T20', () => {
  const ruff = resolve(REPO_ROOT, '.venv/bin/ruff');
  const hasRuff = spawnSync(ruff, ['--version']).status === 0;
  const ruffTest = hasRuff || process.env['CI'] !== undefined ? test : test.skip;

  // No --select: the repository's own select list must turn T20 on, and its per-file-ignores turn it off.
  const t20Codes = (stdout: string): string[] => (JSON.parse(stdout) as { code: string | null }[]).map((f) => f.code ?? '').filter((c) => c.startsWith('T20'));

  /** The T20 findings ruff reports for `text` read as if it lived at `path`, under the repository's pyproject.toml. */
  const t20 = (text: string, path: string): string[] => {
    const run = spawnSync(ruff, ['check', '--no-cache', '--output-format', 'json', '--stdin-filename', path, '-'], { cwd: REPO_ROOT, input: text, encoding: 'utf8' });
    if (run.error !== undefined) throw run.error;
    return t20Codes(run.stdout);
  };
  const PRINTS = '"""A planted module."""\n\n\ndef f() -> None:\n    print("planted")\n';

  ruffTest.each(['py/core/src/granivan_core/planted.py', 'py/broker_ibkr/src/granivan_broker_ibkr/planted.py', 'py/core/src/granivan_core/generated/planted.py'])('a planted print() under %s fails', (p) => {
    expect(t20(PRINTS, p)).toEqual(['T201']);
  });

  ruffTest.each(['py/core/tests/test_planted.py', 'tests/py/test_planted.py', 'scripts/ci/planted.py'])('a planted print() under %s passes', (p) => {
    expect(t20(PRINTS, p)).toEqual([]);
  });

  ruffTest('the real Python source has no print()', () => {
    const run = spawnSync(ruff, ['check', '--no-cache', '--output-format', 'json', '.'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(t20Codes(run.stdout)).toEqual([]);
  });
});
