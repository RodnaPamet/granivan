// The worker side of the test harness (Step 0c, item 8). Tests connect as the role under
// test, never as the superuser: connectAs refuses any base outside ROLE_BASES, and the
// role secrets directory holds no migrator file. Each worker has its own clone per
// binding. A worker may hold at most CONNECTIONS_PER_WORKER connections at once, so a
// test that leaks connections fails in its own worker.
import { join } from 'node:path';
import pg from 'pg';
import { createDbClient, type DbClient, type DbClientOptions } from '../../../packages/db/src/client.ts';
import { readPasswordFile } from '../../../packages/db/src/password-file.ts';
import { isRoleBase, loginRole, secretFileName, tradingDatabase, type Binding, type RoleBase } from '../../../packages/db/src/roles.ts';
import { CONNECTIONS_PER_WORKER } from '../../../scripts/db/lib/test-databases.ts';
import { HarnessError, readRunRecord, type RunRecord } from './run-file.ts';

export { HarnessError } from './run-file.ts';

export interface TestDatabase {
  readonly name: string;
  readonly binding: Binding;
}

let cached: RunRecord | undefined;
export function runRecord(): RunRecord {
  cached ??= readRunRecord();
  return cached;
}

export function workerIndex(): number {
  const id = Number(process.env['JEST_WORKER_ID'] ?? '1');
  return Number.isInteger(id) && id >= 1 ? id : 1;
}

/** This worker's clone of the binding's template. */
export function testDatabase(binding: Binding): TestDatabase {
  const names = runRecord().databases[binding];
  const name = names[workerIndex() - 1];
  if (name === undefined) {
    throw new HarnessError('HARNESS_NOT_INITIALISED', `no ${binding} clone for Jest worker ${workerIndex()} (${names.length} built)`);
  }
  return { name, binding };
}

/** granivan_<binding>, for cross-binding refusal tests and read-only checks only. */
export function realDatabase(binding: Binding): TestDatabase {
  return { name: tradingDatabase(binding), binding };
}

export interface RoleConnection {
  readonly role: string;
  readonly database: string;
  query<R extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<R[]>;
  close(): Promise<void>;
}

/** The shape the migration runner and the bootstrap's plan take (pg.Client's query). */
export function asQueryable(c: RoleConnection): {
  query<R extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
} {
  return {
    query: async <R extends Record<string, unknown>>(sql: string, params?: unknown[]) => ({ rows: await c.query<R>(sql, params) }),
  };
}

let open = 0;
/** Counts a worker's open connections; the seventh is refused. */
export function reserveConnections(n: number): () => void {
  if (open + n > CONNECTIONS_PER_WORKER) {
    throw new HarnessError(
      'HARNESS_CONNECTION_BUDGET_EXCEEDED',
      `this worker holds ${open} connections and asked for ${n} more (limit ${CONNECTIONS_PER_WORKER}); close what you open`,
    );
  }
  open += n;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      open -= n;
    }
  };
}

export function wrapClient(client: pg.Client, role: string, database: string, release: () => void): RoleConnection {
  let closed = false;
  return {
    role,
    database,
    async query<R extends Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<R[]> {
      const r = await client.query<R>(sql, params === undefined ? undefined : [...params]);
      return r.rows;
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await client.end();
      } finally {
        release();
      }
    },
  };
}

function refuseUnlessRoleBase(base: unknown): asserts base is RoleBase {
  if (!isRoleBase(base)) {
    throw new HarnessError('HARNESS_PRIVILEGED_ROLE_REFUSED', `${JSON.stringify(base)} is not an application role base`);
  }
}

export function rolePasswordFile(base: RoleBase, binding: Binding): string {
  return join(runRecord().roleSecretsDir, secretFileName(base, binding));
}

/** One pg connection as <base>_<binding> to this worker's clone (or `db`). */
export async function connectAs(base: RoleBase, binding: Binding, db: TestDatabase = testDatabase(binding)): Promise<RoleConnection> {
  refuseUnlessRoleBase(base);
  const run = runRecord();
  const role = loginRole(base, binding);
  const release = reserveConnections(1);
  const client = new pg.Client({
    host: run.host,
    port: run.port,
    user: role,
    database: db.name,
    password: readPasswordFile(rolePasswordFile(base, binding)),
    application_name: 'granivan-test',
    connectionTimeoutMillis: 5000,
  });
  client.on('error', () => undefined);
  try {
    await client.connect();
  } catch (err) {
    release();
    throw err;
  }
  return wrapClient(client, role, db.name, release);
}

/**
 * A login attempt as an application role (a group or a LOGIN role, never a migrator or
 * the superuser) with the given password, or none: for the refusal tests of OD-91.
 */
export async function attemptLogin(user: string, password: string | undefined, db: TestDatabase): Promise<RoleConnection> {
  if (!isRoleBase(user) && !(isRoleBase(user.replace(/_(paper|live)$/, '')) && /_(paper|live)$/.test(user))) {
    throw new HarnessError('HARNESS_PRIVILEGED_ROLE_REFUSED', `${JSON.stringify(user)} is not an application role`);
  }
  const run = runRecord();
  const release = reserveConnections(1);
  const client = new pg.Client({
    host: run.host,
    port: run.port,
    user,
    database: db.name,
    ...(password === undefined ? {} : { password }),
    connectionTimeoutMillis: 5000,
  });
  client.on('error', () => undefined);
  try {
    await client.connect();
  } catch (err) {
    release();
    await client.end().catch(() => undefined);
    throw err;
  }
  return wrapClient(client, user, db.name, release);
}

/**
 * The harness limits, with the reasons in the implementation note: two connections so a
 * test can hold a transaction and probe with a second; five seconds to connect to a
 * loopback service means it is down; tests never wait on each other's locks; ten
 * seconds is longer than any test transaction.
 */
export const HARNESS_CLIENT_LIMITS = {
  poolSize: 2,
  connectTimeoutMs: 5000,
  lockWaitTimeoutMs: 2000,
  transactionTimeoutMs: 10_000,
} as const;

/** Limits a test may set for one client (a child sealer bounds its transaction, spec 2.4.9). */
export type ClientLimits = { readonly [K in keyof typeof HARNESS_CLIENT_LIMITS]?: number };

/**
 * The client options dbClientAs uses, for a process the test starts (Step 0d: a child
 * sealer builds its own client). The options name the password file, never the
 * password. The caller reserves the child's connections with reserveConnections.
 */
export function dbClientOptionsAs(
  base: RoleBase,
  binding: Binding,
  db: TestDatabase = testDatabase(binding),
  limits: ClientLimits = {},
): DbClientOptions {
  refuseUnlessRoleBase(base);
  const run = runRecord();
  return {
    host: run.host,
    port: run.port,
    database: db.name,
    role: loginRole(base, binding),
    passwordFile: rolePasswordFile(base, binding),
    binding,
    applicationName: 'granivan-test',
    ...HARNESS_CLIENT_LIMITS,
    ...limits,
  };
}

/** A DbClient (the production factory) as <base>_<binding>. */
export function dbClientAs(
  base: RoleBase,
  binding: Binding,
  db: TestDatabase = testDatabase(binding),
  limits: ClientLimits = {},
): DbClient {
  const options = dbClientOptionsAs(base, binding, db, limits);
  const release = reserveConnections(options.poolSize);
  try {
    const client = createDbClient(options);
    return {
      binding: client.binding,
      role: client.role,
      transaction: (fn) => client.transaction(fn),
      close: async () => {
        try {
          await client.close();
        } finally {
          release();
        }
      },
    };
  } catch (err) {
    release();
    throw err;
  }
}
