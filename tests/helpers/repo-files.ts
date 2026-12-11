// The population of a source scan comes from git, never from a hand-kept list or a
// directory walk with a skip list: tracked files plus untracked files that are not
// ignored (`git ls-files --cached --others --exclude-standard`).
//
// Why git and not a walk: a walk needs a skip list (node_modules, .venv, and so on),
// and nothing checks that list against the tree. `.claude/worktrees/<id>/` holds a
// full copy of the repository, so a walk that misses it scans the copy and reports
// it. git already knows what is ignored, and a new file nobody has added yet is
// still listed, so a guard cannot pass locally on work CI would fail.
//
// If git cannot answer, this throws. It never falls back to a walk, because the
// fallback is the failure this helper exists to remove.
//
// Ported from inflect-compliance tests/helpers/repo-files.ts (commit 55115a3de538).
// The API is granivan's (repo-relative paths, a root parameter), not inflect's.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The work tree these tests belong to (a linked worktree counts as its own).
 * import.meta.dirname, not __dirname: under Jest, SWC compiles it to __dirname; under plain
 * node (the Phase 0 drills in scripts/drills/) the module is ESM and has no __dirname, and the
 * generated Prisma client sets a global one that points into packages/db/src (Step 0H-review).
 */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

// The work tree at `cwd` decides, even when a git hook has set these for another one.
const LOCATION_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];

function gitLsFiles(cwd: string, flags: readonly string[]): string[] {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !LOCATION_VARIABLES.includes(name)));
  let out: string;
  try {
    out = execFileSync('git', ['ls-files', ...flags, '-z'], {
      cwd,
      env,
      encoding: 'utf8',
      // A truncated list is a smaller population with no error. Give it room.
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    throw new Error(
      `repo-files: git could not list the files at ${cwd}. Run the tests from a git work tree; ` +
        'there is no fallback to a directory walk.',
      { cause: err },
    );
  }
  return out.split('\0').filter((f) => f.length > 0);
}

/**
 * Every file git lists in the work tree at `cwd`, as sorted repo-relative POSIX
 * paths: tracked plus untracked-and-not-ignored, less tracked files deleted from the
 * work tree (they cannot be read, and the next commit drops them). Uncached, so a
 * test can prove the ignore rules on a throwaway repository instead of planting
 * files in this one.
 */
export function listGitFiles(cwd: string): string[] {
  const listed = gitLsFiles(cwd, ['--cached', '--others', '--exclude-standard']);
  const deleted = new Set(gitLsFiles(cwd, ['--deleted']));
  // An unmerged path is listed once per stage, so keep each path once.
  return [...new Set(listed)].filter((f) => !deleted.has(f)).sort();
}

/** The repository's file population, as repo-relative POSIX paths. */
export function repoFiles(root: string = REPO_ROOT): string[] {
  return listGitFiles(root);
}

export function readRepoFile(rel: string, root: string = REPO_ROOT): string {
  return readFileSync(resolve(root, rel), 'utf8');
}
