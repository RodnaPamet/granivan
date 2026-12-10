// Staleness (Step 0f, spec 2.4; Q16): measured from the first occurrence due after the last
// finished run. A daily class is stale one limit after a missed run; a market-hours class is not
// stale overnight or over a weekend, and is stale one limit after Monday's first occurrence.
import { createQueueClient } from './pgboss-adapter.ts';
import { cadenceSeconds, isStale } from './staleness.ts';

// pg-boss evaluates crons without a connection; previewSchedule never opens one.
const client = createQueueClient(
  { host: '127.0.0.1', port: 1, database: 'none', user: 'none', password: () => 'none', poolSize: 1, applicationName: 'preview', connectTimeoutMs: 100 },
  { error: () => undefined },
);
const preview = (cron: string, from: Date, count: number) => client.previewSchedule(cron, from, count);
const d = (iso: string) => new Date(iso);

test('a daily 04:17 New York class: fresh until the limit after the missed occurrence, stale after', () => {
  const lastRun = d('2026-12-09T09:17:05Z'); // 04:17:05 New York (EST)
  const nextDue = d('2026-12-10T09:17:00Z');
  expect(isStale('17 4 * * *', lastRun, d('2026-12-10T09:16:00Z'), 3600, preview)).toBe(false);
  expect(isStale('17 4 * * *', lastRun, new Date(nextDue.getTime() + 3600_000), 3600, preview)).toBe(false);
  expect(isStale('17 4 * * *', lastRun, new Date(nextDue.getTime() + 3601_000), 3600, preview)).toBe(true);
});

test('a market-hours class is not stale over a weekend; it is stale a limit after Monday 09:30', () => {
  const cron = '*/5 9-15 * * 1-5';
  const friday = d('2026-12-11T20:55:10Z'); // 15:55:10 New York, the last run of the week
  expect(isStale(cron, friday, d('2026-12-13T12:00:00Z'), 900, preview)).toBe(false);
  expect(isStale(cron, friday, d('2026-12-14T14:15:00Z'), 900, preview)).toBe(false); // Monday 09:15, 15 min after 09:00
  expect(isStale(cron, friday, d('2026-12-14T14:15:01Z'), 900, preview)).toBe(true);
});

test('daylight saving: the 04:17 occurrence moves with New York, not with UTC', () => {
  const runs = preview('17 4 * * *', d('2026-03-07T00:00:00Z'), 3).map((x) => x.toISOString());
  expect(runs).toEqual(['2026-03-07T09:17:00.000Z', '2026-03-08T08:17:00.000Z', '2026-03-09T08:17:00.000Z']);
});

test('cadence is the shortest gap between occurrences', () => {
  expect(cadenceSeconds(preview('17 4 * * *', d('2026-01-01T00:00:00Z'), 400))).toBe(82_800); // the spring-forward day is 23 hours
  expect(cadenceSeconds(preview('*/5 9-15 * * 1-5', d('2026-01-01T00:00:00Z'), 50))).toBe(300);
  expect(cadenceSeconds([d('2026-01-01T00:00:00Z')])).toBe(Number.POSITIVE_INFINITY);
});
