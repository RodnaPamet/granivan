// TRADING_STATE_FORBIDS (§6.3.1, §5.3): a new entry is signed only in ACTIVE; REDUCING and
// HALTED (a failed state read included, packages/core trading-state) refuse.
import { tradingStateOf } from '@granivan/core';
import { baseline, expectRefused, outcomes, run } from '../scenario.ts';

test.each(['REDUCING', 'HALTED'] as const)('%s refuses', (state) => {
  const s = baseline();
  s.ctx = { ...s.ctx, tradingState: state };
  expectRefused(run(s), 'TRADING_STATE_FORBIDS');
});

test('a failed trigger read is HALTED and refuses; no held trigger is ACTIVE and passes', () => {
  const s = baseline();
  s.ctx = { ...s.ctx, tradingState: tradingStateOf({ ok: false }).state };
  expectRefused(run(s), 'TRADING_STATE_FORBIDS');
  const a = baseline();
  a.ctx = { ...a.ctx, tradingState: tradingStateOf({ ok: true, held: [] }).state };
  expect(outcomes(run(a))['TRADING_STATE_FORBIDS']).toBe('PASS');
});
