// T-READY-1 (Step 0e, spec 2.1.1): every failing check is listed by code in check order,
// a hanging check reports READY_CHECK_TIMEOUT, a thrown message never reaches the report,
// and concurrent requests during one run share it (single-flight).
import { GranivanError } from '@granivan/core';
import { runReadiness, singleFlightReadiness, type ReadyCheck } from './readiness.ts';

const ok = (name: ReadyCheck['name']): ReadyCheck => ({ name, failCode: 'DATABASE_UNREACHABLE', run: async () => ({ status: 'ok' }) });

test('all ok is ready', async () => {
  const r = await runReadiness([ok('database'), ok('database_binding')], 1000, 'paper');
  expect(r).toEqual({ status: 'ready', binding: 'paper', checks: [{ name: 'database', status: 'ok' }, { name: 'database_binding', status: 'ok' }], failed: [] });
});

test('two failing checks are listed in check order, without repeats', async () => {
  const r = await runReadiness(
    [
      { name: 'ledger', failCode: 'LEDGER_UNWRITABLE', run: async () => ({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_STALE' }) },
      ok('database'),
      { name: 'signing_key', failCode: 'SECRET_FILE_INVALID', run: async () => ({ status: 'error', code: 'SIGNING_KEY_ABSENT' }) },
      { name: 'database_binding', failCode: 'DATABASE_UNREACHABLE', run: async () => ({ status: 'error', code: 'LEDGER_UNWRITABLE' }) },
    ],
    1000,
    'paper',
  );
  expect(r.status).toBe('not_ready');
  expect(r.failed).toEqual(['LEDGER_UNWRITABLE', 'SIGNING_KEY_ABSENT']);
  expect(r.checks[0]).toEqual({ name: 'ledger', status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_STALE' });
});

test('a hanging check reports READY_CHECK_TIMEOUT and is aborted', async () => {
  let aborted = false;
  const hang: ReadyCheck = {
    name: 'database',
    failCode: 'DATABASE_UNREACHABLE',
    run: (signal) =>
      new Promise(() => {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
      }),
  };
  const r = await runReadiness([hang, ok('database_binding')], 50, 'paper');
  expect(r.failed).toEqual(['READY_CHECK_TIMEOUT']);
  expect(aborted).toBe(true);
});

test("a throwing check reports its code, or the check's own, and never the message", async () => {
  const planted = 'planted-0e-a7f3c9e1d5b2';
  const r = await runReadiness(
    [
      { name: 'database', failCode: 'DATABASE_UNREACHABLE', run: async () => Promise.reject(new Error(`driver text ${planted}`)) },
      { name: 'database_binding', failCode: 'DATABASE_UNREACHABLE', run: async () => Promise.reject(new GranivanError('DATABASE_BINDING_MISMATCH', planted)) },
    ],
    1000,
    'paper',
  );
  expect(r.failed).toEqual(['DATABASE_UNREACHABLE', 'DATABASE_BINDING_MISMATCH']);
  expect(JSON.stringify(r)).not.toContain(planted);
});

test('concurrent requests during one slow run get the same report, and the check runs once', async () => {
  let runs = 0;
  let release: () => void = () => {};
  const slow: ReadyCheck = {
    name: 'database',
    failCode: 'DATABASE_UNREACHABLE',
    run: () => {
      runs++;
      return new Promise((resolve) => {
        release = () => resolve({ status: 'ok' });
      });
    },
  };
  const readiness = singleFlightReadiness([slow], 5000, 'paper');
  const a = readiness();
  const b = readiness();
  release();
  const [ra, rb] = await Promise.all([a, b]);
  expect(ra).toBe(rb);
  expect(runs).toBe(1);
  // A request after the run finished starts a new one.
  const c = readiness();
  release();
  await c;
  expect(runs).toBe(2);
});
