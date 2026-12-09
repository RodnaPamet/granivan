// The population of a source scan comes from git, never from a hand-kept list
// or a directory walk with a skip list: tracked files plus untracked files that
// are not ignored.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const REPO_ROOT = resolve(__dirname, '..', '..', '..');

export function repoFiles(root: string = REPO_ROOT): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
  });
  return [...new Set(out.split('\0').filter((f) => f.length > 0))].sort();
}

export function readRepoFile(rel: string, root: string = REPO_ROOT): string {
  return readFileSync(resolve(root, rel), 'utf8');
}
