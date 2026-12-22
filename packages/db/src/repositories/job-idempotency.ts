// The job idempotency claims (Step 0f, spec 2.2.1). One row per job class and key; a run
// happens once because its claim row is locked and completed in the same transaction as the
// job's own writes. No delete path: pruning is a recorded non-goal for Phase 0.
import type { Tx } from '../client.ts';

export interface JobClaim {
  readonly jobId: string | null;
  readonly completedAt: Date | null;
  readonly failedAt: Date | null;
  readonly failedCode: string | null;
}

interface ClaimRow {
  job_id: string | null;
  completed_at: Date | null;
  failed_at: Date | null;
  failed_code: string | null;
}

const toClaim = (r: ClaimRow): JobClaim => ({ jobId: r.job_id, completedAt: r.completed_at, failedAt: r.failed_at, failedCode: r.failed_code });

export const JobIdempotencyRepository = {
  /** Bounds the claim transaction on the server too (SET LOCAL transaction_timeout). */
  async boundTransaction(tx: Tx, timeoutMs: number): Promise<void> {
    const ms = String(Math.trunc(timeoutMs));
    await tx.$queryRaw`SELECT set_config('transaction_timeout', ${ms}::text, true) AS v`;
  },

  /** Inserts a fresh claim; false when one exists for the key. */
  async claim(tx: Tx, jobClass: string, key: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ ok: number }[]>`INSERT INTO public.job_idempotency (job_class, idempotency_key)
      VALUES (${jobClass}, ${key}) ON CONFLICT DO NOTHING RETURNING 1 AS ok`;
    return rows.length === 1;
  },

  /** The claim, locked until the transaction ends; inserted first when absent (a scheduled key). */
  async lockForRun(tx: Tx, jobClass: string, key: string): Promise<JobClaim> {
    await tx.$queryRaw`INSERT INTO public.job_idempotency (job_class, idempotency_key)
      VALUES (${jobClass}, ${key}) ON CONFLICT DO NOTHING RETURNING 1 AS ok`;
    return JobIdempotencyRepository.readForUpdate(tx, jobClass, key) as Promise<JobClaim>;
  },

  async readForUpdate(tx: Tx, jobClass: string, key: string): Promise<JobClaim | null> {
    const rows = await tx.$queryRaw<ClaimRow[]>`SELECT j.job_id::text AS job_id, j.completed_at, j.failed_at, j.failed_code
      FROM public.job_idempotency AS j WHERE j.job_class = ${jobClass} AND j.idempotency_key = ${key} FOR UPDATE`;
    const row = rows[0];
    return row === undefined ? null : toClaim(row);
  },

  /** The claim as committed, without a lock (Step 1c: the dev stack's cycle check waits on it). */
  async read(tx: Tx, jobClass: string, key: string): Promise<JobClaim | null> {
    const rows = await tx.$queryRaw<ClaimRow[]>`SELECT j.job_id::text AS job_id, j.completed_at, j.failed_at, j.failed_code
      FROM public.job_idempotency AS j WHERE j.job_class = ${jobClass} AND j.idempotency_key = ${key}`;
    const row = rows[0];
    return row === undefined ? null : toClaim(row);
  },

  async markEnqueued(tx: Tx, jobClass: string, key: string, jobId: string): Promise<void> {
    await tx.$executeRaw`UPDATE public.job_idempotency SET job_id = ${jobId}::uuid
      WHERE job_class = ${jobClass} AND idempotency_key = ${key}`;
  },

  /** A finally failed key starts a new attempt: the failure is cleared and the new job recorded. */
  async reopenFailed(tx: Tx, jobClass: string, key: string, jobId: string): Promise<void> {
    await tx.$executeRaw`UPDATE public.job_idempotency SET job_id = ${jobId}::uuid, failed_at = NULL, failed_code = NULL
      WHERE job_class = ${jobClass} AND idempotency_key = ${key} AND completed_at IS NULL`;
  },

  async markCompleted(tx: Tx, jobClass: string, key: string, jobId: string): Promise<void> {
    await tx.$executeRaw`UPDATE public.job_idempotency
      SET completed_at = now(), completed_job_id = ${jobId}::uuid, job_id = ${jobId}::uuid, failed_at = NULL, failed_code = NULL
      WHERE job_class = ${jobClass} AND idempotency_key = ${key}`;
  },

  /** Records a final failure (an upsert, so a scheduled key gets a row too); never over a completion. */
  async markFailed(tx: Tx, jobClass: string, key: string, jobId: string, code: string): Promise<void> {
    await tx.$executeRaw`INSERT INTO public.job_idempotency (job_class, idempotency_key, job_id, failed_at, failed_code)
      VALUES (${jobClass}, ${key}, ${jobId}::uuid, now(), ${code})
      ON CONFLICT (job_class, idempotency_key) DO UPDATE
        SET job_id = EXCLUDED.job_id, failed_at = EXCLUDED.failed_at, failed_code = EXCLUDED.failed_code
        WHERE public.job_idempotency.completed_at IS NULL`;
  },
};
