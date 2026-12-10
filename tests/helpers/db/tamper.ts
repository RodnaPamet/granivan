// PRIVILEGED. withSuperuserForTamperTest is the one way a test acts as the cluster
// superuser or a migrator (Step 0c, item 8). It refuses unless the calling test file is
// under a tamper directory (tamper-path.ts), and it is this module's only export
// (tests/guards/privileged-db-connections-confined.test.ts). Everything a tamper test
// needs, the migrators included, is reached through the context it passes.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { Binding } from '../../../packages/db/src/roles.ts';
import {
  createOwnedDatabase,
  migratorConnection,
  scratchName,
  superuserConnection,
} from '../../../scripts/db/lib/test-databases.ts';
import { quoteIdent } from '../../../scripts/db/lib/sql.ts';
import { reserveConnections, runRecord, wrapClient, type RoleConnection, type TestDatabase } from './harness.ts';
import { privilegedEnv, readPrivileged } from './privileged.ts';
import { assertTamperCaller } from './tamper-path.ts';

export interface TamperContext {
  /** current_user is the cluster superuser. */
  readonly superuser: RoleConnection;
  /** migrator_<binding>, on this worker's clone unless `db` is given; closed with the context. */
  migrator(binding: Binding, db?: TestDatabase): Promise<RoleConnection>;
  /**
   * A fresh clone of this run's template (or, with empty: true, an empty database owned
   * by migrator_<binding>), with the binding's ACL and a run marker; dropped afterwards.
   */
  scratchDatabase<T>(binding: Binding, fn: (db: TestDatabase) => Promise<T>, opts?: { readonly empty?: boolean }): Promise<T>;
  /** The arguments and environment for the database CLIs and a child Jest that runs the harness. */
  dbCli(): {
    readonly args: readonly string[];
    readonly migrateArgs: readonly string[];
    readonly secretsDir: string;
    readonly env: Readonly<Record<string, string>>;
  };
  /** The cluster superuser on `db` (the context's own superuser is on the maintenance database). */
  superuserOn(db: TestDatabase): Promise<RoleConnection>;
  /** A connection as `role` with `password` (for scratch roles a tamper test creates). */
  connectWithPassword(role: string, password: string, db: TestDatabase): Promise<RoleConnection>;
}

export async function withSuperuserForTamperTest<T>(fn: (t: TamperContext) => Promise<T>, db?: TestDatabase): Promise<T> {
  assertTamperCaller(expect.getState().testPath);
  const p = readPrivileged();
  const run = runRecord();
  const opened: RoleConnection[] = [];
  const track = async (make: () => Promise<pg.Client>, role: string, database: string): Promise<RoleConnection> => {
    const release = reserveConnections(1);
    let client: pg.Client;
    try {
      client = await make();
    } catch (err) {
      release();
      throw err;
    }
    // A server-side end (a FORCE drop) surfaces as an 'error' event; the next query reports it.
    client.on('error', () => undefined);
    const conn = wrapClient(client, role, database, release);
    opened.push(conn);
    return conn;
  };
  const suDb = db?.name ?? 'postgres';
  const superuser = await track(() => superuserConnection(p, suDb), p.superuser, suDb);
  const ctx: TamperContext = {
    superuser,
    migrator: (binding, target) => {
      const name = target?.name ?? run.databases[binding][Number(process.env['JEST_WORKER_ID'] ?? '1') - 1] ?? '';
      return track(() => migratorConnection(p, binding, name), `migrator_${binding}`, name);
    },
    async scratchDatabase(binding, f, opts) {
      const runId = randomBytes(6).toString('hex');
      const name = scratchName(runId, binding);
      const release = reserveConnections(1);
      let su: pg.Client;
      try {
        su = await superuserConnection(p);
      } catch (err) {
        release();
        throw err;
      }
      try {
        await createOwnedDatabase(su, name, binding, runId, 'scratch', opts?.empty === true ? undefined : run.templates[binding]);
        return await f({ name, binding });
      } finally {
        // Close this context's connections to it first: FORCE would end them under the test.
        for (const c of opened.filter((o) => o.database === name)) await c.close().catch(() => undefined);
        await su.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`).catch(() => undefined);
        await su.end().catch(() => undefined);
        release();
      }
    },
    dbCli: () => ({
      args: ['--host', p.host, '--port', String(p.port), '--superuser', p.superuser, '--superuser-password-file', p.superuserPasswordFile],
      migrateArgs: ['--host', p.host, '--port', String(p.port), '--secrets-dir', p.secretsDir],
      secretsDir: p.secretsDir,
      env: privilegedEnv(p),
    }),
    superuserOn: (target) => track(() => superuserConnection(p, target.name), p.superuser, target.name),
    connectWithPassword: (role, password, target) =>
      track(
        async () => {
          const c = new pg.Client({ host: p.host, port: p.port, user: role, password, database: target.name });
          await c.connect();
          return c;
        },
        role,
        target.name,
      ),
  };
  try {
    return await fn(ctx);
  } finally {
    for (const c of opened.reverse()) await c.close().catch(() => undefined);
  }
}
