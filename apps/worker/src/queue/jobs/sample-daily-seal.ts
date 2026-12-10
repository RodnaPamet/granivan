// The sample job (Step 0f, spec 2.3.9): once a New York day, on the paper binding only, it seals
// one `system.queue-sample` record on the system chain inside the claim transaction. It proves
// the queue, the transactional seal, the period key and the heartbeat. A second run of the same
// period is a duplicate and never reaches this handler.
import { LEDGER_RECORD_TYPES, QUEUE_SAMPLE_TYPE, sealInTransaction, systemChain } from '@granivan/ledger';
import type { JobContext, JobOutcome } from '../job-classes.ts';

export async function sampleDailySeal(ctx: JobContext): Promise<JobOutcome> {
  if (ctx.period === null) return { kind: 'refused', code: 'JOB_PAYLOAD_INVALID' };
  await sealInTransaction(
    ctx.tx,
    { chainId: systemChain, type: QUEUE_SAMPLE_TYPE, schemaVersion: 1, payload: { period: ctx.period.toString() }, payloadRefs: [] },
    LEDGER_RECORD_TYPES,
    { lockTimeoutMs: ctx.ledger.lockTimeoutMs },
  );
  return { kind: 'done' };
}
