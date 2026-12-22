// The Executor's connector to its one broker service (Step 1e; §3.5, §4.8): over TCP through
// the MCP start gate, in both fake personalities. Each open() is a fresh connection with its
// own id (the UNKNOWN resolver counts lookups on distinct connections); every tool the
// Executor needs is present and pinned; a call that fails is that call's failure with its
// code, and is never repeated (G7).
import { brokerToolPins, tcpOrderService } from '../src/order-service.ts';
import { passSession } from '../src/session.ts';
import { seedDay, startTcpFake, fakeState, type Personality, type TcpFake } from './fixture.ts';

jest.setTimeout(60_000);

describe.each(['ibkr', 'alpaca'] as Personality[])('the %s personality', (personality) => {
  let fake: TcpFake;
  beforeAll(async () => {
    fake = await startTcpFake(personality);
    await seedDay(fake, 'sender-6');
  });
  afterAll(async () => fake.stop());

  const connector = (callTimeoutMs = 5000) => tcpOrderService({ host: '127.0.0.1', port: fake.port, connectTimeoutMs: 2000, callTimeoutMs }, brokerToolPins(), 'executor-paper', async () => undefined);

  test('each open is a fresh connection with its own id, and every needed tool answers', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const s = await connector().open();
      try {
        ids.push(s.connection);
        expect((await s.call('get_positions', {})).ok).toBe(true);
        expect((await s.call('get_open_orders', {})).ok).toBe(true);
        const lookup = await s.call('get_order', { client_order_id: 'paper-0-01900000-0000-7000-8000-000000000000' });
        expect(lookup.ok).toBe(false);
      } finally {
        await s.close();
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(new Set(ids).size).toBe(2);
  });

  test('a pass opens no connection until it has broker work', async () => {
    const before = (await fakeState(fake)).calls.length;
    const p = passSession(connector());
    await p.close();
    expect((await fakeState(fake)).calls.length).toBe(before);
  });

  test('a service that is not there is a transient BROKER_READ_FAILED, not a crash', async () => {
    const p = passSession(tcpOrderService({ host: '127.0.0.1', port: 1, connectTimeoutMs: 500, callTimeoutMs: 500 }, brokerToolPins(), 'executor-paper', async () => undefined));
    await expect(p.get()).rejects.toMatchObject({ code: 'BROKER_READ_FAILED', final: false });
    await p.close();
  });
});
