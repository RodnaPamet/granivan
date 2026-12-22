// Queue clients for tests (Step 0f): pg-boss as worker_<binding> on this Jest worker's clone
// (or a given database), with the harness password file read at each connection. The pool's
// connections are reserved from the worker's budget and released on stop.
import { randomBytes } from 'node:crypto';
import { readPasswordFile } from '../../packages/db/src/password-file.ts';
import type { Binding } from '../../packages/db/src/roles.ts';
import { createQueueClient, type JobClassPolicy, type QueueClient, type QueueEventSink } from '../../apps/worker/src/queue/pgboss-adapter.ts';
import { reserveConnections, rolePasswordFile, runRecord, testDatabase, type TestDatabase } from './db/harness.ts';

export const TEST_POLICY: JobClassPolicy = {
  retryLimit: 0,
  retryDelaySeconds: 0,
  retryBackoff: false,
  retryDelayMaxSeconds: 0,
  expireSeconds: 120,
  retentionSeconds: 3600,
  deleteAfterSeconds: 3600,
  concurrency: 1,
  pollingIntervalSeconds: 0.5,
};

export interface TestQueue {
  readonly client: QueueClient;
  readonly errors: unknown[];
  stop(): Promise<void>;
}

export function queueAs(
  binding: Binding,
  db: TestDatabase = testDatabase(binding),
  o: { poolSize?: number; port?: number; clock?: unknown; superviseIntervalSeconds?: number } = {},
): TestQueue {
  const run = runRecord();
  const poolSize = o.poolSize ?? 2;
  const release = reserveConnections(poolSize);
  const errors: unknown[] = [];
  const sink: QueueEventSink = { error: (_kind, err) => errors.push(err) };
  const client = createQueueClient(
    {
      host: run.host,
      port: o.port ?? run.port,
      database: db.name,
      user: `worker_${binding}`,
      // Never throws mid-handshake (OD-91), as in production.
      password: () => {
        try {
          return readPasswordFile(rolePasswordFile('worker', binding));
        } catch {
          return randomBytes(32).toString('hex');
        }
      },
      poolSize,
      applicationName: 'granivan-test-queue',
      connectTimeoutMs: 2000,
    },
    sink,
    {
      ...(o.clock === undefined ? {} : { clock: o.clock }),
      ...(o.superviseIntervalSeconds === undefined ? {} : { superviseIntervalSeconds: o.superviseIntervalSeconds }),
    },
  );
  let stopped = false;
  return {
    client,
    errors,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        await client.stop(1000);
      } finally {
        release();
      }
    },
  };
}
