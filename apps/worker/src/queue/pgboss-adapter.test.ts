// The pg-boss adapter as worker_paper on a harness clone (Step 0f, spec 2.1.4): it starts on
// the migrated schema with its own install off, sends in a caller's Prisma transaction (a
// rollback leaves no job), works and completes a job, runs pg-boss's supervise pass with no
// error, and maps start failures to codes.
import { createServer } from 'node:net';
import { queueTxPort } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { queueAs, TEST_POLICY } from '../../../../tests/helpers/queue.ts';
import { constructorOptions } from './pgboss-adapter.ts';

jest.setTimeout(30_000);

const queueName = () => `t-${Math.random().toString(16).slice(2, 10)}`;

test('the constructor turns off install, migration, runtime DDL, LISTEN, the instance registry and pg-boss telemetry', () => {
  const o = constructorOptions({ host: 'h', port: 1, database: 'd', user: 'u', password: () => 'p', poolSize: 1, applicationName: 'a', connectTimeoutMs: 100 });
  expect(o).toMatchObject({
    migrate: false,
    createSchema: false,
    persistQueueStats: false,
    persistWarnings: false,
    registerInstance: false,
    useListenNotify: false,
    monitorVacuum: false,
    openTelemetry: { enabled: false },
    schema: 'pgboss',
  });
  expect(o).not.toHaveProperty('connectionString');
  expect(o).not.toHaveProperty('reindex', true);
});

test('start, send in a transaction (rollback leaves no job, commit leaves one), work, complete', async () => {
  const q = queueAs('paper');
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  try {
    await q.client.start();
    const name = queueName();
    await q.client.ensureQueue(name, TEST_POLICY);
    const rolled = await db
      .transaction(async (tx) => {
        const id = await q.client.send(queueTxPort(tx), name, { n: 1 }, TEST_POLICY);
        throw Object.assign(new Error('roll back'), { id });
      })
      .catch((e: { id: string }) => e.id);
    expect(await q.client.jobState(name, rolled)).toBe('gone');
    const kept = await db.transaction((tx) => q.client.send(queueTxPort(tx), name, { n: 2 }, TEST_POLICY));
    expect(await q.client.jobState(name, kept)).toBe('live');
    const seen: string[] = [];
    await new Promise<void>((resolve) => {
      void q.client.work(name, TEST_POLICY, async (job) => {
        seen.push(job.id);
        await db.transaction((tx) => q.client.completeIn(queueTxPort(tx), name, job.id));
        resolve();
      });
    });
    expect(seen).toEqual([kept]);
    for (let i = 0; i < 20 && (await q.client.jobState(name, kept)) !== 'completed'; i++) await new Promise((r) => setTimeout(r, 100));
    expect(await q.client.jobState(name, kept)).toBe('completed');
    expect(q.errors).toEqual([]);
  } finally {
    await q.stop();
    await db.close();
  }
});

// pg-boss's supervisor prunes pgboss.instance on every pass whether or not this instance
// registers (registerInstance is off): deleteOldInstances, a plain DELETE, then trimDeadInstances,
// a DELETE whose rows are locked FOR UPDATE SKIP LOCKED first, which Postgres refuses without
// UPDATE on one column of the table. pg-boss emits that refusal as an error, so before
// 20261222110000_worker_pgboss_instance_lock every worker logged queue.error 42501 once a minute.
// The pass runs here with the production constructor and a one-second interval in place of 60 s;
// the queue's monitor claim, which the same pass stamps before it prunes, shows that it ran.
test("pg-boss's supervise pass, its instance prune included, runs as the worker with no error", async () => {
  const q = queueAs('paper', undefined, { poolSize: 1, superviseIntervalSeconds: 1 });
  const c = await connectAs('worker', 'paper');
  try {
    const name = queueName();
    await q.client.start();
    await q.client.ensureQueue(name, TEST_POLICY);
    const claimed = async () =>
      (await c.query<{ claimed: boolean }>('SELECT monitor_claim_on IS NOT NULL AS claimed FROM pgboss.queue WHERE name = $1', [name]))[0]?.claimed === true;
    for (let waited = 0; waited < 10_000 && !(await claimed()); waited += 100) await new Promise((r) => setTimeout(r, 100));
    expect(await claimed()).toBe(true);
    // The prune follows the claim within the same pass; two seconds cover it and the next pass.
    for (let after = 0; after < 2_000 && q.errors.length === 0; after += 100) await new Promise((r) => setTimeout(r, 100));
    expect(q.errors.map((e) => (e as { code?: unknown }).code ?? String(e))).toEqual([]);
  } finally {
    await c.close();
    await q.stop();
  }
});

test('a closed port at start is DATABASE_UNREACHABLE', async () => {
  const srv = createServer();
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  await new Promise<void>((r) => srv.close(() => r()));
  const q = queueAs('paper', undefined, { port, poolSize: 1 });
  try {
    await expect(q.client.start()).rejects.toMatchObject({ code: 'DATABASE_UNREACHABLE' });
  } finally {
    await q.stop().catch(() => undefined);
  }
});
