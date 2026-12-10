// node scripts/db/reap-test-databases.ts --host <h> --port <p> --superuser <name>
//     --superuser-password-file <path> [--dry-run]
//
// Drops test databases whose run marker is older than two hours (scripts/db/lib/reaper.ts).
// CI runs it before the tests. Prints one JSON line with the plan.
import { connectWithFile } from './lib/connect.ts';
import { ArgsError, parseArgs, port, required } from './lib/args.ts';
import { REAL_DATABASES, REAP_LISTING_SQL, planReap, type DbRow } from './lib/reaper.ts';
import { quoteIdent } from './lib/sql.ts';

const CODE = 'REAPER_ARGS_INVALID';

async function main(argv: readonly string[]): Promise<void> {
  const { values, flags } = parseArgs(
    argv,
    { values: ['host', 'port', 'superuser', 'superuser-password-file'], flags: ['dry-run'] },
    CODE,
  );
  const conn = await connectWithFile({
    host: required(values, 'host', CODE),
    port: port(required(values, 'port', CODE), CODE),
    user: required(values, 'superuser', CODE),
    passwordFile: required(values, 'superuser-password-file', CODE),
    database: 'postgres',
    applicationName: 'granivan-reaper',
  });
  try {
    const rows = await conn.query<DbRow>(REAP_LISTING_SQL, [REAL_DATABASES]);
    const plan = planReap(rows.rows);
    const dropped: string[] = [];
    const failed: string[] = [];
    if (!flags.has('dry-run')) {
      for (const name of plan.drop) {
        try {
          await conn.query(`DROP DATABASE ${quoteIdent(name)}`);
          dropped.push(name);
        } catch {
          failed.push(name);
        }
      }
    }
    process.stdout.write(`${JSON.stringify({ ok: failed.length === 0, ...plan, dropped, failed })}\n`);
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = err instanceof ArgsError ? 2 : 1;
});
