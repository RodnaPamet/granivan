// /api/v1 (Step 1h items 1 to 4 and 6; §9.1, §9.3; G1, G37, G39, G40). One account per
// binding: the desk serves the paper account its configuration names, and every read and
// the one write name that account (G37). Every response is parsed by its contract schema
// before it leaves, so a value out of shape, a JSON number among them, fails the request
// (DESK_READ_FAILED) instead of reaching a page.
//
// The one write: POST /halt appends one owner_command row {"kind": "HALT"}, unsigned, for
// the account, and nothing else. The Executor's owner_command poll (Step 1g) reads it and
// holds HALTED; the desk never touches trading_trigger, which it cannot write (§3.4).
import { randomUUID } from 'node:crypto';
import { tradingStateOf, type Clock, type Logger } from '@granivan/core';
import { AccountRepository, DESK_PAGE_LIMIT, DeskViewRepository, OwnerCommandRepository, type AccountId, type DbClient, type Tx } from '@granivan/db';
import type { z } from 'zod';
import {
  API_PREFIX,
  CyclesResponse,
  HaltResponse,
  JournalResponse,
  OrdersResponse,
  PositionsResponse,
  TradingStateResponse,
  TriggersResponse,
} from '../contract.ts';
import { DeskApiError, envelope, type DeskErrorCode } from './errors.ts';
import { cycleOf, journalEventOf, orderOf, reconciliationOf, triggerOf } from './project.ts';
import { LOGIN_HEADER, type SessionStore } from './session.ts';

export interface ApiRequest {
  readonly method: string;
  /** The path without its query. */
  readonly path: string;
  readonly query: URLSearchParams;
  /** Lower-cased names. */
  readonly headers: { readonly [name: string]: string | undefined };
}

export interface ApiResponse {
  readonly status: number;
  readonly headers: { readonly [name: string]: string };
  readonly body: string;
}

export interface DeskApiDeps {
  readonly db: DbClient;
  /** The paper account the configuration names by alias (connections.paper.account_alias). */
  readonly accountAlias: string;
  readonly clock: Clock;
  readonly log: Logger;
  readonly sessions: SessionStore;
}

export const DEFAULT_PAGE = 50;
const SEQ_RE = /^(0|[1-9][0-9]{0,18})$/;
const CURSOR_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)~([A-Za-z0-9._:-]{1,128})$/;

const json = (status: number, value: unknown, extra: Record<string, string> = {}): ApiResponse => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  body: JSON.stringify(value),
});

export const errorResponse = (code: DeskErrorCode, status: number, message: string, extra: Record<string, string> = {}): ApiResponse =>
  json(status, envelope(code, message), extra);

function limitOf(q: URLSearchParams): number {
  const raw = q.get('limit');
  if (raw === null) return DEFAULT_PAGE;
  if (!/^[1-9][0-9]{0,2}$/.test(raw) || Number(raw) > DESK_PAGE_LIMIT) throw new DeskApiError('DESK_REQUEST_INVALID', `limit is 1 to ${DESK_PAGE_LIMIT}`);
  return Number(raw);
}

function seqCursor(q: URLSearchParams): string | null {
  const raw = q.get('before');
  if (raw === null) return null;
  if (!SEQ_RE.test(raw)) throw new DeskApiError('DESK_REQUEST_INVALID', 'before is a sequence number');
  return raw;
}

function pairCursor(q: URLSearchParams): { at: string; id: string } | null {
  const raw = q.get('before');
  if (raw === null) return null;
  const m = CURSOR_RE.exec(raw);
  if (m === null) throw new DeskApiError('DESK_REQUEST_INVALID', 'before is <instant>~<id>');
  return { at: m[1] as string, id: m[2] as string };
}

/** Is a write from this page's own origin? Origin (every browser POST carries it) must name the host Serve forwarded. */
export function sameOrigin(h: ApiRequest['headers']): boolean {
  const site = h['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  const origin = h['origin'];
  const host = h['x-forwarded-host'] ?? h['host'];
  if (origin === undefined || host === undefined) return false;
  try {
    const o = new URL(origin);
    return o.protocol === 'https:' && o.host === host;
  } catch {
    return false;
  }
}

/**
 * The paper account row of the configured alias, read through the desk's three account
 * columns (G37) on every request, as the Executor reads its own. No row: DESK_ACCOUNT_UNKNOWN.
 */
export async function accountOf(deps: Pick<DeskApiDeps, 'db' | 'accountAlias' | 'log'>): Promise<AccountId> {
  let accounts;
  try {
    accounts = await deps.db.transaction((tx) => AccountRepository.listVisible(tx));
  } catch {
    deps.log.warn('desk.read_failed', { code: 'DESK_READ_FAILED' });
    throw new DeskApiError('DESK_READ_FAILED', 'the database did not answer');
  }
  const found = accounts.find((a) => a.alias === deps.accountAlias && a.binding === 'PAPER');
  if (found === undefined) throw new DeskApiError('DESK_ACCOUNT_UNKNOWN', 'no PAPER account row has the alias in connections.paper.account_alias');
  return found.accountId;
}

export interface DeskApi {
  handle(req: ApiRequest): Promise<ApiResponse>;
}

export function createDeskApi(deps: DeskApiDeps): DeskApi {
  const scope = { binding: 'paper' as const, account_alias: deps.accountAlias };
  const read = async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => {
    try {
      return await deps.db.transaction(fn);
    } catch (err) {
      if (err instanceof DeskApiError) throw err;
      deps.log.warn('desk.read_failed', { code: 'DESK_READ_FAILED' });
      throw new DeskApiError('DESK_READ_FAILED', 'the database did not answer');
    }
  };
  const checked = <S extends z.ZodType>(schema: S, value: unknown): z.infer<S> => {
    const r = schema.safeParse(value);
    if (!r.success) {
      deps.log.warn('desk.response_out_of_contract', { code: 'DESK_READ_FAILED' });
      throw new DeskApiError('DESK_READ_FAILED', 'a response is out of its contract');
    }
    return r.data;
  };

  const routes: Record<string, { method: 'GET' | 'POST'; run: (req: ApiRequest, held: boolean, accountId: AccountId) => Promise<ApiResponse> }> = {
    '/cycles': {
      method: 'GET',
      run: async (req, _held, accountId) => {
        const limit = limitOf(req.query);
        const before = seqCursor(req.query);
        const page = await read((tx) => DeskViewRepository.cycles(tx, accountId, limit, before));
        const last = page.rows.at(-1);
        return json(200, checked(CyclesResponse, { ...scope, cycles: page.rows.map(cycleOf), next_before: page.more && last !== undefined ? last.seq : null }));
      },
    },
    '/positions': {
      method: 'GET',
      run: async (_req, _held, accountId) => {
        const row = await read((tx) => DeskViewRepository.latestPosition(tx, accountId));
        return json(200, checked(PositionsResponse, { ...scope, reconciliation: row === null ? null : reconciliationOf(row) }));
      },
    },
    '/orders': {
      method: 'GET',
      run: async (req, _held, accountId) => {
        const limit = limitOf(req.query);
        const before = pairCursor(req.query);
        const page = await read((tx) => DeskViewRepository.orders(tx, accountId, limit, before));
        const last = page.rows.at(-1);
        return json(200, checked(OrdersResponse, { ...scope, orders: page.rows.map(orderOf), next_before: page.more && last !== undefined ? `${last.reservedAt}~${last.clientOrderId}` : null }));
      },
    },
    '/journal': {
      method: 'GET',
      run: async (req, _held, accountId) => {
        const limit = limitOf(req.query);
        const before = pairCursor(req.query);
        const [unknown, events] = await read(async (tx) => [await DeskViewRepository.unknownOrders(tx, accountId), await DeskViewRepository.journal(tx, accountId, limit, before)] as const);
        const last = events.rows.at(-1);
        return json(
          200,
          checked(JournalResponse, {
            ...scope,
            unknown: unknown.rows.map(orderOf),
            unknown_more: unknown.more,
            events: events.rows.map(journalEventOf),
            next_before: events.more && last !== undefined ? `${last.recordedAt}~${last.eventId}` : null,
          }),
        );
      },
    },
    '/trading-state': {
      method: 'GET',
      run: async (_req, _held, accountId) => {
        const page = await read((tx) => DeskViewRepository.heldTriggers(tx, accountId));
        // More held rows than one read returns reads as a failed read: HALTED (Step 1g).
        const reading = page.more
          ? tradingStateOf({ ok: false })
          : tradingStateOf({ ok: true, held: page.rows.map((t) => ({ code: t.code, scope: t.scope === 'STRUCTURE' ? 'STRUCTURE' : 'ACCOUNT', structureId: t.structureId })) });
        return json(
          200,
          checked(TradingStateResponse, { ...scope, state: reading.state, read_failed: reading.readFailed, held: [...reading.held], frozen: [...reading.frozen], as_of: deps.clock.now().toString() }),
        );
      },
    },
    '/triggers': {
      method: 'GET',
      run: async (_req, _held, accountId) => {
        const page = await read((tx) => DeskViewRepository.heldTriggers(tx, accountId));
        return json(200, checked(TriggersResponse, { ...scope, triggers: page.rows.map(triggerOf), more: page.more }));
      },
    },
    '/halt': {
      method: 'POST',
      run: async (req, held, accountId) => {
        if (!held) throw new DeskApiError('DESK_SESSION_REFUSED', 'a write needs a session this browser already holds');
        if (!sameOrigin(req.headers)) throw new DeskApiError('DESK_ORIGIN_REFUSED', 'a write comes from the desk’s own pages only');
        const commandId = randomUUID();
        try {
          await deps.db.transaction((tx) => OwnerCommandRepository.append(tx, { commandId, accountId, body: { kind: 'HALT' }, assertion: null }));
        } catch {
          deps.log.error('desk.halt_not_written', 'DESK_HALT_NOT_WRITTEN', { command_id: commandId });
          throw new DeskApiError('DESK_HALT_NOT_WRITTEN', 'the HALT row was not written: use the host console');
        }
        deps.log.info('desk.halt_written', { command_id: commandId });
        return json(201, checked(HaltResponse, { ...scope, command_id: commandId, kind: 'HALT' }));
      },
    },
  };

  return {
    async handle(req) {
      const admitted = deps.sessions.admit(req.headers);
      if (!admitted.ok) {
        deps.log.warn('desk.session_refused', { code: 'DESK_SESSION_REFUSED', reason: admitted.reason, login_header: req.headers[LOGIN_HEADER] !== undefined });
        return errorResponse('DESK_SESSION_REFUSED', 401, 'no session: the desk admits one tailnet login');
      }
      const cookie: Record<string, string> = admitted.setCookie === null ? {} : { 'set-cookie': admitted.setCookie };
      if (!req.path.startsWith(`${API_PREFIX}/`)) return errorResponse('DESK_NOT_FOUND', 404, 'no such endpoint', cookie);
      const route = routes[req.path.slice(API_PREFIX.length)];
      if (route === undefined || !Object.hasOwn(routes, req.path.slice(API_PREFIX.length))) return errorResponse('DESK_NOT_FOUND', 404, 'no such endpoint', cookie);
      if (req.method !== route.method) return errorResponse('DESK_METHOD_NOT_ALLOWED', 405, `use ${route.method}`, { ...cookie, allow: route.method });
      try {
        const accountId = await accountOf(deps);
        const res = await route.run(req, admitted.held, accountId);
        return { ...res, headers: { ...res.headers, ...cookie } };
      } catch (err) {
        if (err instanceof DeskApiError) return errorResponse(err.deskCode, err.status, err.detail ?? err.deskCode, cookie);
        deps.log.error('desk.request_failed', 'DESK_READ_FAILED', {});
        return errorResponse('DESK_READ_FAILED', 503, 'the request failed', cookie);
      }
    },
  };
}
