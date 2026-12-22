// The gateway's daily restart as a planned outage, the Executor's side (Step 1e; §6.4.3, IB-14,
// MH-10; G3, G7). ibkr-orders refuses every write in its window with GATEWAY_RESTART_WINDOW
// before anything reaches the gateway (Step 1b2). As built, a write refused after SEND_ATTEMPTED
// is read as UNKNOWN until broker evidence says otherwise (only a row with no SEND_ATTEMPTED is
// definitely unsent, item 4), so the Executor checks the same window itself before it
// reserves, and reserves nothing inside it.
//
// The TypeScript twin of restart_window.py in py/broker_ibkr (the order service's): the restart
// time is America/New_York (IBC's AutoRestartTime); the window is
// [restart − before, restart + after) of the New York day before, of and after the instant.
// The instant comes from the injected clock (G3); Intl's time-zone data converts it.
import { CalendarDate, Instant } from '@granivan/core';

export const GATEWAY_TIME_ZONE = 'America/New_York';

export interface DailyRestart {
  /** HH:MM, 24-hour, America/New_York. */
  readonly timeEt: string;
  readonly windowBeforeMinutes: number;
  readonly windowAfterMinutes: number;
}

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: GATEWAY_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const MICROS_PER_MINUTE = 60_000_000n;

interface Wall {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

function wallOf(epochMs: number): Wall {
  const parts = PARTS.formatToParts(new Date(epochMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** New York's offset from UTC at an instant, in milliseconds (−5 h or −4 h). */
function offsetMs(epochMs: number): number {
  const w = wallOf(epochMs);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - (epochMs - (epochMs % 1000));
}

/** The instant of a New York wall time on a date (the later offset wins inside a DST gap). */
function instantOfWall(date: CalendarDate, hour: number, minute: number): Instant {
  const [y, m, d] = date.toString().split('-').map(Number) as [number, number, number];
  const asUtc = Date.UTC(y, m - 1, d, hour, minute);
  let guess = asUtc - offsetMs(asUtc);
  guess = asUtc - offsetMs(guess);
  return Instant.fromEpochMillis(guess);
}

/** The restarts of the New York days around `at`: the day before, of, and after. */
export function restartInstants(at: Instant, restart: DailyRestart): readonly Instant[] {
  const [hour, minute] = restart.timeEt.split(':').map(Number) as [number, number];
  const w = wallOf(Number(at.epochMicros / 1000n));
  const day = CalendarDate.of(w.year, w.month, w.day);
  return [-1, 0, 1].map((o) => instantOfWall(day.plusDays(o), hour, minute));
}

/** True when `at` lies in [restart − before, restart + after) of some day. */
export function inRestartWindow(at: Instant, restart: DailyRestart): boolean {
  const before = BigInt(restart.windowBeforeMinutes) * MICROS_PER_MINUTE;
  const after = BigInt(restart.windowAfterMinutes) * MICROS_PER_MINUTE;
  return restartInstants(at, restart).some((r) => at.compare(r.plusMicros(-before)) >= 0 && at.compare(r.plusMicros(after)) < 0);
}
