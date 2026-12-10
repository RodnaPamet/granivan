// node scripts/db/migrate.ts --binding paper|live [--i-am-applying-a-promoted-manifest]
//     --host <h> --port <p> --secrets-dir <dir> [--database <name>]
//
// granivan's migrate command (OD-94): applies prisma/migrations as migrator_<binding>,
// reading its password from <secrets-dir>/db-migrator-<binding> (OD-91). The only way a
// migration reaches a granivan database; no process migrates on start. Prints one JSON
// line: the names applied, the count already applied and the schema version.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectWithFile } from './lib/connect.ts';
import { ArgsError } from './lib/args.ts';
import { MigrateRefusal, parseMigrateArgs } from './lib/migrate-command.ts';
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { applyMigrations } from '../../packages/db/src/migrate/runner.ts';
import { migratorRole, secretFileName } from '../../packages/db/src/roles.ts';

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'prisma', 'migrations');

async function main(argv: readonly string[]): Promise<void> {
  const a = parseMigrateArgs(argv);
  const files = listMigrations(MIGRATIONS_DIR);
  const conn = await connectWithFile({
    host: a.host,
    port: a.port,
    user: migratorRole(a.binding),
    passwordFile: join(a.secretsDir, secretFileName('migrator', a.binding)),
    database: a.database,
    applicationName: 'granivan-migrate',
  });
  try {
    const result = await applyMigrations(conn, files);
    process.stdout.write(`${JSON.stringify({ ok: true, database: a.database, ...result })}\n`);
  } finally {
    await conn.end();
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = err instanceof ArgsError || err instanceof MigrateRefusal ? 2 : 1;
});
