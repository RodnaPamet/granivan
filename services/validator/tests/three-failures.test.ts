// G13: every check runs and every failure is listed, in check order; no early return. A
// Proposal with three independent failures records all three.
import { Money } from '@granivan/core';
import { baseline, run } from './scenario.ts';

test('a stale quote, a drawdown breach and a REDUCING state are all three recorded', () => {
  const s = baseline();
  const q = s.quotes[0];
  if (q !== undefined) Object.assign(q, { quality: 'stale', bid: null, ask: null });
  s.ctx = { ...s.ctx, tradingState: 'REDUCING', peakNlv: Money.parseAmount('USD', '30000.00') };
  const e = run(s);
  expect(e.verdict.decision).toBe('REFUSE');
  expect(e.verdict.refusal_codes).toEqual(['ENVELOPE_DRAWDOWN', 'QUOTE_STALE', 'TRADING_STATE_FORBIDS']);
  expect(e.verdict.checks).toHaveLength(20);
  expect(e.ticket).toBeNull();
});
