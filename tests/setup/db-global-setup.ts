// Jest globalSetup (Step 0c, item 8): builds one template database per binding from the
// migrations and one clone per worker, then hands the workers a run record that names
// no privileged value. Runs once, in the parent, before any worker starts.
//
// GRANIVAN_DB_HARNESS=off skips it, for a child Jest run that needs no database and for
// a developer's local unit-only run; no workflow or package script sets it
// (tests/guards/db-harness-never-switched-off-in-ci.test.ts). Otherwise a missing
// GRANIVAN_TEST_PG_* variable fails the run: there is no fallback to a shared database.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installNetworkGuard } from './network-guard.ts';
import {
  connectionBudgetProblem,
  copyRoleSecrets,
  createTestDatabases,
  newRunId,
  superuserConnection,
  type PrivilegedDb,
} from '../../scripts/db/lib/test-databases.ts';
import { HarnessError, RUN_FILE_VARIABLE, type RunRecord } from '../helpers/db/run-file.ts';
import { PRIVILEGED_RECORD_NAME } from '../helpers/db/privileged.ts';

export const HARNESS_VARIABLES = [
  'GRANIVAN_TEST_PG_HOST',
  'GRANIVAN_TEST_PG_PORT',
  'GRANIVAN_TEST_PG_SUPERUSER',
  'GRANIVAN_TEST_PG_SUPERUSER_FILE',
  'GRANIVAN_TEST_PG_SECRETS_DIR',
] as const;

export default async function dbGlobalSetup(globalConfig: { maxWorkers: number }): Promise<void> {
  if (process.env['GRANIVAN_DB_HARNESS'] === 'off') return;
  // G49 holds in the parent too: the setup dials only the loopback database.
  installNetworkGuard();
  const missing = HARNESS_VARIABLES.filter((n) => (process.env[n] ?? '') === '');
  if (missing.length > 0) {
    throw new HarnessError(
      'HARNESS_NOT_CONFIGURED',
      `set ${missing.join(', ')} (packages/db/CLAUDE.md), or GRANIVAN_DB_HARNESS=off for a unit-only run`,
    );
  }
  const p: PrivilegedDb = {
    host: process.env['GRANIVAN_TEST_PG_HOST'] as string,
    port: Number(process.env['GRANIVAN_TEST_PG_PORT']),
    superuser: process.env['GRANIVAN_TEST_PG_SUPERUSER'] as string,
    superuserPasswordFile: process.env['GRANIVAN_TEST_PG_SUPERUSER_FILE'] as string,
    secretsDir: process.env['GRANIVAN_TEST_PG_SECRETS_DIR'] as string,
  };
  const maxWorkers = Math.max(1, globalConfig.maxWorkers);
  const su = await superuserConnection(p);
  try {
    const s = await su.query<{ name: string; setting: string }>(
      `SELECT name, setting FROM pg_settings WHERE name IN ('max_connections', 'superuser_reserved_connections', 'reserved_connections')`,
    );
    const get = (n: string): number => Number(s.rows.find((r) => r.name === n)?.setting ?? '0');
    const problem = connectionBudgetProblem(maxWorkers, {
      maxConnections: get('max_connections'),
      superuserReserved: get('superuser_reserved_connections'),
      reserved: get('reserved_connections'),
    });
    if (problem !== null) throw new HarnessError('HARNESS_CONNECTION_BUDGET_EXCEEDED', problem);
  } finally {
    await su.end();
  }

  const runId = newRunId();
  const runDir = join(process.env['RUNNER_TEMP'] ?? tmpdir(), `granivan-test-${runId}`);
  mkdirSync(runDir, { recursive: true, mode: 0o700 });
  chmodSync(runDir, 0o700);
  const dbs = await createTestDatabases(p, runId, maxWorkers);
  const roleSecretsDir = copyRoleSecrets(p.secretsDir, join(runDir, 'role-secrets'));
  const record: RunRecord = {
    runId,
    host: p.host,
    port: p.port,
    databases: dbs.databases,
    templates: dbs.templates,
    roleSecretsDir,
    runDir,
  };
  const runFile = join(runDir, 'run.json');
  writeFileSync(runFile, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  writeFileSync(join(runDir, PRIVILEGED_RECORD_NAME), `${JSON.stringify(p)}\n`, { mode: 0o600 });
  process.env[RUN_FILE_VARIABLE] = runFile;
  // The privileged values leave the parent's environment before the workers are spawned.
  delete process.env['GRANIVAN_TEST_PG_SUPERUSER_FILE'];
  delete process.env['GRANIVAN_TEST_PG_SECRETS_DIR'];
}
