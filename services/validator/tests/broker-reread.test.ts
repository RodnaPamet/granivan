// The signer's broker re-read (Step 1d item 4) over a scripted ibkr-read: the owner's ruling
// of 2026-12-22 ("Add it to ibkr-read, in 1b0"). A leg the Observer picked from Alpaca's
// chain carries no IBKR conId; the re-read resolves it with ibkr-read's resolve_contracts
// before it quotes, quotes the contracts IBKR named, and the VenueQuote (so the ticket)
// carries each leg's conId. A failed lookup, or an answer that does not give each leg its
// own conId, fails the VenueQuote: never a guessed conId, never a quote by terms (G18).
// Every call is sent once (G7).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { canonicalJsonText, Instant } from '@granivan/core';
import { BrokerClient, MCP_PROTOCOL_VERSION, parseBrokerToolPins } from '@granivan/core/src/mcp/broker-client.ts';
import { JsonRpcConnection, type LineTransport } from '@granivan/core/src/mcp/json-rpc.ts';
import { rereadWith, VALIDATOR_IBKR_READ_TOOLS, type Reread } from '../src/broker-reread.ts';
import { seedContract } from './scenario.ts';

type Json = Record<string, unknown>;

const PINS_TEXT = readFileSync(path.resolve(__dirname, '../../../packages/core/schemas/generated/broker-tools.json'), 'utf8');
const PINS = parseBrokerToolPins(PINS_TEXT);
const DEFINITIONS = (JSON.parse(PINS_TEXT) as { tools: { definition: Json }[] }).tools.map((t) => t.definition);
const AT = '2026-12-14T15:00:00.000000Z';
const RECEIVED = Instant.parse(AT);

const ok = (structuredContent: unknown) => ({ content: [{ type: 'text', text: canonicalJsonText(structuredContent) }], structuredContent, isError: false });
const err = (code: string) => {
  const body = { code, detail: 'scripted' };
  return { content: [{ type: 'text', text: canonicalJsonText(body) }], structuredContent: body, isError: true };
};

/** A leg's contract as Alpaca's chain gives it: its terms and Alpaca's id, no IBKR conId. */
function alpacaOnly(strike: string): Json {
  const c = seedContract(strike);
  const ids = c['broker_ids'] as Record<string, string>;
  return { ...c, broker_ids: { alpaca: ids['alpaca'] as string } };
}

const withIbkr = (c: Json, conId: string): Json => ({ ...c, broker_ids: { ...(c['broker_ids'] as Json), ibkr: conId } });

const LEGS = () => [
  { contract: alpacaOnly('590.000'), side: 'SELL' as const, ratio: 1, position_intent: 'OPEN' as const },
  { contract: alpacaOnly('585.000'), side: 'BUY' as const, ratio: 1, position_intent: 'OPEN' as const },
];

const ACCOUNT = {
  broker: 'ibkr',
  as_of: AT,
  account_ref: 'paper-main',
  currency: 'USD',
  cash: { amount: '25000.00', currency: 'USD' },
  net_liquidation: { amount: '25075.00', currency: 'USD' },
  options_buying_power: { amount: '20000.00', currency: 'USD' },
  options_level: null,
  licence: 'OWN',
};

function quoteOf(contract: unknown): Json {
  return {
    contract,
    currency: 'USD',
    bid: '1.10',
    ask: '1.20',
    bid_size: '10',
    ask_size: '10',
    quote_time: null,
    src: 'ibkr',
    feed: 'ibkr_realtime',
    licence: 'IBKR',
    quality: 'ok',
    plumbing_only: false,
    receipt_time: AT,
  };
}

type Resolver = (contracts: Json[]) => unknown;

/** ibkr-read as scripted here: every tools/call recorded, the lookup as `resolve` says. */
function ibkrRead(resolve: Resolver): { transport: LineTransport; calls: { name: string; args: Json }[] } {
  const listeners: ((l: string) => void)[] = [];
  const calls: { name: string; args: Json }[] = [];
  const answer = (name: string, args: Json): unknown => {
    if (name === 'get_account') return ok(ACCOUNT);
    if (name === 'get_positions') return ok({ broker: 'ibkr', as_of: AT, positions: [] });
    if (name === 'get_open_orders') return ok({ broker: 'ibkr', as_of: AT, orders: [] });
    if (name === 'resolve_contracts') return resolve(args['contracts'] as Json[]);
    if (name === 'get_quotes') {
      const asked = args['contracts'] as Json[];
      // ibkr-read quotes by conId only: a contract without one is refused, as it is there.
      if (asked.some((c) => typeof (c['broker_ids'] as Json)['ibkr'] !== 'string')) return err('BROKER_REQUEST_INVALID');
      return ok({ broker: 'ibkr', as_of: AT, option_quotes: asked.map(quoteOf), underlying_quotes: [] });
    }
    return err('BROKER_REQUEST_INVALID');
  };
  const transport: LineTransport = {
    send(line) {
      const msg = JSON.parse(line) as { id?: number; method: string; params: Json };
      if (msg.id === undefined) return;
      let result: unknown;
      if (msg.method === 'initialize') result = { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ibkr-read', version: '0' } };
      else if (msg.method === 'tools/list') result = { tools: DEFINITIONS };
      else {
        const name = msg.params['name'] as string;
        const args = msg.params['arguments'] as Json;
        calls.push({ name, args });
        result = answer(name, args);
      }
      const reply = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
      queueMicrotask(() => listeners.forEach((l) => l(reply)));
    },
    onLine: (l) => listeners.push(l),
    onClose: () => undefined,
    close: async () => undefined,
  };
  return { transport, calls };
}

async function reread(resolve: Resolver, legs = LEGS()): Promise<{ result: Reread; calls: { name: string; args: Json }[] }> {
  const s = ibkrRead(resolve);
  const client = await BrokerClient.connect(new JsonRpcConnection(s.transport), { pins: PINS, needed: VALIDATOR_IBKR_READ_TOOLS, timeoutMs: 500, clientName: 'test' });
  try {
    return { result: await rereadWith(client, legs as never, () => RECEIVED), calls: s.calls };
  } finally {
    await client.close();
  }
}

/** IBKR's answer: each contract with its conId (590 → 700590, 585 → 700585). */
const conIds: Resolver = (contracts) =>
  ok({ broker: 'ibkr', as_of: AT, contracts: contracts.map((c) => withIbkr(c, `700${String(((c['strike'] as Json)['price'] as string).slice(0, 3))}`)) });

const names = (calls: { name: string }[]) => calls.map((c) => c.name);

test('a leg without an IBKR conId is resolved, then quoted by the conId IBKR named, and the VenueQuote carries it', async () => {
  const { result, calls } = await reread(conIds);
  expect(names(calls)).toEqual(['get_account', 'get_positions', 'get_open_orders', 'resolve_contracts', 'get_quotes']);
  // The lookup was asked for the legs as picked, with no conId.
  expect((calls[3]?.args['contracts'] as Json[]).map((c) => c['broker_ids'])).toEqual(LEGS().map((l) => l.contract['broker_ids']));
  // The quote was asked by the conIds IBKR named.
  expect((calls[4]?.args['contracts'] as Json[]).map((c) => (c['broker_ids'] as Json)['ibkr'])).toEqual(['700590', '700585']);
  expect(result.venueQuote.ok).toBe(true);
  if (!result.venueQuote.ok) return;
  expect(result.venueQuote.value.legs.map((l) => (l.contract.broker_ids as Json)['ibkr'])).toEqual(['700590', '700585']);
  expect(result.venueQuote.value.legs.map((l) => (l.contract.broker_ids as Json)['alpaca'])).toEqual(LEGS().map((l) => (l.contract['broker_ids'] as Json)['alpaca']));
});

test('legs that already carry their IBKR conIds are quoted without a lookup', async () => {
  const legs = LEGS().map((l, i) => ({ ...l, contract: withIbkr(l.contract, i === 0 ? '700590' : '700585') }));
  const { result, calls } = await reread(() => {
    throw new Error('not asked');
  }, legs);
  expect(names(calls)).toEqual(['get_account', 'get_positions', 'get_open_orders', 'get_quotes']);
  expect(result.venueQuote.ok).toBe(true);
});

test.each(['BROKER_CALL_FAILED', 'BROKER_REQUEST_INVALID'])('a lookup ibkr-read refuses with %s fails the VenueQuote with that code and quotes nothing', async (code) => {
  const { result, calls } = await reread(() => err(code));
  expect(result.venueQuote).toEqual({ ok: false, code });
  expect(names(calls)).not.toContain('get_quotes');
  expect(names(calls).filter((n) => n === 'resolve_contracts')).toHaveLength(1);
});

test.each<[string, Resolver]>([
  ['one leg fewer', (cs) => ok({ broker: 'ibkr', as_of: AT, contracts: cs.slice(0, 1).map((c) => withIbkr(c, '700590')) })],
  ['the legs in another order', (cs) => ok({ broker: 'ibkr', as_of: AT, contracts: [...cs].reverse().map((c, i) => withIbkr(c, String(700000 + i))) })],
  ['other terms for a leg', (cs) => ok({ broker: 'ibkr', as_of: AT, contracts: cs.map((c) => withIbkr({ ...c, right: 'CALL' }, '700001')) })],
  ['no IBKR conId for a leg', (cs) => ok({ broker: 'ibkr', as_of: AT, contracts: cs })],
])('an answer with %s is IBKR_CONTRACT_ID_ABSENT and nothing is quoted', async (_name, resolve) => {
  const { result, calls } = await reread(resolve);
  expect(result.venueQuote).toEqual({ ok: false, code: 'IBKR_CONTRACT_ID_ABSENT' });
  expect(names(calls)).not.toContain('get_quotes');
});
