// The staged shutdown (Step 0f, spec 2.5): a process stops in named stages, each with its own
// budget from configuration. A stage that passes its budget is cut: its signal is aborted, its
// cut hook runs (the sealer child is killed, a job's run is abandoned to pg-boss's expiry), and
// the next stage starts. A stage that fails is recorded and the next one starts. Nothing here
// throws, and nothing reads the wall clock: the caller passes the timer.
//
// Each stage's outcome is counted on `shutdown.stages` with the stage name and `ok`, `failed` or
// `timeout`. The runner reports whether every stage was `ok`; the caller turns that into the
// exit status.
import type { MetricSink } from './observability/metrics.ts';

export interface ShutdownStage {
  /** The configuration key without `_ms`: `stop_taking_work`, `finish_or_release_job`, ... */
  readonly name: string;
  readonly budgetMs: number;
  /** The stage's work. `signal` is aborted when the budget runs out. */
  run(signal: AbortSignal): Promise<void>;
  /** Runs once when the budget runs out, after the signal is aborted. */
  onCut?(): void;
}

export type StageOutcome = 'ok' | 'failed' | 'timeout';

export interface StageResult {
  readonly name: string;
  readonly outcome: StageOutcome;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface RunStagesOptions {
  readonly timers?: Timers;
  readonly metrics?: MetricSink;
  /** Called as each stage ends, before the next starts. */
  readonly onStage?: (r: StageResult) => void;
}

/** One stage: its outcome, never a throw. A late settle after a cut is ignored. */
async function runStage(stage: ShutdownStage, timers: Timers): Promise<StageOutcome> {
  const ac = new AbortController();
  let handle: unknown = null;
  const cut = new Promise<StageOutcome>((resolve) => {
    handle = timers.set(() => {
      ac.abort();
      try {
        stage.onCut?.();
      } catch {
        // A cut hook that throws is still a timeout.
      }
      resolve('timeout');
    }, stage.budgetMs);
  });
  const work = (async (): Promise<StageOutcome> => {
    try {
      await stage.run(ac.signal);
      return 'ok';
    } catch {
      return 'failed';
    }
  })();
  const outcome = await Promise.race([work, cut]);
  timers.clear(handle);
  return outcome;
}

export async function runStages(stages: readonly ShutdownStage[], o: RunStagesOptions = {}): Promise<{ readonly results: readonly StageResult[]; readonly ok: boolean }> {
  const timers = o.timers ?? realTimers;
  const results: StageResult[] = [];
  for (const stage of stages) {
    const outcome = await runStage(stage, timers);
    const r = { name: stage.name, outcome };
    results.push(r);
    o.metrics?.counter('shutdown.stages', 1, { stage: stage.name, outcome });
    o.onStage?.(r);
  }
  return { results, ok: results.every((r) => r.outcome === 'ok') };
}
