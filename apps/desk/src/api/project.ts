// Rows of the desk views to /api/v1 shapes (Step 1h items 2 and 3; §9.5; G1). A figure
// leaves as a display value: a present value with its as-of time, or a missing value with
// its reason, never a zero. An order form or a structure that is out of shape fails the
// read (DESK_READ_FAILED), never a guessed figure.
import type { DeskCycleRow, DeskJournalEventRow, DeskOrderRow, DeskPositionRow, DeskTriggerRow } from '@granivan/db';
import type { Leg, Order, PositionsResponse, PriceFigure, QuantityFigure } from '../contract.ts';
import { DeskApiError } from './errors.ts';

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Json, k: string): string => {
  const v = o[k];
  if (typeof v !== 'string') throw new DeskApiError('DESK_READ_FAILED', 'a stored record is out of shape');
  return v;
};

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DeskApiError('DESK_READ_FAILED', 'a stored record is not JSON');
  }
}

interface TickRef {
  readonly name: string;
  readonly effective_from: string;
}

const tickOf = (contract: Json): TickRef => {
  const t = contract['tick_table'];
  if (!isObj(t)) throw new DeskApiError('DESK_READ_FAILED', 'a stored contract names no tick table');
  return { name: str(t, 'name'), effective_from: str(t, 'effective_from') };
};

export function priceFigure(price: unknown, tick: TickRef, asOf: string | null): PriceFigure {
  if (!isObj(price) || price['currency'] !== 'USD' || typeof price['price'] !== 'string') {
    return { kind: 'price', instrument: { currency: 'USD', tick_table: tick }, value: { state: 'missing', reason: 'PRICE_UNREADABLE' } };
  }
  return { kind: 'price', instrument: { currency: 'USD', tick_table: tick }, value: { state: 'present', value: { currency: 'USD', price: price['price'] }, as_of: asOf } };
}

export function quantityFigure(q: unknown, asOf: string | null, missingReason: string): QuantityFigure {
  if (typeof q !== 'string') return { kind: 'quantity', instrument: null, value: { state: 'missing', reason: missingReason } };
  return { kind: 'quantity', instrument: null, value: { state: 'present', value: q, as_of: asOf } };
}

function legOf(raw: unknown): { leg: Leg; tick: TickRef } {
  if (!isObj(raw) || !isObj(raw['contract'])) throw new DeskApiError('DESK_READ_FAILED', 'a stored leg is out of shape');
  const c = raw['contract'];
  const ratio = raw['ratio'];
  if (typeof ratio !== 'number' || !Number.isSafeInteger(ratio) || ratio < 1) throw new DeskApiError('DESK_READ_FAILED', 'a stored leg has no whole ratio');
  const tick = tickOf(c);
  const leg = {
    underlying: str(c, 'underlying'),
    root: str(c, 'root'),
    expiry: str(c, 'expiry'),
    right: str(c, 'right'),
    strike: priceFigure(c['strike'], tick, null),
    style: str(c, 'style'),
    settlement: str(c, 'settlement'),
    side: str(raw, 'side'),
    ratio: String(ratio),
  } as Leg;
  return { leg, tick };
}

export function orderOf(r: DeskOrderRow): Order {
  const form = parse(r.orderForm);
  if (!isObj(form) || !Array.isArray(form['legs']) || form['legs'].length === 0) throw new DeskApiError('DESK_READ_FAILED', 'a stored order form is out of shape');
  const legs = form['legs'].map(legOf);
  const tick = (legs[0] as { tick: TickRef }).tick;
  const effect = form['price_effect'];
  const tif = form['time_in_force'];
  return {
    client_order_id: r.clientOrderId,
    venue: r.venue,
    intent: r.intent,
    structure_id: r.structureId,
    origin: r.origin,
    state: r.state,
    reserved_at: r.reservedAt,
    send_attempted_at: r.sendAttemptedAt,
    updated_at: r.updatedAt,
    legs: legs.map((l) => l.leg),
    quantity: quantityFigure(form['quantity'], null, 'QUANTITY_UNREADABLE'),
    net_limit: priceFigure(form['net_limit'], tick, null),
    price_effect: effect === 'CREDIT' || effect === 'DEBIT' ? effect : null,
    time_in_force: tif === 'DAY' || tif === 'GTC' ? tif : null,
  };
}

export function cycleOf(r: DeskCycleRow) {
  return {
    chain_id: r.chainId,
    seq: r.seq,
    written_at: r.writtenAt,
    cycle_id: r.cycleId,
    admitted_at: r.admittedAt,
    outcome: r.outcome,
    refusal: r.refusalCode === null ? null : { code: r.refusalCode, stage: r.refusalStage ?? '' },
    origin: r.origin,
    plumbing_only: r.plumbingOnly,
    proposal_seq: r.proposalSeq,
  };
}

export function journalEventOf(r: DeskJournalEventRow) {
  return { event_id: r.eventId, client_order_id: r.clientOrderId, kind: r.kind, from_state: r.fromState, to_state: r.toState, recorded_at: r.recordedAt };
}

export function triggerOf(r: DeskTriggerRow) {
  return { trigger_id: r.triggerId, code: r.code, scope: r.scope, structure_id: r.structureId, held_at: r.heldAt, held_by: r.heldBy };
}

/** The Reconciler's structures: an open quantity as of the run, a structure not OPEN without one. */
export function reconciliationOf(r: DeskPositionRow): NonNullable<PositionsResponse['reconciliation']> {
  const structures = parse(r.structures);
  if (!Array.isArray(structures)) throw new DeskApiError('DESK_READ_FAILED', 'stored structures are out of shape');
  return {
    reconciliation_id: r.reconciliationId,
    reason: r.reason,
    outcome: r.outcome,
    reconciled_at: r.reconciledAt,
    structures: structures.map((s: unknown) => {
      if (!isObj(s)) throw new DeskApiError('DESK_READ_FAILED', 'a stored structure is out of shape');
      const open = s['status'] === 'OPEN';
      const legs = Array.isArray(s['open_legs']) ? s['open_legs'].map((l) => legOf(l).leg) : [];
      const uneven = s['uneven_since'];
      const detail = s['detail'];
      return {
        structure_id: str(s, 'structure_id'),
        status: str(s, 'status'),
        open_quantity: open ? quantityFigure(s['open_quantity'], r.reconciledAt, 'NOT_RECONCILED') : quantityFigure(null, null, 'NOT_RECONCILED'),
        legs,
        uneven_since: typeof uneven === 'string' ? uneven : null,
        detail: typeof detail === 'string' ? detail : null,
      };
    }),
  };
}
