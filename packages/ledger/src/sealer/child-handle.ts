// startSealerChild (Step 0d, spec 2.4.9, OD-86): the parent's side of a sealer run as a
// child process, so a stopped sealer (SIGSTOP) never freezes the writer in its parent.
// The child entry is a required absolute path (no module here resolves its own location).
// The options go in the first IPC message. wake() and reportSpoolHealth() send at most one
// message until the previous send's callback fires, so a stopped child cannot make the
// parent buffer without bound; the writer never waits on the child.
import { fork, type ChildProcess } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { parseDbClientOptions, type DbClientOptions } from '@granivan/db';
import { LedgerError } from '../codes.ts';
import {
  absolutePathOption,
  bindingOption,
  configInvalid,
  databaseOption,
  intOption,
  lockTimeoutOption,
  optionsObject,
  processNameOption,
  requireKey,
} from '../config.ts';
import { isChainId } from '../chain-id.ts';
import { defaultProcessInfo, type ProcessInfo } from '../spool/process-info.ts';
import type { SpoolHealth } from '../spool/writer.ts';
import type { ChildMessage, ParentMessage } from './child-run.ts';
import type { SealerEvent, SealerOptions } from './sealer.ts';

export interface SealerChildOptions
  extends Omit<SealerOptions, 'db' | 'clock' | 'events' | 'fs' | 'processInfo' | 'registry' | 'owner'> {
  /** 0c's options; the password comes from a file path (OD-91). */
  readonly dbClient: DbClientOptions;
  /** Absolute path of child-main.ts (or a test fixture that wraps it). */
  readonly childEntry: string;
}

export interface SealerChildExit {
  readonly code: number | null;
  readonly signal: string | null;
  readonly haltCode: string | null;
}

export interface SealerChildHandle {
  readonly pid: number;
  /** SIGTERM; the child runs stop() and exits 0. */
  stop(): Promise<SealerChildExit>;
  /** SIGKILL, for a shutdown stage whose budget ran out (Step 0f): the spool keeps every unsealed line. */
  kill(): void;
  readonly exited: Promise<SealerChildExit>;
  wake(): void;
  reportSpoolHealth(h: SpoolHealth): void;
}

export interface StartSealerChildTestOptions {
  /** Tests only: e.g. ['--import', '<abs>/tests/setup/network-guard.setup.ts']. Production passes none. */
  readonly execArgv?: readonly string[];
  readonly processInfo?: ProcessInfo;
}

/** The child's lock wait plus five seconds bounds how long a stalled child can hold a chain lock. */
export const SEALER_TRANSACTION_SLACK_MS = 5000;

export function validateSealerChildOptions(input: unknown): SealerChildOptions {
  const o = optionsObject(input, 'options');
  const childEntry = requireKey(o, 'childEntry');
  if (typeof childEntry !== 'string' || !isAbsolute(childEntry)) configInvalid('childEntry', 'must be an absolute path');
  absolutePathOption(o, 'spoolRoot');
  const binding = bindingOption(o);
  databaseOption(o, binding);
  processNameOption(o);
  const lockTimeoutMs = lockTimeoutOption(o);
  intOption(o, 'passIntervalMs', 10, 60_000);
  const chains = requireKey(o, 'chains');
  if (!Array.isArray(chains) || !chains.every(isChainId)) configInvalid('chains', 'must be an array of chain ids');
  let db: DbClientOptions;
  try {
    db = parseDbClientOptions(requireKey(o, 'dbClient'));
  } catch (err) {
    if (err instanceof LedgerError) throw err;
    configInvalid('dbClient', err instanceof Error ? err.message : String(err));
  }
  if (db.binding !== binding || db.database !== o['database']) configInvalid('dbClient', 'must name the sealer\'s binding and database');
  if (db.transactionTimeoutMs > lockTimeoutMs + SEALER_TRANSACTION_SLACK_MS) {
    configInvalid('dbClient.transactionTimeoutMs', `must be at most lockTimeoutMs + ${SEALER_TRANSACTION_SLACK_MS}`);
  }
  return input as SealerChildOptions;
}

export async function startSealerChild(
  options: SealerChildOptions,
  events: (e: SealerEvent) => void,
  test: StartSealerChildTestOptions = {},
): Promise<SealerChildHandle> {
  const o = validateSealerChildOptions(options);
  const info = test.processInfo ?? defaultProcessInfo();
  const ownerStartToken = info.startToken(process.pid);
  if (ownerStartToken === null) throw new LedgerError('LEDGER_CONFIG_INVALID', 'cannot read this process\'s start time');
  const child: ChildProcess = fork(o.childEntry, [], {
    execArgv: [...(test.execArgv ?? [])],
    serialization: 'json',
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  let haltCode: string | null = null;
  const exited = new Promise<SealerChildExit>((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal, haltCode }));
  });

  // Coalesced sends: one in flight; a later request replaces what waits.
  let inFlight = false;
  let waiting: ParentMessage | null = null;
  const send = (m: ParentMessage) => {
    if (!child.connected) return;
    if (inFlight) {
      waiting = m.type === 'wake' && waiting !== null ? waiting : m;
      return;
    }
    inFlight = true;
    child.send(m, () => {
      inFlight = false;
      const next = waiting;
      waiting = null;
      if (next !== null) send(next);
    });
  };

  const started = new Promise<void>((resolve, reject) => {
    child.on('message', (raw: unknown) => {
      const m = raw as ChildMessage;
      if (m.type === 'event') {
        try {
          events(m.event);
        } catch {
          // A sink that throws never stops the parent.
        }
      } else if (m.type === 'halted') haltCode = m.code;
      else if (m.type === 'started') resolve();
      else if (m.type === 'start-failed') reject(new LedgerError('LEDGER_CONFIG_INVALID', `the sealer child refused to start: ${m.message}`));
    });
    void exited.then((e) => reject(new LedgerError('LEDGER_CONFIG_INVALID', `the sealer child exited before it started (code ${String(e.code)})`)));
  });

  child.send({
    type: 'start',
    options: {
      spoolRoot: o.spoolRoot,
      binding: o.binding,
      database: o.database,
      processName: o.processName,
      lockTimeoutMs: o.lockTimeoutMs,
      passIntervalMs: o.passIntervalMs,
      chains: o.chains,
      dbClient: o.dbClient,
      ownerStartToken,
    },
  } satisfies ParentMessage);

  try {
    await started;
  } catch (err) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
    throw err;
  }

  return {
    pid: child.pid as number,
    exited,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      return exited;
    },
    kill() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
    wake: () => send({ type: 'wake' }),
    reportSpoolHealth: (h) => send({ type: 'health', state: h.state }),
  };
}

