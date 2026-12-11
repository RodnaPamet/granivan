// Spec 2.10: every required key of every constructor, removed in turn, is
// LEDGER_CONFIG_INVALID naming it. No key has a default.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import type { DbClient, Tx } from '@granivan/db';
import { sealInTransaction } from './append.ts';
import { systemChain } from './chain-id.ts';
import { LEDGER_RECORD_TYPES } from './record-types.ts';
import { validateSealerChildOptions } from './sealer/child-handle.ts';
import { createSealer } from './sealer/sealer.ts';
import { openSpool } from './spool/writer.ts';
import { createLedgerWritableReader } from './status.ts';
import { FakePort } from './testing/fake-port.ts';

const without = <T extends object>(o: T, key: string): T => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) as T;
const root = mkdtempSync(join(tmpdir(), 'ledger-config-'));

const spool = {
  spoolRoot: root,
  binding: 'paper' as const,
  database: 'granivan_paper',
  processName: 'worker-paper',
  registry: LEDGER_RECORD_TYPES,
};

const sealer = {
  ...spool,
  owner: { pid: 1, startToken: '1' },
  db: new FakePort(),
  lockTimeoutMs: 1000,
  passIntervalMs: 100,
  chains: [],
  clock: systemClock,
  events: () => undefined,
};

const db: DbClient = { binding: 'paper', role: 'worker_paper', transaction: async () => Promise.reject(new Error('unused')), close: async () => undefined };
const readerOpts = { db, processName: 'worker-paper', sealerSeenLimitMs: 1000, oldestUnsealedLimitMs: 1000 };

const dbClient = {
  host: '127.0.0.1',
  port: 5432,
  database: 'granivan_paper',
  role: 'worker_paper',
  passwordFile: '/run/secrets/db-worker-paper',
  binding: 'paper',
  applicationName: 'granivan-sealer',
  poolSize: 1,
  connectTimeoutMs: 5000,
  lockWaitTimeoutMs: 2000,
  transactionTimeoutMs: 6000,
};
const child = {
  spoolRoot: root,
  binding: 'paper' as const,
  database: 'granivan_paper',
  processName: 'worker-paper',
  lockTimeoutMs: 1000,
  passIntervalMs: 100,
  chains: [],
  dbClient,
  childEntry: '/opt/granivan/packages/ledger/src/sealer/child-main.ts',
};

test.each(Object.keys(spool))('openSpool without %s refuses naming it', async (key) => {
  await expect(openSpool(without(spool, key))).rejects.toThrow(new RegExp(`^LEDGER_CONFIG_INVALID: ${key} `));
});

test.each(Object.keys(sealer))('createSealer without %s refuses naming it', (key) => {
  expect(() => createSealer(without(sealer, key))).toThrow(new RegExp(`^LEDGER_CONFIG_INVALID: ${key} `));
});

test.each(Object.keys(readerOpts))('createLedgerWritableReader without %s refuses naming it', (key) => {
  expect(() => createLedgerWritableReader(without(readerOpts, key))).toThrow(new RegExp(`^LEDGER_CONFIG_INVALID: ${key} `));
});

test('sealInTransaction without lockTimeoutMs refuses naming it, before touching the transaction', async () => {
  const tx = {} as Tx;
  const record = { chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: 'x', n: null }, payloadRefs: [] };
  await expect(sealInTransaction(tx, record, LEDGER_RECORD_TYPES, {} as never)).rejects.toThrow(/^LEDGER_CONFIG_INVALID: lockTimeoutMs /);
  await expect(sealInTransaction(tx, record, LEDGER_RECORD_TYPES, { lockTimeoutMs: 0 })).rejects.toThrow(/^LEDGER_CONFIG_INVALID: lockTimeoutMs /);
});

test.each(Object.keys(child))('startSealerChild without %s refuses naming it', (key) => {
  expect(() => validateSealerChildOptions(without(child, key))).toThrow(new RegExp(`^LEDGER_CONFIG_INVALID: ${key} `));
});

test('startSealerChild refuses a relative child entry and a transaction timeout above lockTimeoutMs + 5000', () => {
  expect(() => validateSealerChildOptions({ ...child, childEntry: 'packages/ledger/src/sealer/child-main.ts' })).toThrow(/^LEDGER_CONFIG_INVALID: childEntry /);
  expect(() => validateSealerChildOptions({ ...child, dbClient: { ...dbClient, transactionTimeoutMs: 6001 } })).toThrow(
    /^LEDGER_CONFIG_INVALID: dbClient.transactionTimeoutMs /,
  );
  expect(validateSealerChildOptions(child)).toBe(child);
});

test('out-of-range values refuse too: a relative spool root, a pass interval under 10 ms, a database of the other binding', async () => {
  await expect(openSpool({ ...spool, spoolRoot: 'spool' })).rejects.toThrow(/^LEDGER_CONFIG_INVALID: spoolRoot /);
  expect(() => createSealer({ ...sealer, passIntervalMs: 5 })).toThrow(/^LEDGER_CONFIG_INVALID: passIntervalMs /);
  await expect(openSpool({ ...spool, database: 'granivan_live' })).rejects.toThrow(/^LEDGER_CONFIG_INVALID: database /);
});

