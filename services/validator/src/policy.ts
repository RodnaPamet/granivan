// The Validator's limits and thresholds as decimals (Step 1d item 3; G1, G12). They come from
// the configuration's `validator` section, where every key is required and no schema
// supplies a value: there is no default here either, so a missing key never reaches this
// file (the start refuses first), and a value this parser cannot read throws (no entry is
// signed on a guess).
import { Dec, Price } from '@granivan/core';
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
