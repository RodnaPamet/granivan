// `granivan halt` and `granivan command sign` (Step 1g items 7 and 8; G39, G40, G28): the
// sentinel is written and nothing else; a signed command verifies under the stub owner key's
// public half and under no other key; the private key is refused inside a work tree or with
// group or other bits; every malformed call is refused with exit status 2 or 1.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Instant, generateKeyPairPem, publicKeyFromPem, verifyOwnerCommand } from '@granivan/core';
import { main } from './granivan.ts';
import { PAPER_HARD_CAPS_PUBLIC_KEY } from './hard-caps.ts';
import { COMMAND_LIFE_MICROS, ownerCommand } from './owner-command.ts';

const REPO = path.resolve(import.meta.dirname, '../../..');
const AT = Instant.parse('2026-12-22T15:00:00.000000Z');
let dir: string;
let control: string;
let priv: string;
let pub: string;
let lines: string[];
const io = { out: (l: string) => void lines.push(l) };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'granivan-console-'));
  control = path.join(dir, 'owner-control');
  mkdirSync(path.join(control, 'commands'), { recursive: true });
  priv = path.join(dir, 'hard-caps-signing-key-paper');
  pub = path.join(dir, PAPER_HARD_CAPS_PUBLIC_KEY);
  lines = [];
  expect(main(['hard-caps', 'keygen', '--private-key', priv, '--public-key', pub], io)).toBe(0);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const sign = (kind: string, ...flags: string[]) =>
  ownerCommand('command', ['sign', kind, '--private-key', priv, '--dir', control, '--binding', 'paper', '--account', 'paper-main', '--reason', 'reconciled by hand', '--issued-at', AT.toString(), ...flags], io);
const written = () => readdirSync(path.join(control, 'commands')).map((f) => JSON.parse(readFileSync(path.join(control, 'commands', f), 'utf8')) as unknown);

test('halt writes the sentinel only, and again is a no-op', () => {
  expect(main(['halt', '--dir', control], io)).toBe(0);
  expect(existsSync(path.join(control, 'HALT'))).toBe(true);
  expect(readdirSync(path.join(control, 'commands'))).toEqual([]);
  expect(main(['halt', '--dir', control], io)).toBe(0);
  expect(main(['halt'], io)).toBe(2);
  expect(main(['halt', '--dir', path.join(dir, 'missing')], io)).toBe(2);
});

test.each([
  ['lift', ['--code', 'RECONCILIATION_BREAK'], 'LIFT'],
  ['unfreeze', ['--structure', 'paper-0-abc'], 'UNFREEZE'],
  ['ladder', ['--venue', 'ibkr', '--strategy', 'spy-put-credit-skeleton', '--ladder-binding', 'PAPER', '--authority', 'DRY_RUN'], 'LADDER_MOVE'],
  ['adopt', ['--contract-key', 'SPY 261218P00590000', '--quantity=-1'], 'ADOPT_POSITION'],
])('command sign %s writes a command the stub public key verifies, and no other key', (kind, flags, want) => {
  expect(sign(kind, ...flags)).toBe(0);
  const [file] = written();
  const v = verifyOwnerCommand(publicKeyFromPem(readFileSync(pub, 'utf8')), file);
  expect(v.ok && v.command.kind).toBe(want);
  if (!v.ok) return;
  expect([v.command.issued_at, v.command.expires_at]).toEqual([AT.toString(), AT.plusMicros(COMMAND_LIFE_MICROS).toString()]);
  expect(v.command.nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(verifyOwnerCommand(publicKeyFromPem(generateKeyPairPem().publicPem), file).ok).toBe(false);
});

test('two signs of one lift carry two nonces', () => {
  sign('lift', '--code', 'HALT');
  sign('lift', '--code', 'HALT');
  const nonces = written().map((w) => (w as { body: { nonce: string } }).body.nonce);
  expect(new Set(nonces).size).toBe(2);
});

test('the key and the arguments are refused', () => {
  chmodSync(priv, 0o440);
  expect(() => sign('lift', '--code', 'HALT')).toThrow(/HARD_CAPS_KEY_UNSAFE/);
  chmodSync(priv, 0o400);
  expect(() => sign('lift')).toThrow(/--code is required/);
  expect(() => ownerCommand('command', ['sign', 'lift', '--private-key', priv, '--dir', control, '--binding', 'paper', '--account', 'a', '--reason', 'abc', '--issued-at', 'now', '--code', 'HALT'], io)).toThrow(/UTC instant/);
  expect(() => sign('widen', '--code', 'X')).toThrow(/usage/);
  expect(() => sign('lift', '--code', 'not a code')).toThrow(/SCHEMA_INVALID/);
  expect(() => ownerCommand('command', ['sign', 'lift', '--private-key', priv, '--dir', control, '--binding', 'live', '--account', 'a', '--reason', 'abc', '--issued-at', AT.toString(), '--code', 'HALT'], io)).toThrow(/paper in this phase/);
  // A private key inside the repository is refused before it is read.
  expect(() => ownerCommand('command', ['sign', 'lift', '--private-key', path.join(REPO, 'package.json'), '--dir', control, '--binding', 'paper', '--account', 'a', '--reason', 'abc', '--issued-at', AT.toString(), '--code', 'HALT'], io)).toThrow(/HARD_CAPS_KEY_UNSAFE/);
  expect(written()).toEqual([]);
});
