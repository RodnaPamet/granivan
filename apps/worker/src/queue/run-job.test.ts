// enqueue and runJob as worker_paper on a harness clone (Step 0f, spec 2.2.4 and 2.3.5):
// - an enqueue commits or rolls back with its caller's transaction;
// - a key is claimed once, and a second enqueue of it is a duplicate;
// - a run's writes, its claim, its heartbeat and pg-boss's completion commit together;
// - a handler failure rolls all of them back, and the final attempt records the failure, so
//   the key can be enqueued again;
// - a completed claim makes a later run a duplicate whose handler never runs;
// - a scheduled class is never enqueued, and its run seals the sample record of its period;
// - Step 1g0: a scheduled run's period carries the session table's answer for its date; a
//   session-days class on a day the table states CLOSED completes without its handler, and
//   on a day the table does not cover the handler runs and sees NOT_COVERED.
import { GranivanError, InMemoryMetrics, Instant, InMemoryTracer, createLogger, systemClock, type ErrorCode } from '@granivan/core';
import { JobIdempotencyRepository, queueTxPort, type DbClient } from '@granivan/db';
import { LEDGER_RECORD_TYPES, LEDGER_SYNTHETIC_TYPE, QUEUE_SAMPLE_TYPE, sealInTransaction, systemChain } from '@granivan/ledger';
import { z } from 'zod';
import { connectAs, dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { queueAs, TEST_POLICY, type TestQueue } from '../../../../tests/helpers/queue.ts';
import type { RunDeps } from './deps.ts';
import { enqueue } from './enqueue.ts';
import { scheduledEnvelope } from './envelope.ts';
import { JOB_HANDLER_REGISTRY, type JobDefinition, type JobOutcome } from './job-classes.ts';
import type { ClaimedJob } from './pgboss-adapter.ts';
import type { SessionTableReader } from '@granivan/core';
import type { CycleServices } from './jobs/skeleton-cycle.ts';
import { nyCalendarDate, periodKey, type PeriodSession } from './period.ts';
import { jobError, runJob, type RunOutcome } from './run-job.ts';

jest.setTimeout(60_000);

const hex = () => Math.random().toString(16).slice(2, 10);
const TRACE = { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331' };

type Behaviour = 'seal' | 'seal-then-throw' | 'refuse';

/** A test-only enqueue class: it seals one synthetic record carrying its note, then does what `behaviour` says. */
function echoClass(name: string, calls: string[], behaviour: () => Behaviour): JobDefinition {
  return {
    name: name as never,
    payload: z.strictObject({ note: z.string() }) as z.ZodType<unknown>,
    trigger: { kind: 'enqueue' },
    heartbeat: 'watched',
    handler: async (ctx, payload): Promise<JobOutcome> => {
      const note = (payload as { note: string }).note;
      calls.push(note);
      await sealInTransaction(
        ctx.tx,
        { chainId: systemChain, type: LEDGER_SYNTHETIC_TYPE, schemaVersion: 1, payload: { kind: 'SYNTHETIC', note, n: null }, payloadRefs: [] },
        LEDGER_RECORD_TYPES,
        { lockTimeoutMs: ctx.ledger.lockTimeoutMs },
      );
      const b = behaviour();
      if (b === 'seal-then-throw') throw new GranivanError('JOB_HANDLER_FAILED', 'planted');
      if (b === 'refuse') return { kind: 'refused', code: 'JOB_PAYLOAD_INVALID' };
      return { kind: 'done' };
    },
  };
}

interface Rig {
  readonly q: TestQueue;
  readonly db: DbClient;
  readonly deps: RunDeps;
  readonly metrics: InMemoryMetrics;
  readonly tracer: InMemoryTracer;
  readonly lines: string[];
}

async function rig(registry: Record<string, JobDefinition>, cycle: CycleServices | null = null): Promise<Rig> {
  const q = queueAs('paper');
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 2 });
  const metrics = new InMemoryMetrics({ job: Object.keys(registry) });
  const tracer = new InMemoryTracer(systemClock);
  const lines: string[] = [];
  const log = createLogger({ clock: systemClock, sink: { write: (l) => lines.push(l) }, process: 'worker-paper', binding: 'paper', level: 'debug', metrics });
  const policies = Object.fromEntries(Object.keys(registry).map((k) => [k, TEST_POLICY]));
  await q.client.start();
  for (const name of Object.keys(registry)) await q.client.ensureQueue(name, TEST_POLICY);
  const deps: RunDeps = {
    client: q.client,
    registry,
    policies,
    log,
    metrics,
    tracer,
    db,
    clock: systemClock,
    processName: 'worker-paper',
    binding: 'paper',
    transactionTimeoutMs: 10_000,
    ledgerLockTimeoutMs: 5_000,
    signal: new AbortController().signal,
    cycle,
  };
  return { q, db, deps, metrics, tracer, lines };
}

async function teardown(r: Rig): Promise<void> {
  await r.q.stop();
  await r.db.close();
  // Every pg-boss path the test drove ran on the worker's grants: no error event.
  expect(r.q.errors).toEqual([]);
}

/** Works the queue until one job is delivered; resolves with runJob's outcome or the code it threw. */
async function runOne(r: Rig, name: string): Promise<{ outcome: RunOutcome } | { error: string }> {
  const result = await new Promise<{ outcome: RunOutcome } | { error: string }>((resolve) => {
    void r.q.client.work(name, TEST_POLICY, async (job: ClaimedJob) => {
      try {
        resolve({ outcome: await runJob(r.deps, job) });
      } catch (err) {
        resolve({ error: (err as Error).message });
        throw err;
      }
    });
  });
  await r.q.client.offWork(name);
  return result;
}

async function waitForState(r: Rig, name: string, id: string, want: string): Promise<string> {
  let s = '';
  for (let i = 0; i < 40; i++) {
    s = await r.q.client.jobState(name, id);
    if (s === want) return s;
    await new Promise((res) => setTimeout(res, 100));
  }
  return s;
}

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('worker', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

const sealedNotes = async (note: string) =>
  Number((await sql<{ n: string }>(`SELECT count(*)::text AS n FROM public.ledger_record WHERE type = $1 AND payload::jsonb->>'note' = $2`, [LEDGER_SYNTHETIC_TYPE, note]))[0]?.n);

const claimOf = async (jobClass: string, key: string) =>
  (await sql<{ job_id: string | null; completed: boolean; failed_code: string | null }>(
    `SELECT job_id::text AS job_id, completed_at IS NOT NULL AS completed, failed_code FROM public.job_idempotency WHERE job_class = $1 AND idempotency_key = $2`,
    [jobClass, key],
  ))[0];

const heartbeatOf = async (jobClass: string) =>
  (await sql<{ last_job_id: string | null }>(`SELECT last_job_id::text AS last_job_id FROM public.worker_heartbeat WHERE process_name = 'worker-paper' AND job_class = $1`, [jobClass]))[0];

test('an enqueue rolls back with its caller; a committed one is claimed once; a second enqueue of the key is a duplicate', async () => {
  const name = `t-echo-${hex()}`;
  const r = await rig({ [name]: echoClass(name, [], () => 'seal') });
  try {
    await expect(
      r.db.transaction(async (tx) => {
        await enqueue(tx, r.deps, name, { note: 'rolled' }, { idempotencyKey: 'k-rolled', trace: TRACE });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await claimOf(name, 'k-rolled')).toBeUndefined();

    const first = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note: 'kept' }, { idempotencyKey: 'k-kept', trace: TRACE }));
    expect(first.outcome).toBe('enqueued');
    const id = (first as { jobId: string }).jobId;
    expect(await r.q.client.jobState(name, id)).toBe('live');
    expect(await claimOf(name, 'k-kept')).toEqual({ job_id: id, completed: false, failed_code: null });

    const second = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note: 'kept' }, { idempotencyKey: 'k-kept', trace: TRACE }));
    expect(second).toEqual({ outcome: 'duplicate' });
    // The metric counts calls: the rolled-back one is counted too (enqueue cannot see its caller's commit).
    expect(r.metrics.records.filter((m) => m.name === 'queue.enqueued').map((m) => m.labels['outcome'])).toEqual(['ok', 'ok', 'duplicate']);
  } finally {
    await teardown(r);
  }
});

test('a scheduled class, an unknown class, a payload off its schema and a malformed key are refused at enqueue', async () => {
  const name = `t-echo-${hex()}`;
  const r = await rig({ [name]: echoClass(name, [], () => 'seal'), 'sample-daily-seal': JOB_HANDLER_REGISTRY['sample-daily-seal'] });
  try {
    const attempt = (cls: string, payload: unknown, key: string) =>
      r.db.transaction((tx) => enqueue(tx, r.deps, cls, payload, { idempotencyKey: key, trace: TRACE })).catch((e: { code?: ErrorCode }) => e.code);
    expect(await attempt('sample-daily-seal', {}, 'k1')).toBe('JOB_CLASS_NOT_ENQUEUABLE');
    expect(await attempt('t-nope', { note: 'x' }, 'k1')).toBe('JOB_PAYLOAD_INVALID');
    expect(await attempt(name, { note: 1 }, 'k1')).toBe('JOB_PAYLOAD_INVALID');
    expect(await attempt(name, { note: 'x' }, 'bad key with spaces')).toBe('JOB_PAYLOAD_INVALID');
    expect(await claimOf(name, 'k1')).toBeUndefined();
  } finally {
    await teardown(r);
  }
});

test('a run commits its seal, its claim, its heartbeat and the completion together; the run is a child of the enqueuer span', async () => {
  const name = `t-echo-${hex()}`;
  const calls: string[] = [];
  const note = `ok-${hex()}`;
  const r = await rig({ [name]: echoClass(name, calls, () => 'seal') });
  try {
    const e = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    const id = (e as { jobId: string }).jobId;
    expect(await runOne(r, name)).toEqual({ outcome: 'done' });
    expect(calls).toEqual([note]);
    expect(await sealedNotes(note)).toBe(1);
    // The trace carrier never enters a ledger payload.
    const payloads = await sql<{ payload: string }>(`SELECT payload FROM public.ledger_record WHERE type = $1 AND payload::jsonb->>'note' = $2`, [LEDGER_SYNTHETIC_TYPE, note]);
    expect(payloads.map((p) => p.payload)).toEqual([`{"kind":"SYNTHETIC","n":null,"note":"${note}"}`]);
    expect(payloads[0]?.payload).not.toContain(TRACE.traceId);
    expect(payloads[0]?.payload).not.toContain(TRACE.spanId);
    expect(await claimOf(name, `k-${note}`)).toEqual({ job_id: id, completed: true, failed_code: null });
    expect(await heartbeatOf(name)).toEqual({ last_job_id: id });
    expect(await waitForState(r, name, id, 'completed')).toBe('completed');
    const span = r.tracer.spans.find((s) => s.name === 'job.run');
    expect(span).toMatchObject({ traceId: TRACE.traceId, parentSpanId: TRACE.spanId, outcome: 'ok' });
    expect(r.metrics.records.find((m) => m.name === 'job.runs')?.labels).toEqual({ job: name, outcome: 'ok' });
  } finally {
    await teardown(r);
  }
});

test('a failing handler rolls back its seal and its claim; the final attempt records the failure, pages, and the key is enqueued again', async () => {
  const name = `t-echo-${hex()}`;
  const calls: string[] = [];
  const note = `fail-${hex()}`;
  let behaviour: Behaviour = 'seal-then-throw';
  const r = await rig({ [name]: echoClass(name, calls, () => behaviour) });
  try {
    const e = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    const id = (e as { jobId: string }).jobId;
    expect(await runOne(r, name)).toEqual({ error: 'JOB_HANDLER_FAILED' });
    expect(calls).toEqual([note]);
    expect(await sealedNotes(note)).toBe(0);
    expect(await heartbeatOf(name)).toBeUndefined();
    expect(await claimOf(name, `k-${note}`)).toEqual({ job_id: id, completed: false, failed_code: 'JOB_HANDLER_FAILED' });
    expect(await waitForState(r, name, id, 'failed')).toBe('failed');
    // pg-boss stores the code alone: no message text, no stack.
    const output = await sql<{ output: unknown }>(`SELECT output FROM pgboss.job WHERE name = $1 AND id = $2::uuid`, [name, id]);
    expect(JSON.stringify(output[0]?.output)).not.toMatch(/planted|at |\.ts/);
    expect(JSON.stringify(output[0]?.output)).toContain('JOB_HANDLER_FAILED');
    const page = r.lines.map((l) => JSON.parse(l) as { level: string; event: string; code: string | null }).find((l) => l.level === 'page');
    expect(page).toMatchObject({ event: 'job.failed_final', code: 'JOB_HANDLER_FAILED' });

    behaviour = 'seal';
    const again = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    expect(again).toMatchObject({ outcome: 'reenqueued', previousJobId: id });
    expect(await runOne(r, name)).toEqual({ outcome: 'done' });
    expect(await sealedNotes(note)).toBe(1);
    expect(await claimOf(name, `k-${note}`)).toMatchObject({ completed: true, failed_code: null });
  } finally {
    await teardown(r);
  }
});

test('a key whose job vanished with no outcome is enqueued again, not reported a duplicate for ever', async () => {
  const name = `t-echo-${hex()}`;
  const note = `lost-${hex()}`;
  const r = await rig({ [name]: echoClass(name, [], () => 'seal') });
  try {
    const e = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    const id = (e as { jobId: string }).jobId;
    // The job row is gone (deleted by retention, or by hand) and no outcome was recorded.
    await sql(`DELETE FROM pgboss.job WHERE name = $1 AND id = $2::uuid`, [name, id]);
    const again = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    expect(again).toMatchObject({ outcome: 'reenqueued', previousJobId: id });
    expect(await claimOf(name, `k-${note}`)).toMatchObject({ completed: false, failed_code: null });
    expect(r.lines.filter((l) => l.includes('"queue.reenqueued"'))).toHaveLength(1);
    expect(await r.q.client.jobState(name, (again as { jobId: string }).jobId)).toBe('live');
  } finally {
    await teardown(r);
  }
});

test('a refused outcome rolls back like a failure and carries its own code', async () => {
  const name = `t-echo-${hex()}`;
  const note = `refuse-${hex()}`;
  const r = await rig({ [name]: echoClass(name, [], () => 'refuse') });
  try {
    await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    expect(await runOne(r, name)).toEqual({ error: 'JOB_PAYLOAD_INVALID' });
    expect(await sealedNotes(note)).toBe(0);
    expect(await claimOf(name, `k-${note}`)).toMatchObject({ completed: false, failed_code: 'JOB_PAYLOAD_INVALID' });
  } finally {
    await teardown(r);
  }
});

test('a run whose claim is already completed is a duplicate: the handler never runs, and the job completes', async () => {
  const name = `t-echo-${hex()}`;
  const calls: string[] = [];
  const note = `dup-${hex()}`;
  const r = await rig({ [name]: echoClass(name, calls, () => 'seal') });
  try {
    const e = await r.db.transaction((tx) => enqueue(tx, r.deps, name, { note }, { idempotencyKey: `k-${note}`, trace: TRACE }));
    const id = (e as { jobId: string }).jobId;
    // Another delivery of the same key completed first (at-least-once delivery).
    await r.db.transaction((tx) => JobIdempotencyRepository.markCompleted(tx, name, `k-${note}`, '00000000-0000-4000-8000-000000000001'));
    expect(await runOne(r, name)).toEqual({ outcome: 'duplicate' });
    expect(calls).toEqual([]);
    expect(await sealedNotes(note)).toBe(0);
    expect(await waitForState(r, name, id, 'completed')).toBe('completed');
  } finally {
    await teardown(r);
  }
});

test('an enqueued job without a key or with a forged envelope is refused before any claim', async () => {
  const name = `t-echo-${hex()}`;
  const calls: string[] = [];
  const r = await rig({ [name]: echoClass(name, calls, () => 'seal') });
  try {
    await r.db.transaction((tx) => r.q.client.send(queueTxPort(tx), name, { v: 1, payload: { note: 'x' }, trace: TRACE, idempotencyKey: null }, TEST_POLICY));
    expect(await runOne(r, name)).toEqual({ error: 'JOB_IDEMPOTENCY_KEY_MISSING' });
    await r.db.transaction((tx) => r.q.client.send(queueTxPort(tx), name, { v: 1, payload: { note: 'x' }, trace: TRACE, idempotencyKey: 'k', extra: 1 }, TEST_POLICY));
    expect(await runOne(r, name)).toEqual({ error: 'JOB_PAYLOAD_INVALID' });
    expect(calls).toEqual([]);
    expect(r.metrics.records.filter((m) => m.name === 'job.runs').map((m) => m.labels['outcome'])).toEqual(['refused', 'refused']);
  } finally {
    await teardown(r);
  }
});

test('the sample job seals one record of its New York period; a second run of the period is a duplicate', async () => {
  const name = `t-sample-${hex()}`;
  const r = await rig({ [name]: JOB_HANDLER_REGISTRY['sample-daily-seal'] });
  const count = async () => Number((await sql<{ n: string }>(`SELECT count(*)::text AS n FROM public.ledger_record WHERE type = $1`, [QUEUE_SAMPLE_TYPE]))[0]?.n);
  try {
    const before = await count();
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) ids.push(await r.db.transaction((tx) => r.q.client.send(queueTxPort(tx), name, scheduledEnvelope(), TEST_POLICY)));
    const outcomes = [await runOne(r, name), await runOne(r, name)];
    expect(outcomes).toEqual([{ outcome: 'done' }, { outcome: 'duplicate' }]);
    expect(await count()).toBe(before + 1);
    const created = await sql<{ created_on: Date }>(`SELECT created_on FROM pgboss.job WHERE name = $1 AND id = $2::uuid`, [name, ids[0]]);
    const period = nyCalendarDate(Instant.fromEpochMillis((created[0] as { created_on: Date }).created_on.getTime()));
    const sealed = await sql<{ payload: string }>(`SELECT payload FROM public.ledger_record WHERE type = $1 ORDER BY seq DESC LIMIT 1`, [QUEUE_SAMPLE_TYPE]);
    expect(JSON.parse((sealed[0] as { payload: string }).payload)).toEqual({ period: period.toString() });
    expect(await claimOf(name, periodKey(name, period))).toMatchObject({ completed: true });
  } finally {
    await teardown(r);
  }
});

/** A scheduled test class that records the session its period carries. */
function sessionClass(name: string, days: 'every-day' | 'session-days', seen: (PeriodSession | null)[]): JobDefinition {
  return {
    name: name as never,
    payload: z.strictObject({}) as z.ZodType<unknown>,
    trigger: { kind: 'schedule', days },
    heartbeat: 'watched',
    handler: (ctx): Promise<JobOutcome> => {
      seen.push(ctx.session);
      return Promise.resolve({ kind: 'done' });
    },
  };
}

/** Cycle services whose session table answers `kind` for every date (only sessionTable is read by runJob). */
const tableSaying = (kind: 'OPEN' | 'CLOSED'): CycleServices =>
  ({ sessionTable: () => ({ session: () => (kind === 'CLOSED' ? { kind } : { kind, day: {} }) }) as unknown as SessionTableReader }) as unknown as CycleServices;

describe('the period reads the session table (Step 1g0)', () => {
  const runScheduled = async (r: Rig, name: string): Promise<{ outcome: RunOutcome } | { error: string }> => {
    await r.db.transaction((tx) => r.q.client.send(queueTxPort(tx), name, scheduledEnvelope(), TEST_POLICY));
    return runOne(r, name);
  };

  test('a session-days class on a CLOSED day completes without its handler, once; its period is claimed', async () => {
    const name = `t-closed-${hex()}`;
    const seen: (PeriodSession | null)[] = [];
    const r = await rig({ [name]: sessionClass(name, 'session-days', seen) }, tableSaying('CLOSED'));
    try {
      expect(await runScheduled(r, name)).toEqual({ outcome: 'closed' });
      expect(await runScheduled(r, name)).toEqual({ outcome: 'duplicate' });
      expect(seen).toEqual([]);
      const claims = await sql<{ completed: boolean }>(`SELECT completed_at IS NOT NULL AS completed FROM public.job_idempotency WHERE job_class = $1`, [name]);
      expect(claims).toEqual([{ completed: true }]);
      expect(r.metrics.sum('job.runs', { job: name, outcome: 'skipped' })).toBe(1);
    } finally {
      await teardown(r);
    }
  });

  test.each([
    ['an every-day class on a CLOSED day runs and sees CLOSED', 'every-day', tableSaying('CLOSED'), 'CLOSED'],
    ['a session-days class on an OPEN day runs and sees OPEN', 'session-days', tableSaying('OPEN'), 'OPEN'],
    ['a session-days class with no table runs and sees NOT_COVERED, never a guessed day', 'session-days', null, 'NOT_COVERED'],
  ] as const)('%s', async (_why, days, cycle, want) => {
    const name = `t-session-${hex()}`;
    const seen: (PeriodSession | null)[] = [];
    const r = await rig({ [name]: sessionClass(name, days, seen) }, cycle);
    try {
      expect(await runScheduled(r, name)).toEqual({ outcome: 'done' });
      expect(seen).toEqual([want]);
    } finally {
      await teardown(r);
    }
  });
});

test('a five-minute class runs once per New York slot: the second delivery in the slot is a duplicate (Step 1g)', async () => {
  const name = `t-tick-${hex()}`;
  const seen: (PeriodSession | null)[] = [];
  const def = { ...sessionClass(name, 'every-day', seen), trigger: { kind: 'schedule', days: 'every-day', every: 'five-minutes' } } as JobDefinition;
  const r = await rig({ [name]: def }, tableSaying('OPEN'));
  try {
    const send = () => r.db.transaction((tx) => r.q.client.send(queueTxPort(tx), name, scheduledEnvelope(), TEST_POLICY));
    // Both sent within one slot (a slot boundary between them would make two runs, by design).
    await send();
    await send();
    const first = await runOne(r, name);
    const second = await runOne(r, name);
    const outcomes = [first, second].map((o) => ('outcome' in o ? o.outcome : o.error)).sort();
    const claims = await sql<{ key: string }>(`SELECT idempotency_key AS key FROM public.job_idempotency WHERE job_class = $1`, [name]);
    expect(claims.every((c) => new RegExp(`^${name}:\\d{4}-\\d{2}-\\d{2}:\\d{4}$`).test(c.key))).toBe(true);
    if (claims.length === 1) expect(outcomes).toEqual(['done', 'duplicate']);
    else expect(outcomes).toEqual(['done', 'done']);
  } finally {
    await teardown(r);
  }
});

test('jobError carries the code alone: pg-boss stores no message text and no stack', () => {
  const e = jobError('JOB_HANDLER_FAILED');
  expect(e.message).toBe('JOB_HANDLER_FAILED');
  expect(e.stack).toBe('JOB_HANDLER_FAILED');
});
