// The Reconciler's arithmetic, pure (Step 1e2; §6.4.6; G8, G10). Contract-net first, then
// attribution: a contract two structures share is no break; a leg skew is IN_FLIGHT under
// leg_skew_s and LEG_SKEW at it; an execution off the entry's legs fails attribution; a
// correction replaces what it corrects; an activity's effect goes toward zero and never past
// it; an average price with an uneven leg is missing, never 0.
import { Dec, Instant } from '@granivan/core';
import type { Leg } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';
import { seedContract } from '../../validator/tests/scenario.ts';
import { activityEffect, attribute, averagePrice, keyOf, netByContract, positionDiffs, standingExecutions, type ExecForm, type JournalOrderView } from './contract-net.ts';

type LegForm = z.infer<typeof Leg>;
const SHORT = seedContract('575.000') as LegForm['contract'];
const LONG = seedContract('570.000') as LegForm['contract'];
const OTHER = seedContract('580.000') as LegForm['contract'];
const T0 = Instant.parse('2026-12-14T14:30:00.000000Z');
const ENTRY: LegForm[] = [
  { contract: SHORT, side: 'SELL', ratio: 1, position_intent: 'OPEN' },
  { contract: LONG, side: 'BUY', ratio: 1, position_intent: 'OPEN' },
];
const SKEW = 10_000_000n;

let n = 0;
const exec = (order: string, contract: LegForm['contract'], side: 'BUY' | 'SELL', quantity: string, atS: number, price = '0.00', corrects: string | null = null): ExecForm =>
  ({
    execution_id: `e-${String(++n)}`,
    client_order_id: order,
    broker_order_id: `b-${order}`,
    contract,
    side,
    quantity,
    price: { currency: 'USD', price },
    at: T0.plusMicros(BigInt(atS) * 1_000_000n).toString(),
    corrects_execution_id: corrects,
    licence: 'OWN',
  }) as unknown as ExecForm;
const order = (id: string, structureId: string, legs: LegForm[] = ENTRY): JournalOrderView => ({ clientOrderId: id, structureId, intent: 'ENTRY', state: 'FILLED', legs });
const filled = (id: string, atS = 0) => [exec(id, SHORT, 'SELL', '1', atS, '0.19'), exec(id, LONG, 'BUY', '1', atS)];
const at = (s: number) => T0.plusMicros(BigInt(s) * 1_000_000n);

describe('contract-net', () => {
  test('two structures on one contract net to one row each contract; their sum matches the broker, no diff', () => {
    const execs = [...filled('a'), ...filled('b')];
    const net = netByContract(execs, () => true, []);
    expect(net.get(keyOf(SHORT))?.toString()).toBe('-2');
    const broker = [
      { contract: SHORT, quantity: '-2', average_price: { currency: 'USD', price: '0.19' }, licence: 'OWN' },
      { contract: LONG, quantity: '2', average_price: { currency: 'USD', price: '0.00' }, licence: 'OWN' },
    ] as never;
    expect(positionDiffs(broker, net)).toEqual([]);
    const views = attribute({ orders: [order('a', 'A'), order('b', 'B')], executions: execs, explained: [], brokerAsOf: at(60), legSkewMicros: SKEW });
    expect(views.map((v) => `${v.structureId}/${v.status}/${v.openQuantity}`)).toEqual(['A/OPEN/1', 'B/OPEN/1']);
  });

  test('a broker row the journal does not explain is a diff; so is a journalled row the broker lacks', () => {
    const net = netByContract(filled('a'), () => true, []);
    const diffs = positionDiffs([{ contract: LONG, quantity: '1', average_price: { currency: 'USD', price: '0' }, licence: 'OWN' }] as never, net);
    expect(diffs.map((d) => `${d.broker.toString()}/${d.expected.toString()}`)).toEqual(['0/-1']);
    const extra = positionDiffs([{ contract: OTHER, quantity: '-1', average_price: { currency: 'USD', price: '1' }, licence: 'OWN' }] as never, new Map());
    expect(extra.map((d) => d.broker.toString())).toEqual(['-1']);
  });

  test('a contract keyed without its broker ids: two brokers name one contract', () => {
    expect(keyOf({ ...SHORT, broker_ids: { ibkr: 'x' } })).toBe(keyOf({ ...SHORT, broker_ids: { alpaca: 'y' } }));
  });

  test('a corrected execution is replaced by its correction', () => {
    const first = exec('a', SHORT, 'SELL', '1', 0, '0.19');
    const fix = exec('a', SHORT, 'SELL', '1', 1, '0.20', first.execution_id);
    expect(standingExecutions([first, fix])).toEqual([fix]);
  });

  test('an activity goes toward zero by its quantity and never past it; on a flat contract it explains nothing', () => {
    expect(activityEffect(Dec.parse('-2'), '1').toString()).toBe('1');
    expect(activityEffect(Dec.parse('-1'), '3').toString()).toBe('1');
    expect(activityEffect(Dec.parse('2'), '1').toString()).toBe('-1');
    expect(activityEffect(Dec.ZERO, '1').toString()).toBe('0');
  });
});

describe('attribution', () => {
  const legged = [exec('a', SHORT, 'SELL', '1', 0, '0.19'), exec('a', LONG, 'BUY', '1', 8)];
  test.each<[number, string]>([
    [0, 'IN_FLIGHT'],
    [9, 'IN_FLIGHT'],
    [10, 'LEG_SKEW'],
  ])('one leg filled %i s ago is %s (leg_skew_s 10)', (age, status) => {
    const v = attribute({ orders: [order('a', 'A')], executions: legged.slice(0, 1), explained: [], brokerAsOf: at(age), legSkewMicros: SKEW });
    expect(v[0]?.status).toBe(status);
  });

  test('the second leg 8 s later evens it: OPEN', () => {
    expect(attribute({ orders: [order('a', 'A')], executions: legged, explained: [], brokerAsOf: at(30), legSkewMicros: SKEW })[0]).toMatchObject({ status: 'OPEN', openQuantity: '1' });
  });

  test('an execution on a contract that is not a leg fails attribution', () => {
    const v = attribute({ orders: [order('a', 'A')], executions: [...filled('a'), exec('a', OTHER, 'SELL', '1', 0)], explained: [], brokerAsOf: at(30), legSkewMicros: SKEW });
    expect(v[0]?.status).toBe('ATTRIBUTION_FAILED');
  });

  test('a holding against its side is uneven, a break once older than leg_skew_s; an explained change that leaves the legs uneven is UNEVEN_AFTER_EVENT, never guessed whole', () => {
    const against = attribute({ orders: [order('a', 'A')], executions: [exec('a', SHORT, 'BUY', '1', 0), exec('a', LONG, 'SELL', '1', 0)], explained: [], brokerAsOf: at(30), legSkewMicros: SKEW });
    expect(against[0]?.status).toBe('LEG_SKEW');
    const assigned = attribute({ orders: [order('a', 'A')], executions: filled('a'), explained: [{ contractKey: keyOf(SHORT), quantity: '1', structureId: 'A' }], brokerAsOf: at(30), legSkewMicros: SKEW });
    expect(assigned[0]?.status).toBe('UNEVEN_AFTER_EVENT');
    const liquidated = attribute({
      orders: [order('a', 'A')],
      executions: filled('a'),
      explained: [
        { contractKey: keyOf(SHORT), quantity: '1', structureId: 'A' },
        { contractKey: keyOf(LONG), quantity: '-1', structureId: 'A' },
      ],
      brokerAsOf: at(30),
      legSkewMicros: SKEW,
    });
    expect(liquidated[0]?.status).toBe('CLOSED');
  });
});

describe('the average price', () => {
  test('in credit terms per combination, from the order own executions', () => {
    expect(averagePrice(ENTRY, filled('a'))).toEqual({ price: { currency: 'USD', price: '0.19' }, effect: 'CREDIT', combinations: '1' });
    expect(averagePrice(ENTRY, [exec('a', SHORT, 'SELL', '1', 0, '0.10'), exec('a', LONG, 'BUY', '1', 0, '0.30')])).toMatchObject({ price: { price: '0.2' }, effect: 'DEBIT' });
  });
  test('missing, never 0: no fill, or one leg only', () => {
    expect(averagePrice(ENTRY, [])).toBeNull();
    expect(averagePrice(ENTRY, [exec('a', SHORT, 'SELL', '1', 0, '0.19')])).toBeNull();
  });
});
