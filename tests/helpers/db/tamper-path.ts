// The TypeScript rule for where a tamper test may live (Step 0c, item 8): a tamper
// directory of a test root (tests/tamper/, packages/<name>/tests/tamper/). Pytest's
// helper has its own rule (tests/py/tamper/). Pure; non-privileged.
import { relative } from 'node:path';
import { REPO_ROOT } from '../repo-files.ts';
import { HarnessError } from './run-file.ts';

export const TAMPER_PATH_RE = /^(tests|packages\/[^/]+\/tests)\/tamper\//;

export function assertTamperCaller(testPath: string | undefined): void {
  const rel = testPath === undefined ? undefined : relative(REPO_ROOT, testPath).split('\\').join('/');
  if (rel === undefined || !TAMPER_PATH_RE.test(rel)) {
    throw new HarnessError(
      'HARNESS_TAMPER_OUTSIDE_TAMPER_DIR',
      `${rel ?? 'an unknown file'} is not under a tamper directory (tests/tamper/ or packages/<name>/tests/tamper/)`,
    );
  }
}
