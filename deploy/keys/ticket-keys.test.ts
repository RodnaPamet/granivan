// Step 1d item 6: the one-off paper key generator writes a matching pair at mode 0400, keeps
// a pair already there, refuses one half alone, a mismatched pair or a non-paper name, and
// prints no byte of either key.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairPem, keysMatch, privateKeyFromPem, publicKeyFromPem } from '../../packages/core/src/ed25519-pem.ts';
import { PAPER_PUBLIC_KEY, PAPER_SIGNING_KEY, writeTicketKeyPair } from './ticket-keys.ts';

let dir: string;
let signing: string;
let pub: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ticket-keys-'));
  signing = path.join(dir, PAPER_SIGNING_KEY);
  pub = path.join(dir, PAPER_PUBLIC_KEY);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('the names are the paper ones the registry declares', () => {
  expect([PAPER_SIGNING_KEY, PAPER_PUBLIC_KEY]).toEqual(['ticket-signing-key-paper', 'ticket-public-key-paper']);
});

test('it writes one matching pair, each file mode 0400, and keeps it on a second run', () => {
  expect(writeTicketKeyPair(signing, pub)).toBe('written');
  expect(statSync(signing).mode & 0o777).toBe(0o400);
  expect(statSync(pub).mode & 0o777).toBe(0o400);
  const priv = readFileSync(signing, 'utf8');
  expect(keysMatch(privateKeyFromPem(priv), publicKeyFromPem(readFileSync(pub, 'utf8')))).toBe(true);
  expect(writeTicketKeyPair(signing, pub)).toBe('kept');
  expect(readFileSync(signing, 'utf8')).toBe(priv);
});

test('one half alone, or two halves of different pairs, is refused and nothing is overwritten', () => {
  const a = generateKeyPairPem();
  writeFileSync(signing, a.privatePem, { mode: 0o400 });
  expect(() => writeTicketKeyPair(signing, pub)).toThrow(/only .*ticket-signing-key-paper exists/);
  writeFileSync(pub, generateKeyPairPem().publicPem, { mode: 0o400 });
  expect(() => writeTicketKeyPair(signing, pub)).toThrow(/not halves of one key pair/);
  expect(readFileSync(signing, 'utf8')).toBe(a.privatePem);
});

test('a file name other than the paper names is refused: no live key exists in this phase', () => {
  expect(() => writeTicketKeyPair(path.join(dir, 'ticket-signing-key-live'), pub)).toThrow(/must be named ticket-signing-key-paper/);
  expect(() => writeTicketKeyPair(signing, path.join(dir, 'ticket-public-key-live'))).toThrow(/must be named ticket-public-key-paper/);
});

test('run as a script, it prints the paths and no byte of either key', () => {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'ticket-keys.ts'), '--signing-key', signing, '--public-key', pub], { encoding: 'utf8' });
  expect(r.status).toBe(0);
  const out = r.stdout + r.stderr;
  expect(out).toBe(`ticket-keys: written ${signing} and ${pub}\n`);
  for (const pem of [readFileSync(signing, 'utf8'), readFileSync(pub, 'utf8')]) {
    const body = pem.split('\n').filter((l) => l !== '' && !l.startsWith('-----')).join('');
    expect(out).not.toContain(body);
  }
});
