// The fake broker for Jest tests (Step 1a, used by Steps 1d to 1g2): starts
// `python -m granivan_broker_fake --personality <p> --control` through the guarded Python
// helper (the network guard first), connects the broker MCP client through its start gate,
// and exposes the fake's test-only control methods (`fake/*`) on the same connection.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BrokerClient, parseBrokerToolPins } from '../../packages/core/src/mcp/broker-client.ts';
import { JsonRpcConnection, streamTransport } from '../../packages/core/src/mcp/json-rpc.ts';
import { BROKER_TOOL_TABLE, type BrokerToolName } from '../../packages/core/schemas/broker-tools.ts';
import { spawnPythonChild } from './python-child.ts';
import { REPO_ROOT } from './repo-files.ts';

export type Personality = 'alpaca' | 'ibkr';

export const BROKER_TOOL_PINS = parseBrokerToolPins(readFileSync(path.join(REPO_ROOT, 'packages/core/schemas/generated/broker-tools.json'), 'utf8'));
export const ALL_BROKER_TOOLS: readonly BrokerToolName[] = BROKER_TOOL_TABLE.map((t) => t.name);

export interface FakeBroker {
  readonly client: BrokerClient;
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
}

/** Starts the fake broker and connects the gated client; a refused gate stops the child and rethrows. */
export async function startFakeBroker(o: StartFakeBrokerOptions): Promise<FakeBroker> {
  const child = spawnPythonChild({ module: 'granivan_broker_fake', args: ['--personality', o.personality, '--control'] });
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => {
    stderr = (stderr + d.toString('utf8')).slice(-4000);
  });
  const stop = () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once('exit', () => resolve());
      child.stdin.end();
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    });
  const conn = new JsonRpcConnection(streamTransport(child.stdout, child.stdin, stop));
  const timeoutMs = o.timeoutMs ?? 10_000;
  try {
    const client = await BrokerClient.connect(conn, {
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
      control: (method, params = {}) => conn.request(method, params, timeoutMs),
      close: () => conn.close(),
    };
  } catch (err) {
    await conn.close();
    if (err instanceof Error && stderr !== '') err.message += `\n(fake broker stderr: ${stderr.trim().split('\n').slice(-3).join(' | ')})`;
    throw err;
  }
}
