// The schedule table (Step 0f, spec 2.3.3): every row names a scheduled class, a binding and a
// written reason; no occurrence over a year falls within 30 minutes of New York midnight, where
// the period (the New York date) would be ambiguous to a reader; and each class has one row.
import path from 'node:path';
import { Instant } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { sessionTableFromFile } from '../observer/session-table-source.ts';
import { JOB_CLASSES, JOB_HANDLER_REGISTRY } from './job-classes.ts';
import { nyCalendarDate } from './period.ts';
import { createQueueClient } from './pgboss-adapter.ts';
import { SCHEDULES, schedulesFor } from './schedules.ts';

const client = createQueueClient(
  { host: '127.0.0.1', port: 1, database: 'none', user: 'none', password: () => 'none', poolSize: 1, applicationName: 'preview', connectTimeoutMs: 100 },
  { error: () => undefined },
);
const NY_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

test.each(SCHEDULES.map((r) => [r.job, r] as const))('%s: a scheduled class, a binding, a reason, missed runs skipped', (_job, row) => {
  expect(JOB_CLASSES).toContain(row.job);
  expect(JOB_HANDLER_REGISTRY[row.job].trigger.kind).toBe('schedule');
  expect(row.bindings.length).toBeGreaterThan(0);
  expect(row.reason.length).toBeGreaterThanOrEqual(25);
  expect(row.missed).toBe('skip');
});

test.each(SCHEDULES.map((r) => [r.job, r.cron] as const))('%s (%s): no occurrence in a year is within 30 minutes of New York midnight', (_job, cron) => {
  // pg-boss previews at most 1000 occurrences a call and gives up after one second of wall
  // time, which a call of 1000 can exceed on a loaded runner: walk the year in calls of 100.
  const end = Date.parse('2027-01-01T00:00:00Z');
  const all: Date[] = [];
  let from = new Date('2026-01-01T00:00:00Z');
  while (from.getTime() < end) {
    const chunk = client.previewSchedule(cron, from, 100);
    if (chunk.length === 0) break;
    all.push(...chunk.filter((t) => t.getTime() < end));
    from = new Date((chunk[chunk.length - 1] as Date).getTime() + 1000);
  }
  expect(all.length).toBeGreaterThan(0);
  expect(all.map((t) => NY_HM.format(t)).filter((hm) => hm >= '23:30' || hm <= '00:30')).toEqual([]);
});

test('one row per class; every scheduled class has a row', () => {
  const jobs = SCHEDULES.map((r) => r.job);
  expect(new Set(jobs).size).toBe(jobs.length);
  const scheduled = JOB_CLASSES.filter((c) => JOB_HANDLER_REGISTRY[c].trigger.kind === 'schedule');
  expect([...jobs].sort()).toEqual([...scheduled].sort());
});

test('the calendar check, the tick and the sample job run on paper only', () => {
  expect(schedulesFor('paper').map((r) => r.job)).toEqual(['calendar-check', 'market-tick', 'sample-daily-seal']);
  expect(schedulesFor('live')).toEqual([]);
});

test("the calendar check fires once on every day of the committed session table, before that day's open (Step 1g0 item 6)", () => {
  const table = sessionTableFromFile(path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'));
  const row = SCHEDULES.find((r) => r.job === 'calendar-check');
  expect(row).toBeDefined();
  const fires = new Map<string, Instant>();
  let from = new Date(table.coveredFrom.epochDay() * 86_400_000);
  const end = (table.coveredTo.epochDay() + 2) * 86_400_000;
  while (from.getTime() < end) {
    const chunk = client.previewSchedule((row as { cron: string }).cron, from, 100);
    if (chunk.length === 0) break;
    for (const t of chunk) {
      const at = Instant.fromEpochMillis(t.getTime());
      const day = nyCalendarDate(at).toString();
      expect(fires.has(day)).toBe(false);
      fires.set(day, at);
    }
    from = new Date((chunk[chunk.length - 1] as Date).getTime() + 1000);
  }
  let open = 0;
  for (let d = table.coveredFrom; d.compare(table.coveredTo) <= 0; d = d.plusDays(1)) {
    const at = fires.get(d.toString());
    expect(at).toBeDefined();
    const s = table.session(d);
    if (s.kind !== 'OPEN') continue;
    open += 1;
    expect((at as Instant).compare(s.day.open)).toBe(-1);
  }
  expect(open).toBe(502);
});
