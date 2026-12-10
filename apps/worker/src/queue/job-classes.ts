// The job-handler registry (Step 0f, spec 2.3.2; "executor registry" in the prompt, renamed
// because "executor" names services/executor). A closed union of job classes, each with its
// payload schema, its trigger, whether its heartbeat is watched, and its handler. A handler
// re-reads what it acts on when it runs; nothing in its payload is a snapshot to trust.
import type { ActorContext, CalendarDate, Clock, ErrorCode, Logger, Span } from '@granivan/core';
import type { Tx } from '@granivan/db';
import { z } from 'zod';
import { sampleDailySeal } from './jobs/sample-daily-seal.ts';

export type JobClass = 'sample-daily-seal';
export const JOB_CLASSES: readonly JobClass[] = ['sample-daily-seal'];

export type JobTrigger = { readonly kind: 'schedule' } | { readonly kind: 'enqueue' };

export interface JobContext {
  readonly job: JobClass;
  readonly jobId: string;
  readonly attempt: number;
  /** The New York period of a scheduled run; null for an enqueued job. */
  readonly period: CalendarDate | null;
  /** The claim transaction: every write of the run commits or rolls back with the claim. */
  readonly tx: Tx;
  readonly log: Logger;
  readonly span: Span;
  readonly clock: Clock;
  readonly actor: ActorContext;
  readonly ledger: { readonly lockTimeoutMs: number };
  /** Aborted by the shutdown drain's cut. */
  readonly signal: AbortSignal;
}

export type JobOutcome = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly code: ErrorCode };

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
  'sample-daily-seal': {
    name: 'sample-daily-seal',
    payload: z.strictObject({}),
    trigger: { kind: 'schedule' },
    heartbeat: 'watched',
    handler: sampleDailySeal,
  },
};
