// The Reconciler's repository (Step 1e2; architecture §4.8, §5.5, §6.4.6; G3, G8, G10, G38).
// The Reconciler runs in the Executor, as the executor role, which alone writes and reads
// these tables. Each is append-only; every time in them is the database's.
//
// - order_execution: an execution the broker reported, kept once by its execution id
//   (ON CONFLICT DO NOTHING), as canonical JSON text of the contract's Execution. These are the
//   journalled fills the contract-net comparison sums.
// - order_fill: the filled quantity and the average price beside the requested order, one row
//   per change; the latest row is the current one.
// - reconciliation: one row per run that compared the broker with the journal, with the
//   structures as attributed; the exit check reads the latest.
// - reconciler_finding: a break, a typed broker event, an explanation or a missing profit-take,
//   recorded once per (account, kind, subject).
//
// A write that writes no row raises JOURNAL_NOT_WRITTEN (the Reconciler's tables are the
// journal's: the caller sets SEND_BLOCKED on it).
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';
import { journalRowOf, type JournalRow, type RawJournalRow } from './executor.ts';

/** The most rows one execution or finding read returns; more is read as a failed read. */
export const RECONCILER_READ_LIMIT = 5000;

export const FINDING_KINDS = [
  'POSITION_BREAK',
  'UNTRACKED_ORDER',
  'LEG_SKEW',
  'ATTRIBUTION_FAILED',
  'JOURNAL_CONTRADICTED',
  'BROKER_EVENT',
  'EXPLANATION',
  'PROFIT_TAKE_MISSING',
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

export interface ExecutionRow {
  readonly executionId: string;
  readonly clientOrderId: string;
  /** Canonical JSON text of the Execution as the broker stated it. */
  readonly body: string;
}

export interface FindingInput {
  readonly kind: FindingKind;
  /** What makes this finding one: the same subject is recorded once. */
  readonly subject: string;
  readonly contractKey: string | null;
  readonly activityId: string | null;
  readonly explainsFindingId: string | null;
  /** Canonical JSON text of the structure ids it touches. */
  readonly structures: string;
  /** Canonical JSON text of its evidence. */
  readonly body: string;
}

export interface FindingRow extends FindingInput {
  readonly findingId: string;
  readonly recordedAt: Date;
}

export interface ReconciliationRow {
  readonly reconciliationId: string;
  readonly reason: 'RESTART' | 'CONNECT' | 'TIMER';
  readonly outcome: 'MATCHED' | 'BREAK';
  /** Canonical JSON text. */
  readonly body: string;
  readonly reconciledAt: Date;
}

interface RawFinding {
  finding_id: string;
  kind: string;
  subject: string;
  contract_key: string | null;
  activity_id: string | null;
  explains_finding_id: string | null;
  structures: string;
  body: string;
  recorded_at: Date;
}

function findingOf(r: RawFinding): FindingRow {
  if (!(FINDING_KINDS as readonly string[]).includes(r.kind)) throw new DbError('JOURNAL_NOT_WRITTEN', 'a finding holds an unknown kind');
  return {
    findingId: r.finding_id,
    kind: r.kind as FindingKind,
    subject: r.subject,
    contractKey: r.contract_key,
    activityId: r.activity_id,
    explainsFindingId: r.explains_finding_id,
    structures: r.structures,
    body: r.body,
    recordedAt: r.recorded_at,
  };
}

export const ReconcilerRepository = {
  /** Keeps one execution; false when its id was kept before. */
  async recordExecution(tx: Tx, accountId: AccountId, e: ExecutionRow): Promise<boolean> {
    const n = await tx.$executeRaw`INSERT INTO public.order_execution (execution_id, account_id, client_order_id, body)
      VALUES (${e.executionId}, ${accountId}, ${e.clientOrderId}, ${e.body})
      ON CONFLICT (account_id, execution_id) DO NOTHING`;
    return n === 1;
  },

  /** Every execution kept for the account, oldest first; `truncated` past RECONCILER_READ_LIMIT. */
  async executions(tx: Tx, accountId: AccountId): Promise<{ readonly rows: readonly ExecutionRow[]; readonly truncated: boolean }> {
    const rows = await tx.$queryRaw<{ execution_id: string; client_order_id: string; body: string }[]>`
      SELECT execution_id, client_order_id, body FROM public.order_execution
       WHERE account_id = ${accountId}
       ORDER BY recorded_at, execution_id
       LIMIT ${RECONCILER_READ_LIMIT + 1}`;
    return {
      rows: rows.slice(0, RECONCILER_READ_LIMIT).map((r) => ({ executionId: r.execution_id, clientOrderId: r.client_order_id, body: r.body })),
      truncated: rows.length > RECONCILER_READ_LIMIT,
    };
  },

  /** The journal rows of the account whose client order id is among `ids`. */
  async journalRowsOf(tx: Tx, accountId: AccountId, ids: readonly string[]): Promise<JournalRow[]> {
    if (ids.length === 0) return [];
    const rows = await tx.$queryRaw<RawJournalRow[]>`SELECT * FROM public.order_journal
       WHERE account_id = ${accountId} AND client_order_id = ANY(${[...ids]}::text[])
       ORDER BY reserved_at, client_order_id
       LIMIT ${ids.length}`;
    return rows.map(journalRowOf);
  },

  /** Every journal row of the given structures (their entries and their exits). */
  async journalOfStructures(tx: Tx, accountId: AccountId, structureIds: readonly string[]): Promise<{ readonly rows: readonly JournalRow[]; readonly truncated: boolean }> {
    if (structureIds.length === 0) return { rows: [], truncated: false };
    const rows = await tx.$queryRaw<RawJournalRow[]>`SELECT * FROM public.order_journal
       WHERE account_id = ${accountId} AND structure_id = ANY(${[...structureIds]}::text[])
       ORDER BY reserved_at, client_order_id
       LIMIT ${RECONCILER_READ_LIMIT + 1}`;
    return { rows: rows.slice(0, RECONCILER_READ_LIMIT).map(journalRowOf), truncated: rows.length > RECONCILER_READ_LIMIT };
  },

  /** The latest fill body of one order (canonical JSON text), or null. */
  async latestFill(tx: Tx, accountId: AccountId, clientOrderId: string): Promise<string | null> {
    const rows = await tx.$queryRaw<{ body: string }[]>`SELECT body FROM public.order_fill
       WHERE account_id = ${accountId} AND client_order_id = ${clientOrderId}
       ORDER BY recorded_at DESC, fill_id DESC LIMIT 1`;
    return rows[0]?.body ?? null;
  },

  async recordFill(tx: Tx, accountId: AccountId, clientOrderId: string, body: string): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.order_fill (account_id, client_order_id, body) VALUES (${accountId}, ${clientOrderId}, ${body})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the fill insert wrote ${n} rows`);
  },

  async recordReconciliation(tx: Tx, accountId: AccountId, reason: ReconciliationRow['reason'], outcome: ReconciliationRow['outcome'], body: string): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.reconciliation (account_id, reason, outcome, body) VALUES (${accountId}, ${reason}, ${outcome}, ${body})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the reconciliation insert wrote ${n} rows`);
  },

  /** The account's latest reconciliation, or null. */
  async latestReconciliation(tx: Tx, accountId: AccountId): Promise<ReconciliationRow | null> {
    const rows = await tx.$queryRaw<{ reconciliation_id: string; reason: string; outcome: string; body: string; reconciled_at: Date }[]>`
      SELECT reconciliation_id, reason, outcome, body, reconciled_at FROM public.reconciliation
       WHERE account_id = ${accountId}
       ORDER BY reconciled_at DESC, reconciliation_id DESC LIMIT 1`;
    const r = rows[0];
    if (r === undefined) return null;
    return {
      reconciliationId: r.reconciliation_id,
      reason: r.reason === 'CONNECT' ? 'CONNECT' : r.reason === 'TIMER' ? 'TIMER' : 'RESTART',
      outcome: r.outcome === 'BREAK' ? 'BREAK' : 'MATCHED',
      body: r.body,
      reconciledAt: r.reconciled_at,
    };
  },

  /**
   * Records a finding once per (kind, subject). Returns its id and whether this call wrote it
   * (false: it was recorded before, and the earlier row's id is returned).
   */
  async recordFinding(tx: Tx, accountId: AccountId, f: FindingInput): Promise<{ readonly findingId: string; readonly created: boolean }> {
    const made = await tx.$queryRaw<{ finding_id: string }[]>`INSERT INTO public.reconciler_finding
        (account_id, kind, subject, contract_key, activity_id, explains_finding_id, structures, body)
      VALUES (${accountId}, ${f.kind}, ${f.subject}, ${f.contractKey}, ${f.activityId}, ${f.explainsFindingId}::uuid, ${f.structures}, ${f.body})
      ON CONFLICT (account_id, kind, subject) DO NOTHING
      RETURNING finding_id::text AS finding_id`;
    const id = made[0]?.finding_id;
    if (id !== undefined) return { findingId: id, created: true };
    const had = await tx.$queryRaw<{ finding_id: string }[]>`SELECT finding_id::text AS finding_id FROM public.reconciler_finding
       WHERE account_id = ${accountId} AND kind = ${f.kind} AND subject = ${f.subject}`;
    const old = had[0]?.finding_id;
    if (old === undefined) throw new DbError('JOURNAL_NOT_WRITTEN', 'the finding was neither written nor found');
    return { findingId: old, created: false };
  },

  /** The account's findings of the given kinds, oldest first; `truncated` past RECONCILER_READ_LIMIT. */
  async findings(tx: Tx, accountId: AccountId, kinds: readonly FindingKind[]): Promise<{ readonly rows: readonly FindingRow[]; readonly truncated: boolean }> {
    const rows = await tx.$queryRaw<RawFinding[]>`SELECT finding_id::text AS finding_id, kind, subject, contract_key, activity_id,
         explains_finding_id::text AS explains_finding_id, structures, body, recorded_at
       FROM public.reconciler_finding
       WHERE account_id = ${accountId} AND kind = ANY(${[...kinds]}::text[])
       ORDER BY recorded_at, finding_id
       LIMIT ${RECONCILER_READ_LIMIT + 1}`;
    return { rows: rows.slice(0, RECONCILER_READ_LIMIT).map(findingOf), truncated: rows.length > RECONCILER_READ_LIMIT };
  },
};
