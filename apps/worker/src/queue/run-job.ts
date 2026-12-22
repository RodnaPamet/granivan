// runJob (Step 0f, spec 2.3.5): one Prisma transaction per run. It locks the idempotency claim
// for the run's key; a claim already completed makes the run a duplicate (the handler never
// runs, and no heartbeat is written: a duplicate did no work). Otherwise the handler runs, and
// the claim's completion, the heartbeat and pg-boss's completion commit with the handler's own
// writes (a ledger seal included). A failure rolls all of it back; pg-boss retries per the
// class policy, and the last failing attempt records the failure so the key is not stuck. A
// handler that refuses and records its refusal itself (`refused-recorded`, Step 1f) commits
// like a success, then pages with the refusal's code. Step 1g0: a scheduled run's period is
// read from the session table (period.ts); a `session-days` class on a day the table states
// CLOSED completes as `closed` (its claim, heartbeat and completion, no handler).
//
// What the queue cannot guarantee: delivery is at least once (an expired or failed-over job runs
// again; only writes inside the claim transaction are made once); an effect outside the
// transaction can repeat; pg-boss's singleton keys hold only while a job is live, so the claim
// table is the idempotency, not them. Only the Executor's journal claim (G6) prevents a duplicate
// order, and the Executor holds no queue (G48). A long handler holds the claim for its whole run,
// bounded by the transaction timeout; a job that calls out for minutes needs a split claim.
import { Instant, codeOf, makeActorContext, type ErrorCode, type SpanOutcome } from '@granivan/core';
import { JobIdempotencyRepository, WorkerHeartbeatRepository, queueTxPort, type Tx } from '@granivan/db';
import { definitionOf, type RunDeps } from './deps.ts';
import { parseEnvelope } from './envelope.ts';
import type { ClaimedJob } from './pgboss-adapter.ts';
import { enqueue } from './enqueue.ts';
import { nySlot, periodKey, periodOf, slotKey, type Period } from './period.ts';

export type RunOutcome = 'done' | 'closed' | 'duplicate' | 'refused' | 'refused_recorded' | 'failed' | 'failed_final';

/** The closed outcome set of job.runs and of a span (packages/core metrics): a final failure is a failure; the page tells it apart. */
const METRIC_OUTCOME = { done: 'ok', closed: 'skipped', duplicate: 'duplicate', refused: 'refused', refused_recorded: 'refused', failed: 'failed', failed_final: 'failed' } as const satisfies Record<RunOutcome, SpanOutcome>;

/** An error pg-boss stores as the code alone: no message text, no stack. */
export function jobError(code: ErrorCode): Error {
  const e = new Error(code);
  e.stack = code;
  return e;
}

class Refused extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

export async function runJob(deps: RunDeps, job: ClaimedJob): Promise<RunOutcome> {
  const started = deps.clock.monotonicNs();
  const def = definitionOf(deps, job.name);
  const log = deps.log.child({ job: job.name, job_id: job.id, attempt: job.retryCount + 1 });
  const count = (outcome: RunOutcome) => {
    deps.metrics.counter('job.runs', 1, { job: job.name, outcome: METRIC_OUTCOME[outcome] });
    deps.metrics.histogram('job.duration_ms', Number((deps.clock.monotonicNs() - started) / 1_000_000n), { job: job.name });
  };

  let key: string;
  let period: Period | null = null;
  let at: Instant | null = null;
  let parent = null;
  let payload: unknown;
  try {
    if (def === undefined) throw new Refused('JOB_PAYLOAD_INVALID');
    const envelope = parseEnvelope(job.data, def.trigger.kind);
    const parsed = def.payload.safeParse(envelope.payload);
    if (!parsed.success) throw new Refused('JOB_PAYLOAD_INVALID');
    payload = parsed.data;
    if (def.trigger.kind === 'schedule') {
      // The period is read from the session table (Step 1g0, G3); a process without one (a
      // test's own deps) covers no day.
      at = Instant.fromEpochMillis(job.createdOn.getTime());
      period = periodOf(at, deps.cycle?.sessionTable() ?? null);
      // Step 1g: a five-minute class runs once per New York slot, a daily one once per day.
      key = def.trigger.every === 'five-minutes' ? slotKey(job.name, period.date, nySlot(at, 5)) : periodKey(job.name, period.date);
    } else {
      key = envelope.idempotencyKey as string;
      parent = envelope.trace;
    }
  } catch (err) {
    const code = err instanceof Refused ? err.code : (codeOf(err) ?? 'JOB_PAYLOAD_INVALID');
    log.error('job.refused', code);
    count('refused');
    throw jobError(code);
  }

  const span = deps.tracer.startSpan('job.run', parent ?? undefined);
  log.info('job.started', {});
  try {
    let recordedCode: ErrorCode | null = null;
    const outcome = await deps.db.transaction(async (tx: Tx) => {
      await JobIdempotencyRepository.boundTransaction(tx, deps.transactionTimeoutMs);
      const claim = await JobIdempotencyRepository.lockForRun(tx, job.name, key);
      const port = queueTxPort(tx);
      if (claim.completedAt !== null) {
        await deps.client.completeIn(port, job.name, job.id);
        return 'duplicate' as const;
      }
      // A session-days class on a day the session table states closed: the run completes, and
      // counts as the period's run, without its handler.
      if (def.trigger.kind === 'schedule' && def.trigger.days === 'session-days' && period?.session === 'CLOSED') {
        await JobIdempotencyRepository.markCompleted(tx, job.name, key, job.id);
        await WorkerHeartbeatRepository.record(tx, job.name, job.id);
        await deps.client.completeIn(port, job.name, job.id);
        return 'closed' as const;
      }
      const result = await def.handler(
        {
          job: def.name,
          jobId: job.id,
          attempt: job.retryCount + 1,
          period: period?.date ?? null,
          session: period?.session ?? null,
          tx,
          log,
          span,
          clock: deps.clock,
          actor: makeActorContext({ actorType: 'JOB', actorId: null, zone: 'BRAIN', binding: deps.binding, accountId: null }),
          ledger: { lockTimeoutMs: deps.ledgerLockTimeoutMs },
          signal: deps.signal,
          cycle: deps.cycle,
          at,
          enqueue: async (jobClass, idempotencyKey) => {
            await enqueue(tx, deps, jobClass, {}, { idempotencyKey, trace: span.carrier() });
          },
        },
        payload,
      );
      if (result.kind === 'refused') throw new Refused(result.code);
      await JobIdempotencyRepository.markCompleted(tx, job.name, key, job.id);
      await WorkerHeartbeatRepository.record(tx, job.name, job.id);
      await deps.client.completeIn(port, job.name, job.id);
      if (result.kind === 'refused-recorded') {
        recordedCode = result.code;
        return 'refused_recorded' as const;
      }
      return 'done' as const;
    });
    // A refusal the handler recorded (Step 1f, G26) committed with the claim; it still pages.
    if (recordedCode !== null) log.page('job.refused_recorded', recordedCode, {});
    span.end(METRIC_OUTCOME[outcome]);
    log.info('job.finished', { outcome, duration_ms: Number((deps.clock.monotonicNs() - started) / 1_000_000n) });
    count(outcome);
    return outcome;
  } catch (err) {
    const code: ErrorCode = err instanceof Refused ? err.code : (codeOf(err) ?? 'JOB_HANDLER_FAILED');
    const final = job.retryCount >= job.retryLimit;
    span.end('failed');
    if (final) {
      try {
        await deps.db.transaction((tx) => JobIdempotencyRepository.markFailed(tx, job.name, key, job.id, code));
      } catch (markErr) {
        log.error('job.mark_failed_failed', codeOf(markErr) ?? 'JOB_HANDLER_FAILED');
      }
      log.page('job.failed_final', code, {});
      count('failed_final');
    } else {
      log.error('job.failed', code, {});
      count('failed');
    }
    throw jobError(code);
  }
}
