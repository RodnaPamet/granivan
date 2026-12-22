// The signer's own broker re-read (Step 1d item 4; §3.5, §6.3): the one file of the
// Validator that reads ibkr-read, the client `validator-signer-account-and-venue-quotes`
// that tests/guards/ibkr-read-clients-are-declared.test.ts declares. It calls the account,
// the positions, the open orders and one quote of every leg; the account, positions and
// orders are OWN, the quotes IBKR (D39), stored by run.ts in vendor_blob_ibkr (G43).
//
// A leg the Observer picked from Alpaca's chain carries no IBKR conId, and ibkr-read quotes
// by conId only. So when any leg lacks one, the legs are first sent to ibkr-read's
// `resolve_contracts` (the owner's ruling of 2026-12-22: "Add it to ibkr-read, in 1b0"),
// and the contracts it answers, each with IBKR's conId, are the ones quoted; the VenueQuote
// and so the ticket carry them. A lookup that fails is the VenueQuote's failure with its
// code; an answer that does not name one IBKR conId for each leg, with the leg's own terms
// in the leg's place, is IBKR_CONTRACT_ID_ABSENT. Never a guessed conId.
//
// One connection per Proposal, through the MCP client's start gate (every tool pinned, the
// four it needs present); every call has its deadline and is never repeated (G7). A refusal,
// a timeout or an answer out of shape is that part's failure with its code, and the
// evaluator refuses BROKER_READ_FAILED: never an empty account, book or quote (G18).
// ibkr-read answers BROKER_CALL_FAILED for a failed read (Step 1b0).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { codeOf, type Instant } from '@granivan/core';
import { BrokerClient, parseBrokerToolPins, type BrokerToolPin } from '@granivan/core/src/mcp/broker-client.ts';
import { JsonRpcConnection } from '@granivan/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '@granivan/core/src/mcp/tcp.ts';
import type { BrokerToolName } from '@granivan/core/schemas/broker-tools.ts';
import type { Candidate } from '@granivan/core/schemas/analyzer.ts';
import type { ResolveContractsOutput } from '@granivan/core/schemas/broker-contract.ts';
import type { z } from 'zod';
import type { BrokerReread, ReadPart } from './evaluate.ts';
import { buildVenueQuote, identityOf, type QuotedLeg, type QuotesAnswer } from './venue-quote.ts';

/** The tools the signer calls; the start gate refuses a service without them. */
export const VALIDATOR_IBKR_READ_TOOLS = ['get_account', 'get_positions', 'get_open_orders', 'get_quotes', 'resolve_contracts'] as const satisfies readonly BrokerToolName[];

export interface IbkrReadEndpoint {
  readonly host: string;
  readonly port: number;
  readonly connectTimeoutMs: number;
  readonly callTimeoutMs: number;
}

/** What the evaluator needs from a re-read, less the VenueQuote's hash (run.ts stores its bytes). */
export type Reread = Omit<BrokerReread, 'venueQuoteSha256'>;

/** Reads once for one Proposal's legs; `receivedAt` stamps the VenueQuote's receipt (the process clock). */
export type BrokerRereader = (legs: readonly Candidate['legs'][number][], receivedAt: () => Instant) => Promise<Reread>;

/** The reviewed tool pins (packages/core/schemas/generated/broker-tools.json). */
export function brokerToolPins(): ReadonlyMap<string, BrokerToolPin> {
  const file = createRequire(import.meta.url).resolve('@granivan/core/schemas/generated/broker-tools.json');
  return parseBrokerToolPins(readFileSync(file, 'utf8'));
}

const failed = (code: string): { ok: false; code: string } => ({ ok: false, code });

async function part<T>(client: BrokerClient, name: BrokerToolName, args: unknown): Promise<ReadPart<T>> {
  try {
    const r = await client.call(name, args);
    return r.ok ? { ok: true, value: r.value as T } : failed(r.code);
  } catch (err) {
    return failed(codeOf(err) ?? 'BROKER_CALL_FAILED');
  }
}

/** A re-read over a connected client (exported for tests that bring their own client). */
export async function rereadWith(client: BrokerClient, legs: readonly Candidate['legs'][number][], receivedAt: () => Instant): Promise<Reread> {
  const account = await part<Extract<Reread['account'], { ok: true }>['value']>(client, 'get_account', {});
  const positions = await part<Extract<Reread['positions'], { ok: true }>['value']>(client, 'get_positions', {});
  const openOrders = await part<Extract<Reread['openOrders'], { ok: true }>['value']>(client, 'get_open_orders', {});
  if (legs.length === 0) return { account, positions, openOrders, venueQuote: failed('IBKR_CONTRACT_ID_ABSENT') };
  // ibkr-read quotes a contract by its IBKR conId only: a leg without one is resolved first.
  let contracts: readonly QuotedLeg['contract'][] = legs.map((l) => l.contract as QuotedLeg['contract']);
  if (contracts.some((c) => typeof c.broker_ids['ibkr'] !== 'string')) {
    const resolved = await part<z.infer<typeof ResolveContractsOutput>>(client, 'resolve_contracts', { contracts });
    if (!resolved.ok) return { account, positions, openOrders, venueQuote: resolved };
    const answered = resolved.value.contracts;
    const asked = contracts;
    const each = answered.length === asked.length && answered.every((c, i) => asked[i] !== undefined && identityOf(c) === identityOf(asked[i]) && typeof c.broker_ids['ibkr'] === 'string');
    if (!each) return { account, positions, openOrders, venueQuote: failed('IBKR_CONTRACT_ID_ABSENT') };
    contracts = answered;
  }
  const quotes = await part<QuotesAnswer>(client, 'get_quotes', { contracts, underlyings: [] });
  if (!quotes.ok) return { account, positions, openOrders, venueQuote: quotes };
  const quoted: QuotedLeg[] = legs.map((l, i) => ({ contract: contracts[i] as QuotedLeg['contract'], side: l.side, ratio: l.ratio }));
  const built = buildVenueQuote(quoted, quotes.value, receivedAt());
  return { account, positions, openOrders, venueQuote: built.ok ? { ok: true, value: built.quote } : failed(built.code) };
}

/** Connects once per Proposal over TCP through the start gate; a failed connect fails every part. */
export function tcpRereader(endpoint: IbkrReadEndpoint, pins: ReadonlyMap<string, BrokerToolPin>, clientName: string): BrokerRereader {
  return async (legs, receivedAt) => {
    let client: BrokerClient;
    try {
      const transport = await tcpTransport(endpoint.host, endpoint.port, endpoint.connectTimeoutMs);
      client = await BrokerClient.connect(new JsonRpcConnection(transport), { pins, needed: VALIDATOR_IBKR_READ_TOOLS, timeoutMs: endpoint.callTimeoutMs, clientName });
    } catch (err) {
      const code = codeOf(err) ?? 'BROKER_CALL_FAILED';
      return { account: failed(code), positions: failed(code), openOrders: failed(code), venueQuote: failed(code) };
    }
    try {
      return await rereadWith(client, legs, receivedAt);
    } finally {
      await client.close().catch(() => undefined);
    }
  };
}
