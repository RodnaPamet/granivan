/**
 * The profit-take ExitIntent (Step 1e2 item 7; architecture §4.7, §6.4.5, D38, G5, G38). The
 * one function that builds it: the Reconciler's repair of a missing profit-take calls it, and
 * Step 1g2's exit rules call it too and write no second one.
 *
 * From the reconciled entry fill and the skeleton parameter file of Step 1c
 * (`py/quant/skeleton/spy_skeleton.json`, its `exits` group):
 *
 * - the legs: every entry leg reversed (BUY to SELL, SELL to BUY), its ratio kept, each with
 *   position intent CLOSE; one combination (G5);
 * - the quantity: the reconciled open quantity, never the ticket's (§6.4.5);
 * - the limit: a DEBIT of the entry's average credit × `profit_take_fraction`, rounded DOWN to
 *   `profit_take_tick` (MK-7, spread-risk.ts profitTakeLimit): it never pays more than that
 *   fraction of the credit. The broker contract states a net limit as a non-negative price and
 *   its effect, never a sign; how the IBKR order service signs a BAG's limit on the wire is its own
 *   (bag.PRICE_FORM, gated by Step 1b2's sign fact);
 * - `time_in_force`: the file's `profit_take_time_in_force` (GTC);
 * - `price_policy` PROFIT_TAKE, which tells the Executor to send the intent's own limit.
 *
 * A credit entry only: a debit entry, a non-positive credit, or a credit at which the
 * profit-take rounds to zero is refused (ARITHMETIC_MISMATCH), never priced at zero.
 *
 * PROFIT_TAKE_FACTS names the two fact files of Step 1b2 the order rests on (GTC on a BAG, and
 * the BAG net limit's sign). Neither is recorded yet (the hand probes need the owner's paper
 * login); while either is null the Reconciler records the missing profit-take with its reason
 * and sends nothing (Step 1e2, a difference pending the owner's ruling).
 */
import type { z } from 'zod';
import type { Leg } from '../schemas/broker-contract.ts';
import type { ExitIntent } from '../schemas/executor.ts';
import { Dec } from './decimal.ts';
import { GranivanError } from './errors.ts';
import { Price } from './price.ts';
import { profitTakeLimit } from './spread-risk.ts';

export interface ProfitTakeFacts {
  /** The fact file of Step 1b2's probe (b): IBKR paper accepts GTC on a 2-leg guaranteed BAG. */
  readonly gtcOnBag: string | null;
  /** The fact file of Step 1b2's probe (a): the sign of a BAG's net limit, credit and debit. */
  readonly netLimitSign: string | null;
}

/** The recorded facts; a fact file's path under docs/facts once its probe has run. */
export const PROFIT_TAKE_FACTS: ProfitTakeFacts = { gtcOnBag: null, netLimitSign: null };

/** Both facts present: the profit-take may be sent. */
export function profitTakeFactsRecorded(f: ProfitTakeFacts): boolean {
  return f.gtcOnBag !== null && f.netLimitSign !== null;
}

/** The `exits` group of the skeleton parameter file, as the function reads it. */
export interface ProfitTakeParameters {
  readonly profit_take_fraction: string;
  readonly profit_take_tick: { readonly currency: string; readonly price: string };
  readonly profit_take_time_in_force: 'GTC' | 'DAY';
}

export interface ProfitTakeInput {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly structureId: string;
  /** The entry's legs as sent (each OPEN). */
  readonly entryLegs: readonly z.infer<typeof Leg>[];
  readonly entryPriceEffect: 'CREDIT' | 'DEBIT';
  /** The reconciled entry fill's average net price per combination, non-negative, in USD. */
  readonly entryAveragePrice: { readonly currency: string; readonly price: string };
  /** The reconciled open quantity, in combinations. */
  readonly openQuantity: string;
  readonly parameters: ProfitTakeParameters;
  readonly reason: 'RECONCILER_REPAIR' | 'PROFIT_TAKE';
  readonly origin: 'reconciler' | 'rules';
}

const FLIP = { BUY: 'SELL', SELL: 'BUY' } as const;

export function profitTakeExitIntent(i: ProfitTakeInput): ExitIntent {
  if (i.entryPriceEffect !== 'CREDIT') throw new GranivanError('ARITHMETIC_MISMATCH', 'a profit-take closes a credit entry');
  if (i.entryAveragePrice.currency !== 'USD' || i.parameters.profit_take_tick.currency !== 'USD') {
    throw new GranivanError('ARITHMETIC_MISMATCH', 'the entry price and the tick are USD');
  }
  const credit = Price.parseAs('USD', i.entryAveragePrice);
  const tick = Price.parseAs('USD', i.parameters.profit_take_tick);
  const debit = profitTakeLimit(credit, Dec.parse(i.parameters.profit_take_fraction), tick);
  if (debit.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'the profit-take rounds to zero');
  const quantity = Dec.parse(i.openQuantity);
  if (quantity.sign() <= 0 || !quantity.isInteger()) throw new GranivanError('ARITHMETIC_MISMATCH', 'the open quantity is a whole positive number');
  if (i.entryLegs.length === 0 || i.entryLegs.some((l) => l.position_intent !== 'OPEN')) {
    throw new GranivanError('ARITHMETIC_MISMATCH', 'the entry legs are opening legs');
  }
  return {
    schema_version: 1,
    binding: i.binding,
    account_alias: i.accountAlias,
    structure_id: i.structureId,
    reason: i.reason,
    legs: i.entryLegs.map((l) => ({ contract: l.contract, side: FLIP[l.side], ratio: l.ratio, position_intent: 'CLOSE' as const })),
    quantity: i.openQuantity,
    price_policy: 'PROFIT_TAKE',
    limit: { net_limit: { currency: 'USD', price: debit.text() }, price_effect: 'DEBIT' },
    time_in_force: i.parameters.profit_take_time_in_force,
    origin: i.origin,
    owner_command_hash: null,
  };
}
