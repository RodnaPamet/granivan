// The pg-boss migration generator (Step 0f, spec 2.1.3):
// - the committed install migration is exactly what the generator writes from the pinned
//   pg-boss, so the queue schema in every database is pg-boss's own plan, unwrapped;
// - the newest committed queue migration records the schema version the pinned pg-boss
//   expects, so a pg-boss bump without a --bump migration fails here (and at start,
//   QUEUE_SCHEMA_MISMATCH);
// - a plan whose transaction wrapper changed, or that holds a statement which cannot run in
//   the runner's transaction, is refused.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getConstructionPlans } from 'pg-boss';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { installMigration, PGBOSS_SCHEMA, storedSchemaVersion, unwrapPlan } from './pgboss-migration.ts';

const pkg = createRequire(__filename)('pg-boss/package.json') as { version: string; pgboss: { schema: number } };
const MIGRATIONS = path.join(REPO_ROOT, 'prisma/migrations');
const queueDirs = () => readdirSync(MIGRATIONS).filter((d) => /^\d{14}_queue_pgboss_/.test(d)).sort();
const read = (d: string) => readFileSync(path.join(MIGRATIONS, d, 'migration.sql'), 'utf8');

test('the committed install migration is the generator output for the pinned pg-boss, byte for byte', () => {
  const install = queueDirs()[0];
  expect(install).toBe('20261210210100_queue_pgboss_schema');
  const generated = installMigration(getConstructionPlans(PGBOSS_SCHEMA, { createSchema: false }), pkg.version, pkg.pgboss.schema).sql;
  expect(read(install as string)).toBe(generated);
});

test('the newest queue migration records the schema version the pinned pg-boss expects', () => {
  const versions = queueDirs().map((d) => storedSchemaVersion(read(d)));
  expect(versions.every((v) => v !== null)).toBe(true);
  expect(Math.max(...(versions as number[]))).toBe(pkg.pgboss.schema);
});

const WRAPPED = (body: string) => `BEGIN;\nSET LOCAL lock_timeout = 30000;\nSET LOCAL idle_in_transaction_session_timeout = 30000;\n${body}\nCOMMIT;\n`;
const codeOf = (f: () => unknown) => {
  try {
    f();
    return 'accepted';
  } catch (e) {
    return (e as { code?: string }).code;
  }
};

test('the wrapper is removed and the body kept', () => {
  expect(unwrapPlan(WRAPPED('CREATE TABLE pgboss.t (x int);'))).toBe('CREATE TABLE pgboss.t (x int);\n');
});

test.each([
  ['a changed lock timeout', 'BEGIN;\nSET LOCAL lock_timeout = 1000;\nSET LOCAL idle_in_transaction_session_timeout = 30000;\nSELECT 1;\nCOMMIT;\n', 'PGBOSS_PLAN_SHAPE_CHANGED'],
  ['no BEGIN', 'SET LOCAL lock_timeout = 30000;\nSELECT 1;\nCOMMIT;\n', 'PGBOSS_PLAN_SHAPE_CHANGED'],
  ['no COMMIT', 'BEGIN;\nSET LOCAL lock_timeout = 30000;\nSET LOCAL idle_in_transaction_session_timeout = 30000;\nSELECT 1;\n', 'PGBOSS_PLAN_SHAPE_CHANGED'],
  ['a COMMIT inside', WRAPPED('SELECT 1;\nCOMMIT;\nSELECT 2;'), 'PGBOSS_PLAN_NOT_TRANSACTIONAL'],
  ['a concurrent index', WRAPPED('CREATE INDEX CONCURRENTLY i ON pgboss.job (id);'), 'PGBOSS_PLAN_NOT_TRANSACTIONAL'],
] as const)('refused: %s', (_why, plan, code) => {
  expect(codeOf(() => unwrapPlan(plan))).toBe(code);
});
