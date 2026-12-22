// The skeleton strategy's parameter file, read as data by the worker (Step 1c item 2). Its
// twin is py/quant's granivan_quant.parameters: both read the one file marked
// "skeleton_only" (py/quant/skeleton/spy_skeleton.json, the Placements table of Phase 1) and
// both refuse the same files with STRATEGY_PARAMETERS_INVALID (parameters.test.ts runs the
// cases py/quant's tests run). The cycle pins {name, version, parameters_hash} once, at
// admission, before it reads anything else (the inflect pattern of a write-once pin); a
// py/quant answer for any other pin is refused (STRATEGY_VERSION_MISMATCH).
import { readFileSync } from 'node:fs';
import {
  Dec,
  GranivanError,
  Price,
  parseJson,
  profitTakeLimit,
  strategyParametersHash,
  strategyVersion,
  type AnyPrice,
} from '@granivan/core';
import { SkeletonParameters, TIE_BREAKS, TIME_EXIT_RULES, type StrategyPin } from '@granivan/core/schemas/analyzer.ts';

/** The floor item 3 states for the minimum credit (a 50% profit-take is at least one tick). */
export const MINIMUM_CREDIT_FLOOR = Dec.parse('0.02');

export interface SkeletonStrategy {
  readonly pin: StrategyPin;
  readonly daysToExpiryMin: number;
  readonly daysToExpiryMax: number;
  readonly widthMax: Price<'USD'>;
  readonly creditMin: Price<'USD'>;
  readonly shortDeltaAbsMin: Dec;
  readonly shortDeltaAbsMax: Dec;
  /** Step 1g2: the time exits' minutes before the session's close, and the rules in force. */
  readonly timeExitMinutesBeforeClose: number;
  readonly timeExitRules: readonly (typeof TIME_EXIT_RULES)[number][];
}

const invalid = (detail: string): GranivanError => new GranivanError('STRATEGY_PARAMETERS_INVALID', detail);

const usd = (p: AnyPrice): Price<'USD'> => {
  if (p.currency !== 'USD' || p.sign() <= 0) throw invalid('a price parameter is a positive USD price');
  return p as Price<'USD'>;
};

export function skeletonFromDocument(document: unknown): SkeletonStrategy {
  const parsed = SkeletonParameters.safeParse(document);
  if (!parsed.success) throw invalid('the parameter file fails its schema');
  const p = parsed.data;
  if (p.rules_twin.tie_break.join(',') !== TIE_BREAKS.join(',')) throw invalid('the tie-break order is not the stated one');
  if (p.exits.time_exit_rules.join(',') !== TIME_EXIT_RULES.join(',')) throw invalid('the time-exit rules are not the stated ones');
  if (p.entry.days_to_expiry_min > p.entry.days_to_expiry_max) throw invalid('days_to_expiry_min is above days_to_expiry_max');
  const otm = Dec.parse(p.entry.short_strike_min_otm);
  if (otm.sign() < 0 || otm.compare(Dec.ONE) >= 0) throw invalid('short_strike_min_otm is outside [0, 1)');
  const dmin = Dec.parse(p.rules_twin.short_delta_abs_min);
  const dmax = Dec.parse(p.rules_twin.short_delta_abs_max);
  if (dmin.sign() < 0 || dmin.compare(dmax) > 0 || dmax.compare(Dec.ONE) > 0) throw invalid('the delta band is not within [0, 1] in order');
  const widthMax = usd(Price.parse(p.rules_twin.width_max));
  const creditMin = usd(Price.parse(p.rules_twin.credit_min));
  const tick = usd(Price.parse(p.exits.profit_take_tick));
  if (creditMin.value.compare(MINIMUM_CREDIT_FLOOR) < 0) throw invalid('the minimum credit is below 0.02');
  let take: Price<'USD'>;
  try {
    take = profitTakeLimit(creditMin, Dec.parse(p.exits.profit_take_fraction), tick);
  } catch {
    throw invalid('the profit-take fraction is outside (0, 1)');
  }
  if (take.compare(tick) < 0) throw invalid("the minimum credit's profit-take is below one tick");
  const parametersHash = strategyParametersHash(document);
  return {
    pin: { name: p.strategy, version: strategyVersion(p.strategy, p.code_version, parametersHash), parameters_hash: parametersHash },
    daysToExpiryMin: p.entry.days_to_expiry_min,
    daysToExpiryMax: p.entry.days_to_expiry_max,
    widthMax,
    creditMin,
    shortDeltaAbsMin: dmin,
    shortDeltaAbsMax: dmax,
    timeExitMinutesBeforeClose: p.exits.time_exit_minutes_before_close,
    timeExitRules: p.exits.time_exit_rules,
  };
}

/** Reads and checks the file; a file missing or not JSON is STRATEGY_PARAMETERS_INVALID. */
export function loadSkeleton(path: string): SkeletonStrategy {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw invalid('the parameter file cannot be read');
  }
  let document: unknown;
  try {
    document = parseJson(text);
  } catch {
    throw invalid('the parameter file is not JSON');
  }
  return skeletonFromDocument(document);
}
