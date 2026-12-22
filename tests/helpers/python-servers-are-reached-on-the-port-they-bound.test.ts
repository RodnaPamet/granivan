// A Python server a test starts (the fake broker over TCP, py/quant) is reached on the port the
// child bound itself and stated, never on a port the parent picked first (Step 1h). PR 55's
// first CI run failed two Executor tests in two Jest workers at the same moment: each worker
// picked a free port and handed it to its fake, both fakes were handed the same one, one fake
// could not bind it, and both tests drove the other's fake ("no working order has that client
// order id", -32602; a connection closed unanswered, since a fake serves one client at a time).
//
// Here a squatter, standing in for another worker's server, listens on the very port the
// picker would return (the picker is replaced by one that answers the squatter's port). A
// starter that hands the picked port to its child reaches the squatter: these tests go red. A
// starter whose child binds port 0 and states its port never touches it.
import net from 'node:net';
import { startTcpFake } from '../../services/executor/tests/fixture.ts';
import { startQuant } from './cycle.ts';
import { startFakeBroker } from './fake-broker.ts';

let mockSquatterPort = 0;
jest.mock('./loopback-port.ts', () => ({ freeLoopbackPort: () => Promise.resolve(mockSquatterPort) }));

jest.setTimeout(120_000);

/** Connections the squatter accepted. It answers every JSON-RPC request with a result no fake gives. */
let accepted = 0;
const squatter = net.createServer((socket) => {
  accepted += 1;
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('error', () => undefined);
  socket.on('data', (d: string) => {
    buffer += d;
    let i: number;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      let id: unknown;
      try {
        id = (JSON.parse(line) as { id?: unknown }).id;
      } catch {
        socket.destroy();
        return;
      }
      if (id !== undefined) socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, result: { squatter: true } })}\n`);
    }
  });
});

beforeAll(async () => {
  await new Promise<void>((resolve) => squatter.listen(0, '127.0.0.1', resolve));
  mockSquatterPort = (squatter.address() as net.AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => squatter.close(() => resolve()));
});
beforeEach(() => {
  accepted = 0;
});

test("the Executor's TCP fake: its control calls reach its own child, never a server on a picked port", async () => {
  const fake = await startTcpFake('ibkr');
  try {
    expect(fake.port).not.toBe(mockSquatterPort);
    expect(await fake.control('fake/state')).toMatchObject({ placed_count: 0 });
    expect(accepted).toBe(0);
  } finally {
    await fake.stop();
  }
});

test('the fake broker over TCP: its gated client and control calls reach its own child', async () => {
  const fake = await startFakeBroker({ personality: 'alpaca', tcp: true });
  try {
    expect(fake.port).not.toBe(mockSquatterPort);
    expect(await fake.control('fake/state')).toMatchObject({ placed_count: 0 });
    expect(accepted).toBe(0);
  } finally {
    await fake.close();
  }
});

test('py/quant: /healthz is asked of its own child', async () => {
  const quant = await startQuant();
  try {
    expect(quant.port).not.toBe(mockSquatterPort);
    expect(accepted).toBe(0);
  } finally {
    await quant.close();
  }
});
