// The directory lock (Step 0d, spec 2.4.5), built create-then-list so it needs no atomic
// rename: create lock.<kind>.<pid>.<startToken>.<pidNs> with O_EXCL, fsync it and the
// directory, then list the other locks of that kind and judge each holder:
//   - another boot                                  -> dead (the machine rebooted)
//   - same PID namespace                            -> alive when kill(pid, 0) works (or EPERM)
//                                                     and the PID's start token is the recorded one
//   - another PID namespace, same host name         -> dead (an earlier run of this container)
//   - another PID namespace, another host name      -> alive (another container; refuse)
// A live holder: remove our own file, refuse LEDGER_SPOOL_LOCKED. A dead one: remove its
// file. Two live acquirers each create before they list, so at least one sees the other;
// both may back off, and the caller retries.
import { join } from 'node:path';
import { canonicalJsonText, parseJson } from '@granivan/core';
import { LedgerError } from '../codes.ts';
import { errnoOf, fsyncDir, SPOOL_FILE_MODE, SPOOL_FLAGS, type SpoolFs } from './fs.ts';
import { LOCK_NAME_RE } from './files.ts';
import { pidNsKey, type ProcessInfo } from './process-info.ts';

export type LockKind = 'owner' | 'sealer';

export interface LockIdentity {
  readonly kind: LockKind;
  readonly pid: number;
  readonly startToken: string;
  readonly bootId: string;
  readonly pidNs: string;
  readonly host: string;
  readonly processName: string;
}

export interface HeldLock {
  readonly name: string;
  readonly identity: LockIdentity;
  release(): Promise<void>;
}

export type LockEvent = { readonly type: 'spool.stale_lock_removed'; readonly file: string; readonly pid: number; readonly host: string | null };

export function lockName(kind: LockKind, pid: number, startToken: string, pidNs: string): string {
  return `lock.${kind}.${pid}.${startToken}.${pidNsKey(pidNs)}`;
}

export function ownIdentity(info: ProcessInfo, kind: LockKind, processName: string): LockIdentity {
  const pid = info.pid();
  const startToken = info.startToken(pid);
  if (startToken === null) throw new LedgerError('LEDGER_SPOOL_LOCKED', `cannot read this process's start time (pid ${pid})`);
  return { kind, pid, startToken, bootId: info.bootId(), pidNs: info.pidNs(), host: info.host(), processName };
}

/** What a lock file names: from its name always, from its content when it is readable. */
interface Holder {
  readonly pid: number;
  readonly startToken: string;
  readonly pidNsKey: string;
  readonly bootId: string | null;
  readonly host: string | null;
}

async function readHolder(fs: SpoolFs, dir: string, name: string): Promise<Holder | null> {
  const m = LOCK_NAME_RE.exec(name);
  if (m === null) return null;
  const holder = { pid: Number(m[2]), startToken: m[3] as string, pidNsKey: m[4] as string, bootId: null, host: null };
  try {
    const content = parseJson(Buffer.from(await fs.readFrom(join(dir, name), 0)).toString('utf8')) as Record<string, unknown>;
    return {
      ...holder,
      bootId: typeof content['bootId'] === 'string' ? content['bootId'] : null,
      host: typeof content['host'] === 'string' ? content['host'] : null,
    };
  } catch (err) {
    if (errnoOf(err) === 'ENOENT') return null; // released meanwhile
    return holder; // being written by its creator, or damaged: judge by the name
  }
}

/** Whether the holder of a lock file is alive, by the rules in the header. Unknown is alive. */
export function holderAlive(info: ProcessInfo, h: Holder): boolean {
  if (h.bootId !== null && h.bootId !== info.bootId()) return false;
  if (h.pidNsKey === pidNsKey(info.pidNs())) {
    return info.signalable(h.pid) && info.startToken(h.pid) === h.startToken;
  }
  if (h.host === null) return true;
  return h.host !== info.host();
}

export async function acquireLock(o: {
  readonly fs: SpoolFs;
  readonly dir: string;
  readonly info: ProcessInfo;
  readonly kind: LockKind;
  readonly processName: string;
  readonly onEvent?: (e: LockEvent) => void;
}): Promise<HeldLock> {
  const me = ownIdentity(o.info, o.kind, o.processName);
  const name = lockName(o.kind, me.pid, me.startToken, me.pidNs);
  const path = join(o.dir, name);
  let h;
  try {
    h = await o.fs.open(path, SPOOL_FLAGS.create, SPOOL_FILE_MODE);
  } catch (err) {
    if (errnoOf(err) === 'EEXIST') throw new LedgerError('LEDGER_SPOOL_LOCKED', `this process already holds ${name}`);
    throw err;
  }
  try {
    const bytes = Buffer.from(canonicalJsonText({ ...me }), 'utf8');
    if ((await h.write(bytes)) !== bytes.length) throw new Error('short write of the lock file');
    await h.fsync();
  } finally {
    await h.close();
  }
  await fsyncDir(o.fs, o.dir);
  const removeOwn = async () => {
    await o.fs.unlink(path).catch(() => undefined);
    await fsyncDir(o.fs, o.dir).catch(() => undefined);
  };
  try {
    const prefix = `lock.${o.kind}.`;
    for (const other of (await o.fs.readdir(o.dir)).filter((n) => n.startsWith(prefix) && n !== name).sort()) {
      const holder = await readHolder(o.fs, o.dir, other);
      if (holder === null) continue;
      if (holderAlive(o.info, holder)) {
        throw new LedgerError('LEDGER_SPOOL_LOCKED', `${other} is held by pid ${holder.pid} on host ${holder.host ?? 'unknown'}`);
      }
      await o.fs.unlink(join(o.dir, other)).catch((err: unknown) => {
        if (errnoOf(err) !== 'ENOENT') throw err;
      });
      await fsyncDir(o.fs, o.dir);
      o.onEvent?.({ type: 'spool.stale_lock_removed', file: other, pid: holder.pid, host: holder.host });
    }
  } catch (err) {
    await removeOwn();
    throw err;
  }
  let released = false;
  return {
    name,
    identity: me,
    async release() {
      if (released) return;
      released = true;
      await removeOwn();
    },
  };
}

/**
 * Whether lock.<kind>.<pid>.<startToken>.<our pidNs> exists and its holder is alive (a
 * sealer's check that its owner, itself or its parent, holds the directory).
 */
export async function lockHeldBy(fs: SpoolFs, dir: string, info: ProcessInfo, kind: LockKind, pid: number, startToken: string): Promise<boolean> {
  const name = lockName(kind, pid, startToken, info.pidNs());
  const holder = await readHolder(fs, dir, name);
  return holder !== null && holderAlive(info, holder);
}
