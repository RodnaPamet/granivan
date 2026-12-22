/**
 * The risk numbers of a vertical spread (Step 1c items 3 and 5; G1, G2, G15). Its Python
 * twin is granivan_quant.skeleton (max_loss, profit_take_limit); evals/analyzer/risk.json
 * holds the vectors both pass, the known worst case and its sign check included.
 *
 * - maxLoss: (strike width − credit per share) × multiplier × quantity, through notional()
 *   (the only way from a price to money, G2): the multiplier comes from the contract.
 *   The width and the credit are positive, and the credit is below the width, or there is
 *   no defined loss to state: each is refused rather than signed the wrong way.
 * - profitTakeLimit: the closing debit of the profit-take, the credit × the fraction rounded
 *   DOWN to the tick (MK-7), so it never pays more than that fraction of the credit.
 *
 * The Validator (Step 1d) recomputes these in its own code (G14); the worker uses these to
 * check what py/quant states before it seals a Proposal.
 */
import { notional, type ContractId } from './contract-id.ts';
import type { Currency } from './currency.ts';
import { Dec } from './decimal.ts';
import { GranivanError } from './errors.ts';
import type { Money } from './money.ts';
import { Price } from './price.ts';
import type { Quantity } from './quantity.ts';

export function maxLoss<C extends Currency>(contract: ContractId<C>, quantity: Quantity<'CONTRACT'>, width: Price<C>, credit: Price<C>): Money<C> {
  if (width.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a spread width is positive');
  if (credit.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a credit spread takes a positive credit');
  if (credit.compare(width) >= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a credit at or above the width has no defined loss');
  if (quantity.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a quantity is positive');
  return notional(contract, quantity, width.minus(credit));
}

export function maxProfit<C extends Currency>(contract: ContractId<C>, quantity: Quantity<'CONTRACT'>, credit: Price<C>): Money<C> {
  if (credit.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a credit spread takes a positive credit');
  return notional(contract, quantity, credit);
}

export function profitTakeLimit<C extends Currency>(credit: Price<C>, fraction: Dec, tick: Price<C>): Price<C> {
  if (credit.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a credit spread takes a positive credit');
  if (fraction.sign() <= 0 || fraction.compare(Dec.ONE) >= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'the profit-take fraction is in (0, 1)');
  if (tick.sign() <= 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a tick is positive');
  const ticks = credit.value.times(fraction).dividedBy(tick.value, 0, 'DOWN');
  return Price.of(credit.currency, ticks.times(tick.value), tick.scale);
}
