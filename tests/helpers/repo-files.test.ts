// repo-files: the population is git's, proved on a throwaway repository rather than by
// planting files in this one (a planted file is visible to every suite running in
// parallel, and can vanish between being listed and being read).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT, listGitFiles, readRepoFile, repoFiles } from './repo-files.ts';

// Run git in the throwaway repository only: no hook's location variables, no
// global or system config (a personal ignore file or a signing rule would change
// what these tests prove).
function git(cwd: string, args: readonly string[]): void {
  const kept = Object.entries(process.env).filter(([name]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].includes(name));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  execFileSync('git', args, { cwd, env, stdio: 'ignore' });
}

function write(root: string, rel: string, text = 'x\n'): void {
  mkdirSync(join(root, rel, '..'), { recursive: true });
  writeFileSync(join(root, rel), text);
}

describe('a throwaway repository', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'granivan-repo-files-'));
    git(tmp, ['init', '-q']);
    // A local excludes file overrides the user's global one, which listGitFiles
    // (run with the normal environment) would otherwise read.
    write(tmp, '.git/empty-excludes', '');
    git(tmp, ['config', 'core.excludesFile', join(tmp, '.git', 'empty-excludes')]);
    write(tmp, '.gitignore', 'ignored-tree/\n*.log\nkept-anyway.txt\n');
    write(tmp, 'tracked.ts');
    write(tmp, 'kept-anyway.txt');
    write(tmp, 'gone.ts');
    git(tmp, ['add', '.gitignore', 'tracked.ts', 'gone.ts']);
    git(tmp, ['add', '--force', 'kept-anyway.txt']);
    git(tmp, ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--no-verify', '-m', 'init']);
    write(tmp, 'untracked-tree/fresh.ts');
    write(tmp, 'ignored-tree/nested/copy.ts');
    write(tmp, 'debug.log');
    rmSync(join(tmp, 'gone.ts'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  test('lists tracked files and untracked files git does not ignore', () => {
    // Positive controls first, so the exclusions below cannot pass on an empty list.
    expect(repoFiles(tmp)).toEqual(expect.arrayContaining(['.gitignore', 'tracked.ts', 'untracked-tree/fresh.ts']));
  });

  test('skips every file git ignores, at any depth', () => {
    const listed = repoFiles(tmp);
    expect(listed.filter((f) => f.startsWith('ignored-tree/') || f.endsWith('.log'))).toEqual([]);
  });

  test('keeps a tracked file even when an ignore rule matches it, as git does', () => {
    expect(listGitFiles(tmp)).toContain('kept-anyway.txt');
  });

  test('skips a tracked file deleted from the work tree, which could not be read', () => {
    expect(listGitFiles(tmp)).not.toContain('gone.ts');
  });

  test('is exactly the expected population, sorted, each path once', () => {
    expect(listGitFiles(tmp)).toEqual(['.gitignore', 'kept-anyway.txt', 'tracked.ts', 'untracked-tree/fresh.ts']);
  });

  test('reads a file relative to the root it is given', () => {
    expect(readRepoFile('tracked.ts', tmp)).toBe('x\n');
  });
});

test('outside a work tree it throws, and never falls back to a directory walk', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'granivan-not-a-repo-'));
  try {
    write(tmp, 'file.ts');
    expect(() => listGitFiles(tmp)).toThrow(/no fallback to a directory walk/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('this repository: a non-empty population with no ignored tree in it', () => {
  const files = repoFiles();
  expect(files).toEqual(expect.arrayContaining(['package.json', 'tests/helpers/repo-files.ts', '.gitignore']));
  const ignored = files.filter(
    (f) => /^(node_modules|\.venv|coverage)\//.test(f) || f.startsWith('.claude/worktrees/') || f === '.claude/settings.local.json',
  );
  expect(ignored).toEqual([]);
  expect(REPO_ROOT).toBe(join(__dirname, '..', '..'));
});
