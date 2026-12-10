// The injected clock (G3): FixedClock and SteppingClock behave as documented, and the
// system clock reads a UTC instant. Ages in tests are measured against a FixedClock or a
// vector's own `now`, never against the wall clock, so no fixture goes stale as the
// calendar passes (the idea of inflect-compliance's observation-clock-is-relative guard).
import { FixedClock, SteppingClock, systemClock } from './clock.ts';
import { Instant } from './instant.ts';

const t0 = Instant.parse('2026-12-09T15:00:00.000000Z');

test('a FixedClock always reads the same instant and monotonic value', () => {
  const clock = new FixedClock(t0, 42n);
  expect([clock.now(), clock.now()].map(String)).toEqual([t0.toString(), t0.toString()]);
  expect([clock.monotonicNs(), clock.monotonicNs()]).toEqual([42n, 42n]);
});

test('a SteppingClock returns, then advances, one counter for both readers', () => {
  const clock = new SteppingClock(t0, 1_000_000n);
  expect(clock.now().toString()).toBe('2026-12-09T15:00:00.000000Z');
  expect(clock.now().toString()).toBe('2026-12-09T15:00:01.000000Z');
  expect(clock.monotonicNs()).toBe(2_000_000_000n);
  clock.advance(500_000n);
  expect(clock.now().toString()).toBe('2026-12-09T15:00:03.500000Z');
  expect(() => clock.advance(-1n)).toThrow(RangeError);
});

test('the system clock reads a UTC instant at millisecond resolution, and a monotonic count that does not go back', () => {
  const now = systemClock.now();
  expect(now.epochMicros % 1000n).toBe(0n);
  expect(now.compare(t0)).toBe(1);
  const a = systemClock.monotonicNs();
  const b = systemClock.monotonicNs();
  expect(b >= a).toBe(true);
});
