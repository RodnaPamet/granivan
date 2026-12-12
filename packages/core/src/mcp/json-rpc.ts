// JSON-RPC 2.0 over a line transport, for the broker MCP client (Step 1a). One message per
// line, UTF-8, `\n`-terminated, no newline inside a message; a line over MAX_LINE_BYTES is a
// protocol error. The design follows inflect-compliance src/lib/mcp/wire-transport.ts and
// protocol.ts (OD-96); it is written for this contract, with no SDK.
//
// A request waits at most its deadline. A call that times out, or whose transport closes,
// rejects with BROKER_CALL_FAILED and is never sent again (G7): the caller decides from
// broker evidence what happened, never from the timeout.
import { GranivanError } from '../errors.ts';

export const MAX_LINE_BYTES = 4 * 1024 * 1024;

/** A duplex of lines: `send` writes one line; `onLine` and `onClose` deliver what arrives. */
export interface LineTransport {
  send(line: string): void;
  onLine(listener: (line: string) => void): void;
  onClose(listener: (reason: string) => void): void;
  close(): Promise<void>;
}

export interface JsonRpcError {
  readonly code: number;
  readonly message: string;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: ReturnType<typeof setTimeout> };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A JSON-RPC client connection over one line transport. */
export class JsonRpcConnection {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closedReason: string | null = null;
  /** Answers dropped because their request had already been answered or had timed out. */
  staleAnswers = 0;

  private readonly transport: LineTransport;

  constructor(transport: LineTransport) {
    this.transport = transport;
    transport.onLine((line) => this.receive(line));
    transport.onClose((reason) => this.fail(`the transport closed: ${reason}`));
  }

  /** Sends one request and waits for its response, at most `timeoutMs`. Never retried. */
  request(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (this.closedReason !== null) return Promise.reject(new GranivanError('BROKER_CALL_FAILED', `the connection is closed (${this.closedReason})`));
    const id = this.nextId++;
    const line = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    if (line.includes('\n')) return Promise.reject(new GranivanError('BROKER_CALL_FAILED', 'a request would span two lines'));
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) return Promise.reject(new GranivanError('BROKER_CALL_FAILED', 'a request is over the line limit'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new GranivanError('BROKER_CALL_FAILED', `${method} timed out after ${String(timeoutMs)} ms; its outcome is unknown`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.transport.send(line);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new GranivanError('BROKER_CALL_FAILED', `${method} could not be written to the transport`));
      }
    });
  }

  /** Sends a notification (no id, no response). */
  notify(method: string, params: Record<string, unknown>): void {
    if (this.closedReason !== null) throw new GranivanError('BROKER_CALL_FAILED', `the connection is closed (${this.closedReason})`);
    this.transport.send(JSON.stringify({ jsonrpc: '2.0', method, params }));
  }

  async close(): Promise<void> {
    this.fail('closed by the client');
    await this.transport.close();
  }

  private receive(line: string): void {
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) return this.fail('a line over the limit arrived');
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return this.fail('a line that is not JSON arrived');
    }
    if (!isObject(msg) || msg['jsonrpc'] !== '2.0' || typeof msg['id'] !== 'number') return this.fail('a message that is not a JSON-RPC response arrived');
    const waiting = this.pending.get(msg['id']);
    if (waiting === undefined) {
      // An id this connection sent before (a duplicate, or an answer after its timeout) is
      // dropped and counted; an id it never sent means the stream cannot be trusted.
      if (msg['id'] >= 1 && msg['id'] < this.nextId) {
        this.staleAnswers += 1;
        return;
      }
      return this.fail('an answer to a request never sent arrived', 'BROKER_RESPONSE_INVALID');
    }
    this.pending.delete(msg['id']);
    clearTimeout(waiting.timer);
    if (isObject(msg['error'])) {
      const e = msg['error'];
      const err: JsonRpcError = { code: typeof e['code'] === 'number' ? e['code'] : 0, message: typeof e['message'] === 'string' ? e['message'].slice(0, 200) : '' };
      waiting.reject(Object.assign(new GranivanError('BROKER_CALL_FAILED', `the remote answered JSON-RPC error ${String(err.code)}`), { rpc: err }));
      return;
    }
    if (!Object.hasOwn(msg, 'result')) return waiting.reject(new GranivanError('BROKER_CALL_FAILED', 'a response carried neither result nor error'));
    waiting.resolve(msg['result']);
  }

  private fail(reason: string, code: 'BROKER_CALL_FAILED' | 'BROKER_RESPONSE_INVALID' = 'BROKER_CALL_FAILED'): void {
    if (this.closedReason === null) this.closedReason = reason;
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new GranivanError(code, reason));
      this.pending.delete(id);
    }
  }
}

/** A line transport over a byte stream pair (a child process's stdout and stdin, or one socket). */
export function streamTransport(readable: NodeJS.ReadableStream, writable: NodeJS.WritableStream, close: () => Promise<void>): LineTransport {
  const lineListeners: ((l: string) => void)[] = [];
  const closeListeners: ((r: string) => void)[] = [];
  let buffer = '';
  let closed = false;
  const fireClose = (reason: string) => {
    if (closed) return;
    closed = true;
    for (const l of closeListeners) l(reason);
  };
  readable.setEncoding('utf8');
  readable.on('data', (chunk: string) => {
    buffer += chunk;
    let i: number;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.length > 0) for (const l of lineListeners) l(line);
    }
    if (Buffer.byteLength(buffer, 'utf8') > MAX_LINE_BYTES) {
      buffer = '';
      fireClose('a line over the limit');
    }
  });
  readable.on('end', () => fireClose('end of stream'));
  // A socket reset closes without an end.
  readable.on('close', () => fireClose('stream closed'));
  return {
    send: (line) => {
      writable.write(`${line}\n`);
    },
    onLine: (l) => lineListeners.push(l),
    onClose: (l) => closeListeners.push(l),
    close,
  };
}
