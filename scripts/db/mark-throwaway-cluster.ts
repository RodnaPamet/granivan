// node scripts/db/mark-throwaway-cluster.ts --host <h> --port <p> --superuser <name>
//     --superuser-password-file <path>
//
// Marks a cluster as a throwaway one, so the migration checks may run on its
// granivan_paper and granivan_live (Step 0c2). Creates the NOLOGIN role
// granivan_throwaway_cluster, and only on a cluster that holds no database but postgres,
// template0 and template1: run before the bootstrap, on a cluster made for this job. A
// production cluster holds the trading databases from its bootstrap on, so it can never
// be marked. Idempotent on an already-marked empty cluster.
import { parseArgs, port, required } from './lib/args.ts';
import { connectWithFile } from './lib/connect.ts';
import { THROWAWAY_MARKER_ROLE, markRefusal } from './lib/check-target.ts';
import { quoteIdent } from './lib/sql.ts';

const CODE = 'MIGRATION_CHECK_TARGET_INVALID';
async function run(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs(argv, { values: ['host', 'port', 'superuser', 'superuser-password-file'], flags: [] }, CODE);
  const su = await connectWithFile({
    host: required(values, 'host', CODE),
    port: port(required(values, 'port', CODE), CODE),
    user: required(values, 'superuser', CODE),
    passwordFile: required(values, 'superuser-password-file', CODE),
    database: 'postgres',
    applicationName: 'granivan-mark-throwaway',
  });
  try {
    const dbs = (await su.query<{ datname: string }>('SELECT datname FROM pg_database ORDER BY 1')).rows.map((r) => r.datname);
    const refusal = markRefusal(dbs);
    if (refusal !== null) {
      process.stdout.write(`MIGRATION_CLUSTER_NOT_EMPTY: ${refusal}; nothing marked\n`);
      return 2;
    }
    const exists = (await su.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [THROWAWAY_MARKER_ROLE])).rows.length > 0;
    if (!exists) await su.query(`CREATE ROLE ${quoteIdent(THROWAWAY_MARKER_ROLE)} NOLOGIN`);
    process.stdout.write(`marked: ${THROWAWAY_MARKER_ROLE}\n`);
    return 0;
  } finally {
    await su.end();
  }
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stdout.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  },
);
