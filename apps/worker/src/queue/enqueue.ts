// Enqueue in the caller's transaction (Step 0f, spec 2.2.4). Only an `enqueue` class can be
// enqueued: a scheduled class's key is its period key, derived only when it runs, and a
// caller-chosen key would bypass it. The claim row, the job row and any ledger record the
// caller seals in the same transaction commit or roll back together.
//
// A key already claimed is a duplicate, unless its earlier job failed for good: then this
// enqueue starts a new attempt, so a failed key is never stuck. A job whose outcome was lost
// (failed, cancelled or deleted with no final outcome recorded) is marked JOB_OUTCOME_LOST
// first, then re-enqueued.
import { GranivanError } from '@granivan/core';
import { JobIdempotencyRepository, queueTxPort, type Tx } from '@granivan/db';
import { definitionOf, policyOf, type QueueDeps } from './deps.ts';
import { IDEMPOTENCY_KEY_RE, type JobEnvelope, type TraceCarrier } from './envelope.ts';

export interface EnqueueOptions {
  readonly idempotencyKey: string;
  /** The enqueuer's span: the job's run is its child. */
  readonly trace: TraceCarrier;
}

export type EnqueueResult =
  | { readonly outcome: 'enqueued'; readonly jobId: string }
  | { readonly outcome: 'reenqueued'; readonly jobId: string; readonly previousJobId: string | null }
  | { readonly outcome: 'duplicate' };

export async function enqueue(tx: Tx, deps: QueueDeps, jobClass: string, payload: unknown, options: EnqueueOptions): Promise<EnqueueResult> {
  const def = definitionOf(deps, jobClass);
  const policy = policyOf(deps, jobClass);
  if (def === undefined || policy === undefined) throw new GranivanError('JOB_PAYLOAD_INVALID', `no job class ${jobClass}`);
  if (def.trigger.kind !== 'enqueue') throw new GranivanError('JOB_CLASS_NOT_ENQUEUABLE', `${jobClass} is scheduled; its key is its period`);
  if (!def.payload.safeParse(payload).success) throw new GranivanError('JOB_PAYLOAD_INVALID', `the payload of ${jobClass} fails its schema`);
  if (!IDEMPOTENCY_KEY_RE.test(options.idempotencyKey)) throw new GranivanError('JOB_PAYLOAD_INVALID', 'the idempotency key is malformed');
  const key = options.idempotencyKey;
  const envelope: JobEnvelope = { v: 1, payload, trace: options.trace, idempotencyKey: key };
  const port = queueTxPort(tx);

  // queue.enqueued's outcomes are the closed set of packages/core: a re-enqueue is an `ok`; its log line tells it apart.
  // It counts calls, not commits: enqueue cannot see whether its caller's transaction commits.
  const count = (outcome: 'ok' | 'duplicate') => deps.metrics.counter('queue.enqueued', 1, { job: jobClass, outcome });

  if (await JobIdempotencyRepository.claim(tx, jobClass, key)) {
    const jobId = await deps.client.send(port, jobClass, envelope, policy);
    await JobIdempotencyRepository.markEnqueued(tx, jobClass, key, jobId);
    count('ok');
    return { outcome: 'enqueued', jobId };
  }
  const claim = await JobIdempotencyRepository.readForUpdate(tx, jobClass, key);
  if (claim === null || claim.completedAt !== null) {
    count('duplicate');
    return { outcome: 'duplicate' };
  }
  if (claim.failedAt === null) {
    const state = claim.jobId === null ? 'gone' : await deps.client.jobState(jobClass, claim.jobId);
    if (state === 'live' || state === 'completed') {
      if (state === 'completed') deps.log.warn('queue.idempotency_inconsistent', { job: jobClass });
      count('duplicate');
      return { outcome: 'duplicate' };
    }
    await JobIdempotencyRepository.markFailed(tx, jobClass, key, claim.jobId ?? '00000000-0000-0000-0000-000000000000', 'JOB_OUTCOME_LOST');
  }
  const jobId = await deps.client.send(port, jobClass, envelope, policy);
  await JobIdempotencyRepository.reopenFailed(tx, jobClass, key, jobId);
  deps.log.info('queue.reenqueued', { job: jobClass, job_id: jobId, previous_job_id: claim.jobId });
  count('ok');
  return { outcome: 'reenqueued', jobId, previousJobId: claim.jobId };
}
