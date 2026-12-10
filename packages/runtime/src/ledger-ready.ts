// Ledger readiness and the sealer start (Step 0e, spec 2.7.3 and 2.7.5; OD-86). The
// process reads its own ledger_status row on the system chain, keyed by its registry name,
// so another process's fresh row cannot make it pass. A sealer child that has exited makes
// the check fail at once; 0e does not restart it (0f owns supervision).
import type { Binding } from '@granivan/core';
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
