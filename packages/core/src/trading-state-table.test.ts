// §5.4 as one table and §5.5's catalog (Step 1g items 5 and 9).
import { STATE_ALLOWS, TRIGGER_CATALOG, allows, tradingStateOf } from './trading-state.ts';

test('§5.4 row by row', () => {
  expect(STATE_ALLOWS.NEW_ENTRY).toEqual({ ACTIVE: true, REDUCING: false, HALTED: false, FROZEN: false, SEND_BLOCKED: false });
  expect(STATE_ALLOWS.AUTOMATIC_EXIT).toEqual({ ACTIVE: true, REDUCING: true, HALTED: false, FROZEN: false, SEND_BLOCKED: false });
  expect(STATE_ALLOWS.RECONCILER_PROFIT_TAKE).toEqual({ ACTIVE: true, REDUCING: true, HALTED: false, FROZEN: false, SEND_BLOCKED: false });
  expect(STATE_ALLOWS.CANCEL_WORKING_ENTRY).toEqual({ ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false });
  expect(STATE_ALLOWS.OWNER_CLOSE).toEqual({ ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false });
  expect(STATE_ALLOWS.FLATTEN).toEqual({ ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false });
  expect(Object.isFrozen(STATE_ALLOWS)).toBe(true);
});

test('every column that applies must allow the action', () => {
  expect(allows('AUTOMATIC_EXIT', { state: 'REDUCING', frozen: false, sendBlocked: false })).toBe(true);
  expect(allows('AUTOMATIC_EXIT', { state: 'REDUCING', frozen: true, sendBlocked: false })).toBe(false);
  expect(allows('CANCEL_WORKING_ENTRY', { state: 'HALTED', frozen: true, sendBlocked: false })).toBe(true);
  expect(allows('CANCEL_WORKING_ENTRY', { state: 'ACTIVE', frozen: false, sendBlocked: true })).toBe(false);
  expect(allows('NEW_ENTRY', { state: 'ACTIVE', frozen: false, sendBlocked: false })).toBe(true);
});

describe('each wired trigger, held alone, sets its §5.5 state; the state is the highest held', () => {
  const codes = Object.keys(TRIGGER_CATALOG) as (keyof typeof TRIGGER_CATALOG)[];
  test.each(codes)('%s', (code) => {
    expect(tradingStateOf({ ok: true, held: [{ code, scope: 'ACCOUNT', structureId: null }] }).state).toBe(TRIGGER_CATALOG[code].sets);
  });
  test('no automatic trigger sets HALTED: every one but HALT, held together, reads REDUCING', () => {
    const automatic = codes.filter((c) => c !== 'HALT');
    expect(automatic.length).toBeGreaterThanOrEqual(8);
    const r = tradingStateOf({ ok: true, held: automatic.map((code) => ({ code, scope: 'ACCOUNT' as const, structureId: null })) });
    expect([r.state, r.held]).toEqual(['REDUCING', [...automatic].sort()]);
  });
  test('HALT beside any of them reads HALTED; none reads ACTIVE; a failed read reads HALTED', () => {
    expect(tradingStateOf({ ok: true, held: [{ code: 'CLOCK_SKEW', scope: 'ACCOUNT', structureId: null }, { code: 'HALT', scope: 'ACCOUNT', structureId: null }] }).state).toBe('HALTED');
    expect(tradingStateOf({ ok: true, held: [] }).state).toBe('ACTIVE');
    expect(tradingStateOf({ ok: false }).state).toBe('HALTED');
  });
});
