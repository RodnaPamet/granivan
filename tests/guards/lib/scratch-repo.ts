// A throwaway git repository for a guard that must prove itself on planted files
// rather than plant them in this one.
//
// git runs with no global or system config (a personal ignore file, a signing rule or
// a hooks path would change what the test proves) and with every GIT_* variable
// removed, so a test run from inside a git hook does not act on the hook's repository.
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function scratchGitEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined && !name.startsWith('GIT_')) env[name] = value;
  return { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...extra };
}

/** Runs git in `cwd` and returns its stdout; throws if git fails. */
export function scratchGit(cwd: string, args: readonly string[], extra: Record<string, string> = {}): string {
  return execFileSync('git', args, { cwd, env: scratchGitEnv(extra), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Runs git in `cwd` and returns the whole result, for a command that is expected to fail. */
export function scratchGitResult(cwd: string, args: readonly string[], extra: Record<string, string> = {}): SpawnSyncReturns<string> {
  return spawnSync('git', args, { cwd, env: scratchGitEnv(extra), encoding: 'utf8' });
}

/** A new repository in a temporary directory, with an empty excludes file of its own. */
export function scratchRepo(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  scratchGit(root, ['init', '-q']);
  writeFileSync(join(root, '.git', 'empty-excludes'), '');
  scratchGit(root, ['config', 'core.excludesFile', join(root, '.git', 'empty-excludes')]);
  return root;
}

/** Writes `content` at the repository-relative path `rel`, creating its directories. */
export function plantFile(root: string, rel: string, content: string | Uint8Array): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
