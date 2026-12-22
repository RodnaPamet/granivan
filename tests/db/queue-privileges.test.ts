// G48 and spec 2.1 (Step 0f): only the worker reaches the queue, and the worker cannot change it.
// The privileges on every pgboss relation, column and the schema equal PGBOSS_RELATION_GRANTS
// both ways; no application role owns an object there or holds CREATE on the schema, so no
// process can run DDL on the queue at start (pg-boss's own install and migration are off and
// the migration runner installs it). Then the same by behaviour: every other role is refused
// the queue tables, the claim table and the heartbeat functions, and the worker is refused
// CREATE, ALTER, TRUNCATE, a claim DELETE and a direct heartbeat write.
import { PGBOSS_RELATION_GRANTS } from '../../packages/db/src/grants.ts';
import { ROLE_BASES, type RoleBase } from '../../packages/db/src/roles.ts';
import { connectAs, type RoleConnection } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(60_000);

async function withConn<T>(base: RoleBase, fn: (c: RoleConnection) => Promise<T>): Promise<T> {
  const c = await connectAs(base, 'paper');
  try {
    return await fn(c);
  } finally {
    await c.close();
  }
}

const APP_ROLES = new Set<string>([...ROLE_BASES, ...ROLE_BASES.flatMap((b) => [`${b}_paper`, `${b}_live`])]);
const grantee = (name: string) => (name === '-' ? 'PUBLIC' : name);

test('every privilege on a pgboss relation equals the manifest, both ways, and only the worker group holds one', async () => {
  const rows = await withConn('worker', (c) =>
    c.query<{ relation: string; grantee: string; privilege: string }>(
      `SELECT c.relname AS relation, COALESCE(r.rolname, '-') AS grantee, a.privilege_type AS privilege
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(c.relacl) a
         LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'pgboss' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f') AND a.grantee <> c.relowner
        ORDER BY 1, 2, 3`,
    ),
  );
  const actual = rows.map((r) => `${r.relation} ${grantee(r.grantee)} ${r.privilege}`);
  const expected = PGBOSS_RELATION_GRANTS.flatMap((g) => g.worker.map((p) => `${g.relation} worker ${p}`)).sort();
  expect(actual).toEqual(expected);
});

test("the only column privileges in pgboss are the worker's UPDATE on the four version stamps and on the instance row's stopped_on", async () => {
  const rows = await withConn('worker', (c) =>
    c.query<{ relation: string; col: string; grantee: string; privilege: string }>(
      `SELECT c.relname AS relation, at.attname AS col, COALESCE(r.rolname, '-') AS grantee, a.privilege_type AS privilege
         FROM pg_attribute at JOIN pg_class c ON c.oid = at.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(at.attacl) a
         LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'pgboss' AND at.attacl IS NOT NULL ORDER BY 1, 2, 3, 4`,
    ),
  );
  const actual = rows.map((r) => `${r.relation}.${r.col} ${grantee(r.grantee)} ${r.privilege}`);
  const expected = PGBOSS_RELATION_GRANTS.flatMap((g) =>
    Object.entries(g.workerColumns).flatMap(([p, cols]) => (cols ?? []).map((col) => `${g.relation}.${col} worker ${p}`)),
  ).sort();
  expect(actual).toEqual(expected);
});

test('the pgboss schema: USAGE for the worker group alone, CREATE for no application role, and no application role owns an object in it', async () => {
  await withConn('worker', async (c) => {
    const acl = await c.query<{ grantee: string; privilege: string }>(
      `SELECT COALESCE(r.rolname, '-') AS grantee, a.privilege_type AS privilege
         FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'pgboss' AND a.grantee <> n.nspowner ORDER BY 1, 2`,
    );
    expect(acl.map((r) => `${grantee(r.grantee)} ${r.privilege}`)).toEqual(['worker USAGE']);
    const owners = await c.query<{ owner: string }>(
      `SELECT DISTINCT o.rolname AS owner FROM (
           SELECT c.relowner AS own FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'pgboss'
           UNION ALL SELECT p.proowner FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'pgboss'
           UNION ALL SELECT t.typowner FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'pgboss'
           UNION ALL SELECT n.nspowner FROM pg_namespace n WHERE n.nspname = 'pgboss'
         ) x JOIN pg_roles o ON o.oid = x.own`,
    );
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.filter((o) => APP_ROLES.has(o.owner))).toEqual([]);
    const create = await c.query<{ role: string }>(
      `SELECT r.rolname AS role FROM pg_roles r WHERE has_schema_privilege(r.oid, 'pgboss', 'CREATE') AND NOT r.rolsuper`,
    );
    expect(create.filter((r) => APP_ROLES.has(r.role))).toEqual([]);
  });
});

const OTHERS = ROLE_BASES.filter((b) => b !== 'worker');

test.each(OTHERS)('%s is refused the queue tables, the claim table, the heartbeat table and the heartbeat functions', async (base) => {
  await withConn(base, async (c) => {
    for (const sql of [
      'SELECT 1 FROM pgboss.job LIMIT 1',
      'SELECT 1 FROM pgboss.queue LIMIT 1',
      'SELECT 1 FROM public.job_idempotency LIMIT 1',
      'SELECT 1 FROM public.worker_heartbeat LIMIT 1',
      `SELECT public.worker_heartbeat_record('sample-daily-seal', '00000000-0000-4000-8000-000000000001')`,
      `SELECT public.worker_heartbeat_watch('sample-daily-seal')`,
      `SELECT pgboss.create_queue('t-x', '{}'::jsonb)`,
    ]) {
      expect(`${sql}: ${(await refusalOf(c.query(sql))).sqlstate}`).toBe(`${sql}: 42501`);
    }
  });
});

test('the worker cannot create, alter or truncate in pgboss, delete a claim, or write a heartbeat row directly', async () => {
  await withConn('worker', async (c) => {
    for (const sql of [
      'CREATE TABLE pgboss.t_planted (x int)',
      'CREATE FUNCTION pgboss.f_planted() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$',
      'ALTER TABLE pgboss.job ADD COLUMN planted int',
      'TRUNCATE pgboss.job',
      'CREATE TABLE public.t_planted (x int)',
      'DELETE FROM public.job_idempotency',
      `INSERT INTO public.worker_heartbeat (process_name, job_class) VALUES ('worker-paper', 'planted')`,
      `UPDATE public.worker_heartbeat SET last_finished_at = now()`,
      `UPDATE pgboss.version SET version = 1`,
      `UPDATE pgboss.instance SET heartbeat_on = now()`,
    ]) {
      expect(`${sql}: ${(await refusalOf(c.query(sql))).sqlstate}`).toBe(`${sql}: 42501`);
    }
  });
});
