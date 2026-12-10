// Spec 2.1.4, 2.2 and 3.2: every function in public is on exactly one of the two manifest
// lists, or executable by no role; invoker entries are not SECURITY DEFINER; and the three
// hash functions turn text into bytes only through convert_to, never a bytea cast.
import { INVOKER_FUNCTION_GRANTS, SECURITY_DEFINER_FUNCTIONS } from '@granivan/db';
import { withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

// Step 0f adds the pgboss schema, whose functions the worker may execute two of.
test('every executable function in public and pgboss is on exactly one list; invoker entries have prosecdef false', async () => {
  await withConn('desk', 'paper', async (c) => {
    const fns = await c.query<{ schema: string; name: string; args: string; secdef: boolean; anyone: boolean }>(
      `SELECT n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef AS secdef,
              EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner AND a.privilege_type = 'EXECUTE') AS anyone
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'pgboss') ORDER BY 1, 2`,
    );
    const key = (f: { schema: string; name: string; args?: string; identityArgs?: string }) => `${f.schema}.${f.name}(${f.args ?? f.identityArgs})`;
    const secdef = new Set(SECURITY_DEFINER_FUNCTIONS.map(key));
    const invoker = new Set(INVOKER_FUNCTION_GRANTS.map(key));
    for (const f of fns) {
      const k = key(f);
      const lists = Number(secdef.has(k)) + Number(invoker.has(k));
      expect([k, lists <= 1, f.anyone ? lists === 1 : true]).toEqual([k, true, true]);
      if (invoker.has(k)) expect([k, f.secdef]).toEqual([k, false]);
      if (secdef.has(k)) expect([k, f.secdef]).toEqual([k, true]);
    }
    expect(fns.map(key).filter((k) => invoker.has(k)).sort()).toEqual([...invoker].sort());
  });
});

test('the hash functions use convert_to and no ::bytea', async () => {
  await withConn('desk', 'paper', async (c) => {
    const defs = await c.query<{ name: string; def: string }>(
      `SELECT p.proname AS name, pg_get_functiondef(p.oid) AS def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('ledger_hash_field', 'ledger_record_hash', 'ledger_instant_text') ORDER BY 1`,
    );
    expect(defs.map((d) => d.name)).toEqual(['ledger_hash_field', 'ledger_instant_text', 'ledger_record_hash']);
    for (const d of defs.filter((x) => x.name !== 'ledger_instant_text')) {
      expect([d.name, d.def.includes('convert_to('), /::bytea/i.test(d.def)]).toEqual([d.name, true, false]);
    }
    expect(/::bytea/i.test(defs.find((d) => d.name === 'ledger_instant_text')?.def ?? '')).toBe(false);
  });
});
