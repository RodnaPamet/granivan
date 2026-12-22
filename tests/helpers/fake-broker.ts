// The fake broker for Jest tests (Step 1a, used by Steps 1d to 1g2): starts
// `python -m granivan_broker_fake --personality <p> --control` through the guarded Python
// helper (the network guard first), connects the broker MCP client through its start gate,
// and exposes the fake's test-only control methods (`fake/*`) on the same connection.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BrokerClient, parseBrokerToolPins } from '../../packages/core/src/mcp/broker-client.ts';
import { JsonRpcConnection, streamTransport, type LineTransport } from '../../packages/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '../../packages/core/src/mcp/tcp.ts';
import { BROKER_TOOL_TABLE, type BrokerToolName } from '../../packages/core/schemas/broker-tools.ts';
import { spawnPythonChild, startListeningPythonChild } from './python-child.ts';
import { REPO_ROOT } from './repo-files.ts';

export type Personality = 'alpaca' | 'ibkr';

export const BROKER_TOOL_PINS = parseBrokerToolPins(readFileSync(path.join(REPO_ROOT, 'packages/core/schemas/generated/broker-tools.json'), 'utf8'));
export const ALL_BROKER_TOOLS: readonly BrokerToolName[] = BROKER_TOOL_TABLE.map((t) => t.name);

export interface FakeBroker {
  readonly client: BrokerClient;
  /** The loopback port it serves on with `tcp: true`, else null. */
  readonly port: number | null;
  /** A `fake/*` control call on the same connection. */
  control(method: `fake/${string}`, params?: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

export interface StartFakeBrokerOptions {
  readonly personality: Personality;
  readonly needed?: readonly BrokerToolName[];
  /** Faults switched on before tools/list, so a drift or a readOnlyHint flip meets the gate. */
  readonly faults?: Record<string, unknown>;
  readonly timeoutMs?: number;
  /** Serve over TCP on a loopback port the fake binds and states itself (`--listen`, Step 1a2) instead of stdio. */
  readonly tcp?: boolean;
}

async function connectWhenListening(port: number, deadlineMs: number): Promise<LineTransport> {
  for (let waited = 0; ; waited += 100) {
    try {
      return await tcpTransport('127.0.0.1', port, 1000);
    } catch (err) {
      if (waited >= deadlineMs) throw err;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

/** Starts the fake broker and connects the gated client; a refused gate stops the child and rethrows. */
export async function startFakeBroker(o: StartFakeBrokerOptions): Promise<FakeBroker> {
  const args = ['--personality', o.personality, '--control'];
  let child: ChildProcessWithoutNullStreams;
  let port: number | null = null;
  let stderr: () => string;
  if (o.tcp === true) {
    // The fake binds port 0 itself and states the port: a port picked here could be taken by
    // another worker's child before the fake binds it, and this test would drive that one.
    const listening = await startListeningPythonChild({ module: 'granivan_broker_fake', args: [...args, '--listen', '127.0.0.1:0'], event: 'fake_broker.listening', deadlineMs: 20_000 });
    ({ child, port } = listening);
    stderr = listening.stderr;
  } else {
    child = spawnPythonChild({ module: 'granivan_broker_fake', args });
    let tail = '';
    child.stderr.on('data', (d: Buffer) => {
      tail = (tail + d.toString('utf8')).slice(-4000);
    });
    stderr = () => tail;
  }
  const stop = () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once('exit', () => resolve());
      child.stdin.end();
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    });
  const timeoutMs = o.timeoutMs ?? 10_000;
  let conn: JsonRpcConnection | null = null;
  try {
    if (port === null) {
      conn = new JsonRpcConnection(streamTransport(child.stdout, child.stdin, stop));
    } else {
      const socket = await connectWhenListening(port, 20_000);
      conn = new JsonRpcConnection({
        ...socket,
        close: async () => {
          await socket.close();
          child.kill('SIGTERM');
          await stop();
        },
      });
    }
    const c = conn;
    const client = await BrokerClient.connect(c, {
      pins: BROKER_TOOL_PINS,
      needed: o.needed ?? ALL_BROKER_TOOLS,
      timeoutMs,
      clientName: 'jest-fake-broker',
      beforeList: async (c) => {
        if (o.faults !== undefined) await c.request('fake/configure', { faults: o.faults }, timeoutMs);
      },
    });
    return {
      client,
      port,
      control: (method, params = {}) => c.request(method, params, timeoutMs),
      close: () => c.close(),
    };
  } catch (err) {
    if (conn === null) {
      child.kill('SIGTERM');
      await stop();
    } else await conn.close();
    if (err instanceof Error && stderr() !== '') err.message += `\n(fake broker stderr: ${stderr().trim().split('\n').slice(-3).join(' | ')})`;
    throw err;
  }
}
