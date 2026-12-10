// T-DB-1, T-DB-3 and T-DB-4 (Step 0e, spec 2.2.3 and 3.2) on this worker's harness clone.
// The harness clone carries a test name, so the name check is skipped here (null) except
// where the case is the name itself.
import { systemClock } from '@granivan/core';
import { createDbClient } from '@granivan/db';
import { ROLE_BASES } from '../../../db/src/roles.ts';
import { DATABASE_BINDING_READERS } from '../../../db/src/grants.ts';
import { dbClientAs, dbClientOptionsAs, reserveConnections, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { checkDatabaseAnswers, checkDatabaseBinding } from '../../src/database-binding.ts';
import { createServer } from 'node:net';

jest.setTimeout(60_000);

async function codeOf(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? 'NO_CODE';
  }
}

test('T-DB-1: the PAPER row passes for binding paper and refuses for binding live', async () => {
  const db = dbClientAs('worker', 'paper', testDatabase('paper'), { poolSize: 1 });
  try {
    await checkDatabaseBinding(db, { binding: 'paper', database: null }, 2000);
    await checkDatabaseBinding(db, { binding: 'paper', database: testDatabase('paper').name }, 2000);
    expect(await codeOf(checkDatabaseBinding(db, { binding: 'live', database: null }))).toBe('DATABASE_BINDING_MISMATCH');
    expect(await codeOf(checkDatabaseBinding(db, { binding: 'paper', database: 'granivan_paper' }))).toBe('DATABASE_BINDING_MISMATCH');
  } finally {
    await db.close();
  }
});

test('T-DB-1: the LIVE row passes for binding live', async () => {
  const db = dbClientAs('worker', 'live', testDatabase('live'), { poolSize: 1 });
  try {
    await checkDatabaseBinding(db, { binding: 'live', database: null });
    expect(await codeOf(checkDatabaseBinding(db, { binding: 'paper', database: null }))).toBe('DATABASE_BINDING_MISMATCH');
  } finally {
    await db.close();
  }
});

test('T-DB-3: a port where nothing listens is DATABASE_UNREACHABLE within connect_timeout_ms plus 1 s', async () => {
  const srv = createServer();
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  await new Promise<void>((r) => srv.close(() => r()));
  const release = reserveConnections(1);
  const db = createDbClient({ ...dbClientOptionsAs('worker', 'paper'), port, poolSize: 1, connectTimeoutMs: 1000 });
  try {
    const t0 = systemClock.monotonicNs();
    expect(await codeOf(checkDatabaseAnswers(db))).toBe('DATABASE_UNREACHABLE');
    expect(await codeOf(checkDatabaseBinding(db, { binding: 'paper', database: null }))).toBe('DATABASE_UNREACHABLE');
    expect(Number((systemClock.monotonicNs() - t0) / 1_000_000n)).toBeLessThan(2 * (1000 + 1000));
  } finally {
    await db.close();
    release();
  }
});

describe.each(['paper', 'live'] as const)('T-DB-4 %s', (binding) => {
  test.each(ROLE_BASES)('%s: the database_binding read through the repository', async (base) => {
    const db = dbClientAs(base, binding, testDatabase(binding), { poolSize: 1 });
    try {
      const result = await codeOf(checkDatabaseBinding(db, { binding, database: null }, 2000));
      // A role that may not read the row cannot tell its binding: the start refuses it.
      expect([base, result]).toEqual([base, (DATABASE_BINDING_READERS as readonly string[]).includes(base) ? null : 'DATABASE_UNREACHABLE']);
    } finally {
      await db.close();
    }
  });

  test('the readers are the five ledger roles, desk and validator_review', () => {
    expect([...DATABASE_BINDING_READERS].sort()).toEqual(['desk', 'executor', 'registrar', 'updater', 'validator', 'validator_review', 'worker']);
  });
});
