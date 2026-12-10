// sqlstateOf and dbCodeOf read the two error shapes the database reaches callers in:
// pg's DatabaseError and Prisma's pg-adapter error (P2010 raw, P2039 model query).
import { dbCodeOf, pgErrorOf, sqlstateOf } from './errors.ts';

const pgError = Object.assign(new Error('APPEND_ONLY_VIOLATION'), { code: '23001', severity: 'ERROR' });
const prisma = (code: string, originalCode: string, originalMessage: string) =>
  Object.assign(new Error('Invalid prisma call'), {
    code,
    meta: { driverAdapterError: { cause: { originalCode, originalMessage, kind: 'postgres' } } },
  });

test('pg DatabaseError', () => {
  expect(sqlstateOf(pgError)).toBe('23001');
  expect(dbCodeOf(pgError)).toBe('APPEND_ONLY_VIOLATION');
});

test.each(['P2010', 'P2039'])('Prisma %s', (code) => {
  const e = prisma(code, '42501', 'permission denied for table account');
  expect(sqlstateOf(e)).toBe('42501');
  expect(dbCodeOf(e)).toBeNull();
  expect(dbCodeOf(prisma(code, '23514', 'ACCOUNT_BINDING_MISMATCH'))).toBe('ACCOUNT_BINDING_MISMATCH');
});

test('anything else is null', () => {
  expect(sqlstateOf(new Error('x'))).toBeNull();
  expect(sqlstateOf({ code: 'P2010' })).toBeNull();
  expect(sqlstateOf(null)).toBeNull();
  expect(dbCodeOf(new Error('permission denied'))).toBeNull();
  expect(dbCodeOf('APPEND_ONLY_VIOLATION')).toBeNull();
});

test('pgErrorOf reads the SQLSTATE and the server message of both shapes, and nothing else', () => {
  expect(pgErrorOf(pgError)).toEqual({ sqlstate: '23001', message: 'APPEND_ONLY_VIOLATION' });
  expect(pgErrorOf(prisma('P2010', '22023', 'LEDGER_CHAIN_UNKNOWN'))).toEqual({ sqlstate: '22023', message: 'LEDGER_CHAIN_UNKNOWN' });
  expect(pgErrorOf(new Error('Connection terminated'))).toEqual({ sqlstate: null, message: null });
  expect(pgErrorOf(undefined)).toEqual({ sqlstate: null, message: null });
});
