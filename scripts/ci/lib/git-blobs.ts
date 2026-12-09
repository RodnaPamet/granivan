// File content as git stores it: the blobs of the index, read with `git cat-file
// --batch`, never the work tree. The pre-commit hook (scripts/ci/detect-secrets.ts)
// scans the blobs it is about to commit, and the CI guard
// (tests/guards/no-secret-in-repository.test.ts) scans every tracked file the same way,
// so a .gitattributes filter or working-tree-encoding that shows the work tree
// something else cannot hide what the repository holds.
import { execFileSync } from 'node:child_process';

export interface IndexEntry {
  readonly path: string;
  /** 100644, 100755, 120000 (a symbolic link: the blob is its target) or 160000 (a submodule). */
  readonly mode: string;
  readonly sha: string;
}

export interface GitOptions {
  /** The directory git runs in; the process's own when absent. */
  readonly cwd?: string;
  /** The environment; the process's own when absent. A hook passes it whole, so GIT_INDEX_FILE counts. */
  readonly env?: NodeJS.ProcessEnv;
}

export function git(args: readonly string[], options: GitOptions = {}, input?: string): Buffer {
  return execFileSync('git', args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    input,
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Splits `-z` output into its records. */
export const zRecords = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((r) => r.length > 0);

/** Every entry of the index, in git's order. An unmerged path is listed once per stage. */
export function indexEntries(options: GitOptions = {}): IndexEntry[] {
  return zRecords(git(['ls-files', '--stage', '-z'], options)).flatMap((record) => {
    const tab = record.indexOf('\t');
    if (tab < 0) return [];
    const [mode, sha] = record.slice(0, tab).split(' ');
    return mode === undefined || sha === undefined ? [] : [{ path: record.slice(tab + 1), mode, sha }];
  });
}

/** The content of each blob, read in one `git cat-file --batch`. Throws on anything but a blob. */
export function readBlobs(shas: readonly string[], options: GitOptions = {}): Map<string, Buffer> {
  const contents = new Map<string, Buffer>();
  const wanted = [...new Set(shas)];
  if (wanted.length === 0) return contents;
  const out = git(['cat-file', '--batch'], options, wanted.map((s) => `${s}\n`).join(''));
  let at = 0;
  while (at < out.length) {
    const newline = out.indexOf(0x0a, at);
    if (newline < 0) throw new Error('git cat-file --batch ended inside a header');
    const header = out.subarray(at, newline).toString('utf8').split(' ');
    const [sha, type, size] = header;
    if (sha === undefined || type !== 'blob' || size === undefined) throw new Error(`git cat-file could not read ${header.join(' ')}`);
    const start = newline + 1;
    contents.set(sha, out.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  for (const sha of wanted) if (!contents.has(sha)) throw new Error(`git cat-file returned no content for ${sha}`);
  return contents;
}
