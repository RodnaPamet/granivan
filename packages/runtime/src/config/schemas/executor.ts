// executor-<binding>: the vault's process. Seals into the ledger, so it carries 0d's keys.
// Step 1e adds the `executor` section: the account it sends for, its poll, the sender lease's
// lifetime, its one broker service (ibkr-orders of its binding), the signed v0 hard-caps file,
// the entry limit's tick and the venue quote's age, the exit policy key `exit_recon_max_age_s`
// and the gateway's daily restart window. Every key is required and no schema supplies a value
// (G12): a missing `exit_recon_max_age_s` stops the start (Step 1e Hardening). Step 1e2 adds the
// Reconciler's interval, the leg-skew policy key and the skeleton parameter file.
import { z } from 'zod';
import { devOnlyShape, int, ledger, orderPathShape, text, type ProfileSchemas } from './common.ts';

/** A USD price per share, a decimal string with two to four places. */
const usdPrice = z.string().regex(/^(0|[1-9][0-9]{0,5})\.[0-9]{2,4}$/);

export const executorSection = z.strictObject({
  /** The account it sends for, by alias (never the number, G37). */
  account_alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  /** How often it polls its own tables: tickets, the journal (G48: no queue). */
  poll_interval_ms: int(100, 60_000),
  /** The most tickets one poll takes. */
  batch_limit: int(1, 100),
  /** The sender lease's lifetime on the database clock (§6.4.1); renewed every poll. */
  lease_ttl_ms: int(1000, 600_000),
  /** ibkr-orders of this binding: the Executor's only broker service (Step 1b2). */
  ibkr_orders: z.strictObject({ host: text, port: int(1, 65535), connect_timeout_ms: int(100, 30_000), call_timeout_ms: int(100, 30_000) }),
  /** The v0 hard-caps file signed at the host console (§6.4.4); its public key is a declared secret. */
  hard_caps_file: z.string().regex(/^\/[A-Za-z0-9._/-]{1,254}$/),
  /** A venue quote leg received longer ago than this is QUOTE_STALE. */
  quote_max_age_ms: int(100, 600_000),
  /** The combination tick the entry limit is rounded down to (MK-7) until Step 2d's table. */
  limit_tick: usdPrice,
  /** §6.4.5 point 1: an exit for a structure not broker-reconciled within this is EXIT_RECON_STALE. */
  exit_recon_max_age_s: int(1, 3600),
  /**
   * Step 1g2 (§6.4.5): the exit price ladder steps one tick toward the natural every
   * `exit_step_s` and reaches it within `exit_max_min`. Policy keys with no code default (G12):
   * a missing one stops the start, so the gap is found before a structure needs an exit.
   */
  exit_step_s: int(5, 600),
  exit_max_min: int(1, 60),
  /** Step 1e2 (RECON_INTERVAL_S): the Reconciler runs at least this often, besides on connect and restart. */
  recon_interval_s: int(5, 3600),
  /** §6.4.6's policy key: a combination whose legs filled apart is IN_FLIGHT this long, then a break. */
  leg_skew_s: int(1, 300),
  /** The skeleton parameter file (Step 1c), read for the profit-take's exit parameters (Step 1e2). */
  skeleton_parameters_file: z.string().regex(/^\/[A-Za-z0-9._/-]{1,254}$/),
  /**
   * Step 1g (OD-07): the owner-control directory, mounted read-only: the HALT sentinel and the
   * signed command files `granivan halt` and `granivan command sign` write at the host console.
   */
  owner_control_dir: z.string().regex(/^\/[A-Za-z0-9._/-]{1,254}$/),
  /** Step 1g (§5.1): a ladder widening waits this long after the last stored move. No code default. */
  ladder_widen_dwell_s: int(60, 2_592_000),
  /** The gateway's daily restart (IB-14, Step 1b2): no send is reserved inside its window. */
  gateway_restart: z.strictObject({
    time_et: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    window_before_minutes: int(1, 60),
    window_after_minutes: int(1, 120),
  }),
});

const sender = { ledger, executor: executorSection };

/**
 * Step 1g (§5.5, §17): the NTP reference the clock-skew check asks, at start and every
 * `interval_s`; a skew above `max_skew_ms` (at most 1000) holds CLOCK_SKEW. Paper and live
 * only: the dev stack runs on its replay clock, which no reference can agree with.
 */
export const clockSkewSection = z.strictObject({
  ntp_host: text,
  ntp_port: int(1, 65535),
  timeout_ms: int(100, 10_000),
  interval_s: int(60, 300),
  max_skew_ms: int(1, 1000),
});

/**
 * Dev only (Step 1e2): whether the Reconciler runs on the dev stack. The dev day's fake account
 * holds positions no journal row explains and its fake broker serves one client at a time,
 * which the Validator shares; the dev files set it false so the stack's smoke stays the
 * Validator's refusal. Paper and live refuse the key: there the Reconciler always runs.
 */
const devReconciler = z.strictObject({ run: z.boolean() });

export const executorSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'executor'), ...sender, ...devOnlyShape, dev_reconciler: devReconciler }),
  paper: z.strictObject({ ...orderPathShape('paper', 'executor'), ...sender, clock_skew: clockSkewSection }),
  live: z.strictObject({ ...orderPathShape('live', 'executor'), ...sender, clock_skew: clockSkewSection }),
};
