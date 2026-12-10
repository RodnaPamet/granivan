// Spool directory layout and ownership checks (Step 0d, spec 2.4.1):
//   <spoolRoot>/<binding>/<processName>/
//       lock.owner.<pid>.<startToken>.<pidNs>    the spool owner (the writing process)
//       lock.sealer.<pid>.<startToken>.<pidNs>   the sealer (same process, or its child)
//       <processName>.<fileSeq:016d>.jsonl        spool files; the highest is the active one
// One directory belongs to one process. A symlink, a non-regular file, a file named for
// another process or any other name refuses (LEDGER_SPOOL_NOT_OWNED); a directory that is
// a symlink, foreign-owned or open to group/other refuses (LEDGER_SPOOL_DIR_UNSAFE).
import { dirname, join } from 'node:path';
import type { Binding } from '@granivan/db';
import { LedgerError } from '../codes.ts';
import { errnoOf, SPOOL_DIR_MODE, type SpoolFs } from './fs.ts';

export const LOCK_NAME_RE = /^lock\.(owner|sealer)\.([0-9]+)\.([A-Za-z0-9-]+)\.([A-Za-z0-9-]+)$/;

export function spoolDir(root: string, binding: Binding, processName: string): string {
  return join(root, binding, processName);
}

export function spoolFileName(processName: string, fileSeq: bigint): string {
  return `${processName}.${fileSeq.toString().padStart(16, '0')}.jsonl`;
}

function fileRe(processName: string): RegExp {
  return new RegExp(`^${processName.replace(/-/g, '\\-')}\\.([0-9]{16})\\.jsonl$`);
}

async function checkDir(fs: SpoolFs, path: string): Promise<void> {
  const s = await fs.lstat(path);
  if (s.isSymbolicLink) throw new LedgerError('LEDGER_SPOOL_DIR_UNSAFE', `${path} is a symlink`);
  if (!s.isDirectory) throw new LedgerError('LEDGER_SPOOL_DIR_UNSAFE', `${path} is not a directory`);
  const uid = fs.getuid();
  if (uid >= 0 && s.uid !== uid) throw new LedgerError('LEDGER_SPOOL_DIR_UNSAFE', `${path} is owned by uid ${s.uid}, not ${uid}`);
  if ((s.mode & 0o077) !== 0) throw new LedgerError('LEDGER_SPOOL_DIR_UNSAFE', `${path} grants group or other access (mode ${(s.mode & 0o777).toString(8)})`);
}

async function mkdirIfMissing(fs: SpoolFs, path: string): Promise<void> {
  try {
    await fs.mkdir(path, SPOOL_DIR_MODE);
  } catch (err) {
    if (errnoOf(err) !== 'EEXIST') throw err;
  }
}

/** Creates missing <binding> and <processName> directories (0700) and checks both. */
export async function ensureSpoolDir(fs: SpoolFs, root: string, binding: Binding, processName: string): Promise<string> {
  await mkdirIfMissing(fs, root);
  const b = join(root, binding);
  await mkdirIfMissing(fs, b);
  await checkDir(fs, b);
  const dir = join(b, processName);
  await mkdirIfMissing(fs, dir);
  await checkDir(fs, dir);
  return dir;
}

/** Checks an existing directory without creating it (the sealer). */
export async function checkSpoolDir(fs: SpoolFs, root: string, binding: Binding, processName: string): Promise<string> {
  const b = join(root, binding);
  const dir = join(b, processName);
  try {
    await checkDir(fs, b);
    await checkDir(fs, dir);
  } catch (err) {
    if (errnoOf(err) === 'ENOENT') throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `${dir} does not exist: no owner has opened it`);
    throw err;
  }
  return dir;
}

export interface SpoolFileEntry {
  readonly name: string;
  readonly path: string;
  readonly fileSeq: bigint;
}

export interface SpoolListing {
  readonly files: readonly SpoolFileEntry[];
  readonly locks: readonly string[];
}

/** Lists the directory; any entry that is not this process's lock or regular spool file refuses. */
export async function listSpoolDir(fs: SpoolFs, dir: string, processName: string): Promise<SpoolListing> {
  const re = fileRe(processName);
  const realDir = await fs.realpath(dir);
  const files: SpoolFileEntry[] = [];
  const locks: string[] = [];
  for (const name of (await fs.readdir(dir)).sort()) {
    const path = join(dir, name);
    if (LOCK_NAME_RE.test(name)) {
      const s = await fs.lstat(path).catch(() => null);
      if (s === null) continue; // removed between readdir and lstat: a lock released meanwhile
      if (!s.isFile || s.isSymbolicLink) throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `${name} is not a regular file`);
      locks.push(name);
      continue;
    }
    const m = re.exec(name);
    if (m === null) throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `${name} is not a spool file of ${processName}`);
    const s = await fs.lstat(path);
    if (s.isSymbolicLink || !s.isFile) throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `${name} is a symlink or not a regular file`);
    if (dirname(await fs.realpath(path)) !== realDir) throw new LedgerError('LEDGER_SPOOL_NOT_OWNED', `${name} resolves outside ${dir}`);
    files.push({ name, path, fileSeq: BigInt(m[1] as string) });
  }
  files.sort((a, b) => (a.fileSeq < b.fileSeq ? -1 : a.fileSeq > b.fileSeq ? 1 : 0));
  return { files, locks };
}
