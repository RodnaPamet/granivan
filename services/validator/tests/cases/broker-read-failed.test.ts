// BROKER_READ_FAILED (§6.3.1, G18): any part of the signer's own re-read that fails refuses;
// the checks that need the re-read are UNTESTABLE, never computed from the snapshot.
import { baseline, expectRefused, legsOf, outcomes, run } from '../scenario.ts';

test.each(['account', 'positions', 'openOrders', 'venueQuote'] as const)('a failed %s read refuses BROKER_READ_FAILED', (part) => {
  const s = baseline();
  s.fail[part] = 'BROKER_CALL_FAILED';
  const e = run(s);
  expectRefused(e, 'BROKER_READ_FAILED');
  expect(e.verdict.reread.status).toBe('FAILED');
  expect(outcomes(e)['SNAPSHOT_DISAGREES_WITH_BROKER']).toBe('UNTESTABLE');
});

test('a failed account read leaves every envelope check and the preview untestable', () => {
  const s = baseline();
  s.fail.account = 'BROKER_CALL_FAILED';
  const o = outcomes(run(s));
  for (const c of ['ENVELOPE_PER_TRADE', 'ENVELOPE_DAILY_LOSS', 'ENVELOPE_OPEN_RISK', 'ENVELOPE_DRAWDOWN', 'PREVIEW_REFUSED']) expect(o[c]).toBe('UNTESTABLE');
});

test('a leg the quote answer lacks is a failed read, never an empty quote', () => {
  const s = baseline();
  // The quote answer is built from the candidate's legs; ask for one the answer cannot match.
  s.fail.venueQuote = 'QUOTE_MISSING';
  expectRefused(run(s), 'BROKER_READ_FAILED');
  expect(legsOf(s)).toHaveLength(2);
});
