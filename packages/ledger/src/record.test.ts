// Spec 2.8.1: what prepareRecord refuses, and the texts it produces.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Tx } from '@granivan/db';
import { z } from 'zod';
import { sealInTransaction } from './append.ts';
import { LedgerError } from './codes.ts';
import { openSpool } from './spool/writer.ts';
import { recordingFs } from './testing/recording-fs.ts';
import { systemChain } from './chain-id.ts';
import { MAX_SPOOL_LINE_BYTES, prepareRecord, type LedgerRecordInput } from './record.ts';
import { LEDGER_RECORD_TYPES, RecordTypeRegistry } from './record-types.ts';

const ok: LedgerRecordInput = {
  chainId: systemChain,
  type: 'ledger-synthetic',
  schemaVersion: 1,
  payload: { note: 'hello', kind: 'SYNTHETIC', n: 3 },
  payloadRefs: [],
};

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
  return 'NOT_REFUSED';
};

test('a valid record becomes canonical texts', () => {
  const p = prepareRecord(ok, LEDGER_RECORD_TYPES);
  expect(p).toEqual({
    chainId: 'system',
    type: 'ledger-synthetic',
    schemaVersion: 1,
    payloadText: '{"kind":"SYNTHETIC","n":3,"note":"hello"}',
    payloadRefsText: '[]',
  });
});

test('an unregistered type or version is LEDGER_TYPE_UNKNOWN', () => {
  expect(codeOf(() => prepareRecord({ ...ok, type: 'nope' }, LEDGER_RECORD_TYPES))).toBe('LEDGER_TYPE_UNKNOWN');
  expect(codeOf(() => prepareRecord({ ...ok, schemaVersion: 2 }, LEDGER_RECORD_TYPES))).toBe('LEDGER_TYPE_UNKNOWN');
});

test('a schema refusal is LEDGER_PAYLOAD_SCHEMA_INVALID, and the message holds no payload value', () => {
  const secretish = 'value-that-must-not-leak-9f3a';
  let err: unknown;
  try {
    prepareRecord({ ...ok, payload: { kind: 'SYNTHETIC', note: 'x', extra: secretish } }, LEDGER_RECORD_TYPES);
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(LedgerError);
  expect((err as LedgerError).code).toBe('LEDGER_PAYLOAD_SCHEMA_INVALID');
  expect((err as LedgerError).message).not.toContain(secretish);
});

test('a schema that strips, defaults or coerces is LEDGER_PAYLOAD_NOT_CANONICAL', () => {
  const stripping = new RecordTypeRegistry([{ type: 'loose', schemaVersion: 1, schema: z.object({ a: z.string() }) }]);
  expect(codeOf(() => prepareRecord({ ...ok, type: 'loose', payload: { a: 'x', b: 'y' } }, stripping))).toBe('LEDGER_PAYLOAD_NOT_CANONICAL');
  const defaulting = new RecordTypeRegistry([{ type: 'dflt', schemaVersion: 1, schema: z.object({ a: z.string().default('z') }).strict() }]);
  expect(codeOf(() => prepareRecord({ ...ok, type: 'dflt', payload: {} }, defaulting))).toBe('LEDGER_PAYLOAD_NOT_CANONICAL');
});

test('a float is refused by canonical JSON (G1)', () => {
  const anyNumber = new RecordTypeRegistry([{ type: 'num', schemaVersion: 1, schema: z.object({ x: z.number() }).strict() }]);
  expect(codeOf(() => prepareRecord({ ...ok, type: 'num', payload: { x: 1.5 } }, anyNumber))).toBe('CANONICAL_VALUE_REFUSED');
});

test('refs: a bad licence is LEDGER_LICENCE_UNKNOWN; malformed is LEDGER_ARGUMENT_INVALID; sorted; duplicates refused', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  expect(codeOf(() => prepareRecord({ ...ok, payloadRefs: [{ sha256: a, licence: 'BLOOMBERG' as never }] }, LEDGER_RECORD_TYPES))).toBe(
    'LEDGER_LICENCE_UNKNOWN',
  );
  expect(codeOf(() => prepareRecord({ ...ok, payloadRefs: [{ sha256: 'A'.repeat(64), licence: 'OWN' }] }, LEDGER_RECORD_TYPES))).toBe(
    'LEDGER_ARGUMENT_INVALID',
  );
  expect(codeOf(() => prepareRecord({ ...ok, payloadRefs: [{ sha256: a, licence: 'OWN', x: 1 } as never] }, LEDGER_RECORD_TYPES))).toBe(
    'LEDGER_ARGUMENT_INVALID',
  );
  const p = prepareRecord(
    { ...ok, payloadRefs: [{ sha256: b, licence: 'OWN' }, { sha256: a, licence: 'OWN' }, { sha256: b, licence: 'IBKR' }] },
    LEDGER_RECORD_TYPES,
  );
  expect(p.payloadRefsText).toBe(`[{"licence":"IBKR","sha256":"${b}"},{"licence":"OWN","sha256":"${a}"},{"licence":"OWN","sha256":"${b}"}]`);
  expect(codeOf(() => prepareRecord({ ...ok, payloadRefs: [{ sha256: a, licence: 'OWN' }, { sha256: a, licence: 'OWN' }] }, LEDGER_RECORD_TYPES))).toBe(
    'LEDGER_ARGUMENT_INVALID',
  );
});

test('a record whose spool line would pass 1 MiB is LEDGER_RECORD_TOO_LARGE', () => {
  expect(MAX_SPOOL_LINE_BYTES).toBe(1_048_576);
  expect(codeOf(() => prepareRecord({ ...ok, payload: { kind: 'SYNTHETIC', note: 'x'.repeat(32_000), n: null } }, LEDGER_RECORD_TYPES))).toBe(
    'NOT_REFUSED',
  );
  const big = new RecordTypeRegistry([{ type: 'big', schemaVersion: 1, schema: z.object({ s: z.string() }).strict() }]);
  expect(codeOf(() => prepareRecord({ ...ok, type: 'big', payload: { s: 'x'.repeat(MAX_SPOOL_LINE_BYTES) } }, big))).toBe(
    'LEDGER_RECORD_TOO_LARGE',
  );
});

test('a bad chain id is refused, and a registry refuses a duplicate type', () => {
  expect(codeOf(() => prepareRecord({ ...ok, chainId: 'acct-1' as never }, LEDGER_RECORD_TYPES))).toBe('LEDGER_ARGUMENT_INVALID');
  expect(
    () =>
      new RecordTypeRegistry([
        { type: 'x', schemaVersion: 1, schema: z.object({}) },
        { type: 'x', schemaVersion: 1, schema: z.object({}) },
      ]),
  ).toThrow(/registered twice/);
});

describe('T33 (Step 0f, spec 2.8.5): a payload a secret rule fires on is LEDGER_PAYLOAD_SECRET', () => {
  // Built from parts, so this file does not match .secret-patterns itself.
  const hexKey = ['0123456789abcdef0123456789abcdef', '0123456789abcdef0123456789abcdef'].join('');
  const plantedName = ['private', '_key'].join('');
  const notes = new RecordTypeRegistry([{ type: 'notes', schemaVersion: 1, schema: z.object({ kind: z.literal('SYNTHETIC') }).catchall(z.string()) }]);
  const planted: LedgerRecordInput = { ...ok, type: 'notes', payload: { kind: 'SYNTHETIC', [plantedName]: hexKey } };

  const refusal = (fn: () => unknown): LedgerError => {
    try {
      fn();
    } catch (err) {
      return err as LedgerError;
    }
    throw new Error('not refused');
  };

  test('a name-anchored key in the payload is refused with its rule id and no value', () => {
    const err = refusal(() => prepareRecord(planted, notes));
    expect(err).toBeInstanceOf(LedgerError);
    expect(err.code).toBe('LEDGER_PAYLOAD_SECRET');
    expect(err.detail).toBe('rules ed25519-private-key-hex fire on the payload');
    expect(err.message).not.toContain(hexKey);
  });

  test('a secret in a nested value, behind a zero-width space, is refused too', () => {
    const nested = { kind: 'SYNTHETIC', note: ['Bearer FakeBearer0', '​Example0Token0001'].join('') };
    expect(codeOf(() => prepareRecord({ ...planted, payload: nested }, notes))).toBe('LEDGER_PAYLOAD_SECRET');
  });

  test('an ordinary payload, with ids and hashes, passes', () => {
    const payload = { kind: 'SYNTHETIC', note: 'U0000001 US0378331005', sha256: hexKey, trace_id: '4bf92f3577b34da6a3ce929d0e0e4736' };
    expect(codeOf(() => prepareRecord({ ...planted, payload }, notes))).toBe('NOT_REFUSED');
  });

  test('sealInTransaction makes no database call for a refused payload', async () => {
    const touched: string[] = [];
    const tx = new Proxy({}, { get: (_t, prop) => { touched.push(String(prop)); return () => Promise.reject(new Error('called')); } }) as Tx;
    await expect(sealInTransaction(tx, planted, notes, { lockTimeoutMs: 1000 })).rejects.toMatchObject({ code: 'LEDGER_PAYLOAD_SECRET' });
    expect(touched).toEqual([]);
  });

  test('the spool writes no line for a refused payload', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ledger-secret-'));
    const fs = recordingFs();
    const spool = await openSpool({ spoolRoot: root, binding: 'paper', database: 'granivan_paper', processName: 'worker-paper', registry: notes, fs, onSpoolHealth: () => undefined });
    try {
      const before = fs.calls.length;
      await expect(spool.seal(planted)).rejects.toMatchObject({ code: 'LEDGER_PAYLOAD_SECRET' });
      expect(fs.calls.slice(before).filter((c) => c.startsWith('write') || c.startsWith('open'))).toEqual([]);
    } finally {
      await spool.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
