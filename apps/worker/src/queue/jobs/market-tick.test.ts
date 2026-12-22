// The scheduler's golden days (Step 1g items 1 to 3; OD-31, MK-9, MK-17, MK-18; G3): entry
// windows and position checks read only from the session table: a full day, the 13:00 close of
// 2026-11-27, and a synthetic short session where a window does not fit and is skipped.
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { CalendarDate, Instant, type SessionDayView } from '@granivan/core';
import { REPO_ROOT } from '../../../../../tests/helpers/repo-files.ts';
import { sessionTableFromFile } from '../../observer/session-table-source.ts';
import { nySlot } from '../period.ts';
import { positionCheckHook } from '../../exits/position-check.ts';
import { ENTRY_WINDOWS, POSITION_CHECK_HOOKS, RISK_EVENT_HOOKS, entryWindowsOf, marketTick, positionChecksOf, slotStart, tickPlan } from './market-tick.ts';

const table = sessionTableFromFile(path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'));
const dayOf = (date: string): SessionDayView => {
  const l = table.session(CalendarDate.parse(date));
  if (l.kind !== 'OPEN') throw new Error(`${date} is ${l.kind}`);
  return l.day;
};
const ny = (t: Instant) => nySlot(t, 1);

test("ENTRY_WINDOWS is OD-31: open + 45 and close - 90, inside the Validator's OUTSIDE_WINDOW band", () => {
  expect(ENTRY_WINDOWS).toEqual({ afterOpenMinutes: 45, beforeCloseMinutes: 90 });
  // The Validator refuses an entry before open + entry_after_open_minutes or after close -
  // entry_before_close_minutes; both windows must fall inside that band, or every cycle the
  // scheduler starts would be refused OUTSIDE_WINDOW.
  for (const f of ['deploy/config/validator-paper.yaml', 'deploy/config/validator-live.yaml']) {
    const text = readFileSync(path.join(REPO_ROOT, f), 'utf8');
    const after = Number(/entry_after_open_minutes: (\d+)/.exec(text)?.[1]);
    const before = Number(/entry_before_close_minutes: (\d+)/.exec(text)?.[1]);
    expect(after).toBeLessThanOrEqual(ENTRY_WINDOWS.afterOpenMinutes);
    expect(before).toBeLessThanOrEqual(ENTRY_WINDOWS.beforeCloseMinutes);
  }
});

test('a full day: windows at 10:15 and 14:30 ET; position checks every 5 min from 09:30 to SPY 16:15', () => {
  const day = dayOf('2026-12-14');
  expect(entryWindowsOf(day).map((w) => `${w.name}@${ny(w.at)}`)).toEqual(['OPEN@1015', 'CLOSE@1430']);
  const checks = positionChecksOf(day);
  expect([ny(checks[0] as Instant), ny(checks.at(-1) as Instant), checks.length]).toEqual(['0930', '1615', 82]);
});

test('the 13:00 close of 2026-11-27: windows at 10:15 and 11:30 ET; checks end at the early option close', () => {
  const day = dayOf('2026-11-27');
  expect(day.earlyClose).toBe(true);
  expect(entryWindowsOf(day).map((w) => `${w.name}@${ny(w.at)}`)).toEqual(['OPEN@1015', 'CLOSE@1130']);
  const end = day.optionClose.get('SPY') as Instant;
  expect(ny(positionChecksOf(day).at(-1) as Instant)).toBe(ny(end));
});

test('a short session skips the windows that do not fit, never a guessed time', () => {
  const full = dayOf('2026-12-14');
  const short = (minutes: number): SessionDayView => ({ ...full, close: full.open.plusMicros(BigInt(minutes) * 60_000_000n), optionClose: new Map([['SPY', full.open.plusMicros(BigInt(minutes) * 60_000_000n)]]) });
  // 120 minutes: open + 45 = 10:15 fits; close - 90 = 10:00 is before it, so it is skipped.
  expect(entryWindowsOf(short(120)).map((w) => `${w.name}@${ny(w.at)}`)).toEqual(['OPEN@1015']);
  // 40 minutes: open + 45 is after the close; close - 90 is before the open. No window.
  expect(entryWindowsOf(short(40))).toEqual([]);
  // 180 minutes: 10:15 and 11:00, both inside and in order.
  expect(entryWindowsOf(short(180)).map((w) => ny(w.at))).toEqual(['1015', '1100']);
});

test('a slot acts only on what falls inside it', () => {
  const day = dayOf('2026-12-14');
  // 2026-12-14 is EST: New York is UTC - 5.
  const at = (hhmmss: string) => Instant.parse(`2026-12-14T${String(Number(hhmmss.slice(0, 2)) + 5)}${hhmmss.slice(2)}.000000Z`);
  expect(tickPlan(day, at('10:15:03'))).toMatchObject({ entry: { name: 'OPEN' }, positionCheck: true });
  expect(tickPlan(day, at('10:19:59'))).toMatchObject({ entry: { name: 'OPEN' }, positionCheck: true });
  expect(tickPlan(day, at('10:20:00'))).toEqual({ entry: null, positionCheck: true });
  expect(tickPlan(day, at('09:25:00'))).toEqual({ entry: null, positionCheck: false });
  expect(tickPlan(day, at('16:15:00'))).toEqual({ entry: null, positionCheck: true });
  expect(tickPlan(day, at('16:20:00'))).toEqual({ entry: null, positionCheck: false });
  expect(ny(slotStart(at('14:33:20')))).toBe('1430');
});

test('the position checks run the exit rules (Step 1g2); the risk-event hooks hold nothing yet', () => {
  expect(POSITION_CHECK_HOOKS).toEqual([positionCheckHook]);
  expect(Object.isFrozen(POSITION_CHECK_HOOKS)).toBe(true);
  expect(RISK_EVENT_HOOKS).toEqual([]);
  expect(Object.isFrozen(RISK_EVENT_HOOKS)).toBe(true);
});

describe('the handler', () => {
  const run = async (date: string, utc: string) => {
    const enqueued: string[] = [];
    const ctx = {
      period: CalendarDate.parse(date),
      at: Instant.parse(`${date}T${utc}.000000Z`),
      cycle: { sessionTable: () => table },
      log: { info: () => undefined },
      enqueue: (cls: string, key: string) => {
        enqueued.push(`${cls}|${key}`);
        return Promise.resolve();
      },
    } as unknown as Parameters<typeof marketTick>[0];
    return { out: await marketTick(ctx, {}, []), enqueued };
  };
  test('the slot of a window enqueues one skeleton cycle keyed by the day and the window', async () => {
    expect(await run('2026-12-14', '15:16:30')).toEqual({ out: { kind: 'done' }, enqueued: ['skeleton-cycle|skeleton-cycle:2026-12-14:1015'] });
    expect(await run('2026-12-14', '19:30:00')).toEqual({ out: { kind: 'done' }, enqueued: ['skeleton-cycle|skeleton-cycle:2026-12-14:1430'] });
    expect(await run('2026-11-27', '16:30:00')).toEqual({ out: { kind: 'done' }, enqueued: ['skeleton-cycle|skeleton-cycle:2026-11-27:1130'] });
  });
  test('any other slot, a closed day and a day the table does not cover enqueue nothing', async () => {
    expect((await run('2026-12-14', '15:21:00')).enqueued).toEqual([]);
    expect((await run('2026-12-25', '15:16:00')).enqueued).toEqual([]);
    expect((await run('2099-01-05', '15:16:00')).enqueued).toEqual([]);
  });
});
