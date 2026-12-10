// node scripts/db/test-databases.ts create --run-id <hex12> --clones <n>
// node scripts/db/test-databases.ts drop --run-id <hex12>
//
// The pytest fixture's way to the harness databases (py/core granivan_core.testing):
// the same templates and clones the Jest global setup builds. Reads the superuser and
// the secrets directory from GRANIVAN_TEST_PG_* in its own environment, which the root
// conftest.py passes explicitly. `create` prints one JSON line: run id, host, port, the
// database names per binding, the role bases and a fresh copy of the 26 application-role
// secret files (no migrator file).
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArgsError, parseArgs, required } from './lib/args.ts';
import { copyRoleSecrets, createTestDatabases, dropTestDatabases, type PrivilegedDb } from './lib/test-databases.ts';
import { ROLE_BASES } from '../../packages/db/src/roles.ts';

const CODE = 'TEST_DATABASES_ARGS_INVALID';

function privilegedFromEnv(env: NodeJS.ProcessEnv): PrivilegedDb {
  const names = [
    'GRANIVAN_TEST_PG_HOST',
    'GRANIVAN_TEST_PG_PORT',
    'GRANIVAN_TEST_PG_SUPERUSER',
    'GRANIVAN_TEST_PG_SUPERUSER_FILE',
    'GRANIVAN_TEST_PG_SECRETS_DIR',
  ];
  const missing = names.filter((n) => (env[n] ?? '') === '');
  if (missing.length > 0) throw new Error(`HARNESS_NOT_CONFIGURED: set ${missing.join(', ')}`);
  return {
    host: env['GRANIVAN_TEST_PG_HOST'] as string,
    port: Number(env['GRANIVAN_TEST_PG_PORT']),
    superuser: env['GRANIVAN_TEST_PG_SUPERUSER'] as string,
    superuserPasswordFile: env['GRANIVAN_TEST_PG_SUPERUSER_FILE'] as string,
    secretsDir: env['GRANIVAN_TEST_PG_SECRETS_DIR'] as string,
  };
}

async function main(argv: readonly string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (command !== 'create' && command !== 'drop') throw new ArgsError(CODE, 'the command is create or drop');
  const { values } = parseArgs(rest, { values: ['run-id', 'clones'], flags: [] }, CODE);
  const runId = required(values, 'run-id', CODE);
  if (!/^[0-9a-f]{12}$/.test(runId)) throw new ArgsError(CODE, '--run-id must be 12 lowercase hex characters');
  const p = privilegedFromEnv(process.env);
  if (command === 'drop') {
    const dropped = await dropTestDatabases(p, runId);
    process.stdout.write(`${JSON.stringify({ ok: true, dropped })}\n`);
    return;
  }
  const clones = Number(required(values, 'clones', CODE));
  if (!Number.isInteger(clones) || clones < 1 || clones > 16) throw new ArgsError(CODE, '--clones must be 1..16');
  const dbs = await createTestDatabases(p, runId, clones);
  const roleSecretsDir = copyRoleSecrets(p.secretsDir, join(tmpdir(), `granivan-pytest-${runId}`, 'role-secrets'));
  process.stdout.write(
    `${JSON.stringify({ runId, host: p.host, port: p.port, databases: dbs.databases, roleBases: ROLE_BASES, roleSecretsDir })}\n`,
  );
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = err instanceof ArgsError ? 2 : 1;
});
