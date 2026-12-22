// The Observer's market-data client (Step 1c item 1; §3.5): the one worker file that reads
// alpaca-read, and only its two market-data tools, get_option_chain and get_quotes. It is
// the client `observer-chain-and-quotes` that tests/guards/alpaca-read-clients-are-declared.test.ts
// declares. The worker reads no account, position or order tool from any broker service
// (tests/guards/worker-reads-no-broker-account-position-or-order-tool.test.ts): those come
// from the reconciled records (./reconciled.ts).
//
// One connection per cycle, through the MCP client's start gate (every tool pinned, the two
// it needs present); each call has its deadline and is never repeated (G7). A refused,
// failed or empty answer is a missing input, never an empty or zero value (G18): the cycle
// is refused SNAPSHOT_INPUT_MISSING before it writes anything. Each answer keeps the bytes
// it arrived as (the canonical text of its structuredContent, which the client checks equal
// to its text content), so the cycle can store them in vendor_blob under their licence class
// (item 10).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { GranivanError, canonicalJsonText, codeOf } from '@granivan/core';
import { BrokerClient, parseBrokerToolPins, type BrokerToolPin } from '@granivan/core/src/mcp/broker-client.ts';
import { JsonRpcConnection } from '@granivan/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '@granivan/core/src/mcp/tcp.ts';
import type { BrokerToolName } from '@granivan/core/schemas/broker-tools.ts';
import type { GetMarketHoursOutput } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';
import { chainOfAnswer, underlyingOfAnswer, type ChainAnswer, type UnderlyingAnswer } from './market-answers.ts';

/** The tools this client calls; the start gate refuses a service without them. */
export const OBSERVER_MARKET_DATA_TOOLS = ['get_option_chain', 'get_quotes'] as const satisfies readonly BrokerToolName[];

/**
 * Step 1g0: the daily calendar check's one tool, on its own connection (the client
 * `worker-market-hours` of tests/guards/alpaca-read-clients-are-declared.test.ts). The broker's
 * hours are compared with the session table and never adopted.
 */
export const CALENDAR_MARKET_HOURS_TOOLS = ['get_market_hours'] as const satisfies readonly BrokerToolName[];

export type MarketHoursAnswer = z.infer<typeof GetMarketHoursOutput>;

/** One day's hours as alpaca-read states them; a refusal, a failure or another day's answer is a failed read. */
export type MarketHoursConnector = (date: string) => Promise<MarketHoursAnswer>;

export type { ChainAnswer, UnderlyingAnswer } from './market-answers.ts';

/** An answer and the bytes it arrived as. */
export interface MarketDataRead<T> {
  readonly value: T;
  readonly bytes: Uint8Array;
}

export interface MarketDataSession {
  /** One expiry's chain slice; refused when the service refuses, fails or answers no entry. */
  chain(underlying: string, expiry: string): Promise<MarketDataRead<ChainAnswer>>;
  /** The underlying's quote; refused when absent, or when its bid or ask is missing. */
  underlying(symbol: string): Promise<MarketDataRead<UnderlyingAnswer>>;
  close(): Promise<void>;
}

export type MarketDataConnector = () => Promise<MarketDataSession>;

export interface MarketDataEndpoint {
  readonly host: string;
  readonly port: number;
  readonly connectTimeoutMs: number;
  readonly callTimeoutMs: number;
}

const missing = (what: string): GranivanError => new GranivanError('SNAPSHOT_INPUT_MISSING', what);

/** The reviewed tool pins (packages/core/schemas/generated/broker-tools.json). */
export function brokerToolPins(): ReadonlyMap<string, BrokerToolPin> {
  const file = createRequire(import.meta.url).resolve('@granivan/core/schemas/generated/broker-tools.json');
  return parseBrokerToolPins(readFileSync(file, 'utf8'));
}

const bytesOf = (value: unknown): Uint8Array => new TextEncoder().encode(canonicalJsonText(value));

/** A session over a connected client (exported for tests that bring their own client). */
export function marketDataSession(client: BrokerClient): MarketDataSession {
  return {
    async chain(underlying, expiry) {
      let r;
      try {
        r = await client.call('get_option_chain', { underlying, expiry });
      } catch (err) {
        throw missing(`the ${expiry} chain: ${codeOf(err) ?? 'BROKER_CALL_FAILED'}`);
      }
      if (!r.ok) throw missing(`the ${expiry} chain: the service answered ${r.code}`);
      return { value: chainOfAnswer(r.value, underlying, expiry), bytes: bytesOf(r.value) };
    },
    async underlying(symbol) {
      let r;
      try {
        r = await client.call('get_quotes', { contracts: [], underlyings: [symbol] });
      } catch (err) {
        throw missing(`the ${symbol} quote: ${codeOf(err) ?? 'BROKER_CALL_FAILED'}`);
      }
      if (!r.ok) throw missing(`the ${symbol} quote: the service answered ${r.code}`);
      // The stored bytes are the whole answer as delivered; the record is its one quote.
      return { value: underlyingOfAnswer(r.value, symbol), bytes: bytesOf(r.value) };
    },
    close: () => client.close(),
  };
}

/** Connects once per cycle over TCP through the start gate; a failure is a missing input. */
export function tcpMarketData(endpoint: MarketDataEndpoint, pins: ReadonlyMap<string, BrokerToolPin>, clientName: string): MarketDataConnector {
  return async () => {
    let client: BrokerClient;
    try {
      const transport = await tcpTransport(endpoint.host, endpoint.port, endpoint.connectTimeoutMs);
      client = await BrokerClient.connect(new JsonRpcConnection(transport), {
        pins,
        needed: OBSERVER_MARKET_DATA_TOOLS,
        timeoutMs: endpoint.callTimeoutMs,
        clientName,
      });
    } catch (err) {
      throw missing(`the market-data service: ${codeOf(err) ?? 'BROKER_CALL_FAILED'}`);
    }
    return marketDataSession(client);
  };
}

const hoursFailed = (what: string): GranivanError => new GranivanError('BROKER_READ_FAILED', `the market hours: ${what}`);

/** One day's market hours over a connected client (exported for tests that bring their own client). */
export async function marketHoursOf(client: Pick<BrokerClient, 'call'>, date: string): Promise<MarketHoursAnswer> {
  let r;
  try {
    r = await client.call('get_market_hours', { date });
  } catch (err) {
    throw hoursFailed(codeOf(err) ?? 'BROKER_CALL_FAILED');
  }
  if (!r.ok) throw hoursFailed(`the service answered ${r.code}`);
  const value: MarketHoursAnswer = r.value;
  if (value.date !== date) throw hoursFailed('the answer is for another day');
  if (value.is_open !== (value.open !== null && value.close !== null)) throw hoursFailed('an open day without its hours, or a closed day with hours');
  return value;
}

/** Connects once per check over TCP through the start gate, reads one day, and closes. */
export function tcpMarketHours(endpoint: MarketDataEndpoint, pins: ReadonlyMap<string, BrokerToolPin>, clientName: string): MarketHoursConnector {
  return async (date) => {
    let client: BrokerClient;
    try {
      const transport = await tcpTransport(endpoint.host, endpoint.port, endpoint.connectTimeoutMs);
      client = await BrokerClient.connect(new JsonRpcConnection(transport), {
        pins,
        needed: CALENDAR_MARKET_HOURS_TOOLS,
        timeoutMs: endpoint.callTimeoutMs,
        clientName,
      });
    } catch (err) {
      throw hoursFailed(`the market-data service: ${codeOf(err) ?? 'BROKER_CALL_FAILED'}`);
    }
    try {
      return await marketHoursOf(client, date);
    } finally {
      await client.close().catch(() => undefined);
    }
  };
}
