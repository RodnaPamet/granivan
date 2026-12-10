// The probe server (Step 0e, spec 2.1): node:http, GET /livez and GET /readyz only. Any
// other method or path is 404 with an empty body. livez carries no timestamp and no uptime.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ReadinessReport } from './readiness.ts';

export interface ProbeServer {
  readonly server: Server;
  readonly host: string;
  readonly port: number;
  close(): Promise<void>;
}

const LIVE_BODY = JSON.stringify({ status: 'alive' });

export function startProbeServer(host: string, port: number, readiness: () => Promise<ReadinessReport>): Promise<ProbeServer> {
  const server = createServer((req, res) => {
    const send = (status: number, body: string) => {
      res.writeHead(status, body === '' ? {} : { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body);
    };
    if (req.method !== 'GET') return send(404, '');
    if (req.url === '/livez') return send(200, LIVE_BODY);
    if (req.url !== '/readyz') return send(404, '');
    readiness().then(
      (r) => send(r.status === 'ready' ? 200 : 503, JSON.stringify(r)),
      () => send(503, JSON.stringify({ status: 'not_ready', binding: null, checks: [], failed: ['READY_CHECK_TIMEOUT'] })),
    );
  });
  // A probe never keeps a connection open past its answer.
  server.keepAliveTimeout = 1000;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const a = server.address() as AddressInfo;
      resolve({
        server,
        host,
        port: a.port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
