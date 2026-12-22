// The Reconciler's arithmetic (Step 1e2 items 2, 3, 6; §6.4.6; G1, G5, G8), pure: no database,
// no broker. reconciler.ts feeds it what it read and writes what it answers.
//
// - Contract-net first: the broker's net position per contract against the sum of the
//   journalled fills (every kept execution of an order the journal names), plus the changes a
//   typed broker event explains (a broker-sourced order's executions, an activity's effect).
//   A contract whose two sums differ is a break. A contract is keyed by its full identity
//   without its broker ids (venue-quote.ts contractIdentity), so two brokers' ids of one
//   contract are one contract.
// - Then attribution to structures: a structure is its entry and its exits (the journal's
//   structure_id); its holding per leg is the sum of its own orders' executions. Two
//   structures may hold one contract: each holds what its own fills say, so a shared
//   contract is no break. A structure whose legs hold whole, equal combinations is OPEN (or
//   CLOSED at zero); one whose legs differ is IN_FLIGHT while the skew is younger than
//   `leg_skew_s` (measured on the broker's clock, from the execution that made it uneven),
//   then LEG_SKEW, a break (a holding against the entry's side is uneven too). An execution
//   on a contract that is not one of the entry's legs fails attribution.
// - An execution that a later one corrects (`corrects_execution_id`) is replaced by it.
// - The average price of an order is computed from its own executions only when every leg's
//   filled quantity is the same whole number of combinations; otherwise it is missing (null),
//   never 0.
import { Dec, Instant } from '@granivan/core';
import type { ContractIdForm, Execution, Leg, Position } from '@granivan/core/schemas/broker-contract.ts';
import type { JournalState } from '@granivan/db';
import type { z } from 'zod';
import { contractIdentity } from './venue-quote.ts';

export type ExecForm = z.infer<typeof Execution>;
type LegForm = z.infer<typeof Leg>;
type PositionForm = z.infer<typeof Position>;
type ContractForm = z.infer<typeof ContractIdForm>;

/** A contract's key: its identity without broker ids. */
export const keyOf = (contract: object): string => contractIdentity(contract);

const ZERO = Dec.ZERO;

/** The executions that stand: one a later execution corrects is dropped for its correction. */
export function standingExecutions(execs: readonly ExecForm[]): ExecForm[] {
  const corrected = new Set(execs.map((e) => e.corrects_execution_id).filter((x): x is string => x !== null));
  return execs.filter((e) => !corrected.has(e.execution_id));
}

/** An execution as a signed quantity: BUY adds, SELL takes away. */
export function signedQuantity(e: Pick<ExecForm, 'side' | 'quantity'>): Dec {
  const q = Dec.parse(e.quantity);
  return e.side === 'BUY' ? q : q.negated();
}

/** A signed change a typed broker event explains on one contract (an activity's effect). */
export interface ExplainedEffect {
  readonly contractKey: string;
  /** A signed decimal string. */
  readonly quantity: string;
}

/** The net quantity per contract key of the executions `counted` keeps, plus the explained effects. */
export function netByContract(execs: readonly ExecForm[], counted: (e: ExecForm) => boolean, effects: readonly ExplainedEffect[]): Map<string, Dec> {
  const out = new Map<string, Dec>();
  const add = (k: string, q: Dec) => out.set(k, (out.get(k) ?? ZERO).plus(q));
  for (const e of execs) if (counted(e)) add(keyOf(e.contract), signedQuantity(e));
  for (const f of effects) add(f.contractKey, Dec.parse(f.quantity));
  return out;
}

/**
 * The effect of an assignment, exercise or expiry of `quantity` contracts on a contract whose
 * expected net is `net`: toward zero by the activity's quantity, never past it. Zero when the
 * journal expects no position there (the activity then explains nothing).
 */
export function activityEffect(net: Dec, quantity: string): Dec {
  const q = Dec.parse(quantity).abs();
  if (net.isZero()) return ZERO;
  const toward = q.compare(net.abs()) > 0 ? net.abs() : q;
  return net.sign() < 0 ? toward : toward.negated();
}

export interface PositionDiff {
  readonly contractKey: string;
  readonly contract: ContractForm | null;
  readonly broker: Dec;
  readonly expected: Dec;
}

/** Every contract whose broker net differs from the expected net (a zero row is no row). */
export function positionDiffs(broker: readonly PositionForm[], expected: ReadonlyMap<string, Dec>): PositionDiff[] {
  const held = new Map<string, { contract: ContractForm; q: Dec }>();
  for (const p of broker) {
    const k = keyOf(p.contract);
    const prev = held.get(k);
    held.set(k, { contract: p.contract, q: (prev?.q ?? ZERO).plus(Dec.parse(p.quantity)) });
  }
  const keys = [...new Set([...held.keys(), ...expected.keys()])].sort();
  const out: PositionDiff[] = [];
  for (const k of keys) {
    const b = held.get(k)?.q ?? ZERO;
    const x = expected.get(k) ?? ZERO;
    if (b.compare(x) !== 0) out.push({ contractKey: k, contract: held.get(k)?.contract ?? null, broker: b, expected: x });
  }
  return out;
}

/** One journal order as the arithmetic reads it. */
export interface JournalOrderView {
  readonly clientOrderId: string;
  readonly structureId: string;
  readonly intent: 'ENTRY' | 'EXIT';
  readonly state: JournalState;
  readonly legs: readonly LegForm[];
}

/** BREAK is the Reconciler's own (reconciler.ts): a structure a break or an untracked order touches is not reconciled OPEN. */
export type StructureStatus = 'OPEN' | 'CLOSED' | 'IN_FLIGHT' | 'LEG_SKEW' | 'UNEVEN_AFTER_EVENT' | 'ATTRIBUTION_FAILED' | 'BREAK';

export interface StructureView {
  readonly structureId: string;
  readonly status: StructureStatus;
  /** The entry's legs, each with the side it is held on and its ratio. */
  readonly openLegs: readonly { readonly contract: LegForm['contract']; readonly side: 'BUY' | 'SELL'; readonly ratio: number }[];
  /** Whole combinations held (OPEN), "0" otherwise. */
  readonly openQuantity: string;
  readonly contractKeys: readonly string[];
  /** IN_FLIGHT and LEG_SKEW: when its legs went uneven, on the broker's clock. */
  readonly unevenSince: string | null;
  readonly detail: string | null;
}

const at = (e: ExecForm): Instant => Instant.parse(e.at);
const byTime = (a: ExecForm, b: ExecForm): number => {
  const c = at(a).compare(at(b));
  return c !== 0 ? c : a.execution_id < b.execution_id ? -1 : a.execution_id > b.execution_id ? 1 : 0;
};

/** Whole equal combinations per leg, or null when the legs are uneven or against their side. */
function combos(legs: readonly LegForm[], holding: readonly Dec[]): Dec | null {
  let first: Dec | null = null;
  for (const [i, l] of legs.entries()) {
    const h = holding[i] ?? ZERO;
    const onSide = l.side === 'BUY' ? h : h.negated();
    const c = onSide.dividedBy(Dec.fromInteger(BigInt(l.ratio)), 8, 'HALF_EVEN');
    if (!c.isInteger() || c.sign() < 0) return null;
    if (first === null) first = c;
    else if (first.compare(c) !== 0) return null;
  }
  return first;
}

export interface AttributionInput {
  readonly orders: readonly JournalOrderView[];
  /** The standing executions of journal orders. */
  readonly executions: readonly ExecForm[];
  /** Explained effects per contract key that the caller attributes to one structure each. */
  readonly explained: readonly (ExplainedEffect & { readonly structureId: string })[];
  readonly brokerAsOf: Instant;
  readonly legSkewMicros: bigint;
}

/** Every structure that has an entry among `orders`, attributed. */
export function attribute(i: AttributionInput): StructureView[] {
  const byId = new Map(i.orders.map((o) => [o.clientOrderId, o]));
  const structures = [...new Set(i.orders.map((o) => o.structureId))].sort();
  const out: StructureView[] = [];
  for (const sid of structures) {
    const entry = i.orders.find((o) => o.structureId === sid && o.intent === 'ENTRY');
    if (entry === undefined) continue;
    const legs = entry.legs;
    const keys = legs.map((l) => keyOf(l.contract));
    const view = (status: StructureStatus, extra: Partial<StructureView> = {}): StructureView => ({
      structureId: sid,
      status,
      openLegs: legs.map((l) => ({ contract: l.contract, side: l.side, ratio: l.ratio })),
      openQuantity: '0',
      contractKeys: keys,
      unevenSince: null,
      detail: null,
      ...extra,
    });
    const own = i.executions.filter((e) => byId.get(e.client_order_id)?.structureId === sid).sort(byTime);
    if (own.some((e) => !keys.includes(keyOf(e.contract)))) {
      out.push(view('ATTRIBUTION_FAILED', { detail: 'an execution of the structure is on a contract that is not one of its legs' }));
      continue;
    }
    const holding = legs.map(() => ZERO);
    let unevenSince: Instant | null = null;
    for (const e of own) {
      const idx = keys.indexOf(keyOf(e.contract));
      holding[idx] = (holding[idx] ?? ZERO).plus(signedQuantity(e));
      if (combos(legs, holding) === null) unevenSince ??= at(e);
      else unevenSince = null;
    }
    if (unevenSince !== null) {
      const age = i.brokerAsOf.microsSince(unevenSince);
      const status: StructureStatus = age < i.legSkewMicros ? 'IN_FLIGHT' : 'LEG_SKEW';
      out.push(view(status, { unevenSince: unevenSince.toString(), detail: `the legs have filled apart for ${String(age / 1_000_000n)} s` }));
      continue;
    }
    for (const f of i.explained.filter((x) => x.structureId === sid)) {
      const idx = keys.indexOf(f.contractKey);
      if (idx >= 0) holding[idx] = (holding[idx] ?? ZERO).plus(Dec.parse(f.quantity));
    }
    const c = combos(legs, holding);
    if (c === null) {
      out.push(view(i.explained.some((x) => x.structureId === sid) ? 'UNEVEN_AFTER_EVENT' : 'ATTRIBUTION_FAILED', { detail: 'the legs do not hold whole, equal combinations on their sides' }));
      continue;
    }
    out.push(c.isZero() ? view('CLOSED') : view('OPEN', { openQuantity: c.toString() }));
  }
  return out;
}

/**
 * An order's average net price per combination from its own standing executions, in credit
 * terms (SELL legs add, BUY legs take away), as a non-negative price and its effect; null when
 * a leg has no execution, the legs hold different numbers of combinations, or none is filled.
 */
export function averagePrice(legs: readonly LegForm[], execs: readonly ExecForm[]): { readonly price: { currency: string; price: string }; readonly effect: 'CREDIT' | 'DEBIT'; readonly combinations: string } | null {
  if (legs.length === 0) return null;
  const keys = legs.map((l) => keyOf(l.contract));
  const qty = legs.map(() => ZERO);
  let value = ZERO;
  let currency: string | null = null;
  for (const e of execs) {
    const idx = keys.indexOf(keyOf(e.contract));
    if (idx < 0) return null;
    if (currency !== null && currency !== e.price.currency) return null;
    currency = e.price.currency;
    const q = Dec.parse(e.quantity);
    qty[idx] = (qty[idx] ?? ZERO).plus(q);
    const v = Dec.parse(e.price.price).times(q);
    value = e.side === 'SELL' ? value.plus(v) : value.minus(v);
  }
  let n: Dec | null = null;
  for (const [i, l] of legs.entries()) {
    const c = (qty[i] ?? ZERO).dividedBy(Dec.fromInteger(BigInt(l.ratio)), 8, 'HALF_EVEN');
    if (!c.isInteger() || c.sign() <= 0) return null;
    if (n === null) n = c;
    else if (n.compare(c) !== 0) return null;
  }
  if (n === null || currency === null) return null;
  const per = value.dividedBy(n, 6, 'HALF_EVEN');
  return { price: { currency, price: per.abs().toString() }, effect: per.sign() < 0 ? 'DEBIT' : 'CREDIT', combinations: n.toString() };
}
