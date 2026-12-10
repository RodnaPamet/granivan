// Step 0c, item 4 (schema hygiene) and item 7 (money in the database): no application
// role can create an object in any schema, temporary ones included, or reach the
// maintenance databases; and the catalog (pg_attribute: information_schema shows a role
// only the columns it may use) holds no float column and no narrow integer
// money column, so raw SQL in a migration cannot slip one past the Prisma-schema guard.
import { BINDINGS } from '../../packages/db/src/roles.ts';
import { connectAs, testDatabase } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';
import { isMoneyName } from '../guards/lib/db-money-columns.ts';

jest.setTimeout(30_000);

const CREATES = [
  'CREATE FUNCTION public.f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$',
  'CREATE TEMP TABLE t (id int)',
  'CREATE FUNCTION pg_temp.f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$',
  'CREATE SCHEMA s',
  'CREATE TABLE public.t (id int)',
  'CREATE VIEW public.v AS SELECT 1 AS one',
];

describe.each(BINDINGS)('%s', (binding) => {
  test.each(['desk', 'worker', 'model_read', 'executor'] as const)('%s cannot create an object anywhere (42501)', async (base) => {
    const c = await connectAs(base, binding);
    try {
      for (const sql of CREATES) expect([sql, (await refusalOf(c.query(sql))).sqlstate]).toEqual([sql, '42501']);
    } finally {
      await c.close();
    }
  });

  test.each(['postgres', 'template1'])('desk cannot connect to %s (42501)', async (name) => {
    const r = await refusalOf(connectAs('desk', binding, { name, binding }));
    expect(r.sqlstate).toBe('42501');
    expect(r.message).toMatch(/permission denied for database/);
  });

  test('no float or money-typed column, and no integer or smallint money column, in any schema', async () => {
    const c = await connectAs('desk', binding, testDatabase(binding));
    try {
      const cols = await c.query<{ table_name: string; column_name: string; data_type: string }>(
        `SELECT c.relname AS table_name, a.attname AS column_name, format_type(a.atttypid, NULL) AS data_type
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND a.attnum > 0 AND NOT a.attisdropped`,
      );
      expect(cols.length).toBeGreaterThan(10);
      const bad = cols.filter(
        (c2) =>
          ['real', 'double precision', 'money'].includes(c2.data_type) ||
          (['integer', 'smallint', 'numeric'].includes(c2.data_type) && isMoneyName(c2.column_name)),
      );
      expect(bad).toEqual([]);
    } finally {
      await c.close();
    }
  });
});
