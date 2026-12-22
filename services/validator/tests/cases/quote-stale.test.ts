// QUOTE_STALE (§6.3.1, the owner's 1b0 reading): a venue quote leg that is not quality ok
// (a delayed or frozen IBKR quote is `stale` with null prices), has no bid or ask, or was
// received longer ago than quote_max_age_ms refuses; the price checks are UNTESTABLE and the
// envelope takes no credit at all.
import { IN_SESSION } from '../../../../tests/helpers/cycle.ts';
import { baseline, expectRefused, figure, outcomes, run } from '../scenario.ts';

test('a stale leg with null prices refuses; the spread and the limit are untestable; the envelope takes no credit', () => {
  const s = baseline();
  const q = s.quotes[0];
  if (q !== undefined) Object.assign(q, { quality: 'stale', bid: null, ask: null });
  const e = run(s);
  expectRefused(e, 'QUOTE_STALE');
  const o = outcomes(e);
  expect([o['SPREAD_TOO_WIDE'], o['LIMIT_OUTSIDE_BAND']]).toEqual(['UNTESTABLE', 'UNTESTABLE']);
  expect(figure(e, 'ARITHMETIC_MISMATCH', 'max_loss_at_worst_credit')).toBe('500.00');
});

test('a leg received 10 s before the check passes; 10.000001 s refuses', () => {
  const at = baseline();
  for (const q of at.quotes) q.receipt_time = IN_SESSION.plusMicros(-5_000_000n).toString();
  expect(outcomes(run(at))['QUOTE_STALE']).toBe('PASS');
  const old = baseline();
  for (const q of old.quotes) q.receipt_time = IN_SESSION.plusMicros(-5_000_001n).toString();
  expectRefused(run(old), 'QUOTE_STALE');
});

test('an indicative leg passes only at PAPER (the plumbing exception)', () => {
  const s = baseline();
  const q = s.quotes[1];
  if (q !== undefined) q.quality = 'indicative';
  expect(outcomes(run(s))['QUOTE_STALE']).toBe('PASS');
});
