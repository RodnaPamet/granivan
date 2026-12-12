// Step 1a: the TypeScript broker client against the Python fake broker, a real child
// process speaking MCP over stdio, and over TCP (Step 1a2) (tests/helpers/fake-broker.ts).
// Both personalities pass the gate and answer the contract; a readOnlyHint flip and a
// drifted definition stop the client before any call; `place_order` refuses anything but a
// limit order; client order id reuse is refused; alpaca's preview is UNSUPPORTED.
import { codeOf } from '../../src/errors.ts';
import { JsonRpcConnection } from '../../src/mcp/json-rpc.ts';
import { tcpTransport } from '../../src/mcp/tcp.ts';
import { startFakeBroker, type Personality } from '../../../../tests/helpers/fake-broker.ts';

jest.setTimeout(60_000);

const LEG_CONTRACT = (broker: Personality, strike: string) => ({
  broker_ids: { [broker]: `SPY261218P00${strike.replace('.', '')}0` },
  expiry: '2026-12-18',
  multiplier: { amount: '100.00', currency: 'USD' },
  right: 'PUT',
  root: 'SPY',
  settlement: 'PHYSICAL',
  settlement_time: 'PM',
  strike: { currency: 'USD', price: `${strike}.000` },
  style: 'AMERICAN',
  tick_table: { effective_from: '2026-11-16', name: 'test-spy' },
  underlying: 'SPY',
});

const order = (broker: Personality, cid: string, over: Record<string, unknown> = {}, account = 'paper-fake-1') => ({
  order: {
    account_ref: account,
    client_order_id: cid,
    order_type: 'LIMIT',
    legs: [
      { contract: LEG_CONTRACT(broker, '590'), side: 'SELL', ratio: 1, position_intent: 'OPEN' },
      { contract: LEG_CONTRACT(broker, '585'), side: 'BUY', ratio: 1, position_intent: 'OPEN' },
    ],
    quantity: '1',
    net_limit: { currency: 'USD', price: '0.85' },
    price_effect: 'CREDIT',
    time_in_force: 'DAY',
    ...over,
  },
});

describe.each<Personality>(['alpaca', 'ibkr'])('the %s personality', (personality) => {
  test('passes the gate, answers reads, places once per client order id and gets the order back', async () => {
    const fake = await startFakeBroker({ personality });
    try {
      const account = await fake.client.call('get_account', {});
      if (!account.ok) throw new Error(`get_account refused: ${account.code}`);
      // An order names the account the broker reports; another account is refused.
      const ref = account.value.account_ref;
      const wrong = await fake.client.call('place_order', order(personality, 'cid-0', {}, 'another-account'));
      expect(wrong).toMatchObject({ ok: false });
      const placed = await fake.client.call('place_order', order(personality, 'cid-1', {}, ref));
      expect(placed).toMatchObject({ ok: true, value: { order: { client_order_id: 'cid-1' } } });
      const again = await fake.client.call('place_order', order(personality, 'cid-1', {}, ref));
      expect(again).toMatchObject({ ok: false, code: 'BROKER_CLIENT_ORDER_ID_REUSED' });
      const got = await fake.client.call('get_order', { client_order_id: 'cid-1' });
      expect(got).toMatchObject({ ok: true, value: { order: { client_order_id: 'cid-1' } } });
    } finally {
      await fake.close();
    }
  });

  test('a market order is refused by the client before it is sent', async () => {
    const fake = await startFakeBroker({ personality });
    try {
      await expect(fake.client.call('place_order', order(personality, 'cid-2', { order_type: 'MARKET' }))).rejects.toThrow(/BROKER_REQUEST_INVALID/);
    } finally {
      await fake.close();
    }
  });
});

test("alpaca's preview is UNSUPPORTED, never a zero margin", async () => {
  const fake = await startFakeBroker({ personality: 'alpaca' });
  try {
    const preview = await fake.client.call('preview_order', order('alpaca', 'cid-3'));
    expect(preview).toMatchObject({ ok: true, value: { status: 'UNSUPPORTED' } });
  } finally {
    await fake.close();
  }
});

test('a tool the table does not name stops the client: BROKER_TOOL_UNCLASSIFIED', async () => {
  const refused = await startFakeBroker({ personality: 'ibkr', faults: { extra_tool: true } }).then(
    async (f) => {
      await f.close();
      return 'connected';
    },
    (e: unknown) => codeOf(e),
  );
  expect(refused).toBe('BROKER_TOOL_UNCLASSIFIED');
});

test.each([
  ['a readOnlyHint flip', { read_only_hint_flip: { tool: 'get_positions' } }],
  ['a drifted definition', { definition_drift: { tool: 'get_account' } }],
  ['a missing tool', { missing_tool: { tool: 'cancel_order' } }],
])('%s stops the client before any call: BROKER_TOOL_DRIFT', async (_n, faults) => {
  const refused = await startFakeBroker({ personality: 'alpaca', faults }).then(
    async (f) => {
      await f.close();
      return 'connected';
    },
    (e: unknown) => codeOf(e),
  );
  expect(refused).toBe('BROKER_TOOL_DRIFT');
});

// Step 1a2: the same client over TCP, as the dev stack reaches its fake brokers.
test.each(['alpaca', 'ibkr'] as const)('over TCP, %s passes the gate and reads the account, and a second client is turned away', async (personality) => {
  const fake = await startFakeBroker({ personality, tcp: true });
  try {
    const account = await fake.client.call('get_account', {});
    expect(account.ok).toBe(true);
    // §3.5: one client at a time. A second connection is closed unanswered.
    const second = new JsonRpcConnection(await tcpTransport('127.0.0.1', fake.port as number, 2000));
    const refused = await second.request('ping', {}, 5000).then(
      () => null,
      (e: unknown) => codeOf(e),
    );
    expect(refused).toBe('BROKER_CALL_FAILED');
    await second.close();
    const positions = await fake.client.call('get_positions', {});
    expect(positions.ok).toBe(true);
  } finally {
    await fake.close();
  }
});
