// §3.4 and OD-88 on the real migrations: desk and worker hold no write on any authority
// table (the fixtures stand in for the tables later steps build), except the one OD-88
// permits: worker INSERT on trading_trigger (Step 1g0, its calendar hold), never UPDATE,
// DELETE or TRUNCATE; and the guard finds nothing. The planted migrations that must pass or fail the guard are in
// tests/tamper/authority-grant-planted.test.ts.
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { connectAs } from '../helpers/db/harness.ts';
import { AUTHORITY_TABLES, authorityGrantViolations, defaultGuardedRoles } from '../guards/lib/authority-grants.ts';

jest.setTimeout(30_000);

// trading_trigger is built (Step 1d) and ladder_state (Step 1g); the other tables are still the
// fixtures' stand-ins. The ladder row a desk or worker would write is a well-formed one: the
// refusal is the grant's, not a constraint's (Step 1g Hardening).
const LADDER_ROW = `SELECT account_id, 'ibkr', 'spy-skeleton', repeat('a', 64), '{}' FROM public.account LIMIT 1`;
const WRITES = {
  INSERT: (t: string) =>
    t === 'trading_trigger'
      ? `INSERT INTO public.trading_trigger (account_id, code, scope) SELECT account_id, 'DATA_STALE', 'ACCOUNT' FROM public.account LIMIT 1`
      : t === 'ladder_state'
        ? `INSERT INTO public.ladder_state (account_id, venue, strategy, command_id, body) ${LADDER_ROW}`
        : `INSERT INTO public.${t} (id) VALUES (1)`,
  UPDATE: (t: string) =>
    t === 'trading_trigger' ? `UPDATE public.trading_trigger SET cleared_at = now()` : t === 'ladder_state' ? `UPDATE public.ladder_state SET body = 'x'` : `UPDATE public.${t} SET id = 2`,
  DELETE: (t: string) => `DELETE FROM public.${t}`,
  TRUNCATE: (t: string) => `TRUNCATE public.${t}`,
};

describe.each(BINDINGS)('%s', (binding) => {
  test('the authority-grant guard finds no violation in the migrations as built', async () => {
    const c = await connectAs('desk', binding);
    try {
      expect(await authorityGrantViolations(c, defaultGuardedRoles(binding))).toEqual([]);
    } finally {
      await c.close();
    }
  });

  test.each(['desk', 'worker'] as const)('%s writing any authority fixture is refused with 42501', async (base) => {
    const c = await connectAs(base, binding);
    try {
      for (const table of AUTHORITY_TABLES) {
        for (const [privilege, sql] of Object.entries(WRITES)) {
          // Each write in its own transaction, rolled back: a granted one leaves no row behind.
          let state: string | null = null;
          await c.query('BEGIN');
          try {
            await c.query(sql(table));
          } catch (err) {
            state = sqlstateOf(err);
          } finally {
            await c.query('ROLLBACK');
          }
          // The one exception (Step 1g0, OD-88): worker inserts a hold into trading_trigger.
          const granted = base === 'worker' && table === 'trading_trigger' && privilege === 'INSERT';
          expect([table, privilege, state]).toEqual([table, privilege, granted ? null : '42501']);
        }
      }
    } finally {
      await c.close();
    }
  });

  // Step 1g (§5.3): only the owner sets HALTED, and only executor holds HALT for the owner.
  // The worker and the validator may insert a hold, never this one.
  test.each(['worker', 'validator'] as const)('%s inserting the HALT trigger is refused', async (base) => {
    const c = await connectAs(base, binding);
    try {
      await c.query('BEGIN');
      let state: string | null = null;
      try {
        await c.query(`INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ('no-such-account', 'HALT', 'ACCOUNT')`);
      } catch (err) {
        state = sqlstateOf(err);
      } finally {
        await c.query('ROLLBACK');
      }
      expect(state).toBe('42501');
    } finally {
      await c.close();
    }
  });
});

// Step 1d (item 6a, §3.4): validator and executor insert the holds they detect; only executor
// clears one; nobody deletes one; the database stamps held_at, held_by, cleared_at and cleared_by.
describe.each(['paper'] as const)('trading_trigger in the %s clone', (binding) => {
  const accountOf = async (c: Awaited<ReturnType<typeof connectAs>>, alias: string): Promise<string> => {
    const rows = await c.query<{ account_id: string }>('SELECT account_id FROM public.account WHERE alias = $1', [alias]);
    return rows[0]?.account_id ?? '';
  };

  test('validator and executor hold; only executor clears; a cleared hold is final; nobody deletes', async () => {
    const validator = await connectAs('validator', binding);
    const executor = await connectAs('executor', binding);
    try {
      const accountId = await accountOf(validator, 'fixture-5');
      const held = await validator.query<{ trigger_id: string }>(
        `INSERT INTO public.trading_trigger (account_id, code, scope, held_at, held_by) VALUES ($1, 'ENVELOPE_DAILY_LOSS', 'ACCOUNT', '2000-01-01', 'someone')
         RETURNING trigger_id`,
        [accountId],
      ).catch((err: unknown) => sqlstateOf(err));
      // The stamps are not the caller's: held_at and held_by have no INSERT grant.
      expect(held).toBe('42501');
      const rows = await validator.query<{ trigger_id: string }>(
        `INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'ENVELOPE_DAILY_LOSS', 'ACCOUNT') RETURNING trigger_id`,
        [accountId],
      );
      const id = rows[0]?.trigger_id ?? '';
      const read = await executor.query<{ held_by: string; cleared_at: Date | null; held_at: Date }>(
        'SELECT held_by, cleared_at, held_at FROM public.trading_trigger WHERE trigger_id = $1',
        [id],
      );
      expect([read[0]?.held_by, read[0]?.cleared_at]).toEqual([`validator_${binding}`, null]);
      const vClear = await validator.query('UPDATE public.trading_trigger SET cleared_at = now() WHERE trigger_id = $1', [id]).catch((err: unknown) => sqlstateOf(err));
      expect(vClear).toBe('42501');
      await executor.query('UPDATE public.trading_trigger SET cleared_at = now() WHERE trigger_id = $1', [id]);
      const cleared = await executor.query<{ cleared_by: string }>('SELECT cleared_by FROM public.trading_trigger WHERE trigger_id = $1', [id]);
      expect(cleared[0]?.cleared_by).toBe(`executor_${binding}`);
      const again = await executor.query('UPDATE public.trading_trigger SET cleared_at = now() WHERE trigger_id = $1', [id]).catch((err: unknown) => sqlstateOf(err));
      expect(again).toBe('23001');
      const del = await executor.query('DELETE FROM public.trading_trigger WHERE trigger_id = $1', [id]).catch((err: unknown) => sqlstateOf(err));
      expect(del).toBe('42501');
    } finally {
      await validator.close();
      await executor.close();
    }
  });

  // Step 1g0 (item 7, OD-88): worker places a hold and cannot clear, delete or forge one; it
  // reads the held rows (the owner's ruling of 2026-12-22) so it places a code once.
  test('worker inserts a hold, stamped by the database, reads it, and is refused when it clears or deletes one', async () => {
    const worker = await connectAs('worker', binding);
    const executor = await connectAs('executor', binding);
    try {
      const accountId = await accountOf(worker, 'hold-7');
      expect(accountId).not.toBe('');
      await worker.query(`INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'CALENDAR_NOT_COVERED', 'ACCOUNT')`, [accountId]);
      const rows = await executor.query<{ trigger_id: string; held_by: string; cleared_at: Date | null }>(
        'SELECT trigger_id, held_by, cleared_at FROM public.trading_trigger WHERE account_id = $1',
        [accountId],
      );
      expect(rows.map((r) => [r.held_by, r.cleared_at])).toEqual([[`worker_${binding}`, null]]);
      const id = rows[0]?.trigger_id ?? '';
      const refused = async (text: string, values: unknown[]) => worker.query(text, values).then(() => 'not refused', (err: unknown) => sqlstateOf(err));
      // The worker reads the row it held (SELECT, 2026-12-22), and nothing more of the row is its own.
      expect(await worker.query<{ code: string }>('SELECT code FROM public.trading_trigger WHERE trigger_id = $1', [id])).toEqual([{ code: 'CALENDAR_NOT_COVERED' }]);
      // The stamps are not the worker's; nor is a clear or a delete.
      expect(await refused(`INSERT INTO public.trading_trigger (account_id, code, scope, held_by) VALUES ($1, 'CALENDAR_NOT_COVERED', 'ACCOUNT', 'someone')`, [accountId])).toBe('42501');
      expect(await refused(`INSERT INTO public.trading_trigger (account_id, code, scope, cleared_at) VALUES ($1, 'CALENDAR_NOT_COVERED', 'ACCOUNT', now())`, [accountId])).toBe('42501');
      expect(await refused('UPDATE public.trading_trigger SET cleared_at = now() WHERE trigger_id = $1', [id])).toBe('42501');
      expect(await refused('UPDATE public.trading_trigger SET code = code WHERE trigger_id = $1', [id])).toBe('42501');
      expect(await refused('DELETE FROM public.trading_trigger WHERE trigger_id = $1', [id])).toBe('42501');
      expect(await refused('TRUNCATE public.trading_trigger', [])).toBe('42501');
      const after = await executor.query<{ cleared_at: Date | null }>('SELECT cleared_at FROM public.trading_trigger WHERE trigger_id = $1', [id]);
      expect(after.map((r) => r.cleared_at)).toEqual([null]);
    } finally {
      await worker.close();
      await executor.close();
    }
  });
});
