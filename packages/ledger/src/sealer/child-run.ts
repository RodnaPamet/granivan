// The body of a child sealer (Step 0d, spec 2.4.9), apart from its entry so a crash-test
// fixture can run it with a port hook. The options arrive in the first IPC message, never
// in argv or the environment; the password is read from the file 0c's options name.
// Exit codes: 0 stopped, 3 halted, anything else crashed (0d does not restart it).
import { createDbClient, type DbClientOptions } from '@granivan/db';
import { systemClock } from '@granivan/core';
import { LEDGER_RECORD_TYPES } from '../record-types.ts';
import { postgresSealerDbPort, type PortHooks } from './db-port.ts';
import { createSealer, type Sealer, type SealerEvent } from './sealer.ts';
import type { ChainId } from '../chain-id.ts';
import type { Binding } from '@granivan/db';

export interface ChildStartMessage {
  readonly type: 'start';
  readonly options: {
    readonly spoolRoot: string;
    readonly binding: Binding;
    readonly database: string;
    readonly processName: string;
    readonly lockTimeoutMs: number;
    readonly passIntervalMs: number;
    readonly chains: readonly ChainId[];
    readonly dbClient: DbClientOptions;
    readonly ownerStartToken: string;
  };
}

export type ParentMessage = ChildStartMessage | { readonly type: 'wake' } | { readonly type: 'health'; readonly state: 'UNWRITABLE' | 'OK' };
export type ChildMessage =
  | { readonly type: 'started' }
  | { readonly type: 'start-failed'; readonly message: string }
  | { readonly type: 'event'; readonly event: SealerEvent }
  | { readonly type: 'halted'; readonly code: string | null };

export function runSealerChild(hooks: PortHooks = {}): void {
  if (typeof process.send !== 'function') throw new Error('the sealer child runs only under child_process.fork');
  const send = (m: ChildMessage) => {
    if (process.connected) process.send?.(m);
  };
  let sealer: Sealer | null = null;
  let closeDb: (() => Promise<void>) | null = null;
  let exiting = false;

  const exit = async (code: number) => {
    if (exiting) return;
    exiting = true;
    await sealer?.stop().catch(() => undefined);
    await closeDb?.().catch(() => undefined);
    process.exit(code);
  };

  process.on('SIGTERM', () => void exit(0));
  process.on('disconnect', () => void exit(0));
  process.on('message', (raw: unknown) => {
    const m = raw as ParentMessage;
    if (m.type === 'wake') sealer?.wake();
    else if (m.type === 'health') sealer?.reportSpoolHealth(m.state === 'OK' ? { state: 'OK' } : { state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE' });
    else if (m.type === 'start' && sealer === null) void start(m);
  });

  async function start(m: ChildStartMessage): Promise<void> {
    const o = m.options;
    try {
      const db = createDbClient(o.dbClient);
      closeDb = () => db.close();
      sealer = createSealer({
        spoolRoot: o.spoolRoot,
        binding: o.binding,
        database: o.database,
        processName: o.processName,
        owner: { pid: process.ppid, startToken: o.ownerStartToken },
        db: postgresSealerDbPort(db, o.processName, o.lockTimeoutMs, hooks),
        lockTimeoutMs: o.lockTimeoutMs,
        passIntervalMs: o.passIntervalMs,
        chains: o.chains,
        registry: LEDGER_RECORD_TYPES,
        clock: systemClock,
        events: (event) => {
          send({ type: 'event', event });
          if (event.type === 'sealer.halted') {
            send({ type: 'halted', code: event.code });
            void exit(3);
          }
        },
      });
      await sealer.start();
      send({ type: 'started' });
    } catch (err) {
      send({ type: 'start-failed', message: err instanceof Error ? err.message : String(err) });
      await exit(sealer?.state === 'HALTED' ? 3 : 1);
    }
  }
}
