// ENVELOPE_DRAWDOWN (§6.3.1, D34): the re-read NLV below the highest NLV the signer has
// re-read by at most 10 % of that peak.
import { Money } from '@granivan/core';
import { baseline, expectRefused, figure, outcomes, run } from '../scenario.ts';

test('a drawdown of 2,786.11 from 27,861.11 passes (limit 2,786.11); from 27,861.12 it refuses', () => {
  const at = baseline();
  at.ctx = { ...at.ctx, peakNlv: Money.parseAmount('USD', '27861.11') };
  const e = run(at);
  expect(outcomes(e)['ENVELOPE_DRAWDOWN']).toBe('PASS');
  expect(figure(e, 'ENVELOPE_DRAWDOWN', 'limit')).toBe('2786.11');
  const over = baseline();
  over.ctx = { ...over.ctx, peakNlv: Money.parseAmount('USD', '27861.12') };
  expectRefused(run(over), 'ENVELOPE_DRAWDOWN');
});

test('with no earlier peak the re-read NLV is the peak and the drawdown is zero', () => {
  expect(figure(run(baseline()), 'ENVELOPE_DRAWDOWN', 'drawdown')).toBe('0.00');
});
