// worker-<binding>: the brain's process. Seals into the ledger (0d's keys) and runs the job
// queue (Step 0f): the queue's pool and polling, and one policy per job class, every key
// required (no retry, expiry or retention default is taken from pg-boss). Its dev file also
// names the replay clock (devOnlyShape, Step 1a2), which replaced Step 0e's placeholder
// dev_fake_broker: nothing read it, and the worker reaches no broker. Step 1c adds the
// Observer's and the Analyzer's keys (observer, analyzer) and the dev stack's session table;
// Step 1g0 the committed session table on paper and live, and the calendar_check job class;
// Step 1g2 the exit ladder's policy keys (exits).
import { z } from 'zod';
import { absolutePath, devOnlyShape, int, ledger, orderPathShape, text, type ProfileSchemas } from './common.ts';

/**
 * The worker's job classes as configuration keys (a YAML key has no hyphen, so
 * `sample-daily-seal` is `sample_daily_seal`). apps/worker's registry is held equal to this
 * list by apps/worker/src/queue/job-classes.test.ts.
 */
export const WORKER_JOB_CLASS_KEYS = ['sample_daily_seal', 'skeleton_cycle', 'calendar_check', 'market_tick'] as const;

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

/** A USD amount as the fee row states it (IB-36): a decimal string with two places. */
const usdAmount = z.string().regex(/^(0|[1-9][0-9]{0,5})\.[0-9]{2}$/);

/**
 * Step 1c: the Observer's inputs. The account it reads by alias (never the number, G37);
 * the market-data service it reads the chain and the underlying quote from (the read
 * service of Step 1b; the Observer is its declared client); each call's deadline. The
 * worker reads no account, position or order tool from any broker service.
 */
export const observer = z.strictObject({
  account_alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  market_data: z.strictObject({ host: text, port: int(1, 65535), connect_timeout_ms: int(100, 30_000), call_timeout_ms: int(100, 30_000) }),
});

/**
 * Step 1c: the Analyzer's inputs. The skeleton's parameter file (read once at start and
 * pinned at each cycle's admission), py/quant's address and deadline (one call per cycle,
 * never repeated, G7), and the v0 IBKR fee row (IB-36) until Step 2d replaces it.
 */
export const analyzer = z.strictObject({
  parameters_file: absolutePath,
  quant: z.strictObject({ host: text, port: int(1, 65535), deadline_ms: int(100, 60_000) }),
  fee_row: z.strictObject({ per_contract: usdAmount, per_order_minimum: usdAmount }),
});

/**
 * Step 1c, dev only: the session table the dev stack's cycle reads, the `session_table`
 * member of the recorded day file.
 */
export const devSessionTable = z.strictObject({ day_file: absolutePath });

/**
 * Step 1g0, paper and live: the one committed session table
 * (`py/quant/calendar/session-table.json`, py/quant's generator). Read once at start; a file
 * that cannot be read or that the reader refuses stops the start (CONFIG_REFUSED).
 */
export const sessionTable = z.strictObject({ file: absolutePath });

/**
 * Step 1g2 (§6.4.5): the exit price ladder's policy keys, the Executor's own (executor.exit_step_s,
 * executor.exit_max_min), also required here so a missing key stops the worker's start too, before
 * a structure needs an exit (G12). The worker's start also refuses an `exit_max_min` that would not
 * reach the natural before the close, at or above the skeleton's `time_exit_minutes_before_close`.
 */
export const exits = z.strictObject({ exit_step_s: int(5, 600), exit_max_min: int(1, 60) });

const cycle = { observer, analyzer, exits };

export const workerSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'worker'), ledger, queue, jobs, ...cycle, ...devOnlyShape, dev_session_table: devSessionTable }),
  paper: z.strictObject({ ...orderPathShape('paper', 'worker'), ledger, queue, jobs, ...cycle, session_table: sessionTable }),
  live: z.strictObject({ ...orderPathShape('live', 'worker'), ledger, queue, jobs, ...cycle, session_table: sessionTable }),
};
