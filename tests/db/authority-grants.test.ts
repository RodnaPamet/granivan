// §3.4 and OD-88 on the real migrations: desk and worker hold no write on any authority
// table (the fixtures stand in for the tables later steps build), and the guard finds
// nothing. The planted migrations that must pass or fail the guard are in
// tests/tamper/authority-grant-planted.test.ts.
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { connectAs } from '../helpers/db/harness.ts';
import { AUTHORITY_TABLES, authorityGrantViolations, defaultGuardedRoles } from '../guards/lib/authority-grants.ts';

jest.setTimeout(30_000);

// trading_trigger is built (Step 1d); the other tables are still the fixtures' stand-ins.
const WRITES = {
  INSERT: (t: string) =>
    t === 'trading_trigger'
      ? `INSERT INTO public.trading_trigger (account_id, code, scope) SELECT account_id, 'HALT', 'ACCOUNT' FROM public.account LIMIT 1`
      : `INSERT INTO public.${t} (id) VALUES (1)`,
  UPDATE: (t: string) => (t === 'trading_trigger' ? `UPDATE public.trading_trigger SET cleared_at = now()` : `UPDATE public.${t} SET id = 2`),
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
          let state: string | null = 'not refused';
          try {
            await c.query(sql(table));
          } catch (err) {
            state = sqlstateOf(err);
          }
          // worker INSERT into trading_trigger is also refused today: Step 1g0 grants it (OD-88 permits one).
          expect([table, privilege, state]).toEqual([table, privilege, '42501']);
        }
      }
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
});
