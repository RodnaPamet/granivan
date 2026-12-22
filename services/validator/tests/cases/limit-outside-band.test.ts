// LIMIT_OUTSIDE_BAND (§6.3.1, D39, DV-13): the net limit is the venue mid rounded down to the
// tick and the worst price the venue natural; the proposer's bound must sit inside
// [natural − band, far + band], and both prices must be credits.
import { baseline, candidateOf, expectRefused, figure, reseal, run } from '../scenario.ts';

test('the baseline limit is the mid 0.19 and the worst price the natural 0.15', () => {
  const e = run(baseline());
  expect([figure(e, 'LIMIT_OUTSIDE_BAND', 'net_limit'), figure(e, 'LIMIT_OUTSIDE_BAND', 'worst_price')]).toEqual(['0.19', '0.15']);
  expect([e.ticket?.net_limit.price, e.ticket?.worst_price.price]).toEqual(['0.19', '0.15']);
});

test('a proposer bound above far + band refuses', () => {
  const s = baseline();
  (candidateOf(s)['net_price'] as Record<string, unknown>)['strategy_bound'] = { currency: 'USD', price: '0.29' };
  expectRefused(run(reseal(s)), 'LIMIT_OUTSIDE_BAND');
});

test('a venue natural of zero (no credit to take) refuses', () => {
  const s = baseline();
  const q = s.quotes[0];
  if (q !== undefined) q.bid = '0.53';
  expectRefused(run(s), 'LIMIT_OUTSIDE_BAND');
});
