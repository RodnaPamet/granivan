// Usage: node scripts/ci/similarity-scan.ts --work <dir> [--summary <file>]
//          [--issue <owner/name> --run-url <url>]
//          [--root <work tree>] [--source-base <url>]
//
// --root is the work tree to compare (default: this repository) and --source-base the
// address each source's owner/name is fetched under (default https://github.com, the
// only one the workflow uses). Both exist so a test can run the whole script against
// local repositories (tests/guards/similarity-scan-exit-and-issue-follow-the-run.test.ts).
//
// G33: compares every file of this repository (as git lists it, less the not_compared
// paths) with every file of each source in deploy/similarity-sources.yaml, and reports
// each pair that shares a run of at least min_token_run tokens. The matcher is
// lib/similarity.ts. Run weekly and on dispatch by .github/workflows/similarity-scan.yml,
// never on a pull request.
//
// Each source is fetched into <dir> (outside this repository) at one commit, depth 1:
// its pinned commit, or the head of its default branch when it is unpinned. Files are
// read from git's objects (git ls-tree, git cat-file), never checked out, so no filter,
// hook or symlink of the source runs or is followed. A binary blob (one with a NUL byte
// in its first 8000 bytes, git's own test) is counted and skipped. The fetch is
// anonymous: no token is sent to another repository.
//
// The markdown report goes to --summary (the job summary) or stdout, and one JSON line
// to stdout. With --issue, what happens to the issue is issueAction (lib/similarity.ts):
// a run with hits opens one issue in that repository, or comments on the open one; a
// complete and clean run closes it.
//
// The exit code is scanExitCode: 0 only when the run is complete and clean (every
// source resolved, pinned, read at its pin, and free of hits), otherwise 1, after
// scanning everything it could. Exit 2: the scan could not start.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { systemClock } from '../../packages/core/src/clock.ts';
import {
  ISSUE_TITLE,
  SOURCES_FILE,
  UNPINNED,
  UNRESOLVED,
  buildIndex,
  hitPairs,
  incompleteReasons,
  issueAction,
  parseSimilaritySources,
  renderReport,
  reportJson,
  scanExitCode,
  sharedRuns,
  type RepositoryFile,
  type ScanReport,
  type SharedRun,
  type SimilaritySource,
  type SourceScan,
} from './lib/similarity.ts';

const BINARY_PROBE = 8000;
const BATCH_BYTES = 64 * 1024 * 1024;

const args = process.argv.slice(2);
const value = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
function fail(message: string): never {
  console.error(`similarity-scan: ${message}`);
  process.exit(2);
}

const root = resolve(value('--root') ?? resolve(import.meta.dirname, '..', '..'));
const sourceBase = (value('--source-base') ?? 'https://github.com').replace(/\/+$/, '');
if (!/^(?:https|file):\/\//.test(sourceBase)) fail(`--source-base must be an https:// or file:// address, not ${sourceBase}`);
const workArg = value('--work');
if (workArg === undefined) {
  fail('usage: similarity-scan.ts --work <dir> [--summary <file>] [--issue <owner/name> --run-url <url>] [--root <dir>] [--source-base <url>]');
}
const work = resolve(workArg);
if (work === root || work.startsWith(root + sep)) fail(`--work must be outside this repository (${root})`);
const summary = value('--summary');
const issueRepo = value('--issue');
const runUrl = value('--run-url') ?? '';

// The work tree at `cwd` decides, even when a git hook has set these for another one.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].includes(k)));
const git = (cwd: string, gitArgs: readonly string[], input?: string, maxBuffer = 256 * 1024 * 1024): Buffer =>
  execFileSync('git', gitArgs, { cwd, input, maxBuffer, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['pipe', 'pipe', 'pipe'] });

const isBinary = (bytes: Buffer): boolean => bytes.subarray(0, BINARY_PROBE).includes(0);

// ── This repository ────────────────────────────────────────────────────────────────────

const parsed = parseSimilaritySources(readFileSync(join(root, SOURCES_FILE), 'utf8'));
if (parsed.sources === undefined) {
  for (const p of parsed.problems) console.error(p);
  fail(`${SOURCES_FILE} is not valid`);
}
const config = parsed.sources;

const z = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((f) => f.length > 0);
const deleted = new Set(z(git(root, ['ls-files', '--deleted', '-z'])));
const skip = new Set(config.notCompared.map((n) => n.path));
const hereFiles: RepositoryFile[] = [];
for (const path of [...new Set(z(git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])))].sort()) {
  if (deleted.has(path) || skip.has(path)) continue;
  let bytes: Buffer;
  try {
    bytes = readFileSync(join(root, path));
  } catch {
    continue; // a directory (a submodule) or a dangling link: nothing to compare
  }
  if (!isBinary(bytes)) hereFiles.push({ path, text: bytes.toString('utf8') });
}
const index = buildIndex(hereFiles, config.minTokenRun);
console.error(`similarity-scan: indexed ${hereFiles.length} files, ${index.tokenCount} tokens, at ${config.minTokenRun} tokens a run`);

// ── Each source ────────────────────────────────────────────────────────────────────────

interface TreeEntry {
  readonly oid: string;
  readonly size: number;
  readonly path: string;
}

/** Every regular file of the commit: blobs that are not symlinks (mode 120000). */
function treeOf(dir: string): TreeEntry[] {
  return z(git(dir, ['ls-tree', '-r', '-z', '--long', 'FETCH_HEAD'])).flatMap((record) => {
    const tab = record.indexOf('\t');
    const [mode, type, oid, size] = record.slice(0, tab).split(/\s+/);
    if (type !== 'blob' || mode === '120000' || oid === undefined || size === undefined) return [];
    return [{ oid, size: Number(size), path: record.slice(tab + 1) }];
  });
}

/** Reads the blobs in batches of about BATCH_BYTES and calls `visit` with each. */
function readBlobs(dir: string, entries: readonly TreeEntry[], visit: (entry: TreeEntry, bytes: Buffer) => void): void {
  for (let start = 0; start < entries.length; ) {
    let end = start;
    let bytes = 0;
    while (end < entries.length && (end === start || bytes + (entries[end] as TreeEntry).size <= BATCH_BYTES)) {
      bytes += (entries[end] as TreeEntry).size;
      end += 1;
    }
    const batch = entries.slice(start, end);
    const out = git(dir, ['cat-file', '--batch'], batch.map((e) => `${e.oid}\n`).join(''), bytes + batch.length * 128 + 1024);
    let at = 0;
    for (const entry of batch) {
      const newline = out.indexOf(0x0a, at);
      const header = out.subarray(at, newline).toString('utf8').split(' ');
      if (header[0] !== entry.oid || header[1] !== 'blob') throw new Error(`git cat-file returned "${header.join(' ')}" for ${entry.path}`);
      const size = Number(header[2]);
      visit(entry, out.subarray(newline + 1, newline + 1 + size));
      at = newline + 1 + size + 1;
    }
    start = end;
  }
}

function scanSource(source: SimilaritySource, n: number): SourceScan {
  const empty = { source, sha: null, filesCompared: 0, binaryFiles: 0, runs: [] as SharedRun[] };
  if (source.repository === UNRESOLVED) return { ...empty, error: null };
  const dir = join(work, `${n}-${source.repository.replace('/', '__')}`);
  try {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    git(dir, ['init', '-q']);
    const ref = source.commit === UNPINNED ? 'HEAD' : source.commit;
    git(dir, ['fetch', '-q', '--depth=1', '--no-tags', `${sourceBase}/${source.repository}.git`, ref]);
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    const detail = String((err as { stderr?: Buffer }).stderr ?? (err as Error).message).trim().split('\n')[0] ?? '';
    return { ...empty, error: `fetch failed: ${detail.slice(0, 200)}` };
  }
  const sha = git(dir, ['rev-parse', 'FETCH_HEAD']).toString('utf8').trim();
  let filesCompared = 0;
  let binaryFiles = 0;
  const runs: SharedRun[] = [];
  try {
    readBlobs(dir, treeOf(dir), (entry, bytes) => {
      if (isBinary(bytes)) {
        binaryFiles += 1;
        return;
      }
      filesCompared += 1;
      runs.push(...sharedRuns(index, { path: entry.path, text: bytes.toString('utf8') }));
    });
  } catch (err) {
    return { source, sha, filesCompared, binaryFiles, runs, error: `read failed: ${(err as Error).message.slice(0, 200)}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { source, sha, filesCompared, binaryFiles, runs, error: null };
}

mkdirSync(work, { recursive: true });
const scans: SourceScan[] = config.sources.map((source, n) => {
  const started = systemClock.monotonicNs();
  const scan = scanSource(source, n);
  const name = source.repository === UNRESOLVED ? `${source.namedAs.join(' / ')} (unresolved)` : source.repository;
  const outcome = scan.error ?? (scan.sha === null ? 'not read' : `read ${scan.sha}, ${scan.filesCompared} files, ${hitPairs(scan).length} hit pair(s)`);
  console.error(`similarity-scan: ${name}: ${outcome} (${(Number((systemClock.monotonicNs() - started) / 1_000_000n) / 1000).toFixed(1)} s)`);
  return scan;
});

// ── The report ─────────────────────────────────────────────────────────────────────────

const report: ScanReport = { minTokenRun: config.minTokenRun, filesHere: hereFiles.length, scans };
const markdown = renderReport(report);
if (summary !== undefined) appendFileSync(summary, markdown);
else process.stdout.write(markdown);
console.log(`similarity-scan: ${reportJson(report)}`);

if (issueRepo !== undefined) {
  const gh = (ghArgs: readonly string[], input?: string): string =>
    execFileSync('gh', ghArgs, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'inherit'] });
  const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${issueRepo}/issues?state=open&per_page=100`])) as {
    number: number;
    title: string;
    pull_request?: unknown;
  }[][];
  const open = pages.flat().find((i) => i.title === ISSUE_TITLE && i.pull_request === undefined);
  const action = issueAction(report, markdown, runUrl, open?.number);
  if (action.kind === 'open') {
    gh(['api', '-X', 'POST', `repos/${issueRepo}/issues`, '--input', '-'], JSON.stringify({ title: action.title, body: action.body }));
  } else if (action.kind === 'comment') {
    gh(['api', '-X', 'POST', `repos/${issueRepo}/issues/${action.issue}/comments`, '--input', '-'], JSON.stringify({ body: action.body }));
  } else if (action.kind === 'close') {
    gh(['api', '-X', 'POST', `repos/${issueRepo}/issues/${action.issue}/comments`, '--input', '-'], JSON.stringify({ body: action.comment }));
    gh(['api', '-X', 'PATCH', `repos/${issueRepo}/issues/${action.issue}`, '--input', '-'], JSON.stringify({ state: 'closed' }));
  }
}

const reasons = incompleteReasons(report);
if (scanExitCode(report) !== 0) {
  console.error(`similarity-scan: not complete or not clean (${reasons.length}):`);
  for (const r of reasons) console.error(`  - ${r}`);
  process.exit(1);
}
console.error('similarity-scan: complete and clean');
