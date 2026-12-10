// The staged shutdown runner (Step 0f, spec 2.5): stages run in order, each within its budget;
// a stage past its budget is cut (signal aborted, cut hook run) and the next stage still runs;
// a failing stage is recorded and the next still runs; each outcome is counted.
import { InMemoryMetrics } from './observability/metrics.ts';
import { runStages, type ShutdownStage, type Timers } from './shutdown.ts';

/** Timers a test fires by hand: fire(ms) runs every timer whose budget is at most ms. */
function manualTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 0;
  const timers: Timers = {
    set: (fn, ms) => {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clear: (h) => {
      pending.delete(h as number);
    },
  };
  return { timers, pending, fireAll: () => [...pending.values()].forEach((t) => t.fn()) };
}

const tick = () => new Promise((r) => setImmediate(r));

test('stages run in order and each sees the previous one finished', async () => {
  const order: string[] = [];
  const stage = (name: string): ShutdownStage => ({
    name,
    budgetMs: 1000,
    run: async () => {
      order.push(`start ${name}`);
      await tick();
      order.push(`end ${name}`);
    },
  });
  const metrics = new InMemoryMetrics({ stage: ['a', 'b'] });
  const r = await runStages([stage('a'), stage('b')], { metrics });
  expect(order).toEqual(['start a', 'end a', 'start b', 'end b']);
  expect(r).toEqual({ results: [{ name: 'a', outcome: 'ok' }, { name: 'b', outcome: 'ok' }], ok: true });
  expect(metrics.records.map((m) => m.labels)).toEqual([{ stage: 'a', outcome: 'ok' }, { stage: 'b', outcome: 'ok' }]);
});

test('a stage past its budget is cut: its signal aborts, its cut hook runs, and the next stage runs', async () => {
  const m = manualTimers();
  let seen: AbortSignal | null = null;
  let cut = 0;
  const ran: string[] = [];
  const done = runStages(
    [
      { name: 'stuck', budgetMs: 5, run: (signal) => ((seen = signal), new Promise(() => undefined)), onCut: () => void cut++ },
      { name: 'after', budgetMs: 5, run: async () => void ran.push('after') },
    ],
    { timers: m.timers },
  );
  await tick();
  m.fireAll();
  const r = await done;
  expect(seen).not.toBeNull();
  expect((seen as unknown as AbortSignal).aborted).toBe(true);
  expect(cut).toBe(1);
  expect(ran).toEqual(['after']);
  expect(r).toEqual({ results: [{ name: 'stuck', outcome: 'timeout' }, { name: 'after', outcome: 'ok' }], ok: false });
  expect(m.pending.size).toBe(0);
});

test('a failing stage is recorded and the next stage runs; a throwing cut hook is still a timeout', async () => {
  const m = manualTimers();
  const done = runStages(
    [
      { name: 'fails', budgetMs: 5, run: async () => Promise.reject(new Error('planted')) },
      {
        name: 'cut-throws',
        budgetMs: 5,
        run: () => new Promise(() => undefined),
        onCut: () => {
          throw new Error('planted');
        },
      },
      { name: 'last', budgetMs: 5, run: async () => undefined },
    ],
    { timers: m.timers },
  );
  for (let i = 0; i < 5; i++) await tick();
  m.fireAll();
  const r = await done;
  expect(r.results.map((x) => x.outcome)).toEqual(['failed', 'timeout', 'ok']);
  expect(r.ok).toBe(false);
});

test('real timers: a 20 ms budget cuts a stage that never ends', async () => {
  const r = await runStages([{ name: 'stuck', budgetMs: 20, run: () => new Promise(() => undefined) }]);
  expect(r.results).toEqual([{ name: 'stuck', outcome: 'timeout' }]);
});
