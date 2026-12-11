// The pytest reader the mutation harness trusts (Step 0H-review): planted summaries for a
// pass, a failure, an import error, a run that selected nothing, a crash, and a status that
// disagrees with its counts.
import { parsePytestSummary, pytestIsGreen, pytestRanSomething } from './pytest-summary.ts';

test('a quiet clean run is green', () => {
  const s = parsePytestSummary('....\n30 passed in 0.87s\n', 0);
  expect(s).toEqual({ passed: 30, failed: 0, errors: 0, skipped: 0, exitStatus: 0 });
  expect([pytestRanSomething(s), pytestIsGreen(s)]).toEqual([true, true]);
});

test('a failure between rules of = is red, with skips and warnings beside it', () => {
  const s = parsePytestSummary('F.\n===== 1 failed, 29 passed, 2 skipped, 1 warning in 1.20s =====\n', 1);
  expect([s.failed, s.passed, s.skipped]).toEqual([1, 29, 2]);
  expect(pytestIsGreen(s)).toBe(false);
});

test('an import error during collection is red and ran nothing', () => {
  const s = parsePytestSummary('ERROR collecting x.py\n!!! Interrupted: 1 error during collection !!!\n1 error in 0.12s\n', 2);
  expect(s.errors).toBe(1);
  expect([pytestRanSomething(s), pytestIsGreen(s)]).toEqual([false, false]);
});

test('a run that selected nothing (exit 5) ran nothing, whatever it deselected', () => {
  for (const out of ['30 deselected in 0.15s\n', 'no tests ran in 0.01s\n']) {
    const s = parsePytestSummary(out, 5);
    expect([pytestRanSomething(s), pytestIsGreen(s)]).toEqual([false, false]);
  }
});

test('no summary line, a signal, or a status that contradicts the counts is refused', () => {
  expect(() => parsePytestSummary('Killed\n', 137)).toThrow(/no pytest summary line/);
  expect(() => parsePytestSummary('3 passed in 0.1s\n', null)).toThrow(/signal/);
  expect(() => parsePytestSummary('1 failed in 0.1s\n', 0)).toThrow(/exited 0/);
  expect(() => parsePytestSummary('3 passed in 0.1s\n', 1)).toThrow(/exited 1/);
});
