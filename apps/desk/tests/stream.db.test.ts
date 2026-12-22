// The SSE ledger tail over HTTP (Step 1h item 4; §9.2; UI-9). Account `view-2`, its chain
// fed by cycle records the worker seals. The event id is (chain_id, seq); a client that
// resumes with Last-Event-ID gets every later record once, in order, with no gap and no
// duplicate; an id past the head or of another chain gets `reset`. The stream opens with a
// 2 KB preamble, says `Cache-Control: no-cache, no-transform`, and beats.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AccountId } from '@granivan/db';
import { createDeskServer, type DeskServer } from '../src/server.ts';
import { PREAMBLE_BYTES } from '../src/api/stream.ts';
import { accountOf, deskDeps, owner, sealRefusedCycle } from './fixture.ts';

jest.setTimeout(120_000);

const ALIAS = 'view-2';
let accountId: AccountId;
let port: number;
const h = deskDeps(ALIAS);
let desk: DeskServer;

const seal = () => sealRefusedCycle(ALIAS, accountId, randomUUID(), 'SESSION_NOT_OPEN', '2026-12-22T14:00:00.000000Z');

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  for (let i = 0; i < 3; i += 1) await seal();
  desk = createDeskServer({ deps: h.deps, host: '127.0.0.1', port: 0, pollMs: 50, staleAfterS: 300, heartbeatMs: 150 });
  port = (await desk.listen()).port;
});
afterAll(async () => {
  await desk.close();
  await h.db.close();
});

interface Sse {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly first: string;
  readonly events: { event: string; id: string; data: unknown }[];
  readonly raw: () => string;
  waitFor(pred: () => boolean, ms?: number): Promise<void>;
  close(): void;
}

function open(headers: Record<string, string>): Promise<Sse> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/v1/stream', headers }, (res) => {
      let raw = '';
      let first: string | null = null;
      const events: Sse['events'] = [];
      res.setEncoding('utf8');
      const parse = () => {
        const blocks = raw.split('\n\n');
        events.length = 0;
        for (const b of blocks) {
          const lines = b.split('\n');
          const get = (k: string) => lines.find((l) => l.startsWith(`${k}: `))?.slice(k.length + 2);
          const event = get('event');
          if (event !== undefined) events.push({ event, id: get('id') ?? '', data: JSON.parse(get('data') ?? 'null') as unknown });
        }
      };
      const sse: Sse = {
        status: res.statusCode ?? 0,
        headers: res.headers,
        get first() {
          return first ?? '';
        },
        events,
        raw: () => raw,
        async waitFor(pred, ms = 10_000) {
          for (let waited = 0; !pred(); waited += 20) {
            if (waited > ms) throw new TypeError(`timed out; got ${JSON.stringify(events.map((e) => e.id))}`);
            await new Promise((r) => setTimeout(r, 20));
          }
        },
        close: () => req.destroy(),
      };
      res.on('data', (chunk: string) => {
        if (first === null) first = chunk;
        raw += chunk;
        parse();
      });
      res.on('error', () => undefined);
      resolve(sse);
    });
    req.on('error', reject);
  });
}

const seqs = (s: Sse) => s.events.filter((e) => e.event === 'ledger').map((e) => e.id);

test('the stream opens with a 2 KB preamble and its headers, then follows the chain from its head', async () => {
  const s = await open(owner());
  try {
    expect(s.status).toBe(200);
    expect(s.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(s.headers['cache-control']).toBe('no-cache, no-transform');
    expect(s.headers['content-encoding']).toBeUndefined();
    // §9.2: 2 KB (Safari buffers 1,024 bytes before it delivers an event, UI-9).
    expect(PREAMBLE_BYTES).toBe(2048);
    await s.waitFor(() => s.raw().length >= 2048);
    expect(s.raw().startsWith(`:${' '.repeat(2046)}\n\n`)).toBe(true);
    expect(seqs(s)).toEqual([]);
    await seal();
    await s.waitFor(() => seqs(s).length === 1);
    expect(seqs(s)).toEqual([`${accountId}:4`]);
    expect(s.events[0]?.data).toEqual({ projection: 'ledger', chain_id: accountId, seq: '4', type: 'recorder.cycle', written_at: expect.any(String), record_hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await s.waitFor(() => s.raw().includes(': heartbeat\n\n'));
  } finally {
    s.close();
  }
});

test('Last-Event-ID resumes after its (chain_id, seq): every later record once, in order, then the next', async () => {
  const s = await open(owner({ 'last-event-id': `${accountId}:1` }));
  try {
    await s.waitFor(() => seqs(s).length >= 3);
    await seal();
    await s.waitFor(() => seqs(s).length >= 4);
    // Give a duplicate time to appear before reading the list.
    await new Promise((r) => setTimeout(r, 300));
    expect(seqs(s)).toEqual([2, 3, 4, 5].map((n) => `${accountId}:${n}`));
  } finally {
    s.close();
  }
});

test.each([
  ['a seq past the head', (a: string) => `${a}:999`],
  ['another chain', () => `${randomUUID()}:1`],
  ['an id out of shape', () => 'not-an-id'],
])('Last-Event-ID naming %s gets reset, then follows from the head', async (_name, id) => {
  const s = await open(owner({ 'last-event-id': id(accountId) }));
  try {
    await s.waitFor(() => s.events.length >= 1);
    const head = (s.events[0]?.data as { head: string }).head;
    expect(s.events[0]).toEqual({ event: 'reset', id: `${accountId}:${head}`, data: { projection: 'ledger', chain_id: accountId, head } });
    await seal();
    await s.waitFor(() => seqs(s).length === 1);
    expect(seqs(s)).toEqual([`${accountId}:${BigInt(head) + 1n}`]);
  } finally {
    s.close();
  }
});

test('a request without the allowed login gets no stream and no session', async () => {
  for (const headers of [{}, { 'tailscale-user-login': 'someone-else' }]) {
    const s = await open(headers);
    try {
      expect(s.status).toBe(401);
      expect(s.headers['set-cookie']).toBeUndefined();
      await s.waitFor(() => s.raw().length > 0);
      expect((JSON.parse(s.raw()) as { error: { code: string } }).error.code).toBe('DESK_SESSION_REFUSED');
    } finally {
      s.close();
    }
  }
});
