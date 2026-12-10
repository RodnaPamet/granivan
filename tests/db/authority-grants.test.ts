// §3.4 and OD-88 on the real migrations: desk and worker hold no write on any authority
// table (the fixtures stand in for the tables later steps build), and the guard finds
// nothing. The planted migrations that must pass or fail the guard are in
// tests/tamper/authority-grant-planted.test.ts.
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { connectAs } from '../helpers/db/harness.ts';
import { AUTHORITY_TABLES, authorityGrantViolations, defaultGuardedRoles } from '../guards/lib/authority-grants.ts';

jest.setTimeout(30_000);

const WRITES = {
  INSERT: (t: string) => `INSERT INTO public.${t} (id) VALUES (1)`,
  UPDATE: (t: string) => `UPDATE public.${t} SET id = 2`,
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
          // worker INSERT into trading_trigger is also refused today: no grant exists yet (OD-88 permits one).
          expect([table, privilege, state]).toEqual([table, privilege, '42501']);
        }
      }
    } finally {
      await c.close();
    }
  });
});
