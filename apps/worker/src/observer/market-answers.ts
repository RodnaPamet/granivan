// The Observer's two market-data answers as values (Step 1c's checks, moved here in Step 1f so
// the replay can read a recorded answer with exactly the checks the live read used). Pure:
// it imports no broker client, so apps/console can load it.
import { GranivanError, parseJson } from '@granivan/core';
import { GetOptionChainOutput, GetQuotesOutput } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';

export type ChainAnswer = z.infer<typeof GetOptionChainOutput>;
export type UnderlyingAnswer = z.infer<typeof GetQuotesOutput>['underlying_quotes'][number];

const missing = (what: string): GranivanError => new GranivanError('SNAPSHOT_INPUT_MISSING', what);

/** get_option_chain's answer for one slice, checked: no entry, or another slice, is a missing input. */
export function chainOfAnswer(value: ChainAnswer, underlying: string, expiry: string): ChainAnswer {
  if (value.entries.length === 0) throw missing(`the ${expiry} chain: the service answered no entry`);
  if (value.underlying !== underlying || value.expiry !== expiry) throw missing(`the ${expiry} chain: the answer is for another slice`);
  return value;
}

/** The underlying's one quote of a get_quotes answer, checked: none, two, or a missing side is a missing input. */
export function underlyingOfAnswer(value: z.infer<typeof GetQuotesOutput>, symbol: string): UnderlyingAnswer {
  const quotes = value.underlying_quotes.filter((q) => q.symbol === symbol);
  const q = quotes[0];
  if (quotes.length !== 1 || q === undefined) throw missing(`the ${symbol} quote: the service answered ${String(quotes.length)} quotes`);
  if (q.bid === null || q.ask === null) throw missing(`the ${symbol} quote: its bid or ask is missing`);
  return q;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * A recorded answer's bytes back to the value the cycle used (Step 1f, replay): parsed,
 * held to the tool's output schema, and checked as the session checks it. Anything else is
 * a missing input.
 */
export function parseRecordedRead(tool: 'get_option_chain' | 'get_quotes', underlying: string, expiry: string | null, bytes: Uint8Array): ChainAnswer | UnderlyingAnswer {
  let json: unknown;
  try {
    json = parseJson(decoder.decode(bytes));
  } catch {
    throw missing(`the recorded ${tool} answer is not JSON`);
  }
  if (tool === 'get_option_chain') {
    const p = GetOptionChainOutput.safeParse(json);
    if (!p.success || expiry === null) throw missing('the recorded chain answer fails its schema');
    return chainOfAnswer(p.data, underlying, expiry);
  }
  const p = GetQuotesOutput.safeParse(json);
  if (!p.success) throw missing('the recorded quotes answer fails its schema');
  return underlyingOfAnswer(p.data, underlying);
}
