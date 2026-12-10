// The spool writer (Step 0d item 4, spec 2.4.4). seal(record) prepares the record, encodes
// its line and queues it; one flusher writes every queued line (one write each, O_APPEND),
// fsyncs once, and only then tells each caller "accepted" (group commit, queue order).
// A new file's directory is fsynced before its first line is acknowledged. Any write or
// fsync error refuses every line of that flush with LEDGER_SPOOL_UNWRITABLE, closes the
// file for good and reports UNWRITABLE to the sealer; nothing is acknowledged on an error
// path. A refused record may still be sealed later if its bytes reached disk (D1): a
// refusal means "not acknowledged", never "absent".
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Binding } from '@granivan/db';
import type { ChainId } from '../chain-id.ts';
import { LedgerError } from '../codes.ts';
import {
  absolutePathOption,
  bindingOption,
  databaseOption,
  configInvalid,
  optionsObject,
  processNameOption,
  requireKey,
} from '../config.ts';
import { prepareRecord, type LedgerRecordInput } from '../record.ts';
import { RecordTypeRegistry } from '../record-types.ts';
import { ensureSpoolDir, listSpoolDir, spoolFileName } from './files.ts';
import { fsyncDir, nodeSpoolFs, SPOOL_FILE_MODE, SPOOL_FLAGS, type SpoolFileHandle, type SpoolFs } from './fs.ts';
import { encodeSpoolLine } from './line.ts';
import { acquireLock, type HeldLock, type LockEvent } from './lock.ts';
import { defaultProcessInfo, type ProcessInfo } from './process-info.ts';

export const ROTATE_AT_BYTES = 67_108_864;
export const ROTATE_AT_LINES = 100_000;

export type SpoolHealth = { readonly state: 'UNWRITABLE'; readonly code: 'LEDGER_SPOOL_UNWRITABLE' } | { readonly state: 'OK' };

export interface SpoolOptions {
  readonly spoolRoot: string;
  readonly binding: Binding;
  readonly database: string;
  readonly processName: string;
  readonly registry: RecordTypeRegistry;
  readonly fs?: SpoolFs;
  readonly processInfo?: ProcessInfo;
  /** Wakes an in-process sealer, or signals the child. */
  readonly onAccepted?: () => void;
  /** Reports UNWRITABLE / OK to the sealer (G25). */
  readonly onSpoolHealth?: (h: SpoolHealth) => void;
  readonly onLockEvent?: (e: LockEvent) => void;
  /** Tests only: smaller rotation limits. */
  readonly rotateAt?: { readonly bytes: number; readonly lines: number };
}

export interface SealAccepted {
  readonly spoolId: string;
  readonly chainId: ChainId;
  readonly fileSeq: bigint;
}

export interface SpoolWriter {
  seal(record: LedgerRecordInput): Promise<SealAccepted>;
  close(): Promise<void>;
  readonly owner: { readonly pid: number; readonly startToken: string };
}

interface Queued {
  readonly bytes: Uint8Array;
  readonly spoolId: string;
  readonly chainId: ChainId;
  readonly resolve: (a: SealAccepted) => void;
  readonly reject: (e: unknown) => void;
}

interface Active {
  readonly handle: SpoolFileHandle;
  readonly fileSeq: bigint;
  bytes: number;
  lines: number;
}

function optionalFunction(o: Record<string, unknown>, key: string): void {
  if (o[key] !== undefined && typeof o[key] !== 'function') configInvalid(key, 'must be a function');
}

export async function openSpool(options: SpoolOptions): Promise<SpoolWriter> {
  const o = optionsObject(options, 'options');
  const spoolRoot = absolutePathOption(o, 'spoolRoot');
  const binding = bindingOption(o);
  const database = databaseOption(o, binding);
  const processName = processNameOption(o);
  const registry = requireKey(o, 'registry');
  if (!(registry instanceof RecordTypeRegistry)) configInvalid('registry', 'must be a RecordTypeRegistry');
  for (const k of ['onAccepted', 'onSpoolHealth', 'onLockEvent']) optionalFunction(o, k);
  const fs = options.fs ?? nodeSpoolFs;
  const info = options.processInfo ?? defaultProcessInfo();
  const rotate = options.rotateAt ?? { bytes: ROTATE_AT_BYTES, lines: ROTATE_AT_LINES };
  const ctx = { process: processName, binding, database };

  const dir = await ensureSpoolDir(fs, spoolRoot, binding, processName);
  const lock: HeldLock = await acquireLock({
    fs,
    dir,
    info,
    kind: 'owner',
    processName,
    ...(options.onLockEvent === undefined ? {} : { onEvent: options.onLockEvent }),
  });

  let nextSeq: bigint;
  try {
    const { files } = await listSpoolDir(fs, dir, processName);
    nextSeq = (files.at(-1)?.fileSeq ?? 0n) + 1n;
  } catch (err) {
    await lock.release();
    throw err;
  }

  /** A new owner never appends to an old file: it creates max(fileSeq) + 1. */
  async function createFile(): Promise<Active> {
    const fileSeq = nextSeq;
    nextSeq += 1n;
    const path = join(dir, spoolFileName(processName, fileSeq));
    const handle = await fs.open(path, SPOOL_FLAGS.create, SPOOL_FILE_MODE);
    try {
      await handle.fsync();
      await fsyncDir(fs, dir);
    } catch (err) {
      await handle.close().catch(() => undefined);
      throw err;
    }
    return { handle, fileSeq, bytes: 0, lines: 0 };
  }

  let active: Active | null;
  try {
    active = await createFile();
  } catch (err) {
    await lock.release();
    throw new LedgerError('LEDGER_SPOOL_UNWRITABLE', `cannot create the first spool file: ${String(err)}`, { cause: err });
  }

  const queue: Queued[] = [];
  let flushing: Promise<void> | null = null;
  let closed = false;
  let unhealthy = false;

  const report = (h: SpoolHealth) => {
    try {
      options.onSpoolHealth?.(h);
    } catch {
      // A sink that throws must not change what the writer acknowledges.
    }
  };

  async function flushOnce(batch: Queued[]): Promise<void> {
    let fileSeq: bigint;
    try {
      if (active !== null && (active.bytes >= rotate.bytes || active.lines >= rotate.lines)) {
        const old = active;
        active = null;
        await old.handle.close();
      }
      active ??= await createFile();
      fileSeq = active.fileSeq;
      for (const q of batch) {
        const n = await active.handle.write(q.bytes);
        if (n !== q.bytes.length) throw new Error(`short write: ${n} of ${q.bytes.length} bytes`);
        active.bytes += n;
        active.lines += 1;
      }
      await active.handle.fsync();
    } catch (err) {
      const failed = active;
      active = null;
      if (failed !== null) await failed.handle.close().catch(() => undefined);
      unhealthy = true;
      report({ state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE' });
      for (const q of batch) {
        q.reject(new LedgerError('LEDGER_SPOOL_UNWRITABLE', `the line was not written and fsynced: ${err instanceof Error ? err.message : String(err)}`, { spoolId: q.spoolId, cause: err }));
      }
      return;
    }
    if (unhealthy) {
      unhealthy = false;
      report({ state: 'OK' });
    }
    for (const q of batch) q.resolve({ spoolId: q.spoolId, chainId: q.chainId, fileSeq });
    try {
      options.onAccepted?.();
    } catch {
      // As above.
    }
  }

  function kick(): void {
    if (flushing !== null) return;
    flushing = (async () => {
      while (queue.length > 0) await flushOnce(queue.splice(0, queue.length));
    })().finally(() => {
      flushing = null;
      if (queue.length > 0) kick();
    });
  }

  const owner = { pid: lock.identity.pid, startToken: lock.identity.startToken };

  return {
    owner,
    seal(record) {
      return new Promise<SealAccepted>((resolve, reject) => {
        const spoolId = randomUUID();
        if (closed) {
          reject(new LedgerError('LEDGER_SPOOL_UNWRITABLE', 'CLOSED', { spoolId }));
          return;
        }
        let bytes: Uint8Array;
        let chainId: ChainId;
        try {
          const prepared = prepareRecord(record, registry);
          chainId = prepared.chainId;
          bytes = encodeSpoolLine(prepared, spoolId, ctx).bytes;
        } catch (err) {
          reject(err);
          return;
        }
        queue.push({ bytes, spoolId, chainId, resolve, reject });
        kick();
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      while (flushing !== null) await flushing;
      if (active !== null) {
        const a = active;
        active = null;
        await a.handle.close().catch(() => undefined);
      }
      await lock.release();
    },
  };
}
