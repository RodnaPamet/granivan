// Writes the pg-boss schema migration (Step 0f, spec 2.1.3).
//   --install  the first file, from getConstructionPlans; refuses if any queue migration exists
//   --bump     a new file from getMigrationPlans(<stored version>), when pg-boss's schema moved
// It never edits an existing file: 0c's runner refuses an applied file whose hash changed.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConstructionPlans, getMigrationPlans } from 'pg-boss';
import { bumpMigration, installMigration, PGBOSS_SCHEMA, storedSchemaVersion } from './lib/pgboss-migration.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS = path.join(ROOT, 'prisma/migrations');
const pkg = createRequire(import.meta.url)('pg-boss/package.json') as { version: string; pgboss: { schema: number } };

function queueMigrations(): string[] {
  return readdirSync(MIGRATIONS).filter((d) => /^\d{14}_queue_pgboss_/.test(d)).sort();
}

function stamp(): string {
  const last = readdirSync(MIGRATIONS).filter((d) => /^\d{14}_/.test(d)).sort().pop() ?? '00000000000000';
  return String(BigInt(last.slice(0, 14)) + 100n);
}

function write(dir: string, sql: string): void {
  const target = path.join(MIGRATIONS, dir);
  if (existsSync(target)) throw new Error(`${dir} exists; a queue migration is never rewritten`);
  mkdirSync(target);
  writeFileSync(path.join(target, 'migration.sql'), sql);
  process.stdout.write(`wrote prisma/migrations/${dir}/migration.sql\n`);
}

const mode = process.argv[2];
const existing = queueMigrations();
if (mode === '--install') {
  if (existing.length > 0) throw new Error(`queue migrations exist (${existing.join(', ')}); use --bump`);
  write(`${stamp()}_queue_pgboss_schema`, installMigration(getConstructionPlans(PGBOSS_SCHEMA, { createSchema: false }), pkg.version, pkg.pgboss.schema).sql);
} else if (mode === '--bump') {
  const versions = existing.map((d) => storedSchemaVersion(readFileSync(path.join(MIGRATIONS, d, 'migration.sql'), 'utf8')));
  const stored = Math.max(...versions.map((v) => v ?? 0));
  if (stored === pkg.pgboss.schema) {
    process.stdout.write(`the stored pgboss schema version is ${String(stored)}, as installed; nothing to write\n`);
  } else {
    write(`${stamp()}_queue_pgboss_v${String(pkg.pgboss.schema)}`, bumpMigration(getMigrationPlans(PGBOSS_SCHEMA, stored), pkg.version, stored, pkg.pgboss.schema).sql);
  }
} else {
  process.stderr.write('usage: node scripts/queue/write-pgboss-migration.ts --install | --bump\n');
  process.exit(64);
}
