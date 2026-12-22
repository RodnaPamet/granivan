// ENVELOPE_OPEN_RISK (§6.3.1, D34): open structures + working opening orders + in-flight
// tickets (their reservations) + this trade, at most 6 % of the re-read NLV. A cut-short
// in-flight read refuses rather than counting what it saw.
import { Money } from '@granivan/core';
import { baseline, expectRefused, figure, outcomes, run } from '../scenario.ts';

test('in-flight reservations count: 485.00 + 1,019.50 = 1,504.50 passes; + 1,019.51 refuses', () => {
  const at = baseline();
  at.ctx = { ...at.ctx, inFlight: [Money.parseAmount('USD', '1019.50')] };
  const e = run(at);
  expect(outcomes(e)['ENVELOPE_OPEN_RISK']).toBe('PASS');
  expect(figure(e, 'ENVELOPE_OPEN_RISK', 'limit')).toBe('1504.50');
  const over = baseline();
  over.ctx = { ...over.ctx, inFlight: [Money.parseAmount('USD', '1019.51')] };
  expectRefused(run(over), 'ENVELOPE_OPEN_RISK');
});

test('an in-flight read cut short refuses', () => {
  const s = baseline();
  s.ctx = { ...s.ctx, inFlight: null };
  expectRefused(run(s), 'ENVELOPE_OPEN_RISK');
});
