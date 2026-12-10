// The period of a scheduled run (Step 0f, spec 2.3.4): the America/New_York calendar date,
// across both daylight-saving changes and on either side of New York midnight.
import { Instant } from '@granivan/core';
import { nyCalendarDate, periodKey } from './period.ts';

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
