// LICENCE_NOT_CLEARED (§6.3.1, G19): the snapshot's ALPACA_MSA fields decide only under the
// PAPER plumbing exception (G16); the venue quote must be IBKR from ibkr.
import { baseline, expectRefused, expectSigned, reseal, run } from '../scenario.ts';

test('ALPACA_MSA snapshot fields at PAPER on a plumbing-only snapshot pass', () => {
  expectSigned(run(baseline()));
});

test('a venue quote leg that is not IBKR refuses', () => {
  const s = baseline();
  const q = s.quotes[1];
  if (q !== undefined) q.licence = 'ALPACA_MSA';
  expectRefused(run(s), 'LICENCE_NOT_CLEARED');
});

test('ALPACA_MSA snapshot fields at LIVE refuse', () => {
  const s = baseline();
  s.proposal['binding'] = 'live';
  s.snapshot['binding'] = 'live';
  s.ctx = { ...s.ctx, binding: 'live' };
  expectRefused(run(reseal(s)), 'LICENCE_NOT_CLEARED');
});
