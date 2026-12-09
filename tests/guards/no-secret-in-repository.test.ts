// No file git lists carries a secret that .secret-patterns recognises. A tracked file is
// scanned as git stores it, from its blob in the index, the content the pre-commit hook
// scanned; a .gitattributes filter or working-tree-encoding that shows the work tree
// something else cannot hide it. When the work tree differs from the blob (an edit not
// yet staged), the work tree is scanned too. An untracked file that is not ignored is
// read from the work tree. Nothing is skipped except the two carve-outs: a line that
// ends with a "pragma: allowlist secret" comment, and any file under
// tests/fixtures/secrets/. Whether a file is text (UTF-8 or UTF-16) or binary is decided
// by its content, never by its path, and a binary file is scanned as its hex.
//
// The pre-commit hook (scripts/detect-secrets.sh) runs the same matcher on staged
// blobs; this guard is the backstop for a commit made without the hook.
import { generateKeyPairSync } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { git, indexEntries, readBlobs, zRecords, type GitOptions } from '../../scripts/ci/lib/git-blobs.ts';
import { formatFindings, scanBytes, scanText, type SecretFinding, type SecretPattern } from '../../scripts/ci/lib/secret-scan.ts';
import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';
import { plantFile, scratchGit, scratchRepo } from './lib/scratch-repo.ts';
import { readRepoSecretPatterns, readSecretVectors, SECRET_FAMILIES } from './lib/secret-vectors.ts';

/** The work tree at `root` decides, even when a git hook has set these for another one. */
const gitAt = (root: string): GitOptions => ({
  cwd: root,
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].includes(k))),
});

/** The work tree's bytes at `rel`: a symbolic link's target text, a file's content, or undefined. */
function workTreeContent(root: string, rel: string): { link: boolean; bytes: Buffer } | undefined {
  const path = join(root, rel);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return undefined;
  if (stat.isSymbolicLink()) return { link: true, bytes: Buffer.from(readlinkSync(path)) };
  return stat.isFile() ? { link: false, bytes: readFileSync(path) } : undefined;
}

const scanContent = (rel: string, content: { link: boolean; bytes: Buffer }, patterns: readonly SecretPattern[]): SecretFinding[] =>
  content.link ? scanText(rel, content.bytes.toString('utf8'), patterns) : scanBytes(rel, content.bytes, patterns);

/**
 * Every finding in the repository at `root`: each tracked file from its blob (and from
 * the work tree when that differs), each untracked file that is not ignored from the
 * work tree. A tracked file deleted from the work tree is left out, as repoFiles()
 * leaves it out. A symbolic link is read as its target text, which is what git stores for
 * it; it is never followed. A submodule holds no content of this repository.
 */
function scanRepository(root: string, patterns: readonly SecretPattern[]): SecretFinding[] {
  const options = gitAt(root);
  const tracked = indexEntries(options).filter((e) => e.mode !== '160000');
  const blobs = readBlobs(tracked.map((e) => e.sha), options);
  const findings: SecretFinding[] = [];
  for (const entry of tracked) {
    const blob = blobs.get(entry.sha);
    if (blob === undefined) throw new Error(`no blob for ${entry.path}`);
    // Deleted from the work tree and not yet from the index: the next commit drops it,
    // as repoFiles() drops it from the population. A clean checkout (CI) has none.
    if (lstatSync(join(root, entry.path), { throwIfNoEntry: false }) === undefined) continue;
    findings.push(...scanContent(entry.path, { link: entry.mode === '120000', bytes: blob }, patterns));
    const work = workTreeContent(root, entry.path);
    if (work !== undefined && !work.bytes.equals(blob)) findings.push(...scanContent(entry.path, work, patterns));
  }
  for (const rel of zRecords(git(['ls-files', '--others', '--exclude-standard', '-z'], options))) {
    const work = workTreeContent(root, rel);
    if (work !== undefined) findings.push(...scanContent(rel, work, patterns));
  }
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = `${f.file}\0${f.line}\0${f.rule}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const patterns = readRepoSecretPatterns();
const rulesIn = (findings: readonly SecretFinding[], file: string): string[] => [...new Set(findings.filter((f) => f.file === file).map((f) => f.rule))].sort();

test('this repository: every file git lists scans clean', () => {
  const files = repoFiles();
  expect(files).toEqual(expect.arrayContaining(['.secret-patterns', 'evals/secret-patterns/vectors.json', 'package.json']));
  const findings = scanRepository(REPO_ROOT, patterns);
  if (findings.length > 0) {
    throw new Error(
      `possible secrets (rule ids from .secret-patterns; the text is not shown):\n${formatFindings(findings)}\n` +
        'Rotate a real secret. A test value belongs under tests/fixtures/secrets/; a line that only looks like a ' +
        'secret takes "pragma: allowlist secret".',
    );
  }
});

test('the RFC 8032 vectors live under tests/fixtures/secrets/, and only the carve-out keeps them out of the scan', () => {
  const files = repoFiles();
  expect(files).toContain('tests/fixtures/secrets/rfc8032-ed25519.json');
  expect(files).not.toContain('packages/core/src/fixtures/rfc8032-ed25519.json');
  const content = readFileSync(join(REPO_ROOT, 'tests/fixtures/secrets/rfc8032-ed25519.json'));
  expect(scanBytes('tests/fixtures/secrets/rfc8032-ed25519.json', content, patterns)).toEqual([]);
  expect(new Set(scanBytes('packages/core/src/fixtures/rfc8032-ed25519.json', content, patterns).map((f) => f.rule))).toEqual(
    new Set(['ed25519-private-key-hex']),
  );
});

describe('a planted secret of each family is caught', () => {
  const { mustFire, mustNotFire } = readSecretVectors();
  let root = '';
  let findings: SecretFinding[] = [];

  beforeAll(() => {
    root = scratchRepo('granivan-secret-scan-');
    for (const family of SECRET_FAMILIES) {
      plantFile(root, `planted/${family}.txt`, mustFire.filter((v) => v.family === family).map((v) => `${v.text}\n`).join(''));
    }
    // Keys made now, in the forms OpenSSL, Node and Apple write them.
    const ed = generateKeyPairSync('ed25519').privateKey;
    plantFile(root, 'planted/generated-ed25519.pem', ed.export({ type: 'pkcs8', format: 'pem' }));
    plantFile(root, 'planted/generated-ed25519-der.txt', `${ed.export({ type: 'pkcs8', format: 'der' }).toString('hex')}\n`);
    const p8 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
    plantFile(root, 'planted/AuthKey_FAKE000000.p8', p8.export({ type: 'pkcs8', format: 'pem' }));
    plantFile(root, 'planted/clean.txt', mustNotFire.map((v) => `${v.text}\n`).join(''));
    // A symbolic link is read as its target text and never followed.
    symlinkSync('/nonexistent/target', join(root, 'planted/dangling-link'));
    findings = scanRepository(root, patterns);
  });

  afterAll(() => {
    if (root !== '') rmSync(root, { recursive: true, force: true });
  });

  test.each(SECRET_FAMILIES)('%s', (family) => {
    const expected = [...new Set(mustFire.filter((v) => v.family === family).flatMap((v) => v.rules))].sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(rulesIn(findings, `planted/${family}.txt`)).toEqual(expected);
  });

  test('generated Ed25519 and P-256 private keys', () => {
    expect(rulesIn(findings, 'planted/generated-ed25519.pem')).toEqual(['ed25519-pkcs8-base64', 'pem-private-key']);
    expect(rulesIn(findings, 'planted/generated-ed25519-der.txt')).toEqual(['ed25519-pkcs8-hex']);
    expect(rulesIn(findings, 'planted/AuthKey_FAKE000000.p8')).toEqual(['apns-p8-key', 'pem-private-key']);
  });

  test('the must-not-fire vectors and the link raise nothing', () => {
    expect(rulesIn(findings, 'planted/clean.txt')).toEqual([]);
    expect(rulesIn(findings, 'planted/dangling-link')).toEqual([]);
  });

  test('a finding names the file, the line and the rule, never the text', () => {
    for (const f of findings) expect(Object.keys(f).sort()).toEqual(['file', 'line', 'rule']);
    expect(formatFindings(findings)).not.toMatch(/PKFAKE|BEGIN/);
  });
});

describe('the two carve-outs, and binary decided by content', () => {
  const [secret] = readSecretVectors().mustFire;
  if (secret === undefined) throw new Error('no must_fire vector');
  let root = '';

  beforeAll(() => {
    root = scratchRepo('granivan-secret-carve-outs-');
  });

  afterAll(() => {
    if (root !== '') rmSync(root, { recursive: true, force: true });
  });

  const scanOne = (rel: string, content: string | Uint8Array): SecretFinding[] => {
    plantFile(root, rel, content);
    return scanRepository(root, patterns).filter((f) => f.file === rel);
  };

  test('a file under tests/fixtures/secrets/ is not scanned, and the prefix is exact', () => {
    expect(scanOne('tests/fixtures/secrets/planted.txt', `${secret.text}\n`)).toEqual([]);
    expect(scanOne('tests/fixtures/secrets-not/planted.txt', `${secret.text}\n`)).not.toEqual([]);
    expect(scanOne('docs/tests/fixtures/secrets/planted.txt', `${secret.text}\n`)).not.toEqual([]);
  });

  test('only a line that ends with a pragma comment is skipped', () => {
    const findings = scanOne('pragma.txt', `${secret.text}  # pragma: allowlist secret\n${secret.text}\n`);
    expect(findings.map((f) => f.line)).toEqual([2]);
    for (const comment of ['// pragma: allowlist secret', '/* pragma: allowlist secret */', '<!-- pragma: allowlist secret -->', '; pragma: allowlist secret']) {
      expect([comment, scanOne('pragma-forms.txt', `${secret.text} ${comment}\n`)]).toEqual([comment, []]);
    }
  });

  test('the marker anywhere but a trailing comment hides nothing', () => {
    // Before the secret on the same line, as in one value of a minified line.
    expect(scanOne('pragma-mid.json', `{"note": "x # pragma: allowlist secret", "x": 1}; ${secret.text}\n`)).not.toEqual([]);
    // Followed by more text.
    expect(scanOne('pragma-not-last.txt', `${secret.text} # pragma: allowlist secret, says the docs\n`)).not.toEqual([]);
    // Bare, with no comment opener.
    expect(scanOne('pragma-bare.txt', `${secret.text} pragma: allowlist secret\n`)).not.toEqual([]);
  });

  test('a carriage return ends a line, so a pragma covers one line only', () => {
    const findings = scanOne('cr-only.env', `x = 1  # pragma: allowlist secret\r${secret.text}\r`);
    expect(findings.map((f) => f.line)).toEqual([2]);
  });

  test('a NUL byte in the first 8000 bytes makes a file binary, whatever its name', () => {
    const text = Buffer.from(`${secret.text}\n`);
    expect(scanOne('looks-like-text.txt', Buffer.concat([text, Buffer.from([0, 1, 2, 3])]))).toEqual([]);
    expect(scanOne('looks-like-binary.bin', text)).not.toEqual([]);
    const late = Buffer.concat([text, Buffer.alloc(8000, 0x20), Buffer.from([0])]);
    expect(scanOne('late-nul.txt', late)).not.toEqual([]);
  });

  test('UTF-16 text is decoded and scanned, with or without a byte-order mark', () => {
    const le = Buffer.from(`# settings\r\n${secret.text}\r\n`, 'utf16le');
    const be = Buffer.from(le).swap16();
    expect(scanOne('utf16le-bom.env', Buffer.concat([Buffer.from([0xff, 0xfe]), le])).map((f) => f.line)).toEqual([2]);
    expect(scanOne('utf16be-bom.env', Buffer.concat([Buffer.from([0xfe, 0xff]), be])).map((f) => f.line)).toEqual([2]);
    expect(scanOne('utf16le.env', le).map((f) => f.line)).toEqual([2]);
    expect(scanOne('utf16be.env', be).map((f) => f.line)).toEqual([2]);
    expect(scanOne('utf8-bom.env', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${secret.text}\n`)])).map((f) => f.line)).toEqual([1]);
  });

  test('UTF-16 text that is mostly outside ASCII is decoded by its byte-order mark', () => {
    // Cyrillic text puts no NUL byte between characters, so only the mark says UTF-16.
    const comment = `# ${'\u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438 '.repeat(40)}`;
    const le = Buffer.from(`${comment}\r\n${secret.text}\r\n`, 'utf16le');
    const be = Buffer.from(le).swap16();
    expect(scanOne('ru-le.env', Buffer.concat([Buffer.from([0xff, 0xfe]), le])).map((f) => f.line)).toEqual([2]);
    expect(scanOne('ru-be.env', Buffer.concat([Buffer.from([0xfe, 0xff]), be])).map((f) => f.line)).toEqual([2]);
  });

  test('a private key saved in binary DER is found through its hex', () => {
    const ed = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' });
    const p256 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'der' });
    expect(scanOne('ticket-key.der', ed).map((f) => f.rule)).toEqual(['ed25519-pkcs8-hex']);
    expect(scanOne('AuthKey_FAKE000001.p8', p256).map((f) => f.rule)).toEqual(['p256-pkcs8-hex']);
    // The same bytes inside a larger binary file.
    expect(scanOne('bundle.bin', Buffer.concat([Buffer.from([0, 1, 2, 0, 255]), ed, Buffer.alloc(64, 7)])).map((f) => f.rule)).toEqual(['ed25519-pkcs8-hex']);
    // A binary file with no key in it raises nothing.
    expect(scanOne('noise.bin', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256)))).toEqual([]);
  });
});

describe('a tracked file is scanned as git stores it, not as the work tree shows it', () => {
  const [secret] = readSecretVectors().mustFire;
  if (secret === undefined) throw new Error('no must_fire vector');
  const IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });
  const repo = (): string => {
    const root = scratchRepo('granivan-secret-blobs-');
    roots.push(root);
    return root;
  };
  const commitAll = (root: string): void => {
    scratchGit(root, ['add', '-A']);
    scratchGit(root, [...IDENTITY, 'commit', '-q', '--no-verify', '-m', 'planted']);
  };
  const filesIn = (findings: readonly SecretFinding[]): string[] => [...new Set(findings.map((f) => f.file))].sort();

  test('a smudge filter that blanks the work tree does not hide the blob', () => {
    const root = repo();
    scratchGit(root, ['config', 'filter.hide.clean', 'cat']);
    scratchGit(root, ['config', 'filter.hide.smudge', 'tr A-Za-z0-9 x']);
    plantFile(root, '.gitattributes', '*.env filter=hide\n');
    plantFile(root, 'live.env', `${secret.text}\n`);
    commitAll(root);
    unlinkSync(join(root, 'live.env'));
    scratchGit(root, ['checkout', '--', 'live.env']);
    const work = readFileSync(join(root, 'live.env'));
    expect(scanBytes('live.env', work, patterns)).toEqual([]);
    expect(filesIn(scanRepository(root, patterns))).toEqual(['live.env']);
  });

  test('a working-tree-encoding of UTF-16 does not hide the blob, and the UTF-16 work tree is read too', () => {
    const root = repo();
    plantFile(root, '.gitattributes', '*.env working-tree-encoding=UTF-16LE\n');
    plantFile(root, 'live.env', Buffer.from(`${secret.text}\n`, 'utf16le'));
    commitAll(root);
    const blob = scratchGit(root, ['cat-file', '-p', 'HEAD:live.env']);
    expect(blob).toBe(`${secret.text}\n`);
    expect(scanBytes('live.env', readFileSync(join(root, 'live.env')), patterns)).not.toEqual([]);
    expect(filesIn(scanRepository(root, patterns))).toEqual(['live.env']);
  });

  test('an edit not yet staged is scanned from the work tree', () => {
    const root = repo();
    plantFile(root, 'settings.env', 'A=1\n');
    commitAll(root);
    plantFile(root, 'settings.env', `A=1\n${secret.text}\n`);
    expect(scanRepository(root, patterns).map((f) => `${f.file}:${f.line}`)).toEqual(['settings.env:2']);
  });

  test('a tracked file deleted from the work tree leaves the population, as repoFiles() drops it', () => {
    const root = repo();
    plantFile(root, 'gone.env', `${secret.text}\n`);
    commitAll(root);
    expect(filesIn(scanRepository(root, patterns))).toEqual(['gone.env']);
    unlinkSync(join(root, 'gone.env'));
    expect(scanRepository(root, patterns)).toEqual([]);
  });
});
