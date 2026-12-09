// The pre-commit hook (.githooks/pre-commit -> scripts/detect-secrets.sh ->
// scripts/ci/detect-secrets.ts) refuses a commit whose staged content carries a
// secret, and the npm prepare script (scripts/ci/install-git-hooks.ts) is what turns it
// on. Proved on throwaway repositories whose core.hooksPath points at this checkout's
// .githooks, with real `git commit` runs.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { plantFile, scratchGit, scratchGitEnv, scratchGitResult, scratchRepo } from './lib/scratch-repo.ts';
import { readSecretVectors, SECRET_FAMILIES } from './lib/secret-vectors.ts';

jest.setTimeout(120_000);

// The hook runs `node`; make sure it finds the one running this test.
const PATH = { PATH: `${dirname(process.execPath)}${delimiter}${process.env['PATH'] ?? ''}` };
const IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];

const { mustFire } = readSecretVectors();
const secretOf = (family: string): string => {
  const vector = mustFire.find((v) => v.family === family);
  if (vector === undefined) throw new Error(`no must_fire vector for ${family}`);
  return vector.text;
};
const SECRET = secretOf('alpaca');

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A new repository whose pre-commit hook is this checkout's. */
function hookedRepo(): string {
  const root = scratchRepo('granivan-pre-commit-');
  roots.push(root);
  scratchGit(root, ['config', 'core.hooksPath', join(REPO_ROOT, '.githooks')]);
  return root;
}

function commit(root: string, ...args: string[]): SpawnSyncReturns<string> {
  return scratchGitResult(root, [...IDENTITY, 'commit', '-q', '-m', 'planted', ...args], PATH);
}

/** A commit made past the hook, to set up history a later commit builds on. */
function commitPastHook(root: string, message = 'setup'): void {
  scratchGit(root, [...IDENTITY, 'commit', '-q', '--no-verify', '-m', message], PATH);
}

const commitCount = (root: string): number => {
  const run = scratchGitResult(root, ['rev-list', '--count', 'HEAD']);
  return run.status === 0 ? Number(run.stdout.trim()) : 0;
};

function expectRefused(root: string, run: SpawnSyncReturns<string>, file: string, before: number): void {
  expect(run.status).not.toBe(0);
  expect(run.stderr).toContain('detect-secrets: possible secrets');
  expect(run.stderr).toContain(file);
  expect(commitCount(root)).toBe(before);
}

test('a clean staged file is committed, as the first commit of a repository', () => {
  const root = hookedRepo();
  plantFile(root, 'README.md', '# a clean file\n');
  scratchGit(root, ['add', 'README.md']);
  const run = commit(root);
  expect([run.status, run.stderr]).toEqual([0, '']);
  expect(commitCount(root)).toBe(1);
});

describe('every must_fire vector of each family is refused, and the output never carries one', () => {
  test.each(SECRET_FAMILIES)('%s', (family) => {
    const root = hookedRepo();
    const vectors = mustFire.filter((v) => v.family === family);
    expect(vectors.length).toBeGreaterThan(0);
    // One file per vector, so each finding is tied to the vector that raised it.
    vectors.forEach((v, i) => plantFile(root, `config/${family}-${i}.env`, `# settings\n${v.text}\n`));
    scratchGit(root, ['add', '.']);
    const run = commit(root);
    expect(run.status).toBe(1);
    expect(commitCount(root)).toBe(0);
    vectors.forEach((v, i) => {
      const lines = run.stderr.split('\n').filter((l) => l.includes(`config/${family}-${i}.env:`));
      const rules = [...new Set(lines.map((l) => l.trim().split(/\s+/)[1]))].sort();
      expect([v.name, rules]).toEqual([v.name, [...v.rules].sort()]);
      for (const line of v.text.split('\n')) if (line.trim().length > 12) expect(`${run.stdout}${run.stderr}`).not.toContain(line.trim());
    });
  });
});

test('a UTF-16 file and a key saved in binary DER are refused', () => {
  const root = hookedRepo();
  plantFile(root, 'live.env', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`${SECRET}\r\n`, 'utf16le')]));
  plantFile(root, 'ticket-key.der', generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }));
  scratchGit(root, ['add', '.']);
  const run = commit(root);
  expectRefused(root, run, 'live.env:1', 0);
  expect(run.stderr).toMatch(/ticket-key\.der:1\s+ed25519-pkcs8-hex/);
});

test('a renamed file that carries a secret is scanned again', () => {
  const root = hookedRepo();
  plantFile(root, 'old-name.env', `${SECRET}\n`);
  scratchGit(root, ['add', '.']);
  commitPastHook(root);
  scratchGit(root, ['mv', 'old-name.env', 'new-name.env']);
  expect(scratchGit(root, ['diff', '--cached', '--name-status'])).toMatch(/^R100\told-name\.env\tnew-name\.env$/m);
  expectRefused(root, commit(root), 'new-name.env:1', 1);
});

test('a symbolic link turned into a file that carries a secret is scanned', () => {
  const root = hookedRepo();
  symlinkSync('elsewhere', join(root, 'settings.env'));
  scratchGit(root, ['add', '.']);
  commitPastHook(root);
  unlinkSync(join(root, 'settings.env'));
  plantFile(root, 'settings.env', `${SECRET}\n`);
  scratchGit(root, ['add', '.']);
  expect(scratchGit(root, ['diff', '--cached', '--name-status'])).toMatch(/^T\tsettings\.env$/m);
  expectRefused(root, commit(root), 'settings.env:1', 1);
});

test('git commit -a and git commit <path> scan the content they commit', () => {
  const root = hookedRepo();
  plantFile(root, 'tracked.env', 'A=1\n');
  scratchGit(root, ['add', '.']);
  commitPastHook(root);
  plantFile(root, 'tracked.env', `A=1\n${SECRET}\n`);
  expectRefused(root, commit(root, '-a'), 'tracked.env:2', 1);
  expectRefused(root, commit(root, '--', 'tracked.env'), 'tracked.env:2', 1);
});

test('the staged blob is scanned, not the work tree', () => {
  const root = hookedRepo();
  plantFile(root, 'a.env', `${SECRET}\n`);
  scratchGit(root, ['add', 'a.env']);
  plantFile(root, 'a.env', 'A=1\n');
  expectRefused(root, commit(root), 'a.env:1', 0);
  scratchGit(root, ['add', 'a.env']);
  plantFile(root, 'a.env', `${SECRET}\n`);
  expect(commit(root).status).toBe(0);
});

test('the two carve-outs pass, a binary file passes, and removing a secret always passes', () => {
  const root = hookedRepo();
  plantFile(root, 'tests/fixtures/secrets/vectors.env', `${SECRET}\n`);
  plantFile(root, 'allowed.env', `${SECRET}  # pragma: allowlist secret\n`);
  plantFile(root, 'image.bin', Buffer.concat([Buffer.from(`${SECRET}\n`), Buffer.from([0, 1, 2])]));
  scratchGit(root, ['add', '.']);
  expect(commit(root).status).toBe(0);

  plantFile(root, 'leaked.env', `${SECRET}\n`);
  scratchGit(root, ['add', '.']);
  commitPastHook(root, 'a leak that went past the hook');
  scratchGit(root, ['rm', '-q', 'leaked.env']);
  const run = commit(root);
  expect([run.status, run.stderr]).toEqual([0, '']);
  expect(commitCount(root)).toBe(3);
});

test('outside a git repository the scan fails closed with exit 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-not-a-repo-'));
  roots.push(dir);
  const run = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/ci/detect-secrets.ts')], {
    cwd: dir,
    env: scratchGitEnv({ ...PATH, GIT_CEILING_DIRECTORIES: dirname(dir) }),
    encoding: 'utf8',
  });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('the commit is refused');
});

describe('the prepare script turns the hook on, and does nothing outside a git checkout', () => {
  const install = (cwd: string, extra: Record<string, string> = {}, args: string[] = []): SpawnSyncReturns<string> =>
    spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/ci/install-git-hooks.ts'), ...args], { cwd, env: scratchGitEnv({ ...PATH, ...extra }), encoding: 'utf8' });
  const hooksPath = (root: string): string => scratchGitResult(root, ['config', '--get', 'core.hooksPath']).stdout.trim();

  test('package.json runs it as the prepare script', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts['prepare']).toBe('node scripts/ci/install-git-hooks.ts');
    expect(pkg.scripts['hooks:install']).toBe('node scripts/ci/install-git-hooks.ts');
    expect(pkg.scripts['pretest']).toBe('node scripts/ci/install-git-hooks.ts --check');
  });

  test('--check warns while the hook is off, changes nothing, and is silent once it is on', () => {
    const root = scratchRepo('granivan-install-hooks-');
    roots.push(root);
    plantFile(root, '.githooks/pre-commit', '#!/bin/sh\n');
    const off = install(root, {}, ['--check']);
    expect(off.status).toBe(0);
    expect(off.stderr).toContain('the pre-commit secret scan is off');
    expect(off.stderr).toContain('npm run hooks:install');
    expect(hooksPath(root)).toBe('');
    scratchGit(root, ['config', 'core.hooksPath', 'elsewhere']);
    expect(install(root, {}, ['--check']).stderr).toContain('core.hooksPath is elsewhere');
    expect(hooksPath(root)).toBe('elsewhere');
    expect(install(root).status).toBe(0);
    const on = install(root, {}, ['--check']);
    expect([on.status, on.stdout, on.stderr]).toEqual([0, '', '']);
  });

  test('the hook and its wrapper are executable', () => {
    for (const rel of ['.githooks/pre-commit', 'scripts/detect-secrets.sh']) expect([rel, statSync(join(REPO_ROOT, rel)).mode & 0o111]).toEqual([rel, 0o111]);
  });

  test('in a checkout with .githooks/pre-commit it sets core.hooksPath, once', () => {
    const root = scratchRepo('granivan-install-hooks-');
    roots.push(root);
    plantFile(root, '.githooks/pre-commit', '#!/bin/sh\n');
    const first = install(root);
    expect(first.status).toBe(0);
    expect(hooksPath(root)).toBe('.githooks');
    const second = install(root);
    expect([second.status, second.stdout, hooksPath(root)]).toEqual([0, '', '.githooks']);
  });

  test('in a checkout without .githooks/pre-commit it changes nothing', () => {
    const root = scratchRepo('granivan-install-hooks-');
    roots.push(root);
    expect(install(root).status).toBe(0);
    expect(hooksPath(root)).toBe('');
  });

  test('outside a git checkout it exits 0 and writes nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'granivan-install-hooks-'));
    roots.push(dir);
    writeFileSync(join(dir, 'package.json'), '{}\n');
    const run = install(dir, { GIT_CEILING_DIRECTORIES: dirname(dir) });
    expect([run.status, run.stdout]).toEqual([0, '']);
    expect(existsSync(join(dir, '.git'))).toBe(false);
  });
});
