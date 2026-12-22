// NOT_DEFINED_RISK (§6.3.1, item 2): every short leg is covered by a long leg of the same
// right and expiry; an uncovered short refuses and the envelope is UNTESTABLE.
import { baseline, expectRefused, legsOf, outcomes, reseal, run } from '../scenario.ts';

test('a short put whose cover is a call refuses, and the envelope checks are untestable', () => {
  const s = baseline();
  const long = legsOf(s)[1] as Record<string, Record<string, unknown>>;
  long['contract'] = { ...long['contract'], right: 'CALL' };
  const e = run(reseal(s));
  expectRefused(e, 'NOT_DEFINED_RISK');
  const o = outcomes(e);
  for (const c of ['ENVELOPE_PER_TRADE', 'ENVELOPE_OPEN_RISK', 'PREVIEW_REFUSED']) expect(o[c]).toBe('UNTESTABLE');
});

test('two short legs refuse', () => {
  const s = baseline();
  (legsOf(s)[1] as Record<string, unknown>)['side'] = 'SELL';
  expectRefused(run(reseal(s)), 'NOT_DEFINED_RISK');
});
