// ENVELOPE_PER_TRADE (§6.3.1, D34, D37): the maximum loss at the worst credit is at most
// 0.5 % of the re-read NLV, or, for one contract of the narrowest spread, under 2 % (the
// one-lot floor). Any other breach refuses; the size is never cut to fit.
import { baseline, expectRefused, figure, outcomes, run, setNlv, withShortStrike } from '../scenario.ts';

test('the 575/570 vertical (485.00) passes by the one-lot floor at NLV 25,075.00', () => {
  const e = run(baseline());
  expect(outcomes(e)['ENVELOPE_PER_TRADE']).toBe('PASS');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'passed_by_floor')).toBe('true');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'limit')).toBe('125.37');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'one_lot_floor')).toBe('501.50');
});

test('the floor is strict: 485.00 against a floor of 485.00 refuses', () => {
  expectRefused(run(setNlv(baseline(), '24250.00')), 'ENVELOPE_PER_TRADE');
});

test('a spread that is not the narrowest gets no floor: 580/570 (954.00) at NLV 100,000 refuses', () => {
  const s = withShortStrike(baseline(), '580.000', { bid: '0.99', ask: '1.03' }, { width: '10.000', natural: '0.46', mid: '0.50', maxLoss: '954.00' });
  const e = run(setNlv(s, '100000.00'));
  expectRefused(e, 'ENVELOPE_PER_TRADE');
  expect(figure(e, 'ENVELOPE_PER_TRADE', 'narrowest_one_lot')).toBe('false');
});
