// The Executor's one broker service, ibkr-orders of its binding (Step 1e; §3.5, Step 1b2):
// the client `executor-orders-and-venue-quotes` that
// tests/guards/ibkr-orders-clients-are-declared.test.ts declares. It places one order per
// entry or exit, looks orders up by client order id, and reads the venue quotes, positions,
// open and completed orders and executions on the same order session.
//
// One connection per pass that has work, through the MCP client's start gate (every tool
// pinned, the ones it needs present), with the order service's client token in initialize
// when the token file is present (Step 1b2: declared checked-if-present). Each `open()` is a
// fresh connection with its own random id: the UNKNOWN resolver counts lookups on distinct
// connections (§4.8). Every call has its deadline and is never repeated (G7): a call that
// throws is that call's failure with its code.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GranivanError, codeOf, type OrderPathProcess } from '@granivan/core';
import { BrokerClient, parseBrokerToolPins, type BrokerResult, type BrokerToolPin } from '@granivan/core/src/mcp/broker-client.ts';
import { JsonRpcConnection } from '@granivan/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '@granivan/core/src/mcp/tcp.ts';
import type { BrokerToolName } from '@granivan/core/schemas/broker-tools.ts';

/** The tools the Executor calls; the start gate refuses a service without them. */
export const EXECUTOR_ORDER_TOOLS = [
  'place_order',
  'get_order',
  'get_open_orders',
  'get_completed_orders',
  'get_executions',
  'get_positions',
  'get_quotes',
  // The account, for the reconciled records the Observer reads (Step 1e2 item 1). ibkr-orders
  // serves it since the owner's ruling of 2026-12-22 ("Yes, follow-up on 1b2").
  'get_account',
  // Step 1g item 6: entering REDUCING or HALTED cancels every working entry, once.
  'cancel_order',
] as const satisfies readonly BrokerToolName[];
/**
 * The Reconciler's read a service may lack (Step 1e2): the typed activities (AL-16). The fake
 * broker serves it; ibkr-orders does not, because IBKR's API has no activity feed (Step 1b2's
 * note, the owner's ruling of 2026-12-22). Without it every position change no execution
 * explains is a held break, never guessed to be an assignment (G8).
 */
export const EXECUTOR_OPTIONAL_TOOLS = ['get_activities'] as const satisfies readonly BrokerToolName[];
export type ExecutorTool = (typeof EXECUTOR_ORDER_TOOLS)[number] | (typeof EXECUTOR_OPTIONAL_TOOLS)[number];

export interface OrderServiceEndpoint {
  readonly host: string;
  readonly port: number;
  readonly connectTimeoutMs: number;
  readonly callTimeoutMs: number;
}

/** A call's outcome: the tool's own result, or a failure the client raised (a timeout, a shape). */
export type CallOutcome<T = unknown> = BrokerResult<T> | { readonly ok: false; readonly code: string; readonly detail: string; readonly thrown: true };

export interface OrderSession {
  /** This connection's id, random at each open: a fresh connection has a new one. */
  readonly connection: string;
  /** Whether the service listed this tool (an optional one may be absent). */
  lists(name: ExecutorTool): boolean;
  call<T = unknown>(name: ExecutorTool, args: unknown): Promise<CallOutcome<T>>;
  close(): Promise<void>;
}

export interface OrderServiceConnector {
  /** Opens a fresh connection; throws with the connection's failure code. */
  open(): Promise<OrderSession>;
}

/** The reviewed tool pins (packages/core/schemas/generated/broker-tools.json). */
export function brokerToolPins(): ReadonlyMap<string, BrokerToolPin> {
  const file = createRequire(import.meta.url).resolve('@granivan/core/schemas/generated/broker-tools.json');
  return parseBrokerToolPins(readFileSync(file, 'utf8'));
}

/** The client token file this process declares (`broker-client-token`), or undefined when absent. */
export function clientTokenReader(secretsRoot: string, entry: OrderPathProcess): () => Promise<string | undefined> {
  const decl = entry.secrets.find((s) => s.kind === 'broker-client-token');
  return async () => {
    if (decl === undefined) return undefined;
    try {
      return (await readFile(path.join(secretsRoot, decl.name), 'utf8')).trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new GranivanError('SECRET_FILE_INVALID', `${decl.name} could not be read`);
    }
  };
}

/** Wraps a gated client as a session; a throw from a call becomes that call's failure. */
export function sessionOf(client: BrokerClient, connection: string = randomUUID()): OrderSession {
  return {
    connection,
    lists: (name) => client.lists(name),
    async call<T>(name: ExecutorTool, args: unknown): Promise<CallOutcome<T>> {
      try {
        return (await client.call(name, args)) as CallOutcome<T>;
      } catch (err) {
        return { ok: false, code: codeOf(err) ?? 'BROKER_CALL_FAILED', detail: 'the call failed in the client', thrown: true };
      }
    },
    close: () => client.close().catch(() => undefined),
  };
}

/** Connects over TCP through the start gate, once per `open()`. */
export function tcpOrderService(endpoint: OrderServiceEndpoint, pins: ReadonlyMap<string, BrokerToolPin>, clientName: string, clientToken: () => Promise<string | undefined>): OrderServiceConnector {
  return {
    async open() {
      const token = await clientToken();
      const transport = await tcpTransport(endpoint.host, endpoint.port, endpoint.connectTimeoutMs);
      const conn = new JsonRpcConnection(transport);
      try {
        const client = await BrokerClient.connect(conn, {
          pins,
          needed: EXECUTOR_ORDER_TOOLS,
          optional: EXECUTOR_OPTIONAL_TOOLS,
          timeoutMs: endpoint.callTimeoutMs,
          clientName,
          ...(token === undefined ? {} : { clientToken: token }),
        });
        return sessionOf(client);
      } catch (err) {
        await conn.close().catch(() => undefined);
        throw err;
      }
    },
  };
}
