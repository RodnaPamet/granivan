// Snapshot v0 (Step 1c item 1; §4.3, G16 to G19): the exact view one cycle decides on, and
// its content id (granivan.snapshot/1). observe() gathers the inputs in a fixed order and
// refuses the cycle on the first one missing, before any row exists (the inflect
// required-input pattern, ported from its description):
//
//   1. the session table (item 1a; Step 1g0's committed table on paper and live): none, or a
//      table that does not cover the entry date or a day of the expiry window →
//      CALENDAR_NOT_COVERED, which the cycle answers with the account's REDUCING hold (Step
//      1g0 item 4); a day is never guessed a normal one;
//   2. the entry session: the New York date of the cycle's instant must be an OPEN session of
//      the table and the instant inside [open, close) → SESSION_NOT_OPEN;
//   3. the expiries to read: the table's SPY expiry days in [entry + min, entry + max]
//      calendar days (item 2), none → SNAPSHOT_INPUT_MISSING;
//   4. the account's reconciled records (OWN, ./reconciled.ts);
//   5. one chain slice per expiry and the underlying quote from alpaca-read (./market-data.ts).
//
// Every market field is kept exactly as alpaca-read delivered it (src, feed, licence,
// quality, plumbing_only, quote and receipt times); a field of any licence class but
// ALPACA_MSA is refused LICENCE_NOT_CLEARED (G19: the only market class cleared in this
// phase). Nothing is defaulted: a missing value is a refusal (G18). The snapshot is
// plumbing_only and never decision_grade (AL-25, G16).
import { CalendarDate, GranivanError, Instant, snapshotId, type SessionTableReader } from '@granivan/core';
import { Snapshot, type ReconciledStateBody, type Snapshot as SnapshotType } from '@granivan/core/schemas/snapshot.ts';
import { nyCalendarDate } from '../queue/period.ts';
import type { ChainAnswer, MarketDataRead, MarketDataSession, UnderlyingAnswer } from './market-data.ts';
import type { ReconciledRecords } from './reconciled.ts';

export const UNDERLYING = 'SPY';

export interface ObserveInputs {
  readonly asOf: Instant;
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly strategyName: string;
  readonly daysToExpiryMin: number;
  readonly daysToExpiryMax: number;
  readonly table: SessionTableReader | null;
}

/** One alpaca-read answer as the Observer asked for it and as it arrived (Step 1f: the cycle record names it). */
export interface ObservedRead {
  readonly tool: 'get_option_chain' | 'get_quotes';
  readonly underlying: string;
  /** get_option_chain: the expiry asked for; get_quotes: null. */
  readonly expiry: string | null;
  readonly bytes: Uint8Array;
}

/**
 * What observe() tells its caller as it goes (Step 1f): the stage it is in, the session
 * table, the reconciled records and each answer as it arrives, so a refused cycle can record
 * every input it read up to the refusal (G26). Each callback is optional and must not throw.
 */
export interface ObservationSink {
  stage?(stage: 'SESSION' | 'RECORDS' | 'MARKET_DATA' | 'SNAPSHOT'): void;
  table?(table: SessionTableReader): void;
  records?(records: ReconciledRecords): void;
  read?(read: ObservedRead): void;
}

export interface Observation {
  readonly snapshot: SnapshotType;
  readonly snapshotId: string;
  /** The bytes of every alpaca-read answer the snapshot holds, as they arrived (item 10). */
  readonly marketBytes: readonly Uint8Array[];
  /** The same answers with what was asked (Step 1f). */
  readonly reads: readonly ObservedRead[];
  readonly records: ReconciledRecords;
}

const missing = (what: string): GranivanError => new GranivanError('SNAPSHOT_INPUT_MISSING', what);
const notCovered = (what: string): GranivanError => new GranivanError('CALENDAR_NOT_COVERED', what);

/** The entry session and the expiries to read: steps 1 to 3, before any read. */
export function admitSession(inputs: ObserveInputs): { table: SessionTableReader; entry: CalendarDate; expiries: CalendarDate[] } {
  const table = inputs.table;
  if (table === null) throw notCovered('the session table: this process has none');
  const entry = nyCalendarDate(inputs.asOf);
  const s = table.session(entry);
  if (s.kind === 'NOT_COVERED') throw notCovered(`${entry.toString()} is not covered by the session table`);
  if (s.kind !== 'OPEN') throw new GranivanError('SESSION_NOT_OPEN', `${entry.toString()} is a closed day`);
  if (inputs.asOf.compare(s.day.open) < 0 || inputs.asOf.compare(s.day.close) >= 0) throw new GranivanError('SESSION_NOT_OPEN', `${inputs.asOf.toString()} is outside the ${entry.toString()} session`);
  const expiries: CalendarDate[] = [];
  for (let d = inputs.daysToExpiryMin; d <= inputs.daysToExpiryMax; d++) {
    const day = entry.plusDays(d);
    const x = table.session(day);
    if (x.kind === 'NOT_COVERED') throw notCovered(`${day.toString()}, in the expiry window, is not covered by the session table`);
    if (x.kind === 'OPEN' && x.day.expiries.has(UNDERLYING)) expiries.push(day);
  }
  if (expiries.length === 0) throw missing(`the expiries: the session table lists no ${UNDERLYING} expiry ${String(inputs.daysToExpiryMin)} to ${String(inputs.daysToExpiryMax)} days after ${entry.toString()}`);
  return { table, entry, expiries };
}

const marketChecked = <T extends { licence: string }>(what: string, record: T): T => {
  if (record.licence !== 'ALPACA_MSA') throw new GranivanError('LICENCE_NOT_CLEARED', `${what}: licence ${record.licence} is not cleared for a snapshot in this phase`);
  return record;
};

/** The calendar facts of [entry, entry + max]: the open sessions and the ex-dividend dates the table covers. */
function calendarOf(table: SessionTableReader, entry: CalendarDate, windowTo: CalendarDate, receipt: Instant): SnapshotType['calendar'] {
  const sessions: SnapshotType['calendar']['sessions'] = [];
  for (let d = entry; d.compare(windowTo) <= 0; d = d.plusDays(1)) {
    const s = table.session(d);
    if (s.kind === 'OPEN') sessions.push(s.day.row);
  }
  // The widest end from the window's end down whose ex-dividend dates the table covers; a
  // structure whose life lies beyond it is not entered (item 3), never entered on a guess.
  const exDividend: SnapshotType['calendar']['ex_dividend'] = [];
  for (let end = windowTo; end.compare(entry) >= 0; end = end.plusDays(-1)) {
    const x = table.exDividendDates(UNDERLYING, entry, end);
    if (x.kind === 'COVERED') {
      exDividend.push({ underlying: UNDERLYING, covered_from: entry.toString(), covered_to: end.toString(), dates: x.dates.map((v) => v.toString()) });
      break;
    }
  }
  return {
    table_hash: table.tableHash,
    covered_from: table.coveredFrom.toString(),
    covered_to: table.coveredTo.toString(),
    window_from: entry.toString(),
    window_to: windowTo.toString(),
    sessions,
    ex_dividend: exDividend,
    src: 'session_table',
    feed: 'session_table',
    licence: 'PUBLIC',
    quality: 'ok',
    plumbing_only: false,
    event_time: table.generatedAt.toString(),
    receipt_time: receipt.toString(),
  };
}

/** The snapshot from its gathered inputs (pure; exported for the tests of its id). */
export function assembleSnapshot(
  inputs: ObserveInputs,
  admitted: { table: SessionTableReader; entry: CalendarDate },
  records: ReconciledRecords,
  chain: readonly ChainAnswer[],
  underlying: UnderlyingAnswer,
): SnapshotType {
  const own = { src: 'reconciler', feed: 'reconciled_state', licence: 'OWN', quality: 'ok', plumbing_only: false, event_time: records.eventTime.toString(), receipt_time: records.receiptTime.toString() } as const;
  const body: ReconciledStateBody = records.body;
  const windowTo = admitted.entry.plusDays(inputs.daysToExpiryMax);
  marketChecked(`the ${UNDERLYING} quote`, underlying);
  const slices = chain.map((c) => {
    for (const e of c.entries) marketChecked(`the ${c.expiry} chain`, e);
    return { underlying: c.underlying, expiry: c.expiry, as_of: c.as_of, entries: c.entries };
  });
  const candidate: SnapshotType = {
    schema_version: 1,
    as_of: inputs.asOf.toString(),
    binding: inputs.binding,
    account_alias: inputs.accountAlias,
    entry_date: admitted.entry.toString(),
    strategy_instances: [inputs.strategyName],
    session_table_hash: admitted.table.tableHash,
    // Every market field of this phase is ALPACA_MSA and indicative (AL-25): never decision grade.
    decision_grade: false,
    plumbing_only: true,
    account: { value: body.account, ...own },
    positions: { records: body.positions, ...own },
    open_orders: { records: body.open_orders, ...own },
    underlying,
    chain: slices,
    calendar: calendarOf(admitted.table, admitted.entry, windowTo, inputs.asOf),
  };
  const parsed = Snapshot.safeParse(candidate);
  if (!parsed.success) throw missing('the snapshot: its inputs do not form a schema-valid snapshot');
  return parsed.data;
}

/** Steps 1 to 5 in order; the session is closed whatever happens. */
export async function observe(
  inputs: ObserveInputs,
  readRecords: () => Promise<ReconciledRecords>,
  connect: () => Promise<MarketDataSession>,
  sink: ObservationSink = {},
): Promise<Observation> {
  sink.stage?.('SESSION');
  if (inputs.table !== null) sink.table?.(inputs.table);
  const admitted = admitSession(inputs);
  sink.stage?.('RECORDS');
  const records = await readRecords();
  sink.records?.(records);
  sink.stage?.('MARKET_DATA');
  const session = await connect();
  const reads: (MarketDataRead<unknown> & ObservedRead)[] = [];
  const keep = <T>(r: MarketDataRead<T>, asked: Omit<ObservedRead, 'bytes'>): T => {
    const o = { ...asked, value: r.value, bytes: r.bytes };
    reads.push(o);
    sink.read?.({ ...asked, bytes: r.bytes });
    return r.value;
  };
  let chain: ChainAnswer[];
  let underlying: UnderlyingAnswer;
  try {
    chain = [];
    for (const expiry of admitted.expiries) {
      chain.push(keep(await session.chain(UNDERLYING, expiry.toString()), { tool: 'get_option_chain', underlying: UNDERLYING, expiry: expiry.toString() }));
    }
    underlying = keep(await session.underlying(UNDERLYING), { tool: 'get_quotes', underlying: UNDERLYING, expiry: null });
  } finally {
    await session.close().catch(() => undefined);
  }
  sink.stage?.('SNAPSHOT');
  const snapshot = assembleSnapshot(inputs, admitted, records, chain, underlying);
  return {
    snapshot,
    snapshotId: snapshotId(snapshot),
    marketBytes: reads.map((r) => r.bytes),
    reads: reads.map((r) => ({ tool: r.tool, underlying: r.underlying, expiry: r.expiry, bytes: r.bytes })),
    records,
  };
}

/**
 * The snapshot again from recorded inputs (Step 1f, replay): the same admission and the same
 * assembly as observe(), with the answers the cycle recorded in place of the reads. The
 * recorded reads must be exactly the ones admission asks for, in its order; otherwise the
 * cycle did not read what this code would read, which is SNAPSHOT_INPUT_MISSING.
 */
export function reassembleSnapshot(
  inputs: ObserveInputs,
  records: ReconciledRecords,
  chain: readonly ChainAnswer[],
  underlying: UnderlyingAnswer,
): { snapshot: SnapshotType; snapshotId: string } {
  const admitted = admitSession(inputs);
  const want = admitted.expiries.map((e) => e.toString()).join(',');
  if (chain.map((c) => c.expiry).join(',') !== want) throw missing(`the recorded chain slices are not the expiries admission reads (${want})`);
  const snapshot = assembleSnapshot(inputs, admitted, records, chain, underlying);
  return { snapshot, snapshotId: snapshotId(snapshot) };
}
