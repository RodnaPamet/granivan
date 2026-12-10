// T-SEC-1 to T-SEC-4 (Step 0e, spec 2.5; G28): the secrets directory rules over a real
// temporary directory, through the reader and the pure checker.
import { mkdirSync, symlinkSync, writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { lookupProcess, secretNameProblems, type OrderPathProcess, type ProcessEntry } from '@granivan/core';
import { renderYaml, secretsDir, setPath, validConfig, type SecretFile } from '../../../../tests/helpers/runtime-config.ts';
import { checkProcessConfig } from './check.ts';
import { nodeSecretsFs, readDeclaredSecret, readSecretsSnapshot, type SecretsFs } from './read.ts';
import { ConfigRefusal } from './refusal.ts';

const entry = (name: string): ProcessEntry => lookupProcess(name) as ProcessEntry;
const PW = (name: string): SecretFile => ({ name, mode: '0400', content: `planted-0e-pw-${name}` });

function refusalOf(f: () => unknown): ConfigRefusal {
  try {
    f();
  } catch (e) {
    if (e instanceof ConfigRefusal) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

function check(e: ProcessEntry, root: string, text = renderYaml(validConfig(e.kind, e.orderPath ? (e.binding === 'live' ? 'live' : 'paper') : 'paper')), fs: SecretsFs = nodeSecretsFs) {
  return checkProcessConfig({ entry: e, file: 'c.yaml', text, dev: false, secretsRoot: root, secrets: readSecretsSnapshot(root, e, fs) });
}

function withDir<T>(files: readonly SecretFile[], fn: (root: string) => T): T {
  const s = secretsDir(files);
  try {
    return fn(s.dir);
  } finally {
    s.remove();
  }
}

describe('T-SEC-1 SECRET_NOT_IN_ZONE', () => {
  test("a worker reads another process's secret: refused before any file is opened", () => {
    const reads: string[] = [];
    const fs: SecretsFs = { ...nodeSecretsFs, read: (f) => (reads.push(f), nodeSecretsFs.read(f)) };
    withDir([PW('db-worker-paper'), PW('db-executor-paper')], (root) => {
      const r = refusalOf(() => readDeclaredSecret(root, entry('worker-paper'), 'db-executor-paper', fs));
      expect([r.code, r.fields.secretName]).toEqual(['SECRET_NOT_IN_ZONE', 'db-executor-paper']);
      expect(refusalOf(() => readDeclaredSecret(root, entry('validator-paper'), 'ticket-signing-key-paper', fs)).code).toBe('SECRET_NOT_IN_ZONE');
      expect(reads).toEqual([]);
      expect(Buffer.from(readDeclaredSecret(root, entry('worker-paper'), 'db-worker-paper', fs)).toString()).toBe('planted-0e-pw-db-worker-paper');
    });
  });

  test('a configuration value naming a path in the secrets directory', () => {
    withDir([PW('db-worker-paper')], (root) => {
      for (const value of ['/run/secrets/db-executor-paper', '/run/secrets', path.join(root, 'db-worker-paper'), root]) {
        const text = renderYaml(setPath(validConfig('worker', 'paper'), 'ledger.spool_root', value));
        const r = refusalOf(() => check(entry('worker-paper'), root, text));
        expect([value, r.code, r.fields.keyPath]).toEqual([value, 'SECRET_NOT_IN_ZONE', 'ledger.spool_root']);
      }
    });
  });

  test('an undeclared file in the directory', () => {
    withDir([PW('db-worker-paper'), PW('db-executor-paper')], (root) => {
      const r = refusalOf(() => check(entry('worker-paper'), root));
      expect([r.code, r.message]).toEqual(['SECRET_NOT_IN_ZONE', 'SECRET_NOT_IN_ZONE: db-executor-paper is not declared by worker-paper']);
    });
  });
});

describe('T-SEC-2 SECRET_BINDING_MISMATCH', () => {
  test('a live file in a paper process directory', () => {
    withDir([PW('db-worker-paper'), PW('ticket-signing-key-live')], (root) => {
      const r = refusalOf(() => check(entry('worker-paper'), root));
      expect([r.code, r.fields.secretName]).toEqual(['SECRET_BINDING_MISMATCH', 'ticket-signing-key-live']);
    });
  });

  test('a live secret path in a paper configuration', () => {
    withDir([PW('db-worker-paper')], (root) => {
      const text = renderYaml(setPath(validConfig('worker', 'paper'), 'ledger.spool_root', '/run/secrets/db-worker-live'));
      expect(refusalOf(() => check(entry('worker-paper'), root, text)).code).toBe('SECRET_BINDING_MISMATCH');
    });
  });

  test('a registry entry declaring a name without its binding token', () => {
    const worker = entry('worker-paper') as OrderPathProcess;
    const declaring = (name: string): OrderPathProcess => ({ ...worker, secrets: [...worker.secrets, { name, kind: 'db-password', policy: 'start-required', binding: 'paper' }] });
    expect(secretNameProblems(declaring('db-worker'))).toEqual(['db-worker']);
    expect(secretNameProblems(declaring('delivery-key'))).toEqual(['delivery-key']);
    expect(secretNameProblems(declaring('db-live-paper'))).toEqual(['db-live-paper']);
    expect(secretNameProblems(declaring('delivery-window-paper'))).toEqual([]);
  });

  test('the order: a foreign file before an undeclared one, and names in byte order', () => {
    withDir([PW('db-worker-paper'), PW('x-paper'), PW('y-live')], (root) => {
      expect(refusalOf(() => check(entry('worker-paper'), root)).fields.secretName).toBe('y-live');
    });
    withDir([PW('db-worker-paper'), PW('b-paper'), PW('a-paper')], (root) => {
      expect(refusalOf(() => check(entry('worker-paper'), root)).fields.secretName).toBe('a-paper');
    });
  });
});

describe('T-SEC-3 the file rules', () => {
  test.each(['0440', '0600', '0444'])('mode %s refuses SECRET_FILE_MODE', (mode) => {
    withDir([{ ...PW('db-worker-paper'), mode }], (root) => {
      const r = refusalOf(() => check(entry('worker-paper'), root));
      expect([r.code, r.message]).toEqual(['SECRET_FILE_MODE', 'SECRET_FILE_MODE: secret db-worker-paper must have mode 0400']);
    });
  });

  test.each([
    ['an empty file', ''],
    ['a 4097-byte file', 'p'.repeat(4097)],
    ['a trailing newline', 'planted-0e-pw\n'],
    ['a carriage return', 'planted-0e\rpw'],
    ['a NUL', 'planted-0e\u0000pw'],
  ])('%s refuses SECRET_FILE_INVALID', (_n, content) => {
    withDir([{ name: 'db-worker-paper', mode: '0400', content }], (root) => {
      expect(refusalOf(() => check(entry('worker-paper'), root)).code).toBe('SECRET_FILE_INVALID');
    });
  });

  test('a symlink refuses SECRET_FILE_INVALID', () => {
    // The target lives outside the secrets directory, which holds the link alone.
    const outside = secretsDir([{ name: 'target', mode: '0400', content: 'planted-0e-pw' }]);
    try {
      withDir([], (root) => {
        symlinkSync(path.join(outside.dir, 'target'), path.join(root, 'db-worker-paper'));
        expect(refusalOf(() => check(entry('worker-paper'), root)).code).toBe('SECRET_FILE_INVALID');
      });
    } finally {
      outside.remove();
    }
  });

  test('a directory under a declared name refuses SECRET_FILE_INVALID', () => {
    withDir([], (root) => {
      mkdirSync(path.join(root, 'db-worker-paper'));
      expect(refusalOf(() => check(entry('worker-paper'), root)).code).toBe('SECRET_FILE_INVALID');
    });
  });
});

describe('T-SEC-4 the four policies', () => {
  test('a missing signing key does not refuse a validator start (readiness reports it)', () => {
    withDir([PW('db-validator-paper')], (root) => {
      expect(check(entry('validator-paper'), root).kind).toBe('order-path');
    });
  });

  test('a present executor public key is checked for its mode; an absent one is fine', () => {
    withDir([PW('db-executor-paper')], (root) => expect(check(entry('executor-paper'), root).kind).toBe('order-path'));
    withDir([PW('db-executor-paper'), { name: 'ticket-public-key-paper', mode: '0440', content: 'planted-0e-key' }], (root) => {
      const r = refusalOf(() => check(entry('executor-paper'), root));
      expect([r.code, r.fields.secretName]).toEqual(['SECRET_FILE_MODE', 'ticket-public-key-paper']);
    });
    withDir([PW('db-executor-paper'), { name: 'ticket-public-key-paper', mode: '0400', content: 'planted-0e-key\nline two\n' }], (root) => {
      // A key file may hold LF (PEM); its value is not read at start.
      expect(check(entry('executor-paper'), root).kind).toBe('order-path');
    });
  });

  test("desk's live password is neither opened nor stat-ed while the brake holds", () => {
    withDir([PW('db-desk-paper')], (root) => {
      const live = path.join(root, 'db-desk-live');
      writeFileSync(live, 'planted-0e-live');
      chmodSync(live, 0o000);
      const touched: string[] = [];
      const fs: SecretsFs = {
        readdir: (d) => nodeSecretsFs.readdir(d),
        lstat: (f) => (touched.push(path.basename(f)), nodeSecretsFs.lstat(f)),
        read: (f) => (touched.push(path.basename(f)), nodeSecretsFs.read(f)),
      };
      expect(check(entry('desk'), root, undefined, fs).kind).toBe('desk');
      expect(touched).not.toContain('db-desk-live');
      expect(touched).toContain('db-desk-paper');
    });
  });
});
