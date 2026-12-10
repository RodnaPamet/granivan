// Only a test file under a tamper directory may act as the superuser.
import { join } from 'node:path';
import { REPO_ROOT } from '../repo-files.ts';
import { assertTamperCaller } from './tamper-path.ts';

test.each(['tests/tamper/x.test.ts', 'packages/ledger/tests/tamper/y.test.ts'])('%s passes', (p) => {
  expect(() => assertTamperCaller(join(REPO_ROOT, p))).not.toThrow();
});

test.each(['tests/db/x.test.ts', 'tests/tamperx/a.test.ts', 'tests/py/tamper/test_x.py', 'packages/ledger/src/tamper/x.test.ts'])(
  '%s is refused',
  (p) => {
    expect(() => assertTamperCaller(join(REPO_ROOT, p))).toThrow(/^HARNESS_TAMPER_OUTSIDE_TAMPER_DIR/);
  },
);

test('an unknown caller is refused', () => {
  expect(() => assertTamperCaller(undefined)).toThrow(/^HARNESS_TAMPER_OUTSIDE_TAMPER_DIR/);
});
