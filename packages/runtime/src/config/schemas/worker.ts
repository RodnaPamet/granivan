// worker-<binding>: the brain's process. Seals into the ledger (0d's keys) and runs the job
// queue (Step 0f): the queue's pool and polling, and one policy per job class, every key
// required (no retry, expiry or retention default is taken from pg-boss). Its dev file also
// names the replay clock (devOnlyShape, Step 1a2), which replaced Step 0e's placeholder
// dev_fake_broker: nothing read it, and the worker reaches no broker.
import { z } from 'zod';
import { devOnlyShape, int, ledger, orderPathShape, type ProfileSchemas } from './common.ts';

/**
 * The worker's job classes as configuration keys (a YAML key has no hyphen, so
 * `sample-daily-seal` is `sample_daily_seal`). apps/worker's registry is held equal to this
 * list by apps/worker/src/queue/job-classes.test.ts.
 */
export const WORKER_JOB_CLASS_KEYS = ['sample_daily_seal'] as const;

export const queue = z.strictObject({ pool_size: int(1, 32), polling_interval_s: int(1, 60) });

export const jobPolicy = z.strictObject({
  retry_limit: int(0, 100),
  retry_delay_s: int(0, 3600),
  retry_backoff: z.boolean(),
  retry_delay_max_s: int(0, 86_400),
  expire_s: int(1, 86_400),
  retention_s: int(60, 31_536_000),
  delete_after_s: int(0, 31_536_000),
  concurrency: int(1, 16),
  heartbeat_limit_s: int(1, 31_536_000),
});

const jobs = z.strictObject(Object.fromEntries(WORKER_JOB_CLASS_KEYS.map((k) => [k, jobPolicy])));

export const workerSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'worker'), ledger, queue, jobs, ...devOnlyShape }),
  paper: z.strictObject({ ...orderPathShape('paper', 'worker'), ledger, queue, jobs }),
  live: z.strictObject({ ...orderPathShape('live', 'worker'), ledger, queue, jobs }),
};
