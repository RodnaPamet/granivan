// The ledger tail as Server-Sent Events (Step 1h item 4; §9.2; UI-9, UI-11). The source is
// desk_ledger_tail, the projection the desk may read (chain_id, seq, type, written_at,
// record_hash; no payload). A ledger sequence counts within one chain, so an event's id is
// `<chain_id>:<seq>`, and the stream serves the desk's one account chain.
//
// - Preamble: a 2 KB comment first (Safari buffers 1,024 bytes, UI-9).
// - Headers: `Cache-Control: no-cache, no-transform`; nothing is compressed.
// - Heartbeat: a comment every 15 s.
// - Resume: Last-Event-ID `<chain_id>:<seq>` of this chain at or below the head resumes
//   after that seq: every later record once, in order, none skipped. Another chain, a seq
//   past the head, or an id out of shape sends `reset` (refetch, then follow) and follows
//   from the head. No Last-Event-ID follows from the head.
// - The stream ends when the session expires; the browser's EventSource reconnects and is
//   admitted again only with the allowed login.
import type { ServerResponse } from 'node:http';
import { DESK_TAIL_LIMIT, DeskViewRepository, type AccountId } from '@granivan/db';
import { LedgerEvent, ResetEvent } from '../contract.ts';
import { DeskApiError } from './errors.ts';
import { accountOf, errorResponse, type ApiRequest, type DeskApiDeps } from './router.ts';
import { LOGIN_HEADER } from './session.ts';

export const PREAMBLE_BYTES = 2048;
export const HEARTBEAT_MS = 15_000;
const ID_RE = /^([0-9a-f-]{1,64}):(0|[1-9][0-9]{0,18})$/;

export interface StreamOptions {
  readonly pollMs: number;
  readonly heartbeatMs: number;
}

export const STREAM_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  'x-accel-buffering': 'no',
  connection: 'keep-alive',
} as const;

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

/** Where a stream starts: after `seq`, or a reset to the head. */
export function resumeFrom(lastEventId: string | undefined, chainId: string, head: bigint): { readonly after: bigint; readonly reset: boolean } {
  if (lastEventId === undefined || lastEventId === '') return { after: head, reset: false };
  const m = ID_RE.exec(lastEventId);
  if (m === null || m[1] !== chainId) return { after: head, reset: true };
  const seq = BigInt(m[2] as string);
  return seq > head ? { after: head, reset: true } : { after: seq, reset: false };
}

/** Serves GET /api/v1/stream on `res` until the client goes, the session ends or `stop` aborts. */
export async function serveStream(deps: DeskApiDeps, o: StreamOptions, req: ApiRequest, res: ServerResponse, stop: AbortSignal): Promise<void> {
  const admitted = deps.sessions.admit(req.headers);
  if (!admitted.ok) {
    const r = errorResponse('DESK_SESSION_REFUSED', 401, 'no session: the desk admits one tailnet login');
    res.writeHead(r.status, r.headers).end(r.body);
    return;
  }
  let accountId: AccountId;
  let head: bigint;
  try {
    accountId = await accountOf(deps);
    head = BigInt(await deps.db.transaction((tx) => DeskViewRepository.head(tx, accountId)));
  } catch (err) {
    const r = err instanceof DeskApiError ? errorResponse(err.deskCode, err.status, err.detail ?? err.deskCode) : errorResponse('DESK_READ_FAILED', 503, 'the database did not answer');
    res.writeHead(r.status, r.headers).end(r.body);
    return;
  }
  const chainId: string = accountId;
  const lastEventId = req.headers['last-event-id'] ?? req.query.get('last_event_id') ?? undefined;
  const start = resumeFrom(lastEventId, chainId, head);
  const cookieHeader = admitted.setCookie === null ? {} : { 'set-cookie': admitted.setCookie };
  res.writeHead(200, { ...STREAM_HEADERS, ...cookieHeader });
  res.write(`:${' '.repeat(PREAMBLE_BYTES - 2)}\n\n`);
  res.write('retry: 3000\n\n');

  const done = new AbortController();
  const end = () => done.abort();
  res.on('close', end);
  stop.addEventListener('abort', end, { once: true });
  const cookie = admitted.setCookie === null ? req.headers['cookie'] : admitted.setCookie.split(';')[0];
  const login = req.headers[LOGIN_HEADER] as string;

  if (start.reset) {
    const data = ResetEvent.parse({ projection: 'ledger', chain_id: chainId, head: head.toString() });
    res.write(`event: reset\nid: ${chainId}:${head}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  let after = start.after;
  const beat = setInterval(() => {
    if (!res.writableEnded) res.write(': heartbeat\n\n');
  }, o.heartbeatMs);
  try {
    while (!done.signal.aborted) {
      if (!deps.sessions.live(cookie, login)) break;
      let rows;
      try {
        rows = await deps.db.transaction((tx) => DeskViewRepository.tail(tx, accountId, after.toString(), DESK_TAIL_LIMIT));
      } catch {
        deps.log.warn('desk.stream_read_failed', { code: 'DESK_READ_FAILED' });
        break;
      }
      for (const r of rows) {
        const data = LedgerEvent.parse({ projection: 'ledger', chain_id: r.chainId, seq: r.seq, type: r.type, written_at: r.writtenAt, record_hash: r.recordHash });
        res.write(`event: ledger\nid: ${r.chainId}:${r.seq}\ndata: ${JSON.stringify(data)}\n\n`);
        after = BigInt(r.seq);
      }
      if (rows.length < DESK_TAIL_LIMIT) await sleep(o.pollMs, done.signal);
    }
  } finally {
    clearInterval(beat);
    res.off('close', end);
    stop.removeEventListener('abort', end);
    if (!res.writableEnded) res.end();
  }
}
