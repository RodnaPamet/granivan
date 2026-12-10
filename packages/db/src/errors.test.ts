// sqlstateOf and dbCodeOf read the two error shapes the database reaches callers in:
// pg's DatabaseError and Prisma's pg-adapter error (P2010 raw, P2039 model query).
import { dbCodeOf, sqlstateOf } from './errors.ts';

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
