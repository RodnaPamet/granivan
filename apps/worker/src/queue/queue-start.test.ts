// Queue start-up on harness clones (Step 0f, spec 2.3.6, 2.3.7 and 2.4):
// - registering schedules removes every schedule not among this binding's rows, and paper and
//   live each keep only their own;
// - startQueue opens a heartbeat watch row for each watched scheduled class;
// - the heartbeat check is WORKER_STALE with no row, fresh before an occurrence is due, stale a
//   limit after a missed one, and measured from the last finished run once there is one.
import { InMemoryMetrics, InMemoryTracer, createLogger, systemClock } from '@granivan/core';
import { WorkerHeartbeatRepository } from '@granivan/db';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { queueAs, TEST_POLICY } from '../../../../tests/helpers/queue.ts';
import type { RunDeps } from './deps.ts';
import { workerHeartbeatChecks } from './heartbeat.ts';
import { JOB_HANDLER_REGISTRY, type JobDefinition } from './job-classes.ts';
import { registerSchedules } from './register-schedules.ts';
import { SCHEDULE_KEY, SCHEDULES, type ScheduleRow } from './schedules.ts';
import { startQueue } from './start.ts';

jest.setTimeout(60_000);

const hex = () => Math.random().toString(16).slice(2, 10);
const policies = { 'calendar-check': TEST_POLICY, 'market-tick': TEST_POLICY, 'sample-daily-seal': TEST_POLICY };

test('paper keeps only its own schedules: an orphan is removed, and the calendar check and the sample job are (re)written', async () => {
  const q = queueAs('paper');
  try {
    await q.client.start();
    const orphan = `t-orphan-${hex()}`;
    await q.client.ensureQueue(orphan, TEST_POLICY);
    await q.client.ensureQueue('sample-daily-seal', TEST_POLICY);
    await q.client.ensureQueue('calendar-check', TEST_POLICY);
    await q.client.ensureQueue('market-tick', TEST_POLICY);
    await q.client.schedule(orphan, SCHEDULE_KEY, '0 3 * * *', {}, TEST_POLICY);
    await q.client.schedule('sample-daily-seal', 'old-key', '0 3 * * *', {}, TEST_POLICY);
    const r = await registerSchedules(q.client, 'paper', policies);
    expect(r.registered).toEqual(['calendar-check', 'market-tick', 'sample-daily-seal']);
    expect(r.removed).toEqual(expect.arrayContaining([{ name: orphan, key: SCHEDULE_KEY }, { name: 'sample-daily-seal', key: 'old-key' }]));
    expect([...(await q.client.schedules())].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'calendar-check', key: SCHEDULE_KEY },
      { name: 'market-tick', key: SCHEDULE_KEY },
      { name: 'sample-daily-seal', key: SCHEDULE_KEY },
    ]);
    // A second start changes nothing.
    expect((await registerSchedules(q.client, 'paper', policies)).removed).toEqual([]);
  } finally {
    await q.stop();
  }
});

test('live registers no schedule and removes the paper-only sample job if one is there', async () => {
  const q = queueAs('live');
  try {
    await q.client.start();
    await q.client.ensureQueue('sample-daily-seal', TEST_POLICY);
    await q.client.schedule('sample-daily-seal', SCHEDULE_KEY, SCHEDULES[0]?.cron ?? '17 4 * * *', {}, TEST_POLICY);
    const r = await registerSchedules(q.client, 'live', policies);
    expect(r).toEqual({ removed: [{ name: 'sample-daily-seal', key: SCHEDULE_KEY }], registered: [] });
    expect(await q.client.schedules()).toEqual([]);
  } finally {
    await q.stop();
  }
});

test('startQueue opens the watch row of a watched class, and the heartbeat check reads it on database time', async () => {
  const name = `t-watch-${hex()}`;
  const q = queueAs('paper');
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  const metrics = new InMemoryMetrics({ job: [name] });
  const rows: ScheduleRow[] = [{ job: name as never, cron: '17 4 * * *', missed: 'skip', bindings: ['paper'], reason: 'a test class watched by its heartbeat' }];
  const deps: RunDeps = {
    client: q.client,
    registry: { [name]: { ...JOB_HANDLER_REGISTRY['sample-daily-seal'], name: name as never } as JobDefinition },
    policies: { [name]: TEST_POLICY },
    log: createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'worker-paper', binding: 'paper', level: 'warn', metrics }),
    metrics,
    tracer: new InMemoryTracer(systemClock),
    db,
    clock: systemClock,
    processName: 'worker-paper',
    binding: 'paper',
    transactionTimeoutMs: 10_000,
    ledgerLockTimeoutMs: 5_000,
    signal: new AbortController().signal,
    cycle: null,
  };
  try {
    const none = workerHeartbeatChecks(db, 'worker-paper', [{ jobClass: name, cron: '17 4 * * *', limitS: 60 }], () => []);
    expect(await none[0]?.run(new AbortController().signal)).toEqual({ status: 'error', code: 'WORKER_STALE', detail: name });

    const started = await startQueue(deps, { [name]: 60 }, rows);
    expect(started.watched).toEqual([{ jobClass: name, cron: '17 4 * * *', limitS: 60 }]);
    const reading = await db.transaction((tx) => WorkerHeartbeatRepository.read(tx, 'worker-paper', name));
    expect(reading?.lastFinishedAt).toBeNull();

    // The next occurrence is a day after the watch began: fresh.
    const dayLater = (_c: string, from: Date) => [new Date(from.getTime() + 86_400_000)];
    expect(await workerHeartbeatChecks(db, 'worker-paper', started.watched, dayLater)[0]?.run(new AbortController().signal)).toEqual({ status: 'ok' });
    // An occurrence came due a millisecond after the watch began, and the limit is zero: stale.
    const dueAtOnce = (_c: string, from: Date) => [new Date(from.getTime() + 1)];
    await new Promise((r) => setTimeout(r, 20));
    const zero = [{ jobClass: name, cron: '17 4 * * *', limitS: 0 }];
    expect(await workerHeartbeatChecks(db, 'worker-paper', zero, dueAtOnce)[0]?.run(new AbortController().signal)).toEqual({ status: 'error', code: 'WORKER_STALE', detail: name });

    // A finished run moves the measure to its own time.
    await db.transaction((tx) => WorkerHeartbeatRepository.record(tx, name, '00000000-0000-4000-8000-000000000002'));
    const after = await db.transaction((tx) => WorkerHeartbeatRepository.read(tx, 'worker-paper', name));
    expect(after?.lastFinishedAt).not.toBeNull();
    const seen: Date[] = [];
    await workerHeartbeatChecks(db, 'worker-paper', started.watched, (_c, from) => (seen.push(from), dayLater(_c, from)))[0]?.run(new AbortController().signal);
    expect(seen[0]?.getTime()).toBe(after?.lastFinishedAt?.getTime());
  } finally {
    await q.stop();
    await db.close();
  }
});
