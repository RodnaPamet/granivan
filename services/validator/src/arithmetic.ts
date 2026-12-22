// The Validator's own structure arithmetic (Step 1d item 2; G1, G2, G14, G15). Nothing here
// is imported from the proposer: the worker's spread-risk helpers and the Analyzer's service
// are the proposer's side, and this file recomputes from the legs alone (the cross-language
// property test in services/validator/tests holds the two equal on generated legs).
//
// The maximum loss of a combination is read from its payoff at expiry. For signed leg
// quantities qᵢ (BUY +, SELL −; ratio × quantity), each leg's multiplier and the net premium
// (a credit received is +, a debit paid is −; per share × multiplier × quantity):
//
//   P&L(S) = Σ qᵢ · intrinsicᵢ(S) · multiplierᵢ + premium
//
// is piecewise linear in S with its corners at the strikes, so its minimum over S ≥ 0 is at
// S = 0, at a strike, or unbounded beyond the highest strike when the calls' net quantity is
// negative (an uncovered short call). Every product goes through notional(), the one way from
// a price to money (G2), so the multiplier comes from each leg's ContractId. For a vertical
// this is (width − credit per share) × multiplier × quantity: width 1.00, credit 0.10,
// multiplier 100, quantity 1 gives USD 90.00 (the worked example of the prompt).
import { Dec, Money, Price, Quantity, notional, type ContractId } from '@granivan/core';

export type Usd = 'USD';
export type Side = 'BUY' | 'SELL';

export interface ArithmeticLeg {
  readonly contract: ContractId<Usd>;
  readonly side: Side;
  readonly ratio: number;
}

/** What a payoff analysis found: a maximum loss (≥ 0), or that the loss has no bound. */
export type MaxLossResult = { readonly kind: 'BOUNDED'; readonly maxLoss: Money<Usd> } | { readonly kind: 'UNBOUNDED'; readonly reason: string };

const zeroPrice = (): Price<Usd> => Price.of('USD', Dec.ZERO, 0);

/** The signed contract count of a leg: ratio × quantity, BUY positive and SELL negative. */
export function signedCount(leg: ArithmeticLeg, quantity: Quantity<'CONTRACT'>): bigint {
  const n = quantity.timesRatio(BigInt(leg.ratio));
  return leg.side === 'BUY' ? n.count : n.negated().count;
}

function intrinsic(contract: ContractId<Usd>, s: Price<Usd>): Price<Usd> {
  const v = contract.right === 'PUT' ? contract.strike.minus(s) : s.minus(contract.strike);
  return v.sign() > 0 ? v : zeroPrice();
}

/** One leg's value at S for a signed count: count × intrinsic × multiplier, through notional(). */
function legValue(contract: ContractId<Usd>, count: bigint, s: Price<Usd>): Money<Usd> {
  if (count === 0n) return Money.zero('USD');
  const m = notional(contract, Quantity.contracts(count < 0n ? -count : count), intrinsic(contract, s));
  return count < 0n ? m.negated() : m;
}

/**
 * The net premium of a combination: `netPerShare` is signed (a credit +, a debit −) and is
 * scaled by the first leg's multiplier and the quantity; every leg must share that
 * multiplier, which the caller checks (a mixed-multiplier combination is not defined risk).
 */
export function premiumOf(first: ContractId<Usd>, quantity: Quantity<'CONTRACT'>, netPerShare: Price<Usd>): Money<Usd> {
  if (netPerShare.isZero() || quantity.isZero()) return Money.zero('USD');
  const m = notional(first, quantity.abs(), netPerShare.abs());
  return netPerShare.sign() < 0 ? m.negated() : m;
}

/**
 * The maximum loss of signed positions plus a premium, at expiry. `positions` carry their
 * signed counts already (a combination's legs × quantity, or held positions as the broker
 * states them). Every leg must share one expiry: a mixed-expiry combination has no expiry
 * payoff, and is reported UNBOUNDED for the caller to refuse.
 */
export function payoffMaxLoss(positions: readonly { readonly contract: ContractId<Usd>; readonly count: bigint }[], premium: Money<Usd>): MaxLossResult {
  if (positions.length === 0) return { kind: 'BOUNDED', maxLoss: premium.sign() < 0 ? premium.negated() : Money.zero('USD') };
  const expiry = positions[0]?.contract.expiry.toString();
  if (positions.some((p) => p.contract.expiry.toString() !== expiry)) return { kind: 'UNBOUNDED', reason: 'the legs do not share one expiry' };
  let callSlope = 0n;
  for (const p of positions) if (p.contract.right === 'CALL') callSlope += p.count;
  if (callSlope < 0n) return { kind: 'UNBOUNDED', reason: 'the short calls outnumber the long calls' };
  const points: Price<Usd>[] = [zeroPrice(), ...positions.map((p) => p.contract.strike)];
  let worst: Money<Usd> | null = null;
  for (const s of points) {
    let pnl = premium;
    for (const p of positions) pnl = pnl.plus(legValue(p.contract, p.count, s));
    if (worst === null || pnl.compare(worst) < 0) worst = pnl;
  }
  const w = worst ?? Money.zero('USD');
  return { kind: 'BOUNDED', maxLoss: w.sign() < 0 ? w.negated() : Money.zero('USD') };
}

/** A combination's maximum loss at a net price per share (credit +, debit −). */
export function combinationMaxLoss(legs: readonly ArithmeticLeg[], quantity: Quantity<'CONTRACT'>, netPerShare: Price<Usd>): MaxLossResult {
  const first = legs[0];
  if (first === undefined) return { kind: 'UNBOUNDED', reason: 'no leg' };
  if (legs.some((l) => !l.contract.multiplier.equals(first.contract.multiplier))) return { kind: 'UNBOUNDED', reason: 'the legs do not share one multiplier' };
  const positions = legs.map((l) => ({ contract: l.contract, count: signedCount(l, quantity) }));
  return payoffMaxLoss(positions, premiumOf(first.contract, quantity, netPerShare));
}

/**
 * Defined risk (item 2): every short leg is covered by a long leg of the same right and
 * expiry, contract for contract, on the same underlying, root and multiplier. Returns the
 * reason it is not, or null.
 */
export function uncoveredShort(legs: readonly ArithmeticLeg[]): string | null {
  const net = new Map<string, { long: bigint; short: bigint }>();
  for (const l of legs) {
    const c = l.contract;
    const key = [c.underlying, c.root, c.right, c.expiry.toString(), c.multiplier.amount()].join('|');
    const e = net.get(key) ?? { long: 0n, short: 0n };
    if (l.side === 'BUY') e.long += BigInt(l.ratio);
    else e.short += BigInt(l.ratio);
    net.set(key, e);
  }
  for (const [key, e] of net) if (e.short > e.long) return `${key.split('|')[2] ?? ''} ${key.split('|')[3] ?? ''}: ${String(e.short)} short against ${String(e.long)} long`;
  return null;
}

/**
 * OD-14 (a), the preview slot until Step 5c2's WhatIf (OD-97): the universal-spread
 * requirement of the combined payoff, without its premium, times the house factor (IB-5;
 * rounded UP to the cent), less the net premium (a credit reduces it, a debit adds to it).
 * Never below zero; never read as zero when it cannot be computed (the caller refuses).
 */
export function requiredBuyingPower(legs: readonly ArithmeticLeg[], quantity: Quantity<'CONTRACT'>, netPerShare: Price<Usd>, houseFactor: Dec): MaxLossResult {
  const bare = combinationMaxLoss(legs, quantity, zeroPrice());
  if (bare.kind === 'UNBOUNDED') return bare;
  const first = legs[0];
  if (first === undefined) return { kind: 'UNBOUNDED', reason: 'no leg' };
  const req = bare.maxLoss.scaledBy(houseFactor, 'UP').minus(premiumOf(first.contract, quantity, netPerShare));
  return { kind: 'BOUNDED', maxLoss: req.sign() < 0 ? Money.zero('USD') : req };
}

/** A fraction of an amount, rounded DOWN to the cent: every envelope limit (closed by default). */
export function limitOf(amount: Money<Usd>, fraction: Dec): Money<Usd> {
  return amount.scaledBy(fraction, 'DOWN');
}
