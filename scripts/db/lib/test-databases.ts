// The test databases of one harness run (Step 0c, item 8), shared by the Jest global
// setup and scripts/db/test-databases.ts (the pytest fixture). Adapted from
// inflect-compliance tests/setup/globalSetup.ts: one template per binding built from the
// migrations, one clone per worker, the names created recorded and dropped exactly.
// Left: inflect's run lock and checkout tags (every name here carries a fresh run id),
// its "CI already migrated" branch, and its fallback to a shared database (no clone,
// no run).
import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { listMigrations } from '../../../packages/db/src/migrate/files.ts';
import { applyMigrations } from '../../../packages/db/src/migrate/runner.ts';
import {
  BINDINGS,
  ROLE_BASES,
  migratorRole,
  secretFileName,
  type Binding,
} from '../../../packages/db/src/roles.ts';
import { connectWithFile } from './connect.ts';
import { catalogFunctionAclStatements, databaseAclStatements } from './database-acl.ts';
import { runMarkerText, type RunMarker } from './run-marker.ts';
import { quoteIdent, quoteLiteral } from './sql.ts';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const MIGRATIONS_DIR = join(REPO_ROOT, 'prisma', 'migrations');
export const AUTHORITY_FIXTURES = join(REPO_ROOT, 'tests', 'fixtures', 'db', 'authority-fixtures.sql');
export const SEED_PAPER = join(REPO_ROOT, 'tests', 'fixtures', 'db', 'seed-paper.sql');

export const newRunId = (): string => randomBytes(6).toString('hex');
export const templateName = (runId: string, b: Binding): string => `granivan_test_t_${runId}_${b}`;
export const cloneName = (runId: string, b: Binding, worker: number): string => `granivan_test_c_${runId}_${b}_w${worker}`;
export const scratchName = (runId: string, b: Binding): string => `granivan_test_c_${runId}_${b}`;

/** What a privileged caller of this module holds: the superuser and the migrators. */
export interface PrivilegedDb {
  readonly host: string;
  readonly port: number;
  readonly superuser: string;
  readonly superuserPasswordFile: string;
  /** The bootstrap's secrets directory: every LOGIN role's file, the migrators' included. */
  readonly secretsDir: string;
}

export async function superuserConnection(p: PrivilegedDb, database = 'postgres'): Promise<pg.Client> {
  return connectWithFile({
    host: p.host,
    port: p.port,
    user: p.superuser,
    passwordFile: p.superuserPasswordFile,
    database,
    applicationName: 'granivan-test-harness',
  });
}

export async function migratorConnection(p: PrivilegedDb, binding: Binding, database: string): Promise<pg.Client> {
  return connectWithFile({
    host: p.host,
    port: p.port,
    user: migratorRole(binding),
    passwordFile: join(p.secretsDir, secretFileName('migrator', binding)),
    database,
    applicationName: 'granivan-test-migrator',
  });
}

export async function markDatabase(su: pg.Client, name: string, runId: string, kind: RunMarker['kind']): Promise<void> {
  const now = await su.query<{ t: string }>(
    `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t`,
  );
  const text = runMarkerText(runId, kind, now.rows[0]?.t ?? '');
  await su.query(`COMMENT ON DATABASE ${quoteIdent(name)} IS ${quoteLiteral(text)}`);
}

/** A database owned by migrator_<b>, with the binding's ACL and a run marker. */
export async function createOwnedDatabase(
  su: pg.Client,
  name: string,
  binding: Binding,
  runId: string,
  kind: RunMarker['kind'],
  template?: string,
): Promise<void> {
  const from = template === undefined ? '' : ` TEMPLATE ${quoteIdent(template)}`;
  await su.query(`CREATE DATABASE ${quoteIdent(name)}${from} OWNER ${quoteIdent(migratorRole(binding))}`);
  // A clone does not copy the template's database ACL: PUBLIC would hold CONNECT and TEMP.
  for (const s of databaseAclStatements(name, binding)) await su.query(s);
  await markDatabase(su, name, runId, kind);
}

export async function buildTemplate(p: PrivilegedDb, su: pg.Client, runId: string, binding: Binding): Promise<string> {
  const name = templateName(runId, binding);
  await createOwnedDatabase(su, name, binding, runId, 'template');
  // Step 0H-review: the catalogue function ACL, which every clone copies with pg_proc.
  const t = await superuserConnection(p, name);
  try {
    for (const s of catalogFunctionAclStatements(binding)) await t.query(s);
  } finally {
    await t.end();
  }
  const m = await migratorConnection(p, binding, name);
  try {
    await m.query(readFileSync(AUTHORITY_FIXTURES, 'utf8'));
    await applyMigrations(m, listMigrations(MIGRATIONS_DIR));
    if (binding === 'paper') await m.query(readFileSync(SEED_PAPER, 'utf8'));
  } finally {
    await m.end();
  }
  await su.query(`ALTER DATABASE ${quoteIdent(name)} WITH ALLOW_CONNECTIONS false`);
  return name;
}

export interface TestDatabases {
  readonly runId: string;
  readonly templates: Readonly<Record<Binding, string>>;
  /** Per binding, clone n (1-based) at index n - 1. */
  readonly databases: Readonly<Record<Binding, readonly string[]>>;
}

export async function createTestDatabases(p: PrivilegedDb, runId: string, clones: number): Promise<TestDatabases> {
  const su = await superuserConnection(p);
  try {
    const templates = {} as Record<Binding, string>;
    const databases = {} as Record<Binding, string[]>;
    for (const b of BINDINGS) {
      templates[b] = await buildTemplate(p, su, runId, b);
      databases[b] = [];
      for (let n = 1; n <= clones; n++) {
        const name = cloneName(runId, b, n);
        await createOwnedDatabase(su, name, b, runId, 'clone', templates[b]);
        databases[b].push(name);
      }
    }
    return { runId, templates, databases };
  } finally {
    await su.end();
  }
}

/** Drops every database of this run (clones first). WITH (FORCE) is safe: the names carry the run id. */
export async function dropTestDatabases(p: PrivilegedDb, runId: string): Promise<string[]> {
  if (!/^[0-9a-f]{12}$/.test(runId)) throw new Error(`dropTestDatabases: ${JSON.stringify(runId)} is not a run id`);
  const su = await superuserConnection(p);
  try {
    const rows = await su.query<{ datname: string }>(
      `SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY datname LIKE 'granivan\\_test\\_t\\_%', datname`,
      [`granivan\\_test\\_%\\_${runId}\\_%`],
    );
    const dropped: string[] = [];
    for (const r of rows.rows) {
      await su.query(`DROP DATABASE IF EXISTS ${quoteIdent(r.datname)} WITH (FORCE)`);
      dropped.push(r.datname);
    }
    return dropped;
  } finally {
    await su.end();
  }
}

/** A copy of the 26 application-role files only: no migrator file and no superuser file. */
export function copyRoleSecrets(secretsDir: string, target: string): string {
  mkdirSync(target, { recursive: true, mode: 0o700 });
  chmodSync(target, 0o700);
  for (const b of BINDINGS) {
    for (const base of ROLE_BASES) {
      const name = secretFileName(base, b);
      const to = join(target, name);
      copyFileSync(join(secretsDir, name), to);
      chmodSync(to, 0o400);
    }
  }
  return target;
}

/** The worst case of one run must fit the server's non-reserved connections. */
export const CONNECTIONS_PER_WORKER = 6;
export function connectionBudgetProblem(
  maxWorkers: number,
  settings: { readonly maxConnections: number; readonly superuserReserved: number; readonly reserved: number },
): string | null {
  const need = (maxWorkers + 2) * CONNECTIONS_PER_WORKER + 4;
  const have = settings.maxConnections - settings.superuserReserved - settings.reserved;
  return need > have
    ? `HARNESS_CONNECTION_BUDGET_EXCEEDED: ${maxWorkers} workers need up to ${need} connections, the server has ${have}; lower --maxWorkers`
    : null;
}
