/**
 * The session-table reader (Step 1c item 1a; §17, G3). Its Python twin is
 * granivan_core.session_table; both pass the same fixture.
 *
 * Step 1g0 builds the session table and the ex-dividend table (from pandas_market_calendars,
 * MK-24, and a PUBLIC dividend source) and fills this same interface. Until then there is
 * no production table: a cycle on paper finds today not covered (CALENDAR_NOT_COVERED). The
 * reader computes no session time: every open, close, early-close flag, option close,
 * expiry day and ex-dividend date is read from the document as written.
 *
 * `sessionTableFromDocument` reads the document form (schemas/snapshot.ts,
 * SessionTableDocument). Two documents exist today, and neither is production data:
 * the hand-written test-only fixture (evals/analyzer/session-table.json names it; no production path
 * loads it, tests/guards/session-fixture-is-loaded-only-by-tests.test.ts) and the dev
 * stack's recorded day (deploy/dev/days/, read only under the dev profile).
 */
import { sessionTableHash } from './analyzer-ids.ts';
import { GranivanError } from './errors.ts';
import { CalendarDate, Instant } from './instant.ts';
import { SessionTableDocument, type SessionTableDocument as SessionTableDocumentType } from '../schemas/snapshot.ts';

export const NOT_COVERED = 'NOT_COVERED';

export interface SessionDayView {
  readonly date: CalendarDate;
  readonly open: Instant;
  readonly close: Instant;
  readonly earlyClose: boolean;
  /** Root to that root's option close. */
  readonly optionClose: ReadonlyMap<string, Instant>;
  /** The roots with an expiry on this day. */
  readonly expiries: ReadonlySet<string>;
  /** The row as the document wrote it (for a snapshot). */
  readonly row: SessionTableDocumentType['sessions'][number];
}

export type SessionLookup = { readonly kind: 'OPEN'; readonly day: SessionDayView } | { readonly kind: 'CLOSED' } | { readonly kind: typeof NOT_COVERED };

export type ExDividendLookup =
  | { readonly kind: 'COVERED'; readonly coveredFrom: CalendarDate; readonly coveredTo: CalendarDate; readonly dates: readonly CalendarDate[] }
  | { readonly kind: typeof NOT_COVERED };

/** The one interface every reader of the session table uses (G3: one session table). */
export interface SessionTableReader {
  /** The table's content id (§4.3: the snapshot header carries it). */
  readonly tableHash: string;
  readonly coveredFrom: CalendarDate;
  readonly coveredTo: CalendarDate;
  /** The table's generation time (its event time). */
  readonly generatedAt: Instant;
  /** The document the reader was built from (Step 1f: the cycle records its bytes for replay). */
  readonly document: SessionTableDocumentType;
  /** The day's session, CLOSED for a covered day it does not list, NOT_COVERED outside the table. */
  session(date: CalendarDate): SessionLookup;
  /** The ex-dividend dates of `underlying` in [from, to], or NOT_COVERED unless the table covers the whole range for it. */
  exDividendDates(underlying: string, from: CalendarDate, to: CalendarDate): ExDividendLookup;
}

/** A document out of shape or out of order: SCHEMA_INVALID, naming the fault, never a value. */
const invalid = (detail: string): GranivanError => new GranivanError('SCHEMA_INVALID', `session table: ${detail}`);

/** A reader over one document; refuses a document out of shape or out of order. */
export function sessionTableFromDocument(json: unknown): SessionTableReader {
  const parsed = SessionTableDocument.safeParse(json);
  if (!parsed.success) throw invalid('the session table document fails its schema');
  const doc = parsed.data;
  const coveredFrom = CalendarDate.parse(doc.covered_from);
  const coveredTo = CalendarDate.parse(doc.covered_to);
  if (coveredFrom.compare(coveredTo) > 0) throw invalid('covered_from is after covered_to');
  const days = new Map<number, SessionDayView>();
  let last: CalendarDate | null = null;
  for (const row of doc.sessions) {
    const date = CalendarDate.parse(row.date);
    if (last !== null && date.compare(last) <= 0) throw invalid('the sessions are not in date order, one row a day');
    if (date.compare(coveredFrom) < 0 || date.compare(coveredTo) > 0) throw invalid('a session lies outside the covered range');
    const open = Instant.parse(row.open);
    const close = Instant.parse(row.close);
    if (open.compare(close) >= 0) throw invalid('a session closes before it opens');
    const optionClose = new Map<string, Instant>();
    for (const oc of row.option_close) {
      if (optionClose.has(oc.root)) throw invalid('a root has two option closes on one day');
      optionClose.set(oc.root, Instant.parse(oc.close));
    }
    days.set(date.epochDay(), { date, open, close, earlyClose: row.early_close, optionClose, expiries: new Set(row.expiries), row });
    last = date;
  }
  const exDiv = new Map<string, { from: CalendarDate; to: CalendarDate; dates: CalendarDate[] }>();
  for (const t of doc.ex_dividend) {
    if (exDiv.has(t.underlying)) throw invalid('an underlying has two ex-dividend tables');
    const from = CalendarDate.parse(t.covered_from);
    const to = CalendarDate.parse(t.covered_to);
    if (from.compare(to) > 0) throw invalid('an ex-dividend table ends before it starts');
    const dates = t.dates.map((d) => CalendarDate.parse(d));
    for (let i = 1; i < dates.length; i++) if ((dates[i] as CalendarDate).compare(dates[i - 1] as CalendarDate) <= 0) throw invalid('ex-dividend dates are not in order');
    exDiv.set(t.underlying, { from, to, dates });
  }
  const within = (d: CalendarDate, a: CalendarDate, b: CalendarDate) => d.compare(a) >= 0 && d.compare(b) <= 0;
  return {
    tableHash: sessionTableHash(doc),
    coveredFrom,
    coveredTo,
    generatedAt: Instant.parse(doc.generated_at),
    document: doc,
    session(date) {
      if (!within(date, coveredFrom, coveredTo)) return { kind: NOT_COVERED };
      const day = days.get(date.epochDay());
      return day === undefined ? { kind: 'CLOSED' } : { kind: 'OPEN', day };
    },
    exDividendDates(underlying, from, to) {
      const t = exDiv.get(underlying);
      if (t === undefined || from.compare(to) > 0 || !within(from, t.from, t.to) || !within(to, t.from, t.to)) return { kind: NOT_COVERED };
      return { kind: 'COVERED', coveredFrom: t.from, coveredTo: t.to, dates: t.dates.filter((d) => within(d, from, to)) };
    },
  };
}
