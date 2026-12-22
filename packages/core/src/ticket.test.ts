// The ticket round trip (Step 1d item 7 and Hardening; G28): sign with a throwaway key,
// verify with its public half; change any one field of the body and verification fails;
// flipping one leg's position intent from OPEN to CLOSE fails; another key fails.
import { generateKeyPairPem, privateKeyFromPem, publicKeyFromPem } from './ed25519-pem.ts';
import { signTicket, ticketId, verifyTicket } from './ticket.ts';
import type { TicketBody } from '../schemas/validator.ts';

const contract = (strike: string, ibkr: string) => ({
  broker_ids: { alpaca: `SPY261218P00${strike.replace('.', '')}00`.slice(0, 21), ibkr },
  expiry: '2026-12-18',
  multiplier: { amount: '100.00', currency: 'USD' as const },
  right: 'PUT' as const,
  root: 'SPY',
  settlement: 'PHYSICAL' as const,
  settlement_time: 'PM' as const,
  strike: { currency: 'USD' as const, price: strike },
  style: 'AMERICAN' as const,
  tick_table: { effective_from: '2026-11-16', name: 'penny-all-prices' },
  underlying: 'SPY',
});

const BODY: TicketBody = {
  schema_version: 1,
  account_id: '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f',
  account_alias: 'paper-main',
  venue: 'ibkr',
  binding: 'paper',
  order_type: 'LIMIT',
  legs: [
    { contract: contract('575.000', '771219151'), side: 'SELL', ratio: 1, position_intent: 'OPEN' },
    { contract: contract('570.000', '771219141'), side: 'BUY', ratio: 1, position_intent: 'OPEN' },
  ],
  quantity: '1',
  net_limit: { currency: 'USD', price: '0.19' },
  price_effect: 'CREDIT',
  worst_price: { currency: 'USD', price: '0.15' },
  time_in_force: 'DAY',
  strategy_instance: 'spy-put-credit-skeleton',
  strategy_version: '1'.repeat(64),
  proposal_hash: '2'.repeat(64),
  snapshot_id: '3'.repeat(64),
  verdict_id: '4'.repeat(64),
  mandate_version: null,
  approval_request_hash: null,
  plumbing_only: true,
  max_loss: { amount: '485.00', currency: 'USD' },
  expires_at: '2026-12-14T15:02:05.000000Z',
  nonce: '5'.repeat(64),
};

const keys = () => {
  const p = generateKeyPairPem();
  return { priv: privateKeyFromPem(p.privatePem), pub: publicKeyFromPem(p.publicPem) };
};

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Every leaf of a JSON value, by path. */
function leaves(v: Json, at: (string | number)[] = []): (string | number)[][] {
  if (v !== null && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => leaves(x as Json, [...at, Array.isArray(v) ? Number(k) : k]));
  return [at];
}

const SWAPS: Record<string, string> = {
  SELL: 'BUY', BUY: 'SELL', OPEN: 'CLOSE', CLOSE: 'OPEN', DAY: 'GTC', CREDIT: 'DEBIT', paper: 'live', PUT: 'CALL', PM: 'AM',
  PHYSICAL: 'CASH', AMERICAN: 'EUROPEAN', USD: 'EUR', LIMIT: 'MARKET', ibkr: 'alpaca', SPY: 'QQQ',
};

/** A different value of the same kind, the schema kept where it can be. */
function changed(v: Json): Json {
  if (typeof v === 'boolean') return !v;
  if (typeof v === 'number') return v + 1;
  if (v === null) return 'f'.repeat(64);
  if (typeof v === 'string') {
    if (SWAPS[v] !== undefined) return SWAPS[v];
    if (/^\d+\.\d+$/.test(v)) return v.replace(/\d$/, (d) => String((Number(d) + 1) % 10));
    if (/^[0-9a-f-]+$/.test(v)) return v.replace(/[0-9a-f]$/, (d) => (d === 'a' ? 'b' : 'a'));
    if (/\d/.test(v)) return v.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1) % 10));
    return `${v}x`;
  }
  return v;
}

function withLeaf(body: Json, path: (string | number)[]): Json {
  const copy = JSON.parse(JSON.stringify(body)) as Json;
  let cur = copy as Record<string | number, Json>;
  for (const k of path.slice(0, -1)) cur = cur[k] as Record<string | number, Json>;
  const last = path[path.length - 1] as string | number;
  cur[last] = changed(cur[last] as Json);
  return copy;
}

test('sign then verify round-trips, and the id is the content id of the body', () => {
  const { priv, pub } = keys();
  const t = signTicket(priv, BODY);
  expect(t.ticket_id).toBe(ticketId(BODY));
  expect(verifyTicket(pub, t)).toEqual({ ok: true, ticket: t });
});

test('changing any one field of the body breaks verification, with its id kept or recomputed', () => {
  const { priv, pub } = keys();
  const t = signTicket(priv, BODY);
  const paths = leaves(BODY as unknown as Json);
  expect(paths.length).toBeGreaterThan(50);
  let resigned = 0;
  for (const p of paths) {
    const body = withLeaf(BODY as unknown as Json, p);
    expect(JSON.stringify(body)).not.toBe(JSON.stringify(BODY));
    const kept = verifyTicket(pub, { ...t, body });
    expect([p.join('.'), kept.ok]).toEqual([p.join('.'), false]);
    let id: string | null;
    try {
      id = ticketId(body as unknown as TicketBody);
    } catch {
      id = null;
    }
    if (id !== null) {
      const re = verifyTicket(pub, { ...t, body, ticket_id: id });
      expect([p.join('.'), re.ok]).toEqual([p.join('.'), false]);
      if (!re.ok && re.reason === 'SIGNATURE') resigned++;
    }
  }
  // Most changes keep the schema, so the signature itself is what refuses them.
  expect(resigned).toBeGreaterThan(paths.length / 2);
});

test('flipping one leg from OPEN to CLOSE breaks verification', () => {
  const { priv, pub } = keys();
  const t = signTicket(priv, BODY);
  const legs = BODY.legs.map((l, i) => (i === 1 ? { ...l, position_intent: 'CLOSE' as const } : l));
  const body = { ...BODY, legs };
  expect(verifyTicket(pub, { ...t, body })).toEqual({ ok: false, reason: 'ID_MISMATCH' });
  expect(verifyTicket(pub, { ...t, body, ticket_id: ticketId(body) })).toEqual({ ok: false, reason: 'SIGNATURE' });
});

test('another key, a changed signature or a body outside the schema fails; verify never throws', () => {
  const a = keys();
  const b = keys();
  const t = signTicket(a.priv, BODY);
  expect(verifyTicket(b.pub, t)).toEqual({ ok: false, reason: 'SIGNATURE' });
  const sig = t.signature.replace(/^./, (c) => (c === '0' ? '1' : '0'));
  expect(verifyTicket(a.pub, { ...t, signature: sig })).toEqual({ ok: false, reason: 'SIGNATURE' });
  expect(verifyTicket(a.pub, { ...t, body: { ...BODY, order_type: 'MARKET' } })).toEqual({ ok: false, reason: 'SCHEMA' });
  expect(verifyTicket(a.pub, null)).toEqual({ ok: false, reason: 'SCHEMA' });
  expect(verifyTicket(new Uint8Array(3), t)).toEqual({ ok: false, reason: 'SIGNATURE' });
});

test('a limit order only (G5): a body without a limit or with a market type is refused at signing', () => {
  const { priv } = keys();
  expect(() => signTicket(priv, { ...BODY, order_type: 'MARKET' } as unknown as TicketBody)).toThrow();
});
