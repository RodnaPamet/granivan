// The job-handler registry (Step 0f, spec 2.3.2; "executor registry" in the prompt, renamed
// because "executor" names services/executor). A closed union of job classes, each with its
// payload schema, its trigger, whether its heartbeat is watched, and its handler. A handler
// re-reads what it acts on when it runs; nothing in its payload is a snapshot to trust.
import type { ActorContext, CalendarDate, Clock, ErrorCode, Logger, Span } from '@granivan/core';
import type { Tx } from '@granivan/db';
import { z } from 'zod';
import { calendarCheck } from './jobs/calendar-check.ts';
import { sampleDailySeal } from './jobs/sample-daily-seal.ts';
import { skeletonCycle, type CycleServices } from './jobs/skeleton-cycle.ts';
import type { PeriodSession } from './period.ts';

export type JobClass = 'calendar-check' | 'sample-daily-seal' | 'skeleton-cycle';
export const JOB_CLASSES: readonly JobClass[] = ['calendar-check', 'sample-daily-seal', 'skeleton-cycle'];

/**
 * A scheduled class runs on `every-day` or only on `session-days` (Step 1g0, G3): a
 * session-days run whose period the session table states CLOSED completes without its handler;
 * on an OPEN or NOT_COVERED period the handler runs and sees the period's session, so a
 * NOT_COVERED day is refused by the handler, never guessed a normal day.
 */
export type JobTrigger = { readonly kind: 'schedule'; readonly days: 'every-day' | 'session-days' } | { readonly kind: 'enqueue' };

export interface JobContext {
  readonly job: JobClass;
  readonly jobId: string;
  readonly attempt: number;
  /** The New York period of a scheduled run; null for an enqueued job. */
  readonly period: CalendarDate | null;
  /** The session table's answer for that period (Step 1g0); null for an enqueued job. */
  readonly session: PeriodSession | null;
  /** The claim transaction: every write of the run commits or rolls back with the claim. */
  readonly tx: Tx;
  readonly log: Logger;
  readonly span: Span;
  readonly clock: Clock;
  readonly actor: ActorContext;
  readonly ledger: { readonly lockTimeoutMs: number };
  /** Aborted by the shutdown drain's cut. */
  readonly signal: AbortSignal;
  /** The cycle's reads (Step 1c); null where the process runs no cycle (a test's own deps). */
  readonly cycle: CycleServices | null;
}

/**
 * `refused-recorded` (Step 1f): the handler refused its work and recorded the refusal itself
 * (the skeleton cycle's `recorder.cycle` record, G26). Its writes commit with the claim like
 * `done`; run-job then pages with the code. `refused` rolls everything back.
 */
export type JobOutcome = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly code: ErrorCode } | { readonly kind: 'refused-recorded'; readonly code: ErrorCode };

export interface JobDefinition<P = unknown> {
  readonly name: JobClass;
  readonly payload: z.ZodType<P>;
  readonly trigger: JobTrigger;
  /** 'on-demand' classes opt out of WORKER_STALE (Q16). */
  readonly heartbeat: 'watched' | 'on-demand';
  readonly handler: (ctx: JobContext, payload: P) => Promise<JobOutcome>;
}

export type JobRegistry = { readonly [C in JobClass]: JobDefinition };

export const JOB_HANDLER_REGISTRY: JobRegistry = {
  // Step 1g0: the daily comparison of the session table with the market-data service's market hours, every
  // day (a weekend is compared as closed), before the first entry window.
  'calendar-check': {
    name: 'calendar-check',
    payload: z.strictObject({}),
    trigger: { kind: 'schedule', days: 'every-day' },
    heartbeat: 'watched',
    handler: calendarCheck,
  },
  'sample-daily-seal': {
    name: 'sample-daily-seal',
    payload: z.strictObject({}),
    trigger: { kind: 'schedule', days: 'every-day' },
    heartbeat: 'watched',
    handler: sampleDailySeal,
  },
  // Step 1c: enqueued (the dev stack's cycle tool; Step 1g schedules it at OD-31's windows on
  // the session table). On-demand: an absent cycle is not a stale worker.
  'skeleton-cycle': {
    name: 'skeleton-cycle',
    payload: z.strictObject({}),
    trigger: { kind: 'enqueue' },
    heartbeat: 'on-demand',
    handler: skeletonCycle,
  },
};
