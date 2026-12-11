// node scripts/db/bootstrap-roles.ts --binding paper|live|both --host <h> --port <p>
//     --superuser <name> --superuser-password-file <path> --secrets-dir <dir> [--dry-run]
//
// Creates the roles and the trading databases of one cluster and writes one secret file
// per LOGIN role (Step 0c, item 3; OD-54, OD-91). Run once per cluster as the cluster
// superuser; idempotent. Under OD-54 (one cluster) use --binding both; under OD-54(a)
// (two clusters) run it once per cluster with its binding. Prints one JSON line with
// role, file and database names; never a value.
import { connectWithFile } from './lib/connect.ts';
import { catalogFunctionAclStatements } from './lib/database-acl.ts';
import { ArgsError, parseArgs, port, required } from './lib/args.ts';
import { applyBootstrap, planBootstrap } from './lib/bootstrap.ts';
import type { Binding } from '../../packages/db/src/roles.ts';

const CODE = 'BOOTSTRAP_ARGS_INVALID';

async function main(argv: readonly string[]): Promise<number> {
  const { values, flags } = parseArgs(
    argv,
    { values: ['binding', 'host', 'port', 'superuser', 'superuser-password-file', 'secrets-dir'], flags: ['dry-run'] },
    CODE,
  );
  const b = required(values, 'binding', CODE);
  const bindings: Binding[] = b === 'both' ? ['paper', 'live'] : b === 'paper' || b === 'live' ? [b] : [];
  if (bindings.length === 0) throw new ArgsError(CODE, '--binding must be paper, live or both');
  const secretsDir = required(values, 'secrets-dir', CODE);
  const conn = await connectWithFile({
    host: required(values, 'host', CODE),
    port: port(required(values, 'port', CODE), CODE),
    user: required(values, 'superuser', CODE),
    passwordFile: required(values, 'superuser-password-file', CODE),
    database: 'postgres',
    applicationName: 'granivan-bootstrap',
  });
  try {
    const plan = await planBootstrap(conn, bindings, secretsDir);
    if (plan.problems.length > 0) {
      for (const p of plan.problems) process.stderr.write(`${p.code}: ${p.subject} ${p.detail}\n`);
      process.stdout.write(`${JSON.stringify({ ok: false, problems: plan.problems.map((p) => p.code) })}\n`);
      return 1;
    }
    const planned = {
      rolesToCreate: plan.roles.filter((a) => a.kind === 'create').map((a) => a.role.name),
      databasesToCreate: plan.createDatabases.map((d) => d.name),
    };
    if (flags.has('dry-run')) {
      process.stdout.write(`${JSON.stringify({ ok: true, dryRun: true, ...planned })}\n`);
      return 0;
    }
    const summary = await applyBootstrap(conn, plan, secretsDir);
    // Step 0H-review: the catalogue function ACL lives in each database's own pg_proc, so
    // it is applied on a superuser connection to that database. Idempotent.
    for (const d of plan.databases) {
      const db = await connectWithFile({
        host: required(values, 'host', CODE),
        port: port(required(values, 'port', CODE), CODE),
        user: required(values, 'superuser', CODE),
        passwordFile: required(values, 'superuser-password-file', CODE),
        database: d.name,
        applicationName: 'granivan-bootstrap',
      });
      try {
        for (const s of catalogFunctionAclStatements(d.binding)) await db.query(s);
      } finally {
        await db.end();
      }
    }
    process.stdout.write(`${JSON.stringify({ ok: true, ...summary })}\n`);
    return 0;
  } finally {
    await conn.end();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = err instanceof ArgsError ? 2 : 1;
  },
);
