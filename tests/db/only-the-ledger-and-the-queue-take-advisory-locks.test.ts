// Step 0H-review, G25: ledger_append serialises a chain on an advisory lock key, so a role
// that could take that key could hold every sealer of the chain at its lock timeout and
// turn the ledger UNWRITABLE. PUBLIC loses EXECUTE on every advisory locking function and
// on the large-object creators (bytes outside every table and the grant manifest); the
// worker keeps the two bigint transaction locks pg-boss takes, and the migrator the three
// its runner and ledger_append take (scripts/db/lib/database-acl.ts). Checked as each
// role on the harness clones (copied from the template, where the harness applies the ACL)
// and, read-only, on the real granivan_paper and granivan_live the bootstrap set up.
import { LARGE_OBJECT_CREATORS, LOCKING_FUNCTIONS, lockingFunctionGrants } from '../../scripts/db/lib/database-acl.ts';
import { BINDINGS, ROLE_BASES, loginRole, type Binding, type RoleBase } from '../../packages/db/src/roles.ts';
import { connectAs, realDatabase } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(120_000);

/** A call of each function with literal arguments of its signature. */
function callOf(signature: string): string {
  const name = signature.slice(0, signature.indexOf('('));
  const args = signature.slice(signature.indexOf('(') + 1, -1);
  const literal: Record<string, string> = { bigint: '1::bigint', integer: '1', oid: '0::oid', bytea: "'\\x00'::bytea", text: "'/dev/null'" };
  return `SELECT pg_catalog.${name}(${args === '' ? '' : args.split(', ').map((a) => literal[a] ?? 'NULL').join(', ')})`;
}

function mayExecute(base: RoleBase, binding: Binding, fn: string): boolean {
  return lockingFunctionGrants(binding).some((g) => g.fn === fn && g.role === base);
}

describe.each(BINDINGS)('%s', (binding) => {
  test.each(ROLE_BASES)('%s: a locking function it is not granted, and every large-object creator, are refused 42501', async (base) => {
    const c = await connectAs(base, binding);
    try {
      const all = [...LOCKING_FUNCTIONS, ...LARGE_OBJECT_CREATORS] as readonly string[];
      const seen: [string, string][] = [];
      for (const fn of all) {
        await c.query('BEGIN');
        try {
          await c.query(callOf(fn));
          seen.push([fn, 'allowed']);
        } catch (err) {
          seen.push([fn, (err as { code?: string }).code ?? String(err)]);
        } finally {
          await c.query('ROLLBACK');
        }
      }
      expect(seen).toEqual(all.map((fn) => [fn, mayExecute(base, binding, fn) ? 'allowed' : '42501']));
    } finally {
      await c.close();
    }
  });

  test("the worker cannot take a two-integer key, the space of the ledger's chain lock: refused 42501", async () => {
    const c = await connectAs('worker', binding);
    try {
      expect((await refusalOf(c.query('SELECT pg_catalog.pg_advisory_xact_lock(1818584167, 1)'))).sqlstate).toBe('42501');
    } finally {
      await c.close();
    }
  });

  test('the real database carries the same ACL (read-only, as the worker)', async () => {
    const c = await connectAs('worker', binding, realDatabase(binding));
    try {
      const rows = await c.query<{ sig: string; acl: string | null }>(
        `SELECT p.oid::regprocedure::text AS sig, p.proacl::text AS acl FROM pg_catalog.pg_proc p
          WHERE p.pronamespace = 'pg_catalog'::regnamespace AND p.proname = ANY($1) ORDER BY 1`,
        [[...new Set([...LOCKING_FUNCTIONS, ...LARGE_OBJECT_CREATORS].map((f) => f.slice(0, f.indexOf('('))))]],
      );
      const publicExecutes = rows.filter((r) => r.acl === null || /(^|[{,])=X/.test(r.acl)).map((r) => r.sig);
      expect(publicExecutes.filter((s) => !s.startsWith('pg_advisory_unlock'))).toEqual([]);
      const worker = rows.filter((r) => r.acl?.includes('worker=X') === true).map((r) => r.sig).sort();
      expect(worker).toEqual(['pg_advisory_xact_lock(bigint)', 'pg_try_advisory_xact_lock(bigint)']);
      expect(rows.filter((r) => r.acl?.includes(`${loginRole('desk', binding)}=X`) === true)).toEqual([]);
    } finally {
      await c.close();
    }
  });
});
