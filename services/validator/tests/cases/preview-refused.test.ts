// PREVIEW_REFUSED (§6.3.1, OD-14 default (a), OD-97): IBKR's preview is unsupported until
// Step 5c2, so the requirement is the universal-spread maximum loss of the payoff × the house
// factor 1.02, less the credit: 500.00 × 1.02 − 15.00 = 495.00, against the re-read options
// buying power. The unsupported preview is never read as zero margin.
import { baseline, expectRefused, figure, outcomes, run } from '../scenario.ts';

const withBuyingPower = (amount: string) => {
  const s = baseline();
  (s.account['options_buying_power'] as Record<string, unknown>)['amount'] = amount;
  return run(s);
};

test('buying power 495.00 passes; 494.99 refuses', () => {
  expect(outcomes(withBuyingPower('495.00'))['PREVIEW_REFUSED']).toBe('PASS');
  const e = withBuyingPower('494.99');
  expectRefused(e, 'PREVIEW_REFUSED');
  expect(figure(e, 'PREVIEW_REFUSED', 'required_buying_power')).toBe('495.00');
});

test('an unsupported preview is never zero margin: zero buying power refuses, the requirement recorded', () => {
  const e = withBuyingPower('0.00');
  expectRefused(e, 'PREVIEW_REFUSED');
  expect(e.verdict.preview).toEqual({ status: 'UNSUPPORTED', rule: 'OD-14-a', required_buying_power_usd: '495.00' });
});
