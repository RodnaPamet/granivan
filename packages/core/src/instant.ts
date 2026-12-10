/**
 * Instant and CalendarDate (Step 0b2, G3): the time values every other module uses.
 *
 * An Instant is a UTC instant held as integer epoch microseconds, PostgreSQL's
 * resolution and Python's, so the database clock of later steps round-trips without
 * loss. Its canonical string always has six fraction digits and a Z
 * (`2026-12-09T16:00:00.000000Z`), so every instant has one spelling in a hashed
 * object. A CalendarDate is a proleptic-Gregorian date, 0001-01-01 to 9999-12-31; a
 * contract's expiry is one, and it means the America/New_York date. No code here
 * converts between zones.
 *
 * This module imports nothing. clock.ts imports only it, and scripts/ci/ci-wall-time.ts
 * runs both under plain node with no node_modules (ci-wall-time.yml).
 *
 * Both parsers are hand-written, as in py/core (granivan_core.instant): JavaScript's Date
 * truncates to milliseconds, maps year 99 to 1999 and normalises Feb 30 to Mar 2.
 */

export const INSTANT_INVALID = 'INSTANT_INVALID';
export const CALENDAR_DATE_INVALID = 'CALENDAR_DATE_INVALID';

export type InstantReason = 'FORMAT' | 'RANGE' | 'LEAP_SECOND' | 'SUB_MICROSECOND' | 'OFFSET';
export type CalendarDateReason = 'FORMAT' | 'RANGE' | 'DAY';
export type SubMicrosecond = 'REFUSE' | 'TRUNCATE';

export class TimeError extends Error {
  readonly code: typeof INSTANT_INVALID | typeof CALENDAR_DATE_INVALID;
  readonly reason: InstantReason | CalendarDateReason;

  constructor(code: typeof INSTANT_INVALID | typeof CALENDAR_DATE_INVALID, reason: InstantReason | CalendarDateReason, detail: string) {
    super(`${code} (${reason}): ${detail}`);
    this.name = 'TimeError';
    this.code = code;
    this.reason = reason;
  }
}

const instantError = (reason: InstantReason, text: unknown): TimeError =>
  new TimeError(INSTANT_INVALID, reason, `${JSON.stringify(typeof text === 'string' ? text : String(text))} is not an instant`);
const dateError = (reason: CalendarDateReason, text: unknown): TimeError =>
  new TimeError(CALENDAR_DATE_INVALID, reason, `${JSON.stringify(typeof text === 'string' ? text : String(text))} is not a calendar date`);

const MICROS_PER_SECOND = 1_000_000n;
const MICROS_PER_DAY = 86_400_000_000n;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** Days from 1970-01-01 to the proleptic-Gregorian date y-m-d (H. Hinnant's days_from_civil). */
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The inverse of daysFromCivil. */
function civilFromDays(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return [y, m, d];
}

const MIN_DAY = daysFromCivil(1, 1, 1);
const MAX_DAY = daysFromCivil(9999, 12, 31);

const pad = (n: number | bigint, width: number): string => String(n).padStart(width, '0');

const DATE_RE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** A proleptic-Gregorian date from 0001-01-01 to 9999-12-31. */
export class CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  // Nominal: an object literal with the same public members is never a CalendarDate.
  readonly #brand = true;

  private constructor(year: number, month: number, day: number) {
    this.year = year;
    this.month = month;
    this.day = day;
  }

  static isCalendarDate(value: unknown): value is CalendarDate {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  /** Reads `YYYY-MM-DD`. CALENDAR_DATE_INVALID with reason FORMAT, RANGE (year 0, month 13) or DAY. */
  static parse(text: unknown): CalendarDate {
    const m = typeof text === 'string' ? DATE_RE.exec(text) : null;
    if (m === null) throw dateError('FORMAT', text);
    return CalendarDate.checked(Number(m[1]), Number(m[2]), Number(m[3]), text);
  }

  static of(year: number, month: number, day: number): CalendarDate {
    for (const n of [year, month, day]) if (!Number.isSafeInteger(n)) throw dateError('FORMAT', `${year}-${month}-${day}`);
    return CalendarDate.checked(year, month, day, `${year}-${month}-${day}`);
  }

  private static checked(y: number, m: number, d: number, text: unknown): CalendarDate {
    if (y < 1 || y > 9999 || m < 1 || m > 12) throw dateError('RANGE', text);
    if (d < 1 || d > daysInMonth(y, m)) throw dateError('DAY', text);
    return new CalendarDate(y, m, d);
  }

  /** @internal days since 1970-01-01 */
  static fromEpochDay(day: number): CalendarDate {
    if (!Number.isSafeInteger(day) || day < MIN_DAY || day > MAX_DAY) throw dateError('RANGE', `epoch day ${day}`);
    const [y, m, d] = civilFromDays(day);
    return new CalendarDate(y, m, d);
  }

  epochDay(): number {
    return daysFromCivil(this.year, this.month, this.day);
  }

  /** The date `days` later (or earlier); CALENDAR_DATE_INVALID with RANGE outside 0001..9999. */
  plusDays(days: number): CalendarDate {
    if (!Number.isSafeInteger(days)) throw dateError('RANGE', `${this.toString()} plus ${days} days`);
    const target = this.epochDay() + days;
    if (target < MIN_DAY || target > MAX_DAY) throw dateError('RANGE', `${this.toString()} plus ${days} days`);
    return CalendarDate.fromEpochDay(target);
  }

  compare(other: CalendarDate): -1 | 0 | 1 {
    const a = this.epochDay();
    const b = other.epochDay();
    return a < b ? -1 : a > b ? 1 : 0;
  }

  equals(other: CalendarDate): boolean {
    return this.compare(other) === 0;
  }

  toString(): string {
    return `${pad(this.year, 4)}-${pad(this.month, 2)}-${pad(this.day, 2)}`;
  }

  toCanonical(): string {
    return this.toString();
  }

  toJSON(): string {
    return this.toString();
  }
}

const STRICT_RE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})\.([0-9]{6})Z$/;
const RFC3339_RE =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})[Tt]([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,9}))?(?:([Zz])|([+-])([0-9]{2}):([0-9]{2}))$/;

/** A UTC instant at microsecond resolution, 0001-01-01T00:00:00.000000Z to 9999-12-31T23:59:59.999999Z. */
export class Instant {
  readonly epochMicros: bigint;
  readonly #brand = true;

  private constructor(epochMicros: bigint) {
    this.epochMicros = epochMicros;
  }

  static isInstant(value: unknown): value is Instant {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  static readonly MIN: Instant = new Instant(BigInt(MIN_DAY) * MICROS_PER_DAY);
  static readonly MAX: Instant = new Instant(BigInt(MAX_DAY + 1) * MICROS_PER_DAY - 1n);

  /** The canonical form only: `YYYY-MM-DDTHH:MM:SS.ffffffZ`, 27 characters. */
  static parse(text: unknown): Instant {
    const m = typeof text === 'string' ? STRICT_RE.exec(text) : null;
    if (m === null) throw instantError('FORMAT', text);
    return Instant.fromParts(m, (m[7] as string), 0n, text);
  }

  /**
   * RFC 3339 as a broker or a database writes it: `T`/`t`, `Z`/`z` or `±HH:MM`, 0 to 9
   * fraction digits. More than 6 fraction digits is refused (SUB_MICROSECOND) or
   * truncated, a floor in time; every caller names which.
   */
  static parseRfc3339(text: string, subMicro: SubMicrosecond): Instant {
    const m = typeof text === 'string' ? RFC3339_RE.exec(text) : null;
    if (m === null) throw instantError('FORMAT', text);
    let fraction = m[7] ?? '';
    if (fraction.length > 6) {
      if (subMicro === 'REFUSE') throw instantError('SUB_MICROSECOND', text);
      fraction = fraction.slice(0, 6);
    }
    let offsetMicros = 0n;
    if (m[8] === undefined) {
      const oh = Number(m[10]);
      const om = Number(m[11]);
      if (oh > 23 || om > 59) throw instantError('OFFSET', text);
      const sign = m[9] === '-' ? -1n : 1n;
      offsetMicros = sign * BigInt(oh * 3600 + om * 60) * MICROS_PER_SECOND;
    }
    return Instant.fromParts(m, fraction.padEnd(6, '0'), offsetMicros, text);
  }

  private static fromParts(m: RegExpExecArray, fraction6: string, offsetMicros: bigint, text: unknown): Instant {
    const [y, mo, d, h, mi, s] = [1, 2, 3, 4, 5, 6].map((i) => Number(m[i]));
    if (y === undefined || mo === undefined || d === undefined || h === undefined || mi === undefined || s === undefined) {
      throw instantError('FORMAT', text);
    }
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || h > 23 || mi > 59) throw instantError('RANGE', text);
    if (s === 60) throw instantError('LEAP_SECOND', text);
    if (s > 59) throw instantError('RANGE', text);
    const local =
      BigInt(daysFromCivil(y, mo, d)) * MICROS_PER_DAY + BigInt(h * 3600 + mi * 60 + s) * MICROS_PER_SECOND + BigInt(fraction6);
    return Instant.inRange(local - offsetMicros, () => instantError('RANGE', text));
  }

  private static inRange(us: bigint, error: () => TimeError): Instant {
    if (us < Instant.MIN.epochMicros || us > Instant.MAX.epochMicros) throw error();
    return new Instant(us);
  }

  static fromEpochMicros(us: bigint): Instant {
    if (typeof us !== 'bigint') throw instantError('RANGE', us);
    return Instant.inRange(us, () => instantError('RANGE', `${us} µs`));
  }

  /** From a whole number of epoch milliseconds (a safe integer), as the system clock reads one. */
  static fromEpochMillis(ms: number): Instant {
    if (!Number.isSafeInteger(ms)) throw instantError('RANGE', `${ms} ms`);
    return Instant.fromEpochMicros(BigInt(ms) * 1000n);
  }

  plusMicros(us: bigint): Instant {
    return Instant.fromEpochMicros(this.epochMicros + us);
  }

  /** this − earlier, in microseconds; negative when `earlier` is later. */
  microsSince(earlier: Instant): bigint {
    return this.epochMicros - earlier.epochMicros;
  }

  compare(other: Instant): -1 | 0 | 1 {
    return this.epochMicros < other.epochMicros ? -1 : this.epochMicros > other.epochMicros ? 1 : 0;
  }

  equals(other: Instant): boolean {
    return this.epochMicros === other.epochMicros;
  }

  /** The UTC calendar date of this instant. */
  utcDate(): CalendarDate {
    return CalendarDate.fromEpochDay(Number(floorDiv(this.epochMicros, MICROS_PER_DAY)));
  }

  toString(): string {
    const day = floorDiv(this.epochMicros, MICROS_PER_DAY);
    const inDay = this.epochMicros - day * MICROS_PER_DAY;
    const seconds = inDay / MICROS_PER_SECOND;
    const micros = inDay % MICROS_PER_SECOND;
    const h = seconds / 3600n;
    const mi = (seconds % 3600n) / 60n;
    const s = seconds % 60n;
    return `${CalendarDate.fromEpochDay(Number(day)).toString()}T${pad(h, 2)}:${pad(mi, 2)}:${pad(s, 2)}.${pad(micros, 6)}Z`;
  }

  toCanonical(): string {
    return this.toString();
  }

  /** For log lines only; canonicalJson refuses the instance itself. */
  toJSON(): string {
    return this.toString();
  }
}

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q;
}
