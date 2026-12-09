// The TypeScript matcher passes evals/secret-patterns/vectors.json: every must_fire text
// fires exactly the rules it lists, every must_not_fire text fires none, every rule
// has a must_fire vector, and every family the scan exists for is represented. The
// Python reader is held to the same file by tests/py/test_secret_patterns.py, so the
// two readings cannot drift apart without one of them failing.
//
// The must_not_fire list carries OD-87's cases: SHA-256 digests, content ids, Ed25519
// public keys and signatures with no key-like name, package-lock integrity hashes and
// uv.lock hashes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scanText } from '../../scripts/ci/lib/secret-scan.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { readRepoSecretPatterns, readSecretVectors, SECRET_FAMILIES, VECTORS_PATH } from './lib/secret-vectors.ts';

const patterns = readRepoSecretPatterns();
const { format, mustFire, mustNotFire } = readSecretVectors();
const rulesFiring = (text: string): string[] => [...new Set(scanText('vector.txt', text, patterns).map((f) => f.rule))].sort();

test('the vector file names its format', () => {
  expect(format).toBe('granivan.secret-pattern-vectors/1');
});

test.each(mustFire.map((v) => [v.name, v] as const))('fires: %s', (_name, vector) => {
  expect(rulesFiring(vector.text)).toEqual([...vector.rules].sort());
});

test.each(mustNotFire.map((v) => [v.name, v] as const))('does not fire: %s', (_name, vector) => {
  expect(rulesFiring(vector.text)).toEqual([]);
});

test('every rule has a must_fire vector, and every family is represented', () => {
  expect(new Set(mustFire.flatMap((v) => v.rules))).toEqual(new Set(patterns.map((p) => p.id)));
  expect(new Set(mustFire.map((v) => v.family))).toEqual(new Set(SECRET_FAMILIES));
});

test('must_not_fire holds a digest, a content id, a public key, a signature and two lock-file hashes', () => {
  const canonical = JSON.parse(readFileSync(resolve(REPO_ROOT, 'evals/canonical/vectors.json'), 'utf8')) as unknown;
  const contentIds = JSON.stringify(canonical).match(/[0-9a-f]{64}/g) ?? [];
  const texts = mustNotFire.map((v) => v.text);
  expect(texts.some((t) => contentIds.some((id) => t.includes(id)))).toBe(true);
  expect(texts.some((t) => /^[0-9a-f]{64}$/.test(t))).toBe(true); // a bare SHA-256
  expect(texts.some((t) => /"public_key": "[0-9a-f]{64}"/.test(t))).toBe(true);
  expect(texts.some((t) => /"signature": "[0-9a-f]{128}"/.test(t))).toBe(true);
  expect(texts.some((t) => /"integrity": "sha512-/.test(t))).toBe(true);
  expect(texts.some((t) => /hash = "sha256:[0-9a-f]{64}"/.test(t))).toBe(true);
});

test('the vector file does not match itself', () => {
  expect(scanText(VECTORS_PATH, readFileSync(resolve(REPO_ROOT, VECTORS_PATH), 'utf8'), patterns)).toEqual([]);
});
