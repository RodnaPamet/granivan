// The code exit's ExitIntent (Step 1g2 item 1; §4.7, §6.4.5; G5, G38): one core function builds
// it from the structure as the Reconciler attributed it. Every open leg reversed and CLOSE, its
// ratio kept; the reconciled open quantity; EXIT_LADDER, DAY, origin rules, no owner command;
// the schema accepts it; an empty structure or a quantity that is not whole is refused.
import type { z } from 'zod';
import type { LegContract } from '../schemas/broker-contract.ts';
import { ExitIntent } from '../schemas/executor.ts';
import { codeOf } from './errors.ts';
import { closingExitIntent, type ClosingIntentInput } from './exit-intent.ts';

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
  }) as z.infer<typeof LegContract>;

const input = (over: Partial<ClosingIntentInput> = {}): ClosingIntentInput => ({
  binding: 'paper',
  accountAlias: 'paper-main',
  structureId: 'structure-1',
  openLegs: [
    { contract: contract('575.000'), side: 'SELL', ratio: 1 },
    { contract: contract('570.000'), side: 'BUY', ratio: 2 },
  ],
  openQuantity: '3',
  reason: 'TIME',
  ...over,
});

test('every open leg reversed and CLOSE, ratios kept; the open quantity; EXIT_LADDER at DAY from the rules', () => {
  const i = closingExitIntent(input());
  expect(i.legs.map((l) => [l.contract.strike.price, l.side, l.ratio, l.position_intent])).toEqual([
    ['575.000', 'BUY', 1, 'CLOSE'],
    ['570.000', 'SELL', 2, 'CLOSE'],
  ]);
  expect(i).toMatchObject({ quantity: '3', price_policy: 'EXIT_LADDER', time_in_force: 'DAY', origin: 'rules', owner_command_hash: null, reason: 'TIME', structure_id: 'structure-1' });
  expect('limit' in i).toBe(false);
  expect(ExitIntent.safeParse(i).success).toBe(true);
});

test.each(['TIME', 'EXPIRY_RULE', 'LOSS'] as const)('reason %s passes the schema', (reason) => {
  expect(ExitIntent.safeParse(closingExitIntent(input({ reason }))).success).toBe(true);
});

test.each([
  ['no open legs', { openLegs: [] }],
  ['a zero quantity', { openQuantity: '0' }],
  ['a negative quantity', { openQuantity: '-1' }],
  ['a fractional quantity', { openQuantity: '1.5' }],
] as const)('%s is ARITHMETIC_MISMATCH', (_n, over) => {
  let caught: unknown;
  try {
    closingExitIntent(input(over));
  } catch (err) {
    caught = err;
  }
  expect(codeOf(caught)).toBe('ARITHMETIC_MISMATCH');
});
