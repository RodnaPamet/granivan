// Runs one database check under the target contract (check-target.ts): parse the
// target, connect as the superuser, refuse a database that is not a throwaway, create
// the check role, connect as it, confirm the binding row, print the target line, then
// hand the body the role's connection. Every error becomes an exit code and one line.
import pg from 'pg';
import { CheckError, EXIT, assertBinding, assertThrowaway, connectSuperuser, parseTargetArgs, targetLine, type Target } from './check-target.ts';
import { withCheckRole, type CheckRole } from './check-role.ts';

export interface CheckContext {
  readonly target: Target;
  readonly values: Map<string, string>;
  readonly role: CheckRole;
  readonly conn: pg.Client;
  /** Prints one line on stdout. */
  readonly say: (line: string) => void;
}

export type CheckBody = (ctx: CheckContext) => Promise<number>;

export async function runDatabaseCheck(
  argv: readonly string[],
  extraFlags: readonly string[],
  describe: (values: Map<string, string>) => string,
  body: CheckBody,
): Promise<number> {
  const say = (line: string) => process.stdout.write(`${line}\n`);
  try {
    const { target, values } = parseTargetArgs(argv, extraFlags);
    const su = await connectSuperuser(target);
    try {
      await assertThrowaway(su, target);
      return await withCheckRole(su, target.database, async (role) => {
        const conn = new pg.Client({
          host: target.host,
          port: target.port,
          user: role.name,
          password: role.password,
          database: target.database,
          application_name: 'granivan-migration-check',
          connectionTimeoutMillis: 10_000,
        });
        conn.on('error', () => undefined);
        await conn.connect();
        try {
          await assertBinding(conn, target);
          say(await targetLine(conn, `role=${role.name} ${describe(values)}`));
          return await body({ target, values, role, conn, say });
        } finally {
          await conn.end().catch(() => undefined);
        }
      });
    } finally {
      await su.end().catch(() => undefined);
    }
  } catch (err) {
    if (err instanceof CheckError) {
      say(err.message);
      return err.exit;
    }
    say(`MIGRATION_CHECK_UNAVAILABLE: ${err instanceof Error ? err.message : String(err)}`);
    return EXIT.UNAVAILABLE;
  }
}

/** The entry point of a check script: run, then set the exit code. */
export function main(run: (argv: readonly string[]) => Promise<number>): void {
  run(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stdout.write(`MIGRATION_CHECK_UNAVAILABLE: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = EXIT.UNAVAILABLE;
    },
  );
}
