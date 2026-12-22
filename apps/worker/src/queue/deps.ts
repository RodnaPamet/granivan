// What the queue modules share (Step 0f): the client, the registry, each class's policy from
// configuration, and the observability sinks. Passed explicitly; no module-level state.
import type { Binding, Clock, Logger, MetricSink, Tracer } from '@granivan/core';
import type { DbClient } from '@granivan/db';
import type { JobDefinition } from './job-classes.ts';
import type { CycleServices } from './jobs/skeleton-cycle.ts';
import type { JobClassPolicy, QueueClient } from './pgboss-adapter.ts';

export interface QueueDeps {
  readonly client: QueueClient;
  /** The production registry, or a test's own (string-keyed so a test may add classes). */
  readonly registry: Readonly<Record<string, JobDefinition>>;
  readonly policies: Readonly<Record<string, JobClassPolicy>>;
  readonly log: Logger;
  readonly metrics: MetricSink;
  readonly tracer: Tracer;
}

export interface RunDeps extends QueueDeps {
  readonly db: DbClient;
  readonly clock: Clock;
  readonly processName: string;
  readonly binding: Binding;
  /** 0e's database.transaction_timeout_ms; also SET LOCAL on the server for each claim. */
  readonly transactionTimeoutMs: number;
  readonly ledgerLockTimeoutMs: number;
  /** Aborted by the shutdown drain's cut; a running handler sees it in its context. */
  readonly signal: AbortSignal;
  /** The skeleton cycle's reads (Step 1c); null in a test that runs no cycle. */
  readonly cycle: CycleServices | null;
}

export function definitionOf(deps: QueueDeps, jobClass: string): JobDefinition | undefined {
  return Object.hasOwn(deps.registry, jobClass) ? deps.registry[jobClass] : undefined;
}

export function policyOf(deps: QueueDeps, jobClass: string): JobClassPolicy | undefined {
  return Object.hasOwn(deps.policies, jobClass) ? deps.policies[jobClass] : undefined;
}
