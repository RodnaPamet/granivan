// The trading-state rule (Step 1d item 6a; §5.3, Hardening): no held trigger reads ACTIVE;
// the state is the highest held; a read that failed reads HALTED.
import { tradingStateOf, allowsNewEntry } from './trading-state.ts';

test('no held trigger reads ACTIVE and allows an entry', () => {
  const r = tradingStateOf({ ok: true, held: [] });
  expect(r).toEqual({ state: 'ACTIVE', held: [], frozen: [], readFailed: false });
  expect(allowsNewEntry(r.state)).toBe(true);
});

test('an automatic trigger reads REDUCING and freezes its structure', () => {
  const r = tradingStateOf({
    ok: true,
    held: [
      { code: 'RECONCILE_BREAK', scope: 'STRUCTURE', structureId: 's-2' },
      { code: 'ENVELOPE_DAILY_LOSS', scope: 'ACCOUNT', structureId: null },
    ],
  });
  expect(r).toEqual({ state: 'REDUCING', held: ['ENVELOPE_DAILY_LOSS', 'RECONCILE_BREAK'], frozen: ['s-2'], readFailed: false });
  expect(allowsNewEntry(r.state)).toBe(false);
});

test('the highest held state wins: HALT over REDUCING', () => {
  const r = tradingStateOf({
    ok: true,
    held: [
      { code: 'RECONCILE_BREAK', scope: 'ACCOUNT', structureId: null },
      { code: 'HALT', scope: 'ACCOUNT', structureId: null },
    ],
  });
  expect(r.state).toBe('HALTED');
});

test('a read that failed reads HALTED', () => {
  expect(tradingStateOf({ ok: false })).toEqual({ state: 'HALTED', held: [], frozen: [], readFailed: true });
});
