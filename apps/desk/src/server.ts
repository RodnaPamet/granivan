// The desk's HTTP server (Step 1h items 5 to 7; §9.2, §9.3; OD-99, G30, G44). Plain
// node:http, listening on loopback only (the configuration refuses any other host): the
// one caller is Tailscale Serve on the same host, which terminates TLS for the tailnet and
// sets the Tailscale-User-Login header the session reads.
//
//   /api/v1/stream        the ledger tail (api/stream.ts)
//   /api/v1/*             the JSON API (api/router.ts)
//   /cycles /positions /orders /journal /state   pages, each reading /api/v1 in process
//                         with its caller's headers (pages/), never the database
//   POST /halt            the header's HALT form: POST /api/v1/halt with the caller's
//                         session, then back to /state
//
// Every response carries the security headers; a page carries a CSP whose nonce is drawn
// per response and admits only its own style and script.
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { API_PREFIX } from './contract.ts';
import { createDeskApi, errorResponse, type ApiRequest, type ApiResponse, type DeskApiDeps } from './api/router.ts';
import { HEARTBEAT_MS, serveStream } from './api/stream.ts';
import { cookieValue, SESSION_COOKIE } from './api/session.ts';
import { ApiReadRefused, type ApiClient } from './pages/api-client.ts';
import { layout } from './pages/layout.ts';
import { cyclesPage, journalPage, ordersPage, positionsPage, readState, statePage, type Page, type PageContext } from './pages/pages.ts';
import { esc } from './pages/html.ts';

export interface DeskServerOptions {
  readonly deps: DeskApiDeps;
  readonly host: string;
  readonly port: number;
  readonly pollMs: number;
  readonly staleAfterS: number;
  /** Tests only: a shorter heartbeat than §9.2's 15 s. */
  readonly heartbeatMs?: number;
}

export interface DeskServer {
  readonly server: Server;
  listen(): Promise<AddressInfo>;
  close(): Promise<void>;
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
export const pageCsp = (nonce: string): string =>
  `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

const PAGES = new Set(['/cycles', '/positions', '/orders', '/journal', '/state']);

function headersOf(req: IncomingMessage): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
  return out;
}

function send(res: ServerResponse, r: ApiResponse, csp: string): void {
  res.writeHead(r.status, { ...SECURITY_HEADERS, 'content-security-policy': csp, ...r.headers });
  res.end(r.body);
}

const plainPage = (status: number, title: string, text: string): ApiResponse => ({
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><h1>${esc(title)}</h1><p>${esc(text)}</p></body></html>\n`,
});

export function createDeskServer(o: DeskServerOptions): DeskServer {
  const api = createDeskApi(o.deps);
  const stop = new AbortController();
  const streams = new Set<Promise<void>>();

  /** The in-process client a page reads with: /api/v1 only, with the caller's headers. */
  const clientFor = (headers: ApiRequest['headers']): ApiClient => ({
    async get(path) {
      const url = new URL(`${API_PREFIX}${path}`, 'http://desk.invalid');
      const r = await api.handle({ method: 'GET', path: url.pathname, query: url.searchParams, headers });
      return { status: r.status, body: JSON.parse(r.body) as unknown };
    },
  });

  async function page(path: string, query: URLSearchParams, headers: ApiRequest['headers']): Promise<ApiResponse & { nonce: string }> {
    const nonce = randomBytes(16).toString('base64');
    // Admit once for the page, so its API reads share the one session it opens.
    const admitted = o.deps.sessions.admit(headers);
    if (!admitted.ok) return { ...plainPage(401, 'No session', 'The desk admits one tailnet login (DESK_SESSION_REFUSED).'), nonce };
    const forwarded = admitted.setCookie === null ? headers : { ...headers, cookie: admitted.setCookie.split(';')[0] };
    const cookie: Record<string, string> = admitted.setCookie === null ? {} : { 'set-cookie': admitted.setCookie };
    const ctx: PageContext = { client: clientFor(forwarded), now: o.deps.clock.now().toString(), staleAfterS: o.staleAfterS };
    const before = query.get('before');
    try {
      const state = await readState(ctx.client);
      let p: Page;
      if (path === '/cycles') p = await cyclesPage(ctx, before);
      else if (path === '/positions') p = await positionsPage(ctx);
      else if (path === '/orders') p = await ordersPage(ctx, before);
      else if (path === '/journal') p = await journalPage(ctx, before);
      else p = await statePage(ctx, state);
      return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...cookie }, body: layout({ ...p, path, nonce, state }), nonce };
    } catch (err) {
      const code = err instanceof ApiReadRefused ? err.apiCode : 'DESK_READ_FAILED';
      const status = err instanceof ApiReadRefused ? err.status : 503;
      const body = layout({ title: 'Not available', path, nonce, state: null, body: `<p class="error">— ${esc(code)}</p>` });
      return { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...cookie }, body, nonce };
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://desk.invalid');
    const headers = headersOf(req);
    const method = req.method ?? 'GET';
    req.resume();
    if (url.pathname === `${API_PREFIX}/stream`) {
      if (method !== 'GET') return send(res, errorResponse('DESK_METHOD_NOT_ALLOWED', 405, 'use GET', { allow: 'GET' }), API_CSP);
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      res.setHeader('content-security-policy', API_CSP);
      const s = serveStream(o.deps, { pollMs: o.pollMs, heartbeatMs: o.heartbeatMs ?? HEARTBEAT_MS }, { method, path: url.pathname, query: url.searchParams, headers }, res, stop.signal);
      streams.add(s);
      try {
        await s;
      } finally {
        streams.delete(s);
      }
      return;
    }
    if (url.pathname.startsWith(`${API_PREFIX}/`)) return send(res, await api.handle({ method, path: url.pathname, query: url.searchParams, headers }), API_CSP);
    if (url.pathname === '/halt') {
      if (method !== 'POST') return send(res, plainPage(405, 'HALT', 'HALT is the button in every page header.'), API_CSP);
      const r = await api.handle({ method: 'POST', path: `${API_PREFIX}/halt`, query: new URLSearchParams(), headers });
      if (r.status === 201) {
        const sessionCookie = r.headers['set-cookie'];
        res.writeHead(303, { ...SECURITY_HEADERS, 'content-security-policy': API_CSP, location: '/state', 'cache-control': 'no-store', ...(sessionCookie === undefined ? {} : { 'set-cookie': sessionCookie }) });
        res.end();
        return;
      }
      const code = (JSON.parse(r.body) as { error?: { code?: string } }).error?.code ?? 'DESK_HALT_NOT_WRITTEN';
      return send(res, plainPage(r.status, 'HALT was not written', `${code}: use the host console (granivan halt).`), API_CSP);
    }
    if (url.pathname === '/' && method === 'GET') {
      res.writeHead(303, { ...SECURITY_HEADERS, 'content-security-policy': API_CSP, location: '/cycles', 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (PAGES.has(url.pathname)) {
      if (method !== 'GET') return send(res, plainPage(405, 'Method not allowed', 'Pages are read with GET.'), API_CSP);
      const p = await page(url.pathname, url.searchParams, headers);
      return send(res, p, pageCsp(p.nonce));
    }
    return send(res, plainPage(404, 'Not found', 'No such page.'), API_CSP);
  }

  const server = createServer((req, res) => {
    route(req, res).catch(() => {
      o.deps.log.error('desk.request_failed', 'DESK_READ_FAILED', {});
      if (!res.headersSent) send(res, errorResponse('DESK_READ_FAILED', 503, 'the request failed'), API_CSP);
      else res.end();
    });
  });

  return {
    server,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(o.port, o.host, () => {
          server.off('error', reject);
          resolve(server.address() as AddressInfo);
        });
      }),
    close: async () => {
      stop.abort();
      await Promise.allSettled([...streams]);
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

/** The session token a response set, for tests: the cookie's value or null. */
export const sessionTokenOf = (setCookie: string | undefined): string | null => cookieValue(setCookie?.split(';')[0], SESSION_COOKIE);
