// SIGTERM and SIGINT (Step 0f, spec 2.5): the first signal runs the stages and exits 0 when all
// were ok, 70 when one failed or was cut; the grace timer exits 70; a second signal exits 70 at
// once. Signals and timers are the test's own.
import type { ShutdownStage, Timers } from '@granivan/core';
import { installShutdown } from './shutdown.ts';

function rig(stages: ShutdownStage[], graceMs = 10_000) {
  const handlers = new Map<string, () => void>();
  const exits: number[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const t: Timers = {
    set: (fn, ms) => {
      const h = { fn, ms, cleared: false };
      timers.push(h);
      return h;
    },
    clear: (h) => {
      (h as { cleared: boolean }).cleared = true;
    },
  };
  installShutdown({ stages: () => stages, graceMs, exit: (s) => exits.push(s), on: (sig, fn) => handlers.set(sig, fn), timers: t });
  return { signal: (s: 'SIGTERM' | 'SIGINT') => (handlers.get(s) as () => void)(), exits, timers };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const ok = (name: string, seen: string[] = []): ShutdownStage => ({ name, budgetMs: 100, run: async () => void seen.push(name) });

test('SIGTERM runs every stage in order and exits 0', async () => {
  const seen: string[] = [];
  const r = rig([ok('a', seen), ok('b', seen)]);
  r.signal('SIGTERM');
  await settle();
  expect(seen).toEqual(['a', 'b']);
  expect(r.exits).toEqual([0]);
  expect(r.timers.every((t) => t.cleared)).toBe(true);
});

test('SIGINT is the same signal', async () => {
  const r = rig([ok('a')]);
  r.signal('SIGINT');
  await settle();
  expect(r.exits).toEqual([0]);
});

test('a failing stage exits 70 after the later stages ran', async () => {
  const seen: string[] = [];
  const r = rig([{ name: 'bad', budgetMs: 100, run: () => Promise.reject(new Error('planted')) }, ok('after', seen)]);
  r.signal('SIGTERM');
  await settle();
  expect(seen).toEqual(['after']);
  expect(r.exits).toEqual([70]);
});

test('the grace timer exits 70; a second signal exits 70 at once', async () => {
  const r = rig([{ name: 'stuck', budgetMs: 100_000, run: () => new Promise(() => undefined) }], 500);
  r.signal('SIGTERM');
  await settle();
  expect(r.exits).toEqual([]);
  r.signal('SIGTERM');
  expect(r.exits).toEqual([70]);
  const grace = r.timers.find((t) => t.ms === 500);
  grace?.fn();
  expect(r.exits).toEqual([70, 70]);
});
