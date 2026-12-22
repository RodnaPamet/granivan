// The Validator's limits and thresholds as decimals (Step 1d item 3; G1, G12). They come from
// the configuration's `validator` section, where every key is required and no schema
// supplies a value: there is no default here either, so a missing key never reaches this
// file (the start refuses first), and a value this parser cannot read throws (no entry is
// signed on a guess).
import { Dec, Price } from '@granivan/core';
import type { ValidatorPolicyRecord } from '@granivan/core/schemas/recorder.ts';
import type { ValidatorConfig } from '@granivan/runtime';
import type { Usd } from './arithmetic.ts';

export interface ValidatorPolicy {
  /** D34: per-trade maximum loss, as a fraction of the re-read NLV. */
  readonly perTradeFraction: Dec;
  /** D37: one contract of the narrowest spread passes the per-trade limit under this fraction. */
  readonly oneLotFloorFraction: Dec;
  readonly dailyLossFraction: Dec;
  readonly openRiskFraction: Dec;
  readonly drawdownFraction: Dec;
  readonly maxStructures: number;
  readonly nlvToleranceFraction: Dec;
  readonly snapshotMaxAgeMicros: bigint;
  readonly quoteMaxAgeMicros: bigint;
  readonly spreadMax: Price<Usd>;
  readonly limitBand: Price<Usd>;
  readonly limitTick: Price<Usd>;
  readonly marginHouseFactor: Dec;
  readonly entryAfterOpenMicros: bigint;
  readonly entryBeforeCloseMicros: bigint;
}

export const usdPrice = (text: string): Price<Usd> => Price.parseAs('USD', { currency: 'USD', price: text });

const MICROS_PER_MINUTE = 60_000_000n;

export function policyOf(c: ValidatorConfig): ValidatorPolicy {
  return {
    perTradeFraction: Dec.parse(c.envelope.perTradeMaxLossFraction),
    oneLotFloorFraction: Dec.parse(c.envelope.oneLotFloorFraction),
    dailyLossFraction: Dec.parse(c.envelope.dailyLossFraction),
    openRiskFraction: Dec.parse(c.envelope.openRiskFraction),
    drawdownFraction: Dec.parse(c.envelope.drawdownFraction),
    maxStructures: c.envelope.maxStructures,
    nlvToleranceFraction: Dec.parse(c.policy.nlvToleranceFraction),
    snapshotMaxAgeMicros: BigInt(c.policy.snapshotMaxAgeSeconds) * 1_000_000n,
    quoteMaxAgeMicros: BigInt(c.policy.quoteMaxAgeMs) * 1000n,
    spreadMax: usdPrice(c.policy.spreadMax),
    limitBand: usdPrice(c.policy.limitBand),
    limitTick: usdPrice(c.policy.limitTick),
    marginHouseFactor: Dec.parse(c.policy.marginHouseFactor),
    entryAfterOpenMicros: BigInt(c.policy.entryWindow.afterOpenMinutes) * MICROS_PER_MINUTE,
    entryBeforeCloseMicros: BigInt(c.policy.entryWindow.beforeCloseMinutes) * MICROS_PER_MINUTE,
  };
}

const micros = (v: bigint): number => Number(v);
const priceForm = (p: Price<Usd>): { currency: 'USD'; price: string } => ({ currency: 'USD', price: p.toJSON().price });

/**
 * The policy as the `validator.inputs` record carries it (Step 1f): every fraction its minimal
 * decimal string, every age in microseconds, every price its form. `policyFromRecord` reads it
 * back to the same values, so a replay runs the evaluator under the recorded policy.
 */
export function policyRecordOf(p: ValidatorPolicy): ValidatorPolicyRecord {
  return {
    per_trade_fraction: p.perTradeFraction.toString(),
    one_lot_floor_fraction: p.oneLotFloorFraction.toString(),
    daily_loss_fraction: p.dailyLossFraction.toString(),
    open_risk_fraction: p.openRiskFraction.toString(),
    drawdown_fraction: p.drawdownFraction.toString(),
    max_structures: p.maxStructures,
    nlv_tolerance_fraction: p.nlvToleranceFraction.toString(),
    snapshot_max_age_micros: micros(p.snapshotMaxAgeMicros),
    quote_max_age_micros: micros(p.quoteMaxAgeMicros),
    spread_max: priceForm(p.spreadMax),
    limit_band: priceForm(p.limitBand),
    limit_tick: priceForm(p.limitTick),
    margin_house_factor: p.marginHouseFactor.toString(),
    entry_after_open_micros: micros(p.entryAfterOpenMicros),
    entry_before_close_micros: micros(p.entryBeforeCloseMicros),
  };
}

export function policyFromRecord(r: ValidatorPolicyRecord): ValidatorPolicy {
  return {
    perTradeFraction: Dec.parse(r.per_trade_fraction),
    oneLotFloorFraction: Dec.parse(r.one_lot_floor_fraction),
    dailyLossFraction: Dec.parse(r.daily_loss_fraction),
    openRiskFraction: Dec.parse(r.open_risk_fraction),
    drawdownFraction: Dec.parse(r.drawdown_fraction),
    maxStructures: r.max_structures,
    nlvToleranceFraction: Dec.parse(r.nlv_tolerance_fraction),
    snapshotMaxAgeMicros: BigInt(r.snapshot_max_age_micros),
    quoteMaxAgeMicros: BigInt(r.quote_max_age_micros),
    spreadMax: usdPrice(r.spread_max.price),
    limitBand: usdPrice(r.limit_band.price),
    limitTick: usdPrice(r.limit_tick.price),
    marginHouseFactor: Dec.parse(r.margin_house_factor),
    entryAfterOpenMicros: BigInt(r.entry_after_open_micros),
    entryBeforeCloseMicros: BigInt(r.entry_before_close_micros),
  };
}
