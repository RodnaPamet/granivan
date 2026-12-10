// Spec 2.1 and 3.2: only the five ledger roles execute the two write functions; every other
// LOGIN role is refused 42501 calling them; PUBLIC executes nothing in public; both are
// SECURITY DEFINER with a fixed search_path, owned by migrator_<binding>; and no
// application role can write ledger_record or ledger_status directly. (The owner can:
// tamper/owner-can-write.test.ts.)
import { randomUUID } from 'node:crypto';
import { LEDGER_ROLES } from '@granivan/db';
import { BINDINGS, ROLE_BASES, loginRole, migratorRole } from '../../../../packages/db/src/roles.ts';
import { connectAs } from '../../../../tests/helpers/db/harness.ts';
import { pgErrorOf } from '@granivan/db';

jest.setTimeout(60_000);

const APPEND = 'public.ledger_append(text, text, integer, text, text, text, integer)';
const STATUS = 'public.ledger_status_write(text, text, text, bigint, text, timestamp with time zone)';
const isLedgerRole = (b: string) => (LEDGER_ROLES as readonly string[]).includes(b);

async function refused(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (err) {
    return pgErrorOf(err).sqlstate;
  }
}

describe.each(BINDINGS)('%s', (binding) => {
  test('EXECUTE on both write functions is held by exactly the five ledger roles, and PUBLIC holds EXECUTE on nothing in public', async () => {
    await (async () => {
      const c = await connectAs('desk', binding);
      try {
        const roles = ROLE_BASES.map((b) => loginRole(b, binding));
        const rows = await c.query<{ role: string; fn: string; ok: boolean }>(
          `SELECT r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') AS ok
             FROM unnest($1::text[]) AS r(role), unnest($2::text[]) AS f(fn)`,
          [roles, [APPEND, STATUS]],
        );
        for (const r of rows) expect([r.role, r.fn, r.ok]).toEqual([r.role, r.fn, isLedgerRole(r.role.replace(/_(paper|live)$/, ''))]);
        const pub = await c.query<{ fn: string }>(
          `SELECT p.oid::regprocedure::text AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND has_function_privilege('public', p.oid, 'EXECUTE')`,
        );
        expect(pub).toEqual([]);
        const fns = await c.query<{ name: string; secdef: boolean; config: string[]; owner: string }>(
          `SELECT p.proname AS name, p.prosecdef AS secdef, p.proconfig AS config, pg_get_userbyid(p.proowner) AS owner
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('ledger_append', 'ledger_status_write') ORDER BY 1`,
        );
        expect(fns).toEqual(
          ['ledger_append', 'ledger_status_write'].map((name) => ({
            name,
            secdef: true,
            config: ['search_path=pg_catalog, pg_temp'],
            owner: migratorRole(binding),
          })),
        );
      } finally {
        await c.close();
      }
    })();
  });

  test.each(ROLE_BASES.filter((b) => !isLedgerRole(b)))('%s calling either write function is refused 42501', async (base) => {
    const c = await connectAs(base, binding);
    try {
      expect(await refused(c.query(`SELECT * FROM public.ledger_append('system', 'ledger-synthetic', 1, '{}', '[]', $1, 1000)`, [randomUUID()]))).toBe('42501');
      expect(await refused(c.query(`SELECT public.ledger_status_write('system', 't-forbidden', 'SEEN', NULL, NULL, NULL)`))).toBe('42501');
    } finally {
      await c.close();
    }
  });

  test.each(ROLE_BASES)('%s: direct INSERT, UPDATE, DELETE and TRUNCATE on ledger_record and ledger_status are refused 42501', async (base) => {
    const c = await connectAs(base, binding);
    try {
      for (const sql of [
        `INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version, payload, payload_refs, written_at, spool_id)
           VALUES ('system', 999999, repeat('0', 64), repeat('0', 64), 'x', 1, '{}', '[]', clock_timestamp(), '${randomUUID()}')`,
        'UPDATE public.ledger_record SET payload = payload',
        'DELETE FROM public.ledger_record',
        'TRUNCATE public.ledger_record',
        `INSERT INTO public.ledger_status (chain_id, process_name, owner_role, sealer_seen_at, created_at) VALUES ('system', 't-x', 'x', now(), now())`,
        'UPDATE public.ledger_status SET failure_code = NULL',
        'DELETE FROM public.ledger_status',
        'TRUNCATE public.ledger_status',
      ]) {
        expect([sql.slice(0, 40), await refused(c.query(sql))]).toEqual([sql.slice(0, 40), '42501']);
      }
    } finally {
      await c.close();
    }
  });
});
