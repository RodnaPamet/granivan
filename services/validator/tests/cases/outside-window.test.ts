// OUTSIDE_WINDOW (§6.3.1; v0 until Step 1g): the check's clock inside the entry day's session
// from the snapshot calendar, from open + 15 min to close − 30 min in the test configuration.
import type { Instant } from '@granivan/core';
import { Instant as I } from '@granivan/core';
import { baseline, expectRefused, outcomes, reseal, run, type Scenario } from '../scenario.ts';

/** The check at `at`, with a snapshot taken 5 s before and quotes received 1 s before. */
function at(t: Instant): Scenario {
  const s = baseline();
  s.snapshot['as_of'] = t.plusMicros(-5_000_000n).toString();
  for (const q of s.quotes) q.receipt_time = t.plusMicros(-1_000_000n).toString();
  s.ctx = { ...s.ctx, now: t };
  return reseal(s);
}

test('09:45 ET passes and 09:44:59.999999 refuses (open 09:30 + 15 min)', () => {
  expect(outcomes(run(at(I.parse('2026-12-14T14:45:00.000000Z'))))['OUTSIDE_WINDOW']).toBe('PASS');
  expectRefused(run(at(I.parse('2026-12-14T14:44:59.999999Z'))), 'OUTSIDE_WINDOW');
});

test('15:30 ET passes and 15:30:00.000001 refuses (close 16:00 − 30 min)', () => {
  expect(outcomes(run(at(I.parse('2026-12-14T20:30:00.000000Z'))))['OUTSIDE_WINDOW']).toBe('PASS');
  expectRefused(run(at(I.parse('2026-12-14T20:30:00.000001Z'))), 'OUTSIDE_WINDOW');
});
