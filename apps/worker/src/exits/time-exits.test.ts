// The skeleton's time exits (Step 1g2 item 3; §6.4.5; G3) over the generated session table:
// 15:30 ET on the trading day before the expiry on a 16:00 close, 12:30 ET on a 13:00 close
// (the golden replay-clock test), the ex-dividend rule once the table has dates, a structure
// still open on expiry day, and RULE_NOT_COVERED wherever the table does not reach, never a
// guessed day.
import path from 'node:path';
import { CalendarDate, Instant, ReplayClock, SteppingClock, type SessionTableReader } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { loadSkeleton } from '../analyzer/parameters.ts';
import { sessionTableFromFile } from '../observer/session-table-source.ts';
import { marketTick } from '../queue/jobs/market-tick.ts';
import { PRIOR_SESSION_LOOKBACK_DAYS, exitDue, exitTimeBefore, type TimeExitParameters } from './time-exits.ts';

const table = sessionTableFromFile(path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'));
const D = (d: string) => CalendarDate.parse(d);
const I = (t: string) => Instant.parse(t);
/** The skeleton's rules (py/quant/skeleton/spy_skeleton.json `exits`): 30 minutes, both rules. */
const SKELETON_FILE = loadSkeleton(path.join(REPO_ROOT, 'py/quant/skeleton/spy_skeleton.json'));
const SKELETON: TimeExitParameters = { minutesBeforeClose: SKELETON_FILE.timeExitMinutesBeforeClose, rules: SKELETON_FILE.timeExitRules };
const EXPIRY_ONLY: TimeExitParameters = { minutesBeforeClose: 30, rules: ['BEFORE_EXPIRY'] };
const EX_DIVIDEND_ONLY: TimeExitParameters = { minutesBeforeClose: 30, rules: ['BEFORE_EX_DIVIDEND'] };

/** The table with an SPY ex-dividend table over [from, to] holding `dates` (the generated one holds 2026's five). */
function withExDividend(from: string, to: string, dates: string[]): SessionTableReader {
  return {
    ...table,
    session: (d) => table.session(d),
    exDividendDates(underlying, a, b) {
      if (underlying !== 'SPY' || a.compare(D(from)) < 0 || b.compare(D(to)) > 0 || a.compare(b) > 0) return { kind: 'NOT_COVERED' };
      return { kind: 'COVERED', coveredFrom: D(from), coveredTo: D(to), dates: dates.map(D).filter((x) => x.compare(a) >= 0 && x.compare(b) <= 0) };
    },
  };
}

test("the skeleton file's rules are the ones this file reads: 30 minutes, both rules", () => {
  expect(SKELETON).toEqual({ minutesBeforeClose: 30, rules: ['BEFORE_EXPIRY', 'BEFORE_EX_DIVIDEND'] });
});

describe('the exit time before a date: the session before it, less the minutes', () => {
  test('a 16:00 close: 15:30 ET (20:30Z in December)', () => {
    expect(exitTimeBefore(table, D('2026-12-18'), 30)).toEqual({ kind: 'AT', at: I('2026-12-17T20:30:00.000000Z') });
  });
  test('a 13:00 close: 12:30 ET (the Friday after Thanksgiving, before a Monday expiry)', () => {
    expect(exitTimeBefore(table, D('2026-11-30'), 30)).toEqual({ kind: 'AT', at: I('2026-11-27T17:30:00.000000Z') });
  });
  test('over a weekend and a holiday to the last session (Christmas Friday: Thursday 24th, an early close)', () => {
    expect(exitTimeBefore(table, D('2026-12-28'), 30)).toEqual({ kind: 'AT', at: I('2026-12-24T17:30:00.000000Z') });
  });
  test('a day the table does not cover is NOT_COVERED, never a guess', () => {
    expect(exitTimeBefore(table, D('2026-01-01'), 30)).toEqual({ kind: 'NOT_COVERED' });
    // The last covered day is a session; a walk back that leaves the table is NOT_COVERED.
    expect(exitTimeBefore(table, D('2028-01-01'), 30).kind).toBe('AT');
    expect(exitTimeBefore(table, D('2028-01-03'), 30).kind).toBe('NOT_COVERED');
    expect(PRIOR_SESSION_LOOKBACK_DAYS).toBeGreaterThanOrEqual(7);
  });
});

describe('which rule is due', () => {
  const spy = (expiry: string) => ({ expiry: D(expiry), underlying: 'SPY' });
  test('BEFORE_EXPIRY from 15:30 ET on the day before, not a microsecond earlier', () => {
    expect(exitDue(table, spy('2026-12-18'), I('2026-12-17T20:29:59.999999Z'), D('2026-12-17'), EXPIRY_ONLY).due).toBeNull();
    expect(exitDue(table, spy('2026-12-18'), I('2026-12-17T20:30:00.000000Z'), D('2026-12-17'), EXPIRY_ONLY)).toEqual({
      due: 'BEFORE_EXPIRY',
      dueAt: I('2026-12-17T20:30:00.000000Z'),
      expiryDay: false,
      notCovered: null,
    });
  });
  test('on expiry day (or after it): EXPIRY_DAY at once, whatever the time', () => {
    expect(exitDue(table, spy('2026-12-18'), I('2026-12-18T14:35:00.000000Z'), D('2026-12-18'), SKELETON)).toMatchObject({ due: 'EXPIRY_DAY', expiryDay: true });
    expect(exitDue(table, spy('2026-12-18'), I('2026-12-21T14:35:00.000000Z'), D('2026-12-21'), SKELETON)).toMatchObject({ due: 'EXPIRY_DAY', expiryDay: true });
  });
  test("the generated table's 2026 SPY ex-dividend rows read COVERED: BEFORE_EX_DIVIDEND from 15:30 ET on the session before 2026-12-18", () => {
    // A structure expiring 2026-12-24 (a 13:00 close): the ex-date 2026-12-18 lies in its life.
    expect(exitDue(table, spy('2026-12-24'), I('2026-12-14T14:35:00.000000Z'), D('2026-12-14'), SKELETON)).toEqual({ due: null, dueAt: null, expiryDay: false, notCovered: null });
    expect(exitDue(table, spy('2026-12-24'), I('2026-12-17T20:29:59.999999Z'), D('2026-12-17'), SKELETON).due).toBeNull();
    expect(exitDue(table, spy('2026-12-24'), I('2026-12-17T20:30:00.000000Z'), D('2026-12-17'), SKELETON)).toEqual({
      due: 'BEFORE_EX_DIVIDEND',
      dueAt: I('2026-12-17T20:30:00.000000Z'),
      expiryDay: false,
      notCovered: null,
    });
    // A life inside 2026 with no ex-date in it: nothing due until the day before the expiry.
    expect(exitDue(table, spy('2026-12-30'), I('2026-12-21T14:35:00.000000Z'), D('2026-12-21'), SKELETON).due).toBeNull();
    // The potential excise distribution, ex-date 2026-12-31 (the owner's ruling of 2026-12-22),
    // in the life of a structure expiring that day: due from 15:30 ET on 2026-12-30.
    expect(exitDue(table, spy('2026-12-31'), I('2026-12-21T14:35:00.000000Z'), D('2026-12-21'), SKELETON).due).toBeNull();
    expect(exitDue(table, spy('2026-12-31'), I('2026-12-30T20:29:59.999999Z'), D('2026-12-30'), EX_DIVIDEND_ONLY).due).toBeNull();
    expect(exitDue(table, spy('2026-12-31'), I('2026-12-30T20:30:00.000000Z'), D('2026-12-30'), EX_DIVIDEND_ONLY)).toEqual({
      due: 'BEFORE_EX_DIVIDEND',
      dueAt: I('2026-12-30T20:30:00.000000Z'),
      expiryDay: false,
      notCovered: null,
    });
  });
  test('a structure whose life reaches past 2026-12-31 reads RULE_NOT_COVERED, due now: 2027 has no ex-dividend row (the conservative reading)', () => {
    const out = exitDue(table, spy('2027-01-15'), I('2026-12-21T14:35:00.000000Z'), D('2026-12-21'), SKELETON);
    expect(out).toMatchObject({ due: 'RULE_NOT_COVERED', expiryDay: false });
    expect(out.notCovered).toMatch(/ex-dividend dates/);
  });
  test('with an ex-dividend date before the expiry: due from 15:30 ET on the trading day before it', () => {
    const t = withExDividend('2026-01-01', '2027-12-31', ['2026-12-21']);
    const p = spy('2027-01-15');
    expect(exitDue(t, p, I('2026-12-18T20:29:00.000000Z'), D('2026-12-18'), SKELETON).due).toBeNull();
    expect(exitDue(t, p, I('2026-12-18T20:30:00.000000Z'), D('2026-12-18'), SKELETON)).toMatchObject({ due: 'BEFORE_EX_DIVIDEND', dueAt: I('2026-12-18T20:30:00.000000Z') });
    // An ex-dividend date after the expiry does not count.
    expect(exitDue(withExDividend('2026-01-01', '2027-12-31', ['2027-01-20']), p, I('2026-12-18T20:30:00.000000Z'), D('2026-12-18'), SKELETON).due).toBeNull();
  });
  test('an expiry past the table: RULE_NOT_COVERED, naming what is missing', () => {
    const out = exitDue(table, spy('2028-01-07'), I('2027-12-30T15:00:00.000000Z'), D('2027-12-30'), EXPIRY_ONLY);
    expect(out).toMatchObject({ due: 'RULE_NOT_COVERED' });
    expect(out.notCovered).toMatch(/the trading day before the expiry/);
  });
  test('no rule configured: nothing is due before expiry day', () => {
    expect(exitDue(table, spy('2026-12-18'), I('2026-12-17T20:45:00.000000Z'), D('2026-12-17'), { minutesBeforeClose: 30, rules: [] }).due).toBeNull();
  });
});

// The golden replay-clock test (hardening): the dev stack's replay clock runs the Friday after
// Thanksgiving, a 13:00 close, at 60 times; every five-minute market tick of the day runs the
// position check, and the first check at which the BEFORE_EXPIRY exit of a Monday expiry is
// due is 12:30 ET (17:30Z), 30 minutes before the close. Both of the skeleton's rules run, over
// the generated table, whose 2026 SPY ex-dividend table covers the range with no date in it.
test('golden: on a 13:00 close the replayed day first finds the exit due at 12:30 ET', async () => {
  const mono = new SteppingClock(I('2000-01-01T00:00:00.000000Z'), 0n);
  const clock = new ReplayClock(I('2026-11-27T14:00:00.000000Z'), 60, mono);
  const t = table;
  const due: { at: string; rule: string | null }[] = [];
  const hook = (_ctx: unknown, day: { date: CalendarDate }, at: Instant) => {
    due.push({ at: at.toString(), rule: exitDue(t, { expiry: D('2026-11-30'), underlying: 'SPY' }, at, day.date, SKELETON).due });
    return Promise.resolve();
  };
  // Five replayed minutes a step: five real seconds at 60 times.
  for (let i = 0; i < 60; i++) {
    const at = clock.now();
    const ctx = { period: D('2026-11-27'), at, cycle: { sessionTable: () => table }, log: { info: () => undefined }, enqueue: () => Promise.resolve() } as unknown as Parameters<typeof marketTick>[0];
    await marketTick(ctx, {}, [hook as never]);
    mono.advance(5_000_000n);
  }
  const first = due.find((d) => d.rule !== null);
  expect(first).toEqual({ at: '2026-11-27T17:30:00.000000Z', rule: 'BEFORE_EXPIRY' });
  expect(due.filter((d) => d.rule === null).at(-1)?.at).toBe('2026-11-27T17:25:00.000000Z');
  // The checks ran from the open to the SPY option close (13:00 ET on this day), and no later.
  expect(due[0]?.at).toBe('2026-11-27T14:30:00.000000Z');
  expect(due.at(-1)?.at).toBe('2026-11-27T18:00:00.000000Z');
});
