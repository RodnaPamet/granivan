// The desk's pages over HTTP (Step 1h items 2, 5, 6 and 7; §9.3, §9.5; OD-99, G30, G40).
// Account `view-4`. Every page carries HALT in its header and a CSP whose nonce is the only
// way its style and script run; a request without the allowed tailnet login, or with another
// one, or with no allowed login configured, gets no session (no cookie, 401). The HALT form
// is one POST: one owner_command row, then /state. Figures render through the display
// formatter: a structure that is not reconciled shows "— NOT_RECONCILED", an old
// reconciliation shows its age, a price shows at its table's scale.
import http from 'node:http';
import { Instant, FixedClock } from '@granivan/core';
import type { AccountId } from '@granivan/db';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import { allowedLoginFromFile, SESSION_COOKIE } from '../src/api/session.ts';
import { NAV } from '../src/pages/layout.ts';
import { createDeskServer, SECURITY_HEADERS, type DeskServer } from '../src/server.ts';
import { ACCOUNT_REF, accountOf, contract, deskDeps, journalExit, owner, reconcile } from './fixture.ts';

jest.setTimeout(120_000);

const ALIAS = 'view-4';
let accountId: AccountId;
let port: number;
// The page's clock: a day after the reconciliation, so its open quantity shows its age.
const clock = new FixedClock(Instant.parse('2026-12-30T15:00:00.000000Z'));
const h = deskDeps(ALIAS, { clock });
let desk: DeskServer;

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  await journalExit(accountId, 'structure-p', '1.255', ['SEND_ATTEMPTED', 'ACKNOWLEDGED']);
  await reconcile(accountId, [
    { structure_id: 'structure-p', status: 'OPEN', open_legs: [{ contract: contract('600.000'), side: 'SELL', ratio: 1 }], open_quantity: '2', uneven_since: null, detail: null },
    { structure_id: 'structure-q', status: 'IN_FLIGHT', open_legs: [], open_quantity: null, uneven_since: null, detail: null },
  ]);
  desk = createDeskServer({ deps: h.deps, host: '127.0.0.1', port: 0, pollMs: 50, staleAfterS: 300 });
  port = (await desk.listen()).port;
});
afterAll(async () => {
  await desk.close();
  await h.db.close();
});

interface Reply {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}

function call(method: string, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const cookieOf = (r: Reply): string => {
  const c = r.headers['set-cookie']?.[0];
  if (c === undefined) throw new TypeError('no cookie');
  return c.split(';')[0] as string;
};

describe.each(NAV.map((n) => n.path))('page %s', (path) => {
  test('answers 200 with HALT in its header, its nonce in the CSP, and the security headers', async () => {
    const r = await call('GET', path, owner());
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(r.body).toContain('<form class="halt" method="post" action="/halt"><button type="submit" id="halt">HALT</button></form>');
    const csp = r.headers['content-security-policy'] as string;
    const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
    expect(nonce).toBeDefined();
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(r.body).toContain(`<style nonce="${nonce}">`);
    expect(r.body).toContain(`<script nonce="${nonce}">`);
    expect(r.body.match(/<script/g)).toHaveLength(1);
    expect(r.body).not.toMatch(/https?:\/\//);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect([k, r.headers[k]]).toEqual([k, v]);
    // Never no-referrer: under it a browser sends `Origin: null` with the HALT form, and the
    // origin check refuses the tap (found in the Chromium hand run of Step 1h).
    expect(r.headers['referrer-policy']).toBe('same-origin');
    expect(r.body).toContain('<meta name="referrer" content="same-origin">');
    expect(r.body).not.toContain(ACCOUNT_REF);
    const cookie = r.headers['set-cookie'];
    expect(cookie).toHaveLength(1);
    expect(cookie?.[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict$`));
  });
});

test('a request without the allowed tailnet login, or with another, gets no session', async () => {
  for (const headers of [{}, { 'tailscale-user-login': '' }, { 'tailscale-user-login': 'someone-else' }, { 'tailscale-user-login': 'DESK-OWNER' }]) {
    for (const path of ['/cycles', '/api/v1/cycles']) {
      const r = await call('GET', path, headers);
      expect([path, r.status, r.headers['set-cookie']]).toEqual([path, 401, undefined]);
      expect(r.body).toContain('DESK_SESSION_REFUSED');
    }
  }
});

test('no allowed login configured (a missing file) refuses every request', async () => {
  const none = deskDeps(ALIAS, { db: h.db, allowedLogin: allowedLoginFromFile('/nonexistent/granivan/allowed-login') });
  const other = createDeskServer({ deps: none.deps, host: '127.0.0.1', port: 0, pollMs: 50, staleAfterS: 300 });
  const p = (await other.listen()).port;
  try {
    const r = await new Promise<Reply>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: p, path: '/api/v1/trading-state', headers: owner() }, (res) => {
        let body = '';
        res.on('data', (c: Buffer) => (body += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      }).on('error', reject);
    });
    expect([r.status, r.headers['set-cookie']]).toEqual([401, undefined]);
  } finally {
    await other.close();
  }
});

test('the HALT form is one POST: one owner_command row for the account, then /state', async () => {
  const count = async () => {
    const c = await connectAs('executor', 'paper');
    try {
      return (await c.query<{ n: string }>('SELECT count(*)::text AS n FROM public.owner_command WHERE account_id = $1', [accountId]))[0]?.n;
    } finally {
      await c.close();
    }
  };
  expect(await count()).toBe('0');
  const cookie = cookieOf(await call('GET', '/state', owner()));
  const r = await call('POST', '/halt', owner({ cookie, origin: `https://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', host: `127.0.0.1:${port}` }));
  expect([r.status, r.headers['location']]).toEqual([303, '/state']);
  expect(await count()).toBe('1');
  const get = await call('GET', '/halt', owner({ cookie }));
  expect(get.status).toBe(405);
  expect(await count()).toBe('1');
});

test('figures render through the display formatter: a price at its scale, a missing quantity "—" with its reason, an old one with its age', async () => {
  const orders = await call('GET', '/orders', owner());
  // 1.255 at the table's scale of 2, HALF_EVEN: 1.26; the quantity 1 is a signed count.
  expect(orders.body).toContain('<td class="fig">1.26 DEBIT</td>');
  expect(orders.body).toContain('<td class="fig">+1</td>');
  expect(orders.body).toContain('SELL 1 SPY 2026-12-31 595.00 PUT');
  const positions = await call('GET', '/positions', owner());
  expect(positions.body).toContain('<td class="fig">— NOT_RECONCILED</td>');
  expect(positions.body).toMatch(/<td class="fig">\+2 · \d+d \d\dh old<\/td>/);
  expect(positions.body).not.toMatch(/<td class="fig">0<\/td>/);
});

test('an unknown path is 404 and / goes to /cycles', async () => {
  expect((await call('GET', '/nowhere', owner())).status).toBe(404);
  const root = await call('GET', '/', owner());
  expect([root.status, root.headers['location']]).toEqual([303, '/cycles']);
});
