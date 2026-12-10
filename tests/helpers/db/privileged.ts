// PRIVILEGED. The one reader of the harness's privileged record: the superuser and the
// full secrets directory (the migrators' files included). Imported only by
// tests/setup/db-global-setup.ts, tests/setup/db-global-teardown.ts and
// tests/helpers/db/tamper.ts (tests/guards/privileged-db-connections-confined.test.ts).
// Its path is derived here, never passed in a variable, so a Jest worker's environment
// names no privileged value.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { PrivilegedDb } from '../../../scripts/db/lib/test-databases.ts';
import { runFilePath } from './run-file.ts';

export const PRIVILEGED_RECORD_NAME = 'privileged.json';

export function privilegedRecordPath(runFile: string): string {
  return join(dirname(runFile), PRIVILEGED_RECORD_NAME);
}

export function readPrivileged(): PrivilegedDb {
  return JSON.parse(readFileSync(privilegedRecordPath(runFilePath()), 'utf8')) as PrivilegedDb;
}

/** The GRANIVAN_TEST_PG_* values, for a child process that runs the harness itself. */
export function privilegedEnv(p: PrivilegedDb): Record<string, string> {
  return {
    GRANIVAN_TEST_PG_HOST: p.host,
    GRANIVAN_TEST_PG_PORT: String(p.port),
    GRANIVAN_TEST_PG_SUPERUSER: p.superuser,
    GRANIVAN_TEST_PG_SUPERUSER_FILE: p.superuserPasswordFile,
    GRANIVAN_TEST_PG_SECRETS_DIR: p.secretsDir,
  };
}
