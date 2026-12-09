// npm's prepare script, and `npm run hooks:install`: point git at .githooks, so the
// pre-commit secret scan (.githooks/pre-commit) runs in every clone where `npm install`
// or `npm ci` ran.
//
// It does nothing, and exits 0, outside a git work tree (an npm install from a
// tarball or in a container), when git is missing, and in a work tree that has no
// .githooks/pre-commit (this package installed inside another repository).
//
// With --check (npm's pretest script) it changes nothing: it prints a warning when the
// hook is off in this clone, which is what `npm ci --ignore-scripts` or an npmrc with
// ignore-scripts=true leaves behind, and exits 0. The CI guard
// tests/guards/no-secret-in-repository.test.ts is the layer that is always enforced.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const git = (args: readonly string[]): { status: number | null; stdout: string; stderr: string } => {
  const run = spawnSync('git', args, { encoding: 'utf8' });
  return { status: run.status, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
};

const top = git(['rev-parse', '--show-toplevel']);
if (top.status !== 0) process.exit(0);
const root = top.stdout.trim();
if (!existsSync(join(root, '.githooks', 'pre-commit'))) process.exit(0);

const current = git(['config', '--get', 'core.hooksPath']).stdout.trim();
if (current === '.githooks') process.exit(0);
if (process.argv.includes('--check')) {
  console.error(
    'install-git-hooks: warning: the pre-commit secret scan is off in this clone ' +
      `(core.hooksPath is ${current === '' ? 'not set' : current}). Run \`npm run hooks:install\` to turn it on.`,
  );
  process.exit(0);
}
const set = git(['config', 'core.hooksPath', '.githooks']);
if (set.status !== 0) {
  console.error(`install-git-hooks: could not set core.hooksPath: ${set.stderr.trim()}`);
  process.exit(1);
}
console.log(`install-git-hooks: core.hooksPath is now .githooks${current === '' ? '' : ` (it was ${current})`}; the pre-commit secret scan is on.`);
