// The Reconciler v0 (Step 1e2; architecture §4.8, §5.5, §6.4.6; G7, G8, G10, G11, G38). It runs
// inside the Executor, under its lease, in a pass (run.ts): after a restart, after a connect
// that follows a failed one, and on the timer RECON_INTERVAL_S. It never sends an order of its
// own: a missing profit-take goes through the Executor's exit path (exit.ts) and its checks.
//
// One run:
//
// 1. The broker, on the pass's session: positions, the open orders, the completed orders and
//    the activities of the lookback (where the service lists `get_activities`: the IBKR order service
//    does not, IBKR's API having no activity feed), the day's executions, the account, and
//    the positions again. A read that fails, or
//    two position reads that differ (a fill between them), and the run stops: nothing is
//    compared, recorded or held (a broker it cannot read is not a break), and it pages.
// 2. One transaction: every execution kept once (order_execution); the journal rows they and
//    the broker's orders name; the orders no journal row names (an untracked order is a break;
//    one the broker sent itself, an auto-liquidation or an administrative order, is a typed
//    broker event); the typed activities (assignment, exercise, expiry; AL-16), each recorded
//    with its activity id and its effect, and recorded as the explanation of a held position
//    break on its contract; the contract-net comparison (contract-net.ts) and the attribution
//    to structures; each break and each event recorded (reconciler_finding) and its triggers
//    held: REDUCING on the account and FROZEN on the structures it touches, or on every
//    structure at the venue when it touches none it can name (G10); the filled quantity and
//    the average price beside each order (order_fill); an UNKNOWN row that exactly one broker
//    record carries moved RECONCILED_PRESENT and on to that record's state (G7, G8: never by a
//    timer); the run itself (reconciliation) and the records the Observer reads
//    (reconciled_state: the account, positions and open orders of these reads). A journal
//    it cannot read or write sets SEND_BLOCKED.
// 3. After the commit: a page for each new finding; then every OPEN structure without a
//    working exit gets its profit-take through exitOne (once: a reconciler repair is placed
//    at most once per structure), or a recorded reason (PROFIT_TAKE_MISSING, G38).
//
// The Reconciler never clears a trigger, never adopts a position (adoptPosition refuses until
// Step 1g builds ADOPT_POSITION) and never automates an exercise (OD-12).
import { randomUUID } from 'node:crypto';
import {
  Dec,
  GranivanError,
  Instant,
  canonicalJsonText,
  codeOf,
  profitTakeExitIntent,
  profitTakeFactsRecorded,
  type ErrorCode,
} from '@granivan/core';
import type {
  BrokerOrder,
  GetAccountOutput,
  GetActivitiesOutput,
  GetCompletedOrdersOutput,
  GetExecutionsOutput,
  GetOpenOrdersOutput,
  GetPositionsOutput,
  OrderRequest,
} from '@granivan/core/schemas/broker-contract.ts';
import { ReconciledStateBody } from '@granivan/core/schemas/snapshot.ts';
import {
  ExecutorRepository,
  ExitIntentRepository,
  ReconciledStateRepository,
  ReconcilerRepository,
  TradingTriggerRepository,
  type AccountId,
  type FindingKind,
  type JournalRow,
  type JournalState,
  type Tx,
} from '@granivan/db';
import type { z } from 'zod';
import {
  activityEffect,
  attribute,
  averagePrice,
  keyOf,
  netByContract,
  positionDiffs,
  standingExecutions,
  type ExecForm,
  type ExplainedEffect,
  type JournalOrderView,
  type StructureView,
} from './contract-net.ts';
import type { ExecutorDeps, SenderState } from './deps.ts';
import { Refusal } from './deps.ts';
import { readState } from './entry.ts';
import { exitOne, type ExitOutcome } from './exit.ts';
import { WORKING_STATES, settle, stateOfBrokerStatus } from './journal.ts';
import type { OrderSession } from './order-service.ts';
import { moveToBrokerState } from './send.ts';
import type { PassSession } from './session.ts';

/** How far back the completed orders and the activities are read (AL-16: activities post a day late on paper). */
export const RECONCILE_LOOKBACK_S = 7 * 24 * 3600;
/** §5.5: a reconciliation break, an untracked order included. */
export const BREAK_TRIGGER_CODE = 'RECONCILIATION_BREAK';
/** §5.5: an assignment, exercise, expiry activity, auto-liquidation or administrative order. */
export const BROKER_EVENT_TRIGGER_CODE = 'BROKER_EVENT';

const TYPED_ACTIVITIES: ReadonlySet<string> = new Set(['ASSIGNMENT', 'EXERCISE', 'EXPIRY']);
const ENTRY_DONE: ReadonlySet<JournalState> = new Set(['FILLED', 'CANCELLED', 'EXPIRED']);
/** A row the journal says was never at the broker, or ended there unfilled: an execution of it contradicts the journal. */
const NEVER_FILLED: ReadonlySet<JournalState> = new Set(['NEVER_SENT', 'RECONCILED_ABSENT', 'REJECTED']);

export type ReconcileReason = 'RESTART' | 'CONNECT' | 'TIMER';

export interface FindingNote {
  readonly kind: FindingKind;
  readonly subject: string;
  readonly created: boolean;
}

export interface ReconcileOutcome {
  /** False when it stopped before comparing (a broker read failed, the reads were torn, the journal failed). */
  readonly ran: boolean;
  readonly outcome: 'MATCHED' | 'BREAK' | null;
  readonly detail: string;
  readonly findings: readonly FindingNote[];
  readonly structures: readonly StructureView[];
  readonly repairs: readonly ExitOutcome[];
}

type BrokerOrderForm = z.infer<typeof BrokerOrder>;
type OrderForm = z.infer<typeof OrderRequest>;

interface BrokerReads {
  readonly broker: 'alpaca' | 'ibkr';
  readonly asOf: Instant;
  readonly positions: z.infer<typeof GetPositionsOutput>;
  readonly orders: readonly BrokerOrderForm[];
  readonly openIds: ReadonlySet<string>;
  readonly executions: readonly ExecForm[];
  readonly activities: z.infer<typeof GetActivitiesOutput>['activities'] | null;
  readonly account: z.infer<typeof GetAccountOutput>;
}

const notRun = (detail: string): ReconcileOutcome => ({ ran: false, outcome: null, detail, findings: [], structures: [], repairs: [] });

/** ADOPT_POSITION (G10): refused until Step 1g builds the signed command. No code path adopts a position. */
export function adoptPosition(): never {
  throw new GranivanError('ADOPT_POSITION_UNAVAILABLE', 'ADOPT_POSITION is an owner-signed command that Step 1g builds; until then an unexplained position stays FROZEN');
}

async function readBroker(s: OrderSession): Promise<BrokerReads | string> {
  const first = await s.call<z.infer<typeof GetPositionsOutput>>('get_positions', {});
  if (!first.ok) return `get_positions answered ${first.code}`;
  const asOf = Instant.parse(first.value.as_of);
  const since = asOf.plusMicros(-BigInt(RECONCILE_LOOKBACK_S) * 1_000_000n).toString();
  const open = await s.call<z.infer<typeof GetOpenOrdersOutput>>('get_open_orders', {});
  if (!open.ok) return `get_open_orders answered ${open.code}`;
  const done = await s.call<z.infer<typeof GetCompletedOrdersOutput>>('get_completed_orders', { since });
  if (!done.ok) return `get_completed_orders answered ${done.code}`;
  const execs = await s.call<z.infer<typeof GetExecutionsOutput>>('get_executions', { cursor: null });
  if (!execs.ok) return `get_executions answered ${execs.code}`;
  let activities: BrokerReads['activities'] = null;
  if (s.lists('get_activities')) {
    const a = await s.call<z.infer<typeof GetActivitiesOutput>>('get_activities', { since });
    if (!a.ok) return `get_activities answered ${a.code}`;
    activities = a.value.activities;
  }
  const account = await s.call<z.infer<typeof GetAccountOutput>>('get_account', {});
  if (!account.ok) return `get_account answered ${account.code}`;
  const again = await s.call<z.infer<typeof GetPositionsOutput>>('get_positions', {});
  if (!again.ok) return `get_positions answered ${again.code}`;
  if (canonicalJsonText(again.value.positions) !== canonicalJsonText(first.value.positions)) return 'TORN';
  const orders = new Map<string, BrokerOrderForm>();
  for (const o of [...open.value.orders, ...done.value.orders]) if (!orders.has(o.broker_order_id)) orders.set(o.broker_order_id, o);
  return {
    broker: first.value.broker,
    asOf: Instant.parse(execs.value.as_of),
    positions: first.value,
    orders: [...orders.values()],
    openIds: new Set(open.value.orders.map((o) => o.broker_order_id)),
    executions: execs.value.executions,
    activities,
    account: account.value,
  };
}

const viewOf = (r: JournalRow): JournalOrderView => ({
  clientOrderId: r.clientOrderId,
  structureId: r.structureId,
  intent: r.intent,
  state: r.state,
  legs: (JSON.parse(r.orderBody) as OrderForm).legs,
});

interface Held {
  readonly kind: FindingKind;
  readonly subject: string;
  readonly code: typeof BREAK_TRIGGER_CODE | typeof BROKER_EVENT_TRIGGER_CODE;
  readonly structures: readonly string[];
  readonly findingId: string;
  readonly created: boolean;
  readonly newHold: boolean;
}

interface Compared {
  readonly outcome: 'MATCHED' | 'BREAK';
  readonly findings: FindingNote[];
  readonly held: Held[];
  readonly views: StructureView[];
  readonly rows: readonly JournalRow[];
  readonly executions: readonly ExecForm[];
}

/** The comparison and every write of one run, in the caller's transaction. */
async function compare(tx: Tx, deps: ExecutorDeps, accountId: AccountId, reason: ReconcileReason, b: BrokerReads): Promise<Compared> {
  const findings: FindingNote[] = [];
  const held: Held[] = [];
  const journalFailed = (what: string) => new GranivanError('SEND_BLOCKED', what);

  // 1. Keep every execution once; read back every one kept (the journalled fills).
  for (const e of b.executions) {
    await ReconcilerRepository.recordExecution(tx, accountId, { executionId: e.execution_id, clientOrderId: e.client_order_id, body: canonicalJsonText(e) });
  }
  const kept = await ReconcilerRepository.executions(tx, accountId);
  if (kept.truncated) throw journalFailed('the kept executions are more than one read returns');
  const executions = standingExecutions(kept.rows.map((r) => JSON.parse(r.body) as ExecForm));

  // 2. The journal rows the executions and the broker's orders name, and every working row.
  const ids = [...new Set([...executions.map((e) => e.client_order_id), ...b.orders.map((o) => o.client_order_id)])];
  const named = await ReconcilerRepository.journalRowsOf(tx, accountId, ids);
  const working = await ExecutorRepository.journalInStates(tx, accountId, WORKING_STATES);
  if (working.truncated) throw journalFailed('the working journal rows are more than one read returns');
  const structureIds = [...new Set([...named, ...working.rows].map((r) => r.structureId))];
  const structRows = await ReconcilerRepository.journalOfStructures(tx, accountId, structureIds);
  if (structRows.truncated) throw journalFailed('the structures hold more journal rows than one read returns');
  const rows = structRows.rows;
  const journal = new Map(rows.map((r) => [r.clientOrderId, r]));
  for (const r of named) journal.set(r.clientOrderId, r);
  const orders = rows.map(viewOf);
  const live = new Set(working.rows.map((r) => r.structureId));

  // 3. Earlier typed events: the broker orders they explain and the activity effects.
  const earlier = await ReconcilerRepository.findings(tx, accountId, ['BROKER_EVENT']);
  if (earlier.truncated) throw journalFailed('the recorded broker events are more than one read returns');
  const explainedOrders = new Set<string>();
  const effects: ExplainedEffect[] = [];
  const recordedActivities = new Set<string>();
  for (const f of earlier.rows) {
    const body = JSON.parse(f.body) as { client_order_id?: unknown; effect?: { contract_key?: unknown; quantity?: unknown } };
    if (typeof body.client_order_id === 'string') explainedOrders.add(body.client_order_id);
    if (typeof body.effect?.contract_key === 'string' && typeof body.effect.quantity === 'string') effects.push({ contractKey: body.effect.contract_key, quantity: body.effect.quantity });
    if (f.activityId !== null && f.subject.startsWith('activity:')) recordedActivities.add(f.activityId);
  }

  // A first attribution, without explained effects: who holds what, and what is live.
  const asOf = b.asOf;
  const legSkew = deps.reconciler.legSkewMicros;
  const journalExecs = executions.filter((e) => journal.has(e.client_order_id));
  const first = attribute({ orders, executions: journalExecs, explained: [], brokerAsOf: asOf, legSkewMicros: legSkew });
  for (const v of first) if (v.status !== 'CLOSED') live.add(v.structureId);
  const legKeys = new Map(first.map((v) => [v.structureId, v.contractKeys]));
  const holders = (keys: readonly string[]): string[] => [...live].filter((sid) => (legKeys.get(sid) ?? []).some((k) => keys.includes(k))).sort();
  const venue = (): string[] => [...live].sort();

  const record = async (kind: FindingKind, subject: string, o: { contractKey?: string | null; activityId?: string | null; explains?: string | null; structures: readonly string[]; body: Record<string, unknown> }) => {
    const r = await ReconcilerRepository.recordFinding(tx, accountId, {
      kind,
      subject,
      contractKey: o.contractKey ?? null,
      activityId: o.activityId ?? null,
      explainsFindingId: o.explains ?? null,
      structures: canonicalJsonText([...o.structures]),
      body: canonicalJsonText(o.body),
    });
    findings.push({ kind, subject, created: r.created });
    return r;
  };
  const hold = async (kind: FindingKind, subject: string, code: Held['code'], structures: readonly string[], r: { findingId: string; created: boolean }) => {
    let newHold = await TradingTriggerRepository.hold(tx, accountId, { code, scope: 'ACCOUNT', structureId: null, once: true });
    for (const sid of structures) newHold = (await TradingTriggerRepository.hold(tx, accountId, { code, scope: 'STRUCTURE', structureId: sid, once: true })) || newHold;
    held.push({ kind, subject, code, structures, findingId: r.findingId, created: r.created, newHold });
  };

  // 4. Orders no journal row names: a broker's own order is a typed event, any other a break (7a).
  for (const o of b.orders) {
    if (journal.has(o.client_order_id)) continue;
    const keys = o.legs.map((l) => keyOf(l.contract));
    const touched = holders(keys);
    const body = { client_order_id: o.client_order_id, broker_order_id: o.broker_order_id, status: o.status, source: o.source, source_raw: o.source_raw, legs: o.legs };
    if (o.source !== 'CLIENT') {
      explainedOrders.add(o.client_order_id);
      const type = o.source === 'BROKER_LIQUIDATION' ? 'AUTO_LIQUIDATION' : 'ADMIN_ORDER';
      const r = await record('BROKER_EVENT', `order:${o.broker_order_id}`, { activityId: o.broker_order_id, structures: touched, body: { type, ...body } });
      if (r.created) await hold('BROKER_EVENT', `order:${o.broker_order_id}`, BROKER_EVENT_TRIGGER_CODE, touched, r);
      continue;
    }
    const r = await record('UNTRACKED_ORDER', `order:${o.broker_order_id}`, { structures: touched, body });
    // Never cancelled and never adopted; held again while it works at the broker.
    if (r.created || b.openIds.has(o.broker_order_id)) await hold('UNTRACKED_ORDER', `order:${o.broker_order_id}`, BREAK_TRIGGER_CODE, touched, r);
  }

  // 5. Typed activities: recorded once with their activity id and effect; each explains a held break.
  const expectedBefore = () => netByContract(executions, (e) => journal.has(e.client_order_id) || explainedOrders.has(e.client_order_id), effects);
  for (const a of b.activities ?? []) {
    if (!TYPED_ACTIVITIES.has(a.type) || recordedActivities.has(a.activity_id)) continue;
    const key = keyOf(a.contract);
    const effect = activityEffect(expectedBefore().get(key) ?? Dec.ZERO, a.quantity);
    effects.push({ contractKey: key, quantity: effect.toString() });
    recordedActivities.add(a.activity_id);
    const touched = holders([key]);
    const r = await record('BROKER_EVENT', `activity:${a.activity_id}`, {
      contractKey: key,
      activityId: a.activity_id,
      structures: touched,
      body: { type: a.type, type_raw: a.type_raw, contract: a.contract, quantity: a.quantity, at: a.at, effect: { contract_key: key, quantity: effect.toString() } },
    });
    if (r.created) await hold('BROKER_EVENT', `activity:${a.activity_id}`, BROKER_EVENT_TRIGGER_CODE, touched, r);
    // The explanation of a position break held on this contract; it lifts nothing (§5.5).
    const breaks = await ReconcilerRepository.findings(tx, accountId, ['POSITION_BREAK', 'EXPLANATION']);
    const explained = new Set(breaks.rows.filter((f) => f.kind === 'EXPLANATION').map((f) => f.explainsFindingId));
    for (const br of breaks.rows.filter((f) => f.kind === 'POSITION_BREAK' && f.contractKey === key && !explained.has(f.findingId))) {
      await record('EXPLANATION', `${a.activity_id}:${br.findingId}`, {
        contractKey: key,
        activityId: a.activity_id,
        explains: br.findingId,
        structures: JSON.parse(br.structures) as string[],
        body: { activity_type: a.type, activity_id: a.activity_id, explains: br.subject, lifted: false },
      });
    }
  }

  // 6. Contract-net, then attribution with the explained changes given to their one holder.
  const expected = netByContract(executions, (e) => journal.has(e.client_order_id) || explainedOrders.has(e.client_order_id), effects);
  const diffs = positionDiffs(b.positions.positions, expected);
  const explainedNet = netByContract(executions, (e) => explainedOrders.has(e.client_order_id) && !journal.has(e.client_order_id), effects);
  const attributed: (ExplainedEffect & { structureId: string })[] = [];
  const breaks: { kind: FindingKind; subject: string; structures: string[]; contractKey: string | null; body: Record<string, unknown> }[] = [];
  for (const [key, q] of explainedNet) {
    if (q.isZero()) continue;
    const who = first.filter((v) => v.status !== 'CLOSED' && v.contractKeys.includes(key)).map((v) => v.structureId);
    const one = who[0];
    if (who.length === 1 && one !== undefined) attributed.push({ contractKey: key, quantity: q.toString(), structureId: one });
    else breaks.push({ kind: 'ATTRIBUTION_FAILED', subject: `effect:${key}|${q.toString()}`, structures: who.length > 0 ? who : venue(), contractKey: key, body: { detail: 'a broker event changed a contract that no one structure holds', quantity: q.toString() } });
  }
  const attributedViews = attribute({ orders, executions: journalExecs, explained: attributed, brokerAsOf: asOf, legSkewMicros: legSkew });

  for (const d of diffs) {
    const touched = holders([d.contractKey]);
    breaks.push({
      kind: 'POSITION_BREAK',
      subject: `${d.contractKey}|broker=${d.broker.toString()}|expected=${d.expected.toString()}`,
      structures: touched.length > 0 ? touched : venue(),
      contractKey: d.contractKey,
      body: { contract: d.contract, broker: d.broker.toString(), expected: d.expected.toString(), attribution: touched.length > 0 ? 'STRUCTURES' : 'FAILED_VENUE_FROZEN' },
    });
  }
  for (const v of attributedViews) {
    if (v.status === 'LEG_SKEW') breaks.push({ kind: 'LEG_SKEW', subject: `${v.structureId}|since=${v.unevenSince ?? ''}`, structures: [v.structureId], contractKey: null, body: { detail: v.detail, since: v.unevenSince } });
    if (v.status === 'ATTRIBUTION_FAILED') breaks.push({ kind: 'ATTRIBUTION_FAILED', subject: `${v.structureId}|${v.detail ?? ''}`, structures: venue(), contractKey: null, body: { structure_id: v.structureId, detail: v.detail } });
  }
  for (const e of executions) {
    const row = journal.get(e.client_order_id);
    if (row !== undefined && NEVER_FILLED.has(row.state)) {
      breaks.push({ kind: 'JOURNAL_CONTRADICTED', subject: `${e.client_order_id}|${e.execution_id}`, structures: [row.structureId], contractKey: null, body: { client_order_id: e.client_order_id, state: row.state, execution_id: e.execution_id } });
    }
  }
  for (const x of breaks) {
    const r = await record(x.kind, x.subject, { contractKey: x.contractKey, structures: x.structures, body: x.body });
    await hold(x.kind, x.subject, BREAK_TRIGGER_CODE, x.structures, r);
  }
  // A structure a break or an untracked order touches is not reconciled OPEN: no exit is checked against it, no repair placed.
  const touched = new Set([...breaks.flatMap((x) => x.structures), ...held.filter((h) => h.kind === 'UNTRACKED_ORDER').flatMap((h) => h.structures)]);
  const views = attributedViews.map((v) => (v.status === 'OPEN' && touched.has(v.structureId) ? { ...v, status: 'BREAK' as const, openQuantity: '0', detail: 'a reconciliation break touches the structure' } : v));

  // 7. The filled quantity and the average price beside each order (a missing figure is null).
  for (const r of rows) {
    const own = journalExecs.filter((e) => e.client_order_id === r.clientOrderId);
    const rec = b.orders.find((o) => o.client_order_id === r.clientOrderId) ?? null;
    if (own.length === 0 && rec === null) continue;
    const avg = averagePrice(viewOf(r).legs, own);
    const body = canonicalJsonText({
      broker_status: rec?.status ?? null,
      filled_quantity: rec?.filled_quantity ?? null,
      average_price: avg?.price ?? null,
      price_effect: avg?.effect ?? null,
      executions: own.length,
    });
    if ((await ReconcilerRepository.latestFill(tx, accountId, r.clientOrderId)) !== body) await ReconcilerRepository.recordFill(tx, accountId, r.clientOrderId, body);
  }

  // 8. An UNKNOWN row that exactly one broker record carries: RECONCILED_PRESENT, then its state.
  for (const r of rows.filter((x) => x.state === 'UNKNOWN')) {
    const recs = b.orders.filter((o) => o.client_order_id === r.clientOrderId);
    const one = recs[0];
    if (recs.length !== 1 || one === undefined) continue;
    const at = await deps.dbNow(tx);
    const ev = { rule: 'present', source: 'reconciler', at: at.toString(), broker_order_id: one.broker_order_id, status: one.status, filled_quantity: one.filled_quantity };
    await settle(tx, accountId, r.clientOrderId, 'UNKNOWN', 'RECONCILED_PRESENT', ev);
    const target = stateOfBrokerStatus(one.status);
    if (target !== null) await moveToBrokerState(tx, accountId, r.clientOrderId, 'RECONCILED_PRESENT', target, ev);
  }

  // 9. The run, and the records the Observer reads.
  const outcome = breaks.length > 0 || held.some((h) => h.kind === 'UNTRACKED_ORDER') ? 'BREAK' : 'MATCHED';
  await ReconcilerRepository.recordReconciliation(
    tx,
    accountId,
    reason,
    outcome,
    canonicalJsonText({
      schema_version: 1,
      broker: b.broker,
      broker_as_of: asOf.toString(),
      structures: views.map((v) => ({
        structure_id: v.structureId,
        status: v.status,
        open_legs: v.openLegs,
        open_quantity: v.openQuantity,
        uneven_since: v.unevenSince,
        detail: v.detail,
      })),
      breaks: breaks.map((x) => ({ kind: x.kind, subject: x.subject })),
      activities_read: b.activities !== null,
    }),
  );
  {
    const body = ReconciledStateBody.safeParse({
      schema_version: 1,
      broker: b.broker,
      broker_as_of: asOf.toString(),
      account: { currency: b.account.currency, cash: b.account.cash, net_liquidation: b.account.net_liquidation, options_buying_power: b.account.options_buying_power },
      positions: b.positions.positions.map((p) => ({ contract: p.contract, quantity: p.quantity, average_price: p.average_price })),
      open_orders: b.orders.filter((o) => b.openIds.has(o.broker_order_id)).map((o) => ({ client_order_id: o.client_order_id, status: o.status, quantity: o.quantity, legs: o.legs })),
    });
    if (body.success) await ReconciledStateRepository.append(tx, { stateId: randomUUID(), accountId, body: body.data });
    else deps.log.warn('reconciler.reconciled_state_skipped', { reason: 'the records do not fit the reconciled body' });
  }
  return { outcome, findings, held, views, rows, executions: journalExecs };
}

/** Records a missing profit-take with its reason (once per structure and reason), paging the first time. */
async function missing(deps: ExecutorDeps, accountId: AccountId, structureId: string, why: string, notes: FindingNote[]): Promise<void> {
  const subject = `${structureId}|${why}`;
  const r = await deps.db.transaction((tx) =>
    ReconcilerRepository.recordFinding(tx, accountId, {
      kind: 'PROFIT_TAKE_MISSING',
      subject,
      contractKey: null,
      activityId: null,
      explainsFindingId: null,
      structures: canonicalJsonText([structureId]),
      body: canonicalJsonText({ reason: why }),
    }),
  );
  notes.push({ kind: 'PROFIT_TAKE_MISSING', subject, created: r.created });
  if (r.created) deps.log.page('reconciler.profit_take_missing', 'PROFIT_TAKE_MISSING', { reason: why.slice(0, 64) });
}

/** Item 7 (G38): every OPEN structure has one working exit or a recorded reason. */
async function repair(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, c: Compared, notes: FindingNote[]): Promise<ExitOutcome[]> {
  const out: ExitOutcome[] = [];
  const open = c.views.filter((v) => v.status === 'OPEN');
  if (open.length === 0) return out;
  const ts = await readState(deps, state, accountId);
  const live = await deps.db.transaction((tx) => ExitIntentRepository.live(tx, accountId));
  const coding = new Set(live.rows.map((r) => r.structureId));
  for (const v of open) {
    const mine = c.rows.filter((r) => r.structureId === v.structureId);
    const entry = mine.find((r) => r.intent === 'ENTRY');
    if (entry === undefined) continue;
    if (mine.some((r) => r.intent === 'EXIT' && WORKING_STATES.includes(r.state))) continue;
    // Step 1g2: a structure a code exit is closing gets no profit-take beside it (G38): the
    // code exit cancelled it, or will send its own order once a cancel is confirmed.
    if (coding.has(v.structureId)) {
      await missing(deps, accountId, v.structureId, 'CODE_EXIT_LIVE', notes);
      continue;
    }
    const why = await (async (): Promise<string | ExitOutcome> => {
      if (!ENTRY_DONE.has(entry.state)) return 'ENTRY_STILL_WORKING';
      if (ts.state === 'HALTED') return 'HALTED';
      if (ts.frozen.includes(v.structureId)) return 'STRUCTURE_FROZEN';
      if (mine.some((r) => r.intent === 'EXIT' && r.origin === 'reconciler' && r.state !== 'NEVER_SENT')) return 'REPAIR_SPENT';
      if (!profitTakeFactsRecorded(deps.reconciler.profitTakeFacts)) return 'PROFIT_TAKE_FACTS_MISSING';
      const avg = averagePrice(viewOf(entry).legs, c.executions.filter((e) => e.client_order_id === entry.clientOrderId));
      if (avg === null) return 'ENTRY_PRICE_MISSING';
      let parameters;
      try {
        parameters = await deps.reconciler.profitTakeParameters();
      } catch {
        return 'PARAMETERS_UNREADABLE';
      }
      let intent;
      try {
        intent = profitTakeExitIntent({
          binding: deps.binding,
          accountAlias: deps.accountAlias,
          structureId: v.structureId,
          entryLegs: viewOf(entry).legs,
          entryPriceEffect: avg.effect,
          entryAveragePrice: avg.price,
          openQuantity: v.openQuantity,
          parameters,
          reason: 'RECONCILER_REPAIR',
          origin: 'reconciler',
        });
      } catch {
        return 'ENTRY_NOT_A_CREDIT';
      }
      return exitOne(deps, state, session, accountId, intent);
    })();
    if (typeof why === 'string') {
      await missing(deps, accountId, v.structureId, why, notes);
      continue;
    }
    out.push(why);
    if (why.kind !== 'SENT') await missing(deps, accountId, v.structureId, `REFUSED_${why.code}`, notes);
  }
  return out;
}

/** One run of the Reconciler on the pass's session. */
export async function reconcile(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, reason: ReconcileReason): Promise<ReconcileOutcome> {
  let s: OrderSession;
  try {
    s = await session.get();
  } catch (err) {
    deps.log.page('reconciler.broker_unread', 'BROKER_READ_FAILED', { reason, code: err instanceof Refusal ? err.code : 'BROKER_READ_FAILED' });
    return notRun('the order service did not connect');
  }
  const b = await readBroker(s);
  if (typeof b === 'string') {
    if (b === 'TORN') {
      deps.log.info('reconciler.torn_read', { reason });
      return notRun('the positions changed between two reads');
    }
    deps.log.page('reconciler.broker_unread', 'BROKER_READ_FAILED', { reason });
    return notRun(b);
  }
  let c: Compared;
  try {
    c = await deps.db.transaction((tx) => compare(tx, deps, accountId, reason, b));
  } catch (err) {
    const code: ErrorCode | null = codeOf(err);
    if (code === 'JOURNAL_STATE_CONFLICT') throw err;
    state.sendBlocked = true;
    deps.log.page('executor.send_blocked', 'SEND_BLOCKED', { reason: 'the reconciler could not read or write the journal' });
    return notRun(`the journal could not be read or written (${code ?? 'JOURNAL_NOT_WRITTEN'})`);
  }
  for (const h of c.held) {
    if (h.created || h.newHold) deps.log.page('reconciler.trigger', h.code, { kind: h.kind, structures: h.structures.length, finding: h.findingId });
  }
  deps.log.info('reconciler.run', { reason, outcome: c.outcome, structures: c.views.length });
  const notes = [...c.findings];
  let repairs: ExitOutcome[] = [];
  try {
    repairs = await repair(deps, state, session, accountId, c, notes);
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
  }
  return { ran: true, outcome: c.outcome, detail: c.outcome, findings: notes, structures: c.views, repairs };
}
