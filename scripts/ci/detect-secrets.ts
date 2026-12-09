// Usage: node scripts/ci/detect-secrets.ts   (run by scripts/detect-secrets.sh from the pre-commit hook)
//
// Scans what is about to be committed: the staged content of every file that
// `git diff --cached --name-only --diff-filter=ACMRT` lists (added, copied, modified,
// renamed or type-changed), read from the index, never from the work tree. It uses
// the index git names in GIT_INDEX_FILE, so `git commit -a` and `git commit <path>`
// are scanned as committed. A deleted file is not scanned, so a leaked secret can
// always be removed.
//
// The patterns come from .secret-patterns next to this checkout; the matcher is the one
// the CI guard uses (lib/secret-scan.ts). A finding names the file, the line and the
// rule, never the matched text.
//
// Exit 0: nothing found. Exit 1: a finding (the commit is refused). Exit 2: the scan
// could not run (the commit is refused too).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { git, indexEntries, readBlobs, zRecords, type IndexEntry } from './lib/git-blobs.ts';
import { formatFindings, loadSecretPatterns, scanBytes, scanText, type SecretFinding, type SecretPattern } from './lib/secret-scan.ts';

function fail(message: string): never {
  console.error(`detect-secrets: ${message}`);
  console.error('detect-secrets: the scan could not run, so the commit is refused.');
  process.exit(2);
}

function loadPatterns(): SecretPattern[] {
  try {
    return loadSecretPatterns(readFileSync(resolve(import.meta.dirname, '..', '..', '.secret-patterns'), 'utf8'));
  } catch (err) {
    fail((err as Error).message);
  }
}

const patterns = loadPatterns();

let findings: SecretFinding[] = [];
try {
  const staged = zRecords(git(['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']));
  if (staged.length > 0) {
    const index = new Map<string, IndexEntry>(indexEntries().map((e) => [e.path, e]));
    const toScan: IndexEntry[] = [];
    for (const path of staged) {
      const entry = index.get(path);
      if (entry === undefined) fail(`${path} is staged but not in the index`);
      // A submodule entry names a commit in another repository; it has no content here.
      if (entry.mode === '160000') continue;
      toScan.push(entry);
    }
    const content = readBlobs(toScan.map((e) => e.sha));
    findings = toScan.flatMap(({ path, mode, sha }) => {
      const bytes = content.get(sha);
      if (bytes === undefined) fail(`no content for ${path}`);
      // A symbolic link's blob is its target, read as text.
      return mode === '120000' ? scanText(path, bytes.toString('utf8'), patterns) : scanBytes(path, bytes, patterns);
    });
  }
} catch (err) {
  const e = err as { stderr?: Buffer; message: string };
  fail(e.stderr?.toString('utf8').trim() || e.message);
}

if (findings.length > 0) {
  console.error('detect-secrets: possible secrets in the staged files (rule ids from .secret-patterns; the text is not shown):');
  console.error(formatFindings(findings));
  console.error('');
  console.error('A real secret: take it out of the file, stage the file again, and rotate the secret where it was issued.');
  console.error('A test value: move it under tests/fixtures/secrets/, or end its line with a comment that says');
  console.error('"pragma: allowlist secret". There is no other way past this check, and CI runs the same scan.');
  process.exit(1);
}
