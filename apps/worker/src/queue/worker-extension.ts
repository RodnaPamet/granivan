// The worker's own start, step 13b of the runtime's sequence (Step 0f, spec 2.3.6): its queue
// client as worker_<binding> with its own pool, the classes and policies from configuration, the
// schedules of its binding, a heartbeat readiness check per watched class, and its part of the
// staged shutdown (stop fetching; let the job in flight finish, or abort it on the cut).
import { randomBytes } from 'node:crypto';
import { GranivanError, codeOf, noopTracer, type MetricSink } from '@granivan/core';
import { loadSkeleton } from '../analyzer/parameters.ts';
import { readPasswordFile } from '@granivan/db';
import type { ExtendContext, ProcessExtension } from '@granivan/runtime';
import type { RunDeps } from './deps.ts';
import { workerHeartbeatChecks } from './heartbeat.ts';
import { JOB_HANDLER_REGISTRY } from './job-classes.ts';
import { createQueueClient, type JobClassPolicy, type QueueEventSink } from './pgboss-adapter.ts';
import { startQueue } from './start.ts';
import { httpQuant } from '../analyzer/quant-client.ts';
import { brokerToolPins, tcpMarketData, tcpMarketHours } from '../observer/market-data.ts';
import { sessionTableFor } from '../observer/session-table-source.ts';
import type { CycleServices } from './jobs/skeleton-cycle.ts';
import type { WorkerCycleConfig } from '@granivan/runtime';

/** The cycle's reads from configuration (Step 1c). The session table is read at start (Step 1g0: the committed one on paper and live), so a missing or refused table stops the start. */
export function cycleServices(c: WorkerCycleConfig, binding: 'paper' | 'live', clientName: string): CycleServices {
  const table = sessionTableFor(c);
  exitLadderFitsTheTimeExit(c);
  const pins = brokerToolPins();
  return {
    binding,
    accountAlias: c.accountAlias,
    parametersFile: c.parametersFile,
    feeRow: {
      venue: 'ibkr',
      source: 'IB-36',
      per_contract: { amount: c.feeRow.perContract, currency: 'USD' },
      per_order_minimum: { amount: c.feeRow.perOrderMinimum, currency: 'USD' },
    },
    sessionTable: () => table,
    marketData: tcpMarketData(c.marketData, pins, clientName),
    marketHours: tcpMarketHours(c.marketData, pins, clientName),
    quant: (signal) => httpQuant(c.quant, signal),
  };
}

/**
 * Step 1g2 (§6.4.5, G12): the exit ladder must reach the natural before the session closes, so
 * `exit_max_min` is below the skeleton's `time_exit_minutes_before_close`; otherwise the start
 * stops (CONFIG_REFUSED), found before a structure needs an exit.
 */
export function exitLadderFitsTheTimeExit(c: WorkerCycleConfig): void {
  let minutes: number;
  try {
    minutes = loadSkeleton(c.parametersFile).timeExitMinutesBeforeClose;
  } catch (err) {
    throw new GranivanError('CONFIG_REFUSED', `the skeleton parameter file is refused (${codeOf(err) ?? 'STRATEGY_PARAMETERS_INVALID'})`);
  }
  if (c.exits.exitMaxMinutes >= minutes) throw new GranivanError('CONFIG_REFUSED', 'exits.exit_max_min must be below the time exit\'s minutes before the close');
}

/** pg-boss's error events, counted by kind; the line names the error class and SQLSTATE only. */
function queueEvents(metrics: MetricSink, ctx: ExtendContext): QueueEventSink {
  return {
    error: (_kind, err) => {
      metrics.counter('queue.errors', 1, { kind: 'fetch' });
      const sqlstate = typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : null;
      ctx.log.warn('queue.error', { error_class: err instanceof Error ? err.name : typeof err, sqlstate });
    },
  };
}

export async function startWorkerQueue(ctx: ExtendContext): Promise<ProcessExtension> {
  const q = ctx.config.queue;
  const ledger = ctx.config.ledger;
  if (q === null || ledger === null || ctx.config.cycle === null) throw new GranivanError('CONFIG_REFUSED', 'the worker needs its queue, jobs, ledger, observer and analyzer sections');
  const drainMs = ctx.config.shutdown.stages['finish_or_release_job_ms'];
  if (drainMs === undefined) throw new GranivanError('CONFIG_REFUSED', 'shutdown.stages.finish_or_release_job_ms is required for the worker');

  const policies: Record<string, JobClassPolicy> = {};
  const heartbeatLimits: Record<string, number> = {};
  for (const [jobClass, j] of Object.entries(q.jobs)) {
    policies[jobClass] = {
      retryLimit: j.retryLimit,
      retryDelaySeconds: j.retryDelaySeconds,
      retryBackoff: j.retryBackoff,
      retryDelayMaxSeconds: j.retryDelayMaxSeconds,
      expireSeconds: j.expireSeconds,
      retentionSeconds: j.retentionSeconds,
      deleteAfterSeconds: j.deleteAfterSeconds,
      concurrency: j.concurrency,
      pollingIntervalSeconds: q.pollingIntervalSeconds,
    };
    heartbeatLimits[jobClass] = j.heartbeatLimitSeconds;
  }

  const o = ctx.dbOptions;
  const client = createQueueClient(
    {
      host: o.host,
      port: o.port,
      database: o.database,
      user: o.role,
      // Never throws mid-handshake (OD-91): a bad file answers with a password no role has.
      password: () => {
        try {
          return readPasswordFile(o.passwordFile);
        } catch {
          return randomBytes(32).toString('hex');
        }
      },
      poolSize: q.poolSize,
      applicationName: o.applicationName,
      connectTimeoutMs: o.connectTimeoutMs,
    },
    queueEvents(ctx.metrics, ctx),
  );

  const cut = new AbortController();
  const deps: RunDeps = {
    client,
    registry: JOB_HANDLER_REGISTRY,
    policies,
    log: ctx.log,
    metrics: ctx.metrics,
    tracer: noopTracer,
    db: ctx.db,
    // The process clock (the replay clock on the dev stack, Step 1a2). pg-boss's schedules and
    // the heartbeat stay on real time, like every rule that reads the database clock.
    clock: ctx.clock,
    processName: ctx.entry.name,
    binding: ctx.binding,
    transactionTimeoutMs: o.transactionTimeoutMs,
    ledgerLockTimeoutMs: ledger.lockTimeoutMs,
    signal: cut.signal,
    cycle: cycleServices(ctx.config.cycle, ctx.binding, ctx.entry.name),
  };
  let started;
  try {
    started = await startQueue(deps, heartbeatLimits);
  } catch (err) {
    await client.stop(1000).catch(() => undefined);
    throw err;
  }
  const classes = started.classes;
  return {
    checks: workerHeartbeatChecks(ctx.db, ctx.entry.name, started.watched, (cron, from, count) => client.previewSchedule(cron, from, count)),
    stopTakingWork: async () => {
      for (const c of classes) await client.offWork(c);
    },
    // pg-boss waits for the handler in flight up to the stage budget, then closes its pool. A job
    // it abandons rolls back (its claim transaction never commits) and is retried after expiry.
    drain: async () => {
      await client.stop(drainMs);
    },
    onDrainCut: () => cut.abort(),
  };
}
