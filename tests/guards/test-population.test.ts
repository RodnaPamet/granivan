// A test job that runs zero files, or a different set than git lists, fails.
import { isTestFile, populationProblems, ranFiles } from '../../scripts/ci/lib/population.ts';

test('a job that ran zero test files fails', () => {
  expect(populationProblems('jest', ['a.test.ts'], [])).toEqual(['jest: the job ran zero test files', 'jest: a.test.ts exists but did not run']);
});

test('a test file that exists but did not run fails', () => {
  expect(populationProblems('pytest', ['py/a/tests/test_a.py', 'py/b/tests/test_b.py'], ['py/a/tests/test_a.py'])).toEqual([
    'pytest: py/b/tests/test_b.py exists but did not run',
  ]);
});

test('an empty expected population fails', () => {
  expect(populationProblems('jest', [], [])).toContain('jest: git lists no test files; the expected population is empty');
});

test('the same set passes', () => {
  expect(populationProblems('jest', ['a.test.ts'], ['a.test.ts'])).toEqual([]);
});

test('test files are recognised per runner', () => {
  expect(isTestFile('jest', 'packages/core/src/index.test.ts')).toBe(true);
  expect(isTestFile('jest', 'scripts/roadmap/test/x.test.mjs')).toBe(false);
  expect(isTestFile('pytest', 'py/core/tests/test_core_placeholder.py')).toBe(true);
  expect(isTestFile('pytest', 'tests/py/netguard.py')).toBe(false);
});

test('a Jest JSON report is read as paths from the repository root', () => {
  expect(ranFiles('jest', { testResults: [{ name: '/repo/apps/a.test.ts' }] }, '/repo')).toEqual(['apps/a.test.ts']);
});
