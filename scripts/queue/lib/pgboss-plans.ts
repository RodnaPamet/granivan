// The one file of the migration generator that loads pg-boss (Step 0f; local/single-import-seam):
// the pinned package's version, the schema version it expects, and its plans.
import { createRequire } from 'node:module';
import { getConstructionPlans, getMigrationPlans } from 'pg-boss';
import { PGBOSS_SCHEMA } from './pgboss-migration.ts';

const pkg = createRequire(import.meta.url)('pg-boss/package.json') as { version: string; pgboss: { schema: number } };

export const PGBOSS_PACKAGE_VERSION: string = pkg.version;
/** The pgboss.version a database must hold for the pinned package. */
export const PGBOSS_SCHEMA_VERSION: number = pkg.pgboss.schema;

/** pg-boss's own install of the schema's contents, wrapped in its transaction (createSchema off). */
export function constructionPlan(): string {
  return getConstructionPlans(PGBOSS_SCHEMA, { createSchema: false });
}

export function migrationPlan(fromVersion: number): string {
  return getMigrationPlans(PGBOSS_SCHEMA, fromVersion);
}
