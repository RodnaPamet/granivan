// The Executor's fresh VenueQuote and the limit it derives (Step 1e item 8; §4.9, §6.4.5, D39,
// G5, G16, G19). Built from ibkr-orders' get_quotes answer, read on the order session just
// before the reservation; its bytes are stored in vendor_blob_ibkr and named in the send
// record (G43).
//
// Fitness (QUOTE_STALE otherwise): every leg answered exactly once on its full contract
// identity, class IBKR, quality ok, not plumbing_only (G16: such a record never sets a limit
// price), a bid and an ask, received within `quote_max_age_ms` by the process clock.
//
// Prices are in credit terms (SELL legs add, BUY legs subtract, × ratio): natural sells every
// bid and buys every ask, far the other way, mid halfway.
//
// - Entry limit: the fresh mid rounded to the tick toward the less favourable side for us
//   (a credit DOWN, so a credit never asks for more than the middle), then held inside the
//   ticket's band: above the ticket's net limit it is the net limit; below its worst price it
//   is LIMIT_OUTSIDE_BAND and nothing is sent.
// - Exit limit (the v0 start of §6.4.5's ladder; Step 1g2 builds the steps): EXIT_LADDER starts
//   at the mid rounded the same way, FLATTEN at the natural, PROFIT_TAKE (Step 1e2) is the
//   intent's own limit, which must sit on the tick; each still needs a fresh VenueQuote with a
//   mid. The policy: never pay more than
//   the width to close a credit entry, never accept less than zero to close a debit entry.
import { Dec, Instant, Price, canonicalJsonText } from '@granivan/core';
import type { GetQuotesOutput, Leg } from '@granivan/core/schemas/broker-contract.ts';
import type { VenueQuote } from '@granivan/core/schemas/validator.ts';
import type { z } from 'zod';
import type { Usd } from './arithmetic.ts';

export type QuotesAnswer = z.infer<typeof GetQuotesOutput>;
type LegForm = z.infer<typeof Leg>;

export const usd = (text: string): Price<Usd> => Price.parseAs('USD', { currency: 'USD', price: text });

/** A contract's identity: every field but its broker ids, as canonical JSON. */
export function contractIdentity(contract: object): string {
  const rest: Record<string, unknown> = { ...(contract as Record<string, unknown>) };
  delete rest['broker_ids'];
  return canonicalJsonText(rest);
}

export type QuoteBuild = { readonly ok: true; readonly quote: VenueQuote } | { readonly ok: false; readonly detail: string };

/** The VenueQuote of `legs` from one get_quotes answer, received at `receivedAt`. */
export function venueQuoteOf(legs: readonly LegForm[], answer: QuotesAnswer, receivedAt: Instant): QuoteBuild {
  const out: VenueQuote['legs'] = [];
  for (const [i, leg] of legs.entries()) {
    const id = contractIdentity(leg.contract);
    const hits = answer.option_quotes.filter((q) => contractIdentity(q.contract) === id);
    const q = hits[0];
    if (hits.length !== 1 || q === undefined) return { ok: false, detail: `leg ${String(i + 1)} answered ${String(hits.length)} times` };
    out.push({
      contract: leg.contract,
      side: leg.side,
      ratio: leg.ratio,
      bid: q.bid,
      ask: q.ask,
      quote_time: q.quote_time,
      src: q.src,
      feed: q.feed,
      licence: q.licence,
      quality: q.quality,
      receipt_time: q.receipt_time,
    });
    if (q.plumbing_only) return { ok: false, detail: `leg ${String(i + 1)} is plumbing_only` };
  }
  let natural: Price<Usd> | null = usd('0.00');
  let far: Price<Usd> | null = usd('0.00');
  for (const l of out) {
    if (l.bid === null || l.ask === null || natural === null || far === null) {
      natural = null;
      far = null;
      break;
    }
    const r = Dec.fromInteger(BigInt(l.ratio));
    const bid = usd(l.bid).times(r, usd(l.bid).scale, 'HALF_EVEN');
    const ask = usd(l.ask).times(r, usd(l.ask).scale, 'HALF_EVEN');
    natural = l.side === 'SELL' ? natural.plus(bid) : natural.minus(ask);
    far = l.side === 'SELL' ? far.plus(ask) : far.minus(bid);
  }
  let combination: VenueQuote['combination'] = { price_effect: 'CREDIT', natural: null, far: null, mid: null, width: null };
  if (natural !== null && far !== null) {
    const sum = natural.plus(far);
    const mid = sum.times(Dec.parse('0.5'), sum.scale + 1, 'HALF_EVEN');
    combination = { price_effect: 'CREDIT', natural: natural.text(), far: far.text(), mid: mid.text(), width: far.minus(natural).text() };
  }
  return {
    ok: true,
    quote: { schema_version: 1, src: 'ibkr', read_as_of: answer.as_of, receipt_time: receivedAt.toString(), currency: 'USD', legs: out, combination },
  };
}

/** The reasons a VenueQuote may not price an order at `now` (empty when it may). */
export function quoteProblems(q: VenueQuote, now: Instant, maxAgeMicros: bigint): string[] {
  const out: string[] = [];
  for (const [i, l] of q.legs.entries()) {
    const n = String(i + 1);
    if (l.licence !== 'IBKR') out.push(`leg ${n} is class ${l.licence}`);
    if (l.quality !== 'ok') out.push(`leg ${n} quality ${l.quality}`);
    if (l.bid === null || l.ask === null) out.push(`leg ${n} has no bid or ask`);
    if (now.microsSince(Instant.parse(l.receipt_time)) > maxAgeMicros) out.push(`leg ${n} is older than the limit`);
  }
  if (q.combination.mid === null) out.push('the combination has no mid');
  return out;
}

/** Rounds a credit-terms price to the tick: DOWN (toward less credit, more debit) or UP. */
export function toTick(p: Price<Usd>, tick: Price<Usd>, mode: 'FLOOR' | 'CEILING'): Price<Usd> {
  const ticks = p.value.dividedBy(tick.value, 0, mode);
  return Price.of('USD', ticks.times(tick.value), tick.scale);
}

/** A credit-terms price as an order's non-negative net limit and its effect. */
export function asOrderPrice(credit: Price<Usd>): { readonly net_limit: { currency: 'USD'; price: string }; readonly price_effect: 'CREDIT' | 'DEBIT' } {
  return { net_limit: { currency: 'USD', price: credit.abs().text() }, price_effect: credit.sign() < 0 ? 'DEBIT' : 'CREDIT' };
}

/** An order price (net limit and effect) in credit terms. */
export function creditOf(price: { readonly price: string }, effect: 'CREDIT' | 'DEBIT'): Price<Usd> {
  const p = usd(price.price);
  return effect === 'DEBIT' ? p.negated() : p;
}

export type EntryLimit = { readonly ok: true; readonly credit: Price<Usd>; readonly clamped: boolean } | { readonly ok: false; readonly detail: string };

/**
 * The entry limit in credit terms: the fresh mid DOWN to the tick, at most the ticket's net
 * limit, at least its worst price (else LIMIT_OUTSIDE_BAND). A ticket whose worst price is
 * above its net limit is outside every band.
 */
export function entryLimit(q: VenueQuote, ticketLimit: Price<Usd>, ticketWorst: Price<Usd>, tick: Price<Usd>): EntryLimit {
  if (q.combination.mid === null) return { ok: false, detail: 'no mid' };
  if (ticketWorst.compare(ticketLimit) > 0) return { ok: false, detail: 'the ticket worst price is above its net limit' };
  const fresh = toTick(usd(q.combination.mid), tick, 'FLOOR');
  if (fresh.compare(ticketWorst) < 0) return { ok: false, detail: `the fresh limit ${fresh.text()} is below the worst price ${ticketWorst.text()}` };
  if (fresh.compare(ticketLimit) > 0) return { ok: true, credit: ticketLimit, clamped: true };
  return { ok: true, credit: fresh, clamped: false };
}

export type ExitLimit = { readonly ok: true; readonly credit: Price<Usd> } | { readonly ok: false; readonly code: 'EXIT_NO_VENUE_QUOTE' | 'EXIT_PRICE_OUTSIDE_POLICY'; readonly detail: string };

/**
 * The exit limit in credit terms. `entryEffect` is the entry's price effect: closing a credit
 * entry may pay at most `width` (credit ≥ −width); closing a debit entry may not go below zero.
 */
export function exitLimit(
  q: VenueQuote,
  policy: 'EXIT_LADDER' | 'FLATTEN' | 'PROFIT_TAKE',
  entryEffect: 'CREDIT' | 'DEBIT',
  width: Price<Usd>,
  tick: Price<Usd>,
  given?: { readonly net_limit: { readonly price: string }; readonly price_effect: 'CREDIT' | 'DEBIT' },
): ExitLimit {
  if (q.combination.mid === null) return { ok: false, code: 'EXIT_NO_VENUE_QUOTE', detail: 'no price to start from' };
  if (policy === 'PROFIT_TAKE' && given === undefined) return { ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY', detail: 'a profit-take carries its own limit' };
  const start = policy === 'PROFIT_TAKE' && given !== undefined ? creditOf(given.net_limit, given.price_effect) : usd((policy === 'FLATTEN' ? q.combination.natural : q.combination.mid) ?? '0');
  if (policy === 'FLATTEN' && q.combination.natural === null) return { ok: false, code: 'EXIT_NO_VENUE_QUOTE', detail: 'no price to start from' };
  const credit = toTick(start, tick, 'FLOOR');
  if (policy === 'PROFIT_TAKE' && credit.compare(start) !== 0) return { ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY', detail: `the profit-take ${start.text()} is not on the tick` };
  const floor = entryEffect === 'CREDIT' ? width.negated() : usd('0.00');
  if (credit.compare(floor) < 0) return { ok: false, code: 'EXIT_PRICE_OUTSIDE_POLICY', detail: `${credit.text()} is below ${floor.text()}` };
  return { ok: true, credit };
}

/** Step 1g2 (§6.4.5): where one rung of the exit price ladder stands. */
export interface LadderRung {
  /** The rung's number: 0 for the first order, one more for each reprice. */
  readonly step: number;
  /** Since the ladder's first order, on the database clock. */
  readonly elapsedMicros: bigint;
  /** `exit_max_min` in microseconds: the ladder is at the natural by then. */
  readonly maxMicros: bigint;
}

/** A credit-terms price as a whole number of ticks (rounded as `mode`). */
const ticksOf = (p: Price<Usd>, tick: Price<Usd>, mode: 'FLOOR' | 'CEILING'): bigint => p.value.dividedBy(tick.value, 0, mode).toUnscaled(0);

/**
 * The exit ladder's limit at one rung, in credit terms (Step 1g2 item 5; §6.4.5). It starts at
 * the fresh mid (rounded to the tick toward the natural, as the first exit limit is) and steps
 * toward the natural: at least one tick per rung, and at least the share of the way that the
 * time since the first order is of `exit_max_min`, so it reaches the natural within
 * `exit_max_min` however many rungs there were. It never goes past the natural (rounded to the
 * tick toward the mid), and never past the policy's floor: closing a credit entry pays at most
 * the width (credit ≥ −width), closing a debit entry accepts at least zero. A rung below the
 * floor is held at the floor (`clamped`), never refused: the floor is the most the exit may
 * pay, and a limit there still closes. Each rung reads a fresh VenueQuote: the mid and the
 * natural are the quote's now, not the first order's.
 */
export function ladderLimit(
  q: VenueQuote,
  entryEffect: 'CREDIT' | 'DEBIT',
  width: Price<Usd>,
  tick: Price<Usd>,
  rung: LadderRung,
): { readonly ok: true; readonly credit: Price<Usd>; readonly atNatural: boolean; readonly clamped: boolean } | { readonly ok: false; readonly code: 'EXIT_NO_VENUE_QUOTE'; readonly detail: string } {
  if (q.combination.mid === null || q.combination.natural === null) return { ok: false, code: 'EXIT_NO_VENUE_QUOTE', detail: 'no mid or natural to ladder between' };
  const start = ticksOf(usd(q.combination.mid), tick, 'FLOOR');
  const natural = ticksOf(usd(q.combination.natural), tick, 'CEILING');
  const span = start > natural ? start - natural : 0n;
  const elapsed = rung.elapsedMicros < 0n ? 0n : rung.elapsedMicros;
  let byTime = span;
  if (rung.maxMicros > 0n && elapsed < rung.maxMicros) byTime = (span * elapsed + rung.maxMicros - 1n) / rung.maxMicros;
  const steps = BigInt(Math.max(0, Math.trunc(rung.step)));
  const moved = (steps > byTime ? steps : byTime) > span ? span : steps > byTime ? steps : byTime;
  const priceTicks = start - moved;
  let credit = Price.of('USD', Dec.fromInteger(priceTicks).times(tick.value), tick.scale);
  const floor = entryEffect === 'CREDIT' ? width.negated() : usd('0.00');
  let clamped = false;
  if (credit.compare(floor) < 0) {
    credit = toTick(floor, tick, 'CEILING');
    clamped = true;
  }
  return { ok: true, credit, atNatural: moved === span, clamped };
}
