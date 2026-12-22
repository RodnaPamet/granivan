// SPREAD_TOO_WIDE (§6.3.1): the combination's market, far − natural, above spread_max
// (0.20 in the test configuration) refuses.
import { baseline, expectRefused, outcomes, run } from '../scenario.ts';

test('a combination width of 0.20 passes; 0.21 refuses', () => {
  const at = baseline();
  const a = at.quotes[0];
  if (a !== undefined) a.ask = '0.84';
  expect(outcomes(run(at))['SPREAD_TOO_WIDE']).toBe('PASS');
  const wide = baseline();
  const w = wide.quotes[0];
  if (w !== undefined) w.ask = '0.85';
  expectRefused(run(wide), 'SPREAD_TOO_WIDE');
});
