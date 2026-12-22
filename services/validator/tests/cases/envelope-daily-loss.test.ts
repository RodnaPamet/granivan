// ENVELOPE_DAILY_LOSS (§6.3.1, D34; OD-53 open): v0 marks every open structure at its
// maximum loss, from the re-read positions; at most 1.5 % of the re-read NLV.
import { baseline, devPositions, expectRefused, figure, hold, outcomes, run, setNlv } from '../scenario.ts';

test("the dev day's open 590/585 vertical marks 425.00: above 376.12 at NLV 25,075 it refuses", () => {
  const e = run(hold(baseline(), devPositions()));
  expectRefused(e, 'ENVELOPE_DAILY_LOSS');
  expect(figure(e, 'ENVELOPE_DAILY_LOSS', 'open_structures_at_max_loss')).toBe('425.00');
  expect(figure(e, 'ENVELOPE_DAILY_LOSS', 'limit')).toBe('376.12');
});

test('the same book at NLV 30,000 passes', () => {
  expect(outcomes(run(setNlv(hold(baseline(), devPositions()), '30000.00')))['ENVELOPE_DAILY_LOSS']).toBe('PASS');
});
