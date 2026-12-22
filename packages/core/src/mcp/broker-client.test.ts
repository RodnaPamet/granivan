// Step 1a: the broker MCP client against a scripted in-memory server. The gate refuses an
// unclassified tool, a drifted definition, a readOnlyHint flip, an unapproved pin and a
// missing tool; a call is checked before sending and after answering, and never retried.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { canonicalJsonText } from '../canonical-json.ts';
import { codeOf } from '../errors.ts';
import { BrokerClient, classifyTool, CLIENT_TOKEN_META, MCP_PROTOCOL_VERSION, parseBrokerToolPins, type BrokerClientOptions } from './broker-client.ts';
import { JsonRpcConnection, type LineTransport } from './json-rpc.ts';

const PINS_TEXT = readFileSync(path.resolve(__dirname, '../../schemas/generated/broker-tools.json'), 'utf8');
const PINS = parseBrokerToolPins(PINS_TEXT);
const DEFINITIONS = (JSON.parse(PINS_TEXT) as { tools: { definition: Record<string, unknown> }[] }).tools.map((t) => t.definition);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const ACCOUNT = {
  broker: 'alpaca',
  as_of: '2026-12-12T15:00:00.000000Z',
  account_ref: 'PA-TEST',
  currency: 'USD',
  cash: { amount: '5000.00', currency: 'USD' },
  net_liquidation: { amount: '5000.00', currency: 'USD' },
  options_buying_power: { amount: '5000.00', currency: 'USD' },
  options_level: 3,
  licence: 'OWN',
};

interface Script {
  tools?: unknown[];
  protocolVersion?: string;
  /** Every initialize's params, as the server received them. */
  inits?: Record<string, unknown>[];
  call?: (name: string, args: unknown) => unknown;
  silent?: boolean;
}

/** A transport whose far end is a scripted MCP server; counts every tools/call it receives. */
function scripted(script: Script): { transport: LineTransport; calls: { name: string; args: unknown }[]; reply: (line: string) => void } {
  const lineListeners: ((l: string) => void)[] = [];
  const calls: { name: string; args: unknown }[] = [];
  const reply = (line: string) => queueMicrotask(() => lineListeners.forEach((l) => l(line)));
  const transport: LineTransport = {
    send(line) {
      const msg = JSON.parse(line) as { id?: number; method: string; params: Record<string, unknown> };
      if (msg.id === undefined) return;
      let result: unknown;
      if (msg.method === 'initialize') script.inits?.push(msg.params);
      if (msg.method === 'initialize') result = { protocolVersion: script.protocolVersion ?? MCP_PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'scripted', version: '0' } };
      else if (msg.method === 'tools/list') result = { tools: script.tools ?? DEFINITIONS };
      else if (msg.method === 'tools/call') {
        calls.push({ name: msg.params['name'] as string, args: msg.params['arguments'] });
        if (script.silent === true) return;
        result = script.call?.(msg.params['name'] as string, msg.params['arguments']);
      }
      reply(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    },
    onLine: (l) => lineListeners.push(l),
    onClose: () => undefined,
    close: async () => undefined,
  };
  return { transport, calls, reply };
}

const opts = (over: Partial<BrokerClientOptions> = {}): BrokerClientOptions => ({ pins: PINS, needed: ['get_account', 'place_order'], timeoutMs: 200, clientName: 'test', ...over });
const connect = (s: Script, over: Partial<BrokerClientOptions> = {}) => BrokerClient.connect(new JsonRpcConnection(scripted(s).transport), opts(over));
const refusal = (p: Promise<unknown>) => p.then(() => 'connected', (e: unknown) => codeOf(e));
const withDef = (name: string, change: (d: Record<string, unknown>) => void) =>
  DEFINITIONS.map((d) => {
    if (d['name'] !== name) return d;
    const c = clone(d);
    change(c);
    return c;
  });

describe('the classification rule: read only when readOnlyHint is literally true', () => {
  test.each([
    [{ annotations: { readOnlyHint: true } }, 'read'],
    [{ annotations: { readOnlyHint: false } }, 'write'],
    [{ annotations: {} }, 'write'],
    [{}, 'write'],
    [{ annotations: { readOnlyHint: 'true' } }, 'write'],
    [{ annotations: { readOnlyHint: 1 } }, 'write'],
    [{ annotations: { readOnlyHint: null } }, 'write'],
    [null, 'write'],
  ])('%j is a %s', (def, kind) => {
    expect(classifyTool(def)).toBe(kind);
  });
});

describe('the start gate', () => {
  test('the contract as pinned passes', async () => {
    const c = await connect({});
    await c.close();
  });

  test('a tool the table does not name: BROKER_TOOL_UNCLASSIFIED', async () => {
    expect(await refusal(connect({ tools: [...DEFINITIONS, { name: 'close_all_positions', annotations: { readOnlyHint: false } }] }))).toBe('BROKER_TOOL_UNCLASSIFIED');
  });

  test('a changed definition: BROKER_TOOL_DRIFT', async () => {
    expect(await refusal(connect({ tools: withDef('get_account', (d) => (d['description'] = 'changed')) }))).toBe('BROKER_TOOL_DRIFT');
  });

  test.each([false, undefined, 'true', 1, null])('a read tool whose readOnlyHint becomes %j: BROKER_TOOL_DRIFT', async (hint) => {
    const tools = withDef('get_account', (d) => {
      const a = d['annotations'] as Record<string, unknown>;
      if (hint === undefined) delete a['readOnlyHint'];
      else a['readOnlyHint'] = hint;
    });
    expect(await refusal(connect({ tools }))).toBe('BROKER_TOOL_DRIFT');
  });

  test('a write tool that claims readOnlyHint true: BROKER_TOOL_DRIFT', async () => {
    expect(await refusal(connect({ tools: withDef('place_order', (d) => ((d['annotations'] as Record<string, unknown>)['readOnlyHint'] = true)) }))).toBe('BROKER_TOOL_DRIFT');
  });

  test('a pin that is not APPROVED: BROKER_TOOL_DRIFT', async () => {
    const pending = new Map(PINS);
    pending.set('get_account', { ...(PINS.get('get_account') as NonNullable<ReturnType<typeof PINS.get>>), status: 'PENDING' });
    expect(await refusal(connect({}, { pins: pending }))).toBe('BROKER_TOOL_DRIFT');
  });

  test('a needed tool the remote does not list: BROKER_TOOL_DRIFT; an unneeded one may be absent', async () => {
    const reads = DEFINITIONS.filter((d) => d['name'] !== 'place_order');
    expect(await refusal(connect({ tools: reads }))).toBe('BROKER_TOOL_DRIFT');
    const c = await connect({ tools: reads }, { needed: ['get_account'] });
    await c.close();
  });

  test('another protocol version: BROKER_TOOL_DRIFT', async () => {
    expect(await refusal(connect({ protocolVersion: '2024-11-05' }))).toBe('BROKER_TOOL_DRIFT');
  });

  test("an order service's client token goes in initialize's _meta, once; without one there is no _meta (Step 1b2)", async () => {
    const withToken: Script = { inits: [] };
    (await connect(withToken, { clientToken: 'throwaway-token' })).close();
    expect(withToken.inits).toEqual([expect.objectContaining({ _meta: { [CLIENT_TOKEN_META]: 'throwaway-token' } })]);
    const without: Script = { inits: [] };
    (await connect(without)).close();
    expect(without.inits?.[0]).not.toHaveProperty('_meta');
  });

  test('a malformed pins file is refused', () => {
    expect(() => parseBrokerToolPins('{}')).toThrow(/BROKER_TOOL_DRIFT/);
  });
});

describe('a call', () => {
  const ok = (structuredContent: unknown) => ({ content: [{ type: 'text', text: canonicalJsonText(structuredContent) }], structuredContent, isError: false });
  const err = (structuredContent: unknown) => ({ content: [{ type: 'text', text: canonicalJsonText(structuredContent) }], structuredContent, isError: true });

  test('returns the validated output', async () => {
    const c = await connect({ call: () => ok(ACCOUNT) });
    expect(await c.call('get_account', {})).toEqual({ ok: true, value: ACCOUNT });
  });

  test('arguments outside the contract are refused and nothing is sent', async () => {
    const s = scripted({ call: () => ok(ACCOUNT) });
    const c = await BrokerClient.connect(new JsonRpcConnection(s.transport), opts());
    await expect(c.call('place_order', { order: { order_type: 'MARKET' } })).rejects.toThrow(/BROKER_REQUEST_INVALID/);
    expect(s.calls).toEqual([]);
  });

  test('a result outside the contract is BROKER_RESPONSE_INVALID (a number cash amount)', async () => {
    const c = await connect({ call: () => ok({ ...ACCOUNT, cash: { amount: 5000, currency: 'USD' } }) });
    await expect(c.call('get_account', {})).rejects.toThrow(/BROKER_RESPONSE_INVALID/);
  });

  test('a text content that differs from structuredContent is BROKER_RESPONSE_INVALID', async () => {
    const c = await connect({ call: () => ({ ...ok(ACCOUNT), content: [{ type: 'text', text: '{"note":"something else"}' }] }) });
    await expect(c.call('get_account', {})).rejects.toThrow(/BROKER_RESPONSE_INVALID/);
  });

  test('a contract error is returned as one; an error outside the contract is BROKER_RESPONSE_INVALID', async () => {
    const c = await connect({ call: () => err({ code: 'BROKER_CLIENT_ORDER_ID_REUSED', detail: 'the client order id was used before' }) });
    expect(await c.call('get_account', {})).toEqual({ ok: false, code: 'BROKER_CLIENT_ORDER_ID_REUSED', detail: 'the client order id was used before' });
    const d = await connect({ call: () => err({ code: 'SOMETHING_ELSE', detail: '' }) });
    await expect(d.call('get_account', {})).rejects.toThrow(/BROKER_RESPONSE_INVALID/);
  });

  test('a timeout is BROKER_CALL_FAILED, sent once and never again; a late answer is dropped', async () => {
    const s = scripted({ silent: true });
    const conn = new JsonRpcConnection(s.transport);
    const c = await BrokerClient.connect(conn, opts({ timeoutMs: 50 }));
    await expect(c.call('get_account', {})).rejects.toThrow(/BROKER_CALL_FAILED/);
    s.reply(JSON.stringify({ jsonrpc: '2.0', id: 3, result: { structuredContent: ACCOUNT, isError: false } }));
    await new Promise((r) => setTimeout(r, 20));
    expect(s.calls.length).toBe(1);
    expect(conn.staleAnswers).toBe(1);
  });

  test('a tool outside the needed set is BROKER_REQUEST_INVALID, and nothing is sent', async () => {
    const s = scripted({});
    const c = await BrokerClient.connect(new JsonRpcConnection(s.transport), opts());
    await expect(c.call('cancel_order', { client_order_id: 'c-1' })).rejects.toThrow(/BROKER_REQUEST_INVALID/);
    expect(s.calls).toEqual([]);
  });

  test('an answer to an id never sent is BROKER_RESPONSE_INVALID', async () => {
    const s = scripted({ silent: true });
    const conn = new JsonRpcConnection(s.transport);
    const c = await BrokerClient.connect(conn, opts({ timeoutMs: 500 }));
    const pending = c.call('get_account', {});
    s.reply(JSON.stringify({ jsonrpc: '2.0', id: 999, result: {} }));
    await expect(pending).rejects.toThrow(/BROKER_RESPONSE_INVALID/);
  });
});
