// The trading-state read (Step 1d item 6a, Hardening; §5.3): TradingTriggerRepository.held
// returns the account's held triggers (a cleared one is not held), and tradingStateOf over
// it reads ACTIVE with none, the highest held otherwise, and HALTED when the read fails or
// is cut short. As validator_paper (it holds) and executor_paper (it clears) on this
// worker's clone; the grants themselves are in authority-grants.test.ts.
import { tradingStateOf } from '@granivan/core';
import { AccountRepository, HELD_TRIGGER_LIMIT, TradingTriggerRepository, type AccountId } from '@granivan/db';
import { connectAs, dbClientAs } from '../helpers/db/harness.ts';

jest.setTimeout(60_000);

async function account(alias: string): Promise<AccountId> {
  const db = dbClientAs('validator', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new Error(alias);
    return found.accountId;
  } finally {
    await db.close();
  }
}

async function readState(accountId: AccountId) {
  const db = dbClientAs('validator', 'paper');
  try {
    const r = await db.transaction((tx) => TradingTriggerRepository.held(tx, accountId));
    return { r, state: r.truncated ? tradingStateOf({ ok: false }) : tradingStateOf({ ok: true, held: r.rows.map((t) => ({ code: t.code, scope: t.scope, structureId: t.structureId })) }) };
  } finally {
    await db.close();
  }
}

test('ACTIVE with none held; REDUCING with one; HALTED with HALT; a cleared trigger is not held', async () => {
  const id = await account('fixture-8');
  const before = await readState(id);
  const own = (codes: readonly string[]) => codes.filter((c) => c.startsWith('TT_'));
  expect(own(before.state.held)).toEqual([]);
  const v = await connectAs('validator', 'paper');
  const e = await connectAs('executor', 'paper');
  try {
    if (before.r.rows.length === 0) expect(before.state.state).toBe('ACTIVE');
    const [reduce] = await v.query<{ trigger_id: string }>(`INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'TT_BREAK', 'ACCOUNT') RETURNING trigger_id`, [id]);
    const one = await readState(id);
    expect(one.state.state).toBe('REDUCING');
    expect(own(one.state.held)).toEqual(['TT_BREAK']);
    const [halt] = await e.query<{ trigger_id: string }>(`INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'HALT', 'ACCOUNT') RETURNING trigger_id`, [id]);
    expect((await readState(id)).state.state).toBe('HALTED');
    await e.query('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND trigger_id = ANY($2::uuid[])', [id, [halt?.trigger_id, reduce?.trigger_id]]);
    const after = await readState(id);
    expect(own(after.state.held)).toEqual([]);
    expect(after.r.rows.some((r) => r.code === 'HALT')).toBe(false);
  } finally {
    await v.close();
    await e.close();
  }
});

test('a read past the bound is cut short and reads HALTED, and so does a read that fails', async () => {
  const id = await account('fixture-8');
  const v = await connectAs('validator', 'paper');
  const e = await connectAs('executor', 'paper');
  try {
    const rows = await v.query<{ trigger_id: string }>(
      `INSERT INTO public.trading_trigger (account_id, code, scope) SELECT $1, 'TT_MANY', 'ACCOUNT' FROM generate_series(1, $2::int) RETURNING trigger_id`,
      [id, HELD_TRIGGER_LIMIT + 1],
    );
    const r = await readState(id);
    expect(r.r.truncated).toBe(true);
    expect(r.state).toEqual({ state: 'HALTED', held: [], frozen: [], readFailed: true });
    await e.query('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND trigger_id = ANY($2::uuid[])', [id, rows.map((x) => x.trigger_id)]);
  } finally {
    await v.close();
    await e.close();
  }
  // A read that fails (here: desk holds no privilege on the table; worker reads it since the
  // owner's ruling of 2026-12-22) is HALTED.
  const db = dbClientAs('desk', 'paper');
  try {
    const failed = await db.transaction((tx) => TradingTriggerRepository.held(tx, id)).then(
      () => tradingStateOf({ ok: true, held: [] }),
      () => tradingStateOf({ ok: false }),
    );
    expect(failed.state).toBe('HALTED');
  } finally {
    await db.close();
  }
});
