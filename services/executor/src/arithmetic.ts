// The Executor's own structure arithmetic for the entry hard caps (Step 1e item 7; §6.4.4;
// G1, G2, G15). Recomputed from the legs alone: nothing here is imported from the Validator,
// the worker or py/quant, so a fault in one of them cannot pass its own number through.
//
// - Defined risk: for every (underlying, root, right, expiry, multiplier), the long ratio
//   covers the short ratio. A combination of mixed expiries or multipliers is not defined
//   risk here (v0 trades one-expiry verticals).
// - Maximum loss at a net price: the combination's value at expiry is piecewise linear in the
//   underlying S with its corners at the strikes, so its least value over S ≥ 0 is at S = 0,
//   at a strike, or (calls) beyond the highest strike, where it moves by the net call count
//   per unit of S (bounded when the shorts are covered). The loss is that least value plus
//   the premium, negated, never below zero. Every product goes through notional() (G2).
import { Dec, Money, Price, Quantity, notional, type ContractId } from '@granivan/core';

export type Usd = 'USD';

export interface CapLeg {
  readonly contract: ContractId<Usd>;
  readonly side: 'BUY' | 'SELL';
  readonly ratio: number;
}

/** The reason the legs are not defined risk, or null when they are. */
export function notDefinedRisk(legs: readonly CapLeg[]): string | null {
  const first = legs[0];
  if (first === undefined) return 'no leg';
  const groups = new Map<string, bigint>();
  for (const l of legs) {
    const c = l.contract;
    if (c.expiry.toString() !== first.contract.expiry.toString()) return 'the legs do not share one expiry';
    if (!c.multiplier.equals(first.contract.multiplier)) return 'the legs do not share one multiplier';
    if (c.underlying !== first.contract.underlying) return 'the legs do not share one underlying';
    const key = `${c.root}|${c.right}`;
    groups.set(key, (groups.get(key) ?? 0n) + (l.side === 'BUY' ? BigInt(l.ratio) : -BigInt(l.ratio)));
  }
  for (const [key, net] of groups) if (net < 0n) return `${key.split('|')[1] ?? ''}: more short than long`;
  return null;
}

const ZERO = (): Price<Usd> => Price.of('USD', Dec.ZERO, 0);

function intrinsicAt(c: ContractId<Usd>, s: Price<Usd>): Price<Usd> {
  const v = c.right === 'CALL' ? s.minus(c.strike) : c.strike.minus(s);
  return v.sign() > 0 ? v : ZERO();
}

/** The combination's value at expiry at S, for `quantity` combinations (long +, short −). */
function valueAt(legs: readonly CapLeg[], quantity: Quantity<'CONTRACT'>, s: Price<Usd>): Money<Usd> {
  let total = Money.zero('USD');
  for (const l of legs) {
    const n = quantity.timesRatio(BigInt(l.ratio));
    const v = notional(l.contract, n, intrinsicAt(l.contract, s));
    total = l.side === 'BUY' ? total.plus(v) : total.minus(v);
  }
  return total;
}

/**
 * The maximum loss of `quantity` combinations entered at `creditPerShare` (a credit +, a
 * debit −), or null when the legs are not defined risk.
 */
export function maxLossAt(legs: readonly CapLeg[], quantity: Quantity<'CONTRACT'>, creditPerShare: Price<Usd>): Money<Usd> | null {
  const first = legs[0];
  if (first === undefined || notDefinedRisk(legs) !== null) return null;
  const premiumAbs = notional(first.contract, quantity, creditPerShare.abs());
  const premium = creditPerShare.sign() < 0 ? premiumAbs.negated() : premiumAbs;
  let least: Money<Usd> | null = null;
  for (const s of [ZERO(), ...legs.map((l) => l.contract.strike)]) {
    const v = valueAt(legs, quantity, s);
    if (least === null || v.compare(least) < 0) least = v;
  }
  // Beyond the highest strike the value moves by the net call count; defined risk keeps it ≥ 0.
  const pnl = (least ?? Money.zero('USD')).plus(premium);
  return pnl.sign() < 0 ? pnl.negated() : Money.zero('USD');
}

/** The widest strike distance among the legs, per share (the most a credit vertical can lose). */
export function widthOf(legs: readonly CapLeg[]): Price<Usd> {
  let w = ZERO();
  for (const a of legs) for (const b of legs) {
    const d = a.contract.strike.minus(b.contract.strike);
    if (d.compare(w) > 0) w = d;
  }
  return w;
}
