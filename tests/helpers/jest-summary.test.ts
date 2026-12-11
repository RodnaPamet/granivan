// The Jest reader the mutation harness trusts (Step 0H-review). Each failure it exists to
// prevent is planted as text: a suite that failed to load, the adjacent count lines, and
// output with no summary at all.
import { parseJestSummary, summaryIsGreen, summaryRanSomething } from './jest-summary.ts';

test('a clean run is green and ran something', () => {
  const s = parseJestSummary('PASS a.test.ts\nTest Suites: 2 passed, 2 total\nTests:       9 passed, 9 total\n');
  expect(s).toEqual({ suitesFailed: 0, suitesTotal: 2, testsFailed: 0, testsTotal: 9 });
  expect([summaryRanSomething(s), summaryIsGreen(s)]).toEqual([true, true]);
});

test('failed tests are read off the Tests line, not the Test Suites line', () => {
  const s = parseJestSummary('Test Suites: 1 failed, 1 passed, 2 total\nTests:       3 failed, 6 passed, 9 total\n');
  expect([s.suitesFailed, s.testsFailed]).toEqual([1, 3]);
  expect(summaryIsGreen(s)).toBe(false);
});

test('a suite that failed to load (Tests: 0 total) is neither green nor a run', () => {
  const s = parseJestSummary('Test Suites: 1 failed, 1 total\nTests:       0 total\n');
  expect([summaryRanSomething(s), summaryIsGreen(s)]).toEqual([false, false]);
});

test('output without a summary line is refused, never read as clean', () => {
  expect(() => parseJestSummary('Segmentation fault\n')).toThrow(/no "Test Suites:" line/);
  expect(() => parseJestSummary('Test Suites: 1 passed, 1 total\n')).toThrow(/no "Tests:" line/);
});
