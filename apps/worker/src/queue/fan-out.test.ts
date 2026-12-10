// Per-item failure isolation (Step 0f, spec 2.3.8): a failing item is counted by its code and
// never stops the others; each item's key is the period key and its own key; the concurrency
// bound holds.
import { GranivanError, InMemoryMetrics, createLogger, systemClock } from '@granivan/core';
import { fanOut } from './fan-out.ts';

const log = () => {
  const lines: string[] = [];
  return { lines, log: createLogger({ clock: systemClock, sink: { write: (l) => lines.push(l) }, process: 'worker-paper', binding: 'paper', level: 'debug', metrics: new InMemoryMetrics() }) };
};

test('one item failing leaves the others done, and its code is counted', async () => {
  const seen: string[] = [];
  const { lines, log: l } = log();
  const r = await fanOut(
    ['a', 'b', 'c', 'd'],
    'job:2026-12-10',
    (x) => x,
    async (x, key) => {
      seen.push(key);
      if (x === 'b') throw new GranivanError('JOB_HANDLER_FAILED', 'planted');
      if (x === 'c') throw new Error('no code');
    },
    { concurrency: 2, log: l },
  );
  expect(r).toEqual({ ok: 2, failed: 2, failedCodes: ['JOB_HANDLER_FAILED', 'JOB_HANDLER_FAILED'] });
  expect(seen.sort()).toEqual(['job:2026-12-10:a', 'job:2026-12-10:b', 'job:2026-12-10:c', 'job:2026-12-10:d']);
  expect(lines.filter((x) => x.includes('fan_out.item_failed'))).toHaveLength(2);
});

test('no more than the concurrency bound run at once', async () => {
  let running = 0;
  let peak = 0;
  await fanOut(
    Array.from({ length: 10 }, (_, i) => i),
    'p',
    String,
    async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setImmediate(r));
      running--;
    },
    { concurrency: 3, log: log().log },
  );
  expect(peak).toBe(3);
});

test('no items is no work', async () => {
  expect(await fanOut([], 'p', String, async () => undefined, { concurrency: 4, log: log().log })).toEqual({ ok: 0, failed: 0, failedCodes: [] });
});
