// The daily calendar check (Step 1g0 item 6; §17, §5.5), through runJob as worker_paper on a
// harness clone, against the fake broker's alpaca personality through the worker's own
// market-hours read (marketHoursOf; G49: no real broker), and the dev day's session table:
// - the broker's hours equal the table's row (an open day, a closed day): done, no hold;
// - the broker states another close: a hold CALENDAR_NOT_COVERED on the account (REDUCING);
// - the read fails (the broker states no hours for the day): the same hold;
// - the table does not cover the day: the same hold, without a read;
// - however many checks fail, one hold is held (the owner's ruling of 2026-12-22: the worker
//   reads the held rows and places CALENDAR_NOT_COVERED only when none is held);
// - the broker's hours are never adopted: the table the cycle reads is unchanged after a run.
// The comparison itself is pure (hoursDisagreement) and tested row by row.
import { randomUUID } from 'node:crypto';
import { InMemoryMetrics, InMemoryTracer, Instant, NOT_COVERED, canonicalJsonText, createLogger, systemClock, tradingStateOf, type Clock, type SessionLookup } from '@granivan/core';
import { AccountRepository, queueTxPort, type AccountId } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../../../tests/helpers/db/harness.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devDay, devSessionTable } from '../../../../../tests/helpers/cycle.ts';
import { startFakeBroker, type FakeBroker } from '../../../../../tests/helpers/fake-broker.ts';
import { queueAs, TEST_POLICY } from '../../../../../tests/helpers/queue.ts';
import { CALENDAR_MARKET_HOURS_TOOLS, marketHoursOf, type MarketHoursAnswer, type MarketHoursConnector } from '../../observer/market-data.ts';
import type { RunDeps } from '../deps.ts';
import { scheduledEnvelope } from '../envelope.ts';
import { JOB_HANDLER_REGISTRY } from '../job-classes.ts';
import type { ClaimedJob } from '../pgboss-adapter.ts';
import { runJob, type RunOutcome } from '../run-job.ts';
import { hoursDisagreement } from './calendar-check.ts';
import type { CycleServices } from './skeleton-cycle.ts';

jest.setTimeout(120_000);

const DAY_MICROS = 86_400_000_000n;
const FEE_ROW = { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } } as const;
const seededHours = (devDay()['seed'] as { market_hours: Record<string, unknown>[] }).market_hours;

let fake: FakeBroker;
let hours: MarketHoursConnector;

beforeAll(async () => {
  fake = await startFakeBroker({ personality: 'alpaca', needed: CALENDAR_MARKET_HOURS_TOOLS });
  await fake.control('fake/seed', devDay()['seed'] as Record<string, unknown>);
  hours = (date) => marketHoursOf(fake.client, date);
});
afterAll(async () => {
  await fake.close();
});

const at = (instant: Instant): Clock => ({ now: () => instant, monotonicNs: () => systemClock.monotonicNs() });

function services(alias: string, over: Partial<CycleServices> = {}): CycleServices {
  return {
    binding: 'paper',
    accountAlias: alias,
    parametersFile: SKELETON_PARAMETERS_FILE,
    feeRow: FEE_ROW,
    sessionTable: () => devSessionTable(),
    marketData: () => Promise.reject(new Error('the calendar check reads no chain')),
    marketHours: (d) => hours(d),
    quant: () => () => Promise.reject(new Error('the calendar check calls no quant')),
    ...over,
  };
}

/** One scheduled calendar-check run through runJob, under its own class name (so its period key is its own). */
async function runCheck(cycle: CycleServices, clock: Clock): Promise<{ outcome: RunOutcome } | { error: string }> {
  const name = `t-calendar-${randomUUID().slice(0, 8)}`;
  const q = queueAs('paper');
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 2 });
  const metrics = new InMemoryMetrics({ job: [name] });
  const deps: RunDeps = {
    client: q.client,
    registry: { [name]: JOB_HANDLER_REGISTRY['calendar-check'] },
    policies: { [name]: TEST_POLICY },
    log: createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'worker-paper', binding: 'paper', level: 'debug', metrics }),
    metrics,
    tracer: new InMemoryTracer(systemClock),
    db,
    clock,
    processName: 'worker-paper',
    binding: 'paper',
    transactionTimeoutMs: 30_000,
    ledgerLockTimeoutMs: 5_000,
    signal: new AbortController().signal,
    cycle,
  };
  try {
    await q.client.start();
    await q.client.ensureQueue(name, TEST_POLICY);
    await db.transaction((tx) => q.client.send(queueTxPort(tx), name, scheduledEnvelope(), TEST_POLICY));
    const result = await new Promise<{ outcome: RunOutcome } | { error: string }>((resolve) => {
      void q.client.work(name, TEST_POLICY, async (job: ClaimedJob) => {
        try {
          resolve({ outcome: await runJob(deps, job) });
        } catch (err) {
          resolve({ error: (err as Error).message });
          throw err;
        }
      });
    });
    await q.client.offWork(name);
    return result;
  } finally {
    await q.stop();
    await db.close();
  }
}

async function accountOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new Error(`no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

/** The account's held triggers, read as executor (the role that clears them). */
async function heldOn(accountId: AccountId): Promise<{ code: string; scope: string; held_by: string }[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query('SELECT code, scope, held_by FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY held_at', [accountId]);
  } finally {
    await c.close();
  }
}

const HELD = [{ code: 'CALENDAR_NOT_COVERED', scope: 'ACCOUNT', held_by: 'worker_paper' }];
const reducing = (held: readonly { code: string }[]) => tradingStateOf({ ok: true, held: held.map((h) => ({ code: h.code, scope: 'ACCOUNT' as const, structureId: null })) }).state;

describe('hoursDisagreement (pure)', () => {
  const table = devSessionTable();
  const open = table.session(table.coveredFrom);
  const answer = (over: Partial<MarketHoursAnswer> = {}): MarketHoursAnswer =>
    ({
      broker: 'alpaca',
      as_of: '2026-12-14T13:00:00.000000Z',
      date: '2026-12-14',
      is_open: true,
      open: '2026-12-14T14:30:00.000000Z',
      close: '2026-12-14T21:00:00.000000Z',
      src: 'alpaca',
      licence: 'ALPACA_MSA',
      receipt_time: '2026-12-14T13:00:00.000000Z',
      ...over,
    }) as MarketHoursAnswer;
  const closed: SessionLookup = { kind: 'CLOSED' };
  const uncovered: SessionLookup = { kind: NOT_COVERED };

  test.each([
    ['the same open and close', open, answer(), null],
    ['another open', open, answer({ open: '2026-12-14T14:31:00.000000Z' }), 'the open differs: table 2026-12-14T14:30:00.000000Z, broker 2026-12-14T14:31:00.000000Z'],
    ['another close (an early close the table lacks)', open, answer({ close: '2026-12-14T18:00:00.000000Z' }), 'the close differs: table 2026-12-14T21:00:00.000000Z, broker 2026-12-14T18:00:00.000000Z'],
    ['the broker states it closed', open, answer({ is_open: false, open: null, close: null }), 'the table states the day open; the broker states it closed'],
    ['a closed day the broker states closed', closed, answer({ is_open: false, open: null, close: null }), null],
    ['a closed day the broker states open', closed, answer(), 'the table states the day closed; the broker states it open'],
    ['a day the table does not cover', uncovered, answer(), 'the session table does not cover the day'],
  ] as const)('%s', (_why, row, a, want) => {
    expect(hoursDisagreement(row, a)).toBe(want);
  });
});

test("the broker's hours equal the table's row, on an open and on a closed day: done, no hold", async () => {
  const account = await accountOf('hold-3');
  expect(await runCheck(services('hold-3'), at(IN_SESSION))).toEqual({ outcome: 'done' });
  // 2026-12-19, a Saturday inside the dev day's table, which the broker states closed.
  await fake.control('fake/seed', { market_hours: [...seededHours, { date: '2026-12-19', is_open: false, open: null, close: null }] });
  try {
    expect(await runCheck(services('hold-3'), at(IN_SESSION.plusMicros(5n * DAY_MICROS)))).toEqual({ outcome: 'done' });
  } finally {
    await fake.control('fake/seed', { market_hours: seededHours });
  }
  expect(await heldOn(account)).toEqual([]);
});

test("a broker answer that disagrees with today's row holds REDUCING with CALENDAR_NOT_COVERED, and the table is not changed", async () => {
  const account = await accountOf('hold-4');
  const table = devSessionTable();
  const before = canonicalJsonText(table.document);
  await fake.control('fake/seed', { market_hours: [{ ...seededHours[0], close: '2026-12-14T18:00:00.000000Z' }] });
  try {
    expect(await runCheck(services('hold-4', { sessionTable: () => table }), at(IN_SESSION))).toEqual({ outcome: 'refused_recorded' });
  } finally {
    await fake.control('fake/seed', { market_hours: seededHours });
  }
  const held = await heldOn(account);
  expect(held).toEqual(HELD);
  expect(reducing(held)).toBe('REDUCING');
  // Never adopted: the table the cycle reads still states the 21:00Z close.
  expect(canonicalJsonText(table.document)).toBe(before);
  const row = table.session(table.coveredFrom);
  expect(row.kind === 'OPEN' ? row.day.close.toString() : null).toBe('2026-12-14T21:00:00.000000Z');
});

test('a failed market-hours read holds REDUCING with CALENDAR_NOT_COVERED', async () => {
  const account = await accountOf('hold-5');
  // 2026-12-15 is open in the table; the fake states no hours for it, so the read fails.
  expect(await runCheck(services('hold-5'), at(IN_SESSION.plusMicros(DAY_MICROS)))).toEqual({ outcome: 'refused_recorded' });
  const held = await heldOn(account);
  expect(held).toEqual(HELD);
  expect(reducing(held)).toBe('REDUCING');
});

test('a day the table does not cover holds REDUCING with CALENDAR_NOT_COVERED, without a read, and three failing checks hold it once', async () => {
  const account = await accountOf('hold-6');
  let reads = 0;
  const counted = services('hold-6', {
    marketHours: (d) => {
      reads += 1;
      return hours(d);
    },
  });
  // 2027-01-05: after the dev day's table ends (2026-12-24).
  expect(await runCheck(counted, at(Instant.parse('2027-01-05T14:05:00.000000Z')))).toEqual({ outcome: 'refused_recorded' });
  expect(reads).toBe(0);
  expect(await heldOn(account)).toEqual(HELD);
  // Two more failing checks, on the next days: each is refused and pages, and the hold is not repeated.
  for (const d of ['2027-01-06', '2027-01-07']) {
    expect(await runCheck(counted, at(Instant.parse(`${d}T14:05:00.000000Z`)))).toEqual({ outcome: 'refused_recorded' });
  }
  expect(await heldOn(account)).toEqual(HELD);
});
