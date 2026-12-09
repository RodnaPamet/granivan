// G49: tests never reach a broker, a data vendor or a model vendor.
//
// installNetworkGuard() replaces net.Socket.prototype.connect, the call every
// TCP and TLS client in Node goes through (net, tls, http, https and fetch).
// A connection to a host that is not loopback, and not a host named in
// GRANIVAN_TEST_DB_HOST (the CI database service Step 0c adds), throws
// NetworkRefusedError synchronously. The original connect, which is where
// Node resolves the host name, is never called, so no DNS lookup happens.
import net from 'node:net';

export class NetworkRefusedError extends Error {
  readonly host: string;

  constructor(host: string) {
    super(`G49: the test network guard refused an outbound connection to ${host}`);
    this.name = 'NetworkRefusedError';
    this.host = host;
  }
}

const LOOPBACK = ['localhost', '127.0.0.1', '::1'];

export function allowedHosts(env: NodeJS.ProcessEnv = process.env): ReadonlySet<string> {
  const extra = (env['GRANIVAN_TEST_DB_HOST'] ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter((host) => host.length > 0);
  return new Set([...LOOPBACK, ...extra]);
}

type Target = { kind: 'ipc' } | { kind: 'tcp'; host: string };

/** Reads the target from any argument shape net.Socket#connect accepts. */
export function targetOf(args: readonly unknown[]): Target {
  // net.connect() passes its normalised arguments as one array.
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (typeof first === 'string') return { kind: 'ipc' };
  if (typeof first === 'number') {
    const host = typeof args[1] === 'string' ? args[1] : 'localhost';
    return { kind: 'tcp', host };
  }
  if (first !== null && typeof first === 'object') {
    const options = first as { path?: unknown; host?: unknown };
    if (typeof options.path === 'string') return { kind: 'ipc' };
    return { kind: 'tcp', host: typeof options.host === 'string' ? options.host : 'localhost' };
  }
  return { kind: 'tcp', host: 'localhost' };
}

type Connect = typeof net.Socket.prototype.connect;

export const guardState: { originalConnect: Connect; installed: boolean } = {
  originalConnect: net.Socket.prototype.connect,
  installed: false,
};

export function installNetworkGuard(env: NodeJS.ProcessEnv = process.env): void {
  if (guardState.installed) return;
  const allowed = allowedHosts(env);
  const guarded = function guardedConnect(this: net.Socket, ...args: unknown[]): net.Socket {
    const target = targetOf(args);
    if (target.kind === 'tcp' && !allowed.has(stripBrackets(target.host))) {
      throw new NetworkRefusedError(target.host);
    }
    return (guardState.originalConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  };
  net.Socket.prototype.connect = guarded as Connect;
  guardState.installed = true;
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}
