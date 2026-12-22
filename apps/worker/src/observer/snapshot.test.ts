// Snapshot v0 (Step 1c item 1; G16 to G19), pure: the inputs are the dev stack's recorded
// day (tests/helpers/cycle.ts), so no service runs.
// - the same inputs give the same snapshot and the same id, run after run;
// - every market field keeps src, feed, both times, quality, ALPACA_MSA and plumbing_only;
//   account, positions and orders are OWN from the reconciled records; never decision grade;
// - a missing chain or quote, an empty table, a closed day or an instant outside the session
//   refuses the cycle with its reason code before any market read, and nothing is defaulted;
// - a market field of another licence class is refused (G19).
import { GranivanError, Instant, codeOf, snapshotId } from '@granivan/core';
import { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { IN_SESSION, devChain, devRecords, devSessionTable, devUnderlying, stubMarketData } from '../../../../tests/helpers/cycle.ts';
import { admitSession, assembleSnapshot, observe, type ObserveInputs } from './snapshot.ts';

const inputs = (over: Partial<ObserveInputs> = {}): ObserveInputs => ({
  asOf: IN_SESSION,
  binding: 'paper',
  accountAlias: 'paper-main',
  strategyName: 'spy-put-credit-skeleton',
  daysToExpiryMin: 2,
  daysToExpiryMax: 7,
  table: devSessionTable(),
  ...over,
});

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    return codeOf(err) ?? String(err);
  }
  return 'no refusal';
}

test('the same inputs give the same snapshot and the same id, and it is schema-valid', async () => {
  const a = await observe(inputs(), () => Promise.resolve(devRecords()), () => Promise.resolve(stubMarketData().session));
  const b = await observe(inputs(), () => Promise.resolve(devRecords()), () => Promise.resolve(stubMarketData().session));
  expect(a.snapshotId).toBe(b.snapshotId);
  expect(a.snapshotId).toBe(snapshotId(a.snapshot));
  expect(Snapshot.safeParse(a.snapshot).success).toBe(true);
  // A later as-of is another snapshot.
  const c = await observe(inputs({ asOf: IN_SESSION.plusMicros(1n) }), () => Promise.resolve(devRecords()), () => Promise.resolve(stubMarketData().session));
  expect(c.snapshotId).not.toBe(a.snapshotId);
});

test('market fields carry their tags as delivered; own fields are OWN; the snapshot is plumbing only', async () => {
  const { snapshot, marketBytes } = await observe(inputs(), () => Promise.resolve(devRecords()), () => Promise.resolve(stubMarketData().session));
  expect(snapshot.decision_grade).toBe(false);
  expect(snapshot.plumbing_only).toBe(true);
  const market = [snapshot.underlying, ...snapshot.chain.flatMap((s) => s.entries)];
  expect(market.length).toBeGreaterThan(1);
  for (const m of market) {
    expect({ licence: m.licence, plumbing_only: m.plumbing_only, quality: m.quality, src: m.src }).toEqual({ licence: 'ALPACA_MSA', plumbing_only: true, quality: 'indicative', src: 'alpaca' });
    expect(m.feed).toMatch(/^alpaca_/);
    expect(m.receipt_time).not.toBeNull();
    expect(m.quote_time).not.toBeNull();
  }
  for (const own of [snapshot.account, snapshot.positions, snapshot.open_orders]) {
    expect({ src: own.src, licence: own.licence, quality: own.quality }).toEqual({ src: 'reconciler', licence: 'OWN', quality: 'ok' });
  }
  expect(snapshot.positions.records).toHaveLength(2);
  expect(snapshot.calendar.licence).toBe('PUBLIC');
  // One expiry in the window (2026-12-18), its chain and the underlying: three reads' bytes.
  expect(snapshot.chain.map((c) => c.expiry)).toEqual(['2026-12-18']);
  expect(marketBytes).toHaveLength(2);
  expect(snapshot.calendar.ex_dividend).toEqual([{ underlying: 'SPY', covered_from: '2026-12-14', covered_to: '2026-12-21', dates: ['2026-12-18'] }]);
});

test('a missing chain fails the cycle with SNAPSHOT_INPUT_MISSING, and the session is closed', async () => {
  const stub = stubMarketData({ chain: () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the 2026-12-18 chain: the service answered no entry')) });
  expect(await refusal(observe(inputs(), () => Promise.resolve(devRecords()), () => Promise.resolve(stub.session)))).toBe('SNAPSHOT_INPUT_MISSING');
  expect(stub.closed()).toBe(true);
});

test('a missing underlying quote fails the cycle with SNAPSHOT_INPUT_MISSING', async () => {
  const stub = stubMarketData({ underlying: () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the SPY quote: its bid or ask is missing')) });
  expect(await refusal(observe(inputs(), () => Promise.resolve(devRecords()), () => Promise.resolve(stub.session)))).toBe('SNAPSHOT_INPUT_MISSING');
});

test('no session table, a day outside it, a closed day, an instant outside the session, or no expiry in the window refuses before any read', async () => {
  let reads = 0;
  const records = () => (reads++, Promise.resolve(devRecords()));
  const connect = () => (reads++, Promise.resolve(stubMarketData().session));
  // Step 1g0: no table, or a day it does not cover, is CALENDAR_NOT_COVERED (the cycle holds REDUCING).
  expect(await refusal(observe(inputs({ table: null }), records, connect))).toBe('CALENDAR_NOT_COVERED');
  // 2026-12-19 is a Saturday: covered, not open.
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2026-12-19T15:00:00.000000Z') }), records, connect))).toBe('SESSION_NOT_OPEN');
  // Before the open and at the close of 2026-12-14.
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2026-12-14T14:29:59.999999Z') }), records, connect))).toBe('SESSION_NOT_OPEN');
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2026-12-14T21:00:00.000000Z') }), records, connect))).toBe('SESSION_NOT_OPEN');
  // Outside the table, and a window (2026-12-23 to 2026-12-28) that runs past its end (2026-12-24).
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2027-02-01T15:00:00.000000Z') }), records, connect))).toBe('CALENDAR_NOT_COVERED');
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2026-12-21T15:00:00.000000Z') }), records, connect))).toBe('CALENDAR_NOT_COVERED');
  // From 2026-12-17, the window 2 to 7 days holds no listed expiry.
  expect(await refusal(observe(inputs({ asOf: Instant.parse('2026-12-17T15:00:00.000000Z') }), records, connect))).toBe('SNAPSHOT_INPUT_MISSING');
  expect(reads).toBe(0);
});

test('a missing reconciled record refuses before market data is read', async () => {
  let connected = false;
  const code = await refusal(
    observe(inputs(), () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the reconciled records: the account has none')), () => ((connected = true), Promise.resolve(stubMarketData().session))),
  );
  expect(code).toBe('SNAPSHOT_INPUT_MISSING');
  expect(connected).toBe(false);
});

test('a market field of another licence class is refused LICENCE_NOT_CLEARED (G19)', () => {
  const admitted = admitSession(inputs());
  const chain = devChain('2026-12-18');
  const ibkr = { ...chain, entries: chain.entries.map((e, i) => (i === 0 ? { ...e, licence: 'IBKR' as const } : e)) };
  expect(() => assembleSnapshot(inputs(), admitted, devRecords(), [ibkr], devUnderlying())).toThrow(expect.objectContaining({ code: 'LICENCE_NOT_CLEARED' }));
});

test('an empty or out-of-shape input is a refusal, never a zero', () => {
  const admitted = admitSession(inputs());
  const empty = { ...devChain('2026-12-18'), entries: [] };
  expect(() => assembleSnapshot(inputs(), admitted, devRecords(), [empty], devUnderlying())).toThrow(expect.objectContaining({ code: 'SNAPSHOT_INPUT_MISSING' }));
  expect(() => assembleSnapshot(inputs(), admitted, devRecords(), [], devUnderlying())).toThrow(expect.objectContaining({ code: 'SNAPSHOT_INPUT_MISSING' }));
});
