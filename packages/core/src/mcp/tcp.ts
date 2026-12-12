// MCP over TCP (Step 1a2): the same line framing as stdio (json-rpc.ts), over one TCP
// connection. The server side is granivan_core.mcp.transport.serve_tcp, which serves one
// client at a time and closes a second connection unanswered (§3.5). The dev stack reaches
// its fake brokers this way; the broker services of Steps 1b and 1b2 serve it too.
//
// A connection that fails or does not open within the timeout rejects with
// BROKER_CALL_FAILED. Nothing here reconnects or resends (G7): the caller decides.
import { connect } from 'node:net';
import { GranivanError } from '../errors.ts';
import { streamTransport, type LineTransport } from './json-rpc.ts';

export function tcpTransport(host: string, port: number, connectTimeoutMs: number): Promise<LineTransport> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new GranivanError('BROKER_CALL_FAILED', `no connection to ${host}:${String(port)} within ${String(connectTimeoutMs)} ms`));
    }, connectTimeoutMs);
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      reject(new GranivanError('BROKER_CALL_FAILED', `could not connect to ${host}:${String(port)}`));
    });
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.removeAllListeners('error');
      const transport = streamTransport(socket, socket, () => {
        socket.destroy();
        return Promise.resolve();
      });
      // A reset closes the socket; streamTransport reports the close to the connection.
      socket.on('error', () => socket.destroy());
      resolve(transport);
    });
  });
}
