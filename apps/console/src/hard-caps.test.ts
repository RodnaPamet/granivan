// The host-console hard-caps stub signer (Step 1e item 7; §6.4.4; G28): it draws a pair with
// the private half outside the repository and readable by the operator only, signs a body the
// Executor verifies with the public half, overwrites nothing, refuses an unsafe key file before
// reading it, and prints no byte of a key.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonicalJsonText, codeOf, publicKeyFromPem, verifyHardCaps } from '@granivan/core';
import type { HardCapsBody } from '@granivan/core/schemas/executor.ts';
import { main } from './granivan.ts';
import { PAPER_HARD_CAPS_PUBLIC_KEY, hardCapsCommand } from './hard-caps.ts';

const REPO = path.resolve(import.meta.dirname, '../../..');
const BODY: HardCapsBody = {
  schema_version: 1,
  binding: 'paper',
  venue: 'ibkr',
  account_alias: 'paper-main',
  defined_risk_only: true,
  max_loss_per_trade: { amount: '500.00', currency: 'USD' },
  max_contracts: 2,
  universe: ['SPY'],
};

let dir: string;
let priv: string;
let pub: string;
let lines: string[];
const io = { out: (l: string) => void lines.push(l) };
const run = (...argv: string[]) => main(['hard-caps', ...argv], io);
const pemBody = (pem: string) => pem.split('\n').filter((l) => l !== '' && !l.startsWith('-----')).join('');

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'granivan-console-'));
  priv = path.join(dir, 'hard-caps-signing-key-paper');
  pub = path.join(dir, PAPER_HARD_CAPS_PUBLIC_KEY);
  lines = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function signed(): string {
  expect(run('keygen', '--private-key', priv, '--public-key', pub)).toBe(0);
  writeFileSync(path.join(dir, 'body.json'), canonicalJsonText(BODY));
  expect(run('sign', '--private-key', priv, '--body', path.join(dir, 'body.json'), '--out', path.join(dir, 'caps.json'))).toBe(0);
  return path.join(dir, 'caps.json');
}

test("the public half's name is the one executor-paper declares", () => {
  expect(PAPER_HARD_CAPS_PUBLIC_KEY).toBe('hard-caps-public-key-paper');
});

test('keygen writes both halves at mode 0400 and prints no key byte', () => {
  expect(run('keygen', '--private-key', priv, '--public-key', pub)).toBe(0);
  expect(statSync(priv).mode & 0o777).toBe(0o400);
  expect(statSync(pub).mode & 0o777).toBe(0o400);
  for (const f of [priv, pub]) expect(lines.join('\n')).not.toContain(pemBody(readFileSync(f, 'utf8')));
});

test('keygen overwrites nothing and refuses another public-key name', () => {
  expect(run('keygen', '--private-key', priv, '--public-key', pub)).toBe(0);
  const before = readFileSync(priv, 'utf8');
  expect(run('keygen', '--private-key', priv, '--public-key', pub)).toBe(2);
  expect(readFileSync(priv, 'utf8')).toBe(before);
  expect(run('keygen', '--private-key', path.join(dir, 'k2'), '--public-key', path.join(dir, 'hard-caps-public-key-live'))).toBe(2);
});

test('a private key inside a git work tree is refused HARD_CAPS_KEY_UNSAFE, and nothing is written', () => {
  const inside = path.join(REPO, 'apps/console/hard-caps-signing-key-paper');
  let err: unknown;
  try {
    hardCapsCommand(['keygen', '--private-key', inside, '--public-key', pub], io);
  } catch (e) {
    err = e;
  }
  expect(codeOf(err)).toBe('HARD_CAPS_KEY_UNSAFE');
  expect(() => statSync(inside)).toThrow();
});

test('sign writes a file the Executor verifies with the public half; verify agrees', () => {
  const file = signed();
  const v = verifyHardCaps(publicKeyFromPem(readFileSync(pub, 'utf8')), JSON.parse(readFileSync(file, 'utf8')));
  expect(v.ok && v.caps.body).toEqual(BODY);
  expect(run('verify', '--public-key', pub, '--file', file)).toBe(0);
  expect(lines.at(-1)).toMatch(/^hard-caps verify: ok, caps [0-9a-f]{64}$/);
});

test('a tampered file fails verify (exit 1, HARD_CAPS_UNVERIFIED)', () => {
  const file = signed();
  const s = JSON.parse(readFileSync(file, 'utf8')) as { body: HardCapsBody };
  s.body.max_contracts = 50;
  chmodSync(file, 0o644);
  writeFileSync(file, JSON.stringify(s));
  expect(run('verify', '--public-key', pub, '--file', file)).toBe(1);
  expect(lines.at(-1)).toMatch(/HARD_CAPS_UNVERIFIED/);
});

test.each([0o440, 0o404, 0o600 | 0o040])('a private key with mode %o is refused before it is read', (mode) => {
  signed();
  chmodSync(priv, mode);
  expect(run('sign', '--private-key', priv, '--body', path.join(dir, 'body.json'), '--out', path.join(dir, 'again.json'))).toBe(1);
  expect(lines.at(-1)).toMatch(/HARD_CAPS_KEY_UNSAFE/);
  expect(() => statSync(path.join(dir, 'again.json'))).toThrow();
});

test('a body out of schema is refused SCHEMA_INVALID; an existing output is not overwritten', () => {
  const file = signed();
  writeFileSync(path.join(dir, 'bad.json'), canonicalJsonText({ ...BODY, defined_risk_only: false }));
  expect(run('sign', '--private-key', priv, '--body', path.join(dir, 'bad.json'), '--out', path.join(dir, 'bad-out.json'))).toBe(1);
  expect(lines.at(-1)).toMatch(/SCHEMA_INVALID/);
  const before = readFileSync(file, 'utf8');
  expect(run('sign', '--private-key', priv, '--body', path.join(dir, 'body.json'), '--out', file)).toBe(2);
  expect(readFileSync(file, 'utf8')).toBe(before);
});

test('unknown commands and options are CONSOLE_ARGS_INVALID (exit 2)', () => {
  expect(main(['nope'], io)).toBe(2);
  expect(run('sign', '--key', priv)).toBe(2);
  expect(run('frobnicate')).toBe(2);
  expect(run('sign', '--private-key', priv)).toBe(2);
});

test('run as a script it reads no environment for a key and prints no key byte', () => {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'granivan.ts'), 'hard-caps', 'keygen', '--private-key', priv, '--public-key', pub], {
    encoding: 'utf8',
    env: { PATH: process.env['PATH'] ?? '', GRANIVAN_HARD_CAPS_KEY: 'planted' },
  });
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/^hard-caps keygen: wrote /);
  for (const f of [priv, pub]) expect(r.stdout + r.stderr).not.toContain(pemBody(readFileSync(f, 'utf8')));
});
