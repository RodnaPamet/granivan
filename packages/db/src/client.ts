// The database client factory (Step 0c, item 1). No module-level client (D1: no
// singletons). Every limit is a required option, validated here: a missing or
// out-of-range limit refuses (G12); nothing falls back to a value in code. The reasons
// for the harness's values are in docs/implementation-notes/2026-12-10-step-0c.md.
//
// Pattern only from inflect-compliance src/lib/prisma.ts (PrismaPg from an explicit pool
// config) and src/lib/db/concurrency-limits.ts (each limit stated with its reason, and
// connectionTimeoutMillis >= maxWait, held here as equality). Left: the singleton, the
// URL fallback, the $extends stack and the slow-query log that printed parameters.
//
// The password is read from its secret file at each connection (OD-91); it never
// enters a URL. The file is also checked before each transaction, so an unusable file
// refuses (DB_PASSWORD_FILE_INVALID) before any socket opens. pg calls the password
// callback mid-handshake, after the socket is open; a throw there leaves the connection
// half-open on the server ('starting', until authentication_timeout), and such a backend
// never absorbs a ProcSignalBarrier, so every DROP DATABASE on the cluster waits behind
// it. So the callback never throws: if the file turned bad between the check and the
// handshake, it answers with an unusable password and the server refuses (28P01) and
// closes the connection. Every repository write takes a Tx, which only DbClient.transaction
// makes, so an automatic side write runs on the caller's transaction by type; the root
// PrismaClient stays private to this module.
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';
import type { Prisma } from './generated/prisma/client.ts';
import { DbError } from './errors.ts';
import { readPasswordFile } from './password-file.ts';
import { isTestDatabaseName, tradingDatabase, type Binding } from './roles.ts';

export interface DbClientOptions {
  readonly host: string;
  readonly port: number;
  /** granivan_<binding>, or a test harness name of the same binding. */
  readonly database: string;
  /** A LOGIN role <base>_<binding>; never a migrator and never a superuser. */
  readonly role: string;
  /** Absolute path of the role's secret file; read at each connection. */
  readonly passwordFile: string;
  readonly binding: Binding;
  readonly applicationName: string;
  /** pg Pool `max`, 1..32. */
  readonly poolSize: number;
  /** pg `connectionTimeoutMillis` and Prisma's transaction `maxWait`, 100..60000. */
  readonly connectTimeoutMs: number;
  /** The server's `lock_timeout`, 1..60000 and below transactionTimeoutMs. */
  readonly lockWaitTimeoutMs: number;
  /** Prisma's transaction `timeout`, 100..300000; the server's `transaction_timeout` is this + 1000. */
  readonly transactionTimeoutMs: number;
}

const OPTION_KEYS = [
  'host',
  'port',
  'database',
  'role',
  'passwordFile',
  'binding',
  'applicationName',
  'poolSize',
  'connectTimeoutMs',
  'lockWaitTimeoutMs',
  'transactionTimeoutMs',
] as const satisfies readonly (keyof DbClientOptions)[];

function invalid(field: string, why: string): never {
  throw new DbError('DB_CLIENT_CONFIG_INVALID', `${field} ${why}`, { field });
}

function int(o: Record<string, unknown>, field: string, min: number, max: number): number {
  const v = o[field];
  if (v === undefined) invalid(field, 'is required');
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    invalid(field, `must be an integer from ${min} to ${max}`);
  }
  return v;
}

function str(o: Record<string, unknown>, field: string): string {
  const v = o[field];
  if (v === undefined) invalid(field, 'is required');
  if (typeof v !== 'string' || v.length === 0) invalid(field, 'must be a non-empty string');
  return v;
}

/** Validates every option and refuses unknown keys. */
export function parseDbClientOptions(input: unknown): DbClientOptions {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) invalid('options', 'must be an object');
  const o = input as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (!(OPTION_KEYS as readonly string[]).includes(key)) invalid(key, 'is not an option');
  }
  const binding = str(o, 'binding');
  if (binding !== 'paper' && binding !== 'live') invalid('binding', 'must be paper or live');
  const host = str(o, 'host');
  const port = int(o, 'port', 1, 65535);
  const database = str(o, 'database');
  if (database !== tradingDatabase(binding) && !isTestDatabaseName(database, binding)) {
    invalid('database', `must be ${tradingDatabase(binding)} or a test database of binding ${binding}`);
  }
  const role = str(o, 'role');
  if (role.startsWith('migrator_')) invalid('role', 'must not be a migrator: the migrate command alone uses it');
  if (!new RegExp(`^[a-z_]+_${binding}$`).test(role)) invalid('role', `must be a LOGIN role <base>_${binding}`);
  const passwordFile = str(o, 'passwordFile');
  const applicationName = str(o, 'applicationName');
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(applicationName)) invalid('applicationName', 'must match ^[a-z][a-z0-9-]{0,62}$');
  const poolSize = int(o, 'poolSize', 1, 32);
  const connectTimeoutMs = int(o, 'connectTimeoutMs', 100, 60_000);
  const lockWaitTimeoutMs = int(o, 'lockWaitTimeoutMs', 1, 60_000);
  const transactionTimeoutMs = int(o, 'transactionTimeoutMs', 100, 300_000);
  if (lockWaitTimeoutMs >= transactionTimeoutMs) invalid('lockWaitTimeoutMs', 'must be below transactionTimeoutMs');
  return {
    host,
    port,
    database,
    role,
    passwordFile,
    binding,
    applicationName,
    poolSize,
    connectTimeoutMs,
    lockWaitTimeoutMs,
    transactionTimeoutMs,
  };
}

declare const txBrand: unique symbol;
/** A transaction client. Only DbClient.transaction makes one. */
export type Tx = Prisma.TransactionClient & { readonly [txBrand]: true };

export interface DbClient {
  readonly binding: Binding;
  readonly role: string;
  /** Runs fn in one READ COMMITTED transaction on one connection. */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Validates the options again and builds the client. Opens no connection until used. */
export function createDbClient(options: DbClientOptions): DbClient {
  const o = parseDbClientOptions(options);
  const adapter = new PrismaPg({
    host: o.host,
    port: o.port,
    database: o.database,
    user: o.role,
    password: () => {
      try {
        return readPasswordFile(o.passwordFile);
      } catch {
        // Never matches a role's password: the server refuses and closes the connection.
        return randomBytes(32).toString('hex');
      }
    },
    max: o.poolSize,
    connectionTimeoutMillis: o.connectTimeoutMs,
    lock_timeout: o.lockWaitTimeoutMs,
    options: `-c transaction_timeout=${o.transactionTimeoutMs + 1000}`,
    application_name: o.applicationName,
  });
  const prisma = new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: o.connectTimeoutMs,
      timeout: o.transactionTimeoutMs,
      isolationLevel: 'ReadCommitted',
    },
  });
  return {
    binding: o.binding,
    role: o.role,
    transaction: (fn) => {
      try {
        readPasswordFile(o.passwordFile);
      } catch (err) {
        return Promise.reject(err);
      }
      return prisma.$transaction((tx) => fn(tx as Tx));
    },
    close: () => prisma.$disconnect(),
  };
}
