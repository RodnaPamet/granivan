// The sealer (Step 0d item 4 and 5, spec 2.4.6): moves spooled lines into ledger_append,
// strictly in order, and keeps every ledger_status row it owns fresh (OD-86). It runs
// in-process or as a child of the process it seals for (child-handle.ts), so it can be
// stopped alone without freezing the writer.
//
// A pass: read the database time; read new lines (reader rules); seal pending lines in
// order; on a refusal record FAILURE and either retry the same line after a back-off
// (retryable) or halt for good (terminal: a person repairs the spool, never a skip); then
// write SEEN (or, while the writer reports the spool unwritable, FAILURE
// LEDGER_SPOOL_UNWRITABLE) on every owned row; delete closed files whose every line is
// sealed; wait passIntervalMs or a wake(). No instant comes from the process clock (G3):
// every stored time is the database's; the monotonic clock only paces back-offs.
import { join } from 'node:path';
import { Instant, type Clock } from '@granivan/core';
import type { Binding, DbClient } from '@granivan/db';
import { isChainId, systemChain, type ChainId } from '../chain-id.ts';
import { LedgerError, type LedgerCode } from '../codes.ts';
import {
  absolutePathOption,
  bindingOption,
  configInvalid,
  databaseOption,
  functionOption,
  intOption,
  lockTimeoutOption,
  optionsObject,
  processNameOption,
  requireKey,
} from '../config.ts';
import { classify } from '../db-error.ts';
import { RecordTypeRegistry } from '../record-types.ts';
import { checkSpoolDir, listSpoolDir, type SpoolFileEntry } from '../spool/files.ts';
import { errnoOf, fsyncDir, nodeSpoolFs, type SpoolFs } from '../spool/fs.ts';
import type { SpoolLineRecord } from '../spool/line.ts';
import { acquireLock, lockHeldBy, type HeldLock, type LockEvent } from '../spool/lock.ts';
import { defaultProcessInfo, type ProcessInfo } from '../spool/process-info.ts';
import { readSpoolFile, type TornTailCut } from '../spool/reader.ts';
import type { SpoolHealth } from '../spool/writer.ts';
import { postgresSealerDbPort, type SealerDbPort } from './db-port.ts';

export type SealerEvent =
  | { readonly type: 'sealer.sealed'; readonly chainId: string; readonly seq: string; readonly replayed: boolean }
  | { readonly type: 'sealer.failure'; readonly chainId: string; readonly code: string; readonly retry: boolean }
  | { readonly type: 'sealer.halted'; readonly code: string; readonly file: string | null; readonly line: number | null }
  | { readonly type: 'sealer.status_write_failed'; readonly chainId: string; readonly code: string }
  | { readonly type: 'sealer.file_deleted'; readonly file: string }
  | { readonly type: 'sealer.pass_failed'; readonly code: string }
  | { readonly type: 'sealer.idle' }
  | TornTailCut
  | LockEvent;

export interface SealerOptions {
  readonly spoolRoot: string;
  readonly binding: Binding;
  readonly database: string;
  /** The owner's name: rows are keyed on it. */
  readonly processName: string;
  /** The process that owns the spool directory: this process, or the parent of a child sealer. */
  readonly owner: { readonly pid: number; readonly startToken: string };
  readonly db: SealerDbPort | DbClient;
  /** 1..60000 (item 3). */
  readonly lockTimeoutMs: number;
  /** 10..60000; the reader's sealerSeenLimitMs must exceed twice this (0e's loader checks). */
  readonly passIntervalMs: number;
  /** Rows kept fresh besides 'system' (may be empty). */
  readonly chains: readonly ChainId[];
  readonly registry: RecordTypeRegistry;
  /** monotonicNs only. */
  readonly clock: Clock;
  readonly events: (event: SealerEvent) => void;
  readonly fs?: SpoolFs;
  readonly processInfo?: ProcessInfo;
}

export type SealerState = 'IDLE' | 'RUNNING' | 'STOPPING' | 'STOPPED' | 'HALTED';

export interface Sealer {
  start(): Promise<void>;
  /** Finishes the append in flight, writes nothing after it, releases the lock. Idempotent. */
  stop(): Promise<void>;
  /** Runs a pass now (coalesced). */
  wake(): void;
  /** The writer's spool health (in-process: SpoolOptions.onSpoolHealth; a child: over IPC). */
  reportSpoolHealth(h: SpoolHealth): void;
  readonly state: SealerState;
  /** A ledger code, or DB_<SQLSTATE> for an unexpected database refusal. */
  readonly haltCode: string | null;
}

interface FileState {
  readonly entry: SpoolFileEntry;
  cursor: number;
  readonly spoolIds: string[];
  /** Lines read from this file that are not yet sealed. */
  unsealed: number;
}

type Pending =
  | { readonly kind: 'line'; readonly line: SpoolLineRecord; readonly fileSeq: bigint; readonly offset: number }
  | { readonly kind: 'halt'; readonly code: LedgerCode; readonly file: string; readonly offset: number; readonly detail: string };

function isPort(db: unknown): db is SealerDbPort {
  return typeof db === 'object' && db !== null && typeof (db as SealerDbPort).appendAndRecord === 'function';
}

const earlier = (a: string, b: string): string => (Instant.parse(a).compare(Instant.parse(b)) <= 0 ? a : b);

export function createSealer(options: SealerOptions): Sealer {
  const o = optionsObject(options, 'options');
  const spoolRoot = absolutePathOption(o, 'spoolRoot');
  const binding = bindingOption(o);
  const database = databaseOption(o, binding);
  const processName = processNameOption(o);
  const ownerRaw = optionsObject(requireKey(o, 'owner'), 'owner');
  const ownerPid = intOption(ownerRaw, 'pid', 1, 2 ** 31 - 1);
  const ownerToken = requireKey(ownerRaw, 'startToken');
  if (typeof ownerToken !== 'string' || ownerToken === '') configInvalid('owner.startToken', 'must be a non-empty string');
  const dbOpt = requireKey(o, 'db');
  const lockTimeoutMs = lockTimeoutOption(o);
  const passIntervalMs = intOption(o, 'passIntervalMs', 10, 60_000);
  const chainsRaw = requireKey(o, 'chains');
  if (!Array.isArray(chainsRaw) || !chainsRaw.every(isChainId)) configInvalid('chains', 'must be an array of chain ids');
  const registry = requireKey(o, 'registry');
  if (!(registry instanceof RecordTypeRegistry)) configInvalid('registry', 'must be a RecordTypeRegistry');
  const clockRaw = optionsObject(requireKey(o, 'clock'), 'clock');
  functionOption(clockRaw, 'monotonicNs');
  const clock = options.clock;
  const emitRaw = functionOption<(e: SealerEvent) => void>(o, 'events');
  const fs = options.fs ?? nodeSpoolFs;
  const info = options.processInfo ?? defaultProcessInfo();
  const db: SealerDbPort = isPort(dbOpt) ? dbOpt : postgresSealerDbPort(dbOpt as DbClient, processName, lockTimeoutMs);
  const ctx = { process: processName, binding, database };
  const dir = join(spoolRoot, binding, processName);

  const emit = (e: SealerEvent) => {
    try {
      emitRaw(e);
    } catch {
      // An event sink that throws never stops the sealer.
    }
  };

  let state: SealerState = 'IDLE';
  let haltCode: string | null = null;
  let lock: HeldLock | null = null;
  let loop: Promise<void> | null = null;
  let wakeTimer: (() => void) | null = null;
  let wakeRequested = false;
  let spoolUnwritable = false;

  const files = new Map<string, FileState>();
  const pending: Pending[] = [];
  const firstSeenAt = new Map<string, string>();
  const owned = new Set<string>([systemChain, ...(chainsRaw as ChainId[])]);
  /** Stored oldest_unsealed_at per owned row, read at start (the restart rule). */
  const storedOldest = new Map<string, string | null>();
  let firstPass = true;
  let backoffExp = 0;
  let retryAfterNs: bigint | null = null;
  let lastSeenRoundNs = 0n;

  const stopping = () => state === 'STOPPING' || state === 'STOPPED' || state === 'HALTED';

  function oldestFor(chain: string): string | null {
    for (const p of pending) if (p.kind === 'line' && p.line.chainId === chain) return firstSeenAt.get(p.line.spoolId) ?? null;
    return null;
  }

  function oldestAfter(index: number, chain: string): string | null {
    for (let i = index + 1; i < pending.length; i++) {
      const p = pending[i] as Pending;
      if (p.kind === 'line' && p.line.chainId === chain) return firstSeenAt.get(p.line.spoolId) ?? null;
    }
    return null;
  }

  async function halt(code: string, file: string | null, line: number | null): Promise<void> {
    haltCode = code;
    for (const chain of [...owned].sort()) {
      try {
        await db.recordStatus(chain as ChainId, 'FAILURE', code, oldestFor(chain));
      } catch (err) {
        emit({ type: 'sealer.status_write_failed', chainId: chain, code: classify(err).statusCode });
      }
    }
    state = 'HALTED';
    emit({ type: 'sealer.halted', code, file, line });
    await lock?.release().catch(() => undefined);
    lock = null;
  }

  /** Writes SEEN (or FAILURE while the spool is unwritable) on every owned row. A terminal refusal halts. */
  async function seenRound(): Promise<boolean> {
    lastSeenRoundNs = clock.monotonicNs();
    for (const chain of [...owned].sort()) {
      try {
        if (spoolUnwritable) await db.recordStatus(chain as ChainId, 'FAILURE', 'LEDGER_SPOOL_UNWRITABLE', oldestFor(chain));
        else await db.recordStatus(chain as ChainId, 'SEEN', null, oldestFor(chain));
      } catch (err) {
        const c = classify(err);
        emit({ type: 'sealer.status_write_failed', chainId: chain, code: c.statusCode });
        if (c.cls === 'TERMINAL') {
          await halt(c.statusCode, null, null);
          return false;
        }
      }
    }
    return true;
  }

  async function ownerAlive(): Promise<boolean> {
    return lockHeldBy(fs, dir, info, 'owner', ownerPid, ownerToken as string);
  }

  /** Reads new lines. Returns false when the sealer halted on the directory itself. */
  async function readSpool(passTime: string): Promise<boolean> {
    let listing;
    try {
      listing = await listSpoolDir(fs, dir, processName);
    } catch (err) {
      if (err instanceof LedgerError) {
        await halt(err.code, null, null);
        return false;
      }
      throw err;
    }
    if (pending.some((p) => p.kind === 'halt')) return true; // nothing after a stop is read
    const alive = await ownerAlive();
    const last = listing.files.at(-1);
    const seenChains = new Set<string>();
    for (const entry of listing.files) {
      const key = entry.fileSeq.toString();
      let st = files.get(key);
      if (st === undefined) {
        st = { entry, cursor: 0, spoolIds: [], unsealed: 0 };
        files.set(key, st);
      }
      const closed = !alive || entry !== last;
      const r = await readSpoolFile(fs, entry.path, { from: st.cursor, closed, ctx, registry: registry as RecordTypeRegistry });
      for (const l of r.lines) {
        const chain = l.line.chainId;
        let seen = passTime;
        if (firstPass && !seenChains.has(chain) && oldestFor(chain) === null) {
          const stored = storedOldest.get(chain) ?? null;
          if (stored !== null) seen = earlier(stored, passTime);
        }
        seenChains.add(chain);
        firstSeenAt.set(l.line.spoolId, seen);
        owned.add(chain);
        pending.push({ kind: 'line', line: l.line, fileSeq: entry.fileSeq, offset: l.offset });
        st.spoolIds.push(l.line.spoolId);
        st.unsealed += 1;
      }
      st.cursor = r.cursor;
      if (r.cut !== null) emit(r.cut);
      if (r.stop !== null) {
        pending.push({ kind: 'halt', code: r.stop.code, file: entry.path, offset: r.stop.offset, detail: r.stop.detail });
        break;
      }
    }
    // Forget files that no longer exist (deleted by this sealer).
    for (const [k, st] of files) if (!listing.files.some((f) => f.fileSeq === st.entry.fileSeq)) files.delete(k);
    return true;
  }

  /** Seals pending lines in order. Returns false when the sealer halted. */
  async function sealPending(): Promise<boolean> {
    if (retryAfterNs !== null && clock.monotonicNs() < retryAfterNs) return true;
    retryAfterNs = null;
    while (pending.length > 0 && !stopping()) {
      const p = pending[0] as Pending;
      if (p.kind === 'halt') {
        await halt(p.code, p.file, p.offset);
        return false;
      }
      if (clock.monotonicNs() - lastSeenRoundNs > BigInt(passIntervalMs) * 1_000_000n) {
        if (!(await seenRound())) return false;
      }
      const chain = p.line.chainId;
      try {
        const r = await db.appendAndRecord(p.line, oldestAfter(0, chain), spoolUnwritable);
        pending.shift();
        firstSeenAt.delete(p.line.spoolId);
        const st = files.get(p.fileSeq.toString());
        if (st !== undefined) st.unsealed -= 1;
        backoffExp = 0;
        emit({ type: 'sealer.sealed', chainId: chain, seq: r.seq.toString(), replayed: r.replayed });
      } catch (err) {
        const c = classify(err);
        emit({ type: 'sealer.failure', chainId: chain, code: c.statusCode, retry: c.cls === 'RETRYABLE' });
        if (c.cls === 'TERMINAL') {
          await halt(c.statusCode, files.get(p.fileSeq.toString())?.entry.path ?? null, p.offset);
          return false;
        }
        try {
          await db.recordStatus(chain, 'FAILURE', c.statusCode, oldestFor(chain));
        } catch (err2) {
          const c2 = classify(err2);
          emit({ type: 'sealer.status_write_failed', chainId: chain, code: c2.statusCode });
          if (c2.cls === 'TERMINAL') {
            await halt(c2.statusCode, null, null);
            return false;
          }
        }
        const factor = 2n ** BigInt(Math.min(backoffExp, 4));
        backoffExp += 1;
        retryAfterNs = clock.monotonicNs() + BigInt(passIntervalMs) * 1_000_000n * factor;
        return true;
      }
    }
    return true;
  }

  /** Deletes closed files whose every line is confirmed sealed (spoolIds found in ledger_record). */
  async function deleteSealedFiles(): Promise<void> {
    const alive = await ownerAlive();
    const all = [...files.values()].sort((a, b) => (a.entry.fileSeq < b.entry.fileSeq ? -1 : 1));
    const last = all.at(-1);
    for (const st of all) {
      const closed = !alive || st !== last;
      if (!closed || st.unsealed !== 0) continue;
      if (pending.some((p) => p.kind === 'halt' && p.file === st.entry.path)) continue;
      const size = (await fs.lstat(st.entry.path)).size;
      if (size !== st.cursor) continue; // bytes not read yet
      if ((await db.countSealed(st.spoolIds)) !== st.spoolIds.length) continue;
      try {
        await fs.unlink(st.entry.path);
      } catch (err) {
        if (errnoOf(err) !== 'ENOENT') throw err;
      }
      await fsyncDir(fs, dir);
      files.delete(st.entry.fileSeq.toString());
      emit({ type: 'sealer.file_deleted', file: st.entry.path });
    }
  }

  async function pass(): Promise<boolean> {
    for (const r of await db.ownedRows(processName)) owned.add(r.chainId);
    const passTime = await db.dbTime();
    if (!(await readSpool(passTime))) return false;
    firstPass = false;
    if (!(await sealPending())) return false;
    if (stopping()) return true;
    if (!(await seenRound())) return false;
    await deleteSealedFiles();
    return true;
  }

  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        wakeTimer = null;
        resolve();
      }, ms);
      wakeTimer = () => {
        clearTimeout(t);
        wakeTimer = null;
        resolve();
      };
    });
  }

  async function run(): Promise<void> {
    while (!stopping()) {
      try {
        if (!(await pass())) return;
      } catch (err) {
        // A pass that failed outside an append (the database or the disk): keep the
        // rows' failure visible where the database allows, and try again next pass.
        emit({ type: 'sealer.pass_failed', code: classify(err).statusCode });
        if (err instanceof LedgerError) {
          await halt(err.code, null, null);
          return;
        }
      }
      if (stopping()) return;
      if (wakeRequested) {
        wakeRequested = false;
        continue;
      }
      emit({ type: 'sealer.idle' });
      const backoffLeft = retryAfterNs === null ? null : Number((retryAfterNs - clock.monotonicNs()) / 1_000_000n);
      await wait(backoffLeft !== null && backoffLeft > 0 && backoffLeft < passIntervalMs ? backoffLeft : passIntervalMs);
    }
  }

  async function refuseStart(err: unknown): Promise<never> {
    await lock?.release().catch(() => undefined);
    lock = null;
    state = 'STOPPED';
    throw err;
  }

  function wake(): void {
    if (wakeTimer !== null) wakeTimer();
    else wakeRequested = true;
  }

  return {
    get state() {
      return state;
    },
    get haltCode() {
      return haltCode;
    },
    async start() {
      if (state !== 'IDLE') throw new LedgerError('LEDGER_CONFIG_INVALID', `start() in state ${state}`);
      state = 'RUNNING';
      try {
        await checkSpoolDir(fs, spoolRoot, binding, processName);
        lock = await acquireLock({ fs, dir, info, kind: 'sealer', processName, onEvent: emit });
        if (!(await ownerAlive())) {
          throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `no live owner lock of pid ${ownerPid} in ${dir}`);
        }
        const id = await db.identity();
        if (id.database !== database || id.binding !== binding) {
          throw new LedgerError('LEDGER_SPOOL_BINDING_MISMATCH', `the database is ${id.database} (${String(id.binding)}), the sealer is ${database} (${binding})`);
        }
        for (const r of await db.ownedRows(processName)) {
          owned.add(r.chainId);
          storedOldest.set(r.chainId, r.oldestUnsealedAt);
        }
        await db.recordStatus(systemChain, 'SEEN', null, storedOldest.get(systemChain) ?? null);
        lastSeenRoundNs = clock.monotonicNs();
      } catch (err) {
        const c = classify(err);
        if (!(err instanceof LedgerError) && c.cls === 'TERMINAL') {
          // A foreign system row (LEDGER_STATUS_NOT_OWNER): halt, so the row reads as it is.
          await halt(c.statusCode, null, null);
          throw err;
        }
        return refuseStart(err);
      }
      loop = run();
    },
    async stop() {
      if (state === 'IDLE') {
        state = 'STOPPED';
        return;
      }
      if (state === 'RUNNING') state = 'STOPPING';
      wakeTimer?.();
      await loop;
      if (state === 'STOPPING') state = 'STOPPED';
      await lock?.release().catch(() => undefined);
      lock = null;
    },
    wake,
    reportSpoolHealth(h) {
      spoolUnwritable = h.state === 'UNWRITABLE';
      wake();
    },
  };
}
