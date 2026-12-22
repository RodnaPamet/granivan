// The broker MCP client (Step 1a): the one way TypeScript calls a broker service. It speaks
// the broker contract (schemas/broker-contract.ts, broker-tools.ts) over JSON-RPC, and
// refuses to start unless every tool the remote lists is classified and pinned:
// - a tool the classification table does not name: BROKER_TOOL_UNCLASSIFIED;
// - a kind that differs from the table (read only if `readOnlyHint` is literally true), a
//   definition whose content id differs from its pin, a pin not APPROVED, or a needed tool
//   the remote does not list: BROKER_TOOL_DRIFT.
// A call validates its arguments before sending (BROKER_REQUEST_INVALID, nothing sent) and its
// result after (BROKER_RESPONSE_INVALID, nothing used: an output outside the contract, or a
// text content that is not the canonical text of structuredContent); it is never retried
// (G7). A call to a tool outside the needed set is BROKER_REQUEST_INVALID, nothing sent.
//
// Pattern from inflect-compliance src/app-layer/integrations/mcp/client.ts,
// src/lib/mcp/tool-write-classification.ts, pinned-definition.ts and tool-output-schemas.ts
// (OD-96), gated on `status === 'APPROVED'`; no trust-on-first-use pin, no safeFetch.
import { BROKER_TOOL_DEFINITION_DOMAIN, BROKER_TOOL_TABLE, BROKER_TOOLS_FORMAT, type BrokerToolKind, type BrokerToolName } from '../../schemas/broker-tools.ts';
import { BROKER_TOOL_ERROR_CODES, BrokerToolError } from '../../schemas/broker-contract.ts';
import { SCHEMAS } from '../../schemas/index.ts';
import { canonicalJsonText } from '../canonical-json.ts';
import { contentId } from '../content-id.ts';
import { GranivanError } from '../errors.ts';
import type { JsonRpcConnection } from './json-rpc.ts';

export const MCP_PROTOCOL_VERSION = '2025-06-18';
/**
 * The key of initialize's `_meta` that carries an order service's client token (Step 1b2,
 * §3.5): an order service serves one client, its Executor, and drops a connection whose
 * initialize does not carry the token. The twin of granivan_core.mcp.client.CLIENT_TOKEN_META.
 */
export const CLIENT_TOKEN_META = 'granivan/client_token';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Default deny: a tool is a read only when its definition says `readOnlyHint: true`, literally. */
export function classifyTool(definition: unknown): BrokerToolKind {
  if (!isObject(definition)) return 'write';
  const annotations = definition['annotations'];
  return isObject(annotations) && annotations['readOnlyHint'] === true ? 'read' : 'write';
}

export interface BrokerToolPin {
  readonly name: string;
  readonly kind: BrokerToolKind;
  readonly status: string;
  readonly definitionId: string;
}

/** Reads the pins file (schemas/generated/broker-tools.json); refuses a malformed one. */
export function parseBrokerToolPins(text: string): ReadonlyMap<string, BrokerToolPin> {
  const bad = (why: string) => new GranivanError('BROKER_TOOL_DRIFT', `the pins file is malformed: ${why}`);
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw bad('not JSON');
  }
  if (!isObject(doc) || doc['format'] !== BROKER_TOOLS_FORMAT || doc['domain'] !== BROKER_TOOL_DEFINITION_DOMAIN || !Array.isArray(doc['tools'])) throw bad('format');
  const pins = new Map<string, BrokerToolPin>();
  for (const t of doc['tools'] as unknown[]) {
    if (!isObject(t) || typeof t['name'] !== 'string' || (t['kind'] !== 'read' && t['kind'] !== 'write') || typeof t['status'] !== 'string' || typeof t['definition_id'] !== 'string') {
      throw bad('a tool entry');
    }
    if (pins.has(t['name'])) throw bad(`${t['name']} is pinned twice`);
    pins.set(t['name'], { name: t['name'], kind: t['kind'], status: t['status'], definitionId: t['definition_id'] });
  }
  return pins;
}

const TABLE = new Map<string, (typeof BROKER_TOOL_TABLE)[number]>(BROKER_TOOL_TABLE.map((t) => [t.name, t]));

/** The start gate: every remote tool classified and pinned, every needed tool present. */
export function checkRemoteTools(remote: readonly unknown[], pins: ReadonlyMap<string, BrokerToolPin>, needed: readonly BrokerToolName[]): void {
  const seen = new Set<string>();
  for (const def of remote) {
    const name = isObject(def) && typeof def['name'] === 'string' ? def['name'] : '';
    const entry = TABLE.get(name);
    if (entry === undefined) throw new GranivanError('BROKER_TOOL_UNCLASSIFIED', `the remote lists a tool the classification table does not name: ${JSON.stringify(name).slice(0, 80)}`);
    if (seen.has(name)) throw new GranivanError('BROKER_TOOL_DRIFT', `the remote lists ${name} twice`);
    seen.add(name);
    if (classifyTool(def) !== entry.kind) throw new GranivanError('BROKER_TOOL_DRIFT', `${name} is a ${entry.kind} in the table but the remote's readOnlyHint says ${classifyTool(def)}`);
    const pin = pins.get(name);
    if (pin === undefined || pin.status !== 'APPROVED') throw new GranivanError('BROKER_TOOL_DRIFT', `${name} has no APPROVED pin`);
    let id: string;
    try {
      id = contentId(BROKER_TOOL_DEFINITION_DOMAIN, def);
    } catch {
      throw new GranivanError('BROKER_TOOL_DRIFT', `${name}'s definition is not canonical JSON`);
    }
    if (id !== pin.definitionId) throw new GranivanError('BROKER_TOOL_DRIFT', `${name}'s definition differs from its pin`);
  }
  for (const n of needed) if (!seen.has(n)) throw new GranivanError('BROKER_TOOL_DRIFT', `the remote does not list ${n}`);
}

export interface BrokerClientOptions {
  readonly pins: ReadonlyMap<string, BrokerToolPin>;
  /** The tools this caller uses; a remote without one of them is refused. */
  readonly needed: readonly BrokerToolName[];
  /**
   * Tools this caller uses when the remote lists them (Step 1e2: the Reconciler's activities
   * and account reads, which the IBKR order service does not serve). One the remote lists is pinned and
   * callable like a needed one; one it does not list is refused at the call, nothing sent.
   */
  readonly optional?: readonly BrokerToolName[];
  /** The deadline of each request, in ms. */
  readonly timeoutMs: number;
  readonly clientName: string;
  /** An order service's client token (Step 1b2), read by the caller from its secret file; sent once, in initialize. */
  readonly clientToken?: string;
  /** Test-only hook between initialize and tools/list (the fake broker's control calls). */
  readonly beforeList?: (conn: JsonRpcConnection) => Promise<void>;
}

/** A tool's result: the validated output, or the contract error the broker answered. */
export type BrokerResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: (typeof BROKER_TOOL_ERROR_CODES)[number]; readonly detail: string };

type ToolOutput<N extends BrokerToolName> = import('zod').infer<(typeof SCHEMAS)[Extract<(typeof BROKER_TOOL_TABLE)[number], { name: N }>['output']]>;

export class BrokerClient {
  private readonly conn: JsonRpcConnection;
  private readonly timeoutMs: number;
  private readonly allowed: ReadonlySet<string>;

  private constructor(conn: JsonRpcConnection, timeoutMs: number, allowed: ReadonlySet<string>) {
    this.conn = conn;
    this.timeoutMs = timeoutMs;
    this.allowed = allowed;
  }

  /** initialize, tools/list and the gate; refuses before any tool is called. */
  static async connect(conn: JsonRpcConnection, o: BrokerClientOptions): Promise<BrokerClient> {
    const params: Record<string, unknown> = { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: o.clientName, version: '1a' } };
    if (o.clientToken !== undefined) params['_meta'] = { [CLIENT_TOKEN_META]: o.clientToken };
    const init = await conn.request('initialize', params, o.timeoutMs);
    if (!isObject(init) || init['protocolVersion'] !== MCP_PROTOCOL_VERSION) throw new GranivanError('BROKER_TOOL_DRIFT', 'the remote speaks another MCP protocol version');
    conn.notify('notifications/initialized', {});
    if (o.beforeList !== undefined) await o.beforeList(conn);
    const listed = await conn.request('tools/list', {}, o.timeoutMs);
    if (!isObject(listed) || !Array.isArray(listed['tools'])) throw new GranivanError('BROKER_RESPONSE_INVALID', 'tools/list did not answer a list of tools');
    const remote = listed['tools'] as unknown[];
    checkRemoteTools(remote, o.pins, o.needed);
    const names = new Set(remote.map((d) => (isObject(d) && typeof d['name'] === 'string' ? d['name'] : '')));
    return new BrokerClient(conn, o.timeoutMs, new Set([...o.needed, ...(o.optional ?? []).filter((n) => names.has(n))]));
  }

  /** Whether this client may call `name`: a needed tool, or an optional one the remote listed. */
  lists(name: BrokerToolName): boolean {
    return this.allowed.has(name);
  }

  /** Calls one tool. Arguments are checked before sending; the result after. Never retried. */
  async call<N extends BrokerToolName>(name: N, args: unknown): Promise<BrokerResult<ToolOutput<N>>> {
    const entry = TABLE.get(name);
    if (entry === undefined || !this.allowed.has(name)) throw new GranivanError('BROKER_REQUEST_INVALID', `${name} is not a tool this client needs; nothing was sent`);
    const input = SCHEMAS[entry.input].safeParse(args);
    if (!input.success) throw new GranivanError('BROKER_REQUEST_INVALID', `the arguments of ${name} fail the contract; nothing was sent`);
    const result = await this.conn.request('tools/call', { name, arguments: input.data as Record<string, unknown> }, this.timeoutMs);
    if (!isObject(result) || typeof result['isError'] !== 'boolean' || !isObject(result['structuredContent'])) {
      throw new GranivanError('BROKER_RESPONSE_INVALID', `${name} answered without structuredContent and isError`);
    }
    // The text content is the canonical text of structuredContent, or the answer is not used.
    const content = result['content'];
    let expected: string;
    try {
      expected = canonicalJsonText(result['structuredContent']);
    } catch {
      throw new GranivanError('BROKER_RESPONSE_INVALID', `${name} answered structuredContent that is not canonical JSON`);
    }
    if (!Array.isArray(content) || content.length !== 1 || !isObject(content[0]) || content[0]['type'] !== 'text' || content[0]['text'] !== expected) {
      throw new GranivanError('BROKER_RESPONSE_INVALID', `${name} answered a text content that differs from its structuredContent`);
    }
    if (result['isError']) {
      const err = BrokerToolError.safeParse(result['structuredContent']);
      if (!err.success) throw new GranivanError('BROKER_RESPONSE_INVALID', `${name} answered an error outside the contract`);
      return { ok: false, code: err.data.code, detail: err.data.detail };
    }
    const out = SCHEMAS[entry.output].safeParse(result['structuredContent']);
    if (!out.success) throw new GranivanError('BROKER_RESPONSE_INVALID', `${name} answered a result outside the contract; it is not used`);
    return { ok: true, value: out.data as ToolOutput<N> };
  }

  close(): Promise<void> {
    return this.conn.close();
  }
}
