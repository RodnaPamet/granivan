// SNAPSHOT_STALE (§6.3.1, Step 1d's own row): a snapshot older than snapshot_max_age_s by the
// process clock refuses (300 s in the test configuration); one at the limit passes.
import { IN_SESSION } from '../../../../tests/helpers/cycle.ts';
import { baseline, expectRefused, outcomes, run } from '../scenario.ts';

test('a snapshot exactly 300 s old passes; 300.000001 s old refuses', () => {
  const at = baseline();
  at.ctx = { ...at.ctx, now: IN_SESSION.plusMicros(300_000_000n) };
  // The venue quote is re-read now, so its receipt is fresh.
  for (const q of at.quotes) q.receipt_time = IN_SESSION.plusMicros(299_000_000n).toString();
  expect(outcomes(run(at))['SNAPSHOT_STALE']).toBe('PASS');
  const past = baseline();
  past.ctx = { ...past.ctx, now: IN_SESSION.plusMicros(300_000_001n) };
  for (const q of past.quotes) q.receipt_time = IN_SESSION.plusMicros(299_000_000n).toString();
  expectRefused(run(past), 'SNAPSHOT_STALE');
});
