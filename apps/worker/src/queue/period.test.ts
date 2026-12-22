// The period of a scheduled run (Step 0f, spec 2.3.4): the America/New_York calendar date,
// across both daylight-saving changes and on either side of New York midnight; Step 1g0: with
// the committed session table's answer for that date (open, a holiday, a weekend, outside it).
import path from 'node:path';
import { Instant } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { sessionTableFromFile } from '../observer/session-table-source.ts';
import { nyCalendarDate, periodKey, periodOf } from './period.ts';

const at = (iso: string) => Instant.fromEpochMillis(Date.parse(iso));

test.each([
  ['2026-12-10T04:59:59.999Z', '2026-12-09'],
  ['2026-12-10T05:00:00.000Z', '2026-12-10'],
  ['2026-07-01T03:59:59.999Z', '2026-06-30'],
  ['2026-07-01T04:00:00.000Z', '2026-07-01'],
  // 2026-03-08: clocks go forward at 02:00 local; midnight is still at 05:00Z.
  ['2026-03-08T04:59:59.999Z', '2026-03-07'],
  ['2026-03-08T05:00:00.000Z', '2026-03-08'],
  ['2026-03-09T03:59:59.999Z', '2026-03-08'],
  ['2026-03-09T04:00:00.000Z', '2026-03-09'],
  // 2026-11-01: clocks go back at 02:00 local; that day lasts 25 hours.
  ['2026-11-01T03:59:59.999Z', '2026-10-31'],
  ['2026-11-01T04:00:00.000Z', '2026-11-01'],
  ['2026-11-02T04:59:59.999Z', '2026-11-01'],
  ['2026-11-02T05:00:00.000Z', '2026-11-02'],
  ['2026-12-31T23:30:00.000Z', '2026-12-31'],
  ['2027-01-01T05:00:00.000Z', '2027-01-01'],
])('%s is New York %s', (iso, date) => {
  expect(nyCalendarDate(at(iso)).toString()).toBe(date);
});

test('the period key is the class and the date', () => {
  expect(periodKey('sample-daily-seal', nyCalendarDate(at('2026-12-10T12:00:00Z')))).toBe('sample-daily-seal:2026-12-10');
});

describe('periodOf reads the committed session table (Step 1g0)', () => {
  const table = sessionTableFromFile(path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'));
  test.each([
    // 09:05 New York, the calendar check's time.
    ['2026-12-14T14:05:00.000Z', '2026-12-14', 'OPEN'],
    ['2026-12-25T14:05:00.000Z', '2026-12-25', 'CLOSED'], // Christmas (MK-17)
    ['2026-06-19T13:05:00.000Z', '2026-06-19', 'CLOSED'], // Juneteenth, a Friday (MK-17)
    ['2026-12-19T14:05:00.000Z', '2026-12-19', 'CLOSED'], // a Saturday
    ['2026-11-27T14:05:00.000Z', '2026-11-27', 'OPEN'], // the day after Thanksgiving, a 13:00 close (MK-18)
    ['2028-01-03T14:05:00.000Z', '2028-01-03', 'NOT_COVERED'],
    ['2025-12-31T14:05:00.000Z', '2025-12-31', 'NOT_COVERED'],
    // 23:30 New York on 2026-12-31 is still 2026-12-31, never the next year's first day.
    ['2027-01-01T04:30:00.000Z', '2026-12-31', 'OPEN'],
  ] as const)('%s is %s, %s', (iso, date, session) => {
    expect(periodOf(at(iso), table)).toEqual({ date: nyCalendarDate(at(iso)), session });
    expect(periodOf(at(iso), table).date.toString()).toBe(date);
  });

  test('a process without a table covers no day', () => {
    expect(periodOf(at('2026-12-14T14:05:00.000Z'), null).session).toBe('NOT_COVERED');
  });
});
