// The Executor's VenueQuote and the limits it derives (Step 1e item 8; §4.9, §6.4.5; G5, G16,
// G19). Prices in credit terms: natural sells every bid and buys every ask; the entry limit is
// the mid floored to the tick and held in the ticket's band; the exit limit starts at the mid
// (EXIT_LADDER) or the natural (FLATTEN) and never pays more than the width to close a credit.
import { Instant } from '@granivan/core';
import type { Leg } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';
import { seedContract } from '../../validator/tests/scenario.ts';
import { asOrderPrice, creditOf, entryLimit, exitLimit, ladderLimit, quoteProblems, toTick, usd, venueQuoteOf, type QuotesAnswer } from './venue-quote.ts';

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

// Step 1g2 item 5 (§6.4.5): the exit ladder. Mid -0.19, natural -0.23: four ticks between.
describe('the exit ladder', () => {
  const built = venueQuoteOf(EXIT, DAY, NOW);
  if (!built.ok) throw new Error('not built');
  const MAX = 600_000_000n;
  const rung = (step: number, elapsedS: number, width = '5.00', effect: 'CREDIT' | 'DEBIT' = 'CREDIT') => ladderLimit(built.quote, effect, usd(width), TICK, { step, elapsedMicros: BigInt(elapsedS) * 1_000_000n, maxMicros: MAX });
  const text = (r: ReturnType<typeof rung>) => (r.ok ? r.credit.text() : r.code);

  test('rung 0 is the mid; each rung moves at least one tick toward the natural; it stops at the natural', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((s) => text(rung(s, 0)))).toEqual(['-0.19', '-0.20', '-0.21', '-0.22', '-0.23', '-0.23', '-0.23']);
    expect(rung(3, 0)).toMatchObject({ atNatural: false });
    expect(rung(4, 0)).toMatchObject({ atNatural: true });
  });

  test('time moves it too: at exit_max_min it is at the natural whatever the rung', () => {
    // A share of the four ticks, rounded up: 1 s of 600 is already one tick; 300 s is two.
    expect(text(rung(0, 1))).toBe('-0.20');
    expect(text(rung(1, 300))).toBe('-0.21');
    expect(text(rung(1, 599))).toBe('-0.23');
    expect(rung(1, 600)).toMatchObject({ ok: true, atNatural: true });
    expect(text(rung(0, 3600))).toBe('-0.23');
  });

  test('closing a credit entry never pays more than the width, however far the natural is (held at the width, never past it)', () => {
    // A width of 0.21: the natural (-0.23) is past it; every rung stops at -0.21.
    for (const [s, e] of [
      [2, 0],
      [3, 0],
      [9, 0],
      [1, 600],
    ] as const) {
      const r = rung(s, e, '0.21');
      expect(r.ok && r.credit.compare(usd('-0.21'))).toBeGreaterThanOrEqual(0);
    }
    expect(rung(4, 0, '0.21')).toMatchObject({ ok: true, clamped: true });
    expect(text(rung(4, 0, '0.21'))).toBe('-0.21');
  });

  test('closing a debit entry never accepts less than zero', () => {
    const r = rung(4, 0, '5.00', 'DEBIT');
    expect(r).toMatchObject({ ok: true, clamped: true });
    expect(text(r)).toBe('0.00');
  });

  test('every rung is a limit on the tick (never a market order): no mid or no natural, no rung', () => {
    for (let s = 0; s < 8; s++) {
      const r = rung(s, s * 30);
      expect(r.ok && toTick(r.credit, TICK, 'FLOOR').compare(r.credit)).toBe(0);
      expect(r.ok && asOrderPrice(r.credit)).toMatchObject({ net_limit: { currency: 'USD' }, price_effect: 'DEBIT' });
    }
    const noBid = venueQuoteOf(EXIT, answer([q(SHORT, '0.68', '0.72'), q(LONG, null, '0.53')]), NOW);
    if (!noBid.ok) throw new Error('not built');
    expect(ladderLimit(noBid.quote, 'CREDIT', usd('5.00'), TICK, { step: 1, elapsedMicros: 0n, maxMicros: MAX })).toMatchObject({ ok: false, code: 'EXIT_NO_VENUE_QUOTE' });
  });
});
