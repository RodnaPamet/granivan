// The database and database_binding checks (Step 0e, spec 2.2.3 and 2.1.1). One READ
// COMMITTED transaction reads current_database() and the database_binding row (through
// packages/db's repository); the name must be the configured one and the row the process
// binding in upper case. Driver text is never reported: a failed read is
// DATABASE_UNREACHABLE.
import { GranivanError, type Binding } from '@granivan/core';
import { DatabaseBindingRepository, type DbClient, type DatabaseBindingReading } from '@granivan/db';
import type { ReadyCheck } from './readiness.ts';

export interface BindingExpectation {
  readonly binding: Binding;
  /** The configured database name; null skips the name (harness databases carry test names). */
  readonly database: string | null;
}

export async function checkDatabaseBinding(db: DbClient, expect: BindingExpectation, statementTimeoutMs: number | null = null): Promise<void> {
  let reading: DatabaseBindingReading;
  try {
    reading = await db.transaction((tx) => DatabaseBindingRepository.read(tx, statementTimeoutMs));
  } catch {
    throw new GranivanError('DATABASE_UNREACHABLE', 'the database_binding read failed');
  }
  if (expect.database !== null && reading.database !== expect.database) {
    throw new GranivanError('DATABASE_BINDING_MISMATCH', 'current_database() is not the configured database');
  }
  if (reading.binding !== expect.binding.toUpperCase()) {
    throw new GranivanError('DATABASE_BINDING_MISMATCH', `the database_binding row is not ${expect.binding.toUpperCase()}`);
  }
}

export async function checkDatabaseAnswers(db: DbClient, statementTimeoutMs: number | null = null): Promise<void> {
  try {
    await db.transaction((tx) => DatabaseBindingRepository.ping(tx, statementTimeoutMs));
  } catch {
    throw new GranivanError('DATABASE_UNREACHABLE', 'the database did not answer');
  }
}

export function databaseCheck(db: DbClient, checkTimeoutMs: number): ReadyCheck {
  return {
    name: 'database',
    failCode: 'DATABASE_UNREACHABLE',
    run: async () => {
      await checkDatabaseAnswers(db, checkTimeoutMs);
      return { status: 'ok' };
    },
  };
}

export function databaseBindingCheck(db: DbClient, expect: BindingExpectation, checkTimeoutMs: number): ReadyCheck {
  return {
    name: 'database_binding',
    failCode: 'DATABASE_UNREACHABLE',
    run: async () => {
      await checkDatabaseBinding(db, expect, checkTimeoutMs);
      return { status: 'ok' };
    },
  };
}
