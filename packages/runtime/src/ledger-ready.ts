// Ledger readiness and the sealer start (Step 0e, spec 2.7.3 and 2.7.5; OD-86). The
// process reads its own ledger_status row on the system chain, keyed by its registry name,
// so another process's fresh row cannot make it pass. A sealer child that has exited makes
// the check fail at once; 0e does not restart it (0f owns supervision).
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { bindingTokensIn, otherBinding, type Binding } from '@granivan/core';
import type { DbClientOptions } from '@granivan/db';
import {
  LEDGER_RECORD_TYPES,
  systemChain,
  type ChainId,
  openSpool,
  startSealerChild,
  type LedgerWritableReading,
  type SealerChildExit,
  type SealerChildHandle,
  type SealerEvent,
  type SpoolHealth,
  type SpoolWriter,
} from '@granivan/ledger';
import type { LedgerConfig } from './config/check.ts';
import { ConfigRefusal } from './config/refusal.ts';
import type { ReadyCheck } from './readiness.ts';

export interface LedgerReader {
  read(chainId: ChainId): Promise<LedgerWritableReading>;
}

export interface SealerExitWatch {
  /** Null while the child runs. */
  exit(): SealerChildExit | null;
}

export function watchSealer(handle: Pick<SealerChildHandle, 'exited'>): SealerExitWatch {
  let exit: SealerChildExit | null = null;
  void handle.exited.then((e) => {
    exit = e;
  });
  return { exit: () => exit };
}

export function ledgerReadyCheck(reader: LedgerReader, sealer: SealerExitWatch): ReadyCheck {
  return {
    name: 'ledger',
    failCode: 'LEDGER_UNWRITABLE',
    run: async () => {
      if (sealer.exit() !== null) return { status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_EXITED' };
      const r = await reader.read(systemChain);
      if (r.verdict === 'WRITABLE') return { status: 'ok' };
      return { status: 'error', code: 'LEDGER_UNWRITABLE', detail: r.reason };
    },
  };
}

export interface LedgerStart {
  readonly binding: Binding;
  readonly database: string;
  readonly processName: string;
  readonly ledger: LedgerConfig;
}

/**
 * The spool root as the filesystem resolves it: the real path of its deepest existing
 * ancestor, with the components that do not exist yet appended (openSpool creates them).
 */
export function resolvedSpoolRoot(spoolRoot: string, realpath: (p: string) => string = realpathSync): string {
  const missing: string[] = [];
  let at = path.resolve(spoolRoot);
  for (;;) {
    try {
      return path.join(realpath(at), ...missing.reverse());
    } catch (err) {
      const parent = path.dirname(at);
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || parent === at) throw err;
      missing.push(path.basename(at));
      at = parent;
    }
  }
}

/**
 * Start step 11, before the spool is opened (G41): a spool root that resolves, through a
 * link, into a directory of the other binding is refused. The configured text was scanned
 * for the other binding's token at step 8; this scans where it leads. The reason names
 * the key path, never the path.
 */
export function checkSpoolRootBinding(spoolRoot: string, binding: Binding, realpath?: (p: string) => string): void {
  const other = otherBinding(binding);
  let resolved: string;
  try {
    resolved = resolvedSpoolRoot(spoolRoot, realpath);
  } catch {
    throw new ConfigRefusal('CONFIG_REFUSED', 'ledger.spool_root cannot be resolved', { keyPath: 'ledger.spool_root' });
  }
  if (bindingTokensIn(resolved).includes(other)) {
    throw new ConfigRefusal('BINDING_MISMATCH', `ledger.spool_root resolves to a path that carries the binding token ${other}`, {
      keyPath: 'ledger.spool_root',
    });
  }
}

/** Start step 11: the process becomes the spool owner; 0d's errors are raised before any socket. */
export async function openProcessSpool(s: LedgerStart, wake: () => void, health: (h: SpoolHealth) => void): Promise<SpoolWriter> {
  return openSpool({
    spoolRoot: s.ledger.spoolRoot,
    binding: s.binding,
    database: s.database,
    processName: s.processName,
    registry: LEDGER_RECORD_TYPES,
    onAccepted: wake,
    onSpoolHealth: health,
  });
}

/** Start step 13: fork the sealer child after the spool is open, so it finds its parent's owner lock. */
export function forkSealer(
  s: LedgerStart,
  dbClient: DbClientOptions,
  events: (e: SealerEvent) => void,
  execArgv: readonly string[],
): Promise<SealerChildHandle> {
  return startSealerChild(
    {
      spoolRoot: s.ledger.spoolRoot,
      binding: s.binding,
      database: s.database,
      processName: s.processName,
      lockTimeoutMs: s.ledger.lockTimeoutMs,
      passIntervalMs: s.ledger.passIntervalMs,
      chains: [],
      dbClient,
      childEntry: s.ledger.sealerChildEntry,
    },
    events,
    { execArgv },
  );
}
