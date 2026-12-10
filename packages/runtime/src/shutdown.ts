// SIGTERM and SIGINT (Step 0e, staged in Step 0f, spec 2.5). The first signal runs the process's
// stages in order (packages/core runStages: each within its own budget, a stage past it cut and
// the next one run) and exits 0 when every stage was ok, 70 otherwise. A shutdown that passes
// shutdown.grace_ms exits 70, and a second signal exits 70 at once. The stage budgets plus a
// second of slack fit inside the grace (a cross-key rule of the configuration), so the grace
// timer fires only when a stage's own cut did not free the process.
import { realTimers, runStages, type MetricSink, type ShutdownStage, type StageResult, type Timers } from '@granivan/core';

export interface ShutdownOptions {
  readonly stages: () => readonly ShutdownStage[];
  readonly graceMs: number;
  readonly exit: (status: number) => void;
  readonly on?: (signal: 'SIGTERM' | 'SIGINT', fn: () => void) => void;
  readonly metrics?: MetricSink;
  readonly onStage?: (r: StageResult) => void;
  readonly timers?: Timers;
}

export const SHUTDOWN_FAILED_STATUS = 70;

/** The configuration's stage keys in the order a process runs them; a kind runs those it has. */
export const STAGE_ORDER = ['stop_taking_work', 'finish_or_release_job', 'stop_sealer', 'close_database', 'flush_logs'] as const;
export type StageName = (typeof STAGE_ORDER)[number];

export function installShutdown(o: ShutdownOptions): void {
  let stopping = false;
  const timers = o.timers ?? realTimers;
  const on = o.on ?? ((signal, fn) => process.on(signal, fn));
  const handler = () => {
    if (stopping) {
      o.exit(SHUTDOWN_FAILED_STATUS);
      return;
    }
    stopping = true;
    const grace = timers.set(() => o.exit(SHUTDOWN_FAILED_STATUS), o.graceMs);
    void runStages(o.stages(), { timers, ...(o.metrics === undefined ? {} : { metrics: o.metrics }), ...(o.onStage === undefined ? {} : { onStage: o.onStage }) }).then(
      (r) => {
        timers.clear(grace);
        o.exit(r.ok ? 0 : SHUTDOWN_FAILED_STATUS);
      },
      () => {
        timers.clear(grace);
        o.exit(SHUTDOWN_FAILED_STATUS);
      },
    );
  };
  on('SIGTERM', handler);
  on('SIGINT', handler);
}
