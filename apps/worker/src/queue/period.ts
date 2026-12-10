// The period bucket of a scheduled job (Step 0f, spec 2.3.4). nyCalendarDate is the named seam
// Step 1g0 rebinds to the trading date of the session table (G3); until then a period is the
// America/New_York calendar date. Intl's time-zone data (Node's tz database) does the
// conversion; no clock is read here.
import { CalendarDate, Instant } from '@granivan/core';

const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The New York calendar date of an instant. */
export function nyCalendarDate(at: Instant): CalendarDate {
  const parts = NY.formatToParts(new Date(Number(at.epochMicros / 1000n)));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return CalendarDate.of(get('year'), get('month'), get('day'));
}

/** The idempotency key of one job class in one period. */
export function periodKey(job: string, date: CalendarDate): string {
  return `${job}:${date.toString()}`;
}
