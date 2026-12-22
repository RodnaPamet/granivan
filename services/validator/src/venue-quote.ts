// The VenueQuote (Step 1d item 4; §4.9, D39, G19): the venue's own quote of each leg and of
// the combination, built from ibkr-read's get_quotes answer at check time. Every leg must be
// answered exactly once, matched on its full contract identity (its broker ids aside); a
// leg the answer lacks is a failed read, never an empty quote (G18). The combination is in
// credit terms: SELL legs add, BUY legs subtract, each × its ratio. `natural` sells every
// bid and buys every ask, `far` the other way, `mid` halfway; `width` is far − natural.
// Any leg without a bid or an ask leaves them null (QUOTE_STALE refuses it, never a zero).
import { Dec, canonicalJsonText, type Instant, type Price } from '@granivan/core';
import type { GetQuotesOutput, LegContract } from '@granivan/core/schemas/broker-contract.ts';
import type { VenueQuote } from '@granivan/core/schemas/validator.ts';
import type { z } from 'zod';
import type { Usd } from './arithmetic.ts';
import { usdPrice } from './policy.ts';

export type QuotesAnswer = z.infer<typeof GetQuotesOutput>;
type Contract = z.infer<typeof LegContract> | { readonly broker_ids: Record<string, string> };

export interface QuotedLeg {
  readonly contract: z.infer<typeof LegContract>;
  readonly side: 'BUY' | 'SELL';
  readonly ratio: number;
}

/** A contract's identity: every field but its broker ids, as canonical JSON. */
export function identityOf(contract: Contract): string {
  const rest: Record<string, unknown> = { ...(contract as Record<string, unknown>) };
  delete rest['broker_ids'];
  return canonicalJsonText(rest);
}

const HALF = Dec.parse('0.5');

export type VenueQuoteBuild = { readonly ok: true; readonly quote: VenueQuote } | { readonly ok: false; readonly code: 'QUOTE_MISSING'; readonly detail: string };

export function buildVenueQuote(legs: readonly QuotedLeg[], answer: QuotesAnswer, receivedAt: Instant): VenueQuoteBuild {
  const out: VenueQuote['legs'] = [];
  for (const leg of legs) {
    const id = identityOf(leg.contract);
    const hits = answer.option_quotes.filter((q) => identityOf(q.contract) === id);
    const q = hits[0];
    if (hits.length !== 1 || q === undefined) return { ok: false, code: 'QUOTE_MISSING', detail: `a leg was answered ${String(hits.length)} times` };
    if (q.currency !== 'USD') return { ok: false, code: 'QUOTE_MISSING', detail: 'a leg was quoted in another currency' };
    out.push({
      // The contract as ibkr-read answered it (its IBKR conId merged in), the order's identity.
      contract: { ...leg.contract, broker_ids: { ...leg.contract.broker_ids, ...(q.contract.broker_ids as Record<string, string>) } },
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
  }
  return {
    ok: true,
    quote: {
      schema_version: 1,
      src: 'ibkr',
      read_as_of: answer.as_of,
      receipt_time: receivedAt.toString(),
      currency: 'USD',
      legs: out,
      combination: combinationOf(out),
    },
  };
}

function combinationOf(legs: VenueQuote['legs']): VenueQuote['combination'] {
  let natural: Price<Usd> | null = usdPrice('0');
  let far: Price<Usd> | null = usdPrice('0');
  for (const l of legs) {
    if (l.bid === null || l.ask === null || natural === null || far === null) {
      natural = null;
      far = null;
      continue;
    }
    const r = Dec.fromInteger(BigInt(l.ratio));
    const bid = usdPrice(l.bid);
    const ask = usdPrice(l.ask);
    const bidR = bid.times(r, bid.scale, 'HALF_EVEN');
    const askR = ask.times(r, ask.scale, 'HALF_EVEN');
    natural = l.side === 'SELL' ? natural.plus(bidR) : natural.minus(askR);
    far = l.side === 'SELL' ? far.plus(askR) : far.minus(bidR);
  }
  if (natural === null || far === null) return { price_effect: 'CREDIT', natural: null, far: null, mid: null, width: null };
  const sum = natural.plus(far);
  const mid = sum.times(HALF, sum.scale + 1, 'HALF_EVEN');
  return { price_effect: 'CREDIT', natural: natural.text(), far: far.text(), mid: mid.text(), width: far.minus(natural).text() };
}
