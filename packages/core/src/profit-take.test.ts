// The profit-take ExitIntent (Step 1e2 item 7; MK-7, G5, G38): one core function builds it.
// Half the entry's average credit, rounded DOWN to the tick, as a DEBIT; every leg reversed and
// CLOSE, ratios kept; the reconciled open quantity; the file's time in force; PROFIT_TAKE with
// its own limit, which the schema allows with that policy and only with it.
import type { z } from 'zod';
import type { Leg } from '../schemas/broker-contract.ts';
import { ExitIntent } from '../schemas/executor.ts';
import { codeOf } from './errors.ts';
import { PROFIT_TAKE_FACTS, profitTakeExitIntent, profitTakeFactsRecorded, type ProfitTakeInput } from './profit-take.ts';

type LegForm = z.infer<typeof Leg>;
const contract = (strike: string) =>
  ({
    broker_ids: { ibkr: `c-${strike}` },
    expiry: '2026-12-18',
    multiplier: { amount: '100', currency: 'USD' },
    right: 'PUT',
    root: 'SPY',
    settlement: 'PHYSICAL',
    settlement_time: 'PM',
    strike: { currency: 'USD', price: strike },
    style: 'AMERICAN',
    tick_table: { effective_from: '2026-01-01', name: 'penny-pilot' },
    underlying: 'SPY',
  }) as LegForm['contract'];
const LEGS: LegForm[] = [
  { contract: contract('575.000'), side: 'SELL', ratio: 1, position_intent: 'OPEN' },
  { contract: contract('570.000'), side: 'BUY', ratio: 1, position_intent: 'OPEN' },
];
const input = (over: Partial<ProfitTakeInput> = {}): ProfitTakeInput => ({
  binding: 'paper',
  accountAlias: 'paper-main',
  structureId: 'structure-1',
  entryLegs: LEGS,
  entryPriceEffect: 'CREDIT',
  entryAveragePrice: { currency: 'USD', price: '0.19' },
  openQuantity: '2',
  parameters: { profit_take_fraction: '0.5', profit_take_tick: { currency: 'USD', price: '0.01' }, profit_take_time_in_force: 'GTC' },
  reason: 'RECONCILER_REPAIR',
  origin: 'reconciler',
  ...over,
});

describe('profitTakeExitIntent', () => {
  test('half the credit rounded down to the tick, a DEBIT, every leg reversed and CLOSE, GTC, the open quantity', () => {
    const i = profitTakeExitIntent(input());
    expect(i).toMatchObject({ price_policy: 'PROFIT_TAKE', limit: { net_limit: { currency: 'USD', price: '0.09' }, price_effect: 'DEBIT' }, time_in_force: 'GTC', quantity: '2', origin: 'reconciler', reason: 'RECONCILER_REPAIR', owner_command_hash: null });
    expect(i.legs.map((l) => `${l.side}/${String(l.ratio)}/${l.position_intent}/${l.contract.strike.price}`)).toEqual(['BUY/1/CLOSE/575.000', 'SELL/1/CLOSE/570.000']);
    expect(ExitIntent.safeParse(i).success).toBe(true);
  });

  test.each([
    ['1.00', '0.50'],
    ['1.01', '0.50'],
    ['1.03', '0.51'],
    ['0.02', '0.01'],
  ])('a credit of %s takes profit at %s (never pays more than half)', (credit, debit) => {
    expect(profitTakeExitIntent(input({ entryAveragePrice: { currency: 'USD', price: credit } })).limit?.net_limit.price).toBe(debit);
  });

  test.each<[string, Partial<ProfitTakeInput>]>([
    ['a debit entry', { entryPriceEffect: 'DEBIT' }],
    ['a credit that rounds to zero', { entryAveragePrice: { currency: 'USD', price: '0.01' } }],
    ['a zero credit', { entryAveragePrice: { currency: 'USD', price: '0.00' } }],
    ['a fractional open quantity', { openQuantity: '1.5' }],
    ['a zero open quantity', { openQuantity: '0' }],
    ['an entry leg that closes', { entryLegs: [{ ...LEGS[0], position_intent: 'CLOSE' } as LegForm, LEGS[1] as LegForm] }],
    ['another currency', { entryAveragePrice: { currency: 'EUR', price: '0.19' } }],
  ])('refuses %s (ARITHMETIC_MISMATCH), never prices at zero', (_name, over) => {
    let code: string | null = null;
    try {
      profitTakeExitIntent(input(over));
    } catch (err) {
      code = codeOf(err);
    }
    expect(code).toBe('ARITHMETIC_MISMATCH');
  });

  test('the schema: a limit with PROFIT_TAKE and only with it', () => {
    const i = profitTakeExitIntent(input());
    const { limit, ...without } = i;
    expect(limit).toBeDefined();
    expect(ExitIntent.safeParse(without).success).toBe(false);
    expect(ExitIntent.safeParse({ ...i, price_policy: 'EXIT_LADDER' }).success).toBe(false);
    expect(ExitIntent.safeParse({ ...without, price_policy: 'EXIT_LADDER' }).success).toBe(true);
  });

  test("Step 1b2's facts are not recorded yet: no profit-take is sent until both are", () => {
    expect(profitTakeFactsRecorded(PROFIT_TAKE_FACTS)).toBe(false);
    expect(profitTakeFactsRecorded({ gtcOnBag: 'docs/facts/x.md', netLimitSign: null })).toBe(false);
    expect(profitTakeFactsRecorded({ gtcOnBag: 'docs/facts/x.md', netLimitSign: 'docs/facts/y.md' })).toBe(true);
  });
});
