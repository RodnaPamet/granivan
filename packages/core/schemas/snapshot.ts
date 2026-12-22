/**
 * The Observer's objects (Step 1c; architecture §3.5, §4.3, G16 to G19):
 *
 * - `ReconciledStateBody`: one row of `reconciled_state`, the account's own reconciled
 *   records (licence `OWN`). The Executor's reconciler writes it from Step 1e2; until then
 *   tests and the dev stack's setup do. It never carries the broker account number (G37):
 *   the worker reads it, and the worker sees an alias only.
 * - `SessionTableDocument`: the session table and the ex-dividend table in the one form
 *   the reader of `src/session-table.ts` (and its Python twin) reads. Step 1g0 generates
 *   the real table (py/quant's generator, `py/quant/calendar/session-table.json`); tests also
 *   read a hand-written test-only fixture, and the dev stack its recorded day's.
 * - `Snapshot`: the exact view one cycle decides on, content-addressed
 *   (`granivan.snapshot/1`, src/analyzer-ids.ts). Every field group carries `src`, `feed`,
 *   `licence`, `quality`, its event time and its receipt time. The market fields are the
 *   broker contract's own records, as alpaca-read delivered them (`ALPACA_MSA`,
 *   `indicative`, `plumbing_only`); the account, positions and open orders are `OWN`, from
 *   the reconciled records; the calendar is `PUBLIC`, from the session table.
 *
 * Every price, money and quantity is a decimal string with its currency (G1); there is no
 * JSON number but counts and versions. A nullable is always a scalar (UI-25).
 */
import { z } from 'zod';
import {
  BrokerName,
  ChainEntry,
  ContractIdForm,
  CurrencyCode,
  DateText,
  InstantText,
  Leg,
  MoneyForm,
  OrderStatus,
  PriceForm,
  QuantityText,
  UnderlyingQuote,
} from './broker-contract.ts';

const HEX64 = /^[0-9a-f]{64}$/;
export const ContentIdText = z.string().regex(HEX64);
const CLIENT_ORDER_ID = z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/);
const ROOT = z.string().regex(/^[A-Z0-9]{1,6}$/);
const UNDERLYING = z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/);
const ALIAS = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

// ---- The reconciled records (OWN) --------------------------------------------------------

/** The account's state as last reconciled: never the account number (G37). */
export const ReconciledAccount = z
  .object({ currency: CurrencyCode, cash: MoneyForm, net_liquidation: MoneyForm, options_buying_power: MoneyForm })
  .strict()
  .meta({ title: 'ReconciledAccount' });

/** A position as reconciled: its signed quantity and the broker's average price. */
export const ReconciledPosition = z
  .object({ contract: ContractIdForm, quantity: QuantityText, average_price: PriceForm })
  .strict()
  .meta({ title: 'ReconciledPosition' });

/** A working order as reconciled: its legs are what the generator must not trade again (§4.4). */
export const ReconciledOpenOrder = z
  .object({ client_order_id: CLIENT_ORDER_ID, status: OrderStatus, quantity: QuantityText, legs: z.array(Leg).min(1).max(4) })
  .strict()
  .meta({ title: 'ReconciledOpenOrder' });

/** The body of one `reconciled_state` row (Step 1c; filled by the reconciler from Step 1e2). */
export const ReconciledStateBody = z
  .object({
    schema_version: z.literal(1),
    broker: BrokerName,
    /** When the broker reads the reconciliation compared were taken: the event time. */
    broker_as_of: InstantText,
    account: ReconciledAccount,
    positions: z.array(ReconciledPosition).max(500),
    open_orders: z.array(ReconciledOpenOrder).max(500),
  })
  .strict()
  .meta({ title: 'ReconciledStateBody' });
export type ReconciledStateBody = z.infer<typeof ReconciledStateBody>;

// ---- The session table (PUBLIC) ----------------------------------------------------------

/**
 * One root's option closes on a session day. `close` is the close of its series that do not
 * expire that day (SPY's options trade to 16:15 ET on a full day, MK-9); `expiring_close` is
 * the close of its series that expire that day (expiring XSP 16:00 ET, MK-1), null exactly
 * when the root has no expiry that day (Step 1g0).
 */
export const OptionClose = z
  .object({ root: ROOT, close: InstantText, expiring_close: InstantText.nullable() })
  .strict()
  .meta({ title: 'OptionClose' });

/** One open session day; a date the table covers and does not list is closed. */
export const SessionDay = z
  .object({
    date: DateText,
    open: InstantText,
    close: InstantText,
    /** The day closes early (13:00 ET, MK-17, MK-18). */
    early_close: z.boolean(),
    option_close: z.array(OptionClose).max(50),
    /** The roots with a standard expiry on this day. */
    expiries: z.array(ROOT).max(50),
    /**
     * OD-101: the day the standard monthly series of March, June, September and December
     * expire (the third Friday, or the session before it when that Friday is a holiday,
     * MK-19), and the next session after it. A typed flag only, written by the generator,
     * never derived by a reader (G3).
     */
    quarterly_expiry: z.boolean(),
    post_quarterly_expiry: z.boolean(),
  })
  .strict()
  .meta({ title: 'SessionDay' });

/** One ex-dividend date, with the published page it was entered from by hand and when (Step 1g0, item 1a). */
export const ExDividendDate = z
  .object({ date: DateText, source: z.string().min(1).max(400), retrieved_on: DateText })
  .strict()
  .meta({ title: 'ExDividendDate' });

/** One underlying's ex-dividend dates over the range the table covers for it. */
export const ExDividendTable = z
  .object({ underlying: UNDERLYING, covered_from: DateText, covered_to: DateText, dates: z.array(ExDividendDate).max(400) })
  .strict()
  .meta({ title: 'ExDividendTable' });

/**
 * The session and ex-dividend tables in their document form. `label` says what the
 * document is: the test fixture says "test only", the dev stack's day says so too.
 */
export const SessionTableDocument = z
  .object({
    schema_version: z.literal(1),
    /** The table's version: the generator raises it whenever the content changes (Step 1g0). */
    version: z.int().min(1).max(1_000_000),
    label: z.string().min(1).max(200),
    source: z.string().min(1).max(400),
    licence: z.literal('PUBLIC'),
    /** What the table states without a fact behind it, one line each (Step 1g0). */
    unverified: z.array(z.string().min(1).max(400)).max(20),
    generated_at: InstantText,
    covered_from: DateText,
    covered_to: DateText,
    sessions: z.array(SessionDay).max(1000),
    ex_dividend: z.array(ExDividendTable).max(50),
  })
  .strict()
  .meta({ title: 'SessionTableDocument' });
export type SessionTableDocument = z.infer<typeof SessionTableDocument>;

// ---- The snapshot ------------------------------------------------------------------------

/** The tags of a field group built from the account's own reconciled records (§3.5). */
const ownTags = {
  src: z.literal('reconciler'),
  feed: z.literal('reconciled_state'),
  licence: z.literal('OWN'),
  quality: z.literal('ok'),
  plumbing_only: z.literal(false),
  /** The broker read the reconciliation compared (event time). */
  event_time: InstantText,
  /** When the reconciled row was written, by the database clock (receipt time). */
  receipt_time: InstantText,
};

export const SnapshotAccount = z
  .object({ value: ReconciledAccount, ...ownTags })
  .strict()
  .meta({ title: 'SnapshotAccount' });
export const SnapshotPositions = z
  .object({ records: z.array(ReconciledPosition).max(500), ...ownTags })
  .strict()
  .meta({ title: 'SnapshotPositions' });
export const SnapshotOpenOrders = z
  .object({ records: z.array(ReconciledOpenOrder).max(500), ...ownTags })
  .strict()
  .meta({ title: 'SnapshotOpenOrders' });

/** One expiry's chain slice as alpaca-read answered it; an empty slice is never a snapshot (G18). */
export const ChainSlice = z
  .object({ underlying: UNDERLYING, expiry: DateText, as_of: InstantText, entries: z.array(ChainEntry).min(1).max(2000) })
  .strict()
  .meta({ title: 'ChainSlice' });

/** The ex-dividend dates inside the snapshot's window, and whether the table covers it. */
export const SnapshotExDividend = z
  .object({ underlying: UNDERLYING, covered_from: DateText, covered_to: DateText, dates: z.array(DateText).max(50) })
  .strict()
  .meta({ title: 'SnapshotExDividend' });

/** The calendar facts of the window [window_from, window_to], read through the session-table reader. */
export const SnapshotCalendar = z
  .object({
    table_hash: ContentIdText,
    covered_from: DateText,
    covered_to: DateText,
    window_from: DateText,
    window_to: DateText,
    /** The open session days inside the window that the table covers. */
    sessions: z.array(SessionDay).max(40),
    ex_dividend: z.array(SnapshotExDividend).max(10),
    src: z.literal('session_table'),
    feed: z.literal('session_table'),
    licence: z.literal('PUBLIC'),
    quality: z.literal('ok'),
    plumbing_only: z.literal(false),
    /** When the table was generated (event time). */
    event_time: InstantText,
    /** When the cycle read it (receipt time). */
    receipt_time: InstantText,
  })
  .strict()
  .meta({ title: 'SnapshotCalendar' });

/** Snapshot v0 (§4.3). Its id is contentId('granivan.snapshot/1', snapshot). */
export const Snapshot = z
  .object({
    schema_version: z.literal(1),
    as_of: InstantText,
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    /** The New York date of `as_of`: the entry day. */
    entry_date: DateText,
    strategy_instances: z.array(z.string().regex(/^[a-z][a-z0-9-]{0,63}$/)).min(1).max(10),
    session_table_hash: ContentIdText,
    /** False whenever any field is not `ok` (§4.3). */
    decision_grade: z.boolean(),
    /** True for every snapshot built from the Alpaca free plan (AL-25, G16). */
    plumbing_only: z.boolean(),
    account: SnapshotAccount,
    positions: SnapshotPositions,
    open_orders: SnapshotOpenOrders,
    underlying: UnderlyingQuote,
    chain: z.array(ChainSlice).min(1).max(10),
    calendar: SnapshotCalendar,
  })
  .strict()
  .meta({ title: 'Snapshot' });
export type Snapshot = z.infer<typeof Snapshot>;
