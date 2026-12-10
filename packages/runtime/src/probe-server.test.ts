// T-READY-2 (Step 0e, spec 2.1): only GET /livez and GET /readyz answer; livez carries no
// timestamp; readyz is 200 when ready and 503 otherwise.
import { request } from 'node:http';
import { startProbeServer, type ProbeServer } from './probe-server.ts';
import type { ReadinessReport } from './readiness.ts';

function call(port: number, method: string, p: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path: p }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

let report: ReadinessReport = { status: 'ready', binding: 'paper', checks: [{ name: 'database', status: 'ok' }], failed: [] };
let server: ProbeServer;

beforeAll(async () => {
  server = await startProbeServer('127.0.0.1', 0, async () => report);
});
afterAll(() => server.close());

test('GET /livez is 200 with only a status', async () => {
  const r = await call(server.port, 'GET', '/livez');
  expect(r.status).toBe(200);
  expect(JSON.parse(r.body)).toEqual({ status: 'alive' });
});

test('GET /readyz is 200 when ready and 503 with the failing codes otherwise', async () => {
  expect((await call(server.port, 'GET', '/readyz')).status).toBe(200);
  report = { status: 'not_ready', binding: 'paper', checks: [{ name: 'database', status: 'error', code: 'DATABASE_UNREACHABLE' }], failed: ['DATABASE_UNREACHABLE'] };
  const r = await call(server.port, 'GET', '/readyz');
  expect(r.status).toBe(503);
  expect(JSON.parse(r.body)).toEqual(report);
});

test.each([
  ['POST', '/readyz'],
  ['GET', '/'],
  ['GET', '/livez/x'],
  ['GET', '/readyz?x=1'],
  ['HEAD', '/livez'],
  ['DELETE', '/livez'],
])('%s %s is 404 with an empty body', async (method, p) => {
  const r = await call(server.port, method, p);
  expect([r.status, r.body]).toEqual([404, '']);
});
