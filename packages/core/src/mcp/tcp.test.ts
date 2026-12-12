// MCP over TCP (Step 1a2): the line framing over one socket; a refused, timed-out or closed
// connection is BROKER_CALL_FAILED and nothing is sent again (G7).
import net from 'node:net';
import { codeOf } from '../errors.ts';
import { JsonRpcConnection } from './json-rpc.ts';
import { tcpTransport } from './tcp.ts';

function lineServer(onLine: (line: string, socket: net.Socket) => void): Promise<{ port: number; server: net.Server; sockets: net.Socket[] }> {
  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let i: number;
      while ((i = buffer.indexOf('\n')) >= 0) {
        onLine(buffer.slice(0, i), socket);
        buffer = buffer.slice(i + 1);
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, server, sockets })));
}

test('a request is answered over the socket, one line each way', async () => {
  const seen: string[] = [];
  const { port, server } = await lineServer((line, socket) => {
    seen.push(line);
    const id = (JSON.parse(line) as { id: number }).id;
    socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, result: { ok: true } })}\n`);
  });
  const conn = new JsonRpcConnection(await tcpTransport('127.0.0.1', port, 2000));
  await expect(conn.request('ping', {}, 2000)).resolves.toEqual({ ok: true });
  expect(seen).toHaveLength(1);
  await conn.close();
  server.close();
});

test('a server that closes the connection fails the call in flight, and it is not resent', async () => {
  const seen: string[] = [];
  const { port, server } = await lineServer((line, socket) => {
    seen.push(line);
    socket.destroy();
  });
  const conn = new JsonRpcConnection(await tcpTransport('127.0.0.1', port, 2000));
  const outcome = await conn.request('tools/call', {}, 5000).then(
    () => null,
    (e: unknown) => codeOf(e),
  );
  expect(outcome).toBe('BROKER_CALL_FAILED');
  expect(seen).toHaveLength(1);
  await conn.close();
  server.close();
});

test('nothing listening is BROKER_CALL_FAILED', async () => {
  const { port, server } = await lineServer(() => undefined);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const outcome = await tcpTransport('127.0.0.1', port, 2000).then(
    () => null,
    (e: unknown) => codeOf(e),
  );
  expect(outcome).toBe('BROKER_CALL_FAILED');
});
