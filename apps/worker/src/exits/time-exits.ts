// The skeleton's time exits (Step 1g2 item 3; architecture §6.4.5; MK-9, MK-13, MK-17, MK-18,
// IB-9, IB-19, IB-20; G3). Pure: the session table, the structure's expiry and the instant in;
// which rule is due out. No session time is computed here: every close is the table's, and the
// exit is that close less the skeleton's `time_exit_minutes_before_close` (30): 15:30 ET on a
// 16:00 close, 12:30 ET on a 13:00 close.
//
// - BEFORE_EXPIRY: on the trading day before the expiry, from 30 minutes before that day's
//   close. The exit finishes before expiry day: IBKR simulates expiration exposure from three
//   days ahead and may liquidate options or the delivered underlying itself (IB-19), and SPY
//   delivered by an assignment is closing-only (IB-9).
// - BEFORE_EX_DIVIDEND: on the trading day before each ex-dividend date of the underlying
//   between today and the expiry, from 30 minutes before that day's close (IB-20, MK-13; the
//   owner kept it for puts too, Step 1c).
// - EXPIRY_DAY: the structure is still open on its expiry day (or after it): due at once, and
//   the position check pages every 30 minutes (EXIT_OPEN_ON_EXPIRY_DAY).
// - RULE_NOT_COVERED: a rule cannot be placed because the table does not cover a day it needs
//   (the trading day before the expiry or an ex-dividend date, or the ex-dividend dates of the
//   whole range to the expiry). Never a guessed day (G3): the exit is read as due now, and the
//   check pages EXIT_RULE_NOT_COVERED. The SPY ex-dividend table covers 2026 (Step 1g0, the
//   owner's ruling of 2026-12-22); 2027 is not entered, so a structure whose life reaches past
//   2026-12-31 answers RULE_NOT_COVERED; py/quant skips every expiry whose range is not
//   covered, so no entry opens one.
import type { CalendarDate, Instant, SessionTableReader } from '@granivan/core';

/** The most days back the trading day before a date is looked for (a week of holidays). */
export const PRIOR_SESSION_LOOKBACK_DAYS = 10;
const MINUTE = 60_000_000n;

export type TimeRule = 'BEFORE_EXPIRY' | 'BEFORE_EX_DIVIDEND';
export type DueRule = 'EXPIRY_DAY' | 'BEFORE_EXPIRY' | 'BEFORE_EX_DIVIDEND' | 'RULE_NOT_COVERED';

export interface ExitDue {
  /** The rule that is due, the first in the order EXPIRY_DAY, BEFORE_EXPIRY, BEFORE_EX_DIVIDEND, RULE_NOT_COVERED; null when none. */
  readonly due: DueRule | null;
  /** When the due rule's exit time was (null for EXPIRY_DAY and RULE_NOT_COVERED). */
  readonly dueAt: Instant | null;
  /** Today is the structure's expiry day (or later). */
  readonly expiryDay: boolean;
  /** What the table did not cover, when a rule read RULE_NOT_COVERED. */
  readonly notCovered: string | null;
}

export interface TimeExitParameters {
  readonly minutesBeforeClose: number;
  readonly rules: readonly TimeRule[];
}

/** The session before `date`: its exit time (close less the minutes), or NOT_COVERED. */
export function exitTimeBefore(table: SessionTableReader, date: CalendarDate, minutesBeforeClose: number): { readonly kind: 'AT'; readonly at: Instant } | { readonly kind: 'NOT_COVERED' } {
  for (let back = 1; back <= PRIOR_SESSION_LOOKBACK_DAYS; back++) {
    const s = table.session(date.plusDays(-back));
    if (s.kind === 'NOT_COVERED') return { kind: 'NOT_COVERED' };
    if (s.kind === 'OPEN') return { kind: 'AT', at: s.day.close.plusMicros(-BigInt(minutesBeforeClose) * MINUTE) };
  }
  return { kind: 'NOT_COVERED' };
}

/**
 * Which time rule is due for a structure expiring on `expiry`, at `at` on New York date
 * `today`, for its `underlying`.
 */
export function exitDue(table: SessionTableReader, s: { readonly expiry: CalendarDate; readonly underlying: string }, at: Instant, today: CalendarDate, p: TimeExitParameters): ExitDue {
  const expiryDay = today.compare(s.expiry) >= 0;
  if (expiryDay) return { due: 'EXPIRY_DAY', dueAt: null, expiryDay, notCovered: null };
  const gaps: string[] = [];
  let due: { rule: DueRule; at: Instant | null } | null = null;
  if (p.rules.includes('BEFORE_EXPIRY')) {
    const t = exitTimeBefore(table, s.expiry, p.minutesBeforeClose);
    if (t.kind === 'NOT_COVERED') gaps.push('the trading day before the expiry');
    else if (at.compare(t.at) >= 0) due = { rule: 'BEFORE_EXPIRY', at: t.at };
  }
  if (due === null && p.rules.includes('BEFORE_EX_DIVIDEND')) {
    const ex = table.exDividendDates(s.underlying, today, s.expiry);
    if (ex.kind === 'NOT_COVERED') gaps.push('the ex-dividend dates to the expiry');
    else {
      for (const d of ex.dates) {
        const t = exitTimeBefore(table, d, p.minutesBeforeClose);
        if (t.kind === 'NOT_COVERED') {
          gaps.push('the trading day before an ex-dividend date');
          break;
        }
        if (at.compare(t.at) >= 0) {
          due = { rule: 'BEFORE_EX_DIVIDEND', at: t.at };
          break;
        }
      }
    }
  }
  if (due !== null) return { due: due.rule, dueAt: due.at, expiryDay, notCovered: null };
  if (gaps.length > 0) return { due: 'RULE_NOT_COVERED', dueAt: null, expiryDay, notCovered: gaps.join('; ') };
  return { due: null, dueAt: null, expiryDay, notCovered: null };
}
