// Step 0f, spec 2.1.3 (T1): the queue schema the migrate command installed equals what the pinned
// pg-boss installs. On an empty scratch database, migrator_paper creates the schema and runs
// pg-boss's own construction plan as pg-boss would (wrapped in its transaction), then the
// partition trailer; the catalogue fingerprint of `pgboss` (relations, columns, defaults,
// indexes, constraints, functions, types, triggers, the version row) equals the one of this
// worker's migrated clone. A version bump without a new migration changes the plan, so this
// fails. Grants are left out here: tests/db/queue-privileges.test.ts compares them.
// Planted: a clone with one index dropped, and one with an extra column, are each reported.
import { PARTITION_TRAILER } from '../../scripts/queue/lib/pgboss-migration.ts';
import { constructionPlan, PGBOSS_SCHEMA_VERSION } from '../../scripts/queue/lib/pgboss-plans.ts';
import { testDatabase, type RoleConnection } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

async function fingerprint(c: RoleConnection): Promise<string[]> {
  const q = async (sql: string) => (await c.query<{ line: string }>(sql)).map((r) => r.line);
  const ns = `(SELECT oid FROM pg_namespace WHERE nspname = 'pgboss')`;
  return [
    ...(await q(`SELECT 'rel ' || c.relname || ' ' || c.relkind::text || ' ' || COALESCE(pg_get_expr(c.relpartbound, c.oid), '') AS line
       FROM pg_class c WHERE c.relnamespace = ${ns} AND c.relkind <> 'i' ORDER BY 1`)),
    ...(await q(`SELECT 'col ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull
         || ' ' || COALESCE(pg_get_expr(d.adbin, d.adrelid), '') AS line
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE c.relnamespace = ${ns} AND c.relkind IN ('r', 'p', 'v') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1`)),
    ...(await q(`SELECT 'idx ' || pg_get_indexdef(i.indexrelid) AS line FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
       WHERE c.relnamespace = ${ns} ORDER BY 1`)),
    ...(await q(`SELECT 'con ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) AS line
       FROM pg_constraint WHERE connamespace = ${ns} ORDER BY 1`)),
    ...(await q(`SELECT 'fn ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || md5(pg_get_functiondef(p.oid)) AS line
       FROM pg_proc p WHERE p.pronamespace = ${ns} ORDER BY 1`)),
    ...(await q(`SELECT 'type ' || t.typname || ' ' || t.typtype::text || ' ' || COALESCE((SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
         FROM pg_enum e WHERE e.enumtypid = t.oid), '') AS line
       FROM pg_type t WHERE t.typnamespace = ${ns} AND t.typtype IN ('e', 'd', 'c') AND t.typrelid = 0 ORDER BY 1`)),
    ...(await q(`SELECT 'trg ' || tgrelid::regclass::text || ' ' || pg_get_triggerdef(t.oid) AS line FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = ${ns} AND NOT t.tgisinternal ORDER BY 1`)),
    ...(await q(`SELECT 'version ' || version::text AS line FROM pgboss.version`)),
  ];
}

test('the migrated pgboss schema equals a fresh install of the pinned pg-boss; a dropped index and an extra column are reported', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const migrated = await fingerprint(await t.superuserOn(testDatabase('paper')));
    expect(migrated).toContain(`version ${String(PGBOSS_SCHEMA_VERSION)}`);
    expect(migrated.filter((l) => /^rel queue_stats_\d{8} /.test(l))).toEqual([]);

    const fresh = await t.scratchDatabase(
      'paper',
      async (db) => {
        const m = await t.migrator('paper', db);
        await m.query('CREATE SCHEMA pgboss');
        await m.query(constructionPlan());
        await m.query(PARTITION_TRAILER);
        return fingerprint(m);
      },
      { empty: true },
    );
    expect(fresh).toEqual(migrated);

    const planted = await t.scratchDatabase('paper', async (db) => {
      const su = await t.superuserOn(db);
      const idx = (await su.query<{ name: string }>(`SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'pgboss' AND indexname NOT LIKE '%pkey' ORDER BY 1 LIMIT 1`))[0]?.name;
      await su.query(`DROP INDEX pgboss.${idx as string}`);
      await su.query('ALTER TABLE pgboss.queue ADD COLUMN planted int');
      return fingerprint(su);
    });
    const missing = migrated.filter((l) => !planted.includes(l));
    const extra = planted.filter((l) => !migrated.includes(l));
    expect(missing.filter((l) => l.startsWith('idx '))).toHaveLength(1);
    expect(extra).toEqual(['col queue.planted integer false ']);
  });
});
