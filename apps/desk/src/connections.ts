// Desk's two database connections (Step 0e, spec 2.3; G41, OD-92). Desk is one process
// that serves both bindings. Both connection sections are declared and checked in every
// profile, but the live one is never opened while the brake holds: no client is built and
// its password file is not touched. Every read goes through readFrom, which labels the
// result with the binding it came from. Step 7d deletes the `brake` parameter; then only
// the desk role's grants gate the live connection.
//
// Step 1h: once the paper binding checks, connectDesk starts the view API and the pages
// (server.ts) on the paper connection, on loopback; close stops them before the clients.
import path from 'node:path';
import { roleOfDesk, type Binding } from '@granivan/core';
import { createDbClient, type DbClient, type DbClientOptions, type Tx } from '@granivan/db';
import {
  checkDatabaseBinding,
  databaseBindingCheck,
  databaseCheck,
  dbClientOptionsOf,
  type Connected,
  type DeskConfig,
  type DeskStartContext,
  type ReadyCheck,
} from '@granivan/runtime';
import { allowedLoginFromFile, SessionStore } from './api/session.ts';
import { createDeskServer, type DeskServer } from './server.ts';

export type OpenDeskConnection<B extends Binding> = { readonly binding: B; readonly state: 'open'; readonly db: DbClient };
export type ClosedDeskConnection<B extends Binding> = { readonly binding: B; readonly state: 'closed'; readonly reason: 'LIVE_NOT_ENABLED' };
export type DeskConnection<B extends Binding> = OpenDeskConnection<B> | ClosedDeskConnection<B>;

export interface DeskConnections {
  readonly paper: OpenDeskConnection<'paper'>;
  readonly live: DeskConnection<'live'>;
}

export interface BindingLabelled<T> {
  readonly binding: Binding;
  readonly value: T;
}

export interface DeskConnectionDeps {
  readonly createDbClient: (o: DbClientOptions) => DbClient;
  /** The password file of a desk role: the one place desk names a secret file. */
  readonly passwordFile: (secretsRoot: string, binding: Binding) => string;
}

export const DESK_CONNECTION_DEPS: DeskConnectionDeps = {
  createDbClient,
  passwordFile: (root, binding) => path.join(root, `db-desk-${binding}`),
};

/** The only function that can open desk's live connection. */
export function openDeskConnections(config: DeskConfig, brake: boolean, secretsRoot: string, deps: DeskConnectionDeps = DESK_CONNECTION_DEPS): DeskConnections {
  const open = <B extends Binding>(binding: B): OpenDeskConnection<B> => ({
    binding,
    state: 'open',
    db: deps.createDbClient(dbClientOptionsOf(config.connections[binding], roleOfDesk(binding), deps.passwordFile(secretsRoot, binding), binding)),
  });
  const paper = open('paper');
  const live: DeskConnection<'live'> = brake ? open('live') : { binding: 'live', state: 'closed', reason: 'LIVE_NOT_ENABLED' };
  return { paper, live };
}

/** Every desk read: one transaction on one binding's connection, labelled with that binding. */
export async function readFrom<T>(c: OpenDeskConnection<Binding>, fn: (tx: Tx) => Promise<T>): Promise<BindingLabelled<T>> {
  const value = await c.db.transaction(fn);
  return { binding: c.binding, value };
}

export function deskLiveConnectionCheck(c: DeskConnection<'live'>, config: DeskConfig, checkTimeoutMs: number): ReadyCheck {
  return {
    name: 'desk_live_connection',
    failCode: 'DATABASE_UNREACHABLE',
    run: async () => {
      if (c.state === 'closed') return { status: 'ok', live: 'closed' };
      await checkDatabaseBinding(c.db, { binding: 'live', database: config.connections.live.name }, checkTimeoutMs);
      return { status: 'ok' };
    },
  };
}

/** Start step 12 for desk: open, check the paper binding (and live, once it may open), and the checks. */
export async function connectDesk(config: DeskConfig, ctx: DeskStartContext, brake: boolean, deps: DeskConnectionDeps = DESK_CONNECTION_DEPS): Promise<Connected> {
  const conns = openDeskConnections(config, brake, ctx.secretsRoot, deps);
  let server: DeskServer | null = null;
  const close = async () => {
    if (server !== null) await server.close().catch(() => undefined);
    await conns.paper.db.close().catch(() => undefined);
    if (conns.live.state === 'open') await conns.live.db.close().catch(() => undefined);
  };
  const timeoutMs = config.probe.checkTimeoutMs;
  try {
    await checkDatabaseBinding(conns.paper.db, { binding: 'paper', database: config.connections.paper.name }, timeoutMs);
    if (conns.live.state === 'open') await checkDatabaseBinding(conns.live.db, { binding: 'live', database: config.connections.live.name }, timeoutMs);
    server = startView(config, ctx, conns.paper);
    const at = await server.listen();
    ctx.log.info('desk.view_listening', { host: at.address, port: at.port });
  } catch (err) {
    await close();
    throw err;
  }
  const paperExpect = { binding: 'paper' as const, database: config.connections.paper.name };
  const checks: ReadyCheck[] = [
    databaseCheck(conns.paper.db, timeoutMs),
    databaseBindingCheck(conns.paper.db, paperExpect, timeoutMs),
    deskLiveConnectionCheck(conns.live, config, timeoutMs),
  ];
  return { checks, close };
}

/** The view API and the pages on the paper connection (Step 1h); live is not served while the brake holds. */
export function startView(config: DeskConfig, ctx: DeskStartContext, paper: OpenDeskConnection<'paper'>): DeskServer {
  const v = config.view;
  const sessions = new SessionStore({ clock: ctx.clock, ttlS: v.session.ttlS, allowedLogin: allowedLoginFromFile(v.session.allowedLoginFile) });
  return createDeskServer({
    deps: { db: paper.db, accountAlias: config.connections.paper.accountAlias, clock: ctx.clock, log: ctx.log, sessions },
    host: v.http.host,
    port: v.http.port,
    pollMs: v.stream.pollMs,
    staleAfterS: v.display.staleAfterS,
  });
}
