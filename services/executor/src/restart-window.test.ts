// The Executor's restart window agrees with ibkr-orders' (py/broker_ibkr/tests/
// test_restart_window.py's vectors, the same instants and answers): New York time around the
// configured restart, across midnight and both daylight-saving changes (Step 1e; G3).
import { Instant } from '@granivan/core';
import { inRestartWindow, restartInstants } from './restart-window.ts';

const LATE = { timeEt: '23:45', windowBeforeMinutes: 5, windowAfterMinutes: 20 };

test.each([
  ['2026-12-22T04:39:59Z', false], // 23:39:59 EST, just before the window
  ['2026-12-22T04:40:00Z', true], // 23:40 EST, its first instant
  ['2026-12-22T04:45:00Z', true], // the restart itself
  ['2026-12-22T05:04:59Z', true], // 00:04:59 the next day: the window crosses midnight
  ['2026-12-22T05:05:00Z', false], // its end is not in it
  ['2026-12-21T15:00:00Z', false], // 10:00 EST
  ['2026-07-01T03:45:00Z', true], // 23:45 EDT, in summer (UTC-4)
  ['2026-07-01T04:45:00Z', false], // 00:45 EDT: an hour late in summer
  ['2026-03-09T03:45:00Z', true], // the day the clocks go forward
  ['2026-11-02T04:45:00Z', true], // the day they go back
  ['2026-03-09T03:39:59Z', false],
  ['2026-11-02T05:05:00Z', false],
] as const)('%s in the window: %s', (at, inside) => {
  expect(inRestartWindow(Instant.parse(at.replace('Z', '.000000Z')), LATE)).toBe(inside);
});

test('the restarts are the New York days before, of and after the instant', () => {
  const r = restartInstants(Instant.parse('2026-12-22T12:00:00.000000Z'), LATE).map((i) => i.toString());
  expect(r).toEqual(['2026-12-22T04:45:00.000000Z', '2026-12-23T04:45:00.000000Z', '2026-12-24T04:45:00.000000Z']);
});

test('a restart time inside the spring-forward gap resolves to one instant, not none', () => {
  const early = { timeEt: '02:30', windowBeforeMinutes: 5, windowAfterMinutes: 20 };
  const r = restartInstants(Instant.parse('2026-03-08T12:00:00.000000Z'), early);
  expect(r).toHaveLength(3);
  // 02:30 does not exist on 2026-03-08; it reads as 03:30 EDT (07:30Z) or 01:30 EST (06:30Z) at the latest.
  expect(['2026-03-08T06:30:00.000000Z', '2026-03-08T07:30:00.000000Z']).toContain(r[1]?.toString());
});
