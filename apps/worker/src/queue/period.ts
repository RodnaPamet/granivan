// The period of a scheduled job (Step 0f, spec 2.3.4; rebound to the session table in Step
// 1g0, G3). A period is the America/New_York date of the run's instant (§17: market time is
// New York's) together with the session table's answer for that date: OPEN, CLOSED, or
// NOT_COVERED when the table does not hold the date (or the process has no table). Intl's
// time-zone data (Node's tz database) converts the instant to the date; whether the market
// opens that day, and when, comes only from the session table, never from code here. No clock
// is read here.
import { CalendarDate, Instant, NOT_COVERED, type SessionTableReader } from '@granivan/core';

const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The New York calendar date of an instant. */
export function nyCalendarDate(at: Instant): CalendarDate {
  const parts = NY.formatToParts(new Date(Number(at.epochMicros / 1000n)));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return CalendarDate.of(get('year'), get('month'), get('day'));
}

/** The session table's answer for a period's date. */
export type PeriodSession = 'OPEN' | 'CLOSED' | typeof NOT_COVERED;

export interface Period {
  readonly date: CalendarDate;
  readonly session: PeriodSession;
}

/** The period of an instant: its New York date and what the session table says of that date. A missing table covers nothing. */
export function periodOf(at: Instant, table: SessionTableReader | null): Period {
  const date = nyCalendarDate(at);
  return { date, session: table === null ? NOT_COVERED : table.session(date).kind };
}

const NY_TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The New York wall time of an instant floored to `minutes`, as HHMM (Step 1g: the tick's slot). */
export function nySlot(at: Instant, minutes: number): string {
  const parts = NY_TIME.formatToParts(new Date(Number(at.epochMicros / 1000n)));
  const h = Number(parts.find((p) => p.type === 'hour')?.value);
  const m = Number(parts.find((p) => p.type === 'minute')?.value);
  const floored = m - (m % minutes);
  return `${String(h).padStart(2, '0')}${String(floored).padStart(2, '0')}`;
}

/** The idempotency key of one job class in one period. */
export function periodKey(job: string, date: CalendarDate): string {
  return `${job}:${date.toString()}`;
}

/** Step 1g: the key of a class scheduled every five minutes, one run per New York slot. */
export function slotKey(job: string, date: CalendarDate, slot: string): string {
  return `${job}:${date.toString()}:${slot}`;
}
