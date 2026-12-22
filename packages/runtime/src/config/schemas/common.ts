// The parts every process schema shares (Step 0e, item 4; G12). Every object is strict (an
// unknown key refuses) and every key is required: nothing here may supply a value the file
// did not write (tests/guards/config-schemas-have-no-defaults.test.ts). Ranges follow 0c's
// DbClientOptions and 0d's ledger options.
import { z } from 'zod';

export const int = (min: number, max: number) => z.int().min(min).max(max);
export const text = z.string().min(1).max(255);
export const absolutePath = z.string().min(2).max(1024).regex(/^\//);

export const PROFILES = ['dev', 'paper', 'live'] as const;
export type Profile = (typeof PROFILES)[number];

export const probe = z.strictObject({
  host: text,
  // 0 lets a test ask for an ephemeral port; a committed file never holds 0.
  port: int(0, 65535),
  check_timeout_ms: int(1, 10_000),
});

/** The shutdown stages each process kind runs, in order (Step 0f, spec 2.7.3). */
export const STAGE_KEYS = {
  worker: ['stop_taking_work_ms', 'finish_or_release_job_ms', 'stop_sealer_ms', 'close_database_ms', 'flush_logs_ms'],
  executor: ['stop_taking_work_ms', 'finish_or_release_job_ms', 'stop_sealer_ms', 'close_database_ms', 'flush_logs_ms'],
  validator: ['stop_taking_work_ms', 'finish_or_release_job_ms', 'stop_sealer_ms', 'close_database_ms', 'flush_logs_ms'],
  'validator-review': ['stop_taking_work_ms', 'close_database_ms', 'flush_logs_ms'],
  desk: ['stop_taking_work_ms', 'close_database_ms', 'flush_logs_ms'],
} as const;
export type StageKey = (typeof STAGE_KEYS)[keyof typeof STAGE_KEYS][number];

/**
 * A kind's shutdown keys: the grace ceiling and one budget per stage it runs (a stage it does
 * not run is an unknown key). pg-boss never stops in under 1000 ms, so the drain's budget is
 * at least that. The sum rule (stages + 1000 <= grace) is checked across keys in check.ts.
 */
export function shutdownFor(kind: keyof typeof STAGE_KEYS) {
  const stages = Object.fromEntries(STAGE_KEYS[kind].map((k) => [k, k === 'finish_or_release_job_ms' ? int(1000, 60_000) : int(1, 60_000)]));
  return z.strictObject({ grace_ms: int(1000, 120_000), stages: z.strictObject(stages) });
}

/** One database connection: 0c's client options, less the role and password (both derived). */
export const connection = z.strictObject({
  host: text,
  port: int(1, 65535),
  name: text,
  pool_size: int(1, 32),
  connect_timeout_ms: int(100, 60_000),
  lock_wait_timeout_ms: int(1, 60_000),
  transaction_timeout_ms: int(100, 300_000),
  application_name: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
});

/** 0d's required options for a process that seals (worker, executor, validator from Step 1d). */
export const ledger = z.strictObject({
  spool_root: absolutePath,
  sealer_child_entry: absolutePath,
  lock_timeout_ms: int(1, 60_000),
  pass_interval_ms: int(10, 60_000),
  sealer_seen_limit_ms: int(1, 3_600_000),
  oldest_unsealed_limit_ms: int(1, 86_400_000),
});

export const binding = z.enum(['paper', 'live']);

/**
 * The dev stack's replay clock service (Step 1a2, G3): a dev-profile file names it, and the
 * process's clock is the replayed day (packages/runtime/src/replay-clock-source.ts). Every
 * kind's dev schema requires it; no paper or live schema has it, so a paper or live file that
 * writes it is refused (tests/guards/dev-only-key-refused-outside-dev.test.ts).
 */
export const devReplayClock = z.strictObject({
  host: text,
  port: int(1, 65535),
  poll_interval_ms: int(100, 60_000),
  timeout_ms: int(100, 10_000),
});

export interface ProfileSchemas {
  readonly dev: z.ZodType;
  readonly paper: z.ZodType;
  readonly live: z.ZodType;
}

/** The keys of an order-path file, for the profile named by `profile` and the process kind. */
export function orderPathShape(profile: Profile, kind: Exclude<keyof typeof STAGE_KEYS, 'desk'>) {
  return { profile: z.literal(profile), binding, probe, shutdown: shutdownFor(kind), database: connection };
}

/** The keys only a dev-profile file has (Step 1a2). */
export const devOnlyShape = { dev_replay_clock: devReplayClock };
