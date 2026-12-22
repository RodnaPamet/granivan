// The Executor's VenueQuote and the limits it derives (Step 1e item 8; §4.9, §6.4.5; G5, G16,
// G19). Prices in credit terms: natural sells every bid and buys every ask; the entry limit is
// the mid floored to the tick and held in the ticket's band; the exit limit starts at the mid
// (EXIT_LADDER) or the natural (FLATTEN) and never pays more than the width to close a credit.
import { Instant } from '@granivan/core';
import type { Leg } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';
import { seedContract } from '../../validator/tests/scenario.ts';
import { asOrderPrice, creditOf, entryLimit, exitLimit, quoteProblems, toTick, usd, venueQuoteOf, type QuotesAnswer } from './venue-quote.ts';

type LegForm = z.infer<typeof Leg>;
const NOW = Instant.parse('2026-12-14T14:30:01.000000Z');
const SHORT = seedContract('575.000') as LegForm['contract'];
const LONG = seedContract('570.000') as LegForm['contract'];
const ENTRY: LegForm[] = [
  { contract: SHORT, side: 'SELL', ratio: 1, position_intent: 'OPEN' },
  { contract: LONG, side: 'BUY', ratio: 1, position_intent: 'OPEN' },
];
const EXIT: LegForm[] = [
  { contract: SHORT, side: 'BUY', ratio: 1, position_intent: 'CLOSE' },
  { contract: LONG, side: 'SELL', ratio: 1, position_intent: 'CLOSE' },
];

function q(contract: object, bid: string | null, ask: string | null, over: Record<string, unknown> = {}) {
  return { contract, currency: 'USD', bid, ask, bid_size: '10', ask_size: '12', quote_time: '2026-12-14T14:29:59.000000Z', receipt_time: '2026-12-14T14:30:00.000000Z', src: 'ibkr', feed: 'ibkr_realtime', licence: 'IBKR', quality: 'ok', plumbing_only: false, ...over };
}
const answer = (quotes: object[]): QuotesAnswer => ({ as_of: '2026-12-14T14:30:00.000000Z', option_quotes: quotes, underlying_quotes: [] }) as unknown as QuotesAnswer;
const DAY = answer([q(SHORT, '0.68', '0.72'), q(LONG, '0.49', '0.53')]);
const TICK = usd('0.01');

test('natural, far, mid and width in credit terms', () => {
  const b = venueQuoteOf(ENTRY, DAY, NOW);
  expect(b.ok && b.quote.combination).toEqual({ price_effect: 'CREDIT', natural: '0.15', far: '0.23', mid: '0.190', width: '0.08' });
  const x = venueQuoteOf(EXIT, DAY, NOW);
  expect(x.ok && x.quote.combination).toMatchObject({ natural: '-0.23', far: '-0.15', mid: '-0.190' });
});

test('ratios multiply the leg prices', () => {
  const b = venueQuoteOf([ENTRY[0] as LegForm, { ...(ENTRY[1] as LegForm), ratio: 2 }], DAY, NOW);
  expect(b.ok && b.quote.combination.natural).toBe('-0.38');
});

test('a leg answered twice, never, or plumbing_only builds no quote', () => {
  expect(venueQuoteOf(ENTRY, answer([q(SHORT, '0.68', '0.72')]), NOW).ok).toBe(false);
  expect(venueQuoteOf(ENTRY, answer([q(SHORT, '0.68', '0.72'), q(SHORT, '0.68', '0.72'), q(LONG, '0.49', '0.53')]), NOW).ok).toBe(false);
  expect(venueQuoteOf(ENTRY, answer([q(SHORT, '0.68', '0.72', { plumbing_only: true }), q(LONG, '0.49', '0.53')]), NOW).ok).toBe(false);
});

test.each([
  ['a class other than IBKR', { licence: 'ALPACA_MSA' }, /class ALPACA_MSA/],
  ['quality not ok', { quality: 'stale' }, /quality stale/],
  ['no bid', { bid: null }, /no bid or ask/],
  ['received too long ago', { receipt_time: '2026-12-14T14:29:40.000000Z' }, /older than the limit/],
] as const)('%s is a quote problem', (_n, over, re) => {
  const b = venueQuoteOf(ENTRY, answer([q(SHORT, '0.68', '0.72', over), q(LONG, '0.49', '0.53')]), NOW);
  if (!b.ok) throw new Error('not built');
  expect(quoteProblems(b.quote, NOW, 10_000_000n).join('; ')).toMatch(re);
});

test('a fresh quote has no problem', () => {
  const b = venueQuoteOf(ENTRY, DAY, NOW);
  if (!b.ok) throw new Error('not built');
  expect(quoteProblems(b.quote, NOW, 10_000_000n)).toEqual([]);
});

test('ticks round toward less credit (FLOOR) or more (CEILING)', () => {
  expect(toTick(usd('0.195'), TICK, 'FLOOR').text()).toBe('0.19');
  expect(toTick(usd('0.195'), TICK, 'CEILING').text()).toBe('0.20');
  expect(toTick(usd('-0.185'), TICK, 'FLOOR').text()).toBe('-0.19');
  expect(toTick(usd('0.40'), usd('0.05'), 'FLOOR').text()).toBe('0.40');
});

test('order prices and credit terms round-trip', () => {
  expect(asOrderPrice(usd('-0.19'))).toEqual({ net_limit: { currency: 'USD', price: '0.19' }, price_effect: 'DEBIT' });
  expect(asOrderPrice(usd('0.19'))).toEqual({ net_limit: { currency: 'USD', price: '0.19' }, price_effect: 'CREDIT' });
  expect(creditOf({ price: '0.19' }, 'DEBIT').text()).toBe('-0.19');
});

describe('the entry limit', () => {
  const built = venueQuoteOf(ENTRY, DAY, NOW);
  if (!built.ok) throw new Error('not built');
  test('the mid on the tick, inside the band', () => {
    expect(entryLimit(built.quote, usd('0.20'), usd('0.15'), TICK)).toEqual({ ok: true, credit: usd('0.19'), clamped: false });
  });
  test('held at the ticket net limit when the mid is above it', () => {
    const r = entryLimit(built.quote, usd('0.17'), usd('0.15'), TICK);
    expect(r.ok && [r.credit.text(), r.clamped]).toEqual(['0.17', true]);
  });
  test('below the worst price: LIMIT_OUTSIDE_BAND (not ok)', () => {
    expect(entryLimit(built.quote, usd('0.25'), usd('0.20'), TICK).ok).toBe(false);
  });
  test('a ticket whose worst price is above its limit is outside every band', () => {
    expect(entryLimit(built.quote, usd('0.15'), usd('0.16'), TICK).ok).toBe(false);
  });
});

describe('the exit limit', () => {
  const built = venueQuoteOf(EXIT, DAY, NOW);
  if (!built.ok) throw new Error('not built');
  test('EXIT_LADDER starts at the mid, FLATTEN at the natural', () => {
    const ladder = exitLimit(built.quote, 'EXIT_LADDER', 'CREDIT', usd('5.00'), TICK);
    const flat = exitLimit(built.quote, 'FLATTEN', 'CREDIT', usd('5.00'), TICK);
    expect(ladder.ok && ladder.credit.text()).toBe('-0.19');
    expect(flat.ok && flat.credit.text()).toBe('-0.23');
  });
  test('closing a credit entry never pays more than the width', () => {
    expect(exitLimit(built.quote, 'FLATTEN', 'CREDIT', usd('0.22'), TICK)).toMatchObject({ ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY' });
    expect(exitLimit(built.quote, 'FLATTEN', 'CREDIT', usd('0.23'), TICK).ok).toBe(true);
  });
  test('closing a debit entry never accepts less than zero', () => {
    expect(exitLimit(built.quote, 'EXIT_LADDER', 'DEBIT', usd('5.00'), TICK)).toMatchObject({ ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY' });
  });
  test("PROFIT_TAKE (Step 1e2) sends the intent's own limit, not the quote's, still inside the width and on the tick", () => {
    const debit = { net_limit: { currency: 'USD', price: '0.09' }, price_effect: 'DEBIT' as const };
    const pt = exitLimit(built.quote, 'PROFIT_TAKE', 'CREDIT', usd('5.00'), TICK, debit);
    expect(pt.ok && pt.credit.text()).toBe('-0.09');
    expect(pt.ok && asOrderPrice(pt.credit)).toEqual({ net_limit: { currency: 'USD', price: '0.09' }, price_effect: 'DEBIT' });
    expect(exitLimit(built.quote, 'PROFIT_TAKE', 'CREDIT', usd('0.08'), TICK, debit)).toMatchObject({ ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY' });
    expect(exitLimit(built.quote, 'PROFIT_TAKE', 'CREDIT', usd('5.00'), TICK, { ...debit, net_limit: { price: '0.095' } })).toMatchObject({ ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY' });
    expect(exitLimit(built.quote, 'PROFIT_TAKE', 'CREDIT', usd('5.00'), TICK)).toMatchObject({ ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY' });
    // Still no limit without a fresh quote's mid.
    const noMid = venueQuoteOf(EXIT, answer([q(SHORT, null, '0.72'), q(LONG, '0.49', '0.53')]), NOW);
    if (!noMid.ok) throw new Error('not built');
    expect(exitLimit(noMid.quote, 'PROFIT_TAKE', 'CREDIT', usd('5.00'), TICK, debit)).toMatchObject({ ok: false, code: 'EXIT_NO_VENUE_QUOTE' });
  });
});
