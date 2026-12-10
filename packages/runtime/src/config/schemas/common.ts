// The parts every process schema shares (Step 0e, item 4; G12). Every object is strict (an
// unknown key refuses) and every key is required: nothing here may supply a value the file
// did not write (tests/guards/config-schemas-have-no-defaults.test.ts). Ranges follow 0c's
// DbClientOptions and 0d's ledger options.
import { z } from 'zod';

const int = (min: number, max: number) => z.int().min(min).max(max);
const text = z.string().min(1).max(255);
const absolutePath = z.string().min(2).max(1024).regex(/^\//);

export const PROFILES = ['dev', 'paper', 'live'] as const;
export type Profile = (typeof PROFILES)[number];

export const probe = z.strictObject({
  host: text,
  // 0 lets a test ask for an ephemeral port; a committed file never holds 0.
  port: int(0, 65535),
  check_timeout_ms: int(1, 10_000),
});

export const shutdown = z.strictObject({ deadline_ms: int(1000, 60_000) });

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

/** 0d's required options for a process that seals (worker, executor). */
export const ledger = z.strictObject({
  spool_root: absolutePath,
  sealer_child_entry: absolutePath,
  lock_timeout_ms: int(1, 60_000),
  pass_interval_ms: int(10, 60_000),
  sealer_seen_limit_ms: int(1, 3_600_000),
  oldest_unsealed_limit_ms: int(1, 86_400_000),
});

export const binding = z.enum(['paper', 'live']);

export interface ProfileSchemas {
  readonly dev: z.ZodType;
  readonly paper: z.ZodType;
  readonly live: z.ZodType;
}

/** The keys of an order-path file, for the profile named by `profile`. */
export function orderPathShape(profile: Profile) {
  return { profile: z.literal(profile), binding, probe, shutdown, database: connection };
}
