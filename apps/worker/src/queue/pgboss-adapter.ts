// The one module that imports pg-boss (Step 0f, spec 2.1.4; G48: the Executor and the
// Validator take no work from a queue, and import nothing from apps/worker). Everything the
// worker does with the queue goes through QueueClient.
//
// Every option is explicit. No install or migration at start (the migrate command installs
// the pgboss schema); no runtime DDL (no reindex, no queue-stats partitions); no LISTEN; no
// instance registry; no warnings table; pg-boss's own OpenTelemetry off (granivan carries its
// own trace in the job envelope). The password is read from its secret file at each connection
// (OD-91); no connection string. Retry, expiry and retention come from configuration for every
// queue, job and schedule (no library default is taken).
import { PgBoss, fromPrisma, type Job, type JobWithMetadata, type SendOptions } from 'pg-boss';
import { GranivanError, type ErrorCode } from '@granivan/core';
import type { QueueTxPort } from '@granivan/db';

export const SCHEDULE_TZ = 'America/New_York';
export const PGBOSS_SCHEMA = 'pgboss';

export interface QueueDbOptions {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  /** Called at each connection; reads the role's secret file (OD-91). */
  readonly password: () => string;
  readonly poolSize: number;
  readonly applicationName: string;
  readonly connectTimeoutMs: number;
}

/** A job class's queue policy, all from configuration (spec 2.3.2). */
export interface JobClassPolicy {
  readonly retryLimit: number;
  readonly retryDelaySeconds: number;
  readonly retryBackoff: boolean;
  readonly retryDelayMaxSeconds: number;
  readonly expireSeconds: number;
  readonly retentionSeconds: number;
  readonly deleteAfterSeconds: number;
  readonly concurrency: number;
  readonly pollingIntervalSeconds: number;
}

export interface QueueEventSink {
  /** A pg-boss `error` event: the error class and SQLSTATE only, never its message. */
  error(kind: string, err: unknown): void;
}

/** A claimed job, as runJob needs it. */
export interface ClaimedJob {
  readonly id: string;
  readonly name: string;
  readonly data: unknown;
  readonly retryCount: number;
  readonly retryLimit: number;
  readonly createdOn: Date;
  /** The UTC minute of a scheduled job's cron occurrence (pg-boss files it so), else null. */
  readonly singletonOn: Date | null;
}

export type JobState = 'live' | 'completed' | 'failed' | 'cancelled' | 'gone';

export interface QueueClient {
  /** Reads pgboss.version first: QUEUE_SCHEMA_MISMATCH, DATABASE_UNREACHABLE or QUEUE_START_FAILED. */
  start(): Promise<void>;
  ensureQueue(name: string, policy: JobClassPolicy): Promise<void>;
  send(port: QueueTxPort, name: string, data: object, policy: JobClassPolicy): Promise<string>;
  schedule(name: string, key: string, cron: string, data: object, policy: JobClassPolicy): Promise<void>;
  schedules(): Promise<readonly { readonly name: string; readonly key: string }[]>;
  unschedule(name: string, key: string): Promise<void>;
  work(name: string, policy: JobClassPolicy, handler: (job: ClaimedJob) => Promise<void>): Promise<string>;
  completeIn(port: QueueTxPort, name: string, jobId: string): Promise<void>;
  failIn(port: QueueTxPort, name: string, jobId: string, code: ErrorCode): Promise<void>;
  jobState(name: string, jobId: string): Promise<JobState>;
  /** Stops fetching only; never waits for the job in flight (the drain stage does). */
  offWork(name: string): Promise<void>;
  /** Graceful stop: in-flight work gets up to timeoutMs (pg-boss never uses less than 1000). */
  stop(timeoutMs: number): Promise<void>;
  previewSchedule(cron: string, from: Date, count: number): Date[];
  /** The pgboss schema version this package installs. */
  readonly packageSchemaVersion: number;
}

/** The constructor options; exported for the test that asserts each one. */
export function constructorOptions(o: QueueDbOptions) {
  return {
    host: o.host,
    port: o.port,
    database: o.database,
    user: o.user,
    password: o.password,
    max: o.poolSize,
    application_name: o.applicationName,
    connectionTimeoutMillis: o.connectTimeoutMs,
    schema: PGBOSS_SCHEMA,
    migrate: false,
    createSchema: false,
    supervise: true,
    schedule: true,
    registerInstance: false,
    persistQueueStats: false,
    persistWarnings: false,
    monitorVacuum: false,
    useListenNotify: false,
    openTelemetry: { enabled: false },
  } as const;
}

export function policyOptions(p: JobClassPolicy) {
  return {
    retryLimit: p.retryLimit,
    retryDelay: p.retryDelaySeconds,
    retryBackoff: p.retryBackoff,
    // pg-boss refuses retryDelayMax without back-off; the configuration key is still required.
    ...(p.retryBackoff ? { retryDelayMax: p.retryDelayMaxSeconds } : {}),
    expireInSeconds: p.expireSeconds,
    retentionSeconds: p.retentionSeconds,
    deleteAfterSeconds: p.deleteAfterSeconds,
  };
}

/** SQLSTATE of a pg error, or null. */
function sqlstateOf(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : null;
}

/** A connection failure: SQLSTATE class 08 or 28, or a socket error with no SQLSTATE. */
function isConnectionFailure(err: unknown): boolean {
  const s = sqlstateOf(err);
  if (s !== null) return s.startsWith('08') || s.startsWith('28');
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^E[A-Z]+$/.test(code);
}

const PGBOSS_PACKAGE_SCHEMA = 48;

/**
 * Test hooks, which production passes neither of: pg-boss's TestClock (test-clock.ts), and a
 * supervise interval shorter than pg-boss's 60 s, so a test sees the supervisor's pass run as
 * the worker without waiting a minute.
 */
export interface QueueClientTestHooks {
  readonly clock?: unknown;
  readonly superviseIntervalSeconds?: number;
}

export function createQueueClient(o: QueueDbOptions, events: QueueEventSink, test: QueueClientTestHooks = {}): QueueClient {
  const options = {
    ...constructorOptions(o),
    ...(test.clock === undefined ? {} : { clock: test.clock }),
    ...(test.superviseIntervalSeconds === undefined ? {} : { superviseIntervalSeconds: test.superviseIntervalSeconds }),
  };
  const boss = new PgBoss(options as ConstructorParameters<typeof PgBoss>[0]);
  boss.on('error', (err: unknown) => events.error('pgboss', err));

  const claimed = (j: Job<unknown> | JobWithMetadata<unknown>): ClaimedJob => {
    const m = j as JobWithMetadata<unknown>;
    return {
      id: m.id,
      name: m.name,
      data: m.data,
      retryCount: m.retryCount,
      retryLimit: m.retryLimit,
      createdOn: m.createdOn,
      singletonOn: (m as { singletonOn?: Date | null }).singletonOn ?? null,
    };
  };

  return {
    packageSchemaVersion: PGBOSS_PACKAGE_SCHEMA,
    async start() {
      let stored: number | null;
      // pg-boss opens its pool inside start(); open it here first and read the version
      // ourselves, so a wrong schema is refused before pg-boss does anything (start() then
      // reuses the open pool).
      const db = boss.getDb() as ReturnType<typeof boss.getDb> & { opened?: boolean; open?: () => Promise<void> };
      try {
        if (typeof db.open === 'function' && db.opened !== true) await db.open();
        const { rows } = await db.executeSql(`SELECT v.version FROM ${PGBOSS_SCHEMA}.version AS v`);
        const v = (rows[0] as { version?: unknown } | undefined)?.version;
        stored = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
      } catch (err) {
        if (isConnectionFailure(err)) throw new GranivanError('DATABASE_UNREACHABLE', 'the queue database did not answer');
        const s = sqlstateOf(err);
        if (s === '42P01' || s === '3F000') stored = null;
        else throw new GranivanError('QUEUE_START_FAILED', `the queue schema version could not be read (${s ?? 'no sqlstate'})`);
      }
      if (stored !== PGBOSS_PACKAGE_SCHEMA) {
        throw new GranivanError('QUEUE_SCHEMA_MISMATCH', `pgboss schema version ${String(stored)} is not the installed package's ${String(PGBOSS_PACKAGE_SCHEMA)}`);
      }
      try {
        await boss.start();
      } catch (err) {
        if (isConnectionFailure(err)) throw new GranivanError('DATABASE_UNREACHABLE', 'the queue database did not answer');
        throw new GranivanError('QUEUE_START_FAILED', `pg-boss did not start (${sqlstateOf(err) ?? (err instanceof Error ? err.name : 'unknown')})`);
      }
    },
    async ensureQueue(name, policy) {
      const opts = { ...policyOptions(policy), policy: 'standard' as const, partition: false };
      await boss.createQueue(name, opts);
      await boss.updateQueue(name, policyOptions(policy));
    },
    async send(port, name, data, policy) {
      const opts: SendOptions = { ...policyOptions(policy), db: fromPrisma(port) };
      const id = await boss.send(name, data, opts);
      if (id === null) throw new GranivanError('QUEUE_START_FAILED', `pg-boss sent no job for ${name}`);
      return id;
    },
    async schedule(name, key, cron, data, policy) {
      await boss.schedule(name, cron, data, { ...policyOptions(policy), tz: SCHEDULE_TZ, key, missed: 'skip' });
    },
    async schedules() {
      return (await boss.getSchedules()).map((s) => ({ name: s.name, key: s.key }));
    },
    async unschedule(name, key) {
      await boss.unschedule(name, key);
    },
    async work(name, policy, handler) {
      return boss.work(
        name,
        { includeMetadata: true, batchSize: 1, localConcurrency: policy.concurrency, pollingIntervalSeconds: policy.pollingIntervalSeconds },
        async (jobs: JobWithMetadata<unknown>[]) => {
          for (const j of jobs) await handler(claimed(j));
        },
      );
    },
    async completeIn(port, name, jobId) {
      await boss.complete(name, jobId, null, { db: fromPrisma(port) });
    },
    async failIn(port, name, jobId, code) {
      await boss.fail(name, jobId, { code }, { db: fromPrisma(port) });
    },
    async jobState(name, jobId) {
      const j = await boss.getJobById(name, jobId);
      if (j === null) return 'gone';
      if (j.state === 'completed') return 'completed';
      if (j.state === 'failed') return 'failed';
      if (j.state === 'cancelled') return 'cancelled';
      return 'live';
    },
    async offWork(name) {
      await boss.offWork(name, { wait: false });
    },
    async stop(timeoutMs) {
      await boss.stop({ graceful: true, close: true, timeout: Math.max(timeoutMs, 1000) });
    },
    previewSchedule(cron, from, count) {
      return boss.previewSchedule(cron, { tz: SCHEDULE_TZ, from, count });
    },
  };
}
