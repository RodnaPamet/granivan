// DATA_NOT_DECISION_GRADE (§6.3.1, G16): at PAPER a plumbing-only snapshot may pass and the
// ticket says so; at LIVE the same snapshot refuses.
import { baseline, expectRefused, expectSigned, reseal, run } from '../scenario.ts';

test('a plumbing-only snapshot passes at PAPER, and the ticket carries plumbing_only', () => {
  const e = run(baseline());
  expectSigned(e);
  expect(e.ticket?.plumbing_only).toBe(true);
  expect(e.verdict.plumbing_only).toBe(true);
});

test('the same snapshot at LIVE refuses DATA_NOT_DECISION_GRADE', () => {
  const s = baseline();
  s.proposal['binding'] = 'live';
  s.snapshot['binding'] = 'live';
  s.ctx = { ...s.ctx, binding: 'live' };
  expectRefused(run(reseal(s)), 'DATA_NOT_DECISION_GRADE');
});
