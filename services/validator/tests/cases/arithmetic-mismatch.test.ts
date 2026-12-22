// ARITHMETIC_MISMATCH (§6.3.1, G14): what the proposer states (width, natural credit, maximum
// loss, quantity, strikes) is recomputed from the legs and the snapshot's own quotes; any
// difference refuses.
import { baseline, candidateOf, expectRefused, figure, reseal, run } from '../scenario.ts';

test('the baseline recomputes 485.00 and passes', () => {
  const e = run(baseline());
  expect(figure(e, 'ARITHMETIC_MISMATCH', 'recomputed_max_loss')).toBe('485.00');
  expect(e.verdict.checks.find((c) => c.code === 'ARITHMETIC_MISMATCH')?.outcome).toBe('PASS');
});

test('a proposer-stated maximum loss one cent off refuses', () => {
  const s = baseline();
  (candidateOf(s)['risk'] as Record<string, unknown>)['max_loss'] = { amount: '484.99', currency: 'USD' };
  const e = run(reseal(s));
  expectRefused(e, 'ARITHMETIC_MISMATCH');
  expect(figure(e, 'ARITHMETIC_MISMATCH', 'mismatched')).toBe('max_loss');
});

test('a stated natural credit the snapshot does not show refuses', () => {
  const s = baseline();
  (candidateOf(s)['net_price'] as Record<string, unknown>)['natural'] = { currency: 'USD', price: '0.16' };
  expectRefused(run(reseal(s)), 'ARITHMETIC_MISMATCH');
});

test('a stated width that is not the strikes difference refuses', () => {
  const s = baseline();
  candidateOf(s)['width'] = { currency: 'USD', price: '4.000' };
  expectRefused(run(reseal(s)), 'ARITHMETIC_MISMATCH');
});

test('a Proposal whose strikes or quantity differ from its candidate refuses', () => {
  const a = baseline();
  a.proposal['selected_long_strike'] = '565.000';
  expectRefused(run(reseal(a)), 'ARITHMETIC_MISMATCH');
  const b = baseline();
  b.proposal['quantity'] = '2';
  expectRefused(run(reseal(b)), 'ARITHMETIC_MISMATCH');
});
