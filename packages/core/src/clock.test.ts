// The injected clock (G3): FixedClock and SteppingClock behave as documented, and the
// system clock reads a UTC instant. Ages in tests are measured against a FixedClock or a
// vector's own `now`, never against the wall clock, so no fixture goes stale as the
// calendar passes (the idea of inflect-compliance's observation-clock-is-relative guard).
import { FixedClock, ReplayClock, SteppingClock, systemClock } from './clock.ts';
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

describe('ReplayClock (Step 1a2)', () => {
  const open = Instant.parse('2026-12-14T14:30:00.000000Z');
  const mono = () => new SteppingClock(Instant.parse('2000-01-01T00:00:00.000000Z'), 0n);

  test('now runs at the rate from the last reading', () => {
    const m = mono();
    const clock = new ReplayClock(open, 60, m);
    expect(clock.now().toCanonical()).toBe(open.toCanonical());
    m.advance(1_000_000n);
    expect(clock.now().toCanonical()).toBe(open.plusMicros(60_000_000n).toCanonical());
  });

  test('a new reading moves now, and its rate applies from it', () => {
    const m = mono();
    const clock = new ReplayClock(open, 60, m);
    const later = open.plusMicros(3_600_000_000n);
    clock.setReading(later, 1);
    m.advance(2_000_000n);
    expect(clock.now().toCanonical()).toBe(later.plusMicros(2_000_000n).toCanonical());
  });

  test('now never steps backwards after an earlier reading', () => {
    const m = mono();
    const clock = new ReplayClock(open, 60, m);
    m.advance(1_000_000n);
    const seen = clock.now();
    clock.setReading(open, 60);
    expect(clock.now().toCanonical()).toBe(seen.toCanonical());
  });

  test('monotonic time is the process own, at any rate', () => {
    const m = mono();
    const clock = new ReplayClock(open, 60, m);
    m.advance(5n);
    expect(clock.monotonicNs()).toBe(5000n);
  });

  test.each([0, -1, 1.5, Number.NaN])('a rate of %p is refused', (rate) => {
    expect(() => new ReplayClock(open, rate)).toThrow(RangeError);
  });
});
