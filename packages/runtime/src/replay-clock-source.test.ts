// The dev stack's replay clock reader (Step 1a2, G3): one reading at start or the process
// refuses REPLAY_CLOCK_UNREACHABLE; every poll_interval_ms a fresh reading; a jump of the
// replayed day is followed; any other answer is refused.
import http from 'node:http';
import { codeOf, Instant, systemClock } from '@granivan/core';
import type { ProcessConfig } from './config/check.ts';
import { parseReplayReading, startReplayClock } from './replay-clock-source.ts';
import { processClock } from './start.ts';

const OPEN = '2026-12-14T14:30:00.000000Z';
const body = (at: string) => JSON.stringify({ at, day: '2026-12-14', rate: 60 });

async function service(): Promise<{ port: number; set: (at: string) => void; close: () => Promise<void> }> {
  let current = body(OPEN);
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/v1/now' ? 200 : 404).end(current);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  return {
    port: (server.address() as { port: number }).port,
    set: (at) => (current = body(at)),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

test('a reading is exactly at, day and rate', () => {
  const r = parseReplayReading(body(OPEN));
  expect([r.at.toCanonical(), r.day.toCanonical(), r.rate]).toEqual([OPEN, '2026-12-14', 60]);
});

test.each([
  '[]',
  JSON.stringify({ at: OPEN, day: '2026-12-14' }),
  JSON.stringify({ at: OPEN, day: '2026-12-14', rate: 60, x: 1 }),
  JSON.stringify({ at: '2026-12-14T14:30:00Z', day: '2026-12-14', rate: 60 }),
  JSON.stringify({ at: OPEN, day: '2026-12-14', rate: '60' }),
  JSON.stringify({ at: OPEN, day: '2026-12-14', rate: 0 }),
  JSON.stringify({ at: OPEN, day: '2026-12-14', rate: 1.5 }),
])('any other answer is refused: %s', (text) => {
  expect(() => parseReplayReading(text)).toThrow();
});

test('the clock starts at the reading and follows a jump of the replayed day', async () => {
  const s = await service();
  const running = await startReplayClock({ host: '127.0.0.1', port: s.port, pollIntervalMs: 20, timeoutMs: 2000 });
  try {
    expect(running.clock.now().epochMicros >= Instant.parse(OPEN).epochMicros).toBe(true);
    const close = Instant.parse('2026-12-14T21:00:00.000000Z');
    s.set(close.toCanonical());
    for (let i = 0; i < 250 && running.clock.now().epochMicros < close.epochMicros; i++) await new Promise((r) => setTimeout(r, 20));
    expect(running.clock.now().epochMicros >= close.epochMicros).toBe(true);
  } finally {
    running.stop();
    await s.close();
  }
});

test('nothing answering at start is REPLAY_CLOCK_UNREACHABLE', async () => {
  const s = await service();
  const port = s.port;
  await s.close();
  const outcome = await startReplayClock({ host: '127.0.0.1', port, pollIntervalMs: 20, timeoutMs: 500 }).then(
    () => null,
    (e: unknown) => codeOf(e),
  );
  expect(outcome).toBe('REPLAY_CLOCK_UNREACHABLE');
});

test('processClock: a file that names the replay clock gets it; any other gets the system clock', async () => {
  const s = await service();
  const closers: (() => Promise<void>)[] = [];
  try {
    const dev = { devReplayClock: { host: '127.0.0.1', port: s.port, pollIntervalMs: 1000, timeoutMs: 2000 } } as unknown as ProcessConfig;
    const clock = await processClock(dev, closers);
    const at = clock.now();
    expect(at.epochMicros >= Instant.parse(OPEN).epochMicros && at.epochMicros < Instant.parse('2026-12-14T16:00:00.000000Z').epochMicros).toBe(true);
    expect(closers).toHaveLength(1);
    const paper = await processClock({ devReplayClock: null } as unknown as ProcessConfig, closers);
    expect(paper).toBe(systemClock);
    expect(closers).toHaveLength(1);
  } finally {
    for (const c of closers) await c();
    await s.close();
  }
});
